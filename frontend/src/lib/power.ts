// Tách ba khái niệm hay bị nhầm (đặc tả mục 2.1, 5.1): số dư, voting power hiện tại, người được ủy quyền.
import { M } from "../i18n/index.ts";
import { zeroAddress, type Address } from "viem";
import { formatGov, shortAddress } from "./format.ts";

export type Delegation = "none" | "self" | "other";

export type VotingPowerSummary = {
  /** balanceOf: số GOV ví đang giữ. Có GOV chưa chắc có quyền vote. */
  balance: bigint;
  /** getVotes: voting power hiện tại = tổng GOV của mọi ví đã delegate CHO ví này. */
  votes: bigint;
  /** delegates: ví này đang ủy quyền phiếu của mình cho ai (null nếu chưa từng delegate). */
  delegatee: Address | null;
  delegation: Delegation;
  /** Phần voting power đến từ ví khác delegate cho ví này. */
  receivedFromOthers: bigint;
  /** Giải thích theo ngôn ngữ đang chọn, hiển thị trực tiếp trên dashboard. */
  notes: string[];
};

export function summarizeVotingPower(
  account: Address,
  balance: bigint,
  votes: bigint,
  delegatee: Address,
): VotingPowerSummary {
  const delegation: Delegation =
    delegatee.toLowerCase() === zeroAddress
      ? "none"
      : delegatee.toLowerCase() === account.toLowerCase()
        ? "self"
        : "other";
  // Khi tự delegate, số dư của chính ví nằm trong votes; phần còn lại là của người khác giao cho.
  const own = delegation === "self" ? balance : 0n;
  const receivedFromOthers = votes > own ? votes - own : 0n;

  const notes: string[] = [];
  if (delegation === "none") {
    notes.push(M.dashboard.noteNone(formatGov(balance)));
  } else if (delegation === "self") {
    notes.push(M.dashboard.noteSelf(formatGov(balance)));
  } else {
    notes.push(M.dashboard.noteOther(shortAddress(delegatee), formatGov(balance)));
  }
  if (receivedFromOthers > 0n) {
    notes.push(M.dashboard.noteReceived(formatGov(receivedFromOthers)));
  }
  notes.push(M.dashboard.noteSnapshot);
  return {
    balance,
    votes,
    delegatee: delegation === "none" ? null : delegatee,
    delegation,
    receivedFromOthers,
    notes,
  };
}
