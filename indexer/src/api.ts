// API chỉ đọc trên D1. Không ghi, không gọi RPC, không nhận dữ liệu nào ngoài đường dẫn và query.
import type { Env } from "./config.ts";

const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;
type Row = Record<string, unknown> & { block_number: number; log_index: number };

class BadRequest extends Error {}

/** CORS chỉ mở cho domain của web. Trình duyệt chặn origin khác; đây không phải lớp bảo mật dữ liệu. */
function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get("Origin");
  const allowed = (env.WEB_ORIGIN ?? "").split(",").map((v) => v.trim());
  return origin && allowed.includes(origin)
    ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" }
    : { Vary: "Origin" };
}

function page(params: URLSearchParams) {
  for (const key of params.keys())
    if ((key !== "limit" && key !== "cursor") || params.getAll(key).length > 1)
      throw new BadRequest("BAD_QUERY");
  const limit = params.get("limit") ?? String(DEFAULT_LIMIT);
  if (!/^[1-9][0-9]{0,2}$/.test(limit) || Number(limit) > MAX_LIMIT)
    throw new BadRequest("BAD_LIMIT");
  const cursor = params.get("cursor");
  const at = cursor === null ? undefined : /^([0-9]{1,15}):([0-9]{1,9})$/.exec(cursor);
  if (at === null) throw new BadRequest("BAD_CURSOR");
  // Không có cursor thì bắt đầu từ "vô cực": một câu SQL dùng cho mọi trang.
  return {
    limit: Number(limit),
    block: at ? Number(at[1]) : Number.MAX_SAFE_INTEGER,
    log: at ? Number(at[2]) : Number.MAX_SAFE_INTEGER,
  };
}

const proposalId = (raw: string) => {
  if (!/^(0|[1-9][0-9]{0,77})$/.test(raw)) throw new BadRequest("BAD_PROPOSAL_ID");
  return raw;
};
const voterAddress = (raw: string) => {
  if (!/^0x[0-9a-fA-F]{40}$/.test(raw)) throw new BadRequest("BAD_ADDRESS");
  return raw.toLowerCase();
};

const position = (r: Row) => ({
  blockNumber: r.block_number,
  logIndex: r.log_index,
  txHash: r.tx_hash,
});
const proposalItem = (r: Row) => ({
  ...position(r),
  proposalId: r.proposal_id,
  proposer: r.proposer,
  description: r.description,
  actions: JSON.parse(r.actions as string) as unknown,
  voteStart: r.vote_start,
  voteEnd: r.vote_end,
});
const voteItem = (r: Row) => ({
  ...position(r),
  proposalId: r.proposal_id,
  voter: r.voter,
  support: r.support,
  weight: r.weight,
  reason: r.reason,
});
const executionItem = (r: Row) => ({
  ...position(r),
  operationId: r.operation_id,
  callIndex: r.call_index,
  target: r.target,
  value: r.value,
  data: r.data,
  // null: lệnh chạy thẳng qua Timelock, không kèm ProposalExecuted của Governor.
  proposalId: r.proposal_id,
});

const PAGE = `(block_number, log_index) < (?, ?) ORDER BY block_number DESC, log_index DESC LIMIT ?`;

type Route = { sql: string; args: string[]; item: (row: Row) => object };
function route(path: string): Route | undefined {
  if (path === "/v1/proposals")
    return { sql: `SELECT * FROM proposals WHERE ${PAGE}`, args: [], item: proposalItem };
  const byProposal = /^\/v1\/proposals\/([^/]+)\/votes$/.exec(path);
  if (byProposal)
    return {
      sql: `SELECT * FROM votes WHERE proposal_id = ? AND ${PAGE}`,
      args: [proposalId(byProposal[1]!)],
      item: voteItem,
    };
  const byVoter = /^\/v1\/voters\/([^/]+)\/votes$/.exec(path);
  if (byVoter)
    return {
      sql: `SELECT * FROM votes WHERE voter = ? AND ${PAGE}`,
      args: [voterAddress(byVoter[1]!)],
      item: voteItem,
    };
  if (path === "/v1/treasury/executions")
    return {
      // Governor phát ProposalExecuted SAU các lệnh của proposal, trong cùng giao dịch.
      sql: `SELECT e.*, (SELECT l.proposal_id FROM lifecycle l WHERE l.tx_hash = e.tx_hash
              AND l.kind = 'executed' AND l.log_index > e.log_index
              ORDER BY l.log_index LIMIT 1) AS proposal_id
            FROM executions e WHERE ${PAGE}`,
      args: [],
      item: executionItem,
    };
  return undefined;
}

const SYNC_SQL = "SELECT identity, last_block, head, updated_at, error FROM sync WHERE id = 1";
type SyncRow = {
  identity: string;
  last_block: number;
  head: number | null;
  updated_at: number;
  error: string | null;
};
const syncStatus = (row: SyncRow | undefined) => ({
  // Web so hai giá trị này với cấu hình của chính nó trước khi tin lịch sử.
  chainId: Number(row?.identity.split(":")[0]) || null,
  governor: row?.identity.split(":")[1] || null,
  // last_block = 0 là dòng chỉ ghi lỗi, chưa index block nào.
  lastBlock: row?.last_block || null,
  head: row?.head ?? null,
  updatedAt: row?.updated_at ?? null,
  error: row?.error ?? null,
});

export async function handleRequest(request: Request, env: Env): Promise<Response> {
  const cors = corsHeaders(request, env);
  const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
    Response.json(body, {
      status,
      headers: {
        ...cors,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        ...extra,
      },
    });
  if (request.method === "OPTIONS")
    return new Response(null, {
      status: 204,
      headers: { ...cors, "Access-Control-Allow-Methods": "GET" },
    });
  if (request.method !== "GET")
    return json({ error: "METHOD_NOT_ALLOWED" }, 405, { Allow: "GET, OPTIONS" });
  try {
    const url = new URL(request.url);
    if (url.pathname === "/v1/health") {
      if (url.search) throw new BadRequest("BAD_QUERY");
      const row = await env.DB.prepare(SYNC_SQL).first<SyncRow>();
      return json(syncStatus(row ?? undefined));
    }
    const found = route(url.pathname);
    if (!found) return json({ error: "NOT_FOUND" }, 404);
    const { limit, block, log } = page(url.searchParams);
    // Lấy dư một dòng để biết còn trang sau hay không. Hai câu đi trong một batch.
    const [rows, sync] = (await env.DB.batch<unknown>([
      env.DB.prepare(found.sql).bind(...found.args, block, log, limit + 1),
      env.DB.prepare(SYNC_SQL),
    ])) as [D1Result, D1Result];
    const all = rows.results as Row[];
    const items = all.slice(0, limit);
    const last = items.at(-1);
    return json(
      {
        items: items.map(found.item),
        nextCursor: all.length > limit && last ? `${last.block_number}:${last.log_index}` : null,
        sync: syncStatus((sync.results as SyncRow[])[0]),
      },
      200,
      { "Cache-Control": "public, max-age=30" },
    );
  } catch (err) {
    if (err instanceof BadRequest) return json({ error: err.message }, 400);
    console.error("api: query failed");
    return json({ error: "INTERNAL" }, 500);
  }
}
