import { readFileSync, readdirSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chainError } from "../../shared/chains.ts";
import { en } from "../src/i18n/en.ts";
import { M, getLang, initLang, initialLang, setLang } from "../src/i18n/index.ts";
import { translate } from "../src/i18n/shared.ts";
import { vi as viDict } from "../src/i18n/vi.ts";
import { formatGov } from "../src/lib/format.ts";
import { parseAmount, retypeAmount } from "../src/lib/v2/amount.ts";

const VIETNAMESE = /[àáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ]/i;

/** Đường dẫn và kiểu của mọi khóa, để hai dictionary không lệch nhau. */
function shape(value: unknown, path = ""): string[] {
  if (typeof value !== "object" || value === null) return [`${path}:${typeof value}`];
  return Object.entries(value).flatMap(([key, v]) => shape(v, `${path}.${key}`));
}

/** Gọi mọi hàm trong dictionary với tham số giả để đọc được câu chữ. */
function texts(value: unknown, path = ""): [string, string][] {
  if (typeof value === "function") {
    const args = Array.from({ length: value.length }, () => "2");
    return [[path, String((value as (...a: string[]) => unknown)(...args))]];
  }
  if (typeof value !== "object" || value === null) return [[path, String(value)]];
  return Object.entries(value).flatMap(([key, v]) => texts(v, `${path}.${key}`));
}

/** Trình duyệt tối thiểu: URL, history và localStorage. */
function browser(href: string, stored: Record<string, string> = {}, broken = false) {
  const location = new URL(href);
  const fail = () => {
    throw new Error("storage bị chặn");
  };
  vi.stubGlobal("window", {
    location,
    history: {
      state: null,
      replaceState: (_: unknown, __: string, url: URL) => (location.href = url.href),
    },
    localStorage: broken
      ? { getItem: fail, setItem: fail }
      : {
          getItem: (k: string) => stored[k] ?? null,
          setItem: (k: string, v: string) => (stored[k] = v),
        },
  });
  return { location, stored };
}

afterEach(() => {
  vi.unstubAllGlobals();
  setLang("vi");
});

describe("dictionary", () => {
  it("hai ngôn ngữ có đúng cùng một bộ khóa", () => {
    expect(shape(en).sort()).toEqual(shape(viDict).sort());
  });

  it("bản tiếng Anh không sót chữ tiếng Việt", () => {
    expect(texts(en).filter(([, text]) => VIETNAMESE.test(text))).toEqual([]);
  });

  it("không có câu rỗng ở bản nào", () => {
    for (const dict of [viDict, en])
      expect(texts(dict).filter(([, text]) => text === "")).toEqual([]);
  });
});

describe("chọn ngôn ngữ", () => {
  it("mặc định tiếng Việt, ?lang= thắng lựa chọn đã nhớ, giá trị lạ bị bỏ qua", () => {
    expect(initialLang("", null)).toBe("vi");
    expect(initialLang("?lang=en", null)).toBe("en");
    expect(initialLang("", "en")).toBe("en");
    expect(initialLang("?lang=vi", "en")).toBe("vi");
    expect(initialLang("?lang=fr", "xx")).toBe("vi");
  });

  it("mở bằng ?lang=en thì nhớ cho lần sau", () => {
    const first = browser("https://x.test/?lang=en#/create");
    initLang();
    expect(getLang()).toBe("en");
    expect(M.common.retry).toBe(en.common.retry);
    browser("https://x.test/#/", first.stored);
    initLang();
    expect(getLang()).toBe("en");
  });

  it("đổi ngôn ngữ sửa ?lang và giữ nguyên route", () => {
    const { location, stored } = browser("https://x.test/?lang=en&a=1#/proposal/3");
    initLang();
    setLang("vi");
    expect(location.href).toBe("https://x.test/?lang=vi&a=1#/proposal/3");
    expect(stored["govvote.lang"]).toBe("vi");
  });

  it("localStorage bị chặn vẫn đổi được ngôn ngữ", () => {
    browser("https://x.test/#/", {}, true);
    initLang();
    setLang("en");
    expect(getLang()).toBe("en");
  });
});

describe("số theo ngôn ngữ", () => {
  const amount = 12_500n * 10n ** 18n + 5n * 10n ** 17n;

  it("định dạng và đọc lại theo đúng dấu", () => {
    expect(formatGov(amount)).toBe("12.500,5 GOV");
    setLang("en");
    expect(formatGov(amount)).toBe("12,500.5 GOV");
    expect(parseAmount("12,500.5")).toBe(amount);
    expect(parseAmount("0,01")).toBeNull();
  });

  it("đổi ngôn ngữ không đổi giá trị số đang gõ", () => {
    expect(retypeAmount("5.000", "vi", "en")).toBe("5000");
    expect(retypeAmount("0,01", "vi", "en")).toBe("0.01");
    expect(retypeAmount("5,000", "en", "vi")).toBe("5000");
    expect(retypeAmount("1.5", "en", "vi")).toBe("1,5");
    expect(retypeAmount("abc", "vi", "en")).toBe("abc");
  });
});

describe("thông báo của lõi Verify dùng chung với CLI", () => {
  const dir = new URL("../../shared/verification/", import.meta.url);
  const literals = readdirSync(dir)
    .filter((file) => file.endsWith(".ts") && file !== "fixtures.ts")
    .flatMap((file) => {
      const code = readFileSync(new URL(file, dir), "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "");
      return [...code.matchAll(/"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)].map((m) =>
        (m[1] ?? m[2]!).replace(/\$\{[^}]*\}/g, "X"),
      );
    })
    .filter((text) => VIETNAMESE.test(text));

  it("câu nào cũng có bản tiếng Anh", () => {
    expect(literals.length).toBeGreaterThan(50);
    setLang("en");
    const missing = [...literals, ...[1, "abc", 5].map(chainError)].filter((text) =>
      VIETNAMESE.test(translate(text)),
    );
    expect(missing).toEqual([]);
  });

  it("tiếng Việt giữ nguyên câu gốc", () => {
    for (const text of literals) expect(translate(text)).toBe(text);
  });
});
