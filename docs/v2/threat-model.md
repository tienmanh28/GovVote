# GovVote v2: threat model

Phạm vi: `src/v2/GovVoteGovernor.sol` ghép với `TimelockController` của OpenZeppelin 5.6.1 và GovToken của v1. Web, Verify và CLI v2 có bảng riêng ở cuối phần "Đã chặn". Indexer chưa có. Contract **chưa audit**; kết quả review độc lập: [review.md](review.md). Threat model của v1: [../threat-model.md](../threat-model.md).

Thay đổi lớn nhất so với v1: có quỹ thật để mất. Tài sản cần bảo vệ là GOV và ETH trong Timelock, rồi mới tới tính đúng của phiếu.

## Đã chặn, có test

| Mối đe dọa | Biện pháp | Test |
|---|---|---|
| Ví deploy hoặc ví lạ còn quyền trên quỹ | Chỉ Governor có vai trò trên Timelock; ví deploy bỏ admin. CheckV2 dựng lại danh sách vai trò từ mọi event trước khi nạp quỹ | `test_DeployerAndOutsidersHaveNoRole`, `test_RejectsLeftoverAdmin`, `test_RejectsHiddenRoleHolder`, `test_RejectsMissingRoles` |
| Deploy sai tham số hoặc sai bytecode | Tham số cố định trong `V2Config`; CheckV2 so từng tham số và từng byte | `test_RejectsWrongParameters`, `test_RejectsForeignBytecode` |
| Thực thi khi chưa thắng, chưa xếp lịch hoặc chưa hết khóa chờ | Governor và Timelock cùng kiểm | `test_RevertWhenExecutingTooEarly`, `testFuzz_TimelockDelayIsEnforced` |
| Thực thi hai lần, reentrancy (gọi lại giữa chừng) | Trạng thái chốt trước khi gọi ra ngoài; Timelock chỉ chạy một lần | `test_RevertWhenExecutingTwice`, `test_ReentrancyCannotDrainTreasury`, `invariant_J2_J3_StateMatchesVotesAndExecutions` |
| Quỹ chi sai số tiền | Hành động khóa theo mã băm từ lúc tạo proposal | `invariant_J1_TreasuryOnlyPaysExecutedProposals` |
| Chạy được một nửa số hành động | Cả giao dịch hoàn lại | `test_MultiActionProposalIsAtomic`, `test_FailedExecutionRevertsAndCanRetry` |
| Người ngoài gọi thẳng Timelock để né event | `EXECUTOR_ROLE` chỉ của Governor | `test_RevertWhenExecutingDirectlyOnTimelock` |
| Dùng lại, sửa hoặc mạo danh chữ ký | Nonce và digest gồm mạng, contract, **số** proposal, lựa chọn, người ký | `GovVoteGovernorSignatureTest`, `testFuzz_SignatureBindsEveryField` |
| Một ví demo tự thông qua, với phân phối ban đầu | Quorum 30%, ví lớn nhất 25% | `test_NoSingleWalletPassesButAnyPairDoes`, `test_QuorumBoundary` |
| Mua hoặc nhận GOV sau snapshot | Quyền biểu quyết chốt tại snapshot | `test_TokensBoughtAfterSnapshotDoNotCount` |
| Đổi tham số trái phép | Chỉ Timelock gọi được, qua proposal thắng. Timelock gọi ngoài một proposal đang chạy cũng bị từ chối | `test_EveryGovernanceFunctionRejectsOutsiders`, `test_EveryGovernanceFunctionRejectsTimelockOutsideAProposal`, `test_SettingsChangeOnlyThroughGovernance` |
| Hạ quorum để lật kết quả cũ | Quorum lưu theo mốc, đọc tại snapshot của từng proposal | `test_QuorumChangeDoesNotRewritePastProposals` |
| Guardian lấy tiền hoặc tự đổi quyền | Guardian chỉ gọi được `cancel` | `test_GuardianHasNoOtherPower` |
| Chép nội dung proposal rồi gửi trước | Đuôi `#proposer=0x…` trong mô tả | `test_ProposerSuffixBlocksFrontRunning` |

### Web, Verify và CLI

| Mối đe dọa | Biện pháp | Test |
|---|---|---|
| Mô tả nói một đằng, lệnh làm một nẻo | Web dịch từ calldata, không từ mô tả; chỉ dịch khi đúng contract và mã hóa ngược ra y hệt | `frontend/tests/v2.test.ts`, mục "đọc hành động" |
| Proposal đổi quyền hoặc đổi luật lẫn giữa proposal chi tiền | Cảnh báo đỏ ở danh sách, trang chi tiết và trang nộp phiếu | cùng file; `e2e-v2/02-pages.spec.ts` |
| RPC trả mô tả giả | Mô tả phải khớp mã băm trong contract | test "tìm mô tả" |
| Nhập "5.000" bị hiểu là 5 | Đọc số theo đúng kiểu trang hiển thị, hiện lại lệnh trước khi gửi, chỗ mơ hồ thì từ chối | mục "đọc số tiền" |
| Gửi tiền vào contract của chính hệ thống, gõ nhầm địa chỉ | Kiểm checksum, chặn bốn địa chỉ đó và 0x0 | mục "địa chỉ nhận" |
| Phiếu ký bị sửa, nộp lại, hoặc của mạng khác | Gọi thử `castVoteBySig` trước khi cho nộp; chỉ ký khi proposal Active | mục "phiếu ký"; `e2e-v2/01-flow.spec.ts` |
| Bỏ sót phiếu đi qua `castVoteWithReasonAndParams` | Verify đọc cả hai event | `frontend/tests/governorVerification.test.ts` |
| Quỹ chi khác thứ được bỏ phiếu | Verify so từng `CallExecuted` của đúng lệnh | cùng file, nhóm "bằng chứng bị sửa" |

## Còn lại, chấp nhận có chủ đích

- **Ai gom đủ GOV thì điều khiển được quỹ.** Từ 300.000 GOV trở lên là tự đạt quorum: Bob chỉ cần thêm 50.000 GOV, hoặc được quỹ delegate cho (`test_KnownLimit_TreasuryDelegationBreaksSingleWalletRule`). Khóa chờ và guardian chỉ cho cơ hội phản ứng. Mua hoặc vay GOV **trước** snapshot vẫn được tính, như v1.
- **Guardian chặn được mọi proposal, kể cả proposal thay chính nó** (`test_KnownLimit_GuardianCanBlockItsOwnReplacement`). Mất khóa thì không ai hủy được proposal xấu cho tới khi bỏ phiếu thay guardian; guardian xấu thì quỹ bị kẹt, dù không bị lấy. Dự án thật nên dùng ví nhiều chữ ký.
- **Governance tự hại được mình.** Một proposal thắng có thể đặt quorum 0%, khóa chờ 0, hoặc guardian là `address(0)`; khi đó người tạo hủy được proposal của mình ở mọi trạng thái trước khi thực thi. Constructor chỉ chặn các giá trị này lúc deploy.
- **Quỹ có thể kẹt vĩnh viễn.** Proposal thắng đặt ngưỡng cao hơn tổng cung, thời gian chờ cực lớn, hoặc thu vai trò của Governor thì không còn proposal nào sửa lại được (`test_KnownLimit_BadThresholdFreezesTreasuryForever`). Quỹ cũng kẹt nếu số GOV có phiếu còn dưới 300.000: lúc đó đồng thuận 100% vẫn Defeated.
- **`relay()` mở được đường chi ngoài luồng Governor.** Một proposal thắng có thể xếp thêm lệnh thẳng vào Timelock. Guardian không hủy được lệnh đó và khi chạy không có `ProposalExecuted` (`test_KnownLimit_RelayCanScheduleOutsideGovernor`). Web phải cảnh báo mạnh với `relay`, `grantRole`, `updateTimelock`; indexer phải nghe cả event của Timelock.
- **Đổi Timelock bỏ lại proposal đang Queued.** Governor báo Canceled nhưng lệnh vẫn còn ở Timelock cũ, và quỹ cũng ở đó (`test_KnownLimit_TimelockChangeOrphansQueuedProposals`). Phải xử lý hết proposal Queued và chuyển quỹ trước.
- **Proposal đã xếp lịch không hết hạn** (`test_KnownLimit_QueuedProposalNeverExpires`). Guardian nên hủy proposal bị bỏ quên.
- **Bỏ phiếu ở block cuối.** Phe kia không kịp trả lời. OpenZeppelin có module `GovernorPreventLateQuorum` cho việc này; 2.0.0 chưa dùng.
- **Proposal gọi được contract bất kỳ.** Đây là bản chất của Governor. Web phải giải mã hành động và cảnh báo khi không đọc được.
- **Chữ ký không có hạn riêng.** Nó hết tác dụng khi đã dùng, khi nonce đổi hoặc khi hết giờ bỏ phiếu. Người giữ chữ ký có thể không nộp; người ký vẫn tự bỏ phiếu được (`test_SignerCanStillVoteDirectly`), nhưng muốn đổi ý thì giao dịch của họ phải vào block trước. Không có hàm hủy chữ ký.
- **Chữ ký gắn với số thứ tự proposal, không gắn với nội dung.** Nếu chain đổi nhánh (reorg) làm proposal số đó mang nội dung khác, chữ ký cũ vẫn hợp lệ. Web chỉ cho ký khi proposal đã Active, tức ít nhất 16 block sau khi tạo.
- **Ví có code được kiểm chữ ký theo ERC-1271.** Điều này gồm cả ví thường đã gắn code theo EIP-7702; chữ ký khi đó hợp lệ hay không do code của ví quyết định. Code không hỗ trợ ERC-1271 thì phải bỏ phiếu trực tiếp (`test_WalletWithCodeButNoErc1271MustVoteDirectly`).

- **Verify và web tin vào một RPC mỗi lần đọc.** RPC nói dối nhất quán cả event lẫn storage thì không phát hiện được. Weight của từng phiếu chưa so với `getPastVotes`.
- **Link phiếu ký ai cầm cũng nộp được.** Đó là mục đích của nó. Mã phiếu chỉ chứa dữ liệu sẽ công khai trên chain và nằm sau dấu `#`, trình duyệt không gửi phần này lên máy chủ.

## Cách đo chất lượng test

- 74 test: 36 unit, 9 về quyền và giới hạn, 12 chữ ký, 11 script deploy, 3 fuzz (1.000 lần mỗi test), 3 invariant (256 lượt, 100 bước mỗi lượt).
- Độ phủ kết quả của invariant, đo trên 1.028 lượt với 4 seed cố định: Succeeded khoảng 98%, Defeated 95%, Executed 93%, Canceled 40%. Bộ v1 chỉ đạt 25% Succeeded. CI kiểm ngưỡng bằng `scripts/ci/invariant-coverage.sh`.
- Thử đột biến (cố ý làm hỏng code rồi xem test có đỏ không), chạy tay ngày 25/12/2026: danh sách và kết quả ở [review.md](review.md).
- CI diễn tập trọn quy trình deploy, chi quỹ và guardian hủy trên Anvil bằng `scripts/ci/rehearse-v2.sh`.
