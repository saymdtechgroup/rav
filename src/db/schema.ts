import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import type {
  CelebrityClubConfig,
  FastTrackMilestone,
  LegRatioConfig,
  RankRewardTier,
  RewardAdminSettings,
} from '../types/presale.ts';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  displayName: text('display_name').notNull().default('Investor'),
  email: text('email').notNull().default(''),
  walletAddress: text('wallet_address').notNull().default(''),
  referredByWallet: text('referred_by_wallet').notNull().default(''),
  directSellerWallet: text('direct_seller_wallet').notNull().default(''),
  authType: text('auth_type').notNull().default('wallet'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const sellPlans = pgTable('sell_plans', {
  id: serial('id').primaryKey(),
  ownerId: text('owner_id')
    .notNull()
    .unique()
    .references(() => users.uid, { onDelete: 'cascade' }),
  walletAddress: text('wallet_address').notNull().default(''),
  tokensHeld: doublePrecision('tokens_held').notNull().default(0),
  buyPrice: doublePrecision('buy_price').notNull().default(0.5),
  boughtPhase: integer('bought_phase').notNull().default(0),
  sellLive: doublePrecision('sell_live').notNull().default(0),
  sellPhase2: doublePrecision('sell_phase_2').notNull().default(0),
  sellPhase3: doublePrecision('sell_phase_3').notNull().default(0),
  sellPhase4: doublePrecision('sell_phase_4').notNull().default(0),
  sellListing: doublePrecision('sell_listing').notNull().default(0),
  listingPrice: doublePrecision('listing_price').notNull().default(312.5),
  directSoldLive: doublePrecision('direct_sold_live').notNull().default(0),
  directSoldPhase2: doublePrecision('direct_sold_phase_2').notNull().default(0),
  directSoldPhase3: doublePrecision('direct_sold_phase_3').notNull().default(0),
  directSoldPhase4: doublePrecision('direct_sold_phase_4').notNull().default(0),
  directEarningsUSD: doublePrecision('direct_earnings_usd').notNull().default(0),
  packageTier: text('package_tier').notNull().default('community'),
  bonusTokensLocked: doublePrecision('bonus_tokens_locked').notNull().default(0),
  buybackRoyaltyEarnedUSD: doublePrecision('buyback_royalty_earned_usd').notNull().default(0),
  communityPoolContributedUSD: doublePrecision('community_pool_contributed_usd').notNull().default(0),
  withdrawalFeesPaidUSD: doublePrecision('withdrawal_fees_paid_usd').notNull().default(0),
  planLocked: boolean('plan_locked').notNull().default(false),
  planLockedAt: text('plan_locked_at').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const directSales = pgTable('direct_sales', {
  id: serial('id').primaryKey(),
  saleId: text('sale_id').notNull().unique(),
  ownerId: text('owner_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  txHash: text('tx_hash').notNull(),
  buyerWallet: text('buyer_wallet').notNull(),
  sellerWallet: text('seller_wallet').notNull(),
  phaseId: integer('phase_id').notNull().default(0),
  phaseName: text('phase_name').notNull().default('Phase 1'),
  totalTokensBought: doublePrecision('total_tokens_bought').notNull().default(0),
  userTokensSold: doublePrecision('user_tokens_sold').notNull().default(0),
  companyTokensSold: doublePrecision('company_tokens_sold').notNull().default(0),
  tokenPrice: doublePrecision('token_price').notNull().default(0.5),
  totalUSD: doublePrecision('total_usd').notNull().default(0),
  userPayoutUSD: doublePrecision('user_payout_usd').notNull().default(0),
  companyProceedsUSD: doublePrecision('company_proceeds_usd').notNull().default(0),
  referralCommissionUSD: doublePrecision('referral_commission_usd').notNull().default(0),
  status: text('status').notNull().default('completed'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const mlmReferrals = pgTable('mlm_referrals', {
  id: serial('id').primaryKey(),
  refId: text('ref_id').notNull().unique(),
  ownerId: text('owner_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  buyerWallet: text('buyer_wallet').notNull(),
  referrerWallet: text('referrer_wallet').notNull(),
  level: integer('level').notNull().default(1),
  totalInvestedUSD: doublePrecision('total_invested_usd').notNull().default(0),
  tokensBought: doublePrecision('tokens_bought').notNull().default(0),
  commissionEarnedUSD: doublePrecision('commission_earned_usd').notNull().default(0),
  claimed: boolean('claimed').notNull().default(false),
  status: text('status').notNull().default('active'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const transactions = pgTable('transactions', {
  id: serial('id').primaryKey(),
  txId: text('tx_id').notNull().unique(),
  ownerId: text('owner_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  walletAddress: text('wallet_address').notNull(),
  txHash: text('tx_hash').notNull(),
  type: text('type').notNull().default('buy'),
  currency: text('currency').notNull().default('USDT'),
  amountUSD: doublePrecision('amount_usd').notNull().default(0),
  tokensUBTC: doublePrecision('tokens_ubtc').notNull().default(0),
  phaseId: integer('phase_id').notNull().default(0),
  phaseName: text('phase_name').notNull().default('Phase 1'),
  referrerWallet: text('referrer_wallet').notNull().default(''),
  directSellerWallet: text('direct_seller_wallet').notNull().default(''),
  note: text('note').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const presaleConfig = pgTable('presale_config', {
  id: text('id').primaryKey().default('presale'),
  curPhase: integer('cur_phase').notNull().default(0),
  networkName: text('network_name').notNull().default('BNB Smart Chain (BEP-20)'),
  chainId: integer('chain_id').notNull().default(56),
  ubtcContract: text('ubtc_contract').notNull().default('0x773bbAcbD4cfee6Bde38944669Bd0af748E211B8'),
  presaleContract: text('presale_contract').notNull().default('0xC9fb32FCF23a99da0049BD2f7DeE79d31a490112'),
  usdtContract: text('usdt_contract').notNull().default('0x55d398326f99059fF775485246999027B3197955'),
  adminWallet: text('admin_wallet').notNull().default(''),
  depositWallet: text('deposit_wallet').notNull().default(''),
  withdrawalWallet: text('withdrawal_wallet').notNull().default(''),
  voucherSigner: text('voucher_signer').notNull().default(''),
  dexPairContract: text('dex_pair_contract').notNull().default(''),
  privateTradersJson: jsonb('private_traders_json').$type<string[]>().notNull().default([]),
  minWithdrawalAlertUSD: doublePrecision('min_withdrawal_alert_usd').notNull().default(1000),
  updatedBy: text('updated_by').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const rewardConfig = pgTable('reward_config', {
  id: text('id').primaryKey().default('rewards'),
  rankTiersJson: jsonb('rank_tiers_json').$type<RankRewardTier[]>().notNull(),
  legRatioJson: jsonb('leg_ratio_json').$type<LegRatioConfig>().notNull(),
  adminSettingsJson: jsonb('admin_settings_json').$type<RewardAdminSettings>().notNull(),
  fastTrackJson: jsonb('fast_track_json').$type<FastTrackMilestone[]>().notNull(),
  celebrityClubJson: jsonb('celebrity_club_json').$type<CelebrityClubConfig>().notNull(),
  updatedBy: text('updated_by').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const rewardClaims = pgTable('reward_claims', {
  id: serial('id').primaryKey(),
  claimId: text('claim_id').notNull().unique(),
  ownerId: text('owner_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  walletAddress: text('wallet_address').notNull().default(''),
  claimType: text('claim_type').notNull().default('monthly_salary'),
  referenceKey: text('reference_key').notNull().default(''),
  rankTitle: text('rank_title').notNull().default(''),
  rewardValueUSD: doublePrecision('reward_value_usd').notNull().default(0),
  tokensUBTC: doublePrecision('tokens_ubtc').notNull().default(0),
  cycleMonth: integer('cycle_month').notNull().default(0),
  rewardDescription: text('reward_description').notNull().default(''),
  txHash: text('tx_hash').notNull().default(''),
  status: text('status').notNull().default('completed'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
