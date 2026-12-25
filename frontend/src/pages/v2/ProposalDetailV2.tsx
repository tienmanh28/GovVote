// Chi tiết proposal v2: việc sẽ chạy, kết quả phiếu, bỏ phiếu, rồi xếp lịch, thực thi hoặc hủy.
// Mỗi nút chỉ hiện ở đúng trạng thái dùng được nó; contract vẫn là nơi kiểm cuối cùng.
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
      ← Danh sách proposal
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
  if (!isConnected) blockReason = "Kết nối ví để bỏ phiếu.";
  else if (wrongChain)
    blockReason = `Ví đang ở sai mạng, hãy chuyển sang ${profile.name} (${profile.chainId}).`;
  else if (state === S.Pending) blockReason = "Chưa tới giờ bỏ phiếu.";
  else if (view.hasVoted) blockReason = "Ví này đã bỏ phiếu cho proposal này.";
  else if (view.power === 0n)
    blockReason =
      "Ví này không có voting power tại block snapshot (chưa có GOV hoặc chưa delegate trước snapshot).";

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
          Xác minh kết quả
        </a>
      </div>
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <span className="text-sm font-semibold text-muted">Proposal #{id.toString()}</span>
          <StateBadge state={state} labels={V2_STATE_LABELS} />
        </div>
        {description?.error ? (
          <Notice tone="error" title="Không đọc được mô tả">
            <p>{(description.error as Error).message}</p>
            <Button variant="secondary" className="mt-2" onClick={() => void description.refetch()}>
              Thử lại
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
              {description?.text && (description.text.body || "(không có mô tả)")}
            </p>
          </>
        )}
        <p className="mt-3 text-xs text-muted">
          Người tạo: <ExplorerValue kind="address" value={p.proposer} />
        </p>
      </Card>

      <Card>
        <h2 className="mb-3 font-semibold">
          {state === S.Executed
            ? "Đã thực hiện"
            : ([S.Canceled, S.Defeated, S.Expired] as number[]).includes(state)
              ? "Đã đề nghị nhưng không chạy"
              : "Nếu thông qua, contract sẽ"}
        </h2>
        <ActionList actions={p.actions} />
      </Card>

      {(state === S.Pending || state === S.Active) && (
        <Card>
          <h2 className="font-semibold">Bỏ phiếu</h2>
          {address && (
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Stat
                label={
                  view.pastSnapshot
                    ? "Voting power của ví tại snapshot"
                    : "Voting power hiện tại (chưa chốt)"
                }
                value={view.power === undefined ? "…" : formatGov(view.power)}
                testId="my-power"
              />
              <Stat
                label="Đã bỏ phiếu?"
                value={view.hasVoted ? "Rồi" : "Chưa"}
                testId="has-voted"
              />
            </div>
          )}
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Button variant="for" disabled={votingLocked} onClick={() => vote(SUPPORT.For)}>
              For (Đồng ý)
            </Button>
            <Button variant="against" disabled={votingLocked} onClick={() => vote(SUPPORT.Against)}>
              Against (Phản đối)
            </Button>
            <Button
              variant="secondary"
              disabled={votingLocked}
              onClick={() => vote(SUPPORT.Abstain)}
            >
              Abstain (Trắng)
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
        <h2 className="mb-3 font-semibold">Tiến trình</h2>
        <Lifecycle state={state} />
        <p className="mt-3 text-sm" data-testid="next-step">
          {state === S.Pending &&
            `Còn ${p.snapshot + 1n - block} block nữa thì nhận phiếu. Quyền biểu quyết chốt tại block ${p.snapshot}.`}
          {state === S.Active && `Còn ${p.deadline - block} block nữa thì hết giờ bỏ phiếu.`}
          {state === S.Succeeded &&
            "Đã thông qua. Ví bất kỳ bấm Xếp lịch để đưa lệnh vào Timelock (khóa chờ)."}
          {state === S.Queued &&
            (canExecute
              ? "Khóa chờ đã hết. Ví bất kỳ thực thi được."
              : `Lệnh đang nằm trong Timelock, còn khoảng ${formatDuration(p.eta - now)} mới thực thi được.`)}
          {state === S.Executed && "Timelock đã chạy đúng các hành động ở trên."}
        </p>
        {(state === S.Succeeded || state === S.Queued) && (
          <Button
            className="mt-3 w-full sm:w-auto"
            disabled={!canWrite || isBusy(tx) || (state === S.Queued && !canExecute)}
            onClick={() =>
              void send({ functionName: state === S.Succeeded ? "queue" : "execute", args: [id] })
            }
          >
            {state === S.Succeeded ? "Xếp lịch (queue)" : "Thực thi (execute)"}
          </Button>
        )}
        {(state === S.Succeeded || state === S.Queued) && !canWrite && (
          <p className="mt-2 text-sm text-muted">
            {isConnected
              ? "Chuyển ví sang đúng mạng để gửi giao dịch."
              : "Kết nối ví để gửi giao dịch."}
          </p>
        )}
        {mayCancel && (
          <div className="mt-4 border-t border-line pt-3" data-testid="cancel-box">
            <p className="text-sm">
              {isGuardian
                ? "Ví này là guardian (ví canh gác), hủy được proposal trước khi thực thi."
                : "Bạn là người tạo, hủy được khi proposal còn chờ snapshot."}
            </p>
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
                    Hủy vĩnh viễn proposal #{id.toString()}
                  </Button>
                  <Button variant="secondary" onClick={() => setConfirmCancel(false)}>
                    Giữ lại
                  </Button>
                </>
              ) : (
                <Button
                  variant="secondary"
                  disabled={!canWrite || isBusy(tx)}
                  onClick={() => setConfirmCancel(true)}
                >
                  Hủy proposal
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
        <h2 className="font-semibold">Kết quả (tại block {block.toString()})</h2>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Stat label="For (đồng ý)" value={formatGov(votes.for)} testId="tally-for" tint="teal" />
          <Stat
            label="Against (phản đối)"
            value={formatGov(votes.against)}
            testId="tally-against"
            tint="pink"
          />
          <Stat
            label="Abstain (trắng)"
            value={formatGov(votes.abstain)}
            testId="tally-abstain"
            tint="amber"
          />
        </div>
        <div className="mt-4 space-y-3">
          <VoteBar votes={votes} />
          <QuorumGauge votes={votes} quorum={p.quorum} />
        </div>
        <p className="mt-3 text-xs text-muted">
          Thông qua khi For + Abstain đạt quorum và For lớn hơn Against. Phiếu Abstain giúp đủ
          quorum nhưng không nghiêng về bên nào.
        </p>
      </Card>

      <Card>
        <h2 className="font-semibold">Mốc thời gian</h2>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Stat label="Block hiện tại" value={block.toString()} />
          <Stat
            label="Snapshot block"
            value={p.snapshot.toString()}
            hint="Nhận phiếu từ block kế tiếp."
          />
          <Stat
            label="Deadline block"
            value={p.deadline.toString()}
            hint="Vẫn nhận phiếu ở chính block này."
          />
        </div>
        <p className="mt-3 text-xs text-muted">
          Thời gian bỏ phiếu tính bằng số block, khóa chờ tính bằng giờ của chain.{" "}
          {profile === DEFAULT_CHAIN_PROFILE
            ? `Trên ${profile.name}, block chỉ tăng khi có giao dịch.`
            : `Trên ${profile.displayName}, mỗi block khoảng 12 giây.`}
        </p>
      </Card>
    </div>
  );
}
