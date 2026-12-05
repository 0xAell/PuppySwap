# PuppySwap Slipstream

Concentrated-liquidity extension for PuppySwap on DogeOS Chikyū. It uses the same FactoryRegistry, Voter and voting rewards factory as the legacy pools. Slipstream has its own pool factory, tick-spacing pools, position NFT manager, router, quoters and gauges.

## Build

Use Node.js 22 or later and `tar`.

```sh
npm ci
npm run build
npm test
```

The build downloads exact, checksum-verified GitHub archives and compiles only the transitive imports of the selected production contracts with Solidity 0.7.6, optimizer 200 and deterministic metadata. The source list is in `artifacts/sources.json`. The build enforces the 24,576-byte EVM runtime code cap. Generated artifacts and the local source cache are ignored by Git.

## Register a deployment

First deploy the legacy contracts. The legacy address JSON from the root deployment script must include `voter`, `factoryRegistry`, `votingRewardsFactory`, `poolFactory` and `wrappedDoge`. Keep deployment checkpoint files outside version control until their contents have been reviewed for publication.

```sh
npm run deploy -- ../.local/deployment-addresses.json ../.local/slipstream-addresses.json
```

The default run checks chain ID 6281971, verifies the legacy Voter and registry agree, and estimates the largest creation transaction. It does not send transactions. To deploy and register the extension, use the registry owner’s dedicated testnet signer, funded with test DOGE. Set `SLIPSTREAM_PRIVATE_KEY_FILE` to a local file containing the key, then append `--broadcast`. `SLIPSTREAM_RPC_URL` is optional and must return chain ID 6281971. Use a single signer process for a checkpoint file.

The deployment records receipt hashes before waiting for confirmation and addresses after confirmation. To resume an interrupted run, reuse the same output file, legacy manifest and signer. Review any reverted or replaced transaction in the explorer before editing the checkpoint. The command initializes the position manager and fee modules before approving the factory in the shared registry.

Next, use the CL factory’s `createPool(tokenA, tokenB, tickSpacing, sqrtPriceX96)` with a reviewed initial price. Use the Voter’s `createGauge(CLFactory, pool)` for whitelisted assets before minting a position. Read `Voter.gauges(pool)` and `CLPool.nft()` to verify the wiring. Use the CL position manager, quoter and router for minting and execution. The root legacy UI only supports the legacy Router ABI.

## Upstream sources

- [Aerodrome Slipstream at `5b529b4`](https://github.com/aerodrome-finance/slipstream/tree/5b529b4d418a6d2e394391a153dfbd0c98de937d). Preserve file notices and use terms applicable at this revision, including the repository and Uniswap V3 subdirectory BSL-to-GPL conversion terms.
- [OpenZeppelin Contracts at `04695ae`](https://github.com/OpenZeppelin/openzeppelin-contracts/tree/04695aecbd4d17dddfd55de766d10e3805d6f42f).
- [Nomad ExcessivelySafeCall at `81cd99c`](https://github.com/nomad-xyz/ExcessivelySafeCall/tree/81cd99ce3e69117d665d7601c330ea03b97acce0).

The original PuppySwap descriptor supplies plain position metadata without upstream token artwork. See the repository license and notices for contributions and third-party terms.
