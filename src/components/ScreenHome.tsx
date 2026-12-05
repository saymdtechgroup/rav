import React, { useState, useEffect } from 'react';
import { Coin3D } from './Coin3D';
import {
  MLMDownlineMember,
  PHASES,
  PresaleGlobalConfig,
  PublicPresaleStats,
  RewardGlobalConfig,
  ScreenId,
  SellPlan,
  UserProfile,
  UserRewardsStatus,
} from '../types/presale';
import { DEFAULT_REWARD_CONFIG } from '../data/rewardDefaults';
import { getActiveWalletProvider } from '../lib/walletProviders';
import {
  executeClaimEliteBonusOnChain,
  LIVE_CONTRACT_DEFAULTS,
  type UserRouterOnChainState,
} from '../lib/bscMonitor';

import type { SwapModalTab } from './SwapVaultModal';

interface ScreenHomeProps {
  curPhase: number;
  walletConnected: boolean;
  walletAddress: string;
  connectedWalletName?: string;
  bnbBalance?: number;
  ubtcOnChainBalance?: number;
  routerState?: UserRouterOnChainState | null;
  onToggleWallet: () => void;
  sellPlan: SellPlan;
  usdtBalance?: number;
  zusdBalance?: number;
  userProfile: UserProfile;
  publicStats?: PublicPresaleStats | null;
  mlmMembers?: MLMDownlineMember[];
  mlmClaimableUSD?: number;
  rewardsStatus?: UserRewardsStatus | null;
  rewardConfig?: RewardGlobalConfig;
  globalConfig?: PresaleGlobalConfig;
  onChainUpdated?: () => void;
  onNavigate: (screen: ScreenId) => void;
  onOpenBuy: () => void;
  onOpenPlan: () => void;
  onOpenSwapVault?: (tab?: SwapModalTab) => void;
}

export const ScreenHome: React.FC<ScreenHomeProps> = ({
  curPhase,
  walletConnected,
  walletAddress,
  connectedWalletName = '',
  bnbBalance = 0,
  ubtcOnChainBalance = 0,
  routerState = null,
  onToggleWallet,
  sellPlan,
  usdtBalance = 0,
  zusdBalance = 0,
  userProfile,
  publicStats = null,
  mlmMembers = [],
  mlmClaimableUSD = 0,
  rewardsStatus = null,
  rewardConfig = DEFAULT_REWARD_CONFIG,
  globalConfig,
  onChainUpdated,
  onNavigate,
  onOpenBuy,
  onOpenPlan,
  onOpenSwapVault,
}) => {
  const [hideBalance, setHideBalance] = useState(false);
  const [timeIndex, setTimeIndex] = useState(0);
  const [claimingBonus, setClaimingBonus] = useState(false);
  const [bonusStatusMsg, setBonusStatusMsg] = useState<{ text: string; isError: boolean } | null>(null);

  const effectiveBonusUBTC = routerState?.loaded
    ? routerState.lockedBonusUBTC
    : sellPlan.bonusTokensLocked || 0;

  const handleClaimEliteBonus = async () => {
    if (!walletConnected) {
      onToggleWallet();
      return;
    }
    setClaimingBonus(true);
    setBonusStatusMsg(null);
    try {
      const res = await executeClaimEliteBonusOnChain({
        chainId: globalConfig?.chainId || 56,
        presaleContract: globalConfig?.presaleContract || LIVE_CONTRACT_DEFAULTS.presaleContract,
      });
      setBonusStatusMsg({
        text: `✓ Claimed ${res.amountUBTC.toLocaleString('en-US')} Elite Bonus uBTC on-chain! Tx: ${res.txHash.slice(0, 12)}…`,
        isError: false,
      });
      onChainUpdated?.();
    } catch (err) {
      setBonusStatusMsg({
        text: err instanceof Error ? err.message : 'Unable to claim Elite Bonus uBTC.',
        isError: true,
      });
    } finally {
      setClaimingBonus(false);
    }
  };

  // Greeting by hour
  const [greeting, setGreeting] = useState('Good evening');
  useEffect(() => {
    const hr = new Date().getHours();
    setGreeting(hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening');
  }, []);

  // Points on projected chart
  const chartPoints = [
    { label: 'P1', price: 0.5, cx: 10, cy: 100 },
    { label: 'P2', price: 2.5, cx: 75, cy: 86 },
    { label: 'P3', price: 12.5, cx: 140, cy: 58 },
    { label: 'P4', price: 62.5, cx: 205, cy: 32 },
    { label: '$312.5', price: 312.5, cx: 285, cy: 14 },
  ];

  const currentPoint = chartPoints[timeIndex];
  const projectedBalance = sellPlan.tokensHeld * currentPoint.price;
  const pctGain = Math.round((currentPoint.price / 0.5 - 1) * 100);

  const getPhaseStatus = (i: number) => {
    if (i < curPhase) return 'done';
    if (i === curPhase) return 'live';
    return 'lock';
  };

  const formatRaiseCompact = (usd: number) => {
    if (usd <= 0) return '$0';
    if (usd >= 1e9) return `$${(usd / 1e9).toFixed(2).replace(/\.00$/, '')}B`;
    if (usd >= 1e6) return `$${(usd / 1e6).toFixed(2).replace(/\.00$/, '')}M`;
    if (usd >= 1e3) return `$${(usd / 1e3).toFixed(1).replace(/\.0$/, '')}K`;
    return `$${usd.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  };

  const activePhaseIdx = Math.min(Math.max(0, curPhase), 3);
  const activePhase = PHASES[activePhaseIdx];
  const activePhaseSummary = publicStats?.phaseSummaries?.[activePhaseIdx];
  const activePhaseRaisedUSD = activePhaseSummary?.raisedUSD || 0;
  const activePhaseCapUBTC = activePhaseSummary?.companyCapUBTC || activePhase.tokensAllocated;
  const activePhaseTokensSold = activePhaseSummary?.tokensSold || 0;
  const activePhaseTokensLeft =
    activePhaseSummary?.remainingSupplyUBTC ?? Math.max(0, activePhaseCapUBTC - activePhaseTokensSold);
  const activePhaseQueued = activePhaseSummary?.queuedTokens || 0;
  const rawPctSold =
    activePhaseCapUBTC > 0
      ? (activePhaseTokensSold / activePhaseCapUBTC) * 100
      : activePhase.maxRaise > 0
      ? (activePhaseRaisedUSD / activePhase.maxRaise) * 100
      : 0;
  const pctSold = Math.min(100, rawPctSold > 0 && rawPctSold < 1 ? Number(rawPctSold.toFixed(2)) : Math.round(rawPctSold));

  // Live FIFO queue snapshot (tracks active phase, or Phase 2 if Phase 1 has 0 queued and Phase 2 has queue)
  const fifoTargetPhaseId =
    curPhase > 3
      ? 1
      : (publicStats?.phaseSummaries?.[curPhase]?.queuedTokens || 0) > 0
      ? curPhase
      : curPhase === 0 && (publicStats?.phaseSummaries?.[1]?.queuedTokens || 0) > 0
      ? 1
      : curPhase;
  const fifoPhaseMeta = PHASES[Math.min(3, fifoTargetPhaseId)];
  const fifoSummary = publicStats?.phaseSummaries?.[fifoTargetPhaseId];
  const fifoTokensOnSale = fifoSummary?.queuedTokens || 0;
  const fifoQueueValueUSD = fifoTokensOnSale * fifoPhaseMeta.price;
  const userFifoOrder =
    fifoSummary?.fifoOrders?.find((o) => o.isUser && o.status !== 'filled') ||
    fifoSummary?.fifoOrders?.find((o) => o.isUser);
  const userFifoTokensAhead = userFifoOrder
    ? (fifoSummary?.fifoOrders || [])
        .filter((o) => o.orderNumber < userFifoOrder.orderNumber)
        .reduce((s, o) => s + Math.max(0, o.amount - (o.tokensFilled || 0)), 0)
    : routerState?.loaded && fifoTargetPhaseId < 4
    ? routerState.phases[fifoTargetPhaseId]?.tokensAhead || 0
    : 0;
  const routerPhaseQueued =
    routerState?.loaded && fifoTargetPhaseId < 4
      ? routerState.phases[fifoTargetPhaseId]?.initialInOrder || 0
      : 0;
  const userQueuedInFifoPhase = Math.max(
    routerPhaseQueued,
    fifoTargetPhaseId === 0
      ? sellPlan.sellLive || 0
      : fifoTargetPhaseId === 1
      ? sellPlan.sellPhase2 || 0
      : fifoTargetPhaseId === 2
      ? sellPlan.sellPhase3 || 0
      : sellPlan.sellPhase4 || 0
  );
  const userFifoSerial =
    userFifoOrder?.orderNumber ||
    (routerState?.loaded && fifoTargetPhaseId < 4 ? routerState.phases[fifoTargetPhaseId]?.serialNumber || 0 : 0);

  // Live MLM stats from PostgreSQL + On-Chain L1 Router claimable
  const routerOnChainClaimable = routerState?.loaded ? Math.max(0, routerState.claimableUSDT || 0) : 0;
  const mlmL1Members = mlmMembers.filter((m) => m.level === 1);
  const mlmL1IncomeUSD = Math.max(
    mlmL1Members.reduce((s, m) => s + (m.commissionEarnedUSD || 0), 0),
    routerOnChainClaimable
  );
  const mlmTotalIncomeUSD = Math.max(
    mlmMembers.reduce((s, m) => s + (m.commissionEarnedUSD || 0), 0) +
      (sellPlan.buybackRoyaltyEarnedUSD || 0),
    Number((routerOnChainClaimable + mlmClaimableUSD).toFixed(2))
  );
  const mlmClaimableTotalUSD = Number((mlmClaimableUSD + routerOnChainClaimable).toFixed(2));
  const mlmTotalTeamUniqueCount = new Set(mlmMembers.map((m) => m.wallet.trim().toLowerCase())).size;
  const mlmL1UniqueCount = new Set(mlmL1Members.map((m) => m.wallet.trim().toLowerCase())).size;
  const mlmActiveMembersCount = new Set(
    mlmMembers.filter((m) => m.status === 'active').map((m) => m.wallet.trim().toLowerCase())
  ).size;

  // Live Rank & Rewards evaluation from PostgreSQL
  const rDirects = rewardsStatus?.directsCount || 0;
  const rVolume = rewardsStatus?.teamVolumeUSD || 0;
  const rHeld = Math.max(rewardsStatus?.tokensHeld || 0, sellPlan.tokensHeld || 0);
  const rMinHold = rewardConfig.adminSettings?.minHoldingUBTCForRank || 0;
  const rTiers = rewardConfig.rankTiers || [];
  const unlockedRankTiers = rTiers.filter(
    (t) => rDirects >= t.requiredDirects && rVolume >= t.requiredTeamVolumeUSD && rHeld >= rMinHold
  );
  const highestUnlockedRank =
    unlockedRankTiers.length > 0 ? unlockedRankTiers[unlockedRankTiers.length - 1] : null;
  const nextRankTarget =
    rTiers.find(
      (t) => !(rDirects >= t.requiredDirects && rVolume >= t.requiredTeamVolumeUSD && rHeld >= rMinHold)
    ) || rTiers[rTiers.length - 1];
  const nextRankProgressPct = nextRankTarget
    ? Math.round(
        (((nextRankTarget.requiredDirects > 0
          ? Math.min(1, rDirects / nextRankTarget.requiredDirects)
          : 1) +
          (nextRankTarget.requiredTeamVolumeUSD > 0
            ? Math.min(1, rVolume / nextRankTarget.requiredTeamVolumeUSD)
            : 1)) /
          2) *
          100
      )
    : 0;
  const globalRoyaltyPercent = rewardConfig.adminSettings?.globalPresaleRoyaltyPoolPercent || 0;
  const accruedRoyaltyUSD = highestUnlockedRank
    ? Number(
        (
          (rewardsStatus?.totalPresaleTurnoverUSD || 0) *
          (globalRoyaltyPercent / 100) *
          ((highestUnlockedRank.globalPoolSharePercent || 0) / 100)
        ).toFixed(2)
      )
    : 0;
  const claimedRoyaltyUSD = (rewardsStatus?.claimLogs || [])
    .filter((c) => c.type === 'royalty')
    .reduce((s, c) => s + (c.rewardValueUSD || 0), 0);
  const claimableRoyaltyUSD = Math.max(0, Number((accruedRoyaltyUSD - claimedRoyaltyUSD).toFixed(2)));

  return (
    <div className="flex-1 p-4 sm:p-6 pb-8 overflow-y-auto space-y-4">
      {/* Top Profile & Wallet Bar */}
      <div className="hd flex items-center gap-3 bg-[#0f2536]/40 p-2.5 rounded-2xl border border-[#1d3a4c]/50">
        <button
          type="button"
          onClick={() => onNavigate('profile')}
          className="av text-inherit cursor-pointer"
          aria-label="My details"
        >
          {userProfile.name ? userProfile.name.charAt(0).toUpperCase() : 'I'}
        </button>

        <div className="flex-1 min-w-0">
          <small className="block text-xs text-[#8fb0b8]">
            Hello, {userProfile.name || 'Investor'}
          </small>
          <b className="text-base text-white font-display">{greeting}</b>
        </div>

        <button
          type="button"
          onClick={onToggleWallet}
          className="plus bg-[#0b7f86] hover:brightness-110 active:scale-95 text-white rounded-full py-2 px-4 font-semibold text-xs transition-all shadow-md cursor-pointer"
          title={connectedWalletName || 'Manage Web3 Wallet'}
        >
          {walletConnected
            ? `${walletAddress.slice(0, 6)}…${walletAddress.slice(-4)}`
            : 'Connect Wallet'}
        </button>
      </div>

      {/* WEB3 VALUATION & WALLET SYNC HUB */}
      <div className="bg-gradient-to-r from-[#072132] via-[#0b1f31] to-[#072132] border border-[#3ddbd0]/40 rounded-2xl p-3.5 sm:p-4 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-2.5 border-b border-[#1d3a4c]/60">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-lg bg-[#3ddbd0]/15 text-[#3ddbd0] text-base grid place-items-center border border-[#3ddbd0]/30 shrink-0">
              💎
            </span>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs sm:text-sm font-bold text-white leading-tight">
                  Live uBTC Valuation & Web3 Wallet Sync
                </span>
                <span className="text-[10px] bg-[#34e0a1]/20 text-[#34e0a1] border border-[#34e0a1]/40 px-1.5 py-0.2 rounded font-semibold">
                  100% Pegged zUSD
                </span>
              </div>
              <p className="text-[11px] text-[#8fb0b8] mt-0.5 leading-tight">
                Wallets display market rates after exchange listing; track live phase pricing and real dollar value here.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0">
            {onOpenSwapVault && (
              <button
                type="button"
                onClick={() => onOpenSwapVault('vault')}
                className="px-2.5 py-1 rounded-xl text-xs font-semibold bg-[#0b7f86] hover:brightness-110 text-white transition-all cursor-pointer whitespace-nowrap"
              >
                ⇄ Swap USDT/zUSD
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const provider = getActiveWalletProvider();
                if (provider) {
                  provider.request({
                    method: 'wallet_watchAsset',
                    params: {
                      type: 'ERC20',
                      options: {
                        address: globalConfig?.ubtcContract || LIVE_CONTRACT_DEFAULTS.ubtcContract,
                        symbol: 'uBTC',
                        decimals: 18,
                        image: 'https://cdn-icons-png.flaticon.com/512/2592/2592231.png',
                      },
                    } as unknown as Record<string, unknown>,
                  }).catch(() => {});
                } else if (onOpenSwapVault) {
                  onOpenSwapVault('wallet');
                }
              }}
              className="px-2.5 py-1 rounded-xl text-xs font-semibold bg-[#173246] hover:bg-[#1d3a4c] text-[#3ddbd0] border border-[#3ddbd0]/40 transition-all cursor-pointer whitespace-nowrap"
            >
              + Add uBTC to Wallet
            </button>
          </div>
        </div>

        {/* Stablecoin & Token Wallet Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#081826]/80 border border-[#1d3a4c] text-xs">
          <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
            <span className="text-[#8fb0b8]">
              BNB: <b className="text-white">{bnbBalance.toLocaleString('en-US', { maximumFractionDigits: 4 })}</b>
            </span>
            <span aria-hidden="true" className="text-[#1d3a4c]">|</span>
            <span className="text-[#8fb0b8]">
              USDT: <b className="text-white">{usdtBalance.toLocaleString('en-US', { maximumFractionDigits: 2 })}</b>
            </span>
            <span aria-hidden="true" className="text-[#1d3a4c]">|</span>
            <span className="text-[#3ddbd0]">
              zUSD: <b className="text-[#3ddbd0]">{zusdBalance.toLocaleString('en-US', { maximumFractionDigits: 2 })}</b>
            </span>
            <span aria-hidden="true" className="text-[#1d3a4c]">|</span>
            <span className="text-[#34e0a1]">
              uBTC Wallet:{' '}
              <b className="text-[#34e0a1]">
                {(walletConnected ? ubtcOnChainBalance : sellPlan.tokensHeld).toLocaleString('en-US')}
              </b>
            </span>
          </div>
          {onOpenSwapVault && (
            <button
              type="button"
              onClick={() => onOpenSwapVault('vault')}
              className="text-[11px] font-semibold text-[#3ddbd0] hover:underline cursor-pointer whitespace-nowrap"
            >
              BSC Wallet Info →
            </button>
          )}
        </div>

        {/* 3 Live Valuation Indicators */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {/* 1. Live Phase Rate in zUSD */}
          <div className="bg-[#081826] p-2.5 rounded-xl border border-[#1d3a4c]">
            <span className="text-[10px] text-[#8fb0b8] block">Live Phase Price</span>
            <div className="flex items-baseline gap-1 mt-0.5">
              <span className="text-base sm:text-lg font-black text-white tabular-nums">
                ${activePhase.price.toFixed(2)}
              </span>
              <span className="text-xs text-[#3ddbd0] font-semibold">USDT (BEP-20)</span>
            </div>
            <span className="text-[10px] text-[#34e0a1] block mt-0.5">
              Target Listing: $312.50
            </span>
          </div>

          {/* 2. Total uBTC Holdings & Real Value */}
          <div className="bg-[#081826] p-2.5 rounded-xl border border-[#3ddbd0]/40 flex flex-col justify-between">
            <div>
              <span className="text-[10px] text-[#8fb0b8] block">Your Holdings &amp; Live Dollar Value</span>
              <div className="flex items-baseline gap-1.5 mt-0.5 flex-wrap">
                <span className="text-base sm:text-lg font-black text-[#3ddbd0] tabular-nums">
                  {Math.max(sellPlan.tokensHeld, ubtcOnChainBalance).toLocaleString('en-US')} uBTC
                </span>
                {effectiveBonusUBTC > 0 && (
                  <span className="text-[11px] font-mono font-bold text-[#ffd700] tabular-nums">
                    +{effectiveBonusUBTC.toLocaleString('en-US')} Bonus
                  </span>
                )}
              </div>
              <span className="text-xs font-bold text-[#ffd700] tabular-nums block mt-0.5">
                ≈ ${(Math.max(sellPlan.tokensHeld, ubtcOnChainBalance) * activePhase.price).toLocaleString('en-US', { minimumFractionDigits: 2 })} USD Value
              </span>
            </div>
            {effectiveBonusUBTC > 0 && (
              <div className="mt-1.5 pt-1.5 border-t border-[#1d3a4c]/60 flex items-center justify-between gap-2">
                <span className="text-[10px] text-[#8fb0b8]">
                  {routerState?.listingBonusUnlocked ? 'Listing unlocked!' : 'Unlocks at Listing'}
                </span>
                {routerState?.listingBonusUnlocked && (
                  <button
                    type="button"
                    disabled={claimingBonus}
                    onClick={() => void handleClaimEliteBonus()}
                    className="px-2 py-0.5 rounded-lg bg-[#ffd700] text-[#04202a] text-[10px] font-bold hover:brightness-110 cursor-pointer disabled:opacity-50"
                  >
                    {claimingBonus ? 'Claiming…' : 'Claim +3% uBTC'}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 3. Security Warning Eliminator (Exact-Approval) */}
          <div className="bg-[#081826] p-2.5 rounded-xl border border-[#1d3a4c] flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-1 text-[11px] font-bold text-[#34e0a1]">
                <span>🛡️</span>
                <span>Safe Exact-Approval Active</span>
              </div>
              <p className="text-[10px] text-[#8fb0b8] mt-1 leading-tight">
                No scary "Unlimited Allowance" warning in MetaMask / Trust Wallet. Only the exact swap amount is authorized.
              </p>
            </div>
            <span className="text-[9px] text-[#3ddbd0] font-mono mt-1 block">
              EIP-2612 / Permit &amp; Exact Allowance Verified
            </span>
          </div>
        </div>

        {bonusStatusMsg && (
          <div
            className={`text-xs rounded-xl px-3 py-2 border font-mono ${
              bonusStatusMsg.isError
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                : 'bg-[#34e0a1]/15 border-[#34e0a1]/40 text-[#34e0a1]'
            }`}
          >
            {bonusStatusMsg.text}
          </div>
        )}
      </div>

      {/* Top Section: Balance Card & Active Phase Card (Side-by-Side on wide screens) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Total Balance Card */}
        <div className="card bg-[#0f2536] border border-[#1d3a4c] rounded-2xl p-4 sm:p-5 flex flex-col justify-between">
          <div>
            <div className="bt flex justify-between items-center text-[#8fb0b8] text-xs mb-1">
              <span className="flex items-center gap-2">
                Total Balance{' '}
                <button
                  type="button"
                  onClick={() => setHideBalance(!hideBalance)}
                  className="text-[#8fb0b8] hover:text-white transition-colors cursor-pointer"
                  aria-label="Hide or show balance"
                >
                  👁
                </button>
              </span>
              <span className="text-[#8fb0b8]">›</span>
            </div>

            <div className="row flex justify-between items-center gap-2">
              <div>
                <div className="amt text-3xl font-extrabold text-white font-display tracking-tight">
                  {hideBalance
                    ? '••••••'
                    : `$${projectedBalance.toLocaleString('en-US', {
                        minimumFractionDigits: 0,
                        maximumFractionDigits: 2,
                      })}`}
                </div>
                <div className="dl text-[#34e0a1] font-semibold text-xs mt-0.5">
                  {timeIndex === 0
                    ? 'Current phase price $0.50'
                    : `+${pctGain.toLocaleString('en-US')}% price vs Phase 1`}
                </div>
              </div>
              <Coin3D size={64} frontText="µB" backText="21M" style={{ margin: '0 6px 0 0' }} />
            </div>

            {/* SVG Area Chart */}
            <div className="my-2.5">
              <svg className="ch w-full h-auto block" viewBox="0 0 300 120" aria-hidden="true">
                <defs>
                  <linearGradient id="ga" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#3ddbd0" stopOpacity="0.45" />
                    <stop offset="1" stopColor="#3ddbd0" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path
                  d="M10,100 C40,98 50,92 75,88 S110,76 140,62 S180,40 205,30 S250,18 285,14 L285,120 L10,120Z"
                  fill="url(#ga)"
                />
                <path
                  d="M10,100 C40,98 50,92 75,88 S110,76 140,62 S180,40 205,30 S250,18 285,14"
                  fill="none"
                  stroke="#3ddbd0"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
                <circle
                  id="dot"
                  cx={currentPoint.cx}
                  cy={currentPoint.cy}
                  r="5"
                  fill="#fff"
                  stroke="#3ddbd0"
                  strokeWidth="3"
                  className="transition-all duration-300"
                />
              </svg>
            </div>

            {/* Chart timeline milestones buttons */}
            <div className="tf flex justify-between bg-[#0b1f31] rounded-xl p-1 gap-1">
              {chartPoints.map((pt, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setTimeIndex(idx)}
                  className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    timeIndex === idx
                      ? 'bg-[#0b7f86] text-white shadow'
                      : 'text-[#8fb0b8] hover:text-white'
                  }`}
                >
                  {pt.label}
                </button>
              ))}
            </div>
          </div>

          <p className="note text-xs text-[#8fb0b8] mt-2.5">
            Projected value of your{' '}
            <b className="text-[#e6f4f5]">{sellPlan.tokensHeld.toLocaleString('en-US')}</b> uBTC
            tokens at each price. Not guaranteed.
          </p>
        </div>

        {/* Active Phase Status Card */}
        <div className="card bg-[#0f2536] border border-[#1d3a4c] rounded-2xl p-4 sm:p-5 flex flex-col justify-between">
          {curPhase > 3 ? (
            <div>
              <div className="row flex justify-between items-center">
                <b className="text-base text-white font-display">Presale complete</b>
                <span className="pill done inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#3ddbd0]/20 text-[#3ddbd0]">
                  Closed
                </span>
              </div>
              <div className="bar h-2.5 bg-[#0b1f31] rounded-full overflow-hidden mt-3">
                <i className="block w-full h-full bg-gradient-to-r from-[#0b7f86] to-[#3ddbd0]" />
              </div>
              <div className="row flex justify-between text-xs text-[#8fb0b8] mt-2">
                <span>All 4 presale phases sold out (8M Fresh / 15M Vol)</span>
                <span className="text-[#34e0a1] font-semibold">Listing next</span>
              </div>
            </div>
          ) : (
            <div>
              <div className="row flex justify-between items-center">
                <div>
                  <span className="text-[11px] text-[#8fb0b8] block uppercase tracking-wide">Live Round</span>
                  <b className="text-lg text-white font-display">{activePhase.name}</b>
                </div>
                <span className="pill live inline-block px-3 py-1 rounded-full text-xs font-semibold bg-[#34e0a1]/15 text-[#34e0a1] border border-[#34e0a1]/30">
                  ● Live Now
                </span>
              </div>

              <div className="mt-4 p-3 bg-[#0b1f31] rounded-xl border border-[#1d3a4c]">
                <div className="flex justify-between items-center text-xs mb-1.5">
                  <span className="text-[#8fb0b8]">Round Progress</span>
                  <span className="text-white font-mono font-bold">{pctSold}% Sold</span>
                </div>
                <div className="bar h-2.5 bg-[#173246] rounded-full overflow-hidden">
                  <i
                    className="block h-full bg-gradient-to-r from-[#0b7f86] to-[#3ddbd0] transition-all duration-500"
                    style={{ width: `${activePhaseTokensSold > 0 ? Math.max(2, pctSold) : 0}%` }}
                  />
                </div>
                <div className="flex justify-between text-[11px] text-[#34e0a1] mt-1.5 font-mono tabular-nums font-semibold">
                  <span>{activePhaseTokensSold.toLocaleString('en-US')} uBTC Sold</span>
                  <span className="text-[#3ddbd0]">
                    {activePhaseTokensLeft.toLocaleString('en-US')} uBTC Left
                  </span>
                </div>
                <div className="flex justify-between text-[10px] text-[#8fb0b8] mt-1 font-mono tabular-nums">
                  <span>{formatRaiseCompact(activePhaseRaisedUSD)} Raised</span>
                  <span>
                    {activePhaseQueued > 0
                      ? `FIFO Queue: ${activePhaseQueued.toLocaleString('en-US')} uBTC · `
                      : ''}
                    Target {formatRaiseCompact(activePhase.maxRaise)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 mt-3">
                <div className="bg-[#0b1f31] p-2.5 rounded-xl border border-[#1d3a4c] text-center">
                  <span className="text-[11px] text-[#8fb0b8] block">Price per uBTC</span>
                  <b className="text-white font-mono text-base block mt-0.5 tabular-nums">${activePhase.price.toFixed(2)}</b>
                </div>
                <div className="bg-[#0b1f31] p-2.5 rounded-xl border border-[#1d3a4c] text-center">
                  <span className="text-[11px] text-[#8fb0b8] block">Remaining Supply</span>
                  <b className="text-[#3ddbd0] font-mono text-sm sm:text-base block mt-0.5 tabular-nums">
                    {activePhaseTokensLeft.toLocaleString('en-US')}
                  </b>
                  <span className="text-[10px] text-[#8fb0b8] font-mono">
                    of {(activePhaseCapUBTC / 1_000_000).toFixed(1).replace(/\.0$/, '')}M uBTC
                  </span>
                </div>
              </div>

              <p className="note text-xs text-[#8fb0b8] mt-3">
                {curPhase < 3
                  ? `${PHASES[curPhase + 1].name} opens only after ${activePhase.name} closes.`
                  : 'Listing ($312.50 target) follows immediately after Phase 4 closes.'}
              </p>
            </div>
          )}

          <div className="pt-3 mt-3 border-t border-[#1d3a4c]/50 flex justify-between items-center text-xs">
            <span className="text-[#8fb0b8]">Live Sale Cap:</span>
            <span className="text-[#34e0a1] font-semibold">Max 10% Live Sale Rule</span>
          </div>
        </div>
      </div>

      {/* Global FIFO Sell Queue Status Card */}
      <div className="card bg-gradient-to-r from-[#0f2536] to-[#0b1f31] border border-[#3ddbd0]/35 rounded-2xl p-4 shadow-md">
        <div className="flex justify-between items-center mb-2">
          <div className="flex items-center gap-2">
            <span className="text-base select-none">📊</span>
            <b className="text-sm font-bold text-white font-display">Global FIFO Sell Queue</b>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('fifo')}
            className="text-xs text-[#3ddbd0] hover:underline font-semibold cursor-pointer"
          >
            Track Queue ›
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 my-2.5 text-xs">
          <div className="bg-[#0b1f31] p-3 rounded-xl border border-[#1d3a4c]">
            <span className="text-[#8fb0b8] text-[11px] block">Tokens on Sale</span>
            <b className="text-white font-mono text-sm sm:text-base block mt-0.5 tabular-nums">
              {fifoTokensOnSale.toLocaleString('en-US')} uBTC
            </b>
            <span className="text-[10px] text-[#34e0a1]">
              {fifoPhaseMeta.name} @ ${fifoPhaseMeta.price.toFixed(2)}
            </span>
          </div>
          <div className="bg-[#0b1f31] p-3 rounded-xl border border-[#1d3a4c]">
            <span className="text-[#8fb0b8] text-[11px] block">Queue Value</span>
            <b className="text-[#3ddbd0] font-mono text-sm sm:text-base block mt-0.5 tabular-nums">
              ${fifoQueueValueUSD.toLocaleString('en-US', { maximumFractionDigits: 2 })} USD
            </b>
            <span className="text-[10px] text-[#8fb0b8]">Total listing</span>
          </div>
          <div className="bg-[#0b1f31] p-3 rounded-xl border border-[#1d3a4c]">
            <span className="text-[#8fb0b8] text-[11px] block">Your Queue Position</span>
            <b className="text-[#34e0a1] font-mono text-sm sm:text-base block mt-0.5">
              {userFifoSerial > 0 ? `#${userFifoSerial} in Line` : 'Not Queued'}
            </b>
            <span className="text-[10px] text-[#8fb0b8]">Verified rank</span>
          </div>
          <div className="bg-[#0b1f31] p-3 rounded-xl border border-[#1d3a4c]">
            <span className="text-[#8fb0b8] text-[11px] block">Tokens Ahead</span>
            <b className="text-white font-mono text-sm sm:text-base block mt-0.5 tabular-nums">
              {userFifoTokensAhead.toLocaleString('en-US')} uBTC
            </b>
            <span className="text-[10px] text-[#8fb0b8]">to clear first</span>
          </div>
        </div>

        <div className="flex justify-between items-center pt-2 border-t border-[#1d3a4c]/50 text-xs text-[#8fb0b8]">
          <span>
            Your Queued ({fifoPhaseMeta.name}):{' '}
            <b className="text-white font-mono">{userQueuedInFifoPhase.toLocaleString('en-US')} uBTC</b>
          </span>
          <button
            type="button"
            onClick={() => onNavigate('fifo')}
            className="text-[#3ddbd0] hover:text-[#34e0a1] font-semibold transition-colors cursor-pointer"
          >
            View Orderbook →
          </button>
        </div>

        {/* Direct Buyer Link Callout (50/50 Split Condition) */}
        <div className="mt-2.5 p-2.5 bg-[#081826] border border-[#34e0a1]/30 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-sm">⚡</span>
            <div>
              <span className="text-white font-bold block">Direct Buyer Link (Skip FIFO Queue)</span>
              <span className="text-[11px] text-[#8fb0b8]">
                Phase 2, 3 & 4 Resale: <b className="text-[#34e0a1]">50/50 Buyer Match · 80% Seller / 10% Sponsor / 10% Pool</b>
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('fifo')}
            className="px-3 py-1 bg-[#0b7f86] hover:bg-[#34e0a1] hover:text-[#04202a] text-white text-[11px] font-semibold rounded-lg transition-all shrink-0 cursor-pointer text-center"
          >
            Get Direct Link →
          </button>
        </div>
      </div>

      {/* MLM Team Level Income Summary Card */}
      <div className="card bg-gradient-to-r from-[#0b1f31] via-[#0f2536] to-[#0b2838] border border-[#34e0a1]/35 rounded-2xl p-4 shadow-md">
        <div className="flex justify-between items-center mb-2">
          <div className="flex items-center gap-2">
            <span className="text-base select-none">👥</span>
            <b className="text-sm font-bold text-white font-display">Team Level Income & Buyback Royalty</b>
            <span className="px-2 py-0.2 rounded-full text-[10px] font-bold bg-[#34e0a1]/20 text-[#34e0a1]">
              20 Levels · +10% Royalty
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('mlm')}
            className="text-xs text-[#34e0a1] hover:underline font-semibold cursor-pointer"
          >
            Team Dashboard ›
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 my-2.5 text-xs">
          <div className="bg-[#0b1f31] p-3 rounded-xl border border-[#1d3a4c]">
            <span className="text-[#8fb0b8] text-[11px] block">Earned Income</span>
            <b className="text-[#34e0a1] font-mono text-sm sm:text-base block mt-0.5 tabular-nums">
              +${mlmTotalIncomeUSD.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </b>
            <span className="text-[10px] text-[#8fb0b8]">L1-L20 + 10% Royalty</span>
          </div>
          <div className="bg-[#0b1f31] p-3 rounded-xl border border-[#1d3a4c]">
            <span className="text-[#8fb0b8] text-[11px] block">Total Team</span>
            <b className="text-white font-mono text-sm sm:text-base block mt-0.5 tabular-nums">
              {mlmTotalTeamUniqueCount} Members
            </b>
            <span className="text-[10px] text-[#34e0a1]">{mlmActiveMembersCount} Active</span>
          </div>
          <div className="bg-[#0b1f31] p-3 rounded-xl border border-[#1d3a4c]">
            <span className="text-[#8fb0b8] text-[11px] block">Level 1 (Direct 8%)</span>
            <b className="text-[#3ddbd0] font-mono text-sm sm:text-base block mt-0.5 tabular-nums">
              +${mlmL1IncomeUSD.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </b>
            <span className="text-[10px] text-[#8fb0b8]">{mlmL1UniqueCount} Joined</span>
          </div>
          <div className="bg-[#0b1f31] p-3 rounded-xl border border-[#1d3a4c]">
            <span className="text-[#8fb0b8] text-[11px] block">Claimable Now</span>
            <b className="text-[#ffb347] font-mono text-sm sm:text-base block mt-0.5 tabular-nums">
              ${mlmClaimableTotalUSD.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </b>
            <span className="text-[10px] text-[#8fb0b8]">$10 Min · 5% Admin Fee</span>
          </div>
        </div>

        <div className="flex justify-between items-center pt-2 border-t border-[#1d3a4c]/50 text-xs text-[#8fb0b8]">
          <span>
            Hybrid Streams: <b className="text-white font-mono">L1-L20 + 10% Buyback Royalty + Fast-Track</b>
          </span>
          <button
            type="button"
            onClick={() => onNavigate('mlm')}
            className="text-[#34e0a1] hover:text-white font-semibold transition-colors cursor-pointer"
          >
            Level Breakdown & Details →
          </button>
        </div>
      </div>

      {/* Rank & Milestone Rewards Summary Card */}
      <div className="card bg-gradient-to-r from-[#0c2235] via-[#0f2536] to-[#091b2c] border border-[#ffd700]/35 rounded-2xl p-4 shadow-md">
        <div className="flex justify-between items-center mb-2">
          <div className="flex items-center gap-2">
            <span className="text-base select-none">🏆</span>
            <b className="text-sm font-bold text-white font-display">Rank & Milestone Rewards</b>
            <span className="px-2 py-0.2 rounded-full text-[10px] font-bold bg-[#ffd700]/20 text-[#ffd700]">
              {highestUnlockedRank ? highestUnlockedRank.rankTitle : 'Unranked'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('rewards')}
            className="text-xs text-[#ffd700] hover:underline font-semibold cursor-pointer"
          >
            All Rewards ›
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 my-2.5 text-xs">
          <div className="bg-[#0b1f31] p-3 rounded-xl border border-[#1d3a4c]">
            <span className="text-[#8fb0b8] text-[11px] block">Current Rank</span>
            <b className="text-[#3ddbd0] font-mono text-sm sm:text-base block mt-0.5">
              {highestUnlockedRank
                ? `${highestUnlockedRank.badgeIcon} Rank ${highestUnlockedRank.rankNumber}`
                : 'Rank 0'}
            </b>
            <span className="text-[10px] text-[#8fb0b8]">
              {highestUnlockedRank ? highestUnlockedRank.rankTitle : 'Start building team'}
            </span>
          </div>
          <div className="bg-[#0b1f31] p-3 rounded-xl border border-[#1d3a4c]">
            <span className="text-[#8fb0b8] text-[11px] block">Monthly Rank Salary</span>
            <b className="text-[#ffd700] font-mono text-sm sm:text-base block mt-0.5 tabular-nums">
              ${highestUnlockedRank ? (highestUnlockedRank.monthlySalaryUSD || highestUnlockedRank.cashRewardUSD).toLocaleString('en-US') : '0'} USDT
            </b>
            <span className="text-[10px] text-[#34e0a1]">
              {highestUnlockedRank ? 'Rank Unlocked' : 'Unlock at Rank 1'}
            </span>
          </div>
          <div className="bg-[#0b1f31] p-3 rounded-xl border border-[#1d3a4c]">
            <span className="text-[#8fb0b8] text-[11px] block">Global Royalty Pool</span>
            <b className="text-white font-mono text-sm sm:text-base block mt-0.5 tabular-nums">
              {highestUnlockedRank?.globalPoolSharePercent || 0}% Pool
            </b>
            <span className="text-[10px] text-[#3ddbd0] tabular-nums">
              +${claimableRoyaltyUSD.toFixed(2)} Claimable
            </span>
          </div>
          <div className="bg-[#0b1f31] p-3 rounded-xl border border-[#1d3a4c]">
            <span className="text-[#8fb0b8] text-[11px] block">Next Rank Target</span>
            <b className="text-white font-mono text-sm sm:text-base block mt-0.5">
              {nextRankTarget ? `${nextRankTarget.badgeIcon} Rank ${nextRankTarget.rankNumber}` : 'Max Rank'}
            </b>
            <span className="text-[10px] text-[#ffd700] tabular-nums">
              {nextRankTarget
                ? `$${(nextRankTarget.monthlySalaryUSD || nextRankTarget.cashRewardUSD).toLocaleString('en-US')} USDT/mo`
                : 'Completed'}
            </span>
          </div>
        </div>

        <div className="flex justify-between items-center pt-2 border-t border-[#1d3a4c]/50 text-xs text-[#8fb0b8]">
          <span>
            Milestone Progress:{' '}
            <b className="text-[#34e0a1] font-mono">
              {nextRankProgressPct}% {nextRankTarget ? `to ${nextRankTarget.rankTitle}` : ''}
            </b>
          </span>
          <button
            type="button"
            onClick={() => onNavigate('rewards')}
            className="text-[#ffd700] hover:text-white font-semibold transition-colors cursor-pointer"
          >
            Claim Rewards & View Ladder →
          </button>
        </div>
      </div>

      {/* Presale Phases Overview */}
      <div>
        <div className="flex justify-between items-center mb-2.5">
          <h3 className="text-base font-bold text-white font-display">Presale Phases</h3>
          <button
            type="button"
            onClick={() => onNavigate('insights')}
            className="text-xs text-[#3ddbd0] hover:underline cursor-pointer"
          >
            View all
          </button>
        </div>

        <div className="space-y-2">
          {PHASES.map((p, i) => {
            const st = getPhaseStatus(i);
            const isLock = st === 'lock';
            const isLive = st === 'live';
            const isDone = st === 'done';
            const pSum = publicStats?.phaseSummaries?.[i];
            const capTokens = pSum?.companyCapUBTC || p.tokensAllocated;
            const soldTokens = pSum?.tokensSold || 0;
            const leftTokens = pSum?.remainingSupplyUBTC ?? Math.max(0, capTokens - soldTokens);
            const queuedInPhase = pSum?.queuedTokens || 0;
            const barWidth =
              soldTokens > 0 ? Math.max(2, Math.min(100, (soldTokens / Math.max(1, capTokens)) * 100)) : 0;

            return (
              <div
                key={i}
                className={`acc bg-[#0f2536] border border-[#1d3a4c] rounded-2xl p-3 space-y-2 ${
                  isLock ? 'opacity-80' : ''
                }`}
              >
                <div className="flex items-center gap-3">
                  <div
                    className="ai w-10 h-10 rounded-xl grid place-items-center font-bold shrink-0 text-sm"
                    style={{ backgroundColor: `${p.color}33`, color: p.color }}
                  >
                    {isLock ? '🔒' : i + 1}
                  </div>
                  <div className="flex-1 min-w-0">
                    <b className="block text-sm font-semibold text-white">
                      {p.name} · ${p.price.toFixed(2)}
                    </b>
                    <small className="block text-xs text-[#8fb0b8]">
                      {isLock ? `Opens after ${PHASES[i - 1].name} closes · ` : ''}
                      {capTokens.toLocaleString('en-US')} Fresh
                      {p.marketVolumeCap && p.marketVolumeCap > p.tokensAllocated
                        ? ` (+${(p.marketVolumeCap - p.tokensAllocated).toLocaleString('en-US')} Resale = ${p.marketVolumeCap.toLocaleString('en-US')} Vol)`
                        : ' uBTC'}
                    </small>
                  </div>
                  <div className="text-right shrink-0">
                    {isLive && (
                      <span className="pill live inline-block px-2 py-0.5 rounded-full text-xs font-semibold bg-[#34e0a1]/15 text-[#34e0a1]">
                        Live
                      </span>
                    )}
                    {isDone && (
                      <span className="pill done inline-block px-2 py-0.5 rounded-full text-xs font-semibold bg-[#3ddbd0]/15 text-[#3ddbd0]">
                        Sold out
                      </span>
                    )}
                    {isLock && (
                      <span className="pill inline-block px-2 py-0.5 rounded-full text-xs font-semibold bg-[#173246] text-[#8fb0b8]">
                        Locked
                      </span>
                    )}
                    <small className="block text-[11px] text-[#8fb0b8] mt-0.5 font-mono tabular-nums">
                      Fresh raise {formatRaiseCompact(p.maxRaise)}
                    </small>
                  </div>
                </div>

                {/* Live per-phase Sold vs Remaining tokens + Escrow FIFO bar */}
                <div className="bg-[#081826]/70 rounded-xl px-3 py-2 border border-[#1d3a4c]/60">
                  <div className="h-1.5 bg-[#173246] rounded-full overflow-hidden mb-1.5">
                    <div
                      className="h-full bg-gradient-to-r from-[#0b7f86] to-[#34e0a1] transition-all duration-500"
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                    <span className="text-[#34e0a1] font-semibold">
                      Sold: {soldTokens.toLocaleString('en-US')} uBTC
                    </span>
                    <span className="text-[#3ddbd0]">
                      Left: {leftTokens.toLocaleString('en-US')} uBTC
                    </span>
                    {queuedInPhase > 0 && (
                      <span className="text-[#ffd700]">
                        FIFO Escrow: {queuedInPhase.toLocaleString('en-US')} uBTC
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {/* Listing milestone card */}
          <div className="acc flex items-center gap-3 bg-[#0f2536] border border-[#1d3a4c] rounded-2xl p-3">
            <div
              className="ai w-10 h-10 rounded-xl grid place-items-center font-bold shrink-0 text-base"
              style={{ backgroundColor: '#ffb34733', color: '#ffb347' }}
            >
              ★
            </div>
            <div className="flex-1 min-w-0">
              <b className="block text-sm font-semibold text-white">Exchange Listing (DEX / CEX)</b>
              <small className="block text-xs text-[#8fb0b8]">Planned $312.50 · 1,000,000 uBTC Liquidity</small>
            </div>
            <div className="text-right shrink-0">
              <span className="pill inline-block px-2 py-0.5 rounded-full text-xs font-semibold bg-[#173246] text-[#8fb0b8]">
                {curPhase > 3 ? 'Next' : 'After presale'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Quick Actions */}
      <div>
        <h3 className="text-base font-bold text-white font-display mb-2.5">Quick Actions</h3>
        <div className="qa grid grid-cols-5 gap-1.5 sm:gap-2">
          {/* Buy */}
          <button
            type="button"
            onClick={onOpenBuy}
            className="text-center text-xs text-[#8fb0b8] hover:text-white transition-colors cursor-pointer group"
          >
            <span className="grid place-items-center w-11 h-11 sm:w-12 sm:h-12 mx-auto mb-1.5 rounded-full bg-[#0f2536] border border-[#1d3a4c] group-hover:border-[#3ddbd0] group-hover:bg-[#173246] text-lg sm:text-xl transition-all">
              🛒
            </span>
            <span className="truncate block text-[11px] sm:text-xs">Buy</span>
          </button>

          {/* Sell plan */}
          <button
            type="button"
            onClick={onOpenPlan}
            className="text-center text-xs text-[#8fb0b8] hover:text-white transition-colors cursor-pointer group"
          >
            <span className="grid place-items-center w-11 h-11 sm:w-12 sm:h-12 mx-auto mb-1.5 rounded-full bg-[#0f2536] border border-[#1d3a4c] group-hover:border-[#3ddbd0] group-hover:bg-[#173246] text-lg sm:text-xl transition-all">
              📈
            </span>
            <span className="truncate block text-[11px] sm:text-xs">Sell plan</span>
          </button>

          {/* Team */}
          <button
            type="button"
            onClick={() => onNavigate('mlm')}
            className="text-center text-xs text-[#8fb0b8] hover:text-white transition-colors cursor-pointer group"
          >
            <span className="grid place-items-center w-11 h-11 sm:w-12 sm:h-12 mx-auto mb-1.5 rounded-full bg-[#0f2536] border border-[#34e0a1]/40 group-hover:border-[#34e0a1] group-hover:bg-[#173246] text-lg sm:text-xl transition-all">
              👥
            </span>
            <span className="truncate block text-[11px] sm:text-xs text-[#34e0a1]">Team</span>
          </button>

          {/* My Details */}
          <button
            type="button"
            onClick={() => onNavigate('profile')}
            className="text-center text-xs text-[#8fb0b8] hover:text-white transition-colors cursor-pointer group"
          >
            <span className="qi grid place-items-center w-11 h-11 sm:w-12 sm:h-12 mx-auto mb-1.5 rounded-full bg-[#0f2536] border border-[#1d3a4c] group-hover:border-[#3ddbd0] group-hover:bg-[#173246] text-[#3ddbd0] transition-all">
              <svg
                viewBox="0 0 24 24"
                width="20"
                height="20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 2.5 20 7v10l-8 4.5L4 17V7z" />
                <circle cx="12" cy="10" r="2.6" />
                <path d="M7.6 17c.8-2.4 2.5-3.6 4.4-3.6s3.6 1.2 4.4 3.6" />
                <circle cx="20" cy="7" r="1.5" fill="currentColor" stroke="none" />
              </svg>
            </span>
            <span className="truncate block text-[11px] sm:text-xs">Details</span>
          </button>

          {/* Wallet */}
          <button
            type="button"
            onClick={onToggleWallet}
            className="text-center text-xs text-[#8fb0b8] hover:text-white transition-colors cursor-pointer group"
          >
            <span className="grid place-items-center w-11 h-11 sm:w-12 sm:h-12 mx-auto mb-1.5 rounded-full bg-[#0f2536] border border-[#1d3a4c] group-hover:border-[#3ddbd0] group-hover:bg-[#173246] text-lg sm:text-xl transition-all">
              👛
            </span>
            <span className="truncate block text-[11px] sm:text-xs">
              {walletConnected ? 'Connected' : 'Wallet'}
            </span>
          </button>
        </div>
      </div>

      <p className="fine text-[11.5px] text-[#8fb0b8] mt-2">
        Crypto assets are volatile and you can lose everything you put in. The listing price is a
        target, not a guarantee.
      </p>
    </div>
  );
};
