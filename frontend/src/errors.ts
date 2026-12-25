// Đổi lỗi kỹ thuật thành thông báo tiếng Việt.
//
// Nguyên tắc:
// 1. Dựa vào TÊN LỖI đã giải mã (errorName) từ revert data theo ABI, KHÔNG so khớp chuỗi thông báo thô.
//    viem giải mã revert data thành ContractFunctionRevertedError { data: { errorName, args } }.
// 2. Người dùng từ chối ký (EIP-1193 code 4001) → câu cố định.
// 3. Lỗi không nhận ra → hiện nguyên thông báo gốc, không bịa nội dung.
import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError } from "viem";
import { formatGov, stateLabel } from "./lib/format.ts";
import { v2StateLabel } from "./lib/v2/states.ts";

/** Đủ 10 custom error của GovVote (đặc tả mục 3.3). Test đối chiếu danh sách này với ABI build ra. */
export const GOV_VOTE_ERROR_NAMES = [
  "ProposalNotFound",
  "EmptyTitle",
  "TitleTooLong",
  "DescriptionTooLong",
  "BelowThreshold",
  "NotActive",
  "AlreadyVoted",
  "NoVotingPower",
  "InvalidConfiguration",
  "SnapshotNotFinalized",
] as const;

export type GovVoteErrorName = (typeof GOV_VOTE_ERROR_NAMES)[number];

const asBigInt = (v: unknown): bigint => (typeof v === "bigint" ? v : BigInt(String(v ?? 0)));
const asText = (v: unknown): string => String(v ?? "");

/** Bản dịch theo tên lỗi; tham số lấy đúng thứ tự khai báo trong GovVote.sol. */
export const GOV_VOTE_ERROR_MESSAGES: Record<
  GovVoteErrorName,
  (args: readonly unknown[]) => string
> = {
  ProposalNotFound: ([id]) => `Không tìm thấy proposal #${asText(id)}.`,
  EmptyTitle: () => "Tiêu đề không được để trống.",
  TitleTooLong: ([len]) => `Tiêu đề dài ${asText(len)} byte, vượt giới hạn 100 byte UTF-8.`,
  DescriptionTooLong: ([len]) => `Mô tả dài ${asText(len)} byte, vượt giới hạn 1.000 byte UTF-8.`,
  BelowThreshold: ([power, required]) =>
    `Voting power của bạn ở block trước là ${formatGov(asBigInt(power))}, chưa đạt ngưỡng tạo proposal ${formatGov(asBigInt(required))}.`,
  NotActive: ([id, state]) =>
    `Proposal #${asText(id)} không ở trạng thái Active (hiện là ${stateLabel(asBigInt(state))}), nên không nhận phiếu.`,
  AlreadyVoted: ([id, voter]) =>
    `Ví ${asText(voter)} đã bỏ phiếu cho proposal #${asText(id)}. Mỗi ví chỉ được bỏ phiếu một lần.`,
  NoVotingPower: ([id, voter]) =>
    `Ví ${asText(voter)} không có voting power tại block snapshot của proposal #${asText(id)}. Cần có GOV và delegate trước block snapshot.`,
  InvalidConfiguration: () => "Cấu hình GovVote không hợp lệ (lỗi khi deploy contract).",
  SnapshotNotFinalized: ([id, snapshot]) =>
    `Proposal #${asText(id)} chưa qua block snapshot ${asText(snapshot)}, nên chưa đọc được dữ liệu này.`,
};

/**
 * Lỗi của hệ v2: Governor, Timelock và GovToken của OpenZeppelin. Khi thực thi, lỗi của contract bên trong nổi
 * thẳng lên ví, nên bảng này gồm cả lỗi của Timelock và token.
 */
export const V2_ERROR_MESSAGES: Record<string, (args: readonly unknown[]) => string> = {
  GovernorNonexistentProposal: ([id]) => `Không tìm thấy proposal #${asText(id)}.`,
  GovernorInsufficientProposerVotes: ([, votes, threshold]) =>
    `Voting power của bạn ở block trước là ${formatGov(asBigInt(votes))}, chưa đạt ngưỡng tạo proposal ${formatGov(asBigInt(threshold))}.`,
  GovernorRestrictedProposer: () =>
    "Mô tả có đuôi #proposer của một ví khác, nên ví này không gửi được proposal đó.",
  // Khi tạo proposal, Governor báo "trùng nội dung" bằng chính lỗi này với danh sách trạng thái mong đợi rỗng.
  GovernorUnexpectedProposalState: ([id, current, expected]) =>
    /^0x0+$/.test(asText(expected))
      ? `Proposal #${asText(id)} đã có cùng người tạo, số tiền, người nhận và mô tả. Đổi tiêu đề hoặc lý do chi rồi gửi lại.`
      : `Proposal #${asText(id)} đang ở trạng thái ${v2StateLabel(asBigInt(current))}, không làm được việc này.`,
  GovernorAlreadyCastVote: ([voter]) =>
    `Ví ${asText(voter)} đã bỏ phiếu cho proposal này. Mỗi ví chỉ được bỏ phiếu một lần.`,
  GovernorInvalidSignature: ([voter]) =>
    `Chữ ký không hợp lệ với ví ${asText(voter)}. Phiếu có thể đã được nộp, đã bị sửa, hoặc ví đã ký một phiếu khác được nộp trước.`,
  GovernorInvalidVoteType: () => "Lựa chọn bỏ phiếu không hợp lệ.",
  GovernorUnableToCancel: ([id]) =>
    `Ví này không có quyền hủy proposal #${asText(id)}. Guardian hủy được trước khi thực thi; người tạo chỉ hủy được khi còn chờ snapshot.`,
  TimelockUnexpectedOperationState: () =>
    "Timelock chưa cho chạy: khóa chờ chưa hết, hoặc lệnh đã chạy hay đã bị hủy.",
  ERC20InsufficientBalance: ([, balance, needed]) =>
    `Quỹ không đủ GOV: đang có ${formatGov(asBigInt(balance))}, cần ${formatGov(asBigInt(needed))}. Nạp thêm vào quỹ rồi thực thi lại.`,
  FailedCall: () =>
    "Một hành động trong proposal chạy thất bại, thường do quỹ không đủ ETH hoặc người nhận từ chối. Không hành động nào được thực hiện.",
};

export const USER_REJECTED_MESSAGE = "Bạn đã từ chối giao dịch trong ví";

function isGovVoteErrorName(name: string): name is GovVoteErrorName {
  return (GOV_VOTE_ERROR_NAMES as readonly string[]).includes(name);
}

/** Bản dịch cho một lỗi đã giải mã của v1 hoặc v2; undefined nếu chưa có trong bảng. */
export function translateGovError(
  errorName: string,
  args: readonly unknown[] = [],
): string | undefined {
  if (isGovVoteErrorName(errorName)) return GOV_VOTE_ERROR_MESSAGES[errorName](args);
  return Object.hasOwn(V2_ERROR_MESSAGES, errorName)
    ? V2_ERROR_MESSAGES[errorName]!(args)
    : undefined;
}

function hasCode4001(e: unknown): boolean {
  return (
    typeof e === "object" && e !== null && "code" in e && (e as { code: unknown }).code === 4001
  );
}

/** Thông báo tiếng Việt cho mọi lỗi phát sinh khi đọc hoặc ghi contract. */
export function toUserMessage(err: unknown): string {
  // (a) Từ chối ký: viem gói thành UserRejectedRequestError; provider thô có thể ném object { code: 4001 }.
  if (err instanceof BaseError) {
    if (err.walk((e) => e instanceof UserRejectedRequestError || hasCode4001(e)))
      return USER_REJECTED_MESSAGE;
  } else if (hasCode4001(err)) {
    return USER_REJECTED_MESSAGE;
  }

  // (b) Revert có custom error đã giải mã theo ABI.
  if (err instanceof BaseError) {
    const reverted = err.walk((e) => e instanceof ContractFunctionRevertedError);
    if (reverted instanceof ContractFunctionRevertedError && reverted.data?.errorName) {
      const { errorName, args = [] } = reverted.data;
      const vi = translateGovError(errorName, args);
      if (vi) return vi;
      // Lỗi của contract khác (ví dụ GovToken/OpenZeppelin): hiện đúng tên và tham số, không tự dịch.
      return `Contract revert: ${errorName}(${args.map((a) => String(a)).join(", ")})`;
    }
    // (c) Lỗi viem khác: shortMessage là thông báo gốc ngắn gọn.
    return err.details
      ? `${err.shortMessage || "Lỗi RPC"} — ${err.details}`
      : err.shortMessage || err.message;
  }

  // (c) Lỗi không nhận ra: thông báo gốc.
  if (err instanceof Error) return err.message;
  return String(err);
}
