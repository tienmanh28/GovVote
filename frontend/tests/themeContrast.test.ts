// Khóa độ tương phản của design system: đổi màu trong theme.css mà chữ khó đọc thì test đỏ.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../src/styles/theme.css", import.meta.url), "utf8");
const tokens = new Map(
  [...css.matchAll(/--color-([\w-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [m[1]!, m[2]!]),
);

function luminance(name: string): number {
  const hex = tokens.get(name);
  if (!hex) throw new Error(`Thiếu biến --color-${name}`);
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** Tỉ lệ tương phản theo WCAG 2.x. */
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

// Nền sáng nhất mà mỗi màu chữ có thể nằm trên, kể cả vùng ánh tím ở mép trang.
const surfaces = ["night", "panel-bright", "violet-deep", "amber-deep", "teal-deep", "pink-deep"];
const glows = ["glow-left", "glow-right"];
const pairs: Array<[text: string, background: string]> = [
  ...["ink", "body", "muted"].flatMap((t) =>
    [...surfaces, ...glows].map((b): [string, string] => [t, b]),
  ),
  ...[...surfaces, ...glows].map((b): [string, string] => ["link", b]),
  ["ink", "brand"],
  ["ink", "brand-deep"],
  ["ink", "field"],
  ["ink", "line"],
  ["ink", "against-fill"],
  ["ink", "pink-lit"],
  ["success-ink", "success-fill"],
  ["success-ink", "success"],
  ["success", "success-bg"],
  ["body", "success-bg"],
  ["amber-lit", "amber-deep"],
  ["teal-lit", "teal-deep"],
  ["pink-text", "pink-deep"],
  ["danger", "danger-bg"],
  ["danger", "panel-bright"],
];

describe("tương phản của theme", () => {
  it.each(pairs)("chữ %s trên nền %s đạt WCAG AA (4,5:1)", (text, background) => {
    expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5);
  });
  it("viền ô nhập đạt 3:1 với nền thẻ", () => {
    expect(contrast("field-line", "panel")).toBeGreaterThanOrEqual(3);
  });
});
