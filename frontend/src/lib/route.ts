// Phân tích hash URL thành route (hàm thuần). Ví dụ "#/proposal/2" → { name: "detail", id: 2n }.
export type Route =
  | { name: "list" }
  | { name: "detail"; id: bigint }
  | { name: "verify"; id: bigint }
  | { name: "create" }
  | { name: "v1" }
  | { name: "v2detail"; id: bigint }
  | { name: "v2verify"; id: bigint }
  | { name: "treasury" }
  | { name: "ballot"; code: string }
  | { name: "wallet" }
  | { name: "notfound" };

// Link #/proposal/<id> và #/verify/<id> đã công bố cho v1 nên giữ nguyên nghĩa; v2 có tiền tố riêng.
const PLAIN = { "/": "list", "/create": "create", "/wallet": "wallet", "/v1": "v1" } as const;

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, "") || "/";
  if (Object.hasOwn(PLAIN, path)) return { name: PLAIN[path as keyof typeof PLAIN] };
  if (path === "/treasury") return { name: "treasury" };
  // Mã phiếu nằm trong hash nên trình duyệt không gửi nó lên máy chủ nào.
  const ballot = /^\/ballot(?:\/([\w-]{1,4000}))?$/.exec(path);
  if (ballot) return { name: "ballot", code: ballot[1] ?? "" };
  const v2 = /^\/v2\/(proposal|verify)\/(\d{1,78})$/.exec(path);
  if (v2?.[2] && BigInt(v2[2]) < 2n ** 256n)
    return { name: v2[1] === "verify" ? "v2verify" : "v2detail", id: BigInt(v2[2]) };
  const verify = /^\/verify\/(\d{1,78})$/.exec(path);
  if (verify?.[1] && BigInt(verify[1]) < 2n ** 256n)
    return { name: "verify", id: BigInt(verify[1]) };
  const m = /^\/proposal\/(\d{1,30})$/.exec(path);
  if (m?.[1]) return { name: "detail", id: BigInt(m[1]) };
  return { name: "notfound" };
}
