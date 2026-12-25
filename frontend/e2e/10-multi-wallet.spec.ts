// EIP-6963: hai ví cùng công bố thì người dùng được chọn, và kết nối đúng ví đã bấm.
import { expect, test } from "@playwright/test";
import { ACCOUNTS, installFakeWallet } from "./helpers.ts";

test("hai ví EIP-6963: hiện danh sách, kết nối ví được chọn, giữ sau khi tải lại", async ({
  page,
}) => {
  await installFakeWallet(page, { account: ACCOUNTS.alice });
  await page.addInitScript(() => {
    const w = window as unknown as {
      ethereum: { request(args: { method: string }): Promise<unknown> };
    };
    const used: string[] = [];
    Object.assign(window, { __usedWallets: used });
    const wallets = ["Alpha", "Beta"].map((name) => ({
      info: {
        uuid: `00000000-0000-4000-8000-${name.padEnd(12, "0")}`,
        name: `${name} Wallet`,
        rdns: `test.${name.toLowerCase()}`,
        icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>",
      },
      provider: {
        ...w.ethereum,
        request(args: { method: string }) {
          if (args.method === "eth_requestAccounts") used.push(name);
          return w.ethereum.request(args);
        },
      },
    }));
    const announce = () =>
      wallets.forEach((detail) =>
        window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail })),
      );
    window.addEventListener("eip6963:requestProvider", announce);
    announce();
  });

  await page.goto("/#/");
  const box = page.getByTestId("wallet-disconnected");
  await expect(box.getByRole("button")).toHaveText(["Kết nối Alpha Wallet", "Kết nối Beta Wallet"]);
  await page.setViewportSize({ width: 360, height: 780 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

  await box.getByRole("button", { name: "Kết nối Beta Wallet" }).click();
  await expect(page.getByTestId("wallet-address")).toBeVisible();
  expect(
    await page.evaluate(() => (window as unknown as { __usedWallets: string[] }).__usedWallets),
  ).toEqual(["Beta"]);

  await page.reload();
  await expect(page.getByTestId("wallet-address")).toBeVisible();
});
