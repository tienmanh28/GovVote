// Đổi hành động của proposal (target, value, calldata) thành lời, và dựng hành động cho hai mẫu chi quỹ.
//
// Người bỏ phiếu đọc đúng thứ sẽ CHẠY, không đọc lời kể trong mô tả. Quy tắc:
//   - Chỉ dịch khi chắc chắn: đúng contract, đúng hàm, và mã hóa ngược lại ra y hệt calldata.
//   - Không đọc được thì nói thẳng là không đọc được và cảnh báo.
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

const RULES =
  "Đổi luật bỏ phiếu cho mọi proposal sau này. Giá trị sai có thể làm quỹ kẹt vĩnh viễn.";
const POWER = "Đổi quyền điều khiển quỹ. Sau khi chạy, quỹ có thể bị rút mà không cần bỏ phiếu.";
const UNKNOWN =
  "Web không đọc được lệnh này. Chỉ bỏ phiếu đồng ý khi bạn tự kiểm được nó làm gì với quỹ.";

function describeGovernor(name: string, args: readonly unknown[]): ActionView | null {
  const n = args[0] as bigint;
  switch (name) {
    case "setVotingDelay":
      return { text: `Đổi thời gian chờ snapshot thành ${n} block`, warning: RULES };
    case "setVotingPeriod":
      return { text: `Đổi thời gian bỏ phiếu thành ${n} block`, warning: RULES };
    case "setProposalThreshold":
      return { text: `Đổi ngưỡng tạo proposal thành ${formatAmount(n, "GOV")}`, warning: RULES };
    case "updateQuorumNumerator":
      return { text: `Đổi quorum thành ${n}% tổng cung`, warning: RULES };
    case "setProposalGuardian":
      return {
        text: "Đổi guardian (ví có quyền hủy proposal)",
        address: String(args[0]),
        warning: "Guardian mới chặn được mọi proposal, kể cả proposal thay chính nó.",
      };
    case "updateTimelock":
      return {
        text: "Đổi Timelock của Governor",
        address: String(args[0]),
        warning: `${POWER} Quỹ và các proposal đang khóa chờ vẫn nằm ở Timelock cũ.`,
      };
    case "relay":
      return {
        text: "Governor gọi hộ một lệnh khác (relay)",
        address: String(args[0]),
        warning: `Lệnh bên trong có thể mở đường chi quỹ mà guardian không hủy được. ${UNKNOWN}`,
      };
  }
  return null;
}
function describeTimelock(name: string, args: readonly unknown[]): ActionView | null {
  switch (name) {
    case "updateDelay":
      return {
        text: `Đổi khóa chờ của Timelock thành ${formatDuration(args[0] as bigint)}`,
        warning: RULES,
      };
    case "grantRole":
      return {
        text: "Cấp vai trò trên Timelock (grantRole)",
        address: String(args[1]),
        warning: POWER,
      };
    case "revokeRole":
      return {
        text: "Thu vai trò trên Timelock (revokeRole)",
        address: String(args[1]),
        warning: "Thu vai trò của Governor làm quỹ kẹt vĩnh viễn.",
      };
  }
  return null;
}
function describeToken(name: string, args: readonly unknown[]): ActionView | null {
  const address = String(args[0]);
  switch (name) {
    case "transfer":
      return { text: `Gửi ${formatAmount(args[1] as bigint, "GOV")} từ quỹ`, address };
    case "approve":
      return {
        text: `Cho phép một địa chỉ tự rút tới ${formatAmount(args[1] as bigint, "GOV")} (approve)`,
        address,
        warning: "Địa chỉ được cho phép rút lúc nào cũng được, không cần thêm lần bỏ phiếu nào.",
      };
    case "delegate":
      return {
        text: "Trao quyền biểu quyết của GOV trong quỹ (delegate)",
        address,
        warning: "Người nhận có thêm quyền biểu quyết bằng toàn bộ GOV trong quỹ.",
      };
  }
  return null;
}

export function describeAction(action: Action, c: Contracts): ActionView {
  const { target, value, data } = action;
  if (data === "0x") {
    const view: ActionView = { text: `Gửi ${formatAmount(value, "ETH")} từ quỹ`, address: target };
    return Object.values(c).some((a) => same(a, target))
      ? { ...view, warning: "Người nhận là một contract của GovVote; ETH có thể bị kẹt." }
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
      text: `Gọi contract ${call ? `bằng hàm ${call.name}` : "bằng dữ liệu không đọc được"}${
        value > 0n ? `, kèm ${formatAmount(value, "ETH")}` : ""
      }`,
      address: target,
      warning: UNKNOWN,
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
  if (!raw) return { error: "Nhập địa chỉ người nhận." };
  if (!isAddress(raw, { strict: false }))
    return { error: "Địa chỉ phải bắt đầu bằng 0x và có đủ 40 ký tự hex phía sau." };
  // Địa chỉ viết lẫn hoa thường có mã kiểm tra (checksum): sai một ký tự là phát hiện được.
  if (!isAddress(raw)) return { error: "Địa chỉ sai mã kiểm tra, có thể đã gõ nhầm một ký tự." };
  const address = getAddress(raw);
  if (address === zeroAddress) return { error: "Không gửi tới địa chỉ 0x0." };
  if (Object.values(c).some((a) => same(a, address)))
    return { error: "Đây là một contract của GovVote; tiền gửi vào có thể bị kẹt." };
  return { address };
}
