// Runner dùng Web APIs chuẩn; codec và JSON-RPC transport do từng adapter cung cấp.
import { chainProfile, chainError } from "../chains.ts";
import {
  addressValid,
  inputValid,
  verifyEvidence,
  type Evidence,
  type ProposalEvidence,
  type ProposalStorage,
  type VerificationContext,
  type VerificationFailureReason,
  type VerificationInput,
  type VerificationResult,
  type VerificationStatus,
  type VoteEvidence,
} from "./core.ts";
import {
  DEFAULT_BUDGET,
  VerificationProblem,
  budgetValid,
  createSession,
  incomplete,
  object,
  uint,
  type RpcRequest,
  type SessionOptions,
} from "./session.ts";
export {
  DEFAULT_BUDGET,
  RpcResponseError,
  VerificationProblem,
  type RpcRequest,
  type VerificationProgress,
} from "./session.ts";
export type RpcCodec = {
  encode(target: "gov" | "token", name: string, args: readonly unknown[]): string;
  decode(target: "gov" | "token", name: string, data: string): unknown;
  topic(event: "ProposalCreated" | "VoteCast"): string;
  event(
    event: "ProposalCreated" | "VoteCast",
    log: Record<string, unknown>,
  ): Record<string, unknown>;
};
export async function runVerification(
  input: VerificationInput,
  request: RpcRequest,
  codec: RpcCodec,
  options: SessionOptions = {},
): Promise<VerificationResult> {
  const budget = { ...DEFAULT_BUDGET, ...input.budget };
  const session = createSession(request, budget, options);
  const { stats, check, rpc, block, hasCode } = session;
  let context: VerificationContext | undefined;
  const evidence: Evidence = { ranges: [] };
  const finish = (
    status: VerificationStatus,
    reason: VerificationFailureReason,
    message: string,
  ): VerificationResult => ({
    input,
    context,
    evidence,
    status,
    reason,
    message,
    requests: stats.requests,
    processedLogs: stats.logs,
  });
  if (!inputValid(input) || !budgetValid(budget))
    return finish(
      "INVALID_INPUT",
      "INVALID_INPUT",
      chainProfile(input.chainId)
        ? "ID, confirmations hoặc ngân sách không hợp lệ."
        : chainError(input.chainId),
    );
  const read = (
    target: "gov" | "token",
    address: string,
    name: string,
    args: readonly unknown[],
    at: string,
  ) =>
    session.call(
      address,
      () => codec.encode(target, name, args),
      (raw) => codec.decode(target, name, raw),
      at,
    );
  const filter = (event: "ProposalCreated" | "VoteCast") => [
    codec.topic(event),
    `0x${input.proposalId.toString(16).padStart(64, "0")}`,
  ];
  try {
    const chainId = uint(await rpc("eth_chainId", []));
    if (chainId !== input.chainId)
      return finish(
        "INVALID_INPUT",
        "WRONG_CHAIN",
        // Dừng ngay sau eth_chainId, trước mọi phép đọc state hoặc log.
        chainProfile(chainId)
          ? `RPC trả sai chain ID; cấu hình cần ${input.chainId}.`
          : chainError(chainId),
      );
    const latest = await block("latest");
    const head = latest.number - input.confirmations;
    if (head < 1n)
      return finish("INCOMPLETE", "NOT_CONFIRMED", "Chưa đủ block xác nhận để chọn H.");
    const anchor = await block(head);
    stats.head = head;
    context = {
      chainId,
      latest: latest.number,
      head,
      hash: anchor.hash,
      checkedAt: new Date().toISOString(),
      anchorStable: false,
      token: "",
      delay: 0n,
      period: 0n,
      provenance: chainProfile(input.chainId)!.provenance,
    };
    if (!(await hasCode(input.govVote, anchor.hash)))
      return finish("INVALID_INPUT", "NO_CODE", "GovVote không có bytecode tại H.");
    const count = uint(await read("gov", input.govVote, "proposalCount", [], anchor.hash));
    if (input.proposalId > count) {
      // Chỉ dùng latest để phân biệt ID chưa đủ confirmations; vẫn ghim hash đã quan sát.
      const latestCount = uint(await read("gov", input.govVote, "proposalCount", [], latest.hash));
      return input.proposalId <= latestCount
        ? finish("INCOMPLETE", "NOT_CONFIRMED", "Proposal chưa đủ block xác nhận tại H.")
        : finish("INVALID_INPUT", "INVALID_INPUT", "Không tồn tại proposal ID này.");
    }
    const token = await read("gov", input.govVote, "token", [], anchor.hash);
    if (
      !addressValid(token) ||
      (input.govToken && token.toLowerCase() !== input.govToken.toLowerCase())
    )
      return finish("MISMATCH", "PROPOSAL_MISMATCH", "Địa chỉ token không khớp cấu hình.");
    context.token = token;
    if (!(await hasCode(token, anchor.hash)))
      return finish("INVALID_INPUT", "NO_CODE", "GovToken không có bytecode tại H.");
    context.delay = uint(await read("gov", input.govVote, "votingDelayBlocks", [], anchor.hash));
    context.period = uint(await read("gov", input.govVote, "votingPeriodBlocks", [], anchor.hash));
    const p = object(
      await read("gov", input.govVote, "getProposal", [input.proposalId], anchor.hash),
    );
    if (
      !addressValid(p.proposer) ||
      typeof p.title !== "string" ||
      typeof p.description !== "string"
    )
      return incomplete("MISSING_DATA", "Storage proposal thiếu metadata.");
    const proposal: ProposalStorage = {
      proposer: p.proposer,
      title: p.title,
      description: p.description,
      createdBlock: uint(p.createdBlock),
      snapshotBlock: uint(p.snapshotBlock),
      deadlineBlock: uint(p.deadlineBlock),
      forVotes: uint(p.forVotes),
      againstVotes: uint(p.againstVotes),
    };
    evidence.proposal = proposal;
    if (proposal.createdBlock > head)
      return finish("INCOMPLETE", "NOT_CONFIRMED", "Proposal chưa được xác nhận tại H.");
    const creation = await session.logs(
      input.govVote,
      filter("ProposalCreated"),
      proposal.createdBlock,
      proposal.createdBlock,
      (log) => codec.event("ProposalCreated", log),
    );
    const created = new Map<string, ProposalEvidence>();
    for (const { pos, args } of creation) {
      if (!addressValid(args.proposer) || typeof args.title !== "string")
        return incomplete("MALFORMED_EVENT", "ProposalCreated thiếu metadata.");
      const e: ProposalEvidence = {
        ...pos,
        id: uint(args.id),
        proposer: args.proposer,
        title: args.title,
        snapshotBlock: uint(args.snapshotBlock),
        deadlineBlock: uint(args.deadlineBlock),
      };
      const key = `${pos.transactionHash.toLowerCase()}:${pos.logIndex}`;
      const previous = created.get(key);
      if (
        previous &&
        !(
          previous.address.toLowerCase() === e.address.toLowerCase() &&
          previous.blockHash.toLowerCase() === e.blockHash.toLowerCase() &&
          previous.blockNumber === e.blockNumber &&
          previous.transactionHash.toLowerCase() === e.transactionHash.toLowerCase() &&
          previous.transactionIndex === e.transactionIndex &&
          previous.logIndex === e.logIndex &&
          previous.id === e.id &&
          previous.proposer.toLowerCase() === e.proposer.toLowerCase() &&
          previous.title === e.title &&
          previous.snapshotBlock === e.snapshotBlock &&
          previous.deadlineBlock === e.deadlineBlock
        )
      )
        return finish(
          "MISMATCH",
          "DUPLICATE_LOG_CONFLICT",
          "ProposalCreated trùng khóa nhưng nội dung khác.",
        );
      created.set(key, e);
    }
    if (created.size === 0)
      return finish("INCOMPLETE", "MISSING_DATA", "Không tìm thấy ProposalCreated bắt buộc.");
    if (created.size !== 1)
      return finish(
        "MISMATCH",
        "PROPOSAL_MISMATCH",
        "Có nhiều ProposalCreated khác nhau cho cùng ID.",
      );
    evidence.created = [...created.values()][0]!;
    const creationBlock = await block(proposal.createdBlock);
    if (creationBlock.hash.toLowerCase() !== evidence.created.blockHash.toLowerCase())
      return finish("INCOMPLETE", "ANCHOR_CHANGED", "Hash block ProposalCreated không khớp.");
    evidence.votes = [];
    const voteRanges = session.logRanges(
      input.govVote,
      filter("VoteCast"),
      proposal.createdBlock,
      head,
      (log) => codec.event("VoteCast", log),
    );
    for await (const { from, to, value } of voteRanges) {
      for (const { pos, args } of value) {
        if (!addressValid(args.voter) || typeof args.support !== "boolean")
          return incomplete("MALFORMED_EVENT", "VoteCast thiếu voter hoặc support.");
        const v: VoteEvidence = {
          ...pos,
          id: uint(args.id),
          voter: args.voter,
          support: args.support,
          weight: uint(args.weight),
        };
        evidence.votes.push(v);
      }
      evidence.ranges.push({ from, to });
      stats.ranges = evidence.ranges.length;
      stats.through = to;
      options.onProgress?.({ ...stats });
    }
    evidence.contractState = uint(
      await read("gov", input.govVote, "state", [input.proposalId], anchor.hash),
    );
    if (head > proposal.snapshotBlock)
      evidence.quorum = {
        pastTotalSupply: uint(
          await read("token", token, "getPastTotalSupply", [proposal.snapshotBlock], anchor.hash),
        ),
        quorumBps: uint(await read("gov", input.govVote, "quorumBps", [], anchor.hash)),
        contractQuorum: uint(
          await read("gov", input.govVote, "quorumVotes", [input.proposalId], anchor.hash),
        ),
      };
    const finalAnchor = await block(head);
    check();
    context.checkedAt = new Date().toISOString();
    context.anchorStable = finalAnchor.hash.toLowerCase() === context.hash.toLowerCase();
    const result = verifyEvidence(input, context, evidence);
    check();
    return { ...result, requests: stats.requests, processedLogs: stats.logs };
  } catch (err) {
    if (err instanceof VerificationProblem) return finish(err.status, err.reason, err.message);
    return finish(
      "INCOMPLETE",
      "MISSING_DATA",
      "Dữ liệu không hợp lệ; chưa thể hoàn tất kiểm chứng.",
    );
  }
}
// Chung chính sách exit codes cho strict CLI. API legacy vẫn giữ ngữ nghĩa riêng.
export function verificationExit(status: VerificationStatus): number {
  return status === "VERIFIED" ? 0 : status === "MISMATCH" ? 1 : status === "INCOMPLETE" ? 3 : 2;
}
