# PuppySwap web app

[Open PuppySwap](https://0xaell.github.io/PuppySwap/)

The exchange uses DogeOS Chikyū, chain ID `6281971`. Connect an EVM wallet that exposes an EIP-1193 provider. When several extensions announce themselves through EIP-6963, the app lets you choose one. Test DOGE pays network fees.

| View | Onchain actions |
| --- | --- |
| Swap | Trade through the stable or volatile router. Wrapped and native DOGE share the same market. Select native settlement to use or receive DOGE. The quote shows the minimum output. |
| Pools | Inspect reserves, swap fees, gauge votes, pool emissions per day and personal balances. Add liquidity using the reserve ratio, withdraw with minimum token amounts, stake LP tokens, and claim fees or PUP. |
| Vote | Create a PUP lock, inspect voting power and expiry, vote for a pool, and claim voter fees, incentives or rebases. Anyone can distribute available weekly emissions. The contract enforces the weekly voting window. |
| Faucet | Each demo token dispenses 2,000 units once per wallet. The linked DogeOS faucet supplies gas. |

The network strip shows the current deployment status. The app enables wallet actions after verifying its manifest and contract wiring. Each write is simulated, approvals are sized to the requested amount, and the confirmed transaction is checked against what was requested. Receipts link to the public explorer.

Choose **PUPPY treasury** for the fixed-supply market or **Legacy PUP markets** for the original pools. The treasury view reads reserve and LP balances at one block. It simulates proposed conversions and liquidity additions before enabling their controls. [Treasury operating guide](../docs/treasury-release.md)

## Development

Use Node.js 24. Run these commands from `app/`.

```sh
npm ci
npm test
npm run dev
npm run build
```

The build in `dist/` works on a subpath and includes the web license and dependency notices. See the [deployment runbook](../docs/deployment.md) to generate the public manifest. The [Pages workflow](../.github/workflows/pages.yml) checks that manifest against public receipts before publishing.

## Wallet integration test

Install Foundry, initialize the recursive submodules and install the app dependencies. From the repository root, run the following commands.

```sh
(cd app && npx playwright install chromium)
bash script/test-web-local.sh
```

The rehearsal starts its own loopback Anvil, deploys in a temporary directory, and opens the production build in an isolated headless Chromium session. An unlocked disposable account claims both demo tokens, buys PUP, adds and withdraws liquidity, stakes LP tokens, locks PUP, votes, rolls a weekly epoch, collects emissions, claims a rebase and withdraws an expired lock. It also checks all four views at mobile width. The rehearsal publishes no addresses.
