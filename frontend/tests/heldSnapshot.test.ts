import { expect, test } from "vitest";
import { holdSnapshot, type Held } from "../src/lib/heldSnapshot.ts";

const old: Held<{ block: bigint }> = { scope: "rpc:alice", value: { block: 200n } };

test("block mới chưa đọc xong: giữ nguyên ảnh cũ", () => {
  expect(holdSnapshot(old, undefined, "rpc:alice")).toBe(old);
});
test("đọc xong block mới: thay trọn ảnh", () => {
  expect(holdSnapshot(old, { block: 201n }, "rpc:alice").value).toEqual({ block: 201n });
});
test("đổi ví, RPC hoặc trang: không mang số liệu của phiên trước sang", () => {
  expect(holdSnapshot(old, undefined, "rpc:bob").value).toBeUndefined();
  // Quay lại ví cũ vẫn phải đọc lại, không hồi sinh ảnh đã bỏ.
  const bob = holdSnapshot(old, undefined, "rpc:bob");
  expect(holdSnapshot(bob, undefined, "rpc:alice").value).toBeUndefined();
});
test("lần tải đầu: chưa có gì để giữ", () => {
  expect(holdSnapshot<bigint>({ scope: "x" }, undefined, "x").value).toBeUndefined();
  expect(holdSnapshot<bigint>({ scope: "x" }, 0n, "x").value).toBe(0n);
});
