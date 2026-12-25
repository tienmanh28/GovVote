// Trang Quỹ, lưu trữ v1, phiếu hỏng và nội dung độc hại. Không phụ thuộc thứ tự với 01-flow.
import { expect, test } from "@playwright/test";
import { encodeFunctionData } from "viem";
import { governorAbi } from "../src/abi/governor.ts";
import { ACCOUNTS, connect, installFakeWallet, mine, publicClient, rpc } from "../e2e/helpers.ts";
import { GOVERNOR, TIMELOCK, V2_ACCOUNTS, VIEWPORTS, overflow, proposalCount } from "./helpers.ts";

test("trang Quỹ đọc luật và số dư từ contract", async ({ page }) => {
  await page.goto("/#/treasury");
  await expect(page.getByTestId("treasury-gov")).toContainText("GOV");
  await expect(page.getByTestId("treasury-eth")).toContainText("ETH");
  await expect(page.getByText("30% tổng cung", { exact: true })).toBeVisible();
  await expect(page.getByText("7200 block")).toBeVisible();
  await expect(page.getByText(TIMELOCK)).toBeVisible();
  for (const [name, width, height] of VIEWPORTS) {
    await page.setViewportSize({ width, height });
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/treasury-${name}.png`, fullPage: true });
  }
});

test("link cũ của v1 vẫn mở đúng proposal v1, có nhãn lưu trữ", async ({ page }) => {
  await page.goto("/#/proposal/1");
  await expect(page.getByTestId("v1-archive")).toBeVisible();
  await expect(page.getByTestId("proposal-title")).toHaveText("Demo proposal #1 (CI chain)");
  await page.getByRole("link", { name: "← Danh sách proposal" }).click();
  await expect(page).toHaveURL(/#\/v1$/);
  await expect(page.getByTestId("proposal-count")).toHaveText(/Tổng: \d+ proposal/);
  await page.goto("/#/verify/1");
  await expect(page.getByTestId("verify-verdict")).toHaveAttribute("data-status", "VERIFIED");
});

test("proposal do contract khác dựng: cảnh báo hành động nguy hiểm, không chạy HTML", async ({
  page,
}) => {
  // Gửi thẳng tới contract, bỏ qua form của web: đúng cách kẻ xấu sẽ làm.
  const grant = encodeFunctionData({
    abi: governorAbi,
    functionName: "relay",
    args: [TIMELOCK, 0n, "0x"],
  });
  const unique = await publicClient.getBlockNumber();
  await rpc("eth_sendTransaction", [
    {
      from: ACCOUNTS.alice,
      to: GOVERNOR,
      data: encodeFunctionData({
        abi: governorAbi,
        functionName: "propose",
        args: [
          [GOVERNOR, V2_ACCOUNTS.david],
          [0n, 1n],
          [grant, "0x12345678"],
          `<img src=x onerror="window.__xss=1"> Nâng cấp nhỏ ${unique}\n<script>window.__xss=1</script>`,
        ],
      }),
    },
  ]);
  await mine(1);
  const id = await proposalCount();
  await page.goto(`/#/v2/proposal/${id}`);
  await expect(page.getByTestId("proposal-title")).toContainText("<img src=x");
  await expect(page.getByTestId("action-warning")).toHaveCount(2);
  await expect(page.getByTestId("action-list")).toContainText("relay");
  expect(await page.evaluate(() => (window as { __xss?: number }).__xss)).toBeUndefined();
  await page.goto("/#/");
  await expect(page.getByText("Có hành động cần đọc kỹ").first()).toBeVisible();
});

test("mã phiếu hỏng hoặc của contract khác bị từ chối", async ({ page }) => {
  await installFakeWallet(page, { account: ACCOUNTS.alice });
  await connect(page, "#/ballot");
  await page.getByLabel("Link hoặc mã phiếu").fill("khong-phai-phieu");
  await expect(page.getByRole("alert")).toContainText("bị thiếu hoặc sai");
  const other = btoa(
    JSON.stringify([1, 31337, TIMELOCK, "1", 1, ACCOUNTS.alice, `0x${"11".repeat(65)}`]),
  ).replaceAll("=", "");
  await page.getByLabel("Link hoặc mã phiếu").fill(other);
  await expect(page.getByRole("alert")).toContainText("một contract khác");
});

test("bản tiếng Anh: các trang v2 không còn chữ tiếng Việt, không tràn ngang", async ({ page }) => {
  const vietnamese = /[àáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ]/i;
  await installFakeWallet(page, { account: ACCOUNTS.alice });
  await connect(page, "#/");
  // Trang chi tiết proposal không nằm đây: tiêu đề và mô tả là chữ người tạo viết.
  for (const [hash, ready] of [
    ["#/treasury", "treasury-gov"],
    ["#/create", "proposal-eligibility-votes"],
    ["#/ballot", "lang-ready"],
  ] as const) {
    await page.goto(`/?lang=en${hash}`);
    if (ready === "lang-ready") await expect(page.getByLabel("Ballot link or code")).toBeVisible();
    else await expect(page.getByTestId(ready)).toBeVisible();
    await expect(page.locator("#root")).not.toContainText(vietnamese);
    for (const [, width, height] of VIEWPORTS) {
      await page.setViewportSize({ width, height });
      expect(await overflow(page), `${hash} ${width}`).toBeLessThanOrEqual(0);
    }
    await page.setViewportSize({ width: 360, height: 812 });
    expect(await overflow(page), `${hash} 360`).toBeLessThanOrEqual(0);
  }
});
