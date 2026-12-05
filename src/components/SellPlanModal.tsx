import React, { useState, useEffect } from 'react';
import { PHASES, SellPlan } from '../types/presale';
import { executeLockSellPlanOnChain, LIVE_CONTRACT_DEFAULTS } from '../lib/bscMonitor';

interface SellPlanModalProps {
  isOpen: boolean;
  onClose: () => void;
  plan: SellPlan;
  chainId?: number;
  walletConnected?: boolean;
  supportsIncrementalLock?: boolean;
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

function computeCompliantSplit(
  heldTokens: number,
  boughtPhase: number,
  livePct: number,
  customMinDex?: number,
  customMaxLive?: number
) {
  const held = Math.max(0, heldTokens);
  const safePct = Math.min(10, Math.max(0, livePct));
  const maxLive = customMaxLive !== undefined ? Math.max(0, customMaxLive) : Math.floor(held * 0.10);
  const minDex = customMinDex !== undefined ? Math.max(0, customMinDex) : getMinListingRequired(held);

  let live =
    safePct <= 0
      ? 0
      : Math.min(maxLive, safePct >= 10 ? maxLive : Math.floor(held * (safePct / 100)));
  if (live + minDex > held) {
    live = Math.max(0, Math.floor(held - minDex));
  }

  const futurePool = Math.max(0, Math.floor(held - live - minDex));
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
  supportsIncrementalLock = false,
  ubtcContract = LIVE_CONTRACT_DEFAULTS.ubtcContract,
  presaleContract = LIVE_CONTRACT_DEFAULTS.presaleContract,
  onConnectWallet,
  onSavePlan,
}) => {
  const [tokensHeld, setTokensHeld] = useState(plan.tokensHeld.toString());
  const [boughtPhase, setBoughtPhase] = useState<number>(plan.boughtPhase ?? 0);
  const [buyPrice, setBuyPrice] = useState(plan.buyPrice.toString());

  // Allocations (when isIncrementalBatch is true, sellLive/P2/P3/P4 represent the NEW batch deltas)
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

  const prevLiveLocked = plan.planLocked ? Math.max(0, plan.sellLive || 0) : 0;
  const prevP2Locked = plan.planLocked ? Math.max(0, plan.sellPhase2 || 0) : 0;
  const prevP3Locked = plan.planLocked ? Math.max(0, plan.sellPhase3 || 0) : 0;
  const prevP4Locked = plan.planLocked ? Math.max(0, plan.sellPhase4 || 0) : 0;
  const alreadyEscrowed = Number((prevLiveLocked + prevP2Locked + prevP3Locked + prevP4Locked).toFixed(4));

  useEffect(() => {
    const held = Math.max(0, plan.tokensHeld || 0);
    const bPhase = Math.max(0, Math.min(3, plan.boughtPhase ?? 0));
    const minDex = getMinListingRequired(held);
    const prevEscrowSum = plan.planLocked
      ? Math.max(0, (plan.sellLive || 0) + (plan.sellPhase2 || 0) + (plan.sellPhase3 || 0) + (plan.sellPhase4 || 0))
      : 0;
    const unallocPool = Math.max(0, Number((held - prevEscrowSum).toFixed(4)));
    const newEscrowRoom = Math.max(0, Math.floor(unallocPool - minDex));
    const hasIncrementalRoom = Boolean(supportsIncrementalLock) && Boolean(plan.planLocked) && newEscrowRoom >= 1;

    setTokensHeld(held.toString());
    setBoughtPhase(bPhase);
    setBuyPrice(plan.buyPrice.toString());
    setListingPrice(plan.listingPrice >= 100 && plan.listingPrice !== 5000 ? plan.listingPrice : 312.5);
    setConfirmFinalLock(false);
    setStatusMsg(null);

    if (hasIncrementalRoom) {
      const remLiveRoom = Math.max(0, Math.floor(held * 0.10) - (plan.sellLive || 0));
      const batchDraft = computeCompliantSplit(unallocPool, bPhase, 10, minDex, remLiveRoom);
      setSellLive(batchDraft.live.toString());
      setSellP2(batchDraft.p2.toString());
      setSellP3(batchDraft.p3.toString());
      setSellP4(batchDraft.p4.toString());
      setSellListing(batchDraft.list.toString());
    } else if (!plan.planLocked && held > 0 && ((plan.sellListing ?? 0) < minDex || (plan.sellLive ?? 0) > Math.floor(held * 0.10))) {
      // Auto-rebalance unlocked draft so DEX Listing always reserves at least 10% and Live stays <= 10%
      const draft = computeCompliantSplit(held, bPhase, 10);
      setSellLive(draft.live.toString());
      setSellP2(draft.p2.toString());
      setSellP3(draft.p3.toString());
      setSellP4(draft.p4.toString());
      setSellListing(draft.list.toString());
    } else if (plan.planLocked) {
      setSellLive((plan.sellLive ?? 0).toString());
      setSellP2((plan.sellPhase2 ?? 0).toString());
      setSellP3((plan.sellPhase3 ?? 0).toString());
      setSellP4((plan.sellPhase4 ?? 0).toString());
      setSellListing((plan.sellListing ?? minDex).toString());
    } else {
      setSellLive((plan.sellLive ?? 0).toString());
      setSellP2((plan.sellPhase2 ?? 0).toString());
      setSellP3((plan.sellPhase3 ?? 0).toString());
      setSellP4((plan.sellPhase4 ?? 0).toString());
      setSellListing((plan.sellListing ?? minDex).toString());
    }
  }, [plan, isOpen, supportsIncrementalLock]);

  if (!isOpen) return null;

  const nHeld = Math.max(0, parseFloat(tokensHeld) || 0);
  const nBuyPrice = Math.max(0, parseFloat(buyPrice) || 0);
  const nLive = Math.max(0, parseFloat(sellLive) || 0);
  const nP2 = Math.max(0, parseFloat(sellP2) || 0);
  const nP3 = Math.max(0, parseFloat(sellP3) || 0);
  const nP4 = Math.max(0, parseFloat(sellP4) || 0);
  const nList = Math.max(0, parseFloat(sellListing) || 0);

  const minListingRequired = getMinListingRequired(nHeld);
  const unallocatedPool = Math.max(0, Number((nHeld - alreadyEscrowed).toFixed(4)));
  const maxNewEscrowAllowed = Math.max(0, Math.floor(unallocatedPool - minListingRequired));
  const isIncrementalBatch = Boolean(supportsIncrementalLock) && Boolean(plan.planLocked) && maxNewEscrowAllowed >= 1;
  const isLocked = Boolean(plan.planLocked) && !isIncrementalBatch;

  // In first-time mode, activePool = nHeld. In incremental Batch #2+ mode, activePool = unallocatedPool.
  const activePool = isIncrementalBatch ? unallocatedPool : nHeld;
  const totalLivePortfolioCap = Math.floor(nHeld * 0.10);
  const maxLiveAllowed = isIncrementalBatch
    ? Math.max(0, totalLivePortfolioCap - prevLiveLocked)
    : totalLivePortfolioCap;

  const effectiveDeltaLive = nLive;
  const effectiveDeltaP2 = boughtPhase < 1 ? nP2 : 0;
  const effectiveDeltaP3 = boughtPhase < 2 ? nP3 : 0;
  const effectiveDeltaP4 = boughtPhase < 3 ? nP4 : 0;

  const cumLive = (isIncrementalBatch ? prevLiveLocked : 0) + effectiveDeltaLive;
  const cumP2 = (isIncrementalBatch ? prevP2Locked : 0) + effectiveDeltaP2;
  const cumP3 = (isIncrementalBatch ? prevP3Locked : 0) + effectiveDeltaP3;
  const cumP4 = (isIncrementalBatch ? prevP4Locked : 0) + effectiveDeltaP4;

  const livePct = nHeld > 0 ? (cumLive / nHeld) * 100 : 0;
  const listingPct = nHeld > 0 ? (nList / nHeld) * 100 : 0;
  const isLiveAboveMax = effectiveDeltaLive > maxLiveAllowed;
  const isListingBelowMin = nHeld > 0 && nList < minListingRequired;

  // Proceeds & Split Bar use cumulative portfolio figures
  const livePrice = PHASES[boughtPhase]?.price || 0.5;
  const vLive = cumLive * livePrice;
  const vP2Gross = boughtPhase < 1 ? cumP2 * PHASES[1].price : 0;
  const vP3Gross = boughtPhase < 2 ? cumP3 * PHASES[2].price : 0;
  const vP4Gross = boughtPhase < 3 ? cumP4 * PHASES[3].price : 0;
  const vP2 = vP2Gross * 0.8;
  const vP3 = vP3Gross * 0.8;
  const vP4 = vP4Gross * 0.8;
  const vSponsorRoyalty = (vP2Gross + vP3Gross + vP4Gross) * 0.1;
  const vCommunityPool = (vP2Gross + vP3Gross + vP4Gross) * 0.1;
  const vList = nList * listingPrice;

  const totalAssignedInActivePool =
    effectiveDeltaLive + effectiveDeltaP2 + effectiveDeltaP3 + effectiveDeltaP4 + nList;
  const totalProceeds = vLive + vP2 + vP3 + vP4 + vList;
  const totalInvested = nHeld * nBuyPrice;
  const remaining = Number((activePool - totalAssignedInActivePool).toFixed(4));
  const bonusTokensHeld = plan.bonusTokensLocked || 0;

  // Percentage breakdown for split bar (cumulative across entire holding)
  const pctLive = nHeld > 0 ? Math.min(100, (cumLive / nHeld) * 100) : 0;
  const pctP2 = nHeld > 0 && boughtPhase < 1 ? Math.min(100, (cumP2 / nHeld) * 100) : 0;
  const pctP3 = nHeld > 0 && boughtPhase < 2 ? Math.min(100, (cumP3 / nHeld) * 100) : 0;
  const pctP4 = nHeld > 0 && boughtPhase < 3 ? Math.min(100, (cumP4 / nHeld) * 100) : 0;
  const pctList = nHeld > 0 ? Math.min(100, (nList / nHeld) * 100) : 0;
  const pctUnassigned = nHeld > 0 && remaining > 0 ? Math.min(100, (remaining / nHeld) * 100) : 0;

  const applySplitToInputs = (split: { live: number; p2: number; p3: number; p4: number; list: number }) => {
    setSellLive(split.live.toString());
    setSellP2(split.p2.toString());
    setSellP3(split.p3.toString());
    setSellP4(split.p4.toString());
    setSellListing(split.list.toString());
  };

  // Starter preset (preserves >= 10% total DEX Listing & <= 10% total Live cap)
  const handleApplyStarterPreset = () => {
    const split = computeCompliantSplit(activePool, boughtPhase, 10, minListingRequired, maxLiveAllowed);
    applySplitToInputs(split);
  };

  // Preset percentage buttons for Live sale (0% Hold or Max 10%, ALWAYS keeping >= 10% DEX)
  const handleSetLivePercent = (pct: number) => {
    const split = computeCompliantSplit(activePool, boughtPhase, pct, minListingRequired, maxLiveAllowed);
    applySplitToInputs(split);
  };

  // Preset percentage buttons for DEX Listing (10% Min, 20%, 50% of total holdings)
  const handleSetDexPercent = (pct: number) => {
    const desiredDex = Math.max(minListingRequired, Math.ceil(nHeld * (pct / 100)));
    const clampedDex = Math.min(activePool, desiredDex);
    let safeLive = Math.min(nLive, maxLiveAllowed, Math.max(0, Math.floor(activePool - clampedDex)));
    if (safeLive < 0) safeLive = 0;

    const futurePool = Math.max(0, Math.floor(activePool - safeLive - clampedDex));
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
    if (plan.planLocked) return;
    setBoughtPhase(phaseIdx);
    const pPrice = PHASES[phaseIdx]?.price || 0.5;
    setBuyPrice(pPrice.toString());
    const split = computeCompliantSplit(nHeld, phaseIdx, livePct > 0 ? 10 : 0);
    applySplitToInputs(split);
  };

  const handleSave = async () => {
    if (isLocked) {
      setStatusMsg({
        text: '🔒 All eligible tokens are already locked in Escrow (only compulsory 10% DEX hold remains in wallet). Buy more uBTC anytime to queue a new FIFO batch.',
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
        text: `Live Sale Limit: You can allocate up to ${maxLiveAllowed.toLocaleString('en-US')} more uBTC in the Live phase (10% total portfolio cap).`,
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

    if (totalAssignedInActivePool > activePool + 0.0001) {
      setStatusMsg({
        text: `Allocation exceeds available tokens by ${(totalAssignedInActivePool - activePool).toLocaleString('en-US')} uBTC.`,
        isError: true,
      });
      return;
    }

    if (!confirmFinalLock) {
      setStatusMsg({
        text: 'Please check the confirmation box below to confirm this batch lock is final.',
        isError: true,
      });
      return;
    }

    const q1 = Math.max(0, Math.floor(nLive));
    const q2 = boughtPhase < 1 ? Math.max(0, Math.floor(nP2)) : 0;
    const q3 = boughtPhase < 2 ? Math.max(0, Math.floor(nP3)) : 0;
    const q4 = boughtPhase < 3 ? Math.max(0, Math.floor(nP4)) : 0;
    const batchEscrow = q1 + q2 + q3 + q4;

    if (isIncrementalBatch && batchEscrow <= 0) {
      setStatusMsg({
        text: 'Allocate at least 1 new uBTC into Phase 1–4 before locking this new FIFO batch on-chain.',
        isError: true,
      });
      return;
    }

    const cumQ1 = (isIncrementalBatch ? prevLiveLocked : 0) + q1;
    const cumQ2 = (isIncrementalBatch ? prevP2Locked : 0) + q2;
    const cumQ3 = (isIncrementalBatch ? prevP3Locked : 0) + q3;
    const cumQ4 = (isIncrementalBatch ? prevP4Locked : 0) + q4;
    const cumTotalEscrow = cumQ1 + cumQ2 + cumQ3 + cumQ4;
    const qList = Math.max(minListingRequired, Number((nHeld - cumTotalEscrow).toFixed(4)));

    if (batchEscrow <= 0 && qList < minListingRequired) {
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

      if (batchEscrow > 0) {
        setStatusMsg({
          text: `Step 1/2: Authorizing ${batchEscrow.toLocaleString('en-US')} uBTC for Router Escrow (${qList.toLocaleString('en-US')} uBTC stays in wallet for DEX)…`,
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
        sellLive: cumQ1,
        sellPhase2: cumQ2,
        sellPhase3: cumQ3,
        sellPhase4: cumQ4,
        sellListing: qList,
        listingPrice,
        planLocked: true,
        planLockedAt: new Date().toISOString(),
      };

      onSavePlan(updated, lockTxHash);
      setStatusMsg({
        text: lockTxHash
          ? `🔒 ${isIncrementalBatch ? 'New Batch ' : ''}Locked On-Chain (${serialSummary}) · Tx: ${lockTxHash.slice(0, 12)}…`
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
    if (isIncrementalBatch) {
      const split = computeCompliantSplit(activePool, boughtPhase, 10, minListingRequired, maxLiveAllowed);
      applySplitToInputs(split);
      setStatusMsg({
        text: `Reset new batch split across ${unallocatedPool.toLocaleString('en-US')} available uBTC (preserving ${alreadyEscrowed.toLocaleString('en-US')} uBTC already locked).`,
        isError: false,
      });
      setTimeout(() => setStatusMsg(null), 2600);
      return;
    }
    const split = computeCompliantSplit(nHeld, 0, 10);
    setBoughtPhase(0);
    setBuyPrice('0.5');
    applySplitToInputs(split);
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
              <span>{isIncrementalBatch ? 'Lock New Batch into Escrow' : 'Phase Sale Allotment'}</span>
              {isLocked && (
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#ffd700]/20 text-[#ffd700] border border-[#ffd700]/40 font-mono">
                  🔒 LOCKED
                </span>
              )}
              {isIncrementalBatch && (
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#34e0a1]/20 text-[#34e0a1] border border-[#34e0a1]/40 font-mono">
                  + NEW BATCH
                </span>
              )}
            </b>
            <span className="text-[11px] text-[#3ddbd0]">
              Strict Rule: 0–10% Max Live · Min 10%+ DEX Listing · Queue FIFO Tail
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

        {/* Locked vs Incremental Batch vs First-Time Lock Banner */}
        {isIncrementalBatch ? (
          <div className="bg-[#34e0a1]/10 border border-[#34e0a1]/40 rounded-2xl p-3 mb-3 text-xs space-y-1.5">
            <b className="block text-sm text-[#34e0a1]">
              ✨ New Tokens Detected — Lock Additional FIFO Batch
            </b>
            <p className="text-[#e6f4f5]/90 leading-snug text-[11px]">
              Your previous escrow (<b className="text-white font-mono">{alreadyEscrowed.toLocaleString('en-US')} uBTC</b>) and original FIFO queue numbers stay 100% safe &amp; unchanged. Allocate your <b className="text-[#3ddbd0] font-mono">{unallocatedPool.toLocaleString('en-US')} uBTC</b> unallocated balance below to receive new FIFO slots at the current queue tail:
            </p>
            <div className="grid grid-cols-3 gap-1.5 pt-1 text-[10px] font-mono">
              <div className="bg-[#081826] rounded-lg px-2 py-1 border border-[#1d3a4c]">
                <span className="text-[#8fb0b8] block">Already Locked</span>
                <b className="text-[#ffd700]">{alreadyEscrowed.toLocaleString('en-US')} uBTC</b>
              </div>
              <div className="bg-[#081826] rounded-lg px-2 py-1 border border-[#34e0a1]/40">
                <span className="text-[#8fb0b8] block">Max New Escrow</span>
                <b className="text-[#34e0a1]">{maxNewEscrowAllowed.toLocaleString('en-US')} uBTC</b>
              </div>
              <div className="bg-[#081826] rounded-lg px-2 py-1 border border-[#ffb347]/40">
                <span className="text-[#8fb0b8] block">Min 10% DEX</span>
                <b className="text-[#ffb347]">{minListingRequired.toLocaleString('en-US')} uBTC</b>
              </div>
            </div>
          </div>
        ) : isLocked ? (
          <div className="bg-[#ffd700]/10 border border-[#ffd700]/40 rounded-2xl p-3 mb-3 text-xs text-[#ffd700]">
            <b className="block text-sm mb-0.5">
              {supportsIncrementalLock
                ? '🔒 Current Portfolio Fully Allocated (Read-Only)'
                : '🔒 1 Escrow Lock Per Wallet Completed (Read-Only)'}
            </b>
            <p className="text-[#e6f4f5]/90 leading-snug">
              {supportsIncrementalLock ? (
                <>
                  Your escrow tokens are queued in Phases 1–4 FIFO and your remaining wallet balance is reserved for DEX Listing. If you purchase more uBTC later, this screen will automatically unlock a new batch option for those new tokens.
                </>
              ) : (
                <>
                  Your Phases 1–4 FIFO escrow lock ({alreadyEscrowed.toLocaleString('en-US')} uBTC) is active and protected on-chain. Extra uBTC purchased later remains safely in your wallet for DEX Listing ({nList.toLocaleString('en-US')} uBTC); to lock another batch into Phase 1–4 escrow, buy from a new wallet.
                </>
              )}
            </p>
            {plan.planLockedAt && (
              <span className="block text-[10px] font-mono text-[#ffd700]/80 mt-1">
                Last locked on: {new Date(plan.planLockedAt).toLocaleString()}
              </span>
            )}
          </div>
        ) : (
          <div className="bg-[#ffb347]/10 border border-[#ffb347]/35 rounded-2xl p-2.5 mb-3 text-[11px] text-[#ffb347] leading-snug">
            <b>⚠️ Strict Tokenomics &amp; Final Escrow Lock:</b> Live Phase accepts{' '}
            <b className="text-white">0% to Max 10%</b>, and DEX Listing requires{' '}
            <b className="text-white">Minimum 10% (≥{minListingRequired.toLocaleString('en-US')} uBTC)</b>.{' '}
            {supportsIncrementalLock
              ? 'Locked FIFO batches cannot be reduced, though future token purchases can be locked as new batches.'
              : 'Once locked, allocations are final — 1 escrow lock per wallet.'}
          </div>
        )}

        {/* Phase Bought Selector */}
        <div className="mb-3">
          <label className="block text-xs text-[#8fb0b8] mb-1">Select Purchase Phase</label>
          <div className={`grid grid-cols-2 sm:grid-cols-4 bg-[#0f2536] p-1 rounded-xl border border-[#1d3a4c] gap-1 ${Boolean(plan.planLocked) ? 'opacity-65' : ''}`}>
            {[
              { id: 0, label: 'Phase 1', price: '$0.50' },
              { id: 1, label: 'Phase 2', price: '$2.50' },
              { id: 2, label: 'Phase 3', price: '$12.50' },
              { id: 3, label: 'Phase 4', price: '$62.50' },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                disabled={Boolean(plan.planLocked)}
                onClick={() => handlePhaseChange(p.id)}
                className={`py-1.5 px-1 rounded-lg text-xs font-semibold transition-all text-center ${
                  Boolean(plan.planLocked) ? 'cursor-not-allowed' : 'cursor-pointer'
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
            <label className="block text-xs text-[#8fb0b8] mb-1">Total tokens held</label>
            <div className="inp flex items-center bg-[#0f2536] border border-[#1d3a4c] rounded-xl px-2.5 py-1 focus-within:border-[#3ddbd0]">
              <input
                type="number"
                min="0"
                disabled={Boolean(plan.planLocked) || (walletConnected && (plan.tokensHeld || 0) > 0)}
                value={tokensHeld}
                onChange={(e) => setTokensHeld(e.target.value)}
                inputMode="decimal"
                className="w-full bg-transparent border-0 text-white font-semibold text-sm py-1.5 outline-none font-mono disabled:opacity-70 disabled:cursor-not-allowed"
              />
              <span className="text-[11px] text-[#8fb0b8] pl-1 font-mono">uBTC</span>
            </div>
          </div>

          <div>
            <label className="block text-xs text-[#8fb0b8] mb-1">Avg buy price</label>
            <div className="inp flex items-center bg-[#0f2536] border border-[#1d3a4c] rounded-xl px-2.5 py-1 focus-within:border-[#3ddbd0]">
              <input
                type="number"
                min="0"
                step="any"
                disabled={Boolean(plan.planLocked) || (walletConnected && (plan.tokensHeld || 0) > 0)}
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
              {isIncrementalBatch ? 'New Batch Live Phase (+Add)' : 'Live Phase Sale Allotment'}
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
              <span className="text-xs text-[#8fb0b8] pl-1 whitespace-nowrap">
                uBTC ({livePct.toFixed(0)}% total · Max +{maxLiveAllowed})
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
              {isIncrementalBatch ? 'Auto-Split New Batch' : 'Starter 10/30/30/20/10'}
            </button>
          </div>

          {/* Rule feedback message */}
          {isLiveAboveMax ? (
            <p className="text-[11px] text-[#ff5f6d] font-semibold mt-2 flex items-center gap-1">
              <span>⚠️</span>
              Maximum +{maxLiveAllowed.toLocaleString('en-US')} more uBTC allowed in Live phase (10% total portfolio cap = {totalLivePortfolioCap.toLocaleString('en-US')} uBTC).
            </p>
          ) : (
            <p className="text-[11px] text-[#34e0a1] mt-2 flex items-center gap-1">
              <span>✓</span>
              {isIncrementalBatch
                ? `Already locked: ${prevLiveLocked} + New: ${nLive} = ${cumLive} uBTC (${livePct.toFixed(0)}%).`
                : `Live: ${livePct.toFixed(0)}% (0–10% allowed). ${Math.max(0, activePool - nLive).toLocaleString('en-US')} uBTC across Future Phases + DEX Listing.`}
            </p>
          )}
        </div>

        {/* SECTION 2: FUTURE PHASES & COMPULSORY DEX LISTING */}
        <div className="space-y-2 border-y border-[#1d3a4c] py-2.5 mb-3">
          <div className="flex justify-between items-center text-xs text-[#8fb0b8] mb-1">
            <span className="font-semibold text-white">
              {isIncrementalBatch ? 'New Batch Escrow + DEX Reserve' : 'Future Phases (Escrow) + DEX Hold'}
            </span>
            <span>
              {isIncrementalBatch ? 'New Pool Left: ' : 'Available to split: '}
              <b className="text-white font-mono">{Math.max(0, activePool - nLive).toLocaleString('en-US')} uBTC</b>
            </span>
          </div>

          {/* Phase 2 (Only available if bought in Phase 1) */}
          {boughtPhase < 1 ? (
            <div className="pl grid grid-cols-[1fr_120px_60px] gap-2 items-center py-1">
              <div>
                <b className="text-xs font-semibold text-white flex items-center">
                  <i className="dot w-2 h-2 rounded-sm bg-[#3ddbd0] inline-block mr-1.5" />
                  Phase 2 Sale {isIncrementalBatch && prevP2Locked > 0 ? <span className="ml-1 text-[10px] text-[#ffd700] font-mono">(+{prevP2Locked} prev)</span> : null}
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
                <span className="text-[10px] text-[#8fb0b8] pl-1">{isIncrementalBatch ? '+new' : 'tokens'}</span>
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
                  Phase 3 Sale {isIncrementalBatch && prevP3Locked > 0 ? <span className="ml-1 text-[10px] text-[#ffd700] font-mono">(+{prevP3Locked} prev)</span> : null}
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
                <span className="text-[10px] text-[#8fb0b8] pl-1">{isIncrementalBatch ? '+new' : 'tokens'}</span>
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
                  Phase 4 Sale {isIncrementalBatch && prevP4Locked > 0 ? <span className="ml-1 text-[10px] text-[#ffd700] font-mono">(+{prevP4Locked} prev)</span> : null}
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
                <span className="text-[10px] text-[#8fb0b8] pl-1">{isIncrementalBatch ? '+new' : 'tokens'}</span>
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
                    ? `⚠️ Min ${minListingRequired} uBTC (10% of ${nHeld}) required in DEX!`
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

        {/* Dynamic proportional split bar (Total cumulative across portfolio) */}
        <div
          className="split flex h-3.5 rounded-full overflow-hidden bg-[#173246] mb-2.5"
          role="img"
          aria-label="Share of tokens per sale"
        >
          <i
            style={{ width: `${pctLive}%`, backgroundColor: '#34e0a1' }}
            className="block h-full transition-all duration-300"
            title={`Live Sale: ${cumLive} uBTC (${pctLive.toFixed(0)}%)`}
          />
          {boughtPhase < 1 && (
            <i
              style={{ width: `${pctP2}%`, backgroundColor: '#3ddbd0' }}
              className="block h-full transition-all duration-300"
              title={`Phase 2: ${cumP2} uBTC (${pctP2.toFixed(0)}%)`}
            />
          )}
          {boughtPhase < 2 && (
            <i
              style={{ width: `${pctP3}%`, backgroundColor: '#3fc1ff' }}
              className="block h-full transition-all duration-300"
              title={`Phase 3: ${cumP3} uBTC (${pctP3.toFixed(0)}%)`}
            />
          )}
          {boughtPhase < 3 && (
            <i
              style={{ width: `${pctP4}%`, backgroundColor: '#a78bfa' }}
              className="block h-full transition-all duration-300"
              title={`Phase 4: ${cumP4} uBTC (${pctP4.toFixed(0)}%)`}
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
            ? `⚠️ Cannot save: Maximum +${maxLiveAllowed.toLocaleString('en-US')} uBTC can be added to Live phase (10% cap).`
            : isListingBelowMin
            ? `⚠️ Compulsory DEX Rule: Allocate at least 10% (${minListingRequired.toLocaleString('en-US')} uBTC) to DEX Listing.`
            : remaining < 0
            ? `Warning: You allocated ${(-remaining).toLocaleString('en-US')} more tokens than available (${activePool.toLocaleString('en-US')} uBTC).`
            : remaining > 0
            ? `${remaining.toLocaleString('en-US')} uBTC unassigned + ${nList.toLocaleString('en-US')} uBTC DEX Listing stay in your wallet; only new Phases 1–4 enter Router Escrow.`
            : isIncrementalBatch
            ? `New Batch (${(effectiveDeltaLive + effectiveDeltaP2 + effectiveDeltaP3 + effectiveDeltaP4).toLocaleString('en-US')} uBTC) queues at current FIFO tail; ${nList.toLocaleString('en-US')} uBTC stays in wallet.`
            : `Phases 1–4 lock in Router Escrow; ${nList.toLocaleString('en-US')} uBTC (${listingPct.toFixed(0)}%) DEX Listing stays in your wallet.`}
        </p>

        {/* Lock Confirmation Checkbox (Shown for first-time OR incremental batch lock) */}
        {!isLocked && (
          <label className="flex items-start gap-2 bg-[#081826] border border-[#1d3a4c] rounded-xl p-2.5 mb-3 cursor-pointer text-xs text-[#e6f4f5]">
            <input
              type="checkbox"
              checked={confirmFinalLock}
              onChange={(e) => setConfirmFinalLock(e.target.checked)}
              className="mt-0.5 accent-[#34e0a1] cursor-pointer"
            />
            <span className="leading-snug">
              {isIncrementalBatch
                ? <>I confirm queuing this <b className="text-[#34e0a1]">new batch</b> into Escrow at the current FIFO tail (previous FIFO slots remain untouched).</>
                : supportsIncrementalLock
                ? <>I confirm that this phase allocation is <b className="text-[#ffd700]">final</b> — once locked, it cannot be reduced (new buys can be added later).</>
                : <>I confirm that this phase allocation is <b className="text-[#ffd700]">final &amp; permanent</b> — 1 escrow lock per wallet; once locked, it cannot be edited again.</>}
            </span>
          </label>
        )}

        {/* Action Buttons */}
        {isLocked ? (
          <div className="flex gap-2">
            <div className="flex-1 bg-[#173246]/70 border border-[#ffd700]/30 text-[#ffd700] rounded-xl py-3 font-semibold text-xs text-center select-none px-2">
              {supportsIncrementalLock
                ? '🔒 Locked — Buy More uBTC to Add New Batch'
                : '🔒 1 Escrow Lock per wallet completed'}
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
              {isLocking
                ? 'Locking Escrow On-Chain…'
                : isIncrementalBatch
                ? '➕ Lock New Batch On-Chain (FIFO Tail)'
                : '🔒 Confirm & Lock Plan On-Chain'}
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
