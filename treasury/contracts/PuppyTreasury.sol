// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity 0.8.19;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/security/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IPool} from "contracts/interfaces/IPool.sol";
import {IPoolFactory} from "contracts/interfaces/factories/IPoolFactory.sol";
import {IFactoryRegistry} from "contracts/interfaces/factories/IFactoryRegistry.sol";
import {IRouter} from "contracts/interfaces/IRouter.sol";
import {IWETH} from "contracts/interfaces/IWETH.sol";
import {IVotingEscrow} from "contracts/interfaces/IVotingEscrow.sol";
import {IVoter} from "contracts/interfaces/IVoter.sol";
import {PuppyFixedToken, PuppyBudget, PuppyInventory} from "./PuppyAssets.sol";
import {PuppyPricing, IPuppyFeed} from "./PuppyPricing.sol";
import {PuppyReference} from "./PuppyReference.sol";

contract PuppyVault {
    using SafeERC20 for IERC20;
    address public immutable manager = msg.sender;

    function release(IERC20 asset, address recipient, uint256 amount) external {
        require(msg.sender == manager, "manager");
        if (amount != 0) asset.safeTransfer(recipient, amount);
    }

    function claim(IPool pool) external returns (uint256, uint256) {
        require(msg.sender == manager, "manager");
        return pool.claimFees();
    }
}

interface IPuppyMarket is IPool, IERC20 {
    function treasury() external view returns (address);
}

/// @notice Fee collector, segregated DOGE reserve and protocol-owned full-range liquidity.
contract PuppyTreasury is ReentrancyGuard {
    using SafeERC20 for IERC20;

    PuppyFixedToken public immutable puppy;
    PuppyInventory public immutable inventory;
    PuppyBudget public immutable budget;
    IERC20 public immutable doge;
    address public immutable governance;
    address public immutable guardian;
    address public immutable launcher;
    IRouter public immutable legacyRouter;
    PuppyVault public reserve;
    PuppyVault public polCustody;
    IPuppyMarket public pair;
    IRouter public router;
    uint256 public pendingPOL;
    uint256 public totalSettled;
    uint256 public seedDoge;
    bool public paused;

    struct Route {
        IPool pool;
        IPuppyFeed feed;
    }
    mapping(address => Route) public routes;
    mapping(address => bool) public retiredReserves;
    mapping(address => bool) public retiredCustodies;

    event Launched(address indexed token, address indexed pool, address indexed router, uint256 seedDoge, uint256 lp);
    event Settled(uint256 received, uint256 reserveAdded, uint256 polAdded);
    event Converted(address indexed asset, uint256 input, uint256 dogeReceived);
    event LiquidityAdded(uint256 doge, uint256 puppy, uint256 lp);
    event POLFees(uint256 token0, uint256 token1);
    event RouteSet(address indexed asset, address pool, address feed);
    event PauseChanged(bool paused);
    event VaultsRotated(address oldReserve, address newReserve, address oldCustody, address newCustody);

    constructor(IRouter existingRouter, address timelock, address pauseGuardian) {
        require(timelock.code.length != 0 && pauseGuardian != address(0), "governance");
        legacyRouter = existingRouter;
        doge = IERC20(address(existingRouter.weth()));
        require(address(doge).code.length != 0, "wrapped DOGE");
        governance = timelock;
        guardian = pauseGuardian;
        launcher = msg.sender;
        puppy = new PuppyFixedToken();
        inventory = new PuppyInventory(IERC20(address(puppy)));
        budget = new PuppyBudget(IERC20(address(puppy)), timelock);
        IERC20(address(puppy)).safeTransfer(address(inventory), 30_000_000 ether);
        IERC20(address(puppy)).safeTransfer(address(budget), 70_000_000 ether);
        reserve = new PuppyVault();
        polCustody = new PuppyVault();
    }

    modifier onlyGovernance() {
        require(msg.sender == governance, "timelock");
        _;
    }
    receive() external payable {}

    /// @notice One bootstrap at 0.01 DOGE per PUPPY. The caller supplies the seed independently of earned fees.
    function launch(IRouter newRouter, IPuppyMarket market, PuppyReference initialFeed) external payable nonReentrant {
        require(msg.sender == launcher && address(pair) == address(0) && msg.value == 0.5 ether, "bootstrap");
        address registry = legacyRouter.factoryRegistry();
        address factory = newRouter.defaultFactory();
        require(
            newRouter.factoryRegistry() == registry && address(newRouter.weth()) == address(doge)
                && IFactoryRegistry(registry).isPoolFactoryApproved(factory),
            "registry"
        );
        require(
            IPoolFactory(factory).getPool(address(puppy), address(doge), false) == address(market)
                && market.treasury() == address(this) && market.totalSupply() == 0,
            "market"
        );
        address voter = newRouter.voter();
        require(
            IVoter(voter).gauges(address(market)) != address(0)
                && IVotingEscrow(IVoter(voter).ve()).token() == address(puppy),
            "gauge"
        );
        router = newRouter;
        pair = market;
        require(initialFeed.asset() == address(puppy) && initialFeed.quoteAsset() == address(doge), "reference assets");
        routes[address(puppy)] = Route(market, IPuppyFeed(address(initialFeed)));
        emit RouteSet(address(puppy), address(market), address(initialFeed));
        uint256 seedPuppy = 50 ether;
        IWETH(address(doge)).deposit{value: msg.value}();
        inventory.release(address(market), seedPuppy);
        doge.safeTransfer(address(market), msg.value);
        uint256 lp = market.mint(address(polCustody));
        (uint256 r0, uint256 r1,) = market.getReserves();
        (uint256 a, uint256 b) = market.token0() == address(puppy) ? (r0, r1) : (r1, r0);
        require(
            a >= seedPuppy && b >= msg.value && a <= seedPuppy * 101 / 100 && b <= msg.value * 101 / 100, "seed ratio"
        );
        seedDoge = msg.value;
        budget.activate(voter);
        emit Launched(address(puppy), address(market), address(newRouter), msg.value, lp);
    }

    function settle() external nonReentrant returns (uint256) {
        return _settle();
    }

    function _settle() private returns (uint256 received) {
        if (address(this).balance != 0) IWETH(address(doge)).deposit{value: address(this).balance}();
        received = doge.balanceOf(address(this)) - pendingPOL;
        if (received == 0) return 0;
        uint256 toPOL = Math.mulDiv(totalSettled + received, 3, 10) - Math.mulDiv(totalSettled, 3, 10);
        totalSettled += received;
        pendingPOL += toPOL;
        doge.safeTransfer(address(reserve), received - toPOL);
        emit Settled(received, received - toPOL, toPOL);
    }

    function setPaused(bool value) external {
        require(msg.sender == governance || (msg.sender == guardian && value), "pause authority");
        paused = value;
        emit PauseChanged(value);
    }

    function setRoute(address asset, IPool pool, IPuppyFeed feed) external onlyGovernance {
        require(asset != address(doge) && asset != address(0), "asset");
        if (address(pool) == address(0)) {
            require(address(feed) == address(0), "route");
        } else {
            address factory = pool.factory();
            require(
                address(feed).code.length > 0 && !pool.stable()
                    && IFactoryRegistry(legacyRouter.factoryRegistry()).isPoolFactoryApproved(factory)
                    && IPoolFactory(factory).getPool(asset, address(doge), false) == address(pool),
                "route"
            );
            if (asset == address(puppy)) require(address(pool) == address(pair), "PUPPY pool");
        }
        routes[asset] = Route(pool, feed);
        emit RouteSet(asset, address(pool), address(feed));
    }

    function convert(address asset, uint256 amount, uint256 deadline) external nonReentrant returns (uint256 received) {
        require(!paused && address(pair) != address(0) && block.timestamp <= deadline && amount > 0, "conversion");
        Route memory route = routes[asset];
        PuppyPricing.Quote memory q = PuppyPricing.checked(route.pool, asset, route.feed);
        require(amount <= q.tokenReserve / 200, "batch size");
        uint256 minimum = Math.mulDiv(Math.mulDiv(amount, q.dogePerToken, q.tokenUnit), 99, 100);
        uint256 output = route.pool.getAmountOut(amount, asset);
        require(minimum > 0 && output >= minimum, "minimum DOGE");
        uint256 beforeDoge = doge.balanceOf(address(this));
        bool dogeFirst = route.pool.token0() == address(doge);
        IERC20(asset).safeTransfer(address(route.pool), amount);
        route.pool.swap(dogeFirst ? output : 0, dogeFirst ? 0 : output, address(this), "");
        received = doge.balanceOf(address(this)) - beforeDoge;
        require(received >= minimum, "DOGE received");
        emit Converted(asset, amount, received);
        _settle();
    }

    function addPOL(uint256 maxDoge, uint256 deadline) external nonReentrant returns (uint256 minted) {
        require(!paused && maxDoge > 0 && block.timestamp <= deadline, "POL");
        PuppyPricing.Quote memory q = PuppyPricing.checked(pair, address(puppy), routes[address(puppy)].feed);
        uint256 available = puppy.balanceOf(address(inventory));
        uint256 useDoge = Math.min(Math.min(maxDoge, pendingPOL), Math.mulDiv(available, q.dogeReserve, q.tokenReserve));
        uint256 usePuppy = Math.mulDiv(useDoge, q.tokenReserve, q.dogeReserve);
        uint256 minimumLP = Math.min(
            Math.mulDiv(useDoge, pair.totalSupply(), q.dogeReserve),
            Math.mulDiv(usePuppy, pair.totalSupply(), q.tokenReserve)
        );
        require(minimumLP > 0, "matching inventory or DOGE");
        pendingPOL -= useDoge;
        inventory.release(address(pair), usePuppy);
        doge.safeTransfer(address(pair), useDoge);
        minted = pair.mint(address(polCustody));
        require(minted >= minimumLP, "minimum LP");
        emit LiquidityAdded(useDoge, usePuppy, minted);
    }

    function claimPOLFees() external nonReentrant {
        (uint256 a, uint256 b) = polCustody.claim(pair);
        polCustody.release(IERC20(address(puppy)), address(this), puppy.balanceOf(address(polCustody)));
        polCustody.release(doge, address(this), doge.balanceOf(address(polCustody)));
        emit POLFees(a, b);
        _settle();
    }

    function backing() external view returns (uint256 liquid, uint256 staging, uint256 inPool, uint256 supply) {
        liquid = doge.balanceOf(address(reserve));
        staging = pendingPOL;
        supply = puppy.totalSupply();
        if (address(pair) != address(0)) {
            (uint256 a, uint256 b,) = pair.getReserves();
            uint256 dogeReserve = pair.token0() == address(doge) ? a : b;
            inPool = Math.mulDiv(dogeReserve, pair.balanceOf(address(polCustody)), pair.totalSupply());
        }
    }

    /// @notice Governance can migrate only to fresh vaults with the same immutable manager.
    function rotateVaults() external onlyGovernance nonReentrant {
        require(address(pair) != address(0), "inactive");
        PuppyVault oldReserve = reserve;
        PuppyVault oldCustody = polCustody;
        oldCustody.claim(pair);
        retiredReserves[address(oldReserve)] = true;
        retiredCustodies[address(oldCustody)] = true;
        reserve = new PuppyVault();
        polCustody = new PuppyVault();
        _forward(oldReserve, oldCustody);
        emit VaultsRotated(address(oldReserve), address(reserve), address(oldCustody), address(polCustody));
    }

    function forwardRetired(PuppyVault oldReserve, PuppyVault oldCustody) external nonReentrant {
        require(retiredReserves[address(oldReserve)] && retiredCustodies[address(oldCustody)], "old vaults");
        _forward(oldReserve, oldCustody);
    }

    function _forward(PuppyVault oldReserve, PuppyVault oldCustody) private {
        oldReserve.release(doge, address(reserve), doge.balanceOf(address(oldReserve)));
        oldCustody.release(IERC20(address(pair)), address(polCustody), pair.balanceOf(address(oldCustody)));
        oldCustody.release(doge, address(this), doge.balanceOf(address(oldCustody)));
        oldCustody.release(IERC20(address(puppy)), address(this), puppy.balanceOf(address(oldCustody)));
        _settle();
    }
}
