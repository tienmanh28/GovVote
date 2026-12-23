// Lỗi phát hiện khi nghiệm thu trên Sepolia (23/12/2026): mỗi block mới, trang bị tháo ra, thay bằng spinner
// rồi vẽ lại, nên màn hình giật và mất vị trí cuộn. Anvil trả lời gần như tức thì nên các bộ test cũ không thấy.
// Ở đây RPC giả trả lời CHẬM và LỆCH NHAU (giống RPC công khai), block tăng do test điều khiển.
import { expect, test, type Page } from "@playwright/test";
import { decodeFunctionData, encodeFunctionResult } from "viem";
import { loadEnv } from "vite";
import { govTokenAbi } from "../src/abi/govToken.ts";
import { govVoteAbi } from "../src/abi/govVote.ts";

const TOKEN = loadEnv("production", process.cwd(), "VITE_").VITE_GOV_TOKEN!;
const ALICE = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const GOV = 10n ** 18n;
const CREATED = 85n;
const SNAPSHOT = 100n;
const DEADLINE = 7300n;

type Chain = { block: bigint; fail: boolean; hangCalls: boolean };

/** Mọi con số đều phụ thuộc block được hỏi: nếu trang trộn dữ liệu của hai block, test nhìn ra ngay. */
function answer(name: string, block: bigint): unknown {
  switch (name) {
    case "token":
      return TOKEN;
    case "delegates":
      return ALICE;
    case "proposalCount":
      return 1n;
    case "proposalThreshold":
      return 1n * GOV;
    case "MAX_TITLE_BYTES":
      return 100n;
    case "MAX_DESCRIPTION_BYTES":
      return 1000n;
    case "quorumBps":
      return 1000n;
    case "totalSupply":
      return 1_000_000n * GOV;
    case "state":
      return block <= SNAPSHOT ? 0 : 1;
    case "hasVoted":
      return false;
    case "getProposal":
      return {
        proposer: ALICE,
        title: "Proposal thử làm mới",
        description: "Mô tả dài.\n".repeat(12),
        createdBlock: CREATED,
        snapshotBlock: SNAPSHOT,
        deadlineBlock: DEADLINE,
        forVotes: block * GOV,
        againstVotes: 0n,
      };
    default:
      // balanceOf, getVotes, getPastVotes, quorumVotes, getVotingPowerAt
      return block * GOV;
  }
}

async function mockChain(page: Page, block: bigint): Promise<Chain> {
  const c: Chain = { block, fail: false, hangCalls: false };
  let n = 0;
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === "127.0.0.1" && url.port === "4173") return route.continue();
    const reply = async (r: { id: number; method: string; params?: unknown[] }) => {
      const wrap = (result: unknown) => ({ jsonrpc: "2.0", id: r.id, result });
      if (r.method === "eth_chainId") return wrap("0x7a69");
      if (r.method === "eth_getCode") return wrap("0x6000");
      if (r.method === "eth_blockNumber") return wrap(`0x${c.block.toString(16)}`);
      if (r.method !== "eth_call") throw new Error(`RPC không được phép: ${r.method}`);
      if (c.fail)
        return { jsonrpc: "2.0", id: r.id, error: { code: -32000, message: "RPC gián đoạn" } };
      const [call, tag] = r.params as [{ to: string; data: `0x${string}` }, string];
      const abi = call.to.toLowerCase() === TOKEN.toLowerCase() ? govTokenAbi : govVoteAbi;
      const name = decodeFunctionData({ abi, data: call.data }).functionName;
      const at = tag?.startsWith("0x") ? BigInt(tag) : c.block;
      // 150, 250, 350 ms xen kẽ: các lệnh đọc của cùng một block về lệch nhau.
      await new Promise((ok) => setTimeout(ok, 150 + 100 * (n++ % 3)));
      return wrap(
        encodeFunctionResult({
          abi,
          functionName: name as never,
          result: answer(name, at) as never,
        }),
      );
    };
    const body = route.request().postDataJSON();
    // Treo riêng lệnh đọc contract, số block vẫn về: trình duyệt chờ tới khi hết timeout 8 giây.
    if (c.hangCalls && JSON.stringify(body).includes('"eth_call"')) return;
    const json = Array.isArray(body) ? await Promise.all(body.map(reply)) : await reply(body);
    await route
      .fulfill({ contentType: "application/json", body: JSON.stringify(json) })
      .catch(() => {});
  });
  await page.addInitScript((account) => {
    let connected = false;
    Object.assign(window, {
      ethereum: {
        request: async ({ method }: { method: string }) => {
          if (method === "eth_requestAccounts") connected = true;
          if (method === "eth_requestAccounts" || method === "eth_accounts")
            return connected ? [account] : [];
          if (method === "eth_chainId") return "0x7a69";
          if (method === "wallet_getPermissions") return [];
          throw new Error(`Ví giả không hỗ trợ: ${method}`);
        },
        on: () => {},
        removeListener: () => {},
      },
    });
  }, ALICE);
  return c;
}

const stamp = (page: Page) => page.getByTestId("data-freshness");

async function open(page: Page, hash: string, block: bigint) {
  await page.goto(hash);
  await page.getByRole("button", { name: "Kết nối MetaMask" }).click();
  await expect(stamp(page)).toContainText(`block ${block}.`);
}

type Log = { text: string; height: number; scroll: number };
/** Ghi lại nội dung, chiều cao trang và vị trí cuộn ở mọi lần DOM đổi và mọi khung hình. */
async function record(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { log: Log[]; stop: boolean };
    type Log = { text: string; height: number; scroll: number };
    w.log = [];
    w.stop = false;
    const shot = () => {
      const last = w.log.at(-1);
      const next = {
        text: document.querySelector("main")!.innerText,
        height: document.documentElement.scrollHeight,
        scroll: Math.round(window.scrollY),
      };
      if (last?.text !== next.text || last.height !== next.height || last.scroll !== next.scroll)
        w.log.push(next);
    };
    new MutationObserver(shot).observe(document.querySelector("main")!, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    const frame = () => {
      shot();
      if (!w.stop) requestAnimationFrame(frame);
    };
    frame();
  });
}
const recorded = (page: Page) => page.evaluate(() => (window as unknown as { log: Log[] }).log);

async function advance(page: Page, c: Chain, blocks: number) {
  for (let i = 0; i < blocks; i++) {
    c.block += 1n;
    await expect(stamp(page)).toContainText(`block ${c.block}.`);
    await expect(stamp(page)).toHaveAttribute("data-state", "ready");
  }
}

for (const [name, hash, mark] of [
  ["chi tiết proposal", "/#/proposal/1", "Proposal thử làm mới"],
  ["ví của tôi", "/#/wallet", "Số dư (balanceOf)"],
  ["danh sách proposal", "/#/", "Proposal thử làm mới"],
  ["tạo proposal", "/#/create", "Ngưỡng tạo proposal"],
] as const)
  for (const width of [375, 768, 1280])
    test(`block mới không làm giật trang: ${name} ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 500 });
      const c = await mockChain(page, 200n);
      await open(page, hash, 200n);
      await page.evaluate(() => window.scrollTo(0, 240));
      await record(page);
      await advance(page, c, 3);
      const log = await recorded(page);
      expect(log.length).toBeGreaterThan(3); // Trang vẫn cập nhật thật, không phải đứng yên.
      for (const { text, height, scroll } of log) {
        expect(text).toContain(mark);
        expect(text).not.toContain("Đang tải");
        expect(text).not.toContain("…");
        expect(height).toBe(log[0]!.height);
        expect(scroll).toBe(log[0]!.scroll);
      }
    });

test("trong lúc chờ block mới, số liệu hiển thị vẫn thuộc trọn vẹn một block", async ({ page }) => {
  const c = await mockChain(page, 200n);
  await open(page, "/#/proposal/1", 200n);
  await record(page);
  await advance(page, c, 4);
  const seen = new Set<string>();
  for (const { text } of await recorded(page)) {
    const block = text.match(/Kết quả \(tại block (\d+)\)/)![1]!;
    seen.add(block);
    expect(text).toMatch(new RegExp(`For \\(đồng ý\\)\\s+${block} GOV`));
    expect(text).toMatch(new RegExp(`Quorum\\s+${block} GOV`));
    expect(text).toMatch(new RegExp(`Voting power của ví tại snapshot\\s+${block} GOV`));
    expect(text).toMatch(new RegExp(`Block hiện tại\\s+${block}`));
  }
  expect([...seen]).toEqual(["200", "201", "202", "203", "204"]);
});

test("Pending sang Active không chớp, nút bỏ phiếu mở đúng block snapshot + 1", async ({
  page,
}) => {
  const c = await mockChain(page, SNAPSHOT - 1n);
  await open(page, "/#/proposal/1", SNAPSHOT - 1n);
  const voteFor = page.getByRole("button", { name: "Bỏ phiếu For (Đồng ý)" });
  await record(page);
  await advance(page, c, 1);
  await expect(voteFor).toBeDisabled(); // Đúng block snapshot: vẫn Pending.
  await advance(page, c, 1);
  await expect(voteFor).toBeEnabled();
  for (const { text } of await recorded(page)) {
    expect(text).toContain("Proposal thử làm mới");
    expect(text).not.toContain("Đang tải");
    expect(text).not.toContain("…");
  }
});

test("lỗi RPC ở block mới vẫn hiện ra, không bị dữ liệu cũ che", async ({ page }) => {
  const c = await mockChain(page, 200n);
  await open(page, "/#/proposal/1", 200n);
  c.fail = true;
  c.block = 201n;
  await expect(page.getByRole("alert")).toContainText("Không đọc được dữ liệu");
  await expect(stamp(page)).toHaveAttribute("data-state", "stale/error");
  await expect(page.getByRole("button", { name: "Bỏ phiếu For (Đồng ý)" })).toHaveCount(0);
  c.fail = false;
  await page.getByRole("button", { name: "Thử lại", exact: true }).click();
  await expect(stamp(page)).toContainText("block 201.");
});

test("RPC treo: giữ số liệu cũ nhưng nói rõ đang làm mới, rồi báo lỗi", async ({ page }) => {
  const c = await mockChain(page, 200n);
  await open(page, "/#/proposal/1", 200n);
  c.hangCalls = true;
  c.block = 201n;
  await expect(page.getByTestId("current-block")).toContainText("201");
  await expect(stamp(page)).toHaveAttribute("data-state", "refreshing");
  await expect(stamp(page)).toContainText("block 200.");
  await expect(page.getByRole("heading", { name: "Kết quả (tại block 200)" })).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("Không đọc được dữ liệu");
  await expect(stamp(page)).toHaveAttribute("data-state", "stale/error");
});
