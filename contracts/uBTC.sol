// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";

/**
 * @title uBTC (MicroBitcoin) Fixed-Supply Token with Pre-Launch DEX Lock & 1% Daily Presale Sell Limit
 * @notice 1. Fixed Supply: 21,000,000 uBTC (18 decimals) minted once to initial treasury/admin wallet.
 *            Admin can exempt & move supply to Deposit (Cold Treasury) Wallet via setTreasury() / setExempt().
 *         2. Pre-Launch Mode (publicTrading == false):
 *            - Outside users CANNOT trade on PancakeSwap or transfer wallet-to-wallet.
 *            - Owner + Treasury + up to 4 Admin-approved privateTrader wallets can trade on PancakeSwap during presale.
 *            - uBTCPresaleRouter & Treasury/DepositWallet are exempt so Presale buys, Trust Wallet delivery,
 *              phase Escrow lock (keeping Listing tokens in user's Web3 wallet), and reclaims work normally.
 *         3. Public Trading Mode (openPublicTrading()):
 *            - Held/reclaimed presale tokens unlock for PancakeSwap selling at max 1% per day of presaleBase.
 *            - DEX-bought tokens remain unrestricted (free).
 *            - Once 100% of a user's presale tokens are sold (presaleRemaining == 0), presale restriction clears
 *              automatically and that wallet trades freely forever as a Normal Trader.
 */
contract uBTC is ERC20, ERC20Burnable, ERC20Permit, Ownable, Pausable {
    uint256 public constant MAX_SUPPLY = 21_000_000 * 10 ** 18;
    uint256 public constant DAILY_SELL_PERCENT = 1;
    uint256 public constant MAX_PRIVATE_TRADERS = 4;

    address public treasuryWallet;
    address public presaleRouter;
    address public dexPair;
    mapping(address => bool) public isDexPair;
    mapping(address => bool) public isDexRouter;

    // Exempt from pre-launch transfer lock and 1% daily presale sell limit (Treasury, Owner, PresaleRouter)
    mapping(address => bool) public isExempt;

    // Pre-launch authorized private traders (Owner/Treasury + maximum 4 Admin-assigned user wallets)
    mapping(address => bool) public privateTrader;
    uint256 public privateTraderCount;

    bool public publicTrading;
    uint256 public publicLaunchTime;

    // 1% Daily Presale Sell Limit Tracking (automatically clears once presaleRemaining == 0)
    mapping(address => uint256) public presaleBase;
    mapping(address => uint256) public presaleRemaining;
    mapping(address => uint256) public totalPresaleSold;
    mapping(address => uint256) public soldToday;
    mapping(address => uint256) public lastSellDay;

    event TreasuryUpdated(address indexed previousTreasury, address indexed newTreasury);
    event PresaleRouterUpdated(address indexed router);
    event ExemptUpdated(address indexed wallet, bool exempt);
    event PrivateTraderUpdated(address indexed wallet, bool enabled);
    event PairUpdated(address indexed pair, bool enabled);
    event DexRouterUpdated(address indexed router, bool enabled);
    event PublicTradingOpened(uint256 timestamp);
    event PresaleSellRecorded(address indexed wallet, uint256 amount, uint256 dailyRemaining, uint256 presaleLeft);
    event PresaleAllocationUpdated(address indexed wallet, uint256 newPresaleRemaining, uint256 newPresaleBase);
    event PresaleFullyExited(address indexed wallet);

    constructor(address initialTreasury, address initialOwner)
        ERC20("MicroBitcoin", "uBTC")
        ERC20Permit("MicroBitcoin")
        Ownable(initialOwner)
    {
        require(initialTreasury != address(0) && initialOwner != address(0), "Zero address");

        treasuryWallet = initialTreasury;
        _mint(initialTreasury, MAX_SUPPLY);

        isExempt[initialTreasury] = true;
        isExempt[initialOwner] = true;
        privateTrader[initialTreasury] = true;
        privateTrader[initialOwner] = true;

        emit ExemptUpdated(initialTreasury, true);
        emit ExemptUpdated(initialOwner, true);
    }

    /**
     * @notice Move Treasury / Deposit Wallet designation cleanly (e.g., MetaMask deploy -> Deposit Wallet).
     */
    function setTreasury(address newTreasury) external onlyOwner {
        require(newTreasury != address(0), "Invalid treasury");
        require(!isDexPair[newTreasury] && !isDexRouter[newTreasury], "Cannot be DEX pair/router");
        address prev = treasuryWallet;
        treasuryWallet = newTreasury;
        isExempt[newTreasury] = true;
        privateTrader[newTreasury] = true;
        emit TreasuryUpdated(prev, newTreasury);
        emit ExemptUpdated(newTreasury, true);
    }

    /**
     * @notice Whitelist uBTCPresaleRouter so Presale buys, escrow locks, reclaims, and bonuses work while publicTrading == false.
     */
    function setPresaleRouter(address router) external onlyOwner {
        require(router != address(0), "Invalid router");
        require(!isDexPair[router] && !isDexRouter[router], "Invalid router address");
        presaleRouter = router;
        isExempt[router] = true;
        emit PresaleRouterUpdated(router);
        emit ExemptUpdated(router, true);
    }

    function setExempt(address wallet, bool exempt) external onlyOwner {
        require(wallet != address(0), "Invalid wallet");
        require(!isDexPair[wallet] && !isDexRouter[wallet], "Cannot exempt DEX pair/router");
        isExempt[wallet] = exempt;
        emit ExemptUpdated(wallet, exempt);
    }

    /**
     * @notice Set primary PancakeSwap Pair before opening public trading.
     */
    function setDexPair(address pair) external onlyOwner {
        require(!publicTrading, "Public trading already opened");
        require(pair != address(0) && pair != presaleRouter && !isDexRouter[pair], "Invalid pair");
        dexPair = pair;
        isDexPair[pair] = true;
        emit PairUpdated(pair, true);
    }

    /**
     * @notice Add or remove additional AMM/DEX liquidity pair addresses if needed.
     */
    function setDexPairStatus(address pair, bool enabled) external onlyOwner {
        require(pair != address(0) && pair != presaleRouter && !isExempt[pair] && !isDexRouter[pair], "Invalid pair");
        isDexPair[pair] = enabled;
        if (enabled && dexPair == address(0)) {
            dexPair = pair;
        }
        emit PairUpdated(pair, enabled);
    }

    /**
     * @notice Optional: Register PancakeSwap SmartRouter / UniversalRouter if swaps route via intermediate router hops.
     */
    function setDexRouter(address router, bool enabled) external onlyOwner {
        require(router != address(0) && router != presaleRouter && !isDexPair[router] && !isExempt[router], "Invalid router");
        isDexRouter[router] = enabled;
        emit DexRouterUpdated(router, enabled);
    }

    /**
     * @notice Admin-only: Authorize or remove up to 4 user wallets that can trade live on PancakeSwap during presale.
     */
    function setPrivateTrader(address wallet, bool enabled) external onlyOwner {
        require(!publicTrading, "Public trading already opened");
        require(wallet != address(0) && wallet != owner() && wallet != treasuryWallet, "Invalid wallet");

        if (enabled && !privateTrader[wallet]) {
            require(privateTraderCount < MAX_PRIVATE_TRADERS, "Maximum 4 wallets");
            privateTrader[wallet] = true;
            privateTraderCount++;
        } else if (!enabled && privateTrader[wallet]) {
            privateTrader[wallet] = false;
            privateTraderCount--;
        }

        emit PrivateTraderUpdated(wallet, enabled);
    }

    /**
     * @notice Irreversibly opens public trading on PancakeSwap.
     */
    function openPublicTrading() external onlyOwner {
        require(!publicTrading, "Already opened");
        require(dexPair != address(0), "DEX pair not set");
        publicTrading = true;
        publicLaunchTime = block.timestamp;
        emit PublicTradingOpened(block.timestamp);
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    function currentDay() public view returns (uint256) {
        if (!publicTrading) return 0;
        return (block.timestamp - publicLaunchTime) / 1 days;
    }

    /**
     * @notice Returns true once a wallet is exempt OR has 0 remaining presale tokens (trades 100% freely after launch).
     */
    function isNormalTrader(address wallet) public view returns (bool) {
        if (isExempt[wallet]) return true;
        if (!publicTrading) return privateTrader[wallet];
        return presaleRemaining[wallet] == 0;
    }

    /**
     * @notice Wallet's free DEX-acquired tokens (not subject to 1% presale cap).
     */
    function freeDexBalance(address wallet) public view returns (uint256) {
        uint256 bal = balanceOf(wallet);
        uint256 pRem = presaleRemaining[wallet];
        return bal > pRem ? bal - pRem : 0;
    }

    /**
     * @notice Max presale tokens this wallet is allowed to sell per day (1% of presaleBase).
     */
    function dailySellQuota(address wallet) public view returns (uint256) {
        if (isExempt[wallet]) return balanceOf(wallet);
        uint256 pRem = presaleRemaining[wallet];
        if (pRem == 0) return 0;
        uint256 base = presaleBase[wallet];
        uint256 pctQuota = (base * DAILY_SELL_PERCENT) / 100;
        if (pctQuota == 0) {
            return pRem;
        }
        return pctQuota < pRem ? pctQuota : pRem;
    }

    /**
     * @notice Total tokens this wallet can currently sell on PancakeSwap today
     *         (unrestricted DEX balance + today's remaining 1% presale quota; unlimited once presaleRemaining == 0).
     */
    function remainingDailyQuota(address wallet) public view returns (uint256) {
        if (!publicTrading) {
            return (isExempt[wallet] || privateTrader[wallet]) ? balanceOf(wallet) : 0;
        }
        uint256 bal = balanceOf(wallet);
        if (isExempt[wallet] || presaleRemaining[wallet] == 0) return bal;

        uint256 freeDex = freeDexBalance(wallet);
        uint256 quota = dailySellQuota(wallet);
        uint256 usedToday = lastSellDay[wallet] == currentDay() ? soldToday[wallet] : 0;
        uint256 presaleRemToday = usedToday >= quota ? 0 : quota - usedToday;
        if (presaleRemToday > presaleRemaining[wallet]) {
            presaleRemToday = presaleRemaining[wallet];
        }

        uint256 totalAllowed = freeDex + presaleRemToday;
        return totalAllowed < bal ? totalAllowed : bal;
    }

    function _update(address from, address to, uint256 amount) internal override {
        require(!paused(), "Token paused");

        // 1. Mint / Burn handling
        if (from == address(0) || to == address(0)) {
            if (from == address(0) && to != address(0) && !isExempt[to]) {
                presaleBase[to] += amount;
                presaleRemaining[to] += amount;
                emit PresaleAllocationUpdated(to, presaleRemaining[to], presaleBase[to]);
            }
            if (to == address(0) && from != address(0) && !isExempt[from]) {
                require(publicTrading, "Cannot burn before launch");
                uint256 freeDex = freeDexBalance(from);
                if (amount > freeDex && presaleRemaining[from] > 0) {
                    uint256 burnPresale = amount - freeDex;
                    if (burnPresale >= presaleRemaining[from]) {
                        presaleRemaining[from] = 0;
                        presaleBase[from] = 0;
                        soldToday[from] = 0;
                        emit PresaleFullyExited(from);
                    } else {
                        uint256 cutBase = (presaleBase[from] * burnPresale) / presaleRemaining[from];
                        presaleRemaining[from] -= burnPresale;
                        presaleBase[from] -= cutBase;
                    }
                    emit PresaleAllocationUpdated(from, presaleRemaining[from], presaleBase[from]);
                }
            }
            super._update(from, to, amount);
            return;
        }

        // 2. Pre-Launch Lock (Before openPublicTrading)
        if (!publicTrading) {
            if (!isExempt[from] && !isExempt[to]) {
                if (isDexPair[from] || isDexPair[to] || isDexRouter[from] || isDexRouter[to]) {
                    address trader = (isDexPair[from] || isDexRouter[from]) ? to : from;
                    require(privateTrader[trader], "Public DEX trading not open yet");
                } else {
                    require(
                        privateTrader[from] && privateTrader[to],
                        "Transfers restricted until public trading opens"
                    );
                }
            }
        }

        uint256 dayNumber = currentDay();
        bool isSellTarget = isDexPair[to] || isDexRouter[to];
        bool isBuySource = isDexPair[from] || isDexRouter[from];

        // 3. Public DEX Sell Check (free DEX tokens unlimited; presale tokens max 1%/day until 100% sold)
        if (publicTrading && isSellTarget && !isExempt[from] && !isDexRouter[from] && !isDexPair[from]) {
            if (presaleRemaining[from] > 0) {
                if (lastSellDay[from] != dayNumber) {
                    soldToday[from] = 0;
                    lastSellDay[from] = dayNumber;
                }

                uint256 freeDex = freeDexBalance(from);
                if (amount > freeDex) {
                    uint256 presaleSellAmount = amount - freeDex;
                    uint256 quota = dailySellQuota(from);
                    require(quota > 0, "No sell allocation");
                    require(presaleSellAmount <= presaleRemaining[from], "Exceeds presale balance");
                    require(soldToday[from] + presaleSellAmount <= quota, "Daily 1% presale sell limit exceeded");

                    soldToday[from] += presaleSellAmount;
                    totalPresaleSold[from] += presaleSellAmount;
                    presaleRemaining[from] -= presaleSellAmount;

                    emit PresaleSellRecorded(
                        from,
                        presaleSellAmount,
                        quota - soldToday[from],
                        presaleRemaining[from]
                    );

                    // Once 100% of presale tokens are sold, wallet becomes a Normal Trader permanently
                    if (presaleRemaining[from] == 0) {
                        presaleBase[from] = 0;
                        soldToday[from] = 0;
                        emit PresaleFullyExited(from);
                    }
                    emit PresaleAllocationUpdated(from, presaleRemaining[from], presaleBase[from]);
                }
            }
        }
        // 4. DEX Buy: Unrestricted normal trader balance (presaleRemaining NOT increased)
        else if (isBuySource) {
            // Normal DEX purchases are free of presale 1% lock
        }
        // 5. Presale Delivery / Escrow Lock / Escrow Reclaim / Wallet-to-Wallet Transfer
        else if (!isSellTarget) {
            uint256 movedRemaining = 0;
            uint256 movedBase = 0;
            uint256 movedSoldCeil = 0;

            if (!isExempt[from]) {
                uint256 balBefore = balanceOf(from);
                if (balBefore > 0 && presaleRemaining[from] > 0) {
                    movedRemaining = amount >= balBefore
                        ? presaleRemaining[from]
                        : (presaleRemaining[from] * amount) / balBefore;
                    movedBase = amount >= balBefore
                        ? presaleBase[from]
                        : (presaleBase[from] * amount) / balBefore;

                    presaleRemaining[from] -= movedRemaining;
                    presaleBase[from] -= movedBase;

                    if (presaleRemaining[from] == 0) {
                        presaleBase[from] = 0;
                        soldToday[from] = 0;
                        emit PresaleFullyExited(from);
                    }
                    emit PresaleAllocationUpdated(from, presaleRemaining[from], presaleBase[from]);
                }

                if (publicTrading && balBefore > 0 && lastSellDay[from] == dayNumber && soldToday[from] > 0) {
                    uint256 used = soldToday[from];
                    uint256 movedSoldFloor = amount >= balBefore ? used : (used * amount) / balBefore;
                    movedSoldCeil = amount >= balBefore ? used : ((used * amount) + balBefore - 1) / balBefore;
                    if (movedSoldCeil > used) movedSoldCeil = used;
                    soldToday[from] = presaleRemaining[from] == 0 ? 0 : used - movedSoldFloor;
                }
            }

            if (!isExempt[to]) {
                // Tokens coming from Treasury or PresaleRouter (or presale-tracked transfers) remain tracked as presale tokens
                uint256 addRem = isExempt[from] ? amount : movedRemaining;
                uint256 addBase = isExempt[from] ? amount : movedBase;

                if (addRem > 0 || addBase > 0) {
                    presaleRemaining[to] += addRem;
                    presaleBase[to] += addBase;

                    if (movedSoldCeil > 0 && !isExempt[from]) {
                        if (lastSellDay[to] != dayNumber) {
                            soldToday[to] = 0;
                            lastSellDay[to] = dayNumber;
                        }
                        soldToday[to] += movedSoldCeil;
                    }

                    emit PresaleAllocationUpdated(to, presaleRemaining[to], presaleBase[to]);
                }
            }
        }

        super._update(from, to, amount);
    }
}
