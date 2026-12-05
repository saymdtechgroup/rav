import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  mlmReferrals,
  rewardClaims,
  rewardConfig,
  sellPlans,
  transactions,
  users,
} from './schema.ts';
import { getOrCreateUser, type UpsertUserInput } from './users.ts';
import {
  DEFAULT_ADMIN_SETTINGS,
  DEFAULT_CELEBRITY_CLUB,
  DEFAULT_LEG_RATIO,
  DEFAULT_MLM_CONFIG,
  DEFAULT_MLM_LEVEL_RULES,
  DEFAULT_RANK_TIERS,
  DEFAULT_REWARD_CONFIG,
} from '../data/rewardDefaults.ts';
import type {
  CelebrityClubConfig,
  FastTrackMilestone,
  LegRatioConfig,
  MlmControlConfig,
  MlmLevelRule,
  RankClaimHistory,
  RankRewardTier,
  RewardAdminSettings,
  RewardGlobalConfig,
  UserRewardsStatus,
} from '../types/presale.ts';

function clampStr(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function boundedNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function sanitizeRewardConfig(input: Partial<RewardGlobalConfig>): RewardGlobalConfig {
  const rawRatio = input.legRatio || input.adminSettings?.legRatio || DEFAULT_LEG_RATIO;
  const legAPercent = Math.round(boundedNum(rawRatio.legAPercent, 0, 100, DEFAULT_LEG_RATIO.legAPercent));
  const legBPercent = Math.round(boundedNum(rawRatio.legBPercent, 0, 100, DEFAULT_LEG_RATIO.legBPercent));
  const otherLegsPercent = Math.round(
    boundedNum(rawRatio.otherLegsPercent, 0, 100, DEFAULT_LEG_RATIO.otherLegsPercent)
  );
  if (legAPercent + legBPercent + otherLegsPercent !== 100) {
    throw new Error(`Leg Ratio sum must equal 100% (received ${legAPercent + legBPercent + otherLegsPercent}%).`);
  }

  const legRatio: LegRatioConfig = {
    legAPercent,
    legBPercent,
    otherLegsPercent,
    ruleName: clampStr(rawRatio.ruleName || `${legAPercent}:${legBPercent}:${otherLegsPercent} Rule`, 60),
  };

  const rawSettings = input.adminSettings || DEFAULT_ADMIN_SETTINGS;
  const rawMlm: Partial<MlmControlConfig> = rawSettings.mlmConfig || DEFAULT_MLM_CONFIG;
  const rawLevels = Array.isArray(rawMlm.levelRules) ? rawMlm.levelRules : DEFAULT_MLM_LEVEL_RULES;
  const levelRules: MlmLevelRule[] = Array.from({ length: 20 }, (_, idx) => {
    const levelNum = idx + 1;
    const def = DEFAULT_MLM_LEVEL_RULES[idx];
    const incomingRule = rawLevels.find((r) => Number(r?.level) === levelNum) || rawLevels[idx] || def;
    return {
      level: levelNum,
      ratePercent: Number(boundedNum(incomingRule?.ratePercent, 0, 50, def.ratePercent).toFixed(2)),
      requiredDirects: Math.round(boundedNum(incomingRule?.requiredDirects, 0, 10_000, def.requiredDirects)),
      minSelfInvestUSD: Number(boundedNum(incomingRule?.minSelfInvestUSD, 0, 1_000_000, 0).toFixed(2)),
      enabled: incomingRule?.enabled !== false,
    };
  });

  const mlmConfig: MlmControlConfig = {
    mlmEnabled: rawMlm.mlmEnabled !== false,
    minBuyPackageUSD: Number(boundedNum(rawMlm.minBuyPackageUSD, 0, 1_000_000, 10).toFixed(2)),
    minSelfInvestForMLMUSD: Number(boundedNum(rawMlm.minSelfInvestForMLMUSD, 0, 1_000_000, 10).toFixed(2)),
    minSelfHoldingUBTCForMLM: Number(boundedNum(rawMlm.minSelfHoldingUBTCForMLM, 0, 10_000_000, 0).toFixed(2)),
    requirePlanLockedForMLM: rawMlm.requirePlanLockedForMLM === true,
    commissionBasis: rawMlm.commissionBasis === 'full_volume' ? 'full_volume' : 'company_share',
    directUnlockRuleMode:
      rawMlm.directUnlockRuleMode === 'progressive_directs' ? 'progressive_directs' : 'per_level',
    levelsPerDirect: Math.round(boundedNum(rawMlm.levelsPerDirect, 1, 20, 2)),
    maxActiveLevels: Math.round(boundedNum(rawMlm.maxActiveLevels, 1, 20, 20)),
    levelRules,
  };

  const rawSettingsSafe = rawSettings;
  const salaryMaintenancePercent = boundedNum(rawSettingsSafe.salaryMaintenancePercent, 1, 100, 20);
  const adminSettings: RewardAdminSettings = {
    legRatio,
    globalPresaleRoyaltyPoolPercent: Number(
      boundedNum(rawSettingsSafe.globalPresaleRoyaltyPoolPercent, 0, 25, 3.0).toFixed(2)
    ),
    instantClaimEnabled: rawSettingsSafe.instantClaimEnabled !== false,
    minHoldingUBTCForRank: boundedNum(rawSettingsSafe.minHoldingUBTCForRank, 0, 1_000_000, 0),
    volumeCalculationMode: rawSettingsSafe.volumeCalculationMode === 'cumulative' ? 'cumulative' : 'fresh_per_rank',
    salaryMaintenancePercent,
    salaryDurationMonths: Math.round(boundedNum(rawSettingsSafe.salaryDurationMonths, 0, 120, 12)),
    instantFirstSalaryOnAchieve: rawSettingsSafe.instantFirstSalaryOnAchieve !== false,
    enablePhysicalGifts: rawSettingsSafe.enablePhysicalGifts !== false,
    enforceWeakerLegMaintenance: rawSettingsSafe.enforceWeakerLegMaintenance !== false,
    weakerLegMinPercent: Math.round(boundedNum(rawSettingsSafe.weakerLegMinPercent, 0, 90, 60)),
    mlmConfig,
  };

  const incomingTiers = Array.isArray(input.rankTiers) && input.rankTiers.length > 0
    ? input.rankTiers.slice(0, 30)
    : DEFAULT_RANK_TIERS;

  const rankTiers: RankRewardTier[] = incomingTiers.map((tier, idx) => {
    const reqVol = boundedNum(tier.requiredTeamVolumeUSD, 0, 1_000_000_000, 1000);
    const salary = boundedNum(tier.monthlySalaryUSD ?? tier.cashRewardUSD, 0, 10_000_000, 0);
    const rawColor = clampStr(tier.badgeColor || '#3ddbd0', 16);
    const badgeColor = /^#[0-9a-fA-F]{3,8}$/.test(rawColor) ? rawColor : '#3ddbd0';

    return {
      id: clampStr(tier.id || `rank-${idx + 1}`, 40) || `rank-${idx + 1}`,
      rankNumber: idx + 1,
      rankTitle: clampStr(tier.rankTitle || `Rank ${idx + 1}`, 60) || `Rank ${idx + 1}`,
      badgeIcon: clampStr(tier.badgeIcon || '⭐', 8) || '⭐',
      badgeColor,
      requiredDirects: Math.round(boundedNum(tier.requiredDirects, 0, 100_000, 1)),
      requiredTeamVolumeUSD: reqVol,
      monthlySalaryUSD: salary,
      cashRewardUSD: salary,
      giftTitle: adminSettings.enablePhysicalGifts ? clampStr(tier.giftTitle || '', 100) : '',
      giftIcon: adminSettings.enablePhysicalGifts ? clampStr(tier.giftIcon || '', 8) : '',
      globalPoolSharePercent: Number(boundedNum(tier.globalPoolSharePercent, 0, 100, 0).toFixed(2)),
      status: 'locked',
      progressPercent: 0,
      maintenanceVolumeUSD: Math.round(reqVol * (salaryMaintenancePercent / 100)),
    };
  });

  const incomingFastTrack = Array.isArray(input.fastTrackMilestones)
    ? input.fastTrackMilestones.slice(0, 20)
    : DEFAULT_REWARD_CONFIG.fastTrackMilestones;

  const fastTrackMilestones: FastTrackMilestone[] = incomingFastTrack.map((m, idx) => ({
    id: clampStr(m.id || `ft-${idx + 1}`, 40) || `ft-${idx + 1}`,
    windowDays: Math.round(boundedNum(m.windowDays, 1, 365, 7)),
    requiredDirects: Math.round(boundedNum(m.requiredDirects, 0, 100_000, 1)),
    requiredVolumeUSD: boundedNum(m.requiredVolumeUSD, 0, 1_000_000_000, 1000),
    rewardTokensUBTC: boundedNum(m.rewardTokensUBTC, 0, 1_000_000, 50),
    label: clampStr(m.label || `Sprint ${idx + 1}`, 50) || `Sprint ${idx + 1}`,
  }));

  const rawClub = input.celebrityClub || DEFAULT_CELEBRITY_CLUB;
  const maxSlots = Math.round(boundedNum(rawClub.maxSlots, 1, 5000, 50));
  const celebrityClub: CelebrityClubConfig = {
    enabled: rawClub.enabled !== false,
    maxSlots,
    filledSlots: Math.round(boundedNum(rawClub.filledSlots, 0, maxSlots, 0)),
    minHoldingUBTC: boundedNum(rawClub.minHoldingUBTC, 0, 1_000_000, 500),
    minBusinessUSD: boundedNum(rawClub.minBusinessUSD, 0, 100_000_000, 25_000),
    turnoverPoolPercent: Number(boundedNum(rawClub.turnoverPoolPercent, 0, 50, 5).toFixed(2)),
  };

  return {
    rankTiers,
    legRatio,
    adminSettings,
    fastTrackMilestones,
    celebrityClub,
  };
}

export async function getRewardConfigFromSql(): Promise<RewardGlobalConfig> {
  try {
    const rows = await db
      .select()
      .from(rewardConfig)
      .where(eq(rewardConfig.id, 'rewards'))
      .limit(1);

    if (rows.length === 0) {
      await db
        .insert(rewardConfig)
        .values({
          id: 'rewards',
          rankTiersJson: DEFAULT_REWARD_CONFIG.rankTiers,
          legRatioJson: DEFAULT_REWARD_CONFIG.legRatio,
          adminSettingsJson: DEFAULT_REWARD_CONFIG.adminSettings,
          fastTrackJson: DEFAULT_REWARD_CONFIG.fastTrackMilestones,
          celebrityClubJson: DEFAULT_REWARD_CONFIG.celebrityClub,
          updatedBy: 'system',
        })
        .onConflictDoNothing({ target: rewardConfig.id });

      return DEFAULT_REWARD_CONFIG;
    }

    const row = rows[0];
    const hydratedSettings: RewardAdminSettings = {
      ...(row.adminSettingsJson || DEFAULT_ADMIN_SETTINGS),
      mlmConfig: row.adminSettingsJson?.mlmConfig || DEFAULT_MLM_CONFIG,
    };
    return {
      rankTiers: Array.isArray(row.rankTiersJson) && row.rankTiersJson.length > 0 ? row.rankTiersJson : DEFAULT_RANK_TIERS,
      legRatio: row.legRatioJson || DEFAULT_LEG_RATIO,
      adminSettings: hydratedSettings,
      fastTrackMilestones: Array.isArray(row.fastTrackJson) ? row.fastTrackJson : DEFAULT_REWARD_CONFIG.fastTrackMilestones,
      celebrityClub: row.celebrityClubJson || DEFAULT_CELEBRITY_CLUB,
      updatedBy: row.updatedBy || undefined,
      updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : undefined,
    };
  } catch (error) {
    console.error('Database query failed in getRewardConfigFromSql:', error);
    throw new Error('Failed to load reward configuration from PostgreSQL.', { cause: error });
  }
}

export async function saveRewardConfigInSql(
  adminEmail: string,
  incoming: Partial<RewardGlobalConfig>
): Promise<RewardGlobalConfig> {
  const clean = sanitizeRewardConfig(incoming);
  const updatedBy = clampStr(adminEmail, 160);
  const now = new Date();

  try {
    const saved = await db
      .insert(rewardConfig)
      .values({
        id: 'rewards',
        rankTiersJson: clean.rankTiers,
        legRatioJson: clean.legRatio,
        adminSettingsJson: clean.adminSettings,
        fastTrackJson: clean.fastTrackMilestones,
        celebrityClubJson: clean.celebrityClub,
        updatedBy,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: rewardConfig.id,
        set: {
          rankTiersJson: clean.rankTiers,
          legRatioJson: clean.legRatio,
          adminSettingsJson: clean.adminSettings,
          fastTrackJson: clean.fastTrackMilestones,
          celebrityClubJson: clean.celebrityClub,
          updatedBy,
          updatedAt: now,
        },
      })
      .returning();

    const row = saved[0];
    return {
      rankTiers: row.rankTiersJson,
      legRatio: row.legRatioJson,
      adminSettings: row.adminSettingsJson,
      fastTrackMilestones: row.fastTrackJson,
      celebrityClub: row.celebrityClubJson,
      updatedBy: row.updatedBy || undefined,
      updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : undefined,
    };
  } catch (error) {
    console.error('Database query failed in saveRewardConfigInSql:', error);
    throw new Error('Failed to save reward rules in PostgreSQL.', { cause: error });
  }
}

export async function resetRewardConfigInSql(adminEmail: string): Promise<RewardGlobalConfig> {
  return saveRewardConfigInSql(adminEmail, DEFAULT_REWARD_CONFIG);
}

export async function getUserRewardsStatusFromSql(
  uid: string,
  walletAddressHint = ''
): Promise<UserRewardsStatus> {
  try {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const hintWallet =
      /^0x[a-fA-F0-9]{40}$/.test(walletAddressHint) &&
      walletAddressHint.toLowerCase() !== '0x0000000000000000000000000000000000000000'
        ? walletAddressHint.trim()
        : '';

    let effectiveWallet = hintWallet;
    if (!effectiveWallet) {
      const userRows = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
      const storedWallet = userRows[0]?.walletAddress || '';
      if (
        /^0x[a-fA-F0-9]{40}$/.test(storedWallet) &&
        storedWallet.toLowerCase() !== '0x0000000000000000000000000000000000000000'
      ) {
        effectiveWallet = storedWallet.trim();
      }
    }

    if (!effectiveWallet) {
      return {
        directsCount: 0,
        teamVolumeUSD: 0,
        monthlyVolumeUSD: 0,
        legAVolumeUSD: 0,
        legBVolumeUSD: 0,
        otherLegsVolumeUSD: 0,
        tokensHeld: 0,
        totalPresaleTurnoverUSD: 0,
        claimLogs: [],
      };
    }

    const lowerWallet = effectiveWallet.toLowerCase();

    const refOwnerFilter = and(
      sql`lower(${mlmReferrals.referrerWallet}) = ${lowerWallet}`,
      sql`lower(${mlmReferrals.buyerWallet}) != ${lowerWallet}`
    );

    const planOwnerFilter = sql`lower(${sellPlans.walletAddress}) = ${lowerWallet}`;

    const [planRows, allRefs, monthlyRefs, claimRows, turnoverRows] = await Promise.all([
      db.select().from(sellPlans).where(planOwnerFilter),
      db.select().from(mlmReferrals).where(refOwnerFilter),
      db
        .select()
        .from(mlmReferrals)
        .where(and(refOwnerFilter, gte(mlmReferrals.createdAt, thirtyDaysAgo))),
      db
        .select()
        .from(rewardClaims)
        .where(sql`lower(${rewardClaims.walletAddress}) = ${lowerWallet}`)
        .orderBy(desc(rewardClaims.createdAt)),
      db
        .select({
          totalTurnover: sql<number>`coalesce(sum(${sellPlans.tokensHeld} * ${sellPlans.buyPrice}), 0)`,
        })
        .from(sellPlans),
    ]);

    const invitedRows = await db
      .select({ walletAddress: users.walletAddress })
      .from(users)
      .where(
        and(
          sql`lower(${users.referredByWallet}) = ${lowerWallet}`,
          sql`lower(${users.walletAddress}) != ${lowerWallet}`
        )
      );

    const uniqueDirectWallets = new Set<string>();
    for (const u of invitedRows) {
      const w = String(u.walletAddress || '').trim().toLowerCase();
      if (/^0x[a-f0-9]{40}$/.test(w) && w !== '0x0000000000000000000000000000000000000000') {
        uniqueDirectWallets.add(w);
      }
    }
    for (const r of allRefs) {
      if (Number(r.level) !== 1) continue;
      const w = String(r.buyerWallet || '').trim().toLowerCase();
      if (/^0x[a-f0-9]{40}$/.test(w) && w !== '0x0000000000000000000000000000000000000000') {
        uniqueDirectWallets.add(w);
      }
    }
    const directsCount = uniqueDirectWallets.size;
    const teamVolumeUSD = Number(
      allRefs.reduce((sum, r) => sum + (Number(r.totalInvestedUSD) || 0), 0).toFixed(2)
    );

    const monthlyByLeg = new Map<string, number>();
    let monthlyVolumeUSD = 0;
    for (const r of monthlyRefs) {
      const vol = Number(r.totalInvestedUSD) || 0;
      monthlyVolumeUSD += vol;
      const key = String(r.buyerWallet || r.refId).toLowerCase();
      monthlyByLeg.set(key, (monthlyByLeg.get(key) || 0) + vol);
    }

    const sortedLegs = Array.from(monthlyByLeg.values()).sort((a, b) => b - a);
    const legAVolumeUSD = Number((sortedLegs[0] || 0).toFixed(2));
    const legBVolumeUSD = Number((sortedLegs[1] || 0).toFixed(2));
    const otherLegsVolumeUSD = Number(
      sortedLegs.slice(2).reduce((sum, v) => sum + v, 0).toFixed(2)
    );

    const claimLogs: RankClaimHistory[] = claimRows.map((c) => {
      const created = c.createdAt instanceof Date ? c.createdAt : new Date(c.createdAt);
      return {
        id: c.claimId,
        txHash: c.txHash,
        rankTitle: c.rankTitle,
        rewardValueUSD: Number(c.rewardValueUSD) || 0,
        tokensUBTC: Number(c.tokensUBTC) || 0,
        rewardDescription: c.rewardDescription,
        date: created.toISOString().replace('T', ' ').substring(0, 16),
        status: 'completed',
        type: (c.claimType as RankClaimHistory['type']) || 'monthly_salary',
        cycleMonth: Number(c.cycleMonth) || undefined,
        referenceKey: c.referenceKey || undefined,
      };
    });

    const maxHeldUBTC = planRows.reduce((best, p) => Math.max(best, Number(p.tokensHeld) || 0), 0);

    return {
      directsCount,
      teamVolumeUSD,
      monthlyVolumeUSD: Number(monthlyVolumeUSD.toFixed(2)),
      legAVolumeUSD,
      legBVolumeUSD,
      otherLegsVolumeUSD,
      tokensHeld: maxHeldUBTC,
      totalPresaleTurnoverUSD: Number(Number(turnoverRows[0]?.totalTurnover || 0).toFixed(2)),
      claimLogs,
    };
  } catch (error) {
    console.error('Database query failed in getUserRewardsStatusFromSql:', error);
    throw new Error('Failed to load user rewards metrics from PostgreSQL.', { cause: error });
  }
}

export async function validateRewardEligibilityInSql(
  uid: string,
  payload: {
    claimType: 'first_salary' | 'monthly_salary' | 'royalty' | 'fast_track';
    targetId: string;
    cycleMonth?: number;
    walletAddress?: string;
  }
) {
  const config = await getRewardConfigFromSql();
  const status = await getUserRewardsStatusFromSql(uid, payload.walletAddress || '');

  let referenceKey = '';
  let rankTitle = '';
  let rewardValueUSD = 0;
  let tokensUBTC = 0;
  let rewardDescription = '';
  let cycleMonth = Math.max(0, Math.floor(Number(payload.cycleMonth) || 0));

  if (payload.claimType === 'fast_track') {
    const milestone = config.fastTrackMilestones.find((m) => m.id === payload.targetId);
    if (!milestone) {
      throw new Error('Fast-Track sprint milestone not found.');
    }
    if (status.directsCount < milestone.requiredDirects || status.teamVolumeUSD < milestone.requiredVolumeUSD) {
      throw new Error(
        `Fast-Track sprint requires ${milestone.requiredDirects} Directs and $${milestone.requiredVolumeUSD.toLocaleString()} Team Volume.`
      );
    }
    referenceKey = `ft:${milestone.id}`;
    rankTitle = `Fast-Track Bonus (${milestone.label})`;
    tokensUBTC = milestone.rewardTokensUBTC;
    rewardValueUSD = Number((milestone.rewardTokensUBTC * 0.5).toFixed(2));
    rewardDescription = `+${milestone.rewardTokensUBTC.toLocaleString()} uBTC Locked Bonus Credited (Unlocks at Listing)`;
  } else if (payload.claimType === 'first_salary' || payload.claimType === 'monthly_salary') {
    const tier = config.rankTiers.find((t) => t.id === payload.targetId);
    if (!tier) {
      throw new Error('Rank tier not found.');
    }
    if (
      status.directsCount < tier.requiredDirects ||
      status.teamVolumeUSD < tier.requiredTeamVolumeUSD ||
      status.tokensHeld < config.adminSettings.minHoldingUBTCForRank
    ) {
      throw new Error(
        `Rank ${tier.rankTitle} requires ${tier.requiredDirects} Directs, $${tier.requiredTeamVolumeUSD.toLocaleString()} Volume, and ${config.adminSettings.minHoldingUBTCForRank} uBTC holding.`
      );
    }

    const salary = tier.monthlySalaryUSD || tier.cashRewardUSD;
    if (salary <= 0) {
      throw new Error('This rank has zero monthly salary configured.');
    }

    if (payload.claimType === 'first_salary') {
      if (!config.adminSettings.instantFirstSalaryOnAchieve) {
        throw new Error('Instant 1st salary on unlock is currently disabled by Admin.');
      }
      cycleMonth = 1;
      referenceKey = `rank:${tier.id}:month:1`;
      rankTitle = `${tier.rankTitle} (Month 1 Salary)`;
      rewardValueUSD = salary;
      const giftPart =
        config.adminSettings.enablePhysicalGifts && tier.giftTitle ? ` + ${tier.giftTitle}` : '';
      rewardDescription = `Month 1 Instant Leadership Salary${giftPart}`;
    } else {
      cycleMonth = Math.max(2, cycleMonth || 2);
      const maxMonths = config.adminSettings.salaryDurationMonths;
      if (maxMonths > 0 && cycleMonth > maxMonths) {
        throw new Error(`Maximum ${maxMonths}-month salary duration reached for ${tier.rankTitle}.`);
      }

      const maintPct = config.adminSettings.salaryMaintenancePercent || 20;
      const maintTarget = Math.round(tier.requiredTeamVolumeUSD * (maintPct / 100));
      const enforceWeaker = config.adminSettings.enforceWeakerLegMaintenance !== false;
      const weakerMinPct = config.adminSettings.weakerLegMinPercent ?? 60;
      const powerMaxPct = Math.max(10, 100 - weakerMinPct);
      const powerCapUSD = Math.round(maintTarget * (powerMaxPct / 100));
      const weakerMinUSD = maintTarget - powerCapUSD;
      const weakerTotal = status.legBVolumeUSD + status.otherLegsVolumeUSD;
      const qualifiedMonthly =
        (enforceWeaker ? Math.min(status.legAVolumeUSD, powerCapUSD) : status.legAVolumeUSD) + weakerTotal;

      if (qualifiedMonthly < maintTarget || (enforceWeaker && weakerTotal < weakerMinUSD)) {
        throw new Error(
          `${maintPct}% Monthly Maintenance ($${maintTarget.toLocaleString()}) or ${weakerMinPct}% Weaker Leg target not yet met.`
        );
      }

      referenceKey = `rank:${tier.id}:month:${cycleMonth}`;
      rankTitle = `${tier.rankTitle} (Month ${cycleMonth} Salary)`;
      rewardValueUSD = salary;
      rewardDescription = `Month ${cycleMonth} Leadership Salary (${maintPct}% Team Business Maintained: $${qualifiedMonthly.toLocaleString()} / $${maintTarget.toLocaleString()})`;
    }
  } else if (payload.claimType === 'royalty') {
    const qualifiedTiers = config.rankTiers.filter(
      (t) =>
        status.directsCount >= t.requiredDirects &&
        status.teamVolumeUSD >= t.requiredTeamVolumeUSD &&
        status.tokensHeld >= config.adminSettings.minHoldingUBTCForRank &&
        t.globalPoolSharePercent > 0
    );
    const topTier = qualifiedTiers[qualifiedTiers.length - 1];
    if (!topTier) {
      throw new Error('Unlock a rank with Global Royalty Pool % share to claim royalty.');
    }
    const poolRatio = (config.adminSettings.globalPresaleRoyaltyPoolPercent || 0) / 100;
    const shareRatio = topTier.globalPoolSharePercent / 100;
    const accruedUSD = Number((status.totalPresaleTurnoverUSD * poolRatio * shareRatio).toFixed(2));
    const alreadyRoyaltyUSD = status.claimLogs
      .filter((c) => c.type === 'royalty')
      .reduce((s, c) => s + c.rewardValueUSD, 0);
    const netClaimable = Number(Math.max(0, accruedUSD - alreadyRoyaltyUSD).toFixed(2));
    if (netClaimable < 10) {
      throw new Error('Minimum $10.00 USDT required to claim Global Royalty Pool on-chain.');
    }
    const periodKey = new Date().toISOString().slice(0, 7);
    referenceKey = `royalty:${topTier.id}:${periodKey}`;
    rankTitle = 'Global Royalty Pool';
    rewardValueUSD = netClaimable;
    rewardDescription = `$${netClaimable.toLocaleString()} USDT (${topTier.rankTitle} ${topTier.globalPoolSharePercent}% Pool Share)`;
  } else {
    throw new Error('Invalid claim type.');
  }

  const dup = await db
    .select()
    .from(rewardClaims)
    .where(and(eq(rewardClaims.ownerId, uid), eq(rewardClaims.referenceKey, referenceKey)))
    .limit(1);

  if (dup.length > 0) {
    throw new Error('This reward cycle or milestone has already been claimed.');
  }

  return {
    referenceKey,
    rankTitle,
    rewardValueUSD,
    tokensUBTC,
    rewardDescription,
    cycleMonth,
  };
}

export async function claimRewardInSql(
  userInput: UpsertUserInput,
  payload: {
    claimType: 'first_salary' | 'monthly_salary' | 'royalty' | 'fast_track';
    targetId: string;
    cycleMonth?: number;
    txHash?: string;
  }
): Promise<RankClaimHistory> {
  await getOrCreateUser(userInput);
  const {
    referenceKey,
    rankTitle,
    rewardValueUSD,
    tokensUBTC,
    rewardDescription,
    cycleMonth,
  } = await validateRewardEligibilityInSql(userInput.uid, payload);

  return await db.transaction(async (tx) => {
    const dup = await tx
      .select()
      .from(rewardClaims)
      .where(and(eq(rewardClaims.ownerId, userInput.uid), eq(rewardClaims.referenceKey, referenceKey)))
      .limit(1);

    if (dup.length > 0) {
      throw new Error('This reward cycle or milestone has already been claimed.');
    }

    const claimId = `rclm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const txHash =
      payload.txHash && /^0x[a-fA-F0-9]{64}$/.test(payload.txHash.trim())
        ? payload.txHash.trim()
        : `0x${Date.now().toString(16)}${Math.random().toString(16).slice(2, 10)}`;

    const inserted = await tx
      .insert(rewardClaims)
      .values({
        claimId,
        ownerId: userInput.uid,
        walletAddress: clampStr(userInput.walletAddress, 64),
        claimType: payload.claimType,
        referenceKey,
        rankTitle,
        rewardValueUSD,
        tokensUBTC,
        cycleMonth,
        rewardDescription,
        txHash,
        status: 'completed',
      })
      .returning();

    if (payload.claimType === 'fast_track' && tokensUBTC > 0) {
      await tx
        .update(sellPlans)
        .set({
          bonusTokensLocked: sql`${sellPlans.bonusTokensLocked} + ${tokensUBTC}`,
          updatedAt: new Date(),
        })
        .where(eq(sellPlans.ownerId, userInput.uid));
    }

    await tx.insert(transactions).values({
      txId: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ownerId: userInput.uid,
      walletAddress: clampStr(userInput.walletAddress, 64) || '0x0000',
      txHash,
      type: 'withdraw',
      currency: tokensUBTC > 0 ? 'uBTC' : 'USDT',
      amountUSD: rewardValueUSD,
      tokensUBTC,
      phaseId: 0,
      phaseName: rankTitle.slice(0, 40),
      note: rewardDescription.slice(0, 200),
    });

    const row = inserted[0];
    const created = row.createdAt instanceof Date ? row.createdAt : new Date(row.createdAt);
    return {
      id: row.claimId,
      txHash: row.txHash,
      rankTitle: row.rankTitle,
      rewardValueUSD: Number(row.rewardValueUSD),
      tokensUBTC: Number(row.tokensUBTC),
      rewardDescription: row.rewardDescription,
      date: created.toISOString().replace('T', ' ').substring(0, 16),
      status: 'completed',
      type: payload.claimType,
      cycleMonth: row.cycleMonth || undefined,
      referenceKey: row.referenceKey,
    };
  });
}
