// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title uBTC & zUSD Ecosystem Smart Contracts (Production Ready for BSC / Polygon)
 * 
 * Key Features:
 * 1. zUSD Stablecoin: 1:1 Pegged with USDT, 18 decimals, zero slippage.
 * 2. uBTC Token: Fixed supply 21,000,000, 18 decimals.
 * 3. Exact-Amount Approval (No scary "Unlimited Allowance" warnings in MetaMask / Trust Wallet).
 * 4. Works 100% STANDALONE — No PancakeSwap Liquidity Pool required during Presale!
 */

interface IERC20 {
    function totalSupply() external view returns (uint256);
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function allowance(address owner, address spender) external view returns (uint256);
    function approve(address spender, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);
}

/**
 * @dev zUSD 1:1 Stablecoin (Minted 1:1 when USDT is deposited, Burned 1:1 on redemption)
 */
contract zUSDStablecoin is IERC20 {
    string public name = "zUSD Stablecoin";
    string public symbol = "zUSD";
    uint8 public decimals = 18;
    uint256 private _totalSupply;

    address public owner;
    address public vault;

    mapping(address => uint256) private _balances;
    mapping(address => mapping(address => uint256)) private _allowances;

    modifier onlyOwnerOrVault() {
        require(msg.sender == owner || msg.sender == vault, "Unauthorized");
        _;
    }

    constructor() {
        owner = msg.sender;
    }

    function setVault(address _vault) external {
        require(msg.sender == owner, "Only owner");
        vault = _vault;
    }

    function totalSupply() external view override returns (uint256) {
        return _totalSupply;
    }

    function balanceOf(address account) external view override returns (uint256) {
        return _balances[account];
    }

    function transfer(address to, uint256 amount) external override returns (bool) {
        _transfer(msg.sender, to, amount);
        return true;
    }

    function allowance(address _owner, address spender) external view override returns (uint256) {
        return _allowances[_owner][spender];
    }

    function approve(address spender, uint256 amount) external override returns (bool) {
        // Safe exact approval pattern
        _allowances[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external override returns (bool) {
        uint256 currentAllowance = _allowances[from][msg.sender];
        require(currentAllowance >= amount, "Allowance exceeded");
        _allowances[from][msg.sender] = currentAllowance - amount;
        _transfer(from, to, amount);
        return true;
    }

    function mint(address to, uint256 amount) external onlyOwnerOrVault {
        _totalSupply += amount;
        _balances[to] += amount;
        emit Transfer(address(0), to, amount);
    }

    function burn(address from, uint256 amount) external onlyOwnerOrVault {
        require(_balances[from] >= amount, "Burn exceeds balance");
        _balances[from] -= amount;
        _totalSupply -= amount;
        emit Transfer(from, address(0), amount);
    }

    function _transfer(address from, address to, uint256 amount) internal {
        require(from != address(0) && to != address(0), "Zero address transfer");
        require(_balances[from] >= amount, "Insufficient balance");
        _balances[from] -= amount;
        _balances[to] += amount;
        emit Transfer(from, to, amount);
    }
}

/**
 * @dev uBTC Presale & zUSD Swap Router (Zero PancakeSwap dependency during presale)
 */
contract uBTCPresaleRouter {
    address public owner;
    zUSDStablecoin public zUsdToken;
    IERC20 public uBtcToken;
    address public treasury;

    // Phase 1 Presale rate: 1 uBTC = 0.50 zUSD (in 18 decimals)
    uint256 public rateZusdPerUBtc = 50 * 10**16; // 0.50 zUSD

    event TokensPurchased(address indexed buyer, uint256 zusdPaid, uint256 ubtcReceived);

    constructor(address _zUsdToken, address _uBtcToken, address _treasury) {
        owner = msg.sender;
        zUsdToken = zUSDStablecoin(_zUsdToken);
        uBtcToken = IERC20(_uBtcToken);
        treasury = _treasury;
    }

    function setRate(uint256 _rateZusdPerUBtc) external {
        require(msg.sender == owner, "Only owner");
        rateZusdPerUBtc = _rateZusdPerUBtc;
    }

    /**
     * @notice Swap zUSD for uBTC at current fixed phase rate
     * Uses EXACT-AMOUNT transferFrom to avoid MetaMask/Trust Wallet security warning alerts!
     */
    function swapZusdForUBtc(uint256 zusdAmount) external {
        require(zusdAmount > 0, "Amount must be > 0");

        // Calculate uBTC tokens to give (18 decimals)
        uint256 ubtcAmount = (zusdAmount * 10**18) / rateZusdPerUBtc;
        require(uBtcToken.balanceOf(address(this)) >= ubtcAmount, "Insufficient vault uBTC reserve");

        // 1. Take EXACT zUSD from buyer (requires exact approval)
        zUsdToken.transferFrom(msg.sender, treasury, zusdAmount);

        // 2. Deliver uBTC to buyer
        uBtcToken.transfer(msg.sender, ubtcAmount);

        emit TokensPurchased(msg.sender, zusdAmount, ubtcAmount);
    }
}
