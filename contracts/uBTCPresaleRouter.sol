// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/**
 * @title uBTCPresaleRouter (Full On-Chain FIFO Queue + Direct 50/50 Fast-Track + Dual-Wallet + EIP-712)
 * @notice 1. 4 Presale Phases + Listing (5x Price + 8M Fresh Plan):
 *            P1 ($0.50: 1M Fresh), P2 ($2.50: 1M Fresh + 1M Resale = 2M Vol),
 *            P3 ($12.50: 2M Fresh + 2M Resale = 4M Vol), P4 ($62.50: 4M Fresh + 4M Resale = 8M Vol), Listing ($312.50).
 *         2. True On-Chain FIFO Queue & Serial Numbers:
 *            - lockAndQueueSellPlan() assigns permanent 1-based Serial Numbers (#1, #2, #3...) per phase & escrows uBTC.
 *            - Normal buyers automatically match up to 50% from the active FIFO head (phaseHeadIndex) & 50% from Company Treasury.
 *         3. Direct Seller 50/50 Fast-Track:
 *            - Buyer with directSeller link fulfills up to 50% directly from directSeller's escrowed Serial Order.
 *            - Phase 1 = 100% Seller Payout; Phase 2-4 = 80% Seller / 10% Sponsor Royalty / 10% Community Pool.
 *         4. Dual-Wallet Security + EIP-712 Voucher Claims + $10 Min Withdrawal + 5% Admin Fee to depositWallet.
 *         5. Strict unlockListingBonus() requires currentPhase == 4. Compatible with uBTC pre-launch exempt mode.
 */
contract uBTCPresaleRouter is Ownable, ReentrancyGuard, EIP712 {
    using SafeERC20 for IERC20;

    struct QueueOrder {
        uint256 serialNumber; // 1-based permanent Serial Number (#1, #2, #3...)
        address seller;
        uint256 initialAmount;
        uint256 remainingAmount;
        uint64 lockedAt;
    }

    IERC20 public immutable usdt;
    IERC20 public immutable ubtc;
    address public depositWallet;
    address public withdrawalWallet;
    address public voucherSigner;
    uint8 public immutable usdtDecimals;
    uint256 private immutable usdtScale;

    uint8 public currentPhase; // 0: P1 ($0.50), 1: P2 ($2.50), 2: P3 ($12.50), 3: P4 ($62.50), 4: Listing ($312.50)
    uint256[4] public phasePriceUSD = [0.5 ether, 2.5 ether, 12.5 ether, 62.5 ether];
    // Fresh Treasury Supply Cap per phase = 1M + 1M + 2M + 4M = 8,000,000 uBTC total fresh release
    uint256[4] public phaseSupplyCap = [1_000_000 ether, 1_000_000 ether, 2_000_000 ether, 4_000_000 ether];
    uint256[4] public phaseTokensSold;

    uint256 public constant ELITE_MIN_USD18 = 1000 ether;
    uint256 public constant ELITE_BONUS_BPS = 300; // +3% Extra Bonus uBTC for Elite ($1,000+)
    uint256 public constant WITHDRAW_FEE_BPS = 500; // 5% Admin Withdrawal Fee
    uint256 public constant MIN_WITHDRAW_USD18 = 10 ether; // $10 USDT Minimum Withdrawal
    uint256 public constant BPS_DENOM = 10_000;
    uint256 public constant MAX_FIFO_FILLS_PER_TX = 15;
    uint256 public constant MAX_FIFO_SCANS_PER_TX = 40;
    uint256 public constant MAX_HEAD_ADVANCE_PER_TX = 25;

    bytes32 private constant VOUCHER_TYPEHASH =
        keccak256("WithdrawVoucher(address recipient,uint256 usdtAmount,uint256 nonce,uint256 deadline)");

    bool public listingBonusUnlocked;
    uint256 public communityPoolUSDT;

    // Admin-configurable MLM & Minimum Purchase Rules
    bool public mlmEnabled = true;
    uint256 public minBuyUSD18 = 10 ether; // Default $10 minimum buy
    uint256 public minSelfInvestForMLMUSD18 = 10 ether; // Default $10 self-investment to earn L1 MLM
    uint256 public l1ReferralBps = 800; // Default 8.00% (800 / 10,000)
    bool public l1CommissionOnFullVolume = false; // false = Company share only (anti-double-payout)
    mapping(address => uint256) public userTotalInvestedUSD18;

    // On-chain Admin Sales Analytics (Company vs User Sales Tracking)
    uint256[4] public phaseUserTokensSold;
    uint256[4] public phaseUserSalesUSDT;
    uint256[4] public phaseCompanyRaisedUSDT;
    uint256[4] public phaseTotalBuyVolumeUSDT;

    uint256 public totalCompanyTokensSold;
    uint256 public totalUserTokensSold;
    uint256 public totalCompanyRaisedUSDT;
    uint256 public totalUserSalesUSDT;
    uint256 public totalReferralPaidUSDT;

    // On-chain FIFO Queues per phase (0..3)
    mapping(uint8 => QueueOrder[]) public phaseQueue;
    mapping(uint8 => uint256) public phaseHeadIndex; // 0-based index of front-most active FIFO order
    mapping(uint8 => uint256) public phaseTotalQueuedRemaining;
    mapping(address => mapping(uint8 => uint256)) public userOrderSerial; // 1-based Serial Number of latest batch (0 = none)
    mapping(address => mapping(uint8 => uint256[])) public userOrderSerials; // All 1-based Serial Numbers for seller in phase

    mapping(address => uint256) public userHeldUBTC;
    mapping(address => uint256) public lockedBonusUBTC; // +3% Elite bonus until Listing
    mapping(address => address) public userReferrer;
    mapping(address => mapping(uint8 => uint256)) public userQueuedUBTC;
    mapping(address => mapping(uint8 => uint256)) public userInitialQueuedUBTC;
    mapping(address => uint256) public userTotalEscrowedUBTC;
    mapping(address => bool) public hasLockedSellPlan; // True once at least one escrow batch is locked
    mapping(address => uint256) public claimableUSDT;
    mapping(address => uint256) public userTotalTokensSoldUBTC;
    mapping(address => uint256) public userTotalEarnedUSDT;
    mapping(uint256 => bool) public usedNonces;

    event PurchasedDirectUSDT(
        address indexed buyer,
        uint8 indexed phase,
        uint256 usdtPaid,
        uint256 ubtcDeliveredToWallet,
        uint256 eliteBonusLockedUBTC,
        uint256 depositWalletReceivedUSDT
    );
    event QueuedForSale(address indexed seller, uint8 indexed phase, uint256 indexed serialNumber, uint256 amountUBTC);
    event FIFOOrderFilled(
        address indexed seller,
        address indexed buyer,
        uint8 indexed phase,
        uint256 serialNumber,
        uint256 tokensSold,
        uint256 sellerNetPayoutUSDT,
        uint256 sponsorRoyaltyUSDT,
        uint256 communityPoolAddedUSDT
    );
    event DirectSellerSettled(
        address indexed seller,
        address indexed buyer,
        uint8 indexed phase,
        uint256 serialNumber,
        uint256 sellerTokensSold,
        uint256 sellerNetPayoutUSDT,
        uint256 sponsorRoyaltyUSDT,
        uint256 communityPoolAddedUSDT
    );
    event ReferralCredited(address indexed referrer, address indexed buyer, uint256 commissionBasisUSDT, uint256 commissionUSDT);
    event ProceedsWithdrawn(address indexed user, uint256 grossUSDT, uint256 feeToDepositUSDT, uint256 netFromWithdrawalUSDT);
    event VoucherWithdrawn(address indexed user, uint256 indexed nonce, uint256 grossUSDT, uint256 feeToDepositUSDT, uint256 netFromWithdrawalUSDT);
    event EliteBonusClaimed(address indexed user, uint256 amountUBTC);
    event UnfilledEscrowReclaimed(address indexed seller, uint256 totalReclaimedUBTC);
    event DepositWalletUpdated(address indexed newDepositWallet);
    event WithdrawalWalletUpdated(address indexed newWithdrawalWallet);
    event VoucherSignerUpdated(address indexed newVoucherSigner);
    event PhaseAdvanced(uint8 indexed previousPhase, uint8 indexed newPhase, uint256 unsoldTreasuryTokens);
    event ListingBonusUnlocked();
    event MlmRulesUpdated(
        bool mlmEnabled,
        uint256 minBuyUSD18,
        uint256 minSelfInvestForMLMUSD18,
        uint256 l1ReferralBps,
        bool l1CommissionOnFullVolume
    );

    constructor(
        address _usdt,
        address _ubtc,
        address _depositWallet,
        address _withdrawalWallet,
        address _voucherSigner,
        uint8 _usdtDecimals,
        address initialOwner
    ) Ownable(initialOwner) EIP712("uBTCHybridProRouter", "1") {
        require(
            _usdt != address(0) &&
            _ubtc != address(0) &&
            _depositWallet != address(0) &&
            _withdrawalWallet != address(0) &&
            _voucherSigner != address(0),
            "Zero address"
        );
        require(_usdtDecimals <= 18, "Decimals > 18");
        usdt = IERC20(_usdt);
        ubtc = IERC20(_ubtc);
        depositWallet = _depositWallet;
        withdrawalWallet = _withdrawalWallet;
        voucherSigner = _voucherSigner;
        usdtDecimals = _usdtDecimals;
        usdtScale = 10 ** (18 - _usdtDecimals);
    }

    function _tokenValueUSDT(uint256 tokenAmount, uint256 price18) internal view returns (uint256) {
        return ((tokenAmount * price18) / 1 ether) / usdtScale;
    }

    /**
     * @notice Buy uBTC with USDT. Automatically matches up to 50% via Direct Seller (if provided) and/or Global FIFO Queue,
     *         and sources the remaining Company share from depositWallet within the phase supply cap.
     */
    function buyWithUSDT(
        uint256 usdtAmount,
        address directSeller,
        address referrer
    ) external nonReentrant {
        require(currentPhase < 4 && usdtAmount > 0, "Invalid purchase");
        uint8 phase = currentPhase;
        uint256 price18 = phasePriceUSD[phase];
        uint256 usdValue18 = usdtAmount * usdtScale;
        require(usdValue18 >= minBuyUSD18, "Below minimum buy amount");
        uint256 totalTokens = (usdValue18 * 1 ether) / price18;
        require(totalTokens > 0, "Purchase too small");

        userTotalInvestedUSD18[msg.sender] += usdValue18;

        if (userReferrer[msg.sender] == address(0) && referrer != address(0) && referrer != msg.sender) {
            userReferrer[msg.sender] = referrer;
        }

        // 1. Direct Seller Fast-Track + Global FIFO Auto-Matching (max 50% of totalTokens)
        (uint256 sellerSold, uint256 sellerGrossUSDT) = _processSellerSide(
            msg.sender,
            directSeller,
            phase,
            price18,
            totalTokens / 2
        );
        require(sellerGrossUSDT <= usdtAmount, "Seller payment exceeds purchase");

        // 2. Company Supply Delivery + L1 Referral + Net Deposit Treasury Transfer
        uint256 directToDepositUSDT = _processCompanyAndReferral(
            msg.sender,
            phase,
            totalTokens - sellerSold,
            usdtAmount - sellerGrossUSDT,
            usdtAmount
        );

        // 3. Record global & per-phase Company vs User counters
        phaseTotalBuyVolumeUSDT[phase] += usdtAmount;
        if (sellerSold > 0) {
            phaseUserTokensSold[phase] += sellerSold;
            totalUserTokensSold += sellerSold;
            phaseUserSalesUSDT[phase] += sellerGrossUSDT;
            totalUserSalesUSDT += sellerGrossUSDT;
        }

        // 4. Elite Tier ($1,000+) +3% Bonus uBTC locked until Listing
        uint256 eliteBonus = 0;
        if (usdValue18 >= ELITE_MIN_USD18) {
            eliteBonus = (totalTokens * ELITE_BONUS_BPS) / BPS_DENOM;
            lockedBonusUBTC[msg.sender] += eliteBonus;
        }

        userHeldUBTC[msg.sender] += totalTokens;
        emit PurchasedDirectUSDT(msg.sender, phase, usdtAmount, totalTokens, eliteBonus, directToDepositUSDT);
    }

    function _processSellerSide(
        address buyer,
        address directSeller,
        uint8 phase,
        uint256 price18,
        uint256 quota
    ) internal returns (uint256 sellerSold, uint256 sellerGrossUSDT) {
        // Part A: Direct Seller Priority (iterates seller's FIFO batches in chronological order if queued)
        if (directSeller != address(0) && directSeller != buyer && quota > 0) {
            uint256[] storage directSerials = userOrderSerials[directSeller][phase];
            for (uint256 sIdx = 0; sIdx < directSerials.length && quota > 0; sIdx++) {
                uint256 directSerial = directSerials[sIdx];
                if (directSerial == 0) continue;
                QueueOrder storage directOrd = phaseQueue[phase][directSerial - 1];
                if (directOrd.remainingAmount == 0) continue;
                uint256 take = directOrd.remainingAmount < quota ? directOrd.remainingAmount : quota;
                uint256 takeUSDT = _tokenValueUSDT(take, price18);
                if (take > 0 && takeUSDT > 0) {
                    directOrd.remainingAmount -= take;
                    userQueuedUBTC[directSeller][phase] -= take;
                    phaseTotalQueuedRemaining[phase] -= take;
                    quota -= take;
                    sellerSold += take;
                    sellerGrossUSDT += takeUSDT;

                    _creditSellerPayout(buyer, directSeller, phase, takeUSDT, take, true, directSerial);
                    ubtc.safeTransfer(buyer, take);
                }
            }
        }

        // Part B: Automatic Global FIFO Queue Matching (skips empty or buyer's own order, bounded scans)
        uint256 idx = phaseHeadIndex[phase];
        uint256 qLen = phaseQueue[phase].length;
        uint256 fills = 0;
        uint256 scans = 0;

        while (quota > 0 && idx < qLen && fills < MAX_FIFO_FILLS_PER_TX && scans < MAX_FIFO_SCANS_PER_TX) {
            QueueOrder storage ord = phaseQueue[phase][idx];
            scans++;
            if (ord.remainingAmount == 0 || ord.seller == buyer) {
                idx++;
                continue;
            }

            uint256 take = ord.remainingAmount < quota ? ord.remainingAmount : quota;
            uint256 takeUSDT = _tokenValueUSDT(take, price18);
            if (take == 0 || takeUSDT == 0) {
                break; // Prevent dust from consuming escrowed tokens for 0 USDT
            }

            ord.remainingAmount -= take;
            userQueuedUBTC[ord.seller][phase] -= take;
            phaseTotalQueuedRemaining[phase] -= take;
            quota -= take;
            sellerSold += take;
            sellerGrossUSDT += takeUSDT;

            _creditSellerPayout(buyer, ord.seller, phase, takeUSDT, take, false, ord.serialNumber);
            ubtc.safeTransfer(buyer, take);

            if (ord.remainingAmount == 0) {
                idx++;
            }
            fills++;
        }

        // Bounded head advancement starting from phaseHeadIndex over cleared orders only
        uint256 head = phaseHeadIndex[phase];
        uint256 advances = 0;
        while (head < qLen && phaseQueue[phase][head].remainingAmount == 0 && advances < MAX_HEAD_ADVANCE_PER_TX) {
            head++;
            advances++;
        }
        phaseHeadIndex[phase] = head;
    }

    function _creditSellerPayout(
        address buyer,
        address seller,
        uint8 phase,
        uint256 grossUSDT,
        uint256 tokensSold,
        bool isDirectFastTrack,
        uint256 serialNumber
    ) internal {
        usdt.safeTransferFrom(buyer, withdrawalWallet, grossUSDT);

        uint256 sellerNetUSDT;
        uint256 sponsorRoyalty = 0;
        uint256 poolShare = 0;

        if (phase == 0) {
            sellerNetUSDT = grossUSDT;
            claimableUSDT[seller] += sellerNetUSDT;
        } else {
            sponsorRoyalty = (grossUSDT * 10) / 100;
            poolShare = (grossUSDT * 10) / 100;
            sellerNetUSDT = grossUSDT - sponsorRoyalty - poolShare;

            claimableUSDT[seller] += sellerNetUSDT;
            communityPoolUSDT += poolShare;

            address sellerSponsor = userReferrer[seller];
            if (sellerSponsor != address(0)) {
                claimableUSDT[sellerSponsor] += sponsorRoyalty;
            } else {
                communityPoolUSDT += sponsorRoyalty;
            }
        }

        userTotalTokensSoldUBTC[seller] += tokensSold;
        userTotalEarnedUSDT[seller] += sellerNetUSDT;

        if (isDirectFastTrack) {
            emit DirectSellerSettled(seller, buyer, phase, serialNumber, tokensSold, sellerNetUSDT, sponsorRoyalty, poolShare);
        } else {
            emit FIFOOrderFilled(seller, buyer, phase, serialNumber, tokensSold, sellerNetUSDT, sponsorRoyalty, poolShare);
        }
    }

    function _processCompanyAndReferral(
        address buyer,
        uint8 phase,
        uint256 companyTokens,
        uint256 companyUSDT,
        uint256 fullPurchaseUSDT
    ) internal returns (uint256 directToDepositUSDT) {
        if (companyTokens > 0) {
            require(phaseTokensSold[phase] + companyTokens <= phaseSupplyCap[phase], "Phase supply cap reached");
            phaseTokensSold[phase] += companyTokens;
            totalCompanyTokensSold += companyTokens;
            ubtc.safeTransferFrom(depositWallet, buyer, companyTokens);
        }

        uint256 referralUSDT = 0;
        address activeRef = userReferrer[buyer];
        if (
            mlmEnabled &&
            activeRef != address(0) &&
            companyUSDT > 0 &&
            l1ReferralBps > 0 &&
            userTotalInvestedUSD18[activeRef] >= minSelfInvestForMLMUSD18
        ) {
            uint256 basisUSDT = l1CommissionOnFullVolume ? fullPurchaseUSDT : companyUSDT;
            referralUSDT = (basisUSDT * l1ReferralBps) / BPS_DENOM;
            if (referralUSDT > companyUSDT) {
                referralUSDT = companyUSDT;
            }
            if (referralUSDT > 0) {
                usdt.safeTransferFrom(buyer, withdrawalWallet, referralUSDT);
                claimableUSDT[activeRef] += referralUSDT;
                totalReferralPaidUSDT += referralUSDT;
                emit ReferralCredited(activeRef, buyer, basisUSDT, referralUSDT);
            }
        }

        directToDepositUSDT = companyUSDT - referralUSDT;
        if (directToDepositUSDT > 0) {
            phaseCompanyRaisedUSDT[phase] += directToDepositUSDT;
            totalCompanyRaisedUSDT += directToDepositUSDT;
            usdt.safeTransferFrom(buyer, depositWallet, directToDepositUSDT);
        }
    }

    /**
     * @notice Incremental sell plan lock. Earlier locked FIFO batches remain untouched at their original serials;
     *         newly purchased unallocated tokens lock into escrow as new batches at the current tail of phaseQueue.
     *         Cumulative escrow cannot exceed 90% of userHeldUBTC (keeping >= 10% in wallet for DEX Listing),
     *         and cumulative Live phase allocation cannot exceed 10% of userHeldUBTC.
     */
    function supportsIncrementalLock() external pure returns (bool) {
        return true;
    }

    function lockAndQueueSellPlan(
        uint256 phase1Amount,
        uint256 phase2Amount,
        uint256 phase3Amount,
        uint256 phase4Amount
    ) external nonReentrant {
        require(currentPhase < 4, "Presale closed");
        uint256 totalQueue = phase1Amount + phase2Amount + phase3Amount + phase4Amount;
        uint256 walletAndEscrow = ubtc.balanceOf(msg.sender) + userTotalEscrowedUBTC[msg.sender];
        uint256 held = userHeldUBTC[msg.sender] > walletAndEscrow ? userHeldUBTC[msg.sender] : walletAndEscrow;
        uint256 minDexHold = held >= 10 ether ? (held * 10) / 100 : 0;
        require(
            totalQueue > 0 && userTotalEscrowedUBTC[msg.sender] + totalQueue + minDexHold <= held,
            "Invalid queue total"
        );

        uint256 maxLiveCap = (held * 10) / 100;
        if (phase1Amount > 0) {
            require(currentPhase == 0, "Phase 1 closed");
            require(userInitialQueuedUBTC[msg.sender][0] + phase1Amount <= maxLiveCap, "Exceeds 10% Live Sale Cap");
        }
        if (phase2Amount > 0) {
            require(currentPhase <= 1, "Phase 2 closed");
            if (currentPhase == 1) {
                require(userInitialQueuedUBTC[msg.sender][1] + phase2Amount <= maxLiveCap, "Exceeds 10% Live Sale Cap");
            }
        }
        if (phase3Amount > 0) {
            require(currentPhase <= 2, "Phase 3 closed");
            if (currentPhase == 2) {
                require(userInitialQueuedUBTC[msg.sender][2] + phase3Amount <= maxLiveCap, "Exceeds 10% Live Sale Cap");
            }
        }
        if (phase4Amount > 0) {
            require(currentPhase <= 3, "Phase 4 closed");
            if (currentPhase == 3) {
                require(userInitialQueuedUBTC[msg.sender][3] + phase4Amount <= maxLiveCap, "Exceeds 10% Live Sale Cap");
            }
        }

        hasLockedSellPlan[msg.sender] = true;
        userTotalEscrowedUBTC[msg.sender] += totalQueue;
        ubtc.safeTransferFrom(msg.sender, address(this), totalQueue);

        if (phase1Amount > 0) _enqueuePhaseOrder(msg.sender, 0, phase1Amount);
        if (phase2Amount > 0) _enqueuePhaseOrder(msg.sender, 1, phase2Amount);
        if (phase3Amount > 0) _enqueuePhaseOrder(msg.sender, 2, phase3Amount);
        if (phase4Amount > 0) _enqueuePhaseOrder(msg.sender, 3, phase4Amount);
    }

    function _enqueuePhaseOrder(address seller, uint8 phase, uint256 amount) internal {
        require(phase < 4, "Invalid phase");
        uint256 serial = phaseQueue[phase].length + 1; // 1-based Serial Number (#1, #2, ...) at current tail
        phaseQueue[phase].push(
            QueueOrder({
                serialNumber: serial,
                seller: seller,
                initialAmount: amount,
                remainingAmount: amount,
                lockedAt: uint64(block.timestamp)
            })
        );
        userOrderSerial[seller][phase] = serial;
        userOrderSerials[seller][phase].push(serial);
        userQueuedUBTC[seller][phase] += amount;
        userInitialQueuedUBTC[seller][phase] += amount;
        phaseTotalQueuedRemaining[phase] += amount;

        emit QueuedForSale(seller, phase, serial, amount);
    }

    /**
     * @notice Read-only Admin Analytics: Exact Company vs User tokens sold and USDT totals across all phases.
     */
    function getAdminSalesTracker()
        external
        view
        returns (
            uint8 activePhase,
            uint256 companySoldTotalUBTC,
            uint256 userSoldTotalUBTC,
            uint256 companyRaisedTotalUSDT,
            uint256 userSalesTotalUSDT,
            uint256 referralPaidTotalUSDT,
            uint256 poolUSDT
        )
    {
        activePhase = currentPhase;
        companySoldTotalUBTC = totalCompanyTokensSold;
        userSoldTotalUBTC = totalUserTokensSold;
        companyRaisedTotalUSDT = totalCompanyRaisedUSDT;
        userSalesTotalUSDT = totalUserSalesUSDT;
        referralPaidTotalUSDT = totalReferralPaidUSDT;
        poolUSDT = communityPoolUSDT;
    }

    /**
     * @notice Read-only Per-Phase Admin Breakdown (Company supply vs User Escrow queued & sold).
     */
    function getPhaseBreakdown(uint8 phase)
        external
        view
        returns (
            uint256 priceUSD18,
            uint256 companyCapUBTC,
            uint256 companySoldUBTC,
            uint256 userQueuedRemainingUBTC,
            uint256 userSoldUBTC,
            uint256 companyRaisedUSDT,
            uint256 userSalesUSDT,
            uint256 totalVolumeUSDT
        )
    {
        require(phase < 4, "Invalid phase");
        priceUSD18 = phasePriceUSD[phase];
        companyCapUBTC = phaseSupplyCap[phase];
        companySoldUBTC = phaseTokensSold[phase];
        userQueuedRemainingUBTC = phaseTotalQueuedRemaining[phase];
        userSoldUBTC = phaseUserTokensSold[phase];
        companyRaisedUSDT = phaseCompanyRaisedUSDT[phase];
        userSalesUSDT = phaseUserSalesUSDT[phase];
        totalVolumeUSDT = phaseTotalBuyVolumeUSDT[phase];
    }

    /**
     * @notice Read-only helper returning a user's exact Serial Number, active Head Serial Number, and Tokens Ahead in a phase.
     */
    function getPhaseQueueLength(uint8 phase) external view returns (uint256) {
        return phaseQueue[phase].length;
    }

    function getUserOrderSerials(address user, uint8 phase) external view returns (uint256[] memory) {
        return userOrderSerials[user][phase];
    }

    function getUserQueueStatus(address user, uint8 phase)
        external
        view
        returns (
            uint256 serialNumber,
            uint256 headSerialNumber,
            uint256 tokensAhead,
            uint256 remainingInOrder,
            uint256 initialInOrder
        )
    {
        uint256[] storage serials = userOrderSerials[user][phase];
        uint256 headIdx = phaseHeadIndex[phase];
        uint256 qLen = phaseQueue[phase].length;
        headSerialNumber = headIdx < qLen ? phaseQueue[phase][headIdx].serialNumber : qLen;

        if (serials.length == 0) {
            return (0, headSerialNumber, 0, 0, 0);
        }

        uint256 activeSerial = 0;
        for (uint256 i = 0; i < serials.length; i++) {
            uint256 s = serials[i];
            if (s == 0 || s > qLen) continue;
            QueueOrder storage ord = phaseQueue[phase][s - 1];
            remainingInOrder += ord.remainingAmount;
            initialInOrder += ord.initialAmount;
            if (activeSerial == 0 && ord.remainingAmount > 0) {
                activeSerial = s;
            }
        }

        serialNumber = activeSerial != 0 ? activeSerial : serials[serials.length - 1];
        if (serialNumber > 0 && remainingInOrder > 0 && headIdx < serialNumber - 1) {
            for (uint256 i = headIdx; i < serialNumber - 1; i++) {
                tokensAhead += phaseQueue[phase][i].remainingAmount;
            }
        }
    }

    /**
     * @notice Post-presale safeguard: once DEX Listing starts (currentPhase == 4 && listingBonusUnlocked),
     *         sellers can reclaim any unfilled presale escrow tokens across all locked batches to sell on DEX.
     */
    function reclaimUnfilledAfterListing() external nonReentrant {
        require(currentPhase == 4 && listingBonusUnlocked, "Presale still active");
        uint256 totalReclaim = 0;

        for (uint8 p = 0; p < 4; p++) {
            uint256[] storage serials = userOrderSerials[msg.sender][p];
            for (uint256 i = 0; i < serials.length; i++) {
                uint256 serial = serials[i];
                if (serial == 0) continue;
                QueueOrder storage ord = phaseQueue[p][serial - 1];
                uint256 rem = ord.remainingAmount;
                if (rem > 0) {
                    ord.remainingAmount = 0;
                    userQueuedUBTC[msg.sender][p] -= rem;
                    phaseTotalQueuedRemaining[p] -= rem;
                    totalReclaim += rem;
                }
            }
        }

        require(totalReclaim > 0, "No unfilled tokens to reclaim");
        ubtc.safeTransfer(msg.sender, totalReclaim);
        emit UnfilledEscrowReclaimed(msg.sender, totalReclaim);
    }

    /**
     * @notice On-chain FIFO, Direct Seller & L1 Referral USDT withdrawal via safeTransferFrom(withdrawalWallet).
     *         Routes 5% fee to depositWallet and 95% net USDT to user.
     */
    function withdrawEarnedUSDT() external nonReentrant {
        uint256 grossAmount = claimableUSDT[msg.sender];
        require(grossAmount * usdtScale >= MIN_WITHDRAW_USD18, "Minimum withdrawal $10 USDT");

        claimableUSDT[msg.sender] = 0;
        uint256 feeUSDT = (grossAmount * WITHDRAW_FEE_BPS) / BPS_DENOM;
        uint256 netUSDT = grossAmount - feeUSDT;

        if (feeUSDT > 0) usdt.safeTransferFrom(withdrawalWallet, depositWallet, feeUSDT);
        if (netUSDT > 0) usdt.safeTransferFrom(withdrawalWallet, msg.sender, netUSDT);

        emit ProceedsWithdrawn(msg.sender, grossAmount, feeUSDT, netUSDT);
    }

    /**
     * @notice Hybrid EIP-712 signed voucher claim for L2-L20 commissions, Fast-Track, Rank Salary & Celebrity Pool.
     */
    function withdrawWithVoucher(
        uint256 grossAmount,
        uint256 nonce,
        uint256 deadline,
        bytes calldata signature
    ) external nonReentrant {
        require(block.timestamp <= deadline, "Voucher expired");
        require(!usedNonces[nonce], "Nonce already used");
        require(grossAmount * usdtScale >= MIN_WITHDRAW_USD18, "Minimum withdrawal $10 USDT");

        bytes32 structHash = keccak256(abi.encode(VOUCHER_TYPEHASH, msg.sender, grossAmount, nonce, deadline));
        address recovered = ECDSA.recover(_hashTypedDataV4(structHash), signature);
        require(recovered == voucherSigner, "Invalid EIP-712 signature");

        usedNonces[nonce] = true;
        uint256 feeUSDT = (grossAmount * WITHDRAW_FEE_BPS) / BPS_DENOM;
        uint256 netUSDT = grossAmount - feeUSDT;

        if (feeUSDT > 0) usdt.safeTransferFrom(withdrawalWallet, depositWallet, feeUSDT);
        if (netUSDT > 0) usdt.safeTransferFrom(withdrawalWallet, msg.sender, netUSDT);

        emit VoucherWithdrawn(msg.sender, nonce, grossAmount, feeUSDT, netUSDT);
    }

    function claimEliteBonusUBTC() external nonReentrant {
        require(listingBonusUnlocked, "Locked until Listing");
        uint256 bonus = lockedBonusUBTC[msg.sender];
        require(bonus > 0, "No bonus locked");
        lockedBonusUBTC[msg.sender] = 0;
        ubtc.safeTransferFrom(depositWallet, msg.sender, bonus);
        emit EliteBonusClaimed(msg.sender, bonus);
    }

    function setDepositWallet(address newDepositWallet) external onlyOwner {
        require(newDepositWallet != address(0), "Invalid deposit wallet");
        depositWallet = newDepositWallet;
        emit DepositWalletUpdated(newDepositWallet);
    }

    function setWithdrawalWallet(address newWithdrawalWallet) external onlyOwner {
        require(newWithdrawalWallet != address(0), "Invalid withdrawal wallet");
        withdrawalWallet = newWithdrawalWallet;
        emit WithdrawalWalletUpdated(newWithdrawalWallet);
    }

    function setVoucherSigner(address newSigner) external onlyOwner {
        require(newSigner != address(0), "Invalid signer");
        voucherSigner = newSigner;
        emit VoucherSignerUpdated(newSigner);
    }

    function setMlmRules(
        bool _mlmEnabled,
        uint256 _minBuyUSD18,
        uint256 _minSelfInvestForMLMUSD18,
        uint256 _l1ReferralBps,
        bool _l1CommissionOnFullVolume
    ) external onlyOwner {
        require(_l1ReferralBps <= 2000, "L1 fee > 20%");
        mlmEnabled = _mlmEnabled;
        minBuyUSD18 = _minBuyUSD18;
        minSelfInvestForMLMUSD18 = _minSelfInvestForMLMUSD18;
        l1ReferralBps = _l1ReferralBps;
        l1CommissionOnFullVolume = _l1CommissionOnFullVolume;
        emit MlmRulesUpdated(
            _mlmEnabled,
            _minBuyUSD18,
            _minSelfInvestForMLMUSD18,
            _l1ReferralBps,
            _l1CommissionOnFullVolume
        );
    }

    function getMlmRules()
        external
        view
        returns (
            bool enabled,
            uint256 minBuy18,
            uint256 minSelfInvest18,
            uint256 l1Bps,
            bool onFullVolume
        )
    {
        return (
            mlmEnabled,
            minBuyUSD18,
            minSelfInvestForMLMUSD18,
            l1ReferralBps,
            l1CommissionOnFullVolume
        );
    }

    function advancePhase() external onlyOwner {
        require(currentPhase < 4, "Already closed");
        uint8 prev = currentPhase;
        uint256 unsold = phaseSupplyCap[prev] > phaseTokensSold[prev]
            ? phaseSupplyCap[prev] - phaseTokensSold[prev]
            : 0;
        currentPhase = prev + 1;
        emit PhaseAdvanced(prev, currentPhase, unsold);
    }

    function unlockListingBonus() external onlyOwner {
        require(currentPhase == 4, "Presale not finished");
        listingBonusUnlocked = true;
        emit ListingBonusUnlocked();
    }

    /**
     * @notice Owner-only v1 -> v2 migration helper: preserves prior referrers, held uBTC,
     *         and USD self-investment eligibility from an earlier Presale Router deployment.
     */
    function syncLegacyUsers(
        address[] calldata users,
        address[] calldata referrers,
        uint256[] calldata heldUBTC,
        uint256[] calldata investedUSD18
    ) external onlyOwner {
        uint256 len = users.length;
        require(
            len <= 100 &&
            referrers.length == len &&
            heldUBTC.length == len &&
            investedUSD18.length == len,
            "Invalid batch length"
        );
        for (uint256 i = 0; i < len; i++) {
            address u = users[i];
            if (u == address(0)) continue;
            address r = referrers[i];
            if (userReferrer[u] == address(0) && r != address(0) && r != u) {
                userReferrer[u] = r;
            }
            if (heldUBTC[i] > userHeldUBTC[u]) {
                userHeldUBTC[u] = heldUBTC[i];
            }
            if (investedUSD18[i] > userTotalInvestedUSD18[u]) {
                userTotalInvestedUSD18[u] = investedUSD18[i];
            }
        }
    }

    /**
     * @notice Owner-only v1 -> v2 migration helper: carries forward prior phase tokens sold and USDT raised.
     */
    function syncLegacyPhaseStats(
        uint8 phase,
        uint256 tokensSold,
        uint256 companyRaisedUSDT
    ) external onlyOwner {
        require(phase < 4 && tokensSold <= phaseSupplyCap[phase], "Invalid phase stats");
        if (tokensSold > phaseTokensSold[phase]) {
            uint256 deltaTokens = tokensSold - phaseTokensSold[phase];
            phaseTokensSold[phase] = tokensSold;
            totalCompanyTokensSold += deltaTokens;
        }
        if (companyRaisedUSDT > phaseCompanyRaisedUSDT[phase]) {
            uint256 deltaUsdt = companyRaisedUSDT - phaseCompanyRaisedUSDT[phase];
            phaseCompanyRaisedUSDT[phase] = companyRaisedUSDT;
            totalCompanyRaisedUSDT += deltaUsdt;
        }
    }
}
