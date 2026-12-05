import React, { useState, useMemo } from 'react';
import type { User } from 'firebase/auth';
import { DEFAULT_MLM_CONFIG, DEFAULT_REWARD_CONFIG } from '../data/rewardDefaults';
import {
  MLMLevelInfo,
  MLMDownlineMember,
  MLMClaimRecord,
  MlmControlConfig,
  PresaleGlobalConfig,
  RewardGlobalConfig,
  SellPlan,
  UserRewardsStatus,
} from '../types/presale';
import {
  executeWithdrawEarnedUSDTOnChain,
  executeWithdrawWithVoucherOnChain,
  LIVE_CONTRACT_DEFAULTS,
} from '../lib/bscMonitor';
import {
  confirmWithdrawVoucherInBackend,
  emitLedgerRefresh,
  prepareWithdrawVoucherInBackend,
  recordTransactionToDatabase,
} from '../lib/presaleDb';

interface ScreenMLMProps {
  walletConnected: boolean;
  walletAddress: string;
  firebaseUser?: User | null;
  globalConfig?: PresaleGlobalConfig;
  onToggleWallet: () => void;
  onOpenBuy: () => void;
  liveMembers?: MLMDownlineMember[];
  liveBonusClaimableUSD?: number;
  onChainClaimableUSDT?: number;
  onChainUpdated?: () => void;
  claimHistory?: MLMClaimRecord[];
  onClearLiveBonus?: (feeUSD?: number) => void;
  referredByWallet?: string;
  mlmConfig?: MlmControlConfig;
  sellPlan?: SellPlan;
  rewardsStatus?: UserRewardsStatus | null;
  rewardConfig?: RewardGlobalConfig;
}

export const ScreenMLM: React.FC<ScreenMLMProps> = ({
  walletConnected,
  walletAddress,
  firebaseUser = null,
  globalConfig,
  onToggleWallet,
  liveMembers = [],
  liveBonusClaimableUSD = 0,
  onChainClaimableUSDT = 0,
  onChainUpdated,
  claimHistory = [],
  onClearLiveBonus,
  referredByWallet = '',
  mlmConfig,
  sellPlan,
  rewardsStatus = null,
  rewardConfig = DEFAULT_REWARD_CONFIG,
}) => {
  const activeMlmRules = mlmConfig || DEFAULT_MLM_CONFIG;
  const hasConnectedWallet = walletConnected && /^0x[a-fA-F0-9]{40}$/.test(walletAddress);
  const userRefCode = hasConnectedWallet
    ? `UBTC-${walletAddress.slice(2, 6).toUpperCase()}`
    : '';
  const originUrl = typeof window !== 'undefined' ? window.location.origin : 'https://ubtcchain.tech';
  const referralLink = hasConnectedWallet ? `${originUrl}/?ref=${walletAddress}` : '';

  // Copy feedback state
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  // Active view tab: 'levels' | 'members' | 'calculator'
  const [activeTab, setActiveTab] = useState<'levels' | 'members' | 'calculator'>('levels');
  const [selectedLevelFilter, setSelectedLevelFilter] = useState<number | 'all' | 'l4_10' | 'l11_20'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const claimableBalance = Number(liveBonusClaimableUSD.toFixed(2));
  const onChainBalance = Number(Math.max(0, onChainClaimableUSDT).toFixed(2));
  const totalClaimableBalance = Number((claimableBalance + onChainBalance).toFixed(2));
  const [isClaiming, setIsClaiming] = useState(false);
  const [isWithdrawingOnChain, setIsWithdrawingOnChain] = useState(false);
  const [claimSuccessMsg, setClaimSuccessMsg] = useState<string | null>(null);
  const [claimErrorMsg, setClaimErrorMsg] = useState<string | null>(null);

  // Calculator state
  const [calcDirects, setCalcDirects] = useState<number>(5);
  const [calcAvgInvestment, setCalcAvgInvestment] = useState<number>(500);
  const [calcDuplication, setCalcDuplication] = useState<number>(3); // each member refers 3

  // Level income configuration & live stats strictly from PostgreSQL referrals (20 Levels Hybrid Pro 17.5% Plan)
  const levelRatesDefault = [
    8.0, 3.0, 1.5, 1.0, 1.0,
    0.4, 0.4, 0.4, 0.4, 0.4,
    0.1, 0.1, 0.1, 0.1, 0.1,
    0.1, 0.1, 0.1, 0.1, 0.1,
  ];

  const levelStats: MLMLevelInfo[] = levelRatesDefault.map((defaultRate, idx) => {
    const levelNum = idx + 1;
    const rule = activeMlmRules.levelRules?.find((r) => r.level === levelNum);
    const liveRate = rule ? rule.ratePercent : defaultRate;
    const membersInLevel = liveMembers.filter((m) => m.level === levelNum);
    const uniqueLevelWallets = new Set(membersInLevel.map((m) => m.wallet.trim().toLowerCase()));
    const uniqueLevelActiveWallets = new Set(
      membersInLevel.filter((m) => m.status === 'active').map((m) => m.wallet.trim().toLowerCase())
    );
    const totalVol = Number(
      membersInLevel.reduce((sum, m) => sum + (m.totalInvestedUSD || 0), 0).toFixed(2)
    );
    const totalTokens = membersInLevel.reduce((sum, m) => sum + (m.tokensBought || 0), 0);
    const earnedUSD = Number(
      membersInLevel.reduce((sum, m) => sum + (m.commissionEarnedUSD || 0), 0).toFixed(2)
    );
    return {
      level: levelNum,
      ratePercent: liveRate,
      name: levelNum === 1 ? 'Level 1 (Direct)' : `Level ${levelNum} (Tier ${levelNum})`,
      memberCount: uniqueLevelWallets.size,
      activeCount: uniqueLevelActiveWallets.size,
      totalVolumeUSD: totalVol,
      totalTokensBought: totalTokens,
      earnedIncomeUSD: earnedUSD,
      earnedTokensUBTC: Number((earnedUSD / 0.5).toFixed(2)),
    };
  });

  // Aggregate totals & Admin-Controlled Eligibility Check (strictly unique wallets)
  const totalTeamMembers = new Set(liveMembers.map((m) => m.wallet.trim().toLowerCase())).size;
  const totalActiveMembers = new Set(
    liveMembers.filter((m) => m.status === 'active').map((m) => m.wallet.trim().toLowerCase())
  ).size;
  const totalTeamVolumeUSD = levelStats.reduce((sum, l) => sum + l.totalVolumeUSD, 0);
  const dbEarnedIncomeUSD = levelStats.reduce((sum, l) => sum + l.earnedIncomeUSD, 0);
  const totalEarnedIncomeUSD = Math.max(
    dbEarnedIncomeUSD,
    Number((onChainBalance + claimableBalance).toFixed(2))
  );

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

  const downlineMembers = liveMembers;

  // Dynamic Rank badge
  const unlockedRankBadge = useMemo(() => {
    const rDirects = rewardsStatus?.directsCount || 0;
    const rVol = rewardsStatus?.teamVolumeUSD || 0;
    const rHeld = Math.max(rewardsStatus?.tokensHeld || 0, sellPlan?.tokensHeld || 0);
    const minHold = rewardConfig.adminSettings?.minHoldingUBTCForRank || 0;
    const achieved = (rewardConfig.rankTiers || []).filter(
      (t) => rDirects >= t.requiredDirects && rVol >= t.requiredTeamVolumeUSD && rHeld >= minHold
    );
    const top = achieved.length > 0 ? achieved[achieved.length - 1] : null;
    return top ? `${top.badgeIcon} ${top.rankTitle} ›` : '🏆 Rank Rewards ›';
  }, [rewardsStatus, sellPlan, rewardConfig]);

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
    if (!referralLink) return;
    navigator.clipboard.writeText(referralLink);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  // Handle Copy Code
  const handleCopyCode = () => {
    if (!userRefCode) return;
    navigator.clipboard.writeText(userRefCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2500);
  };

  // Handle Claim Rewards via EIP-712 Voucher on BSC Mainnet ($10 Min Withdrawal + 5% Admin Withdrawal Fee)
  const handleClaimIncome = async () => {
    if (!hasConnectedWallet) {
      onToggleWallet();
      return;
    }
    if (!firebaseUser) {
      setClaimErrorMsg('Session is still initializing — please wait a second and try again.');
      setTimeout(() => setClaimErrorMsg(null), 4000);
      return;
    }
    if (claimableBalance < 10) {
      setClaimErrorMsg(
        `Minimum withdrawal is $10.00 USDT (current balance: $${claimableBalance.toFixed(2)}).`
      );
      setTimeout(() => setClaimErrorMsg(null), 4000);
      return;
    }

    setIsClaiming(true);
    setClaimErrorMsg(null);
    setClaimSuccessMsg(null);
    try {
      const voucher = await prepareWithdrawVoucherInBackend(firebaseUser, {
        source: 'mlm',
        walletAddress,
      });

      const txRes = await executeWithdrawWithVoucherOnChain({
        chainId: globalConfig?.chainId || 56,
        presaleContract: globalConfig?.presaleContract || LIVE_CONTRACT_DEFAULTS.presaleContract,
        usdtContract: globalConfig?.usdtContract || LIVE_CONTRACT_DEFAULTS.usdtContract,
        grossAmountRaw: voucher.grossAmountRaw,
        nonce: voucher.nonce,
        deadline: voucher.deadline,
        signature: voucher.signature,
      });

      await confirmWithdrawVoucherInBackend(firebaseUser, {
        source: 'mlm',
        txHash: txRes.txHash,
        walletAddress,
      });

      const grossAmount = txRes.grossUSDT || claimableBalance;
      const feeAmount = txRes.feeUSDT || Number((grossAmount * 0.05).toFixed(2));
      const netAmount = txRes.netUSDT || Number((grossAmount - feeAmount).toFixed(2));
      onClearLiveBonus?.(feeAmount);
      setClaimSuccessMsg(
        `🎉 Withdrawn $${netAmount.toFixed(2)} Net USDT on-chain! (Gross $${grossAmount.toFixed(2)} - 5% Fee $${feeAmount.toFixed(2)}) · Tx: ${txRes.txHash.slice(0, 12)}…`
      );
      setTimeout(() => setClaimSuccessMsg(null), 7000);
    } catch (err) {
      setClaimErrorMsg(err instanceof Error ? err.message : 'On-chain MLM withdrawal failed.');
      setTimeout(() => setClaimErrorMsg(null), 7000);
    } finally {
      setIsClaiming(false);
    }
  };

  // Withdraw On-Chain L1 8% Referral + Direct Proceeds directly from Router ($10 Min + 5% Fee)
  const handleWithdrawOnChainL1 = async () => {
    if (!hasConnectedWallet) {
      onToggleWallet();
      return;
    }
    if (onChainBalance < 10) {
      setClaimErrorMsg(
        `Minimum withdrawal is $10.00 USDT (On-Chain L1 balance: $${onChainBalance.toFixed(2)}).`
      );
      setTimeout(() => setClaimErrorMsg(null), 5000);
      return;
    }

    setIsWithdrawingOnChain(true);
    setClaimErrorMsg(null);
    setClaimSuccessMsg(null);
    try {
      const res = await executeWithdrawEarnedUSDTOnChain({
        chainId: globalConfig?.chainId || 56,
        presaleContract: globalConfig?.presaleContract || LIVE_CONTRACT_DEFAULTS.presaleContract,
        usdtContract: globalConfig?.usdtContract || LIVE_CONTRACT_DEFAULTS.usdtContract,
      });

      const grossAmount = res.grossUSDT || onChainBalance;
      const feeAmount = res.feeUSDT || Number((grossAmount * 0.05).toFixed(2));
      const netAmount = res.netUSDT || Number((grossAmount - feeAmount).toFixed(2));

      if (firebaseUser) {
        await recordTransactionToDatabase(firebaseUser, {
          walletAddress,
          txHash: res.txHash,
          type: 'withdraw',
          currency: 'USDT',
          amountUSD: netAmount,
          tokensUBTC: 0,
          phaseId: Math.min(4, globalConfig?.curPhase || 0),
          phaseName: 'L1 On-Chain Referral',
          note: `On-chain L1/Direct proceeds · Gross $${grossAmount.toFixed(2)} - 5% Fee $${feeAmount.toFixed(2)}`,
        }).catch(() => {});
        emitLedgerRefresh();
      }

      onChainUpdated?.();
      setClaimSuccessMsg(
        `🎉 Withdrawn $${netAmount.toFixed(2)} Net USDT from On-Chain L1! (Gross $${grossAmount.toFixed(2)} - 5% Fee $${feeAmount.toFixed(2)}) · Tx: ${res.txHash.slice(0, 12)}…`
      );
      setTimeout(() => setClaimSuccessMsg(null), 7000);
    } catch (err) {
      setClaimErrorMsg(err instanceof Error ? err.message : 'On-chain L1 withdrawal failed.');
      setTimeout(() => setClaimErrorMsg(null), 7000);
    } finally {
      setIsWithdrawingOnChain(false);
    }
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

          <div className="flex flex-wrap items-center gap-2">
            <a
              href="#rewards"
              className="px-3 py-1.5 rounded-xl bg-[#173246] hover:bg-[#0b7f86] border border-[#1d3a4c] text-xs font-semibold text-[#3ddbd0] hover:text-white flex items-center gap-1.5 transition-colors cursor-pointer"
              title="View Rank Rewards page"
            >
              <span>{unlockedRankBadge}</span>
            </a>
            {onChainBalance >= 10 && (
              <button
                type="button"
                onClick={handleWithdrawOnChainL1}
                disabled={isWithdrawingOnChain}
                title="Withdraw On-Chain L1 Referral + Direct USDT (5% Admin Fee deducted)"
                className="px-4 py-2 rounded-xl text-xs font-bold transition-all shadow-md cursor-pointer flex items-center gap-1.5 tabular-nums bg-gradient-to-r from-[#0b7f86] to-[#34e0a1] hover:brightness-110 active:scale-95 text-white"
              >
                {isWithdrawingOnChain
                  ? 'Withdrawing…'
                  : `⚡ Withdraw L1 $${(onChainBalance * 0.95).toFixed(2)} Net`}
              </button>
            )}
            {(claimableBalance >= 10 || onChainBalance < 10) && (
              <button
                type="button"
                onClick={handleClaimIncome}
                disabled={claimableBalance < 10 || isClaiming}
                title={`Min $10 USDT withdrawal · L1 On-Chain: $${onChainBalance.toFixed(2)} | L2–20 Voucher: $${claimableBalance.toFixed(2)}`}
                className={`px-4 py-2 rounded-xl text-xs font-bold transition-all shadow-md cursor-pointer flex items-center gap-1.5 tabular-nums ${
                  claimableBalance >= 10
                    ? 'bg-gradient-to-r from-[#0b7f86] to-[#34e0a1] hover:brightness-110 active:scale-95 text-white'
                    : 'bg-[#173246] text-[#8fb0b8] cursor-not-allowed opacity-70'
                }`}
              >
                {isClaiming
                  ? 'Claiming…'
                  : claimableBalance >= 10
                  ? `⚡ Claim $${(claimableBalance * 0.95).toFixed(2)} Net (5% Fee)`
                  : `Min $10 ($${totalClaimableBalance.toFixed(2)} Ready)`}
              </button>
            )}
          </div>
        </div>

        {/* Referral Link & Code Box */}
        {hasConnectedWallet ? (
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
        ) : (
          <div className="mt-4 pt-4 border-t border-[#1d3a4c]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <span className="text-xs text-[#8fb0b8]">
              Connect your real Web3 wallet to unlock your personal Referral Link and Team Dashboard.
            </span>
            <button
              type="button"
              onClick={onToggleWallet}
              className="px-4 py-2 rounded-xl bg-[#0b7f86] hover:brightness-110 text-white text-xs font-bold shrink-0 cursor-pointer"
            >
              Connect Wallet
            </button>
          </div>
        )}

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
              <b className="text-white">+10% Buyback Referral Royalty:</b> When your directs resell tokens in Phase 2 or Phase 3, 10% goes to you and 10% goes to the Community Salary Pool! Use your{' '}
              <span className="text-[#34e0a1] font-semibold">Direct Buyer Link in FIFO</span> for instant settlement.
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
        {claimErrorMsg && (
          <div className="mt-3 p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-semibold animate-in fade-in">
            ⚠️ {claimErrorMsg}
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
            ${totalClaimableBalance.toFixed(2)}
          </b>
          <span className="text-[10px] text-[#ffb347] block font-medium">
            L1 On-Chain: ${onChainBalance.toFixed(2)} · L2–20: ${claimableBalance.toFixed(2)}
          </span>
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
                Earn an 8% instant commission on direct joins, plus a 10% Sponsor Royalty whenever your directs complete Phase 2/3 buyback resales.
              </div>
              <div className="bg-[#0b1f31] p-3 rounded-2xl border border-[#1d3a4c]/60">
                <b className="text-white block mb-1">2. Core Builders (Levels 2–10)</b>
                L2 = 3.0%, L3 = 1.5%, L4–L5 = 1.0% each, and L6–L10 = 0.4% each — giving early builders higher rewards!
              </div>
              <div className="bg-[#0b1f31] p-3 rounded-2xl border border-[#1d3a4c]/60">
                <b className="text-white block mb-1">3. Deep Downline (L11–20: 0.1%) & Withdraw</b>
                L11–L20 pays a 0.1% lifetime override (17.5% total pool). A 5% Admin Sustainability Fee applies on withdrawals (minimum $10 USDT).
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
          {claimHistory.length === 0 ? (
            <div className="py-5 text-center text-xs text-[#8fb0b8] bg-[#0b1f31] border border-[#1d3a4c] rounded-xl">
              No commission claims have been recorded yet.
            </div>
          ) : (
            claimHistory.map((cl) => (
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
            ))
          )}
        </div>
      </div>
    </div>
  );
};
