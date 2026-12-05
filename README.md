# PuppySwap

PuppySwap is an automated market maker for the DogeOS Chikyū testnet. It uses Aerodrome’s legacy stable and volatile pool contracts, descended from Velodrome v2, with a PuppySwap deployment and web interface. The [Slipstream extension](slipstream/README.md) adds a separate concentrated-liquidity factory, NFT positions, router, and gauges.

## Testnet

| Setting | Value |
| --- | --- |
| Network | DogeOS Chikyū Testnet |
| Chain ID | `6281971` |
| Gas currency | Testnet DOGE |
| RPC | `https://rpc.testnet.dogeos.com/` |
| Explorer | [DogeOS L2Scan](https://dogeos-testnet.l2scan.co/) |

The legacy test deployment can seed a PUP/WDOGE volatile pool and a test stable pool. The web interface reads reserves and quotes from the deployment, and supports swaps and liquidity deposits through an injected EVM wallet. Use testnet assets only. The [deployment runbook](docs/deployment.md) covers simulation, broadcasting, and receipt verification. The [DogeOS developer quickstart](https://docs.dogeos.com/en/developers/developer-quickstart) lists the network parameters and faucet guidance.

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
