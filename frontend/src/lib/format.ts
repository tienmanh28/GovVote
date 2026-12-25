// Định dạng hiển thị (hàm thuần, không gọi RPC).
import { M, getLang } from "../i18n/index.ts";
import type { Dict } from "../i18n/vi.ts";
import { formatEther, type Address } from "viem";

/**
 * wei → chuỗi GOV có đơn vị. Tiếng Việt: "." hàng nghìn, "," thập phân; tiếng Anh thì ngược lại.
 * Ví dụ: 600000000000000000000000n → "600.000 GOV". Dùng formatEther của viem nên không mất độ chính xác
 * (không đổi sang Number).
 */
export function formatGov(wei: bigint): string {
  return formatAmount(wei, "GOV");
}

export function formatAmount(wei: bigint, unit: "GOV" | "ETH"): string {
  const negative = wei < 0n;
  const [intPart = "0", fracPart] = formatEther(negative ? -wei : wei).split(".");
  const [thousands, decimal] = getLang() === "vi" ? [".", ","] : [",", "."];
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, thousands);
  return `${negative ? "-" : ""}${grouped}${fracPart ? `${decimal}${fracPart}` : ""} ${unit}`;
}

/** 0x7099…79C8: rút gọn địa chỉ để không tràn màn hình hẹp. Địa chỉ đầy đủ vẫn hiện ở chỗ cần đối chiếu. */
export function shortAddress(address: Address | string): string {
  return address.length > 12 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address;
}

type StateName = Exclude<keyof Dict["state"], "unknown">;
/** `vi` là nhãn theo ngôn ngữ đang chọn, đọc tại lúc dùng (getter) chứ không chốt lúc nạp module. */
export function stateEntry<N extends StateName>(name: N, tone: string) {
  return {
    name,
    get vi(): string {
      return M.state[name];
    },
    tone,
  };
}

/** "Chờ snapshot (Pending)"; bỏ phần trong ngoặc khi nhãn trùng tên enum. */
export function labelText(s: { name: string; vi: string }): string {
  return s.vi === s.name ? s.name : `${s.vi} (${s.name})`;
}

/** Thứ tự phải khớp enum State trong src/GovVote.sol: Pending, Active, Succeeded, Defeated. */
export const STATE_LABELS = [
  stateEntry("Pending", "bg-amber-deep text-amber-lit"),
  stateEntry("Active", "bg-teal-deep text-teal-lit"),
  stateEntry("Succeeded", "bg-success-bg text-success"),
  stateEntry("Defeated", "bg-pink-deep text-pink-text"),
] as const;

export function stateLabel(state: number | bigint): string {
  const s = STATE_LABELS[Number(state)];
  return s ? labelText(s) : M.state.unknown(String(state));
}
