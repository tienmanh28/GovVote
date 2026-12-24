// Khi nghiệm thu, Owner hai lần mở trang mà không biết phải bấm Verify. Trang giờ tự xác minh, chạy trên Anvil thật.
import { expect, test } from "@playwright/test";
import pkg from "../package.json" with { type: "json" };

for (const [width, height] of [
  [375, 812],
  [1280, 800],
] as const)
  test(`từ trang chi tiết bấm Xác minh kết quả là có VERIFIED, không cần ví ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/#/proposal/1");
    await page.getByRole("link", { name: "Xác minh kết quả" }).click();
    const root = page.getByTestId("verification-page");
    await expect(page.getByTestId("verify-verdict")).toHaveAttribute("data-status", "VERIFIED");
    await expect(root).toContainText("Đối chiếu số phiếu");
    await expect(root).not.toContainText("Chưa có dữ liệu");
    await expect(page.getByRole("button", { name: "Xác minh lại", exact: true })).toBeVisible();
    // Đổi confirmations: bỏ kết quả cũ, không bày ô trống và chờ người dùng bấm.
    await page.getByLabel("Số block phía sau H (confirmations)").fill("13");
    await expect(page.getByTestId("verify-verdict")).toContainText("Chưa chạy");
    await expect(root).not.toContainText("Đối chiếu số phiếu");
    await expect(root).not.toContainText("Chưa có dữ liệu");
  });

test("chân trang ghi đúng phiên bản trong package.json", async ({ page }) => {
  await page.goto("/#/");
  await expect(page.locator("footer")).toContainText(`GovVote v${pkg.version} ·`);
});
