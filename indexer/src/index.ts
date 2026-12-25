// Điểm vào của Worker: cron đồng bộ event vào D1, fetch phục vụ API chỉ đọc.
import { createHttpRequest } from "../../shared/verification/http.ts";
import { handleRequest } from "./api.ts";
import { readConfig, type Env } from "./config.ts";
import { recordError, sync } from "./sync.ts";

const RPC_TIMEOUT_MS = 8_000;

export async function runSync(env: Env) {
  const config = readConfig(env);
  if (!config) {
    await recordError(env.DB, "CONFIG_INVALID");
    return { logs: 0, error: "CONFIG_INVALID" };
  }
  const request = createHttpRequest(config.rpcUrl);
  return sync(env.DB, config, (method, params) =>
    request(method, params, AbortSignal.timeout(RPC_TIMEOUT_MS)),
  );
}

export default {
  fetch: (request, env) => handleRequest(request, env),
  async scheduled(_event, env) {
    const result = await runSync(env);
    if (result.error) console.error(`sync: ${result.error}`);
  },
} satisfies ExportedHandler<Env>;
