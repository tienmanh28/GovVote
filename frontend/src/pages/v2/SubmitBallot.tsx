// Nộp hộ một phiếu đã ký. Contract là nơi quyết định chữ ký đúng hay sai: trang gọi thử castVoteBySig trước khi
// cho bấm nút, nên người nộp không mất gas vì một phiếu hỏng.
import { useState } from "react";
import { useConfig, useSimulateContract } from "wagmi";
import { simulateContract, writeContract } from "wagmi/actions";
import { useAppConfig, useV2Config, useWallet } from "../../appContext.ts";
import {
  Button,
  Card,
  ExplorerValue,
  Notice,
  Spinner,
  TxStatusView,
} from "../../components/ui.tsx";
import { ActionList } from "../../components/v2/ActionList.tsx";
import { toUserMessage } from "../../errors.ts";
import { isBusy } from "../../lib/txMachine.ts";
import { useCurrentBlock } from "../../lib/useCurrentBlock.ts";
import { useTx } from "../../lib/useTx.ts";
import { governorWriteAbi } from "../../lib/v2/abi.ts";
import { SUPPORT_LABELS, decodeBallot, type SignedBallot } from "../../lib/v2/ballot.ts";
import { useDescriptions, useProposals } from "../../lib/v2/useGovernor.ts";

export function SubmitBallot({ code }: { code: string }) {
  const cfg = useAppConfig();
  const { governor } = useV2Config();
  const [text, setText] = useState(code);
  const ballot = text.trim() ? decodeBallot(text) : null;
  const problem = !text.trim()
    ? null
    : !ballot
      ? "Mã phiếu bị thiếu hoặc sai. Hãy chép lại cả đường link."
      : ballot.chainId !== cfg.chainId || ballot.governor !== governor
        ? "Phiếu này ký cho một mạng hoặc một contract khác, không nộp ở đây được."
        : null;
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold sm:text-2xl">Nộp phiếu đã ký</h1>
      <Card>
        <label htmlFor="ballot-code" className="text-sm font-semibold">
          Link hoặc mã phiếu
        </label>
        <textarea
          id="ballot-code"
          rows={3}
          className="field mt-1 w-full rounded-xl p-3 font-mono text-xs break-all"
          value={text}
          onChange={(e) => setText(e.target.value)}
          spellCheck={false}
        />
        {problem && (
          <p role="alert" className="mt-1 text-sm text-danger">
            {problem}
          </p>
        )}
        <p className="mt-2 text-xs text-muted">
          Bạn chỉ trả gas. Phiếu tính cho ví đã ký, không tính cho ví của bạn, và bạn không sửa được
          lựa chọn trên phiếu.
        </p>
      </Card>
      {ballot && !problem && <BallotCard key={ballot.signature} ballot={ballot} />}
    </div>
  );
}

function BallotCard({ ballot }: { ballot: SignedBallot }) {
  const cfg = useAppConfig();
  const { governor } = useV2Config();
  const config = useConfig();
  const { address, canWrite, isConnected } = useWallet();
  const latest = useCurrentBlock();
  const { state: tx, run } = useTx();
  // Giữ block lúc mở trang: nội dung proposal không đổi, không cần đọc lại mỗi block.
  const [openedAt] = useState(latest);
  const { rows, reads } = useProposals([ballot.proposalId], openedAt);
  const proposal = rows?.[0];
  const description = useDescriptions(rows, openedAt).get(ballot.proposalId);
  const call = {
    address: governor,
    abi: governorWriteAbi,
    functionName: "castVoteBySig",
    args: [ballot.proposalId, ballot.support, ballot.voter, ballot.signature],
    chainId: cfg.chainId,
  } as const;
  const done = tx.status === "SUCCESS";
  const check = useSimulateContract({
    ...call,
    query: { enabled: !done && !isBusy(tx), retry: 0 },
  });

  const submit = () =>
    run(async (assertCurrent) => {
      const { request } = await simulateContract(config, { ...call, account: address! });
      assertCurrent();
      return writeContract(config, request);
    });

  const failed = reads.find((r) => r.error);
  return (
    <Card>
      <h2 className="font-semibold">Nội dung phiếu</h2>
      <dl className="mt-3 space-y-3 text-sm">
        <div>
          <dt className="text-muted">Proposal</dt>
          <dd>
            <a className="text-link underline" href={`#/v2/proposal/${ballot.proposalId}`}>
              #{ballot.proposalId.toString()} {description?.text?.title}
            </a>
          </dd>
        </div>
        <div>
          <dt className="text-muted">Lựa chọn</dt>
          <dd className="text-lg font-semibold text-ink" data-testid="ballot-support">
            {SUPPORT_LABELS[ballot.support]}
          </dd>
        </div>
        <div>
          <dt className="text-muted">Ví đã ký</dt>
          <dd data-testid="ballot-voter">
            <ExplorerValue kind="address" value={ballot.voter} />
          </dd>
        </div>
      </dl>
      {proposal && (
        <div className="mt-4 border-t border-line pt-4">
          <p className="mb-2 text-sm text-muted">Nếu proposal thông qua, contract sẽ:</p>
          <ActionList actions={proposal.actions} />
        </div>
      )}
      {failed && <Notice tone="error">{toUserMessage(failed.error)}</Notice>}
      <div className="mt-4 space-y-3">
        {!done &&
          !isBusy(tx) &&
          (check.error ? (
            <div data-testid="ballot-invalid">
              <Notice tone="error" title="Phiếu này không nộp được">
                {toUserMessage(check.error)}
              </Notice>
            </div>
          ) : check.data ? (
            <p className="text-sm text-success" data-testid="ballot-valid">
              ✓ Contract chấp nhận chữ ký này.
            </p>
          ) : (
            <Spinner label="Đang kiểm tra chữ ký…" />
          ))}
        {!done && (
          <Button disabled={!canWrite || !check.data || isBusy(tx)} onClick={() => void submit()}>
            Nộp phiếu
          </Button>
        )}
        {!canWrite && (
          <p className="text-sm text-muted">
            {isConnected ? "Chuyển ví sang đúng mạng để nộp." : "Kết nối ví để nộp."}
          </p>
        )}
        <TxStatusView state={tx} />
      </div>
    </Card>
  );
}
