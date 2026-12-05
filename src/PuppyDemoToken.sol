// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity 0.8.19;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice Testnet-only, valueless liquidity and swap demo asset.
contract PuppyDemoToken is ERC20 {
    uint8 private immutable tokenDecimals;
    uint256 public immutable claimAmount;
    mapping(address => bool) public hasClaimed;

    error AlreadyClaimed();

    constructor(string memory name, string memory symbol, uint8 decimals_, address bootstrap) ERC20(name, symbol) {
        tokenDecimals = decimals_;
        claimAmount = 2_000 * 10 ** uint256(decimals_);
        _mint(bootstrap, 1_000 * 10 ** uint256(decimals_));
    }

    function decimals() public view override returns (uint8) {
        return tokenDecimals;
    }

    /// @notice Mint one allocation to the calling testnet wallet.
    function claim() external {
        if (hasClaimed[msg.sender]) revert AlreadyClaimed();
        hasClaimed[msg.sender] = true;
        _mint(msg.sender, claimAmount);
    }
}
