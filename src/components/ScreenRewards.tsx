import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  PresaleGlobalConfig,
  RankRewardTier,
  RewardGlobalConfig,
  SellPlan,
  UserRewardsStatus,
} from '../types/presale';
import { DEFAULT_REWARD_CONFIG } from '../data/rewardDefaults';
import { executeWithdrawWithVoucherOnChain, LIVE_CONTRACT_DEFAULTS } from '../lib/bscMonitor';
import {
  claimRewardInDatabase,
  confirmWithdrawVoucherInBackend,
  prepareWithdrawVoucherInBackend,
  subscribeToRewardConfig,
  subscribeToUserRewardsStatus,
} from '../lib/presaleDb';

interface ScreenRewardsProps {
  walletConnected: boolean;
  walletAddress: string;
  firebaseUser: User | null;
  globalConfig?: PresaleGlobalConfig;
  sellPlan: SellPlan;
  onChainUpdated?: () => void;
  onToggleWallet: () => void;
  onOpenBuy: () => void;
}

export const ScreenRewards: React.FC<ScreenRewardsProps> = ({
  walletConnected,
  walletAddress,
  firebaseUser,
  globalConfig,
  sellPlan,
  onChainUpdated,
  onToggleWallet,
  onOpenBuy,
}) => {
  const [rewardConfig, setRewardConfig] = useState<RewardGlobalConfig>(DEFAULT_REWARD_CONFIG);
  const [userStatus, setUserStatus] = useState<UserRewardsStatus>({
    directsCount: 0,
    teamVolumeUSD: 0,
    monthlyVolumeUSD: 0,
    legAVolumeUSD: 0,
    legBVolumeUSD: 0,
    otherLegsVolumeUSD: 0,
    tokensHeld: sellPlan.tokensHeld || 0,
    totalPresaleTurnoverUSD: 0,
    claimLogs: [],
  });

  const [isClaimingSalary, setIsClaimingSalary] = useState<boolean>(false);
  const [isClaimingRoyalty, setIsClaimingRoyalty] = useState<boolean>(false);
  const [claimingSprintId, setClaimingSprintId] = useState<string | null>(null);
  const [celebrationMsg, setCelebrationMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<'all' | 'achieved' | 'upcoming'>('all');

  useEffect(() => {
    const unsub = subscribeToRewardConfig((cfg) => {
      setRewardConfig(cfg);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    const activeAddr =
      walletConnected && /^0x[a-fA-F0-9]{40}$/.test(walletAddress) ? walletAddress : '';
    if (!firebaseUser && !activeAddr) return;
    const unsub = subscribeToUserRewardsStatus(
      firebaseUser ?? null,
      (st) => {
        setUserStatus(st);
      },
      activeAddr
    );
    return () => unsub();
  }, [firebaseUser, walletConnected, walletAddress]);

  const { rankTiers, legRatio, adminSettings, fastTrackMilestones, celebrityClub } = rewardConfig;

  const effectiveTokensHeld = Math.max(userStatus.tokensHeld, sellPlan.tokensHeld || 0);
  const userDirects = userStatus.directsCount;
  const userTeamVolume = userStatus.teamVolumeUSD;
  const maintenancePercent = adminSettings.salaryMaintenancePercent || 20;
  const enforceWeakerLeg = adminSettings.enforceWeakerLegMaintenance !== false;
  const weakerLegMinPercent = adminSettings.weakerLegMinPercent ?? 60;
  const powerLegMaxPercent = Math.max(10, 100 - weakerLegMinPercent);

  const claimedRefKeys = useMemo(
    () => new Set(userStatus.claimLogs.map((c) => c.referenceKey || '').filter(Boolean)),
    [userStatus.claimLogs]
  );

  // Evaluate each rank dynamically against PostgreSQL rules & user's live PostgreSQL business
  const evaluatedTiers: RankRewardTier[] = useMemo(() => {
    let foundFirstIncomplete = false;
    return rankTiers.map((tier) => {
      const meetsDirects = userDirects >= tier.requiredDirects;
      const meetsVolume = userTeamVolume >= tier.requiredTeamVolumeUSD;
      const meetsHolding = effectiveTokensHeld >= (adminSettings.minHoldingUBTCForRank || 0);
      const qualified = meetsDirects && meetsVolume && meetsHolding;

      const month1RefKey = `rank:${tier.id}:month:1`;
      const month1Claimed = claimedRefKeys.has(month1RefKey);

      const dirRatio = tier.requiredDirects > 0 ? Math.min(1, userDirects / tier.requiredDirects) : 1;
      const volRatio = tier.requiredTeamVolumeUSD > 0 ? Math.min(1, userTeamVolume / tier.requiredTeamVolumeUSD) : 1;
      const progressPercent = Math.round(((dirRatio + volRatio) / 2) * 100);

      let status: RankRewardTier['status'] = 'locked';
      if (qualified) {
        status = month1Claimed ? 'claimed' : 'claimable';
      } else if (!foundFirstIncomplete) {
        foundFirstIncomplete = true;
        status = 'in_progress';
      }

      return {
        ...tier,
        status,
        progressPercent,
        maintenanceVolumeUSD: Math.round(tier.requiredTeamVolumeUSD * (maintenancePercent / 100)),
      };
    });
  }, [
    rankTiers,
    userDirects,
    userTeamVolume,
    effectiveTokensHeld,
    adminSettings.minHoldingUBTCForRank,
    claimedRefKeys,
    maintenancePercent,
  ]);

  const unlockedCount = evaluatedTiers.filter(
    (t) => t.status === 'claimed' || t.status === 'claimable'
  ).length;

  const activeRank =
    [...evaluatedTiers].reverse().find((t) => t.status === 'claimed' || t.status === 'claimable') ||
    evaluatedTiers[0];
  const nextRank =
    evaluatedTiers.find((t) => t.status === 'in_progress' || t.status === 'locked') ||
    evaluatedTiers[evaluatedTiers.length - 1];

  const isHighestUnlocked =
    activeRank && (activeRank.status === 'claimed' || activeRank.status === 'claimable');

  // Salary cycle & monthly maintenance checks for activeRank
  const claimedCyclesForActive = useMemo(() => {
    if (!activeRank) return [];
    return userStatus.claimLogs
      .filter((c) => (c.referenceKey || '').startsWith(`rank:${activeRank.id}:month:`))
      .map((c) => c.cycleMonth || 0)
      .filter((m) => m > 0);
  }, [userStatus.claimLogs, activeRank]);

  const highestClaimedCycle = claimedCyclesForActive.length > 0 ? Math.max(...claimedCyclesForActive) : 0;
  const nextSalaryCycle = highestClaimedCycle === 0 ? 1 : highestClaimedCycle + 1;
  const maxSalaryMonths = adminSettings.salaryDurationMonths || 0;
  const hasCyclesRemaining = maxSalaryMonths === 0 || nextSalaryCycle <= maxSalaryMonths;

  const currentRankMaintenanceTarget = activeRank
    ? Math.round(activeRank.requiredTeamVolumeUSD * (maintenancePercent / 100))
    : 0;
  const powerLegMaxCapUSD = Math.round(currentRankMaintenanceTarget * (powerLegMaxPercent / 100));
  const weakerLegMinRequiredUSD = Math.max(0, currentRankMaintenanceTarget - powerLegMaxCapUSD);

  const monthlyLegAVolume = userStatus.legAVolumeUSD;
  const monthlyLegBVolume = userStatus.legBVolumeUSD;
  const monthlyOtherLegsVolume = userStatus.otherLegsVolumeUSD;
  const monthlyWeakerSideTotal = monthlyLegBVolume + monthlyOtherLegsVolume;

  const effectivePowerLegCounted = enforceWeakerLeg
    ? Math.min(monthlyLegAVolume, powerLegMaxCapUSD)
    : monthlyLegAVolume;
  const currentMonthMaintenanceVolume = effectivePowerLegCounted + monthlyWeakerSideTotal;
  const rawMonthlyTotalVolume = monthlyLegAVolume + monthlyWeakerSideTotal;

  const isWeakerLegMet = !enforceWeakerLeg || monthlyWeakerSideTotal >= weakerLegMinRequiredUSD;
  const isMaintenanceMet =
    currentRankMaintenanceTarget > 0
      ? currentMonthMaintenanceVolume >= currentRankMaintenanceTarget && isWeakerLegMet
      : true;

  const canClaimSalaryNow = Boolean(
    isHighestUnlocked &&
      hasCyclesRemaining &&
      activeRank &&
      (activeRank.monthlySalaryUSD || activeRank.cashRewardUSD) > 0 &&
      (nextSalaryCycle === 1 ? adminSettings.instantFirstSalaryOnAchieve : isMaintenanceMet)
  );

  // Global Royalty Pool computation from PostgreSQL presale turnover
  const poolSharePercent = isHighestUnlocked ? activeRank?.globalPoolSharePercent || 0 : 0;
  const accruedRoyaltyUSD = Number(
    (
      userStatus.totalPresaleTurnoverUSD *
      ((adminSettings.globalPresaleRoyaltyPoolPercent || 0) / 100) *
      (poolSharePercent / 100)
    ).toFixed(2)
  );
  const alreadyClaimedRoyaltyUSD = userStatus.claimLogs
    .filter((c) => c.type === 'royalty')
    .reduce((sum, c) => sum + c.rewardValueUSD, 0);
  const claimableRoyaltyPool = Number(Math.max(0, accruedRoyaltyUSD - alreadyClaimedRoyaltyUSD).toFixed(2));

  const showToast = (msg: string) => {
    setErrorMsg(null);
    setCelebrationMsg(msg);
    setTimeout(() => setCelebrationMsg(null), 5500);
  };

  const showError = (msg: string) => {
    setCelebrationMsg(null);
    setErrorMsg(msg);
    setTimeout(() => setErrorMsg(null), 5500);
  };

  const handleClaimSalary = async (tier: RankRewardTier, cycleMonth: number) => {
    if (!walletConnected || !/^0x[a-fA-F0-9]{40}$/.test(walletAddress)) {
      onToggleWallet();
      return;
    }
    if (!firebaseUser) {
      showError('Please connect your wallet or sign in first to claim your salary.');
      return;
    }
    setIsClaimingSalary(true);
    try {
      const claimType = cycleMonth === 1 ? 'first_salary' : 'monthly_salary';
      const voucher = await prepareWithdrawVoucherInBackend(firebaseUser, {
        source: 'reward',
        walletAddress,
        claimType,
        targetId: tier.id,
        cycleMonth,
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

      const res = await confirmWithdrawVoucherInBackend(firebaseUser, {
        source: 'reward',
        txHash: txRes.txHash,
        walletAddress,
        claimType,
        targetId: tier.id,
        cycleMonth,
      });

      const claimedVal = res.claim?.rewardValueUSD || voucher.grossUSD;
      const netVal = txRes.netUSDT || Number((claimedVal * 0.95).toFixed(2));
      showToast(
        `🎉 ${tier.rankTitle} Month ${cycleMonth}: $${netVal.toLocaleString()} Net USDT settled on-chain! Tx: ${txRes.txHash.slice(0, 12)}…`
      );
      onChainUpdated?.();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'On-chain salary claim failed.');
    } finally {
      setIsClaimingSalary(false);
    }
  };

  const handleClaimRoyalty = async () => {
    if (!walletConnected || !/^0x[a-fA-F0-9]{40}$/.test(walletAddress)) {
      onToggleWallet();
      return;
    }
    if (!firebaseUser) {
      showError('Please connect your wallet or sign in first to claim royalty rewards.');
      return;
    }
    if (claimableRoyaltyPool < 10) {
      showError(
        `Minimum on-chain USDT withdrawal is $10.00 (currently $${claimableRoyaltyPool.toFixed(2)} accrued).`
      );
      return;
    }
    setIsClaimingRoyalty(true);
    try {
      const targetId = activeRank?.id || 'royalty';
      const voucher = await prepareWithdrawVoucherInBackend(firebaseUser, {
        source: 'reward',
        walletAddress,
        claimType: 'royalty',
        targetId,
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

      const res = await confirmWithdrawVoucherInBackend(firebaseUser, {
        source: 'reward',
        txHash: txRes.txHash,
        walletAddress,
        claimType: 'royalty',
        targetId,
      });

      const claimedVal = res.claim?.rewardValueUSD || voucher.grossUSD;
      const netVal = txRes.netUSDT || Number((claimedVal * 0.95).toFixed(2));
      showToast(
        `💎 $${netVal.toFixed(2)} Net USDT Royalty settled on-chain! Tx: ${txRes.txHash.slice(0, 12)}…`
      );
      onChainUpdated?.();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'On-chain royalty claim failed.');
    } finally {
      setIsClaimingRoyalty(false);
    }
  };

  const handleClaimFastTrack = async (milestoneId: string) => {
    if (!firebaseUser) {
      showError('Please connect your wallet or sign in first to claim your Fast-Track bonus.');
      return;
    }
    setClaimingSprintId(milestoneId);
    try {
      const claim = await claimRewardInDatabase(firebaseUser, {
        claimType: 'fast_track',
        targetId: milestoneId,
        walletAddress,
      });
      showToast(`⚡ ${claim.rankTitle} claimed successfully! Bonus tokens have been added to your locked balance.`);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Fast-Track claim failed.');
    } finally {
      setClaimingSprintId(null);
    }
  };

  const displayedTiers = evaluatedTiers.filter((t) => {
    if (activeFilter === 'achieved') return t.status === 'claimed' || t.status === 'claimable';
    if (activeFilter === 'upcoming') return t.status === 'in_progress' || t.status === 'locked';
    return true;
  });

  const totalRewardsPaidUSD = userStatus.claimLogs.reduce((s, c) => s + (c.rewardValueUSD || 0), 0);

  return (
    <div className="flex-1 p-3.5 sm:p-5 pb-8 overflow-y-auto space-y-3.5 max-w-5xl mx-auto w-full">
      {/* Top Header Card */}
      <div className="bg-[#0b1f31] border border-[#1d3a4c] rounded-2xl p-4 shadow-sm relative overflow-hidden">
        <div className="absolute top-0 right-0 w-56 h-56 bg-[#ffd700]/5 rounded-full blur-2xl pointer-events-none" />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 relative z-10">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xl">💼</span>
              <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight leading-tight">
                Rank Leadership Salary & Rewards
              </h1>
              <span className="inline-flex items-center text-[10px] font-semibold bg-[#34e0a1]/15 text-[#34e0a1] border border-[#34e0a1]/30 px-2 py-0.5 rounded-full">
                Live PostgreSQL Rules
              </span>
            </div>
            <p className="text-xs text-[#8fb0b8] mt-1 leading-snug">
              Rank rewards operate as a recurring Monthly Salary system — your 1st salary unlocks{adminSettings.instantFirstSalaryOnAchieve ? ' immediately upon rank achievement' : ''}, and requires maintaining {maintenancePercent}% monthly business volume thereafter.
            </p>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto shrink-0 flex-wrap">
            {!walletConnected ? (
              <button
                type="button"
                onClick={onToggleWallet}
                className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-[#0b7f86] text-white hover:brightness-110 transition-all cursor-pointer"
              >
                Connect Wallet
              </button>
            ) : canClaimSalaryNow && activeRank ? (
              <button
                type="button"
                onClick={() => void handleClaimSalary(activeRank, nextSalaryCycle)}
                disabled={isClaimingSalary}
                className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-gradient-to-r from-[#ffd700] to-[#34e0a1] text-[#04202a] hover:brightness-110 active:scale-95 shadow transition-all cursor-pointer inline-flex items-center gap-1"
              >
                {isClaimingSalary
                  ? 'Processing…'
                  : `⚡ Claim Month ${nextSalaryCycle} ($${(activeRank.monthlySalaryUSD || activeRank.cashRewardUSD).toLocaleString()})`}
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenBuy}
                className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-[#0b7f86] text-white hover:brightness-110 transition-all cursor-pointer"
              >
                Buy uBTC
              </button>
            )}
          </div>
        </div>

        {celebrationMsg && (
          <div className="mt-3 p-2.5 rounded-xl bg-[#34e0a1]/15 border border-[#34e0a1]/40 text-[#34e0a1] text-xs font-medium">
            {celebrationMsg}
          </div>
        )}
        {errorMsg && (
          <div className="mt-3 p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-medium">
            ⚠️ {errorMsg}
          </div>
        )}
      </div>

      {/* LEADERSHIP SALARY HUB */}
      {activeRank && (
        <div className="bg-gradient-to-r from-[#072132] via-[#0b1f31] to-[#072132] border border-[#3ddbd0]/40 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1d3a4c]/70">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl bg-[#081826] border border-[#3ddbd0] grid place-items-center text-2xl shadow-inner shrink-0">
                {activeRank.badgeIcon}
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] uppercase font-bold text-[#3ddbd0] tracking-wider">
                    {isHighestUnlocked ? 'Active Leadership Salary' : 'Target Rank Progress'}
                  </span>
                  <span className="text-[10px] font-bold text-white bg-[#0b7f86] px-2 py-0.5 rounded-md">
                    Rank {activeRank.rankNumber}: {activeRank.rankTitle}
                  </span>
                </div>
                <div className="flex items-baseline gap-2 mt-0.5">
                  <span className="text-xl sm:text-2xl font-black text-white tabular-nums">
                    ${(activeRank.monthlySalaryUSD || activeRank.cashRewardUSD).toLocaleString()} USDT
                  </span>
                  <span className="text-xs text-[#8fb0b8]">/ Month</span>
                </div>
                {adminSettings.enablePhysicalGifts !== false && activeRank.giftTitle ? (
                  <span className="text-xs text-[#ffd700] font-medium block mt-0.5">
                    🎁 Luxury Gift: {activeRank.giftTitle} {activeRank.giftIcon}
                  </span>
                ) : null}
              </div>
            </div>

            <div className="bg-[#081826] p-3 rounded-xl border border-[#1d3a4c] flex flex-col justify-between sm:text-right shrink-0">
              <div>
                <span className="text-[10px] text-[#8fb0b8] block">Your Live PostgreSQL Stats</span>
                <span className="text-xs font-bold text-white block mt-0.5 tabular-nums">
                  {userDirects} Directs · ${userTeamVolume.toLocaleString()} Vol
                </span>
              </div>
              <div className="mt-1.5">
                {!isHighestUnlocked ? (
                  <span className="text-[10px] text-[#ffd700] bg-[#ffd700]/15 px-2 py-0.5 rounded font-bold border border-[#ffd700]/30">
                    Needs {activeRank.requiredDirects} Directs & ${activeRank.requiredTeamVolumeUSD.toLocaleString()} Vol
                  </span>
                ) : isMaintenanceMet ? (
                  <span className="text-[10px] text-[#34e0a1] bg-[#34e0a1]/15 px-2 py-0.5 rounded font-bold border border-[#34e0a1]/30">
                    ✓ {maintenancePercent}% Maintenance Met
                  </span>
                ) : (
                  <span className="text-[10px] text-[#ffd700] bg-[#ffd700]/15 px-2 py-0.5 rounded font-bold border border-[#ffd700]/30">
                    ⏳ Needs {maintenancePercent}% Maintenance
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* 3 Salary & Qualification Meters */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <div className="bg-[#081826] p-3 rounded-xl border border-[#3ddbd0]/40 flex flex-col justify-between">
              <div>
                <div className="flex justify-between items-center text-xs mb-1">
                  <span className="text-white font-semibold">{maintenancePercent}% Monthly Maintenance</span>
                  <span className="text-[#34e0a1] font-bold tabular-nums">
                    ${currentMonthMaintenanceVolume.toLocaleString()} / ${currentRankMaintenanceTarget.toLocaleString()}
                  </span>
                </div>
                <div className="h-1.5 bg-[#173246] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-[#0b7f86] to-[#34e0a1] rounded-full"
                    style={{
                      width: `${Math.min(
                        100,
                        currentRankMaintenanceTarget > 0
                          ? (currentMonthMaintenanceVolume / currentRankMaintenanceTarget) * 100
                          : 100
                      )}%`,
                    }}
                  />
                </div>
              </div>
              <div className="flex justify-between items-center text-[11px] text-[#8fb0b8] mt-2">
                <span className={`font-bold ${isMaintenanceMet ? 'text-[#34e0a1]' : 'text-[#ffd700]'}`}>
                  {currentRankMaintenanceTarget > 0
                    ? Math.min(100, Math.round((currentMonthMaintenanceVolume / currentRankMaintenanceTarget) * 100))
                    : 100}
                  % {isMaintenanceMet ? 'Qualified ✓' : 'In Progress'}
                </span>
                <span>Target ${currentRankMaintenanceTarget.toLocaleString()}</span>
              </div>
            </div>

            <div className="bg-[#081826] p-3 rounded-xl border border-[#1d3a4c] flex flex-col justify-between">
              <div>
                <div className="flex justify-between items-center text-xs mb-1">
                  <span className="text-[#8fb0b8]">Salary Cycle Status</span>
                  <span className={`text-xs font-bold ${canClaimSalaryNow ? 'text-[#34e0a1]' : 'text-[#ffd700]'}`}>
                    {!isHighestUnlocked
                      ? 'Rank Locked'
                      : !hasCyclesRemaining
                      ? 'Duration Complete'
                      : canClaimSalaryNow
                      ? 'Ready to Claim'
                      : 'Maintenance Pending'}
                  </span>
                </div>
                <div className="text-xs text-[#e6f4f5] font-medium mt-1">
                  Claimed Cycles: <b className="text-[#34e0a1]">{claimedCyclesForActive.length}</b>
                  {maxSalaryMonths > 0 ? ` / ${maxSalaryMonths} mo` : ' (Lifetime)'}
                </div>
                <div className="text-xs text-[#e6f4f5] font-medium mt-0.5">
                  Next Cycle:{' '}
                  <b className="text-[#ffd700]">
                    {hasCyclesRemaining
                      ? `Month ${nextSalaryCycle} ($${(activeRank.monthlySalaryUSD || activeRank.cashRewardUSD).toLocaleString()})`
                      : 'Completed'}
                  </b>
                </div>
              </div>
              <div className="mt-2 pt-2 border-t border-[#1d3a4c]/50 flex justify-between items-center">
                <span className="text-[10px] text-[#8fb0b8]">PostgreSQL Verified</span>
                {canClaimSalaryNow && (
                  <button
                    type="button"
                    onClick={() => void handleClaimSalary(activeRank, nextSalaryCycle)}
                    disabled={isClaimingSalary}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-[#34e0a1] text-[#04202a] hover:brightness-110 cursor-pointer"
                  >
                    {isClaimingSalary ? 'Claiming…' : 'Claim Now'}
                  </button>
                )}
              </div>
            </div>

            <div className="bg-[#081826] p-3 rounded-xl border border-[#1d3a4c] flex flex-col justify-between">
              <div>
                <div className="flex justify-between items-center text-xs mb-1">
                  <span className="text-[#8fb0b8]">Next Rank Target</span>
                  <span className="text-[#ffd700] font-bold">
                    {nextRank.badgeIcon} {nextRank.rankTitle}
                  </span>
                </div>
                <div className="text-xs text-white font-bold mt-1">
                  Salary:{' '}
                  <span className="text-[#34e0a1]">
                    ${(nextRank.monthlySalaryUSD || nextRank.cashRewardUSD).toLocaleString()} USDT/mo
                  </span>
                </div>
                {adminSettings.enablePhysicalGifts !== false && nextRank.giftTitle && (
                  <span className="text-[10px] text-[#8fb0b8] block mt-0.5">
                    Gift: {nextRank.giftTitle} {nextRank.giftIcon}
                  </span>
                )}
              </div>
              <div className="flex justify-between items-center text-[10px] text-[#8fb0b8] mt-2 pt-1 border-t border-[#1d3a4c]/50">
                <span>
                  {nextRank.requiredDirects} Directs · ${nextRank.requiredTeamVolumeUSD.toLocaleString()}
                </span>
                <span className="text-[#3ddbd0]">{nextRank.progressPercent}%</span>
              </div>
            </div>
          </div>

          {/* Weaker Leg Breakdown */}
          <div className="bg-[#081826] p-3.5 rounded-xl border border-[#1d3a4c] space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-[#1d3a4c]/60">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold text-white">⚖️ Weaker Leg Monthly Breakdown</span>
                  {enforceWeakerLeg ? (
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded font-bold border ${
                        isWeakerLegMet
                          ? 'bg-[#34e0a1]/15 text-[#34e0a1] border-[#34e0a1]/30'
                          : 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                      }`}
                    >
                      {isWeakerLegMet
                        ? `✓ Weaker Side Met (${weakerLegMinPercent}%+)`
                        : `⚠️ Needs $${(weakerLegMinRequiredUSD - monthlyWeakerSideTotal).toLocaleString()} more in Weaker Legs`}
                    </span>
                  ) : (
                    <span className="text-[10px] px-2 py-0.5 rounded bg-[#173246] text-[#8fb0b8]">
                      Weaker Leg Rule Off
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#8fb0b8] mt-0.5">
                  {enforceWeakerLeg
                    ? `Power Leg (Leg A) counts up to a max of ${powerLegMaxPercent}% ($${powerLegMaxCapUSD.toLocaleString()}); Weaker Legs (Leg B + Others) must contribute at least ${weakerLegMinPercent}% ($${weakerLegMinRequiredUSD.toLocaleString()}).`
                    : 'Weaker leg restriction is disabled — total monthly volume counts toward maintenance.'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              <div className="bg-[#0b1f31] p-2.5 rounded-lg border border-[#1d3a4c]">
                <div className="flex justify-between items-center text-[11px]">
                  <span className="text-[#8fb0b8]">Leg A (Power)</span>
                  <span className="text-[10px] text-[#3ddbd0]">
                    {enforceWeakerLeg ? `Max ${powerLegMaxPercent}%` : 'Uncapped'}
                  </span>
                </div>
                <div className="text-sm font-bold text-white tabular-nums mt-1">
                  ${effectivePowerLegCounted.toLocaleString()}
                </div>
              </div>
              <div className="bg-[#0b1f31] p-2.5 rounded-lg border border-[#1d3a4c]">
                <div className="flex justify-between items-center text-[11px]">
                  <span className="text-[#8fb0b8]">Leg B (2nd Leg)</span>
                  <span className="text-[10px] text-[#34e0a1]">Weaker Side</span>
                </div>
                <div className="text-sm font-bold text-[#34e0a1] tabular-nums mt-1">
                  ${monthlyLegBVolume.toLocaleString()}
                </div>
              </div>
              <div className="bg-[#0b1f31] p-2.5 rounded-lg border border-[#1d3a4c]">
                <div className="flex justify-between items-center text-[11px]">
                  <span className="text-white">Weaker Legs Total</span>
                  <span className="text-[10px] text-[#8fb0b8]">Raw: ${rawMonthlyTotalVolume.toLocaleString()}</span>
                </div>
                <div className="text-sm font-bold text-[#34e0a1] tabular-nums mt-1">
                  ${monthlyWeakerSideTotal.toLocaleString()}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Global Presale Royalty Pool Banner */}
      <div className="bg-gradient-to-r from-[#082233] via-[#0b1f31] to-[#082233] border border-[#3ddbd0]/30 rounded-2xl p-4 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-[#3ddbd0]/15 text-[#3ddbd0] font-black text-base grid place-items-center border border-[#3ddbd0]/30 shrink-0">
              🌐
            </span>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white leading-tight">
                Global {adminSettings.globalPresaleRoyaltyPoolPercent}% Presale Royalty Pool
              </h3>
              <p className="text-[11px] text-[#8fb0b8] leading-tight mt-0.5">
                Continuous profit share from presale turnover in addition to monthly leadership salary
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleClaimRoyalty()}
            disabled={claimableRoyaltyPool < 10 || isClaimingRoyalty}
            title="Min $10 USDT on-chain payout · 5% Admin Fee"
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all shadow cursor-pointer inline-flex items-center gap-1.5 self-start sm:self-auto shrink-0 ${
              claimableRoyaltyPool >= 10
                ? 'bg-gradient-to-r from-[#0b7f86] to-[#34e0a1] text-white hover:brightness-110 active:scale-95'
                : 'bg-[#173246] text-[#8fb0b8] opacity-60 cursor-not-allowed'
            }`}
          >
            {isClaimingRoyalty
              ? 'Claiming…'
              : claimableRoyaltyPool >= 10
              ? `⚡ Claim Royalty ($${(claimableRoyaltyPool * 0.95).toFixed(2)} Net)`
              : `⚡ Min $10 ($${claimableRoyaltyPool.toFixed(2)} Ready)`}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div className="bg-[#081826] p-2.5 rounded-xl border border-[#1d3a4c] text-center">
            <span className="text-[10px] text-[#8fb0b8] block">Presale Turnover</span>
            <span className="text-sm font-bold text-white block mt-0.5 tabular-nums">
              ${userStatus.totalPresaleTurnoverUSD.toLocaleString()}
            </span>
            <span className="text-[10px] text-[#34e0a1] block mt-0.5">
              {adminSettings.globalPresaleRoyaltyPoolPercent}% Pool Share
            </span>
          </div>
          <div className="bg-[#081826] p-2.5 rounded-xl border border-[#1d3a4c] text-center">
            <span className="text-[10px] text-[#8fb0b8] block">Your Allocation</span>
            <span className="text-sm font-bold text-[#3ddbd0] block mt-0.5">{poolSharePercent}% Share</span>
            <span className="text-[10px] text-[#8fb0b8] block mt-0.5">
              {isHighestUnlocked ? activeRank?.rankTitle : 'Rank Locked'}
            </span>
          </div>
          <div className="bg-[#081826] p-2.5 rounded-xl border border-[#1d3a4c] text-center">
            <span className="text-[10px] text-[#8fb0b8] block">Claimable Royalty</span>
            <span className="text-sm font-bold text-[#34e0a1] block mt-0.5 tabular-nums">
              ${claimableRoyaltyPool.toFixed(2)}
            </span>
            <span className="text-[10px] text-[#ffd700] block mt-0.5">PostgreSQL Live</span>
          </div>
          <div className="bg-[#081826] p-2.5 rounded-xl border border-[#1d3a4c] text-center">
            <span className="text-[10px] text-[#8fb0b8] block">Next Tier Share</span>
            <span className="text-sm font-bold text-white block mt-0.5">
              {nextRank?.globalPoolSharePercent ?? 0}% Share
            </span>
            <span className="text-[10px] text-[#3ddbd0] block mt-0.5">{nextRank?.rankTitle}</span>
          </div>
        </div>
      </div>

      {/* Fast-Track Token Sprints & Celebrity Club (Live PostgreSQL Rules) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <div className="lg:col-span-2 bg-[#0b1f31] border border-[#1d3a4c] rounded-2xl p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-[#1d3a4c]/70">
            <div>
              <h3 className="text-sm font-bold text-white leading-tight flex items-center gap-1.5">
                <span>⚡</span>
                <span>Fast-Track Token Sprints (1.5M uBTC Bonus Pool)</span>
              </h3>
              <p className="text-[11px] text-[#8fb0b8] mt-0.5">
                Completing sprints awards extra uBTC bonus tokens that unlock at Exchange Listing
              </p>
            </div>
            <span className="text-[10px] font-semibold text-[#ffd700] font-mono shrink-0">
              Max +{fastTrackMilestones.reduce((s, m) => s + m.rewardTokensUBTC, 0).toLocaleString()} uBTC
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {fastTrackMilestones.map((m) => {
              const isClaimed = claimedRefKeys.has(`ft:${m.id}`);
              const isEligible = userDirects >= m.requiredDirects && userTeamVolume >= m.requiredVolumeUSD;
              return (
                <div
                  key={m.id}
                  className={`p-3 rounded-xl border flex flex-col justify-between gap-2 ${
                    isClaimed
                      ? 'bg-[#081826] border-[#34e0a1]/40'
                      : isEligible
                      ? 'bg-[#0e2436] border-[#ffd700]/45'
                      : 'bg-[#081826] border-[#1d3a4c]'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold text-white">{m.label}</span>
                      <span className="text-[#3ddbd0] font-mono">{m.windowDays}d Window</span>
                    </div>
                    <div className="text-base font-black text-[#ffd700] tabular-nums mt-1">
                      +{m.rewardTokensUBTC.toLocaleString('en-US')} uBTC
                    </div>
                    <div className="text-[11px] text-[#8fb0b8] mt-1 tabular-nums">
                      {m.requiredDirects} Directs · ${m.requiredVolumeUSD.toLocaleString('en-US')} Vol
                    </div>
                  </div>

                  <div className="pt-2 border-t border-[#1d3a4c]/60">
                    {isClaimed ? (
                      <span className="text-[11px] font-semibold text-[#34e0a1] block">✓ Claimed (Listing Lock)</span>
                    ) : isEligible ? (
                      <button
                        type="button"
                        disabled={claimingSprintId === m.id}
                        onClick={() => void handleClaimFastTrack(m.id)}
                        className="w-full py-1.5 px-2.5 rounded-lg text-[11px] font-bold bg-[#ffd700] text-[#04202a] hover:brightness-110 transition-all cursor-pointer"
                      >
                        {claimingSprintId === m.id ? 'Claiming…' : `Claim +${m.rewardTokensUBTC} uBTC`}
                      </button>
                    ) : (
                      <span className="text-[11px] text-[#8fb0b8] block tabular-nums">
                        Locked · {userDirects}/{m.requiredDirects} Directs
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {celebrityClub.enabled && (
          <div className="bg-gradient-to-br from-[#12263a] via-[#0b1f31] to-[#081826] border border-[#ffd700]/40 rounded-2xl p-4 flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#1d3a4c]/70">
                <h3 className="text-sm font-bold text-[#ffd700] leading-tight flex items-center gap-1.5">
                  <span>🌟</span>
                  <span>Founding {celebrityClub.maxSlots} Club</span>
                </h3>
                <span className="text-[11px] font-bold text-white font-mono tabular-nums">
                  {celebrityClub.filledSlots} / {celebrityClub.maxSlots} Slots
                </span>
              </div>
              <p className="text-[11px] text-[#8fb0b8] mt-2 leading-relaxed">
                The top <b>{celebrityClub.maxSlots} leaders</b> equally share{' '}
                <b className="text-[#34e0a1]">{celebrityClub.turnoverPoolPercent}% of the Global Presale Turnover Pool</b>!
              </p>
            </div>

            <div className="space-y-1.5 bg-[#081826] p-2.5 rounded-xl border border-[#1d3a4c] text-[11px]">
              <div className="flex justify-between">
                <span className="text-[#8fb0b8]">Hold Req:</span>
                <b className="text-white tabular-nums">{celebrityClub.minHoldingUBTC}+ uBTC</b>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8fb0b8]">Multi-Leg Business:</span>
                <b className="text-[#3ddbd0] tabular-nums">${celebrityClub.minBusinessUSD.toLocaleString('en-US')}+ Vol</b>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8fb0b8]">Pool Share:</span>
                <b className="text-[#34e0a1]">{celebrityClub.turnoverPoolPercent}% Equal Split</b>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] pt-1">
              <span className="text-[#8fb0b8]">Status:</span>
              {effectiveTokensHeld >= celebrityClub.minHoldingUBTC && userTeamVolume >= celebrityClub.minBusinessUSD ? (
                <span className="font-bold text-[#34e0a1]">✓ Eligible for Slot</span>
              ) : (
                <span className="font-semibold text-[#ffd700]">In Progress</span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Filter Tabs & Ratio Rule Strip */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-[#0b1f31] p-1.5 rounded-2xl border border-[#1d3a4c]">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setActiveFilter('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              activeFilter === 'all' ? 'bg-[#0b7f86] text-white shadow-sm' : 'text-[#8fb0b8] hover:text-white'
            }`}
          >
            All Ranks ({evaluatedTiers.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveFilter('achieved')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              activeFilter === 'achieved' ? 'bg-[#0b7f86] text-white shadow-sm' : 'text-[#8fb0b8] hover:text-white'
            }`}
          >
            Unlocked ({unlockedCount})
          </button>
          <button
            type="button"
            onClick={() => setActiveFilter('upcoming')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              activeFilter === 'upcoming' ? 'bg-[#0b7f86] text-white shadow-sm' : 'text-[#8fb0b8] hover:text-white'
            }`}
          >
            Upcoming ({evaluatedTiers.length - unlockedCount})
          </button>
        </div>

        <div className="flex items-center gap-2 px-2 py-1 text-xs text-[#8fb0b8]">
          <span>
            Ratio Rule:{' '}
            <b className="text-[#3ddbd0] font-semibold">
              {legRatio.legAPercent}:{legRatio.legBPercent}:{legRatio.otherLegsPercent}
            </b>
          </span>
        </div>
      </div>

      {/* Rank Tiers Cards */}
      <div className="space-y-2.5">
        {displayedTiers.map((tier) => {
          const isCurrent = activeRank?.id === tier.id;
          const tierSalary = tier.monthlySalaryUSD || tier.cashRewardUSD;
          const tierMaintenance = Math.round(tier.requiredTeamVolumeUSD * (maintenancePercent / 100));

          return (
            <div
              key={tier.id}
              className={`rounded-2xl p-3.5 sm:p-4 transition-all border ${
                isCurrent
                  ? 'bg-gradient-to-r from-[#0b273b] to-[#071927] border-[#3ddbd0] shadow-md ring-1 ring-[#3ddbd0]/40'
                  : tier.status === 'claimed'
                  ? 'bg-[#0b1f31] border-[#1d3a4c]'
                  : tier.status === 'in_progress'
                  ? 'bg-[#0e2436] border-[#ffd700]/50 shadow-sm'
                  : 'bg-[#081826] border-[#162f42] opacity-85'
              }`}
            >
              <div className="flex items-center justify-between gap-3 pb-2.5 border-b border-[#1d3a4c]/50">
                <div className="flex items-center gap-2.5">
                  <div
                    className="w-10 h-10 rounded-xl grid place-items-center text-xl shrink-0 border"
                    style={{
                      backgroundColor: `${tier.badgeColor}20`,
                      borderColor: `${tier.badgeColor}55`,
                    }}
                  >
                    {tier.badgeIcon}
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] font-semibold text-[#8fb0b8] bg-[#081826] px-1.5 py-0.5 rounded border border-[#1d3a4c]">
                      Rank {tier.rankNumber}
                    </span>
                    <h4 className="text-sm sm:text-base font-bold text-white leading-tight">{tier.rankTitle}</h4>
                    {tier.globalPoolSharePercent > 0 && (
                      <span className="text-[10px] font-semibold bg-[#3ddbd0]/15 text-[#3ddbd0] border border-[#3ddbd0]/30 px-1.5 py-0.5 rounded-full">
                        +{tier.globalPoolSharePercent}% Royalty
                      </span>
                    )}
                  </div>
                </div>

                <div className="shrink-0">
                  {tier.status === 'claimed' ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#34e0a1] bg-[#34e0a1]/15 px-2.5 py-1 rounded-lg border border-[#34e0a1]/30">
                      ✓ Month 1 Claimed
                    </span>
                  ) : tier.status === 'claimable' ? (
                    <button
                      type="button"
                      onClick={() => void handleClaimSalary(tier, 1)}
                      disabled={isClaimingSalary}
                      className="px-3 py-1 rounded-xl text-xs font-bold bg-gradient-to-r from-[#ffd700] to-[#34e0a1] text-[#04202a] hover:brightness-110 active:scale-95 shadow transition-all cursor-pointer"
                    >
                      {isClaimingSalary ? 'Claiming…' : `⚡ Claim $${tierSalary.toLocaleString()}`}
                    </button>
                  ) : tier.status === 'in_progress' ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#ffd700] bg-[#ffd700]/15 px-2.5 py-1 rounded-lg border border-[#ffd700]/30">
                      ⏳ {tier.progressPercent}% Progress
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] text-[#8fb0b8] bg-[#081826] px-2.5 py-1 rounded-lg border border-[#1d3a4c]">
                      🔒 Locked
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 py-2 text-xs">
                <div className="bg-[#081826] p-2 rounded-lg border border-[#1d3a4c]/60">
                  <span className="text-[10px] text-[#8fb0b8] block">Direct Referrals</span>
                  <span className="text-xs font-semibold text-white block mt-0.5 tabular-nums">
                    {tier.requiredDirects} Directs
                  </span>
                </div>
                <div className="bg-[#081826] p-2 rounded-lg border border-[#1d3a4c]/60">
                  <span className="text-[10px] text-[#8fb0b8] block">Team Volume Target</span>
                  <span className="text-xs font-semibold text-[#3ddbd0] block mt-0.5 tabular-nums">
                    ${tier.requiredTeamVolumeUSD.toLocaleString()}
                  </span>
                </div>
                <div className="bg-[#081826] p-2 rounded-lg border border-[#1d3a4c]/60">
                  <span className="text-[10px] text-[#8fb0b8] block">Monthly Maintenance</span>
                  <span className="text-xs font-semibold text-[#ffd700] block mt-0.5 tabular-nums">
                    {maintenancePercent}% (${tierMaintenance.toLocaleString()}/mo)
                  </span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 pt-2 border-t border-[#1d3a4c]/40 text-xs">
                {adminSettings.enablePhysicalGifts !== false && tier.giftTitle ? (
                  <div className="flex items-center gap-1.5 text-[#e6f4f5]">
                    {tier.giftIcon && <span className="text-base">{tier.giftIcon}</span>}
                    <span className="text-xs text-[#8fb0b8]">Gift:</span>
                    <span className="text-xs text-white font-medium truncate max-w-xs">{tier.giftTitle}</span>
                  </div>
                ) : (
                  <span className="text-[11px] font-medium text-[#3ddbd0]">
                    💼 Tier {tier.rankNumber} (100% Salary Model)
                  </span>
                )}

                <div className="flex items-center gap-1.5 self-end sm:self-auto">
                  <span className="text-[11px] text-[#8fb0b8]">Monthly Salary:</span>
                  <span className="text-xs font-black text-[#34e0a1] tabular-nums">
                    ${tierSalary.toLocaleString()} USDT / Month
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Claim History Log from PostgreSQL */}
      <div className="bg-[#0b1f31] border border-[#1d3a4c] rounded-2xl p-4">
        <div className="flex justify-between items-center mb-2.5">
          <h4 className="text-xs sm:text-sm font-bold text-white flex items-center gap-1.5">
            <span>📜</span>
            <span>PostgreSQL Salary & Milestone Claims Log</span>
          </h4>
          <span className="text-xs text-[#34e0a1] font-semibold tabular-nums">
            Total Claimed: ${totalRewardsPaidUSD.toLocaleString()} USDT
          </span>
        </div>

        {userStatus.claimLogs.length === 0 ? (
          <div className="p-4 rounded-xl bg-[#081826] border border-[#1d3a4c] text-center text-xs text-[#8fb0b8]">
            No rank salary or fast-track claims have been recorded yet. Completed milestone claims will be saved to PostgreSQL here.
          </div>
        ) : (
          <div className="space-y-2">
            {userStatus.claimLogs.map((log) => (
              <div
                key={log.id}
                className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#081826] border border-[#1d3a4c] text-xs"
              >
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg bg-[#34e0a1]/15 text-[#34e0a1] text-xs grid place-items-center font-bold shrink-0">
                    ✓
                  </span>
                  <div>
                    <span className="text-white font-semibold block leading-tight">{log.rankTitle}</span>
                    <span className="text-[11px] text-[#8fb0b8] block leading-tight mt-0.5">
                      {log.rewardDescription}
                    </span>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <span className="text-xs font-bold text-[#34e0a1] block tabular-nums">
                    {log.tokensUBTC && log.tokensUBTC > 0
                      ? `+${log.tokensUBTC.toLocaleString()} uBTC`
                      : `+$${log.rewardValueUSD.toLocaleString()} USDT`}
                  </span>
                  <span className="text-[10px] text-[#8fb0b8] block mt-0.5">{log.date.split(' ')[0]}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
