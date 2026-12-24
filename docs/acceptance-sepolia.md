# Nghiệm thu GovVote trên Sepolia bằng MetaMask thật

Owner Lê Tiến Mạnh thực hiện ngày 23–24/12/2026 (giờ VN) tại <https://govvote.pages.dev>, contract GovVote `0x62c7D0dF010300Da78FAc5a96b7CCC8ea7EBC636`. Owner tự ký mọi giao dịch; AI chỉ hướng dẫn và đối chiếu ảnh, log. Địa chỉ các ví ở [sepolia-recipients.md](sepolia-recipients.md).

Block, mã giao dịch, số phiếu và kết quả dưới đây lấy từ event trên chain qua `scripts/verify` và `cast logs`, không chép tay từ ảnh.

## Kết quả

| Proposal | For | Against | Tham gia / quorum | Kết quả | Verify |
| --- | ---: | ---: | ---: | --- | --- |
| [#1](https://govvote.pages.dev/#/proposal/1) Tài trợ workshop Solidity miễn phí cho sinh viên Đà Nẵng | 200.000 | 650.000 | 850.000 / 100.000 | **Defeated**: đủ quorum nhưng phản đối nhiều hơn | [VERIFIED](https://govvote.pages.dev/#/verify/1) |
| [#2](https://govvote.pages.dev/#/proposal/2) Mở nhóm review smart contract hằng tuần cho người mới | 600.000 | 250.000 | 850.000 / 100.000 | **Succeeded** | [VERIFIED](https://govvote.pages.dev/#/verify/2) |

VERIFIED nghĩa là tổng phiếu cộng lại từ event khớp với storage của contract tại một block. Nó không có nghĩa contract đã audit.

| Proposal | Tạo ở block | Snapshot (+15) | Hạn chót (+7.200) | Block đối chiếu H | Hash của H |
| --- | ---: | ---: | ---: | ---: | --- |
| #1 | 12394624 | 12394639 | 12401839 | 12403695 | `0x2f1dc60a0b1ded1da0a1c95b66d912467d06d1761a9c462429828dec8df661bf` |
| #2 | 12394804 | 12394819 | 12402019 | 12403696 | `0x8beaaae711df448ba3834849c4494def8327d9222e102f1ef7c9a68979c23055` |

## Giao dịch

Delegate (tự ủy quyền phiếu cho chính mình):

| Ví | GOV | Block | Giao dịch |
| --- | ---: | ---: | --- |
| Alice | 400.000 | 12394602 | [`0x028c1efa…`](https://sepolia.etherscan.io/tx/0x028c1efacd461c83d5fffac9e64b9011a27ab3ee7412a1c59c8e7c0ca4e02b04) |
| Bob | 250.000 | 12394605 | [`0x420a9015…`](https://sepolia.etherscan.io/tx/0x420a901564e10c439b4ed124cb4bfa92a1c6b05df760b25b54cefe899d19f307) |
| Charlie | 200.000 | 12394609 | [`0xda8d882e…`](https://sepolia.etherscan.io/tx/0xda8d882e5fb59e098e2a0e9be96ab2f24814282079a2947add3d3f57f1511ac7) |
| David | 150.000 | 12394611 | [`0xe38c4f10…`](https://sepolia.etherscan.io/tx/0xe38c4f10fe540f8e4b0ea523009620b0dd82e80e470be3e536c641cac183de06) |

Proposal #1:

| Ví | Việc | GOV | Block | Giao dịch |
| --- | --- | ---: | ---: | --- |
| Alice | Tạo proposal | – | 12394624 | [`0xcfd07d71…`](https://sepolia.etherscan.io/tx/0xcfd07d7114269e97af82eb1ebc2a5b6e22456234138d14ed405ba6286a33ea3d) |
| Alice | Against | 400.000 | 12394715 | [`0x01bc94aa…`](https://sepolia.etherscan.io/tx/0x01bc94aad45101fafd336cbd5c6981474980cf81c63b3ebb668e55d8f052bcb0) |
| Bob | Against | 250.000 | 12394726 | [`0x74da5e01…`](https://sepolia.etherscan.io/tx/0x74da5e010183e25a5e435356489787de35d7bae1c59ccf0ec6f2248eadb918b5) |
| Charlie | For | 200.000 | 12394734 | [`0x8fa7b125…`](https://sepolia.etherscan.io/tx/0x8fa7b125fa93cd9185c62a489cacf3b71f6624a34bb10e99eb43ea71aec4a54c) |

Proposal #2:

| Ví | Việc | GOV | Block | Giao dịch |
| --- | --- | ---: | ---: | --- |
| Alice | Tạo proposal | – | 12394804 | [`0x8f11a07e…`](https://sepolia.etherscan.io/tx/0x8f11a07e806273863e76d238b15a2d8916957ff4d1d347613f9a8dd012597121) |
| Alice | For | 400.000 | 12394826 | [`0x47b8629f…`](https://sepolia.etherscan.io/tx/0x47b8629fe4073ab3f1e65f38e4ac8ea0d2067be4e0004f2860b3d46b8b0bb4a9) |
| Bob | Against | 250.000 | 12394830 | [`0x03f7962c…`](https://sepolia.etherscan.io/tx/0x03f7962c5fbeefca8b142047ce916e25fcada7932e65d266b472af450a1de1ee) |
| Charlie | For | 200.000 | 12394833 | [`0xd57814b5…`](https://sepolia.etherscan.io/tx/0xd57814b572023c382eee61aeac6748e38a1b02f10a45038a67bd6a9268d5c0e1) |

David không bỏ phiếu ở cả hai proposal.

## Các ca đã kiểm

| Ca | Kết quả | Điều quan sát được |
| --- | --- | --- |
| Kết nối và đổi ví | PASS | Năm ví, web hiện đúng địa chỉ và số liệu của từng ví |
| Delegate | PASS | Voting power từ 0 lên đúng số dư, số dư không đổi |
| Tạo proposal | PASS | Tiếng Việt có dấu lưu đúng nguyên văn, snapshot và hạn chót đúng công thức |
| Không đủ quyền | PASS | Ví trống có 0 GOV: nút gửi bị khóa, báo cần tối thiểu 1.000 GOV |
| Chưa tới giờ (Pending) | PASS | Nút bỏ phiếu bị khóa trước snapshot, mở khi Active |
| For / Against | PASS | Sáu phiếu, trọng số đúng bằng quyền tại snapshot |
| Từ chối trong ví | PASS | Báo "Bạn đã từ chối giao dịch trong ví", không mất phiếu, bấm lại được |
| Bỏ phiếu lần hai | PASS | Nút bị khóa, báo ví này đã bỏ phiếu |
| Sai mạng | PASS | Ví ở Ethereum mainnet: có cảnh báo, nút ghi bị khóa; nút chuyển mạng đưa về Sepolia |
| Sau hạn chót | PASS | Nút bỏ phiếu bị khóa, kết quả chốt đúng |
| Verify | PASS | Cả hai proposal VERIFIED trên web và bằng CLI |
| iPhone thật, trình duyệt trong Messenger, không có ví | PASS | Xem được mọi trang và chạy Verify, không tràn ngang |

## Phát hiện và đã sửa

- **Trang giật mỗi khi có block mới.** Mỗi block mới, trang bị thay bằng vòng xoay rồi vẽ lại. Anvil trả lời gần như tức thì nên test cũ không thấy. Đã sửa ở PR #17, kèm test dùng RPC giả trả lời chậm; Owner xác nhận hết giật trên Sepolia.
- **Giao diện điện thoại.** Hướng dẫn mở ví chiếm nửa màn hình, trang ví báo "Đang tải" mãi khi chưa kết nối. Đã sửa ở PR #18.
- **Trang Verify khó hiểu.** Người dùng mở trang mà không biết phải bấm nút. Từ v1.0.0 trang tự xác minh khi mở.

## Chưa kiểm

- **Không đủ quorum:** chưa có ví nào có quyền dưới 100.000 GOV để tạo ca này trên Sepolia. Có unit test.
- **Tạo proposal ngay trong block vừa delegate, MISMATCH và INCOMPLETE:** chỉ có test tự động.
- **MetaMask trên điện thoại và máy tính bảng thật:** chưa thử.
- Phiên bản trình duyệt và MetaMask không được ghi lại.
- Ngày 23/12/2026 MetaMask còn hiện cảnh báo an toàn khi kết nối, thường gặp với tên miền `pages.dev` mới. Owner đã gửi [yêu cầu xem lại](https://github.com/MetaMask/eth-phishing-detect/issues/325761); chưa rõ kết quả.
- Contract **CHƯA audit**.
