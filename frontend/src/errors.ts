// Đổi lỗi kỹ thuật thành thông báo theo ngôn ngữ đang chọn.
//
// Nguyên tắc:
// 1. Dựa vào TÊN LỖI đã giải mã (errorName) từ revert data theo ABI, KHÔNG so khớp chuỗi thông báo thô.
//    viem giải mã revert data thành ContractFunctionRevertedError { data: { errorName, args } }.
// 2. Người dùng từ chối ký (EIP-1193 code 4001) → câu cố định.
// 3. Lỗi không nhận ra → hiện nguyên thông báo gốc, không bịa nội dung.
import { M } from "./i18n/index.ts";
import { vi } from "./i18n/vi.ts";
import { translate } from "./i18n/shared.ts";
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
  ProposalNotFound: ([id]) => M.errors.proposalNotFound(asText(id)),
  EmptyTitle: () => M.errors.emptyTitle,
  TitleTooLong: ([len]) => M.errors.titleTooLong(asText(len)),
  DescriptionTooLong: ([len]) => M.errors.descriptionTooLong(asText(len)),
  BelowThreshold: ([power, required]) =>
    M.errors.belowThreshold(formatGov(asBigInt(power)), formatGov(asBigInt(required))),
  NotActive: ([id, state]) => M.errors.notActive(asText(id), stateLabel(asBigInt(state))),
  AlreadyVoted: ([id, voter]) => M.errors.alreadyVoted(asText(id), asText(voter)),
  NoVotingPower: ([id, voter]) => M.errors.noVotingPower(asText(id), asText(voter)),
  InvalidConfiguration: () => M.errors.invalidConfiguration,
  SnapshotNotFinalized: ([id, snapshot]) =>
    M.errors.snapshotNotFinalized(asText(id), asText(snapshot)),
};

/**
 * Lỗi của hệ v2: Governor, Timelock và GovToken của OpenZeppelin. Khi thực thi, lỗi của contract bên trong nổi
 * thẳng lên ví, nên bảng này gồm cả lỗi của Timelock và token.
 */
export const V2_ERROR_MESSAGES: Record<string, (args: readonly unknown[]) => string> = {
  GovernorNonexistentProposal: ([id]) => M.errors.proposalNotFound(asText(id)),
  GovernorInsufficientProposerVotes: ([, votes, threshold]) =>
    M.errors.belowThreshold(formatGov(asBigInt(votes)), formatGov(asBigInt(threshold))),
  GovernorRestrictedProposer: () => M.errors.restrictedProposer,
  // Khi tạo proposal, Governor báo "trùng nội dung" bằng chính lỗi này với danh sách trạng thái mong đợi rỗng.
  GovernorUnexpectedProposalState: ([id, current, expected]) =>
    /^0x0+$/.test(asText(expected))
      ? M.errors.duplicateProposal(asText(id))
      : M.errors.unexpectedState(asText(id), v2StateLabel(asBigInt(current))),
  GovernorAlreadyCastVote: ([voter]) => M.errors.alreadyCast(asText(voter)),
  GovernorInvalidSignature: ([voter]) => M.errors.invalidSignature(asText(voter)),
  GovernorInvalidVoteType: () => M.errors.invalidVoteType,
  GovernorUnableToCancel: ([id]) => M.errors.unableToCancel(asText(id)),
  TimelockUnexpectedOperationState: () => M.errors.timelockState,
  ERC20InsufficientBalance: ([, balance, needed]) =>
    M.errors.insufficientBalance(formatGov(asBigInt(balance)), formatGov(asBigInt(needed))),
  FailedCall: () => M.errors.failedCall,
};

/** Bản tiếng Việt (mặc định); toUserMessage trả theo ngôn ngữ đang chọn. */
export const USER_REJECTED_MESSAGE = vi.errors.userRejected;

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

/** Thông báo cho người dùng cho mọi lỗi phát sinh khi đọc hoặc ghi contract. */
export function toUserMessage(err: unknown): string {
  // (a) Từ chối ký: viem gói thành UserRejectedRequestError; provider thô có thể ném object { code: 4001 }.
  if (err instanceof BaseError) {
    if (err.walk((e) => e instanceof UserRejectedRequestError || hasCode4001(e)))
      return M.errors.userRejected;
  } else if (hasCode4001(err)) {
    return M.errors.userRejected;
  }

  // (b) Revert có custom error đã giải mã theo ABI.
  if (err instanceof BaseError) {
    const reverted = err.walk((e) => e instanceof ContractFunctionRevertedError);
    if (reverted instanceof ContractFunctionRevertedError && reverted.data?.errorName) {
      const { errorName, args = [] } = reverted.data;
      const known = translateGovError(errorName, args);
      if (known) return known;
      // Lỗi của contract khác (ví dụ GovToken/OpenZeppelin): hiện đúng tên và tham số, không tự dịch.
      return `Contract revert: ${errorName}(${args.map((a) => String(a)).join(", ")})`;
    }
    // (c) Lỗi viem khác: shortMessage là thông báo gốc ngắn gọn.
    return err.details
      ? `${err.shortMessage || M.read.rpcError} — ${err.details}`
      : err.shortMessage || err.message;
  }

  // (c) Lỗi không nhận ra: thông báo gốc.
  if (err instanceof Error) return translate(err.message);
  return String(err);
}
