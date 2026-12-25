// Xác minh proposal v2 từ dữ liệu gốc trên chain. Không cần ví, không ký, không gửi giao dịch.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { DEFAULT_CHAIN_PROFILE, requireChainProfile } from "../../../../shared/chains.ts";
import { useAppConfig, useV2Config } from "../../appContext.ts";
import { Button, Card, ExplorerValue, Notice, Stat } from "../../components/ui.tsx";
import { ActionList } from "../../components/v2/ActionList.tsx";
import { formatGov } from "../../lib/format.ts";
import { useGovernorVerification } from "../../lib/useVoteVerification.ts";
import { v2StateLabel } from "../../lib/v2/states.ts";
import type { Address, Hex } from "viem";

const KINDS = [
  ["for", "For"],
  ["against", "Against"],
  ["abstain", "Abstain"],
] as const;

export function VerifyProposalV2({ id }: { id: bigint }) {
  const cfg = useAppConfig();
  const v2 = useV2Config();
  const profile = requireChainProfile(cfg.chainId);
  const local = profile === DEFAULT_CHAIN_PROFILE;
  const [confirmations, setConfirmations] = useState(String(profile.confirmations));
  const { result, progress, run } = useGovernorVerification(id, confirmations);
  // Mở trang là chạy ngay một lần; đổi confirmations thì chờ người dùng bấm, không gọi RPC theo từng phím.
  const start = useRef(run);
  start.current = run;
  useEffect(() => void start.current(), [id]);
  const status = result?.status ?? "IDLE";
  const running = status === "RUNNING";
  const { evidence, calculated, context } = result ?? {};
  const q = evidence?.quorum;
  const txs = [
    ["Xếp lịch vào Timelock", evidence?.queuedTx],
    ["Thực thi", evidence?.executedTx],
    ["Hủy", evidence?.canceledTx],
  ] as const;
  return (
    <div className="space-y-4" data-testid="verification-page">
      <a
        href={`#/v2/proposal/${id}`}
        className="inline-flex min-h-11 items-center text-sm text-link underline"
      >
        ← Proposal #{id.toString()}
      </a>
      <h1 className="text-xl font-bold sm:text-2xl">Xác minh proposal #{id.toString()}</h1>
      <div data-testid="verify-verdict" data-status={status}>
        <Notice
          tone={
            status === "VERIFIED"
              ? "success"
              : ["MISMATCH", "RPC_ERROR", "INVALID_INPUT"].includes(status)
                ? "error"
                : "info"
          }
          title={status === "IDLE" ? "Chưa chạy" : running ? "Đang xác minh…" : status}
        >
          {result?.message ?? "Bấm Xác minh để chạy với số confirmations mới."}
          {result?.reason && <p>Mã lý do: {result.reason}</p>}
        </Notice>
      </div>
      <Card>
        <p className="text-sm">
          Trang này tự đếm lại từng phiếu từ event trên blockchain, tính lại quorum và kết quả, rồi
          so với số contract đang lưu. Proposal đã thực thi thì kiểm thêm: tiền đã chi có đúng thứ
          được bỏ phiếu không.
        </p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="verify-confirmations" className="block text-sm">
              Số block xác nhận (confirmations)
            </label>
            <input
              id="verify-confirmations"
              className="field mt-1 min-h-11 w-40 rounded-xl px-3"
              inputMode="numeric"
              value={confirmations}
              onChange={(e) => setConfirmations(e.target.value)}
            />
          </div>
          <Button onClick={() => void run()}>{result ? "Xác minh lại" : "Xác minh"}</Button>
        </div>
        {status !== "IDLE" && (
          <p className="mt-3 text-xs text-muted" data-testid="verify-progress">
            Đã đọc {progress?.requests ?? 0} request, {progress?.logs ?? 0} log
            {progress?.through !== undefined ? `, tới block ${progress.through}` : ""}.
          </p>
        )}
      </Card>
      {!running && calculated && evidence && (
        <Card>
          <h2 className="font-semibold">Đối chiếu</h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-muted">
                <tr>
                  <th className="py-2 pr-3 font-normal">Số liệu</th>
                  <th className="py-2 pr-3 text-right font-normal">Tính lại</th>
                  <th className="py-2 pr-3 text-right font-normal">Contract</th>
                  <th className="py-2 text-right font-normal">
                    <span className="sr-only">Kết quả so sánh</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {KINDS.map(([key, label]) => (
                  <CompareRow
                    key={key}
                    label={label}
                    a={formatGov(calculated[key])}
                    b={formatGov(evidence.stored[key])}
                    same={calculated[key] === evidence.stored[key]}
                    testId={`verify-${key}`}
                  />
                ))}
                {q && (
                  <CompareRow
                    label="Quorum"
                    a={formatGov(calculated.quorum)}
                    b={formatGov(q.contractQuorum)}
                    same={calculated.quorum === q.contractQuorum}
                  />
                )}
              </tbody>
            </table>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <Stat label="Số ví đã bỏ phiếu" value={calculated.voters.toString()} />
            <Stat
              label="Đủ phiếu để thông qua?"
              value={calculated.voteSucceeded ? "Đủ" : "Chưa đủ"}
              hint={`For + Abstain: ${formatGov(calculated.participation)}`}
            />
            <Stat
              label="Trạng thái contract"
              value={v2StateLabel(evidence.contractState)}
              testId="verify-state"
            />
          </div>
        </Card>
      )}
      {!running && evidence && (
        <Card>
          <h2 className="mb-3 font-semibold">
            {calculated?.executedActions === undefined
              ? "Hành động đã khóa trong proposal"
              : `Timelock đã chạy ${calculated.executedActions}/${evidence.actions.length} hành động`}
          </h2>
          <ActionList
            actions={evidence.actions.map((a) => ({
              target: a.target as Address,
              value: a.value,
              data: a.data as Hex,
            }))}
          />
          {txs.map(
            ([label, hash]) =>
              hash && (
                <p key={label} className="mt-3 text-sm">
                  {label}: <ExplorerValue kind="tx" value={hash} />
                </p>
              ),
          )}
        </Card>
      )}
      {!running && result && (
        <Card>
          <h2 className="mb-3 font-semibold">Phạm vi kiểm</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Stat label="Block tham chiếu" value={context?.head.toString() ?? "Chưa chọn"} />
            <Stat label="Nguồn RPC" value={result.input.rpcSource} />
          </div>
          <p className="mt-3 text-xs text-muted">
            Event và storage cùng đến từ một RPC: nếu RPC nói dối nhất quán thì trang này không phát
            hiện được. Weight của từng phiếu chưa đối chiếu với getPastVotes. VERIFIED không phải
            chứng nhận audit.
          </p>
        </Card>
      )}
      <Card>
        <h2 className="font-semibold">Tự kiểm trên máy của bạn</h2>
        <p className="mt-2 text-sm">Chạy trong thư mục scripts/verify của repo:</p>
        <pre
          className="mt-2 text-xs break-all whitespace-pre-wrap"
          data-testid="cli-command"
        >{`${local ? "" : `GOV_CHAIN_ID=${profile.chainId} GOV_RPC_URL=<RPC_URL> `}GOV_GOVERNOR=${v2.governor} GOV_TIMELOCK=${v2.timelock} GOV_TOKEN=${cfg.govToken} GOV_PROPOSAL_ID=${id} npm run verify`}</pre>
      </Card>
    </div>
  );
}

function CompareRow({
  label,
  a,
  b,
  same,
  testId,
}: {
  label: string;
  a: ReactNode;
  b: ReactNode;
  same: boolean;
  testId?: string;
}) {
  return (
    <tr className="border-b border-line last:border-0" data-testid={testId}>
      <th className="py-2 pr-3 font-semibold text-ink">{label}</th>
      <td className="py-2 pr-3 text-right">{a}</td>
      <td className="py-2 pr-3 text-right">{b}</td>
      <td className={`py-2 text-right font-semibold ${same ? "text-success" : "text-danger"}`}>
        {same ? "Khớp" : "Lệch"}
      </td>
    </tr>
  );
}
