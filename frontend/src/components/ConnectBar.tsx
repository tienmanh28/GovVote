// Nhãn và chính sách mạng lấy từ profile chung để không gắn nhãn local cho testnet.
import { M, getLang } from "../i18n/index.ts";
import { requireChainProfile } from "../../../shared/chains.ts";
// Thanh trạng thái ví: 4 trường hợp được hiển thị rõ ràng.
//   a. Điện thoại/máy tính bảng không có window.ethereum → hướng dẫn mở trang trong trình duyệt của app MetaMask.
//   b. Máy tính không có window.ethereum → hướng dẫn cài MetaMask.
//   c. Ví đang ở chain khác → nút chuyển mạng. wagmi gọi wallet_switchEthereumChain; nếu ví chưa biết
//      chain (lỗi 4902) thì gọi wallet_addEthereumChain với thông tin chain trong config.ts rồi chuyển.
//   d. Chưa kết nối → nút "Kết nối MetaMask"; có từ hai ví công bố qua EIP-6963 → danh sách để chọn;
//      đã kết nối → địa chỉ ví.
import { useConnect, useDisconnect, useSwitchChain } from "wagmi";
import { useAppConfig, useWallet } from "../appContext.ts";
import { toUserMessage } from "../errors.ts";
import { shortAddress } from "../lib/format.ts";
import { classifyWalletEnv, metaMaskDeepLink, walletChoices } from "../lib/walletEnv.ts";
import { Button, Notice } from "./ui.tsx";

export function ConnectBar() {
  const cfg = useAppConfig();
  const profile = requireChainProfile(cfg.chainId);
  const { address, isConnected, chainId, wrongChain } = useWallet();
  const { connectors, connect, isPending: connecting, error: connectError } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain, isPending: switching, error: switchError } = useSwitchChain();

  const choices = walletChoices(connectors);
  // Có ví chỉ công bố qua EIP-6963 mà không đặt window.ethereum.
  const announced = choices.some((connector) => connector.id !== "injected");
  const env = classifyWalletEnv(
    announced ||
      (typeof window !== "undefined" &&
        typeof (window as { ethereum?: unknown }).ethereum !== "undefined"),
    navigator.userAgent,
    navigator.maxTouchPoints ?? 0,
  );

  if (env === "mobile-no-wallet") {
    const link = metaMaskDeepLink(window.location.href, getLang());
    return (
      <div data-testid="wallet-mobile-guide">
        {/* Gọn để đề xuất nằm ngay màn hình đầu; các bước chi tiết chỉ mở khi cần. */}
        <Notice tone="warn" title={M.wallet.mobileTitle}>
          <p>{M.wallet.mobileText}</p>
          <div className="-mb-2 flex flex-wrap gap-x-6">
            <a
              className="inline-flex min-h-11 items-center font-semibold text-link underline"
              href={link}
            >
              {M.wallet.openInApp}
            </a>
            <details className="open:basis-full">
              <summary className="flex min-h-11 cursor-pointer items-center underline">
                {M.wallet.manual}
              </summary>
              <ol className="list-decimal space-y-1 pl-5">
                {M.wallet.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              <p className="my-2 text-xs">{M.wallet.mobileNote}</p>
            </details>
          </div>
        </Notice>
      </div>
    );
  }

  if (env === "desktop-no-wallet") {
    return (
      <div data-testid="wallet-desktop-guide">
        <Notice tone="warn" title={M.wallet.desktopTitle}>
          <p>
            {M.wallet.desktopBefore}{" "}
            <a
              className="font-semibold underline"
              href="https://metamask.io/download/"
              target="_blank"
              rel="noreferrer"
            >
              metamask.io/download
            </a>{" "}
            {M.wallet.desktopAfter}
          </p>
        </Notice>
      </div>
    );
  }

  if (!isConnected) {
    const many = choices.length > 1;
    return (
      <div className="flex flex-wrap items-center gap-3" data-testid="wallet-disconnected">
        {many && <span className="text-sm">{M.wallet.choose}</span>}
        {choices.length === 0 && <Button disabled>{M.wallet.connect}</Button>}
        {choices.map((connector) => (
          <Button
            key={connector.uid}
            disabled={connecting}
            onClick={() => connect({ connector, chainId: cfg.chainId })}
          >
            {connecting
              ? M.wallet.connecting
              : connector.id === "injected"
                ? M.wallet.connect
                : M.wallet.connectWith(connector.name)}
          </Button>
        ))}
        {connectError && <Notice tone="error">{toUserMessage(connectError)}</Notice>}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <span
          className="rounded-full bg-field px-4 py-2 font-mono text-sm text-ink ring-1 ring-line-strong"
          data-testid="wallet-address"
          title={address}
        >
          {address ? shortAddress(address) : ""}
        </span>
        <Button variant="secondary" onClick={() => disconnect()}>
          {M.wallet.disconnect}
        </Button>
      </div>
      {wrongChain && (
        <div data-testid="wrong-chain">
          <Notice tone="error" title={M.wallet.wrongTitle}>
            <p>{M.wallet.wrongText(String(chainId), profile.displayName, cfg.chainId)}</p>
            <Button
              className="mt-2"
              disabled={switching}
              onClick={() => switchChain({ chainId: cfg.chainId })}
            >
              {switching ? M.wallet.switching : M.wallet.switchTo(profile.name, profile.chainId)}
            </Button>
            {switchError && <p className="mt-2">{toUserMessage(switchError)}</p>}
          </Notice>
        </div>
      )}
    </div>
  );
}
