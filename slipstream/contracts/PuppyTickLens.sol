// SPDX-License-Identifier: GPL-2.0-or-later
pragma solidity =0.7.6;
pragma abicoder v2;

import "contracts/core/interfaces/ICLPool.sol";

/// @title Read initialized ticks in one Slipstream bitmap word
/// @dev Adapted from Algebra Integral 1.2.1 TickLens as deployed by KittenSwap.
/// Original credits Uniswap Labs (https://github.com/Uniswap/v3-periphery).
/// PuppySwap uses the Slipstream bitmap, tick spacing and tick layout. See NOTICE.md.
contract PuppyTickLens {
    struct PopulatedTick {
        int24 tick;
        int128 liquidityNet;
        uint128 liquidityGross;
    }

    function getPopulatedTicksInWord(address pool, int16 word)
        external
        view
        returns (PopulatedTick[] memory populatedTicks)
    {
        ICLPool market = ICLPool(pool);
        uint256 bitmap = market.tickBitmap(word);
        uint256 count;
        for (uint256 i; i < 256; i++) {
            if (bitmap & (uint256(1) << i) != 0) count++;
        }

        populatedTicks = new PopulatedTick[](count);
        int24 spacing = market.tickSpacing();
        for (uint256 i; i < 256; i++) {
            if (bitmap & (uint256(1) << i) != 0) {
                int24 tick = int24((int256(word) * 256 + int256(i)) * int256(spacing));
                (uint128 gross, int128 net, , , , , , , , ) = market.ticks(tick);
                populatedTicks[--count] = PopulatedTick(tick, net, gross);
            }
        }
    }
}
