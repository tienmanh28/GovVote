// Một lượt cron: đọc tiếp từ block đã lưu tới (đầu chain - 64), ghi từng khúc cùng con trỏ trong một batch.
import { rangeSizer, readRanges } from "../../shared/verification/logRange.ts";
import { RpcResponseError, type RpcRequest } from "../../shared/verification/session.ts";
import type { Config } from "./config.ts";
import { TOPICS, toStatement, type RawLog } from "./events.ts";

/** Chỉ lưu block đã có đủ chừng này block xác nhận phía sau. */
export const CONFIRMATIONS = 64n;
// Các trần dưới đây giữ mỗi lượt trong giới hạn gói Free: 50 subrequest và 10 ms CPU.
export const MAX_CHUNKS = 10;
export const MAX_LOGS_PER_RUN = 100;
/** Đọc lại chừng này block nếu hash của con trỏ đổi (reorg sâu hơn 64 block). */
export const REWIND = 256n;
const TABLES = ["proposals", "votes", "lifecycle", "executions"];

type SyncRow = { identity: string; last_block: number; last_hash: string | null };
export type SyncResult = { lastBlock?: bigint; logs: number; error?: string };

const hex = (n: bigint) => `0x${n.toString(16)}`;

async function blockAt(rpc: RpcRequest, at: bigint | "latest") {
  const block = (await rpc("eth_getBlockByNumber", [
    at === "latest" ? at : hex(at),
    false,
  ])) as { number?: string; hash?: string } | null;
  if (!block?.number || !block.hash) throw new Error("MISSING_BLOCK");
  return { number: BigInt(block.number), hash: block.hash };
}

/** Ghi lỗi để /v1/health báo ra; không đụng tới con trỏ đã lưu. */
export async function recordError(db: D1Database, error: string) {
  await db
    .prepare(
      `INSERT INTO sync (id, identity, last_block, updated_at, error) VALUES (1, '', 0, ?, ?)
       ON CONFLICT(id) DO UPDATE SET error = excluded.error, updated_at = excluded.updated_at`,
    )
    .bind(Date.now(), error)
    .run();
}

export async function sync(db: D1Database, config: Config, rpc: RpcRequest): Promise<SyncResult> {
  const identity = [config.chainId, config.governor, config.timelock, config.startBlock].join(":");
  let logs = 0;
  try {
    const row = await db.prepare("SELECT * FROM sync WHERE id = 1").first<SyncRow>();
    // Dữ liệu của cấu hình khác thì không trộn vào: Owner phải xóa database hoặc trả cấu hình cũ.
    if (row?.identity && row.identity !== identity) throw new Error("CONFIG_CHANGED");
    if (BigInt((await rpc("eth_chainId", [])) as string) !== config.chainId)
      throw new Error("WRONG_CHAIN");

    const head = (await blockAt(rpc, "latest")).number;
    const safe = head - CONFIRMATIONS;
    const floor = config.startBlock - 1n;
    let last = row?.identity ? BigInt(row.last_block) : floor;

    const save = (block: bigint, hash: string | null) =>
      db
        .prepare(
          `INSERT INTO sync (id, identity, last_block, last_hash, head, updated_at, error)
           VALUES (1, ?, ?, ?, ?, ?, NULL)
           ON CONFLICT(id) DO UPDATE SET identity = excluded.identity, last_block = excluded.last_block,
             last_hash = excluded.last_hash, head = excluded.head, updated_at = excluded.updated_at,
             error = NULL`,
        )
        .bind(identity, Number(block), hash, Number(head), Date.now());

    let hash = row?.identity ? row.last_hash : null;
    if (hash && (await blockAt(rpc, last)).hash !== hash) {
      last = last - REWIND > floor ? last - REWIND : floor;
      hash = null;
      await db.batch([
        ...TABLES.map((t) =>
          db.prepare(`DELETE FROM ${t} WHERE block_number > ?`).bind(Number(last)),
        ),
        save(last, hash),
      ]);
    }
    if (safe <= last) {
      await save(last, hash).run();
      return { lastBlock: last, logs };
    }

    const read = async (from: bigint, to: bigint) => {
      const result = (await rpc("eth_getLogs", [
        {
          address: [config.governor, config.timelock],
          topics: [TOPICS],
          fromBlock: hex(from),
          toBlock: hex(to),
        },
      ])) as RawLog[];
      if (!Array.isArray(result)) throw new Error("BAD_LOG");
      // Quá nhiều log để giải mã trong 10 ms CPU: chia nhỏ khoảng như khi RPC từ chối.
      if (result.length > MAX_LOGS_PER_RUN && from < to) throw new RpcResponseError();
      for (const log of result)
        if (log.removed || BigInt(log.blockNumber) < from || BigInt(log.blockNumber) > to)
          throw new Error("BAD_LOG");
      return result;
    };
    let chunks = 0;
    for await (const { to, value } of readRanges(
      last + 1n,
      safe,
      rangeSizer(config.logRange),
      read,
      (error) => error instanceof RpcResponseError,
    )) {
      const end = await blockAt(rpc, to);
      // Một batch là một transaction: hoặc ghi cả event lẫn con trỏ, hoặc không ghi gì.
      await db.batch([...value.map((log) => toStatement(db, log, config)), save(to, end.hash)]);
      last = to;
      logs += value.length;
      if (++chunks >= MAX_CHUNKS || logs >= MAX_LOGS_PER_RUN) break;
    }
    return { lastBlock: last, logs };
  } catch (err) {
    // Chỉ lưu mã lỗi cố định: thông báo của RPC có thể chứa URL.
    const code =
      err instanceof Error && /^[A-Z_]+$/.test(err.message) ? err.message : "RPC_OR_DB_FAILURE";
    await recordError(db, code);
    return { logs, error: code };
  }
}
