// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity 0.8.19;

import {Forwarder} from "@opengsn/contracts/src/forwarder/Forwarder.sol";
import {AirdropDistributor} from "contracts/AirdropDistributor.sol";
import {EpochGovernor} from "contracts/EpochGovernor.sol";
import {Minter} from "contracts/Minter.sol";
import {Pool} from "contracts/Pool.sol";
import {ProtocolGovernor} from "contracts/ProtocolGovernor.sol";
import {RewardsDistributor} from "contracts/RewardsDistributor.sol";
import {Router} from "contracts/Router.sol";
import {Voter} from "contracts/Voter.sol";
import {VotingEscrow} from "contracts/VotingEscrow.sol";
import {FactoryRegistry} from "contracts/factories/FactoryRegistry.sol";
import {GaugeFactory} from "contracts/factories/GaugeFactory.sol";
import {ManagedRewardsFactory} from "contracts/factories/ManagedRewardsFactory.sol";
import {PoolFactory} from "contracts/factories/PoolFactory.sol";
import {VotingRewardsFactory} from "contracts/factories/VotingRewardsFactory.sol";
import {Gauge} from "contracts/gauges/Gauge.sol";
import {IMinter} from "contracts/interfaces/IMinter.sol";
import {PuppyDemoToken} from "./PuppyDemoToken.sol";
import {PuppyToken} from "./PuppyToken.sol";
import {PuppyVeMetadata} from "./PuppyVeMetadata.sol";

/// @notice Install the legacy AMM, voting escrow, gauge factories and reward contracts.
/// @dev Internal so Forge can broadcast each creation and configuration call directly from the signer.
library PuppyDeployment {
    uint256 internal constant GENESIS_PUP = 100_000_000 ether;
    uint256 internal constant DEMO_PUP = 50 ether;
    uint256 internal constant DEMO_DOGE = 0.5 ether;
    uint256 internal constant DEMO_USD = 1_000 ether;
    uint256 internal constant DEMO_CASH = 1_000e6;

    struct Config {
        address deployer;
        address admin;
        address wrappedDoge;
        bool seedDemo;
    }

    struct Deployment {
        PuppyToken pup;
        Forwarder forwarder;
        Pool poolImplementation;
        PoolFactory poolFactory;
        FactoryRegistry factoryRegistry;
        VotingRewardsFactory votingRewardsFactory;
        GaugeFactory gaugeFactory;
        ManagedRewardsFactory managedRewardsFactory;
        VotingEscrow votingEscrow;
        PuppyVeMetadata veArtProxy;
        RewardsDistributor rewardsDistributor;
        Voter voter;
        Router router;
        Minter minter;
        AirdropDistributor airdropDistributor;
        ProtocolGovernor protocolGovernor;
        EpochGovernor epochGovernor;
        address wrappedDoge;
        PuppyDemoToken demoUsd;
        PuppyDemoToken demoUsdc;
        Pool pupDogePool;
        Gauge pupDogeGauge;
        Pool stablePool;
        Gauge stableGauge;
    }

    error InvalidConfig();

    function deploy(Config memory config) internal returns (Deployment memory deployed) {
        if (config.deployer == address(0) || config.admin == address(0) || config.wrappedDoge.code.length == 0) {
            revert InvalidConfig();
        }

        deployed.pup = new PuppyToken();
        deployed.wrappedDoge = config.wrappedDoge;
        _deployFactories(deployed);
        _deployCore(deployed);
        _initialize(deployed, config);
        if (config.seedDemo) _seedDemo(deployed, config);
        _assignRoles(deployed, config);
    }

    function _deployFactories(Deployment memory deployed) private {
        deployed.poolImplementation = new Pool();
        deployed.poolFactory = new PoolFactory(address(deployed.poolImplementation));
        deployed.votingRewardsFactory = new VotingRewardsFactory();
        deployed.gaugeFactory = new GaugeFactory();
        deployed.managedRewardsFactory = new ManagedRewardsFactory();
        deployed.factoryRegistry = new FactoryRegistry(
            address(deployed.poolFactory),
            address(deployed.votingRewardsFactory),
            address(deployed.gaugeFactory),
            address(deployed.managedRewardsFactory)
        );
    }

    function _deployCore(Deployment memory deployed) private {
        deployed.forwarder = new Forwarder();
        deployed.forwarder.registerDomainSeparator("PuppySwap", "1");
        deployed.votingEscrow =
            new VotingEscrow(address(deployed.forwarder), address(deployed.pup), address(deployed.factoryRegistry));
        deployed.veArtProxy = new PuppyVeMetadata(address(deployed.votingEscrow));
        deployed.rewardsDistributor = new RewardsDistributor(address(deployed.votingEscrow));
        deployed.voter =
            new Voter(address(deployed.forwarder), address(deployed.votingEscrow), address(deployed.factoryRegistry));
        deployed.router = new Router(
            address(deployed.forwarder),
            address(deployed.factoryRegistry),
            address(deployed.poolFactory),
            address(deployed.voter),
            deployed.wrappedDoge
        );
        deployed.minter =
            new Minter(address(deployed.voter), address(deployed.votingEscrow), address(deployed.rewardsDistributor));
        deployed.airdropDistributor = new AirdropDistributor(address(deployed.votingEscrow));
        deployed.protocolGovernor = new ProtocolGovernor(deployed.votingEscrow);
        deployed.epochGovernor =
            new EpochGovernor(address(deployed.forwarder), deployed.votingEscrow, address(deployed.minter));
    }

    function _initialize(Deployment memory deployed, Config memory config) private {
        deployed.votingEscrow.setArtProxy(address(deployed.veArtProxy));
        deployed.votingEscrow.setVoterAndDistributor(address(deployed.voter), address(deployed.rewardsDistributor));
        deployed.votingEscrow.setAllowedManager(config.admin);
        deployed.rewardsDistributor.setMinter(address(deployed.minter));
        deployed.pup.setMinter(address(deployed.minter));
        deployed.poolFactory.setVoter(address(deployed.voter));

        address[] memory tokens = new address[](2);
        tokens[0] = address(deployed.pup);
        tokens[1] = deployed.wrappedDoge;
        deployed.voter.initialize(tokens, address(deployed.minter));

        uint256 allocationCount = config.seedDemo ? 2 : 1;
        address[] memory recipients = new address[](allocationCount);
        uint256[] memory amounts = new uint256[](allocationCount);
        recipients[0] = config.admin;
        amounts[0] = GENESIS_PUP;
        if (config.seedDemo) {
            recipients[1] = config.deployer;
            amounts[0] -= DEMO_PUP;
            amounts[1] = DEMO_PUP;
        }
        deployed.minter
            .initialize(
                IMinter.AirdropParams({
                    liquidWallets: recipients,
                    liquidAmounts: amounts,
                    lockedWallets: new address[](0),
                    lockedAmounts: new uint256[](0)
                })
            );
        deployed.minter.setTeamRate(0);
    }

    function _seedDemo(Deployment memory deployed, Config memory config) private {
        deployed.demoUsd = new PuppyDemoToken("Test Puppy Dollar", "tPUSD", 18, config.deployer);
        deployed.demoUsdc = new PuppyDemoToken("Test Puppy Cash", "tPCASH", 6, config.deployer);
        deployed.voter.whitelistToken(address(deployed.demoUsd), true);
        deployed.voter.whitelistToken(address(deployed.demoUsdc), true);

        uint256 deadline = block.timestamp + 1 hours;
        deployed.pup.approve(address(deployed.router), DEMO_PUP);
        deployed.router.addLiquidityETH{value: DEMO_DOGE}(
            address(deployed.pup), false, DEMO_PUP, DEMO_PUP, DEMO_DOGE, config.admin, deadline
        );
        deployed.pupDogePool = Pool(deployed.poolFactory.getPool(address(deployed.pup), deployed.wrappedDoge, false));
        deployed.pupDogeGauge =
            Gauge(deployed.voter.createGauge(address(deployed.poolFactory), address(deployed.pupDogePool)));

        deployed.demoUsd.approve(address(deployed.router), DEMO_USD);
        deployed.demoUsdc.approve(address(deployed.router), DEMO_CASH);
        deployed.router
            .addLiquidity(
                address(deployed.demoUsd),
                address(deployed.demoUsdc),
                true,
                DEMO_USD,
                DEMO_CASH,
                DEMO_USD,
                DEMO_CASH,
                config.admin,
                deadline
            );
        deployed.stablePool =
            Pool(deployed.poolFactory.getPool(address(deployed.demoUsd), address(deployed.demoUsdc), true));
        deployed.stableGauge =
            Gauge(deployed.voter.createGauge(address(deployed.poolFactory), address(deployed.stablePool)));
    }

    function _assignRoles(Deployment memory deployed, Config memory config) private {
        deployed.voter.setEpochGovernor(address(deployed.epochGovernor));
        deployed.voter.setEmergencyCouncil(config.admin);
        deployed.voter.setGovernor(config.admin);
        deployed.votingEscrow.setTeam(config.admin);
        deployed.poolFactory.setFeeManager(config.admin);
        deployed.poolFactory.setPauser(config.admin);
        deployed.factoryRegistry.transferOwnership(config.admin);
        deployed.airdropDistributor.transferOwnership(config.admin);

        // The pinned upstream Minter and ProtocolGovernor require explicit acceptance by a new admin.
        if (config.deployer != config.admin) {
            deployed.minter.setTeam(config.admin);
            deployed.protocolGovernor.setVetoer(config.admin);
        }
    }
}
