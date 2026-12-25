# Runbook deploy v2 lên Sepolia

**Trạng thái: chưa thực hiện.** Chỉ Owner chạy các lệnh ký. Quy trình này được diễn tập tự động trên Anvil trong CI bằng [rehearse-v2.sh](../../scripts/ci/rehearse-v2.sh).

Quy tắc quan trọng nhất: **không nạp quỹ trước khi CheckV2 in `DAT` trên chain thật.** Cấp sai một vai trò thì quỹ mất hoặc kẹt vĩnh viễn, và không có cách sửa.

```mermaid
flowchart LR
  A["Mô phỏng"] --> B["Deploy: 6 giao dịch"] --> C["CheckV2 trên chain thật"] --> D["Verify source"] --> E["Nạp quỹ"] --> F["Nghiệm thu"]
  C -->|"không đạt"| X["Bỏ bộ contract đó, làm lại từ đầu"]
```

## 1. Chuẩn bị

```bash
export PATH="$HOME/.foundry-1.7.1/bin:$PATH"
read -rs -p 'RPC Sepolia: ' SEPOLIA_RPC_URL && export SEPOLIA_RPC_URL
export EXPECTED_CHAIN_ID=11155111
export GOV_TOKEN=0x6eC40B4f56E41CB3Ea7fD41B5aB1D932F0Dd7156
export DEPLOYER_ADDRESS=0xC93A6A367C209E86491EaFA3B41b3C8436C72B8E
export GUARDIAN='<địa chỉ ví guardian>'
```

- Guardian là ví riêng: khác ví deploy, không giữ GOV, không được ai delegate. Script tự từ chối nếu sai.
- Repo ở đúng commit được duyệt, `git status` sạch, CI xanh.
- Xem giá gas và số dư: `cast gas-price --rpc-url "$SEPOLIA_RPC_URL"` và `cast balance "$DEPLOYER_ADDRESS" --ether --rpc-url "$SEPOLIA_RPC_URL"`.

Chi phí ước tính khoảng 44 triệu gas, tức khoảng 0,0044 ETH thử nghiệm ở mức 0,1 gwei. Ví phải có sẵn nhiều hơn vì node giữ chỗ theo giá trần: với trần 0,5 gwei, giao dịch lớn nhất (Governor) cần khoảng 0,022 ETH. Nên có từ 0,03 ETH.

## 2. Mô phỏng, chưa gửi gì

```bash
forge script script/v2/DeployV2.s.sol:DeployV2 --rpc-url "$SEPOLIA_RPC_URL" --account govvote-deployer
```

Đối chiếu bằng mắt từng dòng in ra: chainId, ví deploy, GovToken, guardian, năm tham số. Sai một dòng thì dừng. Số gas forge in ra thấp hơn thực tế nhiều lần, vì Foundry 1.7.1 tính theo luật trước Glamsterdam.

## 3. Deploy

```bash
forge script script/v2/DeployV2.s.sol:DeployV2 --rpc-url "$SEPOLIA_RPC_URL" --account govvote-deployer \
  --broadcast --slow --skip-simulation --with-gas-price 0.5gwei --priority-gas-price 0.1gwei
```

Sáu giao dịch theo thứ tự: tạo Timelock, tạo Governor, cấp PROPOSER, CANCELLER, EXECUTOR, bỏ admin. Ý nghĩa từng cờ: [runbook v1, mục 3](../sepolia-runbook.md#3-owner-xác-nhận-rồi-mới-broadcast-deploy).

**Dừng giữa chừng thì sao?** Không vá tiếp bằng tay. Chưa có đồng nào trong quỹ, nên bỏ bộ dở dang đó, ghi lại tx hash rồi chạy lại từ mục 2. Không bao giờ nạp quỹ vào bộ dở dang.

## 4. CheckV2: điều kiện để được nạp quỹ

Lấy địa chỉ và block từ receipt thật, không lấy từ bản mô phỏng:

```bash
export TIMELOCK='<địa chỉ>' GOVERNOR='<địa chỉ>'
export DEPLOY_BLOCK="$(cast receipt <tx tạo Timelock> blockNumber --rpc-url "$SEPOLIA_RPC_URL")"
forge script script/v2/CheckV2.s.sol:CheckV2 --rpc-url "$SEPOLIA_RPC_URL"
```

Lệnh này chỉ đọc. Phải thấy đủ bốn dòng `OK` và dòng `DAT`. Nó kiểm:

| Kiểm | Bắt được lỗi gì |
|---|---|
| Địa chỉ liên kết và năm tham số | Trỏ nhầm token, gõ nhầm số làm quỹ kẹt |
| Guardian | Trùng ví deploy, hoặc đang có GOV |
| Vai trò, dựng lại từ **mọi** event của Timelock | Quên bỏ admin, thiếu vai trò, có ví lạ được cấp quyền |
| Chưa có proposal hay lệnh xếp sẵn | Lệnh chi cài trước khi nạp quỹ |
| Bytecode so từng byte | Deploy từ commit khác |

Sau khi hệ thống đã chạy, muốn kiểm lại thì thêm `CHECK_UNUSED=false`.

## 5. Verify source trên Etherscan

```bash
read -rs -p 'Etherscan API key: ' ETHERSCAN_API_KEY && export ETHERSCAN_API_KEY
forge verify-contract "$TIMELOCK" \
  lib/openzeppelin-contracts/contracts/governance/TimelockController.sol:TimelockController --chain sepolia --watch \
  --constructor-args "$(cast abi-encode 'f(uint256,address[],address[],address)' 3600 '[]' '[]' "$DEPLOYER_ADDRESS")"
forge verify-contract "$GOVERNOR" src/v2/GovVoteGovernor.sol:GovVoteGovernor --chain sepolia --watch \
  --constructor-args "$(cast abi-encode 'f(address,address,uint48,uint32,uint256,uint256,address)' \
    "$GOV_TOKEN" "$TIMELOCK" 15 7200 1000000000000000000000 30 "$GUARDIAN")"
```

## 6. Nạp quỹ

Chỉ làm khi mục 4 đạt. Alice chuyển 200.000 GOV tới địa chỉ **Timelock** (không phải Governor) bằng MetaMask; một ví bất kỳ gửi 0,01 ETH Sepolia tới Timelock. Governor tự từ chối ETH gửi nhầm, nhưng **không** từ chối GOV gửi nhầm; lấy lại phải qua một proposal.

Trên Sepolia, token không có giá trị nên nạp một lần. Dự án có tiền thật phải nạp một khoản nhỏ, thử một lần chi và một lần guardian hủy, rồi mới nạp phần còn lại.

## 7. Nối web vào contract mới

Ở Cloudflare Pages, thêm hai biến cho môi trường **Preview** trước để nghiệm thu, chỉ thêm cho **Production** lúc phát hành: `VITE_GOVERNOR` và `VITE_TIMELOCK` (địa chỉ công khai). Giữ nguyên bốn biến cũ. Đổi biến xong phải build lại. Xác minh một proposal bằng CLI, trong `scripts/verify`:

```bash
GOV_CHAIN_ID=11155111 GOV_RPC_URL="$SEPOLIA_RPC_URL" GOV_GOVERNOR="$GOVERNOR" GOV_TIMELOCK="$TIMELOCK" \
  GOV_TOKEN="$GOV_TOKEN" GOV_PROPOSAL_ID=1 npm run verify
```

## 8. Bằng chứng (điền sau khi làm)

| Việc | Tx hash | Block | Kết quả |
|---|---|---|---|
| Tạo Timelock | | | |
| Tạo Governor | | | |
| Ba lần cấp vai trò | | | |
| Bỏ admin | | | |
| CheckV2 | không phải giao dịch | | |
| Nạp GOV, nạp ETH | | | |
