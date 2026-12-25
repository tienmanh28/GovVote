// Xác minh proposal v2 từ dữ liệu gốc trên chain. Không cần ví, không ký, không gửi giao dịch.
import { M } from "../../i18n/index.ts";
import { translate } from "../../i18n/shared.ts";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { DEFAULT_CHAIN_PROFILE, requireChainProfile } from "../../../../shared/chains.ts";
import { useAppConfig, useV2Config } from "../../appContext.ts";
import { Button, Card, ExplorerValue, Notice, Stat } from "../../components/ui.tsx";
import { ActionList } from "../../components/v2/ActionList.tsx";
import { formatGov } from "../../lib/format.ts";
import { useGovernorVerification } from "../../lib/useVoteVerification.ts";
import { v2StateLabel } from "../../lib/v2/states.ts";
import type { Address, Hex } from "viem";

const KINDS = [
  ["for", "For"],
  ["against", "Against"],
  ["abstain", "Abstain"],
] as const;

export function VerifyProposalV2({ id }: { id: bigint }) {
  const cfg = useAppConfig();
  const v2 = useV2Config();
  const profile = requireChainProfile(cfg.chainId);
  const local = profile === DEFAULT_CHAIN_PROFILE;
  const [confirmations, setConfirmations] = useState(String(profile.confirmations));
  const { result, progress, run } = useGovernorVerification(id, confirmations);
  // Mở trang là chạy ngay một lần; đổi confirmations thì chờ người dùng bấm, không gọi RPC theo từng phím.
  const start = useRef(run);
  start.current = run;
  useEffect(() => void start.current(), [id]);
  const status = result?.status ?? "IDLE";
  const running = status === "RUNNING";
  const { evidence, calculated, context } = result ?? {};
  const q = evidence?.quorum;
  const txs = [
    [M.verifyV2.queued, evidence?.queuedTx],
    [M.verifyV2.executed, evidence?.executedTx],
    [M.verifyV2.canceled, evidence?.canceledTx],
  ] as const;
  return (
    <div className="space-y-4" data-testid="verification-page">
      <a
        href={`#/v2/proposal/${id}`}
        className="inline-flex min-h-11 items-center text-sm text-link underline"
      >
        ← Proposal #{id.toString()}
      </a>
      <h1 className="text-xl font-bold sm:text-2xl">{M.verify.heading(id.toString())}</h1>
      <div data-testid="verify-verdict" data-status={status}>
        <Notice
          tone={
            status === "VERIFIED"
              ? "success"
              : ["MISMATCH", "RPC_ERROR", "INVALID_INPUT"].includes(status)
                ? "error"
                : "info"
          }
          title={status === "IDLE" ? M.verify.notRun : running ? M.verify.running : status}
        >
          {result ? translate(result.message) : M.verifyV2.pressRun}
          {result?.reason && <p>{M.verify.reasonCode(result.reason)}</p>}
        </Notice>
      </div>
      <Card>
        <p className="text-sm">{M.verifyV2.intro}</p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="verify-confirmations" className="block text-sm">
              {M.verifyV2.confirmations}
            </label>
            <input
              id="verify-confirmations"
              className="field mt-1 min-h-11 w-40 rounded-xl px-3"
              inputMode="numeric"
              value={confirmations}
              onChange={(e) => setConfirmations(e.target.value)}
            />
          </div>
          <Button onClick={() => void run()}>{result ? M.verify.verifyAgain : M.verify.run}</Button>
        </div>
        {status !== "IDLE" && (
          <p className="mt-3 text-xs text-muted" data-testid="verify-progress">
            {M.verifyV2.progress(progress?.requests ?? 0, progress?.logs ?? 0)}
            {progress?.through !== undefined ? M.verifyV2.through(String(progress.through)) : ""}.
          </p>
        )}
      </Card>
      {!running && calculated && evidence && (
        <Card>
          <h2 className="font-semibold">{M.verifyV2.compare}</h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-muted">
                <tr>
                  <th className="py-2 pr-3 font-normal">{M.verifyV2.metric}</th>
                  <th className="py-2 pr-3 text-right font-normal">{M.verifyV2.recomputed}</th>
                  <th className="py-2 pr-3 text-right font-normal">Contract</th>
                  <th className="py-2 text-right font-normal">
                    <span className="sr-only">{M.verifyV2.comparison}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {KINDS.map(([key, label]) => (
                  <CompareRow
                    key={key}
                    label={label}
                    a={formatGov(calculated[key])}
                    b={formatGov(evidence.stored[key])}
                    same={calculated[key] === evidence.stored[key]}
                    testId={`verify-${key}`}
                  />
                ))}
                {q && (
                  <CompareRow
                    label="Quorum"
                    a={formatGov(calculated.quorum)}
                    b={formatGov(q.contractQuorum)}
                    same={calculated.quorum === q.contractQuorum}
                  />
                )}
              </tbody>
            </table>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <Stat label={M.verifyV2.voters} value={calculated.voters.toString()} />
            <Stat
              label={M.verifyV2.passes}
              value={calculated.voteSucceeded ? M.verifyV2.enough : M.verifyV2.notEnough}
              hint={`For + Abstain: ${formatGov(calculated.participation)}`}
            />
            <Stat
              label={M.verifyV2.contractState}
              value={v2StateLabel(evidence.contractState)}
              testId="verify-state"
            />
          </div>
        </Card>
      )}
      {!running && evidence && (
        <Card>
          <h2 className="mb-3 font-semibold">
            {calculated?.executedActions === undefined
              ? M.verifyV2.lockedActions
              : M.verifyV2.ranActions(calculated.executedActions, evidence.actions.length)}
          </h2>
          <ActionList
            actions={evidence.actions.map((a) => ({
              target: a.target as Address,
              value: a.value,
              data: a.data as Hex,
            }))}
          />
          {txs.map(
            ([label, hash]) =>
              hash && (
                <p key={label} className="mt-3 text-sm">
                  {label}: <ExplorerValue kind="tx" value={hash} />
                </p>
              ),
          )}
        </Card>
      )}
      {!running && result && (
        <Card>
          <h2 className="mb-3 font-semibold">{M.verifyV2.scope}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Stat
              label={M.verifyV2.headBlock}
              value={context?.head.toString() ?? M.verify.notChosen}
            />
            <Stat label={M.verifyV2.rpcSource} value={translate(result.input.rpcSource)} />
          </div>
          <p className="mt-3 text-xs text-muted">{M.verifyV2.limits}</p>
        </Card>
      )}
      <Card>
        <h2 className="font-semibold">{M.verifyV2.cliTitle}</h2>
        <p className="mt-2 text-sm">{M.verifyV2.cliRun}</p>
        <pre
          className="mt-2 text-xs break-all whitespace-pre-wrap"
          data-testid="cli-command"
        >{`${local ? "" : `GOV_CHAIN_ID=${profile.chainId} GOV_RPC_URL=<RPC_URL> `}GOV_GOVERNOR=${v2.governor} GOV_TIMELOCK=${v2.timelock} GOV_TOKEN=${cfg.govToken} GOV_PROPOSAL_ID=${id} npm run verify`}</pre>
      </Card>
    </div>
  );
}

function CompareRow({
  label,
  a,
  b,
  same,
  testId,
}: {
  label: string;
  a: ReactNode;
  b: ReactNode;
  same: boolean;
  testId?: string;
}) {
  return (
    <tr className="border-b border-line last:border-0" data-testid={testId}>
      <th className="py-2 pr-3 font-semibold text-ink">{label}</th>
      <td className="py-2 pr-3 text-right">{a}</td>
      <td className="py-2 pr-3 text-right">{b}</td>
      <td className={`py-2 text-right font-semibold ${same ? "text-success" : "text-danger"}`}>
        {same ? M.verifyV2.match : M.verifyV2.differ}
      </td>
    </tr>
  );
}
