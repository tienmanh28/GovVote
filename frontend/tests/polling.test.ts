// Chu kỳ hỏi block phải theo mạng: nhanh trên Anvil, thưa trên RPC công khai.
import { describe, expect, it } from "vitest";
import { makeWagmiConfig, pollingInterval, type AppConfig } from "../src/config.ts";

const cfg = (chainId: number): AppConfig => ({
  chainId,
  rpcUrl: "http://127.0.0.1:1",
  govVote: "0x0000000000000000000000000000000000000001",
  govToken: "0x0000000000000000000000000000000000000002",
});

describe("pollingInterval", () => {
  it("Anvil hỏi mỗi giây, Sepolia mỗi 6 giây", () => {
    expect(pollingInterval(31337)).toBe(1_000);
    expect(pollingInterval(11155111)).toBe(6_000);
  });
  it.each([31337, 11155111])("client của chain %i dùng đúng chu kỳ", (chainId) => {
    expect(makeWagmiConfig(cfg(chainId)).getClient().pollingInterval).toBe(
      pollingInterval(chainId),
    );
  });
  it("từ chối chain ngoài danh sách", () => {
    expect(() => pollingInterval(1)).toThrow();
  });
});
