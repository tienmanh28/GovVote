// Chặn hiển thị khi cấu hình sai, thay vì cho trang hiện dữ liệu rỗng gây hiểu nhầm.
// Kiểm tra theo thứ tự: RPC trả đúng chainId → VITE_GOV_VOTE có bytecode → VITE_GOV_TOKEN có bytecode
// → GovVote.token() trỏ đúng VITE_GOV_TOKEN.
import { M } from "../i18n/index.ts";
import { translate } from "../i18n/shared.ts";
import { chainProfile, chainError, DEFAULT_CHAIN_PROFILE } from "../../../shared/chains.ts";
import { ReadError } from "./ReadError.tsx";
import type { ReactNode } from "react";
import { useBytecode, usePublicClient, useReadContract } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { govVoteAbi } from "../abi/govVote.ts";
import { useAppConfig } from "../appContext.ts";
import { Notice, Spinner } from "./ui.tsx";

export function ConfigGuard({ children }: { children: ReactNode }) {
  const cfg = useAppConfig();
  // Chặn cấu hình bị tạo ngoài parseEnv trước khi mount bất kỳ hook RPC nào.
  if (!chainProfile(cfg.chainId))
    return (
      <div data-testid="config-error">
        <Notice tone="error" title={M.common.configError}>
          {translate(chainError(cfg.chainId))}
        </Notice>
      </div>
    );
  return <SupportedConfigGuard>{children}</SupportedConfigGuard>;
}
function SupportedConfigGuard({ children }: { children: ReactNode }) {
  const cfg = useAppConfig();
  const profile = chainProfile(cfg.chainId)!;
  const client = usePublicClient({ chainId: cfg.chainId });
  const rpcChain = useQuery({
    queryKey: ["rpc-chain-id", cfg.rpcUrl],
    queryFn: () => client!.getChainId(),
    enabled: !!client,
    retry: 1,
  });
  const govCode = useBytecode({
    chainId: cfg.chainId,
    address: cfg.govVote,
    query: { enabled: rpcChain.data === cfg.chainId },
  });
  const tokenCode = useBytecode({
    chainId: cfg.chainId,
    address: cfg.govToken,
    query: { enabled: rpcChain.data === cfg.chainId },
  });
  const hasGov = !!govCode.data && govCode.data !== "0x";
  const tokenOfGov = useReadContract({
    chainId: cfg.chainId,
    address: cfg.govVote,
    abi: govVoteAbi,
    functionName: "token",
    query: { enabled: hasGov },
  });

  const fail = (msg: ReactNode) => (
    <div data-testid="config-error">
      <Notice tone="error" title={M.common.configError}>
        {msg}
      </Notice>
    </div>
  );

  const reads = [rpcChain, govCode, tokenCode, tokenOfGov];
  if (reads.some((q) => q.error)) return <ReadError queries={reads} />;
  if (rpcChain.data === undefined) return <Spinner label={M.guard.checkingRpc} />;
  if (rpcChain.data !== cfg.chainId)
    return fail(<p>{M.guard.wrongRpcChain(cfg.rpcUrl, rpcChain.data, cfg.chainId)}</p>);
  if (govCode.isLoading || tokenCode.isLoading)
    return <Spinner label={M.common.checkingContracts} />;
  if (!hasGov) {
    return fail(
      <p>
        {M.guard.noCodeAt("VITE_GOV_VOTE")}{" "}
        <span className="font-mono break-all">{cfg.govVote}</span>{" "}
        {M.guard.noCodeOnChain(cfg.chainId)}
        {profile === DEFAULT_CHAIN_PROFILE
          ? M.guard.redeploy(profile.name)
          : M.guard.mustBelong(profile.name)}
      </p>,
    );
  }
  if (!tokenCode.data || tokenCode.data === "0x") {
    return fail(
      <p>
        {M.guard.noCodeAt("VITE_GOV_TOKEN")}{" "}
        <span className="font-mono break-all">{cfg.govToken}</span>.
      </p>,
    );
  }
  if (tokenOfGov.data && tokenOfGov.data.toLowerCase() !== cfg.govToken.toLowerCase()) {
    return fail(
      <p>
        GovVote.token() = <span className="font-mono break-all">{tokenOfGov.data}</span>{" "}
        {M.guard.differsFrom} VITE_GOV_TOKEN ={" "}
        <span className="font-mono break-all">{cfg.govToken}</span>.
      </p>,
    );
  }
  if (!tokenOfGov.data) return <Spinner label={M.common.checkingContracts} />;
  return <>{children}</>;
}
