// Chi tiết proposal v2: việc sẽ chạy, kết quả phiếu, bỏ phiếu, rồi xếp lịch, thực thi hoặc hủy.
// Mỗi nút chỉ hiện ở đúng trạng thái dùng được nó; contract vẫn là nơi kiểm cuối cùng.
import { toUserMessage } from "../../errors.ts";
import { M } from "../../i18n/index.ts";
import { useState } from "react";
import { useConfig, useReadContract } from "wagmi";
import { simulateContract, writeContract } from "wagmi/actions";
import { DEFAULT_CHAIN_PROFILE, requireChainProfile } from "../../../../shared/chains.ts";
import { governorAbi } from "../../abi/governor.ts";
import { govTokenAbi } from "../../abi/govToken.ts";
import { useAppConfig, useV2Config, useWallet } from "../../appContext.ts";
import { ReadError } from "../../components/ReadError.tsx";
import {
  Button,
  Card,
  ExplorerValue,
  Notice,
  Spinner,
  Stat,
  StateBadge,
  TxStatusView,
} from "../../components/ui.tsx";
import { ActionList } from "../../components/v2/ActionList.tsx";
import { Lifecycle } from "../../components/v2/Lifecycle.tsx";
import { SignBallot } from "../../components/v2/SignBallot.tsx";
import { VoteHistory } from "../../components/v2/VoteHistory.tsx";
import { QuorumGauge, VoteBar } from "../../components/v2/VoteTally.tsx";
import { formatGov } from "../../lib/format.ts";
import { DataFreshness, useFreshness } from "../../lib/freshness.tsx";
import { useHeldSnapshot } from "../../lib/heldSnapshot.ts";
import { isBusy } from "../../lib/txMachine.ts";
import { useCurrentBlock } from "../../lib/useCurrentBlock.ts";
import { useTx } from "../../lib/useTx.ts";
import { governorWriteAbi } from "../../lib/v2/abi.ts";
import { SUPPORT, type Support } from "../../lib/v2/ballot.ts";
import {
  GOVERNOR_STATE as S,
  V2_STATE_LABELS,
  canCancel,
  formatDuration,
} from "../../lib/v2/states.ts";
import { useChainTime, useDescriptions, useProposals } from "../../lib/v2/useGovernor.ts";

export function ProposalDetailV2({ id }: { id: bigint }) {
  const cfg = useAppConfig();
  const { governor } = useV2Config();
  const profile = requireChainProfile(cfg.chainId);
  const wagmiConfig = useConfig();
  const { address, canWrite, isConnected, wrongChain } = useWallet();
  const latest = useCurrentBlock();
  const { state: tx, run } = useTx();
  const [confirmCancel, setConfirmCancel] = useState(false);

  const { reads: rowReads, rows } = useProposals([id], latest);
  const live = rows?.[0];
  const pastSnapshot = !!live && latest !== undefined && latest > live.snapshot;
  const base = { chainId: cfg.chainId, address: governor, abi: governorAbi } as const;
  const at = { blockNumber: latest } as const;
  const guardian = useReadContract({
    ...base,
    functionName: "proposalGuardian",
    ...at,
    query: { enabled: latest !== undefined },
  });
  const time = useChainTime(latest);
  const hasVoted = useReadContract({
    ...base,
    functionName: "hasVoted",
    args: [id, address!],
    ...at,
    query: { enabled: !!address && latest !== undefined },
  });
  const power = useReadContract({
    ...base,
    functionName: "getVotes",
    args: [address!, live?.snapshot ?? 0n],
    ...at,
    query: { enabled: !!address && pastSnapshot },
  });
  const currentPower = useReadContract({
    chainId: cfg.chainId,
    address: cfg.govToken,
    abi: govTokenAbi,
    functionName: "getVotes",
    args: [address!],
    ...at,
    query: { enabled: !!address && !!live && !pastSnapshot },
  });
  const reads = [
    ...rowReads,
    guardian,
    time.read,
    ...(address ? [hasVoted, ...(pastSnapshot ? [power] : [currentPower])] : []),
  ];
  const scope = `${cfg.rpcUrl}:${address ?? ""}:${id}`;
  const freshness = useFreshness(reads, scope, latest);
  // Trang chỉ vẽ từ `view`: số liệu trọn vẹn của MỘT block.
  const view = useHeldSnapshot(
    live && latest !== undefined && reads.every((r) => r.data !== undefined)
      ? {
          block: latest,
          now: time.timestamp!,
          p: live,
          pastSnapshot,
          guardian: guardian.data!,
          hasVoted: hasVoted.data,
          power: pastSnapshot ? power.data : currentPower.data,
        }
      : undefined,
    scope,
  );
  const description = useDescriptions(view ? [view.p] : undefined, latest).get(id);
  const stamp = <DataFreshness info={freshness} />;
  const back = (
    <a href="#/" className="inline-flex min-h-11 items-center text-sm text-link underline">
      {M.common.backToList}
    </a>
  );
  if (reads.some((q) => q.error))
    return (
      <>
        {stamp}
        {back}
        <ReadError queries={reads} />
      </>
    );
  if (!view)
    return (
      <>
        {stamp}
        <Spinner />
      </>
    );
  const { block, now, p } = view;
  const { state, votes } = p;

  // Lý do khóa nút bỏ phiếu, theo đúng thứ tự contract kiểm.
  let blockReason: string | null = null;
  if (!isConnected) blockReason = M.common.connectToVote;
  else if (wrongChain) blockReason = M.common.wrongNetwork(profile.name, profile.chainId);
  else if (state === S.Pending) blockReason = M.detailV2.notOpen;
  else if (view.hasVoted) blockReason = M.common.alreadyVoted;
  else if (view.power === 0n) blockReason = M.common.noPowerAtSnapshot;

  type Call =
    | { functionName: "castVote"; args: readonly [bigint, number] }
    | { functionName: "queue" | "execute" | "cancel"; args: readonly [bigint] };
  const send = (call: Call) =>
    run(async (assertCurrent) => {
      const { request } = await simulateContract(wagmiConfig, {
        address: governor,
        abi: governorWriteAbi,
        ...call,
        account: address!,
        chainId: cfg.chainId,
      } as never);
      assertCurrent();
      return writeContract(wagmiConfig, request as never);
    });
  const vote = (support: Support) => send({ functionName: "castVote", args: [id, support] });
  const votingLocked = !!blockReason || !canWrite || isBusy(tx);
  const canExecute = state === S.Queued && now >= p.eta;
  const mayCancel = canCancel(state, address, p.proposer, view.guardian);
  const isGuardian = address?.toLowerCase() === view.guardian.toLowerCase();

  return (
    <div className="space-y-4">
      {stamp}
      <div className="flex flex-wrap gap-x-6">
        {back}
        <a
          href={`#/v2/verify/${id}`}
          className="inline-flex min-h-11 items-center text-sm text-link underline"
        >
          {M.common.verifyResult}
        </a>
      </div>
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <span className="text-sm font-semibold text-muted">
            {M.common.proposalN(id.toString())}
          </span>
          <StateBadge state={state} labels={V2_STATE_LABELS} />
        </div>
        {description?.error ? (
          <Notice tone="error" title={M.detailV2.descriptionFailed}>
            <p>{toUserMessage(description.error)}</p>
            <Button variant="secondary" className="mt-2" onClick={() => void description.refetch()}>
              {M.common.retry}
            </Button>
          </Notice>
        ) : (
          <>
            {/* Nội dung do người dùng viết: luôn là văn bản thuần, React tự escape. */}
            <h1
              className="mt-2 text-xl font-bold wrap-anywhere sm:text-2xl"
              data-testid="proposal-title"
            >
              {description?.text?.title ?? "…"}
            </h1>
            <p
              className="mt-3 whitespace-pre-wrap text-body wrap-anywhere"
              data-testid="proposal-description"
            >
              {description?.text && (description.text.body || M.common.noDescription)}
            </p>
          </>
        )}
        <p className="mt-3 text-xs text-muted">
          {M.common.creator} <ExplorerValue kind="address" value={p.proposer} />
        </p>
      </Card>

      <Card>
        <h2 className="mb-3 font-semibold">
          {state === S.Executed
            ? M.detailV2.done
            : ([S.Canceled, S.Defeated, S.Expired] as number[]).includes(state)
              ? M.detailV2.notRun
              : M.detailV2.ifPassed}
        </h2>
        <ActionList actions={p.actions} />
      </Card>

      {(state === S.Pending || state === S.Active) && (
        <Card>
          <h2 className="font-semibold">{M.common.vote}</h2>
          {address && (
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Stat
                label={view.pastSnapshot ? M.common.powerAtSnapshot : M.detailV2.currentPower}
                value={view.power === undefined ? "…" : formatGov(view.power)}
                testId="my-power"
              />
              <Stat
                label={M.common.votedLabel}
                value={view.hasVoted ? M.common.voted : M.common.notVoted}
                testId="has-voted"
              />
            </div>
          )}
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Button variant="for" disabled={votingLocked} onClick={() => vote(SUPPORT.For)}>
              {M.detailV2.for}
            </Button>
            <Button variant="against" disabled={votingLocked} onClick={() => vote(SUPPORT.Against)}>
              {M.detailV2.against}
            </Button>
            <Button
              variant="secondary"
              disabled={votingLocked}
              onClick={() => vote(SUPPORT.Abstain)}
            >
              {M.detailV2.abstain}
            </Button>
          </div>
          {blockReason && (
            <p className="mt-2 text-sm text-muted" data-testid="vote-blocked-reason">
              {blockReason}
            </p>
          )}
          {state === S.Active && (
            <div className="mt-3">
              <TxStatusView state={tx} />
            </div>
          )}
          {state === S.Active && canWrite && !blockReason && (
            <SignBallot proposalId={id} disabled={isBusy(tx)} />
          )}
        </Card>
      )}

      <Card>
        <h2 className="mb-3 font-semibold">{M.detailV2.progress}</h2>
        <Lifecycle state={state} />
        <p className="mt-3 text-sm" data-testid="next-step">
          {state === S.Pending &&
            M.detailV2.nextPending(String(p.snapshot + 1n - block), String(p.snapshot))}
          {state === S.Active && M.detailV2.nextActive(String(p.deadline - block))}
          {state === S.Succeeded && M.detailV2.nextSucceeded}
          {state === S.Queued &&
            (canExecute ? M.detailV2.ready : M.detailV2.waiting(formatDuration(p.eta - now)))}
          {state === S.Executed && M.detailV2.executed}
        </p>
        {(state === S.Succeeded || state === S.Queued) && (
          <Button
            className="mt-3 w-full sm:w-auto"
            disabled={!canWrite || isBusy(tx) || (state === S.Queued && !canExecute)}
            onClick={() =>
              void send({ functionName: state === S.Succeeded ? "queue" : "execute", args: [id] })
            }
          >
            {state === S.Succeeded ? M.detailV2.queue : M.detailV2.execute}
          </Button>
        )}
        {(state === S.Succeeded || state === S.Queued) && !canWrite && (
          <p className="mt-2 text-sm text-muted">
            {isConnected ? M.detailV2.switchToSend : M.detailV2.connectToSend}
          </p>
        )}
        {mayCancel && (
          <div className="mt-4 border-t border-line pt-3" data-testid="cancel-box">
            <p className="text-sm">{isGuardian ? M.detailV2.guardian : M.detailV2.proposer}</p>
            <div className="mt-2 flex flex-wrap gap-3">
              {confirmCancel ? (
                <>
                  <Button
                    variant="against"
                    disabled={!canWrite || isBusy(tx)}
                    onClick={() => {
                      setConfirmCancel(false);
                      void send({ functionName: "cancel", args: [id] });
                    }}
                  >
                    {M.detailV2.cancelForever(id.toString())}
                  </Button>
                  <Button variant="secondary" onClick={() => setConfirmCancel(false)}>
                    {M.detailV2.keep}
                  </Button>
                </>
              ) : (
                <Button
                  variant="secondary"
                  disabled={!canWrite || isBusy(tx)}
                  onClick={() => setConfirmCancel(true)}
                >
                  {M.detailV2.cancel}
                </Button>
              )}
            </div>
          </div>
        )}
        {/* Một chỗ duy nhất báo trạng thái giao dịch, cho mọi nút của trang. */}
        {state !== S.Active && (
          <div className="mt-3">
            <TxStatusView state={tx} />
          </div>
        )}
      </Card>

      <Card>
        <h2 className="font-semibold">{M.common.results(block.toString())}</h2>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Stat
            label={M.common.forLabel}
            value={formatGov(votes.for)}
            testId="tally-for"
            tint="teal"
          />
          <Stat
            label={M.common.againstLabel}
            value={formatGov(votes.against)}
            testId="tally-against"
            tint="pink"
          />
          <Stat
            label={M.detailV2.abstainLabel}
            value={formatGov(votes.abstain)}
            testId="tally-abstain"
            tint="amber"
          />
        </div>
        <div className="mt-4 space-y-3">
          <VoteBar votes={votes} />
          <QuorumGauge votes={votes} quorum={p.quorum} />
        </div>
        <p className="mt-3 text-xs text-muted">{M.detailV2.rule}</p>
      </Card>

      <VoteHistory id={id} latest={block} />

      <Card>
        <h2 className="font-semibold">{M.detailV2.timeline}</h2>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Stat label={M.common.currentBlock} value={block.toString()} />
          <Stat
            label={M.common.snapshotBlock}
            value={p.snapshot.toString()}
            hint={M.detailV2.snapshotHint}
          />
          <Stat
            label={M.common.deadlineBlock}
            value={p.deadline.toString()}
            hint={M.detailV2.deadlineHint}
          />
        </div>
        <p className="mt-3 text-xs text-muted">
          {M.detailV2.clockNote}{" "}
          {profile === DEFAULT_CHAIN_PROFILE
            ? M.detailV2.localBlocks(profile.name)
            : M.detailV2.publicBlocks(profile.displayName)}
        </p>
      </Card>
    </div>
  );
}
