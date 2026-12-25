// Indexer đọc contract v2 THẬT trên một Anvil riêng (tự bật, tự tắt) và ghi vào D1 local.
// Cần Foundry trong PATH. Chỉ dùng tài khoản công khai đã mở khóa của Anvil, không có private key.
import assert from "node:assert/strict";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import {
  createPublicClient,
  createTestClient,
  createWalletClient,
  encodeFunctionData,
  http,
  parseEther,
  type Address,
} from "viem";
import { anvil as anvilChain } from "viem/chains";
import { govTokenAbi } from "../../../frontend/src/abi/govToken.ts";
import { governorAbi } from "../../../frontend/src/abi/governor.ts";
import { runSync } from "../../src/index.ts";
import { count, localDb } from "../helpers.ts";

const ROOT = join(import.meta.dirname, "../../..");
const PORT = Number(process.env.INDEXER_ANVIL_PORT ?? 8565);
const URL_ = `http://127.0.0.1:${PORT}`;
const DEPLOYER = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const ALICE = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const BOB = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const CHARLIE = "0x90F79bf6EB2c4f870365E785982E1f101E93b906";
const DAVID = "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65";

let node: ChildProcess | undefined;
let dispose: (() => Promise<void>) | undefined;
after(async () => {
  node?.kill();
  await dispose?.();
});

const transport = http(URL_, { timeout: 180_000 }); // đào 7200 block một lượt mất hơn 10 giây
const client = createPublicClient({ chain: anvilChain, transport, pollingInterval: 50 });
const wallet = createWalletClient({ chain: anvilChain, transport });
const testClient = createTestClient({ chain: anvilChain, transport, mode: "anvil" });

function forge(script: string, env: Record<string, string>) {
  execFileSync(
    "forge",
    [
      "script",
      script,
      "--rpc-url",
      URL_,
      "--broadcast",
      "--slow",
      "--unlocked",
      "--sender",
      DEPLOYER,
    ],
    { cwd: ROOT, env: { ...process.env, EXPECTED_CHAIN_ID: "31337", ...env }, stdio: "pipe" },
  );
}
function deployed(script: string, name: string): Address {
  const file = join(ROOT, `broadcast/${script}/31337/run-latest.json`);
  const run = JSON.parse(readFileSync(file, "utf8"));
  return run.transactions.find(
    (t: { transactionType: string; contractName: string }) =>
      t.transactionType === "CREATE" && t.contractName === name,
  ).contractAddress;
}
async function send(
  account: Address,
  address: Address,
  abi: unknown,
  functionName: string,
  args: unknown[],
) {
  const hash = await wallet.writeContract({ account, address, abi, functionName, args } as never);
  const receipt = await client.waitForTransactionReceipt({ hash });
  assert.equal(receipt.status, "success", functionName);
}

test(
  "proposal thật từ lúc tạo tới lúc thực thi được index đúng một lần",
  { timeout: 420_000 },
  async () => {
    node = spawn("anvil", ["--port", String(PORT), "--max-persisted-states", "0"], {
      stdio: "ignore",
    });
    for (let i = 0; ; i++) {
      try {
        await client.getChainId();
        break;
      } catch (err) {
        if (i > 100) throw err;
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    forge("script/Deploy.s.sol:Deploy", { TOKEN_RECIPIENT: DEPLOYER });
    const token = deployed("Deploy.s.sol", "GovToken");
    forge("script/SeedDemo.s.sol:SeedDemo", {
      GOV_TOKEN: token,
      DEMO_ALICE: ALICE,
      DEMO_BOB: BOB,
      DEMO_CHARLIE: CHARLIE,
      DEMO_DAVID: DAVID,
    });
    for (const who of [ALICE, BOB] as const) await send(who, token, govTokenAbi, "delegate", [who]);
    const startBlock = (await client.getBlockNumber()) + 1n;
    forge("script/v2/DeployV2.s.sol:DeployV2", {
      GOV_TOKEN: token,
      GUARDIAN: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc",
      DEPLOYER_ADDRESS: DEPLOYER,
    });
    const governor = deployed("DeployV2.s.sol", "GovVoteGovernor");
    const timelock = deployed("DeployV2.s.sol", "TimelockController");
    await send(ALICE, token, govTokenAbi, "transfer", [timelock, parseEther("200000")]);

    const data = encodeFunctionData({
      abi: govTokenAbi,
      functionName: "transfer",
      args: [BOB, parseEther("5000")],
    });
    await send(ALICE, governor, governorAbi, "propose", [
      [token],
      [0n],
      [data],
      "Tài trợ workshop",
    ]);
    await testClient.mine({ blocks: 16 });
    await send(ALICE, governor, governorAbi, "castVote", [1n, 1]);
    await send(BOB, governor, governorAbi, "castVoteWithReason", [1n, 1, "đồng ý"]);
    await testClient.mine({ blocks: 7200 });
    await send(DAVID, governor, governorAbi, "queue", [1n]);
    await testClient.increaseTime({ seconds: 3600 });
    await testClient.mine({ blocks: 1 });
    await send(DAVID, governor, governorAbi, "execute", [1n]);

    const local = await localDb();
    dispose = local.dispose;
    const db = local.db;
    const env = {
      DB: db,
      CHAIN_ID: "31337",
      RPC_URL: URL_,
      GOVERNOR: governor,
      TIMELOCK: timelock,
      START_BLOCK: String(startBlock),
      LOG_RANGE: "1000",
    };
    const runAll = async () => {
      for (let i = 0; i < 3; i++) assert.equal((await runSync(env)).error, undefined);
    };
    // Lệnh execute vừa nằm ở đầu chain: chưa đủ 64 confirmations thì chưa được lưu.
    await runAll();
    assert.equal(await count(db, "proposals"), 1);
    assert.equal(await count(db, "votes"), 2);
    assert.equal(await count(db, "executions"), 0);

    await testClient.mine({ blocks: 64 });
    await runAll();
    await runAll();
    assert.equal(await count(db, "votes"), 2);
    assert.equal(await count(db, "executions"), 1);
    const kinds = await db.prepare("SELECT kind FROM lifecycle ORDER BY block_number").all();
    assert.deepEqual(
      kinds.results.map((r) => r.kind),
      ["queued", "executed"],
    );
    const vote = await db
      .prepare("SELECT * FROM votes WHERE voter = ?")
      .bind(BOB.toLowerCase())
      .first();
    assert.equal(vote!.reason, "đồng ý");
    const sync = await db.prepare("SELECT last_block, head, error FROM sync").first();
    assert.equal(sync!.error, null);
    assert.equal(Number(sync!.head) - Number(sync!.last_block), 64);
  },
);
