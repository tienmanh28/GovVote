// Lỗi phát hiện khi nghiệm thu trên Sepolia (23/12/2026): mỗi block mới, trang bị tháo ra, thay bằng spinner
// rồi vẽ lại, nên màn hình giật và mất vị trí cuộn. Anvil trả lời gần như tức thì nên các bộ test cũ không thấy.
// Ở đây RPC giả trả lời CHẬM và LỆCH NHAU (giống RPC công khai), block tăng do test điều khiển.
import { expect, test, type Page } from "@playwright/test";
import { mockChain, SNAPSHOT, type Chain } from "./chainMock.ts";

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
