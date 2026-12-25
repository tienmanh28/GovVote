// Đổi hành động của proposal (target, value, calldata) thành lời, và dựng hành động cho hai mẫu chi quỹ.
//
// Người bỏ phiếu đọc đúng thứ sẽ CHẠY, không đọc lời kể trong mô tả. Quy tắc:
//   - Chỉ dịch khi chắc chắn: đúng contract, đúng hàm, và mã hóa ngược lại ra y hệt calldata.
//   - Không đọc được thì nói thẳng là không đọc được và cảnh báo.
import { M } from "../../i18n/index.ts";
import {
  decodeFunctionData,
  encodeFunctionData,
  getAddress,
  isAddress,
  zeroAddress,
  type Abi,
  type Address,
  type Hex,
} from "viem";
import { governorAbi } from "../../abi/governor.ts";
import { govTokenAbi } from "../../abi/govToken.ts";
import { timelockAbi } from "../../abi/timelock.ts";
import { formatAmount } from "../format.ts";
import { formatDuration } from "./states.ts";

export type Action = { target: Address; value: bigint; data: Hex };
export type Contracts = { governor: Address; timelock: Address; govToken: Address };
export type ActionView = {
  text: string;
  /** Địa chỉ nhận tiền hoặc bị tác động, để hiện đầy đủ. */
  address?: string;
  /** Có thì phải hiện nổi bật trước khi người xem bỏ phiếu. */
  warning?: string;
};

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function decodeExact(abi: Abi, data: Hex): { name: string; args: readonly unknown[] } | null {
  try {
    const { functionName, args = [] } = decodeFunctionData({ abi, data });
    // Byte thừa phía sau vẫn giải mã được nhưng không còn là lệnh đã dịch.
    const again = encodeFunctionData({ abi, functionName, args } as never);
    return same(again, data) ? { name: functionName, args: args as readonly unknown[] } : null;
  } catch {
    return null;
  }
}

function describeGovernor(name: string, args: readonly unknown[]): ActionView | null {
  const n = args[0] as bigint;
  switch (name) {
    case "setVotingDelay":
      return { text: M.actions.votingDelay(String(n)), warning: M.actions.rules };
    case "setVotingPeriod":
      return { text: M.actions.votingPeriod(String(n)), warning: M.actions.rules };
    case "setProposalThreshold":
      return { text: M.actions.threshold(formatAmount(n, "GOV")), warning: M.actions.rules };
    case "updateQuorumNumerator":
      return { text: M.actions.quorum(String(n)), warning: M.actions.rules };
    case "setProposalGuardian":
      return {
        text: M.actions.guardian,
        address: String(args[0]),
        warning: M.actions.guardianWarning,
      };
    case "updateTimelock":
      return {
        text: M.actions.timelock,
        address: String(args[0]),
        warning: `${M.actions.power} ${M.actions.timelockWarning}`,
      };
    case "relay":
      return {
        text: M.actions.relay,
        address: String(args[0]),
        warning: `${M.actions.relayWarning} ${M.actions.unknown}`,
      };
  }
  return null;
}
function describeTimelock(name: string, args: readonly unknown[]): ActionView | null {
  switch (name) {
    case "updateDelay":
      return {
        text: M.actions.delay(formatDuration(args[0] as bigint)),
        warning: M.actions.rules,
      };
    case "grantRole":
      return {
        text: M.actions.grant,
        address: String(args[1]),
        warning: M.actions.power,
      };
    case "revokeRole":
      return {
        text: M.actions.revoke,
        address: String(args[1]),
        warning: M.actions.revokeWarning,
      };
  }
  return null;
}
function describeToken(name: string, args: readonly unknown[]): ActionView | null {
  const address = String(args[0]);
  switch (name) {
    case "transfer":
      return { text: M.actions.transfer(formatAmount(args[1] as bigint, "GOV")), address };
    case "approve":
      return {
        text: M.actions.approve(formatAmount(args[1] as bigint, "GOV")),
        address,
        warning: M.actions.approveWarning,
      };
    case "delegate":
      return {
        text: M.actions.delegate,
        address,
        warning: M.actions.delegateWarning,
      };
  }
  return null;
}

/** Lệnh chuyển tiền ra khỏi quỹ: địa chỉ đi kèm là người nhận. */
export function isTransfer(action: Action, c: Contracts): boolean {
  if (action.data === "0x") return true;
  return (
    same(c.govToken, action.target) &&
    action.value === 0n &&
    decodeExact(govTokenAbi as Abi, action.data)?.name === "transfer"
  );
}

export function describeAction(action: Action, c: Contracts): ActionView {
  const { target, value, data } = action;
  if (data === "0x") {
    const view: ActionView = {
      text: M.actions.transfer(formatAmount(value, "ETH")),
      address: target,
    };
    return Object.values(c).some((a) => same(a, target))
      ? { ...view, warning: M.actions.ethStuck }
      : view;
  }
  const known = (
    [
      [c.govToken, govTokenAbi, describeToken],
      [c.governor, governorAbi, describeGovernor],
      [c.timelock, timelockAbi, describeTimelock],
    ] as const
  ).find(([address]) => same(address, target));
  const call = known && value === 0n ? decodeExact(known[1] as Abi, data) : null;
  const view = known && call ? known[2](call.name, call.args) : null;
  return (
    view ?? {
      text: `${call ? M.actions.call(call.name) : M.actions.callUnreadable}${
        value > 0n ? M.actions.withValue(formatAmount(value, "ETH")) : ""
      }`,
      address: target,
      warning: M.actions.unknown,
    }
  );
}

export type Asset = "GOV" | "ETH";
export function buildTransfer(asset: Asset, to: Address, amount: bigint, c: Contracts): Action {
  return asset === "ETH"
    ? { target: to, value: amount, data: "0x" }
    : {
        target: c.govToken,
        value: 0n,
        data: encodeFunctionData({
          abi: govTokenAbi,
          functionName: "transfer",
          args: [to, amount],
        }),
      };
}

/** Kiểm địa chỉ nhận. Tiền gửi nhầm vào contract của chính hệ thống thì không lấy lại được. */
export function checkRecipient(
  text: string,
  c: Contracts,
): { address: Address } | { error: string } {
  const raw = text.trim();
  if (!raw) return { error: M.createV2.noRecipient };
  if (!isAddress(raw, { strict: false })) return { error: M.createV2.shape };
  // Địa chỉ viết lẫn hoa thường có mã kiểm tra (checksum): sai một ký tự là phát hiện được.
  if (!isAddress(raw)) return { error: M.createV2.checksum };
  const address = getAddress(raw);
  if (address === zeroAddress) return { error: M.createV2.zero };
  if (Object.values(c).some((a) => same(a, address))) return { error: M.createV2.ownContract };
  return { address };
}
