# PUPPY and the DOGE treasury

**Testnet specification · DogeOS Chikyū · chain ID 6281971**

The [release guide](treasury-release.md) documents the implemented contracts, receipt verification and operating procedures. The [treasury dashboard](https://0xaell.github.io/PuppySwap/?series=puppy#treasury) shows the public activation status.

Every fee PuppySwap earns has one destination in this design. The treasury receives test DOGE directly or sells the fee asset for canonical WDOGE. Of each 100 DOGE settled, **70 DOGE goes into a liquid reserve** and **30 DOGE goes into protocol-owned PUPPY/WDOGE liquidity**, paired with PUPPY from a fixed inventory. This keeps most fee income outside the AMM while giving traders deeper liquidity as volume grows. Holders can verify the treasury’s DOGE per token. They trade PUPPY at market prices. The design gives them no right to redeem tokens for DOGE.

## Where the fees come from

| Source | Proposed routing |
| --- | --- |
| Swaps in a new treasury-enabled pool | Take 20% of the swap fee already charged. Credit the remaining 80% to the existing LP and voting reward mechanism. At a 0.30% trading fee, the protocol earns 0.06% of volume. At a 0.05% fee, it earns 0.01%. |
| Trading fees earned on protocol-owned liquidity (POL) | The treasury claims its LP share from the LP portion and sends 100% of that claim to the same DOGE settlement process. |
| Other protocol fees | Each enabled fee contract registers the treasury collector as the sole recipient of protocol revenue. Fees received in DOGE or canonical WDOGE settle at face value. Other assets await conversion. |

The LP share belongs to liquidity providers and, for gauge-staked legacy LPs, passes through the gauge to its fee voting reward contract. Third-party voting incentives belong to their designated recipients. Network gas goes to the chain. An independently funded keeper pays transaction gas. Conversion costs show up in the actual DOGE received. There is no team or keeper percentage of the fee stream.

**Compatibility.** The current legacy code indexes the full swap fee to LP shares. Changing its factory fee changes the price traders pay and does not create a treasury share. The existing script seeds 50 PUP and 0.5 WDOGE of volatile liquidity and sends the LP tokens to the configured admin. An admin-held LP balance qualifies as POL only after its transfer to the treasury’s custody contract. Existing pools can contribute fees on treasury-owned shares. The 20% split requires new pools with a reviewed fee implementation and a disclosed fee schedule. Slipstream needs its own verified fee adapter before any CL fee stream is included. [PuppySwap deployment](../src/PuppyDeployment.sol) · [Pinned pool](https://github.com/aerodrome-finance/contracts/blob/a5fae2e87e490d6b10f133e28cc11bcc58c5346a/contracts/Pool.sol) · [Pool fee defaults](https://github.com/aerodrome-finance/contracts/blob/a5fae2e87e490d6b10f133e28cc11bcc58c5346a/contracts/factories/PoolFactory.sol) · [Gauge fee claims](https://github.com/aerodrome-finance/contracts/blob/a5fae2e87e490d6b10f133e28cc11bcc58c5346a/contracts/gauges/Gauge.sol)

## Supply and incentives

Mint **100 million PUPPY once** for a separate testnet release. The token has a fixed supply and no ongoing mint authority. Locked tokens, escrow balances and the PUPPY side of POL all count in the 100 million denominator from day one.

| Genesis allocation | Amount | Release rule |
| --- | ---: | --- |
| Gauge incentives | 50,000,000 | Up to 500,000 per weekly epoch for 100 epochs, distributed by vePUPPY gauge votes. Unallocated budgets stay in escrow. Skipped weeks do not increase later weekly budgets. |
| POL matching inventory | 30,000,000 | The liquidity manager may pair these tokens with settled DOGE in the designated volatile pool. LP shares return directly to protocol custody. |
| Public test distribution | 20,000,000 | Release up to 200,000 per week for 100 epochs through a published test distribution contract. Publish cumulative claims and the remaining balance. |

The gauge distributor spends existing inventory. Both escrow releases and LP incentives can increase circulating supply and selling pressure even with a fixed total. Once the gauge budget ends, the recurring incentives are the trading fees and any independently funded voting incentives.

The current token’s onchain symbol is **PUP**. Its deployment specifies a 100 million genesis allocation and an Aerodrome-derived minter whose initial weekly gauge amount is 10 million, with separate escrow growth. That policy can dilute backing per token. The proposed **PUPPY** series requires a new testnet token, prefunded gauge distributor and compatible voting escrow and voter wiring. Publish its canonical addresses and start block separately. The two test series have independent supplies and no automatic conversion claim. [Current token](../src/PuppyToken.sol) · [Current deployment](../src/PuppyDeployment.sol) · [Pinned minter](https://github.com/aerodrome-finance/contracts/blob/a5fae2e87e490d6b10f133e28cc11bcc58c5346a/contracts/Minter.sol)

## What happens to a fee

1. **Collect.** Record the source pool, fee type, asset and amount actually received. Route 100% of protocol-owned receipts to the collector. Track each source once. A treasury’s own swap fees are internal recycling when calculating externally earned revenue.
2. **Settle into DOGE.** Keep native DOGE or canonical WDOGE directly. Batch other assets through approved routes with a deadline and enforceable minimum output. Initial test settings use a 30-minute time-weighted quote, an independent reference no older than 15 minutes within 1% of that quote, and at most 1% execution shortfall against the lower quote. Cap each hop’s input at 0.5% of its input-side reserve for a legacy constant-product route. An asset with insufficient depth, price history or a trustworthy reference stays in a visible pending queue. Count only DOGE actually delivered. Publish conversion input, output and reference timestamp. [Canonical WDOGE for this deployment](deployment.md)
3. **Split settled receipts once.** Send 70% to the reserve vault. The other 30% enters a separate POL budget. In integer arithmetic the POL budget receives `floor(settled × 30 / 100)` and the reserve gets the remainder. The split applies to new receipts. Existing reserves do not fund the matching leg.
4. **Add liquidity.** Use a full-range, volatile, constant-product PUPPY/WDOGE pool. Pair POL-budget DOGE with treasury inventory at the pool reserve ratio after checking that ratio against the reference. For example, 180 DOGE at 0.01 DOGE per PUPPY needs 18,000 PUPPY. Enforce both minimum token amounts and minimum LP received. If inventory is short, deploy only the matched amount. Carry the unused DOGE as pending POL. The protocol holds the LP shares unstaked, earns the corresponding swap fees and can claim them into the next settlement.

**Bootstrap.** Initialize the new pair with a separately disclosed test DOGE seed and matching escrow PUPPY. Send the first LP shares directly to protocol custody and publish the seed price, amounts and receipt. Book this as contributed capital. Native fee collection and the 70/30 allocation can run before a second reliable price source exists. Leave further POL deposits and non-DOGE conversions pending whenever their price checks cannot be satisfied.

The pilot reserve vault permits only migration to an approved successor vault. POL principal can move only to a successor custody contract or back into the reserve and matching inventory under a published migration. Use a 2-of-3 testnet multisig with a 48-hour onchain delay for migrations, route changes and adding fee sources. An emergency guardian can pause conversions or liquidity additions. The keeper can execute bounded settlements but cannot name a recipient. Publish module addresses, signers and queued changes before activation.

## Measuring the backing

Snapshot every term at the same finalized block. Count native **test** DOGE and canonical WDOGE one-for-one according to the contract balances that PuppySwap actually owns. Keep seed transfers and donations separate from fee income.

| Metric | Calculation |
| --- | --- |
| Liquid DOGE per PUPPY | (Reserve vault DOGE + reserve vault WDOGE − outstanding DOGE obligations) ÷ full token supply. |
| DOGE currently in POL | Pool WDOGE reserve × treasury-owned LP units ÷ total LP units, including permanently locked minimum liquidity in the denominator. |
| Total treasury DOGE exposure per PUPPY | (Liquid reserve + settled DOGE awaiting POL + DOGE currently in POL) ÷ full token supply. |

Publish pending fee assets in their native quantities and publish outstanding liabilities separately. Unsettled fees, the treasury’s own PUPPY, third-party LP balances, and the native DOGE held by the WDOGE wrapper as collateral for issued WDOGE add zero to the numerator. TVL includes both sides of a pool and cannot serve as a backing figure. Testnet balances express test DOGE and confer no mainnet claim.

## One illustrative week

Assume **1,000,000 DOGE-equivalent of external volume** in a volatile pool, a 0.30% fee, no treasury LP ownership during the earning period, and settlement at the quoted value. Start with zero treasury DOGE. These figures illustrate the policy and do not forecast volume, price or APR.

| Result | Test DOGE |
| --- | ---: |
| Total fees charged to traders | 3,000 |
| LP and voter portion | 2,400 |
| Protocol fees settled into DOGE | 600 |
| Liquid reserve after settlement | 420 |
| DOGE deposited into POL, assuming enough matching PUPPY | 180 |

At the 100 million supply cap this gives **0.00000420 liquid DOGE per PUPPY**, or **0.00000600 DOGE per PUPPY including the DOGE in POL**. A 10% eligible LP share owned throughout the earning period would add a claim on 240 of the 2,400 DOGE-equivalent LP fees. Total treasury receipts would then be 840, split into 588 liquid and 252 for POL. The same 240 must be deducted from the amount attributed to external LPs and voters.

**Price stress.** For the newly added full-range position, hold liquidity ownership constant, assume arbitrage to the new price and ignore subsequent fees and flows. If PUPPY’s price in DOGE halves, the pool releases DOGE and accumulates PUPPY. Its DOGE leg becomes `180 × √0.5 = 127.28`. The reserve still holds **420 DOGE** and total DOGE exposure falls to **547.28**. If PUPPY doubles, the DOGE leg becomes **254.56**. With zero fee revenue, the strategy adds zero DOGE from operations. The market can price PUPPY above or below either accounting measure.

## Testnet acceptance

- Reconcile each pool’s deducted fees to the protocol and LP or voter shares in raw token units, including rounding. Reconcile each settlement to the reserve and POL budget. Retrying a completed batch must not allocate a second time.
- Exercise native DOGE, WDOGE, a marketable fee token and an illiquid faucet token. A stale quote or failed swap must leave its asset queued. A failed LP deposit must leave the matched funds recoverable in their designated contracts.
- Verify custody, the supply cap, both distribution ceilings and the absence of discretionary spending from reserve principal. Show that insufficient matching inventory leaves the remainder in the POL budget.
- Before enabling a new source in public reporting, publish successful testnet receipts for collection, conversion where needed, reserve funding, POL minting and an LP fee claim. Reproduce liquid backing and POL exposure from balances at the published block.
