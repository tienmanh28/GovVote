// Thành phần giao diện dùng chung. Mọi nội dung đều render như văn bản (React tự escape),
// không chèn HTML thô ở bất kỳ đâu.
import { M } from "../i18n/index.ts";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { STATE_LABELS } from "../lib/format.ts";
import { useAppConfig } from "../appContext.ts";
import { requireChainProfile, explorerLink } from "../../../shared/chains.ts";
import type { TxState } from "../lib/txMachine.ts";

/** Nút cao tối thiểu 44px (min-h-11) để dễ chạm trên điện thoại. */
export function Button({
  variant = "primary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "for" | "against";
}) {
  const tones = {
    primary: "fill-brand text-ink enabled:hover:shadow-glow",
    secondary: "bg-field text-ink ring-1 ring-line-strong enabled:hover:bg-line",
    for: "bg-success-fill text-success-ink enabled:hover:bg-success",
    against: "bg-against-fill text-ink enabled:hover:bg-pink-lit",
  } as const;
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex min-h-11 items-center justify-center rounded-full px-5 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${tones[variant]} ${className}`}
    />
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`surface rounded-2xl p-4 sm:p-5 ${className}`}>{children}</section>;
}

export function Notice({
  tone = "info",
  title,
  children,
}: {
  tone?: "info" | "warn" | "error" | "success";
  title?: string;
  children: ReactNode;
}) {
  const tones = {
    info: "tile tile-violet",
    warn: "tile tile-amber",
    error: "border border-danger-line bg-danger-bg text-danger",
    success: "border border-success-fill bg-success-bg text-body",
  } as const;
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`rounded-xl p-3 text-sm wrap-anywhere ${tones[tone]}`}
    >
      {title && (
        <p className={`font-semibold ${tone === "success" ? "text-base text-success" : ""}`}>
          {title}
        </p>
      )}
      <div className={title ? "mt-1" : ""}>{children}</div>
    </div>
  );
}

type StateLabel = { name: string; vi: string; tone: string };
/** `labels` là bảng trạng thái của đúng phiên bản: v1 có 4 trạng thái, v2 có 8, số thứ tự khác nhau. */
export function StateBadge({
  state,
  labels = STATE_LABELS,
}: {
  state: number;
  labels?: readonly StateLabel[];
}) {
  const s = labels[state];
  if (!s) return <span className="rounded-full bg-line px-2 py-0.5 text-xs">?</span>;
  return (
    <span
      className={`inline-flex shrink-0 flex-wrap items-center justify-center gap-x-1 rounded-xl px-2.5 py-0.5 text-xs font-semibold lg:flex-nowrap ${s.tone}`}
      title={s.name}
    >
      <span className="whitespace-nowrap">{s.vi}</span>
      {/* Tiếng Anh có nhãn trùng tên enum (ví dụ Executed): chỉ hiện một lần. */}
      {s.vi !== s.name && (
        <>
          {" "}
          <span className="whitespace-nowrap">({s.name})</span>
        </>
      )}
    </span>
  );
}

const TINTS = {
  violet: "tile-violet",
  amber: "tile-amber",
  teal: "tile-teal",
  pink: "tile-pink",
} as const;

/** Một con số có nhãn và lời giải thích ngắn. */
export function Stat({
  label,
  value,
  hint,
  testId,
  tint = "violet",
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  testId?: string;
  /** Sắc của ô, chỉ để phân biệt số liệu bằng mắt; nhãn chữ vẫn mang đủ nghĩa. */
  tint?: keyof typeof TINTS;
}) {
  return (
    <div className={`tile min-w-0 rounded-xl p-3 ${TINTS[tint]}`}>
      <p className="text-sm text-body">{label}</p>
      <p className="mt-1 text-lg font-semibold text-ink wrap-anywhere" data-testid={testId}>
        {value}
      </p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

// Link chỉ xuất hiện khi profile có explorer; React escape văn bản và URL do allowlist dựng.
export function ExplorerValue({ kind, value }: { kind: "tx" | "address"; value: string }) {
  const profile = requireChainProfile(useAppConfig().chainId);
  const href = explorerLink(profile, kind, value);
  return href ? (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="break-all font-mono underline"
    >
      {value}
    </a>
  ) : (
    <span className="break-all font-mono">{value}</span>
  );
}

/** Giữ tx hash local dạng văn bản; mạng có explorer thêm link an toàn. */
export function TxStatusView({ state }: { state: TxState }) {
  if (state.status === "IDLE") return null;
  const tone = state.status === "ERROR" ? "error" : state.status === "SUCCESS" ? "info" : "warn";
  const hash = "hash" in state ? state.hash : undefined;
  return (
    <div data-testid="tx-status" data-status={state.status}>
      <Notice tone={tone} title={`${M.tx[state.status]} [${state.status}]`}>
        {state.status === "ERROR" && (
          <p data-testid="tx-error">
            {typeof state.message === "function" ? state.message() : state.message}
          </p>
        )}
        {hash && (
          <p className="mt-1 font-mono text-xs break-all">
            Tx hash:{" "}
            <span data-testid="tx-hash">
              <ExplorerValue kind="tx" value={hash} />
            </span>
          </p>
        )}
      </Notice>
    </div>
  );
}

export function Spinner({ label = M.common.loading }: { label?: string }) {
  return <p className="text-sm text-muted">{label}</p>;
}
