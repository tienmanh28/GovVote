// RPC và ví giả dùng chung cho các bộ test giao diện: trả lời chậm, lệch nhau, số liệu phụ thuộc block được hỏi.
import type { Page } from "@playwright/test";
import { decodeFunctionData, encodeFunctionResult } from "viem";
import { loadEnv } from "vite";
import { govTokenAbi } from "../src/abi/govToken.ts";
import { govVoteAbi } from "../src/abi/govVote.ts";

const TOKEN = loadEnv("production", process.cwd(), "VITE_").VITE_GOV_TOKEN!;
export const ALICE = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const GOV = 10n ** 18n;
const CREATED = 85n;
export const SNAPSHOT = 100n;
const DEADLINE = 7300n;

export type Chain = { block: bigint; fail: boolean; hangCalls: boolean };

/** Mọi con số đều phụ thuộc block được hỏi: nếu trang trộn dữ liệu của hai block, test nhìn ra ngay. */
function answer(name: string, block: bigint): unknown {
  switch (name) {
    case "token":
      return TOKEN;
    case "delegates":
      return ALICE;
    case "proposalCount":
      return 1n;
    case "proposalThreshold":
      return 1n * GOV;
    case "MAX_TITLE_BYTES":
      return 100n;
    case "MAX_DESCRIPTION_BYTES":
      return 1000n;
    case "quorumBps":
      return 1000n;
    case "totalSupply":
      return 1_000_000n * GOV;
    case "state":
      return block <= SNAPSHOT ? 0 : 1;
    case "hasVoted":
      return false;
    case "getProposal":
      return {
        proposer: ALICE,
        title: "Proposal thử làm mới",
        description: "Mô tả dài.\n".repeat(12),
        createdBlock: CREATED,
        snapshotBlock: SNAPSHOT,
        deadlineBlock: DEADLINE,
        forVotes: block * GOV,
        againstVotes: 0n,
      };
    default:
      // balanceOf, getVotes, getPastVotes, quorumVotes, getVotingPowerAt
      return block * GOV;
  }
}

export async function mockChain(
  page: Page,
  block: bigint,
  { wallet = true }: { wallet?: boolean } = {},
): Promise<Chain> {
  const c: Chain = { block, fail: false, hangCalls: false };
  let n = 0;
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === "127.0.0.1" && url.port === "4173") return route.continue();
    const reply = async (r: { id: number; method: string; params?: unknown[] }) => {
      const wrap = (result: unknown) => ({ jsonrpc: "2.0", id: r.id, result });
      if (r.method === "eth_chainId") return wrap("0x7a69");
      if (r.method === "eth_getCode") return wrap("0x6000");
      if (r.method === "eth_blockNumber") return wrap(`0x${c.block.toString(16)}`);
      if (r.method !== "eth_call") throw new Error(`RPC không được phép: ${r.method}`);
      if (c.fail)
        return { jsonrpc: "2.0", id: r.id, error: { code: -32000, message: "RPC gián đoạn" } };
      const [call, tag] = r.params as [{ to: string; data: `0x${string}` }, string];
      const abi = call.to.toLowerCase() === TOKEN.toLowerCase() ? govTokenAbi : govVoteAbi;
      const name = decodeFunctionData({ abi, data: call.data }).functionName;
      const at = tag?.startsWith("0x") ? BigInt(tag) : c.block;
      // 150, 250, 350 ms xen kẽ: các lệnh đọc của cùng một block về lệch nhau.
      await new Promise((ok) => setTimeout(ok, 150 + 100 * (n++ % 3)));
      return wrap(
        encodeFunctionResult({
          abi,
          functionName: name as never,
          result: answer(name, at) as never,
        }),
      );
    };
    const body = route.request().postDataJSON();
    // Treo riêng lệnh đọc contract, số block vẫn về: trình duyệt chờ tới khi hết timeout 8 giây.
    if (c.hangCalls && JSON.stringify(body).includes('"eth_call"')) return;
    const json = Array.isArray(body) ? await Promise.all(body.map(reply)) : await reply(body);
    await route
      .fulfill({ contentType: "application/json", body: JSON.stringify(json) })
      .catch(() => {});
  });
  if (!wallet) return c;
  await page.addInitScript((account) => {
    let connected = false;
    Object.assign(window, {
      ethereum: {
        request: async ({ method }: { method: string }) => {
          if (method === "eth_requestAccounts") connected = true;
          if (method === "eth_requestAccounts" || method === "eth_accounts")
            return connected ? [account] : [];
          if (method === "eth_chainId") return "0x7a69";
          if (method === "wallet_getPermissions") return [];
          throw new Error(`Ví giả không hỗ trợ: ${method}`);
        },
        on: () => {},
        removeListener: () => {},
      },
    });
  }, ALICE);
  return c;
}
