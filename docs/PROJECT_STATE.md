# PROJECT_STATE: trạng thái GovVote

> Quy tắc làm việc: `AGENTS.md`. Nhật ký chi tiết từng bước: `docs/PROGRESS.md` (dài, các mục số 1–6 ở cuối đã cũ từ 14/11).
> File này chỉ giữ Snapshot ngắn và Timeline. Test và git là sự thật; nếu lệch, tin git/CI rồi sửa file này.

## Snapshot (đo ngày 26/12/2026, tối đa 40 dòng)

- **Đang làm 2.0.0** theo [v2/design.md](v2/design.md). Bước 1 tới 6 đã merge (PR #20 tới #23); indexer, API và lịch sử phiếu ở nhánh `feat/v2-indexer`. Contract v2 và indexer chưa deploy, chưa audit.
- **Phiên bản sản phẩm: 1.0.0**, đặt trong `frontend/package.json` và `scripts/verify/package.json`; quy tắc nâng số ở `CHANGELOG.md`. "v1.1" là phiên bản bản thiết kế.
- main = `29482aa` (merge PR #23) khi mở nhánh này. Kiểm bằng `git rev-parse origin/main`.
- CI trên main: xem lượt mới nhất bằng `gh run list --branch main`.
- Số test chuẩn: Forge 128 (v1 54, v2 74), Vitest 396, CLI 41, Playwright 104 (v1: 53 + 13 + 3 + 23; v2: 12), indexer 17 và 1 test Anvil.
- Bytecode chuẩn (`forge build --sizes`): GovToken 6.846 B, GovVote 4.603 B runtime (v1, đóng băng). GovVoteGovernor 20.867 B, giới hạn 24.576 B.
- **Sepolia: đã deploy 23/12/2026** từ `9b0a131`. Bằng chứng: [sepolia-deployment.md](sepolia-deployment.md).
  - GovToken `0x6eC40B4f56E41CB3Ea7fD41B5aB1D932F0Dd7156`, GovVote `0x62c7D0dF010300Da78FAc5a96b7CCC8ea7EBC636`; Owner xác nhận cả hai "Verified" trên Etherscan.
  - Đã phân phối đủ 1.000.000 GOV cho 4 ví demo; deployer `0xC93A6A367C209E86491EaFA3B41b3C8436C72B8E` còn 0 GOV.
  - `check-state.sh distribution` ĐẠT. `post-deploy` giờ báo lỗi là bình thường vì đã phân phối.
  - 23/12/2026: 4 ví demo đã tự delegate, proposal #1 Defeated và #2 Succeeded, cả hai VERIFIED. CHƯA audit.
- Deploy lên mạng đã có Glamsterdam bằng Foundry 1.7.1 phải thêm `--skip-simulation`, nếu không sẽ hết gas.
- Giao diện: design system tím đêm trong `frontend/src/styles/theme.css`. Đổi màu chỉ sửa file này, không viết màu trực tiếp trong component.
- Cloudflare Pages: https://govvote.pages.dev, chỉ đổi khi nhánh `production` đổi (Owner đã chuyển 25/12/2026); `main` chỉ tạo bản Preview. MetaMask thật (F1): đã chạy trên máy tính, kết quả và các ca chưa kiểm ở [acceptance-sepolia.md](acceptance-sepolia.md).
- Trang Verify tự chạy khi mở (`VerifyProposal.tsx`); đổi confirmations thì chờ người dùng bấm.
- F1 phát hiện: mỗi block mới, trang bị thay bằng spinner nên giật. Đã sửa bằng `frontend/src/lib/heldSnapshot.ts`:
  trang chỉ vẽ ảnh chụp trọn vẹn của một block và giữ nó tới khi block mới đọc xong. Test: `frontend/validation/p3-fix-05-block-refresh.spec.ts`.
- `docs/phase3-screenshots/` là bằng chứng Phase 3 có hash trong `phase3-final-manifest.json`. Bộ e2e ghi đè thư mục này: chạy xong phải `git restore docs/phase3-screenshots`. Ảnh cho README ở `docs/screenshots/`.

### Foundry 1.7.1 riêng cho dự án

Dự án và CI ghim 1.7.1. Bản 1.10.1 gộp các invariant của một contract thành 1 kết quả nên báo ít test hơn. Cài riêng, không đổi bản mặc định của máy:

- Cài một lần: `FOUNDRY_DIR="$HOME/.foundry-1.7.1" foundryup --install 1.7.1`
- Mỗi terminal: `export PATH="$HOME/.foundry-1.7.1/bin:$PATH"`, rồi `forge --version` phải ra 1.7.1.

### Bước tiếp theo (mỗi bước cần Owner duyệt)

1. Owner review và merge PR `feat/v2-indexer`; đặt `VITE_RPC_FALLBACK_URLS` theo [hosting-cloudflare.md](hosting-cloudflare.md); thử link MetaMask trên điện thoại thật.
2. Các bước sau theo mục 7 của [v2/design.md](v2/design.md); deploy indexer theo [indexer-runbook.md](indexer-runbook.md) sau khi có governor v2.
3. Theo dõi yêu cầu gỡ cảnh báo của MetaMask (link trong acceptance-sepolia.md).

### Nợ (chỉ liệt kê, chưa xử lý)

- SeedDemo treo khi dựng chain: đã giảm thiểu bằng `--slow` (PR #10); nguyên nhân bên trong Anvil chưa xác minh. Xem [ci-setup-hang-investigation.md](ci-setup-hang-investigation.md).
- Ruleset main chưa có required status checks (CI bắt buộc xanh mới được merge): chờ Owner quyết.
- Nhánh remote `docs/p4-acceptance-and-cv` còn tồn tại; worktree `/tmp/govvote-pr-f` (prunable) và nhánh local `chore/p4-r-n-handoff`, `chore/p4-r-review-handoff` cũng chưa dọn.
- Hai commit "graphify hooks" (`4a52d54`, `4a96229`) chưa được rà.

Ký/gửi giao dịch, deploy, push, merge, đổi ruleset: luôn hỏi lại Owner ở mỗi phiên.

## Timeline

> Dựng lại từ git log ngày 17/11/2026 (`git log --first-parent main`, `gh pr list --state all`).
> Ngày commit theo giờ máy; ngày merge PR theo UTC từ GitHub. Chỉ ghi điều có commit/PR/log làm bằng chứng.

| Ngày       | Sự kiện                                                                                                           | Bằng chứng                            |
| ---------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| 2026-11-09 | Phase 1: GovToken, GovVote, deploy và lifecycle trên Anvil                                                        | `738636b`                             |
| 2026-11-09 | Phase 2A: fuzz và invariant I1–I6                                                                                 | `35c1265`                             |
| 2026-11-09 | Phase 2B: script đối chiếu VoteCast với storage                                                                   | `9fe23a7`                             |
| 2026-11-12 | Phase 2C: gas snapshot, threat model, ADR                                                                         | `c9240a5`                             |
| 2026-11-14 | Phase 3: frontend React và verification dùng chung                                                                | `1013cbf`, log rerun `080a279`        |
| 2026-11-14 | AGENTS.md, CLAUDE.md, PROGRESS.md cho luân phiên Claude/Codex                                                     | `fb57293`                             |
| 2026-11-14 | P4-A2 Prettier; P4-A3 README EN + VI                                                                              | `b85364e`, `f3650ad`                  |
| 2026-11-14 | P4-C1/C2: GitHub Actions 4 job và LICENSE MIT                                                                     | `603c97f`                             |
| 2026-11-14 | Ghim `--fuzz-seed 0x1` rồi `--threads 1` cho snapshot check; CI xanh                                              | `492d268`, `fb0231e`, `97f5bf5`       |
| 2026-11-15 | PR #1 merged: siết verifier, ổn định dựng chain CI                                                                | merge `aaf77fa`                       |
| 2026-11-15 | PR #2 merged: profile chain dùng chung CLI/frontend                                                               | merge `1e8b944`                       |
| 2026-11-15 | PR #3 merged: chặn deploy sai chain, runbook Sepolia (chưa chạy)                                                  | merge `ed403e2`                       |
| 2026-11-15 | PR #4 merged: rà backlog, README, spike wagmi v3                                                                  | merge `5f22761`                       |
| 2026-11-15 | PR #5 merged: chuẩn bị Cloudflare Pages và CSP, chưa deploy                                                       | merge `022a3aa`                       |
| 2026-11-15 | PR #6 mở: wagmi v3 + npm audit, chưa merge; run pull_request tại `c0bd781` fail ở bước dựng chain (SeedDemo treo) | head `2593b36`                        |
| 2026-11-15 | PR #7 merged: gate tạo proposal theo quyền tại block trước (B4)                                                   | merge `2cc3477`, CI 43744115832       |
| 2026-11-15 | PR #8 merged: checklist MetaMask, CV, đề xuất ruleset                                                             | merge `29f02ee`, CI 43745990411       |
| 2026-11-17 | Bộ file bàn giao AI: `.claude/settings.json`, file này, chỉnh AGENTS.md và CLAUDE.md                              | nhánh `docs/ai-handoff`, xem PR       |
| 2026-11-17 | Ignore output solidity-auditor trong `.gitignore`                                                                 | nhánh `docs/ai-handoff`, xem PR       |
| 2026-11-19 | PR #6 merged: wagmi v3, npm audit về 0                                                                            | merge `252d9dd`                       |
| 2026-11-19 | PR #9 merged: bộ file bàn giao AI                                                                                 | merge `e036b4f`                       |
| 2026-12-22 | PR #10 merged: thêm `--slow` khi dựng chain demo để tránh SeedDemo treo                                           | merge `89f2f0f`, CI 51130069968       |
| 2026-12-23 | PR #11 merged: `check-state.sh` chỉ đọc và runbook Sepolia                                                        | merge `7ed395c`                       |
| 2026-12-23 | PR #12 merged: Anvil không ghi state block cũ ra đĩa                                                              | merge `9b0a131`, CI 51172706818       |
| 2026-12-23 | Owner deploy Sepolia: lần đầu hết gas, lần hai thành công; verify source và phân phối 1.000.000 GOV               | `docs/sepolia-deployment.md`          |
| 2026-12-23 | PR #13 merged: vite 8.3.8 và viem 2.58.10, npm audit về 0                                                         | merge `73cc7ff`                       |
| 2026-12-23 | PR #14 merged: bằng chứng deploy Sepolia và sự cố hết gas                                                         | merge `fd9f526`                       |
| 2026-12-23 | Giao diện tím đêm bằng design system, thêm test tương phản, dọn tài liệu                                          | PR #15, merge `093006f`               |
| 2026-12-23 | Frontend sẵn sàng cho Sepolia: polling 6 giây, favicon, nhãn trạng thái gọn trên máy tính bảng                    | PR #16, merge `2fe3caf`               |
| 2026-12-23 | Hosting Cloudflare Pages; delegate, tạo và bỏ phiếu hai proposal bằng MetaMask thật                               | `docs/acceptance-sepolia.md`          |
| 2026-12-23 | PR #17 merged: hết giật trang khi có block mới                                                                    | merge `c12de67`                       |
| 2026-12-23 | PR #18 merged: gọn giao diện điện thoại và trang xác minh                                                         | merge `592fa05`                       |
| 2026-12-24 | Hai proposal hết hạn: #1 Defeated, #2 Succeeded; phát hành v1.0.0                                                  | PR #19, merge `1de4d3b`, tag `v1.0.0` |
| 2026-12-25 | Owner duyệt thiết kế v2; contract GovVoteGovernor và 49 test                                                      | PR #20, merge `507b859`                |
| 2026-12-25 | Review độc lập v2 bằng AI; vá test, script deploy và diễn tập trên Anvil                                           | nhánh `feat/v2-deploy`, xem PR        |
| 2026-12-26 | Bước 6 v2: web hai ngôn ngữ, chọn ví EIP-6963, deep link mới, đo RPC dự phòng                                     | nhánh `feat/v2-i18n-mobile-rpc`       |
| 2026-12-26 | Đọc log theo khúc, indexer Workers + D1, API chỉ đọc, lịch sử phiếu trên web                                      | nhánh `feat/v2-indexer`               |
