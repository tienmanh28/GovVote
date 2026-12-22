#!/usr/bin/env bash
# Đối chiếu trạng thái on-chain của GovVote ở từng bước deploy. CHỈ ĐỌC: không ký, không gửi giao dịch.
#
# Cách dùng (từ gốc repo): bash scripts/sepolia/check-state.sh <preflight|post-deploy|distribution>
#   preflight     trước dry-run: ví deployer và 4 ví nhận.
#   post-deploy   ngay sau deploy, TRƯỚC khi phân phối GOV: bytecode, token, cấu hình GovVote.
#   distribution  sau các lần transfer: số dư và delegate của từng ví.
#
# Biến môi trường:
#   SEPOLIA_RPC_URL    (bắt buộc) nhập bằng `read -rs`; script không in, không ghi file, không đưa vào đối số.
#   EXPECTED_CHAIN_ID  mặc định 11155111; chỉ nhận 11155111 hoặc 31337 (đồng bộ shared/chains.ts).
#   DEPLOYER_ADDRESS   mọi mode.
#   ALICE BOB CHARLIE DAVID   preflight, distribution.
#   GOV_TOKEN          post-deploy, distribution (preflight: tùy chọn).
#   GOV_VOTE           post-deploy (preflight: tùy chọn).
# Các biến khác (FOUNDRY_*, ETH_*, proxy...) bị bỏ qua có chủ đích: chúng có thể đổi RPC mà không báo.
#
# Mã thoát: 0 đạt | 1 có kiểm tra lỗi hoặc không đọc được RPC | 2 sai cấu hình/cách dùng (chưa gọi RPC)
#           3 chưa chuyển đủ nhưng không có số sai (chỉ distribution).
{ set +x; } 2> /dev/null # tắt trace nếu shell cha bật, vì trace sẽ in URL
set -Eeuo pipefail

# ---- Giá trị mong đợi: đổi tham số deploy thì sửa ở đây ----
readonly TOKEN_NAME="GovVote Token" TOKEN_SYMBOL="GOV" TOKEN_DECIMALS=18
readonly TOTAL_SUPPLY=1000000000000000000000000     # 1.000.000 GOV
readonly PROPOSAL_THRESHOLD=1000000000000000000000  # 1.000 GOV
readonly QUORUM_BPS=1000 VOTING_DELAY_BLOCKS=15 VOTING_PERIOD_BLOCKS=7200
readonly ALICE_GOV=400000000000000000000000 BOB_GOV=250000000000000000000000
readonly CHARLIE_GOV=200000000000000000000000 DAVID_GOV=150000000000000000000000
# Runtime size (byte), nguồn: `forge build --sizes`, solc 0.8.28, optimizer 200, cancun, đo 23/12/2026.
readonly GOV_TOKEN_BYTES=6846 GOV_VOTE_BYTES=4603
# Ngưỡng ETH (wei): deployer tối thiểu 0,01 và nên có 0,03; người nhận nên có 0,005 để delegate/vote.
readonly DEPLOYER_MIN_WEI=10000000000000000 DEPLOYER_WARN_WEI=30000000000000000
readonly RECIPIENT_WARN_WEI=5000000000000000
readonly RPC_TIMEOUT=20 # giây
readonly ZERO_ADDRESS=0x0000000000000000000000000000000000000000

errors=0 warnings=0 passes=0 pending=0
OUT="" # kết quả của lần gọi rpc gần nhất

# ---- In kết quả, luôn qua bộ lọc bí mật ----
# Lớp chặn chính: không bao giờ in nguyên văn lỗi của cast (xem rpc), vì cast và máy chủ RPC có thể
# lặp lại khóa ở dạng khác. redact là lớp thứ hai, thay URL thành <RPC> nếu nó vẫn lọt vào thông báo.
redact() {
  local text="$1"
  if [ -n "${SEPOLIA_RPC_URL:-}" ]; then text="${text//"$SEPOLIA_RPC_URL"/<RPC>}"; fi
  while [[ "$text" =~ [A-Za-z][A-Za-z0-9+.-]*://[^[:space:]]+ ]]; do
    text="${text//"${BASH_REMATCH[0]}"/<RPC>}"
  done
  printf '%s' "$text"
}
line() { printf '%-10s %s\n' "$1" "$(redact "$2")"; }
ok() { passes=$((passes + 1)); line "OK" "$1"; }
bad() { errors=$((errors + 1)); line "LỖI" "$1"; }
warn() { warnings=$((warnings + 1)); line "CẢNH BÁO" "$1"; }
info() { line "THÔNG TIN" "$1"; }
config_error() { line "LỖI" "Cấu hình: $1" >&2; exit 2; }
usage() { printf 'Cách dùng: bash scripts/sepolia/check-state.sh <preflight|post-deploy|distribution>\n' >&2; exit 2; }
# Không in lệnh gây lỗi: nội dung của nó có thể chứa giá trị nhạy cảm.
trap 'printf "LỖI        Script dừng bất thường ở dòng %s; coi như CHƯA kiểm.\n" "$LINENO" >&2; exit 1' ERR

# ---- Số nguyên uint256 dạng chuỗi (vượt giới hạn 64-bit của bash) ----
less_than() { # so sánh hai số thập phân không có số 0 ở đầu
  if [ "${#1}" -ne "${#2}" ]; then [ "${#1}" -lt "${#2}" ]; else [[ "$1" < "$2" ]]; fi
}
split18() { # tách phần nguyên và 18 chữ số thập phân vào WHOLE, FRAC
  local n="$1"
  while [ "${#n}" -lt 19 ]; do n="0$n"; done
  WHOLE="${n:0:${#n}-18}" FRAC="${n: -18}"
}
human() { # 1500000000000000000 -> 1.5
  local WHOLE FRAC
  split18 "$1"
  while [[ "$FRAC" == *0 ]]; do FRAC="${FRAC%0}"; done
  printf '%s' "$WHOLE${FRAC:+.$FRAC}"
}
sum18() { # cộng các số dư, kết quả vào SUM; trả 1 nếu số lớn vô lý
  local n whole=0 frac=0 WHOLE FRAC
  for n in "$@"; do
    split18 "$n"
    if [ "${#WHOLE}" -gt 15 ]; then return 1; fi
    whole=$((whole + 10#$WHOLE)) frac=$((frac + 10#$FRAC))
    if [ "$frac" -ge 1000000000000000000 ]; then frac=$((frac - 1000000000000000000)) whole=$((whole + 1)); fi
  done
  printf -v SUM '%s%018d' "$whole" "$frac"
  while [[ "$SUM" == 0?* ]]; do SUM="${SUM#0}"; done
}

# ---- Gọi cast ----
# Chạy từ thư mục tạm RỖNG để cast không nạp .env hay foundry.toml của repo. URL chỉ đi qua ETH_RPC_URL.
# Khi lỗi, OUT là phân loại do script tự viết, không phải nội dung cast trả về.
rpc() {
  case "$1" in
    chain-id | balance | nonce | code | call) ;;
    *) config_error "lệnh cast không nằm trong danh sách chỉ đọc" ;;
  esac
  if OUT="$(cd "$EMPTY_DIR" && command cast "$@" 2>&1)"; then return 0; fi
  if [[ "$OUT" =~ HTTP\ error\ ([0-9]{3}) ]]; then OUT="<RPC> trả lỗi HTTP ${BASH_REMATCH[1]}"
  elif [[ "$OUT" == *"timed out"* ]]; then OUT="<RPC> không trả lời trong $RPC_TIMEOUT giây"
  elif [[ "$OUT" == *"error sending request"* ]]; then OUT="không kết nối được <RPC>"
  elif [[ "$OUT" == *"does not have any code"* ]]; then OUT="địa chỉ được gọi không có code"
  else OUT="cast báo lỗi khác, không in nguyên văn để tránh lộ khóa"; fi
  return 1
}
# Đọc rồi kiểm định dạng; sai định dạng cũng coi là không đọc được, không đoán giá trị.
read_uint() { # nhãn, tham số cast...
  local label="$1"; shift
  if rpc "$@"; then
    OUT="${OUT%% *}" # bỏ phần "[1e24]" mà cast thêm vào
    if [[ "$OUT" =~ ^(0|[1-9][0-9]*)$ ]]; then return 0; fi
    OUT="kết quả không phải số nguyên"
  fi
  bad "$label: không đọc được ($OUT)"
  return 1
}
read_address() {
  local label="$1"; shift
  if rpc "$@"; then
    if [[ "$OUT" =~ ^0x[0-9a-fA-F]{40}$ ]]; then return 0; fi
    OUT="kết quả không phải địa chỉ"
  fi
  bad "$label: không đọc được ($OUT)"
  return 1
}
read_code() {
  local label="$1"
  if rpc code "$2"; then
    if [[ "$OUT" =~ ^0x([0-9a-fA-F]{2})*$ ]]; then return 0; fi
    OUT="kết quả không phải bytecode"
  fi
  bad "$label: không đọc được bytecode ($OUT)"
  return 1
}
expect_uint() { # nhãn, giá trị mong đợi, contract, chữ ký hàm, tham số...
  local label="$1" expected="$2"; shift 2
  read_uint "$label" call "$@" || return 0
  if [ "$OUT" = "$expected" ]; then ok "$label = $OUT"; else bad "$label = $OUT, mong đợi $expected"; fi
}
expect_string() {
  local label="$1" expected="$2"; shift 2
  if ! rpc call "$@"; then bad "$label: không đọc được ($OUT)"; return 0; fi
  # Không in chuỗi lạ: contract sai có thể trả nội dung bất kỳ.
  if [ "$OUT" = "\"$expected\"" ]; then ok "$label = $OUT"; else bad "$label khác \"$expected\""; fi
}

# ---- Kiểm cấu hình: xong hết phần này mới gọi RPC ----
check_config() {
  local name value
  type -P cast > /dev/null || config_error "không tìm thấy cast (Foundry) trong PATH"
  EXPECTED_CHAIN_ID="${EXPECTED_CHAIN_ID:-11155111}"
  case "$EXPECTED_CHAIN_ID" in
    11155111 | 31337) ;;
    *) config_error "EXPECTED_CHAIN_ID chỉ nhận 11155111 (Sepolia) hoặc 31337 (Anvil)" ;;
  esac
  for name in SEPOLIA_RPC_URL "$@"; do
    if [ -z "${!name:-}" ]; then config_error "thiếu biến môi trường $name"; fi
  done
  check_url
  EMPTY_DIR="$(mktemp -d -p /tmp)" || config_error "không tạo được thư mục tạm trong /tmp"
  trap 'rmdir "$EMPTY_DIR" 2> /dev/null || true' EXIT
  # cast ưu tiên FOUNDRY_ETH_RPC_URL và DAPP_ETH_RPC_URL hơn ETH_RPC_URL, nên một biến sót trong shell có thể
  # khiến script kiểm nhầm mạng mà vẫn báo ĐẠT. Vì vậy cast chỉ được thấy PATH và các biến đặt ngay dưới đây.
  # `export -n` giữ giá trị trong script nhưng không truyền cho lệnh con.
  for name in $(compgen -e); do
    if [ "$name" != PATH ]; then export -n "${name?}" 2> /dev/null || true; fi
  done
  export HOME="$EMPTY_DIR" # không nạp ~/.foundry/foundry.toml
  export ETH_RPC_URL="$SEPOLIA_RPC_URL" ETH_RPC_TIMEOUT="$RPC_TIMEOUT" FOUNDRY_DISABLE_NIGHTLY_WARNING=1
  export FOUNDRY_ETH_RPC_ACCEPT_INVALID_CERTS=false FOUNDRY_ETH_RPC_CURL=false # luôn kiểm chứng chỉ TLS
  for name in "$@" GOV_TOKEN GOV_VOTE; do
    value="${!name:-}"
    if [ -n "$value" ]; then normalize_address "$name" "$value"; fi
  done
}
check_url() {
  if [[ "$SEPOLIA_RPC_URL" =~ [[:space:][:cntrl:]] ]]; then
    config_error "SEPOLIA_RPC_URL có khoảng trắng hoặc ký tự điều khiển"
  fi
  if [ "$EXPECTED_CHAIN_ID" = 11155111 ]; then
    if ! [[ "$SEPOLIA_RPC_URL" =~ ^https://[^/] ]]; then
      config_error "chain 11155111 yêu cầu SEPOLIA_RPC_URL bắt đầu bằng https"
    fi
  elif ! [[ "$SEPOLIA_RPC_URL" =~ ^https?://(127\.0\.0\.1|localhost)(:[0-9]+)?([/?#].*)?$ ]]; then
    config_error "chain 31337 chỉ dùng RPC loopback (127.0.0.1 hoặc localhost)"
  fi
}
normalize_address() { # kiểm định dạng và checksum (offline), gán lại biến ở dạng checksum
  local name="$1" value="$2" body checksummed
  if ! [[ "$value" =~ ^0x[0-9a-fA-F]{40}$ ]]; then
    config_error "$name không phải địa chỉ hợp lệ (0x và 40 ký tự hex)"
  fi
  checksummed="$(cd "$EMPTY_DIR" && command cast to-check-sum-address "$value" 2> /dev/null)" || config_error "$name: không tính được checksum"
  body="${value#0x}"
  # Chữ hoa/thường lẫn lộn là checksum EIP-55; lệch nghĩa là có thể đã gõ sai một ký tự.
  if [ "$body" != "${body,,}" ] && [ "$body" != "${body^^}" ] && [ "$value" != "$checksummed" ]; then
    config_error "$name sai checksum, có thể gõ nhầm ký tự; hãy sao chép lại từ ví"
  fi
  printf -v "$name" '%s' "$checksummed"
}
check_chain() {
  read_uint "Chain ID" chain-id || finish
  if [ "$OUT" != "$EXPECTED_CHAIN_ID" ]; then
    bad "Sai mạng: expected $EXPECTED_CHAIN_ID, actual $OUT. Dừng, không gọi gì thêm."
    finish
  fi
  ok "Chain ID $OUT"
}
check_distinct() { # các biến địa chỉ phải khác 0x0 và đôi một khác nhau
  local names=("$@") i j before=$errors
  for ((i = 0; i < ${#names[@]}; i++)); do
    if [ "${!names[i]}" = "$ZERO_ADDRESS" ]; then bad "${names[i]} là địa chỉ 0x0"; fi
    for ((j = 0; j < i; j++)); do
      if [ "${!names[i]}" = "${!names[j]}" ]; then bad "${names[i]} trùng ${names[j]} (${!names[i]})"; fi
    done
  done
  if [ "$errors" -eq "$before" ]; then ok "${#names[@]} địa chỉ khác 0x0 và đôi một khác nhau"; fi
}
finish() {
  local code=0 verdict="ĐẠT"
  if [ "$errors" -gt 0 ]; then
    code=1 verdict="KHÔNG ĐẠT, dừng lại và kiểm các dòng LỖI"
  elif [ "$pending" -gt 0 ]; then
    code=3 verdict="CHƯA HOÀN TẤT, còn $pending ví chưa nhận GOV, không có số sai"
  fi
  printf '\nTóm tắt %s: %s (OK %d, CẢNH BÁO %d, LỖI %d). Mã thoát %d.\n' \
    "$mode" "$verdict" "$passes" "$warnings" "$errors" "$code"
  exit "$code"
}

# ---- Các mode ----
check_eoa() { # EOA: ví do khóa riêng điều khiển, không có bytecode
  local name="$1" address="${!1}" reason="$2"
  read_code "$name" "$address" || return 0
  if [ "$OUT" = 0x ]; then
    ok "$name $address là ví thường (EOA)"
  elif [[ "${OUT,,}" =~ ^0xef0100[0-9a-f]{40}$ ]]; then
    bad "$name $address đã bật smart account (EIP-7702) nên có code; dùng ví thường khác hoặc tắt tính năng này trong ví"
  else
    bad "$name $address là contract, không phải ví thường; $reason"
  fi
}
mode_preflight() {
  local name
  check_distinct DEPLOYER_ADDRESS ALICE BOB CHARLIE DAVID
  check_eoa DEPLOYER_ADDRESS "không dùng để deploy"
  if read_uint "ETH của DEPLOYER_ADDRESS" balance "$DEPLOYER_ADDRESS"; then
    if less_than "$OUT" "$DEPLOYER_MIN_WEI"; then bad "DEPLOYER_ADDRESS chỉ có $(human "$OUT") ETH, cần ít nhất 0.01"
    elif less_than "$OUT" "$DEPLOYER_WARN_WEI"; then warn "DEPLOYER_ADDRESS có $(human "$OUT") ETH, nên có từ 0.03"
    else ok "DEPLOYER_ADDRESS có $(human "$OUT") ETH"; fi
  fi
  if read_uint "Nonce của DEPLOYER_ADDRESS" nonce "$DEPLOYER_ADDRESS"; then
    info "Nonce của DEPLOYER_ADDRESS = $OUT (số giao dịch đã gửi)"
  fi
  for name in ALICE BOB CHARLIE DAVID; do
    check_eoa "$name" "chuyển GOV vào đây có thể mất token vĩnh viễn"
    if read_uint "ETH của $name" balance "${!name}"; then
      if less_than "$OUT" "$RECIPIENT_WARN_WEI"; then
        warn "$name có $(human "$OUT") ETH, nên có từ 0.005 để trả gas delegate/vote"
      else ok "$name có $(human "$OUT") ETH"; fi
    fi
  done
  for name in GOV_TOKEN GOV_VOTE; do
    if [ -n "${!name:-}" ] && read_code "$name" "${!name}" && [ "$OUT" != 0x ]; then
      warn "$name ${!name} đã có code: đã deploy rồi?"
    fi
  done
}
check_size() {
  local name="$1" expected="$2" size
  read_code "$name" "${!name}" || return 0
  size=$(((${#OUT} - 2) / 2))
  if [ "$size" -eq 0 ]; then bad "$name ${!name} không có code"
  elif [ "$size" -eq "$expected" ]; then ok "$name ${!name} có runtime bytecode $size B"
  else bad "$name ${!name} có runtime bytecode $size B, mong đợi $expected B"; fi
}
mode_post_deploy() {
  check_distinct DEPLOYER_ADDRESS GOV_TOKEN GOV_VOTE
  check_size GOV_TOKEN "$GOV_TOKEN_BYTES"
  check_size GOV_VOTE "$GOV_VOTE_BYTES"
  expect_string "GovToken.name" "$TOKEN_NAME" "$GOV_TOKEN" "name()(string)"
  expect_string "GovToken.symbol" "$TOKEN_SYMBOL" "$GOV_TOKEN" "symbol()(string)"
  expect_uint "GovToken.decimals" "$TOKEN_DECIMALS" "$GOV_TOKEN" "decimals()(uint8)"
  expect_uint "GovToken.totalSupply" "$TOTAL_SUPPLY" "$GOV_TOKEN" "totalSupply()(uint256)"
  expect_uint "GOV của DEPLOYER_ADDRESS" "$TOTAL_SUPPLY" "$GOV_TOKEN" "balanceOf(address)(uint256)" "$DEPLOYER_ADDRESS"
  if read_address "GovVote.token" call "$GOV_VOTE" "token()(address)"; then
    if [ "${OUT,,}" = "${GOV_TOKEN,,}" ]; then ok "GovVote.token = GOV_TOKEN"
    else bad "GovVote.token = $OUT, khác GOV_TOKEN $GOV_TOKEN"; fi
  fi
  expect_uint "GovVote.proposalThreshold" "$PROPOSAL_THRESHOLD" "$GOV_VOTE" "proposalThreshold()(uint256)"
  expect_uint "GovVote.quorumBps" "$QUORUM_BPS" "$GOV_VOTE" "quorumBps()(uint256)"
  expect_uint "GovVote.votingDelayBlocks" "$VOTING_DELAY_BLOCKS" "$GOV_VOTE" "votingDelayBlocks()(uint256)"
  expect_uint "GovVote.votingPeriodBlocks" "$VOTING_PERIOD_BLOCKS" "$GOV_VOTE" "votingPeriodBlocks()(uint256)"
}
check_delegate() { # tên ví, số dư GOV đã đọc
  local name="$1" address="${!1}" delegate
  read_address "Delegate của $name" call "$GOV_TOKEN" "delegates(address)(address)" "$address" || return 0
  delegate="$OUT"
  read_uint "getVotes của $name" call "$GOV_TOKEN" "getVotes(address)(uint256)" "$address" || return 0
  if [ "${delegate,,}" = "${address,,}" ] && less_than "$OUT" "$2"; then
    bad "$name tự delegate nhưng getVotes = $(human "$OUT") GOV, ít hơn số dư $(human "$2")"
  elif [ "${delegate,,}" = "${address,,}" ]; then ok "$name tự delegate, getVotes = $(human "$OUT") GOV"
  elif [ "$delegate" = "$ZERO_ADDRESS" ]; then info "$name chưa delegate, getVotes = $(human "$OUT") GOV"
  else bad "$name delegate sang địa chỉ khác: $delegate, getVotes = $(human "$OUT") GOV"; fi
}
mode_distribution() {
  local name expected_name expected balances=() remaining=() deployer_balance expected_left SUM
  local -A balance_of=()
  check_distinct DEPLOYER_ADDRESS ALICE BOB CHARLIE DAVID GOV_TOKEN
  expect_uint "GovToken.totalSupply" "$TOTAL_SUPPLY" "$GOV_TOKEN" "totalSupply()(uint256)"
  for name in ALICE BOB CHARLIE DAVID; do
    expected_name="${name}_GOV" expected="${!expected_name}"
    read_uint "GOV của $name" call "$GOV_TOKEN" "balanceOf(address)(uint256)" "${!name}" || continue
    balances+=("$OUT") balance_of[$name]="$OUT"
    if [ "$OUT" = "$expected" ]; then ok "ĐÚNG $name ${!name}: $(human "$OUT") GOV"
    elif [ "$OUT" = 0 ]; then
      pending=$((pending + 1)) remaining+=("$expected")
      info "CHƯA CHUYỂN $name ${!name}: 0 GOV, dự kiến $(human "$expected")"
    else bad "SAI SỐ LƯỢNG $name ${!name}: $(human "$OUT") GOV, mong đợi $(human "$expected")"; fi
  done
  if read_uint "GOV của DEPLOYER_ADDRESS" call "$GOV_TOKEN" "balanceOf(address)(uint256)" "$DEPLOYER_ADDRESS"; then
    deployer_balance="$OUT" balances+=("$OUT")
    # Deployer phải còn đúng phần của các ví chưa nhận; bằng 0 khi đã chuyển đủ.
    sum18 0 "${remaining[@]}"
    expected_left="$SUM"
    if [ "$deployer_balance" != "$expected_left" ]; then
      bad "SAI SỐ LƯỢNG DEPLOYER_ADDRESS: còn $(human "$deployer_balance") GOV, mong đợi $(human "$expected_left")"
    elif [ "$deployer_balance" = 0 ]; then ok "ĐÚNG DEPLOYER_ADDRESS: 0 GOV"
    else info "CHƯA CHUYỂN hết DEPLOYER_ADDRESS: còn $(human "$deployer_balance") GOV, đúng phần các ví chưa nhận"; fi
  fi
  if [ "${#balances[@]}" -eq 5 ]; then
    if ! sum18 "${balances[@]}"; then bad "Số dư lớn bất thường, không cộng được"
    elif [ "$SUM" = "$TOTAL_SUPPLY" ]; then ok "Tổng 5 ví = $(human "$SUM") GOV, bằng tổng cung"
    else bad "Tổng 5 ví = $(human "$SUM") GOV, khác tổng cung: có GOV nằm ở địa chỉ khác"; fi
  fi
  for name in ALICE BOB CHARLIE DAVID; do check_delegate "$name" "${balance_of[$name]:-0}"; done
}

[ "$#" -eq 1 ] || usage
mode="$1"
case "$mode" in
  preflight) required=(DEPLOYER_ADDRESS ALICE BOB CHARLIE DAVID) ;;
  post-deploy) required=(DEPLOYER_ADDRESS GOV_TOKEN GOV_VOTE) ;;
  distribution) required=(DEPLOYER_ADDRESS ALICE BOB CHARLIE DAVID GOV_TOKEN) ;;
  *) usage ;;
esac
check_config "${required[@]}"
printf 'GovVote check-state: %s, chain mong đợi %s (chỉ đọc)\n\n' "$mode" "$EXPECTED_CHAIN_ID"
check_chain
"mode_${mode//-/_}"
finish
