import { M } from "../i18n/index.ts";
import { useFreshness, DataFreshness } from "../lib/freshness.tsx";
import { ReadError } from "../components/ReadError.tsx";
// Dashboard của ví: hiển thị RIÊNG ba con số hay bị nhầm lẫn và giải thích bằng tiếng Việt:
//   balanceOf (số dư), getVotes (voting power hiện tại), delegates (người được ủy quyền).
// Kèm nút delegate cho chính mình (GovToken.delegate).
import { useConfig, useReadContract } from "wagmi";
import { simulateContract, writeContract } from "wagmi/actions";
import { zeroAddress } from "viem";
import { govTokenAbi } from "../abi/govToken.ts";
import { useAppConfig, useWallet } from "../appContext.ts";
import { Button, Card, Notice, Spinner, Stat, TxStatusView } from "../components/ui.tsx";
import { formatGov, shortAddress } from "../lib/format.ts";
import { useHeldSnapshot } from "../lib/heldSnapshot.ts";
import { summarizeVotingPower } from "../lib/power.ts";
import { isBusy } from "../lib/txMachine.ts";
import { useCurrentBlock } from "../lib/useCurrentBlock.ts";
import { useTx } from "../lib/useTx.ts";

export function WalletDashboard() {
  const cfg = useAppConfig();
  const wagmiConfig = useConfig();
  const { address, canWrite } = useWallet();
  const latest = useCurrentBlock();
  const token = { address: cfg.govToken, abi: govTokenAbi } as const;
  const q = { enabled: !!address && latest !== undefined };
  const balance = useReadContract({
    chainId: cfg.chainId,
    ...token,
    functionName: "balanceOf",
    args: [address!],
    blockNumber: latest,
    query: q,
  });
  const votes = useReadContract({
    chainId: cfg.chainId,
    ...token,
    functionName: "getVotes",
    args: [address!],
    blockNumber: latest,
    query: q,
  });
  const delegatee = useReadContract({
    chainId: cfg.chainId,
    ...token,
    functionName: "delegates",
    args: [address!],
    blockNumber: latest,
    query: q,
  });
  const { state: tx, run } = useTx();

  const reads = [balance, votes, delegatee];
  const freshness = useFreshness(reads, `${cfg.rpcUrl}:${address ?? ""}`, latest);
  // Ba con số luôn thuộc cùng một block; giữ bản cũ tới khi block mới đọc xong cả ba.
  const view = useHeldSnapshot(
    latest !== undefined &&
      balance.data !== undefined &&
      votes.data !== undefined &&
      delegatee.data !== undefined
      ? { block: latest, balance: balance.data, votes: votes.data, delegatee: delegatee.data }
      : undefined,
    `${cfg.rpcUrl}:${address ?? ""}`,
  );
  const stamp = <DataFreshness info={freshness} />;
  if (reads.some((q) => q.error))
    return (
      <>
        {stamp}
        <ReadError queries={reads} />
      </>
    );

  if (!address) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-bold sm:text-2xl">{M.app.navWallet}</h1>
        <Notice>{M.dashboard.connect}</Notice>
      </div>
    );
  }
  if (!view)
    return (
      <>
        {stamp}
        <Spinner />
      </>
    );

  const sum = summarizeVotingPower(address, view.balance, view.votes, view.delegatee);
  const delegateSelf = () =>
    run(async (assertCurrent) => {
      const { request } = await simulateContract(wagmiConfig, {
        ...token,
        functionName: "delegate",
        args: [address],
        account: address,
        chainId: cfg.chainId,
      });
      assertCurrent();
      return writeContract(wagmiConfig, request);
    });

  return (
    <div className="space-y-4">
      {stamp}
      <h1 className="text-xl font-bold sm:text-2xl">{M.app.navWallet}</h1>
      <p className="text-sm text-muted break-all">
        <span className="font-mono">{address}</span> · {M.dashboard.dataAt(view.block.toString())}
      </p>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <Stat
          label={M.dashboard.balance}
          value={formatGov(sum.balance)}
          hint={M.dashboard.balanceHint}
          testId="balance"
          tint="amber"
        />
        <Stat
          label={M.dashboard.votes}
          value={formatGov(sum.votes)}
          hint={M.dashboard.votesHint}
          testId="votes"
        />
        <Stat
          label={M.dashboard.delegatee}
          value={
            sum.delegation === "none" ? (
              M.dashboard.noDelegate
            ) : sum.delegation === "self" ? (
              M.dashboard.selfDelegate
            ) : (
              <span className="font-mono" title={view.delegatee}>
                {shortAddress(view.delegatee)}
              </span>
            )
          }
          hint={view.delegatee === zeroAddress ? M.dashboard.zeroHint : M.dashboard.delegateeHint}
          testId="delegatee"
          tint="teal"
        />
      </div>
      <Card>
        <h2 className="font-semibold">{M.dashboard.explain}</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-body">
          {sum.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </Card>
      <Card>
        <h2 className="font-semibold">{M.dashboard.delegateSelf}</h2>
        <p className="mt-1 text-sm text-muted">{M.dashboard.delegateText}</p>
        <Button
          className="mt-3 w-full sm:w-auto"
          disabled={!canWrite || isBusy(tx)}
          onClick={() => void delegateSelf()}
        >
          {M.dashboard.delegateSelf}
        </Button>
        <div className="mt-3">
          <TxStatusView state={tx} />
        </div>
      </Card>
    </div>
  );
}
