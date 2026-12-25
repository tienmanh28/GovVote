// Quỹ: tiền nằm ở Timelock. Chỉ một proposal thông qua và hết khóa chờ mới chi được.
import { useAppConfig, useV2Config } from "../../appContext.ts";
import { ReadError } from "../../components/ReadError.tsx";
import { Card, ExplorerValue, Spinner, Stat } from "../../components/ui.tsx";
import { formatAmount, formatGov } from "../../lib/format.ts";
import { DataFreshness, useFreshness } from "../../lib/freshness.tsx";
import { useHeldSnapshot } from "../../lib/heldSnapshot.ts";
import { useCurrentBlock } from "../../lib/useCurrentBlock.ts";
import { formatDuration } from "../../lib/v2/states.ts";
import { useGovernorSettings } from "../../lib/v2/useGovernor.ts";

export function Treasury() {
  const cfg = useAppConfig();
  const { governor, timelock } = useV2Config();
  const latest = useCurrentBlock();
  const { reads, settings, treasuryEth } = useGovernorSettings(latest);
  const freshness = useFreshness(reads, cfg.rpcUrl, latest);
  const view = useHeldSnapshot(
    latest !== undefined && settings && treasuryEth !== undefined
      ? { block: latest, s: settings, eth: treasuryEth }
      : undefined,
    cfg.rpcUrl,
  );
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
  const { s, eth } = view;
  return (
    <div className="space-y-4">
      {stamp}
      <h1 className="text-xl font-bold sm:text-2xl">Quỹ (treasury)</h1>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Stat label="GOV trong quỹ" value={formatGov(s.treasuryGov)} testId="treasury-gov" />
        <Stat
          label="ETH trong quỹ"
          value={formatAmount(eth, "ETH")}
          testId="treasury-eth"
          tint="teal"
        />
      </div>
      <Card>
        <h2 className="font-semibold">Tiền ra khỏi quỹ bằng cách nào</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
          <li>Có người tạo proposal ghi rõ số tiền và người nhận.</li>
          <li>
            Proposal thông qua: For + Abstain đạt {s.quorumPercent.toString()}% tổng cung và For lớn
            hơn Against.
          </li>
          <li>
            Lệnh chi vào Timelock (hợp đồng khóa chờ), nằm đó {formatDuration(s.minDelay)} để mọi
            người kịp phản ứng.
          </li>
          <li>Hết khóa chờ, ví bất kỳ bấm thực thi và tiền được gửi đi.</li>
        </ol>
        <p className="mt-3 text-sm text-muted">
          Không ví nào tự rút được quỹ. Guardian (ví canh gác) chỉ có quyền hủy proposal trước khi
          thực thi.
        </p>
      </Card>
      <Card>
        <h2 className="font-semibold">Luật đang áp dụng</h2>
        <p className="mt-1 text-xs text-muted">
          Đọc từ contract tại block {view.block.toString()}.
        </p>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Stat
            label="Quorum"
            tint="amber"
            value={`${s.quorumPercent}% tổng cung`}
            hint="Tính trên For + Abstain, theo tổng cung tại snapshot."
          />
          <Stat
            label="Ngưỡng tạo proposal"
            value={formatGov(s.threshold)}
            hint="Voting power tối thiểu ở block trước."
          />
          <Stat label="Khóa chờ (timelock)" tint="teal" value={formatDuration(s.minDelay)} />
          <Stat label="Chờ snapshot" value={`${s.votingDelay} block`} />
          <Stat label="Thời gian bỏ phiếu" value={`${s.votingPeriod} block`} />
        </div>
      </Card>
      <Card>
        <h2 className="font-semibold">Địa chỉ</h2>
        <dl className="mt-3 space-y-3 text-sm">
          {(
            [
              ["Quỹ (TimelockController)", timelock],
              ["Governor", governor],
              ["GovToken", cfg.govToken],
              ["Guardian", s.guardian],
            ] as const
          ).map(([label, value]) => (
            <div key={label}>
              <dt className="text-muted">{label}</dt>
              <dd>
                <ExplorerValue kind="address" value={value} />
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-xs text-muted">
          Ai cũng nạp được: gửi GOV hoặc ETH tới địa chỉ quỹ. Tiền đã gửi chỉ lấy ra được bằng
          proposal.
        </p>
      </Card>
    </div>
  );
}
