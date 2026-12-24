// Góp ý khi nghiệm thu trên iPhone thật (23/12/2026), trình duyệt không có ví.
import { devices, expect, test } from "@playwright/test";
import { mockChain } from "./chainMock.ts";

const { defaultBrowserType: _, ...iPhone } = devices["iPhone 14 Pro"];
test.use(iPhone);

test("không có ví: đề xuất hiện ngay màn hình đầu, hướng dẫn chi tiết mở khi cần", async ({
  page,
}) => {
  await mockChain(page, 200n, { wallet: false });
  await page.goto("/#/");
  const guide = page.getByTestId("wallet-mobile-guide");
  const card = page.getByTestId("proposal-cards").getByRole("link").first();
  await expect(card).toBeVisible();
  const steps = guide.getByText("Cài và mở ứng dụng MetaMask.");
  await expect(steps).toBeHidden();
  expect((await card.boundingBox())!.y).toBeLessThan(page.viewportSize()!.height);
  await guide.getByText("Cách mở thủ công").click();
  await expect(steps).toBeVisible();
  for (const target of [guide.getByRole("link"), guide.locator("summary")])
    expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test("một trang proposal thì không có nút phân trang; nhãn quorum không bị ngắt đôi", async ({
  page,
}) => {
  await mockChain(page, 200n, { wallet: false });
  await page.goto("/#/");
  const met = page.getByTestId("proposal-cards").getByText("Đã đạt", { exact: true });
  await expect(met).toBeVisible();
  expect(await met.evaluate((el) => el.getClientRects().length)).toBe(1);
  await expect(page.getByTestId("page-number")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Trang (mới|cũ) hơn/ })).toHaveCount(0);
});

test("Ví của tôi khi chưa kết nối: không báo đang tải vô hạn", async ({ page }) => {
  await mockChain(page, 200n, { wallet: false });
  await page.goto("/#/wallet");
  await expect(page.getByText("Kết nối ví để xem số dư", { exact: false })).toBeVisible();
  await expect(page.locator("main")).not.toContainText("Đang tải");
});
