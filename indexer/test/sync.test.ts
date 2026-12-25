import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { readConfig } from "../src/config.ts";
import { MAX_CHUNKS, sync } from "../src/sync.ts";
import {
  addr,
  config,
  count,
  created,
  fakeChain,
  localDb,
  log,
  voted,
  GOVERNOR,
  TIMELOCK,
} from "./helpers.ts";

let db: D1Database;
let dispose: () => Promise<void>;
before(async () => ({ db, dispose } = await localDb()));
after(() => dispose());
beforeEach(async () => {
  for (const t of ["sync", "proposals", "votes", "lifecycle", "executions"])
    await db.prepare(`DELETE FROM ${t}`).run();
});
const state = () => db.prepare("SELECT * FROM sync").first<Record<string, unknown>>();

const history = () => [
  created(110, 1n),
  voted(130, 5),
  voted(131, 6),
  log("governor", "ProposalQueued", 200, { proposalId: 1n, etaSeconds: 99n }),
  log("timelock", "CallExecuted", 300, {
    id: `0x${"1".repeat(64)}`,
    index: 0n,
    target: addr(0xa2),
    value: 7n,
    data: "0x",
  }),
  log("governor", "ProposalExecuted", 300, { proposalId: 1n }, 1),
  log("governor", "ProposalCanceled", 301, { proposalId: 2n }),
];

test("ghi đủ mọi loại event, chạy lại không ghi trùng", async () => {
  const { rpc } = fakeChain(history());
  assert.deepEqual(await sync(db, config, rpc), { lastBlock: 936n, logs: 7 });
  // Chạy lại, kể cả khi con trỏ bị kéo lùi: khóa (block, logIndex) chặn bản ghi trùng.
  await sync(db, config, rpc);
  await db.prepare("UPDATE sync SET last_block = 99, last_hash = NULL").run();
  await sync(db, config, rpc);
  assert.equal(await count(db, "proposals"), 1);
  assert.equal(await count(db, "votes"), 2);
  assert.equal(await count(db, "lifecycle"), 3);
  assert.equal(await count(db, "executions"), 1);
});

test("chỉ lưu block đã đủ 64 confirmations", async () => {
  const { chain, rpc } = fakeChain([voted(936, 5), voted(937, 6)]);
  await sync(db, config, rpc);
  assert.equal(await count(db, "votes"), 1);
  chain.head = 1001n;
  await sync(db, config, rpc);
  assert.equal(await count(db, "votes"), 2);
});

test("chain chưa đủ cao thì chưa đọc log nào", async () => {
  const { chain, rpc } = fakeChain([voted(100, 5)]);
  chain.head = 150n;
  assert.deepEqual(await sync(db, config, rpc), { lastBlock: 99n, logs: 0 });
  assert.ok(!chain.requests.includes("eth_getLogs"));
});

test("RPC giới hạn 100 block: đi từng phần, không hổng ở ranh giới, không quá trần mỗi lượt", async () => {
  const logs = [199, 200, 299, 300, 1599, 1600].map((b, i) => voted(b, 10 + i));
  const { chain, rpc } = fakeChain(logs);
  chain.limit = 100n;
  chain.head = 1800n;
  let last = 0n;
  for (let run = 0; run < 4 && last < 1736n; run++) {
    const before = chain.requests.filter((m) => m === "eth_getLogs").length;
    last = (await sync(db, config, rpc)).lastBlock!;
    assert.ok(chain.requests.filter((m) => m === "eth_getLogs").length - before <= MAX_CHUNKS + 16);
  }
  assert.equal(last, 1736n);
  assert.equal(await count(db, "votes"), 6);
});

test("RPC hỏng giữa chừng: giữ khúc đã xong, báo lỗi, lượt sau đọc tiếp", async () => {
  const { chain, rpc } = fakeChain([voted(130, 5), voted(700, 6)]);
  chain.limit = 100n;
  chain.failAbove = 500n;
  const broken = await sync(db, config, rpc);
  assert.equal(broken.error, "RPC_OR_DB_FAILURE");
  const saved = Number((await state())!.last_block);
  assert.ok(saved >= 130 && saved <= 500, String(saved));
  assert.equal((await state())!.error, "RPC_OR_DB_FAILURE");
  chain.failAbove = undefined;
  await sync(db, config, rpc);
  assert.equal(await count(db, "votes"), 2);
  assert.equal((await state())!.error, null);
});

test("hash của con trỏ đổi (reorg): bỏ phần gần đó rồi đọc lại", async () => {
  const { chain, rpc } = fakeChain([voted(130, 5), voted(900, 6)]);
  await sync(db, config, rpc);
  chain.fork = "nhánh khác";
  chain.logs = [voted(130, 5), voted(910, 7)];
  await sync(db, config, rpc);
  const { results } = await db.prepare("SELECT block_number AS b FROM votes ORDER BY 1").all();
  assert.deepEqual(
    results.map((r) => r.b),
    [130, 910],
  );
});

test("log lạ (sai contract, ngoài khoảng, không giải mã được) thì không tiến con trỏ", async () => {
  const good = voted(130, 5);
  for (const bad of [
    { ...good, address: addr(9) },
    { ...good, removed: true },
    { ...good, data: "0x12" as const },
  ]) {
    const { rpc } = fakeChain([bad]);
    assert.ok((await sync(db, config, rpc)).error);
    assert.equal(await count(db, "votes"), 0);
    assert.equal((await state())!.last_block, 0);
    await db.prepare("DELETE FROM sync").run();
  }
});

test("đổi cấu hình hoặc sai chain thì dừng, không trộn dữ liệu", async () => {
  const { chain, rpc } = fakeChain([voted(130, 5)]);
  chain.chainId = 1n;
  assert.equal((await sync(db, config, rpc)).error, "WRONG_CHAIN");
  chain.chainId = 31337n;
  await sync(db, config, rpc);
  const other = { ...config, governor: addr(0xbb) };
  assert.equal((await sync(db, other, rpc)).error, "CONFIG_CHANGED");
  assert.equal(await count(db, "votes"), 1);
});

test("cấu hình thiếu hoặc sai bị từ chối", () => {
  const env = {
    DB: db,
    CHAIN_ID: "31337",
    RPC_URL: "http://127.0.0.1:8545",
    GOVERNOR,
    TIMELOCK,
    START_BLOCK: "5",
  };
  assert.equal(readConfig(env)?.logRange, 2000n);
  for (const change of [
    { CHAIN_ID: "" },
    { RPC_URL: "ws://x" },
    { GOVERNOR: "0x1" },
    { TIMELOCK: undefined },
    { START_BLOCK: "0" },
    { LOG_RANGE: "20000" },
  ])
    assert.equal(readConfig({ ...env, ...change }), undefined);
});
