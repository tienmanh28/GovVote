// Logic thuần của web v2: đọc hành động, mô tả, số tiền, phiếu ký, quyền hủy, cấu hình.
import { describe, expect, test, vi } from "vitest";
import {
  concat,
  encodeAbiParameters,
  encodeFunctionData,
  hashTypedData,
  keccak256,
  stringToBytes,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { governorAbi } from "../src/abi/governor.ts";
import { govTokenAbi } from "../src/abi/govToken.ts";
import { timelockAbi } from "../src/abi/timelock.ts";
import { parseEnv } from "../src/config.ts";
import { V2_ERROR_MESSAGES, translateGovError } from "../src/errors.ts";
import { parseRoute } from "../src/lib/route.ts";
import { governorWriteAbi } from "../src/lib/v2/abi.ts";
import { buildTransfer, checkRecipient, describeAction } from "../src/lib/v2/actions.ts";
import { parseAmount } from "../src/lib/v2/amount.ts";
import { ballotTypedData, decodeBallot, encodeBallot } from "../src/lib/v2/ballot.ts";
import {
  checkDescription,
  composeDescription,
  parseDescription,
} from "../src/lib/v2/description.ts";
import {
  GOVERNOR_STATE as S,
  V2_STATE_LABELS,
  canCancel,
  formatDuration,
  matchesV2Filter,
} from "../src/lib/v2/states.ts";
import { findDescription } from "../src/lib/v2/useGovernor.ts";

const GOV = 10n ** 18n;
const C = {
  governor: "0xa513E6E4b8f2a923D98304ec87F64353C4D5C853",
  timelock: "0x0165878A594ca255338adfa4d48449f69242Eb8F",
  govToken: "0x5FbDB2315678afecb367f032d93F642f64180aa3",
} as const;
const ALICE = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const EVE = "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc";

describe("đọc số tiền", () => {
  test.each([
    ["5.000", 5_000n * GOV],
    ["1.234.567", 1_234_567n * GOV],
    ["5000", 5_000n * GOV],
    ["0,01", GOV / 100n],
    ["0.01", GOV / 100n],
    ["1.500,5", 1_500n * GOV + GOV / 2n],
    ["1.500", 1_500n * GOV],
    ["0,000000000000000001", 1n],
  ])("%s", (text, wei) => expect(parseAmount(text)).toBe(wei));
  test.each([
    "",
    "abc",
    "-1",
    "1e18",
    "1,000,000",
    "1.00.000",
    "1,",
    ".5",
    "0,0000000000000000001",
  ])("từ chối %j thay vì đoán", (text) => expect(parseAmount(text)).toBeNull());
});

describe("đọc hành động", () => {
  test("hai mẫu chi quỹ dịch thành lời, không có cảnh báo", () => {
    const gov = describeAction(buildTransfer("GOV", ALICE, 5_000n * GOV, C), C);
    expect(gov).toEqual({ text: "Gửi 5.000 GOV từ quỹ", address: ALICE });
    const eth = describeAction(buildTransfer("ETH", ALICE, GOV / 100n, C), C);
    expect(eth).toEqual({ text: "Gửi 0,01 ETH từ quỹ", address: ALICE });
  });
  const at = (target: Address, data: Hex, value = 0n) => describeAction({ target, value, data }, C);
  const gov = (functionName: string, args: unknown[]) =>
    at(C.governor, encodeFunctionData({ abi: governorAbi, functionName, args } as never));
  test.each([
    ["relay", [C.timelock, 0n, "0x"]],
    ["updateTimelock", [ALICE]],
    ["setProposalGuardian", [ALICE]],
    ["setVotingDelay", [1]],
    ["setVotingPeriod", [1]],
    ["setProposalThreshold", [1n]],
    ["updateQuorumNumerator", [1n]],
  ])("Governor.%s có cảnh báo riêng", (name, args) => {
    const view = gov(name, args);
    expect(view.warning).toBeTruthy();
    expect(view.text).not.toContain("Gọi contract");
  });
  test.each([
    ["grantRole", [`0x${"0".repeat(64)}`, ALICE]],
    ["revokeRole", [`0x${"0".repeat(64)}`, ALICE]],
    ["updateDelay", [0n]],
  ])("Timelock.%s có cảnh báo riêng", (functionName, args) => {
    const view = at(
      C.timelock,
      encodeFunctionData({ abi: timelockAbi, functionName, args } as never),
    );
    expect(view.warning).toBeTruthy();
    expect(view.text).not.toContain("Gọi contract");
  });
  test("lệnh giống hệt transfer nhưng gửi tới token khác thì không được dịch là GOV", () => {
    const { data } = buildTransfer("GOV", ALICE, GOV, C);
    const view = at(EVE, data);
    expect(view.text).not.toContain("GOV");
    expect(view.warning).toBeTruthy();
  });
  test("transfer kèm byte thừa hoặc kèm ETH bị coi là không đọc được", () => {
    const { data } = buildTransfer("GOV", ALICE, GOV, C);
    expect(at(C.govToken, `${data}00`).warning).toBeTruthy();
    expect(at(C.govToken, data, 1n).warning).toBeTruthy();
    expect(at(C.govToken, "0x12").warning).toBeTruthy();
  });
  test("approve và delegate của quỹ có cảnh báo; hàm lạ của token cũng vậy", () => {
    for (const [functionName, args] of [
      ["approve", [EVE, GOV]],
      ["delegate", [EVE]],
      ["transferFrom", [ALICE, EVE, GOV]],
    ] as const)
      expect(
        at(C.govToken, encodeFunctionData({ abi: govTokenAbi, functionName, args } as never))
          .warning,
      ).toBeTruthy();
  });
  test("gửi ETH vào contract của hệ thống có cảnh báo kẹt tiền", () => {
    expect(at(C.governor, "0x", 1n).warning).toContain("kẹt");
  });
});

describe("địa chỉ nhận", () => {
  test("nhận checksum đúng và chữ thường", () => {
    expect(checkRecipient(` ${ALICE} `, C)).toEqual({ address: ALICE });
    expect(checkRecipient(ALICE.toLowerCase(), C)).toEqual({ address: ALICE });
  });
  test.each([
    ["", "Nhập địa chỉ"],
    ["0x123", "40 ký tự"],
    [ALICE.replace("C8", "c8"), "mã kiểm tra"],
    [zeroAddress, "0x0"],
    [C.timelock, "contract của GovVote"],
    [C.govToken.toLowerCase(), "contract của GovVote"],
  ])("từ chối %s", (text, reason) => {
    const result = checkRecipient(text, C);
    expect("error" in result && result.error).toContain(reason);
  });
});

describe("mô tả", () => {
  test("ghép rồi tách ra đúng tiêu đề và nội dung, giấu đuôi #proposer", () => {
    const text = composeDescription("Mua máy\nchủ ", " Dòng 1\n\nDòng 2 ", ALICE);
    expect(text.endsWith(`\n\n#proposer=${ALICE}`)).toBe(true);
    expect(parseDescription(text)).toEqual({ title: "Mua máy chủ", body: "Dòng 1\n\nDòng 2" });
  });
  test("mô tả của web khác và mô tả rỗng không làm hỏng trang", () => {
    expect(parseDescription("Chỉ một dòng")).toEqual({ title: "Chỉ một dòng", body: "" });
    expect(parseDescription("").title).toBe("(không có tiêu đề)");
    // Đuôi nằm giữa chừng là nội dung bình thường, phải hiện ra.
    expect(parseDescription(`A\n#proposer=${ALICE} hết`).body).toContain("#proposer");
  });
  test("giới hạn đếm theo byte UTF-8 và tiêu đề toàn khoảng trắng bị chặn", () => {
    expect(checkDescription("ệ".repeat(33), "").ok).toBe(true);
    expect(checkDescription("ệ".repeat(34), "").ok).toBe(false);
    expect(checkDescription("   ", "").titleError).toBeTruthy();
  });
  test("tìm mô tả: quét lùi qua nhiều khoảng và từ chối nội dung sai mã băm", async () => {
    const text = "Mô tả thật";
    const p = { id: 2n, snapshot: 25_000n, descriptionHash: keccak256(stringToBytes(text)) };
    const log = (id: bigint, description: string) => ({ args: { proposalId: id, description } });
    const getLogs = vi
      .fn()
      .mockResolvedValueOnce([log(3n, "Proposal khác")])
      .mockResolvedValueOnce([log(2n, text)]);
    const client = { getLogs } as never;
    await expect(findDescription(client, C.governor, p, 90_000n)).resolves.toBe(text);
    expect(getLogs.mock.calls.map(([q]) => [q.fromBlock, q.toBlock])).toEqual([
      [15_001n, 25_000n],
      [5_001n, 15_000n],
    ]);
    getLogs.mockReset().mockResolvedValue([log(2n, "Mô tả giả")]);
    await expect(findDescription(client, C.governor, p, 90_000n)).rejects.toThrow("mã băm");
    getLogs.mockReset().mockResolvedValue([]);
    await expect(findDescription(client, C.governor, p, 90_000n)).rejects.toThrow("Không tìm thấy");
    expect(getLogs).toHaveBeenCalledTimes(3);
  });
});

describe("phiếu ký", () => {
  const ballot = {
    chainId: 31337,
    governor: C.governor,
    proposalId: 7n,
    support: 2,
    voter: ALICE,
    signature: `0x${"ab".repeat(65)}`,
  } as const;
  test("mã hóa rồi đọc lại, từ mã hoặc từ cả đường link", () => {
    const code = encodeBallot(ballot);
    expect(code).toMatch(/^[\w-]+$/);
    expect(decodeBallot(code)).toEqual(ballot);
    expect(decodeBallot(` https://govvote.pages.dev/?lang=en#/ballot/${code}\n`)).toEqual(ballot);
    expect(parseRoute(`#/ballot/${code}`)).toEqual({ name: "ballot", code });
  });
  const raw = (v: unknown) => btoa(JSON.stringify(v)).replaceAll("=", "");
  const good = [1, 31337, C.governor, "7", 2, ALICE, ballot.signature];
  const swap = (at: number, value: unknown) => good.map((v, i) => (i === at ? value : v));
  test.each([
    ["rỗng", ""],
    ["không phải base64", "%%%"],
    ["không phải JSON", btoa("abc").replaceAll("=", "")],
    ["thiếu trường", raw(good.slice(0, 6))],
    ["phiên bản lạ", raw([2, ...good.slice(1)])],
    ["support 3", raw(swap(4, 3))],
    ["support dạng chữ", raw(swap(4, "1"))],
    ["id 0", raw(swap(3, "0"))],
    ["id quá lớn", raw(swap(3, "9".repeat(78)))],
    ["ví sai", raw(swap(5, "0x12"))],
    ["chữ ký lẻ ký tự", raw(swap(6, "0xabc"))],
  ])("từ chối: %s", (_, code) => expect(decodeBallot(code)).toBeNull());
  test("mọi trường, mạng, contract và nonce đều nằm trong mã băm được ký", () => {
    const base = { ...ballot, nonce: 0n };
    const digest = (b: typeof base) => hashTypedData(ballotTypedData(b));
    const variants = [
      base,
      { ...base, nonce: 1n },
      { ...base, support: 1 },
      { ...base, proposalId: 8n },
      { ...base, voter: EVE },
      { ...base, governor: C.timelock },
      { ...base, chainId: 11155111 },
    ] as (typeof base)[];
    expect(new Set(variants.map(digest)).size).toBe(variants.length);
  });
});

test("mã băm được ký khớp công thức của contract, tính lại độc lập từ typehash", () => {
  const word = (types: string[], values: unknown[]) =>
    encodeAbiParameters(types.map((type) => ({ type })) as never, values as never);
  const text = (t: string) => keccak256(stringToBytes(t));
  const domain = keccak256(
    word(
      ["bytes32", "bytes32", "bytes32", "uint256", "address"],
      [
        text("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
        text("GovVote"),
        text("1"),
        31337n,
        C.governor,
      ],
    ),
  );
  const struct = keccak256(
    word(
      ["bytes32", "uint256", "uint8", "address", "uint256"],
      [
        text("Ballot(uint256 proposalId,uint8 support,address voter,uint256 nonce)"),
        7n,
        2,
        ALICE,
        3n,
      ],
    ),
  );
  expect(
    hashTypedData(
      ballotTypedData({
        chainId: 31337,
        governor: C.governor,
        proposalId: 7n,
        support: 2,
        voter: ALICE,
        nonce: 3n,
      }),
    ),
  ).toBe(keccak256(concat(["0x1901", domain, struct])));
});

describe("trạng thái và quyền", () => {
  test("nhãn đúng thứ tự enum của OpenZeppelin", () => {
    expect(V2_STATE_LABELS.map((l) => l.name)).toEqual(Object.keys(S));
    expect(V2_STATE_LABELS.map((l) => S[l.name])).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });
  test("mỗi trạng thái thuộc đúng một nhóm lọc", () => {
    for (let s = 0; s < 8; s++)
      expect(
        (["open", "action", "done"] as const).filter((f) => matchesV2Filter(s, f)),
      ).toHaveLength(1);
  });
  test("guardian hủy trước khi thực thi, người tạo chỉ khi Pending, người ngoài không bao giờ", () => {
    const allowed = (wallet?: string) =>
      [0, 1, 2, 3, 4, 5, 6, 7].filter((s) => canCancel(s, wallet, ALICE, EVE));
    expect(allowed(EVE.toLowerCase())).toEqual([0, 1, 4, 5]);
    expect(allowed(ALICE)).toEqual([0]);
    expect(allowed(C.governor)).toEqual([]);
    expect(allowed(undefined)).toEqual([]);
  });
  test("thời lượng làm tròn lên phút", () => {
    expect(formatDuration(3600n)).toBe("1 giờ");
    expect(formatDuration(3601n)).toBe("1 giờ 1 phút");
    expect(formatDuration(90_061n)).toBe("1 ngày 1 giờ 2 phút");
    expect(formatDuration(0n)).toBe("0 phút");
  });
});

describe("cấu hình và route", () => {
  const env = { VITE_GOV_VOTE: ALICE, VITE_GOV_TOKEN: C.govToken };
  test("không có biến v2 thì chạy như v1; đủ hai biến thì bật v2", () => {
    const v1 = parseEnv(env);
    expect(v1.ok && v1.config.v2).toBeUndefined();
    const v2 = parseEnv({ ...env, VITE_GOVERNOR: C.governor, VITE_TIMELOCK: C.timelock });
    expect(v2.ok && v2.config.v2).toEqual({ governor: C.governor, timelock: C.timelock });
  });
  test("chỉ có một trong hai biến là lỗi, không lặng lẽ quay về v1", () => {
    const r = parseEnv({ ...env, VITE_GOVERNOR: C.governor });
    expect(!r.ok && r.errors.join()).toContain("VITE_TIMELOCK");
  });
  test("link v1 giữ nguyên nghĩa, link v2 có tiền tố riêng", () => {
    expect(parseRoute("#/proposal/1")).toEqual({ name: "detail", id: 1n });
    expect(parseRoute("#/verify/1")).toEqual({ name: "verify", id: 1n });
    expect(parseRoute("#/v2/proposal/1")).toEqual({ name: "v2detail", id: 1n });
    expect(parseRoute("#/v2/verify/1")).toEqual({ name: "v2verify", id: 1n });
    expect(parseRoute("#/treasury")).toEqual({ name: "treasury" });
    expect(parseRoute("#/ballot")).toEqual({ name: "ballot", code: "" });
    for (const bad of ["#/v2/proposal/x", "#/v2/proposal/-1", "#/toString", "#/v2/verify/"])
      expect(parseRoute(bad)).toEqual({ name: "notfound" });
  });
});

test("mọi lỗi có bản dịch đều tồn tại thật trong ABI dùng để giải mã", () => {
  const names = new Set(governorWriteAbi.filter((e) => e.type === "error").map((e) => e.name));
  for (const name of Object.keys(V2_ERROR_MESSAGES)) expect(names, name).toContain(name);
  expect(translateGovError("toString")).toBeUndefined();
});
test("gửi proposal trùng nội dung: nói cách sửa, không báo trạng thái khó hiểu", () => {
  const message = (expected: string) =>
    translateGovError("GovernorUnexpectedProposalState", [1n, 7, expected]);
  expect(message(`0x${"0".repeat(64)}`)).toContain("Đổi tiêu đề");
  expect(message(`0x${"0".repeat(63)}2`)).toContain("Đã thực thi (Executed)");
});
