// Tiện ích cho E2E v2. Ví giả và RPC dùng lại của bộ v1: ví không giữ key, Anvil tự ký hộ account dev.
import type { Page } from "@playwright/test";
import type { Address } from "viem";
import { loadEnv } from "vite";
import { governorAbi } from "../src/abi/governor.ts";
import { govTokenAbi } from "../src/abi/govToken.ts";
import { ACCOUNTS, GOV_TOKEN, mine, publicClient, rpc } from "../e2e/helpers.ts";

const env = loadEnv("v2", process.cwd(), "VITE_");
export const GOVERNOR = env.VITE_GOVERNOR as Address;
export const TIMELOCK = env.VITE_TIMELOCK as Address;
export const GOV = 10n ** 18n;
export const V2_ACCOUNTS = {
  ...ACCOUNTS,
  david: "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65",
  guardian: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc",
} as const satisfies Record<string, Address>;
/** Ba bề rộng bắt buộc của dự án: điện thoại, máy tính bảng, máy tính. */
export const VIEWPORTS = [
  ["mobile", 375, 812],
  ["tablet", 768, 1024],
  ["desktop", 1280, 800],
] as const;

const governor = { address: GOVERNOR, abi: governorAbi } as const;
export const stateOf = (id: bigint) =>
  publicClient.readContract({ ...governor, functionName: "state", args: [id] });
export const votesOf = (id: bigint) =>
  publicClient.readContract({ ...governor, functionName: "proposalVotes", args: [id] });
export const proposalCount = () =>
  publicClient.readContract({ ...governor, functionName: "proposalCount" });
export const govBalance = (who: Address) =>
  publicClient.readContract({
    address: GOV_TOKEN,
    abi: govTokenAbi,
    functionName: "balanceOf",
    args: [who],
  });

/** Đào tới khi block hiện tại bằng `block`, chia nhỏ để RPC không quá hạn. */
export async function mineTo(block: bigint): Promise<void> {
  for (let left = block - (await publicClient.getBlockNumber({ cacheTime: 0 })); left > 0n;) {
    const batch = left < 500n ? left : 500n;
    await mine(Number(batch));
    left -= batch;
  }
}
export async function mineToActive(id: bigint): Promise<void> {
  const snapshot = await publicClient.readContract({
    ...governor,
    functionName: "proposalSnapshot",
    args: [id],
  });
  await mineTo(snapshot + 1n);
}
export async function minePastDeadline(id: bigint): Promise<void> {
  const deadline = await publicClient.readContract({
    ...governor,
    functionName: "proposalDeadline",
    args: [id],
  });
  await mineTo(deadline + 1n);
}
export async function passTimelock(): Promise<void> {
  await rpc("evm_increaseTime", [3600]);
  await mine(1);
}

/** Trang không được tràn ngang ở bất kỳ bề rộng nào. */
export async function overflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}
