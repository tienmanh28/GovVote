// Ký phiếu miễn phí để một ví khác nộp hộ. Chỉ hiện khi proposal đang Active: chữ ký gắn với SỐ proposal,
// ký sớm hơn thì chain đổi nhánh (reorg) có thể gán số đó cho một proposal khác.
import { useState } from "react";
import { useConfig } from "wagmi";
import { getAccount, readContract, signTypedData } from "wagmi/actions";
import { governorAbi } from "../../abi/governor.ts";
import { useAppConfig, useV2Config, useWallet } from "../../appContext.ts";
import { toUserMessage } from "../../errors.ts";
import { sessionKey } from "../../lib/session.ts";
import {
  SUPPORT_LABELS,
  ballotTypedData,
  encodeBallot,
  type Support,
} from "../../lib/v2/ballot.ts";
import { Button, Notice } from "../ui.tsx";

export function SignBallot({ proposalId, disabled }: { proposalId: bigint; disabled: boolean }) {
  const cfg = useAppConfig();
  const { governor } = useV2Config();
  const config = useConfig();
  const wallet = useWallet();
  const [support, setSupport] = useState<Support>(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);

  const sign = async () => {
    const voter = wallet.address!;
    setBusy(true);
    setError("");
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
        throw new Error("Ví hoặc mạng đã thay đổi. Vui lòng thử lại.");
      const ballot = { chainId: cfg.chainId, governor, proposalId, support, voter };
      const signature = await signTypedData(config, {
        account: voter,
        ...ballotTypedData({ ...ballot, nonce }),
      });
      const { origin, pathname, search } = window.location;
      setLink(`${origin}${pathname}${search}#/ballot/${encodeBallot({ ...ballot, signature })}`);
    } catch (e) {
      setError(toUserMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="mt-4 border-t border-line pt-2">
      <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-link">
        Ký phiếu miễn phí, nhờ ví khác nộp
      </summary>
      <div className="space-y-3 text-sm">
        <p>
          Bạn ký một thông điệp, không gửi giao dịch và không tốn gas. Ví bất kỳ nộp hộ phiếu đó và
          trả gas. Phiếu vẫn tính cho ví của bạn.
        </p>
        <fieldset className="grid gap-2 sm:grid-cols-3">
          <legend className="sr-only">Lựa chọn trên phiếu ký</legend>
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
              {SUPPORT_LABELS[value]}
            </label>
          ))}
        </fieldset>
        <Button variant="secondary" disabled={disabled || busy} onClick={() => void sign()}>
          {busy ? "Đang chờ bạn ký trong ví…" : "Ký phiếu"}
        </Button>
        {error && <Notice tone="error">{error}</Notice>}
        {link && (
          <div className="space-y-2" data-testid="signed-ballot">
            <Notice tone="success" title="Đã ký. Phiếu CHƯA được tính">
              Gửi link này cho người nộp hộ. Phiếu chỉ được tính sau khi họ gửi giao dịch.
            </Notice>
            <label htmlFor="ballot-link" className="sr-only">
              Link phiếu đã ký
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
                  () => setError("Trình duyệt chặn sao chép. Chọn và chép link ở ô trên."),
                )
              }
            >
              {copied ? "Đã chép" : "Chép link"}
            </Button>
          </div>
        )}
        <ul className="list-disc space-y-1 pl-5 text-xs text-muted">
          <li>Người giữ link có thể không nộp. Bạn vẫn tự bỏ phiếu được bằng ba nút ở trên.</li>
          <li>Ký nhiều phiếu cùng lúc thì chỉ phiếu được nộp đầu tiên có hiệu lực.</li>
          <li>Chữ ký không có hạn riêng: nó còn dùng được tới khi hết giờ bỏ phiếu.</li>
          <li>Ví là smart contract không hỗ trợ ERC-1271 thì phải bỏ phiếu trực tiếp.</li>
        </ul>
      </div>
    </details>
  );
}
