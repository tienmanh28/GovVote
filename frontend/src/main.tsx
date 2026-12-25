// Điểm khởi động: kiểm tra env trước, rồi mới tạo cấu hình wagmi và render ứng dụng.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ReliableApp } from "./components/ReliableApp.tsx";
import { parseEnv } from "./config.ts";
import { M, initLang, useLang } from "./i18n/index.ts";
import { LanguageSwitch } from "./i18n/LanguageSwitch.tsx";
import "./index.css";

initLang();
const root = createRoot(document.getElementById("root")!);
const env = import.meta.env as Record<string, string | undefined>;
const parsed = parseEnv(env);

function ConfigError() {
  useLang();
  // Gọi lại parseEnv lúc render để danh sách lỗi theo đúng ngôn ngữ đang chọn.
  const result = parseEnv(env);
  return (
    <main className="mx-auto max-w-2xl p-4" data-testid="config-error">
      <LanguageSwitch />
      <h1 className="text-xl font-bold">{M.common.configError}</h1>
      <ul className="mt-3 list-disc pl-5 text-sm">
        {!result.ok && result.errors.map((e) => <li key={e}>{e}</li>)}
      </ul>
      <p className="mt-3 text-sm">{M.config.hint}</p>
    </main>
  );
}

root.render(
  <StrictMode>{parsed.ok ? <ReliableApp config={parsed.config} /> : <ConfigError />}</StrictMode>,
);
