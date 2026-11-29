import React, { useState, useEffect, useMemo } from 'react';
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
  const [sellLive, setSellLive] = useState((plan.sellLive ?? Math.round(plan.tokensHeld * 0.1)).toString());
  const [sellP2, setSellP2] = useState((plan.sellPhase2 ?? 0).toString());
  const [sellP3, setSellP3] = useState((plan.sellPhase3 ?? 0).toString());
  const [sellP4, setSellP4] = useState((plan.sellPhase4 ?? 0).toString());
  const [sellListing, setSellListing] = useState((plan.sellListing ?? 0).toString());
  const [listingPrice, setListingPrice] = useState(plan.listingPrice >= 100 && plan.listingPrice !== 5000 ? plan.listingPrice : 312.5);
  const [confirmFinalLock, setConfirmFinalLock] = useState(false);
  const [isLocking, setIsLocking] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ text: string; isError: boolean } | null>(null);

  const isLocked = Boolean(plan.planLocked);

  useEffect(() => {
    setTokensHeld(plan.tokensHeld.toString());
    setBoughtPhase(plan.boughtPhase ?? 0);
    setBuyPrice(plan.buyPrice.toString());
    setSellLive((plan.sellLive ?? Math.round(plan.tokensHeld * 0.1)).toString());
    setSellP2((plan.sellPhase2 ?? 0).toString());
    setSellP3((plan.sellPhase3 ?? 0).toString());
    setSellP4((plan.sellPhase4 ?? 0).toString());
    setSellListing((plan.sellListing ?? 0).toString());
    setListingPrice(plan.listingPrice >= 100 && plan.listingPrice !== 5000 ? plan.listingPrice : 312.5);
    setConfirmFinalLock(false);
    setStatusMsg(null);
  }, [plan, isOpen]);

  if (!isOpen) return null;

  const nHeld = parseFloat(tokensHeld) || 0;
  const nBuyPrice = parseFloat(buyPrice) || 0;
  const nLive = parseFloat(sellLive) || 0;
  const nP2 = parseFloat(sellP2) || 0;
  const nP3 = parseFloat(sellP3) || 0;
  const nP4 = parseFloat(sellP4) || 0;
  const nList = parseFloat(sellListing) || 0;

  // Rule verification: Maximum 10% allowed in Live phase
  const maxLiveAllowed = Math.floor(nHeld * 0.10);
  const livePct = nHeld > 0 ? (nLive / nHeld) * 100 : 0;
  const isLiveAboveMax = nLive > maxLiveAllowed;

  // Prices based on phase & Hybrid Pro 80/10/10 Phase 2-4 Resale Split
  const livePrice = PHASES[boughtPhase]?.price || 0.50;
  const vLive = nLive * livePrice; // Phase 1 Live: 100% Seller
  const vP2Gross = boughtPhase < 1 ? nP2 * PHASES[1].price : 0;
  const vP3Gross = boughtPhase < 2 ? nP3 * PHASES[2].price : 0;
  const vP4Gross = boughtPhase < 3 ? nP4 * PHASES[3].price : 0;
  const vP2 = vP2Gross * 0.80; // 80% Seller net
  const vP3 = vP3Gross * 0.80; // 80% Seller net
  const vP4 = vP4Gross * 0.80; // 80% Seller net
  const vSponsorRoyalty = (vP2Gross + vP3Gross + vP4Gross) * 0.10; // 10% Direct Sponsor
  const vCommunityPool = (vP2Gross + vP3Gross + vP4Gross) * 0.10; // 10% Community Salary Pool
  const vList = nList * listingPrice;

  const totalAssigned =
    nLive +
    (boughtPhase < 1 ? nP2 : 0) +
    (boughtPhase < 2 ? nP3 : 0) +
    (boughtPhase < 3 ? nP4 : 0) +
    nList;
  const totalProceeds = vLive + vP2 + vP3 + vP4 + vList;
  const totalInvested = nHeld * nBuyPrice;
  const remaining = nHeld - totalAssigned;
  const bonusTokensHeld = plan.bonusTokensLocked || 0;

  // Percentage breakdown for split bar
  const pctLive = nHeld > 0 ? Math.min(100, (nLive / nHeld) * 100) : 0;
  const pctP2 = nHeld > 0 && boughtPhase < 1 ? Math.min(100, (nP2 / nHeld) * 100) : 0;
  const pctP3 = nHeld > 0 && boughtPhase < 2 ? Math.min(100, (nP3 / nHeld) * 100) : 0;
  const pctP4 = nHeld > 0 && boughtPhase < 3 ? Math.min(100, (nP4 / nHeld) * 100) : 0;
  const pctList = nHeld > 0 ? Math.min(100, (nList / nHeld) * 100) : 0;
  const pctUnassigned = nHeld > 0 && remaining > 0 ? Math.min(100, (remaining / nHeld) * 100) : 0;

  // Starter fixed 10/30/30/20/10 preset
  const handleApplyStarterPreset = () => {
    const live10 = Math.floor(nHeld * 0.10);
    if (boughtPhase === 0) {
      const p2_30 = Math.round(nHeld * 0.30);
      const p3_30 = Math.round(nHeld * 0.30);
      const p4_20 = Math.round(nHeld * 0.20);
      const list_10 = Math.max(0, nHeld - live10 - p2_30 - p3_30 - p4_20);
      setSellLive(live10.toString());
      setSellP2(p2_30.toString());
      setSellP3(p3_30.toString());
      setSellP4(p4_20.toString());
      setSellListing(list_10.toString());
    } else if (boughtPhase === 1) {
      const p3_40 = Math.round(nHeld * 0.40);
      const p4_30 = Math.round(nHeld * 0.30);
      const listRem = Math.max(0, nHeld - live10 - p3_40 - p4_30);
      setSellLive(live10.toString());
      setSellP2('0');
      setSellP3(p3_40.toString());
      setSellP4(p4_30.toString());
      setSellListing(listRem.toString());
    } else if (boughtPhase === 2) {
      const p4_60 = Math.round(nHeld * 0.60);
      const listRem = Math.max(0, nHeld - live10 - p4_60);
      setSellLive(live10.toString());
      setSellP2('0');
      setSellP3('0');
      setSellP4(p4_60.toString());
      setSellListing(listRem.toString());
    } else {
      setSellLive(live10.toString());
      setSellP2('0');
      setSellP3('0');
      setSellP4('0');
      setSellListing(Math.max(0, nHeld - live10).toString());
    }
  };

  // Preset percentage buttons for Live sale (capped at Max 10%)
  const handleSetLivePercent = (pct: number) => {
    const safePct = Math.min(10, Math.max(0, pct));
    const amount = Math.floor(nHeld * (safePct / 100));
    setSellLive(amount.toString());

    const leftover = Math.max(0, nHeld - amount);
    if (boughtPhase === 0) {
      const p2Amt = Math.min(leftover, Math.round(nHeld * 0.2));
      const p3Amt = Math.min(Math.max(0, leftover - p2Amt), Math.round(nHeld * 0.3));
      const p4Amt = Math.max(0, leftover - p2Amt - p3Amt);
      setSellP2(p2Amt.toString());
      setSellP3(p3Amt.toString());
      setSellP4(p4Amt.toString());
      setSellListing('0');
    } else if (boughtPhase === 1) {
      const p3Amt = Math.min(leftover, Math.round(nHeld * 0.4));
      const p4Amt = Math.max(0, leftover - p3Amt);
      setSellP3(p3Amt.toString());
      setSellP4(p4Amt.toString());
      setSellListing('0');
    } else if (boughtPhase === 2) {
      const split2 = Math.floor(leftover / 2);
      setSellP4(split2.toString());
      setSellListing((leftover - split2).toString());
    } else {
      setSellListing(leftover.toString());
    }
  };

  const handlePhaseChange = (phaseIdx: number) => {
    setBoughtPhase(phaseIdx);
    const pPrice = PHASES[phaseIdx]?.price || 0.50;
    setBuyPrice(pPrice.toString());
    if (phaseIdx >= 1) setSellP2('0');
    if (phaseIdx >= 2) setSellP3('0');
    if (phaseIdx >= 3) setSellP4('0');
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

    if (isLiveAboveMax) {
      setStatusMsg({
        text: `Live Sale Limit: You can allocate a maximum of 10% (${maxLiveAllowed.toLocaleString('en-US')} uBTC) for the Live phase.`,
        isError: true,
      });
      return;
    }

    if (totalAssigned > nHeld) {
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
    const totalEscrow = q1 + q2 + q3 + q4;

    if (totalEscrow <= 0) {
      setStatusMsg({
        text: 'Allocate at least 1 uBTC into Phase 1–4 to queue an on-chain FIFO Sell Order.',
        isError: true,
      });
      return;
    }

    setIsLocking(true);
    setStatusMsg({
      text: `Step 1/2: Authorizing ${totalEscrow.toLocaleString('en-US')} uBTC for Router Escrow…`,
      isError: false,
    });

    try {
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

      const updated: SellPlan = {
        ...plan,
        tokensHeld: nHeld,
        buyPrice: nBuyPrice,
        boughtPhase,
        sellLive: q1,
        sellPhase2: q2,
        sellPhase3: q3,
        sellPhase4: q4,
        sellListing: Math.max(0, Math.floor(nList)),
        listingPrice,
        planLocked: true,
        planLockedAt: new Date().toISOString(),
      };

      onSavePlan(updated, lockRes.txHash);
      const serialSummary = Object.entries(lockRes.serialsByPhase)
        .map(([p, s]) => `P${Number(p) + 1}:#${s}`)
        .join(' ');
      setStatusMsg({
        text: `🔒 Locked On-Chain (${serialSummary || 'Queued'}) · Tx: ${lockRes.txHash.slice(0, 12)}…`,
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
    const live10 = Math.floor(nHeld * 0.1);
    const p2 = Math.round(nHeld * 0.2);
    const p3 = Math.round(nHeld * 0.3);
    const p4 = Math.max(0, nHeld - live10 - p2 - p3);
    setBoughtPhase(0);
    setBuyPrice('0.5');
    setSellLive(live10.toString());
    setSellP2(p2.toString());
    setSellP3(p3.toString());
    setSellP4(p4.toString());
    setSellListing('0');
    setListingPrice(312.5);
    setStatusMsg({ text: 'Reset to standard Max 10% Live / 90% Future split.', isError: false });
    setTimeout(() => setStatusMsg(null), 2000);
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
              Tokenomics Rule: Max 10% Live · One-Time Final Decision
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
            <b>⚠️ One-Time Decision:</b> Review your phase split carefully. Once you click{' '}
            <b className="text-white">Confirm &amp; Lock</b>, you will no longer be able to edit token allocations for any phase.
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
                disabled={isLocked}
                value={tokensHeld}
                onChange={(e) => setTokensHeld(e.target.value)}
                inputMode="decimal"
                className="w-full bg-transparent border-0 text-white font-semibold text-sm py-1.5 outline-none font-mono disabled:opacity-60 disabled:cursor-not-allowed"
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
                disabled={isLocked}
                value={buyPrice}
                onChange={(e) => setBuyPrice(e.target.value)}
                inputMode="decimal"
                className="w-full bg-transparent border-0 text-white font-semibold text-sm py-1.5 outline-none font-mono disabled:opacity-60 disabled:cursor-not-allowed"
              />
              <span className="text-[11px] text-[#8fb0b8] pl-1 font-mono">USD</span>
            </div>
          </div>
        </div>

        {/* SECTION 1: LIVE SALE CAP (Maximum 10% Only) */}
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
                Max 10% Limit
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

          {/* Quick preset buttons (Max 10% cap + Starter 10/40/40/10) */}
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
              Maximum 10% ({maxLiveAllowed.toLocaleString('en-US')} uBTC) can be sold in the Live phase!
            </p>
          ) : (
            <p className="text-[11px] text-[#34e0a1] mt-2 flex items-center gap-1">
              <span>✓</span>
              Within Max 10% limit ({livePct.toFixed(0)}% live). Remaining{' '}
              {Math.max(0, nHeld - nLive).toLocaleString('en-US')} uBTC will be queued in FIFO for future phases.
            </p>
          )}
        </div>

        {/* SECTION 2: FUTURE PHASES ALLOTMENT (90% - 100%) */}
        <div className="space-y-2 border-y border-[#1d3a4c] py-2.5 mb-3">
          <div className="flex justify-between items-center text-xs text-[#8fb0b8] mb-1">
            <span className="font-semibold text-white">Next Phases Sale Queue (90%–100%)</span>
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

          {/* Live DEX Listing */}
          <div className="pl grid grid-cols-[1fr_120px_60px] gap-2 items-center py-1">
            <div>
              <b className="text-xs font-semibold text-white flex items-center">
                <i className="dot w-2 h-2 rounded-sm bg-[#ffb347] inline-block mr-1.5" />
                DEX Listing
              </b>
              <small className="flex items-center gap-1 text-[11px] text-[#8fb0b8]">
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
                min="0"
                disabled={isLocked}
                value={sellListing}
                onChange={(e) => setSellListing(e.target.value)}
                inputMode="decimal"
                aria-label="Tokens to sell at listing"
                className="w-full bg-transparent border-0 text-white text-xs py-1 outline-none font-mono disabled:opacity-60 disabled:cursor-not-allowed"
              />
              <span className="text-[10px] text-[#8fb0b8] pl-1">tokens</span>
            </div>
            <div className="pv text-right font-bold text-xs text-white font-mono">
              ${vList.toLocaleString('en-US', { maximumFractionDigits: 0 })}
            </div>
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
            <i className="w-2 h-2 rounded-sm bg-[#ffb347] inline-block" /> Listing ({pctList.toFixed(0)}%)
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
            isLiveAboveMax || remaining < 0 ? 'text-[#ff5f6d] font-semibold' : 'text-[#8fb0b8]'
          }`}
          role="status"
        >
          {isLiveAboveMax
            ? `⚠️ Cannot save: Maximum 10% (${maxLiveAllowed.toLocaleString('en-US')} uBTC) can be sold in the Live phase.`
            : remaining < 0
            ? `Warning: You allocated ${(-remaining).toLocaleString('en-US')} more tokens than you hold.`
            : remaining > 0
            ? `${remaining.toLocaleString('en-US')} uBTC unassigned + ${nList.toLocaleString('en-US')} uBTC Listing tokens stay in your Web3 Wallet (only Phases 1–4 enter Router Escrow).`
            : `Phases 1–4 tokens lock in Router Escrow; ${nList.toLocaleString('en-US')} uBTC Listing tokens stay safely in your Web3 Wallet.`}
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
              disabled={isLocking || isLiveAboveMax || remaining < 0 || !confirmFinalLock}
              onClick={() => void handleSave()}
              className={`btn flex-1 bg-[#0b7f86] hover:brightness-110 active:scale-[0.99] text-white rounded-xl py-3 font-semibold text-sm transition-all shadow-md cursor-pointer ${
                isLocking || isLiveAboveMax || remaining < 0 || !confirmFinalLock ? 'opacity-40 cursor-not-allowed' : ''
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
