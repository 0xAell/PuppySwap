// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity 0.8.19;

import {IPool} from "contracts/interfaces/IPool.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

/// @notice Each approved feed quotes test DOGE per whole unit of its base asset.
interface IPuppyFeed {
    function decimals() external view returns (uint8);
    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80);
}

interface IPuppyObservations {
    function observations(uint256 index) external view returns (uint256, uint256, uint256);
}

library PuppyPricing {
    struct Quote {
        uint256 dogePerToken;
        uint256 tokenUnit;
        uint256 tokenReserve;
        uint256 dogeReserve;
    }

    function checked(IPool pool, address asset, IPuppyFeed feed) internal view returns (Quote memory q) {
        require(address(feed) != address(0), "reference unavailable");
        uint8 decimals = IERC20Metadata(asset).decimals();
        require(decimals <= 36, "asset decimals");
        q.tokenUnit = 10 ** uint256(decimals);
        bool first = pool.token0() == asset;
        (uint256 r0, uint256 r1,) = pool.getReserves();
        (q.tokenReserve, q.dogeReserve) = first ? (r0, r1) : (r1, r0);
        uint256 market = _average(pool, first, q.tokenUnit);
        uint256 referencePrice = _reference(feed);
        uint256 spot = Math.mulDiv(q.dogeReserve, q.tokenUnit, q.tokenReserve);
        require(_close(market, referencePrice) && _close(spot, referencePrice), "price disagreement");
        q.dogePerToken = Math.min(market, referencePrice);
    }

    function _average(IPool pool, bool first, uint256 unit) private view returns (uint256) {
        uint256 count = pool.observationLength();
        require(count >= 2, "price history");
        (uint256 previous, uint256 a0, uint256 a1) = IPuppyObservations(address(pool)).observations(count - 2);
        (uint256 last, uint256 b0, uint256 b1) = IPuppyObservations(address(pool)).observations(count - 1);
        require(
            last - previous >= 30 minutes && last - previous <= 60 minutes && block.timestamp - last <= 30 minutes,
            "stale pool"
        );
        return first ? Math.mulDiv(b1 - a1, unit, b0 - a0) : Math.mulDiv(b0 - a0, unit, b1 - a1);
    }

    function _reference(IPuppyFeed feed) private view returns (uint256 price) {
        (uint80 round, int256 answer,, uint256 time, uint80 answered) = feed.latestRoundData();
        require(
            round > 0 && answered >= round && answer > 0 && time > 0 && time <= block.timestamp
                && block.timestamp - time <= 15 minutes,
            "stale reference"
        );
        uint8 decimals = feed.decimals();
        require(decimals <= 36, "feed decimals");
        price = Math.mulDiv(uint256(answer), 1 ether, 10 ** uint256(decimals));
        require(price != 0, "zero price");
    }

    function _close(uint256 value, uint256 referencePrice) private pure returns (bool) {
        uint256 difference = value > referencePrice ? value - referencePrice : referencePrice - value;
        return difference <= referencePrice / 100;
    }
}
