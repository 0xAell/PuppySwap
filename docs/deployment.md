# DogeOS testnet deployment

PuppySwap targets DogeOS Chikyū Testnet (chain ID `6281971`). The deployment uses DogeOS's canonical wrapped DOGE contract, `0x5300000000000000000000000000000000000004`, for the legacy router's native DOGE methods.

| Network resource | Link |
| --- | --- |
| RPC | [DogeOS Chikyū JSON-RPC](https://rpc.testnet.dogeos.com/) |
| Explorer | [DogeOS L2Scan](https://dogeos-testnet.l2scan.co/) |
| Faucet | [DogeOS test DOGE](https://faucet.testnet.dogeos.com/) |

## Public launch receipts

These are the first two confirmed transactions in the Chikyū deployment. The full release record and web manifest are generated after the completed sequence passes verification.

| Linked library | Block | Deployed address | Transaction |
| --- | --- | --- | --- |
| BalanceLogicLibrary | 10,085,945 | `0xc250c1539dc6f7577288258c85d5355b86ef79fe` | [Receipt](https://dogeos-testnet.l2scan.co/tx/0x3749c6bd03c0237534b248e4ae0a0d8cdac5544a06da6362f13ee13d69b77ae0) |
| DelegationLogicLibrary | 10,086,794 | `0xa72469640d1a5400d7e7a7cca44eef9cd184d532` | [Receipt](https://dogeos-testnet.l2scan.co/tx/0xb7782aad1edf66f51e30c7c8044ba8f3e497ec777ca9854d308573a01db21425) |

## Simulate

Install Foundry, fetch recursive submodules, and use a funded testnet deployer. The admin defaults to the deployer. If they differ, the admin needs to accept the Minter team role and ProtocolGovernor veto role after deployment. Other administrative roles and the demo LP tokens go to the configured admin during setup.

```sh
git submodule update --init --recursive
mkdir -p .local
export PUPPY_DEPLOYER=0xYOUR_TESTNET_DEPLOYER
forge test
forge script script/DeployPuppySwap.s.sol:DeployPuppySwap --rpc-url dogeos_testnet
```

The script installs the AMM, router, voting escrow, gauge and reward factories, distributor, minter, and governor contracts. It seeds PUP/WDOGE and a test stable pair by default, spending 0.5 test DOGE plus network fees. Use `PUPPY_SEED_DEMO=false` to skip the demo assets and pools. A dry run saves prospective addresses and unsigned transaction data. Re-simulate if the sender nonce changes before the first signed transaction. The liquidity transactions use simulation-time deadlines.

## Broadcast and verify

Review the simulated chain ID, sender, admin, transaction calls, and native DOGE spend. Use a dedicated Foundry keystore or an approved external signer. With a Foundry keystore:

```sh
forge script script/DeployPuppySwap.s.sol:DeployPuppySwap \
  --rpc-url dogeos_testnet --account puppyswap-testnet --broadcast --slow
```

For an external wallet, use the wallet's supported testnet signing interface to approve the simulated transactions in order. Check each receipt before submitting the next transaction. If a transaction reverts, reconcile the already-confirmed transactions and the current nonce before continuing.

Generate the deployment record and web manifest after every transaction confirms. The verifier checks sender, nonce, calldata, value, successful receipts, presence of deployed contract code, pool wiring, and role assignments.

```sh
npm --prefix app ci
node script/generate-deployment.mjs
```

For an external wallet, pass the dry-run file and the wallet transaction hashes in the same order. The hash file is a JSON array of transaction hashes.

```sh
node script/generate-deployment.mjs \
  --broadcast broadcast/DeployPuppySwap.s.sol/6281971/dry-run/run-latest.json \
  --hashes .local/submitted-hashes.json
```

The verifier writes `deployments/dogeos-testnet.json` and `app/public/deployment.json`. Add `--check-only` to verify without writing. Keep local keys, dry runs, and temporary wallet artifacts out of Git.

## Recover an external wallet release

If an external wallet loses its local history, the read-only receipt tool can rebuild the hash list. Supply the frozen plan and a block at or just before its first transaction. It locates each sender nonce and compares the actual destination, calldata, value and receipt status. A partial result is a checkpoint. The verifier requires the complete sequence.

```sh
node script/recover-receipts.mjs --broadcast .local/reviewed-plan.json \
  --from-block FIRST_BLOCK --output .local/submitted-hashes.json
```

After the deployment generator writes both public JSON files, run the release check.

```sh
node script/check-release.mjs --require-live
```

The check reads the canonical Chikyū genesis, the verification block, protocol wiring and successful receipts from the public RPC. Pages can publish the interface in preview with both release files absent. A partial or mismatched pair fails the build. Commit the verified pair together to activate the public app. A local Anvil with the same chain ID can be exercised with `--check-only`.

## Roles

The voting governor and emergency council initially point to the administrator. The deployment script includes the escrow-based ProtocolGovernor for testing and requires an explicit role change to take over voter governance. The initial testnet token allocation and seed LP tokens belong to the administrator. The team emission rate starts at zero.
