// Proposal đang ở đâu trên đường từ lúc tạo tới lúc chi quỹ.
import { M } from "../../i18n/index.ts";
import { GOVERNOR_STATE as S } from "../../lib/v2/states.ts";

/** Bước đang đứng của các trạng thái còn đi tiếp được. */
const CURRENT: Record<number, number> = {
  [S.Pending]: 0,
  [S.Active]: 1,
  [S.Succeeded]: 2,
  [S.Queued]: 3,
  [S.Executed]: 4,
};

export function Lifecycle({ state }: { state: number }) {
  const current = CURRENT[state];
  // Đã hủy, không thông qua, hết hạn: đường đi dừng lại, không vẽ như đang đi tiếp.
  if (current === undefined)
    return (
      <p className="text-sm">{state === S.Defeated ? M.lifecycle.defeated : M.lifecycle.stopped}</p>
    );
  return (
    <ol className="grid grid-cols-1 gap-2 sm:grid-cols-5" data-testid="lifecycle">
      {M.lifecycle.steps.map((label, i) => {
        const done = i < current || state === S.Executed;
        const now = i === current && !done;
        return (
          <li
            key={label}
            aria-current={now ? "step" : undefined}
            className={`flex items-center gap-2 border-l-2 py-1 pl-3 text-sm sm:border-t-2 sm:border-l-0 sm:pt-2 sm:pl-0 ${
              now
                ? "border-teal-lit font-semibold text-ink"
                : done
                  ? "border-success-fill text-body"
                  : "border-line-strong text-muted"
            }`}
          >
            {label}
            {done && <span className="text-success">✓</span>}
          </li>
        );
      })}
    </ol>
  );
}
