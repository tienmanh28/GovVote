# GovVote v2.0.0: đặc tả

Trạng thái: **Owner duyệt ngày 25/12/2026.** Contract, test và script deploy đã có trong repo; web, CLI, indexer chưa làm. Đã có [review độc lập](review.md) bằng AI, chưa deploy, chưa audit.

v2 cho kết quả bỏ phiếu có hiệu lực thật: proposal thắng thì sau 1 giờ chờ, ví bất kỳ bấm thực thi là quỹ chuyển tiền. Contract chỉ dùng OpenZeppelin 5.6.1 đang khóa trong `lib/`.

## 1. Quyết định đã duyệt

| # | Quyết định | Lý do |
|---|---|---|
| 1 | Quorum 30% tổng cung tại snapshot, đếm For + Abstain | Ví lớn nhất sau khi nạp quỹ giữ 25%, nên không ví demo nào tự thông qua được |
| 2 | Có guardian, chỉ được hủy proposal trước khi thực thi | Chặn được proposal nguy hiểm mà không trao quyền chi tiền cho ai |
| 3 | Mỗi proposal phải kèm ít nhất một hành động | OpenZeppelin Governor yêu cầu; web có mẫu chuyển GOV và chuyển ETH từ quỹ |
| 4 | Timelock (khóa chờ) 1 giờ trên Sepolia | Đủ ngắn để demo. DAO giữ tiền thật nên chờ vài ngày |
| 5 | Chưa có máy chủ nộp hộ phiếu | Ví bất kỳ nộp chữ ký và trả gas. Relayer để 2.1.0 |

## 2. Contract và quyền

```mermaid
flowchart LR
  V["Ví thành viên"] -->|"bỏ phiếu hoặc ký EIP-712"| G["GovVoteGovernor<br/>đếm phiếu, giữ luật, không giữ tiền"]
  X["Guardian"] -->|"chỉ được hủy"| G
  G -->|"đọc quyền tại snapshot"| T["GovToken của v1"]
  G -->|"xếp lịch, thực thi, hủy"| L["TimelockController<br/>giữ quỹ GOV và ETH"]
  L -->|"đổi tham số"| G
  L -->|"trả tiền"| R["Địa chỉ nhận"]
```

| Vai trò trên Timelock | Ai giữ |
|---|---|
| `PROPOSER_ROLE`, `CANCELLER_ROLE`, `EXECUTOR_ROLE` | Chỉ `GovVoteGovernor` |
| `DEFAULT_ADMIN_ROLE` | Chỉ chính Timelock. Ví deploy phải bỏ quyền này ngay sau khi cấp vai trò |

- **Ai cũng thực thi được, nhưng phải qua `governor.execute`.** `EXECUTOR_ROLE` không mở cho mọi người, vì gọi thẳng Timelock thì quỹ vẫn chi mà Governor không phát event `ProposalExecuted`, làm web và indexer thiếu dữ liệu.
- **Đổi tham số phải qua proposal thắng:** thời gian, ngưỡng, quorum, guardian, khóa chờ.
- GovToken giữ nguyên địa chỉ. Contract GovVote v1 không bị sửa hay tắt.

| Module OpenZeppelin | Việc nó làm |
|---|---|
| `Governor`, `GovernorCountingSimple` | Tạo proposal, nhận phiếu, đếm For, Against, Abstain |
| `GovernorVotes`, `GovernorVotesQuorumFraction` | Quyền biểu quyết từ GovToken, quorum theo phần trăm |
| `GovernorSettings` | Thời gian bỏ phiếu, ngưỡng tạo proposal |
| `GovernorTimelockControl` | Xếp lịch và thực thi qua Timelock |
| `GovernorProposalGuardian` | Quyền hủy của guardian |
| `GovernorStorage`, `GovernorSequentialProposalId` | Lưu hành động on-chain, đánh số 1, 2, 3 |

Constructor từ chối (`InvalidConfiguration`): ngưỡng 0, quorum 0%, guardian là `address(0)`, khóa chờ 0. Nó **không** chặn giá trị quá lớn; việc đó do script deploy (tham số cố định) và CheckV2 đảm nhận, xem [runbook](sepolia-runbook.md).

## 3. Vòng đời proposal

```mermaid
stateDiagram-v2
  [*] --> Pending: propose
  Pending --> Active: sau 15 block
  Active --> Succeeded: hết 7.200 block, đạt quorum và For > Against
  Active --> Defeated: trường hợp còn lại
  Succeeded --> Queued: ai cũng queue được
  Queued --> Executed: sau 1 giờ, ai cũng execute được
  Pending --> Canceled: người tạo hoặc guardian
  Active --> Canceled: guardian
  Succeeded --> Canceled: guardian
  Queued --> Canceled: guardian
```

- Đạt quorum khi `For + Abstain >= 30% tổng cung tại snapshot`. Hòa phiếu là Defeated.
- Thực thi lỗi (ví dụ quỹ thiếu tiền) thì cả giao dịch hoàn lại, proposal vẫn Queued và chạy lại được.
- Hai proposal giống hệt nội dung và hành động không tạo được. Đuôi mô tả `#proposer=0x…` chặn người khác chép nội dung rồi gửi trước.

## 4. Tham số trên Sepolia

| Tham số | Giá trị |
|---|---|
| Chờ trước khi bỏ phiếu | 15 block, khoảng 3 phút. Snapshot ở block +15, phiếu đầu tiên nhận ở block +16 |
| Thời gian bỏ phiếu | 7.200 block, khoảng 24 giờ |
| Ngưỡng tạo proposal | 1.000 GOV |
| Quorum | 30% của 1.000.000 GOV, là 300.000 GOV |
| Khóa chờ | 1 giờ, tính theo timestamp |
| Guardian | Một ví riêng, khác bốn ví bỏ phiếu và ví deploy |
| Quỹ ban đầu | 200.000 GOV từ ví Alice, 0,01 ETH Sepolia; chỉ nạp sau khi đã kiểm quyền |

Phân phối khi chạy: Alice 200.000, Bob 250.000, Charlie 200.000, David 150.000, quỹ 200.000. GOV trong quỹ không delegate nên không có phiếu, nhưng vẫn nằm trong tổng cung khi tính quorum.

## 5. Bỏ phiếu bằng chữ ký

Người bỏ phiếu ký `Ballot(uint256 proposalId,uint8 support,address voter,uint256 nonce)` với domain `GovVote`, phiên bản `1`, đúng `chainId` và địa chỉ Governor. Ví bất kỳ nộp bằng `castVoteBySig`. Trọng số là của người ký.

Web phải nói rõ ba giới hạn: người giữ chữ ký có thể không nộp; hai chữ ký cùng nonce thì chỉ cái nộp trước có hiệu lực; chữ ký không có hạn riêng.

## 6. Web, CLI, indexer

- **Web:** giữ bảng màu tím. Tạo proposal theo mẫu, hiện hành động bằng lời, nút theo trạng thái, đếm ngược khóa chờ, trang Quỹ. Proposal của v1 vẫn xem và xác minh được, gắn nhãn v1.
- **Hai ngôn ngữ:** nút VI | EN, `?lang=en` trên link. Bản Việt giữ thuật ngữ quan trọng kèm giải thích. Hai file chữ TypeScript, thiếu câu nào thì build lỗi; không thêm thư viện dịch.
- **Ví điện thoại:** link mở app MetaMask giữ đúng trang và ngôn ngữ, nhận nhiều ví qua EIP-6963. Không thêm WalletConnect.
- **Phát hành:** `main` gom dần, web thật đọc nhánh `production` và chỉ đổi khi cả 2.0.0 xong; xem `AGENTS.md`.
- **RPC dự phòng:** dùng `VITE_RPC_FALLBACK_URLS` có sẵn, tối đa hai URL đã đo.
- **An toàn khi tạo và xem proposal:** web luôn tự thêm đuôi `#proposer=0x…`; chỉ cho ký phiếu khi proposal đã Active; cảnh báo mạnh khi proposal gọi `relay`, `grantRole`, `revokeRole`, `updateTimelock`, `updateDelay` hoặc đổi tham số.
- **Verify và CLI:** đếm lại ba loại phiếu từ **cả hai** event `VoteCast` và `VoteCastWithParams`, kiểm giao dịch thực thi khớp hành động đã bỏ phiếu.
- **Indexer:** Cloudflare Workers và D1, gói miễn phí. Chỉ lưu block đủ 64 xác nhận, mỗi event một lần. Nghe cả event của Timelock để thấy lệnh chi ngoài luồng Governor. Verify luôn đọc thẳng chain; indexer hỏng thì web quay về RPC.

## 7. Thứ tự làm

1. Tài liệu và README. Xong, PR #20.
2. Contract và test. Xong, PR #20.
3. Review độc lập phần contract bằng phiên AI mới, chỉ đọc. Xong, [review.md](review.md). Đây không phải audit.
4. Script deploy và script kiểm quyền chỉ đọc, chạy thử trên Anvil; bổ sung test theo review. Xong, xem [runbook](sepolia-runbook.md).
5. Web, Verify và CLI cho v2. Xong; nội dung ở mục 6.
6. Hai ngôn ngữ, ví điện thoại, RPC dự phòng.
7. Indexer và API.
8. Owner deploy Sepolia và nghiệm thu: một proposal chi tiền thật, một bị bác, một bị guardian hủy, một phiếu nộp bằng chữ ký, một phiếu từ điện thoại.
9. Phát hành 2.0.0. Chỉ Owner tạo tag và Release.

## Để sau

- Relayer nộp hộ phiếu, cho người bỏ phiếu không cần gas (2.1.0).
- Guardian là ví nhiều chữ ký.
- `GovernorPreventLateQuorum`: tự gia hạn khi quorum đạt sát giờ đóng.
