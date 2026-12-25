// Toàn bộ cấu hình đến từ biến của Worker. Sai hoặc thiếu thì dừng, không đoán giá trị.
export type Env = {
  DB: D1Database;
  CHAIN_ID?: string;
  RPC_URL?: string;
  GOVERNOR?: string;
  TIMELOCK?: string;
  START_BLOCK?: string;
  LOG_RANGE?: string;
  WEB_ORIGIN?: string;
};
export type Config = {
  chainId: bigint;
  rpcUrl: string;
  governor: `0x${string}`;
  timelock: `0x${string}`;
  startBlock: bigint;
  logRange: bigint;
};
const address = (v: string | undefined) =>
  v && /^0x[0-9a-fA-F]{40}$/.test(v) ? (v.toLowerCase() as `0x${string}`) : undefined;
const natural = (v: string | undefined) =>
  v && /^[1-9][0-9]{0,14}$/.test(v) ? BigInt(v) : undefined;

export function readConfig(env: Env): Config | undefined {
  const chainId = natural(env.CHAIN_ID),
    governor = address(env.GOVERNOR),
    timelock = address(env.TIMELOCK),
    startBlock = natural(env.START_BLOCK),
    logRange = natural(env.LOG_RANGE ?? "2000");
  const rpcUrl = env.RPC_URL ?? "";
  if (!/^https?:\/\//.test(rpcUrl)) return undefined;
  if (!chainId || !governor || !timelock || !startBlock || !logRange || logRange > 10_000n)
    return undefined;
  return { chainId, rpcUrl, governor, timelock, startBlock, logRange };
}
