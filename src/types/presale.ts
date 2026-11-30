export interface PresalePhase {
  name: string;
  price: number;
  tokensAllocated: number; // Fresh Treasury Supply Cap
  marketVolumeCap?: number; // Total phase volume (Fresh + 50% Seller Resale)
  maxRaise: number; // Max Fresh Company Raise
  color: string;
}

export const PHASES: PresalePhase[] = [
  { name: 'Phase 1', price: 0.5, tokensAllocated: 1_000_000, marketVolumeCap: 1_000_000, maxRaise: 500_000, color: '#35d68a' },
  { name: 'Phase 2', price: 2.5, tokensAllocated: 1_000_000, marketVolumeCap: 2_000_000, maxRaise: 2_500_000, color: '#3ddbd0' },
  { name: 'Phase 3', price: 12.5, tokensAllocated: 2_000_000, marketVolumeCap: 4_000_000, maxRaise: 25_000_000, color: '#3fc1ff' },
  { name: 'Phase 4', price: 62.5, tokensAllocated: 4_000_000, marketVolumeCap: 8_000_000, maxRaise: 250_000_000, color: '#a78bfa' },
];

export type PackageTierId = 'starter' | 'community' | 'premium' | 'elite';

export interface HybridPackageTier {
  id: PackageTierId;
  name: string;
  minUSD: number;
  scheduleLabel: string;
  bonusPercent: number;
  highlight: string;
}

export const HYBRID_PACKAGES: HybridPackageTier[] = [
  {
    id: 'starter',
    name: 'Starter',
    minUSD: 10,
    scheduleLabel: 'Auto 10/30/30/20/10',
    bonusPercent: 0,
    highlight: 'Entry Tier ($10+)',
  },
  {
    id: 'community',
    name: 'Community',
    minUSD: 100,
    scheduleLabel: 'Custom Split + Lock',
    bonusPercent: 0,
    highlight: 'Flexible Vesting',
  },
  {
    id: 'premium',
    name: 'Premium',
    minUSD: 500,
    scheduleLabel: 'Custom Split + VIP',
    bonusPercent: 0,
    highlight: 'Priority Queue',
  },
  {
    id: 'elite',
    name: 'Elite',
    minUSD: 1000,
    scheduleLabel: 'Custom +3% Bonus',
    bonusPercent: 3,
    highlight: '+3% Locked uBTC',
  },
];

export interface FastTrackMilestone {
  id: string;
  windowDays: number;
  requiredDirects: number;
  requiredVolumeUSD: number;
  rewardTokensUBTC: number;
  label: string;
}

export const FAST_TRACK_MILESTONES: FastTrackMilestone[] = [
  {
    id: 'ft-7d',
    windowDays: 7,
    requiredDirects: 10,
    requiredVolumeUSD: 1_000,
    rewardTokensUBTC: 50,
    label: '7-Day Sprint',
  },
  {
    id: 'ft-15d',
    windowDays: 15,
    requiredDirects: 7,
    requiredVolumeUSD: 7_000,
    rewardTokensUBTC: 500,
    label: '15-Day Builder',
  },
  {
    id: 'ft-20d',
    windowDays: 20,
    requiredDirects: 7,
    requiredVolumeUSD: 50_000,
    rewardTokensUBTC: 5_000,
    label: '20-Day Titan',
  },
];

export const HYBRID_10X_CONFIG = {
  totalSupply: 21_000_000,
  presaleSupply: 8_000_000, // Fresh Presale Release: 1M + 1M + 2M + 4M = 8M uBTC
  presaleTotalVolume: 15_000_000, // 8M Fresh + up to 7M Seller Resale = 15M Market Volume
  bonusPoolSupply: 1_500_000,
  listingLiquiditySupply: 1_000_000,
  reserveSupply: 10_500_000,
  listingTargetMinUSD: 312.5,
  listingTargetMaxUSD: 312.5,
  withdrawalFeePercent: 5,
  minWithdrawalUSD: 10,
  eliteMinUSD: 1000,
  eliteBonusPercent: 3,
  celebrityClub: {
    maxSlots: 50,
    minHoldingUBTC: 500,
    minBusinessUSD: 25_000,
    turnoverPoolPercent: 5,
  },
  phase23ResaleSplit: {
    sellerPercent: 80,
    sponsorRoyaltyPercent: 10,
    communityPoolPercent: 10,
  },
  mlmRatesPercent: [
    8.0, // L1 Direct (on Company share)
    3.0, // L2
    1.5, // L3
    1.0, 1.0, // L4-L5
    0.4, 0.4, 0.4, 0.4, 0.4, // L6-L10
    0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, // L11-L20
  ],
};

export interface SellPlan {
  tokensHeld: number;
  buyPrice: number;
  boughtPhase: number; // 0 for Phase 1, 1 for Phase 2, 2 for Phase 3, 3 for Phase 4
  sellLive: number; // Maximum 10% of tokensHeld allowed in Live phase
  sellPhase2: number; // Available if boughtPhase < 1
  sellPhase3: number; // Available if boughtPhase < 2
  sellPhase4?: number; // Available if boughtPhase < 3
  sellListing: number; // Available for all
  listingPrice: number;
  directSoldLive?: number; // Tokens sold in Phase 1 (Live) via Direct Buyer Link (50% user split)
  directSoldPhase2?: number; // Tokens sold in Phase 2 via Direct Buyer Link (50% user split)
  directSoldPhase3?: number; // Tokens sold in Phase 3 via Direct Buyer Link (50% user split)
  directSoldPhase4?: number; // Tokens sold in Phase 4 via Direct Buyer Link (50% user split)
  directEarningsUSD?: number; // Total net USDT earned through direct buyer fast-track
  packageTier?: PackageTierId; // Starter / Community / Premium / Elite
  bonusTokensLocked?: number; // +3% Elite / Fast-Track bonus uBTC locked until Listing
  buybackRoyaltyEarnedUSD?: number; // 10% Sponsor royalty earned from Phase 2-4 direct resales
  communityPoolContributedUSD?: number; // 10% routed to Community Salary Pool from Phase 2-4 resales
  withdrawalFeesPaidUSD?: number; // 5% admin fee retained across USDT withdrawals
  planLocked?: boolean; // Once true, phase sell allocation cannot be edited again
  planLockedAt?: string; // ISO timestamp when user locked the sell plan
}

export interface DirectBuyerSaleRecord {
  id: string;
  txHash: string;
  buyerWallet: string;
  phaseId: number; // 0 Live, 1 Phase 2, 2 Phase 3, 3 Phase 4
  phaseName: string;
  totalTokensBought: number;
  userTokensSold: number; // Up to 50% (queue-capped)
  companyTokensSold: number;
  tokenPrice: number;
  totalUSD: number;
  userPayoutUSD: number; // 100% on Phase 1, 80% on Phase 2-4
  sponsorRoyaltyUSD?: number; // 10% on Phase 2-4
  communityPoolUSD?: number; // 10% on Phase 2-4
  companyProceedsUSD: number;
  timestamp: string;
  status: 'completed';
}

export interface UserProfile {
  name: string;
  email: string;
}

export interface FIFOOrder {
  id: string;
  orderNumber: number;
  wallet: string;
  amount: number;
  phaseId: number; // 1 for Phase 2, 2 for Phase 3, 3 for Phase 4, 4 for Listing
  price: number;
  timestamp: string;
  isUser: boolean;
  status: 'queued' | 'filling' | 'filled';
  tokensFilled?: number;
}

export interface PhaseFIFOStats {
  phaseId: number;
  phaseName: string;
  price: number;
  totalTokensOnSale: number;
  totalOrders: number;
  tokensSoldSoFar: number;
  userTokensQueued: number;
  userQueuePosition: number | null;
  tokensAheadOfUser: number;
}

export interface MLMLevelInfo {
  level: number;
  ratePercent: number; // e.g. 10%, 5%, 3%, 2%, 1%
  name: string; // e.g. "Level 1 (Direct)"
  memberCount: number;
  activeCount: number;
  totalVolumeUSD: number;
  totalTokensBought: number;
  earnedIncomeUSD: number;
  earnedTokensUBTC: number;
}

export interface MLMDownlineMember {
  id: string;
  wallet: string;
  level: number;
  joinDate: string;
  totalInvestedUSD: number;
  tokensBought: number;
  commissionEarnedUSD: number;
  status: 'active' | 'pending';
  referredBy: string;
  avatarSeed: string;
}

export interface MLMClaimRecord {
  id: string;
  txHash: string;
  amountUSD: number;
  date: string;
  status: 'completed' | 'processing';
}

export interface RankRewardTier {
  id: string;
  rankNumber: number;
  rankTitle: string;
  badgeIcon: string;
  badgeColor: string;
  requiredDirects: number;
  requiredTeamVolumeUSD: number;
  monthlySalaryUSD: number; // e.g. $1,500/month recurring salary
  cashRewardUSD: number; // Instant first salary / milestone payout
  giftTitle: string;
  giftIcon: string;
  globalPoolSharePercent: number; // e.g. 1%, 1.5%, 2%
  status: 'claimed' | 'claimable' | 'in_progress' | 'locked';
  claimedDate?: string;
  progressPercent: number;
  maintenanceVolumeUSD?: number; // e.g. 20% of required volume
}

export interface RankClaimHistory {
  id: string;
  txHash: string;
  rankTitle: string;
  rewardValueUSD: number;
  tokensUBTC?: number;
  rewardDescription: string;
  date: string;
  status: 'completed';
  type?: 'first_salary' | 'monthly_salary' | 'royalty' | 'gift' | 'fast_track';
  cycleMonth?: number;
  referenceKey?: string;
}

export interface LegRatioConfig {
  legAPercent: number; // e.g. 40
  legBPercent: number; // e.g. 40
  otherLegsPercent: number; // e.g. 20
  ruleName?: string;
}

export interface MlmLevelRule {
  level: number; // 1..20
  ratePercent: number; // e.g., 8.0, 3.0, ...
  requiredDirects: number; // Minimum active direct referrals needed to unlock this level
  minSelfInvestUSD: number; // Minimum self-investment USD required for this level (0 = use global)
  enabled: boolean; // Admin toggle for this level
}

export interface MlmControlConfig {
  mlmEnabled: boolean; // Master toggle for all MLM benefits
  minBuyPackageUSD: number; // Minimum purchase amount allowed (default $10)
  minSelfInvestForMLMUSD: number; // Minimum user self-investment USD to unlock MLM earnings (default $10)
  minSelfHoldingUBTCForMLM: number; // Minimum uBTC holding required for MLM eligibility
  requirePlanLockedForMLM: boolean; // Require sell plan lock before earning MLM bonuses
  commissionBasis: 'company_share' | 'full_volume'; // Anti-double-payout vs full buy volume
  directUnlockRuleMode: 'per_level' | 'progressive_directs'; // Custom per-level directs vs progressive formula
  levelsPerDirect: number; // If progressive_directs: 1 direct unlocks X levels (e.g. 2)
  maxActiveLevels: number; // Active levels cap (1..20)
  levelRules: MlmLevelRule[]; // Individual rules for L1..L20
}

export interface RewardAdminSettings {
  legRatio: LegRatioConfig;
  globalPresaleRoyaltyPoolPercent: number;
  instantClaimEnabled: boolean;
  minHoldingUBTCForRank: number;
  volumeCalculationMode: 'fresh_per_rank' | 'cumulative'; // Default 'fresh_per_rank'
  salaryMaintenancePercent: number; // Default 20% to qualify for next salary
  salaryDurationMonths: number; // Default 12 or 0 for ongoing
  instantFirstSalaryOnAchieve: boolean; // First salary released instantly on unlock
  enablePhysicalGifts: boolean; // Admin master switch to completely remove/disable physical gifts
  enforceWeakerLegMaintenance?: boolean; // Require weaker leg(s) volume for monthly salary
  weakerLegMinPercent?: number; // Min % of maintenance volume required from weaker leg(s) (e.g. 50% or 60%)
  mlmConfig?: MlmControlConfig; // Full Admin-controlled MLM eligibility, rates & direct unlock rules
}

export interface CelebrityClubConfig {
  enabled: boolean;
  maxSlots: number;
  filledSlots: number;
  minHoldingUBTC: number;
  minBusinessUSD: number;
  turnoverPoolPercent: number;
}

export interface RewardGlobalConfig {
  rankTiers: RankRewardTier[];
  legRatio: LegRatioConfig;
  adminSettings: RewardAdminSettings;
  fastTrackMilestones: FastTrackMilestone[];
  celebrityClub: CelebrityClubConfig;
  updatedBy?: string;
  updatedAt?: string;
}

export interface UserRewardsStatus {
  directsCount: number;
  teamVolumeUSD: number;
  monthlyVolumeUSD: number;
  legAVolumeUSD: number;
  legBVolumeUSD: number;
  otherLegsVolumeUSD: number;
  tokensHeld: number;
  totalPresaleTurnoverUSD: number;
  claimLogs: RankClaimHistory[];
}

export type TransactionType = 'buy' | 'plan_lock' | 'direct_sale' | 'withdraw' | 'swap';

export interface TransactionRecord {
  id: string;
  ownerId: string;
  walletAddress: string;
  txHash: string;
  type: TransactionType;
  currency: string;
  amountUSD: number;
  tokensUBTC: number;
  phaseId: number;
  phaseName: string;
  referrerWallet?: string;
  directSellerWallet?: string;
  note?: string;
  createdAt: string;
}

export interface PresaleGlobalConfig {
  curPhase: number;
  networkName: string;
  chainId: number;
  ubtcContract: string;
  presaleContract: string;
  usdtContract: string;
  adminWallet: string; // Legacy / synced alias for depositWallet
  depositWallet: string; // Cold Treasury: receives incoming company USDT, 5% withdrawal fee & holds uBTC supply
  withdrawalWallet: string; // Dedicated Payout Source: executes safeTransferFrom payouts to users
  voucherSigner: string; // Zero-balance EIP-712 server signing key
  dexPairContract?: string; // PancakeSwap LP pair address for openPublicTrading
  privateTraders?: string[]; // Up to 4 Admin-assigned wallets permitted to trade on DEX during presale
  minWithdrawalAlertUSD?: number; // BSC live low-reserve warning threshold in USDT (default 1000)
  updatedBy?: string;
  updatedAt?: string;
}

export interface AdminInvestorRecord {
  uid: string;
  displayName: string;
  email: string;
  authType: 'wallet' | 'google';
  walletAddress: string;
  referredByWallet: string;
  directSellerWallet: string;
  createdAt: string;
  sellPlan: SellPlan;
}

export interface PublicPhaseSummary {
  phaseId: number;
  tokensSold: number;
  raisedUSD: number;
  queuedTokens: number;
  filledTokens: number;
  companyCapUBTC?: number;
  userSoldUBTC?: number;
  remainingSupplyUBTC?: number;
  fifoOrders: FIFOOrder[];
}

export interface PublicPurchaseItem {
  id: string;
  walletMasked: string;
  phaseId: number;
  phaseName: string;
  tokensUBTC: number;
  amountUSD: number;
  currency: string;
  createdAt: string;
}

export interface PublicPresaleStats {
  totalTurnoverUSD: number;
  totalHolders: number;
  phaseSummaries: Record<number, PublicPhaseSummary>;
  recentPurchases: PublicPurchaseItem[];
}

export type ScreenId = 'goal' | 'home' | 'fifo' | 'mlm' | 'rewards' | 'insights' | 'profile' | 'admin';
