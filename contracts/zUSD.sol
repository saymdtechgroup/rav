// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/**
 * @title zUSD Stable Token (1:1 Pegged to USDT)
 * @notice Only the authorized Vault and PresaleRouter can mint zUSD.
 *         Users can hold, transfer, or redeem zUSD 1:1 for USDT at any time.
 */
contract zUSD is ERC20, ERC20Burnable, Ownable {
    mapping(address => bool) public isMinter;

    event MinterUpdated(address indexed account, bool allowed);

    constructor(address initialOwner) ERC20("zUSD Stable Dollar", "zUSD") Ownable(initialOwner) {}

    function setMinter(address account, bool allowed) external onlyOwner {
        require(account != address(0), "Invalid minter");
        isMinter[account] = allowed;
        emit MinterUpdated(account, allowed);
    }

    function mint(address to, uint256 amount) external {
        require(isMinter[msg.sender], "zUSD: caller is not a minter");
        _mint(to, amount);
    }
}

/**
 * @title zUSDVault (USDT <-> zUSD 1:1 Reserve Vault)
 * @notice Accepts USDT (supports 6 or 18 decimals) and mints exact 18-decimal zUSD.
 *         Redeems zUSD back to USDT 1:1 from locked reserves.
 */
contract zUSDVault is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    IERC20 public immutable usdt;
    zUSD public immutable zusdToken;
    uint8 public immutable usdtDecimals;
    uint256 private immutable decimalScale;

    event DepositedUSDT(address indexed user, uint256 usdtAmount, uint256 zusdMinted);
    event RedeemedUSDT(address indexed user, uint256 zusdBurned, uint256 usdtReturned);

    constructor(
        address _usdt,
        address _zusd,
        uint8 _usdtDecimals,
        address initialOwner
    ) Ownable(initialOwner) {
        require(_usdt != address(0) && _zusd != address(0), "Invalid address");
        require(_usdtDecimals <= 18, "Decimals > 18");
        usdt = IERC20(_usdt);
        zusdToken = zUSD(_zusd);
        usdtDecimals = _usdtDecimals;
        decimalScale = 10 ** (18 - _usdtDecimals);
    }

    /**
     * @notice User deposits exact USDT and receives 1:1 zUSD in Trust Wallet.
     * @param usdtAmount Amount in USDT's native decimals.
     */
    function depositUSDT(uint256 usdtAmount) external nonReentrant returns (uint256 zusdAmount) {
        require(usdtAmount > 0, "Amount must be > 0");
        zusdAmount = usdtAmount * decimalScale;

        usdt.safeTransferFrom(msg.sender, address(this), usdtAmount);
        zusdToken.mint(msg.sender, zusdAmount);

        emit DepositedUSDT(msg.sender, usdtAmount, zusdAmount);
    }

    /**
     * @notice User burns zUSD and receives 1:1 USDT back into Trust Wallet.
     * @param usdtAmount Desired USDT amount in USDT's native decimals.
     */
    function redeemUSDT(uint256 usdtAmount) external nonReentrant {
        require(usdtAmount > 0, "Amount must be > 0");
        uint256 zusdAmount = usdtAmount * decimalScale;
        require(usdt.balanceOf(address(this)) >= usdtAmount, "Insufficient USDT reserve");

        zusdToken.burnFrom(msg.sender, zusdAmount);
        usdt.safeTransfer(msg.sender, usdtAmount);

        emit RedeemedUSDT(msg.sender, zusdAmount, usdtAmount);
    }

    function reserveBalanceUSDT() external view returns (uint256) {
        return usdt.balanceOf(address(this));
    }
}
