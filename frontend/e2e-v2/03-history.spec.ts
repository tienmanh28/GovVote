// Lịch sử phiếu từ indexer (giả lập ở trình duyệt): hiện đúng khi dùng được, ẩn khi không, và Verify không gọi nó.
import { expect, test, type Page } from "@playwright/test";
import { encodeFunctionData, getAddress } from "viem";
import { loadEnv } from "vite";
import { governorAbi } from "../src/abi/governor.ts";
import { ACCOUNTS, mine, publicClient, rpc } from "../e2e/helpers.ts";
import { GOVERNOR, VIEWPORTS, overflow, proposalCount } from "./helpers.ts";

const INDEXER = loadEnv("v2", process.cwd(), "VITE_").VITE_INDEXER_URL!;
let id: bigint;

test.beforeAll(async () => {
  const description = `Lịch sử phiếu ${await publicClient.getBlockNumber()}`;
  await rpc("eth_sendTransaction", [
    {
      from: ACCOUNTS.alice,
      to: GOVERNOR,
      data: encodeFunctionData({
        abi: governorAbi,
        functionName: "propose",
        args: [[ACCOUNTS.bob], [0n], ["0x"], description],
      }),
    },
  ]);
  await mine(1);
  id = await proposalCount();
});

const vote = (n: number, reason: string) => ({
  blockNumber: 10 + n,
  logIndex: 0,
  txHash: `0x${String(n).repeat(64)}`,
  proposalId: id.toString(),
  voter: ACCOUNTS.alice.toLowerCase(),
  support: n % 3,
  weight: "5000000000000000000",
  reason,
});

/** Trả lời thay indexer. Trang đầu có cursor, trang sau hết. */
async function fakeIndexer(page: Page, sync: object = {}, status = 200) {
  const asked: string[] = [];
  const lastBlock = Number(await publicClient.getBlockNumber({ cacheTime: 0 }));
  await page.route(`${INDEXER}/**`, (route) => {
    const url = new URL(route.request().url());
    asked.push(url.pathname);
    const second = url.searchParams.has("cursor");
    return route.fulfill({
      status,
      headers: { "Access-Control-Allow-Origin": "*" },
      json: {
        items: second ? [vote(1, "")] : [vote(2, "<img src=x onerror=window.__xss=1>")],
        nextCursor: second ? null : "12:0",
        sync: {
          chainId: 31337,
          governor: GOVERNOR.toLowerCase(),
          lastBlock,
          head: lastBlock + 64,
          updatedAt: Date.now(),
          error: null,
          ...sync,
        },
      },
    });
  });
  return asked;
}

test("indexer dùng được: hiện phiếu, tải thêm, không tràn ngang, không chạy HTML", async ({
  page,
}) => {
  await fakeIndexer(page);
  await page.goto(`/#/v2/proposal/${id}`);
  const history = page.getByTestId("vote-history");
  await expect(history.getByRole("listitem")).toHaveCount(1);
  await expect(history).toContainText("<img src=x");
  await expect(history).toContainText(getAddress(ACCOUNTS.alice));
  await history.getByRole("button", { name: "Xem thêm" }).click();
  await expect(history.getByRole("listitem")).toHaveCount(2);
  await expect(history.getByRole("button", { name: "Xem thêm" })).toHaveCount(0);
  expect(await page.evaluate(() => "__xss" in window)).toBe(false);
  for (const [name, width, height] of VIEWPORTS) {
    await page.setViewportSize({ width, height });
    expect(await overflow(page), `tràn ngang ở ${width}px`).toBeLessThanOrEqual(0);
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/history-${name}.png`, fullPage: true });
  }
});

for (const [name, sync, status] of [
  ["trả lỗi 500", {}, 500],
  ["cron đã dừng lâu", { updatedAt: 1 }, 200],
  ["của Governor khác", { governor: `0x${"c".repeat(40)}` }, 200],
] as const) {
  test(`indexer ${name}: trang như khi chưa đặt, số liệu vẫn từ chain`, async ({ page }) => {
    const asked = await fakeIndexer(page, sync, status);
    await page.goto(`/#/v2/proposal/${id}`);
    await expect(page.getByTestId("tally-for")).toBeVisible();
    await expect.poll(() => asked.length).toBeGreaterThan(0);
    await expect(page.getByTestId("vote-history")).toHaveCount(0);
  });
}

test("Verify không hỏi indexer", async ({ page }) => {
  const asked = await fakeIndexer(page);
  await page.goto(`/#/v2/verify/${id}`);
  await expect(page.getByTestId("verify-verdict")).toBeVisible();
  expect(asked).toEqual([]);
});
