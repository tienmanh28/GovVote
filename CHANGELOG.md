# Changelog

Định dạng theo [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Số phiên bản theo [Semantic Versioning](https://semver.org/), áp dụng cho cả repo. Luật này giống [LiqSentry](https://github.com/tienmanh28/liqsentry/blob/main/CHANGELOG.md), để các dự án của tác giả đánh số cùng một kiểu:

- **PATCH** (1.0.x): sửa lỗi, tài liệu, giao diện, cập nhật thư viện; không thêm tính năng.
- **MINOR** (1.x.0): thêm tính năng, cái cũ vẫn chạy như trước.
- **MAJOR** (x.0.0): triển khai lại contract (địa chỉ mới), hoặc thay đổi làm mã đang dùng phải sửa.

Thay đổi mới ghi vào `Unreleased`; khi phát hành thì chuyển xuống dưới số phiên bản. Một phiên bản đã phát hành thì không sửa nội dung nữa: có lỗi thì ra phiên bản mới.

"v1.1" trong tên file đặc tả và trong chú thích của contract là phiên bản của **bản thiết kế**, không phải của sản phẩm.

## [Unreleased]

Đang làm 2.0.0. Contract v2 chưa deploy; web thật vẫn chạy bản 1.0.0 với contract v1.

### Thêm

- Indexer (`indexer/`, Cloudflare Workers và D1, gói miễn phí) cho event v2, API chỉ đọc, và thẻ lịch sử phiếu trên web khi đặt `VITE_INDEXER_URL`; chưa deploy, hướng dẫn ở [docs/indexer-runbook.md](docs/indexer-runbook.md).
- `GovVoteGovernor` (`src/v2/`): Governor ghép từ OpenZeppelin 5.6.1. Proposal thắng đi qua `TimelockController` rồi chi tiền từ quỹ; bỏ phiếu bằng chữ ký EIP-712; Abstain; quorum 30%; guardian chỉ có quyền hủy. Thiết kế: [docs/v2/design.md](docs/v2/design.md).
- 74 test cho v2, và CI kiểm invariant phải thật sự chạm tới Succeeded, Defeated, Executed ([scripts/ci/invariant-coverage.sh](scripts/ci/invariant-coverage.sh)).
- Script deploy v2 với tham số cố định, và `CheckV2` chỉ đọc: kiểm vai trò, tham số, bytecode trên chain trước khi nạp quỹ. CI diễn tập cả quy trình trên Anvil. Hướng dẫn: [docs/v2/sepolia-runbook.md](docs/v2/sepolia-runbook.md).
- Kết quả review độc lập bằng AI và cách xử lý từng điểm: [docs/v2/review.md](docs/v2/review.md).

- Web cho v2, bật khi cấu hình đủ `VITE_GOVERNOR` và `VITE_TIMELOCK`: tạo proposal chi GOV hoặc ETH, ba lựa chọn phiếu, ký phiếu miễn phí cho ví khác nộp, xếp lịch, thực thi, hủy, trang Quỹ. Hành động của proposal được dịch thành lời từ calldata; lệnh nguy hiểm hoặc không đọc được thì có cảnh báo. Proposal v1 và mọi link cũ vẫn mở được, có nhãn lưu trữ.
- Verify và CLI cho v2: đếm lại ba loại phiếu từ cả `VoteCast` và `VoteCastWithParams`, tính lại quorum và kết quả, kiểm hành động Timelock đã chạy đúng thứ được bỏ phiếu.
- E2E v2 trên contract thật ở Anvil, chạy trong CI: chi quỹ trọn vòng, phiếu ký do ví khác nộp, guardian hủy, một ví không đủ thông qua.
- Web hai ngôn ngữ, mặc định tiếng Việt: nút VI | EN, link `?lang=en`, nhớ lựa chọn. CLI giữ nguyên.
- Máy có nhiều ví (EIP-6963) thì người dùng được chọn ví.
- Đọc log theo khúc cho web và CLI: RPC giới hạn khoảng block của `eth_getLogs` thì tự thu nhỏ (tối đa 16 lần mỗi phiên); thiếu khúc nào cũng không ra `VERIFIED`.
- Giá trị RPC dự phòng đã đo cho Sepolia ở [docs/hosting-cloudflare.md](docs/hosting-cloudflare.md); Owner tự đặt biến.

### Sửa

- Link mở web trong app MetaMask trên điện thoại đổi sang `link.metamask.io/dapp/...`, giữ route và ngôn ngữ.
- Web không còn đổi RPC chỉ vì một lệnh `eth_getLogs` bị từ chối.
- README: thêm bước `git clone`; bước 5 chạy được trên chain Anvil mới tạo.
- CLI verify: khi chain chưa đủ block xác nhận thì báo đúng nguyên nhân thay vì "kiểm tra GOV_VOTE".

## [1.0.0] - 2026-12-24

Bản phát hành đầu tiên, chạy trên testnet Sepolia tại <https://govvote.pages.dev>. Chưa audit; GOV không có giá trị tiền thật. Ghi chú phát hành: [docs/releases/v1.0.0.md](docs/releases/v1.0.0.md).

### Contract

- `GovToken`: token `ERC20Votes` cung cố định 1.000.000 GOV, không owner, không mint sau deploy.
- `GovVote`: tạo proposal, mỗi địa chỉ một phiếu For hoặc Against, quyền biểu quyết đọc tại block snapshot, quorum 10% tổng cung tại snapshot. Không owner, không thực thi kết quả.
- Cả hai đã deploy trên Sepolia và verify source trên Etherscan: [docs/sepolia-deployment.md](docs/sepolia-deployment.md).

### Web

- Delegate, tạo proposal và bỏ phiếu bằng MetaMask. Thao tác nào sẽ thất bại thì nút bị khóa kèm lý do.
- Trang xác minh: đếm lại từng phiếu từ event rồi so với storage của contract. Tự chạy khi mở, không cần ví.
- Hiển thị tốt trên điện thoại, máy tính bảng và máy tính; có test tự động cho độ tương phản WCAG AA.

### Chất lượng

- Test: Foundry 54 (unit, fuzz, invariant), Vitest 233, CLI 37, Playwright 89, chạy bằng GitHub Actions.
- Nghiệm thu bằng MetaMask thật trên Sepolia với bốn ví demo: hai vòng bỏ phiếu trọn vẹn, một Defeated và một Succeeded. Xem [docs/acceptance-sepolia.md](docs/acceptance-sepolia.md).
- Sửa lỗi tìm thấy khi nghiệm thu: trang không còn giật mỗi khi có block mới ([#17](https://github.com/tienmanh28/GovVote/pull/17)).

[Unreleased]: https://github.com/tienmanh28/GovVote/compare/v1.0.0...main
[1.0.0]: https://github.com/tienmanh28/GovVote/releases/tag/v1.0.0
