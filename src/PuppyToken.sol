// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity 0.8.19;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";

/// @notice PuppySwap's voting-escrow asset and gauge emission token.
contract PuppyToken is ERC20Permit {
    address public minter;

    error NotMinter();
    error InvalidMinter();

    constructor() ERC20("PuppySwap", "PUP") ERC20Permit("PuppySwap") {
        minter = msg.sender;
    }

    function setMinter(address nextMinter) external {
        if (msg.sender != minter) revert NotMinter();
        if (nextMinter.code.length == 0) revert InvalidMinter();
        minter = nextMinter;
    }

    function mint(address recipient, uint256 amount) external returns (bool) {
        if (msg.sender != minter) revert NotMinter();
        _mint(recipient, amount);
        return true;
    }
}
