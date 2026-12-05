// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity 0.8.19;

import {Script} from "forge-std/Script.sol";
import {PuppyDeployment} from "../src/PuppyDeployment.sol";

/// @notice Record transactions from an external wallet or broadcast with a Foundry-managed signer.
contract DeployPuppySwap is Script {
    uint256 internal constant DOGEOS_TESTNET_CHAIN_ID = 6_281_971;
    address internal constant WDOGE = 0x5300000000000000000000000000000000000004;

    error WrongChain(uint256 actual);
    error InsufficientBalance(uint256 actual, uint256 required);

    function run() external {
        if (block.chainid != DOGEOS_TESTNET_CHAIN_ID) revert WrongChain(block.chainid);

        address deployer = vm.envAddress("PUPPY_DEPLOYER");
        address admin = vm.envOr("PUPPY_ADMIN", deployer);
        bool seedDemo = vm.envOr("PUPPY_SEED_DEMO", true);
        uint256 minimumBalance = seedDemo ? 0.51 ether : 0.01 ether;
        if (deployer.balance < minimumBalance) revert InsufficientBalance(deployer.balance, minimumBalance);

        vm.startBroadcast(deployer);
        PuppyDeployment.Deployment memory deployed = PuppyDeployment.deploy(
            PuppyDeployment.Config({deployer: deployer, admin: admin, wrappedDoge: WDOGE, seedDemo: seedDemo})
        );
        vm.stopBroadcast();

        _writeAddresses(deployed, deployer, admin);
    }

    function _writeAddresses(PuppyDeployment.Deployment memory deployed, address deployer, address admin) private {
        string memory object = "addresses";
        vm.serializeAddress(object, "deployer", deployer);
        vm.serializeAddress(object, "admin", admin);
        vm.serializeAddress(object, "pup", address(deployed.pup));
        vm.serializeAddress(object, "forwarder", address(deployed.forwarder));
        vm.serializeAddress(object, "poolImplementation", address(deployed.poolImplementation));
        vm.serializeAddress(object, "poolFactory", address(deployed.poolFactory));
        vm.serializeAddress(object, "factoryRegistry", address(deployed.factoryRegistry));
        vm.serializeAddress(object, "votingRewardsFactory", address(deployed.votingRewardsFactory));
        vm.serializeAddress(object, "gaugeFactory", address(deployed.gaugeFactory));
        vm.serializeAddress(object, "managedRewardsFactory", address(deployed.managedRewardsFactory));
        vm.serializeAddress(object, "votingEscrow", address(deployed.votingEscrow));
        vm.serializeAddress(object, "veArtProxy", address(deployed.veArtProxy));
        vm.serializeAddress(object, "rewardsDistributor", address(deployed.rewardsDistributor));
        vm.serializeAddress(object, "voter", address(deployed.voter));
        vm.serializeAddress(object, "router", address(deployed.router));
        vm.serializeAddress(object, "minter", address(deployed.minter));
        vm.serializeAddress(object, "airdropDistributor", address(deployed.airdropDistributor));
        vm.serializeAddress(object, "protocolGovernor", address(deployed.protocolGovernor));
        vm.serializeAddress(object, "epochGovernor", address(deployed.epochGovernor));
        vm.serializeAddress(object, "wrappedDoge", deployed.wrappedDoge);
        vm.serializeAddress(object, "demoUsd", address(deployed.demoUsd));
        vm.serializeAddress(object, "demoUsdc", address(deployed.demoUsdc));
        vm.serializeAddress(object, "pupDogePool", address(deployed.pupDogePool));
        vm.serializeAddress(object, "pupDogeGauge", address(deployed.pupDogeGauge));
        vm.serializeAddress(object, "stablePool", address(deployed.stablePool));
        string memory contents = vm.serializeAddress(object, "stableGauge", address(deployed.stableGauge));
        vm.writeJson(contents, ".local/deployment-addresses.json");
    }
}
