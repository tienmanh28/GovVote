# Runbook Sepolia — đã thực hiện 23/12/2026

**Trạng thái:** Owner đã deploy, verify source và phân phối GOV ngày 23/12/2026 (mục 2 tới 5 và phần source của mục 7). Chưa làm: delegate (mục 6) và frontend (mục 7). **CHƯA audit.** Địa chỉ, giao dịch và sự cố hết gas: [sepolia-deployment.md](sepolia-deployment.md).

**Không chạy lại mục 3 và mục 5 cho đợt này**: chạy lại sẽ tạo contract mới. Các lệnh được giữ làm tài liệu cho lần deploy sau. AI không tự chạy các lệnh ký hoặc gửi giao dịch trong tài liệu này. Địa chỉ/URL trong các lệnh là placeholder; không sao chép nguyên văn để broadcast. Không dùng SeedDemo trên Sepolia.

## 1. Chuẩn bị và chốt phân phối

Checklist Owner cần có trước deploy (tất cả đều miễn phí):

- [ ] RPC Sepolia (địa chỉ máy chủ để đọc/gửi giao dịch) từ một nhà cung cấp có gói miễn phí. URL thường chứa khóa nên coi như mật khẩu.
- [ ] Etherscan API key miễn phí, chỉ dùng ở mục 7 để verify source.
- [ ] Bốn tài khoản MetaMask demo Alice/Bob/Charlie/David, tách biệt khỏi ví thật: tạo từ một seed phrase (cụm từ khôi phục ví) mới, không chứa tài sản thật.
- [ ] Địa chỉ công khai của bốn tài khoản đó, được Owner xác nhận bằng mắt trong [sepolia-recipients.md](sepolia-recipients.md).

- Keystore ngoài repo tên `govvote-deployer`, tạo/import bằng giao diện tương tác; luôn ký bằng `--account govvote-deployer`, không truyền key thô qua dòng lệnh.
- Ví deployer có ETH Sepolia trả gas; bốn tài khoản MetaMask độc lập cũng có ETH Sepolia để tự delegate/vote. Không dùng tài khoản/key Anvil trên mạng công khai.
- RPC Sepolia và Etherscan API key do Owner cung cấp qua biến môi trường tương tác, không ghi file, shell history, log hoặc commit. Bản ghi bằng chứng chỉ lưu địa chỉ/tx/block/gas, không lưu URL chứa credential.
- Owner đã chốt: deployer nhận **toàn bộ 1.000.000 GOV** lúc deploy. GovToken không mint thêm; chuyển sai địa chỉ có thể mất token vĩnh viễn. Owner kiểm bằng mắt địa chỉ, chain, số GOV trước **từng** giao dịch phân phối. Ví dụ đợt demo dưới đây là 400.000/250.000/200.000/150.000 GOV; Owner xác nhận lại trước khi dùng.

Đọc RPC qua biến môi trường, không có endpoint công khai điền sẵn:

```bash
read -rs -p 'RPC Sepolia (không ghi history): ' SEPOLIA_RPC_URL
export SEPOLIA_RPC_URL
export DEPLOYER_ADDRESS='<DEPLOYER_ADDRESS>'
export ALICE='<ALICE>' BOB='<BOB>' CHARLIE='<CHARLIE>' DAVID='<DAVID>'
```

Kiểm địa chỉ keystore bằng `cast wallet address --account govvote-deployer`; phải bằng `<DEPLOYER_ADDRESS>`. Kiểm `cast chain-id --rpc-url "$SEPOLIA_RPC_URL"` phải đúng **11155111**; kiểm `cast balance "$DEPLOYER_ADDRESS" --ether --rpc-url "$SEPOLIA_RPC_URL"`. Owner kiểm ETH và bốn địa chỉ nhận, không tự chọn ví thay Owner.

Owner tự chạy `cast wallet address --account govvote-deployer` rồi so với địa chỉ deployer công khai đã báo: `0xC93A6A367C209E86491EaFA3B41b3C8436C72B8E`. Khác một ký tự cũng dừng. AI không chạy lệnh này vì nó mở keystore.

## Kiểm tra bằng check-state.sh

[check-state.sh](../scripts/sepolia/check-state.sh) chỉ đọc trạng thái on-chain rồi so với giá trị mong đợi; script không ký, không gửi giao dịch và không cần keystore. Owner tự chạy ở gốc repo, trong cùng terminal đã nhập RPC bằng `read -rs` ở mục 1. Không dán URL RPC vào lệnh, file hay chat; script thay URL bằng `<RPC>` trong mọi dòng in ra.

| Lúc chạy | Lệnh | Biến cần có |
|---|---|---|
| Trước dry-run (mục 2) | `bash scripts/sepolia/check-state.sh preflight` | `SEPOLIA_RPC_URL`, `DEPLOYER_ADDRESS`, `ALICE`, `BOB`, `CHARLIE`, `DAVID` |
| Sau mục 4, trước transfer đầu tiên | `bash scripts/sepolia/check-state.sh post-deploy` | `SEPOLIA_RPC_URL`, `DEPLOYER_ADDRESS`, `GOV_TOKEN`, `GOV_VOTE` |
| Sau mục 5, hoặc sau từng transfer | `bash scripts/sepolia/check-state.sh distribution` | `SEPOLIA_RPC_URL`, `DEPLOYER_ADDRESS`, bốn ví nhận, `GOV_TOKEN` |

Chỉ coi là đạt khi thấy dòng `Tóm tắt <mode>: ĐẠT` ở cuối **và** mã thoát là `0`; không thấy dòng tóm tắt nghĩa là script chưa kiểm. Xem mã thoát bằng `echo $?` ngay sau lệnh:

- `0`: đạt, sang bước kế tiếp sau khi Owner đọc hết các dòng CẢNH BÁO.
- `1`: có dòng LỖI hoặc không đọc được RPC. Dừng, không ký gì thêm.
- `2`: thiếu biến hoặc sai cấu hình; script chưa gọi RPC. Sửa biến rồi chạy lại.
- `3`: chỉ có ở `distribution`, nghĩa là chưa chuyển đủ bốn ví nhưng các số đã có đều đúng. Đây là kết quả bình thường giữa các transfer.

`post-deploy` đòi deployer còn đủ 1.000.000 GOV, nên sau transfer đầu tiên nó sẽ báo `1`; từ lúc đó chỉ dùng `distribution`. **Với đợt deploy 23/12/2026, `post-deploy` báo lỗi là bình thường** vì GOV đã phân phối hết và deployer còn 0 GOV; đó không phải sự cố. Script so kích thước bytecode, không so từng byte, nên không thay cho verify source ở mục 7. Script bỏ qua proxy và mọi biến `FOUNDRY_*`/`ETH_*` trong shell để không kiểm nhầm mạng; nếu máy chỉ ra mạng được qua proxy thì nó báo `1`. Script cũng không thay việc Owner kiểm bằng mắt trước từng giao dịch.

## 2. Dry-run trước, chưa ký giao dịch on-chain

Chốt cấu hình giữ nguyên: threshold 1.000 GOV, quorum 1.000 bps (10%), delay 15 block, period 7.200 block. Nếu Owner muốn đổi phải có quyết định riêng.

```bash
EXPECTED_CHAIN_ID=11155111 TOKEN_RECIPIENT="$DEPLOYER_ADDRESS" \
PROPOSAL_THRESHOLD_GOV=1000 QUORUM_BPS=1000 VOTING_DELAY_BLOCKS=15 VOTING_PERIOD_BLOCKS=7200 \
  forge script script/Deploy.s.sol:Deploy --rpc-url "$SEPOLIA_RPC_URL" \
  --account govvote-deployer
```

**Không có `--broadcast`.** So sánh chính xác dòng `broadcaster (sender)` trong log dry-run với địa chỉ trả bởi `cast wallet address --account govvote-deployer`; **DỪNG nếu khác**, không broadcast hoặc chuyển GOV. Đối chiếu log chain/name/broadcaster/recipient/tham số, gas dự kiến và bytecode với commit được Owner duyệt. Script dùng `vm.readCallers()` sau `startBroadcast` để lấy signer thực; không suy ra signer từ `msg.sender`. Bất kỳ mismatch/revert nào đều dừng; không retry giao dịch để che lỗi.

**Gas dự kiến của dry-run thấp hơn thực tế nhiều lần.** Foundry 1.7.1 mô phỏng theo luật gas cũ, còn Sepolia chạy Glamsterdam. Đợt 23/12/2026, dry-run tính tổng 3.601.653 gas, thực tế hai contract dùng 18.837.041 gas (khoảng 5,2 lần). Dùng dry-run để kiểm logic và tham số, không dùng để ước tính phí hay đặt gas limit.

## 3. Owner xác nhận rồi mới broadcast deploy

Ngay trước ký: kiểm lại chain ID, địa chỉ keystore, recipient và số dư ETH. Owner xác nhận hai giao dịch deploy và cấu hình. Chỉ sau xác nhận mới thêm `--broadcast` và các cờ đi kèm:

```bash
EXPECTED_CHAIN_ID=11155111 TOKEN_RECIPIENT="$DEPLOYER_ADDRESS" \
PROPOSAL_THRESHOLD_GOV=1000 QUORUM_BPS=1000 VOTING_DELAY_BLOCKS=15 VOTING_PERIOD_BLOCKS=7200 \
  forge script script/Deploy.s.sol:Deploy --rpc-url "$SEPOLIA_RPC_URL" \
  --account govvote-deployer --broadcast --slow \
  --skip-simulation --with-gas-price 2gwei --priority-gas-price 0.1gwei
```

- `--slow` buộc forge gửi lần lượt: GovVote chỉ được gửi sau khi GovToken đã có receipt (biên nhận giao dịch) thành công.
- `--skip-simulation` bỏ bước mô phỏng on-chain của forge và lấy gas từ `eth_estimateGas` của node. Thiếu cờ này, forge đặt gas limit theo luật cũ và giao dịch hết gas; đó là lỗi của lần deploy đầu, xem [Sự cố hết gas](sepolia-deployment.md#sự-cố-hết-gas).
- `--with-gas-price 2gwei` đặt giá tối đa chấp nhận trả cho mỗi đơn vị gas, để phí không vượt mức Owner đã duyệt nếu giá mạng tăng đột ngột.
- `--priority-gas-price 0.1gwei` đặt tiền tip cho người tạo block. Đợt 23/12/2026 phí nền gần bằng 0 nên giá thực trả là khoảng 0,1 gwei.
- Ví phải có đủ ETH cho mức tối đa, không chỉ cho phí thực. Với GovToken là 15.080.159 gas × 2 gwei ≈ 0,0302 ETH, dù thực trả khoảng 0,00115 ETH.

Script có hai CREATE. Nếu một giao dịch đã có receipt còn giao dịch kia lỗi, dừng ghi bằng chứng; không chạy lại cả script vì có thể tạo thêm contract/đổi nonce. Owner quyết cách xử lý sau khi đối chiếu receipt và nonce.

Ghi tx hash/block/gas/địa chỉ GovToken, GovVote, commit/compiler/optimizer/EVM trong bảng cuối. Chỉ dùng địa chỉ từ receipt thật:

```bash
export GOV_TOKEN='<GOV_TOKEN>' GOV_VOTE='<GOV_VOTE>'
```

## 4. Đọc lại state sau deploy

```bash
cast call "$GOV_TOKEN" 'totalSupply()(uint256)' --rpc-url "$SEPOLIA_RPC_URL"
cast call "$GOV_TOKEN" 'balanceOf(address)(uint256)' "$DEPLOYER_ADDRESS" --rpc-url "$SEPOLIA_RPC_URL"
cast call "$GOV_VOTE" 'token()(address)' --rpc-url "$SEPOLIA_RPC_URL"
cast call "$GOV_VOTE" 'proposalThreshold()(uint256)' --rpc-url "$SEPOLIA_RPC_URL"
cast call "$GOV_VOTE" 'quorumBps()(uint256)' --rpc-url "$SEPOLIA_RPC_URL"
cast call "$GOV_VOTE" 'votingDelayBlocks()(uint256)' --rpc-url "$SEPOLIA_RPC_URL"
cast call "$GOV_VOTE" 'votingPeriodBlocks()(uint256)' --rpc-url "$SEPOLIA_RPC_URL"
```

Phải khớp: supply và balance deployer đều `1000000000000000000000000`; GovVote.token đúng GovToken; threshold `1000000000000000000000`, quorum `1000`, delay `15`, period `7200`. Nếu không khớp, dừng trước phân phối. Guard chỉ phát hiện expected/actual lệch hoặc chain ngoài allowlist; nếu Owner chọn nhầm cả hai nhưng chúng cùng là một chain được phép thì guard không biết ý định thật.

## 5. Bốn giao dịch phân phối riêng, Owner duyệt từng giao dịch

Các số sau tính bằng wei GOV (18 decimals). **Không chạy thành một batch/loop.** Trước mỗi lệnh Owner kiểm bằng mắt chain, contract token, keystore, địa chỉ đích và lượng GOV. Sau receipt, đọc lại balance trước khi duyệt lệnh kế tiếp; ghi vào bảng bằng chứng.

Alice — chỉ chạy sau xác nhận riêng của Owner:

```bash
cast send "$GOV_TOKEN" 'transfer(address,uint256)(bool)' "$ALICE" 400000000000000000000000 --account govvote-deployer --rpc-url "$SEPOLIA_RPC_URL"
cast call "$GOV_TOKEN" 'balanceOf(address)(uint256)' "$ALICE" --rpc-url "$SEPOLIA_RPC_URL"
```

Bob — cần xác nhận mới:

```bash
cast send "$GOV_TOKEN" 'transfer(address,uint256)(bool)' "$BOB" 250000000000000000000000 --account govvote-deployer --rpc-url "$SEPOLIA_RPC_URL"
cast call "$GOV_TOKEN" 'balanceOf(address)(uint256)' "$BOB" --rpc-url "$SEPOLIA_RPC_URL"
```

Charlie — cần xác nhận mới:

```bash
cast send "$GOV_TOKEN" 'transfer(address,uint256)(bool)' "$CHARLIE" 200000000000000000000000 --account govvote-deployer --rpc-url "$SEPOLIA_RPC_URL"
cast call "$GOV_TOKEN" 'balanceOf(address)(uint256)' "$CHARLIE" --rpc-url "$SEPOLIA_RPC_URL"
```

David — cần xác nhận mới:

```bash
cast send "$GOV_TOKEN" 'transfer(address,uint256)(bool)' "$DAVID" 150000000000000000000000 --account govvote-deployer --rpc-url "$SEPOLIA_RPC_URL"
cast call "$GOV_TOKEN" 'balanceOf(address)(uint256)' "$DAVID" --rpc-url "$SEPOLIA_RPC_URL"
```

Đọc lại balance deployer (0 nếu đúng cả đợt ví dụ), tổng cung vẫn 1.000.000 GOV. Khi lỗi/thiếu receipt: dừng, kiểm tx hash và nonce; không tự gửi lại transfer.

## 6. Mỗi tài khoản tự delegate (chưa thực hiện)

Alice/Bob/Charlie/David lần lượt kết nối MetaMask ở Sepolia và tự ký `GovToken.delegate(địa chỉ của chính mình)`. Mỗi lần phải có Owner/chủ ví xác nhận; không dùng keystore deployer ký thay. Nếu frontend chưa được cấu hình/verify, dừng chờ bước giao diện hoặc công cụ tương tác được Owner duyệt.

Sau receipt mỗi ví, đọc `cast call "$GOV_TOKEN" 'getVotes(address)(uint256)' '<ALICE>' --rpc-url "$SEPOLIA_RPC_URL"` (thay bằng địa chỉ của ví tương ứng). Kỳ vọng lần lượt 400.000/250.000/200.000/150.000 GOV theo đợt ví dụ. Đợi block mới để checkpoint thành quá khứ trước thao tác đòi quyền tại block trước/snapshot.

## 7. D3 source verification và frontend — chỉ sau xác minh

Owner chuẩn bị Etherscan API key qua env tương tác, không truyền giá trị secret vào dòng lệnh hoặc log. D3 đối chiếu solc **0.8.28**, optimizer **200**, EVM **cancun**, constructor args từ receipt/config thực; verify source cả GovToken và GovVote, ghi link kết quả. Đợt 23/12/2026: Owner đã verify cả hai contract trên Etherscan. Frontend chưa cấu hình cho Sepolia.

Chỉ sau kiểm state/source theo bước được Owner duyệt mới cấu hình frontend env (không chứa key/credential), `VITE_CHAIN_ID=11155111`, URL RPC công khai do Owner chọn, hai địa chỉ đúng; cập nhật README bằng bằng chứng thật. Strict CLI dùng `GOV_CHAIN_ID=11155111`, RPC tường minh, địa chỉ đã kiểm. Verify có thể trễ **khoảng 13 phút** vì **64 confirmations** (64 × 12 giây = 768 giây, ước tính, không bảo đảm finality). Không bịa proposal/tx hoặc tuyên bố VERIFIED khi chưa có evidence.

## 8. Bảng bằng chứng (AI điền từ receipt, Owner xác nhận)

| Bước | Chain/commit | Người ký/địa chỉ | Tx hash | Block/gas | State đọc lại / xác nhận Owner |
|---|---|---|---|---|---|
| Dry-run | Sepolia, `9b0a131` | `0xC93A6A367C209E86491EaFA3B41b3C8436C72B8E` | không broadcast | ước tính 3.601.653 gas, thấp hơn thực tế | script chạy hết, không revert |
| Deploy GovToken, lần đầu | Sepolia, `9b0a131` | `0xC93A6A367C209E86491EaFA3B41b3C8436C72B8E` | [`0x01a0090f…`](https://sepolia.etherscan.io/tx/0x01a0090f4298e38091da3e48b11ec7112dc7716045bc155897e3bcca65390743) | 12.392.191 / 2.234.103 | **thất bại**, hết gas; không tạo contract |
| Deploy GovToken | Sepolia, `9b0a131` | `0x6eC40B4f56E41CB3Ea7fD41B5aB1D932F0Dd7156` | [`0x19810f55…`](https://sepolia.etherscan.io/tx/0x19810f5524b4871aee43c8ee3e3c34a4716b1d41018fb6b10fe89967b85cec48) | 12.392.204 / 11.507.625 | 6.846 byte; tổng cung 1.000.000 GOV |
| Deploy GovVote | Sepolia, `9b0a131` | `0x62c7D0dF010300Da78FAc5a96b7CCC8ea7EBC636` | [`0x2ad314b7…`](https://sepolia.etherscan.io/tx/0x2ad314b78151eadf4222b783d8d65b22b2cd8929eddc3853d3fb8968f6e5fe3a) | 12.392.205 / 7.329.416 | 4.603 byte; token và bốn tham số khớp |
| Transfer Alice | Sepolia, `9b0a131` | `0x3b6BC82B60492FfCbd7c3AfE6B72F01E9fe6ea4D` | [`0x470621c9…`](https://sepolia.etherscan.io/tx/0x470621c970bdc35d00474e03ec77cd1a8cd4cc9eee15bf052245e3443880537b) | 12.392.210 / 145.558 | số dư 400.000 GOV; Owner đã xác nhận địa chỉ bằng mắt |
| Transfer Bob | Sepolia, `9b0a131` | `0x1eFD377Ea5111a3fb2a8645F4215fb6A01F97590` | [`0x2d13d8f7…`](https://sepolia.etherscan.io/tx/0x2d13d8f7c810c7bc182c0d514879d1449085e67ca1206a6e82f841322b89697b) | 12.392.212 / 145.570 | số dư 250.000 GOV; Owner đã xác nhận địa chỉ bằng mắt |
| Transfer Charlie | Sepolia, `9b0a131` | `0xdE14AdDD704Db301D7679678d626Ff616cddCb60` | [`0x9b418a4b…`](https://sepolia.etherscan.io/tx/0x9b418a4bbb3c77190cc1707b1f9f06d64b11f9e2e9f6bddee026b19e526b9bf4) | 12.392.214 / 145.558 | số dư 200.000 GOV; Owner đã xác nhận địa chỉ bằng mắt |
| Transfer David | Sepolia, `9b0a131` | `0x7c0E58b119c912b36239A531fCa3EA30E34F2669` | [`0x88afc98c…`](https://sepolia.etherscan.io/tx/0x88afc98cedfc7d54c7147e8e32e3a75b7392f50ebc42e3201d866831c7ec474c) | 12.392.216 / 133.954 | số dư 150.000 GOV; Owner đã xác nhận địa chỉ bằng mắt |
| Self-delegate × 4 | chưa thực hiện | từng ví | chưa có | chưa có | `getVotes` cả bốn ví bằng 0 |
| D3 source | Sepolia, `9b0a131` | hai contract | không phải giao dịch | không áp dụng | Owner xác nhận "Verified" trên Etherscan |
| Frontend Sepolia | chưa thực hiện | hai contract | chưa có | chưa có | chưa xác minh |

**Trạng thái hiện tại: đã deploy, verify source và phân phối GOV trên Sepolia. Chưa delegate, chưa có proposal, CHƯA audit.** Bằng chứng đầy đủ: [sepolia-deployment.md](sepolia-deployment.md).
