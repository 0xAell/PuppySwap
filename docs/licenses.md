# License inventory

| Path or work | Terms |
| --- | --- |
| PuppySwap contract integration and deployment scripts | GPL-3.0-or-later, with the full text in the root [LICENSE](../LICENSE) |
| Original PuppySwap web app | [MIT](../app/LICENSE) |
| [Pinned Aerodrome source](https://github.com/aerodrome-finance/contracts/tree/a5fae2e87e490d6b10f133e28cc11bcc58c5346a) under `vendor/aerodrome` | GPL-2.0-or-later change grant for the files originally under BUSL-1.1, subject to the exact upstream license. Files with separate grants retain their terms. |
| [Pinned Slipstream source](https://github.com/aerodrome-finance/slipstream/tree/5b529b4d418a6d2e394391a153dfbd0c98de937d) | GPL-2.0-or-later change grant for files originally under BUSL-1.1. Preserve separate inherited license notices. |
| [PuppyTickLens](../slipstream/contracts/PuppyTickLens.sol) | GPL-2.0-or-later. Adapted from the single bitmap-reading method in the verified Algebra TickLens used by KittenSwap. The port uses Slipstream tick spacing and has no dependency on the Algebra tick tree. [Verified file and separate SPDX headers](https://hyperevmscan.io/address/0x652071af348a44d38be519fa17ee9183a6e38f99#code) |
| [PuppyFeePool](../treasury/contracts/PuppyFeePool.sol) | GPL-2.0-or-later. Adapts the pinned Aerodrome pool and adds a fixed protocol share before the legacy LP fee index is updated. |
| Nested Solidity and npm dependencies | Each dependency’s license and notices |

## Upstream revision

`vendor/aerodrome` pins `a5fae2e87e490d6b10f133e28cc11bcc58c5346a`. This revision’s license names June 1, 2025 as the latest change date and GPL-2.0-or-later as the change license. The original Business Source License text and file headers remain in the submodule for provenance. Other revisions can have different change dates or grants. [Exact upstream license](https://github.com/aerodrome-finance/contracts/blob/a5fae2e87e490d6b10f133e28cc11bcc58c5346a/LICENSE.md)

At this pin, `Aero.sol`, `Minter.sol`, `ProtocolForwarder.sol`, and `RewardsDistributor.sol` carry separate GPL-3.0-or-later headers. Several interfaces and libraries have MIT headers. One upstream test utility carries AGPL-3.0-only. When reusing those files, preserve their headers and terms. [Pinned contract and test sources](https://github.com/aerodrome-finance/contracts/tree/a5fae2e87e490d6b10f133e28cc11bcc58c5346a)

The optional Slipstream build pins revision `5b529b4d418a6d2e394391a153dfbd0c98de937d`, whose license sets January 1, 2026 as the latest change date. Its source installer verifies archive checksums and the compilation uses the production import graph. The PuppySwap descriptor supplies original position metadata. [Exact Slipstream license](https://github.com/aerodrome-finance/slipstream/blob/5b529b4d418a6d2e394391a153dfbd0c98de937d/LICENSE.md)

## Web distribution

The web build includes the original MIT license and Vite’s bundled dependency notices in its output. [Hosted web app license](https://0xaell.github.io/PuppySwap/LICENSE.txt) · [Hosted dependency notices](https://0xaell.github.io/PuppySwap/THIRD_PARTY_LICENSES.md)

## Reproducing a deployment

Start from the exact PuppySwap revision identified in the deployment record and initialize the recursive submodules with `git submodule update --init --recursive`. The repository supplies contract sources, build configuration, and deployment scripts. See the [deployment runbook](deployment.md) for the network and tooling, and the [third-party notices](../NOTICE.md) for attribution.

The upstream project names identify source provenance. PuppySwap uses its own branding.

## Interface provenance

PuppySwap’s pool directory, wallet position controls and separate fee and emissions claims were implemented for the pinned Aerodrome contracts. KittenSwap’s public product informed those workflows. The site uses original layout, copy, styling and Doge artwork. [KittenSwap product documentation](https://docs.kittenswap.finance/introduction)
