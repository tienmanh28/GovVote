// Nhãn và chính sách mạng lấy từ profile chung để không gắn nhãn local cho testnet.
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
          ← Danh sách proposal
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
  if (!isConnected) blockReason = "Kết nối ví để bỏ phiếu.";
  else if (wrongChain)
    blockReason = `Ví đang ở sai mạng, hãy chuyển sang ${profile.name} (${profile.chainId}).`;
  else if (s !== 1)
    blockReason = "Chỉ bỏ phiếu được khi proposal ở trạng thái Đang bỏ phiếu (Active).";
  else if (view.hasVoted) blockReason = "Ví này đã bỏ phiếu cho proposal này.";
  else if (view.power === 0n)
    blockReason =
      "Ví này không có voting power tại block snapshot (chưa có GOV hoặc chưa delegate trước snapshot).";
  else if (view.power === undefined || view.hasVoted === undefined)
    blockReason = "Đang tải quyền bỏ phiếu…";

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
        ← Danh sách proposal
      </a>
      <a
        href={`#/verify/${id}`}
        className="ml-3 inline-flex min-h-11 items-center text-link underline"
      >
        Xác minh kết quả
      </a>
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <span className="text-sm font-semibold text-muted">Proposal #{id.toString()}</span>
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
          {p.description || "(không có mô tả)"}
        </p>
        <p className="mt-3 text-xs text-muted">
          Người tạo: <span className="font-mono break-all">{p.proposer}</span>
        </p>
      </Card>

      <Card>
        <h2 className="font-semibold">Kết quả (tại block {block.toString()})</h2>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="For (đồng ý)" value={formatGov(p.forVotes)} testId="tally-for" tint="teal" />
          <Stat
            label="Against (phản đối)"
            value={formatGov(p.againstVotes)}
            testId="tally-against"
            tint="pink"
          />
          <Stat label="Tham gia (For + Against)" value={formatGov(participated)} />
          {pastSnapshot ? (
            <Stat
              label="Quorum"
              tint="amber"
              value={view.quorum !== undefined ? formatGov(view.quorum) : "…"}
              hint="10% tổng cung tại snapshot, làm tròn lên. Thông qua khi tham gia ≥ quorum và For > Against."
            />
          ) : (
            <Stat
              label="Quorum (ước tính)"
              tint="amber"
              value={estimatedQuorum !== undefined ? formatGov(estimatedQuorum) : "…"}
              hint="Chưa qua snapshot nên contract chưa trả quorum; con số này ước tính từ tổng cung hiện tại (GOV có tổng cung cố định)."
            />
          )}
        </div>
      </Card>

      <Card>
        <h2 className="font-semibold">Mốc thời gian (tính bằng block)</h2>
        <dl className="mt-3 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Block hiện tại" value={block.toString()} />
          <Stat label="Tạo ở block" value={p.createdBlock.toString()} />
          <Stat
            label="Snapshot block"
            value={p.snapshotBlock.toString()}
            hint="Nhận phiếu từ block snapshot + 1."
          />
          <Stat
            label="Deadline block"
            value={p.deadlineBlock.toString()}
            hint="Vẫn nhận phiếu ở chính block deadline."
          />
        </dl>
        <p className="mt-3 text-xs text-muted">
          {s === 0 &&
            `Còn ${(p.snapshotBlock + 1n - block).toString()} block nữa mới bắt đầu nhận phiếu. `}
          {s === 1 && `Còn ${(p.deadlineBlock - block).toString()} block tới deadline. `}
          Đây là số block, không phải thời gian thực. Nếu mạng tạo block 12 giây/lần thì 1 block ≈
          12 giây, nhưng chỉ là ước tính;{" "}
          {profile === DEFAULT_CHAIN_PROFILE
            ? `trên ${profile.name}, block chỉ tăng khi có giao dịch hoặc lệnh anvil_mine.`
            : `trên ${profile.displayName}, thời gian thực tế phụ thuộc mạng.`}
        </p>
      </Card>

      <Card>
        <h2 className="font-semibold">Bỏ phiếu</h2>
        {address && (
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Stat
              label={
                pastSnapshot
                  ? "Voting power của ví tại snapshot"
                  : "Voting power dự kiến trước snapshot"
              }
              value={
                pastSnapshot
                  ? view.power !== undefined
                    ? formatGov(view.power)
                    : "…"
                  : `${view.expectedPower !== undefined ? formatGov(view.expectedPower) : "Đang tải"} (dự kiến, chưa chốt)`
              }
              hint={
                pastSnapshot
                  ? "getVotingPowerAt(id, ví) = getPastVotes tại snapshot."
                  : `getVotes tại block đang đọc, không phải balance; có thể đổi trước khi snapshot ${p.snapshotBlock} chốt. Không bảo đảm đây sẽ là quyền tại snapshot.`
              }
              testId="my-power"
            />
            <Stat
              label="Đã bỏ phiếu?"
              value={view.hasVoted === undefined ? "…" : view.hasVoted ? "Rồi" : "Chưa"}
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
            Bỏ phiếu For (Đồng ý)
          </Button>
          <Button
            variant="against"
            disabled={!!blockReason || !canWrite || isBusy(tx)}
            onClick={() => vote(false)}
          >
            Bỏ phiếu Against (Phản đối)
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
