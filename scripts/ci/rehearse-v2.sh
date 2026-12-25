#!/usr/bin/env bash
# Diễn tập trọn quy trình v2 trên một Anvil RIÊNG, tự bật và tự tắt: deploy token v1, DeployV2, CheckV2, nạp quỹ,
# một proposal chi tiền tới Executed, một proposal bị guardian hủy khi đang Queued.
# Dùng chính các lệnh trong docs/v2/sepolia-runbook.md, nên runbook hỏng thì CI đỏ. Không key, không mạng ngoài.
set -Eeuo pipefail
cd "$(dirname "$0")/../.."

PORT="${REHEARSE_PORT:-8555}"
RPC="http://127.0.0.1:$PORT"
trap 'printf "LỖI: diễn tập dừng ở dòng %s\n" "$LINENO" >&2' ERR

# Tài khoản mặc định, công khai của Anvil; đã được Anvil mở khóa nên không cần key.
DEPLOYER=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
ALICE=0x70997970C51812dc3A010C7d01b50e0d17dc79C8
BOB=0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC
CHARLIE=0x90F79bf6EB2c4f870365E785982E1f101E93b906
DAVID=0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65
GUARDIAN=0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc
RECIPIENT=0x000000000000000000000000000000000000bEEF

if cast chain-id --rpc-url "$RPC" > /dev/null 2>&1; then
  echo "Cổng $PORT đang có chain khác. Đặt REHEARSE_PORT sang cổng trống." >&2
  exit 1
fi
# Output khởi động có in key test nên bỏ đi. --max-persisted-states 0: không ghi trạng thái block cũ xuống đĩa;
# thiếu cờ này, hai lần đào 7.200 block ghi hàng GB vào ~/.foundry/anvil.
anvil --port "$PORT" --max-persisted-states 0 > /dev/null 2>&1 &
ANVIL_PID=$!
trap 'kill "$ANVIL_PID" 2> /dev/null || true; wait "$ANVIL_PID" 2> /dev/null || true' EXIT
for _ in $(seq 1 50); do
  cast chain-id --rpc-url "$RPC" > /dev/null 2>&1 && break
  sleep 0.2
done

step() { printf '\n== %s\n' "$1"; }
send() { # người gửi, contract, hàm, tham số...
  local from="$1"; shift
  cast send "$@" --from "$from" --unlocked --rpc-url "$RPC" > /dev/null
}
read_call() { cast call "$@" --rpc-url "$RPC" | cut -d' ' -f1; }
mine() { # chia nhỏ để không vượt thời gian chờ của RPC
  local remaining="$1" batch
  while [ "$remaining" -gt 0 ]; do
    batch=$((remaining < 1000 ? remaining : 1000))
    cast rpc anvil_mine "$(cast to-hex "$batch")" --rpc-url "$RPC" > /dev/null
    remaining=$((remaining - batch))
  done
}
expect() { # nhãn, thực tế, mong đợi
  if [ "$2" != "$3" ]; then echo "LỖI: $1 = $2, mong đợi $3" >&2; exit 1; fi
  echo "OK  $1 = $2"
}
address_of() { # tên contract, thư mục script
  python3 - "$1" "broadcast/$2/31337/run-latest.json" << 'PY'
import json, sys
name, path = sys.argv[1:]
print(next(t["contractAddress"] for t in json.load(open(path))["transactions"]
           if t["transactionType"] == "CREATE" and t["contractName"] == name))
PY
}

export EXPECTED_CHAIN_ID=31337 GUARDIAN DEPLOYER_ADDRESS="$DEPLOYER"

step "Token v1 và bốn ví"
TOKEN_RECIPIENT="$DEPLOYER" forge script script/Deploy.s.sol:Deploy --rpc-url "$RPC" \
  --broadcast --slow --unlocked --sender "$DEPLOYER" > /dev/null
GOV_TOKEN="$(cast to-check-sum-address "$(address_of GovToken Deploy.s.sol)")"
export GOV_TOKEN
DEMO_ALICE="$ALICE" DEMO_BOB="$BOB" DEMO_CHARLIE="$CHARLIE" DEMO_DAVID="$DAVID" \
  forge script script/SeedDemo.s.sol:SeedDemo --rpc-url "$RPC" \
  --broadcast --slow --unlocked --sender "$DEPLOYER" > /dev/null
for voter in "$ALICE" "$BOB" "$CHARLIE" "$DAVID"; do
  send "$voter" "$GOV_TOKEN" 'delegate(address)' "$voter"
done

step "DeployV2"
DEPLOY_BLOCK="$(cast block-number --rpc-url "$RPC")"
export DEPLOY_BLOCK
forge script script/v2/DeployV2.s.sol:DeployV2 --rpc-url "$RPC" \
  --broadcast --slow --unlocked --sender "$DEPLOYER" > /dev/null
TIMELOCK="$(address_of TimelockController DeployV2.s.sol)"
GOVERNOR="$(address_of GovVoteGovernor DeployV2.s.sol)"
export TIMELOCK GOVERNOR
echo "TIMELOCK $TIMELOCK"
echo "GOVERNOR $GOVERNOR"

step "CheckV2 trước khi nạp quỹ"
forge script script/v2/CheckV2.s.sol:CheckV2 --rpc-url "$RPC" | grep -E '^ *(OK|DAT|Quy)'

step "Nạp quỹ"
send "$ALICE" "$GOV_TOKEN" 'transfer(address,uint256)' "$TIMELOCK" "$(cast to-wei 200000)"
send "$DEPLOYER" "$TIMELOCK" --value 0.01ether
mine 1

propose() { # số GOV, mô tả
  local data
  data="$(cast calldata 'transfer(address,uint256)' "$RECIPIENT" "$(cast to-wei "$1")")"
  send "$ALICE" "$GOVERNOR" 'propose(address[],uint256[],bytes[],string)' "[$GOV_TOKEN]" '[0]' "[$data]" "$2"
}
pass_and_queue() { # id
  mine 16
  send "$ALICE" "$GOVERNOR" 'castVote(uint256,uint8)' "$1" 1
  send "$BOB" "$GOVERNOR" 'castVote(uint256,uint8)' "$1" 1
  mine 7200
  send "$DAVID" "$GOVERNOR" 'queue(uint256)' "$1"
}

step "Proposal 1: chi 5.000 GOV"
propose 5000 'Tai tro workshop'
pass_and_queue 1
expect "trạng thái #1 (5 = Queued)" "$(read_call "$GOVERNOR" 'state(uint256)(uint8)' 1)" 5
if cast call "$GOVERNOR" 'execute(uint256)' 1 --from "$DAVID" --rpc-url "$RPC" > /dev/null 2>&1; then
  echo "LỖI: thực thi được khi chưa hết khóa chờ" >&2; exit 1
fi
cast rpc evm_increaseTime 3600 --rpc-url "$RPC" > /dev/null
mine 1
send "$DAVID" "$GOVERNOR" 'execute(uint256)' 1
expect "trạng thái #1 (7 = Executed)" "$(read_call "$GOVERNOR" 'state(uint256)(uint8)' 1)" 7
expect "người nhận" "$(read_call "$GOV_TOKEN" 'balanceOf(address)(uint256)' "$RECIPIENT")" "$(cast to-wei 5000)"

step "Proposal 2: guardian hủy khi đang Queued"
propose 6000 'Proposal dang ngo'
pass_and_queue 2
send "$GUARDIAN" "$GOVERNOR" 'cancel(uint256)' 2
expect "trạng thái #2 (2 = Canceled)" "$(read_call "$GOVERNOR" 'state(uint256)(uint8)' 2)" 2
expect "quỹ còn lại" "$(read_call "$GOV_TOKEN" 'balanceOf(address)(uint256)' "$TIMELOCK")" "$(cast to-wei 195000)"

step "CheckV2 khi hệ thống đã chạy"
if forge script script/v2/CheckV2.s.sol:CheckV2 --rpc-url "$RPC" > /dev/null 2>&1; then
  echo "LỖI: CheckV2 phải từ chối vì đã có proposal" >&2; exit 1
fi
echo "OK  chế độ trước khi nạp quỹ từ chối đúng"
CHECK_UNUSED=false forge script script/v2/CheckV2.s.sol:CheckV2 --rpc-url "$RPC" | grep -E '^ *(OK|DAT|Quy)'

printf '\nDIỄN TẬP ĐẠT\n'
