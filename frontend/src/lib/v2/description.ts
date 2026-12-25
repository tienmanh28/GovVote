// Governor chỉ có MỘT chuỗi mô tả. Quy ước của GovVote: dòng đầu là tiêu đề, phần còn lại là nội dung,
// cuối cùng là đuôi "#proposer=0x…" mà OpenZeppelin kiểm: người khác chép nguyên mô tả để gửi trước sẽ bị từ chối.
import { M } from "../../i18n/index.ts";
import { checkProposalInput } from "../bytes.ts";

export const MAX_TITLE_BYTES = 100;
export const MAX_BODY_BYTES = 1000;
const SUFFIX = /\n*#proposer=(0x[0-9a-fA-F]{40})$/;

export function checkDescription(title: string, body: string) {
  const check = checkProposalInput(title, body, MAX_TITLE_BYTES, MAX_BODY_BYTES);
  const titleError = check.titleError ?? (title.trim() === "" ? M.errors.emptyTitle : null);
  return { ...check, titleError, ok: !titleError && !check.descriptionError };
}

export function composeDescription(title: string, body: string, proposer: string): string {
  // Ô tiêu đề là một dòng, nhưng dán từ nơi khác vẫn có thể mang xuống dòng.
  const parts = [title.replace(/\s+/g, " ").trim(), body.trim(), `#proposer=${proposer}`];
  return parts.filter(Boolean).join("\n\n");
}

export function parseDescription(text: string): { title: string; body: string } {
  const plain = text.replace(SUFFIX, "");
  const newline = plain.indexOf("\n");
  const title = (newline < 0 ? plain : plain.slice(0, newline)).trim();
  return {
    title: title || M.createV2.emptyTitle,
    body: newline < 0 ? "" : plain.slice(newline).trim(),
  };
}
