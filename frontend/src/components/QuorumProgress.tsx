import { M } from "../i18n/index.ts";
import { formatGov } from "../lib/format.ts";
import { quorumProgress } from "../lib/proposalList.ts";
export function QuorumProgress({
  forVotes,
  againstVotes,
  quorum,
}: {
  forVotes: bigint;
  againstVotes: bigint;
  quorum?: bigint;
}) {
  if (quorum === undefined) return <p className="mt-2 text-xs text-muted">{M.quorum.notYet}</p>;
  if (quorum <= 0n) return <p role="alert">{M.quorum.invalid}</p>;
  const progress = quorumProgress(forVotes, againstVotes, quorum);
  return (
    <div className="mt-2 text-xs text-muted" data-testid="quorum-progress">
      <p className="wrap-anywhere">
        Quorum: {formatGov(progress.participation)} / {formatGov(quorum)} · {progress.percent} ·{" "}
        <span className="whitespace-nowrap">{progress.met ? M.quorum.met : M.quorum.unmet}</span>
      </p>
      <div
        role="progressbar"
        aria-label={M.quorum.progress}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress.bar}
        aria-valuetext={`${progress.percent}, ${progress.met ? M.quorum.ariaMet : M.quorum.ariaUnmet}`}
        className="gauge my-1.5 h-2.5 overflow-hidden"
      >
        <div style={{ width: `${progress.bar}%` }} className="gauge-fill" />
      </div>
      <p>{M.quorum.note}</p>
    </div>
  );
}
