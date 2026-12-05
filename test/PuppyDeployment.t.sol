// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity 0.8.19;

import {Test} from "forge-std/Test.sol";
import {IRouter} from "contracts/interfaces/IRouter.sol";
import {MockWETH} from "../vendor/aerodrome/test/utils/MockWETH.sol";
import {PuppyDeployment} from "../src/PuppyDeployment.sol";
import {PuppyDemoToken} from "../src/PuppyDemoToken.sol";
import {PuppyToken} from "../src/PuppyToken.sol";

contract PuppyDeploymentTest is Test {
    address private deployer = makeAddr("deployer");
    address private admin = makeAddr("admin");
    address private trader = makeAddr("trader");

    PuppyDeployment.Deployment private protocol;

    function setUp() public {
        vm.warp((1_800_000_000 / uint256(1 weeks)) * 1 weeks + 2 hours);
        vm.roll(10_000_000);
        vm.deal(deployer, 1 ether);
        vm.deal(trader, 1 ether);
        MockWETH wrappedDoge = new MockWETH();

        vm.startPrank(deployer);
        protocol = PuppyDeployment.deploy(
            PuppyDeployment.Config({
                deployer: deployer, admin: admin, wrappedDoge: address(wrappedDoge), seedDemo: true
            })
        );
        vm.stopPrank();
    }

    function testWiresCoreAndTransfersRoles() public {
        assertEq(protocol.pup.symbol(), "PUP");
        assertEq(protocol.pup.totalSupply(), 100_000_000 ether);
        assertEq(protocol.pup.balanceOf(admin), 99_999_950 ether);
        assertEq(protocol.pup.balanceOf(deployer), 0);
        assertEq(protocol.pup.minter(), address(protocol.minter));
        assertEq(protocol.rewardsDistributor.minter(), address(protocol.minter));
        assertEq(protocol.minter.initialized(), true);
        assertEq(protocol.minter.teamRate(), 0);
        assertEq(protocol.minter.pendingTeam(), admin);
        assertEq(protocol.protocolGovernor.pendingVetoer(), admin);
        assertEq(protocol.votingEscrow.team(), admin);
        assertEq(protocol.votingEscrow.allowedManager(), admin);
        assertEq(protocol.votingEscrow.voter(), address(protocol.voter));
        assertEq(protocol.votingEscrow.artProxy(), address(protocol.veArtProxy));
        assertEq(protocol.voter.minter(), address(protocol.minter));
        assertEq(protocol.voter.epochGovernor(), address(protocol.epochGovernor));
        assertEq(protocol.voter.governor(), admin);
        assertEq(protocol.voter.emergencyCouncil(), admin);
        assertEq(protocol.poolFactory.voter(), address(protocol.voter));
        assertEq(protocol.poolFactory.feeManager(), admin);
        assertEq(protocol.poolFactory.pauser(), admin);
        assertEq(protocol.factoryRegistry.owner(), admin);
        assertEq(protocol.airdropDistributor.owner(), admin);
        assertEq(address(protocol.router.weth()), protocol.wrappedDoge);
        assertEq(protocol.router.defaultFactory(), address(protocol.poolFactory));
        assertEq(protocol.router.factoryRegistry(), address(protocol.factoryRegistry));
        assertTrue(protocol.factoryRegistry.isPoolFactoryApproved(address(protocol.poolFactory)));

        vm.startPrank(admin);
        protocol.minter.acceptTeam();
        protocol.protocolGovernor.acceptVetoer();
        vm.stopPrank();
        assertEq(protocol.minter.team(), admin);
        assertEq(protocol.protocolGovernor.vetoer(), admin);
        assertEq(protocol.minter.pendingTeam(), address(0));
        assertEq(protocol.protocolGovernor.pendingVetoer(), address(0));

        vm.expectRevert(PuppyToken.NotMinter.selector);
        vm.prank(deployer);
        protocol.pup.mint(deployer, 1 ether);
    }

    function testSeedsBothMarketsAndCreatesGauges() public {
        assertEq(protocol.poolFactory.allPoolsLength(), 2);
        assertEq(protocol.pupDogePool.stable(), false);
        assertEq(protocol.stablePool.stable(), true);
        assertEq(protocol.pupDogeGauge.stakingToken(), address(protocol.pupDogePool));
        assertEq(protocol.stableGauge.stakingToken(), address(protocol.stablePool));
        assertEq(protocol.pupDogeGauge.rewardToken(), address(protocol.pup));
        assertEq(protocol.voter.gauges(address(protocol.stablePool)), address(protocol.stableGauge));
        assertTrue(protocol.voter.isAlive(address(protocol.pupDogeGauge)));
        assertTrue(protocol.voter.isAlive(address(protocol.stableGauge)));
        assertGt(protocol.pupDogePool.balanceOf(admin), 0);
        assertGt(protocol.stablePool.balanceOf(admin), 0);
        assertEq(protocol.pupDogePool.balanceOf(deployer), 0);
        assertEq(protocol.stablePool.balanceOf(deployer), 0);
        (uint256 pup, uint256 doge) =
            protocol.router.getReserves(address(protocol.pup), protocol.wrappedDoge, false, address(0));
        assertEq(pup, 50 ether);
        assertEq(doge, 0.5 ether);
    }

    function testNativeDogeSwapAndLpFeeClaim() public {
        IRouter.Route[] memory route = _route(protocol.wrappedDoge, address(protocol.pup), false);
        uint256 input = 0.01 ether;
        uint256 quote = protocol.router.getAmountsOut(input, route)[1];
        assertGt(quote, 0);

        vm.prank(trader);
        protocol.router.swapExactETHForTokens{value: input}(quote, route, trader, block.timestamp);
        assertEq(protocol.pup.balanceOf(trader), quote);

        vm.prank(admin);
        (uint256 fee0, uint256 fee1) = protocol.pupDogePool.claimFees();
        assertGt(fee0 + fee1, 0);
    }

    function testStableSwapAcrossTokenDecimalsAndRemoveLiquidity() public {
        IRouter.Route[] memory route = _route(address(protocol.demoUsd), address(protocol.demoUsdc), true);
        uint256 input = 1 ether;
        uint256 quote = protocol.router.getAmountsOut(input, route)[1];
        assertGt(quote, 990_000);
        assertLt(quote, 1_000_000);

        vm.startPrank(trader);
        protocol.demoUsd.claim();
        assertEq(protocol.demoUsd.balanceOf(trader), 2_000 ether);
        vm.expectRevert(PuppyDemoToken.AlreadyClaimed.selector);
        protocol.demoUsd.claim();
        protocol.demoUsd.approve(address(protocol.router), input);
        protocol.router.swapExactTokensForTokens(input, quote, route, trader, block.timestamp);
        vm.stopPrank();
        assertEq(protocol.demoUsdc.balanceOf(trader), quote);

        uint256 liquidity = protocol.stablePool.balanceOf(admin) / 2;
        vm.startPrank(admin);
        protocol.stablePool.approve(address(protocol.router), liquidity);
        (uint256 usd, uint256 cash) = protocol.router
            .removeLiquidity(
                address(protocol.demoUsd), address(protocol.demoUsdc), true, liquidity, 1, 1, admin, block.timestamp
            );
        vm.stopPrank();
        assertGt(usd, 0);
        assertGt(cash, 0);
        assertEq(protocol.demoUsd.balanceOf(admin), usd);
        assertEq(protocol.demoUsdc.balanceOf(admin), cash);
    }

    function testVeLockVoteStakeAndClaimEpochEmissions() public {
        uint256 liquidity = protocol.pupDogePool.balanceOf(admin);
        address[] memory pools = new address[](1);
        pools[0] = address(protocol.pupDogePool);
        uint256[] memory weights = new uint256[](1);
        weights[0] = 1;

        vm.startPrank(admin);
        protocol.pup.approve(address(protocol.votingEscrow), 10_000 ether);
        uint256 lockId = protocol.votingEscrow.createLock(10_000 ether, 52 weeks);
        assertEq(protocol.votingEscrow.ownerOf(lockId), admin);
        bytes memory uri = bytes(protocol.votingEscrow.tokenURI(lockId));
        bytes memory mimeType = bytes("data:application/json;base64,");
        assertGt(uri.length, mimeType.length);
        for (uint256 i; i < mimeType.length; ++i) {
            assertEq(uint8(uri[i]), uint8(mimeType[i]));
        }
        vm.roll(block.number + 1);
        protocol.voter.vote(lockId, pools, weights);
        protocol.pupDogePool.approve(address(protocol.pupDogeGauge), liquidity);
        protocol.pupDogeGauge.deposit(liquidity);
        vm.stopPrank();
        assertGt(protocol.voter.weights(pools[0]), 0);
        assertEq(protocol.pupDogeGauge.balanceOf(admin), liquidity);

        vm.warp(protocol.voter.epochNext(block.timestamp) + 2 hours);
        vm.roll(block.number + 1_000);
        protocol.voter.distribute(0, 2);
        assertGt(protocol.pupDogeGauge.rewardRate(), 0);
        assertEq(protocol.stableGauge.rewardRate(), 0);

        vm.warp(block.timestamp + 1 days);
        uint256 before = protocol.pup.balanceOf(admin);
        vm.startPrank(admin);
        protocol.pupDogeGauge.getReward(admin);
        protocol.pupDogeGauge.withdraw(liquidity);
        vm.stopPrank();
        assertGt(protocol.pup.balanceOf(admin), before);
        assertEq(protocol.pupDogeGauge.balanceOf(admin), 0);
        assertEq(protocol.pupDogePool.balanceOf(admin), liquidity);
    }

    function _route(address tokenIn, address tokenOut, bool stable)
        private
        pure
        returns (IRouter.Route[] memory routes)
    {
        routes = new IRouter.Route[](1);
        routes[0] = IRouter.Route({from: tokenIn, to: tokenOut, stable: stable, factory: address(0)});
    }
}
