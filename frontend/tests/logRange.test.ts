// Đọc log theo khúc: phủ kín, không trùng, không hổng, và thiếu khúc nào thì không bao giờ VERIFIED.
import { expect, test } from "vitest";
import {
  MAX_SHRINKS,
  rangeRejected,
  rangeSizer,
  readRanges,
} from "../../shared/verification/logRange.ts";
import {
  RpcResponseError,
  runVerification,
  type RpcRequest,
} from "../../shared/verification/runner.ts";
import { runGovernorVerification } from "../../shared/verification/governor.ts";
import { hash } from "../../shared/verification/fixtures.ts";
import { verificationCodec } from "../src/lib/verificationAdapter.ts";
import { governorCodec } from "../src/lib/v2/governorCodec.ts";
import { rpcFixture } from "./verificationRpcFixture.ts";
import { input, makeChain, serve } from "./governorFixture.ts";

/** Đặt giới hạn số block mỗi lần eth_getLogs lên một RPC giả, giống RPC công khai thật. */
function limited(request: RpcRequest, limit: bigint) {
  const seen = { rejected: 0, ranges: [] as [bigint, bigint][] };
  const wrapped: RpcRequest = async (method, params, signal) => {
    if (method === "eth_getLogs") {
      const f = params[0] as { fromBlock: string; toBlock: string };
      const from = BigInt(f.fromBlock),
        to = BigInt(f.toBlock);
      if (to - from + 1n > limit) {
        seen.rejected++;
        throw new RpcResponseError(-32005);
      }
      seen.ranges.push([from, to]);
    }
    return request(method, params, signal);
  };
  return { request: wrapped, seen };
}
/** Các khúc nối tiếp nhau đúng từng block. */
function expectContiguous(ranges: { from: bigint; to: bigint }[], from: bigint, to: bigint) {
  expect(ranges[0]!.from).toBe(from);
  expect(ranges.at(-1)!.to).toBe(to);
  ranges.slice(1).forEach((r, i) => expect(r.from).toBe(ranges[i]!.to + 1n));
}

for (const backward of [false, true])
  for (const limit of [1n, 100n, 1400n, 10_000n])
    test(`readRanges ${backward ? "lùi" : "xuôi"} phủ kín, giới hạn ${limit}`, async () => {
      const sizer = rangeSizer(10_000n);
      const got: { from: bigint; to: bigint }[] = [];
      const read = async (from: bigint, to: bigint) => {
        if (to - from + 1n > limit) throw new Error("too large");
      };
      const to = limit === 1n ? 57n : 25_000n;
      for await (const c of readRanges(7n, to, sizer, read, () => true, backward)) got.push(c);
      expectContiguous(backward ? got.reverse() : got, 7n, to);
      expect(sizer.shrinks).toBeLessThanOrEqual(MAX_SHRINKS);
    });

test("readRanges ném lỗi sau số lần thu nhỏ có giới hạn", async () => {
  let calls = 0;
  const run = async () => {
    for await (const chunk of readRanges(
      0n,
      10n ** 9n,
      rangeSizer(10_000n),
      async () => {
        calls++;
        throw new Error("no logs");
      },
      () => true,
    ))
      void chunk;
  };
  await expect(run()).rejects.toThrow("no logs");
  expect(calls).toBeLessThanOrEqual(MAX_SHRINKS + 1);
});

test("lỗi mạng, quá giờ và 429 không làm thu nhỏ khoảng", () => {
  expect(rangeRejected({ name: "TimeoutError" })).toBe(false);
  expect(rangeRejected({ name: "HttpRequestError" })).toBe(false);
  expect(rangeRejected({ name: "HttpRequestError", status: 429 })).toBe(false);
  expect(rangeRejected({ name: "HttpRequestError", status: 413 })).toBe(true);
  expect(rangeRejected({ name: "InvalidParamsRpcError" })).toBe(true);
});

for (const limit of [1400n, 100n]) {
  test(`Verify v1 chạy được trên RPC giới hạn ${limit} block`, async () => {
    const m = rpcFixture();
    m.f.context.head = 12_000n;
    m.f.context.latest = 12_012n;
    m.f.context.hash = hash(12_000);
    m.f.evidence.contractState = 2n;
    const rpc = limited(m.request, limit);
    const r = await runVerification(m.f.input, rpc.request, verificationCodec);
    expect(r.status).toBe("VERIFIED");
    expect(rpc.seen.rejected).toBeGreaterThan(0);
    expect(rpc.seen.rejected).toBeLessThanOrEqual(MAX_SHRINKS);
    expect(r.evidence?.votes).toHaveLength(2);
    expectContiguous(r.evidence!.ranges, 10n, 12_000n);
    expect(r.evidence!.ranges.every((x) => x.to - x.from < limit)).toBe(true);
  });

  test(`Verify v2 đọc đủ mô tả và phiếu trên RPC giới hạn ${limit} block`, async () => {
    const chain = makeChain();
    const rpc = limited(serve(chain).request, limit);
    const r = await runGovernorVerification(input, rpc.request, governorCodec);
    expect(r.status).toBe("VERIFIED");
    expect(r.evidence?.description).toBeTruthy();
    expect(rpc.seen.rejected).toBeGreaterThan(0);
  });
}

test("phiếu nằm đúng hai bên ranh giới khúc không bị đếm trùng hay bỏ sót", async () => {
  const m = rpcFixture();
  // Hai phiếu ở hai block liền nhau, đúng chỗ khúc này kết thúc và khúc kia bắt đầu.
  const rpc = limited(m.request, 1n);
  m.f.input.budget = { rangeSize: 1n };
  const r = await runVerification(m.f.input, rpc.request, verificationCodec);
  expect(r.status).toBe("VERIFIED");
  expect(r.evidence?.votes).toHaveLength(2);
});

test("một khúc không đọc được thì không bao giờ VERIFIED", async () => {
  const m = rpcFixture();
  m.f.context.head = 12_000n;
  m.f.context.latest = 12_012n;
  m.f.context.hash = hash(12_000);
  m.f.evidence.contractState = 2n;
  const base = limited(m.request, 1400n).request;
  // Khúc chứa block 5000 luôn bị từ chối, kể cả khi đã thu nhỏ còn một block.
  const r = await runVerification(
    m.f.input,
    async (method, params, signal) => {
      if (method === "eth_getLogs") {
        const f = params[0] as { fromBlock: string; toBlock: string };
        if (BigInt(f.fromBlock) <= 5000n && BigInt(f.toBlock) >= 5000n)
          throw new RpcResponseError();
      }
      return base(method, params, signal);
    },
    verificationCodec,
  );
  expect(r.status).toBe("RPC_ERROR");
  expect(r.evidence!.ranges.at(-1)!.to).toBeLessThan(5000n);
});

test("lịch sử quá dài so với ngân sách thì INCOMPLETE, không VERIFIED", async () => {
  const m = rpcFixture();
  m.f.context.head = 30_000n;
  m.f.context.latest = 30_012n;
  m.f.context.hash = hash(30_000);
  m.f.evidence.contractState = 2n;
  const r = await runVerification(m.f.input, limited(m.request, 100n).request, verificationCodec);
  expect(r).toMatchObject({ status: "INCOMPLETE", reason: "RESOURCE_LIMIT" });
});
