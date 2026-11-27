import React, { useState, useMemo } from 'react';
import { FIFOOrder, PHASES, SellPlan, DirectBuyerSaleRecord } from '../types/presale';

interface ScreenFIFOProps {
  sellPlan: SellPlan;
  curPhase: number;
  walletConnected: boolean;
  walletAddress: string;
  onOpenPlan: () => void;
  onOpenBuy: () => void;
}

export const ScreenFIFO: React.FC<ScreenFIFOProps> = ({
  sellPlan,
  curPhase,
  walletConnected,
  walletAddress,
  onOpenPlan,
  onOpenBuy,
}) => {
  // Selected Phase tab: 0 = Live Sale ($0.50), 1 = Phase 2 ($2.50), 2 = Phase 3 ($12.50), 3 = Phase 4 ($62.50), 4 = Listing ($312.50)
  const [selectedPhase, setSelectedPhase] = useState<number>(1);
  const [filterMyOrders, setFilterMyOrders] = useState<boolean>(false);
  const [showAllRows, setShowAllRows] = useState<boolean>(false);
  const [withdrawnTokensByPhase, setWithdrawnTokensByPhase] = useState<Record<number, number>>({});
  const [withdrawMessage, setWithdrawMessage] = useState<string | null>(null);

  // Direct Buyer Link State
  const [copiedDirectLink, setCopiedDirectLink] = useState(false);
  const [copiedDirectCode, setCopiedDirectCode] = useState(false);

  // Direct Buyer Referral Link & Fast-Track Code (Dynamic origin!)
  const activeSellerWallet = walletConnected
    ? walletAddress
    : '0x7a3F9c1e5B2d48a6C0e91d7B3f4A8c2E9f2c0A1b';
  const directSellerCode = walletConnected
    ? `FAST-${walletAddress.slice(2, 6).toUpperCase()}`
    : 'FAST-7A3F';
  const originUrl = typeof window !== 'undefined' ? window.location.origin : 'https://ubtc-presale.io';
  const directBuyerLink = `${originUrl}/?directSeller=${activeSellerWallet}&sellerRef=${directSellerCode}`;

  // Direct Buyer Sales History (Past instant bypass sales)
  const directSalesHistory: DirectBuyerSaleRecord[] = [
    {
      id: 'dbs-1',
      txHash: '0x3f1a…88cc',
      buyerWallet: '0x41e0…88bb',
      phaseId: 1,
      phaseName: 'Phase 2 ($2.50)',
      totalTokensBought: 200,
      userTokensSold: 100, // 50%
      companyTokensSold: 100, // 50%
      tokenPrice: 2.5,
      totalUSD: 500,
      userPayoutUSD: 200, // 80% of $250 gross resale
      sponsorRoyaltyUSD: 25, // 10% Sponsor Royalty
      communityPoolUSD: 25, // 10% Community Salary Pool
      companyProceedsUSD: 250, // 50%
      timestamp: '2026-11-09 21:15',
      status: 'completed',
    },
    {
      id: 'dbs-2',
      txHash: '0x99ea…12f0',
      buyerWallet: '0xbf90…1234',
      phaseId: 1,
      phaseName: 'Phase 2 ($2.50)',
      totalTokensBought: 100,
      userTokensSold: 50, // 50%
      companyTokensSold: 50, // 50%
      tokenPrice: 2.5,
      totalUSD: 250,
      userPayoutUSD: 100, // 80% of $125 gross resale
      sponsorRoyaltyUSD: 12.5, // 10% Sponsor Royalty
      communityPoolUSD: 12.5, // 10% Community Salary Pool
      companyProceedsUSD: 125, // 50%
      timestamp: '2026-11-08 16:40',
      status: 'completed',
    },
  ];

  // Phase metadata (baseSold set so earlier buyers ahead of User A show realistic live progress)
  const effectiveListingPrice = sellPlan.listingPrice >= 100 && sellPlan.listingPrice !== 5000 ? sellPlan.listingPrice : 312.5;
  const currentPhaseInfo = useMemo(() => {
    if (selectedPhase === 0) {
      return { name: 'Phase 1 (Live Sale)', price: 0.5, targetRaise: 500000, baseSold: 65, userSlotIndex: 2 }; // Position #3
    }
    if (selectedPhase === 1) {
      return { name: 'Phase 2', price: 2.5, targetRaise: 5000000, baseSold: 50, userSlotIndex: 1 }; // Position #2
    }
    if (selectedPhase === 2) {
      return { name: 'Phase 3', price: 12.5, targetRaise: 50000000, baseSold: 110, userSlotIndex: 4 }; // Position #5
    }
    if (selectedPhase === 3) {
      return { name: 'Phase 4', price: 62.5, targetRaise: 500000000, baseSold: 90, userSlotIndex: 5 }; // Position #6
    }
    return { name: 'Live Listing', price: effectiveListingPrice, targetRaise: 312500000, baseSold: 120, userSlotIndex: 6 }; // Position #7
  }, [selectedPhase, effectiveListingPrice]);

  // User's queued tokens in each phase
  const liveTokens = sellPlan.sellLive ?? Math.round(sellPlan.tokensHeld * 0.1);
  const p2Tokens = sellPlan.sellPhase2 ?? 0;
  const p3Tokens = sellPlan.sellPhase3 ?? 0;
  const p4Tokens = sellPlan.sellPhase4 ?? 0;
  const listTokens = sellPlan.sellListing ?? 0;

  const userTokensInPhase = useMemo(() => {
    if (selectedPhase === 0) return liveTokens;
    if (selectedPhase === 1) return p2Tokens;
    if (selectedPhase === 2) return p3Tokens;
    if (selectedPhase === 3) return p4Tokens;
    return listTokens;
  }, [selectedPhase, liveTokens, p2Tokens, p3Tokens, p4Tokens, listTokens]);

  // Generate realistic per-phase independent FIFO queue
  // Phase 1 (Live): User at Slot #3 | Phase 2: User at Slot #2 | Phase 3: User at Slot #5 | Listing: User at Slot #7
  const orders: FIFOOrder[] = useMemo(() => {
    const phaseConfigs: Record<
      number,
      { userIdx: number; seeds: { wallet: string; amount: number }[] }
    > = {
      0: {
        // Live Sale: 2 earlier sellers, User A at Pos #3, then newer sellers
        userIdx: 2,
        seeds: [
          { wallet: '0x3d9a…4b12', amount: 45 },
          { wallet: '0x8f1c…9e01', amount: 35 },
          { wallet: 'USER_SLOT', amount: liveTokens }, // Position #3
          { wallet: '0x12ea…7c45', amount: 25 },
          { wallet: '0x5a4b…2d89', amount: 60 },
          { wallet: '0x9c3f…1a22', amount: 30 },
          { wallet: '0x41e0…88bb', amount: 80 },
          { wallet: '0x72c8…3fa1', amount: 40 },
        ],
      },
      1: {
        // Phase 2: Only 1 earlier seller ahead, User A at Position #2!
        userIdx: 1,
        seeds: [
          { wallet: '0x3d9a…4b12', amount: 80 }, // Position #1 (earlier buyer)
          { wallet: 'USER_SLOT', amount: p2Tokens }, // Position #2 (User A: 20 uBTC)
          { wallet: '0x8f1c…9e01', amount: 45 },
          { wallet: '0x12ea…7c45', amount: 110 },
          { wallet: '0x5a4b…2d89', amount: 65 },
          { wallet: '0x9c3f…1a22', amount: 90 },
          { wallet: '0x41e0…88bb', amount: 50 },
          { wallet: '0x72c8…3fa1', amount: 130 },
          { wallet: '0xbf90…1234', amount: 75 },
          { wallet: '0x64e2…a90c', amount: 40 },
          { wallet: '0x18ab…55dd', amount: 150 },
          { wallet: '0xe34f…8921', amount: 60 },
        ],
      },
      2: {
        // Phase 3: 4 earlier sellers ahead, User A at Position #5!
        userIdx: 4,
        seeds: [
          { wallet: '0x99a1…42c8', amount: 50 }, // Pos #1
          { wallet: '0x20bd…f01a', amount: 120 }, // Pos #2
          { wallet: '0x88c2…11ee', amount: 85 }, // Pos #3
          { wallet: '0x31fa…55aa', amount: 95 }, // Pos #4
          { wallet: 'USER_SLOT', amount: p3Tokens }, // Position #5 (User A: 70 uBTC)
          { wallet: '0x60ed…22bb', amount: 140 },
          { wallet: '0x4f12…789a', amount: 60 },
          { wallet: '0x9923…ab12', amount: 210 },
          { wallet: '0x10ef…9933', amount: 80 },
          { wallet: '0x44bc…77de', amount: 115 },
          { wallet: '0x71aa…03f1', amount: 90 },
          { wallet: '0xc519…8a22', amount: 160 },
          { wallet: '0x29de…44c0', amount: 75 },
          { wallet: '0x82ff…19b4', amount: 130 },
        ],
      },
      3: {
        // Phase 4 ($62.50): 5 earlier sellers ahead, User A at Position #6
        userIdx: 5,
        seeds: [
          { wallet: '0x4a11…90be', amount: 40 },
          { wallet: '0x72c8…3fa1', amount: 65 },
          { wallet: '0xbf90…1234', amount: 110 },
          { wallet: '0x64e2…a90c', amount: 85 },
          { wallet: '0x18ab…55dd', amount: 120 },
          { wallet: 'USER_SLOT', amount: p4Tokens }, // Position #6
          { wallet: '0xe34f…8921', amount: 95 },
          { wallet: '0x99a1…42c8', amount: 150 },
          { wallet: '0x20bd…f01a', amount: 180 },
        ],
      },
      4: {
        // Listing ($312.50): 6 earlier sellers ahead, User A at Position #7
        userIdx: 6,
        seeds: [
          { wallet: '0x3d9a…4b12', amount: 100 },
          { wallet: '0x8f1c…9e01', amount: 150 },
          { wallet: '0x12ea…7c45', amount: 80 },
          { wallet: '0x5a4b…2d89', amount: 200 },
          { wallet: '0x9c3f…1a22', amount: 120 },
          { wallet: '0x41e0…88bb', amount: 90 },
          { wallet: 'USER_SLOT', amount: listTokens }, // Position #7
          { wallet: '0x72c8…3fa1', amount: 175 },
          { wallet: '0xbf90…1234', amount: 110 },
          { wallet: '0x64e2…a90c', amount: 240 },
        ],
      },
    };

    const activeCfg = phaseConfigs[selectedPhase] || phaseConfigs[1];
    let runningFilled = currentPhaseInfo.baseSold;

    return activeCfg.seeds.map((item, idx) => {
      const isUser = idx === activeCfg.userIdx;
      const amount = item.amount;
      let status: 'queued' | 'filling' | 'filled' = 'queued';
      let filled = 0;

      if (amount > 0) {
        if (runningFilled >= amount) {
          status = 'filled';
          filled = amount;
          runningFilled -= amount;
        } else if (runningFilled > 0) {
          status = 'filling';
          filled = runningFilled;
          runningFilled = 0;
        }
      }

      return {
        id: `ord-${selectedPhase}-${idx + 1}`,
        orderNumber: idx + 1,
        wallet: isUser
          ? walletConnected
            ? `${walletAddress.slice(0, 6)}…${walletAddress.slice(-4)} (YOU)`
            : 'YOU (User A · 0x7a3F…0A1b)'
          : item.wallet,
        amount,
        phaseId: selectedPhase,
        price: currentPhaseInfo.price,
        timestamp: `${currentPhaseInfo.name} · Slot #${idx + 1}`,
        isUser,
        status,
        tokensFilled: filled,
      };
    });
  }, [selectedPhase, currentPhaseInfo, liveTokens, p2Tokens, p3Tokens, p4Tokens, listTokens, walletConnected, walletAddress]);

  // Calculations for user position
  const userOrder = orders.find((o) => o.isUser);
  const userOrderIndex = orders.findIndex((o) => o.isUser);

  // Calculate tokens ahead of user
  const tokensAheadOfUser = useMemo(() => {
    if (userOrderIndex <= 0) return 0;
    let sumAhead = 0;
    for (let i = 0; i < userOrderIndex; i++) {
      const ord = orders[i];
      const remainingInOrder = Math.max(0, ord.amount - (ord.tokensFilled || 0));
      sumAhead += remainingInOrder;
    }
    return sumAhead;
  }, [orders, userOrderIndex]);

  const totalTokensOnSale = useMemo(() => {
    return orders.reduce((acc, o) => acc + o.amount, 0);
  }, [orders]);

  const totalSoldSoFar = useMemo(() => {
    return orders.reduce((acc, o) => acc + (o.tokensFilled || 0), 0);
  }, [orders]);

  const totalUSDVolume = totalTokensOnSale * currentPhaseInfo.price;
  const progressPct = totalTokensOnSale > 0 ? Math.min(100, Math.round((totalSoldSoFar / totalTokensOnSale) * 100)) : 0;

  // Copy Direct Buyer Link
  const handleCopyDirectLink = () => {
    navigator.clipboard.writeText(directBuyerLink);
    setCopiedDirectLink(true);
    setTimeout(() => setCopiedDirectLink(false), 2500);
  };

  // Copy Direct Seller Code
  const handleCopyDirectCode = () => {
    navigator.clipboard.writeText(directSellerCode);
    setCopiedDirectCode(true);
    setTimeout(() => setCopiedDirectCode(false), 2500);
  };

  const filteredOrders = filterMyOrders ? orders.filter((o) => o.isUser) : orders;
  const displayedOrders = showAllRows || filterMyOrders ? filteredOrders : filteredOrders.slice(0, 10);

  // User unlocked vs withdrawn in active phase (Phase 2-4 80/10/10 Split + $10 Min + 5% Admin Withdrawal Fee)
  const userFilledTokens = userOrder?.tokensFilled || 0;
  const alreadyWithdrawn = withdrawnTokensByPhase[selectedPhase] || 0;
  const withdrawableTokens = Math.max(0, userFilledTokens - alreadyWithdrawn);
  const withdrawableGrossUSD = withdrawableTokens * currentPhaseInfo.price;
  const withdrawableSellerUSD = selectedPhase > 0 && selectedPhase < 4 ? withdrawableGrossUSD * 0.80 : withdrawableGrossUSD;
  const withdrawAdminFeeUSD = Number((withdrawableSellerUSD * 0.05).toFixed(2));
  const withdrawableUSD = Number((withdrawableSellerUSD - withdrawAdminFeeUSD).toFixed(2));

  const handleWithdrawUnlocked = () => {
    if (withdrawableTokens <= 0) return;
    if (withdrawableSellerUSD < 10) {
      setWithdrawMessage(
        `⚠️ Minimum withdrawal $10.00 USDT hai (abhi $${withdrawableSellerUSD.toFixed(2)} seller credit ready hai). More unlocked volume ke baad withdraw karein.`
      );
      setTimeout(() => setWithdrawMessage(null), 5000);
      return;
    }
    setWithdrawnTokensByPhase((prev) => ({
      ...prev,
      [selectedPhase]: userFilledTokens,
    }));
    const resaleNote =
      selectedPhase >= 1 && selectedPhase <= 3
        ? ` | Phase ${selectedPhase + 1} Split: 80% Seller ($${withdrawableSellerUSD.toFixed(2)}), 10% Sponsor, 10% Pool`
        : '';
    setWithdrawMessage(
      `💸 Withdrawn $${withdrawableUSD.toFixed(2)} Net USDT (5% Admin Fee: $${withdrawAdminFeeUSD.toFixed(2)} deducted)${resaleNote} — ${withdrawableTokens.toLocaleString('en-US')} uBTC verified!`
    );
    setTimeout(() => setWithdrawMessage(null), 6000);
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
            Har phase ki alag First-In, First-Out queue line — aapke token split ke hisaab se exact position tracking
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
              sellPlan.planLocked ? 'text-[#ffd700]' : 'text-[#3ddbd0]'
            }`}
          >
            {sellPlan.planLocked ? '🔒 Locked (View)' : 'Edit Split ✏️'}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
          {[
            { phaseId: 0, title: 'Live (Phase 1)', qty: liveTokens, pos: 3, price: '$0.50' },
            { phaseId: 1, title: 'Phase 2', qty: p2Tokens, pos: 2, price: '$2.50' },
            { phaseId: 2, title: 'Phase 3', qty: p3Tokens, pos: 5, price: '$12.50' },
            { phaseId: 3, title: 'Phase 4', qty: p4Tokens, pos: 6, price: '$62.50' },
            { phaseId: 4, title: 'Listing', qty: listTokens, pos: 7, price: `$${effectiveListingPrice.toLocaleString('en-US')}` },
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
                  {p.qty > 0 ? `Queue Position #${p.pos}` : 'Not Queued'}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Phase Selector Tabs (Horizontal Scrollable) */}
      <div className="flex items-stretch gap-2 bg-[#081826] p-1.5 rounded-2xl border border-[#1d3a4c] overflow-x-auto snap-x">
        {[
          { id: 0, title: 'Live P1', qty: liveTokens, sub: `$0.50 · ${liveTokens > 0 ? 'Pos #3' : '0'}` },
          { id: 1, title: 'Phase 2', qty: p2Tokens, sub: `$2.50 · ${p2Tokens > 0 ? 'Pos #2' : '0'}` },
          { id: 2, title: 'Phase 3', qty: p3Tokens, sub: `$12.50 · ${p3Tokens > 0 ? 'Pos #5' : '0'}` },
          { id: 3, title: 'Phase 4', qty: p4Tokens, sub: `$62.50 · ${p4Tokens > 0 ? 'Pos #6' : '0'}` },
          {
            id: 4,
            title: 'Listing',
            qty: listTokens,
            sub: `$${effectiveListingPrice.toLocaleString('en-US')} · ${listTokens > 0 ? 'Pos #7' : 'Free'}`,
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
      </div>

      {/* "Your FIFO Turn & Rank" Hero Card */}
      <div className="card bg-gradient-to-br from-[#0b7f86]/30 via-[#0f2536] to-[#0b1f31] border border-[#3ddbd0]/40 rounded-3xl p-4 shadow-lg shadow-[#0b7f86]/10">
        <div className="flex justify-between items-start gap-2 mb-3">
          <div>
            <span className="text-xs text-[#8fb0b8] block">Your Verified Queue Position</span>
            <h3 className="text-xl sm:text-2xl font-extrabold text-white font-display flex items-center gap-2 mt-0.5">
              {userOrder?.status === 'filled' ? (
                <span className="text-[#34e0a1] flex items-center gap-1.5">
                  🎉 Order Fully Filled!
                </span>
              ) : userOrder?.status === 'filling' ? (
                <span className="text-[#ffb347] flex items-center gap-1.5">
                  ⚡ Selling Now! (Turn Active)
                </span>
              ) : (
                <span>Slot #{userOrder?.orderNumber || 14} in Global Line</span>
              )}
            </h3>
          </div>

          <button
            type="button"
            onClick={onOpenPlan}
            className={`text-xs font-semibold py-1.5 px-3 rounded-full border transition-all cursor-pointer shrink-0 ${
              sellPlan.planLocked
                ? 'bg-[#ffd700]/15 text-[#ffd700] border-[#ffd700]/40 hover:bg-[#ffd700]/25'
                : 'bg-[#173246] hover:bg-[#3ddbd0] hover:text-[#04202a] text-[#3ddbd0] border-[#3ddbd0]/30'
            }`}
          >
            {sellPlan.planLocked ? '🔒 Plan Locked' : 'Edit Allocation'}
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

        {/* Unlocked Withdraw Controls */}
        {(withdrawableTokens > 0 || withdrawMessage) && (
          <div className="pt-2 border-t border-[#1d3a4c]/50 space-y-2">
            {withdrawableTokens > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-[#8fb0b8]">
                  Unlocked proceeds ready to claim on-chain:
                </span>
                <button
                  type="button"
                  onClick={handleWithdrawUnlocked}
                  title="Min $10 USDT · 5% Admin Withdrawal Fee applied"
                  className="text-xs bg-gradient-to-r from-[#34e0a1] to-[#3ddbd0] text-[#04202a] font-bold py-1.5 px-3.5 rounded-lg shadow hover:brightness-110 active:scale-95 transition-all cursor-pointer tabular-nums"
                >
                  💸 Withdraw ${withdrawableUSD.toFixed(2)} Net (5% Fee)
                </button>
              </div>
            )}

            {withdrawMessage && (
              <div className="text-xs text-[#34e0a1] bg-[#34e0a1]/10 border border-[#34e0a1]/30 rounded-xl p-2 font-mono">
                {withdrawMessage}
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
              Apne personal buyer link se bina FIFO line me wait kiye Phase 1, 2, 3 aur Phase 4 me apna allocated token turant bechein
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
              Buyer ke order me 50% aapke FIFO balance se fill hota hai. Phase 1 me <b>100% Seller Payout</b>; Phase 2–4 me <b>80% Seller Net USDT</b> credit hota hai.
            </div>
            <div className="bg-[#0b1f31] p-2.5 rounded-xl border border-[#1d3a4c]">
              <b className="text-[#3ddbd0] block mb-1">2. 10% Sponsor + 10% Salary Pool</b>
              Phase 2 ($2.50), Phase 3 ($12.50) aur Phase 4 ($62.50) resale par <b>10% Direct Sponsor Royalty</b> aur <b>10% Community Salary Pool</b> automatically distribute hota hai!
            </div>
            <div className="bg-[#0b1f31] p-2.5 rounded-xl border border-[#1d3a4c]">
              <b className="text-[#ffb347] block mb-1">3. 50% Company Match + Zero Wait</b>
              Remaining 50% Company Treasury fulfill karti hai jisse 8% L1 referral income aur 4-phase + $312.50 listing ladder sustain rehta hai—bina queue wait ke!
            </div>
          </div>
        </div>

        {/* Unique Direct Buyer Link & Sharing Row */}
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
                  {directSalesHistory.map((item) => (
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
                  ))}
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
                {displayedOrders.map((ord) => {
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
                          <span className={`w-5 h-5 rounded-full grid place-items-center text-[10px] font-bold ${
                            ord.isUser ? 'bg-[#3ddbd0] text-[#04202a]' : 'bg-[#173246] text-[#8fb0b8]'
                          }`}>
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
                })}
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
            Har buyer purchase par 50% active FIFO seller (ya Direct Seller) se aur 50% Company Treasury se fulfill hota hai. Agar seller ke paas kam tokens bache hain, baki Company fill karti hai.
          </div>
          <div className="bg-[#0b1f31] p-3 rounded-xl border border-[#1d3a4c]/50">
            <b className="block text-white mb-1">3. Partial Fills & Settlement</b>
            Agar buyer 10 uBTC le to seller ke 5 uBTC bikenge aur baki 5 next buyer par bikenge. Unlocked USDT turant aapke wallet me withdraw hota hai.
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
