// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity =0.7.6;

import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";

/// @notice PuppySwap position metadata without mutable external dependencies.
contract PuppyPositionDescriptor {
    function tokenURI(address, uint256 tokenId) external pure returns (string memory) {
        return string(abi.encodePacked(
            "data:application/json,%7B%22name%22%3A%22PuppySwap%20Position%20%23",
            Strings.toString(tokenId),
            "%22%2C%22description%22%3A%22PuppySwap%20concentrated%20liquidity%20position%20on%20DogeOS%20Chikyu.%22%7D"
        ));
    }
}
