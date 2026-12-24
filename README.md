<div align="center">

<a href="https://0xaell.github.io/PuppySwap/">
  <img src="docs/brand/doge-banner.jpg" alt="PuppySwap — Much swap. Very DogeOS." width="100%" />
</a>

<br />

<img src="app/public/brand/doge-mark.webp" alt="PuppySwap mark" width="68" height="68" />

<h1>PuppySwap</h1>

<p><strong>Much swap. Very DogeOS.</strong></p>

<p>
  A receipt-verified decentralized exchange for the <strong>DogeOS Chikyū testnet</strong> — combining stable &amp; volatile AMM pools, ve(3,3) gauge voting, a fixed-supply DOGE treasury with protocol-owned liquidity, and a Slipstream concentrated-liquidity extension.
</p>

<p>
  <a href="https://github.com/0xAell/PuppySwap/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/0xAell/PuppySwap/ci.yml?branch=main&style=flat-square&label=CI&logo=githubactions&logoColor=111111&labelColor=FFE500" alt="CI" /></a>
  <a href="https://github.com/0xAell/PuppySwap/actions/workflows/pages.yml"><img src="https://img.shields.io/github/actions/workflow/status/0xAell/PuppySwap/pages.yml?branch=main&style=flat-square&label=Pages&logo=github&logoColor=111111&labelColor=FFE500" alt="Website" /></a>
  <a href="https://0xaell.github.io/PuppySwap/"><img src="https://img.shields.io/badge/DogeOS_Chiky%C5%AB-Chain_6281971-111111?style=flat-square&labelColor=FF1EA8&color=111111" alt="DogeOS Chikyū Chain 6281971" /></a>
  <a href="https://0xaell.github.io/PuppySwap/"><img src="https://img.shields.io/badge/App-Live_Preview-111111?style=flat-square&labelColor=00E5FF&color=111111" alt="Open PuppySwap" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-GPL--3.0_%2F_MIT-111111?style=flat-square&labelColor=FFE500&color=111111" alt="GPL-3.0 / MIT" /></a>
</p>

<p>
  <a href="https://0xaell.github.io/PuppySwap/"><strong>Launch App ↗</strong></a>
  &nbsp;·&nbsp;
  <a href="https://0xaell.github.io/PuppySwap/?series=puppy#treasury"><strong>PUPPY Treasury ↗</strong></a>
  &nbsp;·&nbsp;
  <a href="#protocol-pillars">Pillars</a>
  &nbsp;·&nbsp;
  <a href="#puppy-doge-treasury">Treasury</a>
  &nbsp;·&nbsp;
  <a href="#architecture">Architecture</a>
  &nbsp;·&nbsp;
  <a href="#quick-start">Quick Start</a>
  &nbsp;·&nbsp;
  <a href="#documentation">Docs</a>
</p>

</div>

---

## Protocol Pillars

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>Stable &amp; Volatile AMM + ve(3,3)</h3>
      Aerodrome/Velodrome v2-derived constant-product volatile pools (<code>0.30%</code> fee) and stable curves (<code>0.05%</code> fee), paired with voting escrow locks, weekly gauge voting, emission distribution, and native DOGE routing via canonical WDOGE.
    </td>
    <td width="50%" valign="top">
      <h3>PUPPY Treasury &amp; 70/30 POL</h3>
      Fixed <strong>100,000,000 PUPPY</strong> supply with zero ongoing mint authority. Protocol fees settle into test DOGE and split once: <strong>70% liquid reserve</strong> and <strong>30% protocol-owned liquidity</strong>, guarded by a 2-of-3 multisig, 48h timelock, and TWAP + EIP-712 price checks.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>Slipstream Concentrated Liquidity</h3>
      Separately deployable tick-spaced CL pools, ERC-721 position NFTs, CL gauges, quoters, and read-only <code>PuppyTickLens</code> — registered into the shared <code>FactoryRegistry</code> and <code>Voter</code> alongside legacy pools.
    </td>
    <td width="50%" valign="top">
      <h3>Receipt-Verified Client Safety</h3>
      The web client verifies its manifest, Chikyū genesis hash, router/pool wiring, and onchain deployment receipts before enabling writes. Every transaction is pre-simulated with exact bounded ERC-20 approvals and EIP-6963 multi-wallet discovery.
    </td>
  </tr>
</table>

---

## Interface Preview

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <a href="https://0xaell.github.io/PuppySwap/">
        <img src="docs/brand/screenshots/desktop.png" alt="PuppySwap desktop swap interface with Doge artwork" width="100%" />
      </a>
      <br />
      <sub><strong>Trade Desk</strong> — Native DOGE / WDOGE swaps, pool curve selector, and slippage limits.</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <a href="https://0xaell.github.io/PuppySwap/#pools">
        <img src="docs/brand/screenshots/pools.png" alt="PuppySwap liquidity pools and position management controls" width="100%" />
      </a>
      <br />
      <sub><strong>Liquidity Pools</strong> — Live reserves, voting weights, LP staking, and fee/emission claims (local integration run).</sub>
    </td>
  </tr>
</table>

<details>
<summary><strong>Mobile Preview</strong> (390px responsive layout)</summary>
<br />
<div align="center">
  <a href="https://0xaell.github.io/PuppySwap/">
    <img src="docs/brand/screenshots/mobile.png" width="300" alt="PuppySwap mobile interface with Doge artwork, network status, and swap panel" />
  </a>
</div>
</details>

---

## Using PuppySwap

> [!NOTE]
> Connect any EVM wallet (EIP-1193 / EIP-6963) on **DogeOS Chikyū Testnet** (chain ID `6281971`). The header network strip displays live deployment verification status — while rollout is in progress, its wallet link opens the public transaction history, and wallet writes unlock automatically once the release verifier confirms the contracts and seeded pools.

### App Views

| View | Deep Link | Capabilities on a Verified Deployment |
| :--- | :--- | :--- |
| **Swap** | [`/#swap`](https://0xaell.github.io/PuppySwap/#swap) | Trade **PUPPY** against test DOGE or switch to legacy **PUP** and demo stablecoin markets. Inspect quoted output and slippage bounds before signing. |
| **Pools** | [`/#pools`](https://0xaell.github.io/PuppySwap/#pools) | Match pool reserve ratios, add/remove liquidity, stake/unstake LP tokens in gauges, and claim trading fees or weekly emissions. |
| **Vote** | [`/#vote`](https://0xaell.github.io/PuppySwap/#vote) | Lock the market token for voting escrow power, allocate gauge votes, trigger weekly emission distribution, claim voter rewards/rebases, and withdraw expired locks. |
| **Faucet** | [`/#faucet`](https://0xaell.github.io/PuppySwap/#faucet) | Claim `0.1 PUPPY` or demo stablecoin test balances in their respective markets. Fetch test DOGE for gas from the DogeOS faucet. |
| **Treasury** | [`/?series=puppy#treasury`](https://0xaell.github.io/PuppySwap/?series=puppy#treasury) | Audit liquid DOGE reserves, pending POL budget, protocol-owned LP shares, and DOGE per million PUPPY. Settle receipts and compound eligible fees. |

### DogeOS Chikyū Testnet Parameters

| Parameter | Value |
| :--- | :--- |
| **Network / Chain ID** | DogeOS Chikyū Testnet · `6281971` |
| **JSON-RPC Endpoint** | [`https://rpc.testnet.dogeos.com/`](https://rpc.testnet.dogeos.com/) |
| **Block Explorer** | [`https://dogeos-testnet.l2scan.co/`](https://dogeos-testnet.l2scan.co/) |
| **Test DOGE Faucet** | [`https://faucet.testnet.dogeos.com/`](https://faucet.testnet.dogeos.com/) |
| **Canonical WDOGE** | `0x5300000000000000000000000000000000000004` |

---

## PUPPY DOGE Treasury

The fixed-supply **PUPPY** series routes protocol fee revenue into test DOGE, splitting settled receipts **70% to a liquid reserve vault** and **30% into protocol-owned liquidity (POL)** paired with fixed matching inventory. Holders trade PUPPY at market prices and can verify onchain DOGE backing per token at any block (non-redeemable accounting metric).

```mermaid
flowchart LR
    Traders["Traders"] -->|"Swap fee (0.30% / 0.05%)"| Pool["Treasury-Enabled Pool"]
    Pool -->|"80%"| LPs["LPs & Gauge Voters"]
    Pool -->|"20% Protocol Share"| Collector["Treasury Collector"]
    Collector -->|"Settle to DOGE / WDOGE"| Split{"70 / 30 Split"}
    Split -->|"70%"| Reserve["Liquid DOGE Reserve Vault"]
    Split -->|"30%"| POL["POL Budget + 30M Matching Inventory"]
    POL -->|"Full-range PUPPY/WDOGE LP"| Custody["Protocol-Owned LP Custody"]
    Custody -->|"100% of POL LP Fees"| Collector
```

| Genesis Allocation (`100,000,000 PUPPY` fixed cap) | Amount | Release Policy |
| :--- | ---: | :--- |
| **Gauge incentives** | `50,000,000` | Up to `500,000` per weekly epoch for 100 epochs via `vePUPPY` gauge votes; skipped weeks do not roll over. |
| **POL matching inventory** | `30,000,000` | Paired with settled DOGE in the volatile PUPPY/WDOGE pool; LP tokens stay in protocol custody. |
| **Public test distribution** | `20,000,000` | Up to `200,000` per week for 100 epochs (one-time `0.1` faucet + timelocked Merkle allocations). |

> Deep dive: [PUPPY Tokenomics & Worked Example](docs/puppy-treasury.md) · [Treasury Release & Operations Guide](docs/treasury-release.md)

---

## Architecture

```mermaid
flowchart LR
    Web["Web App (Vite + viem)"] --> Router["Legacy Router"]
    Web --> Escrow["Voting Escrow (vePUP / vePUPPY)"]
    Web --> Voter["Shared Voter"]
    Web --> Treasury["PUPPY Treasury & Fee Pool"]
    Router --> LegacyPools["Stable & Volatile Pools"]
    CLClient["Slipstream Clients"] --> CLRouter["Slipstream Router"]
    CLRouter --> CLPools["Concentrated Pools"]
    NFT["Position NFT Manager"] --> CLPools
    Registry["Factory Registry"] --> Voter
    Escrow --> Voter
    Voter --> LegacyGauges["Legacy & Treasury Gauges"]
    Voter --> CLGauges["Slipstream CL Gauges"]
```

### Repository Map

| Directory / Entrypoint | Scope |
| :--- | :--- |
| [`app/`](app/README.md) | Vite + viem web app: native DOGE swaps, LP management, gauges, voting escrow, faucets, treasury desk, and manifest/receipt validation. |
| [`src/PuppyDeployment.sol`](src/PuppyDeployment.sol) | Legacy Aerodrome-derived AMM wiring: stable/volatile pools, router, `PUP` token, voting escrow, voter, gauges, and minter. |
| [`treasury/contracts/`](treasury/contracts/) | Fixed-supply `PUPPY` token, 20%-split fee pool, DOGE settlement collector, 70/30 reserve & POL custody, EIP-712 price reference, and 2-of-3 timelock governance. |
| [`slipstream/`](slipstream/README.md) | Concentrated-liquidity package: checksum-verified upstream build, CL pool & gauge factories, NFT manager, quoters, and `PuppyTickLens`. |
| [`script/`](script/) | Foundry deployment scripts, receipt verifier ([`generate-deployment.mjs`](script/generate-deployment.mjs)), release gates ([`check-release.mjs`](script/check-release.mjs), [`treasury-release.mjs`](script/treasury-release.mjs)), keeper CLI, and Playwright browser rehearsal. |

---

## Quick Start

**Prerequisites:** [Node.js 24](https://nodejs.org/) and [Foundry](https://getfoundry.sh/).

```sh
git clone --recurse-submodules https://github.com/0xAell/PuppySwap.git
cd PuppySwap
npm --prefix app ci
npm --prefix app run dev
```

### Verification & CI Matrix

GitHub Actions runs four independent verification suites on every push and pull request, and publishes the web app to GitHub Pages from `main` after passing release checks:

| Suite | Command | What It Verifies |
| :--- | :--- | :--- |
| **Contracts** | `forge test` | Legacy AMM + voting escrow (`PuppyDeployment.t.sol`) and PUPPY treasury/POL/governance (`PuppyTreasury.t.sol`). |
| **Web App & Release Gates** | `npm --prefix app test && npm --prefix app run build` | Unit tests, deployment & treasury manifest verification (`check-release.mjs`, `treasury-release.mjs`), and production Vite bundle. |
| **Wallet & Epoch Rehearsal** | `bash script/test-web-local.sh` | End-to-end headless Chromium + local Anvil run: faucets, swaps, LP deposit/withdraw, gauge staking, locking, voting, epoch roll, rebase, expired-lock withdrawal, and mobile layout. |
| **Slipstream CL** | `npm --prefix slipstream ci && npm --prefix slipstream run build && npm --prefix slipstream test` | Upstream archive & `solc 0.7.6` checksums, deterministic build under the `24,576`-byte runtime cap, and CL tests. |

<details>
<summary><strong>Full Local Verification Commands</strong></summary>

```sh
# 1. Submodules & Solidity suites
git submodule update --init --recursive
forge test

# 2. Web app unit tests, release checks & build
npm --prefix app ci
npm --prefix app test
node script/check-release.mjs
node script/treasury-release.mjs --check-published
npm --prefix app run build

# 3. Headless Playwright wallet & epoch rehearsal (loopback Anvil)
(cd app && npx playwright install chromium)
bash script/test-web-local.sh

# 4. Slipstream concentrated-liquidity build & tests
npm --prefix slipstream ci
npm --prefix slipstream run build
npm --prefix slipstream test
```

See the [Slipstream runbook](slipstream/README.md#local-integration-smoke-test) for the separate Anvil CL pool/NFT/tick-depth integration smoke test.

</details>

---

## Documentation

| Topic | Guide |
| :--- | :--- |
| **Architecture & Safety Boundary** | [`docs/architecture.md`](docs/architecture.md) |
| **DogeOS Testnet Deployment & Receipt Verification** | [`docs/deployment.md`](docs/deployment.md) |
| **PUPPY Tokenomics & DOGE Backing Math** | [`docs/puppy-treasury.md`](docs/puppy-treasury.md) |
| **Treasury Activation, Signing & Keeper Ops** | [`docs/treasury-release.md`](docs/treasury-release.md) |
| **Web App & Browser Rehearsal Guide** | [`app/README.md`](app/README.md) |
| **Slipstream Concentrated-Liquidity Runbook** | [`slipstream/README.md`](slipstream/README.md) |
| **Brand Assets & Screenshots** | [`docs/brand/README.md`](docs/brand/README.md) |
| **Security Policy** | [`SECURITY.md`](SECURITY.md) |
| **AI / Agent Index** | [`AGENTS.md`](AGENTS.md) · [`llms.txt`](llms.txt) |

---

## Licensing

PuppySwap’s contract integration is licensed under **[GPL-3.0-or-later](LICENSE)** and the web app under **[MIT](app/LICENSE)**. Legacy contracts descend from Velodrome v2 through Aerodrome, and Slipstream builds from pinned Aerodrome Slipstream, OpenZeppelin, and Nomad sources. See the [license inventory](docs/licenses.md) and [third-party notices](NOTICE.md) for exact upstream revisions and file-level terms.
