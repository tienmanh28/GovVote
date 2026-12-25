// Ngôn ngữ đang chọn là một biến của module. Code đọc chữ qua `M.nhóm.khóa` tại lúc render; `M` là live binding
// của ES module nên đổi ngôn ngữ là mọi lần đọc sau nhận chữ mới. App và ReliableApp gọi useLang() để render lại,
// không remount, nên route và kết nối ví giữ nguyên.
import { useSyncExternalStore } from "react";
import { vi, type Dict } from "./vi.ts";
import { en } from "./en.ts";

export type Lang = "vi" | "en";
export const DICTIONARIES: Record<Lang, Dict> = { vi, en };
const STORAGE_KEY = "govvote.lang";

const isLang = (v: unknown): v is Lang => v === "vi" || v === "en";

/** ?lang= thắng lựa chọn đã nhớ; không có gì thì tiếng Việt. */
export function initialLang(search: string, stored: unknown): Lang {
  const query = new URLSearchParams(search).get("lang");
  return isLang(query) ? query : isLang(stored) ? stored : "vi";
}

function readStored(): unknown {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    // Chế độ riêng tư hoặc trình duyệt chặn storage: dùng mặc định.
    return null;
  }
}

function remember(lang: Lang) {
  try {
    window.localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // Không nhớ được thì lựa chọn vẫn có hiệu lực tới khi tải lại trang.
  }
}

let current: Lang = "vi";
export let M: Dict = vi;
const listeners = new Set<() => void>();

function apply(lang: Lang) {
  current = lang;
  M = DICTIONARIES[lang];
  if (typeof document !== "undefined") {
    document.documentElement.lang = lang;
    document.querySelector('meta[name="description"]')?.setAttribute("content", M.app.description);
  }
}

export const getLang = (): Lang => current;
/** Mã locale cho Intl và toLocaleString. */
export const locale = () => (current === "vi" ? "vi-VN" : "en-US");

export function setLang(lang: Lang) {
  apply(lang);
  if (typeof window !== "undefined") {
    remember(lang);
    // Sửa ?lang trước dấu # để tải lại hoặc chia sẻ link không quay về ngôn ngữ cũ. Hash (route) giữ nguyên.
    const url = new URL(window.location.href);
    if (url.searchParams.has("lang")) {
      url.searchParams.set("lang", lang);
      window.history.replaceState(window.history.state, "", url);
    }
  }
  listeners.forEach((notify) => notify());
}

/** Gọi một lần lúc khởi động. */
export function initLang() {
  const lang = initialLang(window.location.search, readStored());
  apply(lang);
  // Mở bằng ?lang= cũng là một lựa chọn: nhớ cho lần sau.
  if (new URLSearchParams(window.location.search).has("lang")) remember(lang);
}

export function useLang(): Lang {
  return useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    getLang,
    getLang,
  );
}
