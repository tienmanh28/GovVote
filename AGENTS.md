# AGENTS.md: luật chung cho mọi AI làm dự án GovVote (Claude Code, Codex)

## 1. Dự án

- GovVote: DAO voting dApp trên EVM. DAO voting on-chain bằng Solidity 0.8.28, Foundry, OpenZeppelin 5.6.1. Frontend bằng React + wagmi v2 + viem.
- Đặc tả chuẩn: `docs/GovVote_Thiet_ke_v1.1.pdf` cho v1 (đang chạy trên Sepolia), `docs/v2/design.md` cho v2 (đang làm). Khi có mâu thuẫn, đặc tả của đúng phiên bản đó thắng. Muốn đổi đặc tả phải hỏi Mạnh.
- Trạng thái hiện tại (phase, PR, số test, blocker) không ghi ở file này: xem `docs/PROJECT_STATE.md`.
- Người học: Lê Tiến Mạnh, đang học Solidity. Mục tiêu là hiểu bản chất, không copy code.

## 2. Cấu trúc thư mục

- `src/`: `GovToken.sol`, `GovVote.sol` (v1, đóng băng); `v2/GovVoteGovernor.sol` (v2).
- `test/`: `GovToken.t.sol`, `GovVote.t.sol`, `GovVoteFuzz.t.sol`, `GovVoteInvariant.t.sol`, `mocks/MockVotes.sol`; `v2/` cho Governor (dùng chung `V2TestBase.sol`).
- `script/`: `Deploy.s.sol`, `SeedDemo.s.sol` (v1, forge script); `v2/DeployV2.s.sol`, `v2/CheckV2.s.sol` (chỉ đọc), tham số cố định ở `v2/V2Config.sol`.
- `scripts/verify/`: script TypeScript đối chiếu event `VoteCast` với storage.
- `frontend/`: Vite + React + TypeScript + Tailwind; unit test ở `tests/`, E2E ở `e2e/` (v1) và `e2e-v2/`. Trang, component, logic của v2 ở `src/{pages,components,lib}/v2/`; chỉ bật khi có `VITE_GOVERNOR` và `VITE_TIMELOCK`.
- `shared/verification/`: lõi Verify dùng chung cho web và CLI. `session.ts` đọc RPC có ngân sách, `core.ts` + `runner.ts` cho v1, `governor.ts` + `governorCodec.ts` cho v2.
- `docs/`: đặc tả PDF, báo cáo từng phase, `threat-model.md`, `adr.md`, `PROJECT_STATE.md`, `PROGRESS.md`, `phase3-screenshots/`.
- `lib/`: forge-std và openzeppelin-contracts (git submodule). `.gas-snapshot` ở gốc repo.

## 3. Lệnh build / test / chạy

Contract (ở gốc repo):

- `forge build`, `forge build --sizes`, `forge test -vv`, `forge fmt --check`
- `./scripts/ci/invariant-coverage.sh`: tỷ lệ lượt invariant v2 chạm Succeeded, Defeated, Executed; dưới ngưỡng thì CI đỏ.
- `./scripts/ci/rehearse-v2.sh`: diễn tập deploy, kiểm quyền, chi quỹ và guardian hủy trên Anvil riêng (cổng 8555). Bật Anvil để đào nhiều block thì luôn thêm `--max-persisted-states 0`, nếu không nó ghi hàng GB xuống đĩa.
- `forge snapshot --check --fuzz-seed 0x1 --threads 1` (so với `.gas-snapshot`; phải cùng seed, số luồng, Foundry 1.7.1 và solc 0.8.28 như CI), `forge coverage --report summary`
- Fuzz chạy song song nên gas phụ thuộc cả seed lẫn số luồng. Chỉ ghim seed và luồng cho bước snapshot; `forge test` vẫn fuzz ngẫu nhiên. Tạo lại baseline bằng `forge snapshot --fuzz-seed 0x1 --threads 1`.

Chain local:

- Deploy bắt buộc `EXPECTED_CHAIN_ID` khớp chain thật; allowlist 31337/11155111 đồng bộ `shared/chains.ts`. Sepolia chỉ mint toàn bộ GOV cho broadcaster thực; SeedDemo chỉ local. Không tự chạy testnet.
- Lệnh local: `EXPECTED_CHAIN_ID=31337 TOKEN_RECIPIENT=<địa chỉ Anvil> forge script script/Deploy.s.sol:Deploy --rpc-url http://127.0.0.1:8545 --broadcast --unlocked --sender <địa chỉ Anvil>`; seed thêm `EXPECTED_CHAIN_ID=31337` với các biến demo như README.
- Runbook testnet: `docs/sepolia-runbook.md` (v1), `docs/v2/sepolia-runbook.md` (v2, không nạp quỹ trước khi CheckV2 đạt); dry-run không broadcast, kiểm chain/deployer/số dư, chỉ Owner xác nhận mới ký bằng `--account govvote-deployer`.
- `anvil` (mặc định: 127.0.0.1:8545, chainId 31337). Chain mất khi tắt Anvil.
- Deploy, seed, lifecycle: theo đúng lệnh ở `docs/phase1-demo-report.md` mục 5 và 6b, ký bằng `--unlocked --sender/--from`. Dựng chain đầy đủ cho E2E: `scripts/ci/prepare-chain.sh`.

Script verify:

- `cd scripts/verify && npm ci --ignore-scripts`
- `npm test`, `npm run typecheck`
- v2: `GOV_GOVERNOR=… GOV_TIMELOCK=… GOV_TOKEN=… GOV_PROPOSAL_ID=<id> npm run verify` (exit 0 = VERIFIED, 1 = MISMATCH, 2 = lỗi cấu hình hoặc RPC, 3 = chưa đủ dữ liệu)
- `GOV_VOTE=<địa chỉ GovVote> npm run verify` (exit 0 = VERIFIED, 1 = MISMATCH, 2 = lỗi cấu hình hoặc RPC)

Frontend:

- `cd frontend && npm ci --ignore-scripts`
- Sau `forge build` thì chạy `npm run sync-abi` (sinh `src/abi/*.ts`).
- `npm run dev`, `npm run build`, `npm run preview`, `npm run typecheck`, `npm test` (Vitest)
- E2E v2: sau `prepare-chain.sh` chạy thêm `./scripts/ci/prepare-v2-chain.sh`, rồi `npm run test:e2e:v2` (khoảng 3 phút). `SHOTS=<thư mục>` để lưu ảnh ba kích thước màn hình.
- E2E v1: `npm run test:e2e` (build rồi chạy Playwright), hoặc `npx vite build && npx playwright test --workers=1`. Cần Anvil đã dựng chain và `frontend/.env.local` đúng địa chỉ. Máy mới cần `npx playwright install chromium` và `sudo npx playwright install-deps chromium`.

## 4. Thứ tự đọc khi bắt đầu phiên

1. `docs/PROJECT_STATE.md` (Snapshot); `docs/PROGRESS.md` khi cần chi tiết
2. `git log --oneline -10` và `git status`
3. Đặc tả `docs/GovVote_Thiet_ke_v1.1.pdf` (mục liên quan)
4. Báo cáo và evidence của việc đang làm trong `docs/`

## 5. Luật cứng

Chép nguyên văn từ CLAUDE.md cũ:

- Trả lời bằng tiếng Việt. Giữ thuật ngữ tiếng Anh, và giải thích thuật ngữ mới bằng tiếng Việt trong ngoặc ở lần đầu xuất hiện.
- Mỗi bước theo thứ tự: nêu mục đích và liên hệ thực tế, hiển thị cây thư mục hoặc sơ đồ ngắn, viết code đầy đủ có comment, chạy lệnh kiểm chứng, rồi DỪNG chờ xác nhận.
- Không sửa test để làm test pass. Nếu test fail, giải thích nguyên nhân trước rồi mới đề xuất sửa.
- Không commit, push, hay broadcast lên testnet/mainnet khi chưa được yêu cầu rõ.
- Không ghi private key, mnemonic, API key hay RPC có khóa vào file, lệnh hoặc log. Chỉ dùng key công khai của Anvil, và chỉ ở local.
- Commit message và mô tả PR viết tiếng Việt, câu đầy đủ có khoảng trắng giữa các từ, dòng đầu không quá 72 ký tự, thân nêu lý do và bằng chứng.
- Contract v1 (`src/GovToken.sol`, `src/GovVote.sol`) đã đóng băng: không sửa. Bytecode GovToken và GovVote không được đổi (kiểm bằng `forge build --sizes`; số chuẩn ghi trong `docs/PROJECT_STATE.md`).
- Không đổi đặc tả v1: quorum 10% trên tổng cung tại snapshot, quorum đo For + Against, clock là block.number, không execute, không Abstain, không owner, không mint sau deploy.
- v2 (Mạnh duyệt 25/12/2026) chỉ gồm những gì ghi trong `docs/v2/design.md`: Governor, Timelock và quỹ, chữ ký EIP-712, Abstain, quorum 30%, guardian, indexer, hai ngôn ngữ, ví điện thoại, RPC dự phòng. Ý tưởng khác thì ghi vào mục "Để sau" của file đó.
- Contract v2 chỉ dùng OpenZeppelin 5.6.1 đang khóa trong `lib/`, không thêm thư viện Solidity khác. `src/v2/GovVoteGovernor.sol` chỉ ghép module; không chép hay viết lại thuật toán đếm phiếu, chữ ký, timelock. Runtime phải dưới 24.576 byte.
- Mọi thứ của dự án phải miễn phí: không dịch vụ trả tiền, không gói cần thẻ thanh toán.
- Quyết định bổ sung (đã chốt với người học): `InvalidConfiguration` trong constructor GovVote kiểm tra: `token != address(0)`, `1 <= quorumBps <= 10000`, `votingPeriodBlocks > 0`. Cho phép `votingDelayBlocks = 0`.
- Quyết định bổ sung (đã chốt với người học): Repo dùng git để khóa thư viện bằng submodule, nhưng không commit khi chưa được yêu cầu.
- Lệnh kiểm chứng: `forge build`, `forge test -vv`, `forge fmt --check`, `forge build --sizes`.

Bổ sung (Mạnh đã yêu cầu trong các phase trước):

- Ký giao dịch local bằng `--unlocked --sender/--from`. Khi được yêu cầu deploy testnet: dùng keystore (`cast wallet import ... --interactive`), không dùng `--private-key`.
- Không đụng Sepolia (hay mạng thật nào) khi chưa được yêu cầu rõ.
- Không đổi đặc tả khi chưa được Mạnh xác nhận. Nếu thấy mâu thuẫn với đặc tả: DỪNG và báo.
- Không nới lỏng test, invariant, assertion hay ngưỡng đã đặt trước để làm cho đạt.
- Không dùng `^` hoặc `~` cho phiên bản npm: `npm install --save-exact`. Chọn bản stable phát hành ít nhất 14 ngày (`npm view <gói> time`). Cài với `--ignore-scripts`.
- wagmi đã nâng lên v3 (PR #6 đã merge); không nâng thêm bản lớn của wagmi/viem khi Mạnh chưa quyết định.
- Constructor GovVote còn kiểm `votingDelayBlocks + votingPeriodBlocks <= uint48.max` (quyết định trong quá trình review Phase 1, xem `docs/adr.md` ADR 2).
- Không sửa file ngoài phạm vi Mạnh giao cho từng bước.
- Phiên bản: SemVer cho cả repo, luật ở đầu `CHANGELOG.md`, giống LiqSentry. Thay đổi mới ghi vào `Unreleased`. Khi Mạnh bảo ra bản mới: chuyển mục đó xuống dưới số mới, đổi `version` ở hai `package.json` (`frontend`, `scripts/verify`) và lock, thêm `docs/releases/vX.Y.Z.md`. Chỉ Mạnh tạo tag và GitHub Release; không sửa bản đã phát hành.
- Nhánh (Mạnh quyết 25/12/2026): mỗi việc một PR từ `main` mới nhất, CI xanh thì Mạnh merge luôn vào `main`. Web thật đọc nhánh `production`, chỉ đổi một lần khi cả phiên bản đã xong, đã nghiệm thu trên bản xem trước và đã có tag. AI không đẩy `production`.
- Commit chỉ khi Mạnh yêu cầu rõ (kể cả qua prompt giao việc): stage đúng từng file (không `git add -A` hay `git add .`), ghi message vào file rồi `git commit -F`, không `--amend`, không `--no-verify`. Push chỉ khi Mạnh yêu cầu rõ, push thường, không `--force`. Message kết thúc bằng trailer đồng tác giả chuẩn của công cụ đang chạy (Claude Code hoặc Codex); không tự đặt tên model hay email khác.
- Chỉ merge PR khi Mạnh ủy quyền rõ cho đúng PR đó; không đổi ruleset hay cài đặt repo; không xóa nhánh của người khác.
- Mọi lệnh `forge script` cho Deploy/SeedDemo phải kèm `EXPECTED_CHAIN_ID` đúng với mạng định chạy.
- Dừng và báo khi: lệnh lỗi hai lần liên tiếp mà không tự sửa được, cần thông tin chỉ Mạnh có, mâu thuẫn với đặc tả, hoặc cần đổi contract. Không tự đổi phạm vi.

## 6. Chuyển tay giữa hai AI

- Khi sắp hết token hoặc xong một bước: cập nhật Snapshot và Timeline trong `docs/PROJECT_STATE.md`, ghi chi tiết vào `docs/PROGRESS.md` (đã làm / đang dở / kế tiếp / lỗi đang gặp), dán kèm output `git status` và `git diff --stat`.
- Khi vào phiên mới: đọc theo thứ tự ở mục 4, đối chiếu PROGRESS.md với `git log` và kết quả test chạy thật, báo lại hiểu biết của mình. CHƯA sửa gì cho tới khi Mạnh xác nhận.
- PROGRESS.md có thể đã cũ. Test và git là sự thật: nếu mâu thuẫn thì tin test/git và sửa PROGRESS.md.
- Scratchpad và output trong chat của một phiên sẽ mất. Bằng chứng cần giữ phải ghi vào `docs/`.

## 7. Định nghĩa "xong"

Một bước chỉ được gọi là xong khi có bằng chứng: số test pass, output lệnh, tx hash, ảnh. Không tự tuyên bố. Phần chưa kiểm được thì ghi "chưa xác minh" và lý do.

## 8. Làm việc với Mạnh

- UI phải responsive: máy tính, máy tính bảng, điện thoại (kiểm 375×812, 768×1024, 1280×800).
