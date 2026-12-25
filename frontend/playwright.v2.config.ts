// E2E của v2: cùng chain Anvil với bộ v1 nhưng build riêng (--mode v2, đọc thêm .env.v2.local) và cổng riêng,
// nên 89 test của v1 vẫn chạy trên bản web không có v2.
// Chuẩn bị: scripts/ci/prepare-chain.sh rồi scripts/ci/prepare-v2-chain.sh. Chạy: npm run test:e2e:v2
import { defineConfig } from "@playwright/test";

const PORT = 4175;
export default defineConfig({
  testDir: "e2e-v2",
  fullyParallel: false,
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 20_000 },
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    browserName: "chromium",
    trace: "retain-on-failure",
  },
  webServer: {
    command: `npx vite preview --mode v2 --outDir dist-v2 --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
