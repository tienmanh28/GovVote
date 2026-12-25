import { describe, expect, test } from "vitest";
import { getAddress } from "viem";
import { MAX_AGE_MS, MAX_LAG_BLOCKS, parseVotePage } from "../src/lib/v2/voteHistory.ts";
import { parseEnv } from "../src/config.ts";
import { configuredIndexerUrls, securityHeaders } from "../src/lib/securityPolicy.ts";

const GOVERNOR = "0x00000000000000000000000000000000000000A1";
const expected = {
  chainId: 31337,
  governor: GOVERNOR,
  proposalId: 7n,
  latest: 1000n,
  now: 5e9,
} as const;
const vote = {
  blockNumber: 900,
  logIndex: 0,
  txHash: `0x${"a".repeat(64)}`,
  proposalId: "7",
  voter: `0x${"b".repeat(40)}`,
  support: 1,
  weight: "5000000000000000000",
  reason: "<b>đồng ý</b>",
};
const sync = {
  chainId: 31337,
  governor: GOVERNOR.toLowerCase(),
  lastBlock: 936,
  head: 1000,
  updatedAt: 5e9,
  error: null as string | null,
};
const body = (s: object = {}, v: object = {}) => ({
  items: [{ ...vote, ...v }],
  nextCursor: "900:0",
  sync: { ...sync, ...s },
});

describe("lịch sử phiếu từ indexer", () => {
  test("trang hợp lệ: số thành bigint, địa chỉ có checksum, lý do giữ nguyên văn", () => {
    const page = parseVotePage(body(), expected);
    expect(page.lastBlock).toBe(936n);
    expect(page.nextCursor).toBe("900:0");
    expect(page.items[0]!.weight).toBe(5n * 10n ** 18n);
    expect(page.items[0]!.voter).toBe(getAddress(vote.voter));
    expect(page.items[0]!.reason).toBe("<b>đồng ý</b>");
  });
  test.each([
    ["chain khác", { chainId: 1 }],
    ["Governor khác", { governor: `0x${"c".repeat(40)}` }],
    ["indexer đang lỗi", { error: "RPC_OR_DB_FAILURE" }],
    ["chưa index block nào", { lastBlock: null }],
    ["cron đã dừng", { updatedAt: 5e9 - MAX_AGE_MS - 1 }],
    ["chậm quá nhiều block", { lastBlock: Number(1000n - MAX_LAG_BLOCKS - 1n) }],
  ])("%s thì không dùng", (_name, change) => {
    expect(() => parseVotePage(body(change), expected)).toThrow("INDEXER_UNUSABLE");
  });
  test.each([
    ["proposal khác", { proposalId: "8" }],
    ["support lạ", { support: 3 }],
    ["weight không phải số", { weight: "1e18" }],
    ["địa chỉ hỏng", { voter: "0x123" }],
    ["tx hash hỏng", { txHash: "javascript:alert(1)" }],
    ["reason không phải chuỗi", { reason: null }],
  ])("dòng có %s thì bỏ cả trang", (_name, change) => {
    expect(() => parseVotePage(body({}, change), expected)).toThrow("INDEXER_UNUSABLE");
  });
  test("thân trả về không đúng dạng", () => {
    for (const bad of [null, {}, [], { items: [], sync: null }, "x"])
      expect(() => parseVotePage(bad, expected)).toThrow();
  });
});

describe("VITE_INDEXER_URL", () => {
  const env = {
    VITE_GOV_VOTE: `0x${"1".repeat(40)}`,
    VITE_GOV_TOKEN: `0x${"2".repeat(40)}`,
  };
  test("không đặt thì cấu hình và CSP như cũ", () => {
    const parsed = parseEnv(env);
    expect(parsed.ok && parsed.config.indexerUrl).toBeUndefined();
    expect(configuredIndexerUrls({})).toEqual([]);
  });
  test("có đặt thì bỏ dấu / cuối, CSP thêm đúng origin", () => {
    const set = { ...env, VITE_INDEXER_URL: "https://api.example.workers.dev/" };
    const parsed = parseEnv(set);
    expect(parsed.ok && parsed.config.indexerUrl).toBe("https://api.example.workers.dev");
    expect(securityHeaders(configuredIndexerUrls(set))["Content-Security-Policy"]).toContain(
      "connect-src 'self' https://api.example.workers.dev;",
    );
  });
  test("địa chỉ sai thì báo lỗi cấu hình", () => {
    for (const url of ["ftp://x", "abc", "https://user:pw@x.dev"])
      expect(parseEnv({ ...env, VITE_INDEXER_URL: url }).ok).toBe(false);
  });
});
