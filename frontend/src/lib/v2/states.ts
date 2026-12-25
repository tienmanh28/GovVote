// Tám trạng thái của Governor, đúng thứ tự enum ProposalState của OpenZeppelin.
import { M } from "../../i18n/index.ts";
import { labelText, stateEntry } from "../format.ts";
import { GOVERNOR_STATE } from "../../../../shared/verification/governor.ts";

export { GOVERNOR_STATE };
export const V2_STATE_LABELS = [
  stateEntry("Pending", "bg-amber-deep text-amber-lit"),
  stateEntry("Active", "bg-teal-deep text-teal-lit"),
  stateEntry("Canceled", "bg-line text-ink"),
  stateEntry("Defeated", "bg-pink-deep text-pink-text"),
  stateEntry("Succeeded", "bg-success-bg text-success"),
  stateEntry("Queued", "bg-violet-deep text-link"),
  stateEntry("Expired", "bg-line text-ink"),
  stateEntry("Executed", "bg-success-bg text-success"),
] as const;

export function v2StateLabel(state: number | bigint): string {
  const s = V2_STATE_LABELS[Number(state)];
  return s ? labelText(s) : M.state.unknown(String(state));
}

export type V2Filter = "all" | "open" | "action" | "done";
/** Lọc theo việc người xem làm được: bỏ phiếu, đưa đi thực thi, hay chỉ xem lại. */
export function matchesV2Filter(state: number, filter: V2Filter): boolean {
  const S = GOVERNOR_STATE;
  if (filter === "all") return true;
  if (filter === "open") return state === S.Pending || state === S.Active;
  const action = state === S.Succeeded || state === S.Queued;
  return filter === "action" ? action : !action && state !== S.Pending && state !== S.Active;
}

/** Ai được hủy: guardian ở mọi bước trước khi thực thi; người tạo chỉ khi còn chờ snapshot. */
export function canCancel(
  state: number,
  wallet: string | undefined,
  proposer: string,
  guardian: string,
): boolean {
  if (!wallet) return false;
  const is = (a: string) => a.toLowerCase() === wallet.toLowerCase();
  const S = GOVERNOR_STATE;
  if (is(guardian))
    return ([S.Pending, S.Active, S.Succeeded, S.Queued] as number[]).includes(state);
  return state === S.Pending && is(proposer);
}

/** "1 giờ 5 phút", dùng cho khóa chờ. Làm tròn lên phút để không báo xong sớm. */
export function formatDuration(seconds: bigint): string {
  if (seconds <= 0n) return M.duration.zero;
  const minutes = (seconds + 59n) / 60n;
  const parts = [
    [minutes / 1440n, M.duration.day],
    [(minutes / 60n) % 24n, M.duration.hour],
    [minutes % 60n, M.duration.minute],
  ] as const;
  return parts
    .filter(([n]) => n > 0n)
    .map(([n, unit]) => unit(n))
    .join(" ");
}
