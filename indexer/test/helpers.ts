// D1 local thật (workerd, qua wrangler) và chain giả trả đúng JSON-RPC, mã hóa bằng ABI thật.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  encodeAbiParameters,
  encodeEventTopics,
  keccak256,
  toHex,
  type Abi,
  type AbiEvent,
  type Hex,
} from "viem";
import { getPlatformProxy } from "wrangler";
import { governorAbi } from "../../frontend/src/abi/governor.ts";
import { timelockAbi } from "../../frontend/src/abi/timelock.ts";
import { RpcResponseError, type RpcRequest } from "../../shared/verification/session.ts";
import type { Config } from "../src/config.ts";
import type { Env } from "../src/config.ts";

const path = (p: string) => join(import.meta.dirname, p);

/** Database mới tinh trong bộ nhớ, đã chạy đúng file migration sẽ dùng khi deploy. */
export async function localDb() {
  const proxy = await getPlatformProxy<Env>({
    configPath: path("../wrangler.jsonc"),
    persist: false,
  });
  const sql = readFileSync(path("../migrations/0001_init.sql"), "utf8").replace(/^--.*$/gm, "");
  const db = proxy.env.DB;
  for (const statement of sql.split(";").map((s) => s.trim()))
    if (statement) await db.prepare(statement).run();
  return { db, dispose: () => proxy.dispose() };
}
export async function count(db: D1Database, table: string) {
  return (await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())!.n;
}

export const addr = (n: number) => `0x${n.toString(16).padStart(40, "0")}` as Hex;
export const GOVERNOR = addr(0xa1);
export const TIMELOCK = addr(0xa3);
export const config: Config = {
  chainId: 31337n,
  rpcUrl: "http://fake.invalid",
  governor: GOVERNOR,
  timelock: TIMELOCK,
  startBlock: 100n,
  logRange: 10_000n,
};

export type FakeLog = ReturnType<typeof log>;
export function log(
  contract: "governor" | "timelock",
  eventName: string,
  block: number,
  args: Record<string, unknown>,
  index = 0,
  txSeed = block,
) {
  const abi = (contract === "governor" ? governorAbi : timelockAbi) as Abi;
  const event = abi.find((x) => x.type === "event" && x.name === eventName) as AbiEvent;
  const data = event.inputs.filter((i) => !i.indexed);
  return {
    address: contract === "governor" ? GOVERNOR : TIMELOCK,
    topics: encodeEventTopics({ abi, eventName, args } as never) as Hex[],
    data: encodeAbiParameters(
      data,
      data.map((i) => args[i.name!]),
    ),
    blockNumber: toHex(block),
    logIndex: toHex(index),
    transactionHash: keccak256(toHex(txSeed)),
    removed: false,
  };
}
export const created = (block: number, id: bigint, index = 0) =>
  log(
    "governor",
    "ProposalCreated",
    block,
    {
      proposalId: id,
      proposer: addr(3),
      targets: [addr(0xa2)],
      values: [0n],
      signatures: [""],
      calldatas: ["0xa9059cbb"],
      voteStart: BigInt(block + 15),
      voteEnd: BigInt(block + 7215),
      description: `Proposal ${id}`,
    },
    index,
  );
export const voted = (block: number, voter: number, id = 1n, weight = 5n, index = 0) =>
  log(
    "governor",
    "VoteCast",
    block,
    { voter: addr(voter), proposalId: id, support: 1, weight, reason: "" },
    index,
  );

/** Chain giả. Test đổi `chain.head`, `chain.logs`, `chain.fork`, `chain.limit` giữa các lượt. */
export function fakeChain(logs: FakeLog[]) {
  const chain = {
    head: 1000n,
    logs,
    fork: "",
    limit: 10_000n,
    chainId: 31337n,
    failAbove: undefined as bigint | undefined,
    requests: [] as string[],
  };
  const rpc: RpcRequest = async (method, params) => {
    chain.requests.push(method);
    if (method === "eth_chainId") return toHex(chain.chainId);
    if (method === "eth_getBlockByNumber") {
      const n = params[0] === "latest" ? chain.head : BigInt(params[0] as string);
      return { number: toHex(n), hash: keccak256(toHex(`${chain.fork}${n}`)) };
    }
    const f = params[0] as { fromBlock: Hex; toBlock: Hex };
    const from = BigInt(f.fromBlock),
      to = BigInt(f.toBlock);
    if (to - from + 1n > chain.limit) throw new RpcResponseError(-32005);
    if (chain.failAbove !== undefined && to > chain.failAbove) throw new Error("network down");
    return chain.logs.filter((l) => BigInt(l.blockNumber) >= from && BigInt(l.blockNumber) <= to);
  };
  return { chain, rpc };
}
