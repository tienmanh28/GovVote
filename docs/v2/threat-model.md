# GovVote v2: threat model

Phạm vi: `src/v2/GovVoteGovernor.sol` ghép với `TimelockController` của OpenZeppelin 5.6.1 và GovToken của v1. Web, script deploy và indexer v2 chưa có nên chưa nằm trong bảng. Contract **chưa audit**. Threat model của v1: [../threat-model.md](../threat-model.md).

Thay đổi lớn nhất so với v1: có quỹ thật để mất. Tài sản cần bảo vệ là GOV và ETH trong Timelock, rồi mới tới tính đúng của phiếu.

## Đã chặn, có test

| Mối đe dọa | Biện pháp | Test |
|---|---|---|
| Ví deploy hoặc người ngoài còn quyền trên quỹ | Chỉ Governor có vai trò trên Timelock; ví deploy bỏ admin | `test_DeployerAndOutsidersHaveNoRole` |
| Thực thi khi chưa thắng, chưa xếp lịch hoặc chưa hết khóa chờ | Governor và Timelock cùng kiểm | `test_RevertWhenExecutingTooEarly`, `testFuzz_TimelockDelayIsEnforced` |
| Thực thi hai lần, reentrancy (gọi lại giữa chừng) | Trạng thái chốt trước khi gọi ra ngoài; Timelock chỉ chạy một lần | `test_RevertWhenExecutingTwice`, `test_ReentrancyCannotDrainTreasury`, `invariant_J2_J3_StateMatchesVotesAndExecutions` |
| Quỹ chi sai số tiền | Hành động khóa theo mã băm từ lúc tạo proposal | `invariant_J1_TreasuryOnlyPaysExecutedProposals` |
| Chạy được một nửa số hành động | Cả giao dịch hoàn lại | `test_MultiActionProposalIsAtomic`, `test_FailedExecutionRevertsAndCanRetry` |
| Né event bằng cách gọi thẳng Timelock | `EXECUTOR_ROLE` chỉ của Governor | `test_RevertWhenExecutingDirectlyOnTimelock` |
| Dùng lại, sửa hoặc mạo danh chữ ký | Nonce và digest gồm mạng, contract, proposal, lựa chọn, người ký | `GovVoteGovernorSignatureTest`, `testFuzz_SignatureBindsEveryField` |
| Một ví demo tự thông qua | Quorum 30%, ví lớn nhất 25% | `test_NoSingleWalletPassesButAnyPairDoes`, `test_QuorumBoundary` |
| Mua hoặc nhận GOV sau snapshot | Quyền biểu quyết chốt tại snapshot | `test_TokensBoughtAfterSnapshotDoNotCount` |
| Đổi tham số trái phép | Chỉ Timelock gọi được, qua proposal thắng | `test_SettingsChangeOnlyThroughGovernance` |
| Hạ quorum để lật kết quả cũ | Quorum lưu theo mốc, đọc tại snapshot của từng proposal | `test_QuorumChangeDoesNotRewritePastProposals` |
| Guardian lấy tiền hoặc tự đổi quyền | Guardian chỉ gọi được `cancel` | `test_GuardianHasNoOtherPower` |
| Chép nội dung proposal rồi gửi trước | Đuôi `#proposer=0x…` trong mô tả | `test_ProposerSuffixBlocksFrontRunning` |

## Còn lại, chấp nhận có chủ đích

- **Ai gom đủ GOV thì điều khiển được quỹ.** Từ 300.000 GOV trở lên là tự đạt quorum. Khóa chờ và guardian chỉ cho cơ hội phản ứng. Mua hoặc vay GOV **trước** snapshot vẫn được tính, như v1.
- **Guardian chặn được mọi proposal, kể cả proposal thay chính nó** (`test_KnownLimit_GuardianCanBlockItsOwnReplacement`). Mất khóa thì không ai hủy được proposal xấu cho tới khi bỏ phiếu thay guardian; guardian xấu thì quỹ bị kẹt, dù không bị lấy. Dự án thật nên dùng ví nhiều chữ ký.
- **Governance tự hại được mình.** Một proposal thắng có thể đặt quorum 0%, khóa chờ 0, hoặc guardian là `address(0)`; khi đó người tạo hủy được proposal của mình ở mọi trạng thái trước khi thực thi. Constructor chỉ chặn các giá trị này lúc deploy.
- **Proposal gọi được contract bất kỳ.** Đây là bản chất của Governor. Web phải giải mã hành động và cảnh báo khi không đọc được.
- **Chữ ký không có hạn riêng.** Nó hết tác dụng khi đã dùng, khi nonce đổi hoặc khi hết giờ bỏ phiếu. Người giữ chữ ký có thể không nộp; người ký vẫn tự bỏ phiếu được (`test_SignerCanStillVoteDirectly`).
- **Ví có code được kiểm chữ ký theo ERC-1271.** Điều này gồm cả ví thường đã gắn code theo EIP-7702; chữ ký khi đó hợp lệ hay không do code của ví quyết định.

## Cách đo chất lượng test

- 49 test: 34 unit, 9 chữ ký, 3 fuzz (1.000 lần mỗi test), 3 invariant (256 lượt, 100 bước mỗi lượt).
- Độ phủ kết quả của invariant, đo trên 1.028 lượt với 4 seed cố định: Succeeded khoảng 99%, Defeated 96%, Executed 94%, Canceled 45%. Bộ v1 chỉ đạt 25% Succeeded. CI kiểm ngưỡng bằng `scripts/ci/invariant-coverage.sh`.
- Thử đột biến (cố ý làm hỏng code rồi xem test có đỏ không), chạy tay ngày 25/12/2026, 8/8 bị phát hiện: bỏ đặt guardian, bỏ kiểm cấu hình, quorum tính cả Against, hòa phiếu cũng thắng, không tăng nonce, guardian không hủy được, bỏ khóa chờ, cộng Abstain vào For.
