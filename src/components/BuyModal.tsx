import React, { useState, useEffect } from 'react';
import {
  HYBRID_10X_CONFIG,
  HYBRID_PACKAGES,
  MlmControlConfig,
  PackageTierId,
  PHASES,
  SellPlan,
} from '../types/presale';
import type { PurchaseMeta } from '../App';
import { getActiveWalletProvider } from '../lib/walletProviders';
import { executeBuyWithUSDTOnChain, LIVE_CONTRACT_DEFAULTS } from '../lib/bscMonitor';

interface BuyModalProps {
  isOpen: boolean;
  onClose: () => void;
  curPhase: number;
  chainId?: number;
  walletConnected: boolean;
  connectedWalletAddress: string;
  ubtcContract?: string;
  usdtContract?: string;
  presaleContract?: string;
  sellPlan: SellPlan;
  usdtBalance?: number;
  zusdBalance?: number;
  referredByWallet: string;
  directSellerWallet: string;
  mlmConfig?: MlmControlConfig;
  onUpdateReferredBy: (wallet: string) => void;
  onUpdateDirectSeller: (wallet: string) => void;
  onConnectWallet: () => void;
  onOpenSwapVault?: () => void;
  onTokensPurchased: (tokens: number, costUSD: number, meta?: PurchaseMeta) => void;
}

const shortAddr = (addr: string) => {
  if (!addr) return 'None';
  if (addr.length <= 12) return addr;
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
};

export const BuyModal: React.FC<BuyModalProps> = ({
  isOpen,
  onClose,
  curPhase,
  chainId = 56,
  walletConnected,
  connectedWalletAddress,
  ubtcContract = LIVE_CONTRACT_DEFAULTS.ubtcContract,
  usdtContract = LIVE_CONTRACT_DEFAULTS.usdtContract,
  presaleContract = LIVE_CONTRACT_DEFAULTS.presaleContract,
  sellPlan,
  usdtBalance = 0,
  zusdBalance = 0,
  referredByWallet,
  directSellerWallet,
  mlmConfig,
  onUpdateReferredBy,
  onUpdateDirectSeller,
  onConnectWallet,
  onOpenSwapVault,
  onTokensPurchased,
}) => {
  const [payAmount, setPayAmount] = useState('100');
  const [currency] = useState<'USDT'>('USDT');
  const [isProcessing, setIsProcessing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ text: string; isError: boolean } | null>(null);
  const [useDirectSellerLink, setUseDirectSellerLink] = useState(true);
  const [editingRefs, setEditingRefs] = useState(false);
  const [refInput, setRefInput] = useState(referredByWallet);
  const [sellerInput, setSellerInput] = useState(directSellerWallet);

  // Currency rates in USD (zUSD is pegged 1:1, BNB & ETH fetched live from Binance market oracle)
  const [bnbUsdPrice, setBnbUsdPrice] = useState<number>(620);
  const [ethUsdPrice, setEthUsdPrice] = useState<number>(3000);

  useEffect(() => {
    if (!isOpen) return;
    setRefInput(referredByWallet);
    setSellerInput(directSellerWallet);
    let active = true;
    const fetchLivePrices = async () => {
      try {
        const [resBnb, resEth] = await Promise.all([
          fetch('https://api.binance.com/api/v3/ticker/price?symbol=BNBUSDT')
            .then((r) => r.json())
            .catch(() => null),
          fetch('https://api.binance.com/api/v3/ticker/price?symbol=ETHUSDT')
            .then((r) => r.json())
            .catch(() => null),
        ]);
        if (active) {
          if (resBnb?.price) {
            const parsedBnb = parseFloat(resBnb.price);
            if (Number.isFinite(parsedBnb) && parsedBnb > 0) setBnbUsdPrice(parsedBnb);
          }
          if (resEth?.price) {
            const parsedEth = parseFloat(resEth.price);
            if (Number.isFinite(parsedEth) && parsedEth > 0) setEthUsdPrice(parsedEth);
          }
        }
      } catch {
        // keep fallback
      }
    };
    void fetchLivePrices();
    const interval = window.setInterval(fetchLivePrices, 60_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const currentPhaseData = PHASES[Math.min(curPhase, 3)];
  const isPhaseClosed = curPhase > 3;
  const tokenPrice = currentPhaseData.price;

  const currencyPrices: Record<string, number> = {
    zUSD: 1,
    USDT: 1,
    BNB: bnbUsdPrice,
    ETH: ethUsdPrice,
  };

  const currentRate = currencyPrices[currency] || 1;
  const parsedPay = parseFloat(payAmount) || 0;
  const payInUSD = parsedPay * currentRate;
  const ubtcReceived = Math.floor(payInUSD / tokenPrice);

  const detectedTier: PackageTierId =
    payInUSD >= 1000 ? 'elite' : payInUSD >= 500 ? 'premium' : payInUSD >= 100 ? 'community' : 'starter';
  const eliteBonusTokens =
    payInUSD >= HYBRID_10X_CONFIG.eliteMinUSD
      ? Math.floor((ubtcReceived * HYBRID_10X_CONFIG.eliteBonusPercent) / 100)
      : 0;

  // Direct Seller 50/50 split & Queue Cap across ALL 4 Presale Phases (Phase 1, 2, 3 & 4)
  const isPresalePhase = curPhase >= 0 && curPhase <= 3;
  const directSellerCode =
    directSellerWallet.length >= 6
      ? `FAST-${directSellerWallet.slice(2, 6).toUpperCase()}`
      : 'None';

  const isConnectedSeller =
    directSellerWallet.trim().toLowerCase() === connectedWalletAddress.trim().toLowerCase();
  const sellerQueuedAvailable =
    curPhase === 0
      ? (sellPlan.sellLive ?? 0)
      : curPhase === 1
      ? (sellPlan.sellPhase2 ?? 0)
      : curPhase === 2
      ? (sellPlan.sellPhase3 ?? 0)
      : curPhase === 3
      ? (sellPlan.sellPhase4 ?? 0)
      : 0;

  const desiredHalfTokens = Math.round(ubtcReceived * 0.5);
  const sellerTokensFulfilled =
    useDirectSellerLink && isPresalePhase
      ? isConnectedSeller
        ? Math.min(sellerQueuedAvailable, desiredHalfTokens)
        : desiredHalfTokens
      : 0;
  const companyTokensFulfilled = ubtcReceived - sellerTokensFulfilled;
  const sellerGrossUSD = Number((sellerTokensFulfilled * tokenPrice).toFixed(2));
  // Phase 2/3 sustainable buyback split: 80% seller / 10% sponsor royalty / 10% community pool (Phase 1 = 100% seller)
  const sellerPayoutUSD =
    curPhase === 0
      ? sellerGrossUSD
      : Number((sellerGrossUSD * (HYBRID_10X_CONFIG.phase23ResaleSplit.sellerPercent / 100)).toFixed(2));
  const companyProceedsUSD = Number((companyTokensFulfilled * tokenPrice).toFixed(2));

  // Anti-Double-Payout & Admin-Controlled L1 Referral Rule
  const hasReferrer = referredByWallet.trim().length > 0;
  const activeMlmEnabled = mlmConfig ? mlmConfig.mlmEnabled : true;
  const minBuyAllowedUSD = mlmConfig ? mlmConfig.minBuyPackageUSD : 10;
  const l1Rule = mlmConfig?.levelRules?.find((r) => r.level === 1);
  const activeL1Rate =
    !activeMlmEnabled || (l1Rule && !l1Rule.enabled)
      ? 0
      : l1Rule
      ? l1Rule.ratePercent
      : 8;
  const useFullVolumeBasis = mlmConfig?.commissionBasis === 'full_volume';
  const commissionBasisUSD =
    useDirectSellerLink && isPresalePhase && !useFullVolumeBasis ? companyProceedsUSD : payInUSD;
  const referralCommissionUSD =
    hasReferrer && activeL1Rate > 0
      ? Number((commissionBasisUSD * (activeL1Rate / 100)).toFixed(2))
      : 0;

  const handleSelectPackage = (minUSD: number) => {
    const tokenAmount = currentRate > 0 ? minUSD / currentRate : minUSD;
    setPayAmount(currentRate === 1 ? String(minUSD) : tokenAmount.toFixed(4));
  };

  // EIP-747: 1-Click Add uBTC to Connected Web3 Wallet
  const handleAddToWallet = async () => {
    const provider = getActiveWalletProvider();
    if (provider) {
      try {
        await provider.request({
          method: 'wallet_watchAsset',
          params: {
            type: 'ERC20',
            options: {
              address: ubtcContract || LIVE_CONTRACT_DEFAULTS.ubtcContract,
              symbol: 'uBTC',
              decimals: 18,
              image: 'https://cdn-icons-png.flaticon.com/512/2592/2592231.png',
            },
          } as unknown as Record<string, unknown>,
        });
        setStatusMsg({ text: '✓ uBTC Token successfully added to your wallet!', isError: false });
      } catch {
        setStatusMsg({ text: 'Token info: Symbol: uBTC | Decimals: 18 | Contract ready for mainnet.', isError: false });
      }
    } else {
      setStatusMsg({
        text: 'Please connect your Web3 wallet first (MetaMask, Trust Wallet, OKX, Binance, etc.).',
        isError: true,
      });
    }
  };

  const handleSaveRefInputs = () => {
    onUpdateReferredBy(refInput.trim());
    onUpdateDirectSeller(sellerInput.trim());
    setEditingRefs(false);
  };

  const handleBuy = async () => {
    if (!walletConnected) {
      onConnectWallet();
      return;
    }

    if (ubtcReceived <= 0 || parsedPay <= 0) {
      setStatusMsg({ text: 'Please enter a valid USDT amount greater than 0.', isError: true });
      return;
    }

    if (minBuyAllowedUSD > 0 && payInUSD < minBuyAllowedUSD) {
      setStatusMsg({
        text: `Minimum entry amount is $${minBuyAllowedUSD.toLocaleString('en-US')} USDT (your order: $${payInUSD.toFixed(2)}).`,
        isError: true,
      });
      return;
    }

    const typedRef = refInput.trim();
    const typedSeller = sellerInput.trim();
    let effectiveReferrer = referredByWallet.trim();
    if (!effectiveReferrer && typedRef) {
      if (!/^0x[a-fA-F0-9]{40}$/.test(typedRef)) {
        setStatusMsg({
          text: 'Sponsor / Referrer wallet address sahi 0x... format me enter karein ya blank chhodein.',
          isError: true,
        });
        return;
      }
      effectiveReferrer = typedRef;
      onUpdateReferredBy(typedRef);
    }
    const effectiveDirectSeller = directSellerWallet.trim() || typedSeller;
    if (!directSellerWallet && typedSeller && /^0x[a-fA-F0-9]{40}$/.test(typedSeller)) {
      onUpdateDirectSeller(typedSeller);
    }

    setIsProcessing(true);
    setStatusMsg({
      text: `🛡️ Safe Exact Approval: Authorizing exact ${parsedPay} USDT only…`,
      isError: false,
    });

    try {
      const chainRes = await executeBuyWithUSDTOnChain({
        chainId,
        usdtContract,
        presaleContract,
        usdtAmountUSD: payInUSD,
        directSeller: useDirectSellerLink && isPresalePhase ? effectiveDirectSeller : '',
        referrer: effectiveReferrer,
        onProgress: (msg) => setStatusMsg({ text: msg, isError: false }),
      });

      const actualTokens = chainRes.ubtcDelivered > 0 ? Math.round(chainRes.ubtcDelivered) : ubtcReceived;
      const actualUSD = chainRes.usdtPaid > 0 ? chainRes.usdtPaid : payInUSD;
      const actualSellerTokens = Math.round(chainRes.sellerTokensSold);
      const actualCompanyTokens = Math.max(0, actualTokens - actualSellerTokens);
      const actualSellerPayout = Number(chainRes.sellerNetPayoutUSD.toFixed(2));
      const actualCompanyProceeds = Number(Math.max(0, actualUSD - actualSellerPayout).toFixed(2));
      const actualReferralUSD = Number(chainRes.referralCreditedUSD.toFixed(2));
      const actualBonus = chainRes.eliteBonusLocked > 0 ? chainRes.eliteBonusLocked : eliteBonusTokens;

      onTokensPurchased(actualTokens, actualUSD, {
        txHash: chainRes.txHash,
        buyerAddress: chainRes.buyerAddress,
        currency: 'USDT',
        buyerRole: 'self',
        directSellerUsed: useDirectSellerLink && isPresalePhase && actualSellerTokens > 0,
        sellerTokensFulfilled: actualSellerTokens,
        sellerPayoutUSD: actualSellerPayout,
        companyTokensFulfilled: actualCompanyTokens,
        companyProceedsUSD: actualCompanyProceeds,
        referralCommissionUSD: actualReferralUSD,
        commissionBasisUSD,
        referrerWallet: effectiveReferrer,
        directSellerWallet: effectiveDirectSeller,
        packageTier: detectedTier,
        eliteBonusTokens: actualBonus,
      });

      const bonusNote =
        actualBonus > 0
          ? ` +${actualBonus.toLocaleString('en-US')} uBTC Elite (+3%) Bonus locked until Listing!`
          : '';
      const successText = `✓ On-Chain Confirmed! Received ${actualTokens.toLocaleString('en-US')} uBTC in wallet (${detectedTier.toUpperCase()}${bonusNote}) · Tx: ${chainRes.txHash.slice(0, 12)}…`;

      setStatusMsg({
        text: successText,
        isError: false,
      });

      setTimeout(() => {
        setStatusMsg(null);
        onClose();
      }, 3600);
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'On-chain purchase failed.',
        isError: true,
      });
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div
      className="sheet fixed inset-0 z-50 bg-[#03050c]/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="panel bg-[#0b1f31] border border-[#1d3a4c] rounded-t-3xl sm:rounded-3xl w-full max-w-[460px] max-h-[92dvh] overflow-y-auto p-5 shadow-2xl animate-in fade-in slide-in-from-bottom duration-200"
        role="dialog"
        aria-modal="true"
        aria-labelledby="buy-title"
      >
        {/* Header */}
        <div className="ph flex justify-between items-center mb-3">
          <b id="buy-title" className="text-lg font-bold text-white font-display">
            {isPhaseClosed ? 'Presale complete' : `Buy uBTC · ${currentPhaseData.name}`}
          </b>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-full bg-[#173246] hover:bg-[#1d3a4c] text-[#8fb0b8] hover:text-white grid place-items-center text-sm transition-colors cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Settlement Currency (BEP-20 USDT Mainnet Smart Contract) */}
        <div className="flex items-center justify-between gap-2 mb-3 bg-[#0f2536] border border-[#1d3a4c] px-3 py-2 rounded-xl text-xs">
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded-md bg-[#0b7f86] text-white font-bold">💵 USDT (BEP-20)</span>
            <span className="text-[#8fb0b8]">BSC Mainnet Direct Smart Contract</span>
          </div>
          <span className="font-mono text-[#34e0a1] font-semibold tabular-nums">
            Bal: ${usdtBalance.toLocaleString('en-US', { maximumFractionDigits: 2 })}
          </span>
        </div>

        {/* Hybrid Pro 10x Package Tier Quick Selector */}
        <div className="mb-2.5">
          <div className="flex justify-between items-center text-[11px] text-[#8fb0b8] mb-1.5">
            <span>Select Package Tier (4-Phase Plan)</span>
            <span className="font-mono text-[#3ddbd0] uppercase">{detectedTier}</span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {HYBRID_PACKAGES.map((pkg) => {
              const isSelected = detectedTier === pkg.id;
              return (
                <button
                  key={pkg.id}
                  type="button"
                  onClick={() => handleSelectPackage(pkg.minUSD)}
                  className={`p-2 rounded-xl border text-left transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-[#0b7f86]/30 border-[#34e0a1] text-white'
                      : 'bg-[#0f2536] border-[#1d3a4c] text-[#8fb0b8] hover:text-white'
                  }`}
                >
                  <span className="block text-[11px] font-bold leading-tight truncate">{pkg.name}</span>
                  <span className="block font-mono text-xs font-semibold text-white mt-0.5 tabular-nums">
                    ${pkg.minUSD.toLocaleString('en-US')}
                  </span>
                  <span className={`block text-[9px] mt-0.5 truncate ${pkg.bonusPercent > 0 ? 'text-[#ffd700] font-semibold' : 'text-[#8fb0b8]'}`}>
                    {pkg.bonusPercent > 0 ? `+${pkg.bonusPercent}% Bonus` : pkg.scheduleLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* You Pay Field */}
        <div className="field bg-[#0f2536] border border-[#1d3a4c] rounded-2xl p-3.5 mb-2.5">
          <div className="fl flex justify-between text-xs text-[#8fb0b8] mb-1">
            <span>You pay</span>
            <span className="font-mono tabular-nums">≈ ${payInUSD.toLocaleString('en-US', { maximumFractionDigits: 2 })}</span>
          </div>
          <div className="fr flex items-center gap-3">
            <input
              type="number"
              min="0"
              step="any"
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              inputMode="decimal"
              aria-label={`Amount in ${currency}`}
              className="flex-1 min-w-0 bg-transparent border-0 text-white font-bold text-2xl outline-none tabular-nums"
            />
            <span className="chip bg-[#0b1f31] border border-[#1d3a4c] text-white rounded-full py-1.5 px-3 font-semibold text-xs shrink-0">
              {currency}
            </span>
          </div>
        </div>

        {/* You Receive Field */}
        <div className="field bg-[#0f2536] border border-[#1d3a4c] rounded-2xl p-3.5 mb-3">
          <div className="fl flex justify-between text-xs text-[#8fb0b8] mb-1">
            <span>You receive instantly</span>
            {eliteBonusTokens > 0 && (
              <span className="text-[#ffd700] font-mono font-semibold">
                +{eliteBonusTokens.toLocaleString('en-US')} uBTC Elite Bonus (Listing)
              </span>
            )}
          </div>
          <div className="fr flex items-center gap-3">
            <output className="flex-1 min-w-0 bg-transparent border-0 text-[#34e0a1] font-bold text-2xl font-mono tabular-nums">
              {ubtcReceived.toLocaleString('en-US')}
            </output>
            <span className="chip bg-[#0b1f31] border border-[#1d3a4c] text-[#3ddbd0] rounded-full py-1.5 px-3 font-semibold text-xs shrink-0">
              uBTC
            </span>
          </div>
        </div>

        {/* Rates & Info */}
        <div className="space-y-1.5 text-xs text-[#8fb0b8] px-1 mb-2.5">
          <div className="inf flex justify-between">
            <span>Token Price (4-Phase Ladder)</span>
            <b className="text-white font-mono tabular-nums">1 uBTC = ${tokenPrice.toFixed(2)}</b>
          </div>
          <div className="inf flex justify-between">
            <span>Target DEX Listing</span>
            <b className="text-[#34e0a1] font-mono">$312.50</b>
          </div>
        </div>

        {/* Exact Approval Security Protection Banner */}
        <div className="bg-[#081826] border border-[#34e0a1]/30 rounded-xl p-2.5 mb-3 text-[11px] text-[#8fb0b8] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-[#34e0a1] text-sm">🛡️</span>
            <div>
              <span className="text-[#34e0a1] font-bold block leading-tight">Clean Exact-Approval Mode</span>
              <span className="text-[10px] text-[#8fb0b8]">
                Only exact amount authorized. No scary 'Unlimited Allowance' alert in MetaMask/Trust Wallet!
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={handleAddToWallet}
            className="px-2 py-1 bg-[#173246] hover:bg-[#1d3a4c] text-[#3ddbd0] border border-[#3ddbd0]/40 rounded-lg text-[10px] font-semibold shrink-0 cursor-pointer"
            title="Import uBTC custom token to MetaMask / Trust Wallet"
          >
            + Add uBTC to Wallet
          </button>
        </div>

        {/* Captured ?ref= & ?directSeller= Attribution Box */}
        <div className="bg-[#0f2536] border border-[#3ddbd0]/30 rounded-2xl p-3 mb-3 text-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[#3ddbd0] font-bold flex items-center gap-1.5">
              <span>🔗</span>
              <span>Referral (?ref=) & Direct Seller Attribution</span>
            </span>
            <button
              type="button"
              onClick={() => {
                setRefInput(referredByWallet);
                setSellerInput(directSellerWallet);
                setEditingRefs((prev) => !prev);
              }}
              className="text-[10px] text-[#3ddbd0] hover:underline cursor-pointer"
            >
              {editingRefs ? 'Cancel' : 'Edit Link Wallets'}
            </button>
          </div>

          {editingRefs || !hasReferrer ? (
            <div className="space-y-2 bg-[#081826] p-2.5 rounded-xl border border-[#1d3a4c]">
              {!hasReferrer && (
                <div className="text-[10px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2.5 py-1.5">
                  No Sponsor link (?ref=) detected in this wallet browser. Paste your Sponsor&apos;s BEP-20 wallet below before buying if someone invited you.
                </div>
              )}
              <div>
                <label className="text-[10px] text-[#8fb0b8] block mb-0.5">Referrer / Sponsor Wallet (?ref=)</label>
                <input
                  type="text"
                  value={refInput}
                  onChange={(e) => setRefInput(e.target.value)}
                  placeholder="0x... (Optional Sponsor Wallet)"
                  className="w-full bg-[#0f2536] border border-[#1d3a4c] rounded-lg px-2 py-1 text-[11px] font-mono text-white outline-none focus:border-[#3ddbd0]"
                />
              </div>
              {editingRefs && (
                <div>
                  <label className="text-[10px] text-[#8fb0b8] block mb-0.5">Direct Seller Wallet (?directSeller=)</label>
                  <input
                    type="text"
                    value={sellerInput}
                    onChange={(e) => setSellerInput(e.target.value)}
                    placeholder="0x..."
                    className="w-full bg-[#0f2536] border border-[#1d3a4c] rounded-lg px-2 py-1 text-[11px] font-mono text-white outline-none focus:border-[#3ddbd0]"
                  />
                </div>
              )}
              <button
                type="button"
                onClick={handleSaveRefInputs}
                className="w-full py-1.5 rounded-lg bg-[#0b7f86] text-white text-[11px] font-bold cursor-pointer"
              >
                Apply Sponsor Wallet
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
              <div className="bg-[#081826] p-2 rounded-xl border border-[#1d3a4c]">
                <span className="text-[9px] text-[#8fb0b8] block font-sans">Upline Referrer (?ref=)</span>
                <b className="text-white block truncate">{shortAddr(referredByWallet)}</b>
                <span className="text-[9px] text-[#34e0a1] font-sans">
                  8% L1 Bonus: +${referralCommissionUSD.toFixed(2)}
                </span>
              </div>
              <div className="bg-[#081826] p-2 rounded-xl border border-[#1d3a4c]">
                <span className="text-[9px] text-[#8fb0b8] block font-sans">Direct Seller (?directSeller=)</span>
                <b className="text-white block truncate">
                  {directSellerWallet ? `${shortAddr(directSellerWallet)}` : 'None'}
                </b>
                <span className="text-[9px] text-[#3ddbd0] font-sans">{directSellerCode}</span>
              </div>
            </div>
          )}

          <div className="text-[10px] text-[#8fb0b8] leading-snug bg-[#081826]/70 px-2.5 py-1.5 rounded-lg border border-[#1d3a4c]/60">
            🛡️ <b className="text-white">Anti-Double-Payout Protection:</b>{' '}
            {useDirectSellerLink && isPresalePhase
              ? `On Direct Seller orders, the 8% L1 referral bonus applies only to the Company's $${companyProceedsUSD.toFixed(2)} share ($${referralCommissionUSD.toFixed(2)}), not the Seller's $${sellerPayoutUSD.toFixed(2)} payout.`
              : `Full $${payInUSD.toFixed(2)} Company purchase earns 8% ($${referralCommissionUSD.toFixed(2)}) referral commission.`}
          </div>
        </div>

        {/* Direct Seller Fast-Track & 50/50 Split Condition in Phase 1, 2, 3 & 4 */}
        <div className="bg-[#081826] border border-[#34e0a1]/40 rounded-2xl p-3 mb-3 text-xs">
          <div className="flex items-center justify-between mb-1.5">
            <div className="flex items-center gap-1.5">
              <span className="text-[#34e0a1] font-bold">⚡ Direct Seller Link</span>
              <span className="text-[10px] bg-[#34e0a1]/20 text-[#34e0a1] px-1.5 py-0.2 rounded font-mono font-semibold">
                {useDirectSellerLink ? 'Fast-Track Active' : 'Paused'}
              </span>
            </div>
            <label className="flex items-center gap-1 cursor-pointer text-[11px] text-[#8fb0b8]">
              <input
                type="checkbox"
                checked={useDirectSellerLink}
                onChange={(e) => setUseDirectSellerLink(e.target.checked)}
                className="accent-[#0b7f86]"
              />
              <span>Link Active</span>
            </label>
          </div>

          {useDirectSellerLink && (
            <div>
              <div className="text-[11px] text-[#8fb0b8] flex justify-between font-mono mb-2">
                <span>Seller Address:</span>
                <span className="text-white font-semibold">
                  {shortAddr(directSellerWallet)} ({directSellerCode})
                </span>
              </div>

              {isPresalePhase ? (
                <div className="p-2.5 rounded-xl bg-[#0f2536] border border-[#34e0a1]/30 space-y-1.5 text-[11px]">
                  <div className="flex items-center justify-between text-[#34e0a1] font-bold">
                    <span>⚖️ 50/50 Split ({currentPhaseData.name})</span>
                    {isConnectedSeller && (
                      <span className="text-[9px] font-mono text-[#ffd700]">
                        Queue Left: {sellerQueuedAvailable.toLocaleString('en-US')} uBTC
                      </span>
                    )}
                  </div>
                  <div className="text-[#8fb0b8] text-[10px] leading-tight">
                    {isConnectedSeller && sellerQueuedAvailable === 0
                      ? `0 tokens remaining in Seller's ${currentPhaseData.name} queue — 100% will be fulfilled by Company Treasury:`
                      : isConnectedSeller && sellerQueuedAvailable < desiredHalfTokens
                      ? `50% split = ${desiredHalfTokens.toLocaleString('en-US')} uBTC, but the Seller only has ${sellerQueuedAvailable.toLocaleString('en-US')} uBTC queued for sale. Remaining ${companyTokensFulfilled.toLocaleString('en-US')} uBTC fulfilled by Company:`
                      : `In ${currentPhaseData.name}, buyer order splits 50% Seller Queue / 50% Company Treasury:`}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 pt-1 text-center font-mono">
                    <div className="bg-[#0b1f31] p-2 rounded-lg border border-[#34e0a1]/40">
                      <span className="text-[9px] text-[#34e0a1] font-semibold block">From Seller Queue</span>
                      <b className="text-xs text-white block mt-0.5">
                        {sellerTokensFulfilled.toLocaleString('en-US')} uBTC
                      </b>
                      <span className="text-[9px] text-[#34e0a1]">
                        +${sellerPayoutUSD.toFixed(2)} to Seller
                      </span>
                    </div>
                    <div className="bg-[#0b1f31] p-2 rounded-lg border border-[#3ddbd0]/40">
                      <span className="text-[9px] text-[#3ddbd0] font-semibold block">From Treasury</span>
                      <b className="text-xs text-white block mt-0.5">
                        {companyTokensFulfilled.toLocaleString('en-US')} uBTC
                      </b>
                      <span className="text-[9px] text-[#3ddbd0]">
                        +${companyProceedsUSD.toFixed(2)} ({activeL1Rate}% Ref Basis)
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-[10px] text-[#8fb0b8]">
                  Presale completed. Token purchases happen on DEX/Exchange.
                </p>
              )}
            </div>
          )}
        </div>

        <p className="pm text-xs text-[#8fb0b8] px-1 mb-3 leading-relaxed">
          {isPhaseClosed
            ? 'All 4 presale phases (8M Fresh / 15M Volume) are sold out. uBTC lists at $312.50 target following the presale.'
            : `Only the live phase can be bought at this rate. ${
                curPhase < 3
                  ? `${PHASES[curPhase + 1].name} opens at $${PHASES[curPhase + 1].price.toFixed(
                      2
                    )} after ${currentPhaseData.name} closes.`
                  : 'Listing ($312.50 target) follows after Phase 4.'
              }`}
        </p>

        {/* Action Button */}
        <button
          type="button"
          disabled={isPhaseClosed || isProcessing}
          onClick={handleBuy}
          className={`btn w-full bg-[#0b7f86] hover:brightness-110 active:scale-[0.99] text-white rounded-2xl py-3.5 font-bold text-base transition-all shadow-lg shadow-[#0b7f86]/30 cursor-pointer ${
            isPhaseClosed || isProcessing ? 'opacity-50 cursor-not-allowed' : ''
          }`}
        >
          {isProcessing
            ? 'Processing...'
            : !walletConnected
            ? 'Connect wallet to buy'
            : isPhaseClosed
            ? 'Presale closed'
            : `Buy ${ubtcReceived.toLocaleString('en-US')} uBTC`}
        </button>

        {statusMsg && (
          <p
            className={`text-xs text-center mt-2.5 font-medium leading-relaxed ${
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
