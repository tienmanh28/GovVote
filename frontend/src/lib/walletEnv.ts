// Phân loại môi trường ví để hiện hướng dẫn phù hợp (hàm thuần, test được).
// MetaMask trên máy tính tiêm (inject) `window.ethereum` vào mọi trang. Trên điện thoại, trình duyệt thường
// (Safari, Chrome) không có `window.ethereum`: phải mở trang trong trình duyệt tích hợp của app MetaMask.

export type WalletEnv = "ready" | "mobile-no-wallet" | "desktop-no-wallet";

export function isMobileDevice(userAgent: string, maxTouchPoints: number): boolean {
  if (/Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(userAgent)) return true;
  // iPadOS 13+ tự nhận là "Macintosh" nhưng có màn hình cảm ứng nhiều điểm.
  return /Macintosh/i.test(userAgent) && maxTouchPoints > 1;
}

export function classifyWalletEnv(
  hasEthereum: boolean,
  userAgent: string,
  maxTouchPoints: number,
): WalletEnv {
  if (hasEthereum) return "ready";
  return isMobileDevice(userAgent, maxTouchPoints) ? "mobile-no-wallet" : "desktop-no-wallet";
}

/**
 * Deep link mở trang hiện tại trong trình duyệt của app MetaMask: https://link.metamask.io/dapp/<url không có scheme>.
 * Định dạng theo docs.metamask.io (Use deeplinks). Ghi `?lang` tường minh vì trình duyệt trong app có
 * localStorage riêng; giữ route sau dấu `#`.
 */
export function metaMaskDeepLink(href: string, lang: string): string {
  const url = new URL(href);
  url.searchParams.set("lang", lang);
  return `https://link.metamask.io/dapp/${url.host}${url.pathname}${url.search}${url.hash}`;
}

/**
 * Các ví để người dùng chọn. Ví tự công bố qua EIP-6963 có id riêng (rdns); connector "injected" chung
 * (window.ethereum) chỉ dùng khi không ví nào công bố, để không liệt kê một ví hai lần.
 */
export function walletChoices<T extends { id: string }>(connectors: readonly T[]): T[] {
  const announced = connectors.filter((connector) => connector.id !== "injected");
  return announced.length > 0 ? announced : connectors.slice(0, 1);
}
