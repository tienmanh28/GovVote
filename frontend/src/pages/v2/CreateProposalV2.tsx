// Tạo proposal chi quỹ theo hai mẫu: gửi GOV hoặc gửi ETH. Web tự thêm đuôi #proposer vào mô tả.
// Contract kiểm quyền ở block TRƯỚC block chứa giao dịch, nên trang cũng đọc đúng mốc đó.
import { useState } from "react";
import { useConfig, useReadContract } from "wagmi";
import { simulateContract, writeContract } from "wagmi/actions";
import { decodeEventLog } from "viem";
import { requireChainProfile } from "../../../../shared/chains.ts";
import { governorAbi } from "../../abi/governor.ts";
import { govTokenAbi } from "../../abi/govToken.ts";
import { useAppConfig, useV2Config, useWallet } from "../../appContext.ts";
import { ReadError } from "../../components/ReadError.tsx";
import { Button, Card, Notice, Spinner, Stat, TxStatusView } from "../../components/ui.tsx";
import { ActionList } from "../../components/v2/ActionList.tsx";
import { formatAmount, formatGov } from "../../lib/format.ts";
import { DataFreshness, useFreshness } from "../../lib/freshness.tsx";
import { useHeldSnapshot } from "../../lib/heldSnapshot.ts";
import { isBusy } from "../../lib/txMachine.ts";
import { useCurrentBlock } from "../../lib/useCurrentBlock.ts";
import { useTx } from "../../lib/useTx.ts";
import { governorWriteAbi } from "../../lib/v2/abi.ts";
import { buildTransfer, checkRecipient, type Asset } from "../../lib/v2/actions.ts";
import { parseAmount } from "../../lib/v2/amount.ts";
import {
  MAX_BODY_BYTES,
  MAX_TITLE_BYTES,
  checkDescription,
  composeDescription,
} from "../../lib/v2/description.ts";
import { useGovernorSettings } from "../../lib/v2/useGovernor.ts";

const FIELD = "field mt-1 block w-full rounded-xl px-3 py-2 text-base";

export function CreateProposalV2() {
  const cfg = useAppConfig();
  const v2 = useV2Config();
  const contracts = { ...v2, govToken: cfg.govToken };
  const profile = requireChainProfile(cfg.chainId);
  const wagmiConfig = useConfig();
  const { address, canWrite, isConnected } = useWallet();
  const latest = useCurrentBlock();
  const [asset, setAsset] = useState<Asset>("GOV");
  const [recipient, setRecipient] = useState("");
  const [amountText, setAmount] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [createdId, setCreatedId] = useState<bigint | null>(null);
  const { state: tx, run } = useTx();

  const { reads: settingReads, settings, treasuryEth } = useGovernorSettings(latest);
  const previous = latest !== undefined && latest > 0n ? latest - 1n : undefined;
  const power = useReadContract({
    chainId: cfg.chainId,
    address: cfg.govToken,
    abi: govTokenAbi,
    functionName: "getPastVotes",
    args: [address!, previous ?? 0n],
    blockNumber: latest,
    query: { enabled: !!address && previous !== undefined },
  });
  const reads = [...settingReads, ...(address ? [power] : [])];
  const scope = `${cfg.rpcUrl}:${address ?? ""}`;
  const freshness = useFreshness(reads, scope, latest);
  const view = useHeldSnapshot(
    settings && treasuryEth !== undefined && (!address || power.data !== undefined)
      ? { s: settings, eth: treasuryEth, power: power.data, previous }
      : undefined,
    scope,
  );
  const stamp = <DataFreshness info={freshness} />;
  if (reads.some((q) => q.error))
    return (
      <>
        {stamp}
        <ReadError queries={reads} />
      </>
    );
  if (!view)
    return (
      <>
        {stamp}
        <Spinner />
      </>
    );

  const text = checkDescription(title, body);
  const to = checkRecipient(recipient, contracts);
  const amount = parseAmount(amountText);
  const action =
    "address" in to && amount ? buildTransfer(asset, to.address, amount, contracts) : null;
  const available = asset === "GOV" ? view.s.treasuryGov : view.eth;

  let blockReason: string | null = null;
  if (!isConnected) blockReason = "Kết nối ví để tạo proposal.";
  else if (!canWrite)
    blockReason = `Ví đang ở sai mạng, hãy chuyển sang ${profile.name} (${profile.chainId}).`;
  else if (view.power === undefined) blockReason = "Đang tải voting power…";
  else if (view.power < view.s.threshold)
    blockReason = `Voting power tại block trước (${view.previous}) là ${formatGov(view.power)}, cần tối thiểu ${formatGov(view.s.threshold)}. Nếu vừa delegate hoặc nhận quyền, hãy đợi block mới.`;
  else if ("error" in to) blockReason = to.error;
  else if (amount === null)
    blockReason = "Nhập số tiền, ví dụ 5.000 hoặc 0,01 (dấu phẩy là phần thập phân).";
  else if (amount === 0n) blockReason = "Số tiền phải lớn hơn 0.";
  else if (!text.ok) blockReason = text.titleError ?? text.descriptionError;

  const submit = () =>
    run(
      async (assertCurrent) => {
        setCreatedId(null);
        const { request } = await simulateContract(wagmiConfig, {
          address: v2.governor,
          abi: governorWriteAbi,
          functionName: "propose",
          args: [
            [action!.target],
            [action!.value],
            [action!.data],
            composeDescription(title, body, address!),
          ],
          account: address!,
          chainId: cfg.chainId,
        });
        assertCurrent();
        return writeContract(wagmiConfig, request);
      },
      (receipt) => {
        for (const log of receipt.logs) {
          if (log.address.toLowerCase() !== v2.governor.toLowerCase()) continue;
          const event = decodeEventLog({ abi: governorAbi, data: log.data, topics: log.topics });
          if (event.eventName === "ProposalCreated") setCreatedId(event.args.proposalId);
        }
      },
    );

  const counter = (bytes: number, max: number, testId: string) => (
    <span
      className={`text-xs ${bytes > max ? "font-semibold text-danger" : "text-muted"}`}
      data-testid={testId}
    >
      {bytes}/{max} byte
    </span>
  );

  return (
    <div className="space-y-4">
      {stamp}
      <h1 className="text-xl font-bold sm:text-2xl">Tạo proposal chi quỹ</h1>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="GOV trong quỹ" value={formatGov(view.s.treasuryGov)} />
        <Stat label="ETH trong quỹ" value={formatAmount(view.eth, "ETH")} tint="teal" />
        <Stat label="Ngưỡng tạo proposal" tint="amber" value={formatGov(view.s.threshold)} />
        <Stat
          label="Voting power của ví"
          value={
            view.power !== undefined ? formatGov(view.power) : address ? "…" : "Chưa kết nối ví"
          }
          hint={`Tại block trước (${view.previous ?? "…"}), đúng mốc contract sẽ kiểm.`}
          testId="proposal-eligibility-votes"
        />
      </div>
      <Card>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!blockReason) void submit();
          }}
        >
          <fieldset>
            <legend className="text-sm font-semibold">Chi từ quỹ</legend>
            <div className="mt-2 grid grid-cols-2 gap-3 sm:max-w-md">
              {(["GOV", "ETH"] as const).map((value) => (
                <label
                  key={value}
                  className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-4 text-sm font-semibold ring-1 has-focus-visible:outline-2 ${
                    asset === value
                      ? "bg-brand-deep text-ink ring-brand-light"
                      : "bg-field text-body ring-line-strong"
                  }`}
                >
                  <input
                    type="radio"
                    name="asset"
                    value={value}
                    checked={asset === value}
                    onChange={() => setAsset(value)}
                  />
                  Gửi {value}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
            <div>
              <label htmlFor="recipient" className="text-sm font-semibold">
                Địa chỉ người nhận
              </label>
              <input
                id="recipient"
                className={`${FIELD} min-h-11 font-mono`}
                placeholder="0x…"
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
                autoComplete="off"
                spellCheck={false}
              />
              {recipient && "error" in to && <p className="mt-1 text-sm text-danger">{to.error}</p>}
            </div>
            <div>
              <label htmlFor="amount" className="text-sm font-semibold">
                Số {asset}
              </label>
              <input
                id="amount"
                className={`${FIELD} min-h-11`}
                inputMode="decimal"
                placeholder={asset === "GOV" ? "5.000" : "0,01"}
                value={amountText}
                onChange={(e) => setAmount(e.target.value)}
                autoComplete="off"
              />
              {amountText && amount === null && (
                <p className="mt-1 text-sm text-danger">
                  Số không hợp lệ. Dấu chấm tách hàng nghìn, dấu phẩy là phần thập phân.
                </p>
              )}
            </div>
          </div>
          {amount !== null && amount > available && (
            <Notice tone="warn">
              Quỹ đang có {formatAmount(available, asset)}, ít hơn số bạn đề nghị. Proposal vẫn tạo
              được, nhưng chỉ thực thi được khi quỹ đủ tiền.
            </Notice>
          )}
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <label htmlFor="title" className="text-sm font-semibold">
                Tiêu đề
              </label>
              {counter(text.titleBytes, MAX_TITLE_BYTES, "title-bytes")}
            </div>
            <input
              id="title"
              className={`${FIELD} min-h-11`}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              autoComplete="off"
            />
            {title && text.titleError && (
              <p className="mt-1 text-sm text-danger">{text.titleError}</p>
            )}
          </div>
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <label htmlFor="body" className="text-sm font-semibold">
                Lý do chi
              </label>
              {counter(text.descriptionBytes, MAX_BODY_BYTES, "description-bytes")}
            </div>
            <textarea
              id="body"
              rows={5}
              className={FIELD}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
            {text.descriptionError && (
              <p className="mt-1 text-sm text-danger">{text.descriptionError}</p>
            )}
          </div>
          {action && (
            <div className="tile tile-violet rounded-xl p-4" data-testid="action-preview">
              <p className="mb-2 text-sm text-muted">Nếu proposal thông qua, contract sẽ:</p>
              <ActionList actions={[action]} />
            </div>
          )}
          <Button type="submit" className="w-full sm:w-auto" disabled={!!blockReason || isBusy(tx)}>
            Tạo proposal
          </Button>
          {blockReason && (
            <p className="text-sm text-muted" data-testid="create-blocked-reason">
              {blockReason}
            </p>
          )}
          <p className="text-xs text-muted">
            Số tiền và người nhận bị khóa ngay khi tạo, không sửa được. Địa chỉ ví của bạn được ghi
            vào cuối mô tả để ví khác không chép proposal và gửi trước.
          </p>
        </form>
        <div className="mt-3 space-y-2">
          <TxStatusView state={tx} />
          {tx.status === "SUCCESS" && createdId !== null && (
            <Notice title="Đã tạo proposal">
              <a
                className="font-semibold text-link underline"
                href={`#/v2/proposal/${createdId}`}
                data-testid="created-link"
              >
                Xem proposal #{createdId.toString()}
              </a>
            </Notice>
          )}
        </div>
      </Card>
    </div>
  );
}
