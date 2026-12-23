# GovVote — tóm tắt có bằng chứng cho CV

## Tiếng Việt

Dự án học tập dApp bỏ phiếu DAO on-chain theo đặc tả v1.1: GovToken ERC-20Votes cung cố định 1.000.000 GOV và GovVote dùng quyền lịch sử tại snapshot; quorum dựa tổng cung lịch sử, chỉ For/Against, không có execute. Contract Solidity 0.8.28/Foundry/OpenZeppelin; frontend React/TypeScript/Vite/wagmi/viem, chỉ injected MetaMask. Không tuyên bố production-ready, đã audit hoặc DAO phi tập trung.

### Số liệu từ CI mới nhất trên main tại lúc soạn

Nguồn: [run 43744115832](https://github.com/tienmanh28/GovVote/actions/runs/43744115832), ngày 15/11/2026 UTC, main **2cc3477ffd49f7d7b231e9826c091ac8c4418605**, bốn job SUCCESS. Đã đọc log từng bộ; không dùng số của PR chưa merge (#6), không cộng lượt snapshot thành test mới. Sau đó PR giao diện thêm 47 test tương phản, nên Vitest thành 224; PR frontend Sepolia thêm 4, thành 228.

| Job                                         | Thời gian job | Test thực tế                                                   |
| ------------------------------------------- | ------------- | -------------------------------------------------------------- |
| contracts (forge)                           | 46s           | 54 pass, 0 fail/skip; snapshot check riêng cũng 54 pass        |
| frontend (typecheck, format, Vitest, build) | 35s           | Vitest 177 pass / 13 files                                     |
| verify-cli (scripts/verify)                 | 31s           | 37 pass                                                        |
| e2e (Anvil + Playwright)                    | 3m13s         | 67 pass = validation 34 + reliability 12 + final UI 3 + E2E 18 |

- **Fuzz / invariant:** [foundry.toml](../foundry.toml) cấu hình 1.000 runs mỗi fuzz test, invariant 256 runs × depth 50; [báo cáo Phase 2A](phase2a-invariant-report.md) ghi 3 fuzz test và 6 invariant I1–I6. Độ sâu hữu hạn, không phải chứng minh hình thức.
- **Mutation thủ công:** [báo cáo Phase 2B](phase2b-verify-report.md), mục Mutation test: tạm bỏ dedupe `continue`, ca trùng log thất bại (tally lệch 800.000 GOV); khôi phục hash file và 9/9 test giai đoạn đó xanh. Đây là một ca mutation lịch sử của verifier, không phải mutation score toàn repo hoặc bước CI hiện hành.
- **Verify module dùng chung CLI/browser:** [shared/verification](../shared/verification) đối chiếu event/storage/state/quorum tại anchor H; EIP-1898 ghim blockHash, bounded HTTP body mặc định 5 MiB trước parse; thiếu bằng chứng không được VERIFIED. [Threat model](threat-model.md) nêu RPC có thể nói dối nhất quán và fork sau anchor chưa theo dõi.
- **Guard chain:** [Deploy.s.sol](../script/Deploy.s.sol) kiểm EXPECTED_CHAIN_ID/allowlist trước broadcast; [shared/chains.ts](../shared/chains.ts) chỉ 31337 và 11155111, mainnet bị chặn.
- **Deploy Sepolia (23/12/2026):** Owner deploy và verify source trên Etherscan cho [GovToken](https://sepolia.etherscan.io/address/0x6eC40B4f56E41CB3Ea7fD41B5aB1D932F0Dd7156#code) và [GovVote](https://sepolia.etherscan.io/address/0x62c7D0dF010300Da78FAc5a96b7CCC8ea7EBC636#code). Lần deploy đầu hết gas vì Foundry 1.7.1 mô phỏng theo luật gas trước Glamsterdam; tìm nguyên nhân từ receipt rồi deploy lại thành công. [Bằng chứng](sepolia-deployment.md). Contract CHƯA audit.
- **CSP:** [frontend/public/_headers](../frontend/public/_headers) và [test CSP](../frontend/tests/securityPolicy.test.ts) kiểm chính sách phục vụ hosting; không cho unsafe-eval/script unsafe-inline, không wildcard connect-src. Chuẩn bị hosting chưa đồng nghĩa Cloudflare thực tế đã áp header.

## English CV bullets

- Built a Solidity DAO voting dApp with fixed-supply ERC-20Votes, historical voting power, snapshot-based quorum, and a React/TypeScript frontend.
- Validated the main branch with four passing CI jobs: 54 Foundry, 228 Vitest, 37 CLI, and 67 Playwright tests on local Anvil.
- Added fuzz and stateful invariant coverage; documented a manual mutation experiment that detected duplicate-log tally inflation.
- Implemented shared CLI/browser verification of events against on-chain storage and state, with block-hash-pinned reads and bounded HTTP response parsing.
- Deployed and source-verified both contracts on the Sepolia testnet (unaudited); traced a failed first deployment to post-Glamsterdam gas repricing that the local simulator did not model, and fixed it with node-side gas estimation.
- Built a responsive UI on a CSS-variable design system, with automated WCAG AA contrast tests for its color pairs.
- Added deployment chain guards, explicit local/Sepolia chain profiles, and a tested CSP for hosting preparation; documented RPC trust limitations.

## Chờ hosting và F1 — chưa được ghi thành thành tích đã hoàn tất

- **Sepolia:** chưa ví nào delegate, chưa có proposal; không được viết là đã có người bỏ phiếu trên Sepolia.
- **Hosting:** chưa deploy frontend; hosting prep không phải deployment Cloudflare.
- **F1:** chưa nghiệm thu MetaMask thật hoặc điện thoại thật. Browser CI dùng mock EIP-1193; [checklist Owner](acceptance-metamask.md) chưa điền kết quả.
