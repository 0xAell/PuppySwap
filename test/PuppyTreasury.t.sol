// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity 0.8.19;

import {Test} from "forge-std/Test.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {IRouter} from "contracts/interfaces/IRouter.sol";
import {Gauge} from "contracts/gauges/Gauge.sol";
import {MockWETH} from "../vendor/aerodrome/test/utils/MockWETH.sol";
import {PuppyDeployment} from "../src/PuppyDeployment.sol";
import {PuppyTreasuryDeployment} from "../treasury/contracts/PuppyTreasuryDeployment.sol";
import {PuppyCouncil, IPuppySafe} from "../treasury/contracts/PuppyGovernance.sol";
import {PuppyTreasury, PuppyVault} from "../treasury/contracts/PuppyTreasury.sol";
import {PuppyFixedToken, PuppyBudget} from "../treasury/contracts/PuppyAssets.sol";

contract PuppyTreasuryTest is Test {
    PuppyDeployment.Deployment internal legacy;
    PuppyTreasuryDeployment.Release internal r;
    PuppyTreasury internal t;
    PuppyFixedToken internal token;
    PuppyBudget internal budget;
    PuppyCouncil internal council;
    MockWETH internal doge;
    address internal deployer;
    address internal trader;
    uint256 internal constant FIRST = 101;
    uint256 internal constant SECOND = 102;

    function setUp() public {
        vm.warp(1_800_000_000 / uint256(1 weeks) * 1 weeks + 2 hours);
        vm.roll(10_000_000);
        deployer = vm.addr(FIRST);
        trader = makeAddr("test trader");
        vm.deal(deployer, 4 ether);
        vm.deal(trader, 2 ether);
        doge = new MockWETH();
        vm.startPrank(deployer);
        legacy = PuppyDeployment.deploy(PuppyDeployment.Config(deployer, deployer, address(doge), true));
        address[3] memory members = [deployer, vm.addr(SECOND), makeAddr("third test signer")];
        council = new PuppyCouncil(members);
        r = PuppyTreasuryDeployment.deploy(
            IRouter(address(legacy.router)), address(council.timelock()), deployer, IPuppySafe(address(council))
        );
        vm.stopPrank();
        t = r.treasury;
        token = t.puppy();
        budget = t.budget();
    }

    function testProtocolAttachmentSupplyAndFunding() public {
        assertEq(token.symbol(), "PUPPY");
        assertEq(token.totalSupply(), 100_000_000 ether);
        assertEq(token.balanceOf(address(budget)), 70_000_000 ether);
        assertEq(token.balanceOf(address(t.inventory())), 30_000_000 ether - 50 ether);
        assertEq(r.voter.minter(), address(budget));
        assertEq(r.escrow.token(), address(token));
        assertEq(r.factory.feeManager(), address(council.timelock()));
        assertEq(legacy.router.poolFor(address(token), address(doge), false, address(r.factory)), address(r.pool));
        assertEq(legacy.votingEscrow.token(), address(legacy.pup));
        (uint256 liquid, uint256 staging, uint256 inPool, uint256 supply) = t.backing();
        assertEq(liquid + staging, 0);
        assertEq(supply, token.totalSupply());
        assertApproxEqAbs(inPool, 0.5 ether, 1000);
        assertEq(t.totalSettled(), 0);
    }

    function testSwapThroughLegacyRouterPaysTwentyPercentAndCompoundsLPFees() public {
        IRouter.Route[] memory route = new IRouter.Route[](1);
        route[0] = IRouter.Route(address(doge), address(token), false, address(r.factory));
        uint256 amount = 0.001 ether;
        uint256 quote = legacy.router.getAmountsOut(amount, route)[1];
        vm.prank(trader);
        legacy.router.swapExactETHForTokens{value: amount}(quote, route, trader, block.timestamp);
        assertEq(token.balanceOf(trader), quote);
        uint256 gross = amount * 30 / 10000;
        assertEq(doge.balanceOf(address(t)), gross / 5);
        assertEq(t.settle(), gross / 5);
        assertEq(t.pendingPOL(), gross / 5 * 3 / 10);
        assertEq(t.settle(), 0);
        t.claimPOLFees();
        assertApproxEqAbs(t.totalSettled(), gross, 10);
        assertEq(doge.balanceOf(address(t.reserve())) + t.pendingPOL(), t.totalSettled());
        uint256 settled = t.totalSettled();
        t.claimPOLFees();
        assertEq(t.totalSettled(), settled);
    }

    function _report(uint256 price) private {
        bytes32 source = keccak256("independent test fixture");
        uint64 observedAt = uint64(block.timestamp);
        bytes32 digest = r.feed.digest(price, observedAt, source);
        uint8[2] memory indices = [uint8(0), uint8(1)];
        bytes[2] memory signatures;
        (uint8 v, bytes32 a, bytes32 b) = vm.sign(FIRST, digest);
        signatures[0] = abi.encodePacked(a, b, v);
        (v, a, b) = vm.sign(SECOND, digest);
        signatures[1] = abi.encodePacked(a, b, v);
        r.feed.publish(price, observedAt, source, indices, signatures);
    }

    function testIndependentQuotePOLAndFeeTokenSettlement() public {
        (bool ok,) = address(t).call{value: 0.01 ether}("");
        assertTrue(ok);
        t.settle();
        vm.warp(block.timestamp + 1801);
        r.pool.sync();
        _report(0.01 ether);
        uint256 reserve = doge.balanceOf(address(t.reserve()));
        uint256 initialLP = r.pool.balanceOf(address(t.polCustody()));
        uint256 initialInventory = token.balanceOf(address(t.inventory()));
        uint256 minted = t.addPOL(0.002 ether, block.timestamp);
        assertEq(r.pool.balanceOf(address(t.polCustody())), initialLP + minted);
        assertEq(token.balanceOf(address(t.inventory())), initialInventory - 0.2 ether);
        assertEq(t.pendingPOL(), 0.001 ether);
        assertEq(doge.balanceOf(address(t.reserve())), reserve);
        vm.startPrank(trader);
        budget.claim();
        token.transfer(address(t), 0.01 ether);
        vm.stopPrank();
        uint256 received = t.convert(address(token), 0.01 ether, block.timestamp);
        assertGt(received, 0);
        assertEq(token.balanceOf(address(t.inventory())), initialInventory - 0.2 ether);
        assertGt(doge.balanceOf(address(t.reserve())), reserve);
        vm.warp(block.timestamp + 16 minutes);
        uint256 pending = t.pendingPOL();
        vm.expectRevert("stale reference");
        t.addPOL(pending, block.timestamp);
    }

    function testPauseAndDelayedCustodyRotation() public {
        vm.prank(deployer);
        t.setPaused(true);
        vm.expectRevert("pause authority");
        vm.prank(deployer);
        t.setPaused(false);
        PuppyVault oldReserve = t.reserve();
        PuppyVault oldCustody = t.polCustody();
        bytes memory callData = abi.encodeCall(t.rotateVaults, ());
        bytes32 salt = keccak256("rotate");
        vm.prank(deployer);
        council.approve(address(t), callData, salt);
        vm.prank(vm.addr(SECOND));
        council.approve(address(t), callData, salt);
        TimelockController delay = council.timelock();
        vm.expectRevert();
        delay.execute(address(t), 0, callData, 0, salt);
        vm.warp(block.timestamp + 48 hours);
        delay.execute(address(t), 0, callData, 0, salt);
        assertTrue(address(oldReserve) != address(t.reserve()));
        assertTrue(address(oldCustody) != address(t.polCustody()));
        assertEq(r.pool.balanceOf(address(oldCustody)), 0);
        assertGt(r.pool.balanceOf(address(t.polCustody())), 0);
    }

    function testVoterDistributesExistingInventoryAndLPClaimsEmissions() public {
        vm.startPrank(trader);
        budget.claim();
        vm.expectRevert("claim unavailable");
        budget.claim();
        token.approve(address(r.escrow), 0.05 ether);
        uint256 id = r.escrow.createLock(0.05 ether, 50 weeks);
        vm.roll(block.number + 1);
        address[] memory pools = new address[](1);
        pools[0] = address(r.pool);
        uint256[] memory weights = new uint256[](1);
        weights[0] = 1;
        r.voter.vote(id, pools, weights);
        token.approve(address(r.router), 0.05 ether);
        (,, uint256 lp) = r.router.addLiquidityETH{value: 0.0005 ether}(
            address(token), false, 0.05 ether, 0.05 ether, 0.0005 ether, trader, block.timestamp
        );
        r.pool.approve(r.gauge, lp);
        Gauge(r.gauge).deposit(lp);
        vm.stopPrank();
        vm.warp(r.voter.epochNext(block.timestamp) + 2 hours);
        vm.roll(block.number + 100);
        r.voter.distribute(0, 1);
        assertEq(budget.gaugePaid(), 500_000 ether);
        budget.updatePeriod();
        assertEq(budget.gaugePaid(), 500_000 ether);
        vm.warp(block.timestamp + 1 days);
        vm.prank(trader);
        Gauge(r.gauge).getReward(trader);
        assertGt(token.balanceOf(trader), 0);
        assertEq(token.totalSupply(), 100_000_000 ether);
    }

    function testPublicAllocationAndSkippedWeek() public {
        uint256 epoch = budget.start();
        uint256 amount = 99 ether;
        bytes32 root =
            keccak256(bytes.concat(keccak256(abi.encode(block.chainid, address(budget), epoch, trader, amount))));
        vm.prank(address(council.timelock()));
        budget.publishRoot(epoch, root);
        bytes32[] memory proof = new bytes32[](0);
        vm.startPrank(trader);
        budget.claimAllocation(amount, proof);
        vm.expectRevert("allocation");
        budget.claimAllocation(amount, proof);
        vm.stopPrank();
        assertEq(token.balanceOf(trader), amount);
        vm.warp(epoch + 2 weeks);
        budget.updatePeriod();
        assertEq(budget.gaugePaid(), 0);
    }
}
