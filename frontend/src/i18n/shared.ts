// Lõi xác minh trong shared/ dùng chung với CLI nên thông báo của nó giữ nguyên tiếng Việt. Web dịch lúc hiển thị.
// Test i18n quét mọi chuỗi tiếng Việt trong shared/ để bảng này không bị thiếu khi lõi đổi.
import { getLang } from "./index.ts";
import { en } from "./en.ts";
import { vi } from "./vi.ts";

const EXACT = new Map<string, string>([
  // Chuỗi web ném ra hoặc lưu trong state rồi mới hiển thị.
  [vi.detailV2.descriptionMismatch, en.detailV2.descriptionMismatch],
  [vi.detailV2.descriptionMissing, en.detailV2.descriptionMissing],
  [vi.ballot.walletChanged, en.ballot.walletChanged],
  [
    "Ví hoặc mạng đã thay đổi. Vui lòng kiểm tra dữ liệu và thử lại.",
    "The wallet or network changed. Check the data and try again.",
  ],
  ["Đang đọc bằng chứng on-chain…", "Reading on-chain evidence…"],
  ["Đã hết ngân sách khi chuyển nguồn RPC.", "Budget exhausted while switching RPC source."],
  ["Đã hủy kiểm chứng.", "Verification canceled."],
  ["RPC cấu hình", "Configured RPC"],
  // shared/verification
  ["Chưa đủ bằng chứng.", "Not enough evidence."],
  ["Đầu vào verification không hợp lệ.", "Invalid verification input."],
  ["RPC trả sai chain ID.", "The RPC returned the wrong chain ID."],
  ["Block tham chiếu không ổn định.", "The reference block is not stable."],
  ["Chưa đủ block xác nhận.", "Not enough confirmation blocks."],
  [
    "Thiếu proposal, ProposalCreated hoặc dữ liệu phiếu.",
    "Missing proposal, ProposalCreated or vote data.",
  ],
  ["Token hoặc cấu hình voting không khớp.", "Token or voting configuration does not match."],
  ["Storage proposal không hợp lệ.", "Invalid proposal storage."],
  [
    "Metadata hoặc mốc block proposal không khớp cấu hình.",
    "Proposal metadata or block markers do not match the configuration.",
  ],
  [
    "Proposal chưa nằm trong vùng block đã xác nhận.",
    "The proposal is not yet in the confirmed block range.",
  ],
  ["ProposalCreated thiếu metadata hợp lệ.", "ProposalCreated lacks valid metadata."],
  [
    "ProposalCreated không khớp proposal trong storage.",
    "ProposalCreated does not match the proposal in storage.",
  ],
  ["Khoảng logs chưa được đọc đầy đủ.", "A log range was not read completely."],
  ["Chưa đọc hết logs tới block tham chiếu.", "Logs were not read up to the reference block."],
  ["VoteCast không hợp lệ hoặc thiếu vị trí.", "VoteCast is invalid or lacks a position."],
  [
    "VoteCast sai contract/proposal hoặc ngoài thời gian nhận phiếu.",
    "VoteCast has the wrong contract/proposal or falls outside the voting period.",
  ],
  ["Cùng định danh log nhưng nội dung khác nhau.", "Same log identifier with different contents."],
  [
    "Metadata log/transaction mâu thuẫn trong cùng block.",
    "Conflicting log/transaction metadata within one block.",
  ],
  ["Một voter có nhiều VoteCast khác nhau.", "One voter has several different VoteCast events."],
  [
    "Snapshot chưa chốt; chưa thể kiểm quorum đầy đủ.",
    "The snapshot is not final; quorum cannot be fully checked yet.",
  ],
  [
    "Thiếu dữ liệu quorum lịch sử hoặc state hợp lệ.",
    "Missing historical quorum data or a valid state.",
  ],
  [
    "Tally từ event không khớp storage hoặc vượt tổng cung snapshot.",
    "The event tally does not match storage or exceeds the snapshot supply.",
  ],
  ["Quorum tính lại không khớp contract.", "The recomputed quorum does not match the contract."],
  ["State tính lại không khớp contract.", "The recomputed state does not match the contract."],
  [
    "VERIFIED — ON-CHAIN CONSISTENCY tại block tham chiếu; không phải chứng nhận audit.",
    "VERIFIED — ON-CHAIN CONSISTENCY at the reference block; not an audit certificate.",
  ],
  ["Contract trả dữ liệu sai cấu trúc.", "The contract returned malformed data."],
  ["Danh sách hành động không hợp lệ.", "Invalid action list."],
  [
    "Event bỏ phiếu thiếu voter, support hoặc weight.",
    "A vote event lacks voter, support or weight.",
  ],
  ["Có phiếu nằm ngoài thời gian nhận phiếu.", "A vote falls outside the voting period."],
  ["Một ví có nhiều event bỏ phiếu khác nhau.", "One wallet has several different vote events."],
  [
    "ID, địa chỉ, confirmations hoặc ngân sách không hợp lệ.",
    "Invalid ID, address, confirmations or budget.",
  ],
  [
    "RPC trả log ngoài contract hoặc ngoài khoảng block đã hỏi.",
    "The RPC returned a log outside the contract or the requested block range.",
  ],
  [
    "Log thuộc một nhánh khác của block tham chiếu.",
    "A log belongs to a different branch of the reference block.",
  ],
  ["Chưa đủ block xác nhận để chọn H.", "Not enough confirmation blocks to choose H."],
  [
    "Proposal chưa đủ block xác nhận tại H.",
    "The proposal does not have enough confirmations at H.",
  ],
  ["Không tồn tại proposal ID này.", "This proposal ID does not exist."],
  ["Không tìm thấy event ProposalCreated.", "The ProposalCreated event was not found."],
  [
    "Có nhiều ProposalCreated cho cùng ID.",
    "Several ProposalCreated events exist for the same ID.",
  ],
  [
    "ProposalCreated thiếu người tạo hoặc mô tả.",
    "ProposalCreated lacks a proposer or description.",
  ],
  ["Hash block ProposalCreated không khớp.", "The ProposalCreated block hash does not match."],
  [
    "Snapshot chưa chốt; chưa thể kiểm phiếu và quorum.",
    "The snapshot is not final; votes and quorum cannot be checked yet.",
  ],
  ["Mẫu số quorum bằng 0.", "The quorum denominator is 0."],
  [
    "Phiếu cộng từ event không khớp storage hoặc vượt tổng cung tại snapshot.",
    "Votes summed from events do not match storage or exceed the snapshot supply.",
  ],
  ["Trạng thái tính lại không khớp contract.", "The recomputed state does not match the contract."],
  [
    "Contract báo Canceled nhưng không có ProposalCanceled; lệnh có thể đã bị hủy ngoài Governor.",
    "The contract reports Canceled but there is no ProposalCanceled; the operation may have been canceled outside the Governor.",
  ],
  [
    "Contract báo Executed nhưng không có ProposalExecuted; lệnh có thể đã chạy ngoài Governor.",
    "The contract reports Executed but there is no ProposalExecuted; the operation may have run outside the Governor.",
  ],
  [
    "Hành động Timelock đã chạy không khớp hành động được bỏ phiếu.",
    "The actions run by the Timelock do not match the actions voted on.",
  ],
  [
    "Event, storage và kết quả khớp nhau tại block tham chiếu; không phải chứng nhận audit.",
    "Events, storage and outcome agree at the reference block; not an audit certificate.",
  ],
  [
    "Dữ liệu không hợp lệ; chưa thể hoàn tất kiểm chứng.",
    "Invalid data; verification could not be completed.",
  ],
  ["Giới hạn byte HTTP không hợp lệ.", "Invalid HTTP byte limit."],
  ["Chỉ cho phép RPC read-only.", "Only read-only RPC calls are allowed."],
  ["RPC không trả JSON-RPC response hợp lệ.", "The RPC did not return a valid JSON-RPC response."],
  [
    "JSON-RPC response sai request ID hoặc version.",
    "The JSON-RPC response has the wrong request ID or version.",
  ],
  ["RPC response không có body", "The RPC response has no body"],
  ["RPC thiếu trường result.", "The RPC response lacks the result field."],
  ["ID, confirmations hoặc ngân sách không hợp lệ.", "Invalid ID, confirmations or budget."],
  ["GovVote không có bytecode tại H.", "GovVote has no bytecode at H."],
  ["Địa chỉ token không khớp cấu hình.", "The token address does not match the configuration."],
  ["GovToken không có bytecode tại H.", "GovToken has no bytecode at H."],
  ["Storage proposal thiếu metadata.", "Proposal storage lacks metadata."],
  ["Proposal chưa được xác nhận tại H.", "The proposal is not confirmed at H."],
  ["ProposalCreated thiếu metadata.", "ProposalCreated lacks metadata."],
  [
    "ProposalCreated trùng khóa nhưng nội dung khác.",
    "ProposalCreated has a duplicate key with different contents.",
  ],
  ["Không tìm thấy ProposalCreated bắt buộc.", "The required ProposalCreated was not found."],
  [
    "Có nhiều ProposalCreated khác nhau cho cùng ID.",
    "Several different ProposalCreated events exist for the same ID.",
  ],
  ["VoteCast thiếu voter hoặc support.", "VoteCast lacks a voter or support."],
  ["RPC không trả đối tượng bắt buộc.", "The RPC did not return a required object."],
  ["Thiếu số nguyên hợp lệ trong dữ liệu RPC.", "A valid integer is missing from the RPC data."],
  ["RPC trả log đã bị loại khỏi chain.", "The RPC returned a log removed from the chain."],
  ["Log thiếu address/hash hợp lệ.", "A log lacks a valid address/hash."],
  ["Lần kiểm chứng đã bị hủy.", "This verification run was canceled."],
  ["Đã hết ngân sách thời gian.", "Time budget exhausted."],
  ["Đã hết ngân sách RPC requests.", "RPC request budget exhausted."],
  ["RPC quá thời gian phản hồi.", "The RPC response timed out."],
  [
    "RPC không hỗ trợ đọc state theo blockHash (EIP-1898); không quay về số block.",
    "The RPC does not support reading state by blockHash (EIP-1898); there is no fallback to block numbers.",
  ],
  [
    "RPC từ chối đọc state theo blockHash (EIP-1898), hash có thể không khả dụng; không quay về số block.",
    "The RPC refused to read state by blockHash (EIP-1898), the hash may be unavailable; there is no fallback to block numbers.",
  ],
  [
    "RPC từ chối đọc log theo khoảng block; vui lòng thử lại.",
    "The RPC refused to read logs for this block range; please try again.",
  ],
  ["Kích thước khúc phải >= 1.", "The range size must be at least 1."],
  ["Không đọc được hash block.", "Could not read the block hash."],
  ["RPC trả sai block tham chiếu.", "The RPC returned the wrong reference block."],
  ["ABI không hỗ trợ hàm bắt buộc.", "The ABI does not support a required function."],
  ["RPC thiếu kết quả eth_call.", "The RPC returned no eth_call result."],
  [
    "Không giải mã được dữ liệu contract theo ABI.",
    "Contract data could not be decoded with the ABI.",
  ],
  ["RPC không trả danh sách logs.", "The RPC did not return a log list."],
  ["Đã vượt ngân sách số logs.", "Log budget exceeded."],
  [
    "Event không giải mã được theo ABI; không bỏ qua log.",
    "An event could not be decoded with the ABI; logs are never skipped.",
  ],
]);

const PATTERNS: [RegExp, (m: RegExpExecArray) => string][] = [
  [/^ABI thiếu event (.+)$/, (m) => `The ABI lacks event ${m[1]}`],
  [
    /^Đang kiểm chứng từ đầu với (.+)…$/s,
    (m) => `Verifying from scratch with ${translate(m[1]!)}…`,
  ],
  [/^Không còn endpoint khả dụng\. (.*)$/s, (m) => `No endpoint left to try. ${translate(m[1]!)}`],
  [
    /^RPC trả sai chain ID; cấu hình cần (.+)\.$/,
    (m) => `The RPC returned the wrong chain ID; the configuration requires ${m[1]}.`,
  ],
  [/^Không có bytecode của (.+) tại H\.$/, (m) => `No bytecode for ${m[1]} at H.`],
  [
    /^Governor đang trỏ tới (.+) khác với cấu hình\.$/,
    (m) => `The Governor points to a ${m[1]} that differs from the configuration.`,
  ],
  [
    /^Không đọc được RPC \((.+)\); vui lòng thử lại\.$/,
    (m) => `Could not read from the RPC (${m[1]}); please try again.`,
  ],
  [
    /^RPC response vượt giới hạn (.+) bytes trước khi parse JSON\.$/,
    (m) => `The RPC response exceeds the ${m[1]}-byte limit before JSON parsing.`,
  ],
  [
    /^Chain ID (.+?) bị từ chối( \(mainnet bị chặn\))?; chỉ hỗ trợ (.+)\.$/,
    (m) =>
      `Chain ID ${m[1] === "không hợp lệ" ? "(invalid)" : m[1]} is rejected${m[2] ? " (mainnet is blocked)" : ""}; only ${m[3]!.replaceAll(" và ", " and ")} are supported.`,
  ],
];

/** Tiếng Việt giữ nguyên; tiếng Anh tra bảng. Chuỗi lạ (ví dụ lỗi gốc của RPC) giữ nguyên. */
export function translate(message: string): string {
  if (getLang() === "vi") return message;
  const exact = EXACT.get(message);
  if (exact !== undefined) return exact;
  for (const [pattern, render] of PATTERNS) {
    const match = pattern.exec(message);
    if (match) return render(match);
  }
  return message;
}
