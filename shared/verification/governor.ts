// Verify cho v2 (GovVoteGovernor + Timelock). Chỉ đọc, chạy chung cho trình duyệt và CLI.
//
// Năm phép đối chiếu, tất cả tại MỘT block H đã đủ xác nhận:
//   1. ProposalCreated khớp proposal trong storage: người tạo, hai mốc block, hành động, mô tả.
//   2. Cộng lại từng phiếu từ VoteCast VÀ VoteCastWithParams, so với proposalVotes().
//   3. Tính lại quorum từ tổng cung tại snapshot, so với quorum().
//   4. Tính lại kết quả từ phiếu, so với state().
//   5. Đã thực thi: Timelock phát CallExecuted đúng từng hành động đã được bỏ phiếu, đúng thứ tự.
//
// Bốn event vòng đời của Governor không có trường indexed (không lọc được theo id trên RPC) nên phải đọc cả
// khoảng block rồi lọc. Vì vậy chỉ quét đúng khoảng cần thiết và dừng ngay khi thấy event kết thúc.
import { chainProfile, chainError } from "../chains.ts";
import {
  addressValid,
  type LogPosition,
  type VerificationBudget,
  type VerificationContext,
  type VerificationFailureReason,
  type VerificationStatus,
} from "./core.ts";
import {
  DEFAULT_BUDGET,
  VerificationProblem,
  budgetValid,
  createSession,
  incomplete,
  uint,
  type RpcRequest,
  type SessionOptions,
} from "./session.ts";

/** Đúng thứ tự enum ProposalState của OpenZeppelin. */
export const GOVERNOR_STATE = {
  Pending: 0,
  Active: 1,
  Canceled: 2,
  Defeated: 3,
  Succeeded: 4,
  Queued: 5,
  Expired: 6,
  Executed: 7,
} as const;

export type GovernorEvent =
  | "ProposalCreated"
  | "VoteCast"
  | "VoteCastWithParams"
  | "ProposalQueued"
  | "ProposalExecuted"
  | "ProposalCanceled";
export type GovernorTarget = "governor" | "token" | "timelock";
export type GovernorCodec = {
  encode(target: GovernorTarget, name: string, args: readonly unknown[]): string;
  decode(target: GovernorTarget, name: string, data: string): unknown;
  topic(event: GovernorEvent | "CallExecuted"): string;
  /** Giải mã đúng event trong danh sách cho phép; log khác thì ném lỗi. */
  event(log: Record<string, unknown>): { name: string; args: Record<string, unknown> };
  /** keccak256 của chuỗi UTF-8. */
  hashText(text: string): string;
};

export type GovernorInput = {
  chainId: bigint;
  governor: string;
  timelock: string;
  govToken: string;
  proposalId: bigint;
  confirmations: bigint;
  rpcSource: string;
  budget?: Partial<VerificationBudget>;
};
export type GovernorAction = { target: string; value: bigint; data: string };
export type GovernorTally = { against: bigint; for: bigint; abstain: bigint };
export type GovernorEvidence = {
  proposer: string;
  snapshot: bigint;
  deadline: bigint;
  actions: GovernorAction[];
  descriptionHash: string;
  description?: string;
  createdBlock?: bigint;
  stored: GovernorTally;
  contractState: number;
  quorum?: { supply: bigint; numerator: bigint; denominator: bigint; contractQuorum: bigint };
  queuedTx?: string;
  canceledTx?: string;
  executedTx?: string;
};
export type GovernorCalculated = GovernorTally & {
  /** Phần tính vào quorum: For + Abstain. */
  participation: bigint;
  quorum: bigint;
  voteSucceeded: boolean;
  voters: number;
  executedActions?: number;
};
export type GovernorResult = {
  status: VerificationStatus;
  reason?: VerificationFailureReason;
  message: string;
  input: GovernorInput;
  context?: Omit<VerificationContext, "delay" | "period">;
  evidence?: GovernorEvidence;
  calculated?: GovernorCalculated;
  requests: number;
  processedLogs: number;
};

const uintInput = (n: unknown): n is bigint => typeof n === "bigint" && n >= 0n && n < 2n ** 256n;
export function governorInputValid(i: GovernorInput): boolean {
  return (
    uintInput(i.chainId) &&
    chainProfile(i.chainId) !== undefined &&
    [i.governor, i.timelock, i.govToken].every(addressValid) &&
    uintInput(i.proposalId) &&
    i.proposalId > 0n &&
    uintInput(i.confirmations) &&
    i.confirmations >= 1n
  );
}

const eq = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const mismatch = (reason: VerificationFailureReason, message: string): never => {
  throw new VerificationProblem("MISMATCH", reason, message);
};
/** Quorum đo For + Abstain; đa số chỉ so For với Against. Bằng phiếu là không thông qua. */
export function voteSucceeded(tally: GovernorTally, quorum: bigint): boolean {
  return tally.for + tally.abstain >= quorum && tally.for > tally.against;
}
/** GovernorTimelockControl trộn địa chỉ Governor vào salt: bytes20(governor) ^ descriptionHash. */
export function timelockSalt(governor: string, descriptionHash: string): string {
  const mixed = (BigInt(governor) << 96n) ^ BigInt(descriptionHash);
  return `0x${mixed.toString(16).padStart(64, "0")}`;
}

function tuple(v: unknown, length: number): readonly unknown[] {
  if (!Array.isArray(v) || v.length !== length)
    return incomplete("MISSING_DATA", "Contract trả dữ liệu sai cấu trúc.");
  return v;
}
/** Ba mảng song song targets, values, calldatas → danh sách hành động. */
function toActions(targets: unknown, values: unknown, calldatas: unknown): GovernorAction[] {
  if (
    !Array.isArray(targets) ||
    !Array.isArray(values) ||
    !Array.isArray(calldatas) ||
    targets.length === 0 ||
    targets.length !== values.length ||
    targets.length !== calldatas.length ||
    !targets.every((t) => typeof t === "string") ||
    !calldatas.every((d) => typeof d === "string")
  )
    return incomplete("MISSING_DATA", "Danh sách hành động không hợp lệ.");
  return targets.map((target: string, i) => ({
    target,
    value: uint(values[i]),
    data: calldatas[i] as string,
  }));
}
const sameAction = (a: GovernorAction, b: GovernorAction) =>
  eq(a.target, b.target) && a.value === b.value && eq(a.data, b.data);

type Decoded = { pos: LogPosition; args: { name: string; args: Record<string, unknown> } };
/** Bỏ bản sao giống hệt; cùng vị trí mà khác nội dung là bằng chứng mâu thuẫn. */
export function uniqueLogs(entries: Decoded[]): Decoded[] {
  const seen = new Map<string, { text: string; entry: Decoded }>();
  for (const entry of entries) {
    const { pos, args } = entry;
    const key = `${pos.transactionHash.toLowerCase()}:${pos.logIndex}`;
    const text = JSON.stringify([pos, args], (_, v: unknown) =>
      typeof v === "bigint" ? v.toString() : typeof v === "string" ? v.toLowerCase() : v,
    );
    const old = seen.get(key);
    if (old && old.text !== text)
      mismatch("DUPLICATE_LOG_CONFLICT", "Cùng định danh log nhưng nội dung khác nhau.");
    if (!old) seen.set(key, { text, entry });
  }
  return [...seen.values()]
    .map((v) => v.entry)
    .sort((a, b) =>
      a.pos.blockNumber === b.pos.blockNumber
        ? Number(a.pos.logIndex - b.pos.logIndex)
        : a.pos.blockNumber < b.pos.blockNumber
          ? -1
          : 1,
    );
}

/** Cộng phiếu từ event. Mọi event phải nằm trong thời gian nhận phiếu, mỗi ví tối đa một phiếu. */
export function recount(
  entries: Decoded[],
  scope: { snapshot: bigint; deadline: bigint; head: bigint },
): GovernorTally & { voters: number } {
  const tally = { against: 0n, for: 0n, abstain: 0n };
  const keys = ["against", "for", "abstain"] as const;
  const voters = new Set<string>();
  for (const { pos, args } of uniqueLogs(entries)) {
    const { voter, support, weight } = args.args;
    const key = keys[Number(support)];
    if (!addressValid(voter) || key === undefined || typeof weight !== "bigint")
      return incomplete("MALFORMED_EVENT", "Event bỏ phiếu thiếu voter, support hoặc weight.");
    if (
      pos.blockNumber <= scope.snapshot ||
      pos.blockNumber > scope.deadline ||
      pos.blockNumber > scope.head
    )
      return mismatch("EVENT_SCOPE", "Có phiếu nằm ngoài thời gian nhận phiếu.");
    if (voters.has(voter.toLowerCase()))
      return mismatch("DUPLICATE_VOTER", "Một ví có nhiều event bỏ phiếu khác nhau.");
    voters.add(voter.toLowerCase());
    tally[key] += weight;
  }
  return { ...tally, voters: voters.size };
}

export async function runGovernorVerification(
  input: GovernorInput,
  request: RpcRequest,
  codec: GovernorCodec,
  options: SessionOptions = {},
): Promise<GovernorResult> {
  const budget = { ...DEFAULT_BUDGET, ...input.budget };
  const { stats, check, rpc, block, call, hasCode, logs } = createSession(request, budget, options);
  let context: GovernorResult["context"];
  let evidence: GovernorEvidence | undefined;
  let calculated: GovernorCalculated | undefined;
  const finish = (
    status: VerificationStatus,
    reason: VerificationFailureReason | undefined,
    message: string,
  ): GovernorResult => ({
    status,
    ...(reason ? { reason } : {}),
    message,
    input,
    context,
    evidence,
    calculated,
    requests: stats.requests,
    processedLogs: stats.logs,
  });
  if (!governorInputValid(input) || !budgetValid(budget))
    return finish(
      "INVALID_INPUT",
      "INVALID_INPUT",
      chainProfile(input.chainId)
        ? "ID, địa chỉ, confirmations hoặc ngân sách không hợp lệ."
        : chainError(input.chainId),
    );

  const address = { governor: input.governor, token: input.govToken, timelock: input.timelock };
  const read = (target: GovernorTarget, name: string, args: readonly unknown[], at: string) =>
    call(
      address[target],
      () => codec.encode(target, name, args),
      (raw) => codec.decode(target, name, raw),
      at,
    );
  /** Log của Governor trong [from, to], chỉ giữ log thuộc proposal đang kiểm. */
  async function events(names: GovernorEvent[], from: bigint, to: bigint): Promise<Decoded[]> {
    const found = await logs(input.governor, [names.map(codec.topic)], from, to, codec.event);
    for (const { pos } of found)
      if (!eq(pos.address, input.governor) || pos.blockNumber < from || pos.blockNumber > to)
        mismatch("EVENT_SCOPE", "RPC trả log ngoài contract hoặc ngoài khoảng block đã hỏi.");
      else if (pos.blockNumber === context!.head && !eq(pos.blockHash, context!.hash))
        incomplete("ANCHOR_CHANGED", "Log thuộc một nhánh khác của block tham chiếu.");
    stats.ranges++;
    stats.through = to;
    options.onProgress?.({ ...stats });
    return found.filter(({ args }) => args.args.proposalId === input.proposalId);
  }
  /** Quét xuôi theo từng khoảng; `done` cho phép dừng sớm khi đã thấy event cần tìm. */
  async function scan(
    names: GovernorEvent[],
    from: bigint,
    to: bigint,
    done: (found: Decoded[]) => boolean = () => false,
  ): Promise<Decoded[]> {
    const found: Decoded[] = [];
    for (let start = from; start <= to && !done(found); start += budget.rangeSize) {
      const end = start + budget.rangeSize - 1n;
      found.push(...(await events(names, start, end < to ? end : to)));
    }
    return uniqueLogs(found);
  }

  try {
    const chainId = uint(await rpc("eth_chainId", []));
    if (chainId !== input.chainId)
      return finish(
        "INVALID_INPUT",
        "WRONG_CHAIN",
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
      token: input.govToken,
      provenance: chainProfile(input.chainId)!.provenance,
    };
    const at = anchor.hash;
    for (const [name, target] of Object.entries(address))
      if (!(await hasCode(target, at)))
        return finish("INVALID_INPUT", "NO_CODE", `Không có bytecode của ${name} tại H.`);
    for (const target of ["token", "timelock"] as const) {
      const linked = await read("governor", target, [], at);
      if (!addressValid(linked) || !eq(linked, address[target]))
        return finish(
          "MISMATCH",
          "PROPOSAL_MISMATCH",
          `Governor đang trỏ tới ${target} khác với cấu hình.`,
        );
    }
    const id = [input.proposalId];
    if (input.proposalId > uint(await read("governor", "proposalCount", [], at))) {
      const now = uint(await read("governor", "proposalCount", [], latest.hash));
      return input.proposalId <= now
        ? finish("INCOMPLETE", "NOT_CONFIRMED", "Proposal chưa đủ block xác nhận tại H.")
        : finish("INVALID_INPUT", "INVALID_INPUT", "Không tồn tại proposal ID này.");
    }

    // --- Storage tại H
    const proposer = await read("governor", "proposalProposer", id, at);
    const snapshot = uint(await read("governor", "proposalSnapshot", id, at));
    const deadline = uint(await read("governor", "proposalDeadline", id, at));
    const details = tuple(await read("governor", "proposalDetails", id, at), 4);
    const stored = tuple(await read("governor", "proposalVotes", id, at), 3).map(uint);
    const contractState = Number(uint(await read("governor", "state", id, at)));
    if (!addressValid(proposer) || typeof details[3] !== "string" || contractState > 7)
      return incomplete("MISSING_DATA", "Storage proposal không hợp lệ.");
    const actions = toActions(details[0], details[1], details[2]);
    evidence = {
      proposer,
      snapshot,
      deadline,
      actions,
      descriptionHash: details[3],
      stored: { against: stored[0]!, for: stored[1]!, abstain: stored[2]! },
      contractState,
    };

    // --- 1. ProposalCreated: nằm ngay trước snapshot, nên quét lùi từ đó
    let created: Decoded[] = [];
    const last = snapshot < head ? snapshot : head;
    for (let end = last; created.length === 0; end -= budget.rangeSize) {
      const start = end >= budget.rangeSize ? end - budget.rangeSize + 1n : 0n;
      created = uniqueLogs(await events(["ProposalCreated"], start, end));
      if (start === 0n) break;
    }
    if (created.length === 0)
      return finish("INCOMPLETE", "MISSING_DATA", "Không tìm thấy event ProposalCreated.");
    if (created.length !== 1)
      return finish("MISMATCH", "PROPOSAL_MISMATCH", "Có nhiều ProposalCreated cho cùng ID.");
    const { pos: createdAt, args: creation } = created[0]!;
    const c = creation.args;
    const createdActions = toActions(c.targets, c.values, c.calldatas);
    if (typeof c.description !== "string" || !addressValid(c.proposer))
      return incomplete("MALFORMED_EVENT", "ProposalCreated thiếu người tạo hoặc mô tả.");
    if (
      !eq(c.proposer, proposer) ||
      uint(c.voteStart) !== snapshot ||
      uint(c.voteEnd) !== deadline ||
      createdActions.length !== actions.length ||
      !createdActions.every((a, i) => sameAction(a, actions[i]!)) ||
      !eq(codec.hashText(c.description), evidence.descriptionHash)
    )
      return finish(
        "MISMATCH",
        "PROPOSAL_MISMATCH",
        "ProposalCreated không khớp proposal trong storage.",
      );
    if (
      (await block(createdAt.blockNumber)).hash.toLowerCase() !== createdAt.blockHash.toLowerCase()
    )
      return finish("INCOMPLETE", "ANCHOR_CHANGED", "Hash block ProposalCreated không khớp.");
    evidence.description = c.description;
    evidence.createdBlock = createdAt.blockNumber;

    // --- 2. Cộng lại phiếu. Sau deadline không thể có phiếu nên không cần quét tiếp.
    const votesEnd = deadline < head ? deadline : head;
    const votes = await scan(["VoteCast", "VoteCastWithParams"], snapshot + 1n, votesEnd);
    const counted = recount(votes, { snapshot, deadline, head });

    if (head <= snapshot)
      return finish(
        "INCOMPLETE",
        "SNAPSHOT_NOT_FINALIZED",
        "Snapshot chưa chốt; chưa thể kiểm phiếu và quorum.",
      );
    // --- 3. Quorum tại snapshot
    evidence.quorum = {
      supply: uint(await read("token", "getPastTotalSupply", [snapshot], at)),
      numerator: uint(await read("governor", "quorumNumerator", [snapshot], at)),
      denominator: uint(await read("governor", "quorumDenominator", [], at)),
      contractQuorum: uint(await read("governor", "quorum", [snapshot], at)),
    };
    const q = evidence.quorum;
    if (q.denominator === 0n) return incomplete("MISSING_DATA", "Mẫu số quorum bằng 0.");
    const quorum = (q.supply * q.numerator) / q.denominator;
    calculated = {
      ...counted,
      participation: counted.for + counted.abstain,
      quorum,
      voteSucceeded: voteSucceeded(counted, quorum),
    };
    if (
      counted.for !== evidence.stored.for ||
      counted.against !== evidence.stored.against ||
      counted.abstain !== evidence.stored.abstain ||
      counted.for + counted.against + counted.abstain > q.supply
    )
      return finish(
        "MISMATCH",
        "TALLY_MISMATCH",
        "Phiếu cộng từ event không khớp storage hoặc vượt tổng cung tại snapshot.",
      );
    if (quorum !== q.contractQuorum)
      return finish("MISMATCH", "QUORUM_MISMATCH", "Quorum tính lại không khớp contract.");

    // --- 4. Kết quả: phiếu quyết định thắng hay thua, event quyết định đã đi tới bước nào
    const S = GOVERNOR_STATE;
    const wrongState = () =>
      finish("MISMATCH", "STATE_MISMATCH", "Trạng thái tính lại không khớp contract.");
    if (contractState === S.Canceled) {
      const found = await scan(
        ["ProposalCanceled"],
        createdAt.blockNumber,
        head,
        (f) => f.length > 0,
      );
      if (!found[0])
        return finish(
          "INCOMPLETE",
          "MISSING_DATA",
          "Contract báo Canceled nhưng không có ProposalCanceled; lệnh có thể đã bị hủy ngoài Governor.",
        );
      evidence.canceledTx = found[0].pos.transactionHash;
    } else {
      const expected =
        head <= deadline
          ? [S.Active]
          : calculated.voteSucceeded
            ? [S.Succeeded, S.Queued, S.Executed]
            : [S.Defeated];
      if (!(expected as number[]).includes(contractState)) return wrongState();
    }
    if (contractState === S.Queued || contractState === S.Executed) {
      const target = contractState === S.Queued ? "ProposalQueued" : "ProposalExecuted";
      const life = await scan(["ProposalQueued", "ProposalExecuted"], deadline + 1n, head, (f) =>
        f.some((e) => e.args.name === target),
      );
      const queued = life.find((e) => e.args.name === "ProposalQueued");
      const executed = life.find((e) => e.args.name === "ProposalExecuted");
      evidence.queuedTx = queued?.pos.transactionHash;
      if (!queued || (contractState === S.Queued && executed)) return wrongState();
      // --- 5. Thực thi: hành động chạy thật phải đúng thứ đã bỏ phiếu
      if (contractState === S.Executed) {
        if (!executed)
          return finish(
            "INCOMPLETE",
            "MISSING_DATA",
            "Contract báo Executed nhưng không có ProposalExecuted; lệnh có thể đã chạy ngoài Governor.",
          );
        evidence.executedTx = executed.pos.transactionHash;
        const operation = await read(
          "timelock",
          "hashOperationBatch",
          [
            actions.map((a) => a.target),
            actions.map((a) => a.value),
            actions.map((a) => a.data),
            `0x${"0".repeat(64)}`,
            timelockSalt(input.governor, evidence.descriptionHash),
          ],
          at,
        );
        const { blockNumber } = executed.pos;
        const calls = uniqueLogs(
          await logs(
            input.timelock,
            [codec.topic("CallExecuted"), operation],
            blockNumber,
            blockNumber,
            codec.event,
          ),
        );
        const matches = calls.every(({ pos, args }, i) => {
          const { index, target: to, value, data } = args.args;
          const wanted = actions[i];
          return (
            eq(pos.address, input.timelock) &&
            eq(pos.transactionHash, executed.pos.transactionHash) &&
            index === BigInt(i) &&
            wanted !== undefined &&
            sameAction({ target: String(to), value: uint(value), data: String(data) }, wanted)
          );
        });
        calculated.executedActions = calls.length;
        if (calls.length !== actions.length || !matches)
          return finish(
            "MISMATCH",
            "EXECUTION_MISMATCH",
            "Hành động Timelock đã chạy không khớp hành động được bỏ phiếu.",
          );
      }
    }

    const final = await block(head);
    check();
    context.checkedAt = new Date().toISOString();
    context.anchorStable = eq(final.hash, context.hash);
    if (!context.anchorStable)
      return finish("INCOMPLETE", "ANCHOR_CHANGED", "Block tham chiếu không ổn định.");
    return finish(
      "VERIFIED",
      undefined,
      "Event, storage và kết quả khớp nhau tại block tham chiếu; không phải chứng nhận audit.",
    );
  } catch (err) {
    if (err instanceof VerificationProblem) return finish(err.status, err.reason, err.message);
    return finish(
      "INCOMPLETE",
      "MISSING_DATA",
      "Dữ liệu không hợp lệ; chưa thể hoàn tất kiểm chứng.",
    );
  }
}
