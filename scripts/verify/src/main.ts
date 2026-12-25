// Không có GOV_PROPOSAL_ID: tương thích CLI legacy, chỉ đối chiếu tally.
// Strict v1: GOV_PROPOSAL_ID=<id> npm run verify. Không đọc key hoặc ký giao dịch.
// v2: thêm GOV_GOVERNOR=<Governor> và GOV_TIMELOCK=<Timelock>; khi đó GOV_VOTE không dùng tới.
import { verificationCodec } from "./adapter.ts";
import { createHttpRequest, rpcSource } from "../../../shared/verification/http.ts";
import { runVerification, verificationExit } from "../../../shared/verification/runner.ts";
import { addressValid } from "../../../shared/verification/core.ts";
import type { VerificationInput, VerificationBudget } from "../../../shared/verification/core.ts";
import { readChainConfig, ChainConfigError } from "./chain.ts";
import { DEFAULT_CHAIN_PROFILE } from "../../../shared/chains.ts";
import { governorCodec } from "./governorAdapter.ts";
import { runGovernorVerification } from "../../../shared/verification/governor.ts";
const printJson = (value: unknown) =>
  console.log(
    JSON.stringify(value, (_, v: unknown) => (typeof v === "bigint" ? v.toString() : v), 2),
  );
const safeAddress = (value: string) => (addressValid(value) ? value : "[địa chỉ không hợp lệ]");
async function main() {
  const { profile, rpcUrl: url } = readChainConfig(process.env);
  const governor = process.env.GOV_GOVERNOR;
  if (governor !== undefined && !process.env.GOV_PROPOSAL_ID)
    throw new ChainConfigError("Verify v2 cần GOV_PROPOSAL_ID.");
  if (!process.env.GOV_PROPOSAL_ID) {
    console.log("LEGACY TALLY ONLY — không phải strict verification mục 4.5.");
    await import("./legacy-main.ts");
    return;
  }
  const decimal = (value: string) => (/^\d+$/.test(value) ? BigInt(value) : -1n);
  const budget: Partial<VerificationBudget> = {};
  const fields = {
    GOV_VERIFY_MAX_REQUESTS: "maxRequests",
    GOV_VERIFY_MAX_LOGS: "maxLogs",
    GOV_VERIFY_MAX_MS: "maxDurationMs",
    GOV_VERIFY_RETRIES: "retries",
    GOV_VERIFY_TIMEOUT_MS: "requestTimeoutMs",
  } as const;
  for (const [env, key] of Object.entries(fields))
    if (process.env[env] !== undefined) budget[key] = Number(process.env[env]);
  if (process.env.GOV_VERIFY_RANGE !== undefined)
    budget.rangeSize = decimal(process.env.GOV_VERIFY_RANGE);
  const common = {
    chainId: BigInt(profile.chainId),
    proposalId: decimal(process.env.GOV_PROPOSAL_ID),
    confirmations: decimal(process.env.GOV_CONFIRMATIONS ?? String(profile.confirmations)),
    rpcSource: rpcSource(url),
    budget,
  };
  const banner = (kind: string) =>
    console.log(
      `${kind} — ${profile === DEFAULT_CHAIN_PROFILE ? `LOCAL ${profile.name.toUpperCase()}` : profile.displayName}; không Etherscan source-verified`,
    );
  if (governor !== undefined) {
    const result = await runGovernorVerification(
      {
        ...common,
        governor,
        timelock: process.env.GOV_TIMELOCK ?? "",
        govToken: process.env.GOV_TOKEN ?? "",
      },
      createHttpRequest(url),
      governorCodec,
    );
    banner("GOVERNOR V2 VERIFICATION");
    printJson({
      ...result,
      input: {
        ...result.input,
        governor: safeAddress(result.input.governor),
        timelock: safeAddress(result.input.timelock),
        govToken: safeAddress(result.input.govToken),
      },
    });
    process.exitCode = verificationExit(result.status);
    return;
  }
  const input: VerificationInput = {
    ...common,
    govVote: process.env.GOV_VOTE ?? "",
    govToken: process.env.GOV_TOKEN,
  };
  const result = await runVerification(input, createHttpRequest(url), verificationCodec);
  // URL origin đã loại credentials/path/query; không in thông báo lỗi transport có thể chứa URL bí mật.
  // Giữ nguyên banner local; public testnet không được gắn nhãn local.
  banner("STRICT VERIFICATION");
  printJson({
    ...result,
    input: {
      ...result.input,
      govVote: safeAddress(result.input.govVote),
      govToken:
        result.input.govToken === undefined ? undefined : safeAddress(result.input.govToken),
    },
  });
  process.exitCode = verificationExit(result.status);
}
main().catch((error: unknown) => {
  console.error(
    error instanceof ChainConfigError ? error.message : "Không thể hoàn tất CLI verification.",
  );
  process.exitCode = 2;
});
