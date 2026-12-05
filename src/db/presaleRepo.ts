import { and, asc, desc, eq, or, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  directSales,
  mlmReferrals,
  presaleConfig,
  rewardClaims,
  sellPlans,
  transactions,
  users,
} from './schema.ts';
import { getOrCreateUser, resolveEffectiveOwnerUid, type UpsertUserInput } from './users.ts';
import { getRewardConfigFromSql } from './rewardsRepo.ts';
import { DEFAULT_MLM_CONFIG } from '../data/rewardDefaults.ts';
import { fetchOnChainUserReferrer, fetchRecentPurchasesFromBsc, type OnChainPurchaseEventRecord } from '../lib/bscVerify.ts';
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
  const maxLive = Math.floor(tokensHeld * 0.10);
  const minDex = getMinDexListingRequired(tokensHeld);

  const nLive = nonNegNum(plan.sellLive);
  const nP2 = nonNegNum(plan.sellPhase2);
  const nP3 = nonNegNum(plan.sellPhase3);
  const nP4 = nonNegNum(plan.sellPhase4);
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
    const ownerRow = await getOrCreateUser(userInput);
    const effectiveUid = ownerRow.uid;
    const cleanWallet = clampStr(userInput.walletAddress || ownerRow.walletAddress, 64).toLowerCase();

    const existingRows = await db
      .select()
      .from(sellPlans)
      .where(
        isNonZeroWallet(cleanWallet)
          ? or(eq(sellPlans.ownerId, effectiveUid), sql`lower(${sellPlans.walletAddress}) = ${cleanWallet}`)
          : eq(sellPlans.ownerId, effectiveUid)
      )
      .limit(1);

    if (existingRows.length > 0) {
      return mapRowToSellPlan(existingRows[0]);
    }

    const clean = sanitizeSellPlan(initialPlan, userInput.walletAddress || ownerRow.walletAddress || '');
    const inserted = await db
      .insert(sellPlans)
      .values({
        ownerId: effectiveUid,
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
      .where(eq(sellPlans.ownerId, effectiveUid))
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
    const effectiveWallet = clampStr(walletAddress || userInput.walletAddress, 64);
    const ownerRow = await getOrCreateUser({ ...userInput, walletAddress: effectiveWallet });
    const effectiveUid = ownerRow.uid;
    const cleanWalletLower = effectiveWallet.toLowerCase();

    const payload = sanitizeSellPlan(incomingPlan, effectiveWallet || ownerRow.walletAddress || '');
    const existingRows = await db
      .select()
      .from(sellPlans)
      .where(
        isNonZeroWallet(cleanWalletLower)
          ? or(eq(sellPlans.ownerId, effectiveUid), sql`lower(${sellPlans.walletAddress}) = ${cleanWalletLower}`)
          : eq(sellPlans.ownerId, effectiveUid)
      )
      .limit(1);

    if (existingRows.length === 0) {
      const inserted = await db
        .insert(sellPlans)
        .values({
          ownerId: effectiveUid,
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
      // Enforce irreversible lock and monotonic non-decreasing escrow batches
      // (earlier locked batches remain preserved; new unallocated tokens can only add to escrow)
      payload.planLocked = true;
      payload.planLockedAt = payload.planLockedAt || existing.planLockedAt || new Date().toISOString();
      payload.boughtPhase = existing.boughtPhase;
      payload.sellLive = Math.max(existing.sellLive, payload.sellLive);
      payload.sellPhase2 = Math.max(existing.sellPhase2, payload.sellPhase2);
      payload.sellPhase3 = Math.max(existing.sellPhase3, payload.sellPhase3);
      payload.sellPhase4 = Math.max(existing.sellPhase4, payload.sellPhase4);
      const minDex = getMinDexListingRequired(payload.tokensHeld);
      payload.sellListing = Math.max(minDex, Math.min(payload.sellListing, Math.max(0, payload.tokensHeld - (payload.sellLive + payload.sellPhase2 + payload.sellPhase3 + payload.sellPhase4))));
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
      .where(eq(sellPlans.ownerId, existing.ownerId))
      .returning();

    return mapRowToSellPlan(updated[0]);
  } catch (error) {
    console.error('Database query failed in saveSellPlanInSql:', error);
    throw new Error('Failed to save sell plan allocation.', { cause: error });
  }
}

export async function getUserSellPlanFromSql(
  uid: string,
  walletAddress = ''
): Promise<SellPlan | null> {
  try {
    const cleanWallet = clampStr(walletAddress, 64);
    if (isNonZeroWallet(cleanWallet)) {
      const lowerWallet = cleanWallet.toLowerCase();
      const walletRows = await db
        .select()
        .from(sellPlans)
        .where(sql`lower(${sellPlans.walletAddress}) = ${lowerWallet}`)
        .limit(1);
      if (walletRows[0]) return mapRowToSellPlan(walletRows[0]);
    }

    const effectiveUid = await resolveEffectiveOwnerUid(uid, 'wallet', cleanWallet);
    const rows = await db
      .select()
      .from(sellPlans)
      .where(eq(sellPlans.ownerId, effectiveUid))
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
    const ownerRow = await getOrCreateUser({
      ...userInput,
      walletAddress: tx.walletAddress || userInput.walletAddress,
    });
    const effectiveUid = ownerRow.uid;

    const normalizedHash = clampStr(tx.txHash, 80);
    if (/^0x[a-fA-F0-9]{64}$/.test(normalizedHash)) {
      const existing = await db
        .select()
        .from(transactions)
        .where(
          and(
            eq(transactions.ownerId, effectiveUid),
            eq(transactions.type, safeType),
            sql`lower(${transactions.txHash}) = ${normalizedHash.toLowerCase()}`
          )
        )
        .limit(1);
      if (existing.length > 0) {
        return existing[0];
      }
    }

    const inserted = await db
      .insert(transactions)
      .values({
        txId,
        ownerId: effectiveUid,
        walletAddress: clampStr(tx.walletAddress, 64) || '0x0000',
        txHash: normalizedHash || txId,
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

export async function isWithdrawTxAlreadyRecordedInSql(txHash: string): Promise<boolean> {
  const cleanHash = clampStr(txHash, 80).toLowerCase();
  if (!/^0x[a-f0-9]{64}$/.test(cleanHash)) return false;

  const [txRows, claimRows] = await Promise.all([
    db
      .select({ id: transactions.id })
      .from(transactions)
      .where(and(eq(transactions.type, 'withdraw'), sql`lower(${transactions.txHash}) = ${cleanHash}`))
      .limit(1),
    db
      .select({ id: rewardClaims.id })
      .from(rewardClaims)
      .where(sql`lower(${rewardClaims.txHash}) = ${cleanHash}`)
      .limit(1),
  ]);

  return txRows.length > 0 || claimRows.length > 0;
}

export async function recordDirectSaleInSql(
  userInput: UpsertUserInput,
  record: DirectBuyerSaleRecord & { sellerWallet: string; referralCommissionUSD: number }
) {
  const cleanHash = clampStr(record.txHash, 80);
  const saleId = /^0x[a-fA-F0-9]{64}$/.test(cleanHash)
    ? `sale-${cleanHash.toLowerCase()}`
    : `sale-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  try {
    const ownerRow = await getOrCreateUser({
      ...userInput,
      walletAddress: record.sellerWallet || userInput.walletAddress,
    });

    const inserted = await db
      .insert(directSales)
      .values({
        saleId,
        ownerId: ownerRow.uid,
        txHash: cleanHash || saleId,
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
      .onConflictDoNothing({ target: directSales.saleId })
      .returning();

    if (inserted.length > 0) return inserted[0];

    const existing = await db
      .select()
      .from(directSales)
      .where(eq(directSales.saleId, saleId))
      .limit(1);
    return existing[0];
  } catch (error) {
    console.error('Database query failed in recordDirectSaleInSql:', error);
    throw new Error('Failed to record direct buyer sale.', { cause: error });
  }
}

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

function isNonZeroWallet(addr: string): boolean {
  const clean = clampStr(addr, 64);
  return /^0x[a-fA-F0-9]{40}$/.test(clean) && clean.toLowerCase() !== ZERO_ADDRESS;
}

async function resolveUplineUserByWallet(walletAddress: string) {
  const cleanWallet = clampStr(walletAddress, 64);
  const lowerWallet = cleanWallet.toLowerCase();

  const matches = await db
    .select()
    .from(users)
    .where(sql`lower(${users.walletAddress}) = ${lowerWallet}`)
    .orderBy(asc(users.createdAt));

  if (matches.length > 0) {
    const realUser = matches.find((u) => !u.uid.startsWith('wallet-'));
    return realUser || matches[0];
  }

  const placeholderUid = `wallet-${lowerWallet}`;
  await db
    .insert(users)
    .values({
      uid: placeholderUid,
      displayName: maskWalletAddress(cleanWallet),
      email: '',
      walletAddress: cleanWallet,
      referredByWallet: '',
      directSellerWallet: '',
      authType: 'wallet',
    })
    .onConflictDoNothing({ target: users.uid });

  const created = await db.select().from(users).where(eq(users.uid, placeholderUid)).limit(1);
  return created[0];
}

export async function distributeMlmUplinesInSql(params: {
  buyerInput: UpsertUserInput;
  txHash: string;
  buyerWallet: string;
  referrerWalletHint?: string;
  usdtPaidUSD: number;
  tokensBoughtUBTC: number;
  companyShareUSD: number;
  onChainReferral?: {
    referrer: string;
    commissionBasisUSD: number;
    commissionUSD: number;
  };
}) {
  try {
    const buyerRow = await getOrCreateUser({
      ...params.buyerInput,
      walletAddress: params.buyerWallet || params.buyerInput.walletAddress,
    });

    const buyerWallet = clampStr(params.buyerWallet || buyerRow.walletAddress, 64);
    const buyerLower = buyerWallet.toLowerCase();
    const cleanTxHash = clampStr(params.txHash, 80);
    const txKey = /^0x[a-fA-F0-9]{64}$/.test(cleanTxHash)
      ? cleanTxHash.toLowerCase()
      : `tx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const onChainRef = params.onChainReferral?.referrer;
    const hintRef = params.referrerWalletHint || '';
    let firstRefWallet = buyerRow.referredByWallet || '';

    if (
      !isNonZeroWallet(firstRefWallet) ||
      firstRefWallet.toLowerCase() === buyerLower
    ) {
      if (isNonZeroWallet(onChainRef || '') && onChainRef!.toLowerCase() !== buyerLower) {
        firstRefWallet = onChainRef!;
      } else if (isNonZeroWallet(hintRef) && hintRef.toLowerCase() !== buyerLower) {
        firstRefWallet = hintRef;
      } else {
        firstRefWallet = '';
      }

      if (firstRefWallet) {
        await db
          .update(users)
          .set({ referredByWallet: firstRefWallet, updatedAt: new Date() })
          .where(eq(users.uid, buyerRow.uid));
      }
    }

    if (!isNonZeroWallet(firstRefWallet)) {
      return [];
    }

    const rewardCfg = await getRewardConfigFromSql();
    const mlmCfg = rewardCfg.adminSettings.mlmConfig || DEFAULT_MLM_CONFIG;
    const hasOnChainCredit = Boolean(params.onChainReferral && params.onChainReferral.commissionUSD > 0);
    if (!mlmCfg.mlmEnabled || (params.usdtPaidUSD < (mlmCfg.minBuyPackageUSD || 0) && !hasOnChainCredit)) {
      return [];
    }

    const maxLevels = Math.max(1, Math.min(20, mlmCfg.maxActiveLevels || 20));
    const visitedWallets = new Set<string>(buyerLower ? [buyerLower] : []);
    const createdRows: Array<typeof mlmReferrals.$inferSelect> = [];

    let currentRefWallet = firstRefWallet;

    for (let level = 1; level <= maxLevels; level++) {
      if (!isNonZeroWallet(currentRefWallet)) break;
      const refLower = currentRefWallet.toLowerCase();
      if (visitedWallets.has(refLower)) break;
      visitedWallets.add(refLower);

      const uplineUser = await resolveUplineUserByWallet(currentRefWallet);
      if (!uplineUser) break;

      const [planRows, directsRows] = await Promise.all([
        db
          .select()
          .from(sellPlans)
          .where(or(eq(sellPlans.ownerId, uplineUser.uid), sql`lower(${sellPlans.walletAddress}) = ${refLower}`)),
        db
          .select({ count: sql<number>`count(distinct lower(${mlmReferrals.buyerWallet}))` })
          .from(mlmReferrals)
          .where(
            and(
              sql`lower(${mlmReferrals.referrerWallet}) = ${refLower}`,
              sql`lower(${mlmReferrals.buyerWallet}) != ${refLower}`,
              eq(mlmReferrals.level, 1)
            )
          ),
      ]);

      const uplineSelfInvestUSD = planRows.reduce((best, row) => {
        const val = Number(((Number(row.tokensHeld) || 0) * (Number(row.buyPrice) || 0.5)).toFixed(2));
        return val > best ? val : best;
      }, 0);
      const uplineHeldUBTC = planRows.reduce((best, row) => Math.max(best, Number(row.tokensHeld) || 0), 0);
      const uplinePlanLocked = planRows.some((row) => Boolean(row.planLocked));
      const uplineDirectsCount = Number(directsRows[0]?.count || 0);

      const rule = mlmCfg.levelRules?.find((r) => r.level === level);
      const ratePercent = rule ? Number(rule.ratePercent) || 0 : 0;
      const neededDirects =
        mlmCfg.directUnlockRuleMode === 'progressive_directs'
          ? level === 1
            ? rule?.requiredDirects ?? 0
            : Math.ceil(level / Math.max(1, mlmCfg.levelsPerDirect || 1))
          : rule?.requiredDirects ?? 0;
      const minSelfInvestReq = Math.max(
        mlmCfg.minSelfInvestForMLMUSD || 0,
        rule?.minSelfInvestUSD || 0
      );

      const levelEligible =
        (rule ? rule.enabled !== false : true) &&
        uplineSelfInvestUSD >= minSelfInvestReq &&
        uplineHeldUBTC >= (mlmCfg.minSelfHoldingUBTCForMLM || 0) &&
        (!mlmCfg.requirePlanLockedForMLM || uplinePlanLocked) &&
        uplineDirectsCount >= neededDirects;

      const basisUSD =
        mlmCfg.commissionBasis === 'full_volume'
          ? params.usdtPaidUSD
          : Math.max(0, params.companyShareUSD);

      let commissionUSD = 0;
      let alreadySettled = false;

      if (
        level === 1 &&
        params.onChainReferral &&
        params.onChainReferral.referrer.toLowerCase() === refLower &&
        params.onChainReferral.commissionUSD > 0
      ) {
        // L1 8% already credited on-chain into uBTCPresaleRouter.claimableUSDT[referrer]
        commissionUSD = Number(params.onChainReferral.commissionUSD.toFixed(2));
        alreadySettled = true;
      } else if (levelEligible && ratePercent > 0 && basisUSD > 0) {
        commissionUSD = Number(((basisUSD * ratePercent) / 100).toFixed(2));
        alreadySettled = commissionUSD <= 0;
      } else {
        commissionUSD = 0;
        alreadySettled = true;
      }

      const deterministicRefId = `mlm-${txKey}-L${level}`;
      const inserted = await db
        .insert(mlmReferrals)
        .values({
          refId: deterministicRefId,
          ownerId: uplineUser.uid,
          buyerWallet,
          referrerWallet: currentRefWallet,
          level,
          totalInvestedUSD: Number(basisUSD.toFixed(2)),
          tokensBought: nonNegNum(params.tokensBoughtUBTC),
          commissionEarnedUSD: commissionUSD,
          claimed: alreadySettled,
          status: levelEligible || commissionUSD > 0 ? 'active' : 'pending',
        })
        .onConflictDoNothing({ target: mlmReferrals.refId })
        .returning();

      if (inserted.length > 0) {
        createdRows.push(inserted[0]);
      }

      currentRefWallet = uplineUser.referredByWallet || '';
    }

    return createdRows;
  } catch (error) {
    console.error('Database query failed in distributeMlmUplinesInSql:', error);
    throw new Error('Failed to distribute multi-level MLM referral bonuses.', { cause: error });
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

export async function getUserMLMReferralsFromSql(
  uid: string,
  walletAddress = ''
): Promise<{
  members: MLMDownlineMember[];
  unclaimedBonusUSD: number;
  claimHistory: MLMClaimRecord[];
}> {
  try {
    const hintWallet = isNonZeroWallet(walletAddress) ? walletAddress.trim() : '';
    let resolvedWallet = hintWallet;
    if (!resolvedWallet) {
      const uRows = await db
        .select({ walletAddress: users.walletAddress })
        .from(users)
        .where(eq(users.uid, uid))
        .limit(1);
      if (uRows[0]?.walletAddress && isNonZeroWallet(uRows[0].walletAddress)) {
        resolvedWallet = uRows[0].walletAddress.trim();
      }
    }

    if (!resolvedWallet) {
      return { members: [], unclaimedBonusUSD: 0, claimHistory: [] };
    }

    const cleanWallet = resolvedWallet.toLowerCase();
    // Strict wallet-scoped isolation: never bleed across browser sessions sharing an anonymous UID
    // and never credit self-purchases as referral commission.
    const ownerFilter = and(
      sql`lower(${mlmReferrals.referrerWallet}) = ${cleanWallet}`,
      sql`lower(${mlmReferrals.buyerWallet}) != ${cleanWallet}`
    );

    const [rows, withdrawTxRows] = await Promise.all([
      db
        .select()
        .from(mlmReferrals)
        .where(ownerFilter)
        .orderBy(desc(mlmReferrals.createdAt)),
      db
        .select()
        .from(transactions)
        .where(
          and(
            sql`lower(${transactions.walletAddress}) = ${cleanWallet}`,
            eq(transactions.type, 'withdraw')
          )
        )
        .orderBy(desc(transactions.createdAt))
        .limit(30),
    ]);

    let unclaimed = 0;
    const memberMap = new Map<string, MLMDownlineMember & { _earliestMs: number }>();

    for (const row of rows) {
      const comm = Number(row.commissionEarnedUSD) || 0;
      if (!row.claimed) unclaimed += comm;
      const created = row.createdAt instanceof Date ? row.createdAt : new Date(row.createdAt);
      const createdMs = Number.isFinite(created.getTime()) ? created.getTime() : Date.now();
      const wallet = String(row.buyerWallet || '0x0000…0000').trim();
      const lvl = Number(row.level) || 1;
      const key = `${wallet.toLowerCase()}-L${lvl}`;
      const invested = Number(row.totalInvestedUSD) || 0;
      const tokens = Number(row.tokensBought) || 0;
      const rowStatus: 'active' | 'pending' = row.status === 'pending' ? 'pending' : 'active';

      const prev = memberMap.get(key);
      if (!prev) {
        memberMap.set(key, {
          id: `member-${wallet.toLowerCase()}-L${lvl}`,
          wallet,
          level: lvl,
          joinDate: created.toISOString().replace('T', ' ').substring(0, 16),
          totalInvestedUSD: Number(invested.toFixed(2)),
          tokensBought: Number(tokens.toFixed(4)),
          commissionEarnedUSD: Number(comm.toFixed(2)),
          status: rowStatus,
          referredBy: lvl === 1 ? 'Direct' : `Level ${lvl}`,
          avatarSeed: wallet.charAt(2).toUpperCase() || 'U',
          _earliestMs: createdMs,
        });
      } else {
        prev.totalInvestedUSD = Number((prev.totalInvestedUSD + invested).toFixed(2));
        prev.tokensBought = Number((prev.tokensBought + tokens).toFixed(4));
        prev.commissionEarnedUSD = Number((prev.commissionEarnedUSD + comm).toFixed(2));
        if (rowStatus === 'active') prev.status = 'active';
        if (createdMs < prev._earliestMs) {
          prev._earliestMs = createdMs;
          prev.joinDate = created.toISOString().replace('T', ' ').substring(0, 16);
        }
      }
    }

    const members: MLMDownlineMember[] = Array.from(memberMap.values()).map(
      ({ _earliestMs: _unused, ...member }) => member
    );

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
    const hintWallet = isNonZeroWallet(walletAddress) ? walletAddress.trim() : '';
    let resolvedWallet = hintWallet;
    if (!resolvedWallet) {
      const uRows = await db
        .select({ walletAddress: users.walletAddress })
        .from(users)
        .where(eq(users.uid, uid))
        .limit(1);
      if (uRows[0]?.walletAddress && isNonZeroWallet(uRows[0].walletAddress)) {
        resolvedWallet = uRows[0].walletAddress.trim();
      }
    }
    if (!resolvedWallet) return [];

    const cleanWallet = resolvedWallet.toLowerCase();
    const rows = await db
      .select()
      .from(directSales)
      .where(sql`lower(${directSales.sellerWallet}) = ${cleanWallet}`)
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

export async function pingSqlHealth(): Promise<boolean> {
  await db.execute(sql`SELECT 1`);
  return true;
}

export async function claimAllMLMReferralsInSql(
  uid: string,
  walletAddress = ''
): Promise<{ claimedCount: number; claimedUSD: number }> {
  try {
    const hintWallet = isNonZeroWallet(walletAddress) ? walletAddress.trim() : '';
    let resolvedWallet = hintWallet;
    if (!resolvedWallet) {
      const uRows = await db
        .select({ walletAddress: users.walletAddress })
        .from(users)
        .where(eq(users.uid, uid))
        .limit(1);
      if (uRows[0]?.walletAddress && isNonZeroWallet(uRows[0].walletAddress)) {
        resolvedWallet = uRows[0].walletAddress.trim();
      }
    }

    if (!resolvedWallet) {
      return { claimedCount: 0, claimedUSD: 0 };
    }

    const cleanWallet = resolvedWallet.toLowerCase();

    return await db.transaction(async (tx) => {
      const ownerCond = and(
        sql`lower(${mlmReferrals.referrerWallet}) = ${cleanWallet}`,
        sql`lower(${mlmReferrals.buyerWallet}) != ${cleanWallet}`
      );

      const unclaimedRows = await tx
        .select()
        .from(mlmReferrals)
        .where(and(ownerCond, eq(mlmReferrals.claimed, false)));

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
        .where(and(ownerCond, eq(mlmReferrals.claimed, false)));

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

let bscSyncInFlight: Promise<{ syncedPurchases: number; syncedReferrals: number }> | null = null;
let lastBscSyncAt = 0;
let lastBscSyncedBlock = 0;

export async function syncRecentBscReferralsToSql(params: {
  chainId: number;
  presaleContract: string;
  force?: boolean;
}): Promise<{ syncedPurchases: number; syncedReferrals: number }> {
  const routerAddr = clampStr(params.presaleContract, 64);
  if (!isNonZeroWallet(routerAddr)) {
    return { syncedPurchases: 0, syncedReferrals: 0 };
  }

  const now = Date.now();
  if (!params.force && now - lastBscSyncAt < 30_000) {
    return { syncedPurchases: 0, syncedReferrals: 0 };
  }

  if (bscSyncInFlight) {
    return bscSyncInFlight;
  }

  bscSyncInFlight = (async () => {
    let syncedPurchases = 0;
    let syncedReferrals = 0;
    const purchaseByTx = new Map<string, OnChainPurchaseEventRecord>();

    try {
      try {
        const { latestBlock, purchases } = await fetchRecentPurchasesFromBsc({
          chainId: params.chainId,
          presaleContract: routerAddr,
          lookbackBlocks: lastBscSyncedBlock > 0 ? undefined : 650_000,
          fromBlock: lastBscSyncedBlock > 0 ? Math.max(0, lastBscSyncedBlock - 25) : undefined,
        });

        for (const p of purchases) {
          const cleanTx = p.txHash.toLowerCase();
          purchaseByTx.set(cleanTx, p);
          const buyerLower = p.buyer.toLowerCase();
          const buyerMatches = await db
            .select()
            .from(users)
            .where(sql`lower(${users.walletAddress}) = ${buyerLower}`)
            .orderBy(asc(users.createdAt));

          const buyerUser =
            buyerMatches.find((u) => !u.uid.startsWith('wallet-')) ||
            buyerMatches[0] ||
            (await getOrCreateUser({
              uid: `wallet-${buyerLower}`,
              displayName: maskWalletAddress(p.buyer),
              walletAddress: p.buyer,
              referredByWallet: isNonZeroWallet(p.referrerOnChain) ? p.referrerOnChain : '',
              authType: 'wallet',
            }));

          const effectiveRef =
            isNonZeroWallet(p.referrerOnChain)
              ? p.referrerOnChain
              : isNonZeroWallet(buyerUser.referredByWallet)
              ? buyerUser.referredByWallet
              : '';

          if (isNonZeroWallet(effectiveRef) && !isNonZeroWallet(buyerUser.referredByWallet)) {
            await db
              .update(users)
              .set({ referredByWallet: effectiveRef, updatedAt: new Date() })
              .where(eq(users.uid, buyerUser.uid));
          }

          const existingTx = await db
            .select({ id: transactions.id, referrerWallet: transactions.referrerWallet })
            .from(transactions)
            .where(and(eq(transactions.type, 'buy'), sql`lower(${transactions.txHash}) = ${cleanTx}`))
            .limit(1);

          if (existingTx.length === 0) {
            await recordTransactionInSql(
              {
                uid: buyerUser.uid,
                displayName: buyerUser.displayName,
                email: buyerUser.email,
                walletAddress: p.buyer,
                referredByWallet: effectiveRef,
                authType: buyerUser.authType === 'google' ? 'google' : 'wallet',
              },
              {
                walletAddress: p.buyer,
                txHash: cleanTx,
                type: 'buy',
                currency: 'USDT',
                amountUSD: p.usdtPaidUSD,
                tokensUBTC: p.ubtcDelivered,
                phaseId: Math.max(0, Math.min(3, Number(p.phase) || 0)),
                phaseName: `Phase ${(Number(p.phase) || 0) + 1}`,
                referrerWallet: effectiveRef,
                note: 'Auto-synced from BSC Router event',
              }
            );
            syncedPurchases += 1;
          } else if (isNonZeroWallet(effectiveRef) && !isNonZeroWallet(existingTx[0].referrerWallet || '')) {
            await db
              .update(transactions)
              .set({ referrerWallet: effectiveRef })
              .where(eq(transactions.id, existingTx[0].id));
          }

          if (p.referralCredited && p.referralCredited.commissionUSD > 0) {
            const existingL1 = await db
              .select()
              .from(mlmReferrals)
              .where(eq(mlmReferrals.refId, `mlm-${cleanTx}-L1`))
              .limit(1);

            if (existingL1.length > 0 && (Number(existingL1[0].commissionEarnedUSD) || 0) <= 0) {
              await db
                .update(mlmReferrals)
                .set({
                  commissionEarnedUSD: Number(p.referralCredited.commissionUSD.toFixed(2)),
                  claimed: true,
                  status: 'active',
                  updatedAt: new Date(),
                })
                .where(eq(mlmReferrals.id, existingL1[0].id));
            }
          }
        }

        if (latestBlock > lastBscSyncedBlock) {
          lastBscSyncedBlock = latestBlock;
        }
      } catch (bscErr) {
        console.warn('BSC event scan warning (continuing DB reconciliation):', bscErr instanceof Error ? bscErr.message : bscErr);
      }

      // Pass 2: Reconcile all PostgreSQL buy transactions -> sell_plans & missing L1-L20 mlm_referrals
      const [allUsers, allPlans, allBuyTxs, allDirectSales, existingL1Rows] = await Promise.all([
        db.select().from(users).orderBy(asc(users.createdAt)),
        db.select().from(sellPlans),
        db.select().from(transactions).where(eq(transactions.type, 'buy')).orderBy(asc(transactions.createdAt)),
        db.select().from(directSales),
        db.select({ refId: mlmReferrals.refId }).from(mlmReferrals).where(eq(mlmReferrals.level, 1)),
      ]);

      const userByWalletLower = new Map<string, typeof users.$inferSelect>();
      for (const u of allUsers) {
        const w = String(u.walletAddress || '').trim().toLowerCase();
        if (!w) continue;
        const prev = userByWalletLower.get(w);
        if (!prev || (prev.uid.startsWith('wallet-') && !u.uid.startsWith('wallet-'))) {
          userByWalletLower.set(w, u);
        }
      }

      // Ensure sellPlans.tokensHeld matches cumulative buys before evaluating upline eligibility
      const buyTotalsByWallet = new Map<string, { rawWallet: string; tokens: number; usd: number; firstPhase: number }>();
      for (const tx of allBuyTxs) {
        const wRaw = String(tx.walletAddress || '').trim();
        const wLower = wRaw.toLowerCase();
        if (!isNonZeroWallet(wRaw)) continue;
        const prev = buyTotalsByWallet.get(wLower) || {
          rawWallet: wRaw,
          tokens: 0,
          usd: 0,
          firstPhase: Math.max(0, Math.min(3, Number(tx.phaseId) || 0)),
        };
        prev.tokens += Number(tx.tokensUBTC) || 0;
        prev.usd += Number(tx.amountUSD) || 0;
        buyTotalsByWallet.set(wLower, prev);
      }

      const planByWalletLower = new Map<string, typeof sellPlans.$inferSelect>();
      const planByOwnerId = new Map<string, typeof sellPlans.$inferSelect>();
      for (const pl of allPlans) {
        planByOwnerId.set(pl.ownerId, pl);
        const wLower = String(pl.walletAddress || '').trim().toLowerCase();
        if (wLower) planByWalletLower.set(wLower, pl);
      }

      for (const [wLower, totals] of buyTotalsByWallet.entries()) {
        if (totals.tokens <= 0) continue;
        let buyerUser = userByWalletLower.get(wLower);
        if (!buyerUser) {
          buyerUser = await getOrCreateUser({
            uid: `wallet-${wLower}`,
            displayName: maskWalletAddress(totals.rawWallet),
            walletAddress: totals.rawWallet,
            authType: 'wallet',
          });
          userByWalletLower.set(wLower, buyerUser);
        }
        const existingPlan = planByWalletLower.get(wLower) || planByOwnerId.get(buyerUser.uid);
        const avgPrice = Number((totals.usd / totals.tokens).toFixed(4)) || 0.5;
        if (!existingPlan) {
          await db
            .insert(sellPlans)
            .values({
              ownerId: buyerUser.uid,
              walletAddress: totals.rawWallet,
              tokensHeld: totals.tokens,
              buyPrice: avgPrice,
              boughtPhase: totals.firstPhase,
              sellListing: totals.tokens,
            })
            .onConflictDoNothing({ target: sellPlans.ownerId });
        } else if (Number(existingPlan.tokensHeld) < totals.tokens - 0.0001) {
          await db
            .update(sellPlans)
            .set({
              walletAddress: existingPlan.walletAddress || totals.rawWallet,
              tokensHeld: totals.tokens,
              buyPrice: avgPrice,
              updatedAt: new Date(),
            })
            .where(eq(sellPlans.ownerId, existingPlan.ownerId));
        }
      }

      const existingL1Set = new Set(existingL1Rows.map((r) => String(r.refId || '').toLowerCase()));
      const directSalesByHash = new Map<string, number>();
      for (const ds of allDirectSales) {
        const h = String(ds.txHash || '').trim().toLowerCase();
        if (h) directSalesByHash.set(h, Number(ds.companyProceedsUSD) || 0);
      }
      const onChainRefCache = new Map<string, string>();

      for (const tx of allBuyTxs) {
        const cleanTx = String(tx.txHash || '').trim().toLowerCase();
        if (!/^0x[a-fA-F0-9]{64}$/.test(cleanTx)) continue;
        const expectedL1Id = `mlm-${cleanTx}-L1`.toLowerCase();
        if (existingL1Set.has(expectedL1Id)) continue;

        const buyerWallet = String(tx.walletAddress || '').trim();
        const buyerLower = buyerWallet.toLowerCase();
        if (!isNonZeroWallet(buyerWallet)) continue;

        const onChainPurchase = purchaseByTx.get(cleanTx);
        let buyerUser = userByWalletLower.get(buyerLower);
        if (!buyerUser) {
          buyerUser = await getOrCreateUser({
            uid: `wallet-${buyerLower}`,
            displayName: maskWalletAddress(buyerWallet),
            walletAddress: buyerWallet,
            authType: 'wallet',
          });
          userByWalletLower.set(buyerLower, buyerUser);
        }

        let effectiveRef = '';
        if (onChainPurchase && isNonZeroWallet(onChainPurchase.referrerOnChain) && onChainPurchase.referrerOnChain.toLowerCase() !== buyerLower) {
          effectiveRef = onChainPurchase.referrerOnChain;
        } else if (isNonZeroWallet(tx.referrerWallet || '') && tx.referrerWallet!.toLowerCase() !== buyerLower) {
          effectiveRef = tx.referrerWallet!;
        } else if (isNonZeroWallet(buyerUser.referredByWallet || '') && buyerUser.referredByWallet!.toLowerCase() !== buyerLower) {
          effectiveRef = buyerUser.referredByWallet!;
        } else {
          if (!onChainRefCache.has(buyerLower)) {
            const chainRef = await fetchOnChainUserReferrer({
              chainId: params.chainId,
              presaleContract: routerAddr,
              walletAddress: buyerWallet,
            });
            onChainRefCache.set(buyerLower, chainRef);
          }
          const cached = onChainRefCache.get(buyerLower) || '';
          if (isNonZeroWallet(cached) && cached.toLowerCase() !== buyerLower) {
            effectiveRef = cached;
          }
        }

        if (!isNonZeroWallet(effectiveRef)) continue;

        if (!isNonZeroWallet(buyerUser.referredByWallet || '')) {
          await db
            .update(users)
            .set({ referredByWallet: effectiveRef, updatedAt: new Date() })
            .where(eq(users.uid, buyerUser.uid));
          buyerUser = { ...buyerUser, referredByWallet: effectiveRef };
          userByWalletLower.set(buyerLower, buyerUser);
        }
        if (!isNonZeroWallet(tx.referrerWallet || '')) {
          await db
            .update(transactions)
            .set({ referrerWallet: effectiveRef })
            .where(eq(transactions.id, tx.id));
        }

        const usdtPaidUSD = Number(tx.amountUSD) || onChainPurchase?.usdtPaidUSD || 0;
        const companyShareUSD = onChainPurchase
          ? onChainPurchase.companyGrossUSD
          : directSalesByHash.has(cleanTx)
          ? directSalesByHash.get(cleanTx)!
          : usdtPaidUSD;

        const created = await distributeMlmUplinesInSql({
          buyerInput: {
            uid: buyerUser.uid,
            displayName: buyerUser.displayName,
            email: buyerUser.email,
            walletAddress: buyerWallet,
            referredByWallet: effectiveRef,
            authType: buyerUser.authType === 'google' ? 'google' : 'wallet',
          },
          txHash: cleanTx,
          buyerWallet,
          referrerWalletHint: effectiveRef,
          usdtPaidUSD,
          tokensBoughtUBTC: Number(tx.tokensUBTC) || onChainPurchase?.ubtcDelivered || 0,
          companyShareUSD,
          onChainReferral: onChainPurchase?.referralCredited,
        });
        if (created.length > 0) {
          existingL1Set.add(expectedL1Id);
          syncedReferrals += created.length;
        }
      }

      lastBscSyncAt = Date.now();
      return { syncedPurchases, syncedReferrals };
    } catch (error) {
      lastBscSyncAt = Date.now() - 20_000;
      console.warn('BSC referral backfill warning:', error instanceof Error ? error.message : error);
      return { syncedPurchases, syncedReferrals };
    } finally {
      bscSyncInFlight = null;
    }
  })();

  return bscSyncInFlight;
}

export async function adminAssignUplineAndRebuildMlmInSql(params: {
  buyerWallet: string;
  uplineWallet: string;
}): Promise<{
  buyerWallet: string;
  uplineWallet: string;
  rebuiltBuysCount: number;
  createdMlmRows: number;
}> {
  const buyerWallet = clampStr(params.buyerWallet, 64);
  const uplineWallet = clampStr(params.uplineWallet, 64);

  if (!isNonZeroWallet(buyerWallet) || !isNonZeroWallet(uplineWallet)) {
    throw new Error('Valid non-zero BEP-20 Buyer Wallet and Upline Wallet (0x...) are required.');
  }

  const buyerLower = buyerWallet.toLowerCase();
  const uplineLower = uplineWallet.toLowerCase();
  if (buyerLower === uplineLower) {
    throw new Error('Buyer wallet and Upline wallet cannot be the same.');
  }

  const allUsers = await db.select().from(users).orderBy(asc(users.createdAt));
  const refByWalletMap = new Map<string, string>();
  for (const u of allUsers) {
    const wLower = String(u.walletAddress || '').trim().toLowerCase();
    const r = String(u.referredByWallet || '').trim();
    if (wLower && isNonZeroWallet(r) && !refByWalletMap.has(wLower)) {
      refByWalletMap.set(wLower, r);
    }
  }

  // Prevent circular referral loops (upline chain must not lead back to buyer)
  const visitedCheck = new Set<string>([buyerLower]);
  let cursor = uplineLower;
  for (let hop = 0; hop < 30; hop++) {
    if (!cursor) break;
    if (visitedCheck.has(cursor)) {
      throw new Error('Circular referral loop detected: upline chain already includes this buyer.');
    }
    visitedCheck.add(cursor);
    const parent = refByWalletMap.get(cursor);
    cursor = parent && isNonZeroWallet(parent) ? parent.toLowerCase() : '';
  }

  const buyerUser = await resolveUplineUserByWallet(buyerWallet);
  await resolveUplineUserByWallet(uplineWallet);

  await db
    .update(users)
    .set({ referredByWallet: uplineWallet, updatedAt: new Date() })
    .where(sql`lower(${users.walletAddress}) = ${buyerLower}`);

  await db
    .update(transactions)
    .set({ referrerWallet: uplineWallet })
    .where(and(eq(transactions.type, 'buy'), sql`lower(${transactions.walletAddress}) = ${buyerLower}`));

  // Find buyer + all downstream wallets under buyer so L2-L20 cascade upward automatically
  const [freshUsers, l1Refs] = await Promise.all([
    db.select().from(users),
    db.select().from(mlmReferrals).where(eq(mlmReferrals.level, 1)),
  ]);

  const childrenMap = new Map<string, Set<string>>();
  const addEdge = (parent: string, child: string) => {
    const p = parent.trim().toLowerCase();
    const c = child.trim().toLowerCase();
    if (!p || !c || p === c) return;
    if (!childrenMap.has(p)) childrenMap.set(p, new Set());
    childrenMap.get(p)!.add(c);
  };
  for (const u of freshUsers) {
    if (isNonZeroWallet(u.referredByWallet || '') && isNonZeroWallet(u.walletAddress || '')) {
      addEdge(u.referredByWallet, u.walletAddress);
    }
  }
  for (const r of l1Refs) {
    if (isNonZeroWallet(r.referrerWallet || '') && isNonZeroWallet(r.buyerWallet || '')) {
      addEdge(r.referrerWallet, r.buyerWallet);
    }
  }

  const affectedBuyers = new Set<string>([buyerLower]);
  const bfsQueue = [buyerLower];
  while (bfsQueue.length > 0) {
    const curr = bfsQueue.shift()!;
    const kids = childrenMap.get(curr);
    if (!kids) continue;
    for (const k of kids) {
      if (!affectedBuyers.has(k)) {
        affectedBuyers.add(k);
        bfsQueue.push(k);
      }
    }
  }

  const buyTxsAll = await db
    .select()
    .from(transactions)
    .where(eq(transactions.type, 'buy'))
    .orderBy(asc(transactions.createdAt));

  const affectedBuyTxs = buyTxsAll.filter((t) =>
    affectedBuyers.has(String(t.walletAddress || '').trim().toLowerCase())
  );

  const allDirectSales = await db.select().from(directSales);
  const directSalesByHash = new Map<string, number>();
  for (const ds of allDirectSales) {
    const h = String(ds.txHash || '').trim().toLowerCase();
    if (h) {
      directSalesByHash.set(h, Number(ds.companyProceedsUSD) || 0);
    }
  }

  let rebuiltBuysCount = 0;
  let createdMlmRows = 0;

  for (const tx of affectedBuyTxs) {
    const txWallet = String(tx.walletAddress || '').trim();
    const txWalletLower = txWallet.toLowerCase();
    const cleanTx = String(tx.txHash || '').trim();
    if (!/^0x[a-fA-F0-9]{64}$/.test(cleanTx)) continue;
    const txKey = cleanTx.toLowerCase();

    const matchedBuyer =
      freshUsers.find(
        (u) => String(u.walletAddress || '').trim().toLowerCase() === txWalletLower && !u.uid.startsWith('wallet-')
      ) ||
      freshUsers.find((u) => String(u.walletAddress || '').trim().toLowerCase() === txWalletLower) ||
      buyerUser;

    const existingRows = await db
      .select()
      .from(mlmReferrals)
      .where(sql`${mlmReferrals.refId} LIKE ${`mlm-${txKey}-L%`}`);

    const settledL1 = existingRows.find(
      (r) => Number(r.level) === 1 && r.claimed === true && (Number(r.commissionEarnedUSD) || 0) > 0
    );

    // Clear only unclaimed or zero-commission rows so recalculated L1-L20 cascade cleanly,
    // while preserving any L1 on-chain or already-withdrawn voucher payout.
    await db
      .delete(mlmReferrals)
      .where(
        and(
          sql`${mlmReferrals.refId} LIKE ${`mlm-${txKey}-L%`}`,
          sql`NOT (${mlmReferrals.claimed} = true AND ${mlmReferrals.commissionEarnedUSD} > 0)`
        )
      );

    const effectiveRefHint =
      txWalletLower === buyerLower
        ? uplineWallet
        : isNonZeroWallet(matchedBuyer.referredByWallet || '')
        ? matchedBuyer.referredByWallet
        : tx.referrerWallet || '';

    const usdtPaidUSD = Number(tx.amountUSD) || 0;
    const companyShareUSD = directSalesByHash.has(txKey) ? directSalesByHash.get(txKey)! : usdtPaidUSD;

    const created = await distributeMlmUplinesInSql({
      buyerInput: {
        uid: matchedBuyer.uid,
        displayName: matchedBuyer.displayName,
        email: matchedBuyer.email,
        walletAddress: txWallet,
        referredByWallet: effectiveRefHint,
        authType: matchedBuyer.authType === 'google' ? 'google' : 'wallet',
      },
      txHash: txKey,
      buyerWallet: txWallet,
      referrerWalletHint: effectiveRefHint,
      usdtPaidUSD,
      tokensBoughtUBTC: Number(tx.tokensUBTC) || 0,
      companyShareUSD,
      onChainReferral: settledL1
        ? {
            referrer: settledL1.referrerWallet,
            commissionBasisUSD: Number(settledL1.totalInvestedUSD) || companyShareUSD,
            commissionUSD: Number(settledL1.commissionEarnedUSD) || 0,
          }
        : undefined,
    });

    rebuiltBuysCount += 1;
    createdMlmRows += created.length;
  }

  return {
    buyerWallet,
    uplineWallet,
    rebuiltBuysCount,
    createdMlmRows,
  };
}
