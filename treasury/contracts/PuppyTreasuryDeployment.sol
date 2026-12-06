// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity 0.8.19;

import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {PoolFactory} from "contracts/factories/PoolFactory.sol";
import {FactoryRegistry} from "contracts/factories/FactoryRegistry.sol";
import {VotingEscrow} from "contracts/VotingEscrow.sol";
import {RewardsDistributor} from "contracts/RewardsDistributor.sol";
import {Voter} from "contracts/Voter.sol";
import {Router} from "contracts/Router.sol";
import {IVoter} from "contracts/interfaces/IVoter.sol";
import {IRouter} from "contracts/interfaces/IRouter.sol";
import {PuppyTreasury, IPuppyMarket} from "./PuppyTreasury.sol";
import {PuppyFeePool} from "./PuppyFeePool.sol";
import {PuppyReference} from "./PuppyReference.sol";
import {IPuppySafe} from "./PuppyGovernance.sol";

contract PuppyTreasuryLockArt {
    using Strings for uint256;
    VotingEscrow public immutable escrow;

    constructor(VotingEscrow ve) {
        escrow = ve;
    }

    function tokenURI(uint256 id) external view returns (string memory) {
        return string.concat(
            "data:application/json;base64,",
            Base64.encode(
                bytes(
                    string.concat(
                        '{"name":"PuppySwap PUPPY lock #',
                        id.toString(),
                        '","description":"A voting lock for the PUPPY treasury markets on DogeOS Chikyu.",',
                        '"attributes":[{"trait_type":"Voting power (wei)","value":"',
                        escrow.balanceOfNFTAt(id, block.timestamp).toString(),
                        '"}]}'
                    )
                )
            )
        );
    }
}

/// @notice Adds a separate fixed-supply voting and fee market to the existing PuppySwap registry.
library PuppyTreasuryDeployment {
    struct Release {
        PuppyTreasury treasury;
        PuppyFeePool implementation;
        PoolFactory factory;
        VotingEscrow escrow;
        RewardsDistributor distributor;
        Voter voter;
        Router router;
        IPuppyMarket pool;
        address gauge;
        PuppyReference feed;
    }

    function deploy(IRouter legacy, address timelock, address guardian, IPuppySafe signers)
        internal
        returns (Release memory r)
    {
        FactoryRegistry registry = FactoryRegistry(legacy.factoryRegistry());
        address forwarder = IVoter(legacy.voter()).forwarder();
        r.treasury = new PuppyTreasury(legacy, timelock, guardian);
        r.implementation = new PuppyFeePool(address(r.treasury));
        r.factory = new PoolFactory(address(r.implementation));
        r.escrow = new VotingEscrow(forwarder, address(r.treasury.puppy()), address(registry));
        r.distributor = new RewardsDistributor(address(r.escrow));
        r.voter = new Voter(forwarder, address(r.escrow), address(registry));
        r.router =
            new Router(forwarder, address(registry), address(r.factory), address(r.voter), address(legacy.weth()));
        r.escrow.setArtProxy(address(new PuppyTreasuryLockArt(r.escrow)));
        r.escrow.setVoterAndDistributor(address(r.voter), address(r.distributor));
        r.escrow.setAllowedManager(timelock);
        r.distributor.setMinter(address(r.treasury.budget()));
        r.factory.setVoter(address(r.voter));
        (address votingRewards, address gauges) = registry.factoriesToPoolFactory(legacy.defaultFactory());
        registry.approve(address(r.factory), votingRewards, gauges);
        address[] memory assets = new address[](2);
        assets[0] = address(r.treasury.puppy());
        assets[1] = address(legacy.weth());
        r.voter.initialize(assets, address(r.treasury.budget()));
        r.pool = IPuppyMarket(r.factory.createPool(assets[0], assets[1], false));
        r.gauge = r.voter.createGauge(address(r.factory), address(r.pool));
        r.feed = new PuppyReference(assets[0], assets[1], signers);
        r.treasury.launch{value: 0.5 ether}(IRouter(address(r.router)), r.pool, r.feed);
        r.voter.setEpochGovernor(timelock);
        r.voter.setEmergencyCouncil(timelock);
        r.voter.setGovernor(timelock);
        r.escrow.setTeam(timelock);
        r.factory.setFeeManager(timelock);
        r.factory.setPauser(timelock);
    }
}
