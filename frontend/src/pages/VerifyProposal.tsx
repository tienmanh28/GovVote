// Nhãn và chính sách mạng lấy từ profile chung để không gắn nhãn local cho testnet.
import { requireChainProfile, DEFAULT_CHAIN_PROFILE } from "../../../shared/chains.ts";
// Verification không cần ví; không có thao tác ký hoặc gửi giao dịch.
import { useEffect, useRef, useState } from "react";
import { useAppConfig } from "../appContext.ts";
import { Button, Card, Notice, Stat, ExplorerValue } from "../components/ui.tsx";
import { formatGov, stateLabel } from "../lib/format.ts";
import { useVoteVerification } from "../lib/useVoteVerification.ts";
import { rpcSource } from "../../../shared/verification/http.ts";
export function VerifyProposal({ id }: { id: bigint }) {
  const cfg = useAppConfig();
  const profile = requireChainProfile(cfg.chainId);
  const [confirmations, setConfirmations] = useState(String(profile.confirmations));
  const { result, progress, run } = useVoteVerification(id, confirmations);
  // Mở trang là xác minh ngay với số confirmations mặc định: chỉ đọc chain, không cần ví, không tốn gas.
  // Sau khi người dùng đổi confirmations thì chờ họ bấm Verify, để không gửi lệnh đọc theo từng phím gõ.
  const start = useRef(run);
  start.current = run;
  useEffect(() => void start.current(), [id]);
  const status = result?.status ?? "IDLE",
    context = result?.context,
    evidence = result?.evidence,
    calculated = result?.calculated;
  const p = evidence?.proposal,
    q = evidence?.quorum;
  // Chưa chạy hoặc đang chạy thì chưa có gì để đối chiếu: không bày ra các ô trống.
  const finished = !!result && status !== "RUNNING";
  const hasEvidence = finished && (!!evidence || !!calculated);
  const amount = (v: bigint | undefined) => (v === undefined ? "Chưa có dữ liệu" : formatGov(v));
  return (
    <div className="space-y-4" data-testid="verification-page">
      <h1 className="text-xl font-bold">Xác minh proposal #{id.toString()}</h1>
      <a
        href={`#/proposal/${id}`}
        className="inline-flex min-h-11 items-center text-link underline"
      >
        Xem proposal
      </a>
      <Notice>
        <p>
          Trang này đếm lại từng phiếu từ nhật ký trên blockchain (event), rồi so với tổng số phiếu
          contract đang lưu (storage).
        </p>
        <p className="mt-2">
          VERIFIED nghĩa là hai bên khớp nhau tại một block; không đồng nghĩa proposal được thông
          qua, contract đã audit hoặc source đã verify trên Etherscan.{" "}
          {profile === DEFAULT_CHAIN_PROFILE
            ? `Chỉ dùng ${profile.displayName}`
            : `Mạng ${profile.displayName}`}
          ; không cần kết nối ví.
        </p>
      </Notice>
      <Card>
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => void run()}>
            {status === "IDLE" ? "Verify" : status === "RUNNING" ? "Chạy lại" : "Xác minh lại"}
          </Button>
          {result && !["IDLE", "RUNNING", "VERIFIED"].includes(status) && (
            <Button variant="secondary" onClick={() => void run()}>
              Retry — Thử lại
            </Button>
          )}
        </div>
        {status !== "IDLE" && (
          <p className="mt-3 text-sm" data-testid="verify-progress">
            Tiến độ: {progress?.requests ?? 0} requests; {progress?.ranges ?? 0} ranges;{" "}
            {progress?.logs ?? 0} logs (gồm ProposalCreated).{" "}
            {progress?.through !== undefined ? `Đã quét tới block ${progress.through}.` : ""}
          </p>
        )}
        <label htmlFor="verify-confirmations" className="mt-4 block text-sm">
          Số block phía sau H (confirmations)
        </label>
        <input
          id="verify-confirmations"
          className="mt-2 min-h-11 field w-full rounded-xl px-3 sm:w-40"
          inputMode="numeric"
          value={confirmations}
          onChange={(e) => setConfirmations(e.target.value)}
        />
        <p className="mt-2 text-xs">
          H = latest − confirmations; mặc định {String(profile.confirmations)}, tối thiểu 1. Đây là
          chính sách xác nhận, không bảo đảm finality tuyệt đối.
        </p>
      </Card>
      <div data-testid="verify-verdict" data-status={status}>
        <Notice
          tone={
            status === "MISMATCH" || status === "RPC_ERROR" || status === "INVALID_INPUT"
              ? "error"
              : status === "VERIFIED"
                ? "success"
                : "info"
          }
          title={status === "IDLE" ? "Chưa chạy" : status === "RUNNING" ? "Đang xác minh…" : status}
        >
          {result?.message ?? "Bấm Verify để đọc bằng chứng với số confirmations mới."}
          {result?.reason && <p>Mã lý do: {result.reason}</p>}
        </Notice>
      </div>
      {hasEvidence && (
        <>
          <Card>
            <h2 className="font-semibold">Đối chiếu số phiếu (vote evidence)</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Stat label="For từ event" value={amount(calculated?.forVotes)} tint="teal" />
              <Stat label="Against từ event" value={amount(calculated?.againstVotes)} tint="pink" />
              <Stat label="For từ storage tại H" value={amount(p?.forVotes)} tint="teal" />
              <Stat label="Against từ storage tại H" value={amount(p?.againstVotes)} tint="pink" />
              <Stat
                label="Participation (For + Against)"
                value={amount(calculated?.participation)}
              />
              <Stat
                label="Vote logs duy nhất"
                value={calculated?.uniqueLogs.toString() ?? "Chưa đối chiếu"}
              />
            </div>
          </Card>
          <Card>
            <h2 className="font-semibold">Quorum tại snapshot</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Stat
                label="Snapshot block"
                value={p?.snapshotBlock.toString() ?? "Chưa có dữ liệu"}
              />
              <Stat label="Historical total supply" value={amount(q?.pastTotalSupply)} />
              <Stat label="Quorum bps" value={q?.quorumBps.toString() ?? "Chưa có dữ liệu"} />
              <Stat
                label="Quorum tính lại / contract"
                value={`${amount(calculated?.quorum)} / ${amount(q?.contractQuorum)}`}
              />
            </div>
            <p className="mt-3 text-sm">
              {calculated && q
                ? `Đối chiếu quorum: ${calculated.quorum === q.contractQuorum ? "Khớp" : "Không khớp"}. Participation/quorum: ${formatGov(calculated.participation)} / ${formatGov(calculated.quorum)}.`
                : "Chưa đủ dữ liệu để kết luận quorum; snapshot có thể chưa chốt."}
            </p>
          </Card>
          <Card>
            <h2 className="font-semibold">Đối chiếu trạng thái (state)</h2>
            <p className="mt-2">
              Tính lại từ phiếu:{" "}
              {calculated ? stateLabel(calculated.expectedState) : "Chưa tính đủ"}
            </p>
            <p>
              Contract tại H:{" "}
              {evidence?.contractState !== undefined
                ? stateLabel(evidence.contractState)
                : "Chưa đọc"}
            </p>
            <p>
              Đối chiếu:{" "}
              {calculated && evidence?.contractState !== undefined
                ? calculated.expectedState === evidence.contractState
                  ? "Khớp"
                  : "Không khớp"
                : "Chưa đủ dữ liệu"}
            </p>
            <p className="mt-2 text-sm">
              {evidence?.contractState === 0n || evidence?.contractState === 1n
                ? "Kết quả bỏ phiếu chưa cuối cùng tại H."
                : evidence?.contractState !== undefined
                  ? "Proposal đã kết thúc tại H; xem state để biết thông qua hay không."
                  : "Chưa xác định kết quả bỏ phiếu."}
            </p>
          </Card>
        </>
      )}
      {finished && (
        <Card>
          <h2 className="mb-3 font-semibold">Mốc đối chiếu</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Stat label="Chain ID" value={cfg.chainId.toString()} />
            <Stat label="GovVote" value={<ExplorerValue kind="address" value={cfg.govVote} />} />
            <Stat
              label="Nguồn RPC (ẩn credentials/path)"
              value={result?.input.rpcSource ?? rpcSource(cfg.primaryRpcUrl ?? cfg.rpcUrl)}
            />
            <Stat label="Block tham chiếu H" value={context?.head.toString() ?? "Chưa chọn"} />
            <Stat
              label="Latest lúc bắt đầu"
              value={context?.latest.toString() ?? "Chưa có dữ liệu"}
            />
            <Stat
              label="Hoàn tất verification thành công trong phiên"
              value={status === "VERIFIED" ? (context?.checkedAt ?? "Chưa có") : "Chưa có"}
            />
          </div>
          <p className="mt-3 text-sm break-all">Hash H: {context?.hash ?? "Chưa có dữ liệu"}</p>
          <p className="mt-2 text-xs">
            {profile === DEFAULT_CHAIN_PROFILE
              ? "Deployment evidence local"
              : "Deployment evidence public testnet"}
            : kiểm bytecode, token liên kết và ProposalCreated đối chiếu storage. Không phải chứng
            nhận nguồn contract công khai. Weight từng voter chưa đối chiếu getPastVotes.
          </p>
        </Card>
      )}
      <Card>
        <h2 className="font-semibold">Tự kiểm bằng CLI</h2>
        <p className="mt-2 text-sm">
          Từ scripts/verify, chạy với{" "}
          {profile === DEFAULT_CHAIN_PROFILE ? "RPC local" : `RPC của ${profile.displayName}`} và
          địa chỉ deployment đã kiểm tra:
        </p>
        <pre className="mt-2 whitespace-pre-wrap break-all text-xs">{`${profile === DEFAULT_CHAIN_PROFILE ? "" : `GOV_CHAIN_ID=${profile.chainId} GOV_RPC_URL=<RPC_URL> `}GOV_VOTE=${cfg.govVote} GOV_TOKEN=${cfg.govToken} GOV_PROPOSAL_ID=${id} GOV_CONFIRMATIONS=${/^\d+$/.test(confirmations) ? BigInt(confirmations) : profile.confirmations} npm run verify`}</pre>
        <p className="mt-2 text-xs">
          Cả event và storage cùng tin vào một RPC; dữ liệu sai nhất quán có thể không bị phát hiện.
          Ngân sách mặc định: 200 requests, 50.000 logs, 60 giây, ranges tối đa 10.000 block, một
          request tại một thời điểm. Đạt giới hạn sẽ không VERIFIED.
        </p>
      </Card>
    </div>
  );
}
