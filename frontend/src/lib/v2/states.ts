// Tám trạng thái của Governor, đúng thứ tự enum ProposalState của OpenZeppelin.
import { GOVERNOR_STATE } from "../../../../shared/verification/governor.ts";

export { GOVERNOR_STATE };
export const V2_STATE_LABELS = [
  { name: "Pending", vi: "Chờ snapshot", tone: "bg-amber-deep text-amber-lit" },
  { name: "Active", vi: "Đang bỏ phiếu", tone: "bg-teal-deep text-teal-lit" },
  { name: "Canceled", vi: "Đã hủy", tone: "bg-line text-ink" },
  { name: "Defeated", vi: "Không thông qua", tone: "bg-pink-deep text-pink-text" },
  { name: "Succeeded", vi: "Thông qua", tone: "bg-success-bg text-success" },
  { name: "Queued", vi: "Đang khóa chờ", tone: "bg-violet-deep text-link" },
  { name: "Expired", vi: "Hết hạn", tone: "bg-line text-ink" },
  { name: "Executed", vi: "Đã thực thi", tone: "bg-success-bg text-success" },
] as const;

export function v2StateLabel(state: number | bigint): string {
  const s = V2_STATE_LABELS[Number(state)];
  return s ? `${s.vi} (${s.name})` : `Trạng thái không xác định (${String(state)})`;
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
  if (seconds <= 0n) return "0 phút";
  const minutes = (seconds + 59n) / 60n;
  const parts = [
    [minutes / 1440n, "ngày"],
    [(minutes / 60n) % 24n, "giờ"],
    [minutes % 60n, "phút"],
  ] as const;
  return parts
    .filter(([n]) => n > 0n)
    .map(([n, unit]) => `${n} ${unit}`)
    .join(" ");
}
