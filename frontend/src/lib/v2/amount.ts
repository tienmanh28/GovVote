// Đọc số tiền người dùng gõ, theo đúng kiểu số mà trang đang hiển thị. Tiếng Anh: "5,000" là 5000, "1.5" là 1,5.
// Tiếng Việt ("5.000 GOV" là năm nghìn), nên "5.000" phải là 5000:
// đưa thẳng vào parseEther sẽ thành 5 GOV. Form luôn hiện lại số đã hiểu trước khi gửi.
import { getLang, type Lang } from "../../i18n/index.ts";
import { formatEther, parseEther } from "viem";

export function parseAmount(text: string, lang: Lang = getLang()): bigint | null {
  const raw = text.trim();
  if (lang === "en") {
    const en = /^(\d+|[1-9]\d{0,2}(?:,\d{3})+)(?:\.(\d{1,18}))?$/.exec(raw);
    return en ? parseEther(`${en[1]!.replaceAll(",", "")}.${en[2] ?? "0"}`) : null;
  }
  // Có dấu phẩy: phẩy là phần thập phân, chấm chỉ được dùng để tách hàng nghìn.
  const vi = /^(\d+|[1-9]\d{0,2}(?:\.\d{3})+)(?:,(\d{1,18}))?$/.exec(raw);
  if (vi) return parseEther(`${vi[1]!.replaceAll(".", "")}.${vi[2] ?? "0"}`);
  // Bàn phím tiếng Anh chỉ có dấu chấm: nhận "0.01" vì không thể nhầm với hàng nghìn.
  return /^\d+\.\d{1,18}$/.test(raw) ? parseEther(raw) : null;
}

/**
 * Viết lại số đang gõ khi đổi ngôn ngữ, để giá trị không đổi theo: "5.000" (vi) thành "5000" (en),
 * không thành 5. Chữ chưa đọc được thì giữ nguyên.
 */
export function retypeAmount(text: string, from: Lang, to: Lang): string {
  const value = parseAmount(text, from);
  if (value === null) return text;
  const plain = formatEther(value).replace(/\.0$/, "");
  return to === "vi" ? plain.replace(".", ",") : plain;
}
