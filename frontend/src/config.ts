// Đọc và kiểm tra biến môi trường VITE_*, tạo chain tùy chỉnh và cấu hình wagmi.
// Biến VITE_* nằm trong bundle gửi tới trình duyệt: chỉ chứa địa chỉ công khai, không bao giờ chứa key.
import { M } from "./i18n/index.ts";
import { translate } from "./i18n/shared.ts";
import { createConfig, http, injected } from "wagmi";
import { type Transport } from "viem";
import { getAddress, isAddress, type Address, type Chain } from "viem";
import { foundry, sepolia } from "viem/chains";
import {
  DEFAULT_CHAIN_PROFILE,
  chainProfile,
  chainError,
  requireChainProfile,
} from "../../shared/chains.ts";

/** Alias mặc định giữ tương thích; allowlist nằm duy nhất trong shared/chains.ts. */
export const SUPPORTED_CHAIN_ID = DEFAULT_CHAIN_PROFILE.chainId;

/**
 * Chu kỳ hỏi block mới (ms). Anvil tạo block ngay khi có giao dịch nên hỏi mỗi giây.
 * Mạng công khai khoảng 12 giây mới có block: hỏi mỗi 6 giây vẫn kịp mà không làm quá tải RPC miễn phí.
 */
export function pollingInterval(chainId: number): number {
  return requireChainProfile(chainId) === DEFAULT_CHAIN_PROFILE ? 1_000 : 6_000;
}

export type AppConfig = {
  rpcUrl: string;
  primaryRpcUrl?: string;
  fallbackRpcUrls?: string[];
  chainId: number;
  govVote: Address;
  govToken: Address;
  /** Có khi cấu hình cả VITE_GOVERNOR và VITE_TIMELOCK; vắng mặt thì web chạy đúng như v1. */
  v2?: { governor: Address; timelock: Address };
  /** API lịch sử phiếu (VITE_INDEXER_URL, không bắt buộc), không có dấu / ở cuối. */
  indexerUrl?: string;
};

export type ParsedEnv = { ok: true; config: AppConfig } | { ok: false; errors: string[] };

/** Hàm thuần: kiểm tra env, trả về danh sách lỗi đọc được (theo ngôn ngữ đang chọn) thay vì để trang hiện dữ liệu rỗng. */
export function parseEnv(env: Record<string, string | undefined>): ParsedEnv {
  const errors: string[] = [];
  const rpcUrl = env.VITE_RPC_URL?.trim() || "http://127.0.0.1:8545";
  const validUrl = (url: string) => {
    try {
      const u = new URL(url);
      return ["http:", "https:"].includes(u.protocol) && !u.username && !u.password && !u.hash;
    } catch {
      return false;
    }
  };
  const fallbackRpcUrls = [
    ...new Set(
      (env.VITE_RPC_FALLBACK_URLS ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ].filter((url) => url !== rpcUrl);
  if (!validUrl(rpcUrl)) errors.push(M.config.badRpcUrl);
  if (fallbackRpcUrls.length > 2 || fallbackRpcUrls.some((url) => !validUrl(url)))
    errors.push(M.config.badFallback);
  const indexerUrl = env.VITE_INDEXER_URL?.trim().replace(/\/+$/, "");
  if (indexerUrl && !validUrl(indexerUrl)) errors.push(M.config.badIndexer);
  const requested = env.VITE_CHAIN_ID ?? SUPPORTED_CHAIN_ID;
  const profile = chainProfile(requested);
  const chainId = profile?.chainId ?? Number.NaN;
  if (!profile) errors.push(`VITE_CHAIN_ID: ${translate(chainError(requested))}`);
  // Public testnet phải được cấp endpoint rõ ràng, không dùng endpoint mặc định của viem.
  if (profile && profile !== DEFAULT_CHAIN_PROFILE && !env.VITE_RPC_URL?.trim())
    errors.push(M.config.rpcRequired(profile.displayName));
  const addr = (
    key: "VITE_GOV_VOTE" | "VITE_GOV_TOKEN" | "VITE_GOVERNOR" | "VITE_TIMELOCK",
  ): Address | null => {
    const v = env[key]?.trim();
    if (!v) {
      errors.push(M.config.missing(key));
      return null;
    }
    if (!isAddress(v, { strict: false })) {
      errors.push(M.config.badAddress(key, v));
      return null;
    }
    return getAddress(v);
  };
  const govVote = addr("VITE_GOV_VOTE");
  const govToken = addr("VITE_GOV_TOKEN");
  // Thiếu một trong hai là cấu hình dở dang: báo lỗi thay vì lặng lẽ quay về v1.
  const wantsV2 = !!(env.VITE_GOVERNOR?.trim() || env.VITE_TIMELOCK?.trim());
  const governor = wantsV2 ? addr("VITE_GOVERNOR") : null;
  const timelock = wantsV2 ? addr("VITE_TIMELOCK") : null;
  if (errors.length > 0 || !govVote || !govToken) return { ok: false, errors };
  return {
    ok: true,
    config: {
      rpcUrl,
      chainId,
      govVote,
      govToken,
      ...(fallbackRpcUrls.length ? { fallbackRpcUrls } : {}),
      ...(governor && timelock ? { v2: { governor, timelock } } : {}),
      ...(indexerUrl ? { indexerUrl } : {}),
    },
  };
}

export function makeChain(cfg: AppConfig): Chain {
  const profile = requireChainProfile(cfg.chainId);
  // Dùng metadata viem nhưng mọi RPC đều là URL do người dùng cấu hình.
  const chain = profile === DEFAULT_CHAIN_PROFILE ? foundry : sepolia;
  return { ...chain, rpcUrls: { default: { http: [cfg.rpcUrl] } } };
}

export function makeWagmiConfig(cfg: AppConfig, onFailure?: () => void) {
  const chain = makeChain(cfg);
  const transport: Transport = (parameters) => {
    const original = http(cfg.rpcUrl, { timeout: 8000, retryCount: 0 })(parameters);
    const request: typeof original.request = async (args, options) => {
      try {
        return await original.request(args, options);
      } catch (error) {
        // Contract revert không phải lý do tự chuyển nguồn đọc.
        // eth_getLogs cũng không: RPC công khai giới hạn khoảng block rất khác nhau (100 tới 10.000), một lệnh bị
        // từ chối không có nghĩa endpoint chết. Endpoint chết thật vẫn lộ ra ở eth_call và eth_blockNumber.
        const e = error as { code?: number; message?: string };
        if (args.method !== "eth_getLogs" && e.code !== 3 && !/revert/i.test(e.message ?? ""))
          onFailure?.();
        throw error;
      }
    };
    return { ...original, request };
  };
  return createConfig({
    chains: [chain],
    // Chỉ ví injected (extension hoặc trình duyệt trong app ví), không WalletConnect. connector injected() là
    // đường lùi cho ví cũ chỉ đặt window.ethereum.
    connectors: [injected()],
    // EIP-6963: từng ví tự công bố; có từ hai ví thì ConnectBar cho người dùng chọn.
    multiInjectedProviderDiscovery: true,
    // Mọi lệnh ĐỌC đi thẳng tới RPC cấu hình, không qua ví: khách chưa kết nối ví vẫn xem được dữ liệu.
    transports: { [chain.id]: transport },
    pollingInterval: pollingInterval(cfg.chainId),
  });
}

export type WagmiConfig = ReturnType<typeof makeWagmiConfig>;
