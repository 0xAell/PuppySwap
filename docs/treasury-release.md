# PUPPY treasury on DogeOS Chikyū

PUPPY is a fixed-supply test token for PuppySwap’s DOGE treasury. Its volatile PUPPY/WDOGE pool is registered alongside the original PuppySwap markets. Both routers can reach that pool. The PUPPY series has its own voting escrow, voter, gauge and funded rewards budget. The original PUP series keeps its own token and voting contracts. [Open the treasury](https://0xaell.github.io/PuppySwap/?series=puppy#treasury) · [Open the original markets](https://0xaell.github.io/PuppySwap/?series=legacy#swap)

## What the protocol does

| Flow | Enforced onchain |
| --- | --- |
| Supply | One issuance of 100,000,000 PUPPY. The constructor places 30,000,000 into matching inventory and 70,000,000 into the budget contract. |
| Initial market | 50 existing PUPPY and 0.5 test DOGE seed the market at 0.01 test DOGE per PUPPY. The treasury holds the initial LP shares, apart from the pool’s permanent minimum liquidity. The seed is contributed capital. |
| Swap fees | A pool created by the treasury factory sends one fifth of its swap fee to the collector in the input asset, rounded down to whole token units. The balance accrues under the pool’s LP fee rules. Original PUP and Slipstream pools retain their own fee rules. |
| Settlement | All collected protocol fees go toward test DOGE. Anyone can settle DOGE immediately. Other assets accumulate until an approved route has adequate price history, independent price evidence and depth. |
| Reserve and POL | Of cumulative newly settled DOGE, 70% goes to the reserve vault and 30% is staged for POL, subject to integer rounding. Existing inventory supplies the PUPPY matching leg. New LP shares enter protocol custody. Its LP fees can be collected and settled again. |
| Gauges | Up to 500,000 PUPPY at each of the first 100 weekly boundaries after launch. A week with no eligible vote weight pays zero. Missed periods do not accrue as a lump sum. LPs can stake and claim. |
| Public distribution | Up to 200,000 PUPPY per weekly epoch for 100 epochs starting with the launch epoch. A one-time faucet dispenses 0.1 per wallet, capped at 5 per week. Up to 199,995 per week can be claimed from a published allocation root. |
| Governance | Two of three council owners approve changes through a 48-hour timelock. The guardian can pause treasury conversion and matching. Resuming or migrating vaults requires governance. The existing factory registry retains its original administrator. |

The treasury reports liquid DOGE, DOGE awaiting a match and the DOGE represented by its share of the pool at a specific block. The PUPPY side of the LP contributes zero to that DOGE accounting. The displayed per-million figure is an accounting ratio. Holders trade at market prices and have no individual redemption right. [Tokenomics and worked example](puppy-treasury.md) · [Contracts](../treasury/contracts/)

## Verify activation

The site defaults to PUPPY once its release is verified. The dedicated treasury link shows the pending state until a public manifest exists. Inspect the public deployer, confirmed transaction hashes, launch event, signer set, reserve and custody from the published record at `deployments/puppy-treasury.json`. Check both releases from a checkout with the app dependencies installed.

```sh
node script/check-release.mjs --require-live
node script/treasury-release.mjs --check-published --require-live
```

The treasury verifier checks the Chikyū genesis, original router, shared registry, contract code hashes, full supply, governor roles, signer threshold, timelock, gauge reward token, seed and receipt calldata. The web app reads the wiring again before enabling transactions. Each workflow and the Pages build run the release checks. A rehearsal can use the same chain ID and still has a different genesis.

## Rehearse and release

1. Install the repo’s Foundry toolchain, recursive submodules and app dependencies. Run the contract suite, the web tests and the private wallet rehearsal.
2. Complete the original deployment and verify its published record. Use its registry administrator as the treasury deployment wallet. The bootstrap spends 0.5 test DOGE plus deployment gas. Use the canonical wrapped test DOGE at `0x5300000000000000000000000000000000000004`.
3. For three individual signers, provide the project wallet and two distinct additional addresses controlled by the intended signers. Alternatively export `PUPPY_TREASURY_SAFE` for an existing Chikyū Safe with three separate owners and threshold two. Verify the owners on the explorer before creating the release plan.
4. Generate the unsigned transactions below. Inspect the sender, signing order, deployment addresses and the single 0.5 test DOGE bootstrap. Any other transaction from the deploying account can change the planned contract addresses.

```sh
git submodule update --init --recursive
npm --prefix app ci
forge test
npm --prefix app test
bash script/test-web-local.sh
mkdir -p .local
export PUPPY_DEPLOYER=0xYOUR_PROJECT_WALLET
export PUPPY_LEGACY_ROUTER=0xVERIFIED_ORIGINAL_ROUTER
export PUPPY_OWNER_TWO=0xSECOND_OWNER
export PUPPY_OWNER_THREE=0xTHIRD_OWNER
forge script script/DeployPuppyTreasury.s.sol:DeployPuppyTreasury --rpc-url dogeos_testnet --sender "$PUPPY_DEPLOYER"
```

**Embedded DogeOS wallet.** Use the project’s private loopback wallet app with React 18, Vite, viem and `@dogeos/dogeos-sdk` 4.1.1. Set `VITE_DOGEOS_CLIENT_ID` to that app’s registered public client ID. Run the command below from the release checkout with the absolute path to the existing wallet app. It writes a separate signing page and prints its unique local URL and plan digest. The original signing page remains available. Review one transaction at a time. Each subsequent transaction waits for the signed receipt and checks its sender, destination, calldata, nonce and value. After a reload, the page reconciles recorded hashes against the chain. If a transaction was sent outside that browser, use the receipt recovery tool to reconcile before continuing.

```sh
node script/prepare-treasury-signing.mjs --wallet-app /absolute/path/to/.local/wallet-app
```

For a Foundry keystore instead, use the same deployment script with `--account YOUR_KEYSTORE --sender "$PUPPY_DEPLOYER" --broadcast --slow`. Keep signing credentials in the wallet or keystore. For an embedded release, export the confirmed hashes as an ordered JSON array and pass the matching signed plan to the verifier. Publish the two generated JSON files together through the repository’s normal release checks.

```sh
node script/treasury-release.mjs --publish \
  --broadcast broadcast/DeployPuppyTreasury.s.sol/6281971/dry-run/run-latest.json \
  --hashes .local/treasury-confirmed-hashes.json
node script/treasury-release.mjs --check-published --require-live
```

For a Foundry broadcast, omit `--hashes` and use its mined `run-latest.json`. Local rehearsals use `--check-only`. The public release requires the original verified deployment and canonical public block history.

## Day-to-day operation

Anyone can settle receipts, collect fees earned by POL, convert eligible assets or pair staged DOGE with inventory through the treasury page. The page simulates each price-sensitive action at the displayed block before enabling it. A one-pass CLI supports the same operations for the launch market. Start with a read-only pass. Each subsequent sending pass uses the operator’s own gas and a local Foundry keystore. It cannot set output recipients.

```sh
node script/treasury-keeper.mjs
node script/treasury-keeper.mjs --send --account YOUR_KEEPER_KEYSTORE --from 0xYOUR_KEEPER
```

The front end and CLI operate on PUPPY and canonical WDOGE. A later approved asset also needs its own route, independent DOGE-denominated feed and operator call to `convert`. Review the role and gauge controls before adding markets. Reserve vaults can migrate only into newly created custody with the same manager. The reserve’s liquid DOGE cannot be withdrawn to an operator.

**Price reports.** The launch feed starts empty. Use an independent test-market observation, preserve its source evidence, and have two owners sign the same EIP-712 object. The domain is `PuppySwap test DOGE reference`, version `1`, chain ID `6281971`, and the deployed feed as verifying contract. The type is `DogeQuote(uint256 price,uint64 observedAt,bytes32 sourceHash)`. Price uses 18 decimal places in DOGE per PUPPY. Supply the two distinct signer indices in increasing order when calling `publish`. Compare the signed digest against `digest(price,observedAt,sourceHash)`. The source and signature time must be verifiable. The protocol bootstrap price alone cannot establish an independent market. With no independent quote, DOGE settlement continues while token conversions and POL matching wait.

The pool reference is the ratio of time-integrated reserves across adjacent 30–60 minute observations. The last observation must be at most 30 minutes old. Both its price and the current reserve price must be within 1% of the independent price, whose maximum age is 15 minutes. Each conversion can spend at most 0.5% of input-side reserves. The contract enforces a minimum DOGE receipt and accounts for what actually arrived.

**Public allocations.** Governance may approve one immutable Merkle root for a weekly epoch via the timelock. Publish the allocation list and proofs alongside that root. Use the double-hashed ABI tuple `(uint256 chainId,address budget,uint256 epoch,address beneficiary,uint256 amountWei)` with sorted hash pairs. The recipient calls `claimAllocation(amountWei,proof)` during that epoch. Unused gauge or allocation budget stays in the budget contract. The gauge and public ceilings are enforced separately.

[Deployment source](../script/DeployPuppyTreasury.s.sol) · [Contract integration tests](../test/PuppyTreasury.t.sol) · [Original deployment guide](deployment.md)
