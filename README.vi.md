# GovVote

[English](README.md) | **[Dùng thử](https://govvote.pages.dev)** | [Nhật ký phiên bản](CHANGELOG.md)

[![CI](https://github.com/tienmanh28/GovVote/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/tienmanh28/GovVote/actions/workflows/ci.yml) [![Release](https://img.shields.io/github/v/release/tienmanh28/GovVote)](https://github.com/tienmanh28/GovVote/releases)

GovVote là một dApp (ứng dụng phi tập trung) bỏ phiếu DAO on-chain (trên chuỗi) cho các chain EVM. Bỏ phiếu theo kiểu token-weighted (trọng số theo lượng token), và voting power (quyền biểu quyết) được đọc từ snapshot (ảnh chụp trạng thái) theo số block (OpenZeppelin `ERC20Votes`). Không có owner (chủ sở hữu có đặc quyền), không có execute (thực thi proposal), và mọi tham số cấu hình đều `immutable` (không đổi được) sau khi deploy.

## Đang chạy trên Sepolia

Đã deploy ngày 23/12/2026 lên Sepolia, một testnet (mạng thử nghiệm) công khai của Ethereum. Source code của cả hai contract đã được verify (đối chiếu với bytecode) trên Etherscan:

- GovToken: [`0x6eC40B4f56E41CB3Ea7fD41B5aB1D932F0Dd7156`](https://sepolia.etherscan.io/address/0x6eC40B4f56E41CB3Ea7fD41B5aB1D932F0Dd7156#code)
- GovVote: [`0x62c7D0dF010300Da78FAc5a96b7CCC8ea7EBC636`](https://sepolia.etherscan.io/address/0x62c7D0dF010300Da78FAc5a96b7CCC8ea7EBC636#code)

Web: **<https://govvote.pages.dev>**. Xem và xác minh kết quả không cần ví.

Hai vòng bỏ phiếu trọn vẹn đã chạy ở đó bằng MetaMask thật, ngày 23–24/12/2026, với bốn ví demo của tác giả:

| Proposal | For | Against | Tham gia / quorum | Kết quả | Tự kiểm tra |
|---|---:|---:|---:|---|---|
| #1 | 200.000 | 650.000 | 850.000 / 100.000 | **Defeated**: đủ quorum nhưng phản đối nhiều hơn | [Verify #1](https://govvote.pages.dev/#/verify/1) |
| #2 | 600.000 | 250.000 | 850.000 / 100.000 | **Succeeded** | [Verify #2](https://govvote.pages.dev/#/verify/2) |

Trang verify đếm lại từng phiếu từ event (nhật ký on-chain) rồi so tổng với storage của contract. Mọi giao dịch được liệt kê ở [docs/acceptance-sepolia.md](docs/acceptance-sepolia.md); quá trình deploy, gas và sự cố hết gas ở [docs/sepolia-deployment.md](docs/sepolia-deployment.md).

## Trạng thái

- Profile hỗ trợ **Anvil (31337)** và **Sepolia (11155111)**. Test tự động dùng Anvil cục bộ cô lập; Sepolia được kiểm tay bằng MetaMask thật và bằng CLI verify.
- **Contract chỉ deploy trên Sepolia.** Chưa có trên mainnet hay mạng nào khác. Frontend chạy trên Cloudflare Pages.
- **Chưa có audit (kiểm toán bảo mật) độc lập.** Đây là dự án học tập; token GOV không có giá trị tiền thật.

## Chain được hỗ trợ

CLI và frontend dùng chung [shared/chains.ts](shared/chains.ts). Mainnet (1) và mọi ID khác bị từ chối tường minh trước các phép đọc RPC tiếp theo.

| Chain | Confirmations mặc định | Explorer | Nhãn deployment evidence |
|---|---|---|---|
| Anvil, 31337 (mặc định) | 12 | không có | `LOCAL_DEPLOYMENT_EVIDENCE` |
| Sepolia, 11155111 | 64 | [Sepolia Etherscan](https://sepolia.etherscan.io) | `PUBLIC_TESTNET_DEPLOYMENT_EVIDENCE` |

64 là chính sách khoảng lùi thận trọng hơn trên public testnet, không bảo đảm finality (tính cuối cùng). Verify Sepolia có thể trễ khoảng 13 phút (64 × 12 giây = 768 giây, chỉ ước tính). Hai nhãn chỉ mô tả việc đối chiếu bytecode, token liên kết và event/storage qua RPC; không chứng nhận nguồn gốc, audit hoặc source verification trên Etherscan. Xem [threat model](docs/threat-model.md).

Chọn `VITE_CHAIN_ID` cho frontend, `GOV_CHAIN_ID` cho cả hai chế độ CLI; mặc định đều là 31337. Sepolia bắt buộc có `VITE_RPC_URL` / `GOV_RPC_URL` tường minh và địa chỉ contract đúng; không tự chọn endpoint RPC công khai; bản web đang chạy được build với một RPC công khai không cần khóa. Strict CLI cho phép `GOV_CONFIRMATIONS` ghi đè mặc định; legacy tally dùng mặc định của profile. Link explorer chỉ hiện khi profile có explorer. `Deploy.s.sol` chỉ nhận Anvil và Sepolia; `SeedDemo.s.sol` chỉ chạy local. Contract đã có trên Sepolia nhưng **CHƯA audit**.

## Ảnh màn hình

Chụp trên web đang chạy với dữ liệu Sepolia thật: danh sách proposal (đề xuất), rồi trang verify trên máy tính và trên iPhone.

<p>
  <img src="docs/screenshots/sepolia-list-desktop.webp" alt="Danh sách proposal, một cái Succeeded và một cái Defeated" width="720">
</p>
<p>
  <img src="docs/screenshots/sepolia-verify-desktop.webp" alt="Trang verify hiện VERIFIED và số phiếu khớp nhau" width="520">
  <img src="docs/screenshots/sepolia-verify-phone.webp" alt="Trang verify trên iPhone" width="190">
</p>

Mọi màu lấy từ biến CSS trong [theme.css](frontend/src/styles/theme.css). [themeContrast.test.ts](frontend/tests/themeContrast.test.ts) sẽ báo lỗi nếu một cặp chữ và nền trong theme có độ tương phản dưới 4,5:1, mức AA của WCAG (tiêu chuẩn dễ đọc cho web).

## Kiến trúc

```mermaid
flowchart LR
  Voter(("Voter")) --> FE["frontend<br/>React + wagmi + viem"]
  FE -->|"yêu cầu ký"| Wallet["MetaMask<br/>injected provider"]
  FE -->|"read-only"| ReadRPC["RPC đọc được cấu hình<br/>primary / fallback"]
  Wallet -->|"signed transactions"| WalletRPC["RPC mạng của MetaMask"]
  subgraph chain["EVM profiles: Anvil 31337 / Sepolia 11155111<br/>Contract đã chạy trên Sepolia"]
    GT["GovToken<br/>cung cố định, không owner"]
    GV["GovVote<br/>propose / castVote / state"]
    GV -->|"past votes / supply"| GT
  end
  ReadRPC --> GT
  ReadRPC --> GV
  WalletRPC --> GT
  WalletRPC --> GV
  CLI["scripts/verify<br/>read-only"] --> ReadRPC
```

Frontend đọc trạng thái contract và gửi giao dịch của người dùng qua injected wallet (ví nhúng sẵn trong trình duyệt, như MetaMask). CLI verify chỉ đọc: nó tính lại từng tally (tổng phiếu) từ event `VoteCast` rồi so với storage (dữ liệu lưu trong contract) tại cùng một block.

Trạng thái proposal được tính từ `block.number` mỗi lần gọi, không lưu trong storage:

```mermaid
stateDiagram-v2
  [*] --> Pending: propose()
  Pending --> Active: block.number > snapshotBlock
  Active --> Succeeded: block.number > deadlineBlock, For + Against >= quorum, For > Against
  Active --> Defeated: block.number > deadlineBlock, các trường hợp còn lại
  Succeeded --> [*]
  Defeated --> [*]
```

## Cách hoạt động

1. **Delegate (ủy quyền biểu quyết).** Chỉ giữ GOV thì chưa đủ: người giữ phải `delegate` (cho chính mình hoặc người khác) mới có voting power.
2. **Propose (tạo đề xuất).** Ai có voting power tại `block.number - 1` từ `proposalThreshold` trở lên thì được tạo proposal (title 1–100 byte, description tối đa 1.000 byte).
3. **Snapshot.** `snapshotBlock = block tạo proposal + votingDelayBlocks`. Trọng số phiếu là `getPastVotes(voter, snapshotBlock)`. Token hoặc delegation đến sau snapshot không được tính.
4. **Vote (bỏ phiếu).** Nhận phiếu khi `snapshotBlock < block.number <= deadlineBlock`, với `deadlineBlock = snapshotBlock + votingPeriodBlocks`. Mỗi địa chỉ một phiếu (For hoặc Against; không có Abstain).
5. **Kết quả.** Quorum (ngưỡng tham gia tối thiểu) là `ceil(totalSupplyAtSnapshot × quorumBps / 10000)`, làm tròn lên, và đo trên For + Against. Proposal chỉ Succeeded khi đạt quorum **và** For > Against. Hòa thì Defeated.

## Tech stack (công nghệ sử dụng)

| Mảng | Công cụ (phiên bản ghim trong repo) |
|---|---|
| Contract | Solidity 0.8.28 (EVM `cancun`, optimizer 200 runs), Foundry, OpenZeppelin Contracts v5.6.1, forge-std v1.17.0 |
| Frontend | React 19.3.1, wagmi 3.7.9, viem 2.58.10, TanStack Query 5.105.0, Vite 8.3.8, Tailwind CSS 4.3.3, TypeScript 7.0.2 |
| CLI verify | Node.js ≥ 24, viem 2.58.10, tsx 4.23.15, TypeScript 7.0.2 |
| Test | forge test, Vitest 5.0.5, Node test runner (CLI), Playwright 1.64.1 |

Phiên bản npm được ghim chính xác trong `package.json` (không dùng `^` hay `~`).

## Quick start (chạy nhanh trên Anvil cục bộ)

Cần có: Foundry, Node.js 24+, git kèm submodule (`git submodule update --init --recursive`).

**1. Build và test contract**

```bash
forge build
forge test -vv
forge snapshot --check --fuzz-seed 0x1 --threads 1   # báo cáo gas; cùng seed, số luồng và phiên bản công cụ như CI
```

Fuzz chạy song song nên gas phụ thuộc cả seed lẫn số luồng. Chỉ so sánh `.gas-snapshot` khi cùng seed, số luồng, Foundry 1.7.1 và solc 0.8.28. Tạo lại baseline bằng `forge snapshot --fuzz-seed 0x1 --threads 1`. Chỉ ghim seed và luồng cho bước snapshot; `forge test` vẫn fuzz với đầu vào ngẫu nhiên. Các số này đo theo luật gas trước bản nâng cấp Glamsterdam, nên hiện nay deploy và ghi storage mới trên Sepolia tốn gas hơn.

**2. Chạy Anvil** (ở terminal riêng; output khởi động có in key test nên được bỏ đi)

```bash
anvil --port 8545 > /dev/null 2>&1
```

**3. Deploy và seed (nạp dữ liệu demo).** Giao dịch được ký bằng `--unlocked --sender`: account 0 của Anvil đã được mở khóa sẵn, nên không có private key trong lệnh hay file nào.

```bash
EXPECTED_CHAIN_ID=31337 TOKEN_RECIPIENT=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266 \
PROPOSAL_THRESHOLD_GOV=1000 QUORUM_BPS=1000 VOTING_DELAY_BLOCKS=15 VOTING_PERIOD_BLOCKS=7200 \
  forge script script/Deploy.s.sol:Deploy --rpc-url http://127.0.0.1:8545 \
  --broadcast --unlocked --sender 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266

EXPECTED_CHAIN_ID=31337 GOV_TOKEN=<địa chỉ GovToken trong log deploy> \
DEMO_ALICE=0x70997970C51812dc3A010C7d01b50e0d17dc79C8 \
DEMO_BOB=0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC \
DEMO_CHARLIE=0x90F79bf6EB2c4f870365E785982E1f101E93b906 \
DEMO_DAVID=0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65 \
  forge script script/SeedDemo.s.sol:SeedDemo --rpc-url http://127.0.0.1:8545 \
  --broadcast --unlocked --sender 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
```

Toàn bộ vòng đời demo (delegate, propose, đào block, vote) nằm ở [docs/phase1-demo-report.md](docs/phase1-demo-report.md), mục 5 và 6b. Lần deploy Sepolia đã ký bằng keystore (file khóa được mã hóa) của Foundry (`cast wallet import ... --interactive`); không bao giờ đưa private key trực tiếp vào dòng lệnh.

**4. Chạy frontend**

```bash
cd frontend
npm ci --ignore-scripts
cp .env.example .env.local   # rồi điền VITE_GOV_VOTE và VITE_GOV_TOKEN từ log deploy
npm run sync-abi             # sinh lại src/abi/*.ts từ output của forge build
npm run dev
```

**5. Tự kiểm tally** (chỉ đọc, không cần ví)

```bash
cd scripts/verify
npm ci --ignore-scripts
GOV_VOTE=<địa chỉ GovVote> npm run verify
```

Exit code 0 là VERIFIED (khớp), 1 là MISMATCH (lệch), 2 là lỗi cấu hình hoặc RPC; strict còn trả 3 khi INCOMPLETE (chưa đủ bằng chứng). `GOV_RPC_URL` thay cho mặc định `http://127.0.0.1:8545`. Không đặt `GOV_PROPOSAL_ID` thì CLI chạy chế độ legacy tally (đếm phiếu kiểu cũ); đặt `GOV_PROPOSAL_ID` (kèm `GOV_TOKEN`) thì chạy kiểm tra strict (chặt) cho từng proposal.

## Quy trình deploy testnet (đã thực hiện 23/12/2026)

Contract đã có trên Sepolia; chạy lại lệnh deploy sẽ tạo contract mới. Với lần deploy sau, chỉ Owner làm theo [runbook Sepolia](docs/sepolia-runbook.md): chuẩn bị keystore `govvote-deployer`, kiểm chain ID 11155111, địa chỉ deployer và số dư, dry-run **không** `--broadcast`, rồi Owner xác nhận mới broadcast bằng `--account govvote-deployer`. Lệnh broadcast cần thêm `--skip-simulation` vì Foundry 1.7.1 mô phỏng theo luật gas cũ và đặt gas limit quá thấp. Không truyền private key thô qua dòng lệnh.

Sepolia bắt buộc `TOKEN_RECIPIENT` là broadcaster thực, nhận toàn bộ 1.000.000 GOV; Owner kiểm địa chỉ bằng mắt và xác nhận riêng từng giao dịch chuyển cho bốn tài khoản. SeedDemo chỉ local. Đọc lại balance/config sau từng bước. Strict verify có thể trễ khoảng 13 phút vì 64 confirmations (ước tính 12 giây/block, không bảo đảm finality).

## Testing (kiểm thử)

| Lớp | Phạm vi | Kết quả |
|---|---|---|
| Foundry unit | quy tắc GovToken và GovVote, các nhánh revert, block biên | nằm trong 53 |
| Foundry fuzz (đầu vào ngẫu nhiên) | 1.000 runs mỗi test (weight bằng past votes, biên threshold, ...) | nằm trong 53 |
| Foundry invariant (bất biến) | 256 runs, depth 50: tally, mỗi voter một phiếu, tally đóng băng sau deadline | nằm trong 53 |
| **Tổng `forge test`** | 5 suite: 53 test cũ + 1 test script (11 tình huống guard/phân phối) | **54 passed** |
| Mutation (CLI, cố ý làm hỏng code) | Bỏ bước khử log trùng trong `aggregateVotes` thì test CLI phát hiện | phát hiện được |
| Vitest (frontend) | map lỗi, bộ đếm byte, máy trạng thái giao dịch, verification core, logic RPC/session | **233 passed** (16 file) |
| Node test runner (CLI) | các ca của `scripts/verify`: log trùng, thiếu log, cửa sổ block | **37 passed** |
| Playwright (trình duyệt) | validation 53, reliability 12, final UI 3, E2E 21 | **89 passed** |

Giới hạn độ phủ đã biết: bộ invariant không thường xuyên chạm tới mọi kết quả. Trên 40 seed, chỉ 25% run có ít nhất một proposal Succeeded và 32,5% có ít nhất một proposal Defeated có phiếu. Các nhánh kết quả này được kiểm bằng unit test xác định (deterministic) thay thế. Chi tiết: [docs/phase2a-invariant-report.md](docs/phase2a-invariant-report.md).

## Bảo mật và giới hạn đã biết

Lấy từ [docs/threat-model.md](docs/threat-model.md) và ghi chép tiến độ dự án:

- **Snapshot không chặn việc mua hoặc vay GOV trước snapshot.** Token được giữ và delegate trước khi `snapshotBlock` kết thúc vẫn được tính đủ.
- **Sybil (một người dùng nhiều danh tính) và tập trung token.** Đây là token-weighted voting, không phải mỗi người một phiếu. `hasVoted` chặn theo địa chỉ, không theo người thật.
- **CLI verify tin RPC.** Nó phát hiện chỗ không nhất quán giữa log và storage, nhưng một RPC sai một cách nhất quán vẫn có thể đánh lừa nó.
- **Ví thật mới được kiểm bằng tay.** Test trình duyệt dùng ví giả được nhúng vào trang. MetaMask thật mới kiểm trên máy tính; chưa thử MetaMask trên điện thoại và ca thiếu quorum trên Sepolia. Xem [docs/acceptance-sepolia.md](docs/acceptance-sepolia.md).
- **npm audit:** frontend 0 advisory sau khi nâng wagmi 3.7.9 / connectors 8.2.2 (trước: 27, gồm 16 high và 11 moderate). Chỉ khởi tạo `injected()`; không thêm WalletConnect. Audit 0 không thay thế audit bảo mật contract hoặc QA MetaMask thật.
- Không owner, không role, không setter, không mint sau deploy. Muốn đổi quy tắc thì phải deploy contract mới.

## Cấu trúc repo

| Đường dẫn | Nội dung |
|---|---|
| `src/` | `GovToken.sol`, `GovVote.sol` |
| `test/` | unit, fuzz, invariant test, `mocks/` |
| `script/` | `Deploy.s.sol`, `SeedDemo.s.sol` |
| `frontend/` | ứng dụng React; unit test ở `tests/`, E2E ở `e2e/`, kiểm tra trình duyệt bổ sung ở `validation/` |
| `shared/verification/` | logic verification dùng chung cho frontend và CLI |
| `scripts/verify/` | CLI chỉ đọc, đối chiếu event `VoteCast` với storage |
| `docs/` | đặc tả, báo cáo, threat model, ADR, ảnh màn hình |
| `lib/` | forge-std và openzeppelin-contracts (git submodule) |

Tài liệu (phần lớn bằng tiếng Việt):

- Đặc tả: [docs/GovVote_Thiet_ke_v1.1.pdf](docs/GovVote_Thiet_ke_v1.1.pdf) (v1.1 là phiên bản bản thiết kế, không phải phiên bản sản phẩm)
- Nghiệm thu Sepolia bằng MetaMask: [docs/acceptance-sepolia.md](docs/acceptance-sepolia.md)
- Threat model (mô hình mối đe dọa): [docs/threat-model.md](docs/threat-model.md)
- ADR (ghi chép quyết định kiến trúc): [docs/adr.md](docs/adr.md)
- Báo cáo các phase: [Phase 1 demo](docs/phase1-demo-report.md), [Phase 2A invariant](docs/phase2a-invariant-report.md), [Phase 2B verify](docs/phase2b-verify-report.md), [Phase 3 frontend](docs/phase3-frontend-report.md)
- Nhật ký tiến độ: [docs/PROGRESS.md](docs/PROGRESS.md)

## Roadmap

Ý tưởng cho các phiên bản sau, chưa bắt đầu cái nào:

- Giao diện tiếng Anh
- Review bảo mật độc lập
- Timelock (khóa chờ) và thực thi on-chain, cần contract mới (2.0.0)

Cách nâng số phiên bản ghi ở [CHANGELOG](CHANGELOG.md).

## Tác giả và giấy phép

Tác giả: Lê Tiến Mạnh. Phát hành theo [giấy phép MIT](LICENSE).
