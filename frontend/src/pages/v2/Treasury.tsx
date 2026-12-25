// Quỹ: tiền nằm ở Timelock. Chỉ một proposal thông qua và hết khóa chờ mới chi được.
import { M } from "../../i18n/index.ts";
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
      <h1 className="text-xl font-bold sm:text-2xl">{M.treasury.heading}</h1>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Stat label={M.common.treasuryGov} value={formatGov(s.treasuryGov)} testId="treasury-gov" />
        <Stat
          label={M.common.treasuryEth}
          value={formatAmount(eth, "ETH")}
          testId="treasury-eth"
          tint="teal"
        />
      </div>
      <Card>
        <h2 className="font-semibold">{M.treasury.how}</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
          <li>{M.treasury.step1}</li>
          <li>{M.treasury.step2(s.quorumPercent.toString())}</li>
          <li>{M.treasury.step3(formatDuration(s.minDelay))}</li>
          <li>{M.treasury.step4}</li>
        </ol>
        <p className="mt-3 text-sm text-muted">{M.treasury.nobody}</p>
      </Card>
      <Card>
        <h2 className="font-semibold">{M.treasury.rules}</h2>
        <p className="mt-1 text-xs text-muted">{M.treasury.readAt(view.block.toString())}</p>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Stat
            label="Quorum"
            tint="amber"
            value={M.treasury.ofSupply(String(s.quorumPercent))}
            hint={M.treasury.quorumHint}
          />
          <Stat
            label={M.common.threshold}
            value={formatGov(s.threshold)}
            hint={M.treasury.thresholdHint}
          />
          <Stat label={M.treasury.delay} tint="teal" value={formatDuration(s.minDelay)} />
          <Stat label={M.treasury.votingDelay} value={`${s.votingDelay} block`} />
          <Stat label={M.treasury.votingPeriod} value={`${s.votingPeriod} block`} />
        </div>
      </Card>
      <Card>
        <h2 className="font-semibold">{M.treasury.addresses}</h2>
        <dl className="mt-3 space-y-3 text-sm">
          {(
            [
              [M.treasury.treasury, timelock],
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
        <p className="mt-3 text-xs text-muted">{M.treasury.deposit}</p>
      </Card>
    </div>
  );
}
