#!/usr/bin/env bash
# Đo bao nhiêu phần trăm lượt invariant của v2 chạm tới từng kết quả, rồi so với ngưỡng tối thiểu.
# Lý do: một invariant xanh mà không bao giờ đi tới Succeeded/Executed thì gần như không kiểm được gì.
# Seed cố định, kết quả chỉ dao động vài phần nghìn và ngưỡng đặt thấp hơn hẳn, nên CI không đỏ ngẫu nhiên.
# Không cần mạng hay secret.
set -euo pipefail
cd "$(dirname "$0")/../.."

MIN_SUCCEEDED=85
MIN_DEFEATED=85
MIN_EXECUTED=70
SEEDS="${INVARIANT_COVERAGE_SEEDS:-0x1 0x2 0x3 0x4}"

mkdir -p cache
export INVARIANT_COVERAGE_FILE="cache/invariant-coverage.txt"
rm -f "$INVARIANT_COVERAGE_FILE"
for seed in $SEEDS; do
  forge test --match-contract GovVoteGovernorInvariantTest \
    --match-test invariant_J1 --fuzz-seed "$seed" > /dev/null
done

awk -v s="$MIN_SUCCEEDED" -v d="$MIN_DEFEATED" -v e="$MIN_EXECUTED" '
  { runs++; succeeded += $1; defeated += $2; executed += $3; canceled += $4 }
  END {
    if (runs == 0) { print "Không có dữ liệu độ phủ."; exit 1 }
    printf "Số lượt: %d\n", runs
    printf "Succeeded: %.1f%% (tối thiểu %d%%)\n", 100 * succeeded / runs, s
    printf "Defeated:  %.1f%% (tối thiểu %d%%)\n", 100 * defeated / runs, d
    printf "Executed:  %.1f%% (tối thiểu %d%%)\n", 100 * executed / runs, e
    printf "Canceled:  %.1f%%\n", 100 * canceled / runs
    if (100 * succeeded / runs < s || 100 * defeated / runs < d || 100 * executed / runs < e) {
      print "KHÔNG ĐẠT ngưỡng độ phủ."; exit 1
    }
    print "ĐẠT"
  }' "$INVARIANT_COVERAGE_FILE"
