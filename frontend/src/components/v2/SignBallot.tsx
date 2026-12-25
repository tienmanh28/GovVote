// Ký phiếu miễn phí để một ví khác nộp hộ. Chỉ hiện khi proposal đang Active: chữ ký gắn với SỐ proposal,
// ký sớm hơn thì chain đổi nhánh (reorg) có thể gán số đó cho một proposal khác.
import { vi } from "../../i18n/vi.ts";
import { M } from "../../i18n/index.ts";
import { useState } from "react";
import { useConfig } from "wagmi";
import { getAccount, readContract, signTypedData } from "wagmi/actions";
import { governorAbi } from "../../abi/governor.ts";
import { useAppConfig, useV2Config, useWallet } from "../../appContext.ts";
import { toUserMessage } from "../../errors.ts";
import { sessionKey } from "../../lib/session.ts";
import { ballotTypedData, encodeBallot, supportLabel, type Support } from "../../lib/v2/ballot.ts";
import { Button, Notice } from "../ui.tsx";

export function SignBallot({ proposalId, disabled }: { proposalId: bigint; disabled: boolean }) {
  const cfg = useAppConfig();
  const { governor } = useV2Config();
  const config = useConfig();
  const wallet = useWallet();
  const [support, setSupport] = useState<Support>(1);
  const [busy, setBusy] = useState(false);
  // Lưu lỗi gốc, dịch lúc vẽ để đổi ngôn ngữ thì câu báo lỗi đổi theo.
  const [error, setError] = useState<{ cause: unknown } | "copy" | null>(null);
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);

  const sign = async () => {
    const voter = wallet.address!;
    setBusy(true);
    setError(null);
    setLink("");
    setCopied(false);
    try {
      const nonce = await readContract(config, {
        chainId: cfg.chainId,
        address: governor,
        abi: governorAbi,
        functionName: "nonces",
        args: [voter],
      });
      if (sessionKey(getAccount(config)) !== sessionKey(wallet))
        throw new Error(vi.ballot.walletChanged);
      const ballot = { chainId: cfg.chainId, governor, proposalId, support, voter };
      const signature = await signTypedData(config, {
        account: voter,
        ...ballotTypedData({ ...ballot, nonce }),
      });
      const { origin, pathname, search } = window.location;
      setLink(`${origin}${pathname}${search}#/ballot/${encodeBallot({ ...ballot, signature })}`);
    } catch (e) {
      setError({ cause: e });
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="mt-4 border-t border-line pt-2">
      <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-link">
        {M.ballot.summary}
      </summary>
      <div className="space-y-3 text-sm">
        <p>{M.ballot.intro}</p>
        <fieldset className="grid gap-2 sm:grid-cols-3">
          <legend className="sr-only">{M.ballot.legend}</legend>
          {([1, 0, 2] as const).map((value) => (
            <label key={value} className="flex min-h-11 items-center gap-2">
              <input
                type="radio"
                name="ballot-support"
                checked={support === value}
                onChange={() => {
                  setSupport(value);
                  // Link cũ mang lựa chọn cũ: bỏ đi để không gửi nhầm.
                  setLink("");
                }}
              />
              {supportLabel(value)}
            </label>
          ))}
        </fieldset>
        <Button variant="secondary" disabled={disabled || busy} onClick={() => void sign()}>
          {busy ? M.ballot.waiting : M.ballot.sign}
        </Button>
        {error && (
          <Notice tone="error">
            {error === "copy" ? M.ballot.copyBlocked : toUserMessage(error.cause)}
          </Notice>
        )}
        {link && (
          <div className="space-y-2" data-testid="signed-ballot">
            <Notice tone="success" title={M.ballot.signedTitle}>
              {M.ballot.signedText}
            </Notice>
            <label htmlFor="ballot-link" className="sr-only">
              {M.ballot.linkLabel}
            </label>
            <textarea
              id="ballot-link"
              readOnly
              rows={3}
              className="field w-full rounded-xl p-3 font-mono text-xs break-all"
              value={link}
              onFocus={(e) => e.currentTarget.select()}
            />
            <Button
              variant="secondary"
              onClick={() =>
                navigator.clipboard.writeText(link).then(
                  () => setCopied(true),
                  () => setError("copy"),
                )
              }
            >
              {copied ? M.ballot.copied : M.ballot.copy}
            </Button>
          </div>
        )}
        <ul className="list-disc space-y-1 pl-5 text-xs text-muted">
          {M.ballot.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      </div>
    </details>
  );
}
