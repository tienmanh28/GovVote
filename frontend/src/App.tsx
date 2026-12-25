// Nhãn và chính sách mạng lấy từ profile chung để không gắn nhãn local cho testnet.
import { M } from "./i18n/index.ts";
import { LanguageSwitch } from "./i18n/LanguageSwitch.tsx";
import { requireChainProfile } from "../../shared/chains.ts";
// Khung ứng dụng: header (điều hướng, block hiện tại, ví) và routing theo hash (#/...).
// Routing theo hash để chạy được trên mọi static hosting mà không cần cấu hình server, và không thêm thư viện router.
import { useEffect, useState } from "react";
import { ConfigGuard } from "./components/ConfigGuard.tsx";
import { ConnectBar } from "./components/ConnectBar.tsx";
import { version } from "../package.json";
import { useWallet, useAppConfig } from "./appContext.ts";
import { sessionKey } from "./lib/session.ts";
import { BlockGuard } from "./components/BlockGuard.tsx";
import { Notice } from "./components/ui.tsx";
import { parseRoute, type Route } from "./lib/route.ts";
import { useCurrentBlock } from "./lib/useCurrentBlock.ts";
import { CreateProposal } from "./pages/CreateProposal.tsx";
import { ProposalDetail } from "./pages/ProposalDetail.tsx";
import { ProposalList } from "./pages/ProposalList.tsx";
import { VerifyProposal } from "./pages/VerifyProposal.tsx";
import { WalletDashboard } from "./pages/WalletDashboard.tsx";
import { V2Guard } from "./components/v2/V2Guard.tsx";
import { CreateProposalV2 } from "./pages/v2/CreateProposalV2.tsx";
import { ProposalDetailV2 } from "./pages/v2/ProposalDetailV2.tsx";
import { ProposalListV2 } from "./pages/v2/ProposalListV2.tsx";
import { SubmitBallot } from "./pages/v2/SubmitBallot.tsx";
import { Treasury } from "./pages/v2/Treasury.tsx";
import { VerifyProposalV2 } from "./pages/v2/VerifyProposalV2.tsx";

function useRoute(): Route {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const on = () => {
      setHash(window.location.hash);
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return parseRoute(hash);
}

function NavLink({ href, active, children }: { href: string; active: boolean; children: string }) {
  return (
    <a
      href={href}
      aria-current={active ? "page" : undefined}
      className={`inline-flex min-h-11 items-center rounded-xl px-2 text-sm font-semibold sm:px-4 ${active ? "fill-nav text-ink" : "text-body hover:bg-field"}`}
    >
      {children}
    </a>
  );
}

function BlockInfo() {
  const block = useCurrentBlock();
  return (
    <p className="text-xs text-muted" data-testid="current-block">
      {M.app.currentBlockLabel} <span className="font-semibold">{block?.toString() ?? "…"}</span>{" "}
      {M.app.currentBlockNote}
    </p>
  );
}

/** Trang của v2; trả null khi route thuộc v1 hoặc dùng chung cho cả hai. */
function v2Page(route: Route) {
  switch (route.name) {
    case "list":
      return <ProposalListV2 />;
    case "create":
      return <CreateProposalV2 />;
    case "treasury":
      return <Treasury />;
    case "ballot":
      return <SubmitBallot key={route.code} code={route.code} />;
    case "v2detail":
      return <ProposalDetailV2 key={route.id.toString()} id={route.id} />;
    default:
      return null;
  }
}

export function App() {
  const cfg = useAppConfig();
  const profile = requireChainProfile(cfg.chainId);
  const wallet = useWallet();
  const route = useRoute();
  // Có Governor và Timelock trong cấu hình thì v2 là bản chính; v1 lùi về trang lưu trữ #/v1.
  const newer = cfg.v2 ? v2Page(route) : null;
  const archived = !!cfg.v2 && ["v1", "detail", "verify"].includes(route.name);
  const page = newer ? (
    <V2Guard>{newer}</V2Guard>
  ) : route.name === "v2verify" && cfg.v2 ? (
    <VerifyProposalV2 key={route.id.toString()} id={route.id} />
  ) : route.name === "verify" ? (
    <VerifyProposal key={route.id.toString()} id={route.id} />
  ) : route.name === "list" || route.name === "v1" ? (
    <ProposalList />
  ) : route.name === "detail" ? (
    <ProposalDetail key={route.id.toString()} id={route.id} />
  ) : route.name === "create" ? (
    <CreateProposal />
  ) : route.name === "wallet" ? (
    <WalletDashboard />
  ) : (
    <Notice tone="error">{M.app.notFound}</Notice>
  );

  return (
    <div className="min-h-screen">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-5xl flex-col gap-3 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <a href="#/" className="text-lg font-bold text-ink">
                GovVote
              </a>
              <LanguageSwitch />
            </div>
            <BlockInfo />
          </div>
          <nav className="flex flex-wrap gap-1" aria-label={M.app.mainNav}>
            <NavLink href="#/" active={["list", "detail", "v2detail"].includes(route.name)}>
              {M.app.navProposals}
            </NavLink>
            <NavLink href="#/create" active={route.name === "create"}>
              {M.app.navCreate}
            </NavLink>
            {cfg.v2 && (
              <NavLink href="#/treasury" active={route.name === "treasury"}>
                {M.app.navTreasury}
              </NavLink>
            )}
            <NavLink href="#/wallet" active={route.name === "wallet"}>
              {M.app.navWallet}
            </NavLink>
          </nav>
          <ConnectBar />
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-6">
        {archived && (
          <div className="mb-4" data-testid="v1-archive">
            <Notice title={M.app.archiveTitle}>
              {M.app.archiveText}{" "}
              <a className="font-semibold text-link underline" href="#/">
                {M.app.archiveBack}
              </a>
            </Notice>
          </div>
        )}
        {route.name === "verify" || route.name === "v2verify" ? (
          page
        ) : (
          <ConfigGuard>
            <BlockGuard>
              <div key={sessionKey(wallet)}>{page}</div>
            </BlockGuard>
          </ConfigGuard>
        )}
      </main>
      <footer className="mx-auto max-w-5xl px-4 pb-8 text-xs text-muted">
        GovVote v{version} · {profile.displayName} (chainId {profile.chainId}) · DAO Voting DApp,{" "}
        {cfg.v2 ? M.app.footerV2 : M.app.footerV1}
      </footer>
    </div>
  );
}
