# PuppySwap architecture

PuppySwap targets the DogeOS Chikyū testnet (chain ID `6281971`). The hosted web app provides a preview until a verified legacy deployment is published with it. The repository includes a legacy AMM, shared voting and rewards contracts, and a separately deployed Slipstream extension.

```mermaid
flowchart LR
    App["Web app"] --> Legacy["Legacy router"]
    App --> Escrow
    App --> LegacyGauges
    App --> Voter
    Legacy --> Pools["Stable and volatile pools"]
    Client["Slipstream clients"] --> Router["Slipstream router"]
    Router --> CL["Concentrated pools"]
    Positions["Slipstream position manager"] --> CL
    Registry["Factory registry"] --> Voter["Shared voter"]
    Escrow["PUP voting escrow"] --> Voter
    Voter --> LegacyGauges["Legacy gauges"]
    Voter --> CLGauges["Slipstream gauges"]
```

The web app routes trades and deposits through the legacy router. Slipstream uses its own router and NFT position manager. Its deployment registers the concentrated pool and gauge factories with the existing registry. The shared voter creates gauges for both pool families.

## Components

| Component | Responsibility |
| --- | --- |
| [Web app](../app/README.md) | A Vite client that reads pool data from the DogeOS RPC, quotes swaps and liquidity changes, reads gauges and locks, and simulates each transaction before prompting the connected EVM wallet. |
| [Legacy deployment](../src/PuppyDeployment.sol) | Deploys and configures the router, pool and reward factories, PUP token, voting escrow, voter, and minter. It can seed a volatile PUP/WDOGE pool and a stable test-token pool. |
| [Slipstream extension](../slipstream/README.md) | Builds concentrated-liquidity contracts from pinned sources and registers a separate pool factory and gauge factory. Clients use its quoter, router, and ERC-721 position manager. |
| [Deployment verifier](../script/generate-deployment.mjs) | Checks the legacy deployment against successful receipts and onchain configuration. It emits a deployment record with evidence and a smaller manifest for the web app. |

## From deployment to transaction

1. Follow the [deployment runbook](deployment.md) to simulate the legacy deployment and submit the reviewed transactions to Chikyū. The verifier checks transaction receipts, the presence of deployed code, expected contract wiring, and administrative role holders at a specific block. It records the block, receipt hashes, and source provenance in `deployments/dogeos-testnet.json`.
2. The verifier writes the chain ID, router, factory, and supported token metadata to `app/public/deployment.json`. GitHub Pages publishes the static web build from `main`. The client requires a valid manifest, checks the RPC chain ID, and compares the router, factory, wrapped DOGE, voter, escrow, seeded markets and gauges with the recorded configuration before enabling trading.
3. The client calculates minimum amounts from the user's slippage tolerance. It simulates any needed approvals and the swap or deposit. The wallet prompts the user to authorize each write, and the client waits for its receipt. It checks the selected account and chain again before each write.

The deployment record establishes what the verifier observed at its recorded block. Transaction quotes and contract state are read from the configured DogeOS RPC at runtime. See the [security policy](../SECURITY.md) for the reporting channel.

## Validation and publishing

[Repository CI](../.github/workflows/ci.yml) runs Foundry integration tests for the legacy stack, web unit tests and a production build, and the Slipstream build and tests. The [local Slipstream smoke test](../slipstream/README.md#local-integration-smoke-test) exercises pool creation, quoting, swapping, and NFT staking and withdrawal on Anvil. A [headless browser rehearsal](../app/README.md#wallet-integration-test) exercises the production bundle against a private local deployment, including epoch advancement and wallet receipts. The [Pages workflow](../.github/workflows/pages.yml) tests the web app again before publishing changes to it from `main`.
