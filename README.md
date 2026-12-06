# <img src="app/public/brand/doge-mark.webp" width="44" height="44" alt=""> PuppySwap

**[Open the public testnet preview](https://0xaell.github.io/PuppySwap/)** · [Architecture](docs/architecture.md) · [Deployment runbook](docs/deployment.md)

**Much swap. Very DogeOS.**

[Agent docs](llms.txt) · [Public machine-readable status](https://0xaell.github.io/PuppySwap/status.json)

PuppySwap is an Aerodrome-derived ve(3,3) decentralized exchange project for the DogeOS Chikyū testnet, with stable and volatile pools, voting escrow and gauges, and a Slipstream extension for concentrated liquidity.

[![PuppySwap banner with a golden Shiba Inu and Doge meme stickers](docs/brand/doge-banner.jpg)](https://0xaell.github.io/PuppySwap/)

## Live preview

Explore the swap and liquidity interface on DogeOS Chikyū Testnet (chain ID `6281971`). Trading remains disabled in the preview until the app validates a receipt-backed deployment manifest against the testnet RPC.

[![The PuppySwap desktop preview with Doge artwork and the swap panel](docs/brand/screenshots/desktop.png)](https://0xaell.github.io/PuppySwap/)

<details>
<summary>Mobile preview</summary>

<img src="docs/brand/screenshots/mobile.png" width="320" alt="PuppySwap’s mobile preview with Doge artwork, network status, and the swap panel">

</details>

## Components

| Component | Scope |
| --- | --- |
| [Web app](app/README.md) | Quotes swaps and liquidity deposits against the legacy router. An EVM wallet signs and sends transactions. |
| [AMM and voting contracts](src/PuppyDeployment.sol) | Wires the Aerodrome-derived stable and volatile pools, PUP voting escrow, gauges, and emissions. |
| [Slipstream](slipstream/README.md) | Adds concentrated-liquidity pools, a separate router and quoter, position NFTs, and gauges. |
| [Deployment verification](script/generate-deployment.mjs) | Checks receipts, contract code presence, pool wiring, and administrative roles, and writes the deployment record and web manifest. |

## Build and verify

Use Node.js 24 for the web app and [Foundry](https://getfoundry.sh/) for the legacy contracts.

```sh
git clone --recurse-submodules https://github.com/0xAell/PuppySwap.git
cd PuppySwap
npm --prefix app ci
npm --prefix app run dev
```

Run `forge test` for the legacy contracts and `npm --prefix app test` for the web app. The [Slipstream runbook](slipstream/README.md) covers the concentrated-liquidity build and local integration test. GitHub Actions tests all three components and publishes the web build from `main`.

[![CI](https://github.com/0xAell/PuppySwap/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/0xAell/PuppySwap/actions/workflows/ci.yml) [![Website](https://github.com/0xAell/PuppySwap/actions/workflows/pages.yml/badge.svg?branch=main)](https://github.com/0xAell/PuppySwap/actions/workflows/pages.yml)

## Project resources

- [Security reporting](SECURITY.md)
- [Brand assets and screenshots](docs/brand/README.md)
- [Repository guide](AGENTS.md) and [plain-text documentation index](llms.txt)

## Licensing

PuppySwap’s contract integration uses [GPL-3.0-or-later](LICENSE), and the web app uses [MIT](app/LICENSE). The legacy contracts descend from Velodrome v2 through Aerodrome. See the [license inventory](docs/licenses.md) and [third-party notices](NOTICE.md) for the exact upstream revisions and file-level terms.
