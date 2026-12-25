// Lịch sử phiếu của một proposal, lấy từ indexer. Không đặt indexer, hoặc indexer không dùng được,
// thì thẻ này không hiện và phần còn lại của trang vẫn đọc thẳng RPC.
import { useInfiniteQuery } from "@tanstack/react-query";
import { useRef } from "react";
import { useAppConfig, useV2Config } from "../../appContext.ts";
import { M } from "../../i18n/index.ts";
import { formatGov } from "../../lib/format.ts";
import { fetchVotePage } from "../../lib/v2/voteHistory.ts";
import { Button, Card, ExplorerValue } from "../ui.tsx";

export function VoteHistory({ id, latest }: { id: bigint; latest: bigint }) {
  const { indexerUrl, chainId } = useAppConfig();
  const { governor } = useV2Config();
  // Block mới nhất đổi liên tục: đọc qua ref để không tạo truy vấn mới ở mỗi block.
  const block = useRef(latest);
  block.current = latest;
  const history = useInfiniteQuery({
    queryKey: ["vote-history", indexerUrl, chainId, governor, id.toString()],
    queryFn: ({ pageParam, signal }) =>
      fetchVotePage(
        indexerUrl!,
        pageParam,
        { chainId, governor, proposalId: id, latest: block.current, now: Date.now() },
        signal,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled: !!indexerUrl,
    retry: false,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
  const pages = history.data?.pages;
  // Lỗi khi làm mới hoặc tải trang đầu: ẩn hẳn, không để số cũ trông như số hiện tại.
  if (!pages?.length || history.isRefetchError) return null;
  const votes = pages.flatMap((p) => p.items);
  const labels = [M.common.againstLabel, M.common.forLabel, M.detailV2.abstainLabel];
  return (
    <Card>
      <div data-testid="vote-history">
        <h2 className="font-semibold">{M.detailV2.historyTitle}</h2>
        <p className="mt-1 text-xs text-muted">
          {M.detailV2.historyNote(pages[0]!.lastBlock.toString())}
        </p>
        {votes.length === 0 ? (
          <p className="mt-3 text-sm">{M.detailV2.historyEmpty}</p>
        ) : (
          <ul className="mt-3 divide-y divide-line">
            {votes.map((v) => (
              <li key={`${v.blockNumber}:${v.logIndex}`} className="py-3 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="font-semibold">{labels[v.support]}</span>
                  <span>{formatGov(v.weight)}</span>
                </div>
                <div className="mt-1 text-xs text-muted">
                  <ExplorerValue kind="address" value={v.voter} />
                </div>
                <div className="mt-1 text-xs text-muted">
                  <ExplorerValue kind="tx" value={v.txHash} />
                </div>
                {/* Lý do do người bỏ phiếu viết: văn bản thuần, React tự escape. */}
                {v.reason && <p className="mt-1 whitespace-pre-wrap wrap-anywhere">{v.reason}</p>}
              </li>
            ))}
          </ul>
        )}
        {history.hasNextPage && (
          <Button
            variant="secondary"
            className="mt-2"
            disabled={history.isFetchingNextPage}
            onClick={() => void history.fetchNextPage()}
          >
            {M.detailV2.historyMore}
          </Button>
        )}
      </div>
    </Card>
  );
}
