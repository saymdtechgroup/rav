import React, { useState, useEffect } from 'react';
import { PHASES, SellPlan } from '../types/presale';
import { executeLockSellPlanOnChain, LIVE_CONTRACT_DEFAULTS } from '../lib/bscMonitor';

interface SellPlanModalProps {
  isOpen: boolean;
  onClose: () => void;
  plan: SellPlan;
  chainId?: number;
  walletConnected?: boolean;
  ubtcContract?: string;
  presaleContract?: string;
  onConnectWallet?: () => void;
  onSavePlan: (updatedPlan: SellPlan, lockTxHash?: string) => void;
}

function getMinListingRequired(heldTokens: number): number {
  const held = Math.max(0, heldTokens);
  if (held <= 0) return 0;
  if (held < 10) return Math.min(held, 1);
  return Math.max(1, Math.ceil(held * 0.10));
}

function computeCompliantSplit(heldTokens: number, boughtPhase: number, livePct: number) {
  const held = Math.max(0, heldTokens);
  const safePct = Math.min(10, Math.max(0, livePct));
  const maxLive = Math.floor(held * 0.10);
  const minDex = getMinListingRequired(held);

  let live = Math.min(maxLive, Math.floor(held * (safePct / 100)));
  if (live + minDex > held) {
    live = Math.max(0, held - minDex);
  }

  const futurePool = Math.max(0, held - live - minDex);
  let p2 = 0;
  let p3 = 0;
  let p4 = 0;
  let list = minDex;

  if (boughtPhase === 0) {
    p2 = Math.min(futurePool, Math.round(futurePool * 0.35));
    p3 = Math.min(Math.max(0, futurePool - p2), Math.round(futurePool * 0.35));
    p4 = Math.max(0, futurePool - p2 - p3);
  } else if (boughtPhase === 1) {
    p3 = Math.min(futurePool, Math.round(futurePool * 0.55));
    p4 = Math.max(0, futurePool - p3);
  } else if (boughtPhase === 2) {
    p4 = futurePool;
  } else {
    list = Math.max(minDex, held - live);
  }

  return { live, p2, p3, p4, list };
}

export const SellPlanModal: React.FC<SellPlanModalProps> = ({
  isOpen,
  onClose,
  plan,
  chainId = 56,
  walletConnected = false,
  ubtcContract = LIVE_CONTRACT_DEFAULTS.ubtcContract,
  presaleContract = LIVE_CONTRACT_DEFAULTS.presaleContract,
  onConnectWallet,
  onSavePlan,
}) => {
  const [tokensHeld, setTokensHeld] = useState(plan.tokensHeld.toString());
  const [boughtPhase, setBoughtPhase] = useState<number>(plan.boughtPhase ?? 0);
  const [buyPrice, setBuyPrice] = useState(plan.buyPrice.toString());

  // Allocations
  const [sellLive, setSellLive] = useState((plan.sellLive ?? Math.floor(plan.tokensHeld * 0.1)).toString());
  const [sellP2, setSellP2] = useState((plan.sellPhase2 ?? 0).toString());
  const [sellP3, setSellP3] = useState((plan.sellPhase3 ?? 0).toString());
  const [sellP4, setSellP4] = useState((plan.sellPhase4 ?? 0).toString());
  const [sellListing, setSellListing] = useState((plan.sellListing ?? 0).toString());
  const [listingPrice, setListingPrice] = useState(
    plan.listingPrice >= 100 && plan.listingPrice !== 5000 ? plan.listingPrice : 312.5
  );
  const [confirmFinalLock, setConfirmFinalLock] = useState(false);
  const [isLocking, setIsLocking] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ text: string; isError: boolean } | null>(null);

  const isLocked = Boolean(plan.planLocked);

  useEffect(() => {
    const held = Math.max(0, plan.tokensHeld || 0);
    const bPhase = Math.max(0, Math.min(3, plan.boughtPhase ?? 0));
    const minDex = getMinListingRequired(held);
    const maxLive = Math.floor(held * 0.10);

    setTokensHeld(held.toString());
    setBoughtPhase(bPhase);
    setBuyPrice(plan.buyPrice.toString());
    setListingPrice(plan.listingPrice >= 100 && plan.listingPrice !== 5000 ? plan.listingPrice : 312.5);
    setConfirmFinalLock(false);
    setStatusMsg(null);

    if (!plan.planLocked && held > 0 && ((plan.sellListing ?? 0) < minDex || (plan.sellLive ?? 0) > maxLive)) {
      // Auto-rebalance unlocked draft so DEX Listing always reserves at least 10% and Live stays <= 10%
      const draft = computeCompliantSplit(held, bPhase, 10);
      setSellLive(draft.live.toString());
      setSellP2(draft.p2.toString());
      setSellP3(draft.p3.toString());
      setSellP4(draft.p4.toString());
      setSellListing(draft.list.toString());
    } else {
      setSellLive((plan.sellLive ?? 0).toString());
      setSellP2((plan.sellPhase2 ?? 0).toString());
      setSellP3((plan.sellPhase3 ?? 0).toString());
      setSellP4((plan.sellPhase4 ?? 0).toString());
      setSellListing((plan.sellListing ?? minDex).toString());
    }
  }, [plan, isOpen]);

  if (!isOpen) return null;

  const nHeld = Math.max(0, parseFloat(tokensHeld) || 0);
  const nBuyPrice = Math.max(0, parseFloat(buyPrice) || 0);
  const nLive = Math.max(0, parseFloat(sellLive) || 0);
  const nP2 = Math.max(0, parseFloat(sellP2) || 0);
  const nP3 = Math.max(0, parseFloat(sellP3) || 0);
  const nP4 = Math.max(0, parseFloat(sellP4) || 0);
  const nList = Math.max(0, parseFloat(sellListing) || 0);

  // Strict Rules:
  // 1) Live Phase Sale: 0% to Max 10%
  // 2) DEX / Listing Hold: Compulsory Minimum 10% (or more)
  const maxLiveAllowed = Math.floor(nHeld * 0.10);
  const minListingRequired = getMinListingRequired(nHeld);
  const livePct = nHeld > 0 ? (nLive / nHeld) * 100 : 0;
  const listingPct = nHeld > 0 ? (nList / nHeld) * 100 : 0;
  const isLiveAboveMax = nLive > maxLiveAllowed;
  const isListingBelowMin = nHeld > 0 && nList < minListingRequired;

  // Prices based on phase & Hybrid Pro 80/10/10 Phase 2-4 Resale Split
  const livePrice = PHASES[boughtPhase]?.price || 0.5;
  const vLive = nLive * livePrice; // Phase 1 Live: 100% Seller
  const vP2Gross = boughtPhase < 1 ? nP2 * PHASES[1].price : 0;
  const vP3Gross = boughtPhase < 2 ? nP3 * PHASES[2].price : 0;
  const vP4Gross = boughtPhase < 3 ? nP4 * PHASES[3].price : 0;
  const vP2 = vP2Gross * 0.8; // 80% Seller net
  const vP3 = vP3Gross * 0.8; // 80% Seller net
  const vP4 = vP4Gross * 0.8; // 80% Seller net
  const vSponsorRoyalty = (vP2Gross + vP3Gross + vP4Gross) * 0.1; // 10% Direct Sponsor
  const vCommunityPool = (vP2Gross + vP3Gross + vP4Gross) * 0.1; // 10% Community Salary Pool
  const vList = nList * listingPrice;

  const totalAssigned =
    nLive +
    (boughtPhase < 1 ? nP2 : 0) +
    (boughtPhase < 2 ? nP3 : 0) +
    (boughtPhase < 3 ? nP4 : 0) +
    nList;
  const totalProceeds = vLive + vP2 + vP3 + vP4 + vList;
  const totalInvested = nHeld * nBuyPrice;
  const remaining = Number((nHeld - totalAssigned).toFixed(4));
  const bonusTokensHeld = plan.bonusTokensLocked || 0;

  // Percentage breakdown for split bar
  const pctLive = nHeld > 0 ? Math.min(100, (nLive / nHeld) * 100) : 0;
  const pctP2 = nHeld > 0 && boughtPhase < 1 ? Math.min(100, (nP2 / nHeld) * 100) : 0;
  const pctP3 = nHeld > 0 && boughtPhase < 2 ? Math.min(100, (nP3 / nHeld) * 100) : 0;
  const pctP4 = nHeld > 0 && boughtPhase < 3 ? Math.min(100, (nP4 / nHeld) * 100) : 0;
  const pctList = nHeld > 0 ? Math.min(100, (nList / nHeld) * 100) : 0;
  const pctUnassigned = nHeld > 0 && remaining > 0 ? Math.min(100, (remaining / nHeld) * 100) : 0;

  // Starter fixed 10/30/30/20/10 preset (strictly preserves >= 10% DEX Listing & <= 10% Live)
  const handleApplyStarterPreset = () => {
    const live10 = Math.min(maxLiveAllowed, Math.floor(nHeld * 0.1));
    const list10 = minListingRequired;
    const futurePool = Math.max(0, nHeld - live10 - list10);

    if (boughtPhase === 0) {
      const p2 = Math.min(futurePool, Math.round(nHeld * 0.3));
      const p3 = Math.min(Math.max(0, futurePool - p2), Math.round(nHeld * 0.3));
      const p4 = Math.max(0, futurePool - p2 - p3);
      setSellLive(live10.toString());
      setSellP2(p2.toString());
      setSellP3(p3.toString());
      setSellP4(p4.toString());
      setSellListing(list10.toString());
    } else if (boughtPhase === 1) {
      const p3 = Math.min(futurePool, Math.round(futurePool * 0.55));
      const p4 = Math.max(0, futurePool - p3);
      setSellLive(live10.toString());
      setSellP2('0');
      setSellP3(p3.toString());
      setSellP4(p4.toString());
      setSellListing(list10.toString());
    } else if (boughtPhase === 2) {
      setSellLive(live10.toString());
      setSellP2('0');
      setSellP3('0');
      setSellP4(futurePool.toString());
      setSellListing(list10.toString());
    } else {
      setSellLive(live10.toString());
      setSellP2('0');
      setSellP3('0');
      setSellP4('0');
      setSellListing(Math.max(list10, nHeld - live10).toString());
    }
  };

  // Preset percentage buttons for Live sale (0% Hold or Max 10%, ALWAYS keeping >= 10% DEX Listing)
  const handleSetLivePercent = (pct: number) => {
    const split = computeCompliantSplit(nHeld, boughtPhase, pct);
    setSellLive(split.live.toString());
    setSellP2(split.p2.toString());
    setSellP3(split.p3.toString());
    setSellP4(split.p4.toString());
    setSellListing(split.list.toString());
  };

  // Preset percentage buttons for DEX Listing (10% Min, 20%, 50%) — proportionally scales P2-P4 to stay within nHeld
  const handleSetDexPercent = (pct: number) => {
    const desiredDex = Math.max(minListingRequired, Math.ceil(nHeld * (pct / 100)));
    const clampedDex = Math.min(nHeld, desiredDex);
    let safeLive = Math.min(nLive, maxLiveAllowed, Math.max(0, nHeld - clampedDex));
    if (safeLive < 0) safeLive = 0;

    const futurePool = Math.max(0, nHeld - safeLive - clampedDex);
    setSellLive(safeLive.toString());
    setSellListing(clampedDex.toString());

    if (boughtPhase === 0) {
      const p2 = Math.min(futurePool, Math.round(futurePool * 0.35));
      const p3 = Math.min(Math.max(0, futurePool - p2), Math.round(futurePool * 0.35));
      const p4 = Math.max(0, futurePool - p2 - p3);
      setSellP2(p2.toString());
      setSellP3(p3.toString());
      setSellP4(p4.toString());
    } else if (boughtPhase === 1) {
      const p3 = Math.min(futurePool, Math.round(futurePool * 0.55));
      const p4 = Math.max(0, futurePool - p3);
      setSellP2('0');
      setSellP3(p3.toString());
      setSellP4(p4.toString());
    } else if (boughtPhase === 2) {
      setSellP2('0');
      setSellP3('0');
      setSellP4(futurePool.toString());
    } else {
      setSellP2('0');
      setSellP3('0');
      setSellP4('0');
    }
  };

  const handlePhaseChange = (phaseIdx: number) => {
    setBoughtPhase(phaseIdx);
    const pPrice = PHASES[phaseIdx]?.price || 0.5;
    setBuyPrice(pPrice.toString());
    const split = computeCompliantSplit(nHeld, phaseIdx, livePct > 0 ? 10 : 0);
    setSellLive(split.live.toString());
    setSellP2(split.p2.toString());
    setSellP3(split.p3.toString());
    setSellP4(split.p4.toString());
    setSellListing(split.list.toString());
  };

  const handleSave = async () => {
    if (isLocked) {
      setStatusMsg({
        text: '🔒 Your Sell Plan is already locked and cannot be edited again.',
        isError: true,
      });
      return;
    }

    if (!walletConnected) {
      onConnectWallet?.();
      setStatusMsg({
        text: 'Please connect your Web3 wallet first to sign the on-chain Escrow Lock.',
        isError: true,
      });
      return;
    }

    if (nHeld <= 0) {
      setStatusMsg({
        text: 'You must hold at least 1 uBTC to lock a Sell Plan.',
        isError: true,
      });
      return;
    }

    if (isLiveAboveMax) {
      setStatusMsg({
        text: `Live Sale Limit: You can allocate a maximum of 10% (${maxLiveAllowed.toLocaleString('en-US')} uBTC) in the Live phase.`,
        isError: true,
      });
      return;
    }

    if (isListingBelowMin) {
      setStatusMsg({
        text: `Compulsory DEX Rule: Minimum 10% (${minListingRequired.toLocaleString('en-US')} uBTC) or more must be kept for DEX Listing.`,
        isError: true,
      });
      return;
    }

    if (totalAssigned > nHeld + 0.0001) {
      setStatusMsg({
        text: `Allocation exceeds tokens held by ${(totalAssigned - nHeld).toLocaleString('en-US')} uBTC.`,
        isError: true,
      });
      return;
    }

    if (!confirmFinalLock) {
      setStatusMsg({
        text: 'Please check the confirmation box below to confirm this allocation is final and cannot be edited.',
        isError: true,
      });
      return;
    }

    const q1 = Math.max(0, Math.floor(nLive));
    const q2 = boughtPhase < 1 ? Math.max(0, Math.floor(nP2)) : 0;
    const q3 = boughtPhase < 2 ? Math.max(0, Math.floor(nP3)) : 0;
    const q4 = boughtPhase < 3 ? Math.max(0, Math.floor(nP4)) : 0;
    const qList = Math.max(minListingRequired, Math.floor(nList));
    const totalEscrow = q1 + q2 + q3 + q4;

    if (totalEscrow <= 0 && qList < minListingRequired) {
      setStatusMsg({
        text: 'Allocate at least 1 uBTC into Phase 1–4 or DEX Listing before locking.',
        isError: true,
      });
      return;
    }

    setIsLocking(true);

    try {
      let lockTxHash: string | undefined;
      let serialSummary = 'DEX Listing Locked';

      if (totalEscrow > 0) {
        setStatusMsg({
          text: `Step 1/2: Authorizing ${totalEscrow.toLocaleString('en-US')} uBTC for Router Escrow (${qList.toLocaleString('en-US')} uBTC stays in wallet for DEX)…`,
          isError: false,
        });
        const lockRes = await executeLockSellPlanOnChain({
          chainId,
          ubtcContract,
          presaleContract,
          phase1Amount: q1,
          phase2Amount: q2,
          phase3Amount: q3,
          phase4Amount: q4,
          onProgress: (msg) => setStatusMsg({ text: msg, isError: false }),
        });
        lockTxHash = lockRes.txHash;
        serialSummary =
          Object.entries(lockRes.serialsByPhase)
            .map(([p, s]) => `P${Number(p) + 1}:#${s}`)
            .join(' ') || 'Queued';
      }

      const updated: SellPlan = {
        ...plan,
        tokensHeld: nHeld,
        buyPrice: nBuyPrice,
        boughtPhase,
        sellLive: q1,
        sellPhase2: q2,
        sellPhase3: q3,
        sellPhase4: q4,
        sellListing: qList,
        listingPrice,
        planLocked: true,
        planLockedAt: new Date().toISOString(),
      };

      onSavePlan(updated, lockTxHash);
      setStatusMsg({
        text: lockTxHash
          ? `🔒 Locked On-Chain (${serialSummary}) · Tx: ${lockTxHash.slice(0, 12)}…`
          : '🔒 DEX Listing Hold Plan Locked!',
        isError: false,
      });
      setTimeout(() => {
        setStatusMsg(null);
        onClose();
      }, 2200);
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'On-chain escrow lock failed.',
        isError: true,
      });
    } finally {
      setIsLocking(false);
    }
  };

  const handleReset = () => {
    if (isLocked) return;
    const split = computeCompliantSplit(nHeld, 0, 10);
    setBoughtPhase(0);
    setBuyPrice('0.5');
    setSellLive(split.live.toString());
    setSellP2(split.p2.toString());
    setSellP3(split.p3.toString());
    setSellP4(split.p4.toString());
    setSellListing(split.list.toString());
    setListingPrice(312.5);
    setStatusMsg({
      text: 'Reset to compliant split: Max 10% Live · Min 10% DEX Listing · 80% Future Phases.',
      isError: false,
    });
    setTimeout(() => setStatusMsg(null), 2400);
  };

  return (
    <div
      className="sheet fixed inset-0 z-50 bg-[#03050c]/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="panel bg-[#0b1f31] border border-[#1d3a4c] rounded-t-3xl sm:rounded-3xl w-full max-w-[480px] max-h-[94dvh] overflow-y-auto p-5 shadow-2xl animate-in fade-in slide-in-from-bottom duration-200"
        role="dialog"
        aria-modal="true"
        aria-labelledby="plan-title"
      >
        {/* Header */}
        <div className="ph flex justify-between items-center mb-2">
          <div>
            <b id="plan-title" className="text-lg font-bold text-white font-display flex items-center gap-2">
              <span>Phase Sale Allotment</span>
              {isLocked && (
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#ffd700]/20 text-[#ffd700] border border-[#ffd700]/40 font-mono">
                  🔒 LOCKED
                </span>
              )}
            </b>
            <span className="text-[11px] text-[#3ddbd0]">
              Strict Rule: 0–10% Max Live · Min 10%+ DEX Listing · Final Lock
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-full bg-[#173246] hover:bg-[#1d3a4c] text-[#8fb0b8] hover:text-white grid place-items-center text-sm transition-colors cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Locked vs One-Time Lock Warning Banner */}
        {isLocked ? (
          <div className="bg-[#ffd700]/10 border border-[#ffd700]/40 rounded-2xl p-3 mb-3 text-xs text-[#ffd700]">
            <b className="block text-sm mb-0.5">🔒 Sell Plan Permanently Locked (Read-Only)</b>
            <p className="text-[#e6f4f5]/90 leading-snug">
              You have already confirmed how many tokens to sell in each phase. This allocation is permanently locked and cannot be edited again.
            </p>
            {plan.planLockedAt && (
              <span className="block text-[10px] font-mono text-[#ffd700]/80 mt-1">
                Locked on: {new Date(plan.planLockedAt).toLocaleString()}
              </span>
            )}
          </div>
        ) : (
          <div className="bg-[#ffb347]/10 border border-[#ffb347]/35 rounded-2xl p-2.5 mb-3 text-[11px] text-[#ffb347] leading-snug">
            <b>⚠️ Strict Tokenomics &amp; One-Time Decision:</b> Live Phase accepts{' '}
            <b className="text-white">0% to Max 10%</b>, and DEX Listing requires{' '}
            <b className="text-white">Minimum 10% (≥{minListingRequired.toLocaleString('en-US')} uBTC)</b>. Once locked, allocations are final.
          </div>
        )}

        {/* Phase Bought Selector */}
        <div className="mb-3">
          <label className="block text-xs text-[#8fb0b8] mb-1">Select Purchase Phase</label>
          <div className={`grid grid-cols-2 sm:grid-cols-4 bg-[#0f2536] p-1 rounded-xl border border-[#1d3a4c] gap-1 ${isLocked ? 'opacity-65' : ''}`}>
            {[
              { id: 0, label: 'Phase 1', price: '$0.50' },
              { id: 1, label: 'Phase 2', price: '$2.50' },
              { id: 2, label: 'Phase 3', price: '$12.50' },
              { id: 3, label: 'Phase 4', price: '$62.50' },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                disabled={isLocked}
                onClick={() => handlePhaseChange(p.id)}
                className={`py-1.5 px-1 rounded-lg text-xs font-semibold transition-all text-center ${
                  isLocked ? 'cursor-not-allowed' : 'cursor-pointer'
                } ${
                  boughtPhase === p.id
                    ? 'bg-[#0b7f86] text-white shadow'
                    : 'text-[#8fb0b8] hover:text-white hover:bg-[#173246]'
                }`}
              >
                <span className="block text-[11px] leading-tight">{p.label}</span>
                <span className="text-[10px] opacity-80 font-mono">{p.price}</span>
              </button>
            ))}
          </div>
        </div>

        {/* 2 Top Inputs: Tokens held & Buy price */}
        <div className="two grid grid-cols-2 gap-2.5 mb-3">
          <div>
            <label className="block text-xs text-[#8fb0b8] mb-1">Tokens you hold</label>
            <div className="inp flex items-center bg-[#0f2536] border border-[#1d3a4c] rounded-xl px-2.5 py-1 focus-within:border-[#3ddbd0]">
              <input
                type="number"
                min="0"
                disabled={isLocked || (walletConnected && (plan.tokensHeld || 0) > 0)}
                value={tokensHeld}
                onChange={(e) => setTokensHeld(e.target.value)}
                inputMode="decimal"
                className="w-full bg-transparent border-0 text-white font-semibold text-sm py-1.5 outline-none font-mono disabled:opacity-70 disabled:cursor-not-allowed"
              />
              <span className="text-[11px] text-[#8fb0b8] pl-1 font-mono">uBTC</span>
            </div>
          </div>

          <div>
            <label className="block text-xs text-[#8fb0b8] mb-1">Your buy price</label>
            <div className="inp flex items-center bg-[#0f2536] border border-[#1d3a4c] rounded-xl px-2.5 py-1 focus-within:border-[#3ddbd0]">
              <input
                type="number"
                min="0"
                step="any"
                disabled={isLocked || (walletConnected && (plan.tokensHeld || 0) > 0)}
                value={buyPrice}
                onChange={(e) => setBuyPrice(e.target.value)}
                inputMode="decimal"
                className="w-full bg-transparent border-0 text-white font-semibold text-sm py-1.5 outline-none font-mono disabled:opacity-70 disabled:cursor-not-allowed"
              />
              <span className="text-[11px] text-[#8fb0b8] pl-1 font-mono">USD</span>
            </div>
          </div>
        </div>

        {/* SECTION 1: LIVE SALE CAP (0% to Maximum 10% Only) */}
        <div
          className={`card rounded-2xl p-3.5 mb-3 border transition-colors ${
            isLiveAboveMax
              ? 'bg-[#ff5f6d]/10 border-[#ff5f6d]/50'
              : 'bg-gradient-to-r from-[#0b7f86]/25 to-[#0f2536] border-[#3ddbd0]/40'
          }`}
        >
          <div className="flex justify-between items-center mb-1.5">
            <span className="text-xs font-bold text-white flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#34e0a1] animate-pulse" />
              Live Phase Sale Allotment
              <span className="px-2 py-0.2 rounded-full text-[10px] bg-[#ffd700]/20 text-[#ffd700] font-mono">
                0% – 10% Max
              </span>
            </span>
            <span className="text-xs font-mono font-bold text-white">
              ${vLive.toLocaleString('en-US', { maximumFractionDigits: 2 })}
            </span>
          </div>

          <div className="flex items-center gap-2 mb-2">
            <div className="inp flex-1 flex items-center bg-[#0b1f31] border border-[#1d3a4c] rounded-xl px-3 py-1">
              <input
                type="number"
                min={0}
                max={maxLiveAllowed}
                disabled={isLocked}
                value={sellLive}
                onChange={(e) => setSellLive(e.target.value)}
                inputMode="decimal"
                aria-label="Tokens to sell in Live Phase"
                className="w-full bg-transparent border-0 text-white font-bold text-sm py-1 outline-none font-mono disabled:opacity-60 disabled:cursor-not-allowed"
              />
              <span className="text-xs text-[#8fb0b8] pl-1">
                uBTC ({livePct.toFixed(0)}% / Max {maxLiveAllowed})
              </span>
            </div>
          </div>

          {/* Quick preset buttons (0% Hold or Max 10%, preserving >= 10% DEX) */}
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-[#8fb0b8] text-[10px]">Presets:</span>
            <button
              type="button"
              disabled={isLocked}
              onClick={() => handleSetLivePercent(0)}
              className="px-2 py-0.5 rounded-md bg-[#173246] hover:bg-[#0b7f86] text-white transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              0% Hold
            </button>
            <button
              type="button"
              disabled={isLocked}
              onClick={() => handleSetLivePercent(10)}
              className="px-2 py-0.5 rounded-md bg-[#34e0a1]/20 border border-[#34e0a1]/40 text-[#34e0a1] font-semibold hover:bg-[#34e0a1] hover:text-[#04202a] transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              10% Max Live
            </button>
            <button
              type="button"
              disabled={isLocked}
              onClick={handleApplyStarterPreset}
              className="px-2 py-0.5 rounded-md bg-[#3ddbd0]/15 border border-[#3ddbd0]/40 text-[#3ddbd0] font-semibold hover:bg-[#3ddbd0] hover:text-[#04202a] transition-all cursor-pointer ml-auto disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Starter 10/30/30/20/10
            </button>
          </div>

          {/* Rule feedback message */}
          {isLiveAboveMax ? (
            <p className="text-[11px] text-[#ff5f6d] font-semibold mt-2 flex items-center gap-1">
              <span>⚠️</span>
              Maximum 10% ({maxLiveAllowed.toLocaleString('en-US')} uBTC) allowed in the Live phase!
            </p>
          ) : (
            <p className="text-[11px] text-[#34e0a1] mt-2 flex items-center gap-1">
              <span>✓</span>
              Live: {livePct.toFixed(0)}% (0–10% allowed).{' '}
              {Math.max(0, nHeld - nLive).toLocaleString('en-US')} uBTC across Future Phases + DEX Listing.
            </p>
          )}
        </div>

        {/* SECTION 2: FUTURE PHASES & COMPULSORY DEX LISTING */}
        <div className="space-y-2 border-y border-[#1d3a4c] py-2.5 mb-3">
          <div className="flex justify-between items-center text-xs text-[#8fb0b8] mb-1">
            <span className="font-semibold text-white">Future Phases (Escrow) + DEX Hold</span>
            <span>
              Available to split: <b className="text-white font-mono">{Math.max(0, nHeld - nLive).toLocaleString('en-US')} uBTC</b>
            </span>
          </div>

          {/* Phase 2 (Only available if bought in Phase 1) */}
          {boughtPhase < 1 ? (
            <div className="pl grid grid-cols-[1fr_120px_60px] gap-2 items-center py-1">
              <div>
                <b className="text-xs font-semibold text-white flex items-center">
                  <i className="dot w-2 h-2 rounded-sm bg-[#3ddbd0] inline-block mr-1.5" />
                  Phase 2 Sale
                </b>
                <small className="block text-[11px] text-[#8fb0b8]">$2.50 per token</small>
              </div>
              <div className="inp flex items-center bg-[#0f2536] border border-[#1d3a4c] rounded-lg px-2 py-0.5">
                <input
                  type="number"
                  min="0"
                  disabled={isLocked}
                  value={sellP2}
                  onChange={(e) => setSellP2(e.target.value)}
                  inputMode="decimal"
                  aria-label="Tokens to sell in Phase 2"
                  className="w-full bg-transparent border-0 text-white text-xs py-1 outline-none font-mono disabled:opacity-60 disabled:cursor-not-allowed"
                />
                <span className="text-[10px] text-[#8fb0b8] pl-1">tokens</span>
              </div>
              <div className="pv text-right font-bold text-xs text-white font-mono">
                ${vP2.toLocaleString('en-US', { maximumFractionDigits: 0 })}
              </div>
            </div>
          ) : (
            <div className="text-[11px] text-[#8fb0b8] italic py-0.5">
              Phase 2 skipped (you bought in Phase {boughtPhase + 1}).
            </div>
          )}

          {/* Phase 3 (Available if bought in Phase 1 or 2) */}
          {boughtPhase < 2 ? (
            <div className="pl grid grid-cols-[1fr_120px_60px] gap-2 items-center py-1">
              <div>
                <b className="text-xs font-semibold text-white flex items-center">
                  <i className="dot w-2 h-2 rounded-sm bg-[#3fc1ff] inline-block mr-1.5" />
                  Phase 3 Sale
                </b>
                <small className="block text-[11px] text-[#8fb0b8]">$12.50 per token</small>
              </div>
              <div className="inp flex items-center bg-[#0f2536] border border-[#1d3a4c] rounded-lg px-2 py-0.5">
                <input
                  type="number"
                  min="0"
                  disabled={isLocked}
                  value={sellP3}
                  onChange={(e) => setSellP3(e.target.value)}
                  inputMode="decimal"
                  aria-label="Tokens to sell in Phase 3"
                  className="w-full bg-transparent border-0 text-white text-xs py-1 outline-none font-mono disabled:opacity-60 disabled:cursor-not-allowed"
                />
                <span className="text-[10px] text-[#8fb0b8] pl-1">tokens</span>
              </div>
              <div className="pv text-right font-bold text-xs text-white font-mono">
                ${vP3.toLocaleString('en-US', { maximumFractionDigits: 0 })}
              </div>
            </div>
          ) : (
            <div className="text-[11px] text-[#8fb0b8] italic py-0.5">
              Phase 3 skipped (you bought in Phase {boughtPhase + 1}).
            </div>
          )}

          {/* Phase 4 (Available if bought in Phase 1, 2 or 3) */}
          {boughtPhase < 3 ? (
            <div className="pl grid grid-cols-[1fr_120px_60px] gap-2 items-center py-1">
              <div>
                <b className="text-xs font-semibold text-white flex items-center">
                  <i className="dot w-2 h-2 rounded-sm bg-[#a78bfa] inline-block mr-1.5" />
                  Phase 4 Sale
                </b>
                <small className="block text-[11px] text-[#8fb0b8]">$62.50 per token</small>
              </div>
              <div className="inp flex items-center bg-[#0f2536] border border-[#1d3a4c] rounded-lg px-2 py-0.5">
                <input
                  type="number"
                  min="0"
                  disabled={isLocked}
                  value={sellP4}
                  onChange={(e) => setSellP4(e.target.value)}
                  inputMode="decimal"
                  aria-label="Tokens to sell in Phase 4"
                  className="w-full bg-transparent border-0 text-white text-xs py-1 outline-none font-mono disabled:opacity-60 disabled:cursor-not-allowed"
                />
                <span className="text-[10px] text-[#8fb0b8] pl-1">tokens</span>
              </div>
              <div className="pv text-right font-bold text-xs text-white font-mono">
                ${vP4.toLocaleString('en-US', { maximumFractionDigits: 0 })}
              </div>
            </div>
          ) : (
            <div className="text-[11px] text-[#8fb0b8] italic py-0.5">
              Phase 4 skipped (you bought in Phase 4).
            </div>
          )}

          {/* Compulsory Minimum 10% DEX Listing */}
          <div
            className={`rounded-xl p-2.5 border transition-colors ${
              isListingBelowMin
                ? 'bg-[#ff5f6d]/10 border-[#ff5f6d]/60'
                : 'bg-[#081826]/70 border-[#ffb347]/35'
            }`}
          >
            <div className="pl grid grid-cols-[1fr_120px_60px] gap-2 items-center">
              <div>
                <b className="text-xs font-semibold text-white flex items-center gap-1.5 flex-wrap">
                  <i className="dot w-2 h-2 rounded-sm bg-[#ffb347] inline-block" />
                  <span>DEX Listing</span>
                  <span className="px-1.5 py-0.2 rounded bg-[#ffb347]/20 text-[#ffb347] text-[9px] font-mono">
                    Min 10%+
                  </span>
                </b>
                <small className="flex items-center gap-1 text-[11px] text-[#8fb0b8] mt-0.5">
                  <select
                    disabled={isLocked}
                    value={listingPrice}
                    onChange={(e) => setListingPrice(Number(e.target.value))}
                    aria-label="Listing price"
                    className="bg-[#0f2536] text-white border border-[#1d3a4c] rounded px-1 text-[11px] outline-none disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    <option value={250}>$250</option>
                    <option value={300}>$300</option>
                    <option value={312.5}>$312.50</option>
                  </select>
                  per token
                </small>
              </div>
              <div className="inp flex items-center bg-[#0f2536] border border-[#1d3a4c] rounded-lg px-2 py-0.5">
                <input
                  type="number"
                  min={minListingRequired}
                  disabled={isLocked}
                  value={sellListing}
                  onChange={(e) => setSellListing(e.target.value)}
                  inputMode="decimal"
                  aria-label="Tokens to sell at listing"
                  className="w-full bg-transparent border-0 text-white text-xs py-1 outline-none font-mono disabled:opacity-60 disabled:cursor-not-allowed"
                />
                <span className="text-[10px] text-[#8fb0b8] pl-1">{listingPct.toFixed(0)}%</span>
              </div>
              <div className="pv text-right font-bold text-xs text-white font-mono">
                ${vList.toLocaleString('en-US', { maximumFractionDigits: 0 })}
              </div>
            </div>

            {!isLocked && nHeld > 0 && (
              <div className="flex items-center justify-between gap-2 mt-2 pt-1.5 border-t border-[#1d3a4c]/50 text-[10px]">
                <span className={isListingBelowMin ? 'text-[#ff5f6d] font-semibold' : 'text-[#8fb0b8]'}>
                  {isListingBelowMin
                    ? `⚠️ Min ${minListingRequired} uBTC (10%) required in DEX!`
                    : `✓ Wallet holds ${nList.toLocaleString('en-US')} uBTC for DEX (${listingPct.toFixed(0)}%)`}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleSetDexPercent(10)}
                    className="px-1.5 py-0.5 rounded bg-[#ffb347]/20 text-[#ffb347] hover:bg-[#ffb347] hover:text-[#04202a] font-mono font-bold transition-colors cursor-pointer"
                  >
                    10% Min
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetDexPercent(20)}
                    className="px-1.5 py-0.5 rounded bg-[#173246] text-[#8fb0b8] hover:text-white font-mono transition-colors cursor-pointer"
                  >
                    20%
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetDexPercent(50)}
                    className="px-1.5 py-0.5 rounded bg-[#173246] text-[#8fb0b8] hover:text-white font-mono transition-colors cursor-pointer"
                  >
                    50%
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Dynamic proportional split bar */}
        <div
          className="split flex h-3.5 rounded-full overflow-hidden bg-[#173246] mb-2.5"
          role="img"
          aria-label="Share of tokens per sale"
        >
          <i
            style={{ width: `${pctLive}%`, backgroundColor: '#34e0a1' }}
            className="block h-full transition-all duration-300"
            title={`Live Sale: ${nLive} uBTC (${pctLive.toFixed(0)}%)`}
          />
          {boughtPhase < 1 && (
            <i
              style={{ width: `${pctP2}%`, backgroundColor: '#3ddbd0' }}
              className="block h-full transition-all duration-300"
              title={`Phase 2: ${nP2} uBTC (${pctP2.toFixed(0)}%)`}
            />
          )}
          {boughtPhase < 2 && (
            <i
              style={{ width: `${pctP3}%`, backgroundColor: '#3fc1ff' }}
              className="block h-full transition-all duration-300"
              title={`Phase 3: ${nP3} uBTC (${pctP3.toFixed(0)}%)`}
            />
          )}
          {boughtPhase < 3 && (
            <i
              style={{ width: `${pctP4}%`, backgroundColor: '#a78bfa' }}
              className="block h-full transition-all duration-300"
              title={`Phase 4: ${nP4} uBTC (${pctP4.toFixed(0)}%)`}
            />
          )}
          <i
            style={{ width: `${pctList}%`, backgroundColor: '#ffb347' }}
            className="block h-full transition-all duration-300"
            title={`Listing: ${nList} uBTC (${pctList.toFixed(0)}%)`}
          />
          {pctUnassigned > 0 && (
            <i
              style={{ width: `${pctUnassigned}%`, backgroundColor: '#3a5568' }}
              className="block h-full transition-all duration-300"
              title={`Unassigned: ${remaining} uBTC`}
            />
          )}
        </div>

        {/* Legend */}
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[#8fb0b8] mb-3">
          <span className="flex items-center gap-1">
            <i className="w-2 h-2 rounded-sm bg-[#34e0a1] inline-block" /> Live ({pctLive.toFixed(0)}%)
          </span>
          {boughtPhase < 1 && (
            <span className="flex items-center gap-1">
              <i className="w-2 h-2 rounded-sm bg-[#3ddbd0] inline-block" /> Phase 2 ({pctP2.toFixed(0)}%)
            </span>
          )}
          {boughtPhase < 2 && (
            <span className="flex items-center gap-1">
              <i className="w-2 h-2 rounded-sm bg-[#3fc1ff] inline-block" /> Phase 3 ({pctP3.toFixed(0)}%)
            </span>
          )}
          {boughtPhase < 3 && (
            <span className="flex items-center gap-1">
              <i className="w-2 h-2 rounded-sm bg-[#a78bfa] inline-block" /> Phase 4 ({pctP4.toFixed(0)}%)
            </span>
          )}
          <span className="flex items-center gap-1">
            <i className="w-2 h-2 rounded-sm bg-[#ffb347] inline-block" /> DEX Listing ({pctList.toFixed(0)}%)
          </span>
          {remaining > 0 && (
            <span className="flex items-center gap-1">
              <i className="w-2 h-2 rounded-sm bg-[#3a5568] inline-block" /> Unassigned
            </span>
          )}
        </div>

        {/* Financial Summary */}
        <div className="space-y-1.5 text-xs text-[#8fb0b8] mb-2.5 bg-[#0f2536] p-2.5 rounded-xl border border-[#1d3a4c]">
          <div className="flex justify-between">
            <span>Total Invested</span>
            <b className="text-white font-mono tabular-nums">
              ${totalInvested.toLocaleString('en-US', { maximumFractionDigits: 2 })}
            </b>
          </div>
          <div className="flex justify-between">
            <span>Seller Net Proceeds (P1 100% · P2–P4 80%)</span>
            <b className="text-[#34e0a1] font-mono tabular-nums">
              ${totalProceeds.toLocaleString('en-US', { maximumFractionDigits: 2 })}
            </b>
          </div>
          {(vSponsorRoyalty > 0 || vCommunityPool > 0) && (
            <div className="flex justify-between text-[11px] text-[#8fb0b8]">
              <span>P2–P4 Ecosystem Split (10% Sponsor · 10% Salary Pool)</span>
              <span className="font-mono text-[#3ddbd0] tabular-nums">
                ${(vSponsorRoyalty + vCommunityPool).toLocaleString('en-US', { maximumFractionDigits: 2 })}
              </span>
            </div>
          )}
          {bonusTokensHeld > 0 && (
            <div className="flex justify-between text-[11px] text-[#ffd700]">
              <span>Elite / Fast-Track Locked Bonus (Unlocks Listing)</span>
              <b className="font-mono tabular-nums">+{bonusTokensHeld.toLocaleString('en-US')} uBTC</b>
            </div>
          )}
          <div className="flex justify-between pt-1 border-t border-[#1d3a4c]/60">
            <span>Projected Net ROI</span>
            <b className="text-[#3ddbd0] font-mono tabular-nums">
              {totalInvested > 0 ? `+${Math.round(((totalProceeds - totalInvested) / totalInvested) * 100)}%` : '0%'}
            </b>
          </div>
        </div>

        {/* Validation / Status Message */}
        <p
          className={`text-xs min-h-[20px] mb-3 ${
            isLiveAboveMax || isListingBelowMin || remaining < 0
              ? 'text-[#ff5f6d] font-semibold'
              : 'text-[#8fb0b8]'
          }`}
          role="status"
        >
          {isLiveAboveMax
            ? `⚠️ Cannot save: Maximum 10% (${maxLiveAllowed.toLocaleString('en-US')} uBTC) can be sold in the Live phase.`
            : isListingBelowMin
            ? `⚠️ Compulsory DEX Rule: Allocate at least 10% (${minListingRequired.toLocaleString('en-US')} uBTC) to DEX Listing.`
            : remaining < 0
            ? `Warning: You allocated ${(-remaining).toLocaleString('en-US')} more tokens than you hold.`
            : remaining > 0
            ? `${remaining.toLocaleString('en-US')} uBTC unassigned + ${nList.toLocaleString('en-US')} uBTC DEX Listing stay in your wallet; only Phases 1–4 enter Router Escrow.`
            : `Phases 1–4 lock in Router Escrow; ${nList.toLocaleString('en-US')} uBTC (${listingPct.toFixed(0)}%) DEX Listing stays in your wallet.`}
        </p>

        {/* One-Time Lock Confirmation Checkbox (Shown only before locking) */}
        {!isLocked && (
          <label className="flex items-start gap-2 bg-[#081826] border border-[#1d3a4c] rounded-xl p-2.5 mb-3 cursor-pointer text-xs text-[#e6f4f5]">
            <input
              type="checkbox"
              checked={confirmFinalLock}
              onChange={(e) => setConfirmFinalLock(e.target.checked)}
              className="mt-0.5 accent-[#34e0a1] cursor-pointer"
            />
            <span className="leading-snug">
              I confirm that this phase allocation is <b className="text-[#ffd700]">final</b> — once locked, it cannot be edited again.
            </span>
          </label>
        )}

        {/* Action Buttons */}
        {isLocked ? (
          <div className="flex gap-2">
            <div className="flex-1 bg-[#173246]/70 border border-[#ffd700]/30 text-[#ffd700] rounded-xl py-3 font-semibold text-xs text-center select-none">
              🔒 Locked — Edit Disabled
            </div>
            <button
              type="button"
              onClick={onClose}
              className="px-5 bg-[#0b7f86] hover:brightness-110 text-white rounded-xl py-3 font-semibold text-sm transition-all cursor-pointer"
            >
              Close
            </button>
          </div>
        ) : (
          <div className="flex gap-2">
            <button
              type="button"
              disabled={isLocking || isLiveAboveMax || isListingBelowMin || remaining < 0 || !confirmFinalLock || nHeld <= 0}
              onClick={() => void handleSave()}
              className={`btn flex-1 bg-[#0b7f86] hover:brightness-110 active:scale-[0.99] text-white rounded-xl py-3 font-semibold text-sm transition-all shadow-md cursor-pointer ${
                isLocking || isLiveAboveMax || isListingBelowMin || remaining < 0 || !confirmFinalLock || nHeld <= 0
                  ? 'opacity-40 cursor-not-allowed'
                  : ''
              }`}
            >
              {isLocking ? 'Locking Escrow On-Chain…' : '🔒 Confirm & Lock Plan On-Chain'}
            </button>
            <button
              type="button"
              disabled={isLocking}
              onClick={handleReset}
              className="btn ghost bg-[#173246] hover:bg-[#1d3a4c] active:scale-[0.99] text-[#8fb0b8] hover:text-white rounded-xl py-3 px-4 font-semibold text-xs transition-all cursor-pointer disabled:opacity-40"
            >
              Reset
            </button>
          </div>
        )}

        {statusMsg && (
          <p
            className={`text-xs text-center mt-2 ${
              statusMsg.isError ? 'text-[#ff5f6d]' : 'text-[#34e0a1]'
            }`}
          >
            {statusMsg.text}
          </p>
        )}
      </div>
    </div>
  );
};
