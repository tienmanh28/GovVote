// Tỉ lệ ba loại phiếu và tiến độ quorum. Quorum đo For + Abstain; thắng khi đủ quorum VÀ For > Against.
import { M, locale } from "../../i18n/index.ts";
import { formatGov } from "../../lib/format.ts";
import { quorumProgress } from "../../lib/proposalList.ts";
import type { ProposalV2 } from "../../lib/v2/useGovernor.ts";

const PARTS = [
  { key: "for", label: "For", tone: "bg-teal-lit" },
  { key: "against", label: "Against", tone: "bg-pink-lit" },
  { key: "abstain", label: "Abstain", tone: "bg-amber-lit" },
] as const;

export function VoteBar({ votes }: { votes: ProposalV2["votes"] }) {
  const total = votes.for + votes.against + votes.abstain;
  // Làm tròn một chữ số thập phân; số chính xác nằm ở các ô bên cạnh.
  const percent = (n: bigint) =>
    total === 0n ? 0 : Math.round(Number((n * 10_000n) / total) / 10) / 10;
  return (
    <div data-testid="vote-bar">
      <div
        role="img"
        aria-label={PARTS.map((p) => `${p.label} ${percent(votes[p.key])}%`).join(", ")}
        className="flex h-3 overflow-hidden rounded-full bg-line"
      >
        {PARTS.map((p) => (
          <div key={p.key} className={p.tone} style={{ width: `${percent(votes[p.key])}%` }} />
        ))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {PARTS.map((p) => (
          <li key={p.key} className="inline-flex items-center gap-1.5">
            <span aria-hidden className={`size-2.5 rounded-full ${p.tone}`} />
            {p.label} {percent(votes[p.key]).toLocaleString(locale())}%
          </li>
        ))}
      </ul>
    </div>
  );
}

export function QuorumGauge({ votes, quorum }: { votes: ProposalV2["votes"]; quorum?: bigint }) {
  if (quorum === undefined) return <p className="text-xs text-muted">{M.quorum.afterSnapshot}</p>;
  // Governance có thể đặt quorum 0%; khi đó không có mẫu số để tính phần trăm.
  if (quorum === 0n) return <p className="text-xs text-danger">{M.quorum.zero}</p>;
  const { participation, met, percent, bar } = quorumProgress(votes.for, votes.abstain, quorum);
  return (
    <div className="text-xs text-muted" data-testid="quorum-progress">
      <p className="wrap-anywhere">
        Quorum: {formatGov(participation)} / {formatGov(quorum)} · {percent} ·{" "}
        <span className="whitespace-nowrap">{met ? M.quorum.met : M.quorum.unmet}</span>
      </p>
      <div
        role="progressbar"
        aria-label={M.quorum.progress}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={bar}
        aria-valuetext={`${percent}, ${met ? M.quorum.ariaMet : M.quorum.ariaUnmet}`}
        className="gauge my-1.5 h-2.5 overflow-hidden"
      >
        <div style={{ width: `${bar}%` }} className="gauge-fill" />
      </div>
    </div>
  );
}
