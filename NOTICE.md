# Third-party notices

PuppySwap’s legacy AMM derives from Aerodrome Finance’s contracts, which in turn derive from Velodrome v2. The upstream license identifies Perpetual Cyclist Services LLC as the licensor and records a 2023 copyright notice for the licensed work. File-level and nested dependency notices are included in the pinned upstream source. [Upstream license](https://github.com/aerodrome-finance/contracts/blob/a5fae2e87e490d6b10f133e28cc11bcc58c5346a/LICENSE.md)

| Component | Source | Terms |
| --- | --- | --- |
| Legacy contracts | [Aerodrome Finance, `a5fae2e`](https://github.com/aerodrome-finance/contracts/tree/a5fae2e87e490d6b10f133e28cc11bcc58c5346a) | The dated BUSL-1.1 grant for this revision changed to GPL-2.0-or-later by June 1, 2025. Files with separate SPDX identifiers retain their terms. |
| Concentrated liquidity | [Aerodrome Slipstream, `5b529b4`](https://github.com/aerodrome-finance/slipstream/tree/5b529b4d418a6d2e394391a153dfbd0c98de937d) | The dated BUSL-1.1 grant changed to GPL-2.0-or-later by January 1, 2026. Preserve separate notices for inherited and independently licensed files. |
| Solidity dependencies | [Pinned upstream submodules](https://github.com/aerodrome-finance/contracts/blob/a5fae2e87e490d6b10f133e28cc11bcc58c5346a/.gitmodules) | See each dependency’s license and file notices. |
| Web dependencies | [App lockfile](app/package-lock.json) | See the license accompanying each resolved dependency. |

PuppySwap added its own DogeOS integration, test deployment configuration, and web interface. Refer to the [license inventory](docs/licenses.md) for details and source-reproduction instructions.
