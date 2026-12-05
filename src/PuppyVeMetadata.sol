// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity 0.8.19;

import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {IVotingEscrow} from "contracts/interfaces/IVotingEscrow.sol";

/// @notice On-chain metadata for PuppySwap voting-escrow NFTs.
contract PuppyVeMetadata {
    using Strings for uint256;

    IVotingEscrow public immutable ve;

    constructor(address escrow) {
        ve = IVotingEscrow(escrow);
    }

    /// @dev VotingEscrow calls this selector through its art proxy interface.
    function tokenURI(uint256 tokenId) external view returns (string memory) {
        IVotingEscrow.LockedBalance memory lock = ve.locked(tokenId);
        string memory id = tokenId.toString();
        string memory image = Base64.encode(_draw(id));
        string memory unlock = lock.isPermanent ? "Permanent" : lock.end.toString();
        string memory traits = string.concat(
            '[{"trait_type":"Locked PUP (wei)","value":"',
            uint256(int256(lock.amount)).toString(),
            '"},{"trait_type":"Voting power (wei)","value":"',
            ve.balanceOfNFTAt(tokenId, block.timestamp).toString(),
            '"},{"trait_type":"Unlock (Unix time)","value":"',
            unlock,
            '"}]'
        );
        return string.concat(
            "data:application/json;base64,",
            Base64.encode(
                bytes(
                    string.concat(
                        '{"name":"PuppySwap Lock #',
                        id,
                        '","description":"PUP locked for PuppySwap governance and gauge voting.","image":"data:image/svg+xml;base64,',
                        image,
                        '","attributes":',
                        traits,
                        "}"
                    )
                )
            )
        );
    }

    function _draw(string memory id) private pure returns (bytes memory) {
        return bytes(
            string.concat(
                '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 420">',
                '<rect width="420" height="420" rx="32" fill="#17272a"/>',
                '<circle cx="210" cy="180" r="112" fill="#213a3d"/>',
                '<g fill="#f6c976"><ellipse cx="149" cy="160" rx="17" ry="24" transform="rotate(-25 149 160)"/>',
                '<ellipse cx="187" cy="136" rx="17" ry="24" transform="rotate(-9 187 136)"/>',
                '<ellipse cx="230" cy="136" rx="17" ry="24" transform="rotate(9 230 136)"/>',
                '<ellipse cx="270" cy="160" rx="17" ry="24" transform="rotate(25 270 160)"/>',
                '<path d="M159 218c0-18 28-49 51-49s51 31 51 49c0 16-11 26-27 26-10 0-17-5-24-5s-14 5-24 5c-16 0-27-10-27-26z"/></g>',
                '<g fill="#fff4db" text-anchor="middle" font-family="system-ui,sans-serif">',
                '<text x="210" y="326" font-size="32" font-weight="700">PuppySwap</text>',
                '<text x="210" y="364" font-size="19">LOCK #',
                id,
                "</text></g></svg>"
            )
        );
    }
}
