// Nhãn và chính sách mạng lấy từ profile chung để không gắn nhãn local cho testnet.
import { M } from "../i18n/index.ts";
import { requireChainProfile, DEFAULT_CHAIN_PROFILE } from "../../../shared/chains.ts";
import { useFreshness, DataFreshness } from "../lib/freshness.tsx";
import { ReadError } from "../components/ReadError.tsx";
// Chi tiết proposal: getProposal, state, quorumVotes (chỉ khi đã qua snapshot), và với ví đang kết nối:
// hasVoted, getVotingPowerAt. Mọi lệnh đọc dùng cùng một block. Nút vote chỉ bật khi Active, chưa vote
// và voting power tại snapshot > 0; nếu contract vẫn revert thì lỗi hiện theo errors.ts.
import { useConfig, useReadContract } from "wagmi";
import { simulateContract, writeContract } from "wagmi/actions";
import { govTokenAbi } from "../abi/govToken.ts";
import { govVoteAbi } from "../abi/govVote.ts";
import { useAppConfig, useWallet } from "../appContext.ts";
import {
  Button,
  Card,
  Notice,
  Spinner,
  StateBadge,
  Stat,
  TxStatusView,
} from "../components/ui.tsx";
import { toUserMessage } from "../errors.ts";
import { formatGov } from "../lib/format.ts";
import { useHeldSnapshot } from "../lib/heldSnapshot.ts";
import { isBusy } from "../lib/txMachine.ts";
import { useCurrentBlock } from "../lib/useCurrentBlock.ts";
import { useTx } from "../lib/useTx.ts";

const BPS = 10_000n;

export function ProposalDetail({ id }: { id: bigint }) {
  const cfg = useAppConfig();
  const profile = requireChainProfile(cfg.chainId);
  const wagmiConfig = useConfig();
  const { address, canWrite, isConnected, wrongChain } = useWallet();
  const latest = useCurrentBlock();
  // Khi v2 là bản chính, danh sách của v1 nằm ở trang lưu trữ.
  const listHref = cfg.v2 ? "#/v1" : "#/";
  const at = { blockNumber: latest } as const;
  const base = { address: cfg.govVote, abi: govVoteAbi } as const;
  const q = (enabled: boolean) => ({ enabled: latest !== undefined && enabled });

  const proposal = useReadContract({
    chainId: cfg.chainId,
    ...base,
    functionName: "getProposal",
    args: [id],
    ...at,
    query: q(true),
  });
  const state = useReadContract({
    chainId: cfg.chainId,
    ...base,
    functionName: "state",
    args: [id],
    ...at,
    query: q(true),
  });
  const next = proposal.data;
  // quorumVotes và getVotingPowerAt revert SnapshotNotFinalized khi block <= snapshot, nên chỉ gọi sau snapshot.
  const nextPastSnapshot = !!next && latest !== undefined && latest > next.snapshotBlock;
  const quorum = useReadContract({
    chainId: cfg.chainId,
    ...base,
    functionName: "quorumVotes",
    args: [id],
    ...at,
    query: q(nextPastSnapshot),
  });
  // Trong Pending: quorum ƯỚC TÍNH từ tổng cung hiện tại (GovToken có tổng cung cố định, đặc tả mục 3.6).
  const quorumBps = useReadContract({
    chainId: cfg.chainId,
    ...base,
    functionName: "quorumBps",
    query: q(!!next && !nextPastSnapshot),
  });
  const supply = useReadContract({
    chainId: cfg.chainId,
    address: cfg.govToken,
    abi: govTokenAbi,
    functionName: "totalSupply",
    ...at,
    query: q(!!next && !nextPastSnapshot),
  });
  const hasVoted = useReadContract({
    chainId: cfg.chainId,
    ...base,
    functionName: "hasVoted",
    args: [id, address!],
    ...at,
    query: q(!!address),
  });
  const power = useReadContract({
    chainId: cfg.chainId,
    ...base,
    functionName: "getVotingPowerAt",
    args: [id, address!],
    ...at,
    query: q(!!address && nextPastSnapshot),
  });
  const expectedPower = useReadContract({
    chainId: cfg.chainId,
    address: cfg.govToken,
    abi: govTokenAbi,
    functionName: "getVotes",
    args: [address!],
    ...at,
    query: q(!!address && !nextPastSnapshot),
  });
  const { state: tx, run } = useTx();

  const reads = [
    proposal,
    state,
    ...(nextPastSnapshot ? [quorum] : [quorumBps, supply]),
    ...(address ? [hasVoted, ...(nextPastSnapshot ? [power] : [expectedPower])] : []),
  ];
  const freshness = useFreshness(reads, `${cfg.rpcUrl}:${address ?? ""}`, latest);
  // Trang chỉ vẽ từ `view`: số liệu trọn vẹn của MỘT block, giữ nguyên tới khi block mới đọc xong hết.
  const view = useHeldSnapshot(
    next &&
      state.data !== undefined &&
      latest !== undefined &&
      reads.every((r) => r.data !== undefined)
      ? {
          block: latest,
          p: next,
          s: state.data,
          pastSnapshot: nextPastSnapshot,
          quorum: quorum.data,
          estimatedQuorum:
            supply.data !== undefined && quorumBps.data !== undefined
              ? (supply.data * quorumBps.data + BPS - 1n) / BPS
              : undefined,
          hasVoted: hasVoted.data,
          power: power.data,
          expectedPower: expectedPower.data,
        }
      : undefined,
    `${cfg.rpcUrl}:${address ?? ""}:${id}`,
  );
  const stamp = <DataFreshness info={freshness} />;
  if (reads.some((q) => q.error))
    return (
      <>
        {stamp}
        <ReadError queries={reads} />
      </>
    );

  if (proposal.error) {
    return (
      <div className="space-y-3">
        <a href={listHref} className="text-sm text-link underline">
          {M.common.backToList}
        </a>
        <Notice tone="error">{toUserMessage(proposal.error)}</Notice>
      </div>
    );
  }
  if (!view)
    return (
      <>
        {stamp}
        <Spinner />
      </>
    );

  const { block, p, s, pastSnapshot, estimatedQuorum } = view;
  const participated = p.forVotes + p.againstVotes;

  // Lý do khóa nút vote, theo đúng thứ tự kiểm tra của castVote.
  let blockReason: string | null = null;
  if (!isConnected) blockReason = M.common.connectToVote;
  else if (wrongChain) blockReason = M.common.wrongNetwork(profile.name, profile.chainId);
  else if (s !== 1) blockReason = M.detail.onlyActive;
  else if (view.hasVoted) blockReason = M.common.alreadyVoted;
  else if (view.power === 0n) blockReason = M.common.noPowerAtSnapshot;
  else if (view.power === undefined || view.hasVoted === undefined)
    blockReason = M.detail.loadingRights;

  const vote = (support: boolean) =>
    run(async (assertCurrent) => {
      const { request } = await simulateContract(wagmiConfig, {
        ...base,
        functionName: "castVote",
        args: [id, support],
        account: address!,
        chainId: cfg.chainId,
      });
      assertCurrent();
      return writeContract(wagmiConfig, request);
    });

  return (
    <div className="space-y-4">
      {stamp}
      <a href={listHref} className="inline-flex min-h-11 items-center text-sm text-link underline">
        {M.common.backToList}
      </a>
      <a
        href={`#/verify/${id}`}
        className="ml-3 inline-flex min-h-11 items-center text-link underline"
      >
        {M.common.verifyResult}
      </a>
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <span className="text-sm font-semibold text-muted">
            {M.common.proposalN(id.toString())}
          </span>
          <StateBadge state={s} />
        </div>
        {/* Title và description luôn là văn bản thuần: React escape nội dung, không chèn HTML thô. */}
        <h1
          className="mt-2 text-xl font-bold wrap-anywhere sm:text-2xl"
          data-testid="proposal-title"
        >
          {p.title}
        </h1>
        <p
          className="mt-3 whitespace-pre-wrap text-body wrap-anywhere"
          data-testid="proposal-description"
        >
          {p.description || M.common.noDescription}
        </p>
        <p className="mt-3 text-xs text-muted">
          {M.common.creator} <span className="font-mono break-all">{p.proposer}</span>
        </p>
      </Card>

      <Card>
        <h2 className="font-semibold">{M.common.results(block.toString())}</h2>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat
            label={M.common.forLabel}
            value={formatGov(p.forVotes)}
            testId="tally-for"
            tint="teal"
          />
          <Stat
            label={M.common.againstLabel}
            value={formatGov(p.againstVotes)}
            testId="tally-against"
            tint="pink"
          />
          <Stat label={M.detail.participation} value={formatGov(participated)} />
          {pastSnapshot ? (
            <Stat
              label="Quorum"
              tint="amber"
              value={view.quorum !== undefined ? formatGov(view.quorum) : "…"}
              hint={M.detail.quorumHint}
            />
          ) : (
            <Stat
              label={M.detail.estimatedQuorum}
              tint="amber"
              value={estimatedQuorum !== undefined ? formatGov(estimatedQuorum) : "…"}
              hint={M.detail.estimatedHint}
            />
          )}
        </div>
      </Card>

      <Card>
        <h2 className="font-semibold">{M.detail.timeline}</h2>
        <dl className="mt-3 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <Stat label={M.common.currentBlock} value={block.toString()} />
          <Stat label={M.detail.createdAt} value={p.createdBlock.toString()} />
          <Stat
            label={M.common.snapshotBlock}
            value={p.snapshotBlock.toString()}
            hint={M.detail.snapshotHint}
          />
          <Stat
            label={M.common.deadlineBlock}
            value={p.deadlineBlock.toString()}
            hint={M.detail.deadlineHint}
          />
        </dl>
        <p className="mt-3 text-xs text-muted">
          {s === 0 && M.detail.untilOpen((p.snapshotBlock + 1n - block).toString())}
          {s === 1 && M.detail.untilDeadline((p.deadlineBlock - block).toString())}
          {M.detail.blockNote}{" "}
          {profile === DEFAULT_CHAIN_PROFILE
            ? M.detail.localBlocks(profile.name)
            : M.detail.publicBlocks(profile.displayName)}
        </p>
      </Card>

      <Card>
        <h2 className="font-semibold">{M.common.vote}</h2>
        {address && (
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Stat
              label={pastSnapshot ? M.common.powerAtSnapshot : M.detail.expectedPowerLabel}
              value={
                pastSnapshot
                  ? view.power !== undefined
                    ? formatGov(view.power)
                    : "…"
                  : `${view.expectedPower !== undefined ? formatGov(view.expectedPower) : M.detail.loadingShort} ${M.detail.expected}`
              }
              hint={
                pastSnapshot ? M.detail.powerHint : M.detail.expectedHint(String(p.snapshotBlock))
              }
              testId="my-power"
            />
            <Stat
              label={M.common.votedLabel}
              value={
                view.hasVoted === undefined
                  ? "…"
                  : view.hasVoted
                    ? M.common.voted
                    : M.common.notVoted
              }
              testId="has-voted"
            />
          </div>
        )}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Button
            variant="for"
            disabled={!!blockReason || !canWrite || isBusy(tx)}
            onClick={() => vote(true)}
          >
            {M.detail.voteFor}
          </Button>
          <Button
            variant="against"
            disabled={!!blockReason || !canWrite || isBusy(tx)}
            onClick={() => vote(false)}
          >
            {M.detail.voteAgainst}
          </Button>
        </div>
        {blockReason && (
          <p className="mt-2 text-sm text-muted" data-testid="vote-blocked-reason">
            {blockReason}
          </p>
        )}
        <div className="mt-3">
          <TxStatusView state={tx} />
        </div>
      </Card>
    </div>
  );
}
