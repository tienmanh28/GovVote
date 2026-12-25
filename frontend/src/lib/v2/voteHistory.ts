// Đọc lịch sử phiếu từ indexer. Indexer chỉ là bản sao tiện xem: dữ liệu sai dạng, cũ, chậm hoặc của
// hệ khác đều bị coi là không có, và trang hiện như khi chưa đặt indexer. Verify không dùng file này.
import { getAddress, type Address, type Hex } from "viem";

export const HISTORY_TIMEOUT_MS = 4_000;
/** Indexer cron 5 phút một lần: quá ba lượt không cập nhật là đã hỏng. */
export const MAX_AGE_MS = 15 * 60_000;
/** 64 block chờ xác nhận cộng khoảng một giờ trễ; chậm hơn nữa thì không hiện. */
export const MAX_LAG_BLOCKS = 364n;

export type IndexedVote = {
  blockNumber: number;
  logIndex: number;
  txHash: Hex;
  voter: Address;
  support: 0 | 1 | 2;
  weight: bigint;
  reason: string;
};
export type VotePage = { items: IndexedVote[]; nextCursor: string | null; lastBlock: bigint };
export type Expected = {
  chainId: number;
  governor: Address;
  proposalId: bigint;
  latest: bigint;
  now: number;
};

const natural = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const matches = (v: unknown, pattern: RegExp): v is string =>
  typeof v === "string" && pattern.test(v);
function ensure(ok: unknown): asserts ok {
  if (!ok) throw new Error("INDEXER_UNUSABLE");
}

/** Kiểm cả trang; một dòng sai là bỏ cả trang. */
export function parseVotePage(body: unknown, expected: Expected): VotePage {
  const b = body as { items?: unknown; nextCursor?: unknown; sync?: Record<string, unknown> };
  const sync = b?.sync;
  ensure(sync && Array.isArray(b.items));
  ensure(sync.chainId === expected.chainId);
  ensure(matches(sync.governor, /^0x[0-9a-f]{40}$/));
  ensure(sync.governor === expected.governor.toLowerCase());
  ensure(sync.error === null && natural(sync.lastBlock) && natural(sync.updatedAt));
  ensure(expected.now - sync.updatedAt <= MAX_AGE_MS);
  const lastBlock = BigInt(sync.lastBlock);
  ensure(expected.latest - lastBlock <= MAX_LAG_BLOCKS);
  ensure(b.nextCursor === null || matches(b.nextCursor, /^[0-9]+:[0-9]+$/));
  const items = b.items.map((raw: Record<string, unknown>): IndexedVote => {
    ensure(raw?.proposalId === expected.proposalId.toString());
    ensure(natural(raw.blockNumber) && natural(raw.logIndex));
    ensure(matches(raw.txHash, /^0x[0-9a-f]{64}$/) && matches(raw.voter, /^0x[0-9a-f]{40}$/));
    ensure(raw.support === 0 || raw.support === 1 || raw.support === 2);
    ensure(matches(raw.weight, /^[0-9]{1,78}$/) && typeof raw.reason === "string");
    return {
      blockNumber: raw.blockNumber,
      logIndex: raw.logIndex,
      txHash: raw.txHash as Hex,
      voter: getAddress(raw.voter),
      support: raw.support,
      weight: BigInt(raw.weight),
      reason: raw.reason,
    };
  });
  return { items, nextCursor: b.nextCursor, lastBlock };
}

export async function fetchVotePage(
  baseUrl: string,
  cursor: string | null,
  expected: Expected,
  signal?: AbortSignal,
): Promise<VotePage> {
  const url = `${baseUrl}/v1/proposals/${expected.proposalId}/votes${cursor ? `?cursor=${cursor}` : ""}`;
  const timeout = AbortSignal.timeout(HISTORY_TIMEOUT_MS);
  const response = await fetch(url, {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  ensure(response.ok);
  return parseVotePage(await response.json(), expected);
}
