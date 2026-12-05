# PuppySwap repository guide

PuppySwap builds a DEX for DogeOS Chikyū testnet (EVM chain ID `6281971`). Start with [README.md](README.md) for scope, [architecture](docs/architecture.md) for component boundaries, and [llms.txt](llms.txt) for plain-text documentation links.

## Where to look

| Task | Source of truth |
| --- | --- |
| Legacy stable and volatile AMM, voting escrow, gauges, and emissions | [PuppyDeployment.sol](src/PuppyDeployment.sol) and the pinned Aerodrome submodule at `vendor/aerodrome` |
| Concentrated liquidity and position NFTs | [Slipstream runbook](slipstream/README.md) |
| Web swaps, deposits, quotes, and manifest validation | [App guide](app/README.md), `app/src/main.js`, and `app/src/order.js` |
| Testnet deployment and receipt verification | [Deployment runbook](docs/deployment.md) |
| Upstream pins, attribution, and licensing | [License inventory](docs/licenses.md) and [NOTICE.md](NOTICE.md) |

## Build and validate

From the repository root, use the installed Foundry toolchain and Node.js 24. CI runs these checks in separate jobs.

```sh
git submodule update --init --recursive
forge test
npm --prefix app ci
npm --prefix app test
npm --prefix app run build
npm --prefix slipstream ci
npm --prefix slipstream run build
npm --prefix slipstream test
```

Contract integration tests are in `test/PuppyDeployment.t.sol`. The Slipstream runbook documents an additional Anvil smoke test.

## Deployment evidence

Treat the deployment script and dry-run outputs as plans. The verifier writes successful receipts and addresses to `deployments/dogeos-testnet.json`, and writes the browser configuration to `app/public/deployment.json`. The web app validates the latter against the chain and router before enabling transactions. Keep signer keys, environment files, and local simulation artifacts out of Git.
