import React, { useState, useMemo } from 'react';
import { DEFAULT_MLM_CONFIG } from '../data/rewardDefaults';
import {
  MLMLevelInfo,
  MLMDownlineMember,
  MLMClaimRecord,
  MlmControlConfig,
  SellPlan,
} from '../types/presale';

interface ScreenMLMProps {
  walletConnected: boolean;
  walletAddress: string;
  onToggleWallet: () => void;
  onOpenBuy: () => void;
  liveMembers?: MLMDownlineMember[];
  liveBonusClaimableUSD?: number;
  onClearLiveBonus?: () => void;
  referredByWallet?: string;
  mlmConfig?: MlmControlConfig;
  sellPlan?: SellPlan;
}

export const ScreenMLM: React.FC<ScreenMLMProps> = ({
  walletConnected,
  walletAddress,
  onToggleWallet,
  onOpenBuy,
  liveMembers = [],
  liveBonusClaimableUSD = 0,
  onClearLiveBonus,
  referredByWallet = '',
  mlmConfig,
  sellPlan,
}) => {
  const activeMlmRules = mlmConfig || DEFAULT_MLM_CONFIG;
  // Referral code & dynamic link
  const activeWallet = walletConnected
    ? walletAddress
    : '0x7a3F9c1e5B2d48a6C0e91d7B3f4A8c2E9f2c0A1b';
  const userRefCode = walletConnected
    ? `UBTC-${walletAddress.slice(2, 6).toUpperCase()}`
    : 'UBTC-777';
  const originUrl = typeof window !== 'undefined' ? window.location.origin : 'https://ubtc-presale.io';
  const referralLink = `${originUrl}/?ref=${activeWallet}`;

  // Copy feedback state
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  // Active view tab: 'levels' | 'members' | 'calculator'
  const [activeTab, setActiveTab] = useState<'levels' | 'members' | 'calculator'>('levels');
  const [selectedLevelFilter, setSelectedLevelFilter] = useState<number | 'all' | 'l4_10' | 'l11_20'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Claim state (base seed claimable + live earned commission from BuyModal)
  const [baseClaimableBalance, setBaseClaimableBalance] = useState<number>(1240.5);
  const claimableBalance = Number((baseClaimableBalance + liveBonusClaimableUSD).toFixed(2));
  const [isClaiming, setIsClaiming] = useState(false);
  const [claimSuccessMsg, setClaimSuccessMsg] = useState<string | null>(null);

  // Calculator state
  const [calcDirects, setCalcDirects] = useState<number>(5);
  const [calcAvgInvestment, setCalcAvgInvestment] = useState<number>(500);
  const [calcDuplication, setCalcDuplication] = useState<number>(3); // each member refers 3

  // Level income configuration & stats (20 Levels Hybrid Pro 17.5% Plan)
  // L1: 8%, L2: 3%, L3: 1.5%, L4-5: 1.0%, L6-10: 0.4%, L11-20: 0.1%
  const baseLevelStats: MLMLevelInfo[] = [
    {
      level: 1,
      ratePercent: 8.0,
      name: 'Level 1 (Direct)',
      memberCount: 28,
      activeCount: 24,
      totalVolumeUSD: 28000,
      totalTokensBought: 56000,
      earnedIncomeUSD: 2240.0,
      earnedTokensUBTC: 4480,
    },
    {
      level: 2,
      ratePercent: 3.0,
      name: 'Level 2 (Tier 2)',
      memberCount: 54,
      activeCount: 48,
      totalVolumeUSD: 36000,
      totalTokensBought: 72000,
      earnedIncomeUSD: 1080.0,
      earnedTokensUBTC: 2160,
    },
    {
      level: 3,
      ratePercent: 1.5,
      name: 'Level 3 (Tier 3)',
      memberCount: 72,
      activeCount: 62,
      totalVolumeUSD: 42000,
      totalTokensBought: 84000,
      earnedIncomeUSD: 630.0,
      earnedTokensUBTC: 1260,
    },
    {
      level: 4,
      ratePercent: 1.0,
      name: 'Level 4 (Tier 4)',
      memberCount: 45,
      activeCount: 38,
      totalVolumeUSD: 26000,
      totalTokensBought: 52000,
      earnedIncomeUSD: 260.0,
      earnedTokensUBTC: 520,
    },
    {
      level: 5,
      ratePercent: 1.0,
      name: 'Level 5 (Tier 5)',
      memberCount: 38,
      activeCount: 32,
      totalVolumeUSD: 22000,
      totalTokensBought: 44000,
      earnedIncomeUSD: 220.0,
      earnedTokensUBTC: 440,
    },
    {
      level: 6,
      ratePercent: 0.4,
      name: 'Level 6 (Tier 6)',
      memberCount: 32,
      activeCount: 27,
      totalVolumeUSD: 18000,
      totalTokensBought: 36000,
      earnedIncomeUSD: 72.0,
      earnedTokensUBTC: 144,
    },
    {
      level: 7,
      ratePercent: 0.4,
      name: 'Level 7 (Tier 7)',
      memberCount: 28,
      activeCount: 22,
      totalVolumeUSD: 15000,
      totalTokensBought: 30000,
      earnedIncomeUSD: 60.0,
      earnedTokensUBTC: 120,
    },
    {
      level: 8,
      ratePercent: 0.4,
      name: 'Level 8 (Tier 8)',
      memberCount: 24,
      activeCount: 19,
      totalVolumeUSD: 12000,
      totalTokensBought: 24000,
      earnedIncomeUSD: 48.0,
      earnedTokensUBTC: 96,
    },
    {
      level: 9,
      ratePercent: 0.4,
      name: 'Level 9 (Tier 9)',
      memberCount: 20,
      activeCount: 16,
      totalVolumeUSD: 10000,
      totalTokensBought: 20000,
      earnedIncomeUSD: 40.0,
      earnedTokensUBTC: 80,
    },
    {
      level: 10,
      ratePercent: 0.4,
      name: 'Level 10 (Tier 10)',
      memberCount: 18,
      activeCount: 14,
      totalVolumeUSD: 8500,
      totalTokensBought: 17000,
      earnedIncomeUSD: 34.0,
      earnedTokensUBTC: 68,
    },
    {
      level: 11,
      ratePercent: 0.1,
      name: 'Level 11 (Tier 11)',
      memberCount: 16,
      activeCount: 12,
      totalVolumeUSD: 7000,
      totalTokensBought: 14000,
      earnedIncomeUSD: 7.0,
      earnedTokensUBTC: 14,
    },
    {
      level: 12,
      ratePercent: 0.1,
      name: 'Level 12 (Tier 12)',
      memberCount: 14,
      activeCount: 10,
      totalVolumeUSD: 6000,
      totalTokensBought: 12000,
      earnedIncomeUSD: 6.0,
      earnedTokensUBTC: 12,
    },
    {
      level: 13,
      ratePercent: 0.1,
      name: 'Level 13 (Tier 13)',
      memberCount: 12,
      activeCount: 9,
      totalVolumeUSD: 5000,
      totalTokensBought: 10000,
      earnedIncomeUSD: 5.0,
      earnedTokensUBTC: 10,
    },
    {
      level: 14,
      ratePercent: 0.1,
      name: 'Level 14 (Tier 14)',
      memberCount: 10,
      activeCount: 8,
      totalVolumeUSD: 4200,
      totalTokensBought: 8400,
      earnedIncomeUSD: 4.2,
      earnedTokensUBTC: 8.4,
    },
    {
      level: 15,
      ratePercent: 0.1,
      name: 'Level 15 (Tier 15)',
      memberCount: 8,
      activeCount: 6,
      totalVolumeUSD: 3500,
      totalTokensBought: 7000,
      earnedIncomeUSD: 3.5,
      earnedTokensUBTC: 7,
    },
    {
      level: 16,
      ratePercent: 0.1,
      name: 'Level 16 (Tier 16)',
      memberCount: 7,
      activeCount: 5,
      totalVolumeUSD: 3000,
      totalTokensBought: 6000,
      earnedIncomeUSD: 3.0,
      earnedTokensUBTC: 6,
    },
    {
      level: 17,
      ratePercent: 0.1,
      name: 'Level 17 (Tier 17)',
      memberCount: 6,
      activeCount: 4,
      totalVolumeUSD: 2500,
      totalTokensBought: 5000,
      earnedIncomeUSD: 2.5,
      earnedTokensUBTC: 5,
    },
    {
      level: 18,
      ratePercent: 0.1,
      name: 'Level 18 (Tier 18)',
      memberCount: 5,
      activeCount: 3,
      totalVolumeUSD: 2000,
      totalTokensBought: 4000,
      earnedIncomeUSD: 2.0,
      earnedTokensUBTC: 4,
    },
    {
      level: 19,
      ratePercent: 0.1,
      name: 'Level 19 (Tier 19)',
      memberCount: 4,
      activeCount: 3,
      totalVolumeUSD: 1500,
      totalTokensBought: 3000,
      earnedIncomeUSD: 1.5,
      earnedTokensUBTC: 3,
    },
    {
      level: 20,
      ratePercent: 0.1,
      name: 'Level 20 (Tier 20)',
      memberCount: 3,
      activeCount: 2,
      totalVolumeUSD: 1200,
      totalTokensBought: 2400,
      earnedIncomeUSD: 1.2,
      earnedTokensUBTC: 2.4,
    },
  ];

  // Aggregate live Level 1 purchases from BuyModal
  const liveL1Count = liveMembers.length;
  const liveL1VolumeUSD = liveMembers.reduce((sum, m) => sum + m.totalInvestedUSD, 0);
  const liveL1Tokens = liveMembers.reduce((sum, m) => sum + m.tokensBought, 0);
  const liveL1IncomeUSD = liveMembers.reduce((sum, m) => sum + m.commissionEarnedUSD, 0);

  const levelStats: MLMLevelInfo[] = baseLevelStats.map((lvl) => {
    const rule = activeMlmRules.levelRules?.find((r) => r.level === lvl.level);
    const liveRate = rule ? rule.ratePercent : lvl.ratePercent;
    const isL1Live = lvl.level === 1 && liveL1Count > 0;
    const totalVol = isL1Live ? Number((lvl.totalVolumeUSD + liveL1VolumeUSD).toFixed(2)) : lvl.totalVolumeUSD;
    const earnedUSD = isL1Live ? Number((lvl.earnedIncomeUSD + liveL1IncomeUSD).toFixed(2)) : lvl.earnedIncomeUSD;
    return {
      ...lvl,
      ratePercent: liveRate,
      memberCount: isL1Live ? lvl.memberCount + liveL1Count : lvl.memberCount,
      activeCount: isL1Live ? lvl.activeCount + liveL1Count : lvl.activeCount,
      totalVolumeUSD: totalVol,
      totalTokensBought: isL1Live ? lvl.totalTokensBought + liveL1Tokens : lvl.totalTokensBought,
      earnedIncomeUSD: earnedUSD,
      earnedTokensUBTC: isL1Live ? Number((lvl.earnedTokensUBTC + liveL1IncomeUSD / 0.5).toFixed(2)) : lvl.earnedTokensUBTC,
    };
  });

  // Aggregate totals & Admin-Controlled Eligibility Check
  const totalTeamMembers = levelStats.reduce((sum, l) => sum + l.memberCount, 0);
  const totalActiveMembers = levelStats.reduce((sum, l) => sum + l.activeCount, 0);
  const totalTeamVolumeUSD = levelStats.reduce((sum, l) => sum + l.totalVolumeUSD, 0);
  const totalEarnedIncomeUSD = levelStats.reduce((sum, l) => sum + l.earnedIncomeUSD, 0);

  const userSelfInvestUSD = Number(((sellPlan?.tokensHeld || 0) * (sellPlan?.buyPrice || 0.5)).toFixed(2));
  const userHeldUBTC = sellPlan?.tokensHeld || 0;
  const userActiveDirects = levelStats[0]?.activeCount || 0;

  const isGlobalSelfInvestMet = userSelfInvestUSD >= (activeMlmRules.minSelfInvestForMLMUSD || 0);
  const isGlobalHoldingMet = userHeldUBTC >= (activeMlmRules.minSelfHoldingUBTCForMLM || 0);
  const isPlanLockMet = !activeMlmRules.requirePlanLockedForMLM || Boolean(sellPlan?.planLocked);
  const isUserEligibleForMlm =
    activeMlmRules.mlmEnabled && isGlobalSelfInvestMet && isGlobalHoldingMet && isPlanLockMet;

  const getLevelAccess = (levelNum: number) => {
    const rule = activeMlmRules.levelRules?.find((r) => r.level === levelNum);
    const withinCap = levelNum <= (activeMlmRules.maxActiveLevels || 20);
    const enabled = activeMlmRules.mlmEnabled && withinCap && (rule ? rule.enabled : true);
    const neededDirects =
      activeMlmRules.directUnlockRuleMode === 'progressive_directs'
        ? levelNum === 1
          ? rule?.requiredDirects ?? 0
          : Math.ceil(levelNum / Math.max(1, activeMlmRules.levelsPerDirect || 1))
        : rule?.requiredDirects ?? 0;
    const minInvestOverride = rule?.minSelfInvestUSD || 0;
    const investRequired = Math.max(activeMlmRules.minSelfInvestForMLMUSD || 0, minInvestOverride);
    const unlocked =
      enabled &&
      isUserEligibleForMlm &&
      userSelfInvestUSD >= investRequired &&
      userActiveDirects >= neededDirects;
    return { enabled, withinCap, neededDirects, investRequired, unlocked };
  };

  const unlockedLevelsCount = levelStats.filter((l) => getLevelAccess(l.level).unlocked).length;
  const totalLivePoolPercent = Number(
    levelStats
      .filter((l) => {
        const rule = activeMlmRules.levelRules?.find((r) => r.level === l.level);
        return l.level <= (activeMlmRules.maxActiveLevels || 20) && (rule ? rule.enabled : true);
      })
      .reduce((acc, l) => acc + l.ratePercent, 0)
      .toFixed(2)
  );

  // Mock downline members list across tiers (L1 to L20)
  const seedDownlineMembers: MLMDownlineMember[] = [
    {
      id: 'mem-1',
      wallet: '0x9c3f…1a22',
      level: 1,
      joinDate: '2026-11-09 18:24',
      totalInvestedUSD: 2500,
      tokensBought: 5000,
      commissionEarnedUSD: 200.0, // 8% of 2500
      status: 'active',
      referredBy: 'You',
      avatarSeed: 'A',
    },
    {
      id: 'mem-2',
      wallet: '0x3d9a…4b12',
      level: 1,
      joinDate: '2026-11-09 14:10',
      totalInvestedUSD: 4000,
      tokensBought: 8000,
      commissionEarnedUSD: 320.0, // 8% of 4000
      status: 'active',
      referredBy: 'You',
      avatarSeed: 'B',
    },
    {
      id: 'mem-3',
      wallet: '0x12ea…7c45',
      level: 1,
      joinDate: '2026-11-08 22:05',
      totalInvestedUSD: 1200,
      tokensBought: 2400,
      commissionEarnedUSD: 96.0, // 8% of 1200
      status: 'active',
      referredBy: 'You',
      avatarSeed: 'C',
    },
    {
      id: 'mem-4',
      wallet: '0x88c2…11ee',
      level: 2,
      joinDate: '2026-11-09 09:30',
      totalInvestedUSD: 3000,
      tokensBought: 6000,
      commissionEarnedUSD: 90.0, // 3% of 3000
      status: 'active',
      referredBy: '0x9c3f…1a22',
      avatarSeed: 'D',
    },
    {
      id: 'mem-5',
      wallet: '0x41e0…88bb',
      level: 2,
      joinDate: '2026-11-08 17:15',
      totalInvestedUSD: 1800,
      tokensBought: 3600,
      commissionEarnedUSD: 54.0, // 3% of 1800
      status: 'active',
      referredBy: '0x3d9a…4b12',
      avatarSeed: 'E',
    },
    {
      id: 'mem-6',
      wallet: '0x72c8…3fa1',
      level: 2,
      joinDate: '2026-11-07 19:40',
      totalInvestedUSD: 5000,
      tokensBought: 10000,
      commissionEarnedUSD: 150.0, // 3% of 5000
      status: 'active',
      referredBy: '0x12ea…7c45',
      avatarSeed: 'F',
    },
    {
      id: 'mem-7',
      wallet: '0xbf90…1234',
      level: 3,
      joinDate: '2026-11-08 11:22',
      totalInvestedUSD: 2000,
      tokensBought: 4000,
      commissionEarnedUSD: 20.0, // 1% of 2000
      status: 'active',
      referredBy: '0x88c2…11ee',
      avatarSeed: 'G',
    },
    {
      id: 'mem-8',
      wallet: '0x64e2…a90c',
      level: 3,
      joinDate: '2026-11-07 16:50',
      totalInvestedUSD: 1500,
      tokensBought: 3000,
      commissionEarnedUSD: 15.0, // 1% of 1500
      status: 'active',
      referredBy: '0x41e0…88bb',
      avatarSeed: 'H',
    },
    {
      id: 'mem-9',
      wallet: '0x18ab…55dd',
      level: 4,
      joinDate: '2026-11-06 20:14',
      totalInvestedUSD: 3500,
      tokensBought: 7000,
      commissionEarnedUSD: 17.50, // 0.5% of 3500
      status: 'active',
      referredBy: '0xbf90…1234',
      avatarSeed: 'I',
    },
    {
      id: 'mem-10',
      wallet: '0xe34f…8921',
      level: 5,
      joinDate: '2026-11-05 13:08',
      totalInvestedUSD: 1000,
      tokensBought: 2000,
      commissionEarnedUSD: 5.0, // 0.5% of 1000
      status: 'active',
      referredBy: '0x18ab…55dd',
      avatarSeed: 'J',
    },
    {
      id: 'mem-11',
      wallet: '0x55d1…3e8a',
      level: 6,
      joinDate: '2026-11-04 15:40',
      totalInvestedUSD: 1600,
      tokensBought: 3200,
      commissionEarnedUSD: 8.0, // 0.5% of 1600
      status: 'active',
      referredBy: '0xe34f…8921',
      avatarSeed: 'K',
    },
    {
      id: 'mem-12',
      wallet: '0x7a81…99cc',
      level: 8,
      joinDate: '2026-11-03 11:15',
      totalInvestedUSD: 2200,
      tokensBought: 4400,
      commissionEarnedUSD: 11.0, // 0.5% of 2200
      status: 'active',
      referredBy: '0x55d1…3e8a',
      avatarSeed: 'L',
    },
    {
      id: 'mem-13',
      wallet: '0xcc34…11de',
      level: 10,
      joinDate: '2026-11-02 09:20',
      totalInvestedUSD: 1500,
      tokensBought: 3000,
      commissionEarnedUSD: 7.5, // 0.5% of 1500
      status: 'active',
      referredBy: '0x7a81…99cc',
      avatarSeed: 'M',
    },
    {
      id: 'mem-14',
      wallet: '0x44f2…8b01',
      level: 12,
      joinDate: '2026-11-01 17:35',
      totalInvestedUSD: 3000,
      tokensBought: 6000,
      commissionEarnedUSD: 6.0, // 0.2% of 3000
      status: 'active',
      referredBy: '0xcc34…11de',
      avatarSeed: 'N',
    },
    {
      id: 'mem-15',
      wallet: '0x91da…5a44',
      level: 15,
      joinDate: '2026-10-30 14:10',
      totalInvestedUSD: 2500,
      tokensBought: 5000,
      commissionEarnedUSD: 5.0, // 0.2% of 2500
      status: 'active',
      referredBy: '0x44f2…8b01',
      avatarSeed: 'O',
    },
    {
      id: 'mem-16',
      wallet: '0x0f2b…7e99',
      level: 20,
      joinDate: '2026-10-28 12:00',
      totalInvestedUSD: 1200,
      tokensBought: 2400,
      commissionEarnedUSD: 2.4, // 0.2% of 1200
      status: 'active',
      referredBy: '0x91da…5a44',
      avatarSeed: 'P',
    },
    {
      id: 'mem-17',
      wallet: '0x20bd…f01a',
      level: 1,
      joinDate: '2026-11-09 23:45',
      totalInvestedUSD: 0,
      tokensBought: 0,
      commissionEarnedUSD: 0.0,
      status: 'pending',
      referredBy: 'You',
      avatarSeed: 'Q',
    },
  ];

  // Past claim payouts
  const [claimHistory, setClaimHistory] = useState<MLMClaimRecord[]>([
    {
      id: 'cl-1',
      txHash: '0x4f12…88ca',
      amountUSD: 1850.0,
      date: '2026-11-05 14:30',
      status: 'completed',
    },
    {
      id: 'cl-2',
      txHash: '0x9923…10ff',
      amountUSD: 1420.5,
      date: '2026-11-01 10:15',
      status: 'completed',
    },
    {
      id: 'cl-3',
      txHash: '0x31fa…55aa',
      amountUSD: 560.0,
      date: '2026-10-25 18:40',
      status: 'completed',
    },
  ]);

  const downlineMembers = useMemo(
    () => [...liveMembers, ...seedDownlineMembers],
    [liveMembers]
  );

  // Filtered members list
  const filteredMembers = useMemo(() => {
    return downlineMembers.filter((m) => {
      let matchLevel = true;
      if (selectedLevelFilter === 'all') {
        matchLevel = true;
      } else if (selectedLevelFilter === 'l4_10') {
        matchLevel = m.level >= 4 && m.level <= 10;
      } else if (selectedLevelFilter === 'l11_20') {
        matchLevel = m.level >= 11 && m.level <= 20;
      } else if (typeof selectedLevelFilter === 'number') {
        matchLevel = m.level === selectedLevelFilter;
      }

      const matchSearch =
        m.wallet.toLowerCase().includes(searchQuery.toLowerCase()) ||
        m.referredBy.toLowerCase().includes(searchQuery.toLowerCase());
      return matchLevel && matchSearch;
    });
  }, [downlineMembers, selectedLevelFilter, searchQuery]);

  // Handle Copy Link
  const handleCopyLink = () => {
    navigator.clipboard.writeText(referralLink);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  // Handle Copy Code
  const handleCopyCode = () => {
    navigator.clipboard.writeText(userRefCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2500);
  };

  // Handle Claim Rewards ($10 Min Withdrawal + 5% Admin Withdrawal Fee)
  const handleClaimIncome = () => {
    if (claimableBalance < 10) {
      setClaimSuccessMsg(
        `⚠️ Minimum withdrawal $10.00 USDT hai (current balance: $${claimableBalance.toFixed(2)}).`
      );
      setTimeout(() => setClaimSuccessMsg(null), 4000);
      return;
    }
    setIsClaiming(true);
    setTimeout(() => {
      const grossAmount = claimableBalance;
      const feeAmount = Number((grossAmount * 0.05).toFixed(2));
      const netAmount = Number((grossAmount - feeAmount).toFixed(2));
      const newClaim: MLMClaimRecord = {
        id: `cl-${Date.now()}`,
        txHash: `0x${Math.random().toString(16).substring(2, 6)}…${Math.random().toString(16).substring(2, 6)}`,
        amountUSD: netAmount,
        date: new Date().toISOString().replace('T', ' ').substring(0, 16),
        status: 'completed',
      };
      setClaimHistory((prev) => [newClaim, ...prev]);
      setBaseClaimableBalance(0);
      onClearLiveBonus?.();
      setIsClaiming(false);
      setClaimSuccessMsg(
        `🎉 Withdrawn $${netAmount.toFixed(2)} Net USDT to your wallet! (Gross $${grossAmount.toFixed(2)} - 5% Admin Fee: $${feeAmount.toFixed(2)})`
      );
      setTimeout(() => setClaimSuccessMsg(null), 5000);
    }, 1200);
  };

  // Calculate simulated projection across all 20 levels (Hybrid Pro 17.5% Plan)
  // L1: 8%, L2: 3%, L3: 1.5%, L4-5: 1.0%, L6-10: 0.4%, L11-20: 0.1%
  const projectedIncome = useMemo(() => {
    const rates = Array.from({ length: 20 }, (_, i) => {
      const lvlNum = i + 1;
      const rule = activeMlmRules.levelRules?.find((r) => r.level === lvlNum);
      if (!activeMlmRules.mlmEnabled || lvlNum > (activeMlmRules.maxActiveLevels || 20) || (rule && !rule.enabled)) {
        return 0;
      }
      return rule ? rule.ratePercent : 0.1;
    });

    let currentCount = calcDirects;
    let totalIncome = 0;
    let totalTeam = 0;
    let totalVol = 0;
    const levels: Array<{ level: number; count: number; vol: number; inc: number; pct: number }> = [];

    for (let i = 0; i < rates.length; i++) {
      const lvlNum = i + 1;
      const rate = rates[i];
      let count = currentCount;
      if (i > 0) {
        const decay = Math.pow(0.92, i - 1);
        const factor = Math.max(1.1, calcDuplication * decay);
        count = Math.max(1, Math.round(levels[i - 1].count * factor));
        if (count > 250000) count = 250000;
      }
      const vol = count * calcAvgInvestment;
      const inc = (vol * rate) / 100;

      totalIncome += inc;
      totalTeam += count;
      totalVol += vol;

      levels.push({
        level: lvlNum,
        count,
        vol,
        inc,
        pct: rate,
      });
    }

    return {
      totalIncome,
      totalTeam,
      totalVol,
      levels,
    };
  }, [calcDirects, calcAvgInvestment, calcDuplication, activeMlmRules]);

  return (
    <div className="flex-1 p-4 sm:p-6 pb-8 overflow-y-auto space-y-4">
      {/* Top Banner / Hero Header */}
      <div className="card bg-gradient-to-r from-[#082233] via-[#0b1f31] to-[#0f2d42] border border-[#3ddbd0]/40 rounded-3xl p-5 shadow-lg relative overflow-hidden">
        {/* Subtle decorative glow */}
        <div className="absolute top-0 right-0 w-64 h-64 bg-[#3ddbd0]/10 rounded-full blur-3xl pointer-events-none -mr-16 -mt-16" />

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 relative z-10">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xl">👥</span>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white font-display tracking-tight">
                Team Level Income
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#34e0a1]/15 text-[#34e0a1] border border-[#34e0a1]/30 uppercase">
                20 Levels Active
              </span>
            </div>
            <p className="text-xs sm:text-sm text-[#8fb0b8] mt-1">
              Earn lifetime direct & multi-tier referral commissions on every uBTC token presale purchase
            </p>
          </div>

          <div className="flex items-center gap-2">
            <a
              href="#rewards"
              className="px-3 py-1.5 rounded-xl bg-[#173246] hover:bg-[#0b7f86] border border-[#1d3a4c] text-xs font-semibold text-[#3ddbd0] hover:text-white flex items-center gap-1.5 transition-colors cursor-pointer"
              title="View Rank Rewards page"
            >
              <span>💎</span>
              <span>Diamond Rank 4 ›</span>
            </a>
            <button
              type="button"
              onClick={handleClaimIncome}
              disabled={claimableBalance < 10 || isClaiming}
              title="Min $10 USDT withdrawal · 5% Admin Fee deducted"
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all shadow-md cursor-pointer flex items-center gap-1.5 tabular-nums ${
                claimableBalance >= 10
                  ? 'bg-gradient-to-r from-[#0b7f86] to-[#34e0a1] hover:brightness-110 active:scale-95 text-white'
                  : 'bg-[#173246] text-[#8fb0b8] cursor-not-allowed opacity-60'
              }`}
            >
              {isClaiming ? 'Claiming…' : `⚡ Claim $${(claimableBalance * 0.95).toFixed(2)} Net (5% Fee)`}
            </button>
          </div>
        </div>

        {/* Referral Link & Code Box */}
        <div className="mt-4 pt-4 border-t border-[#1d3a4c]/60 grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Shareable Link */}
          <div className="bg-[#0b1f31]/90 rounded-2xl p-3 border border-[#1d3a4c]">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[11px] text-[#8fb0b8] font-medium">Your Unique Referral Link</span>
              {referredByWallet && (
                <span className="text-[10px] font-mono text-[#34e0a1]">
                  Bound Upline: {referredByWallet.slice(0, 6)}…{referredByWallet.slice(-4)}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                readOnly
                value={referralLink}
                className="w-full bg-transparent border-0 text-white font-mono text-xs outline-none select-all truncate"
              />
              <button
                type="button"
                onClick={handleCopyLink}
                className="px-2.5 py-1.5 rounded-lg bg-[#0b7f86] hover:bg-[#3ddbd0] hover:text-[#04202a] text-white text-xs font-semibold transition-all shrink-0 cursor-pointer"
              >
                {copiedLink ? '✓ Copied' : 'Copy'}
              </button>
            </div>
          </div>

          {/* Referral Code & Social Sharing */}
          <div className="bg-[#0b1f31]/90 rounded-2xl p-3 border border-[#1d3a4c] flex items-center justify-between gap-3">
            <div>
              <span className="text-[11px] text-[#8fb0b8] block font-medium">Your Invite Code</span>
              <div className="flex items-center gap-2 mt-0.5">
                <span className="text-white font-mono font-bold text-sm tracking-wider">{userRefCode}</span>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="text-xs text-[#3ddbd0] hover:underline cursor-pointer"
                >
                  {copiedCode ? '✓' : 'Copy'}
                </button>
              </div>
            </div>

            {/* Quick Share Buttons */}
            <div className="flex items-center gap-1.5">
              <a
                href={`https://wa.me/?text=Join%20the%20uBTC%20presale%20using%20my%20referral%20link:%20${encodeURIComponent(referralLink)}`}
                target="_blank"
                rel="noreferrer"
                className="w-8 h-8 rounded-lg bg-[#173246] hover:bg-[#25D366] hover:text-white text-[#8fb0b8] grid place-items-center text-xs transition-colors"
                title="Share on WhatsApp"
              >
                💬
              </a>
              <a
                href={`https://t.me/share/url?url=${encodeURIComponent(referralLink)}&text=Join%20uBTC%20presale%20now!`}
                target="_blank"
                rel="noreferrer"
                className="w-8 h-8 rounded-lg bg-[#173246] hover:bg-[#0088cc] hover:text-white text-[#8fb0b8] grid place-items-center text-xs transition-colors"
                title="Share on Telegram"
              >
                ✈️
              </a>
              <a
                href={`https://twitter.com/intent/tweet?text=Join%20uBTC%20presale%20with%20my%20referral:%20${encodeURIComponent(referralLink)}`}
                target="_blank"
                rel="noreferrer"
                className="w-8 h-8 rounded-lg bg-[#173246] hover:bg-[#1DA1F2] hover:text-white text-[#8fb0b8] grid place-items-center text-xs transition-colors"
                title="Share on X"
              >
                𝕏
              </a>
            </div>
          </div>
        </div>

        {/* Admin-Controlled MLM Eligibility & Active Rules Status */}
        <div className="mt-3 p-3 rounded-xl bg-[#081826]/90 border border-[#1d3a4c] grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
          <div>
            <span className="text-[#8fb0b8] block">Your MLM Qualification</span>
            <b className={isUserEligibleForMlm ? 'text-[#34e0a1]' : 'text-[#ffb347]'}>
              {!activeMlmRules.mlmEnabled
                ? 'Paused by Admin'
                : isUserEligibleForMlm
                ? `Qualified ✓ ($${userSelfInvestUSD.toFixed(0)} invested)`
                : `Need $${activeMlmRules.minSelfInvestForMLMUSD} Self-Invest`}
            </b>
          </div>
          <div>
            <span className="text-[#8fb0b8] block">Levels Unlocked (Direct Rule)</span>
            <b className="text-[#3ddbd0] font-mono">
              {unlockedLevelsCount} / {activeMlmRules.maxActiveLevels} Active ({userActiveDirects} Directs)
            </b>
          </div>
          <div>
            <span className="text-[#8fb0b8] block">Admin Config Pool &amp; Min Entry</span>
            <b className="text-white font-mono">
              {totalLivePoolPercent}% Pool · Min Buy ${activeMlmRules.minBuyPackageUSD}
            </b>
          </div>
        </div>

        {/* Difference between MLM Referral, 10% Buyback Royalty & Direct Buyer Link note */}
        <div className="mt-2.5 p-2.5 rounded-xl bg-[#081826]/90 border border-[#3ddbd0]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-sm">💡</span>
            <div className="text-[11px] text-[#8fb0b8]">
              <b className="text-white">+10% Buyback Referral Royalty:</b> Jab aapke directs Phase 2 ya Phase 3 me apna token sell karte hain, 10% aapko aur 10% Community Salary Pool me jaata hai!{' '}
              <span className="text-[#34e0a1] font-semibold">Direct Buyer Link in FIFO</span> se instant settlement paayein.
            </div>
          </div>
          <a
            href="#fifo"
            className="text-[11px] text-[#3ddbd0] hover:text-[#34e0a1] font-semibold whitespace-nowrap"
          >
            Go to Direct Buyer Link →
          </a>
        </div>

        {claimSuccessMsg && (
          <div className="mt-3 p-2.5 rounded-xl bg-[#34e0a1]/15 border border-[#34e0a1]/40 text-[#34e0a1] text-xs font-semibold font-mono animate-in fade-in">
            {claimSuccessMsg}
          </div>
        )}
      </div>

      {/* 4 Total KPI Overview Cards (Strict Baseline & Equal Height) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-[#0f2536] border border-[#1d3a4c] rounded-2xl p-3.5 sm:p-4 text-center flex flex-col justify-between min-h-[96px]">
          <span className="text-[11px] text-[#8fb0b8] block font-medium">Total Team Income</span>
          <b className="text-xl sm:text-2xl font-extrabold text-[#34e0a1] font-display block my-0.5">
            ${totalEarnedIncomeUSD.toLocaleString('en-US', { minimumFractionDigits: 2 })}
          </b>
          <span className="text-[10px] text-[#8fb0b8] block">≈ {(totalEarnedIncomeUSD / 0.5).toLocaleString('en-US')} uBTC</span>
        </div>

        <div className="bg-[#0f2536] border border-[#1d3a4c] rounded-2xl p-3.5 sm:p-4 text-center flex flex-col justify-between min-h-[96px]">
          <span className="text-[11px] text-[#8fb0b8] block font-medium">Total Team Size</span>
          <b className="text-xl sm:text-2xl font-extrabold text-white font-display block my-0.5">
            {totalTeamMembers} Members
          </b>
          <span className="text-[10px] text-[#34e0a1] block font-medium">{totalActiveMembers} Active Investors</span>
        </div>

        <div className="bg-[#0f2536] border border-[#1d3a4c] rounded-2xl p-3.5 sm:p-4 text-center flex flex-col justify-between min-h-[96px]">
          <span className="text-[11px] text-[#8fb0b8] block font-medium">Team Sales Turnover</span>
          <b className="text-xl sm:text-2xl font-extrabold text-[#3ddbd0] font-display block my-0.5">
            ${totalTeamVolumeUSD.toLocaleString('en-US')}
          </b>
          <span className="text-[10px] text-[#8fb0b8] block">Across 20 Levels</span>
        </div>

        <div className="bg-[#0f2536] border border-[#1d3a4c] rounded-2xl p-3.5 sm:p-4 text-center flex flex-col justify-between min-h-[96px]">
          <span className="text-[11px] text-[#8fb0b8] block font-medium">Claimable Balance</span>
          <b className="text-xl sm:text-2xl font-extrabold text-white font-display block my-0.5">
            ${claimableBalance.toFixed(2)}
          </b>
          <span className="text-[10px] text-[#ffb347] block font-medium">Instant USDT Payout</span>
        </div>
      </div>

      {/* Horizontally Scrollable Tab Navigation Bar (Swipe & Scroll System) */}
      <div className="bg-[#0b1f31] p-1.5 rounded-2xl border border-[#1d3a4c] shadow-inner relative overflow-hidden">
        <div className="flex items-center gap-2 overflow-x-auto scroll-smooth py-0.5 px-0.5 no-scrollbar touch-pan-x">
          {[
            { id: 'levels', label: 'Level Income', icon: '📊', count: '20 Levels' },
            { id: 'members', label: 'Downline Team', icon: '👥', count: `${downlineMembers.length}` },
            { id: 'calculator', label: 'Income Calculator', icon: '🧮', count: 'Projection' },
          ].map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as any)}
                className={`h-11 px-4 rounded-xl text-xs font-semibold transition-all cursor-pointer flex items-center gap-2 shrink-0 whitespace-nowrap select-none ${
                  isActive
                    ? 'bg-[#0b7f86] text-white shadow-md shadow-[#0b7f86]/30 font-bold ring-1 ring-[#3ddbd0]/40'
                    : 'text-[#8fb0b8] hover:text-white hover:bg-[#173246]/60 bg-[#081826]/70 border border-[#1d3a4c]/50'
                }`}
              >
                <span className="text-sm shrink-0">{tab.icon}</span>
                <span className="whitespace-nowrap">{tab.label}</span>
                <span
                  className={`text-[10px] px-2 py-0.5 rounded-md font-mono shrink-0 ${
                    isActive ? 'bg-white/20 text-white font-bold' : 'bg-[#0f2536] text-[#8fb0b8]'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* VIEW 1: LEVEL-WISE INCOME DETAILS (Kis level me kitna kamaya, kitne log jude) */}
      {activeTab === 'levels' && (
        <div className="space-y-4">
          <div className="card bg-[#0f2536] border border-[#1d3a4c] rounded-3xl p-4 sm:p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-[#1d3a4c]/60">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-white font-display">
                  Multi-Level Income Breakdown
                </h3>
                <p className="text-xs text-[#8fb0b8] mt-0.5">
                  Complete breakdown of team strength, turnover volume, and earned commission by generation
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-[#8fb0b8]">Total 20-Level Earnings:</span>
                <span className="text-sm font-extrabold text-[#34e0a1] font-mono bg-[#34e0a1]/15 px-2.5 py-1 rounded-xl border border-[#34e0a1]/30">
                  +${totalEarnedIncomeUSD.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </span>
              </div>
            </div>

            {/* A. DESKTOP & TABLET VIEW: Institutional Financial Table */}
            <div className="hidden md:block overflow-x-auto mt-4">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#1d3a4c] text-[#8fb0b8] bg-[#0b1f31]/90">
                    <th className="py-3 px-3.5 font-semibold">Tier Level</th>
                    <th className="py-3 px-3 font-semibold text-center">Rate</th>
                    <th className="py-3 px-3 font-semibold text-center">Members</th>
                    <th className="py-3 px-3.5 font-semibold text-right">Sales Turnover</th>
                    <th className="py-3 px-3.5 font-semibold text-right">Your Income</th>
                    <th className="py-3 px-3 font-semibold text-center">Network Share</th>
                    <th className="py-3 px-3.5 font-semibold text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1d3a4c]/60">
                  {levelStats.map((l) => {
                    const volShare = totalTeamVolumeUSD > 0
                      ? Math.round((l.totalVolumeUSD / totalTeamVolumeUSD) * 100)
                      : 0;
                    const access = getLevelAccess(l.level);

                    return (
                      <tr key={l.level} className={`hover:bg-[#173246]/40 transition-colors ${!access.enabled ? 'opacity-50' : ''}`}>
                        {/* Tier Level */}
                        <td className="py-3.5 px-3.5">
                          <div className="flex items-center gap-2.5">
                            <span className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#0b7f86] to-[#04202a] border border-[#3ddbd0]/40 text-white font-display font-extrabold text-xs grid place-items-center shrink-0">
                              L{l.level}
                            </span>
                            <div>
                              <b className="text-white text-xs block font-display">{l.name}</b>
                              <span className={`text-[10px] block ${access.unlocked ? 'text-[#34e0a1]' : 'text-[#ffb347]'}`}>
                                {!access.enabled
                                  ? 'Disabled by Admin'
                                  : access.unlocked
                                  ? `Unlocked · Req ${access.neededDirects} Directs`
                                  : `Locked · Need ${access.neededDirects} Directs / $${access.investRequired}`}
                              </span>
                            </div>
                          </div>
                        </td>

                        {/* Commission Rate */}
                        <td className="py-3.5 px-3 text-center">
                          <span className="inline-block px-2 py-0.5 rounded-full text-xs font-bold bg-[#3ddbd0]/15 text-[#3ddbd0] border border-[#3ddbd0]/30 font-mono">
                            {l.ratePercent}%
                          </span>
                        </td>

                        {/* Members Joined & Active */}
                        <td className="py-3.5 px-3 text-center">
                          <span className="text-white font-semibold font-mono block">{l.memberCount} Joined</span>
                          <span className="text-[10px] text-[#34e0a1] block font-mono">{l.activeCount} Active</span>
                        </td>

                        {/* Sales Turnover */}
                        <td className="py-3.5 px-3.5 text-right font-mono">
                          <span className="text-white font-bold block">${l.totalVolumeUSD.toLocaleString('en-US')}</span>
                          <span className="text-[10px] text-[#8fb0b8] block">{l.totalTokensBought.toLocaleString('en-US')} uBTC</span>
                        </td>

                        {/* Income Earned */}
                        <td className="py-3.5 px-3.5 text-right font-mono">
                          <b className="text-[#34e0a1] text-sm font-extrabold block">
                            +${l.earnedIncomeUSD.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                          </b>
                          <span className="text-[10px] text-[#34e0a1] block">
                            +{l.earnedTokensUBTC.toLocaleString('en-US')} uBTC
                          </span>
                        </td>

                        {/* Share */}
                        <td className="py-3.5 px-3 text-center">
                          <div className="w-20 mx-auto">
                            <span className="text-[10px] text-[#8fb0b8] block mb-1 font-mono">{volShare}%</span>
                            <div className="h-1.5 bg-[#0b1f31] rounded-full overflow-hidden border border-[#1d3a4c]">
                              <div
                                className="h-full bg-gradient-to-r from-[#0b7f86] to-[#3ddbd0]"
                                style={{ width: `${volShare}%` }}
                              />
                            </div>
                          </div>
                        </td>

                        {/* Action */}
                        <td className="py-3.5 px-3.5 text-center">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedLevelFilter(l.level);
                              setActiveTab('members');
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#173246] hover:bg-[#3ddbd0] hover:text-[#04202a] text-[#3ddbd0] text-xs font-semibold transition-all cursor-pointer whitespace-nowrap"
                          >
                            View Members →
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* B. MOBILE COMPACT VIEW: Standardized Symmetrical Cards */}
            <div className="md:hidden space-y-3 mt-4">
              {levelStats.map((l) => {
                const volShare = totalTeamVolumeUSD > 0
                  ? Math.round((l.totalVolumeUSD / totalTeamVolumeUSD) * 100)
                  : 0;
                const access = getLevelAccess(l.level);

                return (
                  <div
                    key={l.level}
                    className={`p-3.5 rounded-2xl bg-[#0b1f31] border border-[#1d3a4c] shadow-sm ${!access.enabled ? 'opacity-55' : ''}`}
                  >
                    {/* Header Row */}
                    <div className="flex justify-between items-center pb-2.5 border-b border-[#1d3a4c]/60">
                      <div className="flex items-center gap-2">
                        <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#0b7f86] to-[#04202a] border border-[#3ddbd0]/40 text-white font-display font-bold text-xs grid place-items-center">
                          L{l.level}
                        </span>
                        <div>
                          <b className="text-white text-sm font-display block">{l.name}</b>
                          <span className={`text-[10px] block ${access.unlocked ? 'text-[#34e0a1]' : 'text-[#ffb347]'}`}>
                            {!access.enabled
                              ? 'Disabled'
                              : access.unlocked
                              ? `Unlocked (${access.neededDirects} Directs)`
                              : `Locked · Need ${access.neededDirects} Directs`}
                          </span>
                        </div>
                      </div>
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#3ddbd0]/15 text-[#3ddbd0] border border-[#3ddbd0]/30 font-mono">
                        {l.ratePercent}% Comm.
                      </span>
                    </div>

                    {/* Symmetrical 3-Column Grid */}
                    <div className="grid grid-cols-3 gap-2 bg-[#0f2536] p-2.5 rounded-xl border border-[#1d3a4c]/80 text-center my-3">
                      <div>
                        <span className="text-[10px] text-[#8fb0b8] block">Members</span>
                        <b className="text-xs text-white font-mono block mt-0.5">{l.memberCount} Joined</b>
                        <span className="text-[10px] text-[#34e0a1] block">{l.activeCount} Active</span>
                      </div>
                      <div className="border-x border-[#1d3a4c]">
                        <span className="text-[10px] text-[#8fb0b8] block">Turnover</span>
                        <b className="text-xs text-white font-mono block mt-0.5">${l.totalVolumeUSD.toLocaleString('en-US')}</b>
                        <span className="text-[10px] text-[#8fb0b8] block">{volShare}% Share</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-[#8fb0b8] block">Your Income</span>
                        <b className="text-xs text-[#34e0a1] font-mono font-bold block mt-0.5">+${l.earnedIncomeUSD.toLocaleString('en-US', { minimumFractionDigits: 0 })}</b>
                        <span className="text-[10px] text-[#34e0a1] block">+{l.earnedTokensUBTC} uBTC</span>
                      </div>
                    </div>

                    {/* Footer Row */}
                    <div className="flex items-center justify-between gap-3 pt-1">
                      <div className="flex-1">
                        <div className="h-1.5 bg-[#173246] rounded-full overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-[#0b7f86] to-[#3ddbd0]"
                            style={{ width: `${volShare}%` }}
                          />
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedLevelFilter(l.level);
                          setActiveTab('members');
                        }}
                        className="text-xs px-3 py-1 rounded-lg bg-[#173246] hover:bg-[#3ddbd0] hover:text-[#04202a] text-[#3ddbd0] font-semibold transition-all cursor-pointer shrink-0"
                      >
                        View Members →
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Level Policy / Rules Card */}
          <div className="card bg-[#0f2536] border border-[#1d3a4c] rounded-3xl p-4 sm:p-5">
            <h4 className="text-sm font-bold text-white font-display mb-2 flex items-center gap-2">
              <span>🛡️</span>
              <span>20-Level Hybrid Pro Plan Rules & Commission Distribution (17.5% Pool)</span>
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-[#8fb0b8]">
              <div className="bg-[#0b1f31] p-3 rounded-2xl border border-[#1d3a4c]/60">
                <b className="text-white block mb-1">1. Direct (L1: 8%) + 10% Buyback Royalty</b>
                Direct join par 8% instant commission milti hai, aur jab aapke directs Phase 2/3 me buyback sell karein tab 10% Sponsor Royalty milti hai.
              </div>
              <div className="bg-[#0b1f31] p-3 rounded-2xl border border-[#1d3a4c]/60">
                <b className="text-white block mb-1">2. Core Builders (Levels 2–10)</b>
                L2 = 3.0%, L3 = 1.5%, L4–L5 = 1.0% each, aur L6–L10 = 0.4% each — early builders ko 1.5%–1% ka zyada reward!
              </div>
              <div className="bg-[#0b1f31] p-3 rounded-2xl border border-[#1d3a4c]/60">
                <b className="text-white block mb-1">3. Deep Downline (L11–20: 0.1%) & Withdraw</b>
                L11–L20 par 0.1% lifetime override (Total 17.5% pool). Minimum $10 USDT withdrawal par 5% Admin Sustainability Fee apply hoti hai.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 2: DOWNLINE MEMBERS DIRECTORY (Kitne log jude, kaun kaun jude) */}
      {activeTab === 'members' && (
        <div className="space-y-3">
          {/* Filter Bar (Aligned with uniform height) */}
          <div className="flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-2.5 bg-[#0f2536] p-2.5 rounded-2xl border border-[#1d3a4c]">
            {/* Level Selector (Smooth Horizontal Scroll) */}
            <div className="flex items-center gap-1.5 overflow-x-auto py-0.5 no-scrollbar touch-pan-x scroll-smooth">
              <button
                type="button"
                onClick={() => setSelectedLevelFilter('all')}
                className={`h-9 px-3 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap flex items-center justify-center ${
                  selectedLevelFilter === 'all'
                    ? 'bg-[#0b7f86] text-white shadow-sm'
                    : 'text-[#8fb0b8] hover:text-white hover:bg-[#173246]'
                }`}
              >
                All ({downlineMembers.length})
              </button>
              <button
                type="button"
                onClick={() => setSelectedLevelFilter(1)}
                className={`h-9 px-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1 ${
                  selectedLevelFilter === 1
                    ? 'bg-[#0b7f86] text-white shadow-sm'
                    : 'text-[#8fb0b8] hover:text-white hover:bg-[#173246]'
                }`}
              >
                <span>L1 (8%)</span>
                <span className="text-[10px] opacity-75">({downlineMembers.filter((m) => m.level === 1).length})</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedLevelFilter(2)}
                className={`h-9 px-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1 ${
                  selectedLevelFilter === 2
                    ? 'bg-[#0b7f86] text-white shadow-sm'
                    : 'text-[#8fb0b8] hover:text-white hover:bg-[#173246]'
                }`}
              >
                <span>L2 (3%)</span>
                <span className="text-[10px] opacity-75">({downlineMembers.filter((m) => m.level === 2).length})</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedLevelFilter(3)}
                className={`h-9 px-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1 ${
                  selectedLevelFilter === 3
                    ? 'bg-[#0b7f86] text-white shadow-sm'
                    : 'text-[#8fb0b8] hover:text-white hover:bg-[#173246]'
                }`}
              >
                <span>L3 (1.5%)</span>
                <span className="text-[10px] opacity-75">({downlineMembers.filter((m) => m.level === 3).length})</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedLevelFilter('l4_10')}
                className={`h-9 px-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1 ${
                  selectedLevelFilter === 'l4_10'
                    ? 'bg-[#0b7f86] text-white shadow-sm'
                    : 'text-[#8fb0b8] hover:text-white hover:bg-[#173246]'
                }`}
              >
                <span>L4–L10 (0.4–1%)</span>
                <span className="text-[10px] opacity-75">
                  ({downlineMembers.filter((m) => m.level >= 4 && m.level <= 10).length})
                </span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedLevelFilter('l11_20')}
                className={`h-9 px-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1 ${
                  selectedLevelFilter === 'l11_20'
                    ? 'bg-[#0b7f86] text-white shadow-sm'
                    : 'text-[#8fb0b8] hover:text-white hover:bg-[#173246]'
                }`}
              >
                <span>L11–L20 (0.1%)</span>
                <span className="text-[10px] opacity-75">
                  ({downlineMembers.filter((m) => m.level >= 11 && m.level <= 20).length})
                </span>
              </button>
            </div>

            {/* Search Input */}
            <div className="h-9 flex items-center bg-[#0b1f31] border border-[#1d3a4c] rounded-xl px-3">
              <span className="text-xs text-[#8fb0b8] mr-2">🔍</span>
              <input
                type="text"
                placeholder="Search wallet…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="bg-transparent border-0 text-white text-xs outline-none w-full sm:w-44 placeholder:text-[#8fb0b8]/60"
              />
            </div>
          </div>

          {/* Members Table */}
          <div className="card bg-[#0f2536] border border-[#1d3a4c] rounded-2xl overflow-hidden p-0 shadow-lg">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#1d3a4c] bg-[#0b1f31]/90 text-[#8fb0b8]">
                    <th className="py-3 px-3.5 font-semibold">Member</th>
                    <th className="py-3 px-3 font-semibold text-center">Level</th>
                    <th className="py-3 px-3 font-semibold">Invited By</th>
                    <th className="py-3 px-3 font-semibold">Join Date</th>
                    <th className="py-3 px-3 font-semibold text-right">Invested</th>
                    <th className="py-3 px-3 font-semibold text-right">Your Income</th>
                    <th className="py-3 px-3.5 font-semibold text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1d3a4c]/60 font-mono">
                  {filteredMembers.map((m) => (
                    <tr key={m.id} className="hover:bg-[#173246]/50 transition-colors">
                      <td className="py-3 px-3.5">
                        <div className="flex items-center gap-2">
                          <span className="w-6 h-6 rounded-full bg-gradient-to-tr from-[#0b7f86] to-[#3ddbd0] text-[#04202a] font-bold text-[10px] grid place-items-center font-display">
                            {m.avatarSeed}
                          </span>
                          <span className="text-white font-semibold font-sans">{m.wallet}</span>
                        </div>
                      </td>

                      <td className="py-3 px-3 text-center">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#3ddbd0]/15 text-[#3ddbd0] font-sans">
                          Level {m.level}
                        </span>
                      </td>

                      <td className="py-3 px-3 font-sans text-[#8fb0b8]">
                        {m.referredBy}
                      </td>

                      <td className="py-3 px-3 text-[#8fb0b8] text-[11px]">
                        {m.joinDate}
                      </td>

                      <td className="py-3 px-3 text-right">
                        <span className="text-white font-semibold">
                          ${m.totalInvestedUSD.toLocaleString('en-US')}
                        </span>
                        <span className="text-[10px] text-[#8fb0b8] block">
                          {m.tokensBought.toLocaleString('en-US')} uBTC
                        </span>
                      </td>

                      <td className="py-3 px-3 text-right">
                        <span className="text-[#34e0a1] font-bold">
                          +${m.commissionEarnedUSD.toFixed(2)}
                        </span>
                      </td>

                      <td className="py-3 px-3.5 text-center font-sans">
                        {m.status === 'active' ? (
                          <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#34e0a1]/15 text-[#34e0a1]">
                            Active Buyer
                          </span>
                        ) : (
                          <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#ffb347]/15 text-[#ffb347]">
                            Registered
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {filteredMembers.length === 0 && (
              <div className="text-center py-8 text-xs text-[#8fb0b8]">
                No members found matching your search or level filter.
              </div>
            )}
          </div>
        </div>
      )}

      {/* VIEW 3: COMMISSION PROJECTION CALCULATOR */}
      {activeTab === 'calculator' && (
        <div className="card bg-[#0f2536] border border-[#1d3a4c] rounded-3xl p-5 space-y-4">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-white font-display">
              MLM Team Income Projection Calculator
            </h3>
            <p className="text-xs text-[#8fb0b8]">
              Calculate potential returns based on how many direct members you invite and their duplication power
            </p>
          </div>

          {/* Calculator Inputs */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-[#0b1f31] p-4 rounded-2xl border border-[#1d3a4c]">
            {/* Direct Referrals */}
            <div>
              <div className="flex justify-between text-xs text-[#8fb0b8] mb-1">
                <span>Direct Referrals (Level 1)</span>
                <b className="text-white font-mono">{calcDirects} People</b>
              </div>
              <input
                type="range"
                min="1"
                max="30"
                value={calcDirects}
                onChange={(e) => setCalcDirects(Number(e.target.value))}
                className="w-full accent-[#0b7f86] cursor-pointer"
              />
            </div>

            {/* Average Investment */}
            <div>
              <div className="flex justify-between text-xs text-[#8fb0b8] mb-1">
                <span>Avg Buy Per Member</span>
                <b className="text-[#34e0a1] font-mono">${calcAvgInvestment} USD</b>
              </div>
              <input
                type="range"
                min="100"
                max="5000"
                step="100"
                value={calcAvgInvestment}
                onChange={(e) => setCalcAvgInvestment(Number(e.target.value))}
                className="w-full accent-[#0b7f86] cursor-pointer"
              />
            </div>

            {/* Duplication Power */}
            <div>
              <div className="flex justify-between text-xs text-[#8fb0b8] mb-1">
                <span>Each Invites (Duplication)</span>
                <b className="text-[#3ddbd0] font-mono">{calcDuplication} Members</b>
              </div>
              <input
                type="range"
                min="1"
                max="5"
                value={calcDuplication}
                onChange={(e) => setCalcDuplication(Number(e.target.value))}
                className="w-full accent-[#0b7f86] cursor-pointer"
              />
            </div>
          </div>

          {/* Projection Summary Box */}
          <div className="bg-gradient-to-r from-[#0b7f86]/20 to-[#0b1f31] border border-[#3ddbd0]/40 rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div>
              <span className="text-xs text-[#8fb0b8] block">Projected Total Commission</span>
              <b className="text-2xl sm:text-3xl font-extrabold text-[#34e0a1] font-display block mt-0.5">
                ${projectedIncome.totalIncome.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </b>
              <span className="text-xs text-[#8fb0b8] block mt-0.5">
                Total Team Size: <span className="text-white font-bold">{projectedIncome.totalTeam.toLocaleString('en-US')} members</span>
              </span>
            </div>

            <div className="text-right">
              <span className="text-xs text-[#8fb0b8] block">Projected Network Turnover</span>
              <b className="text-lg sm:text-xl font-bold text-white font-mono block mt-0.5">
                ${projectedIncome.totalVol.toLocaleString('en-US')} USD
              </b>
              <button
                type="button"
                onClick={handleCopyLink}
                className="mt-2 text-xs bg-[#0b7f86] hover:bg-[#3ddbd0] hover:text-[#04202a] text-white font-semibold py-1.5 px-3 rounded-xl transition-all cursor-pointer"
              >
                Start Inviting Now →
              </button>
            </div>
          </div>

          {/* Level by level breakdown table */}
          <div className="overflow-x-auto max-h-[420px] overflow-y-auto border border-[#1d3a4c] rounded-2xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-[#0b1f31] z-10 shadow-sm">
                <tr className="border-b border-[#1d3a4c] text-[#8fb0b8]">
                  <th className="py-2.5 px-3">Level</th>
                  <th className="py-2.5 px-3 text-center">Commission %</th>
                  <th className="py-2.5 px-3 text-center">Estimated Members</th>
                  <th className="py-2.5 px-3 text-right">Estimated Sales</th>
                  <th className="py-2.5 px-3 text-right">Your Income</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1d3a4c]/50 font-mono">
                {projectedIncome.levels.map((lvl) => (
                  <tr key={lvl.level} className="hover:bg-[#173246]/40 transition-colors">
                    <td className="py-2.5 px-3 font-sans font-semibold text-white">
                      Level {lvl.level}
                      {lvl.level === 1 && (
                        <span className="ml-1.5 text-[10px] text-[#34e0a1] bg-[#34e0a1]/15 px-1.5 py-0.5 rounded font-mono">
                          Direct
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-center text-[#3ddbd0] font-semibold">{lvl.pct}%</td>
                    <td className="py-2.5 px-3 text-center text-white">{lvl.count.toLocaleString('en-US')}</td>
                    <td className="py-2.5 px-3 text-right text-[#8fb0b8]">${lvl.vol.toLocaleString('en-US')}</td>
                    <td className="py-2.5 px-3 text-right text-[#34e0a1] font-bold">+${lvl.inc.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Payout & Claim History Card */}
      <div className="card bg-[#0f2536] border border-[#1d3a4c] rounded-3xl p-4 sm:p-5">
        <div className="flex justify-between items-center mb-3">
          <h4 className="text-sm font-bold text-white font-display flex items-center gap-2">
            <span>📜</span>
            <span>Recent Commission Claim History</span>
          </h4>
          <span className="text-xs text-[#8fb0b8]">Instant USDT Transfer</span>
        </div>

        <div className="space-y-2">
          {claimHistory.map((cl) => (
            <div
              key={cl.id}
              className="flex justify-between items-center p-3 rounded-xl bg-[#0b1f31] border border-[#1d3a4c] text-xs font-mono"
            >
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-lg bg-[#34e0a1]/15 text-[#34e0a1] grid place-items-center font-sans font-bold">
                  ✓
                </span>
                <div>
                  <span className="text-white font-bold block">${cl.amountUSD.toFixed(2)} USDT</span>
                  <span className="text-[11px] text-[#8fb0b8] block">{cl.date}</span>
                </div>
              </div>

              <div className="text-right">
                <span className="text-[#3ddbd0] block hover:underline cursor-pointer">
                  {cl.txHash} ↗
                </span>
                <span className="text-[10px] text-[#34e0a1] block">Confirmed</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
