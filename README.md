# <img src="app/public/brand/doge-mark.webp" width="44" height="44" alt=""> PuppySwap

**[Open PuppySwap on DogeOS testnet](https://0xaell.github.io/PuppySwap/)** · [PUPPY treasury](https://0xaell.github.io/PuppySwap/?series=puppy#treasury) · [Architecture](docs/architecture.md) · [Deployment runbook](docs/deployment.md)

[Machine-readable status](https://0xaell.github.io/PuppySwap/status.json) · [Agent documentation index](llms.txt)

**Much swap. Very DogeOS.**

PuppySwap is a decentralized exchange for the DogeOS Chikyū testnet, with stable and volatile pools, voting escrow and gauges, and a Slipstream extension for concentrated liquidity.

[![PuppySwap banner with a golden Shiba Inu and Doge meme stickers](docs/brand/doge-banner.jpg)](https://0xaell.github.io/PuppySwap/)

## Use PuppySwap

The public site is a web preview unless the selected series passes its deployment checks. On DogeOS Chikyū (chain ID `6281971`), legacy PUP uses `deployment.json`; the PUPPY treasury series uses `puppy-treasury.json`. Verify each series independently against its release record and onchain receipts before treating it as live. Slipstream is a separate deployment, not a capability confirmed by either web manifest. Test assets only.

| Open | What you can do on a verified deployment |
| --- | --- |
| [Swap](https://0xaell.github.io/PuppySwap/#swap) | Trade PUPPY against test DOGE, or select the legacy PUP and demo stablecoin markets. Review the quoted output and slippage limit before signing. |
| [Pools](https://0xaell.github.io/PuppySwap/#pools) | Match the pool’s reserve ratio, add or remove liquidity, stake or unstake LP tokens, and collect trading fees or gauge emissions. |
| [Vote](https://0xaell.github.io/PuppySwap/#vote) | Lock the selected market’s token, allocate voting power to a gauge, distribute weekly emissions, claim rewards and withdraw expired locks. |
| [Faucet](https://0xaell.github.io/PuppySwap/#faucet) | Claim 0.1 PUPPY or the original demo tokens in their respective markets. Get test DOGE for gas from the network faucet. |
| [Treasury](https://0xaell.github.io/PuppySwap/?series=puppy#treasury) | Inspect DOGE reserves, pending liquidity, protocol-owned LP shares and DOGE per million PUPPY. Settle receipts and compound eligible fees. |

[![The PuppySwap desktop preview with Doge artwork and the swap panel](docs/brand/screenshots/desktop.png)](https://0xaell.github.io/PuppySwap/)

<details>
<summary>Mobile preview</summary>

<img src="docs/brand/screenshots/mobile.png" width="320" alt="PuppySwap’s mobile preview with Doge artwork, network status, and the swap panel">

</details>

The two seeded markets below are shown in a disposable local integration run. The cards read reserves, voting weights and staking balances directly from the contracts.

[![PUP and stablecoin markets, with reserves and LP position controls](docs/brand/screenshots/pools.png)](https://0xaell.github.io/PuppySwap/#pools)

## Components

| Component | Scope |
| --- | --- |
| [Web app](app/README.md) | Native DOGE trading, deposits and withdrawals, gauges, escrow voting and demo faucets. Each signed action has a receipt. |
| [AMM and voting contracts](src/PuppyDeployment.sol) | Wires the Aerodrome-derived stable and volatile pools, PUP voting escrow, gauges, and emissions. |
| [Slipstream](slipstream/README.md) | Separately deployable concentrated-liquidity pools, NFT positions, gauges, quoters and initialized-tick reads. |
| [Deployment verification](script/generate-deployment.mjs) | Checks receipts, contract code presence, pool wiring, and administrative roles, and writes the deployment record and web manifest. |

## Build and verify

Use Node.js 24 for the web app and [Foundry](https://getfoundry.sh/) for the legacy contracts.

```sh
git clone --recurse-submodules https://github.com/0xAell/PuppySwap.git
cd PuppySwap
npm --prefix app ci
npm --prefix app run dev
```

Run `forge test` for the legacy contracts and `npm --prefix app test` for the web app. The [Slipstream runbook](slipstream/README.md) covers the concentrated-liquidity build and local integration test. The local browser rehearsal follows a fresh wallet through both faucets, a swap, a liquidity deposit and withdrawal, gauge rewards, escrow voting and an expired-lock withdrawal. See the [app guide](app/README.md) to reproduce it. GitHub Actions tests the components and publishes the web build from `main`.

[![CI](https://github.com/0xAell/PuppySwap/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/0xAell/PuppySwap/actions/workflows/ci.yml) [![Website](https://github.com/0xAell/PuppySwap/actions/workflows/pages.yml/badge.svg?branch=main)](https://github.com/0xAell/PuppySwap/actions/workflows/pages.yml)

## Project resources

- [PUPPY tokenomics](docs/puppy-treasury.md) covers the fixed supply, DOGE reserve and fee split. The [treasury release guide](docs/treasury-release.md) covers activation, wallet signing, price attestation and daily operation.
- [Security reporting](SECURITY.md)
- [Brand assets and screenshots](docs/brand/README.md)
- [Repository guide](AGENTS.md) and [plain-text documentation index](llms.txt)

## Licensing

PuppySwap’s contract integration uses [GPL-3.0-or-later](LICENSE), and the web app uses [MIT](app/LICENSE). The legacy contracts descend from Velodrome v2 through Aerodrome. See the [license inventory](docs/licenses.md) and [third-party notices](NOTICE.md) for the exact upstream revisions and file-level terms.
