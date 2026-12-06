// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity 0.8.19;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IVoter} from "contracts/interfaces/IVoter.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

contract PuppyFixedToken is ERC20Permit {
    constructor() ERC20("PuppySwap Treasury", "PUPPY") ERC20Permit("PuppySwap Treasury") {
        _mint(msg.sender, 100_000_000 ether);
    }
}

/// @notice Segregates existing matching inventory from fee assets received by the treasury.
contract PuppyInventory {
    using SafeERC20 for IERC20;
    IERC20 public immutable token;
    address public immutable manager;

    constructor(IERC20 asset) {
        token = asset;
        manager = msg.sender;
    }

    function release(address pool, uint256 amount) external {
        require(msg.sender == manager, "manager");
        token.safeTransfer(pool, amount);
    }
}

/// @notice Shares the same epoch boundary as the Aerodrome voter. There is no mint entry point.
contract PuppyBudget {
    using SafeERC20 for IERC20;
    uint256 public constant WEEK = 7 days;
    uint256 public constant GAUGE_WEEKLY = 500_000 ether;
    uint256 public constant PUBLIC_WEEKLY = 200_000 ether;
    uint256 public constant CLAIM = 0.1 ether;
    uint256 public constant FAUCET_WEEKLY = 5 ether;
    IERC20 public immutable token;
    address public immutable manager;
    address public immutable governance;
    address public voter;
    uint256 public start;
    uint256 public activePeriod;
    uint256 public gaugePaid;
    uint256 public publicPaid;
    mapping(uint256 => uint256) public publicClaimedInWeek;
    mapping(uint256 => uint256) public faucetClaimedInWeek;
    mapping(uint256 => bytes32) public distributionRoot;
    mapping(uint256 => mapping(address => bool)) public hasClaimedAllocation;
    mapping(address => bool) public hasClaimed;

    event Activated(address indexed voter, uint256 firstEpoch);
    event GaugeBudgetPaid(uint256 indexed epoch, uint256 amount);
    event TestDistribution(address indexed account, uint256 indexed epoch, uint256 amount);
    event RootPublished(uint256 indexed epoch, bytes32 root);

    constructor(IERC20 asset, address timelock) {
        manager = msg.sender;
        governance = timelock;
        token = asset;
    }

    function activate(address targetVoter) external {
        require(msg.sender == manager && voter == address(0) && IVoter(targetVoter).minter() == address(this), "voter");
        voter = targetVoter;
        start = block.timestamp / WEEK * WEEK;
        activePeriod = start;
        emit Activated(targetVoter, start);
    }

    // The voter calls this before distributing. Only one funded epoch can be released per call.
    function updatePeriod() external returns (uint256 epoch) {
        require(voter != address(0), "inactive");
        epoch = block.timestamp / WEEK * WEEK;
        if (epoch <= activePeriod) return activePeriod;
        activePeriod = epoch;
        // The first gauge distribution is the first boundary after launch.
        if (epoch > start + 100 * WEEK || IVoter(voter).totalWeight() == 0) return epoch;
        gaugePaid += GAUGE_WEEKLY;
        token.safeApprove(voter, GAUGE_WEEKLY);
        IVoter(voter).notifyRewardAmount(GAUGE_WEEKLY);
        emit GaugeBudgetPaid(epoch, GAUGE_WEEKLY);
    }

    function claim() external {
        uint256 epoch = block.timestamp / WEEK * WEEK;
        require(voter != address(0) && epoch < start + 100 * WEEK, "distribution closed");
        require(!hasClaimed[msg.sender] && faucetClaimedInWeek[epoch] + CLAIM <= FAUCET_WEEKLY, "claim unavailable");
        hasClaimed[msg.sender] = true;
        faucetClaimedInWeek[epoch] += CLAIM;
        publicClaimedInWeek[epoch] += CLAIM;
        publicPaid += CLAIM;
        token.safeTransfer(msg.sender, CLAIM);
        emit TestDistribution(msg.sender, epoch, CLAIM);
    }

    function publishRoot(uint256 epoch, bytes32 root) external {
        require(msg.sender == governance && voter != address(0) && root != 0 && distributionRoot[epoch] == 0, "root");
        require(epoch % WEEK == 0 && epoch >= block.timestamp / WEEK * WEEK && epoch < start + 100 * WEEK, "epoch");
        distributionRoot[epoch] = root;
        emit RootPublished(epoch, root);
    }

    function claimAllocation(uint256 amount, bytes32[] calldata proof) external {
        uint256 epoch = block.timestamp / WEEK * WEEK;
        require(
            voter != address(0) && epoch < start + 100 * WEEK && amount > 0 && !hasClaimedAllocation[epoch][msg.sender],
            "allocation"
        );
        bytes32 leaf =
            keccak256(bytes.concat(keccak256(abi.encode(block.chainid, address(this), epoch, msg.sender, amount))));
        require(MerkleProof.verifyCalldata(proof, distributionRoot[epoch], leaf), "proof");
        require(
            publicClaimedInWeek[epoch] - faucetClaimedInWeek[epoch] + amount <= PUBLIC_WEEKLY - FAUCET_WEEKLY,
            "weekly cap"
        );
        hasClaimedAllocation[epoch][msg.sender] = true;
        publicClaimedInWeek[epoch] += amount;
        publicPaid += amount;
        token.safeTransfer(msg.sender, amount);
        emit TestDistribution(msg.sender, epoch, amount);
    }
}
