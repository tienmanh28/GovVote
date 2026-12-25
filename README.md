# GovVote

[Tiếng Việt](README.vi.md) | **[Live demo](https://govvote.pages.dev)** | [Changelog](CHANGELOG.md) (Vietnamese)

[![CI](https://github.com/tienmanh28/GovVote/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/tienmanh28/GovVote/actions/workflows/ci.yml) [![Release](https://img.shields.io/github/v/release/tienmanh28/GovVote)](https://github.com/tienmanh28/GovVote/releases)

GovVote is an on-chain DAO voting dApp for EVM chains. Voting is token-weighted, and voting power is read from a block-number snapshot (OpenZeppelin `ERC20Votes`). There is no owner, no proposal execution, and every configuration parameter is `immutable` after deploy.

## Live on Sepolia

Deployed on 23 December 2026 to Sepolia, a public Ethereum testnet. Source code for both contracts is verified on Etherscan:

- GovToken: [`0x6eC40B4f56E41CB3Ea7fD41B5aB1D932F0Dd7156`](https://sepolia.etherscan.io/address/0x6eC40B4f56E41CB3Ea7fD41B5aB1D932F0Dd7156#code)
- GovVote: [`0x62c7D0dF010300Da78FAc5a96b7CCC8ea7EBC636`](https://sepolia.etherscan.io/address/0x62c7D0dF010300Da78FAc5a96b7CCC8ea7EBC636#code)

Web app: **<https://govvote.pages.dev>**. Browsing and verifying results need no wallet.

Two complete voting rounds were run there with real MetaMask on 23–24 December 2026, using the author's four demo wallets:

| Proposal | For | Against | Turnout / quorum | Result | Check it yourself |
|---|---:|---:|---:|---|---|
| #1 | 200,000 | 650,000 | 850,000 / 100,000 | **Defeated**: quorum met, majority against | [Verify #1](https://govvote.pages.dev/#/verify/1) |
| #2 | 600,000 | 250,000 | 850,000 / 100,000 | **Succeeded** | [Verify #2](https://govvote.pages.dev/#/verify/2) |

The verify page recounts every vote from on-chain events and compares the total with contract storage. Every transaction is listed in [docs/acceptance-sepolia.md](docs/acceptance-sepolia.md); the deployment, gas and out-of-gas incident are in [docs/sepolia-deployment.md](docs/sepolia-deployment.md) (both Vietnamese).

## Status

- Chain profiles support **Anvil (31337)** and **Sepolia (11155111)**. Automated tests use isolated local Anvil; Sepolia was checked by hand with real MetaMask and with the verify CLI.
- **Contracts deployed to Sepolia only.** Not on mainnet or any other network. The frontend is hosted on Cloudflare Pages.
- **No independent security audit.** It is a learning project; the GOV token has no monetary value.

## Supported chains

The CLI and frontend share [shared/chains.ts](shared/chains.ts). Mainnet (1) and all other IDs are explicitly rejected before further RPC reads.

| Chain | Default confirmations | Explorer | Deployment evidence label |
|---|---|---|---|
| Anvil, 31337 (default) | 12 | none | `LOCAL_DEPLOYMENT_EVIDENCE` |
| Sepolia, 11155111 | 64 | [Sepolia Etherscan](https://sepolia.etherscan.io) | `PUBLIC_TESTNET_DEPLOYMENT_EVIDENCE` |

64 is a conservative public-testnet confirmation policy, not a finality guarantee. Sepolia verification may lag roughly 13 minutes (64 × 12 seconds = 768 seconds, an estimate). Both labels describe bytecode, token linkage and event/storage consistency observed through an RPC; neither certifies authenticity, audited code or Etherscan source verification. See [threat model](docs/threat-model.md).

Set `VITE_CHAIN_ID` for the frontend and `GOV_CHAIN_ID` for either CLI mode; both default to 31337. Sepolia requires an explicit `VITE_RPC_URL` / `GOV_RPC_URL` and the correct contract addresses. No public RPC endpoint is supplied automatically; the hosted site is built with a keyless public one. Strict CLI `GOV_CONFIRMATIONS` overrides the profile default; legacy tally uses the profile default. Explorer links appear only on profiles with an explorer. `Deploy.s.sol` accepts only Anvil and Sepolia; `SeedDemo.s.sol` is local-only. The contracts are on Sepolia, but they are **not audited**.

## Screenshots

Taken on the live site with real Sepolia data: the proposal list, then the verify page on a desktop and on an iPhone. The live site (1.0.0) is in Vietnamese; 2.0.0 adds an English version.

<p>
  <img src="docs/screenshots/sepolia-list-desktop.webp" alt="Proposal list with one Succeeded and one Defeated proposal" width="720">
</p>
<p>
  <img src="docs/screenshots/sepolia-verify-desktop.webp" alt="Verify page showing VERIFIED and matching vote totals" width="520">
  <img src="docs/screenshots/sepolia-verify-phone.webp" alt="Verify page on an iPhone" width="190">
</p>

Every color comes from CSS variables in [theme.css](frontend/src/styles/theme.css). [themeContrast.test.ts](frontend/tests/themeContrast.test.ts) fails if a text and background pair in that theme drops below the WCAG AA contrast ratio of 4.5:1.

## Architecture

```mermaid
flowchart LR
  Voter(("Voter")) --> FE["frontend<br/>React + wagmi + viem"]
  FE -->|"request signature"| Wallet["MetaMask<br/>injected provider"]
  FE -->|"read-only"| ReadRPC["Configured read RPC<br/>primary / fallback"]
  Wallet -->|"signed transactions"| WalletRPC["MetaMask network RPC"]
  subgraph chain["EVM profiles: Anvil 31337 / Sepolia 11155111<br/>Contracts live on Sepolia"]
    GT["GovToken<br/>fixed supply, no owner"]
    GV["GovVote<br/>propose / castVote / state"]
    GV -->|"past votes / supply"| GT
  end
  ReadRPC --> GT
  ReadRPC --> GV
  WalletRPC --> GT
  WalletRPC --> GV
  CLI["scripts/verify<br/>read-only"] --> ReadRPC
```

The frontend reads contract state and sends the user's transactions through an injected wallet. The verify CLI only reads: it rebuilds each tally from `VoteCast` events and compares it with contract storage at the same block.

Proposal state is computed from `block.number` on every call. It is never stored:

```mermaid
stateDiagram-v2
  [*] --> Pending: propose()
  Pending --> Active: block.number > snapshotBlock
  Active --> Succeeded: block.number > deadlineBlock, For + Against >= quorum, For > Against
  Active --> Defeated: block.number > deadlineBlock, otherwise
  Succeeded --> [*]
  Defeated --> [*]
```

## How it works

1. **Delegate.** Holding GOV is not enough: a holder must `delegate` (to self or someone else) to get voting power.
2. **Propose.** Anyone whose voting power at `block.number - 1` is at least `proposalThreshold` can create a proposal (title 1–100 bytes, description up to 1,000 bytes).
3. **Snapshot.** `snapshotBlock = creation block + votingDelayBlocks`. Voting weight is `getPastVotes(voter, snapshotBlock)`. Tokens or delegations that arrive after the snapshot do not count.
4. **Vote.** Accepted while `snapshotBlock < block.number <= deadlineBlock`, where `deadlineBlock = snapshotBlock + votingPeriodBlocks`. One vote per address (For or Against; there is no Abstain).
5. **Result.** Quorum is `ceil(totalSupplyAtSnapshot × quorumBps / 10000)`, rounded up, and is measured on For + Against. A proposal succeeds only if quorum is met **and** For > Against. A tie is Defeated.

## Tech stack

| Area | Tools (versions pinned in the repo) |
|---|---|
| Contracts | Solidity 0.8.28 (EVM `cancun`, optimizer 200 runs), Foundry, OpenZeppelin Contracts v5.6.1, forge-std v1.17.0 |
| Frontend | React 19.3.1, wagmi 3.7.9, viem 2.58.10, TanStack Query 5.105.0, Vite 8.3.8, Tailwind CSS 4.3.3, TypeScript 7.0.2 |
| Verify CLI | Node.js ≥ 24, viem 2.58.10, tsx 4.23.15, TypeScript 7.0.2 |
| Tests | forge test, Vitest 5.0.5, Node test runner (CLI), Playwright 1.64.1 |

npm versions are pinned exactly in `package.json` (no `^` or `~`).

## Quick start (local Anvil)

Requirements: Git, Foundry 1.7.1 (the version CI uses) and Node.js 24+.

**0. Get the code** (the libraries are git submodules, so clone with `--recurse-submodules`)

```bash
git clone --recurse-submodules https://github.com/tienmanh28/GovVote.git
cd GovVote
```

Already cloned without them? Run `git submodule update --init --recursive`. Every step below starts from the repository root.

**1. Build and test the contracts**

```bash
forge build
forge test -vv
forge snapshot --check --fuzz-seed 0x1 --threads 1   # gas report; match CI seed, threads and tool versions
```

Parallel fuzzing makes gas measurements depend on both the seed and the thread count. Compare `.gas-snapshot` only with the same seed, thread count, Foundry 1.7.1 and solc 0.8.28. Regenerate it with `forge snapshot --fuzz-seed 0x1 --threads 1`. These pins apply only to snapshots; `forge test` continues to fuzz with random inputs. These figures use gas rules from before the Glamsterdam upgrade, so deploying and writing new storage cost more on Sepolia today.

**2. Start Anvil** (in its own terminal; its startup output prints test keys, so it is discarded)

```bash
anvil --port 8545 > /dev/null 2>&1
```

**3. Deploy and seed.** Transactions are signed with `--unlocked --sender`: Anvil's account 0 is already unlocked, so no private key appears in any command or file.

```bash
EXPECTED_CHAIN_ID=31337 TOKEN_RECIPIENT=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266 \
PROPOSAL_THRESHOLD_GOV=1000 QUORUM_BPS=1000 VOTING_DELAY_BLOCKS=15 VOTING_PERIOD_BLOCKS=7200 \
  forge script script/Deploy.s.sol:Deploy --rpc-url http://127.0.0.1:8545 \
  --broadcast --unlocked --sender 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266

EXPECTED_CHAIN_ID=31337 GOV_TOKEN=<GovToken address from the deploy log> \
DEMO_ALICE=0x70997970C51812dc3A010C7d01b50e0d17dc79C8 \
DEMO_BOB=0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC \
DEMO_CHARLIE=0x90F79bf6EB2c4f870365E785982E1f101E93b906 \
DEMO_DAVID=0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65 \
  forge script script/SeedDemo.s.sol:SeedDemo --rpc-url http://127.0.0.1:8545 \
  --broadcast --unlocked --sender 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
```

The full demo lifecycle (delegate, propose, mine blocks, vote) is in [docs/phase1-demo-report.md](docs/phase1-demo-report.md), sections 5 and 6b. The Sepolia deploy was signed with a Foundry keystore (`cast wallet import ... --interactive`); a raw private key is never passed on the command line.

**4. Run the frontend**

```bash
cd frontend
npm ci --ignore-scripts
cp .env.example .env.local   # then fill VITE_GOV_VOTE and VITE_GOV_TOKEN from the deploy log
npm run sync-abi             # regenerates src/abi/*.ts from forge build output
npm run dev
```

**5. Verify the tallies independently** (read-only, no wallet needed)

The CLI only reads blocks that already have 12 confirmations, and a fresh Anvil chain is shorter than that. Mine 13 blocks first (`0xd` is 13 in hex):

```bash
cast rpc anvil_mine 0xd --rpc-url http://127.0.0.1:8545
cd scripts/verify
npm ci --ignore-scripts
GOV_VOTE=<GovVote address> npm run verify
```

Right after step 3 there are no proposals yet, so expect an empty table and `VERIFIED`. Follow the demo lifecycle linked in step 3 to get votes to check.

Exit code 0 means VERIFIED, 1 means MISMATCH, 2 means a configuration or RPC error; strict mode also returns 3 for INCOMPLETE. `GOV_RPC_URL` overrides the default `http://127.0.0.1:8545`. Without `GOV_PROPOSAL_ID` the CLI runs the legacy tally mode; setting `GOV_PROPOSAL_ID` (with `GOV_TOKEN`) runs the strict per-proposal check.

## Testnet deployment procedure (executed 23 December 2026)

The contracts are already on Sepolia; running the deploy again would create new ones. For any future deploy, follow [the Vietnamese Sepolia runbook](docs/sepolia-runbook.md) only with Owner approval: prepare the `govvote-deployer` keystore, check chain ID 11155111, deployer and balance, dry-run **without** `--broadcast`, then obtain Owner confirmation before broadcasting with `--account govvote-deployer`. The broadcast also needs `--skip-simulation`, because Foundry 1.7.1 simulates with older gas rules and sets the gas limit too low. No raw private key is passed on the command line.

Sepolia requires `TOKEN_RECIPIENT` to equal the actual broadcaster, which receives all 1,000,000 GOV; Owner later confirms each of four transfers separately. SeedDemo is local-only. Read balances/configuration back after each step. Strict verification may lag approximately 13 minutes for 64 confirmations (12-second block estimate, not a finality guarantee).

## Testing

| Layer | What it covers | Result |
|---|---|---|
| Foundry, v1 contracts | unit, fuzz (1,000 runs) and invariant tests (256 runs, depth 50) for GovToken and GovVote, plus the deploy script guards | 54 passed |
| Foundry, v2 Governor | unit 36, permissions and known limits 9, EIP-712 signatures 12, deploy script 11, fuzz 3 and invariants 3 (256 runs, depth 100) | 74 passed |
| **`forge test` total** | 11 suites | **128 passed** |
| Deploy rehearsal | [rehearse-v2.sh](scripts/ci/rehearse-v2.sh) runs the v2 runbook on Anvil: deploy, permission check, treasury payment, guardian cancel | runs in CI |
| Mutation (CLI) | Removing the log de-duplication step in `aggregateVotes` is caught by the CLI tests | detected |
| Vitest (frontend) | error mapping, byte counter, tx state machine, verification core, RPC/session logic; v2 action decoding, signed ballots, tampered-evidence cases | **344 passed** (18 files) |
| Node test runner (CLI) | `scripts/verify` cases: duplicates, missing logs, block windows, chain too short, v2 configuration errors | **41 passed** |
| Playwright (browser) | validation 53, reliability 12, final UI 3, E2E 21, E2E v2 6 | **95 passed** |

Known coverage limit of the v1 suite: it does not reach every outcome often. Over 40 seeds, only 25% of runs reached at least one Succeeded proposal and 32.5% at least one Defeated proposal with votes. Those outcome branches are covered by deterministic unit tests instead. Details: [docs/phase2a-invariant-report.md](docs/phase2a-invariant-report.md). The v2 suite fixes this: CI runs [scripts/ci/invariant-coverage.sh](scripts/ci/invariant-coverage.sh) and fails if fewer than 85% of runs reach Succeeded (measured: about 98%) or 70% reach Executed (measured: about 93%).

## Security and known limitations

From [docs/threat-model.md](docs/threat-model.md) and the project progress notes:

- **The snapshot does not stop buying or borrowing GOV before the snapshot.** Tokens held and delegated by the end of `snapshotBlock` count in full.
- **Sybil and concentration.** This is token-weighted voting, not one-person-one-vote. `hasVoted` blocks per address, not per person.
- **The verify CLI trusts its RPC.** It detects inconsistencies between logs and storage, but an RPC that is wrong in a consistent way can still mislead it.
- **Real wallet coverage is manual.** Browser tests use an injected fake wallet. Real MetaMask was checked by hand on desktop only; MetaMask mobile and a below-quorum round on Sepolia were not. See [docs/acceptance-sepolia.md](docs/acceptance-sepolia.md).
- **npm audit:** 0 frontend advisories after upgrading to wagmi 3.7.9 / connectors 8.2.2 (previously 27: 16 high, 11 moderate). Only `injected()` is instantiated; no WalletConnect added. A clean dependency audit does not replace contract security review or real MetaMask QA.
- No owner, no roles, no setters, no mint after deploy. Changing a rule means deploying a new contract.

## Repository layout

| Path | Contents |
|---|---|
| `src/` | `GovToken.sol`, `GovVote.sol` (v1, live on Sepolia); `v2/GovVoteGovernor.sol` (in development) |
| `test/` | unit, fuzz and invariant tests, `mocks/`; `v2/` for the Governor |
| `script/` | `Deploy.s.sol`, `SeedDemo.s.sol` |
| `frontend/` | React app; unit tests in `tests/`, E2E in `e2e/` (v1) and `e2e-v2/`, extra browser checks in `validation/` |
| `shared/verification/` | verification logic shared by the frontend and the CLI |
| `scripts/verify/` | read-only CLI that checks `VoteCast` events against storage |
| `docs/` | spec, reports, threat model, ADRs, screenshots |
| `lib/` | forge-std and openzeppelin-contracts (git submodules) |

Documents (mostly in Vietnamese):

- Specification: [docs/GovVote_Thiet_ke_v1.1.pdf](docs/GovVote_Thiet_ke_v1.1.pdf) (v1.1 is the design document version, not the product version)
- Sepolia acceptance with MetaMask: [docs/acceptance-sepolia.md](docs/acceptance-sepolia.md)
- Threat model: [docs/threat-model.md](docs/threat-model.md), v2: [docs/v2/threat-model.md](docs/v2/threat-model.md)
- Architecture decisions: [docs/adr.md](docs/adr.md)
- Phase reports: [Phase 1 demo](docs/phase1-demo-report.md), [Phase 2A invariants](docs/phase2a-invariant-report.md), [Phase 2B verify](docs/phase2b-verify-report.md), [Phase 3 frontend](docs/phase3-frontend-report.md)
- Progress log: [docs/PROGRESS.md](docs/PROGRESS.md)

## Roadmap

**2.0.0, in development.** The v2 contract and its tests are in `src/v2/` and `test/v2/`. The web app, verifier and CLI already support v2 and stay on v1 until `VITE_GOVERNOR` and `VITE_TIMELOCK` are set. v2 is **not deployed**; the live site still runs v1. Design: [docs/v2/design.md](docs/v2/design.md) (Vietnamese).

- On-chain execution: a passed proposal waits in a timelock, then pays from a treasury (OpenZeppelin Governor and TimelockController)
- Voting by EIP-712 signature, submitted by another wallet
- Abstain votes, a 30% quorum, and a guardian that can only cancel
- Vote-history indexer with a REST API, English UI, mobile wallets, backup RPC endpoints

The contract had an [independent AI review](docs/v2/review.md) (Vietnamese): no Critical, High or Medium findings. That is not an audit, and no audit is planned for 2.0.0.

How version numbers go up is described in the [changelog](CHANGELOG.md).

## Author and license

Author: Lê Tiến Mạnh. Released under the [MIT License](LICENSE).
