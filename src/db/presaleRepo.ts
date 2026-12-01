import { and, asc, desc, eq, or } from 'drizzle-orm';
import { db } from './index.ts';
import {
  directSales,
  mlmReferrals,
  presaleConfig,
  sellPlans,
  transactions,
  users,
} from './schema.ts';
import { getOrCreateUser, type UpsertUserInput } from './users.ts';
import type {
  AdminInvestorRecord,
  DirectBuyerSaleRecord,
  FIFOOrder,
  MLMClaimRecord,
  MLMDownlineMember,
  PresaleGlobalConfig,
  PublicPhaseSummary,
  PublicPresaleStats,
  PublicPurchaseItem,
  SellPlan,
  TransactionRecord,
  TransactionType,
} from '../types/presale.ts';

function maskWalletAddress(addr: string): string {
  const clean = String(addr || '').trim();
  if (!clean) return '0x0000…0000';
  if (clean.length <= 12) return clean;
  return `${clean.slice(0, 6)}…${clean.slice(-4)}`;
}

function clampStr(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function nonNegNum(val: unknown, maxVal = 1_000_000_000): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(maxVal, n);
}

export const DEFAULT_GLOBAL_CONFIG: PresaleGlobalConfig = {
  curPhase: 0,
  networkName: 'BNB Smart Chain (BEP-20)',
  chainId: 56,
  ubtcContract: '0x773bbAcbD4cfee6Bde38944669Bd0af748E211B8',
  presaleContract: '0xC9fb32FCF23a99da0049BD2f7DeE79d31a490112',
  usdtContract: '0x55d398326f99059fF775485246999027B3197955',
  adminWallet: '',
  depositWallet: '',
  withdrawalWallet: '',
  voucherSigner: '',
  dexPairContract: '',
  privateTraders: [],
  minWithdrawalAlertUSD: 1000,
};

function mapRowToSellPlan(row: typeof sellPlans.$inferSelect): SellPlan {
  return {
    tokensHeld: Number(row.tokensHeld) || 0,
    buyPrice: Number(row.buyPrice) || 0.5,
    boughtPhase: Number(row.boughtPhase) || 0,
    sellLive: Number(row.sellLive) || 0,
    sellPhase2: Number(row.sellPhase2) || 0,
    sellPhase3: Number(row.sellPhase3) || 0,
    sellPhase4: Number(row.sellPhase4) || 0,
    sellListing: Number(row.sellListing) || 0,
    listingPrice: Number(row.listingPrice) >= 100 ? Number(row.listingPrice) : 312.5,
    directSoldLive: Number(row.directSoldLive) || 0,
    directSoldPhase2: Number(row.directSoldPhase2) || 0,
    directSoldPhase3: Number(row.directSoldPhase3) || 0,
    directSoldPhase4: Number(row.directSoldPhase4) || 0,
    directEarningsUSD: Number(row.directEarningsUSD) || 0,
    packageTier: (row.packageTier as SellPlan['packageTier']) || 'community',
    bonusTokensLocked: Number(row.bonusTokensLocked) || 0,
    buybackRoyaltyEarnedUSD: Number(row.buybackRoyaltyEarnedUSD) || 0,
    communityPoolContributedUSD: Number(row.communityPoolContributedUSD) || 0,
    withdrawalFeesPaidUSD: Number(row.withdrawalFeesPaidUSD) || 0,
    planLocked: Boolean(row.planLocked),
    planLockedAt: row.planLockedAt ? String(row.planLockedAt) : undefined,
  };
}

export function getMinDexListingRequired(tokensHeld: number): number {
  const held = Math.max(0, Number(tokensHeld) || 0);
  if (held <= 0) return 0;
  if (held < 10) return Math.min(held, 1);
  return Math.max(1, Math.ceil(held * 0.10));
}

export function validateSellPlanLockRules(plan: SellPlan): void {
  const tokensHeld = nonNegNum(plan.tokensHeld, 1_000_000_000);
  if (tokensHeld <= 0) {
    throw new Error('Buy uBTC tokens before locking a Sell Plan.');
  }
  const boughtPhase = Math.max(0, Math.min(3, Math.floor(Number(plan.boughtPhase) || 0)));
  const maxLive = Math.floor(tokensHeld * 0.10);
  const minDex = getMinDexListingRequired(tokensHeld);

  const nLive = nonNegNum(plan.sellLive);
  const nP2 = boughtPhase < 1 ? nonNegNum(plan.sellPhase2) : 0;
  const nP3 = boughtPhase < 2 ? nonNegNum(plan.sellPhase3) : 0;
  const nP4 = boughtPhase < 3 ? nonNegNum(plan.sellPhase4) : 0;
  const nList = nonNegNum(plan.sellListing);

  if (nLive > maxLive) {
    throw new Error(`Live Phase Sale cannot exceed 10% (${maxLive.toLocaleString('en-US')} uBTC).`);
  }
  if (nList < minDex) {
    throw new Error(`Compulsory DEX Listing Rule: Minimum 10% (${minDex.toLocaleString('en-US')} uBTC) or more must be allocated to DEX Listing.`);
  }
  const totalAssigned = nLive + nP2 + nP3 + nP4 + nList;
  if (totalAssigned > tokensHeld + 0.0001) {
    throw new Error(`Total allocated (${totalAssigned}) exceeds tokens held (${tokensHeld}).`);
  }
}

function sanitizeSellPlan(plan: SellPlan, walletAddress = '') {
  const tokensHeld = nonNegNum(plan.tokensHeld, 1_000_000_000);
  const maxLive = Math.floor(tokensHeld * 0.10);
  const sellLive = Math.min(maxLive, nonNegNum(plan.sellLive, maxLive));
  const allowedTiers = ['starter', 'community', 'premium', 'elite'];
  const buyPrice = nonNegNum(plan.buyPrice, 1_000_000);
  const tier = allowedTiers.includes(String(plan.packageTier || ''))
    ? String(plan.packageTier)
    : tokensHeld * (buyPrice || 0.5) >= 1000
    ? 'elite'
    : 'community';

  return {
    walletAddress: clampStr(walletAddress, 64),
    tokensHeld,
    buyPrice,
    boughtPhase: Math.max(0, Math.min(3, Math.floor(Number(plan.boughtPhase) || 0))),
    sellLive,
    sellPhase2: nonNegNum(plan.sellPhase2),
    sellPhase3: nonNegNum(plan.sellPhase3),
    sellPhase4: nonNegNum(plan.sellPhase4),
    sellListing: nonNegNum(plan.sellListing),
    listingPrice: Math.max(100, nonNegNum(plan.listingPrice || 312.5, 100_000)),
    directSoldLive: nonNegNum(plan.directSoldLive),
    directSoldPhase2: nonNegNum(plan.directSoldPhase2),
    directSoldPhase3: nonNegNum(plan.directSoldPhase3),
    directSoldPhase4: nonNegNum(plan.directSoldPhase4),
    directEarningsUSD: nonNegNum(plan.directEarningsUSD),
    packageTier: tier,
    bonusTokensLocked: nonNegNum(plan.bonusTokensLocked),
    buybackRoyaltyEarnedUSD: nonNegNum(plan.buybackRoyaltyEarnedUSD),
    communityPoolContributedUSD: nonNegNum(plan.communityPoolContributedUSD),
    withdrawalFeesPaidUSD: nonNegNum(plan.withdrawalFeesPaidUSD),
    planLocked: Boolean(plan.planLocked),
    planLockedAt: clampStr(plan.planLockedAt || '', 40),
  };
}

export async function ensureInvestorProfileAndPlanInSql(
  userInput: UpsertUserInput,
  initialPlan: SellPlan
): Promise<SellPlan> {
  try {
    await getOrCreateUser(userInput);

    const existingRows = await db
      .select()
      .from(sellPlans)
      .where(eq(sellPlans.ownerId, userInput.uid))
      .limit(1);

    if (existingRows.length > 0) {
      return mapRowToSellPlan(existingRows[0]);
    }

    const clean = sanitizeSellPlan(initialPlan, userInput.walletAddress || '');
    const inserted = await db
      .insert(sellPlans)
      .values({
        ownerId: userInput.uid,
        ...clean,
      })
      .onConflictDoNothing({ target: sellPlans.ownerId })
      .returning();

    if (inserted.length > 0) {
      return mapRowToSellPlan(inserted[0]);
    }

    const fallbackRows = await db
      .select()
      .from(sellPlans)
      .where(eq(sellPlans.ownerId, userInput.uid))
      .limit(1);

    return fallbackRows[0] ? mapRowToSellPlan(fallbackRows[0]) : initialPlan;
  } catch (error) {
    console.error('Database query failed in ensureInvestorProfileAndPlanInSql:', error);
    throw new Error('Failed to load or initialize investor profile.', { cause: error });
  }
}

export async function saveSellPlanInSql(
  userInput: UpsertUserInput,
  incomingPlan: SellPlan,
  walletAddress = '',
  options?: { forceReconcileFromChain?: boolean }
): Promise<SellPlan> {
  try {
    await getOrCreateUser({ ...userInput, walletAddress: walletAddress || userInput.walletAddress });

    const payload = sanitizeSellPlan(incomingPlan, walletAddress || userInput.walletAddress || '');
    const existingRows = await db
      .select()
      .from(sellPlans)
      .where(eq(sellPlans.ownerId, userInput.uid))
      .limit(1);

    if (existingRows.length === 0) {
      const inserted = await db
        .insert(sellPlans)
        .values({
          ownerId: userInput.uid,
          ...payload,
        })
        .returning();
      return mapRowToSellPlan(inserted[0]);
    }

    const existing = existingRows[0];
    if (options?.forceReconcileFromChain) {
      if (payload.planLocked && !payload.planLockedAt) {
        payload.planLockedAt = existing.planLockedAt || new Date().toISOString();
      }
    } else if (existing.planLocked) {
      // Enforce irreversible lock and monotonic phase queue guarantees when already locked
      payload.planLocked = true;
      payload.planLockedAt = existing.planLockedAt || payload.planLockedAt || new Date().toISOString();
      payload.boughtPhase = existing.boughtPhase;
      payload.sellLive = Math.min(existing.sellLive, payload.sellLive);
      payload.sellPhase2 = Math.min(existing.sellPhase2, payload.sellPhase2);
      payload.sellPhase3 = Math.min(existing.sellPhase3, payload.sellPhase3);
      payload.sellPhase4 = Math.min(existing.sellPhase4, payload.sellPhase4);
      payload.sellListing = Math.min(existing.sellListing, payload.sellListing);
    } else if (payload.planLocked && !payload.planLockedAt) {
      payload.planLockedAt = new Date().toISOString();
    }

    if (!payload.walletAddress && existing.walletAddress) {
      payload.walletAddress = existing.walletAddress;
    }

    const updated = await db
      .update(sellPlans)
      .set({
        ...payload,
        updatedAt: new Date(),
      })
      .where(eq(sellPlans.ownerId, userInput.uid))
      .returning();

    return mapRowToSellPlan(updated[0]);
  } catch (error) {
    console.error('Database query failed in saveSellPlanInSql:', error);
    throw new Error('Failed to save sell plan allocation.', { cause: error });
  }
}

export async function getUserSellPlanFromSql(uid: string): Promise<SellPlan | null> {
  try {
    const rows = await db
      .select()
      .from(sellPlans)
      .where(eq(sellPlans.ownerId, uid))
      .limit(1);
    return rows[0] ? mapRowToSellPlan(rows[0]) : null;
  } catch (error) {
    console.error('Database query failed in getUserSellPlanFromSql:', error);
    throw new Error('Failed to fetch sell plan.', { cause: error });
  }
}

export async function recordTransactionInSql(
  userInput: UpsertUserInput,
  tx: {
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
  }
) {
  const allowedTypes: TransactionType[] = ['buy', 'plan_lock', 'direct_sale', 'withdraw', 'swap'];
  const safeType = allowedTypes.includes(tx.type) ? tx.type : 'buy';
  const txId = `tx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  try {
    await getOrCreateUser({ ...userInput, walletAddress: tx.walletAddress || userInput.walletAddress });

    const inserted = await db
      .insert(transactions)
      .values({
        txId,
        ownerId: userInput.uid,
        walletAddress: clampStr(tx.walletAddress, 64) || '0x0000',
        txHash: clampStr(tx.txHash, 80) || txId,
        type: safeType,
        currency: clampStr(tx.currency, 16) || 'USDT',
        amountUSD: nonNegNum(tx.amountUSD),
        tokensUBTC: nonNegNum(tx.tokensUBTC),
        phaseId: Math.max(0, Math.min(4, Math.floor(Number(tx.phaseId) || 0))),
        phaseName: clampStr(tx.phaseName, 40) || 'Phase 1',
        referrerWallet: clampStr(tx.referrerWallet, 64),
        directSellerWallet: clampStr(tx.directSellerWallet, 64),
        note: clampStr(tx.note, 200),
      })
      .returning();

    return inserted[0];
  } catch (error) {
    console.error('Database query failed in recordTransactionInSql:', error);
    throw new Error('Failed to record transaction ledger entry.', { cause: error });
  }
}

export async function recordDirectSaleInSql(
  userInput: UpsertUserInput,
  record: DirectBuyerSaleRecord & { sellerWallet: string; referralCommissionUSD: number }
) {
  const saleId = `sale-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  try {
    await getOrCreateUser(userInput);

    const inserted = await db
      .insert(directSales)
      .values({
        saleId,
        ownerId: userInput.uid,
        txHash: clampStr(record.txHash, 80) || saleId,
        buyerWallet: clampStr(record.buyerWallet, 64),
        sellerWallet: clampStr(record.sellerWallet, 64),
        phaseId: Math.max(0, Math.min(3, Math.floor(Number(record.phaseId) || 0))),
        phaseName: clampStr(record.phaseName, 40) || 'Phase 1',
        totalTokensBought: Math.max(1, nonNegNum(record.totalTokensBought)),
        userTokensSold: nonNegNum(record.userTokensSold),
        companyTokensSold: nonNegNum(record.companyTokensSold),
        tokenPrice: Math.max(0.01, nonNegNum(record.tokenPrice, 1_000_000)),
        totalUSD: nonNegNum(record.totalUSD),
        userPayoutUSD: nonNegNum(record.userPayoutUSD),
        companyProceedsUSD: nonNegNum(record.companyProceedsUSD),
        referralCommissionUSD: nonNegNum(record.referralCommissionUSD),
        status: 'completed',
      })
      .returning();

    return inserted[0];
  } catch (error) {
    console.error('Database query failed in recordDirectSaleInSql:', error);
    throw new Error('Failed to record direct buyer sale.', { cause: error });
  }
}

export async function recordMLMReferralInSql(
  userInput: UpsertUserInput,
  entry: {
    buyerWallet: string;
    referrerWallet: string;
    level: number;
    totalInvestedUSD: number;
    tokensBought: number;
    commissionEarnedUSD: number;
  }
) {
  const refId = `ref-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  try {
    await getOrCreateUser(userInput);

    const inserted = await db
      .insert(mlmReferrals)
      .values({
        refId,
        ownerId: userInput.uid,
        buyerWallet: clampStr(entry.buyerWallet, 64),
        referrerWallet: clampStr(entry.referrerWallet, 64),
        level: Math.max(1, Math.min(20, Math.floor(Number(entry.level) || 1))),
        totalInvestedUSD: nonNegNum(entry.totalInvestedUSD),
        tokensBought: nonNegNum(entry.tokensBought),
        commissionEarnedUSD: nonNegNum(entry.commissionEarnedUSD),
        claimed: false,
        status: 'active',
      })
      .returning();

    return inserted[0];
  } catch (error) {
    console.error('Database query failed in recordMLMReferralInSql:', error);
    throw new Error('Failed to log MLM referral commission.', { cause: error });
  }
}

export async function getUserMLMReferralsFromSql(uid: string): Promise<{
  members: MLMDownlineMember[];
  unclaimedBonusUSD: number;
  claimHistory: MLMClaimRecord[];
}> {
  try {
    const [rows, withdrawTxRows] = await Promise.all([
      db
        .select()
        .from(mlmReferrals)
        .where(eq(mlmReferrals.ownerId, uid))
        .orderBy(desc(mlmReferrals.createdAt)),
      db
        .select()
        .from(transactions)
        .where(and(eq(transactions.ownerId, uid), eq(transactions.type, 'withdraw')))
        .orderBy(desc(transactions.createdAt))
        .limit(30),
    ]);

    let unclaimed = 0;
    const members: MLMDownlineMember[] = rows.map((row) => {
      const comm = Number(row.commissionEarnedUSD) || 0;
      if (!row.claimed) unclaimed += comm;
      const created = row.createdAt instanceof Date ? row.createdAt : new Date(row.createdAt);
      const wallet = String(row.buyerWallet || '0x0000…0000');
      return {
        id: row.refId,
        wallet,
        level: Number(row.level) || 1,
        joinDate: created.toISOString().replace('T', ' ').substring(0, 16),
        totalInvestedUSD: Number(row.totalInvestedUSD) || 0,
        tokensBought: Number(row.tokensBought) || 0,
        commissionEarnedUSD: comm,
        status: row.status === 'pending' ? 'pending' : 'active',
        referredBy: 'You',
        avatarSeed: wallet.charAt(2).toUpperCase() || 'U',
      };
    });

    const claimHistory: MLMClaimRecord[] = withdrawTxRows.map((tx) => {
      const created = tx.createdAt instanceof Date ? tx.createdAt : new Date(tx.createdAt);
      return {
        id: tx.txId,
        txHash: maskWalletAddress(tx.txHash),
        amountUSD: Number(tx.amountUSD) || 0,
        date: created.toISOString().replace('T', ' ').substring(0, 16),
        status: 'completed',
      };
    });

    return {
      members,
      unclaimedBonusUSD: Number(unclaimed.toFixed(2)),
      claimHistory,
    };
  } catch (error) {
    console.error('Database query failed in getUserMLMReferralsFromSql:', error);
    throw new Error('Failed to load MLM referral downline.', { cause: error });
  }
}

export async function getUserDirectSalesFromSql(
  uid: string,
  walletAddress = ''
): Promise<DirectBuyerSaleRecord[]> {
  try {
    const cleanWallet = clampStr(walletAddress, 64).toLowerCase();
    const rows = await db
      .select()
      .from(directSales)
      .where(
        cleanWallet
          ? or(eq(directSales.ownerId, uid), eq(directSales.sellerWallet, walletAddress))
          : eq(directSales.ownerId, uid)
      )
      .orderBy(desc(directSales.createdAt))
      .limit(50);

    return rows.map((s) => {
      const created = s.createdAt instanceof Date ? s.createdAt : new Date(s.createdAt);
      const grossSeller = Number(s.userTokensSold) * (Number(s.tokenPrice) || 0.5);
      const isPhase2To4 = Number(s.phaseId) >= 1 && Number(s.phaseId) <= 3;
      return {
        id: s.saleId,
        txHash: maskWalletAddress(s.txHash),
        buyerWallet: maskWalletAddress(s.buyerWallet),
        phaseId: Number(s.phaseId) || 0,
        phaseName: s.phaseName,
        totalTokensBought: Number(s.totalTokensBought) || 0,
        userTokensSold: Number(s.userTokensSold) || 0,
        companyTokensSold: Number(s.companyTokensSold) || 0,
        tokenPrice: Number(s.tokenPrice) || 0.5,
        totalUSD: Number(s.totalUSD) || 0,
        userPayoutUSD: Number(s.userPayoutUSD) || 0,
        sponsorRoyaltyUSD: isPhase2To4 ? Number((grossSeller * 0.1).toFixed(2)) : 0,
        communityPoolUSD: isPhase2To4 ? Number((grossSeller * 0.1).toFixed(2)) : 0,
        companyProceedsUSD: Number(s.companyProceedsUSD) || 0,
        timestamp: created.toISOString().replace('T', ' ').substring(0, 16),
        status: 'completed',
      };
    });
  } catch (error) {
    console.error('Database query failed in getUserDirectSalesFromSql:', error);
    throw new Error('Failed to load direct buyer sales.', { cause: error });
  }
}

const PHASE_PRICES = [0.5, 2.5, 12.5, 62.5, 312.5];
const PHASE_LABELS = ['Phase 1 (Live Sale)', 'Phase 2', 'Phase 3', 'Phase 4', 'Live Listing'];

export async function getPublicPresaleStatsFromSql(callerWallet = ''): Promise<PublicPresaleStats> {
  try {
    const cleanCaller = clampStr(callerWallet, 64).toLowerCase();
    const [allPlans, buyTxRows, directSaleRows] = await Promise.all([
      db.select().from(sellPlans).orderBy(asc(sellPlans.id)),
      db
        .select()
        .from(transactions)
        .where(eq(transactions.type, 'buy'))
        .orderBy(desc(transactions.createdAt)),
      db.select().from(directSales),
    ]);

    const soldByPhase: Record<number, { tokens: number; usd: number }> = {
      0: { tokens: 0, usd: 0 },
      1: { tokens: 0, usd: 0 },
      2: { tokens: 0, usd: 0 },
      3: { tokens: 0, usd: 0 },
      4: { tokens: 0, usd: 0 },
    };

    let totalTurnoverUSD = 0;
    for (const tx of buyTxRows) {
      const pid = Math.max(0, Math.min(4, Number(tx.phaseId) || 0));
      const amtUsd = Number(tx.amountUSD) || 0;
      const tokens = Number(tx.tokensUBTC) || 0;
      soldByPhase[pid].tokens += tokens;
      soldByPhase[pid].usd += amtUsd;
      totalTurnoverUSD += amtUsd;
    }

    const directSoldByPhase: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 };
    for (const ds of directSaleRows) {
      const pid = Math.max(0, Math.min(4, Number(ds.phaseId) || 0));
      directSoldByPhase[pid] += Number(ds.userTokensSold) || 0;
    }

    const phaseSummaries: Record<number, PublicPhaseSummary> = {};
    for (let pid = 0; pid <= 4; pid++) {
      const queuePlans = allPlans
        .map((row) => {
          const amount =
            pid === 0
              ? Number(row.sellLive) || 0
              : pid === 1
              ? Number(row.sellPhase2) || 0
              : pid === 2
              ? Number(row.sellPhase3) || 0
              : pid === 3
              ? Number(row.sellPhase4) || 0
              : Number(row.sellListing) || 0;
          const filledAlready =
            pid === 0
              ? Number(row.directSoldLive) || 0
              : pid === 1
              ? Number(row.directSoldPhase2) || 0
              : pid === 2
              ? Number(row.directSoldPhase3) || 0
              : pid === 3
              ? Number(row.directSoldPhase4) || 0
              : 0;
          return {
            row,
            amount,
            filledAlready,
          };
        })
        .filter((item) => item.amount > 0);

      const totalQueued = queuePlans.reduce((s, item) => s + item.amount, 0);
      let totalFilled = 0;
      const fifoOrders: FIFOOrder[] = queuePlans.map((item, idx) => {
        const walletRaw = String(item.row.walletAddress || '');
        const isUser = Boolean(cleanCaller && walletRaw.toLowerCase() === cleanCaller);
        const filled = Math.min(item.amount, Math.max(0, item.filledAlready));
        totalFilled += filled;
        const status: FIFOOrder['status'] =
          filled >= item.amount ? 'filled' : filled > 0 ? 'filling' : 'queued';
        return {
          id: `ord-${pid}-${idx + 1}`,
          orderNumber: idx + 1,
          wallet: isUser
            ? `${maskWalletAddress(walletRaw)} (YOU)`
            : maskWalletAddress(walletRaw),
          amount: item.amount,
          phaseId: pid,
          price: PHASE_PRICES[pid] || 0.5,
          timestamp: `${PHASE_LABELS[pid]} · Slot #${idx + 1}`,
          isUser,
          status,
          tokensFilled: filled,
        };
      });

      phaseSummaries[pid] = {
        phaseId: pid,
        tokensSold: Number(soldByPhase[pid].tokens.toFixed(2)),
        raisedUSD: Number(soldByPhase[pid].usd.toFixed(2)),
        queuedTokens: Number(totalQueued.toFixed(2)),
        filledTokens: Number((totalFilled || directSoldByPhase[pid]).toFixed(2)),
        fifoOrders,
      };
    }

    const recentPurchases: PublicPurchaseItem[] = buyTxRows.slice(0, 10).map((tx) => {
      const created = tx.createdAt instanceof Date ? tx.createdAt : new Date(tx.createdAt);
      return {
        id: tx.txId,
        walletMasked: maskWalletAddress(tx.walletAddress),
        phaseId: Number(tx.phaseId) || 0,
        phaseName: tx.phaseName || `Phase ${(Number(tx.phaseId) || 0) + 1}`,
        tokensUBTC: Number(tx.tokensUBTC) || 0,
        amountUSD: Number(tx.amountUSD) || 0,
        currency: tx.currency || 'USDT',
        createdAt: created.toISOString(),
      };
    });

    const totalHolders = allPlans.filter((p) => (Number(p.tokensHeld) || 0) > 0).length;

    return {
      totalTurnoverUSD: Number(totalTurnoverUSD.toFixed(2)),
      totalHolders,
      phaseSummaries,
      recentPurchases,
    };
  } catch (error) {
    console.error('Database query failed in getPublicPresaleStatsFromSql:', error);
    throw new Error('Failed to load public presale statistics.', { cause: error });
  }
}

export async function claimAllMLMReferralsInSql(uid: string): Promise<{ claimedCount: number; claimedUSD: number }> {
  try {
    return await db.transaction(async (tx) => {
      const unclaimedRows = await tx
        .select()
        .from(mlmReferrals)
        .where(and(eq(mlmReferrals.ownerId, uid), eq(mlmReferrals.claimed, false)));

      if (unclaimedRows.length === 0) {
        return { claimedCount: 0, claimedUSD: 0 };
      }

      const claimedUSD = unclaimedRows.reduce(
        (sum, r) => sum + (Number(r.commissionEarnedUSD) || 0),
        0
      );

      await tx
        .update(mlmReferrals)
        .set({
          claimed: true,
          updatedAt: new Date(),
        })
        .where(and(eq(mlmReferrals.ownerId, uid), eq(mlmReferrals.claimed, false)));

      return {
        claimedCount: unclaimedRows.length,
        claimedUSD: Number(claimedUSD.toFixed(2)),
      };
    });
  } catch (error) {
    console.error('Database query failed in claimAllMLMReferralsInSql:', error);
    throw new Error('Failed to claim MLM referral bonuses.', { cause: error });
  }
}

export async function getPresaleConfigFromSql(): Promise<PresaleGlobalConfig> {
  try {
    const rows = await db
      .select()
      .from(presaleConfig)
      .where(eq(presaleConfig.id, 'presale'))
      .limit(1);

    if (rows.length === 0) {
      return DEFAULT_GLOBAL_CONFIG;
    }

    const row = rows[0];
    const depWallet = String(row.depositWallet || row.adminWallet || '');
    return {
      curPhase: Math.max(0, Math.min(4, Number(row.curPhase) || 0)),
      networkName: String(row.networkName || DEFAULT_GLOBAL_CONFIG.networkName),
      chainId: Number(row.chainId) || 56,
      ubtcContract: String(row.ubtcContract || ''),
      presaleContract: String(row.presaleContract || ''),
      usdtContract: String(row.usdtContract || DEFAULT_GLOBAL_CONFIG.usdtContract),
      adminWallet: depWallet,
      depositWallet: depWallet,
      withdrawalWallet: String(row.withdrawalWallet || ''),
      voucherSigner: String(row.voucherSigner || ''),
      dexPairContract: String(row.dexPairContract || ''),
      privateTraders: Array.isArray(row.privateTradersJson)
        ? row.privateTradersJson.map((w) => String(w || '').trim()).filter(Boolean).slice(0, 4)
        : [],
      minWithdrawalAlertUSD:
        row.minWithdrawalAlertUSD !== undefined && row.minWithdrawalAlertUSD !== null
          ? Number(row.minWithdrawalAlertUSD)
          : 1000,
      updatedBy: row.updatedBy || undefined,
      updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : undefined,
    };
  } catch (error) {
    console.error('Database query failed in getPresaleConfigFromSql:', error);
    throw new Error('Failed to load global presale configuration.', { cause: error });
  }
}

export async function savePresaleConfigInSql(
  adminEmail: string,
  config: PresaleGlobalConfig
): Promise<PresaleGlobalConfig> {
  const depWallet = clampStr(config.depositWallet || config.adminWallet || '', 64);
  const cleanTraders = Array.isArray(config.privateTraders)
    ? Array.from(
        new Set(
          config.privateTraders
            .map((w) => clampStr(w, 64))
            .filter((w) => /^0x[a-fA-F0-9]{40}$/.test(w))
        )
      ).slice(0, 4)
    : [];

  const cleanValues = {
    id: 'presale',
    curPhase: Math.max(0, Math.min(4, Math.floor(Number(config.curPhase) || 0))),
    networkName: clampStr(config.networkName || DEFAULT_GLOBAL_CONFIG.networkName, 80),
    chainId: Math.max(1, Math.floor(Number(config.chainId) || 56)),
    ubtcContract: clampStr(config.ubtcContract || '', 64),
    presaleContract: clampStr(config.presaleContract || '', 64),
    usdtContract: clampStr(config.usdtContract || '', 64),
    adminWallet: depWallet,
    depositWallet: depWallet,
    withdrawalWallet: clampStr(config.withdrawalWallet || '', 64),
    voucherSigner: clampStr(config.voucherSigner || '', 64),
    dexPairContract: clampStr(config.dexPairContract || '', 64),
    privateTradersJson: cleanTraders,
    minWithdrawalAlertUSD: Math.max(
      0,
      Math.min(100_000_000, Number(config.minWithdrawalAlertUSD ?? 1000) || 0)
    ),
    updatedBy: clampStr(adminEmail, 160),
    updatedAt: new Date(),
  };

  try {
    const saved = await db
      .insert(presaleConfig)
      .values(cleanValues)
      .onConflictDoUpdate({
        target: presaleConfig.id,
        set: {
          curPhase: cleanValues.curPhase,
          networkName: cleanValues.networkName,
          chainId: cleanValues.chainId,
          ubtcContract: cleanValues.ubtcContract,
          presaleContract: cleanValues.presaleContract,
          usdtContract: cleanValues.usdtContract,
          adminWallet: cleanValues.adminWallet,
          depositWallet: cleanValues.depositWallet,
          withdrawalWallet: cleanValues.withdrawalWallet,
          voucherSigner: cleanValues.voucherSigner,
          dexPairContract: cleanValues.dexPairContract,
          privateTradersJson: cleanValues.privateTradersJson,
          minWithdrawalAlertUSD: cleanValues.minWithdrawalAlertUSD,
          updatedBy: cleanValues.updatedBy,
          updatedAt: cleanValues.updatedAt,
        },
      })
      .returning();

    const row = saved[0];
    return {
      curPhase: row.curPhase,
      networkName: row.networkName,
      chainId: row.chainId,
      ubtcContract: row.ubtcContract,
      presaleContract: row.presaleContract,
      usdtContract: row.usdtContract,
      adminWallet: row.depositWallet || row.adminWallet,
      depositWallet: row.depositWallet || row.adminWallet,
      withdrawalWallet: row.withdrawalWallet,
      voucherSigner: row.voucherSigner,
      dexPairContract: row.dexPairContract || '',
      privateTraders: Array.isArray(row.privateTradersJson) ? row.privateTradersJson : [],
      minWithdrawalAlertUSD: row.minWithdrawalAlertUSD,
      updatedBy: row.updatedBy || undefined,
      updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : undefined,
    };
  } catch (error) {
    console.error('Database query failed in savePresaleConfigInSql:', error);
    throw new Error('Failed to save global presale configuration.', { cause: error });
  }
}

export async function getAdminDashboardFromSql() {
  try {
    const [allUsers, allPlans, allTx, allRefs, allSales] = await Promise.all([
      db.select().from(users).orderBy(desc(users.createdAt)),
      db.select().from(sellPlans),
      db.select().from(transactions).orderBy(desc(transactions.createdAt)),
      db.select().from(mlmReferrals).orderBy(desc(mlmReferrals.createdAt)),
      db.select().from(directSales).orderBy(desc(directSales.createdAt)),
    ]);

    const planMap = new Map<string, SellPlan>();
    for (const p of allPlans) {
      planMap.set(p.ownerId, mapRowToSellPlan(p));
    }

    const defaultPlan: SellPlan = {
      tokensHeld: 0,
      buyPrice: 0.5,
      boughtPhase: 0,
      sellLive: 0,
      sellPhase2: 0,
      sellPhase3: 0,
      sellPhase4: 0,
      sellListing: 0,
      listingPrice: 312.5,
      planLocked: false,
    };

    const investors: AdminInvestorRecord[] = allUsers.map((u) => ({
      uid: u.uid,
      displayName: u.displayName || 'Investor',
      email: u.email || '',
      authType: u.authType === 'google' ? 'google' : 'wallet',
      walletAddress: u.walletAddress || '',
      referredByWallet: u.referredByWallet || '',
      directSellerWallet: u.directSellerWallet || '',
      createdAt: (u.createdAt instanceof Date ? u.createdAt : new Date(u.createdAt)).toISOString(),
      sellPlan: planMap.get(u.uid) || defaultPlan,
    }));

    const txRecords: TransactionRecord[] = allTx.map((t) => ({
      id: t.txId,
      ownerId: t.ownerId,
      walletAddress: t.walletAddress,
      txHash: t.txHash,
      type: (t.type as TransactionType) || 'buy',
      currency: t.currency,
      amountUSD: Number(t.amountUSD) || 0,
      tokensUBTC: Number(t.tokensUBTC) || 0,
      phaseId: Number(t.phaseId) || 0,
      phaseName: t.phaseName,
      referrerWallet: t.referrerWallet || undefined,
      directSellerWallet: t.directSellerWallet || undefined,
      note: t.note || undefined,
      createdAt: (t.createdAt instanceof Date ? t.createdAt : new Date(t.createdAt)).toISOString(),
    }));

    const referrals = allRefs.map((r) => ({
      id: r.refId,
      ownerId: r.ownerId,
      buyerWallet: r.buyerWallet,
      referrerWallet: r.referrerWallet,
      level: Number(r.level) || 1,
      totalInvestedUSD: Number(r.totalInvestedUSD) || 0,
      tokensBought: Number(r.tokensBought) || 0,
      commissionEarnedUSD: Number(r.commissionEarnedUSD) || 0,
      claimed: Boolean(r.claimed),
      createdAt: (r.createdAt instanceof Date ? r.createdAt : new Date(r.createdAt)).toISOString(),
    }));

    const directSalesRows = allSales.map((s) => ({
      id: s.saleId,
      ownerId: s.ownerId,
      txHash: s.txHash,
      buyerWallet: s.buyerWallet,
      sellerWallet: s.sellerWallet,
      phaseId: Number(s.phaseId) || 0,
      phaseName: s.phaseName,
      totalTokensBought: Number(s.totalTokensBought) || 0,
      userTokensSold: Number(s.userTokensSold) || 0,
      companyTokensSold: Number(s.companyTokensSold) || 0,
      tokenPrice: Number(s.tokenPrice) || 0.5,
      totalUSD: Number(s.totalUSD) || 0,
      userPayoutUSD: Number(s.userPayoutUSD) || 0,
      companyProceedsUSD: Number(s.companyProceedsUSD) || 0,
      referralCommissionUSD: Number(s.referralCommissionUSD) || 0,
      timestamp: (s.createdAt instanceof Date ? s.createdAt : new Date(s.createdAt)).toISOString(),
      status: 'completed' as const,
    }));

    return {
      investors,
      transactions: txRecords,
      referrals,
      directSales: directSalesRows,
    };
  } catch (error) {
    console.error('Database query failed in getAdminDashboardFromSql:', error);
    throw new Error('Failed to load admin dashboard records.', { cause: error });
  }
}
