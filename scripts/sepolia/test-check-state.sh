#!/usr/bin/env bash
# Test cho check-state.sh trên Anvil cô lập, cổng 8549. Chạy từ gốc repo:
#   bash scripts/sepolia/test-check-state.sh
# Chỉ dùng account test công khai của Anvil và chain local; không chạm mạng thật.
# File này CÓ gửi giao dịch để tạo trạng thái sai; check-state.sh thì không bao giờ.
set -Eeuo pipefail

readonly TARGET=scripts/sepolia/check-state.sh PORT=8549
readonly RPC="http://127.0.0.1:$PORT" SECRET=FAKESECRET123
readonly D=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266 A=0x70997970C51812dc3A010C7d01b50e0d17dc79C8
readonly B=0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC C=0x90F79bf6EB2c4f870365E785982E1f101E93b906
readonly V=0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65 STRANGER=0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc
[ -f "$TARGET" ] || { echo "Phải chạy từ gốc repo"; exit 2; }
if ss -ltn | grep -qE ":$PORT\b"; then echo "Cổng $PORT đang bị chiếm; không tắt tiến trình lạ"; exit 2; fi

TMP="$(mktemp -d)" anvil_pid="" passed=0 failed=0
GOV_TOKEN="" GOV_VOTE="" # không lấy lại giá trị sẵn có trong shell
stop_anvil() {
  if [ -n "$anvil_pid" ]; then kill "$anvil_pid" 2> /dev/null || true; wait "$anvil_pid" 2> /dev/null || true; fi
  anvil_pid=""
}
trap 'stop_anvil; rm -r "$TMP"' EXIT
trap 'echo "Test dừng bất thường ở dòng $LINENO" >&2' ERR
start_anvil() {
  stop_anvil
  anvil --port "$PORT" --silent --max-persisted-states 0 "$@" > /dev/null 2>&1 &
  anvil_pid=$!
  for _ in $(seq 100); do cast chain-id --rpc-url "$RPC" > /dev/null 2>&1 && return 0; sleep 0.1; done
  echo "Anvil không khởi động" >&2; return 1
}

# cast bọc ngoài: ghi đối số, biến môi trường và thư mục chạy, để đếm lệnh RPC và chắc chắn URL không lọt ra.
# check-state.sh cắt hết biến môi trường nên đường dẫn được ghi thẳng vào file bọc.
# File stub (nếu có) giả một phản hồi của cast: được source, $1 là lệnh con, $n là số thứ tự lệnh RPC.
readonly ARGV_LOG="$TMP/bin/argv.log" STUB="$TMP/bin/stub.sh" ALL_ARGV="$TMP/all-argv.log" ENV_LOG="$TMP/env.log"
make_wrapper() { # tạo thư mục $1 chứa cast bọc ngoài, với argv.log và stub.sh riêng
  mkdir "$1"
  cat > "$1/cast" <<WRAP
#!/usr/bin/env bash
printf '%s\n' "\$*" | tee -a "$ALL_ARGV" >> "$1/argv.log"
{ compgen -e; echo "certs=\${FOUNDRY_ETH_RPC_ACCEPT_INVALID_CERTS:-}"; echo "dir=\$(find "\$PWD" | wc -l)"; } >> "$ENV_LOG"
if [ "\$1" != to-check-sum-address ] && [ -f "$1/stub.sh" ]; then
  n="\$(grep -cv '^to-check-sum-address ' "$1/argv.log")"
  . "$1/stub.sh"
fi
exec "$REAL_CAST" "\$@"
WRAP
  chmod +x "$1/cast"
}
REAL_CAST="$(command -v cast)"; make_wrapper "$TMP/bin"; : > "$ALL_ARGV"; : > "$ENV_LOG"

# check <mô tả> <mã thoát> <chuỗi phải có, hoặc -> <mode> [BIẾN=giá trị...]
# Biến mặc định đủ cho mọi mode; BIẾN= (rỗng) nghĩa là thiếu biến.
check() {
  local title="$1" want="$2" text="$3" mode="$4" got=0 problem=""; shift 4
  : > "$ARGV_LOG"
  env PATH="$TMP/bin:$PATH" SEPOLIA_RPC_URL="$RPC" EXPECTED_CHAIN_ID=31337 DEPLOYER_ADDRESS="$D" \
    ALICE="$A" BOB="$B" CHARLIE="$C" DAVID="$V" GOV_TOKEN="${GOV_TOKEN:-}" GOV_VOTE="${GOV_VOTE:-}" "$@" \
    bash "$TARGET" $mode > "$TMP/out" 2>&1 || got=$?
  rpc_calls="$(grep -cvE '^to-check-sum-address ' "$ARGV_LOG" || true)"
  if [ "$got" != "$want" ]; then problem="exit $got, mong đợi $want"; fi
  if [ "$text" != - ] && ! grep -qF -- "$text" "$TMP/out"; then problem="$problem; thiếu chuỗi: $text"; fi
  if [ "$want" = 2 ] && [ "$rpc_calls" != 0 ]; then problem="$problem; có $rpc_calls lệnh RPC trước khi báo lỗi cấu hình"; fi
  if grep -qF -e "$SECRET" -e "$RPC" "$TMP/out"; then problem="$problem; output lộ URL hoặc khóa"; fi
  report "$title (exit $got)" "$problem"
  if [ -n "$problem" ]; then sed "s/$SECRET/<LỘ>/g; s/^/    | /" "$TMP/out"; fi
}
with_stub() { # <mã stub> rồi tham số như check
  printf '%s\n' "$1" > "$STUB"; shift
  check "$@"; rm "$STUB"
}
# Làm hỏng lần lượt TỪNG lệnh RPC của một mode, mỗi lệnh hai kiểu; lần nào cũng phải exit 1.
# Các lượt chỉ đọc và có file bọc riêng nên chạy song song, tối đa 8 lượt một lúc.
break_each_rpc() { # số lệnh RPC, mode
  local k kind problem="" dir="$TMP/break-$2"
  mkdir "$dir"
  for ((k = 1; k <= $1; k++)); do
    for kind in fail garbage; do
      while [ "$(jobs -rp | grep -cvx "$anvil_pid" || true)" -ge 8 ]; do sleep 0.02; done
      break_one "$dir/$k-$kind" "$k" "$kind" "$2" &
    done
  done
  for ((k = 1; k <= $1; k++)); do
    for kind in fail garbage; do
      while [ ! -f "$dir/$k-$kind/code" ]; do sleep 0.02; done
      if [ "$(cat "$dir/$k-$kind/code")" != 1 ]; then problem="$problem lệnh $k ($kind): exit $(cat "$dir/$k-$kind/code");"; fi
    done
  done
  report "$2: hỏng từng lệnh trong $1 lệnh RPC đều exit 1" "$problem"
}
break_one() { # thư mục, số thứ tự lệnh RPC, kiểu hỏng, mode; ghi mã thoát vào file code
  local got=0 fault='echo "Error: x" >&2; exit 1'
  if [ "$3" = garbage ]; then fault='echo null; exit 0'; fi
  make_wrapper "$1"; printf 'if [ "$n" = %d ]; then %s; fi\n' "$2" "$fault" > "$1/stub.sh"
  env PATH="$1:$PATH" SEPOLIA_RPC_URL="$RPC" EXPECTED_CHAIN_ID=31337 DEPLOYER_ADDRESS="$D" ALICE="$A" BOB="$B" \
    CHARLIE="$C" DAVID="$V" GOV_TOKEN="$GOV_TOKEN" GOV_VOTE="$GOV_VOTE" bash "$TARGET" "$4" > /dev/null 2>&1 || got=$?
  # Lỗi phải do đúng lệnh bị làm hỏng: nếu chưa tới lệnh đó thì lượt này không chứng minh được gì.
  if [ "$(grep -cv '^to-check-sum-address ' "$1/argv.log")" -lt "$2" ]; then got="chưa tới lệnh $2"; fi
  echo "$got" > "$1/code.tmp"; mv "$1/code.tmp" "$1/code"
}
report() { # mô tả, lỗi (rỗng = đạt)
  if [ -z "$2" ]; then passed=$((passed + 1)); echo "ĐẠT   $1"; else failed=$((failed + 1)); echo "HỎNG  $1: $2"; fi
}
one_rpc() { report "$1: đúng 1 lệnh RPC" "$([ "$rpc_calls" = 1 ] || echo "có $rpc_calls")"; }
tx() { cast send "$@" --unlocked --rpc-url "$RPC" > /dev/null; }
eth() { cast rpc anvil_setBalance "$1" "$(cast to-hex "$2")" --rpc-url "$RPC" > /dev/null; }
address_at() { cast compute-address "$D" --nonce "$1" | awk '{print $NF}'; }
deploy() {
  EXPECTED_CHAIN_ID=31337 TOKEN_RECIPIENT="$D" PROPOSAL_THRESHOLD_GOV=1000 QUORUM_BPS=1000 \
    VOTING_DELAY_BLOCKS=15 VOTING_PERIOD_BLOCKS=7200 forge script script/Deploy.s.sol:Deploy \
    --rpc-url "$RPC" --broadcast --slow --unlocked --sender "$D" > "$TMP/deploy.log" 2>&1 \
    || { tail -n 20 "$TMP/deploy.log"; return 1; }
}
started=$SECONDS
echo "$(forge --version | head -n 1); $(cast --version | head -n 1); $(anvil --version | head -n 1)"

echo "== 1. Mã nguồn: không có lệnh ghi =="
report "script không chứa lệnh ký/gửi" \
  "$(grep -nE 'cast +send|--account|--private-key|--broadcast|--unlocked|--keystore|--mnemonic|cast +wallet|forge +(script|create)' "$TARGET" || true)"
report "không đưa URL vào đối số" "$(grep -nE -- '--rpc-url|--fork-url' "$TARGET" || true)"

echo "== 2. Cấu hình sai: exit 2, chưa gọi RPC =="
check "không có mode" 2 "Cách dùng" ""
check "mode lạ" 2 "Cách dùng" "deploy"
for name in SEPOLIA_RPC_URL DEPLOYER_ADDRESS ALICE BOB CHARLIE DAVID; do
  check "preflight thiếu $name" 2 "thiếu biến môi trường $name" preflight "$name="
done
check "post-deploy thiếu GOV_TOKEN" 2 "thiếu biến môi trường GOV_TOKEN" post-deploy "GOV_VOTE=$A"
check "post-deploy thiếu GOV_VOTE" 2 "thiếu biến môi trường GOV_VOTE" post-deploy "GOV_TOKEN=$A"
check "distribution thiếu GOV_TOKEN" 2 "thiếu biến môi trường GOV_TOKEN" distribution
check "chain ngoài allowlist" 2 "EXPECTED_CHAIN_ID" preflight EXPECTED_CHAIN_ID=1
check "chain 11155111 với URL http" 2 "https" preflight EXPECTED_CHAIN_ID=11155111 "SEPOLIA_RPC_URL=$RPC/?key=$SECRET"
check "chain 31337 với URL không phải loopback" 2 "loopback" preflight "SEPOLIA_RPC_URL=https://rpc.invalid/v3/$SECRET"
check "loopback giả qua userinfo" 2 "loopback" preflight "SEPOLIA_RPC_URL=http://127.0.0.1:8549@rpc.invalid/$SECRET"
check "địa chỉ thiếu ký tự" 2 "ALICE không phải địa chỉ" preflight "ALICE=${A%?}"
check "địa chỉ sai checksum" 2 "BOB sai checksum" preflight "BOB=${B/3C44/3c44}"

echo "== 3. Sai mạng và RPC hỏng =="
with_stub 'echo 31337; exit 0' "expected 11155111, endpoint trả 31337" 1 "expected 11155111, actual 31337" preflight \
  EXPECTED_CHAIN_ID=11155111 "SEPOLIA_RPC_URL=https://rpc.invalid/v3/$SECRET"
one_rpc "expected 11155111, endpoint trả 31337"
start_anvil --chain-id 11155111
check "expected 31337, Anvil mang chain ID 11155111" 1 "expected 31337, actual 11155111" preflight
one_rpc "expected 31337, Anvil mang chain ID 11155111"
stop_anvil
check "RPC không trả lời, khóa trong query" 1 "<RPC>" preflight "SEPOLIA_RPC_URL=http://127.0.0.1:$PORT?key=$SECRET"
check "RPC không trả lời, khóa trong path" 1 "<RPC>" preflight "SEPOLIA_RPC_URL=http://localhost:$PORT/v3/$SECRET"
with_stub "echo 'Error: HTTP error 401 with body: invalid key $SECRET' >&2; exit 1" \
  "máy chủ lặp lại khóa trong lỗi 401" 1 "lỗi HTTP 401" preflight
with_stub "echo 'Error: khóa $SECRET bị từ chối' >&2; exit 1" "lỗi lạ có chứa khóa" 1 "không in nguyên văn" preflight
with_stub "echo '$SECRET'; exit 0" "chain ID trả về là chuỗi lạ" 1 "không phải số nguyên" preflight
report "redact thay URL thành <RPC>" "$(
  eval "$(sed -n '/^redact() {/,/^}/p' "$TARGET")"
  SEPOLIA_RPC_URL="https://h/a'b)$SECRET"
  got="$(redact "x $SEPOLIA_RPC_URL y http://h:1/?k=$SECRET z")"
  [ "$got" = "x <RPC> y <RPC> z" ] || echo "kết quả sai"
)"

echo "== 4. preflight trên Anvil mới =="
start_anvil
dead="SEPOLIA_RPC_URL=http://127.0.0.1:1/$SECRET"
check "FOUNDRY_ETH_RPC_URL không đổi được RPC" 1 "không kết nối được" preflight "$dead" "FOUNDRY_ETH_RPC_URL=$RPC"
check "DAPP_ETH_RPC_URL không đổi được RPC" 1 "không kết nối được" preflight "$dead" "DAPP_ETH_RPC_URL=$RPC"
check "bỏ qua proxy, timeout và cờ chứng chỉ của shell" 0 "ĐẠT" preflight HTTP_PROXY=http://127.0.0.1:1 \
  ALL_PROXY=http://127.0.0.1:1 ETH_RPC_TIMEOUT=abc FOUNDRY_ETH_RPC_ACCEPT_INVALID_CERTS=true TMPDIR=/khong-ton-tai
check "shell cha bật xtrace" 0 "ĐẠT" preflight SHELLOPTS=xtrace "SEPOLIA_RPC_URL=$RPC/?key=$SECRET"
break_each_rpc 12 preflight
check "Anvil mới" 0 "ĐẠT" preflight
check "người nhận trùng nhau" 1 "DAVID trùng ALICE" preflight "DAVID=$A"
check "người nhận trùng deployer, khác kiểu chữ" 1 "ALICE trùng DEPLOYER_ADDRESS" preflight "ALICE=${D,,}"
check "người nhận là 0x0" 1 "BOB là địa chỉ 0x0" preflight BOB=0x0000000000000000000000000000000000000000
eth "$D" 9999999999999999; check "deployer dưới 0.01 ETH" 1 "cần ít nhất 0.01" preflight
eth "$D" 10000000000000000; check "deployer đúng 0.01 ETH" 0 "nên có từ 0.03" preflight
eth "$D" 30000000000000000; check "deployer đúng 0.03 ETH" 0 "DEPLOYER_ADDRESS có 0.03 ETH" preflight
eth "$D" 10000000000000000000000
eth "$C" 4999999999999999; check "người nhận ít ETH" 0 "CHARLIE có 0.004999999999999999 ETH" preflight
eth "$C" 10000000000000000000000
cast rpc anvil_setCode "$V" "0xef0100${A#0x}" --rpc-url "$RPC" > /dev/null
check "người nhận bật EIP-7702" 1 "EIP-7702" preflight
cast rpc anvil_setCode "$V" 0x --rpc-url "$RPC" > /dev/null

echo "== 5. post-deploy và phân phối dở dang =="
nonce="$(cast nonce "$D" --rpc-url "$RPC")"
deploy; GOV_TOKEN="$(address_at "$nonce")" GOV_VOTE="$(address_at $((nonce + 1)))"
deploy; other_vote="$(address_at $((nonce + 3)))"
check "ngay sau deploy" 0 "ĐẠT" post-deploy
break_each_rpc "$rpc_calls" post-deploy
with_stub 'if [ "$3" = "name()(string)" ]; then echo "\"Token khác\""; exit 0; fi' \
  "token sai tên" 1 'GovToken.name khác "GovVote Token"' post-deploy
check "ngay sau deploy, chưa chuyển GOV" 3 "còn 4 ví" distribution
check "preflight báo đã deploy" 0 "đã deploy rồi?" preflight
check "người nhận là GovToken" 1 "BOB $GOV_TOKEN là contract" preflight "BOB=$GOV_TOKEN"
check "GOV_VOTE của bộ deploy khác" 1 "khác GOV_TOKEN" post-deploy "GOV_VOTE=$other_vote"
check "GOV_VOTE không có code" 1 "không có code" post-deploy "GOV_VOTE=$STRANGER"
check "đảo GOV_TOKEN và GOV_VOTE" 1 "mong đợi 6846 B" post-deploy "GOV_TOKEN=$GOV_VOTE" "GOV_VOTE=$GOV_TOKEN"
tx "$GOV_TOKEN" "transfer(address,uint256)" "$A" 400000000000000000000000 --from "$D"
check "mới chuyển Alice" 3 "còn 3 ví" distribution
tx "$GOV_TOKEN" "transfer(address,uint256)" "$STRANGER" 250000000000000000000000 --from "$D"
check "phần của Bob đi nhầm địa chỉ" 1 "GOV nằm ở địa chỉ khác" distribution

echo "== 6. Chain demo đầy đủ từ prepare-chain.sh =="
start_anvil
RPC_URL="$RPC" ENV_OUT="$TMP/frontend.env" CHAIN_DIAGNOSTICS_DIR="$TMP/diagnostics" \
  bash scripts/ci/prepare-chain.sh > "$TMP/prepare.log" 2>&1 || { tail -n 20 "$TMP/prepare.log"; exit 1; }
GOV_TOKEN="$(sed -n 's/^VITE_GOV_TOKEN=//p' "$TMP/frontend.env")" GOV_VOTE="$(sed -n 's/^VITE_GOV_VOTE=//p' "$TMP/frontend.env")"
check "đã chia đủ và tự delegate" 0 "ALICE tự delegate, getVotes = 400000 GOV" distribution
break_each_rpc "$rpc_calls" distribution
with_stub 'if [ "$3" = "getVotes(address)(uint256)" ]; then echo 0; exit 0; fi' \
  "đã tự delegate nhưng getVotes bằng 0" 1 "ALICE tự delegate nhưng getVotes = 0 GOV" distribution
check "đã chia đủ, URL có khóa" 0 "ĐẠT" distribution "SEPOLIA_RPC_URL=$RPC/?key=$SECRET"
check "post-deploy sau khi đã chia thì báo lệch" 1 "GOV của DEPLOYER_ADDRESS = 0" post-deploy
tx "$GOV_TOKEN" "delegate(address)" 0x0000000000000000000000000000000000000000 --from "$C"
check "một ví chưa delegate" 0 "CHARLIE chưa delegate" distribution
tx "$GOV_TOKEN" "delegate(address)" "$A" --from "$V"
check "một ví delegate cho người khác" 1 "DAVID delegate sang địa chỉ khác" distribution
tx "$GOV_TOKEN" "delegate(address)" "$V" --from "$V"
tx "$GOV_TOKEN" "transfer(address,uint256)" "$B" 1 --from "$A"
check "số dư lệch 1 wei" 1 "SAI SỐ LƯỢNG BOB" distribution
check "số dư lệch, URL có khóa" 1 "SAI SỐ LƯỢNG ALICE" distribution "SEPOLIA_RPC_URL=$RPC/?key=$SECRET"

echo "== 7. Rò rỉ và lệnh đã gọi =="
report "đối số cast không chứa khóa hay URL" "$(grep -qE "$SECRET|://" "$ALL_ARGV" && echo "có URL trong đối số" || true)"
report "cast chỉ nhận lệnh chỉ đọc" \
  "$(grep -vE '^(chain-id|balance|nonce|code|call|to-check-sum-address)( |$)' "$ALL_ARGV" | head -n 3 || true)"
# PWD, OLDPWD, SHLVL, _ do bash của file bọc tự thêm.
report "cast chỉ thấy các biến đã cho phép" "$(grep -vE '^(certs|dir)=' "$ENV_LOG" | sort -u \
  | grep -vxE 'PATH|HOME|PWD|OLDPWD|SHLVL|_|ETH_RPC_URL|ETH_RPC_TIMEOUT|FOUNDRY_(DISABLE_NIGHTLY_WARNING|ETH_RPC_ACCEPT_INVALID_CERTS|ETH_RPC_CURL)' || true)"
report "cast luôn kiểm chứng chỉ TLS" "$(grep '^certs=' "$ENV_LOG" | grep -vx 'certs=false' | sort -u || true)"
report "cast luôn chạy trong thư mục rỗng" "$(grep '^dir=' "$ENV_LOG" | grep -vx 'dir=1' | sort -u || true)"
if command -v shellcheck > /dev/null; then
  report "shellcheck" "$(shellcheck "$TARGET" "$0" 2>&1 || true)"
else echo "BỎ QUA shellcheck: máy không có, không cài thêm"; fi
stop_anvil

echo
echo "Kết quả: $passed đạt, $failed hỏng, $((SECONDS - started)) giây."
[ "$failed" -eq 0 ]
