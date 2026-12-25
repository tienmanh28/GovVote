// Trọn vòng đời v2 qua giao diện, trên contract thật chạy ở Anvil:
//   tạo proposal chi 5.000 GOV → ba loại phiếu, trong đó một phiếu ký do ví khác nộp → xếp lịch → khóa chờ
//   → thực thi → tiền tới đúng người nhận → Verify trên web và CLI cùng ra VERIFIED.
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { getAddress, type Address } from "viem";
import { GOV_TOKEN, connect, installFakeWallet, mine, publicClient } from "../e2e/helpers.ts";
import { formatGov } from "../src/lib/format.ts";
import {
  GOV,
  GOVERNOR,
  TIMELOCK,
  V2_ACCOUNTS as A,
  VIEWPORTS,
  govBalance,
  mineToActive,
  minePastDeadline,
  overflow,
  passTimelock,
  proposalCount,
  stateOf,
  votesOf,
} from "./helpers.ts";

const RECIPIENT = getAddress("0x000000000000000000000000000000000000bEEF");
const success = (page: Page) =>
  expect(page.getByTestId("tx-status")).toHaveAttribute("data-status", "SUCCESS");

async function as(browser: Browser, account: Address, hash: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await installFakeWallet(page, { account });
  await connect(page, hash);
  return page;
}
async function shots(page: Page, name: string) {
  for (const [device, width, height] of VIEWPORTS) {
    await page.setViewportSize({ width, height });
    expect(await overflow(page), `${name} tràn ngang ở ${width}px`).toBeLessThanOrEqual(0);
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/${name}-${device}.png`, fullPage: true });
  }
}
async function propose(page: Page, asset: "GOV" | "ETH", amount: string, title: string) {
  await page.goto("/#/create");
  await page.getByLabel(`Gửi ${asset}`).check();
  await page.getByLabel("Địa chỉ người nhận").fill(RECIPIENT);
  await page.getByLabel(`Số ${asset}`).fill(amount);
  await page.getByLabel("Tiêu đề").fill(title);
  await page.getByLabel("Lý do chi").fill("Thuê phòng và in tài liệu.\nCó hóa đơn sau sự kiện.");
}

test("chi quỹ trọn vòng: tạo, bỏ phiếu, phiếu ký, xếp lịch, thực thi, xác minh", async ({
  browser,
}) => {
  test.setTimeout(400_000);
  const before = await govBalance(RECIPIENT);
  const treasury = await govBalance(TIMELOCK);
  // Governor từ chối proposal trùng hoàn toàn, nên tiêu đề mang số block để chạy lại được trên cùng chain.
  const title = `Tài trợ workshop Solidity ${await publicClient.getBlockNumber()}`;

  // 1. Alice tạo proposal. "5.000" phải được hiểu là năm nghìn.
  const alice = await as(browser, A.alice, "#/");
  await propose(alice, "GOV", "5.000", title);
  await expect(alice.getByTestId("action-preview")).toContainText("Gửi 5.000 GOV từ quỹ");
  await shots(alice, "create");
  await alice.getByRole("button", { name: "Tạo proposal" }).click();
  await success(alice);
  const id = await proposalCount();
  await propose(alice, "GOV", "5.000", title);
  await alice.getByRole("button", { name: "Tạo proposal" }).click();
  await expect(alice.getByTestId("tx-error")).toContainText(`Proposal #${id} đã có cùng người tạo`);
  await alice.goto(`/#/v2/proposal/${id}`);
  await expect(alice.getByTestId("proposal-title")).toHaveText(title);
  // Đuôi chống chép proposal có trên chain nhưng không hiện cho người đọc.
  await expect(alice.getByTestId("proposal-description")).not.toContainText("#proposer");
  await expect(alice.getByTestId("vote-blocked-reason")).toHaveText("Chưa tới giờ bỏ phiếu.");
  // Người tạo hủy được lúc này; bấm thử rồi giữ lại.
  await alice.getByRole("button", { name: "Hủy proposal" }).click();
  await alice.getByRole("button", { name: "Giữ lại" }).click();

  // 2. Alice và Bob bỏ phiếu trực tiếp.
  await mineToActive(id);
  await alice.getByRole("button", { name: "For (Đồng ý)" }).click();
  await success(alice);
  await expect(alice.getByTestId("vote-blocked-reason")).toContainText("đã bỏ phiếu");
  await expect(alice.getByTestId("cancel-box")).toHaveCount(0);
  const bob = await as(browser, A.bob, `#/v2/proposal/${id}`);
  await bob.getByRole("button", { name: "For (Đồng ý)" }).click();
  await success(bob);

  // 3. Charlie ký phiếu Abstain, David nộp hộ và trả gas.
  const charlie = await as(browser, A.charlie, `#/v2/proposal/${id}`);
  await charlie.getByText("Ký phiếu miễn phí").click();
  await charlie.getByLabel("Abstain (Trắng, chỉ tính vào quorum)").check();
  await charlie.getByRole("button", { name: "Ký phiếu", exact: true }).click();
  await expect(charlie.getByTestId("signed-ballot")).toContainText("Phiếu CHƯA được tính");
  const link = await charlie.getByLabel("Link phiếu đã ký").inputValue();
  await shots(charlie, "vote");
  const david = await as(browser, A.david, link.slice(link.indexOf("#")));
  await expect(david.getByTestId("ballot-support")).toContainText("Abstain");
  await expect(david.getByTestId("ballot-voter")).toHaveText(A.charlie);
  await expect(david.getByTestId("ballot-valid")).toBeVisible();
  await shots(david, "ballot");
  await david.getByRole("button", { name: "Nộp phiếu" }).click();
  await success(david);
  expect(await votesOf(id)).toEqual([0n, 450_000n * GOV, 200_000n * GOV]);
  // Nộp lại cùng phiếu: trang chặn trước khi tốn gas.
  await david.goto("/#/");
  await david.goto(link.slice(link.indexOf("#") - 1));
  await expect(david.getByTestId("ballot-invalid")).toContainText("Chữ ký không hợp lệ");

  // 4. Hết giờ bỏ phiếu: xếp lịch, chờ, thực thi. David không có vai trò gì đặc biệt.
  await minePastDeadline(id);
  await david.goto(`/#/v2/proposal/${id}`);
  await expect(david.getByTestId("tally-for")).toHaveText(formatGov(450_000n * GOV));
  await expect(david.getByTestId("tally-abstain")).toHaveText(formatGov(200_000n * GOV));
  await david.getByRole("button", { name: "Xếp lịch (queue)" }).click();
  await expect(david.getByTestId("next-step")).toContainText("còn khoảng 1 giờ");
  await expect(david.getByRole("button", { name: "Thực thi (execute)" })).toBeDisabled();
  await shots(david, "queued");
  await passTimelock();
  await david.getByRole("button", { name: "Thực thi (execute)" }).click();
  await expect(david.getByTestId("next-step")).toContainText("Timelock đã chạy");
  expect(await stateOf(id)).toBe(7);
  expect((await govBalance(RECIPIENT)) - before).toBe(5_000n * GOV);
  expect(treasury - (await govBalance(TIMELOCK))).toBe(5_000n * GOV);
  await shots(david, "executed");

  // 5. Xác minh độc lập trên web, không cần ví, rồi bằng CLI.
  await mine(13);
  const guest = await (await browser.newContext()).newPage();
  await guest.goto(`/#/v2/verify/${id}`);
  await expect(guest.getByTestId("verify-verdict")).toHaveAttribute("data-status", "VERIFIED");
  await expect(guest.getByTestId("verify-for")).toContainText("450.000 GOV");
  await expect(guest.getByTestId("verify-abstain")).toContainText("Khớp");
  await expect(guest.getByText("Timelock đã chạy 1/1 hành động")).toBeVisible();
  await shots(guest, "verify");
  const out = execFileSync("npm", ["run", "--silent", "verify"], {
    cwd: resolve(process.cwd(), "../scripts/verify"),
    env: {
      ...process.env,
      GOV_GOVERNOR: GOVERNOR,
      GOV_TIMELOCK: TIMELOCK,
      GOV_TOKEN,
      GOV_PROPOSAL_ID: id.toString(),
    },
    encoding: "utf8",
  });
  const report = JSON.parse(out.slice(out.indexOf("{"))) as Record<string, never>;
  expect(report).toMatchObject({ status: "VERIFIED", calculated: { executedActions: 1 } });
});

test("một ví không đủ thông qua, guardian hủy được, danh sách lọc đúng", async ({ browser }) => {
  test.setTimeout(400_000);
  const alice = await as(browser, A.alice, "#/");
  const reward = `Thưởng người tìm lỗi ${await publicClient.getBlockNumber()}`;
  await propose(alice, "ETH", "0,01", reward);
  await expect(alice.getByTestId("action-preview")).toContainText("Gửi 0,01 ETH từ quỹ");
  await alice.getByRole("button", { name: "Tạo proposal" }).click();
  await success(alice);
  const lonely = await proposalCount();
  await propose(alice, "GOV", "300.000", `${reward}, vượt số quỹ có`);
  await expect(alice.getByText("ít hơn số bạn đề nghị")).toBeVisible();
  await alice.getByRole("button", { name: "Tạo proposal" }).click();
  await success(alice);
  const doomed = await proposalCount();
  expect(doomed).toBe(lonely + 1n);

  // Bob là ví lớn nhất (25%) nhưng một mình không đủ quorum 30%.
  await mineToActive(doomed);
  const bob = await as(browser, A.bob, `#/v2/proposal/${lonely}`);
  await bob.getByRole("button", { name: "For (Đồng ý)" }).click();
  await success(bob);
  await expect(bob.getByTestId("quorum-progress")).toContainText("Chưa đạt");

  const guardian = await as(browser, A.guardian, `#/v2/proposal/${doomed}`);
  await guardian.getByRole("button", { name: "Hủy proposal", exact: true }).click();
  await guardian.getByRole("button", { name: `Hủy vĩnh viễn proposal #${doomed}` }).click();
  await expect(guardian.getByText("Proposal đã dừng")).toBeVisible();
  expect(await stateOf(doomed)).toBe(2);

  await minePastDeadline(doomed);
  expect(await stateOf(lonely)).toBe(3);
  await mine(13);
  const guest = await (await browser.newContext()).newPage();
  for (const id of [lonely, doomed]) {
    await guest.goto(`/#/v2/verify/${id}`);
    await expect(guest.getByTestId("verify-verdict")).toHaveAttribute("data-status", "VERIFIED");
  }
  await guest.goto("/#/");
  await expect(guest.getByTestId("proposal-cards").getByRole("listitem").first()).toBeVisible();
  await expect(guest.getByText(reward, { exact: true })).toBeVisible();
  await shots(guest, "list");
  await guest.getByRole("button", { name: "Chờ thực thi" }).click();
  await expect(guest.getByText("Không có proposal khớp bộ lọc")).toBeVisible();
});
