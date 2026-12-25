// Giải mã log của Governor và Timelock thành câu lệnh ghi D1. ABI lấy từ file sinh tự động của web.
import { decodeEventLog, encodeEventTopics, type Abi, type Hex } from "viem";
import { governorAbi } from "../../frontend/src/abi/governor.ts";
import { timelockAbi } from "../../frontend/src/abi/timelock.ts";

const GOVERNOR_EVENTS = [
  "ProposalCreated",
  "VoteCast",
  "VoteCastWithParams",
  "ProposalQueued",
  "ProposalExecuted",
  "ProposalCanceled",
];
const topic = (abi: Abi, eventName: string) =>
  encodeEventTopics({ abi, eventName } as never)[0] as Hex;
/** topic0 của mọi event cần đọc, dùng cho một lần eth_getLogs trên cả hai contract. */
export const TOPICS: Hex[] = [
  ...GOVERNOR_EVENTS.map((name) => topic(governorAbi as Abi, name)),
  topic(timelockAbi as Abi, "CallExecuted"),
];

export type RawLog = {
  address: string;
  topics: Hex[];
  data: Hex;
  blockNumber: Hex;
  logIndex: Hex;
  transactionHash: string;
  removed?: boolean;
};
export type Contracts = { governor: string; timelock: string };

/** Ném lỗi nếu log không giải mã được: bỏ qua âm thầm sẽ làm lịch sử thiếu mà không ai biết. */
export function toStatement(db: D1Database, log: RawLog, contracts: Contracts) {
  const from = log.address.toLowerCase();
  if (from !== contracts.governor && from !== contracts.timelock) throw new Error("BAD_LOG");
  const abi = (from === contracts.governor ? governorAbi : timelockAbi) as Abi;
  const event = decodeEventLog({
    abi,
    topics: log.topics as [Hex],
    data: log.data,
    strict: true,
  }) as unknown as { eventName: string; args: Record<string, any> };
  const a = event.args;
  const pos = [Number(log.blockNumber), Number(log.logIndex), log.transactionHash.toLowerCase()];
  const insert = (table: string, values: unknown[]) =>
    db
      .prepare(
        `INSERT OR IGNORE INTO ${table} VALUES (${[...pos, ...values].map(() => "?").join(",")})`,
      )
      .bind(...pos, ...values);
  switch (event.eventName) {
    case "ProposalCreated":
      return insert("proposals", [
        String(a.proposalId),
        a.proposer.toLowerCase(),
        a.description,
        JSON.stringify(
          (a.targets as string[]).map((target, i) => ({
            target: target.toLowerCase(),
            value: String(a.values[i]),
            data: a.calldatas[i],
          })),
        ),
        String(a.voteStart),
        String(a.voteEnd),
      ]);
    case "VoteCast":
    case "VoteCastWithParams":
      return insert("votes", [
        String(a.proposalId),
        a.voter.toLowerCase(),
        Number(a.support),
        String(a.weight),
        a.reason,
      ]);
    case "ProposalQueued":
      return insert("lifecycle", [String(a.proposalId), "queued", String(a.etaSeconds)]);
    case "ProposalExecuted":
      return insert("lifecycle", [String(a.proposalId), "executed", null]);
    case "ProposalCanceled":
      return insert("lifecycle", [String(a.proposalId), "canceled", null]);
    case "CallExecuted":
      return insert("executions", [
        a.id,
        Number(a.index),
        a.target.toLowerCase(),
        String(a.value),
        a.data,
      ]);
    default:
      throw new Error("BAD_LOG");
  }
}
