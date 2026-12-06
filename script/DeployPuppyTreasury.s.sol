// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity 0.8.19;

import {Script} from "forge-std/Script.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {IRouter} from "contracts/interfaces/IRouter.sol";
import {FactoryRegistry} from "contracts/factories/FactoryRegistry.sol";
import {PuppyCouncil, IPuppySafe} from "../treasury/contracts/PuppyGovernance.sol";
import {PuppyTreasuryDeployment} from "../treasury/contracts/PuppyTreasuryDeployment.sol";

contract DeployPuppyTreasury is Script {
    address internal constant WDOGE = 0x5300000000000000000000000000000000000004;

    function run() external {
        require(block.chainid == 6281971, "DogeOS Chikyu only");
        address signer = vm.envAddress("PUPPY_DEPLOYER");
        IRouter legacy = IRouter(vm.envAddress("PUPPY_LEGACY_ROUTER"));
        require(address(legacy.weth()) == WDOGE && signer.balance >= 0.51 ether, "network or funds");
        require(FactoryRegistry(legacy.factoryRegistry()).owner() == signer, "registry owner required");
        address safe = vm.envOr("PUPPY_TREASURY_SAFE", address(0));
        vm.startBroadcast(signer);
        address proposer;
        address delay;
        if (safe != address(0)) {
            address[] memory members = IPuppySafe(safe).getOwners();
            require(IPuppySafe(safe).getThreshold() == 2 && members.length == 3, "2-of-3 Safe required");
            for (uint256 i; i < members.length; ++i) {
                require(members[i] != address(0), "zero Safe owner");
                for (uint256 j; j < i; ++j) {
                    require(members[i] != members[j], "duplicate Safe owner");
                }
            }
            address[] memory proposers = new address[](1);
            proposers[0] = safe;
            address[] memory executors = new address[](1);
            delay = address(new TimelockController(48 hours, proposers, executors, address(0)));
            proposer = safe;
        } else {
            address[3] memory owners = [signer, vm.envAddress("PUPPY_OWNER_TWO"), vm.envAddress("PUPPY_OWNER_THREE")];
            PuppyCouncil council = new PuppyCouncil(owners);
            proposer = address(council);
            delay = address(council.timelock());
        }
        PuppyTreasuryDeployment.Release memory r =
            PuppyTreasuryDeployment.deploy(legacy, delay, signer, IPuppySafe(proposer));
        vm.stopBroadcast();
        string memory key = "treasury";
        vm.serializeAddress(key, "signer", signer);
        vm.serializeAddress(key, "legacyRouter", address(legacy));
        vm.serializeAddress(key, "proposer", proposer);
        vm.serializeAddress(key, "timelock", delay);
        vm.serializeAddress(key, "token", address(r.treasury.puppy()));
        vm.serializeAddress(key, "treasury", address(r.treasury));
        vm.serializeAddress(key, "budget", address(r.treasury.budget()));
        vm.serializeAddress(key, "inventory", address(r.treasury.inventory()));
        vm.serializeAddress(key, "factory", address(r.factory));
        vm.serializeAddress(key, "router", address(r.router));
        vm.serializeAddress(key, "voter", address(r.voter));
        vm.serializeAddress(key, "escrow", address(r.escrow));
        vm.serializeAddress(key, "distributor", address(r.distributor));
        vm.serializeAddress(key, "pool", address(r.pool));
        vm.serializeAddress(key, "feed", address(r.feed));
        vm.writeJson(vm.serializeAddress(key, "gauge", r.gauge), ".local/treasury-addresses.json");
    }
}
