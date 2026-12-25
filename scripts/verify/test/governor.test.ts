// CLI của v2: cấu hình thiếu hoặc sai phải dừng trước khi gọi RPC, mã thoát khác 0.
// Luồng đúng chạy trên contract thật trong frontend/e2e-v2; phần đối chiếu có test ở frontend/tests.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const exec = promisify(execFile);
const A = "0xa513E6E4b8f2a923D98304ec87F64353C4D5C853";

async function cli(env: Record<string, string>) {
  const { GOV_PROPOSAL_ID: _, ...rest } = process.env;
  try {
    const out = await exec(process.execPath, ["--import", "tsx", "src/main.ts"], {
      // Cổng 1 không có dịch vụ nào: có gọi RPC thì kết quả sẽ là RPC_ERROR.
      env: { ...rest, GOV_RPC_URL: "http://127.0.0.1:1", ...env },
    });
    return { code: 0, ...out };
  } catch (error) {
    return error as { code: number; stdout: string; stderr: string };
  }
}

test("GOV_GOVERNOR mà thiếu GOV_PROPOSAL_ID thì không rơi về chế độ legacy", async () => {
  const r = await cli({ GOV_GOVERNOR: A });
  assert.equal(r.code, 2);
  assert.match(r.stderr, /GOV_PROPOSAL_ID/);
  assert.doesNotMatch(r.stdout, /LEGACY/);
});
test("thiếu Timelock hoặc token là INVALID_INPUT, không in lại giá trị sai", async () => {
  const r = await cli({ GOV_GOVERNOR: A, GOV_TOKEN: "bi-mat", GOV_PROPOSAL_ID: "1" });
  assert.equal(r.code, 2);
  const report = JSON.parse(r.stdout.slice(r.stdout.indexOf("{")));
  assert.equal(report.status, "INVALID_INPUT");
  assert.equal(report.requests, 0);
  assert.doesNotMatch(r.stdout, /bi-mat/);
});
test("RPC không trả lời là RPC_ERROR, mã thoát 2", async () => {
  const r = await cli({
    GOV_GOVERNOR: A,
    GOV_TIMELOCK: A,
    GOV_TOKEN: A,
    GOV_PROPOSAL_ID: "1",
    GOV_VERIFY_RETRIES: "0",
  });
  assert.equal(r.code, 2);
  assert.match(r.stdout, /"RPC_ERROR"/);
});
