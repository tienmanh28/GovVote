// Nhãn và chính sách mạng lấy từ profile chung để không gắn nhãn local cho testnet.
import { M, locale } from "../i18n/index.ts";
import { translate } from "../i18n/shared.ts";
import { requireChainProfile, DEFAULT_CHAIN_PROFILE } from "../../../shared/chains.ts";
// Verification không cần ví; không có thao tác ký hoặc gửi giao dịch.
import { useEffect, useRef, useState } from "react";
import { useAppConfig } from "../appContext.ts";
import { Button, Card, Notice, Stat, ExplorerValue } from "../components/ui.tsx";
import { formatGov, stateLabel } from "../lib/format.ts";
import { useVoteVerification } from "../lib/useVoteVerification.ts";
import { rpcSource } from "../../../shared/verification/http.ts";
export function VerifyProposal({ id }: { id: bigint }) {
  const cfg = useAppConfig();
  const profile = requireChainProfile(cfg.chainId);
  const [confirmations, setConfirmations] = useState(String(profile.confirmations));
  const { result, progress, run } = useVoteVerification(id, confirmations);
  // Mở trang là xác minh ngay với số confirmations mặc định: chỉ đọc chain, không cần ví, không tốn gas.
  // Sau khi người dùng đổi confirmations thì chờ họ bấm Verify, để không gửi lệnh đọc theo từng phím gõ.
  const start = useRef(run);
  start.current = run;
  useEffect(() => void start.current(), [id]);
  const status = result?.status ?? "IDLE",
    context = result?.context,
    evidence = result?.evidence,
    calculated = result?.calculated;
  const p = evidence?.proposal,
    q = evidence?.quorum;
  // Chưa chạy hoặc đang chạy thì chưa có gì để đối chiếu: không bày ra các ô trống.
  const finished = !!result && status !== "RUNNING";
  const hasEvidence = finished && (!!evidence || !!calculated);
  const amount = (v: bigint | undefined) => (v === undefined ? M.common.noData : formatGov(v));
  return (
    <div className="space-y-4" data-testid="verification-page">
      <h1 className="text-xl font-bold">{M.verify.heading(id.toString())}</h1>
      <a
        href={`#/proposal/${id}`}
        className="inline-flex min-h-11 items-center text-link underline"
      >
        {M.verify.seeProposal}
      </a>
      <Notice>
        <p>{M.verify.intro}</p>
        <p className="mt-2">
          {M.verify.meaning}{" "}
          {profile === DEFAULT_CHAIN_PROFILE
            ? M.verify.onlyLocal(profile.displayName)
            : M.verify.network(profile.displayName)}
          {M.verify.noWallet}
        </p>
      </Notice>
      <Card>
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => void run()}>
            {status === "IDLE"
              ? "Verify"
              : status === "RUNNING"
                ? M.verify.runAgain
                : M.verify.verifyAgain}
          </Button>
          {result && !["IDLE", "RUNNING", "VERIFIED"].includes(status) && (
            <Button variant="secondary" onClick={() => void run()}>
              {M.verify.retryButton}
            </Button>
          )}
        </div>
        {status !== "IDLE" && (
          <p className="mt-3 text-sm" data-testid="verify-progress">
            {M.verify.progressLabel} {progress?.requests ?? 0} requests; {progress?.ranges ?? 0}{" "}
            ranges; {progress?.logs ?? 0} logs {M.verify.withCreated}{" "}
            {progress?.through !== undefined ? M.verify.scannedTo(String(progress.through)) : ""}
          </p>
        )}
        <label htmlFor="verify-confirmations" className="mt-4 block text-sm">
          {M.verify.confirmationsBehind}
        </label>
        <input
          id="verify-confirmations"
          className="mt-2 min-h-11 field w-full rounded-xl px-3 sm:w-40"
          inputMode="numeric"
          value={confirmations}
          onChange={(e) => setConfirmations(e.target.value)}
        />
        <p className="mt-2 text-xs">{M.verify.confirmationsNote(String(profile.confirmations))}</p>
      </Card>
      <div data-testid="verify-verdict" data-status={status}>
        <Notice
          tone={
            status === "MISMATCH" || status === "RPC_ERROR" || status === "INVALID_INPUT"
              ? "error"
              : status === "VERIFIED"
                ? "success"
                : "info"
          }
          title={
            status === "IDLE" ? M.verify.notRun : status === "RUNNING" ? M.verify.running : status
          }
        >
          {result ? translate(result.message) : M.verify.pressVerify}
          {result?.reason && <p>{M.verify.reasonCode(result.reason)}</p>}
        </Notice>
      </div>
      {hasEvidence && (
        <>
          <Card>
            <h2 className="font-semibold">{M.verify.evidence}</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Stat label={M.verify.forEvent} value={amount(calculated?.forVotes)} tint="teal" />
              <Stat
                label={M.verify.againstEvent}
                value={amount(calculated?.againstVotes)}
                tint="pink"
              />
              <Stat label={M.verify.forStorage} value={amount(p?.forVotes)} tint="teal" />
              <Stat label={M.verify.againstStorage} value={amount(p?.againstVotes)} tint="pink" />
              <Stat
                label="Participation (For + Against)"
                value={amount(calculated?.participation)}
              />
              <Stat
                label={M.verify.uniqueLogs}
                value={calculated?.uniqueLogs.toString() ?? M.verify.notCompared}
              />
            </div>
          </Card>
          <Card>
            <h2 className="font-semibold">{M.verify.quorumAtSnapshot}</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Stat
                label={M.common.snapshotBlock}
                value={p?.snapshotBlock.toString() ?? M.common.noData}
              />
              <Stat label="Historical total supply" value={amount(q?.pastTotalSupply)} />
              <Stat label="Quorum bps" value={q?.quorumBps.toString() ?? M.common.noData} />
              <Stat
                label={M.verify.recomputedQuorum}
                value={`${amount(calculated?.quorum)} / ${amount(q?.contractQuorum)}`}
              />
            </div>
            <p className="mt-3 text-sm">
              {calculated && q
                ? M.verify.quorumCompare(
                    calculated.quorum === q.contractQuorum ? M.verify.match : M.verify.mismatch,
                    formatGov(calculated.participation),
                    formatGov(calculated.quorum),
                  )
                : M.verify.quorumMissing}
            </p>
          </Card>
          <Card>
            <h2 className="font-semibold">{M.verify.stateCompare}</h2>
            <p className="mt-2">
              {M.verify.fromVotes}{" "}
              {calculated ? stateLabel(calculated.expectedState) : M.verify.notComputed}
            </p>
            <p>
              {M.verify.contractAtH}{" "}
              {evidence?.contractState !== undefined
                ? stateLabel(evidence.contractState)
                : M.verify.notRead}
            </p>
            <p>
              {M.verify.compare}{" "}
              {calculated && evidence?.contractState !== undefined
                ? calculated.expectedState === evidence.contractState
                  ? M.verify.match
                  : M.verify.mismatch
                : M.verify.notEnough}
            </p>
            <p className="mt-2 text-sm">
              {evidence?.contractState === 0n || evidence?.contractState === 1n
                ? M.verify.notFinal
                : evidence?.contractState !== undefined
                  ? M.verify.ended
                  : M.verify.unknownResult}
            </p>
          </Card>
        </>
      )}
      {finished && (
        <Card>
          <h2 className="mb-3 font-semibold">{M.verify.anchors}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Stat label="Chain ID" value={cfg.chainId.toString()} />
            <Stat label="GovVote" value={<ExplorerValue kind="address" value={cfg.govVote} />} />
            <Stat
              label={M.verify.rpcSource}
              value={translate(
                result?.input.rpcSource ?? rpcSource(cfg.primaryRpcUrl ?? cfg.rpcUrl),
              )}
            />
            <Stat
              label={M.verify.headBlock}
              value={context?.head.toString() ?? M.verify.notChosen}
            />
            <Stat
              label={M.verify.latestAtStart}
              value={context?.latest.toString() ?? M.common.noData}
            />
            <Stat
              label={M.verify.completedAt}
              value={
                status === "VERIFIED" && context?.checkedAt
                  ? new Date(context.checkedAt).toLocaleString(locale(), {
                      dateStyle: "medium",
                      timeStyle: "long",
                    })
                  : M.freshness.never
              }
            />
          </div>
          <p className="mt-3 text-sm break-all">
            {M.verify.hashH} {context?.hash ?? M.common.noData}
          </p>
          <p className="mt-2 text-xs">
            {profile === DEFAULT_CHAIN_PROFILE ? M.verify.evidenceLocal : M.verify.evidencePublic}
            {M.verify.evidenceNote}
          </p>
        </Card>
      )}
      <Card>
        <h2 className="font-semibold">{M.verify.cliTitle}</h2>
        <p className="mt-2 text-sm">
          {M.verify.cliRun(
            profile === DEFAULT_CHAIN_PROFILE
              ? M.verify.localRpc
              : M.verify.publicRpc(profile.displayName),
          )}
        </p>
        <pre className="mt-2 whitespace-pre-wrap break-all text-xs">{`${profile === DEFAULT_CHAIN_PROFILE ? "" : `GOV_CHAIN_ID=${profile.chainId} GOV_RPC_URL=<RPC_URL> `}GOV_VOTE=${cfg.govVote} GOV_TOKEN=${cfg.govToken} GOV_PROPOSAL_ID=${id} GOV_CONFIRMATIONS=${/^\d+$/.test(confirmations) ? BigInt(confirmations) : profile.confirmations} npm run verify`}</pre>
        <p className="mt-2 text-xs">{M.verify.cliNote}</p>
      </Card>
    </div>
  );
}
