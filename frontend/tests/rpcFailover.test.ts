// Lỗi nào khiến web đổi RPC: endpoint chết thì có, RPC chỉ từ chối khoảng eth_getLogs thì không.
import { afterEach, describe, expect, it, vi } from "vitest";
import { getPublicClient } from "wagmi/actions";
import { makeWagmiConfig } from "../src/config.ts";

const config = {
  rpcUrl: "https://rpc.invalid",
  chainId: 11155111,
  govToken: "0x0000000000000000000000000000000000000001",
  govVote: "0x0000000000000000000000000000000000000002",
} as const;

function client(onFailure: () => void) {
  vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
    const { id } = JSON.parse(init.body) as { id: number };
    return new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        id,
        error: { code: 35, message: "ranges over 100 blocks are not supported on free plan" },
      }),
      { status: 400, headers: { "content-type": "application/json" } },
    );
  });
  return getPublicClient(makeWagmiConfig(config, onFailure))!;
}

afterEach(() => vi.unstubAllGlobals());

describe("đổi RPC khi lỗi", () => {
  it("eth_getLogs bị từ chối: báo lỗi cho nơi gọi, không đổi endpoint", async () => {
    const onFailure = vi.fn();
    await expect(client(onFailure).getLogs({ fromBlock: 1n, toBlock: 10_000n })).rejects.toThrow();
    expect(onFailure).not.toHaveBeenCalled();
  });

  it("lệnh đọc khác lỗi: đổi endpoint", async () => {
    const onFailure = vi.fn();
    await expect(client(onFailure).getBlockNumber({ cacheTime: 0 })).rejects.toThrow();
    expect(onFailure).toHaveBeenCalled();
  });
});
