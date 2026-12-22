# GovVote trên Sepolia: bằng chứng deploy

Owner deploy ngày 23/12/2026 (giờ VN) lên Sepolia, một testnet (mạng thử nghiệm) của Ethereum, theo [runbook](sepolia-runbook.md). AI không ký giao dịch nào, chỉ đọc lại chain và ghi tài liệu này. Số liệu lấy từ receipt (biên nhận giao dịch) và state trên chain, trừ chỗ ghi rõ "Owner xác nhận".

## Contract

| Contract | Địa chỉ | Source trên Etherscan | Runtime bytecode |
| --- | --- | --- | ---: |
| GovToken | `0x6eC40B4f56E41CB3Ea7fD41B5aB1D932F0Dd7156` | [xem code](https://sepolia.etherscan.io/address/0x6eC40B4f56E41CB3Ea7fD41B5aB1D932F0Dd7156#code) | 6.846 byte |
| GovVote | `0x62c7D0dF010300Da78FAc5a96b7CCC8ea7EBC636` | [xem code](https://sepolia.etherscan.io/address/0x62c7D0dF010300Da78FAc5a96b7CCC8ea7EBC636#code) | 4.603 byte |

- Trạng thái "Verified" (Etherscan đã đối chiếu source với bytecode) do Owner xác nhận trên trang web. AI chưa tự kiểm được vì Etherscan chặn truy cập tự động.
- Kích thước bytecode đọc bằng `cast code`, khớp số chuẩn của `forge build --sizes`.
- Commit: `9b0a131fd375261bc54b3a2fda2c5159bb43dbae`.
- Compiler: solc 0.8.28+commit.7893614a, optimizer 200 runs, EVM `cancun`, Foundry 1.7.1.
- Deployer: `0xC93A6A367C209E86491EaFA3B41b3C8436C72B8E`.

### Tham số constructor

| Contract | Tham số | Giá trị |
| --- | --- | --- |
| GovToken | người nhận toàn bộ 1.000.000 GOV | deployer |
| GovVote | `token` | địa chỉ GovToken ở trên |
| GovVote | `proposalThreshold` | `1000000000000000000000` (1.000 GOV) |
| GovVote | `quorumBps` | `1000` (10%) |
| GovVote | `votingDelayBlocks` | `15` |
| GovVote | `votingPeriodBlocks` | `7200` |

Đọc lại năm giá trị của GovVote trên chain: khớp cả năm.

## Bảy giao dịch

| # | Việc | Tx | Kết quả | Block | Gas đã dùng | Giá gas thực (wei) | Phí (ETH) |
| ---: | --- | --- | --- | ---: | ---: | ---: | ---: |
| 1 | Deploy GovToken, lần đầu | [`0x01a0090f…`](https://sepolia.etherscan.io/tx/0x01a0090f4298e38091da3e48b11ec7112dc7716045bc155897e3bcca65390743) | **thất bại** (`0x0`) | 12.392.191 | 2.234.103 | 100.000.033 | 0,000223410 |
| 2 | Deploy GovToken | [`0x19810f55…`](https://sepolia.etherscan.io/tx/0x19810f5524b4871aee43c8ee3e3c34a4716b1d41018fb6b10fe89967b85cec48) | thành công | 12.392.204 | 11.507.625 | 100.000.034 | 0,001150763 |
| 3 | Deploy GovVote | [`0x2ad314b7…`](https://sepolia.etherscan.io/tx/0x2ad314b78151eadf4222b783d8d65b22b2cd8929eddc3853d3fb8968f6e5fe3a) | thành công | 12.392.205 | 7.329.416 | 100.000.035 | 0,000732942 |
| 4 | Chuyển 400.000 GOV cho Alice | [`0x470621c9…`](https://sepolia.etherscan.io/tx/0x470621c970bdc35d00474e03ec77cd1a8cd4cc9eee15bf052245e3443880537b) | thành công | 12.392.210 | 145.558 | 100.000.034 | 0,000014556 |
| 5 | Chuyển 250.000 GOV cho Bob | [`0x2d13d8f7…`](https://sepolia.etherscan.io/tx/0x2d13d8f7c810c7bc182c0d514879d1449085e67ca1206a6e82f841322b89697b) | thành công | 12.392.212 | 145.570 | 100.000.033 | 0,000014557 |
| 6 | Chuyển 200.000 GOV cho Charlie | [`0x9b418a4b…`](https://sepolia.etherscan.io/tx/0x9b418a4bbb3c77190cc1707b1f9f06d64b11f9e2e9f6bddee026b19e526b9bf4) | thành công | 12.392.214 | 145.558 | 100.000.033 | 0,000014556 |
| 7 | Chuyển 150.000 GOV cho David | [`0x88afc98c…`](https://sepolia.etherscan.io/tx/0x88afc98cedfc7d54c7147e8e32e3a75b7392f50ebc42e3201d866831c7ec474c) | thành công | 12.392.216 | 133.954 | 100.000.032 | 0,000013395 |

Tổng phí: 0,002164179 ETH Sepolia, gồm cả lần thất bại. Lúc đối chiếu, cả bảy giao dịch đều nằm trước block finalized (đã chốt) 12.392.223.

Đối chiếu event `Transfer` của GovToken từ block deploy 12.392.204 tới 12.392.251: đúng một lần mint 1.000.000 GOV cho deployer và bốn lần chuyển ở bảng trên, không có event nào khác. Bốn địa chỉ nhận khớp [sepolia-recipients.md](sepolia-recipients.md).

`check-state.sh distribution` với `EXPECTED_CHAIN_ID=11155111`: **ĐẠT**, 9 OK, 0 cảnh báo, 0 lỗi, mã thoát 0. Deployer còn 0 GOV. Hai mode `preflight` và `post-deploy` do Owner chạy trước khi phân phối, Owner xác nhận đều ĐẠT.

## Sự cố hết gas

**Triệu chứng.** Giao dịch 1 có status `0x0` và dùng hết đúng gas limit (mức gas tối đa cho phép): 2.234.103 trên 2.234.103. Không contract nào được tạo; địa chỉ dự kiến `0x2fa8…57a5` không có code. Nhờ cờ `--slow`, forge chưa gửi giao dịch deploy GovVote nên không có contract trỏ nhầm token.

**Nguyên nhân.** Sepolia chạy bản nâng cấp Glamsterdam từ 06/10/2026. EIP-8037 trong bản này tính 1.530 gas cho mỗi byte code được lưu, thay vì 200. Foundry 1.7.1 mô phỏng trên máy theo luật cũ nên đặt gas limit quá thấp.

| | Riêng phí lưu code, luật cũ (200/byte) | Riêng phí lưu code, luật mới (1.530/byte) | Gas limit theo mô phỏng | Gas thực tế |
| --- | ---: | ---: | ---: | ---: |
| GovToken | 1.369.200 | 10.474.380 | 2.234.103 | 11.507.625 |
| GovVote | 920.600 | 7.042.590 | 1.367.550 | 7.329.416 |

Hai cột đầu là phép tính kích thước runtime × đơn giá. Tổng gas thực tế là 18.837.041, gấp khoảng 5,2 lần tổng 3.601.653 của mô phỏng.

**Cách sửa.** Thêm `--skip-simulation` vào lệnh broadcast. Forge bỏ bước mô phỏng on-chain và lấy gas từ `eth_estimateGas` của node Sepolia, nơi đã áp dụng luật mới. Gas limit nhận được là 15.080.159 và 9.605.378, đủ cho cả hai contract. Source, bytecode và tham số không đổi.

**Bài học.**

- Dry-run đạt chỉ chứng minh logic script đúng theo luật của công cụ trên máy, không chứng minh đủ gas trên mạng thật.
- Trước khi deploy, kiểm mạng đích vừa nâng cấp gì và Foundry đang dùng đã hỗ trợ chưa.
- Giao dịch thất bại vẫn mất phí và vẫn tăng nonce (số thứ tự giao dịch của ví). Địa chỉ contract phụ thuộc nonce, nên lần deploy sau ra địa chỉ khác; chỉ lấy địa chỉ từ receipt thành công.
- Dừng lại đọc receipt trước khi gửi lại, không tăng gas theo phỏng đoán.

Nguồn: [thông báo Glamsterdam của Ethereum Foundation](https://blog.ethereum.org/2026/09/17/glamsterdam-testnet-announcement), [tài liệu Glamsterdam của Chainstack](https://docs.chainstack.com/docs/ethereum-glamsterdam-upgrade) (nêu mức 1.530 và 200 gas mỗi byte).

## Thử RPC công khai cho bước hosting

RPC là máy chủ để đọc và gửi giao dịch. Endpoint thử: `https://ethereum-sepolia-rpc.publicnode.com`, công khai, không cần khóa. Mỗi phép thử chạy một lần ngày 23/12/2026; nhà cung cấp có thể đổi giới hạn bất cứ lúc nào.

| Phép thử | Kết quả |
| --- | --- |
| `eth_getLogs` 500 block | HTTP 200, 5 log, 0,37 giây |
| `eth_getLogs` 2.000 block | HTTP 200, 5 log, 0,26 giây |
| `eth_getLogs` 10.000 block | HTTP 200, 5 log, 0,36 giây |
| CORS với `Origin: https://example.pages.dev`, POST | HTTP 200, `access-control-allow-origin: *` |
| CORS preflight (trình duyệt hỏi quyền trước) `OPTIONS` | HTTP 204, cho phép `POST` và header `content-type` |
| Đọc state theo block hash (EIP-1898), strict verifier cần | được chấp nhận ở block mới nhất |

Các phép thử `eth_getLogs` lọc theo địa chỉ GovToken và kết thúc ở block mới nhất. Kết quả lấy bằng `curl`, chưa thử trong trình duyệt thật, chưa đo giới hạn tốc độ. Đây chưa phải quyết định chọn RPC cho frontend.

## Giới hạn

- Chỉ là testnet. GOV không có giá trị tiền thật. Chưa deploy mainnet.
- **CHƯA audit** (kiểm toán bảo mật). "Verified" trên Etherscan chỉ nói source khớp bytecode, không nói contract an toàn.
- Chưa ví nào delegate (ủy quyền phiếu), nên `getVotes` của cả bốn ví bằng 0 và chưa ai tạo được proposal.
- Chưa có proposal nào: `proposalCount` bằng 0. Vòng đời bỏ phiếu chưa chạy trên Sepolia.
- Frontend chưa hosting, chưa chạy với contract Sepolia và chưa thử MetaMask thật.
- Deployer từng giữ toàn bộ GOV rồi phân phối cho bốn ví demo của Owner, nên không gọi hệ thống là phi tập trung.
