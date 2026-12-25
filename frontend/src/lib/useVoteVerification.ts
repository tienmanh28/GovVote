// Mỗi cấu hình/ID/confirmations là một phiên. Kết quả cũ không được hiển thị trong phiên mới.
import { useCallback, useEffect, useRef, useState } from "react";
import {
  runWithFallback,
  type AnyInput,
  type AnyResult,
  type VerifyOnce,
} from "./verificationFallback.ts";
import { verifyInBrowser } from "./verificationAdapter.ts";
import { endpoints } from "./endpoint.ts";
import { createHttpRequest, rpcSource } from "../../../shared/verification/http.ts";
import type { VerificationInput, VerificationResult } from "../../../shared/verification/core.ts";
import {
  runGovernorVerification,
  type GovernorInput,
  type GovernorResult,
} from "../../../shared/verification/governor.ts";
import type { VerificationProgress } from "../../../shared/verification/runner.ts";
import { useAppConfig, useV2Config } from "../appContext.ts";
import { governorCodec } from "./v2/governorCodec.ts";

/** Máy chạy chung: hủy phiên cũ khi đổi `key`, bỏ kết quả về muộn, chuyển RPC khi nguồn lỗi. */
function useVerificationRun<I extends AnyInput, R extends AnyResult<I>>(
  key: string,
  input: I,
  verify: VerifyOnce<I, R>,
) {
  const cfg = useAppConfig();
  const current = useRef(key);
  current.current = key;
  // `key` đã gồm mọi trường của input; giữ bản mới nhất trong ref để `run` không đổi theo từng lần render.
  const latestInput = useRef(input);
  latestInput.current = input;
  const generation = useRef(0),
    controller = useRef<AbortController | null>(null);
  const [state, setState] = useState<{ key: string; result: R }>();
  const [progress, setProgress] = useState<{ key: string; value: VerificationProgress }>();
  useEffect(
    () => () => {
      generation.current++;
      controller.current?.abort();
    },
    [key],
  );
  const run = useCallback(async () => {
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    const version = ++generation.current;
    const input = latestInput.current;
    const begin = (source: string, message: string) => {
      const running: AnyResult<I> = {
        input: { ...input, rpcSource: source },
        status: "RUNNING",
        message,
        requests: 0,
        processedLogs: 0,
      };
      setState({ key, result: running as R });
      setProgress({ key, value: { requests: 0, ranges: 0, logs: 0 } });
    };
    begin(input.rpcSource, "Đang đọc bằng chứng on-chain…");
    const active = () =>
      current.current === key && generation.current === version && !abort.signal.aborted;
    const result = await runWithFallback(
      input,
      endpoints(cfg),
      {
        signal: abort.signal,
        onSource: (url) => {
          if (active()) begin(rpcSource(url), `Đang kiểm chứng từ đầu với ${rpcSource(url)}…`);
        },
        onProgress: (value) => {
          if (active()) setProgress({ key, value });
        },
      },
      verify,
    );
    if (active()) setState({ key, result });
  }, [cfg, key, verify]);
  return {
    result: state?.key === key ? state.result : undefined,
    progress: progress?.key === key ? progress.value : undefined,
    run,
  };
}

function useSessionInput(confirmations: string) {
  const cfg = useAppConfig();
  return {
    key: `${cfg.primaryRpcUrl ?? ""}:${(cfg.fallbackRpcUrls ?? []).join(",")}:${cfg.rpcUrl}:${cfg.chainId}:${cfg.govToken}:${confirmations}`,
    common: {
      chainId: BigInt(cfg.chainId),
      confirmations: /^\d+$/.test(confirmations) ? BigInt(confirmations) : 0n,
      rpcSource: rpcSource(cfg.rpcUrl),
    },
  };
}

export function useVoteVerification(id: bigint, confirmations: string) {
  const { govVote, govToken } = useAppConfig();
  const { key, common } = useSessionInput(confirmations);
  return useVerificationRun<VerificationInput, VerificationResult>(
    `v1:${key}:${govVote}:${id}`,
    { ...common, govVote, govToken, proposalId: id },
    verifyInBrowser,
  );
}

const verifyGovernor: VerifyOnce<GovernorInput, GovernorResult> = (input, url, options) =>
  runGovernorVerification(input, createHttpRequest(url), governorCodec, options);

export function useGovernorVerification(id: bigint, confirmations: string) {
  const { govToken } = useAppConfig();
  const { governor, timelock } = useV2Config();
  const { key, common } = useSessionInput(confirmations);
  return useVerificationRun<GovernorInput, GovernorResult>(
    `v2:${key}:${governor}:${timelock}:${id}`,
    { ...common, governor, timelock, govToken, proposalId: id },
    verifyGovernor,
  );
}
