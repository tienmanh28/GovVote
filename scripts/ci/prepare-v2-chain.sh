#!/usr/bin/env bash
# Thêm hệ v2 vào chain do scripts/ci/prepare-chain.sh đã dựng: DeployV2, nạp quỹ, ghi cấu hình cho web.
# Không tạo proposal nào: bộ E2E v2 tự tạo qua giao diện.
#
# Biến môi trường:
#   RPC_URL  RPC của Anvil (mặc định http://127.0.0.1:8545), chỉ nhận chain 31337.
#   V1_ENV   file env prepare-chain.sh đã ghi (mặc định frontend/.env.local), dùng để lấy GovToken.
#   ENV_OUT  file env của v2 (mặc định frontend/.env.v2.local), đọc bởi `vite build --mode v2`.
set -Eeuo pipefail
cd "$(dirname "$0")/../.."
trap 'printf "[prepare-v2-chain] LỖI ở dòng %s\n" "$LINENO" >&2' ERR

RPC_URL="${RPC_URL:-http://127.0.0.1:8545}"
V1_ENV="${V1_ENV:-frontend/.env.local}"
ENV_OUT="${ENV_OUT:-frontend/.env.v2.local}"
# Account test công khai của Anvil, đã được Anvil mở khóa nên không cần key.
DEPLOYER_ADDRESS=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
ALICE=0x70997970C51812dc3A010C7d01b50e0d17dc79C8
GUARDIAN=0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc

[ "$(cast chain-id --rpc-url "$RPC_URL")" = "31337" ] || { echo "Chỉ chạy trên Anvil 31337" >&2; exit 1; }
GOV_TOKEN="$(sed -n 's/^VITE_GOV_TOKEN=//p' "$V1_ENV")"
export GOV_TOKEN GUARDIAN DEPLOYER_ADDRESS EXPECTED_CHAIN_ID=31337

forge script script/v2/DeployV2.s.sol:DeployV2 --rpc-url "$RPC_URL" \
  --broadcast --slow --unlocked --sender "$DEPLOYER_ADDRESS" > /dev/null
address_of() {
  node -e '
    const t = require(process.argv[2]).transactions;
    console.log(t.find((x) => x.transactionType === "CREATE" && x.contractName === process.argv[1]).contractAddress);
  ' "$1" "$PWD/broadcast/DeployV2.s.sol/31337/run-latest.json"
}
TIMELOCK="$(cast to-check-sum-address "$(address_of TimelockController)")"
GOVERNOR="$(cast to-check-sum-address "$(address_of GovVoteGovernor)")"

# Như Sepolia: Alice góp 200.000 GOV, còn ETH do ví deploy góp.
cast send "$GOV_TOKEN" 'transfer(address,uint256)' "$TIMELOCK" "$(cast to-wei 200000)" \
  --from "$ALICE" --unlocked --rpc-url "$RPC_URL" > /dev/null
cast send "$TIMELOCK" --value 0.05ether --from "$DEPLOYER_ADDRESS" --unlocked --rpc-url "$RPC_URL" > /dev/null
cast rpc anvil_mine 2 --rpc-url "$RPC_URL" > /dev/null

# Không có gì nghe ở cổng này: các luồng E2E chạy đúng cảnh "indexer không trả lời",
# còn 03-history.spec.ts giả lập câu trả lời ngay trong trình duyệt.
printf 'VITE_GOVERNOR=%s\nVITE_TIMELOCK=%s\nVITE_INDEXER_URL=http://127.0.0.1:8787\n' \
  "$GOVERNOR" "$TIMELOCK" > "$ENV_OUT"
echo "GOVERNOR=$GOVERNOR"
echo "TIMELOCK=$TIMELOCK"
