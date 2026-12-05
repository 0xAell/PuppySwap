# PuppySwap

**[Public testnet site](https://0xaell.github.io/PuppySwap/)**

PuppySwap is a decentralized exchange (DEX) for the DogeOS Chikyū EVM testnet. Its Solidity contracts use Aerodrome’s legacy stable and volatile automated market maker (AMM), descended from Velodrome v2. The Slipstream extension adds concentrated liquidity with NFT positions, a separate router, and gauges. Voting escrow and gauges route token emissions to pools through votes.

![PuppySwap, a DEX on DogeOS testnet](docs/brand/banner.jpg)

## Repository map

| Area | Start here |
| --- | --- |
| Legacy AMM, voting escrow, gauges, and emissions | [Solidity integration](src/PuppyDeployment.sol) and [Foundry integration tests](test/PuppyDeployment.t.sol) |
| Concentrated liquidity, position NFTs, and gauges | [Slipstream build and local smoke test](slipstream/README.md) |
| Swap and liquidity interface | [Web app setup](app/README.md) and [visual assets](docs/brand/README.md) |
| DogeOS deployment and onchain verification | [Deployment runbook](docs/deployment.md) |
| Upstream revisions and reuse terms | [License inventory](docs/licenses.md) |

Use the [plain-text documentation index](llms.txt) to fetch individual documents and [AGENTS.md](AGENTS.md) for checkout, navigation, and validation commands.

## Testnet

| Setting | Value |
| --- | --- |
| Network | DogeOS Chikyū Testnet |
| Chain ID | `6281971` |
| Gas currency | Testnet DOGE |
| RPC | `https://rpc.testnet.dogeos.com/` |
| Explorer | [DogeOS L2Scan](https://dogeos-testnet.l2scan.co/) |

The legacy test deployment can seed a PUP/WDOGE volatile pool and a test stable pool. The web interface reads reserves and quotes from the deployment, and supports swaps and liquidity deposits through an injected EVM wallet. Use testnet assets only. The receipt verifier writes confirmed addresses and transaction hashes to `deployments/dogeos-testnet.json`. Use that record to confirm a live deployment. The [deployment runbook](docs/deployment.md) covers simulation, broadcasting, and verification. The [DogeOS developer quickstart](https://docs.dogeos.com/en/developers/developer-quickstart) lists the network parameters and faucet guidance.

## Development

Install [Foundry](https://getfoundry.sh/) and Node.js 24. Clone with the upstream code and its pinned dependencies, then run the contract and app checks.

```sh
git clone --recurse-submodules https://github.com/0xAell/PuppySwap.git
cd PuppySwap
forge test
npm --prefix app ci
npm --prefix app test
npm --prefix app run build
```

Run `npm --prefix app run dev` to serve the app locally. Supply the manifest at `app/public/deployment.json` as described in the [web app README](app/README.md). The app disables transactions until it can validate the manifest against the configured chain and router.

The Slipstream package has a separate build and deployment workflow using its pinned upstream Solidity 0.7.6 source. See the [Slipstream runbook](slipstream/README.md).

## License and security

PuppySwap contract integration is licensed under [GPL-3.0-or-later](LICENSE). The original web app is licensed under [MIT](app/LICENSE). See the [license inventory](docs/licenses.md) and [third-party notices](NOTICE.md) for the pinned upstream grant and file-level terms. Report vulnerabilities through the [security policy](SECURITY.md).
