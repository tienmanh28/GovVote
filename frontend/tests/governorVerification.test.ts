// Verify v2: bằng chứng đúng thì VERIFIED, sửa bất kỳ mảnh nào thì phải bị phát hiện.
import { describe, expect, test } from "vitest";
import {
  runGovernorVerification,
  timelockSalt,
  voteSucceeded,
  type GovernorInput,
} from "../../shared/verification/governor.ts";
import { addr, hash } from "../../shared/verification/fixtures.ts";
import { governorCodec } from "../src/lib/v2/governorCodec.ts";
import { TIMELOCK, TOKEN, input, makeChain, serve, type FakeChain } from "./governorFixture.ts";

function verify(edit: (c: FakeChain) => void = () => {}, change: Partial<GovernorInput> = {}) {
  const chain = makeChain();
  edit(chain);
  const { request, requests } = serve(chain);
  return runGovernorVerification({ ...input, ...change }, request, governorCodec).then((r) => ({
    ...r,
    sent: requests,
  }));
}
const drop =
  (...names: string[]) =>
  (c: FakeChain) =>
    names.forEach((n) => delete c.events[n]);
const setArg = (event: string, name: string, value: unknown) => (c: FakeChain) => {
  c.events[event]!.args = { ...c.events[event]!.args, [name]: value };
};
const setView = (name: string, value: unknown) => (c: FakeChain) => {
  c.view[name] = value;
};

describe("bằng chứng đúng", () => {
  test("đã thực thi: đếm đủ ba loại phiếu từ hai loại event, khớp hành động đã chạy", async () => {
    const r = await verify();
    expect(r.message).toContain("khớp");
    expect(r).toMatchObject({
      status: "VERIFIED",
      calculated: {
        against: 50n,
        for: 200n,
        abstain: 120n,
        participation: 320n,
        quorum: 300n,
        voteSucceeded: true,
        voters: 3,
        executedActions: 1,
      },
      evidence: { createdBlock: 85n, queuedTx: hash(0x66), executedTx: hash(0x77) },
    });
  });
  test("mọi state đọc theo blockHash, chỉ dùng method đọc", async () => {
    const { sent } = await verify();
    for (const { method, params } of sent) {
      expect(method).toMatch(/^eth_(chainId|getBlockByNumber|getCode|call|getLogs)$/);
      if (method === "eth_call" || method === "eth_getCode")
        expect(params[1]).toEqual({ blockHash: hash(20_000), requireCanonical: true });
    }
  });
  test("dừng quét khi đã thấy ProposalExecuted, không đọc tới block mới nhất", async () => {
    const r = await verify((c) => (c.latest = 5_000_012n));
    expect(r.status).toBe("VERIFIED");
    expect(r.sent.length).toBeLessThan(35);
  });
  test.each([
    ["Succeeded", 4, ["queued", "call", "executed"]],
    ["Queued", 5, ["call", "executed"]],
  ] as const)("%s", async (_, state, missing) => {
    const r = await verify((c) => {
      drop(...missing)(c);
      c.view.state = state;
    });
    expect(r.status).toBe("VERIFIED");
    expect(r.calculated?.executedActions).toBeUndefined();
  });
  test("Active: phiếu đang chạy vẫn đối chiếu được", async () => {
    const r = await verify((c) => {
      drop("queued", "call", "executed")(c);
      c.view.state = 1;
      c.latest = 212n;
    });
    expect(r.status).toBe("VERIFIED");
  });
  test("Defeated khi thiếu quorum 1 đơn vị", async () => {
    const r = await verify((c) => {
      drop("queued", "call", "executed")(c);
      c.view.state = 3;
      c.view.getPastTotalSupply = 1070n;
      c.view.quorum = 321n;
    });
    expect(r).toMatchObject({ status: "VERIFIED", calculated: { voteSucceeded: false } });
  });
  test("Canceled phải có event ProposalCanceled", async () => {
    const cancel = (c: FakeChain) => {
      drop("queued", "call", "executed")(c);
      c.view.state = 2;
    };
    expect(await verify(cancel)).toMatchObject({ status: "INCOMPLETE", reason: "MISSING_DATA" });
    const r = await verify((c) => {
      cancel(c);
      c.events.canceled = {
        ...makeChain().events.executed!,
        name: "ProposalCanceled",
        block: 7350n,
      };
    });
    expect(r).toMatchObject({ status: "VERIFIED", evidence: { canceledTx: hash(0x77) } });
  });
  test("log bị RPC trả lặp giống hệt chỉ đếm một lần", async () => {
    const r = await verify((c) => (c.events.copy = { ...c.events.for! }));
    expect(r).toMatchObject({ status: "VERIFIED", calculated: { voters: 3 } });
  });
});

describe("bằng chứng bị sửa", () => {
  test.each<[string, (c: FakeChain) => void, string]>([
    ["bỏ sót VoteCastWithParams", drop("abstain"), "TALLY_MISMATCH"],
    ["đổi weight", setArg("for", "weight", 201n), "TALLY_MISMATCH"],
    ["đổi For thành Against", setArg("for", "support", 0), "TALLY_MISMATCH"],
    ["storage lệch", setView("proposalVotes", [50n, 200n, 121n]), "TALLY_MISMATCH"],
    ["phiếu nhiều hơn tổng cung", setView("getPastTotalSupply", 369n), "TALLY_MISMATCH"],
    ["một ví hai phiếu", setArg("abstain", "voter", addr(12)), "DUPLICATE_VOTER"],
    ["phiếu ở đúng block snapshot", (c) => (c.events.for!.block = 100n), "TALLY_MISMATCH"],
    [
      "cùng vị trí, khác nội dung",
      (c) => {
        c.events.fake = { ...c.events.for!, args: { ...c.events.for!.args, weight: 1n } };
      },
      "DUPLICATE_LOG_CONFLICT",
    ],
    ["quorum contract trả sai", setView("quorum", 299n), "QUORUM_MISMATCH"],
    [
      "thua nhưng contract báo Executed",
      (c) => {
        c.events.for!.args = { ...c.events.for!.args, weight: 50n };
        c.view.proposalVotes = [50n, 50n, 250n];
        c.events.abstain!.args = { ...c.events.abstain!.args, weight: 250n };
      },
      "STATE_MISMATCH",
    ],
    ["thắng nhưng contract báo Defeated", setView("state", 3), "STATE_MISMATCH"],
    [
      "Queued nhưng không có ProposalQueued",
      (c) => {
        drop("queued", "call", "executed")(c);
        c.view.state = 5;
      },
      "STATE_MISMATCH",
    ],
    ["Executed nhưng chưa từng Queued", drop("queued"), "STATE_MISMATCH"],
    ["Timelock chi sai số tiền", setArg("call", "value", 1n), "EXECUTION_MISMATCH"],
    ["Timelock gọi sai lệnh", setArg("call", "data", "0xdeadbeef"), "EXECUTION_MISMATCH"],
    ["Timelock gọi sai contract", setArg("call", "target", addr(66)), "EXECUTION_MISMATCH"],
    ["Timelock không phát CallExecuted", drop("call"), "EXECUTION_MISMATCH"],
    ["CallExecuted của lệnh khác", setArg("call", "id", hash(1)), "EXECUTION_MISMATCH"],
    ["mô tả bị tráo", setArg("created", "description", "Khác"), "PROPOSAL_MISMATCH"],
    ["hành động trong event khác storage", setArg("created", "values", [1n]), "PROPOSAL_MISMATCH"],
    ["người tạo khác", setArg("created", "proposer", addr(4)), "PROPOSAL_MISMATCH"],
    ["Governor trỏ token khác", setView("token", addr(9)), "PROPOSAL_MISMATCH"],
    ["Governor trỏ Timelock khác", setView("timelock", addr(9)), "PROPOSAL_MISMATCH"],
  ])("%s", async (_, edit, reason) => {
    expect(await verify(edit)).toMatchObject({ status: "MISMATCH", reason });
  });
});

describe("chưa đủ điều kiện kết luận", () => {
  test.each<[string, (c: FakeChain) => void, Partial<GovernorInput>, string, string]>([
    ["thiếu ProposalCreated", drop("created"), {}, "INCOMPLETE", "MISSING_DATA"],
    ["Executed nhưng thiếu event", drop("executed"), {}, "INCOMPLETE", "MISSING_DATA"],
    ["block tham chiếu đổi", (c) => (c.reorg = true), {}, "INCOMPLETE", "ANCHOR_CHANGED"],
    [
      "chưa qua snapshot",
      (c) => {
        c.latest = 107n;
        c.view.state = 0;
      },
      {},
      "INCOMPLETE",
      "SNAPSHOT_NOT_FINALIZED",
    ],
    ["không có proposal", () => {}, { proposalId: 6n }, "INVALID_INPUT", "INVALID_INPUT"],
    ["sai chain", (c) => (c.chainId = 1), {}, "INVALID_INPUT", "WRONG_CHAIN"],
    ["Timelock không có code", (c) => (c.noCode = TIMELOCK), {}, "INVALID_INPUT", "NO_CODE"],
    ["địa chỉ sai", () => {}, { timelock: "0x1" }, "INVALID_INPUT", "INVALID_INPUT"],
    ["mainnet", () => {}, { chainId: 1n }, "INVALID_INPUT", "INVALID_INPUT"],
    ["hết ngân sách", () => {}, { budget: { maxRequests: 10 } }, "INCOMPLETE", "RESOURCE_LIMIT"],
  ])("%s", async (_, edit, change, status, reason) => {
    expect(await verify(edit, change)).toMatchObject({ status, reason });
  });
  test("RPC trả log ngoài khoảng đã hỏi thì không tin", async () => {
    const chain = makeChain();
    const { request } = serve(chain);
    const lying: typeof request = async (method, params) => {
      const result = await request(method, params);
      if (method !== "eth_getLogs") return result;
      return (result as { address: string }[]).map((l) => ({ ...l, address: TOKEN }));
    };
    const r = await runGovernorVerification(input, lying, governorCodec);
    expect(r).toMatchObject({ status: "MISMATCH", reason: "EVENT_SCOPE" });
  });
});

test("luật thắng: quorum tính For + Abstain, bằng phiếu là thua", () => {
  const t = (f: bigint, a: bigint, abstain: bigint) => ({ for: f, against: a, abstain });
  expect(voteSucceeded(t(1n, 0n, 299n), 300n)).toBe(true);
  expect(voteSucceeded(t(1n, 0n, 298n), 300n)).toBe(false);
  expect(voteSucceeded(t(200n, 200n, 200n), 300n)).toBe(false);
  // Against không được tính vào quorum.
  expect(voteSucceeded(t(200n, 199n, 0n), 300n)).toBe(false);
});
test("salt trộn địa chỉ Governor vào 20 byte đầu của mã băm mô tả", () => {
  expect(timelockSalt(`0x${"ff".repeat(20)}`, `0x${"0f".repeat(32)}`)).toBe(
    `0x${"f0".repeat(20)}${"0f".repeat(12)}`,
  );
});
