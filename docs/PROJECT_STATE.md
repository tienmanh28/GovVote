# PROJECT_STATE: trạng thái GovVote

> Quy tắc làm việc: `AGENTS.md`. Nhật ký chi tiết từng bước: `docs/PROGRESS.md` (dài, các mục số 1–6 ở cuối đã cũ từ 14/11).
> File này chỉ giữ Snapshot ngắn và Timeline. Test và git là sự thật; nếu lệch, tin git/CI rồi sửa file này.

## Snapshot (đo ngày 23/12/2026, tối đa 40 dòng)

- main = origin/main = `9b0a131` (merge PR #12). PR #1 tới #12 đã merge.
- CI trên main: run [51172706818](https://github.com/tienmanh28/GovVote/actions/runs/51172706818) tại `9b0a131`, 4 job success.
- Số test chuẩn: Forge 54, Vitest 177, CLI 37, Playwright 67 (34 + 12 + 3 + 18).
- Bytecode chuẩn (`forge build --sizes`): GovToken 6.846 B, GovVote 4.603 B runtime. `src/` đóng băng, không được đổi.
- **Sepolia: đã deploy 23/12/2026** từ `9b0a131`. Bằng chứng: [sepolia-deployment.md](sepolia-deployment.md).
  - GovToken `0x6eC40B4f56E41CB3Ea7fD41B5aB1D932F0Dd7156`, GovVote `0x62c7D0dF010300Da78FAc5a96b7CCC8ea7EBC636`; Owner xác nhận cả hai "Verified" trên Etherscan.
  - Đã phân phối đủ 1.000.000 GOV cho 4 ví demo; deployer `0xC93A6A367C209E86491EaFA3B41b3C8436C72B8E` còn 0 GOV.
  - `check-state.sh distribution` ĐẠT. `post-deploy` giờ báo lỗi là bình thường vì đã phân phối.
  - Chưa ví nào delegate, chưa có proposal. CHƯA audit.
- Deploy lên mạng đã có Glamsterdam bằng Foundry 1.7.1 phải thêm `--skip-simulation`, nếu không sẽ hết gas.
- Đang mở: PR `docs/sepolia-deployment` (tài liệu này) và PR #13 `chore/security-deps` (vite, viem).
- Cloudflare: chưa deploy. MetaMask thật (F1): chưa chạy.
- Ô "xác nhận bằng mắt" trong `docs/sepolia-recipients.md`: chờ Owner.

### Foundry 1.7.1 riêng cho dự án

Dự án và CI ghim 1.7.1. Bản 1.10.1 gộp 6 invariant thành 1 kết quả nên báo 49 test thay vì 54. Cài riêng, không đổi bản mặc định của máy:

- Cài một lần: `FOUNDRY_DIR="$HOME/.foundry-1.7.1" foundryup --install 1.7.1`
- Mỗi terminal: `export PATH="$HOME/.foundry-1.7.1/bin:$PATH"`, rồi `forge --version` phải ra 1.7.1.

### Bước tiếp theo (mỗi bước cần Owner duyệt)

1. Owner review và merge hai PR đang mở.
2. UI: nhánh `feat/ui-sky-glass`.
3. C: Cloudflare Pages (`docs/hosting-cloudflare.md`), F1 (`docs/acceptance-metamask.md`) và CV. Kết quả thử RPC công khai ở [sepolia-deployment.md](sepolia-deployment.md).

### Nợ (chỉ liệt kê, chưa xử lý)

- SeedDemo treo khi dựng chain: đã giảm thiểu bằng `--slow` (PR #10); nguyên nhân bên trong Anvil chưa xác minh. Xem [ci-setup-hang-investigation.md](ci-setup-hang-investigation.md).
- Ruleset main chưa có required status checks (CI bắt buộc xanh mới được merge): chờ Owner quyết.
- Nhánh remote `docs/p4-acceptance-and-cv` còn tồn tại; worktree `/tmp/govvote-pr-f` (prunable) và nhánh local `chore/p4-r-n-handoff`, `chore/p4-r-review-handoff` cũng chưa dọn.
- Hai commit "graphify hooks" (`4a52d54`, `4a96229`) chưa được rà.

Ký/gửi giao dịch, deploy, push, merge, đổi ruleset: luôn hỏi lại Owner ở mỗi phiên.

## Timeline

> Dựng lại từ git log ngày 17/11/2026 (`git log --first-parent main`, `gh pr list --state all`).
> Ngày commit theo giờ máy; ngày merge PR theo UTC từ GitHub. Chỉ ghi điều có commit/PR/log làm bằng chứng.

| Ngày       | Sự kiện                                                                                                           | Bằng chứng                                |
| ---------- | ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| 2026-11-09 | Phase 1: GovToken, GovVote, deploy và lifecycle trên Anvil                                                        | `738636b`                                 |
| 2026-11-09 | Phase 2A: fuzz và invariant I1–I6                                                                                 | `35c1265`                                 |
| 2026-11-09 | Phase 2B: script đối chiếu VoteCast với storage                                                                   | `9fe23a7`                                 |
| 2026-11-12 | Phase 2C: gas snapshot, threat model, ADR                                                                         | `c9240a5`                                 |
| 2026-11-14 | Phase 3: frontend React và verification dùng chung                                                                | `1013cbf`, log rerun `080a279`            |
| 2026-11-14 | AGENTS.md, CLAUDE.md, PROGRESS.md cho luân phiên Claude/Codex                                                     | `fb57293`                                 |
| 2026-11-14 | P4-A2 Prettier; P4-A3 README EN + VI                                                                              | `b85364e`, `f3650ad`                      |
| 2026-11-14 | P4-C1/C2: GitHub Actions 4 job và LICENSE MIT                                                                     | `603c97f`                                 |
| 2026-11-14 | Ghim `--fuzz-seed 0x1` rồi `--threads 1` cho snapshot check; CI xanh                                              | `492d268`, `fb0231e`, `97f5bf5`           |
| 2026-11-15 | PR #1 merged: siết verifier, ổn định dựng chain CI                                                                | merge `aaf77fa`                           |
| 2026-11-15 | PR #2 merged: profile chain dùng chung CLI/frontend                                                               | merge `1e8b944`                           |
| 2026-11-15 | PR #3 merged: chặn deploy sai chain, runbook Sepolia (chưa chạy)                                                  | merge `ed403e2`                           |
| 2026-11-15 | PR #4 merged: rà backlog, README, spike wagmi v3                                                                  | merge `5f22761`                           |
| 2026-11-15 | PR #5 merged: chuẩn bị Cloudflare Pages và CSP, chưa deploy                                                       | merge `022a3aa`                           |
| 2026-11-15 | PR #6 mở: wagmi v3 + npm audit, chưa merge; run pull_request tại `c0bd781` fail ở bước dựng chain (SeedDemo treo) | head `2593b36`                            |
| 2026-11-15 | PR #7 merged: gate tạo proposal theo quyền tại block trước (B4)                                                   | merge `2cc3477`, CI 43744115832           |
| 2026-11-15 | PR #8 merged: checklist MetaMask, CV, đề xuất ruleset                                                             | merge `29f02ee`, CI 43745990411           |
| 2026-11-17 | Bộ file bàn giao AI: `.claude/settings.json`, file này, chỉnh AGENTS.md và CLAUDE.md                              | nhánh `docs/ai-handoff`, xem PR           |
| 2026-11-17 | Ignore output solidity-auditor trong `.gitignore`                                                                 | nhánh `docs/ai-handoff`, xem PR           |
| 2026-11-19 | PR #6 merged: wagmi v3, npm audit về 0                                                                            | merge `252d9dd`                           |
| 2026-11-19 | PR #9 merged: bộ file bàn giao AI                                                                                 | merge `e036b4f`                           |
| 2026-12-22 | PR #10 merged: thêm `--slow` khi dựng chain demo để tránh SeedDemo treo                                           | merge `89f2f0f`, CI 51130069968           |
| 2026-12-23 | PR #11 merged: `check-state.sh` chỉ đọc và runbook Sepolia                                                        | merge `7ed395c`                           |
| 2026-12-23 | PR #12 merged: Anvil không ghi state block cũ ra đĩa                                                              | merge `9b0a131`, CI 51172706818           |
| 2026-12-23 | Owner deploy Sepolia: lần đầu hết gas, lần hai thành công; verify source và phân phối 1.000.000 GOV               | `docs/sepolia-deployment.md`              |
