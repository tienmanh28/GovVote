// Phiên đọc RPC có ngân sách (số request, số log, thời gian), dùng chung cho Verify của v1 và v2.
// Chỉ đọc: mọi phép đọc state ghim theo blockHash, mọi log phải có vị trí hợp lệ.
import { addressValid, hashValid } from "./core.ts";
import { rangeSizer, readRanges } from "./logRange.ts";
import type {
  LogPosition,
  VerificationBudget,
  VerificationFailureReason,
  VerificationStatus,
} from "./core.ts";
export type RpcRequest = (
  method: string,
  params: unknown[],
  signal?: AbortSignal,
) => Promise<unknown>;
export type VerificationProgress = {
  requests: number;
  ranges: number;
  logs: number;
  through?: bigint;
  head?: bigint;
};
export const DEFAULT_BUDGET: VerificationBudget = {
  maxRequests: 200,
  maxLogs: 50000,
  maxDurationMs: 60000,
  rangeSize: 10000n,
  retries: 1,
  requestTimeoutMs: 8000,
};
export class VerificationProblem extends Error {
  constructor(
    public status: VerificationStatus,
    public reason: VerificationFailureReason,
    message: string,
  ) {
    super(message);
  }
}
// Tách lỗi JSON-RPC khỏi lỗi mạng để không coi việc từ chối EIP-1898 là kết quả hợp lệ.
export class RpcResponseError extends Error {
  constructor(public readonly code?: number) {
    super("RPC returned error");
  }
}
/** RPC từ chối một khoảng nhiều block: nơi đọc theo khúc thu nhỏ rồi thử lại; hết lượt thì là RPC_ERROR. */
export class RangeRejected extends VerificationProblem {
  constructor() {
    super("RPC_ERROR", "RPC_FAILURE", "RPC từ chối đọc log theo khoảng block; vui lòng thử lại.");
  }
}
const multiBlockLogs = (method: string, params: unknown[]) => {
  if (method !== "eth_getLogs") return false;
  const f = params[0] as { fromBlock?: unknown; toBlock?: unknown };
  return f.fromBlock !== f.toBlock;
};
// Hash xác định đúng một state dù RPC load balancer chuyển request sang node khác.
const stateBlock = (hash: string) => ({ blockHash: hash, requireCanonical: true });
export const incomplete = (reason: VerificationFailureReason, message: string): never => {
  throw new VerificationProblem("INCOMPLETE", reason, message);
};
export function object(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v))
    return incomplete("MISSING_DATA", "RPC không trả đối tượng bắt buộc.");
  return v as Record<string, unknown>;
}
export function uint(v: unknown): bigint {
  if (typeof v === "bigint" && v >= 0n && v < 2n ** 256n) return v;
  if (typeof v === "number" && Number.isSafeInteger(v) && v >= 0) return BigInt(v);
  if (typeof v === "string" && /^0x[0-9a-f]+$/i.test(v)) {
    const n = BigInt(v);
    if (n < 2n ** 256n) return n;
  }
  return incomplete("MISSING_DATA", "Thiếu số nguyên hợp lệ trong dữ liệu RPC.");
}
const hex = (n: bigint) => `0x${n.toString(16)}`;
function position(raw: Record<string, unknown>): LogPosition {
  if (raw.removed === true)
    return incomplete("ANCHOR_CHANGED", "RPC trả log đã bị loại khỏi chain.");
  if (!addressValid(raw.address) || !hashValid(raw.blockHash) || !hashValid(raw.transactionHash))
    return incomplete("MALFORMED_EVENT", "Log thiếu address/hash hợp lệ.");
  return {
    address: raw.address,
    blockHash: raw.blockHash,
    transactionHash: raw.transactionHash,
    blockNumber: uint(raw.blockNumber),
    transactionIndex: uint(raw.transactionIndex),
    logIndex: uint(raw.logIndex),
  };
}
export function budgetValid(b: VerificationBudget): boolean {
  return (
    [b.maxRequests, b.maxLogs, b.maxDurationMs, b.requestTimeoutMs].every(
      (n) => Number.isSafeInteger(n) && n > 0,
    ) &&
    Number.isSafeInteger(b.retries) &&
    b.retries >= 0 &&
    b.retries <= 3 &&
    typeof b.rangeSize === "bigint" &&
    b.rangeSize >= 1n &&
    b.rangeSize <= 10000n
  );
}
export type SessionOptions = {
  signal?: AbortSignal;
  onProgress?: (p: VerificationProgress) => void;
};
export function createSession(
  request: RpcRequest,
  budget: VerificationBudget,
  options: SessionOptions,
) {
  const start = Date.now();
  // Số liệu tiến độ; runner cập nhật head, ranges và through.
  const stats: VerificationProgress = { requests: 0, ranges: 0, logs: 0 };
  const sizer = rangeSizer(budget.rangeSize);
  function check() {
    if (options.signal?.aborted) incomplete("CANCELLED", "Lần kiểm chứng đã bị hủy.");
    if (Date.now() - start >= budget.maxDurationMs)
      incomplete("RESOURCE_LIMIT", "Đã hết ngân sách thời gian.");
  }
  async function rpc(method: string, params: unknown[]): Promise<unknown> {
    for (let attempt = 0; ; attempt++) {
      check();
      if (stats.requests >= budget.maxRequests)
        incomplete("RESOURCE_LIMIT", "Đã hết ngân sách RPC requests.");
      stats.requests++;
      options.onProgress?.({ ...stats });
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      let abort: (() => void) | undefined;
      const remaining = budget.maxDurationMs - (Date.now() - start);
      try {
        return await Promise.race([
          request(method, params, controller.signal),
          new Promise<never>((_, reject) => {
            timer = setTimeout(
              () => {
                controller.abort();
                reject(
                  new VerificationProblem(
                    remaining <= budget.requestTimeoutMs ? "INCOMPLETE" : "RPC_ERROR",
                    remaining <= budget.requestTimeoutMs ? "RESOURCE_LIMIT" : "RPC_TIMEOUT",
                    remaining <= budget.requestTimeoutMs
                      ? "Đã hết ngân sách thời gian."
                      : "RPC quá thời gian phản hồi.",
                  ),
                );
              },
              Math.min(remaining, budget.requestTimeoutMs),
            );
            abort = () => {
              controller.abort();
              reject(
                new VerificationProblem("INCOMPLETE", "CANCELLED", "Lần kiểm chứng đã bị hủy."),
              );
            };
            options.signal?.addEventListener("abort", abort, { once: true });
          }),
        ]);
      } catch (err) {
        if (err instanceof VerificationProblem && err.status === "INCOMPLETE") throw err;
        if (err instanceof RpcResponseError && (method === "eth_call" || method === "eth_getCode"))
          return incomplete(
            "MISSING_DATA",
            err.code === -32601 || err.code === -32602
              ? "RPC không hỗ trợ đọc state theo blockHash (EIP-1898); không quay về số block."
              : "RPC từ chối đọc state theo blockHash (EIP-1898), hash có thể không khả dụng; không quay về số block.",
          );
        // Gọi lại đúng khoảng đó vô ích nếu nó quá rộng: báo cho nơi đọc theo khúc chia nhỏ ngay.
        if (err instanceof RpcResponseError && multiBlockLogs(method, params))
          throw new RangeRejected();
        if (attempt >= budget.retries)
          throw err instanceof VerificationProblem
            ? err
            : new VerificationProblem(
                "RPC_ERROR",
                "RPC_FAILURE",
                `Không đọc được RPC (${method}); vui lòng thử lại.`,
              );
      } finally {
        if (timer !== undefined) clearTimeout(timer);
        if (abort) options.signal?.removeEventListener("abort", abort);
      }
    }
  }
  async function block(n: bigint | "latest") {
    const b = object(await rpc("eth_getBlockByNumber", [n === "latest" ? n : hex(n), false]));
    if (!hashValid(b.hash)) return incomplete("MISSING_DATA", "Không đọc được hash block.");
    const number = uint(b.number);
    if (n !== "latest" && number !== n)
      return incomplete("ANCHOR_CHANGED", "RPC trả sai block tham chiếu.");
    return { number, hash: b.hash };
  }
  /** eth_call tại đúng một block; encode/decode do adapter của runner cung cấp. */
  async function call(
    address: string,
    encode: () => string,
    decode: (raw: string) => unknown,
    at: string,
  ): Promise<unknown> {
    let data: string;
    try {
      data = encode();
    } catch {
      return incomplete("MISSING_DATA", "ABI không hỗ trợ hàm bắt buộc.");
    }
    const raw = await rpc("eth_call", [{ to: address, data }, stateBlock(at)]);
    if (typeof raw !== "string") return incomplete("MISSING_DATA", "RPC thiếu kết quả eth_call.");
    try {
      return decode(raw);
    } catch {
      return incomplete("MISSING_DATA", "Không giải mã được dữ liệu contract theo ABI.");
    }
  }
  async function hasCode(address: string, at: string): Promise<boolean> {
    const code = await rpc("eth_getCode", [address, stateBlock(at)]);
    return typeof code === "string" && /^0x(?:[0-9a-f]{2})+$/i.test(code);
  }
  /** Đọc log theo khoảng block; log sai vị trí hoặc không giải mã được thì dừng, không bỏ qua. */
  async function logs<T>(
    address: string,
    topics: unknown[],
    from: bigint,
    to: bigint,
    decode: (log: Record<string, unknown>) => T,
  ): Promise<{ pos: LogPosition; args: T }[]> {
    const raw = await rpc("eth_getLogs", [
      { address, topics, fromBlock: hex(from), toBlock: hex(to) },
    ]);
    if (!Array.isArray(raw)) return incomplete("MISSING_DATA", "RPC không trả danh sách logs.");
    if (stats.logs + raw.length > budget.maxLogs)
      return incomplete("RESOURCE_LIMIT", "Đã vượt ngân sách số logs.");
    stats.logs += raw.length;
    return raw.map((entry: unknown) => {
      check();
      const l = object(entry);
      const pos = position(l);
      try {
        return { pos, args: decode(l) };
      } catch {
        return incomplete(
          "MALFORMED_EVENT",
          "Event không giải mã được theo ABI; không bỏ qua log.",
        );
      }
    });
  }
  /** Như `logs` nhưng tự chia khoảng theo giới hạn của RPC; mỗi phần tử là một khúc đã đọc trọn. */
  function logRanges<T>(
    address: string,
    topics: unknown[],
    from: bigint,
    to: bigint,
    decode: (log: Record<string, unknown>) => T,
    backward = false,
  ) {
    return readRanges(
      from,
      to,
      sizer,
      (a, b) => logs(address, topics, a, b, decode),
      (error) => error instanceof RangeRejected,
      backward,
    );
  }
  return { stats, check, rpc, block, call, hasCode, logs, logRanges };
}
