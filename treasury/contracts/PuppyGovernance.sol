// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity 0.8.19;

import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";

interface IPuppySafe {
    function getOwners() external view returns (address[] memory);
    function getThreshold() external view returns (uint256);
}

/// @notice Threshold proposer for teams using three individual Chikyū addresses.
/// Teams with an existing 2-of-3 Safe can assign it directly as the timelock proposer.
contract PuppyCouncil {
    address[3] public owners;
    TimelockController public immutable timelock;
    mapping(bytes32 => mapping(address => bool)) public approved;
    mapping(bytes32 => uint8) public approvals;
    event Approval(bytes32 indexed id, address indexed owner, bool granted);

    constructor(address[3] memory members) {
        for (uint256 i; i < 3; ++i) {
            require(members[i] != address(0), "owner");
            for (uint256 j; j < i; ++j) {
                require(members[i] != members[j], "duplicate owner");
            }
        }
        owners = members;
        address[] memory proposers = new address[](1);
        proposers[0] = address(this);
        address[] memory executors = new address[](1); // address(0) permits anyone to execute an approved operation.
        timelock = new TimelockController(48 hours, proposers, executors, address(0));
    }

    modifier onlyOwner() {
        require(msg.sender == owners[0] || msg.sender == owners[1] || msg.sender == owners[2], "owner");
        _;
    }

    function getThreshold() external pure returns (uint256) {
        return 2;
    }

    function getOwners() external view returns (address[] memory members) {
        members = new address[](3);
        for (uint256 i; i < 3; ++i) {
            members[i] = owners[i];
        }
    }

    function approve(address target, bytes calldata data, bytes32 salt) external onlyOwner {
        require(target.code.length > 0, "target");
        bytes32 id = timelock.hashOperation(target, 0, data, bytes32(0), salt);
        require(!approved[id][msg.sender] && !timelock.isOperation(id), "approval");
        approved[id][msg.sender] = true;
        emit Approval(id, msg.sender, true);
        if (++approvals[id] == 2) timelock.schedule(target, 0, data, bytes32(0), salt, timelock.getMinDelay());
    }

    function revoke(address target, bytes calldata data, bytes32 salt) external onlyOwner {
        bytes32 id = timelock.hashOperation(target, 0, data, bytes32(0), salt);
        require(approved[id][msg.sender] && !timelock.isOperationDone(id), "approval");
        if (timelock.isOperationPending(id)) timelock.cancel(id);
        approved[id][msg.sender] = false;
        approvals[id]--;
        emit Approval(id, msg.sender, false);
    }
}
