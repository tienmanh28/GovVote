// Đọc số tiền người dùng gõ. Trang hiển thị kiểu Việt Nam ("5.000 GOV" là năm nghìn), nên "5.000" phải là 5000:
// đưa thẳng vào parseEther sẽ thành 5 GOV. Form luôn hiện lại số đã hiểu trước khi gửi.
import { parseEther } from "viem";

export function parseAmount(text: string): bigint | null {
  const raw = text.trim();
  // Có dấu phẩy: phẩy là phần thập phân, chấm chỉ được dùng để tách hàng nghìn.
  const vi = /^(\d+|[1-9]\d{0,2}(?:\.\d{3})+)(?:,(\d{1,18}))?$/.exec(raw);
  if (vi) return parseEther(`${vi[1]!.replaceAll(".", "")}.${vi[2] ?? "0"}`);
  // Bàn phím tiếng Anh chỉ có dấu chấm: nhận "0.01" vì không thể nhầm với hàng nghìn.
  return /^\d+\.\d{1,18}$/.test(raw) ? parseEther(raw) : null;
}
