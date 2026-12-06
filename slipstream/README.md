# PuppySwap Slipstream

Concentrated-liquidity extension for PuppySwap on DogeOS Chikyū. It uses the same FactoryRegistry, Voter and voting rewards factory as the legacy pools. Slipstream has its own pool factory, tick-spacing pools, position NFT manager, router, quoters and gauges.

## Build

Use Node.js 22 or later and `tar`.

```sh
npm ci
npm run build
npm test
```

The build verifies the checksums of the pinned upstream archives and official Solidity 0.7.6 compiler binary. It compiles only the transitive imports of the selected production contracts, with optimizer 200 and deterministic metadata. The source list is in `artifacts/sources.json`. The build enforces the 24,576-byte EVM runtime code cap. Generated artifacts and the local source cache are ignored by Git.

## Register a deployment

First deploy the legacy contracts. The legacy address JSON from the root deployment script must include `voter`, `factoryRegistry`, `votingRewardsFactory`, `poolFactory` and `wrappedDoge`. Keep deployment checkpoint files outside version control until their contents have been reviewed for publication.

```sh
npm run deploy -- ../.local/deployment-addresses.json ../.local/slipstream-addresses.json
```

The default run is read-only. It checks chain ID 6281971, verifies the legacy Voter and registry agree, and estimates gas for creating the pool implementation. To deploy and register the extension, use the registry owner’s dedicated testnet signer, funded with test DOGE. For the CLI, set `SLIPSTREAM_PRIVATE_KEY_FILE` to a local file containing the key, then append `--broadcast`. `SLIPSTREAM_RPC_URL` is optional and must return chain ID 6281971. Use a single signer process for a checkpoint file.

The deployment records receipt hashes before waiting for confirmation and addresses after confirmation. To resume an interrupted run, reuse the same output file, legacy manifest and signer. Review any reverted or replaced transaction in the explorer before editing the checkpoint. The command initializes the position manager and fee modules before approving the factory in the shared registry.

Next, use the CL factory’s `createPool(tokenA, tokenB, tickSpacing, sqrtPriceX96)` with a reviewed initial price. Use the Voter’s `createGauge(CLFactory, pool)` for whitelisted assets before minting a position. Read `Voter.gauges(pool)` and `CLPool.nft()` to verify the wiring. Use the CL position manager, quoter and router for minting and execution. The root legacy UI only supports the legacy Router ABI.

## Local integration smoke test

Start a fresh Anvil instance with `anvil --chain-id 6281971 --gas-limit 10000000`. Use a disposable funded Anvil signer for both deployments and all smoke transactions. Run the root deployment with demo pools enabled after installing the root test suite’s `MockWETH` runtime bytecode at the Chikyū wrapped DOGE address (`0x5300000000000000000000000000000000000004`) via `anvil_setCode`. From the root checkout, `forge inspect MockWETH deployedBytecode` produces that runtime bytecode.

Set `SLIPSTREAM_RPC_URL=http://127.0.0.1:8545` and supply the local CLI signer file. Deploy and register Slipstream against the local legacy JSON with `--broadcast` as above. Then run the smoke test against both local manifests and the same signer. Each run needs a fresh pool at tick spacing 100.

```sh
npm run smoke:local -- ../.local/deployment-addresses.json ../.local/slipstream-addresses.json
```

This workflow creates and gauges a pool, checks position metadata, reads initialized ticks and liquidity across bitmap words, compares a quote to an executed swap, and checks NFT custody after staking and withdrawal. The smoke command requires a direct loopback Anvil RPC.

The separate `PuppyTickLens` is a read-only endpoint for initialized ticks in a pool bitmap word. Its GPL source attribution and adaptation from the verified KittenSwap deployment appear in the [license inventory](../docs/licenses.md).

## Upstream sources

- [Aerodrome Slipstream at `5b529b4`](https://github.com/aerodrome-finance/slipstream/tree/5b529b4d418a6d2e394391a153dfbd0c98de937d). Preserve file notices and use terms applicable at this revision, including the repository and Uniswap V3 subdirectory BSL-to-GPL conversion terms.
- [OpenZeppelin Contracts at `04695ae`](https://github.com/OpenZeppelin/openzeppelin-contracts/tree/04695aecbd4d17dddfd55de766d10e3805d6f42f).
- [Nomad ExcessivelySafeCall at `81cd99c`](https://github.com/nomad-xyz/ExcessivelySafeCall/tree/81cd99ce3e69117d665d7601c330ea03b97acce0).

The original PuppySwap descriptor supplies plain position metadata without upstream token artwork. See the repository license and notices for contributions and third-party terms.
