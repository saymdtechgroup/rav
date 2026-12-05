import React, { useState, useMemo } from 'react';
import type { User } from 'firebase/auth';
import {
  FIFOOrder,
  PHASES,
  PresaleGlobalConfig,
  SellPlan,
  DirectBuyerSaleRecord,
  PublicPresaleStats,
} from '../types/presale';
import {
  executeReclaimUnfilledOnChain,
  executeWithdrawEarnedUSDTOnChain,
  LIVE_CONTRACT_DEFAULTS,
  type UserRouterOnChainState,
} from '../lib/bscMonitor';
import { recordTransactionToDatabase } from '../lib/presaleDb';

interface ScreenFIFOProps {
  sellPlan: SellPlan;
  curPhase: number;
  walletConnected: boolean;
  walletAddress: string;
  firebaseUser?: User | null;
  globalConfig?: PresaleGlobalConfig;
  routerState?: UserRouterOnChainState | null;
  publicStats?: PublicPresaleStats | null;
  directSales?: DirectBuyerSaleRecord[];
  onChainUpdated?: () => void;
  onToggleWallet?: () => void;
  onOpenPlan: () => void;
  onOpenBuy: () => void;
}

export const ScreenFIFO: React.FC<ScreenFIFOProps> = ({
  sellPlan,
  curPhase,
  walletConnected,
  walletAddress,
  firebaseUser = null,
  globalConfig,
  routerState = null,
  publicStats = null,
  directSales = [],
  onChainUpdated,
  onToggleWallet,
  onOpenPlan,
  onOpenBuy,
}) => {
  // Selected Phase tab: 0 = Live Sale ($0.50), 1 = Phase 2 ($2.50), 2 = Phase 3 ($12.50), 3 = Phase 4 ($62.50), 4 = Listing ($312.50)
  const [selectedPhase, setSelectedPhase] = useState<number>(Math.min(4, Math.max(0, curPhase)));
  const [filterMyOrders, setFilterMyOrders] = useState<boolean>(false);
  const [showAllRows, setShowAllRows] = useState<boolean>(false);
  const [isWithdrawing, setIsWithdrawing] = useState<boolean>(false);
  const [isReclaiming, setIsReclaiming] = useState<boolean>(false);
  const [withdrawMessage, setWithdrawMessage] = useState<string | null>(null);
  const [withdrawError, setWithdrawError] = useState<string | null>(null);

  // Direct Buyer Link State
  const [copiedDirectLink, setCopiedDirectLink] = useState(false);
  const [copiedDirectCode, setCopiedDirectCode] = useState(false);

  const hasConnectedWallet = walletConnected && /^0x[a-fA-F0-9]{40}$/.test(walletAddress);
  const directSellerCode = hasConnectedWallet
    ? `FAST-${walletAddress.slice(2, 6).toUpperCase()}`
    : '';
  const originUrl = typeof window !== 'undefined' ? window.location.origin : 'https://ubtcchain.tech';
  const directBuyerLink = hasConnectedWallet
    ? `${originUrl}/?directSeller=${walletAddress}&sellerRef=${directSellerCode}`
    : '';

  const directSalesHistory: DirectBuyerSaleRecord[] = directSales;

  const effectiveListingPrice =
    sellPlan.listingPrice >= 100 && sellPlan.listingPrice !== 5000 ? sellPlan.listingPrice : 312.5;
  const currentPhaseInfo = useMemo(() => {
    if (selectedPhase === 0) {
      return { name: 'Phase 1 (Live Sale)', price: 0.5, targetRaise: 500000 };
    }
    if (selectedPhase === 1) {
      return { name: 'Phase 2', price: 2.5, targetRaise: 2500000 };
    }
    if (selectedPhase === 2) {
      return { name: 'Phase 3', price: 12.5, targetRaise: 25000000 };
    }
    if (selectedPhase === 3) {
      return { name: 'Phase 4', price: 62.5, targetRaise: 250000000 };
    }
    return { name: 'Live Listing', price: effectiveListingPrice, targetRaise: 312500000 };
  }, [selectedPhase, effectiveListingPrice]);

  // User's queued tokens in each phase (combines local/DB plan with live on-chain Router escrow state)
  const liveTokens = Math.max(
    sellPlan.sellLive ?? 0,
    routerState?.loaded ? routerState.phases[0]?.initialInOrder || 0 : 0
  );
  const p2Tokens = Math.max(
    sellPlan.sellPhase2 ?? 0,
    routerState?.loaded ? routerState.phases[1]?.initialInOrder || 0 : 0
  );
  const p3Tokens = Math.max(
    sellPlan.sellPhase3 ?? 0,
    routerState?.loaded ? routerState.phases[2]?.initialInOrder || 0 : 0
  );
  const p4Tokens = Math.max(
    sellPlan.sellPhase4 ?? 0,
    routerState?.loaded ? routerState.phases[3]?.initialInOrder || 0 : 0
  );
  const listTokens = sellPlan.sellListing ?? 0;

  const userTokensInPhase = useMemo(() => {
    if (selectedPhase === 0) return liveTokens;
    if (selectedPhase === 1) return p2Tokens;
    if (selectedPhase === 2) return p3Tokens;
    if (selectedPhase === 3) return p4Tokens;
    return listTokens;
  }, [selectedPhase, liveTokens, p2Tokens, p3Tokens, p4Tokens, listTokens]);

  // Unallocated newly bought tokens eligible for incremental escrow lock (preserving min 10% DEX hold)
  const totalLockedEscrow =
    (sellPlan.sellLive ?? 0) +
    (sellPlan.sellPhase2 ?? 0) +
    (sellPlan.sellPhase3 ?? 0) +
    (sellPlan.sellPhase4 ?? 0);
  const minDexHoldRequired =
    (sellPlan.tokensHeld || 0) >= 10
      ? Math.max(1, Math.ceil((sellPlan.tokensHeld || 0) * 0.10))
      : (sellPlan.tokensHeld || 0) > 0
      ? 1
      : 0;
  const unallocatedEscrow = Math.max(
    0,
    Math.floor((sellPlan.tokensHeld || 0) - totalLockedEscrow - minDexHoldRequired)
  );
  const hasNewTokensToLock =
    Boolean(routerState?.supportsIncrementalLock) && Boolean(sellPlan.planLocked) && unallocatedEscrow >= 1;

  // Helper to get user's real rank from merged BSC/DB publicStats or direct routerState
  const getPhaseRank = (phaseId: number): number | null => {
    const list = publicStats?.phaseSummaries?.[phaseId]?.fifoOrders || [];
    const userList = list.filter((o) => o.isUser);
    const active = userList.find((o) => o.status !== 'filled') || userList[userList.length - 1];
    if (active) return active.orderNumber;
    if (routerState?.loaded && phaseId < 4 && (routerState.phases[phaseId]?.serialNumber || 0) > 0) {
      return routerState.phases[phaseId].serialNumber;
    }
    return null;
  };

  // Real per-phase FIFO queue (merged live on-chain + PostgreSQL)
  const orders: FIFOOrder[] = useMemo(() => {
    return publicStats?.phaseSummaries?.[selectedPhase]?.fifoOrders || [];
  }, [publicStats, selectedPhase]);

  // Calculations for user position (supports multiple sequential batches in the same phase)
  const userOrders = orders.filter((o) => o.isUser);
  const userOrder = userOrders.find((o) => o.status !== 'filled') || userOrders[userOrders.length - 1];
  const userOrderIndex = userOrder ? orders.findIndex((o) => o.id === userOrder.id) : -1;

  // Calculate tokens ahead of user
  const tokensAheadOfUser = useMemo(() => {
    if (userOrderIndex <= 0) {
      if (routerState?.loaded && selectedPhase < 4) {
        return routerState.phases[selectedPhase]?.tokensAhead || 0;
      }
      return 0;
    }
    let sumAhead = 0;
    for (let i = 0; i < userOrderIndex; i++) {
      const ord = orders[i];
      const remainingInOrder = Math.max(0, ord.amount - (ord.tokensFilled || 0));
      sumAhead += remainingInOrder;
    }
    return sumAhead;
  }, [orders, userOrderIndex, routerState, selectedPhase]);

  const phaseSummary = publicStats?.phaseSummaries?.[selectedPhase];
  const phaseFreshCap =
    phaseSummary?.companyCapUBTC ||
    (selectedPhase < 4 ? PHASES[selectedPhase]?.tokensAllocated || 0 : 1_000_000);
  const phaseFreshSold = phaseSummary?.tokensSold || 0;
  const phaseFreshLeft =
    phaseSummary?.remainingSupplyUBTC ?? Math.max(0, phaseFreshCap - phaseFreshSold);

  const totalTokensOnSale = useMemo(() => {
    const orderSum = orders.reduce((acc, o) => acc + o.amount, 0);
    return Math.max(orderSum, phaseSummary?.queuedTokens || 0);
  }, [orders, phaseSummary]);

  const totalSoldSoFar = useMemo(() => {
    const orderFilled = orders.reduce((acc, o) => acc + (o.tokensFilled || 0), 0);
    return Math.max(orderFilled, phaseSummary?.filledTokens || 0);
  }, [orders, phaseSummary]);

  const totalUSDVolume = totalTokensOnSale * currentPhaseInfo.price;
  const progressPct = totalTokensOnSale > 0 ? Math.min(100, Math.round((totalSoldSoFar / totalTokensOnSale) * 100)) : 0;

  // Copy Direct Buyer Link
  const handleCopyDirectLink = () => {
    if (!directBuyerLink) return;
    navigator.clipboard.writeText(directBuyerLink);
    setCopiedDirectLink(true);
    setTimeout(() => setCopiedDirectLink(false), 2500);
  };

  // Copy Direct Seller Code
  const handleCopyDirectCode = () => {
    if (!directSellerCode) return;
    navigator.clipboard.writeText(directSellerCode);
    setCopiedDirectCode(true);
    setTimeout(() => setCopiedDirectCode(false), 2500);
  };

  const filteredOrders = filterMyOrders ? orders.filter((o) => o.isUser) : orders;
  const displayedOrders = showAllRows || filterMyOrders ? filteredOrders : filteredOrders.slice(0, 10);

  // Live On-Chain Router queue & claimable USDT proceeds
  const onChainClaimableGrossUSDT = routerState?.loaded ? routerState.claimableUSDT : 0;
  const onChainPhaseQueue =
    routerState?.loaded && selectedPhase < 4 ? routerState.phases[selectedPhase] : null;
  const onChainRemainingEscrow = routerState?.loaded
    ? routerState.phases.reduce((s, p) => s + (p.remainingInOrder || 0), 0)
    : 0;
  const canReclaimEscrow = Boolean(
    hasConnectedWallet &&
      routerState?.loaded &&
      routerState.listingBonusUnlocked &&
      onChainRemainingEscrow > 0
  );

  const withdrawAdminFeeUSD = Number((onChainClaimableGrossUSDT * 0.05).toFixed(2));
  const withdrawableNetUSD = Number((onChainClaimableGrossUSDT - withdrawAdminFeeUSD).toFixed(2));

  const handleWithdrawUnlocked = async () => {
    if (!hasConnectedWallet) {
      onToggleWallet?.();
      return;
    }
    if (onChainClaimableGrossUSDT < 10) {
      setWithdrawError(
        `Minimum withdrawal is $10.00 USDT (on-chain claimable proceeds: $${onChainClaimableGrossUSDT.toFixed(2)}).`
      );
      setTimeout(() => setWithdrawError(null), 5000);
      return;
    }

    setIsWithdrawing(true);
    setWithdrawError(null);
    setWithdrawMessage(null);
    try {
      const chainId = globalConfig?.chainId || 56;
      const presaleContract = globalConfig?.presaleContract || LIVE_CONTRACT_DEFAULTS.presaleContract;
      const usdtContract = globalConfig?.usdtContract || LIVE_CONTRACT_DEFAULTS.usdtContract;

      const res = await executeWithdrawEarnedUSDTOnChain({
        chainId,
        presaleContract,
        usdtContract,
      });

      if (firebaseUser) {
        await recordTransactionToDatabase(firebaseUser, {
          walletAddress,
          txHash: res.txHash,
          type: 'withdraw',
          currency: 'USDT',
          amountUSD: res.netUSDT || withdrawableNetUSD,
          tokensUBTC: 0,
          phaseId: Math.min(4, curPhase),
          phaseName: PHASES[Math.min(4, curPhase)]?.name || currentPhaseInfo.name,
          note: `On-chain FIFO/Direct proceeds · Gross $${(res.grossUSDT || onChainClaimableGrossUSDT).toFixed(2)} - 5% Admin Fee ($${(res.feeUSDT || withdrawAdminFeeUSD).toFixed(2)})`,
        }).catch(() => {});
      }

      setWithdrawMessage(
        `💸 Withdrawn $${(res.netUSDT || withdrawableNetUSD).toFixed(2)} Net USDT on-chain! Tx: ${res.txHash.slice(0, 14)}…`
      );
      onChainUpdated?.();
    } catch (err) {
      setWithdrawError(err instanceof Error ? err.message : 'On-chain withdrawal failed.');
    } finally {
      setIsWithdrawing(false);
    }
  };

  const handleReclaimUnfilledEscrow = async () => {
    if (!hasConnectedWallet) {
      onToggleWallet?.();
      return;
    }
    setIsReclaiming(true);
    setWithdrawError(null);
    setWithdrawMessage(null);
    try {
      const res = await executeReclaimUnfilledOnChain({
        chainId: globalConfig?.chainId || 56,
        presaleContract: globalConfig?.presaleContract || LIVE_CONTRACT_DEFAULTS.presaleContract,
      });
      setWithdrawMessage(
        `✓ Reclaimed ${res.reclaimedUBTC.toLocaleString('en-US')} unfilled escrow uBTC to your wallet! Tx: ${res.txHash.slice(0, 14)}…`
      );
      onChainUpdated?.();
    } catch (err) {
      setWithdrawError(err instanceof Error ? err.message : 'Unable to reclaim unfilled escrow uBTC.');
    } finally {
      setIsReclaiming(false);
    }
  };

  return (
    <div className="flex-1 p-4 pb-6 overflow-y-auto space-y-4">
      {/* Title & Badge */}
      <div className="flex justify-between items-start gap-2 pt-1">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-2xl font-extrabold text-white font-display">Global FIFO</h2>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#3ddbd0]/15 text-[#3ddbd0] border border-[#3ddbd0]/30 uppercase tracking-wide">
              Priority Engine
            </span>
          </div>
          <p className="text-xs text-[#8fb0b8] mt-0.5">
            Separate First-In, First-Out priority queue per phase — exact position tracking based on your token split
          </p>
        </div>
      </div>

      {/* Multi-Phase User A FIFO Positions Strip */}
      <div className="bg-[#0b1f31] border border-[#3ddbd0]/30 rounded-2xl p-3 space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-bold text-white flex items-center gap-1.5">
            <span>📌</span>
            <span>Your Multi-Phase FIFO Positions ({sellPlan.tokensHeld.toLocaleString('en-US')} uBTC Total)</span>
          </span>
          <button
            type="button"
            onClick={onOpenPlan}
            className={`text-[11px] hover:underline font-semibold cursor-pointer ${
              hasNewTokensToLock
                ? 'text-[#34e0a1]'
                : sellPlan.planLocked
                ? 'text-[#ffd700]'
                : 'text-[#3ddbd0]'
            }`}
          >
            {hasNewTokensToLock
              ? `+ Lock ${unallocatedEscrow.toLocaleString('en-US')} New uBTC`
              : sellPlan.planLocked
              ? '🔒 Locked (View)'
              : 'Edit Split ✏️'}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
          {[
            { phaseId: 0, title: 'Live (Phase 1)', qty: liveTokens, pos: getPhaseRank(0), price: '$0.50' },
            { phaseId: 1, title: 'Phase 2', qty: p2Tokens, pos: getPhaseRank(1), price: '$2.50' },
            { phaseId: 2, title: 'Phase 3', qty: p3Tokens, pos: getPhaseRank(2), price: '$12.50' },
            { phaseId: 3, title: 'Phase 4', qty: p4Tokens, pos: getPhaseRank(3), price: '$62.50' },
            { phaseId: 4, title: 'Listing', qty: listTokens, pos: getPhaseRank(4), price: `$${effectiveListingPrice.toLocaleString('en-US')}` },
          ].map((p) => {
            const active = selectedPhase === p.phaseId;
            return (
              <button
                key={p.phaseId}
                type="button"
                onClick={() => {
                  setSelectedPhase(p.phaseId);
                }}
                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                  p.phaseId === 4 ? 'col-span-2 sm:col-span-1' : ''
                } ${
                  active
                    ? 'bg-[#0b7f86]/25 border-[#3ddbd0] shadow-sm'
                    : 'bg-[#081826] border-[#1d3a4c] hover:border-[#3ddbd0]/40'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-[10px]">
                  <span className="text-[#8fb0b8] font-medium truncate">{p.title}</span>
                  <span className="text-[#34e0a1] font-mono shrink-0">{p.price}</span>
                </div>
                <div className="text-sm font-bold text-white font-mono mt-0.5 tabular-nums">
                  {p.qty.toLocaleString('en-US')} uBTC
                </div>
                <span
                  className={`text-[10px] font-bold block mt-0.5 ${
                    p.qty > 0 ? 'text-[#3ddbd0]' : 'text-[#8fb0b8]'
                  }`}
                >
                  {p.pos ? `Queue Position #${p.pos}` : p.qty > 0 ? 'Queued (Syncing)' : 'Not Queued'}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Phase Selector Tabs (Horizontal Scrollable) */}
      <div className="flex items-stretch gap-2 bg-[#081826] p-1.5 rounded-2xl border border-[#1d3a4c] overflow-x-auto snap-x">
        {[
          { id: 0, title: 'Live P1', qty: liveTokens, sub: `$0.50 · ${getPhaseRank(0) ? `Pos #${getPhaseRank(0)}` : '0'}` },
          { id: 1, title: 'Phase 2', qty: p2Tokens, sub: `$2.50 · ${getPhaseRank(1) ? `Pos #${getPhaseRank(1)}` : '0'}` },
          { id: 2, title: 'Phase 3', qty: p3Tokens, sub: `$12.50 · ${getPhaseRank(2) ? `Pos #${getPhaseRank(2)}` : '0'}` },
          { id: 3, title: 'Phase 4', qty: p4Tokens, sub: `$62.50 · ${getPhaseRank(3) ? `Pos #${getPhaseRank(3)}` : '0'}` },
          {
            id: 4,
            title: 'Listing',
            qty: listTokens,
            sub: `$${effectiveListingPrice.toLocaleString('en-US')} · ${getPhaseRank(4) ? `Pos #${getPhaseRank(4)}` : '0'}`,
          },
        ].map((tab) => {
          const isActive = selectedPhase === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setSelectedPhase(tab.id);
              }}
              className={`shrink-0 snap-start min-w-[118px] sm:flex-1 sm:min-w-0 py-2 px-3 rounded-xl transition-all cursor-pointer text-center whitespace-nowrap ${
                isActive
                  ? 'bg-[#0b7f86] text-white shadow-md'
                  : 'bg-[#0f2536]/70 text-[#8fb0b8] hover:text-white hover:bg-[#173246]'
              }`}
            >
              <div className="flex items-center justify-center gap-1.5">
                <span className="font-display font-bold text-xs leading-tight">
                  {tab.title}
                </span>
                {tab.qty > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-md text-[10px] font-mono font-bold ${
                      isActive ? 'bg-[#04202a]/35 text-white' : 'bg-[#173246] text-[#3ddbd0]'
                    }`}
                  >
                    {tab.qty}
                  </span>
                )}
              </div>
              <span className="block text-[10px] opacity-85 font-mono mt-0.5 tabular-nums">
                {tab.sub}
              </span>
            </button>
          );
        })}
      </div>

      {/* Phase Sale Overview Card */}
      <div className="card bg-[#0f2536] border border-[#1d3a4c] rounded-2xl p-4">
        <div className="flex justify-between items-center mb-2.5">
          <span className="text-xs text-[#8fb0b8] font-semibold">
            {currentPhaseInfo.name} Global Sell Queue
          </span>
          <span className="text-xs text-[#34e0a1] font-mono font-bold">
            1 uBTC = ${currentPhaseInfo.price.toFixed(2)}
          </span>
        </div>

        {/* 4 Quick Stat Tiles */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
          <div className="bg-[#0b1f31] border border-[#1d3a4c]/60 rounded-xl p-2.5 text-center">
            <small className="block text-[11px] text-[#8fb0b8]">Tokens on Sale</small>
            <b className="block text-sm sm:text-base font-bold text-white font-mono mt-0.5">
              {totalTokensOnSale.toLocaleString('en-US')}
            </b>
          </div>
          <div className="bg-[#0b1f31] border border-[#1d3a4c]/60 rounded-xl p-2.5 text-center">
            <small className="block text-[11px] text-[#8fb0b8]">Queue Value</small>
            <b className="block text-sm sm:text-base font-bold text-[#3ddbd0] font-mono mt-0.5">
              ${totalUSDVolume.toLocaleString('en-US', { maximumFractionDigits: 0 })}
            </b>
          </div>
          <div className="bg-[#0b1f31] border border-[#1d3a4c]/60 rounded-xl p-2.5 text-center">
            <small className="block text-[11px] text-[#8fb0b8]">Filled So Far</small>
            <b className="block text-sm sm:text-base font-bold text-[#34e0a1] font-mono mt-0.5">
              {totalSoldSoFar.toLocaleString('en-US')}
            </b>
          </div>
          <div className="bg-[#0b1f31] border border-[#1d3a4c]/60 rounded-xl p-2.5 text-center">
            <small className="block text-[11px] text-[#8fb0b8]">Queue Clearance</small>
            <b className="block text-sm sm:text-base font-bold text-white font-mono mt-0.5">
              {progressPct}%
            </b>
          </div>
        </div>

        {/* Queue Clearance Progress Bar */}
        <div>
          <div className="flex justify-between text-[11px] text-[#8fb0b8] mb-1">
            <span>Overall FIFO Queue Clearance</span>
            <span className="text-white font-mono font-semibold">
              {totalSoldSoFar.toLocaleString('en-US')} / {totalTokensOnSale.toLocaleString('en-US')} uBTC
            </span>
          </div>
          <div className="h-2 bg-[#0b1f31] rounded-full overflow-hidden border border-[#1d3a4c]/50">
            <div
              className="h-full bg-gradient-to-r from-[#0b7f86] via-[#3ddbd0] to-[#34e0a1] transition-all duration-500"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Live Phase Treasury Supply (Sold vs Remaining) */}
        {selectedPhase < 4 && (
          <div className="mt-3 pt-2.5 border-t border-[#1d3a4c]/70 grid grid-cols-3 gap-2 text-center text-[11px] font-mono">
            <div className="bg-[#081826] rounded-xl py-1.5 px-2 border border-[#1d3a4c]/60">
              <span className="text-[#8fb0b8] block text-[10px] font-sans">Phase Fresh Cap</span>
              <b className="text-white">{phaseFreshCap.toLocaleString('en-US')}</b>
            </div>
            <div className="bg-[#081826] rounded-xl py-1.5 px-2 border border-[#34e0a1]/30">
              <span className="text-[#8fb0b8] block text-[10px] font-sans">Tokens Sold</span>
              <b className="text-[#34e0a1]">{phaseFreshSold.toLocaleString('en-US')} uBTC</b>
            </div>
            <div className="bg-[#081826] rounded-xl py-1.5 px-2 border border-[#3ddbd0]/30">
              <span className="text-[#8fb0b8] block text-[10px] font-sans">Remaining Left</span>
              <b className="text-[#3ddbd0]">{phaseFreshLeft.toLocaleString('en-US')} uBTC</b>
            </div>
          </div>
        )}
      </div>

      {/* "Your FIFO Turn & Rank" Hero Card */}
      <div className="card bg-gradient-to-br from-[#0b7f86]/30 via-[#0f2536] to-[#0b1f31] border border-[#3ddbd0]/40 rounded-3xl p-4 shadow-lg shadow-[#0b7f86]/10">
        <div className="flex justify-between items-start gap-2 mb-3">
          <div>
            <span className="text-xs text-[#8fb0b8] block">Your Verified Queue Position</span>
            <h3 className="text-xl sm:text-2xl font-extrabold text-white font-display flex items-center gap-2 mt-0.5">
              {userOrder?.status === 'filled' ? (
                <span className="text-[#34e0a1] flex items-center gap-1.5">
                  🎉 {userOrders.length > 1 ? `All ${userOrders.length} Orders Filled!` : 'Order Fully Filled!'}
                </span>
              ) : userOrder?.status === 'filling' ? (
                <span className="text-[#ffb347] flex items-center gap-1.5">
                  ⚡ Selling Now! (Slot #{userOrder.orderNumber})
                </span>
              ) : userOrders.length > 1 ? (
                <span>Slots #{userOrders.map((o) => o.orderNumber).join(', #')} in Global Line</span>
              ) : userOrder ? (
                <span>Slot #{userOrder.orderNumber} in Global Line</span>
              ) : getPhaseRank(selectedPhase) ? (
                <span>Slot #{getPhaseRank(selectedPhase)} in Global Line</span>
              ) : (
                <span className="text-[#8fb0b8]">Not Queued in {currentPhaseInfo.name}</span>
              )}
            </h3>
          </div>

          <button
            type="button"
            onClick={onOpenPlan}
            className={`text-xs font-semibold py-1.5 px-3 rounded-full border transition-all cursor-pointer shrink-0 ${
              hasNewTokensToLock
                ? 'bg-[#34e0a1]/20 text-[#34e0a1] border-[#34e0a1]/50 hover:bg-[#34e0a1] hover:text-[#04202a]'
                : sellPlan.planLocked
                ? 'bg-[#ffd700]/15 text-[#ffd700] border-[#ffd700]/40 hover:bg-[#ffd700]/25'
                : 'bg-[#173246] hover:bg-[#3ddbd0] hover:text-[#04202a] text-[#3ddbd0] border-[#3ddbd0]/30'
            }`}
          >
            {hasNewTokensToLock
              ? `+ Lock ${unallocatedEscrow.toLocaleString('en-US')} uBTC`
              : sellPlan.planLocked
              ? '🔒 Plan Locked'
              : 'Edit Allocation'}
          </button>
        </div>

        {/* User Specific Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 bg-[#0b1f31]/90 rounded-2xl p-3 border border-[#1d3a4c] mb-3">
          <div>
            <small className="block text-[11px] text-[#8fb0b8]">Tokens Ahead of You</small>
            <b className="block text-base sm:text-lg font-bold text-white font-mono mt-0.5">
              {userOrder?.status === 'filled' ? (
                <span className="text-[#34e0a1]">0 (Passed)</span>
              ) : (
                `${tokensAheadOfUser.toLocaleString('en-US')} uBTC`
              )}
            </b>
            <span className="text-[10px] text-[#8fb0b8]">must sell before your turn</span>
          </div>

          <div>
            <small className="block text-[11px] text-[#8fb0b8]">Your Tokens Queued</small>
            <b className="block text-base sm:text-lg font-bold text-[#3ddbd0] font-mono mt-0.5">
              {userTokensInPhase.toLocaleString('en-US')} uBTC
            </b>
            <span className="text-[10px] text-[#8fb0b8]">
              ≈ ${(userTokensInPhase * currentPhaseInfo.price).toLocaleString('en-US')} USD value
            </span>
          </div>

          <div className="col-span-2 sm:col-span-1">
            <small className="block text-[11px] text-[#8fb0b8]">USD Inflow Needed</small>
            <b className="block text-base sm:text-lg font-bold text-[#34e0a1] font-mono mt-0.5">
              ${(tokensAheadOfUser * currentPhaseInfo.price).toLocaleString('en-US', {
                maximumFractionDigits: 0,
              })}
            </b>
            <span className="text-[10px] text-[#8fb0b8]">to trigger your sale</span>
          </div>
        </div>

        {/* Live Distance Indicator to Your Order */}
        {userOrder?.status !== 'filled' && (
          <div className="mb-3">
            <div className="flex justify-between text-[11px] text-[#8fb0b8] mb-1">
              <span>Distance to Your Turn</span>
              <span className="text-white font-semibold">
                {tokensAheadOfUser === 0
                  ? 'Active Now!'
                  : `${tokensAheadOfUser.toLocaleString('en-US')} uBTC remaining in front`}
              </span>
            </div>
            <div className="h-2 bg-[#0b1f31] rounded-full overflow-hidden border border-[#1d3a4c]">
              <div
                className="h-full bg-gradient-to-r from-[#3ddbd0] to-[#34e0a1] transition-all duration-300"
                style={{
                  width: `${Math.max(
                    8,
                    Math.min(
                      100,
                      totalTokensOnSale > 0
                        ? Math.round(((totalTokensOnSale - tokensAheadOfUser) / totalTokensOnSale) * 100)
                        : 0
                    )
                  )}%`,
                }}
              />
            </div>
          </div>
        )}

        {/* On-Chain Unlocked Proceeds & Escrow Reclaim Controls */}
        {(onChainClaimableGrossUSDT > 0 || canReclaimEscrow || (onChainPhaseQueue && onChainPhaseQueue.serialNumber > 0) || withdrawMessage || withdrawError) && (
          <div className="pt-2.5 border-t border-[#1d3a4c]/50 space-y-2">
            {onChainPhaseQueue && onChainPhaseQueue.serialNumber > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono bg-[#081826]/70 border border-[#1d3a4c] rounded-xl px-3 py-1.5 text-[#8fb0b8]">
                <span>
                  On-Chain Escrow Slot: <b className="text-[#3ddbd0]">#{onChainPhaseQueue.serialNumber}</b>
                </span>
                <span>
                  Remaining in Slot: <b className="text-white">{onChainPhaseQueue.remainingInOrder.toLocaleString('en-US')} uBTC</b>
                </span>
              </div>
            )}

            {onChainClaimableGrossUSDT > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-[#8fb0b8]">
                  On-Chain Claimable Proceeds: <b className="text-white font-mono">${onChainClaimableGrossUSDT.toFixed(2)} USDT</b>
                </span>
                <button
                  type="button"
                  disabled={isWithdrawing || onChainClaimableGrossUSDT < 10}
                  onClick={() => void handleWithdrawUnlocked()}
                  title="Min $10 USDT · 5% Admin Withdrawal Fee applied"
                  className="text-xs bg-gradient-to-r from-[#34e0a1] to-[#3ddbd0] text-[#04202a] font-bold py-1.5 px-3.5 rounded-lg shadow hover:brightness-110 active:scale-95 transition-all cursor-pointer tabular-nums disabled:opacity-50"
                >
                  {isWithdrawing
                    ? 'Confirming in Wallet…'
                    : onChainClaimableGrossUSDT >= 10
                    ? `💸 Withdraw $${withdrawableNetUSD.toFixed(2)} Net USDT`
                    : `Min $10 USDT ($${onChainClaimableGrossUSDT.toFixed(2)} ready)`}
                </button>
              </div>
            )}

            {canReclaimEscrow && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-[#ffd700]">
                  Exchange Listing unlocked: {onChainRemainingEscrow.toLocaleString('en-US')} unfilled uBTC in escrow.
                </span>
                <button
                  type="button"
                  disabled={isReclaiming}
                  onClick={() => void handleReclaimUnfilledEscrow()}
                  className="text-xs bg-[#ffd700] text-[#04202a] font-bold py-1.5 px-3.5 rounded-lg shadow hover:brightness-110 cursor-pointer disabled:opacity-50"
                >
                  {isReclaiming ? 'Reclaiming…' : '↩ Reclaim Unfilled uBTC'}
                </button>
              </div>
            )}

            {withdrawMessage && (
              <div className="text-xs text-[#34e0a1] bg-[#34e0a1]/10 border border-[#34e0a1]/30 rounded-xl p-2 font-mono">
                {withdrawMessage}
              </div>
            )}
            {withdrawError && (
              <div className="text-xs text-rose-300 bg-rose-500/15 border border-rose-500/40 rounded-xl p-2">
                ⚠️ {withdrawError}
              </div>
            )}
          </div>
        )}
      </div>

      {/* DIRECT BUYER FAST-TRACK CARD (Bypass FIFO Queue with 50/50 Split Condition) */}
      <div className="card bg-gradient-to-br from-[#0c283c] via-[#0b1f31] to-[#082233] border-2 border-[#34e0a1]/40 rounded-3xl p-4 sm:p-5 shadow-xl relative overflow-hidden">
        {/* Subtle decorative glow */}
        <div className="absolute top-0 right-0 w-72 h-72 bg-[#34e0a1]/10 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20" />

        {/* Card Header & Badge */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1d3a4c]/70 relative z-10">
          <div>
            <div className="flex items-center gap-2">
              <span className="w-8 h-8 rounded-xl bg-gradient-to-tr from-[#0b7f86] to-[#34e0a1] text-[#04202a] font-black text-base grid place-items-center shadow-md">
                ⚡
              </span>
              <h3 className="text-lg sm:text-xl font-extrabold text-white font-display">
                Direct Buyer Fast-Track
              </h3>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-[#34e0a1]/20 text-[#34e0a1] border border-[#34e0a1]/40 uppercase tracking-wide">
                Bypass FIFO Queue
              </span>
            </div>
            <p className="text-xs text-[#8fb0b8] mt-1">
              Sell your allocated tokens immediately in Phase 1, 2, 3, or Phase 4 via your personal buyer link without waiting in the FIFO line
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="px-3 py-1 rounded-full text-[11px] font-bold bg-[#3ddbd0]/15 text-[#3ddbd0] border border-[#3ddbd0]/30 font-mono">
              ⚖️ 50/50 Match · 80/10/10 P2–4
            </span>
          </div>
        </div>

        {/* 50/50 + 80/10/10 Condition Callout Box */}
        <div className="mt-3.5 p-3.5 rounded-2xl bg-[#081826]/90 border border-[#3ddbd0]/30 relative z-10">
          <div className="flex items-center gap-2 mb-2">
            <span className="text-sm">📌</span>
            <b className="text-xs font-bold text-white uppercase tracking-wider font-display">
              Hybrid Pro Split: 50/50 Buyer Match + Phase 2–4 80/10/10 Resale Rule
            </b>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs text-[#8fb0b8]">
            <div className="bg-[#0b1f31] p-2.5 rounded-xl border border-[#1d3a4c]">
              <b className="text-[#34e0a1] block mb-1">1. User 50% Match (Queue-Capped)</b>
              50% of the buyer&apos;s order fills from your FIFO balance. Phase 1 credits <b>100% Seller Payout</b>; Phases 2–4 credit <b>80% Seller Net USDT</b>.
            </div>
            <div className="bg-[#0b1f31] p-2.5 rounded-xl border border-[#1d3a4c]">
              <b className="text-[#3ddbd0] block mb-1">2. 10% Sponsor + 10% Salary Pool</b>
              On Phase 2 ($2.50), Phase 3 ($12.50), and Phase 4 ($62.50) resales, <b>10% Direct Sponsor Royalty</b> and <b>10% Community Salary Pool</b> distribute automatically!
            </div>
            <div className="bg-[#0b1f31] p-2.5 rounded-xl border border-[#1d3a4c]">
              <b className="text-[#ffb347] block mb-1">3. 50% Company Match + Zero Wait</b>
              Company Treasury fulfills the remaining 50%, sustaining 8% L1 referral income and the 4-phase + $312.50 listing ladder with zero queue wait!
            </div>
          </div>
        </div>

        {/* Unique Direct Buyer Link & Sharing Row */}
        {hasConnectedWallet ? (
          <div className="mt-3.5 grid grid-cols-1 md:grid-cols-2 gap-3 relative z-10">
            {/* Link Box */}
            <div className="bg-[#0b1f31] rounded-2xl p-3 border border-[#1d3a4c]">
              <span className="text-[11px] text-[#8fb0b8] block mb-1 font-medium">Your Direct Buyer Link (Share with Buyers)</span>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  readOnly
                  value={directBuyerLink}
                  className="w-full bg-transparent border-0 text-white font-mono text-xs outline-none select-all truncate"
                />
                <button
                  type="button"
                  onClick={handleCopyDirectLink}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0b7f86] hover:bg-[#34e0a1] hover:text-[#04202a] text-white text-xs font-semibold transition-all shrink-0 cursor-pointer"
                >
                  {copiedDirectLink ? '✓ Copied' : 'Copy Link'}
                </button>
                <button
                  type="button"
                  onClick={onOpenBuy}
                  className="px-2.5 py-1.5 rounded-lg bg-[#173246] hover:bg-[#3ddbd0] hover:text-[#04202a] text-[#3ddbd0] border border-[#3ddbd0]/40 text-xs font-semibold transition-all shrink-0 cursor-pointer"
                >
                  Buy uBTC
                </button>
              </div>
            </div>

            {/* Code & Social Channels */}
            <div className="bg-[#0b1f31] rounded-2xl p-3 border border-[#1d3a4c] flex items-center justify-between gap-3">
              <div>
                <span className="text-[11px] text-[#8fb0b8] block font-medium">Fast-Track Seller Code</span>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="text-white font-mono font-bold text-sm tracking-wider">{directSellerCode}</span>
                  <button
                    type="button"
                    onClick={handleCopyDirectCode}
                    className="text-xs text-[#3ddbd0] hover:underline cursor-pointer"
                  >
                    {copiedDirectCode ? '✓' : 'Copy'}
                  </button>
                </div>
              </div>

              {/* Quick Share Buttons */}
              <div className="flex items-center gap-1.5">
                <a
                  href={`https://wa.me/?text=Buy%20uBTC%20presale%20tokens%20directly%20via%20my%20priority%20link:%20${encodeURIComponent(directBuyerLink)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="w-8 h-8 rounded-lg bg-[#173246] hover:bg-[#25D366] hover:text-white text-[#8fb0b8] grid place-items-center text-xs transition-colors"
                  title="Share on WhatsApp"
                >
                  💬
                </a>
                <a
                  href={`https://t.me/share/url?url=${encodeURIComponent(directBuyerLink)}&text=Buy%20uBTC%20presale%20tokens%20now!`}
                  target="_blank"
                  rel="noreferrer"
                  className="w-8 h-8 rounded-lg bg-[#173246] hover:bg-[#0088cc] hover:text-white text-[#8fb0b8] grid place-items-center text-xs transition-colors"
                  title="Share on Telegram"
                >
                  ✈️
                </a>
                <a
                  href={`https://twitter.com/intent/tweet?text=Buy%20uBTC%20directly:%20${encodeURIComponent(directBuyerLink)}`}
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
          <div className="mt-3.5 p-3.5 rounded-2xl bg-[#0b1f31] border border-[#1d3a4c] flex flex-col sm:flex-row sm:items-center justify-between gap-2 relative z-10">
            <span className="text-xs text-[#8fb0b8]">
              Connect your real Web3 wallet to generate your personal Direct Buyer Link &amp; Fast-Track code.
            </span>
            {onToggleWallet && (
              <button
                type="button"
                onClick={onToggleWallet}
                className="px-3.5 py-1.5 rounded-xl bg-[#0b7f86] hover:brightness-110 text-white text-xs font-bold shrink-0 cursor-pointer"
              >
                Connect Wallet
              </button>
            )}
          </div>
        )}

        {/* 4 Performance Tiles for Direct Sales */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mt-3.5 relative z-10">
          <div className="bg-[#0b1f31] p-3 rounded-2xl border border-[#1d3a4c] text-center">
            <span className="text-[10px] text-[#8fb0b8] block">Your Direct Sold</span>
            <b className="text-sm sm:text-base font-extrabold text-[#34e0a1] font-mono block mt-0.5">
              {directSalesHistory.reduce((sum, r) => sum + r.userTokensSold, 0).toLocaleString('en-US')} uBTC
            </b>
            <span className="text-[10px] text-[#8fb0b8] block">Bypassed FIFO Line</span>
          </div>

          <div className="bg-[#0b1f31] p-3 rounded-2xl border border-[#1d3a4c] text-center">
            <span className="text-[10px] text-[#8fb0b8] block">Instant USDT Received</span>
            <b className="text-sm sm:text-base font-extrabold text-white font-mono block mt-0.5">
              +${directSalesHistory.reduce((sum, r) => sum + r.userPayoutUSD, 0).toFixed(2)}
            </b>
            <span className="text-[10px] text-[#34e0a1] block">Direct to Wallet</span>
          </div>

          <div className="bg-[#0b1f31] p-3 rounded-2xl border border-[#1d3a4c] text-center">
            <span className="text-[10px] text-[#8fb0b8] block">Company 50% Match</span>
            <b className="text-sm sm:text-base font-extrabold text-[#3ddbd0] font-mono block mt-0.5">
              {directSalesHistory.reduce((sum, r) => sum + r.companyTokensSold, 0).toLocaleString('en-US')} uBTC
            </b>
            <span className="text-[10px] text-[#8fb0b8] block">Treasury Match</span>
          </div>

          <div className="bg-[#0b1f31] p-3 rounded-2xl border border-[#1d3a4c] text-center">
            <span className="text-[10px] text-[#8fb0b8] block">Direct Sale Status</span>
            <b className="text-sm sm:text-base font-extrabold text-[#34e0a1] font-mono block mt-0.5">
              ⚡ Instant Fill
            </b>
            <span className="text-[10px] text-[#8fb0b8] block">Phase 1, 2, 3 &amp; 4</span>
          </div>
        </div>

        {/* Direct Buyer Completed Sales History */}
        <div className="mt-4 relative z-10">
          <div className="flex justify-between items-center mb-2">
            <h4 className="text-xs font-bold text-white font-display flex items-center gap-1.5">
              <span>📜</span>
              <span>Direct Fast-Track Sales Log (FIFO Bypassed)</span>
            </h4>
            <span className="text-[11px] text-[#8fb0b8]">50/50 Split Verified On-Chain</span>
          </div>

          <div className="bg-[#081826] border border-[#1d3a4c] rounded-2xl overflow-hidden shadow-inner">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#1d3a4c] bg-[#0b1f31] text-[#8fb0b8]">
                    <th className="py-2.5 px-3 font-semibold">Tx Hash</th>
                    <th className="py-2.5 px-3 font-semibold">Buyer</th>
                    <th className="py-2.5 px-3 font-semibold">Phase</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Buyer Bought</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Your 50% Sale</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Your Payout</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Company 50%</th>
                    <th className="py-2.5 px-3 font-semibold text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1d3a4c]/50 font-mono">
                  {directSalesHistory.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-6 px-3 text-center font-sans text-xs text-[#8fb0b8]">
                        No Direct Fast-Track sales have been recorded yet. Live transactions via your link will appear here.
                      </td>
                    </tr>
                  ) : (
                    directSalesHistory.map((item) => (
                      <tr key={item.id} className="hover:bg-[#173246]/40 transition-colors">
                        <td className="py-2.5 px-3 text-[#3ddbd0] font-sans">
                          <span className="hover:underline cursor-pointer">{item.txHash}</span>
                          <span className="text-[10px] text-[#8fb0b8] block">{item.timestamp}</span>
                        </td>
                        <td className="py-2.5 px-3 text-white font-sans">{item.buyerWallet}</td>
                        <td className="py-2.5 px-3 text-[#8fb0b8] font-sans">{item.phaseName}</td>
                        <td className="py-2.5 px-3 text-right text-white font-semibold">
                          {item.totalTokensBought.toLocaleString('en-US')} uBTC
                        </td>
                        <td className="py-2.5 px-3 text-right text-[#34e0a1] font-bold">
                          {item.userTokensSold.toLocaleString('en-US')} uBTC
                        </td>
                        <td className="py-2.5 px-3 text-right text-[#34e0a1] font-bold">
                          +${item.userPayoutUSD.toFixed(2)} USDT
                        </td>
                        <td className="py-2.5 px-3 text-right text-[#3ddbd0]">
                          {item.companyTokensSold.toLocaleString('en-US')} uBTC
                        </td>
                        <td className="py-2.5 px-3 text-center font-sans">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#34e0a1]/20 text-[#34e0a1] border border-[#34e0a1]/30">
                            ✓ Instant Settled
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* Global FIFO Live Orderbook Queue Table */}
      <div>
        <div className="flex justify-between items-center mb-2">
          <h3 className="text-base font-bold text-white font-display">
            Live Global FIFO Queue Line
          </h3>

          <div className="flex items-center gap-1.5 bg-[#0f2536] p-0.5 rounded-lg border border-[#1d3a4c]">
            <button
              type="button"
              onClick={() => setFilterMyOrders(false)}
              className={`text-xs px-2.5 py-1 rounded-md font-medium transition-all cursor-pointer ${
                !filterMyOrders ? 'bg-[#0b7f86] text-white' : 'text-[#8fb0b8] hover:text-white'
              }`}
            >
              All Orders
            </button>
            <button
              type="button"
              onClick={() => setFilterMyOrders(true)}
              className={`text-xs px-2.5 py-1 rounded-md font-medium transition-all cursor-pointer ${
                filterMyOrders ? 'bg-[#0b7f86] text-white' : 'text-[#8fb0b8] hover:text-white'
              }`}
            >
              My Order
            </button>
          </div>
        </div>

        <div className="card bg-[#0f2536] border border-[#1d3a4c] rounded-2xl overflow-hidden p-0 shadow-lg">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1d3a4c] bg-[#0b1f31]/80 text-[#8fb0b8]">
                  <th className="py-2.5 px-3 font-semibold">Rank</th>
                  <th className="py-2.5 px-3 font-semibold">Seller Wallet</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Tokens on Sale</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Total USD</th>
                  <th className="py-2.5 px-3 font-semibold text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1d3a4c]/60 font-mono">
                {displayedOrders.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 px-3 text-center font-sans text-xs text-[#8fb0b8]">
                      No FIFO sell orders have been queued in {currentPhaseInfo.name} yet.
                    </td>
                  </tr>
                ) : (
                  displayedOrders.map((ord) => {
                    return (
                      <tr
                        key={ord.id}
                        className={`transition-colors ${
                          ord.isUser
                            ? 'bg-[#0b7f86]/20 border-l-4 border-l-[#3ddbd0] font-bold text-white'
                            : 'hover:bg-[#173246]/50 text-[#e6f4f5]'
                        }`}
                      >
                        <td className="py-2.5 px-3">
                          <span className="flex items-center gap-1.5">
                            <span
                              className={`w-5 h-5 rounded-full grid place-items-center text-[10px] font-bold ${
                                ord.isUser ? 'bg-[#3ddbd0] text-[#04202a]' : 'bg-[#173246] text-[#8fb0b8]'
                              }`}
                            >
                              {ord.orderNumber}
                            </span>
                          </span>
                        </td>

                        <td className="py-2.5 px-3 font-sans">
                          <span className="flex items-center gap-1.5">
                            <span>{ord.wallet}</span>
                            {ord.isUser && (
                              <span className="px-1.5 py-0.2 rounded text-[10px] bg-[#3ddbd0]/25 text-[#3ddbd0] font-bold font-mono">
                                YOU
                              </span>
                            )}
                          </span>
                        </td>

                        <td className="py-2.5 px-3 text-right">
                          <span className="text-white font-semibold">
                            {ord.amount.toLocaleString('en-US')}
                          </span>
                          <span className="text-[10px] text-[#8fb0b8] block">
                            {ord.tokensFilled && ord.tokensFilled > 0 && ord.status === 'filling'
                              ? `${ord.tokensFilled}/${ord.amount} sold`
                              : 'uBTC'}
                          </span>
                        </td>

                        <td className="py-2.5 px-3 text-right">
                          <span className="text-[#34e0a1] font-semibold">
                            ${(ord.amount * ord.price).toLocaleString('en-US', {
                              maximumFractionDigits: 2,
                            })}
                          </span>
                        </td>

                        <td className="py-2.5 px-3 text-center font-sans">
                          {ord.amount === 0 ? (
                            <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#173246] text-[#8fb0b8]">
                              0 Queued
                            </span>
                          ) : ord.status === 'filled' ? (
                            <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#3ddbd0]/20 text-[#3ddbd0]">
                              ✓ Sold
                            </span>
                          ) : ord.status === 'filling' ? (
                            <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#ffb347]/20 text-[#ffb347] animate-pulse">
                              ⚡ Selling
                            </span>
                          ) : (
                            <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#173246] text-[#8fb0b8]">
                              In Line
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {!filterMyOrders && filteredOrders.length > 10 && (
            <div className="p-2.5 bg-[#0b1f31]/70 border-t border-[#1d3a4c] flex items-center justify-between text-xs">
              <span className="text-[#8fb0b8] text-[11px]">
                Showing {displayedOrders.length} of {filteredOrders.length} queued sellers in {currentPhaseInfo.name}
              </span>
              <button
                type="button"
                onClick={() => setShowAllRows((prev) => !prev)}
                className="text-[#3ddbd0] font-semibold hover:underline cursor-pointer"
              >
                {showAllRows ? 'Show Top 10' : `Show All (${filteredOrders.length})`}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* FIFO Rules Explainer Card */}
      <div className="card bg-[#0f2536] border border-[#1d3a4c] rounded-2xl p-4 space-y-2.5">
        <h4 className="text-sm font-bold text-white font-display flex items-center gap-2">
          <span>🛡️</span>
          How the Global FIFO Sell Engine Works
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-[#8fb0b8]">
          <div className="bg-[#0b1f31] p-3 rounded-xl border border-[#1d3a4c]/50">
            <b className="block text-white mb-1">1. Queue by Timestamp</b>
            Whichever investor locks tokens for sale in a phase gets assigned a permanent chronological FIFO rank. No frontrunning or MEV.
          </div>
          <div className="bg-[#0b1f31] p-3 rounded-xl border border-[#1d3a4c]/50">
            <b className="block text-white mb-1">2. 50/50 Queue-Capped Matching</b>
            Every buyer purchase is split 50% from the active FIFO seller (or Direct Seller) and 50% from Company Treasury. If the seller holds fewer tokens, the Company covers the remainder.
          </div>
          <div className="bg-[#0b1f31] p-3 rounded-xl border border-[#1d3a4c]/50">
            <b className="block text-white mb-1">3. Partial Fills & Settlement</b>
            If a buyer purchases 10 uBTC, 5 uBTC fills from the active seller and the remaining 5 fills on the next order. Unlocked USDT withdraws directly to your wallet.
          </div>
        </div>
      </div>

      <p className="fine text-[11.5px] text-[#8fb0b8]">
        The Global FIFO queue ensures fair distribution. Order fills depend on phase buyer volume.
        Token prices and execution timing are targets and subject to market liquidity.
      </p>
    </div>
  );
};
