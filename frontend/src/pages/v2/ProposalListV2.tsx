// Danh sách proposal v2. Dưới 768px là thẻ xếp dọc; từ 768px trở lên là các dòng rộng, cùng một component.
import { useState } from "react";
import { useReadContract } from "wagmi";
import { governorAbi } from "../../abi/governor.ts";
import { useAppConfig, useV2Config } from "../../appContext.ts";
import { ReadError } from "../../components/ReadError.tsx";
import { Button, Card, Notice, Spinner, StateBadge } from "../../components/ui.tsx";
import { QuorumGauge, VoteBar } from "../../components/v2/VoteTally.tsx";
import { DataFreshness, useFreshness } from "../../lib/freshness.tsx";
import { useHeldSnapshot } from "../../lib/heldSnapshot.ts";
import { proposalWindow } from "../../lib/proposalList.ts";
import { useCurrentBlock } from "../../lib/useCurrentBlock.ts";
import { describeAction } from "../../lib/v2/actions.ts";
import { matchesV2Filter, V2_STATE_LABELS, type V2Filter } from "../../lib/v2/states.ts";
import { useDescriptions, useProposals } from "../../lib/v2/useGovernor.ts";

const FILTERS: [V2Filter, string][] = [
  ["all", "Tất cả"],
  ["open", "Đang mở"],
  ["action", "Chờ thực thi"],
  ["done", "Đã kết thúc"],
];

export function ProposalListV2() {
  const cfg = useAppConfig();
  const v2 = useV2Config();
  const contracts = { ...v2, govToken: cfg.govToken };
  const latest = useCurrentBlock();
  const [requestedPage, setPage] = useState(0n);
  const [filter, setFilter] = useState<V2Filter>("all");
  const count = useReadContract({
    chainId: cfg.chainId,
    address: v2.governor,
    abi: governorAbi,
    functionName: "proposalCount",
    blockNumber: latest,
    query: { enabled: latest !== undefined },
  });
  const total = count.data ?? 0n;
  const { reads: rowReads, rows: liveRows } = useProposals(
    proposalWindow(total, requestedPage).ids,
    latest,
  );
  const reads = [count, ...rowReads];
  const scope = `${cfg.rpcUrl}:${requestedPage}`;
  const freshness = useFreshness(reads, scope, latest);
  const view = useHeldSnapshot(
    latest !== undefined && count.data !== undefined && liveRows
      ? { block: latest, n: total, window: proposalWindow(total, requestedPage), rows: liveRows }
      : undefined,
    scope,
  );
  const descriptions = useDescriptions(view?.rows, latest);
  const stamp = <DataFreshness info={freshness} />;
  if (reads.some((q) => q.error))
    return (
      <>
        {stamp}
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
  const { n, window } = view;
  const rows = view.rows.filter((p) => matchesV2Filter(p.state, filter));
  return (
    <div className="space-y-4">
      {stamp}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-xl font-bold sm:text-2xl">Proposal chi quỹ</h1>
        <p className="text-sm text-muted" data-testid="proposal-count">
          Tổng: {n.toString()} proposal
        </p>
      </div>
      <div
        role="group"
        aria-label={window.pages > 1n ? "Lọc trong trang này" : "Lọc proposal"}
        className="flex flex-wrap gap-2"
      >
        {FILTERS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
            className={`min-h-11 rounded-full px-4 text-sm font-semibold ring-1 ${
              filter === value
                ? "bg-brand-deep text-ink ring-brand-light"
                : "bg-field text-body ring-line-strong hover:bg-line"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {window.pages > 1n && (
        <div className="flex flex-wrap items-center gap-3" aria-label="Phân trang proposal">
          <Button disabled={window.page === 0n} onClick={() => setPage(window.page - 1n)}>
            Trang mới hơn
          </Button>
          <span data-testid="page-number">
            Trang {(window.page + 1n).toString()} / {window.pages.toString()}
          </span>
          <Button
            disabled={window.page + 1n >= window.pages}
            onClick={() => setPage(window.page + 1n)}
          >
            Trang cũ hơn
          </Button>
        </div>
      )}
      {n === 0n && (
        <Notice title="Chưa có proposal nào">
          <a className="font-semibold text-link underline" href="#/create">
            Tạo proposal đầu tiên
          </a>{" "}
          để đề nghị chi tiền từ quỹ.
        </Notice>
      )}
      {n > 0n && rows.length === 0 && (
        <Notice>Không có proposal khớp bộ lọc trong trang này.</Notice>
      )}
      <ul className="space-y-3" data-testid="proposal-cards">
        {rows.map((p) => {
          const d = descriptions.get(p.id);
          const actions = p.actions.map((a) => describeAction(a, contracts));
          return (
            <li key={p.id.toString()}>
              <a href={`#/v2/proposal/${p.id}`} className="block rounded-2xl">
                <Card className="md:grid md:grid-cols-[1fr_20rem] md:gap-6">
                  <div className="min-w-0">
                    <div className="flex items-start justify-between gap-2 md:justify-start md:gap-3">
                      <span className="text-sm font-semibold text-muted">#{p.id.toString()}</span>
                      <StateBadge state={p.state} labels={V2_STATE_LABELS} />
                    </div>
                    <p className="mt-2 font-semibold text-ink wrap-anywhere">
                      {d?.text?.title ?? (d?.error ? "Không đọc được tiêu đề" : "…")}
                    </p>
                    <p className="mt-1 text-sm wrap-anywhere">
                      {actions[0]?.text}
                      {actions.length > 1 && ` và ${actions.length - 1} việc khác`}
                    </p>
                    {actions.some((a) => a.warning) && (
                      <p className="mt-1 text-sm font-semibold text-danger">
                        Có hành động cần đọc kỹ
                      </p>
                    )}
                  </div>
                  <div className="mt-4 space-y-3 md:mt-0">
                    <VoteBar votes={p.votes} />
                    <QuorumGauge votes={p.votes} quorum={p.quorum} />
                  </div>
                </Card>
              </a>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted">Dữ liệu tại block {view.block.toString()}.</p>
      <p className="flex flex-wrap gap-x-6 text-sm">
        <a href="#/ballot" className="inline-flex min-h-11 items-center text-link underline">
          Nộp phiếu đã ký
        </a>
        <a href="#/v1" className="inline-flex min-h-11 items-center text-link underline">
          Xem proposal của bản v1
        </a>
      </p>
    </div>
  );
}
