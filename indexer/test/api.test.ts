import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { handleRequest, MAX_LIMIT } from "../src/api.ts";
import type { Env } from "../src/config.ts";
import { sync } from "../src/sync.ts";
import { addr, config, created, fakeChain, localDb, log, voted } from "./helpers.ts";

const WEB = "https://govvote.pages.dev";
let env: Env;
let dispose: () => Promise<void>;

// Dữ liệu vào D1 qua đúng đường của cron, không INSERT tay.
before(async () => {
  const local = await localDb();
  dispose = local.dispose;
  env = { DB: local.db, WEB_ORIGIN: `${WEB}, http://localhost:5173` };
  const call = (block: number, seed: number, index: number) =>
    log(
      "timelock",
      "CallExecuted",
      block,
      { id: `0x${"1".repeat(64)}`, index: 0n, target: addr(0xa2), value: 7n, data: "0x" },
      index,
      seed,
    );
  const { rpc } = fakeChain([
    created(110, 1n),
    created(111, 2n),
    voted(130, 5, 1n),
    voted(131, 6, 1n, 8n),
    voted(131, 7, 1n, 9n, 1),
    voted(132, 5, 2n),
    call(300, 300, 0),
    log("governor", "ProposalExecuted", 300, { proposalId: 1n }, 1),
    // Lệnh đi thẳng qua Timelock: không có ProposalExecuted.
    call(301, 301, 0),
  ]);
  assert.equal((await sync(env.DB, config, rpc)).error, undefined);
});
after(() => dispose());

async function get(path: string, init?: RequestInit) {
  const res = await handleRequest(new Request(`https://api.test${path}`, init), env);
  const body = res.status === 204 ? null : ((await res.json()) as any);
  return { res, body };
}
const bad = async (path: string, error: string) => {
  const { res, body } = await get(path);
  assert.equal(res.status, 400, path);
  assert.deepEqual(body, { error }, path);
};
const PAGE_ERRORS = [
  ["limit=0", "BAD_LIMIT"],
  [`limit=${MAX_LIMIT + 1}`, "BAD_LIMIT"],
  ["limit=abc", "BAD_LIMIT"],
  ["limit=-1", "BAD_LIMIT"],
  ["cursor=abc", "BAD_CURSOR"],
  ["cursor=", "BAD_CURSOR"],
  ["cursor=1:2:3", "BAD_CURSOR"],
  ["offset=1", "BAD_QUERY"],
  ["limit=1&limit=2", "BAD_QUERY"],
] as const;
const badPaging = async (path: string) => {
  for (const [query, error] of PAGE_ERRORS) await bad(`${path}?${query}`, error);
};

test("/v1/proposals: mới nhất trước, phân trang không trùng không sót", async () => {
  const first = await get("/v1/proposals?limit=1");
  assert.equal(first.res.status, 200);
  assert.equal(first.body.items[0].proposalId, "2");
  assert.equal(first.body.items[0].description, "Proposal 2");
  assert.equal(first.body.items[0].actions[0].target, addr(0xa2));
  assert.ok(first.body.nextCursor);
  const second = await get(`/v1/proposals?limit=1&cursor=${first.body.nextCursor}`);
  assert.deepEqual(
    second.body.items.map((p: any) => p.proposalId),
    ["1"],
  );
  assert.equal(second.body.nextCursor, null);
  assert.equal(second.body.sync.lastBlock, 936);
  assert.equal(second.body.sync.head, 1000);
  await badPaging("/v1/proposals");
});

test("/v1/proposals/:id/votes: phân trang cả khi hai phiếu cùng block", async () => {
  const seen: string[] = [];
  let cursor = "";
  for (let i = 0; i < 5; i++) {
    const { body } = await get(`/v1/proposals/1/votes?limit=1${cursor}`);
    seen.push(...body.items.map((v: any) => v.voter));
    if (!body.nextCursor) break;
    cursor = `&cursor=${body.nextCursor}`;
  }
  assert.deepEqual(seen, [addr(7), addr(6), addr(5)]);
  const none = await get("/v1/proposals/999/votes");
  assert.deepEqual(none.body.items, []);
  assert.equal(none.body.nextCursor, null);
  for (const id of ["abc", "-1", "01", "1%20OR%201=1", "1".repeat(79)])
    await bad(`/v1/proposals/${id}/votes`, "BAD_PROPOSAL_ID");
  await badPaging("/v1/proposals/1/votes");
});

test("/v1/voters/:address/votes: địa chỉ viết hoa hay thường đều được", async () => {
  const upper = `0x${addr(5).slice(2).toUpperCase()}`;
  for (const who of [addr(5), upper]) {
    const { body } = await get(`/v1/voters/${who}/votes`);
    assert.deepEqual(
      body.items.map((v: any) => [v.proposalId, v.weight, v.support]),
      [
        ["2", "5", 1],
        ["1", "5", 1],
      ],
    );
  }
  for (const who of ["0x123", "abc", `${addr(5)}00`, "0x'%20OR%201=1--"])
    await bad(`/v1/voters/${who}/votes`, "BAD_ADDRESS");
  await badPaging(`/v1/voters/${addr(5)}/votes`);
});

test("/v1/treasury/executions: nói rõ lệnh nào không đi qua Governor", async () => {
  const { body } = await get("/v1/treasury/executions");
  assert.deepEqual(
    body.items.map((e: any) => [e.blockNumber, e.proposalId, e.value]),
    [
      [301, null, "7"],
      [300, "1", "7"],
    ],
  );
  await badPaging("/v1/treasury/executions");
});

test("/v1/health: block đã index tới đâu và lỗi gần nhất", async () => {
  const { res, body } = await get("/v1/health");
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.equal(body.lastBlock, 936);
  assert.equal(body.chainId, 31337);
  assert.equal(body.governor, config.governor);
  assert.equal(body.head, 1000);
  assert.equal(body.error, null);
  assert.ok(Date.now() - body.updatedAt < 60_000);
  await bad("/v1/health?x=1", "BAD_QUERY");
});

test("đường dẫn lạ là 404, phương thức ghi là 405", async () => {
  for (const path of ["/", "/v1", "/v1/proposals/", "/v1/proposals/1", "/v2/proposals"])
    assert.equal((await get(path)).res.status, 404, path);
  for (const method of ["POST", "PUT", "DELETE"])
    assert.equal((await get("/v1/proposals", { method })).res.status, 405, method);
});

test("CORS chỉ trả Allow-Origin cho domain của web", async () => {
  const allow = async (origin: string, init: RequestInit = {}) => {
    const { res } = await get("/v1/proposals", { ...init, headers: { Origin: origin } });
    return res.headers.get("Access-Control-Allow-Origin");
  };
  assert.equal(await allow(WEB), WEB);
  assert.equal(await allow("http://localhost:5173"), "http://localhost:5173");
  assert.equal(await allow(WEB, { method: "OPTIONS" }), WEB);
  for (const other of ["https://evil.example", `${WEB}.evil.example`, "null", ""])
    assert.equal(await allow(other), null, other);
});

test("lỗi database không lộ chi tiết", async () => {
  const broken = {
    ...env,
    DB: {
      prepare: () => {
        throw new Error("secret detail");
      },
    } as unknown as D1Database,
  };
  const res = await handleRequest(new Request("https://api.test/v1/health"), broken);
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { error: "INTERNAL" });
});
