// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity 0.8.19;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {IPuppySafe} from "./PuppyGovernance.sol";

/// @notice Independent, timestamped DOGE quotes. A fresh report requires two distinct attestors.
contract PuppyReference is EIP712 {
    address public immutable asset;
    address public immutable quoteAsset;
    IPuppySafe public immutable council;
    uint8 public constant decimals = 18;
    bytes32 public constant REPORT = keccak256("DogeQuote(uint256 price,uint64 observedAt,bytes32 sourceHash)");
    uint80 public round;
    uint64 public observedAt;
    uint256 public price;
    event QuotePublished(uint80 indexed round, uint256 price, uint64 observedAt, bytes32 indexed sourceHash);

    constructor(address base, address doge, IPuppySafe signers) EIP712("PuppySwap test DOGE reference", "1") {
        asset = base;
        quoteAsset = doge;
        council = signers;
        require(signers.getThreshold() == 2 && signers.getOwners().length == 3, "2-of-3 required");
    }

    function digest(uint256 value, uint64 time, bytes32 sourceHash) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(REPORT, value, time, sourceHash)));
    }

    function publish(
        uint256 value,
        uint64 time,
        bytes32 sourceHash,
        uint8[2] calldata indices,
        bytes[2] calldata signatures
    ) external {
        require(value > 0 && value <= uint256(type(int256).max) && sourceHash != 0, "price evidence");
        require(time > observedAt && time <= block.timestamp && block.timestamp - time <= 15 minutes, "quote time");
        address[] memory members = council.getOwners();
        require(
            council.getThreshold() == 2 && members.length == 3 && indices[0] < indices[1] && indices[1] < 3, "attestors"
        );
        require(members[indices[0]] != members[indices[1]], "duplicate attestor");
        bytes32 hash = digest(value, time, sourceHash);
        for (uint256 i; i < 2; ++i) {
            require(SignatureChecker.isValidSignatureNow(members[indices[i]], hash, signatures[i]), "signature");
        }
        price = value;
        observedAt = time;
        emit QuotePublished(++round, value, time, sourceHash);
    }

    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        return (round, int256(price), observedAt, observedAt, round);
    }
}
