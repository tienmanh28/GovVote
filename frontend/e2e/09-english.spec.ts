// Luồng tiếng Anh: ?lang=en, đi qua các trang v1, đổi ngôn ngữ không mất route hay ví, nhớ sau khi tải lại.
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { govVoteAbi } from "../src/abi/govVote.ts";
import { ACCOUNTS, GOV_VOTE, installFakeWallet, publicClient, readProposal } from "./helpers.ts";

const VIETNAMESE = /[àáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ]/i;

/** Chữ của web, đã bỏ tiêu đề và mô tả do người tạo proposal viết (không dịch). */
async function interfaceText(page: Page): Promise<string> {
  const count = await publicClient.readContract({
    address: GOV_VOTE,
    abi: govVoteAbi,
    functionName: "proposalCount",
  });
  const written: string[] = [];
  for (let id = 1n; id <= count; id++) {
    const p = await readProposal(id);
    written.push(p.title, p.description);
  }
  let text = (await page.locator("#root").textContent()) ?? "";
  for (const value of written.filter(Boolean)) text = text.replaceAll(value, "");
  return text;
}

test("?lang=en mở bản tiếng Anh; đổi ngôn ngữ giữ route, ví và được nhớ", async ({ page }) => {
  await installFakeWallet(page, { account: ACCOUNTS.alice });
  await page.goto("/?lang=en#/");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.getByRole("button", { name: "Connect MetaMask" }).click();
  await expect(page.getByTestId("wallet-address")).toBeVisible();
  await expect(page.getByTestId("proposal-count")).toContainText("Total:");

  for (const [hash, ready] of [
    ["#/", "proposal-count"],
    ["#/proposal/1", "proposal-title"],
    ["#/create", "proposal-eligibility-votes"],
    ["#/wallet", "wallet-address"],
  ] as const) {
    await page.goto(`/?lang=en${hash}`);
    await expect(page.getByTestId(ready)).toBeVisible();
    expect(await interfaceText(page)).not.toMatch(VIETNAMESE);
  }
  // Trang Verify tự chạy khi mở.
  await page.goto("/?lang=en#/verify/1");
  await expect(page.getByTestId("verify-verdict")).toHaveAttribute("data-status", "VERIFIED");
  expect(await interfaceText(page)).not.toMatch(VIETNAMESE);

  await page.getByRole("button", { name: "VI", exact: true }).click();
  await expect(page).toHaveURL(/\?lang=vi#\/verify\/1$/);
  await expect(page.getByTestId("wallet-address")).toBeVisible();
  await expect(page.getByRole("button", { name: "Xác minh lại" })).toBeVisible();
  await expect(page.getByTestId("verify-verdict")).toHaveAttribute("data-status", "VERIFIED");

  await page.getByRole("button", { name: "EN", exact: true }).click();
  await page.goto("/#/");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByTestId("proposal-count")).toContainText("Total:");

  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({ width, height: 812 });
    for (const lang of ["en", "vi"]) {
      await page.goto(`/?lang=${lang}#/`);
      await expect(page.getByTestId("proposal-count")).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${lang} ${width}`).toBeLessThanOrEqual(0);
    }
  }
});
