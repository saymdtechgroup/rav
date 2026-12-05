import React, { useState, useEffect, useRef, useMemo } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { BackgroundCanvas } from './components/BackgroundCanvas';
import { BlockchainTrack } from './components/BlockchainTrack';
import { Navigation } from './components/Navigation';
import { ScreenGoal } from './components/ScreenGoal';
import { ScreenHome } from './components/ScreenHome';
import { ScreenFIFO } from './components/ScreenFIFO';
import { ScreenMLM } from './components/ScreenMLM';
import { ScreenRewards } from './components/ScreenRewards';
import { ScreenInsights } from './components/ScreenInsights';
import { ScreenProfile } from './components/ScreenProfile';
import { ScreenAdmin } from './components/ScreenAdmin';
import { BuyModal } from './components/BuyModal';
import { SellPlanModal } from './components/SellPlanModal';
import { SwapVaultModal, type SwapModalTab } from './components/SwapVaultModal';
import { WalletConnectModal } from './components/WalletConnectModal';
import {
  PHASES,
  PackageTierId,
  PublicPhaseSummary,
  ScreenId,
  SellPlan,
  UserProfile,
  MLMDownlineMember,
  MLMClaimRecord,
  DirectBuyerSaleRecord,
  PublicPresaleStats,
  PresaleGlobalConfig,
  RewardGlobalConfig,
  UserRewardsStatus,
} from './types/presale';
import { DEFAULT_REWARD_CONFIG } from './data/rewardDefaults';
import { auth, googleAuthProvider, signInAnonymously } from './lib/firebase';
import { USER_DOMAIN, isAdminPortalHost } from './lib/portalMode';
import {
  getActiveWalletProvider,
  getDetectedWallets,
  initWalletDiscovery,
  setActiveWalletProvider,
  type Eip1193WalletProvider,
} from './lib/walletProviders';
import {
  LIVE_CONTRACT_DEFAULTS,
  fetchOnChainFifoQueues,
  fetchRouterSalesAnalytics,
  fetchUserRouterState,
  fetchWalletTokenBalances,
  type OnChainFifoSnapshot,
  type RouterSalesAnalytics,
  type UserRouterOnChainState,
} from './lib/bscMonitor';
import {
  emitLedgerRefresh,
  ensureInvestorProfileAndPlan,
  saveProfileToDatabase,
  saveSellPlanToDatabase,
  recordDirectSaleToDatabase,
  recordMLMReferralToDatabase,
  recordTransactionToDatabase,
  subscribeToUserSellPlan,
  subscribeToMLMReferrals,
  subscribeToPublicPresaleStats,
  subscribeToDirectSales,
  subscribeToPresaleConfig,
  subscribeToRewardConfig,
  subscribeToUserRewardsStatus,
} from './lib/presaleDb';

const STORAGE_KEY_PLAN = 'ubtc-plan-v2';
const STORAGE_KEY_PROFILE = 'ubtc-profile-v1';
const STORAGE_KEY_REF = 'ubtc-ref-v1';
const STORAGE_KEY_DIRECT_SELLER = 'ubtc-direct-seller-v1';
const STORAGE_KEY_ZUSD_BAL = 'ubtc-zusd-bal-v1';
const DEMO_REF_BLACKLIST = '0x7a3f9c1e5b2d48a6c0e91d7b3f4a8c2e9f2c0a1b';

function readUrlParamFromSearchOrHash(names: string[]): string {
  if (typeof window === 'undefined') return '';
  const sources: URLSearchParams[] = [new URLSearchParams(window.location.search)];
  const hashStr = window.location.hash || '';
  const qIdx = hashStr.indexOf('?');
  if (qIdx >= 0) {
    sources.push(new URLSearchParams(hashStr.slice(qIdx + 1)));
  }
  for (const params of sources) {
    for (const key of names) {
      const val = (params.get(key) || '').trim();
      if (val && !val.toLowerCase().includes(DEMO_REF_BLACKLIST)) {
        return val;
      }
    }
  }
  return '';
}

export interface PurchaseMeta {
  txHash?: string;
  buyerAddress?: string;
  currency: string;
  buyerRole?: 'external_buyer' | 'self';
  packageTier?: PackageTierId;
  eliteBonusTokens?: number;
  directSellerUsed: boolean;
  sellerTokensFulfilled: number;
  sellerPayoutUSD: number;
  companyTokensFulfilled: number;
  companyProceedsUSD: number;
  referralCommissionUSD: number;
  commissionBasisUSD: number;
  referrerWallet: string;
  directSellerWallet: string;
}

export default function App() {
  const isAdminPortal = isAdminPortalHost();

  // Navigation & Screen selection
  const [currentScreen, setCurrentScreen] = useState<ScreenId>('goal');
  const [selectedGoal, setSelectedGoal] = useState<number>(0);

  // Presale progression & global contract config (synced via backend ledger)
  const [curPhase, setCurPhase] = useState<number>(0);
  const [globalConfig, setGlobalConfig] = useState<PresaleGlobalConfig>({
    curPhase: 0,
    networkName: 'BNB Smart Chain (BEP-20)',
    chainId: 56,
    ubtcContract: LIVE_CONTRACT_DEFAULTS.ubtcContract,
    presaleContract: LIVE_CONTRACT_DEFAULTS.presaleContract,
    usdtContract: LIVE_CONTRACT_DEFAULTS.usdtContract,
    adminWallet: '',
    depositWallet: '',
    withdrawalWallet: '',
    voucherSigner: '',
    minWithdrawalAlertUSD: 1000,
  });
  const [rewardConfig, setRewardConfig] = useState<RewardGlobalConfig>(DEFAULT_REWARD_CONFIG);

  // Modals
  const [buyModalOpen, setBuyModalOpen] = useState(false);
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [walletModalOpen, setWalletModalOpen] = useState(false);

  // Clear all legacy demo localStorage entries on v3 boot
  useEffect(() => {
    try {
      const booted = localStorage.getItem('ubtc-booted-clean-v3');
      if (!booted) {
        localStorage.removeItem('ubtc-plan-v2');
        localStorage.removeItem('ubtc-wallet-addr-v1');
        localStorage.removeItem('ubtc-mlm-live-members-v1');
        localStorage.removeItem('ubtc-mlm-live-bonus-v1');
        localStorage.removeItem('ubtc-usdt-bal-v1');
        localStorage.removeItem('ubtc-zusd-bal-v1');
        const oldRef = (localStorage.getItem(STORAGE_KEY_REF) || '').toLowerCase();
        if (oldRef.includes('0x7a3f9c1e5b2d48a6c0e91d7b3f4a8c2e9f2c0a1b')) {
          localStorage.removeItem(STORAGE_KEY_REF);
        }
        const oldSeller = (localStorage.getItem(STORAGE_KEY_DIRECT_SELLER) || '').toLowerCase();
        if (oldSeller.includes('0x7a3f9c1e5b2d48a6c0e91d7b3f4a8c2e9f2c0a1b')) {
          localStorage.removeItem(STORAGE_KEY_DIRECT_SELLER);
        }
        localStorage.setItem('ubtc-booted-clean-v3', 'true');
      }
    } catch {
      // ignore
    }
  }, []);

  const [swapVaultOpen, setSwapVaultOpen] = useState(false);
  const [swapVaultTab, setSwapVaultTab] = useState<SwapModalTab>('vault');

  // Real On-Chain Wallet Balances (BNB, USDT BEP-20, uBTC) + Router State
  const [bnbBalance, setBnbBalance] = useState<number>(0);
  const [usdtBalance, setUsdtBalance] = useState<number>(0);
  const [ubtcOnChainBalance, setUbtcOnChainBalance] = useState<number>(0);
  const [routerState, setRouterState] = useState<UserRouterOnChainState | null>(null);
  const [chainRefreshNonce, setChainRefreshNonce] = useState<number>(0);
  const [zusdBalance, setZusdBalance] = useState<number>(() => {
    try {
      const booted = localStorage.getItem('ubtc-booted-clean-v3');
      if (!booted) return 0;
      const saved = localStorage.getItem(STORAGE_KEY_ZUSD_BAL);
      if (saved !== null) return parseFloat(saved) || 0;
    } catch {
      // ignore
    }
    return 0;
  });

  // Real Multi-Wallet & Firebase Auth User
  const [walletConnected, setWalletConnected] = useState(false);
  const [walletAddress, setWalletAddress] = useState<string>('');
  const [walletName, setWalletName] = useState<string>('');
  const [connectedChainId, setConnectedChainId] = useState<number>(56);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const sellPlanRef = useRef<SellPlan | null>(null);
  const firebaseUserRef = useRef<User | null>(null);
  const walletAddressRef = useRef<string>('');
  const referredByWalletRef = useRef<string>('');
  const directSellerWalletRef = useRef<string>('');
  const onChainSnapshotRef = useRef<{
    walletAddress: string;
    rState: UserRouterOnChainState | null;
    ubtcBalance: number;
  }>({ walletAddress: '', rState: null, ubtcBalance: 0 });
  const lastReconciledDbKeyRef = useRef<string>('');
  const lastConnectedWalletRef = useRef<string>('');

  // Live PostgreSQL stats, direct sales, claim history, and reward status
  const [publicStats, setPublicStats] = useState<PublicPresaleStats | null>(null);
  const [onChainSales, setOnChainSales] = useState<RouterSalesAnalytics | null>(null);
  const [onChainFifo, setOnChainFifo] = useState<OnChainFifoSnapshot | null>(null);
  const [directSales, setDirectSales] = useState<DirectBuyerSaleRecord[]>([]);
  const [mlmClaimHistory, setMlmClaimHistory] = useState<MLMClaimRecord[]>([]);
  const [rewardsStatus, setRewardsStatus] = useState<UserRewardsStatus | null>(null);

  // Captured ?ref= and ?directSeller= URL query parameters (persisted in localStorage, never demo wallet)
  const [referredByWallet, setReferredByWallet] = useState<string>(() => {
    try {
      const urlRef = readUrlParamFromSearchOrHash(['ref']);
      if (urlRef) {
        localStorage.setItem(STORAGE_KEY_REF, urlRef);
        return urlRef;
      }
      const saved = localStorage.getItem(STORAGE_KEY_REF) || '';
      return saved.toLowerCase().includes(DEMO_REF_BLACKLIST) ? '' : saved;
    } catch {
      return '';
    }
  });

  const [directSellerWallet, setDirectSellerWallet] = useState<string>(() => {
    try {
      const urlSeller = readUrlParamFromSearchOrHash(['directSeller', 'sellerRef']);
      if (urlSeller) {
        localStorage.setItem(STORAGE_KEY_DIRECT_SELLER, urlSeller);
        return urlSeller;
      }
      const saved = localStorage.getItem(STORAGE_KEY_DIRECT_SELLER) || '';
      return saved.toLowerCase().includes(DEMO_REF_BLACKLIST) ? '' : saved;
    } catch {
      return '';
    }
  });

  // Live MLM purchases strictly from PostgreSQL
  const [mlmLiveMembers, setMlmLiveMembers] = useState<MLMDownlineMember[]>([]);
  const [mlmBonusClaimableUSD, setMlmBonusClaimableUSD] = useState<number>(0);

  const EMPTY_SELL_PLAN: SellPlan = {
    tokensHeld: 0,
    buyPrice: 0.5,
    boughtPhase: 0,
    sellLive: 0,
    sellPhase2: 0,
    sellPhase3: 0,
    sellPhase4: 0,
    sellListing: 0,
    listingPrice: 312.5,
    bonusTokensLocked: 0,
    planLocked: false,
    planLockedAt: undefined,
  };

  const reconcileSellPlanWithOnChain = (
    basePlan: SellPlan,
    rState: UserRouterOnChainState,
    walletUbtcBalance: number
  ): SellPlan => {
    const chainLocked = Boolean(rState.hasLockedSellPlan);
    const chainP1 = rState.phases[0]?.initialInOrder || 0;
    const chainP2 = rState.phases[1]?.initialInOrder || 0;
    const chainP3 = rState.phases[2]?.initialInOrder || 0;
    const chainP4 = rState.phases[3]?.initialInOrder || 0;
    const totalChainEscrow = Number((chainP1 + chainP2 + chainP3 + chainP4).toFixed(4));
    const effectiveLocked = chainLocked || totalChainEscrow > 0;

    // Authoritative total tokens held by this connected wallet on BSC:
    // either cumulative purchased tokens recorded on Router (userHeldUBTC)
    // or current wallet uBTC + escrowed queue balance.
    const onChainTrueHeld = Math.max(
      rState.userHeldUBTC || 0,
      Number((walletUbtcBalance + totalChainEscrow).toFixed(4))
    );

    const trueBuyPrice =
      rState.userTotalInvestedUSD > 0 && onChainTrueHeld > 0
        ? Number((rState.userTotalInvestedUSD / onChainTrueHeld).toFixed(4))
        : basePlan.buyPrice > 0
        ? basePlan.buyPrice
        : 0.5;

    if (onChainTrueHeld <= 0) {
      return {
        ...EMPTY_SELL_PLAN,
        buyPrice: basePlan.buyPrice || 0.5,
        listingPrice:
          basePlan.listingPrice && basePlan.listingPrice >= 100 && basePlan.listingPrice !== 5000
            ? basePlan.listingPrice
            : 312.5,
        directEarningsUSD: basePlan.directEarningsUSD || 0,
        communityPoolContributedUSD: basePlan.communityPoolContributedUSD || 0,
        withdrawalFeesPaidUSD: basePlan.withdrawalFeesPaidUSD || 0,
      };
    }

    if (effectiveLocked) {
      return {
        ...basePlan,
        tokensHeld: onChainTrueHeld,
        buyPrice: trueBuyPrice,
        sellLive: chainP1,
        sellPhase2: chainP2,
        sellPhase3: chainP3,
        sellPhase4: chainP4,
        sellListing: Math.max(0, Number((onChainTrueHeld - totalChainEscrow).toFixed(4))),
        bonusTokensLocked: rState.lockedBonusUBTC || 0,
        planLocked: true,
        planLockedAt: basePlan.planLockedAt || new Date().toISOString(),
      };
    }

    // Unlocked wallet: keep valid draft allocations only if they match onChainTrueHeld, otherwise rebalance safely
    const currentAssigned =
      (basePlan.sellLive || 0) +
      (basePlan.sellPhase2 || 0) +
      (basePlan.sellPhase3 || 0) +
      (basePlan.sellPhase4 || 0) +
      (basePlan.sellListing || 0);
    const heldDiffers = Math.abs((basePlan.tokensHeld || 0) - onChainTrueHeld) > 0.0001;
    const lockedDiffers = Boolean(basePlan.planLocked);
    if (!heldDiffers && !lockedDiffers && currentAssigned <= onChainTrueHeld + 0.0001) {
      return {
        ...basePlan,
        tokensHeld: onChainTrueHeld,
        buyPrice: trueBuyPrice,
        bonusTokensLocked: rState.lockedBonusUBTC || 0,
        planLocked: false,
        planLockedAt: undefined,
      };
    }

    const activeP = Math.min(3, Math.max(0, rState.currentPhase || 0));
    const max10Live = Math.floor(onChainTrueHeld * 0.10);
    const min10Dex =
      onChainTrueHeld >= 10
        ? Math.max(1, Math.ceil(onChainTrueHeld * 0.10))
        : Math.min(onChainTrueHeld, 1);
    const futureRem = Math.max(0, onChainTrueHeld - max10Live - min10Dex);
    const defP2 = activeP < 1 ? Math.min(futureRem, Math.round(futureRem * 0.35)) : 0;
    const defP3 = activeP < 2 ? Math.min(Math.max(0, futureRem - defP2), Math.round(futureRem * 0.35)) : 0;
    const defP4 = activeP < 3 ? Math.max(0, futureRem - defP2 - defP3) : 0;

    return {
      ...basePlan,
      tokensHeld: onChainTrueHeld,
      buyPrice: trueBuyPrice,
      boughtPhase: activeP,
      sellLive: max10Live,
      sellPhase2: defP2,
      sellPhase3: defP3,
      sellPhase4: defP4,
      sellListing: activeP >= 3 ? Math.max(min10Dex, onChainTrueHeld - max10Live) : min10Dex,
      bonusTokensLocked: rState.lockedBonusUBTC || 0,
      planLocked: false,
      planLockedAt: undefined,
    };
  };

  // Sell Plan state (only restore local draft if a wallet address was previously connected)
  const [sellPlan, setSellPlan] = useState<SellPlan>(() => {
    try {
      const savedAddr = (localStorage.getItem('ubtc-wallet-addr-v1') || '').trim();
      const saved = savedAddr ? localStorage.getItem(STORAGE_KEY_PLAN) : null;
      if (saved) {
        const parsed = JSON.parse(saved) as SellPlan;
        return {
          ...parsed,
          sellPhase4: parsed.sellPhase4 ?? 0,
          listingPrice: parsed.listingPrice && parsed.listingPrice >= 100 && parsed.listingPrice !== 5000 ? parsed.listingPrice : 312.5,
        };
      }
    } catch {
      // fallback
    }
    return EMPTY_SELL_PLAN;
  });

  // User Profile state
  const [userProfile, setUserProfile] = useState<UserProfile>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_PROFILE);
      if (saved) return JSON.parse(saved);
    } catch {
      // fallback
    }
    return {
      name: 'Investor',
      email: '',
    };
  });

  // Sync hash routing & check query params (?ref=, ?directSeller=)
  useEffect(() => {
    const syncRefParams = () => {
      const urlRef = readUrlParamFromSearchOrHash(['ref']);
      const urlSeller = readUrlParamFromSearchOrHash(['directSeller', 'sellerRef']);
      if (urlRef) {
        setReferredByWallet(urlRef);
        try {
          localStorage.setItem(STORAGE_KEY_REF, urlRef);
        } catch {
          // ignore
        }
      }
      if (urlSeller) {
        setDirectSellerWallet(urlSeller);
        try {
          localStorage.setItem(STORAGE_KEY_DIRECT_SELLER, urlSeller);
        } catch {
          // ignore
        }
        setBuyModalOpen(true);
      }
    };

    const handleHash = () => {
      const rawHash = window.location.hash.replace('#', '').split('?')[0] as ScreenId;
      if (['goal', 'home', 'fifo', 'mlm', 'rewards', 'insights', 'profile'].includes(rawHash)) {
        setCurrentScreen(rawHash);
      } else if (rawHash === 'admin') {
        setCurrentScreen('home');
      }
      syncRefParams();
    };
    handleHash();

    window.addEventListener('hashchange', handleHash);
    return () => window.removeEventListener('hashchange', handleHash);
  }, []);

  // Keep latest refs synced for async callbacks
  useEffect(() => {
    sellPlanRef.current = sellPlan;
  }, [sellPlan]);

  useEffect(() => {
    firebaseUserRef.current = firebaseUser;
  }, [firebaseUser]);

  useEffect(() => {
    walletAddressRef.current = walletAddress;
  }, [walletAddress]);

  useEffect(() => {
    referredByWalletRef.current = referredByWallet;
  }, [referredByWallet]);

  useEffect(() => {
    directSellerWalletRef.current = directSellerWallet;
  }, [directSellerWallet]);

  // Subscribe to Global Presale Config, Reward Config, Public DB Stats, and Live BSC Router Telemetry
  useEffect(() => {
    const unsubConfig = subscribeToPresaleConfig((cfg) => {
      setGlobalConfig(cfg);
      setCurPhase(cfg.curPhase);
    });
    const unsubReward = subscribeToRewardConfig((rCfg) => {
      setRewardConfig(rCfg);
    });
    const unsubPublic = subscribeToPublicPresaleStats(walletConnected ? walletAddress : '', (stats) => {
      setPublicStats(stats);
    });
    return () => {
      unsubConfig();
      unsubReward();
      unsubPublic();
    };
  }, [walletConnected, walletAddress]);

  // Public On-Chain Sales Breakdown + Global FIFO Queue Sync (runs automatically even without wallet sign-in)
  useEffect(() => {
    let active = true;
    const syncPublicChainData = async () => {
      try {
        const activeChain = globalConfig.chainId === 97 ? 97 : 56;
        const routerAddr = globalConfig.presaleContract || LIVE_CONTRACT_DEFAULTS.presaleContract;
        const [salesRes, fifoRes] = await Promise.all([
          fetchRouterSalesAnalytics({
            chainId: activeChain,
            presaleContract: routerAddr,
          }),
          fetchOnChainFifoQueues({
            chainId: activeChain,
            presaleContract: routerAddr,
            viewerWallet: walletConnected ? walletAddress : '',
          }),
        ]);
        if (active) {
          if (salesRes.deployed) setOnChainSales(salesRes);
          if (fifoRes.loaded) setOnChainFifo(fifoRes);
        }
      } catch {
        // ignore transient RPC error
      }
    };
    void syncPublicChainData();
    const timer = window.setInterval(() => void syncPublicChainData(), 25_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [
    globalConfig.chainId,
    globalConfig.presaleContract,
    walletConnected,
    walletAddress,
    chainRefreshNonce,
  ]);

  // Passive restoration ONLY if a real browser wallet extension already authorized this exact address
  useEffect(() => {
    initWalletDiscovery();
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      if (cancelled) return;
      let savedAddr = '';
      try {
        savedAddr = (localStorage.getItem('ubtc-wallet-addr-v1') || '').trim();
      } catch {
        savedAddr = '';
      }
      if (!/^0x[a-fA-F0-9]{40}$/.test(savedAddr)) return;

      const detected = getDetectedWallets();
      for (const w of detected) {
        try {
          const accounts = (await w.provider.request({ method: 'eth_accounts' })) as string[];
          const matched = Array.isArray(accounts)
            ? accounts.find((a) => a.toLowerCase() === savedAddr.toLowerCase())
            : undefined;
          if (matched && !cancelled) {
            let chainId = 56;
            try {
              const rawChain = (await w.provider.request({ method: 'eth_chainId' })) as string | number;
              const parsed = typeof rawChain === 'string' ? parseInt(rawChain, 16) : Number(rawChain);
              if (Number.isFinite(parsed) && parsed > 0) chainId = parsed;
            } catch {
              // ignore
            }
            lastConnectedWalletRef.current = matched;
            setActiveWalletProvider(w.provider);
            setWalletAddress(matched);
            setWalletName(w.name);
            setConnectedChainId(chainId);
            setWalletConnected(true);
            void ensureWalletAuthSession(matched);
            return;
          }
        } catch {
          // ignore provider query failure
        }
      }
      // If saved address isn't authorized in any active wallet extension, clear it cleanly
      try {
        localStorage.removeItem('ubtc-wallet-addr-v1');
        localStorage.removeItem(STORAGE_KEY_PLAN);
      } catch {
        // ignore
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  // Listen to active wallet provider accountsChanged / chainChanged events
  useEffect(() => {
    if (!walletConnected) return;
    const provider = getActiveWalletProvider();
    if (!provider?.on) return;

    const handleAccountsChanged = (accountsArg: unknown) => {
      const accounts = Array.isArray(accountsArg) ? (accountsArg as string[]) : [];
      const first = accounts[0] ? String(accounts[0]).trim() : '';
      if (!/^0x[a-fA-F0-9]{40}$/.test(first)) {
        lastConnectedWalletRef.current = '';
        onChainSnapshotRef.current = { walletAddress: '', rState: null, ubtcBalance: 0 };
        setActiveWalletProvider(null);
        setWalletConnected(false);
        setWalletAddress('');
        setWalletName('');
        setBnbBalance(0);
        setUsdtBalance(0);
        setUbtcOnChainBalance(0);
        setRouterState(null);
        setSellPlan(EMPTY_SELL_PLAN);
        setMlmLiveMembers([]);
        setMlmBonusClaimableUSD(0);
        setMlmClaimHistory([]);
        setDirectSales([]);
        setRewardsStatus(null);
        try {
          localStorage.removeItem('ubtc-wallet-addr-v1');
          localStorage.removeItem(STORAGE_KEY_PLAN);
        } catch {
          // ignore
        }
        return;
      }
      if (lastConnectedWalletRef.current && lastConnectedWalletRef.current.toLowerCase() !== first.toLowerCase()) {
        onChainSnapshotRef.current = { walletAddress: first, rState: null, ubtcBalance: 0 };
        lastReconciledDbKeyRef.current = '';
        setSellPlan(EMPTY_SELL_PLAN);
        setMlmLiveMembers([]);
        setMlmBonusClaimableUSD(0);
        setMlmClaimHistory([]);
        setDirectSales([]);
        setRewardsStatus(null);
        try {
          localStorage.removeItem(STORAGE_KEY_PLAN);
        } catch {
          // ignore
        }
      }
      lastConnectedWalletRef.current = first;
      setWalletAddress(first);
      try {
        localStorage.setItem('ubtc-wallet-addr-v1', first);
      } catch {
        // ignore
      }
    };

    const handleChainChanged = (chainArg: unknown) => {
      const parsed =
        typeof chainArg === 'string' ? parseInt(chainArg, 16) : Number(chainArg);
      if (Number.isFinite(parsed) && parsed > 0) {
        setConnectedChainId(parsed);
      }
    };

    provider.on('accountsChanged', handleAccountsChanged);
    provider.on('chainChanged', handleChainChanged);
    return () => {
      provider.removeListener?.('accountsChanged', handleAccountsChanged);
      provider.removeListener?.('chainChanged', handleChainChanged);
    };
  }, [walletConnected]);

  // Real On-Chain BNB, USDT, uBTC & PresaleRouter State Sync whenever a real wallet is connected
  useEffect(() => {
    if (!walletConnected || !/^0x[a-fA-F0-9]{40}$/.test(walletAddress)) {
      setUbtcOnChainBalance(0);
      setRouterState(null);
      return;
    }
    let active = true;
    const syncBalances = async () => {
      try {
        const activeChain = globalConfig.chainId === 97 ? 97 : 56;
        const routerAddr = globalConfig.presaleContract || LIVE_CONTRACT_DEFAULTS.presaleContract;
        const [res, rState] = await Promise.all([
          fetchWalletTokenBalances({
            chainId: connectedChainId === 97 ? 97 : activeChain,
            walletAddress,
            usdtContract: globalConfig.usdtContract || LIVE_CONTRACT_DEFAULTS.usdtContract,
            ubtcContract: globalConfig.ubtcContract || LIVE_CONTRACT_DEFAULTS.ubtcContract,
          }),
          fetchUserRouterState({
            chainId: activeChain,
            presaleContract: routerAddr,
            usdtContract: globalConfig.usdtContract || LIVE_CONTRACT_DEFAULTS.usdtContract,
            walletAddress,
          }),
        ]);
        if (active) {
          setBnbBalance(res.bnbBalance);
          setUsdtBalance(res.usdtBalance);
          setUbtcOnChainBalance(res.ubtcOnChainBalance);
          if (rState.loaded) {
            setRouterState(rState);
            onChainSnapshotRef.current = {
              walletAddress,
              rState,
              ubtcBalance: res.ubtcOnChainBalance,
            };

            const basePrev = sellPlanRef.current || EMPTY_SELL_PLAN;
            const reconciled = reconcileSellPlanWithOnChain(basePrev, rState, res.ubtcOnChainBalance);
            const hasDiff = (a: SellPlan, b: SellPlan) =>
              Math.abs((a.tokensHeld || 0) - (b.tokensHeld || 0)) > 0.0001 ||
              Math.abs((a.buyPrice || 0) - (b.buyPrice || 0)) > 0.0001 ||
              Boolean(a.planLocked) !== Boolean(b.planLocked) ||
              Math.abs((a.sellLive || 0) - (b.sellLive || 0)) > 0.0001 ||
              Math.abs((a.sellPhase2 || 0) - (b.sellPhase2 || 0)) > 0.0001 ||
              Math.abs((a.sellPhase3 || 0) - (b.sellPhase3 || 0)) > 0.0001 ||
              Math.abs((a.sellPhase4 || 0) - (b.sellPhase4 || 0)) > 0.0001 ||
              Math.abs((a.sellListing || 0) - (b.sellListing || 0)) > 0.0001 ||
              Math.abs((a.bonusTokensLocked || 0) - (b.bonusTokensLocked || 0)) > 0.0001;

            if (hasDiff(basePrev, reconciled)) {
              setSellPlan((prev) => {
                const next = reconcileSellPlanWithOnChain(prev, rState, res.ubtcOnChainBalance);
                try {
                  localStorage.setItem(STORAGE_KEY_PLAN, JSON.stringify(next));
                } catch {
                  // ignore
                }
                return next;
              });

              if (firebaseUserRef.current) {
                const reconcileKey = `${walletAddress.toLowerCase()}|${reconciled.tokensHeld}|${reconciled.buyPrice}|${reconciled.planLocked ? 1 : 0}|${reconciled.sellLive}|${reconciled.sellPhase2}|${reconciled.sellPhase3}|${reconciled.sellPhase4}|${reconciled.sellListing}`;
                if (lastReconciledDbKeyRef.current !== reconcileKey) {
                  lastReconciledDbKeyRef.current = reconcileKey;
                  void saveSellPlanToDatabase(firebaseUserRef.current, reconciled, walletAddress, {
                    reconcileOnChain: true,
                  }).catch(() => {
                    lastReconciledDbKeyRef.current = '';
                  });
                }
              }
            }
          }
        }
      } catch {
        // ignore transient RPC errors
      }
    };
    void syncBalances();
    const timer = window.setInterval(() => void syncBalances(), 30_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [
    walletConnected,
    walletAddress,
    connectedChainId,
    globalConfig.chainId,
    globalConfig.usdtContract,
    globalConfig.ubtcContract,
    globalConfig.presaleContract,
    chainRefreshNonce,
  ]);

  // Ensure silent Firebase Anonymous session for Web3 Wallet DApp users (no Gmail required)
  const ensureWalletAuthSession = async (overrideAddr?: string): Promise<User | null> => {
    if (auth.currentUser) return auth.currentUser;
    try {
      const cred = await signInAnonymously(auth);
      const activeAddr = overrideAddr || walletAddress;
      const activePlan = sellPlanRef.current || sellPlan;
      await ensureInvestorProfileAndPlan(cred.user, {
        displayName: userProfile.name || (activeAddr ? `Wallet ${activeAddr.slice(0, 6)}…${activeAddr.slice(-4)}` : 'Investor'),
        email: userProfile.email || '',
        walletAddress: activeAddr,
        referredByWallet,
        directSellerWallet,
        sellPlan: activePlan,
      });
      return cred.user;
    } catch (err) {
      console.error('Anonymous wallet sync session failed:', err);
      return null;
    }
  };

  // Firebase Auth listener (uses latest refs so wallet/ref are never stale)
  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);

      if (user) {
        const activePlan = sellPlanRef.current || sellPlan;
        const latestWallet = walletAddressRef.current || '';
        const latestRef = referredByWalletRef.current || '';
        const latestSeller = directSellerWalletRef.current || '';
        await ensureInvestorProfileAndPlan(user, {
          displayName: userProfile.name || user.displayName || 'Investor',
          email: userProfile.email || user.email || '',
          walletAddress: latestWallet,
          referredByWallet: latestRef,
          directSellerWallet: latestSeller,
          sellPlan: activePlan,
        });
      }
    });

    return () => {
      unsubAuth();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-initialize silent wallet auth session if wallet is connected without firebaseUser
  useEffect(() => {
    if (walletConnected && /^0x[a-fA-F0-9]{40}$/.test(walletAddress) && !firebaseUser) {
      void ensureWalletAuthSession(walletAddress);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walletConnected, walletAddress, firebaseUser]);

  // Re-subscribe SellPlan, MLM referrals, Direct Sales, and Rewards whenever Firebase user OR connected wallet changes
  useEffect(() => {
    const activeAddr = walletConnected && /^0x[a-fA-F0-9]{40}$/.test(walletAddress) ? walletAddress : '';

    if (!firebaseUser && !activeAddr) {
      setMlmLiveMembers([]);
      setMlmBonusClaimableUSD(0);
      setMlmClaimHistory([]);
      setDirectSales([]);
      setRewardsStatus(null);
      return;
    }

    const unsubPlan = firebaseUser
      ? subscribeToUserSellPlan(
          firebaseUser,
          (cloudPlan) => {
            const snap = onChainSnapshotRef.current;
            const snapMatchesActive =
              snap.rState?.loaded &&
              snap.walletAddress &&
              activeAddr &&
              snap.walletAddress.toLowerCase() === activeAddr.toLowerCase();
            const safePlan = snapMatchesActive
              ? reconcileSellPlanWithOnChain(cloudPlan, snap.rState!, snap.ubtcBalance)
              : cloudPlan;
            setSellPlan(safePlan);
            try {
              localStorage.setItem(STORAGE_KEY_PLAN, JSON.stringify(safePlan));
            } catch {
              // ignore
            }
            if (snapMatchesActive) {
              const staleCloud =
                Math.abs((cloudPlan.tokensHeld || 0) - (safePlan.tokensHeld || 0)) > 0.0001 ||
                Math.abs((cloudPlan.buyPrice || 0) - (safePlan.buyPrice || 0)) > 0.0001 ||
                Boolean(cloudPlan.planLocked) !== Boolean(safePlan.planLocked);
              const reconcileKey = `${snap.walletAddress.toLowerCase()}|${safePlan.tokensHeld}|${safePlan.buyPrice}|${safePlan.planLocked ? 1 : 0}|${safePlan.sellLive}|${safePlan.sellPhase2}|${safePlan.sellPhase3}|${safePlan.sellPhase4}|${safePlan.sellListing}`;
              if (staleCloud && lastReconciledDbKeyRef.current !== reconcileKey) {
                lastReconciledDbKeyRef.current = reconcileKey;
                void saveSellPlanToDatabase(firebaseUser, safePlan, snap.walletAddress, {
                  reconcileOnChain: true,
                }).catch(() => {
                  lastReconciledDbKeyRef.current = '';
                });
              }
            }
          },
          activeAddr
        )
      : () => {};

    const unsubMlm = subscribeToMLMReferrals(
      firebaseUser,
      (members, unclaimedBonusUSD, claimHist) => {
        setMlmLiveMembers(members);
        setMlmBonusClaimableUSD(unclaimedBonusUSD);
        setMlmClaimHistory(claimHist);
      },
      activeAddr
    );

    const unsubDirect = firebaseUser
      ? subscribeToDirectSales(firebaseUser, activeAddr, (sales) => {
          setDirectSales(sales);
        })
      : () => {};

    const unsubRewards = subscribeToUserRewardsStatus(
      firebaseUser,
      (status) => {
        setRewardsStatus(status);
      },
      activeAddr
    );

    return () => {
      unsubPlan();
      unsubMlm();
      unsubDirect();
      unsubRewards();
    };
  }, [firebaseUser, walletConnected, walletAddress]);

  const handleSignInGoogle = async () => {
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err) {
      console.error('Google sign-in failed:', err);
    }
  };

  const handleSignOutGoogle = async () => {
    try {
      await signOut(auth);
    } catch (err) {
      console.error('Sign-out failed:', err);
    }
  };

  const updateReferredByWallet = (addr: string) => {
    setReferredByWallet(addr);
    try {
      localStorage.setItem(STORAGE_KEY_REF, addr);
    } catch {
      // ignore
    }
    if (firebaseUser) {
      void saveProfileToDatabase(firebaseUser, {
        displayName: userProfile.name,
        email: userProfile.email,
        walletAddress,
        referredByWallet: addr,
        directSellerWallet,
      });
    }
  };

  const updateDirectSellerWallet = (addr: string) => {
    setDirectSellerWallet(addr);
    try {
      localStorage.setItem(STORAGE_KEY_DIRECT_SELLER, addr);
    } catch {
      // ignore
    }
    if (firebaseUser) {
      void saveProfileToDatabase(firebaseUser, {
        displayName: userProfile.name,
        email: userProfile.email,
        walletAddress,
        referredByWallet,
        directSellerWallet: addr,
      });
    }
  };

  const navigateTo = (screen: ScreenId) => {
    const safeScreen: ScreenId = screen === 'admin' ? 'home' : screen;
    setCurrentScreen(safeScreen);
    window.location.hash = `#${safeScreen}`;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleGoalContinue = () => {
    navigateTo('home');
    if (selectedGoal === 5) {
      setTimeout(() => setPlanModalOpen(true), 100);
    } else if (selectedGoal < 4) {
      setTimeout(() => setBuyModalOpen(true), 100);
    }
  };

  const handleToggleWallet = () => {
    setWalletModalOpen(true);
  };

  const handleWalletConnected = async (
    provider: Eip1193WalletProvider,
    address: string,
    chainId: number,
    name: string
  ) => {
    const prevAddr = (lastConnectedWalletRef.current || '').toLowerCase();
    if (prevAddr && prevAddr !== address.toLowerCase()) {
      onChainSnapshotRef.current = { walletAddress: address, rState: null, ubtcBalance: 0 };
      lastReconciledDbKeyRef.current = '';
      setSellPlan(EMPTY_SELL_PLAN);
      setMlmLiveMembers([]);
      setMlmBonusClaimableUSD(0);
      setMlmClaimHistory([]);
      setDirectSales([]);
      setRewardsStatus(null);
      try {
        localStorage.removeItem(STORAGE_KEY_PLAN);
      } catch {
        // ignore
      }
    }
    lastConnectedWalletRef.current = address;
    setActiveWalletProvider(provider);
    setWalletAddress(address);
    setWalletName(name);
    setConnectedChainId(chainId);
    setWalletConnected(true);
    try {
      localStorage.setItem('ubtc-wallet-addr-v1', address);
    } catch {
      // ignore
    }

    const activeUser = firebaseUser || (await ensureWalletAuthSession(address));
    if (activeUser) {
      await saveProfileToDatabase(activeUser, {
        displayName: userProfile.name,
        email: userProfile.email,
        walletAddress: address,
        referredByWallet: referredByWalletRef.current || referredByWallet,
        directSellerWallet: directSellerWalletRef.current || directSellerWallet,
      }).catch((err) => {
        console.error('Wallet profile save failed:', err);
      });
      setChainRefreshNonce((n) => n + 1);
    }
  };

  const handleDisconnectWallet = () => {
    lastConnectedWalletRef.current = '';
    lastReconciledDbKeyRef.current = '';
    onChainSnapshotRef.current = { walletAddress: '', rState: null, ubtcBalance: 0 };
    setActiveWalletProvider(null);
    setWalletConnected(false);
    setWalletAddress('');
    setWalletName('');
    setBnbBalance(0);
    setUsdtBalance(0);
    setUbtcOnChainBalance(0);
    setRouterState(null);
    setSellPlan(EMPTY_SELL_PLAN);
    setMlmLiveMembers([]);
    setMlmBonusClaimableUSD(0);
    setMlmClaimHistory([]);
    setDirectSales([]);
    setRewardsStatus(null);
    try {
      localStorage.removeItem('ubtc-wallet-addr-v1');
      localStorage.removeItem(STORAGE_KEY_PLAN);
    } catch {
      // ignore
    }
  };

  const handleSavePlan = (updated: SellPlan, lockTxHash?: string) => {
    setSellPlan((prev) => {
      // Monotonic guard: previously locked phase escrow amounts can never decrease, only increase via new batches
      if (
        prev.planLocked &&
        ((updated.sellLive ?? 0) < (prev.sellLive ?? 0) ||
          (updated.sellPhase2 ?? 0) < (prev.sellPhase2 ?? 0) ||
          (updated.sellPhase3 ?? 0) < (prev.sellPhase3 ?? 0) ||
          (updated.sellPhase4 ?? 0) < (prev.sellPhase4 ?? 0))
      ) {
        return prev;
      }

      const deltaEscrowTokens = prev.planLocked
        ? Math.max(0, (updated.sellLive || 0) - (prev.sellLive || 0)) +
          Math.max(0, (updated.sellPhase2 || 0) - (prev.sellPhase2 || 0)) +
          Math.max(0, (updated.sellPhase3 || 0) - (prev.sellPhase3 || 0)) +
          Math.max(0, (updated.sellPhase4 || 0) - (prev.sellPhase4 || 0))
        : (updated.sellLive || 0) +
          (updated.sellPhase2 || 0) +
          (updated.sellPhase3 || 0) +
          (updated.sellPhase4 || 0) +
          (updated.sellListing || 0);

      const lockedPlan: SellPlan = {
        ...updated,
        planLocked: updated.planLocked ?? true,
        planLockedAt: updated.planLockedAt || new Date().toISOString(),
      };
      try {
        localStorage.setItem(STORAGE_KEY_PLAN, JSON.stringify(lockedPlan));
      } catch {
        // ignore
      }
      void (async () => {
        try {
          const activeUser = firebaseUser || (await ensureWalletAuthSession());
          if (activeUser) {
            await saveSellPlanToDatabase(activeUser, lockedPlan, walletAddress, { lockTxHash });
            if (lockTxHash) {
              await recordTransactionToDatabase(activeUser, {
                walletAddress,
                txHash: lockTxHash,
                type: 'plan_lock',
                currency: 'uBTC',
                amountUSD: 0,
                tokensUBTC: deltaEscrowTokens,
                phaseId: Math.min(4, curPhase),
                phaseName: PHASES[curPhase]?.name || 'Listing',
                note: `Cumulative P1:${lockedPlan.sellLive} P2:${lockedPlan.sellPhase2} P3:${lockedPlan.sellPhase3} P4:${lockedPlan.sellPhase4 || 0} List:${lockedPlan.sellListing}`,
              });
            }
          }
        } catch (err) {
          console.error('Sell plan DB sync error:', err);
        } finally {
          setChainRefreshNonce((n) => n + 1);
        }
      })();
      return lockedPlan;
    });
  };

  const handleUpdateProfile = (name: string, email: string) => {
    const updated = { name, email };
    setUserProfile(updated);
    try {
      localStorage.setItem(STORAGE_KEY_PROFILE, JSON.stringify(updated));
    } catch {
      // ignore
    }
    if (firebaseUser) {
      void saveProfileToDatabase(firebaseUser, {
        displayName: name,
        email,
        walletAddress,
        referredByWallet,
        directSellerWallet,
      });
    }
  };

  const handleTokensPurchased = (purchasedTokens: number, costUSD: number, meta?: PurchaseMeta) => {
    const txHash = meta?.txHash || '';
    let nextComputedPlan: SellPlan | null = null;

    setSellPlan((prev) => {
      const sellerSoldInPhase =
        meta?.directSellerUsed &&
        meta.sellerTokensFulfilled > 0 &&
        meta.directSellerWallet.toLowerCase() === walletAddress.toLowerCase()
          ? meta.sellerTokensFulfilled
          : 0;

      // Deduct seller's fulfilled tokens from the active phase's sale allocation
      const updatedLiveAfterDirect =
        curPhase === 0 ? Math.max(0, (prev.sellLive ?? 0) - sellerSoldInPhase) : (prev.sellLive ?? 0);
      const updatedP2AfterDirect =
        curPhase === 1 ? Math.max(0, (prev.sellPhase2 ?? 0) - sellerSoldInPhase) : (prev.sellPhase2 ?? 0);
      const updatedP3AfterDirect =
        curPhase === 2 ? Math.max(0, (prev.sellPhase3 ?? 0) - sellerSoldInPhase) : (prev.sellPhase3 ?? 0);
      const updatedP4AfterDirect =
        curPhase === 3 ? Math.max(0, (prev.sellPhase4 ?? 0) - sellerSoldInPhase) : (prev.sellPhase4 ?? 0);

      const communityPoolAddUSD =
        curPhase > 0 && sellerSoldInPhase > 0
          ? Number((sellerSoldInPhase * (PHASES[Math.min(3, curPhase)]?.price || 0) * 0.10).toFixed(2))
          : 0;

      // Self-buy: add newly purchased tokens to connected wallet's portfolio + Elite +3% locked bonus
      const newHeld = prev.tokensHeld + purchasedTokens;
      const max10PctLive = Math.floor(newHeld * 0.10);
      const min10PctDex =
        newHeld >= 10 ? Math.max(1, Math.ceil(newHeld * 0.10)) : newHeld > 0 ? 1 : 0;
      const futureRemaining = Math.max(0, newHeld - max10PctLive - min10PctDex);
      const updatedBonusLocked = Number(((prev.bonusTokensLocked ?? 0) + (meta?.eliteBonusTokens ?? 0)).toFixed(4));
      const defP2 = curPhase < 1 ? Math.min(futureRemaining, Math.round(futureRemaining * 0.35)) : 0;
      const defP3 = curPhase < 2 ? Math.min(Math.max(0, futureRemaining - defP2), Math.round(futureRemaining * 0.35)) : 0;
      const defP4 = curPhase < 3 ? Math.max(0, futureRemaining - defP2 - defP3) : 0;
      const updated: SellPlan = {
        ...prev,
        tokensHeld: newHeld,
        boughtPhase: prev.planLocked ? prev.boughtPhase : Math.min(3, curPhase),
        packageTier: meta?.packageTier || prev.packageTier || 'community',
        bonusTokensLocked: updatedBonusLocked,
        buyPrice: newHeld > 0 ? Number(((prev.tokensHeld * prev.buyPrice + costUSD) / newHeld).toFixed(4)) : prev.buyPrice,
        sellLive: prev.planLocked
          ? updatedLiveAfterDirect
          : curPhase === 0 && sellerSoldInPhase > 0
          ? updatedLiveAfterDirect
          : max10PctLive,
        sellPhase2: prev.planLocked
          ? updatedP2AfterDirect
          : curPhase < 1
          ? defP2
          : updatedP2AfterDirect,
        sellPhase3: prev.planLocked
          ? updatedP3AfterDirect
          : curPhase < 2
          ? defP3
          : updatedP3AfterDirect,
        sellPhase4: prev.planLocked
          ? updatedP4AfterDirect
          : curPhase < 3
          ? defP4
          : updatedP4AfterDirect,
        sellListing: prev.planLocked
          ? Math.max(
              0,
              Number(
                (
                  newHeld -
                  (updatedLiveAfterDirect +
                    updatedP2AfterDirect +
                    updatedP3AfterDirect +
                    updatedP4AfterDirect)
                ).toFixed(4)
              )
            )
          : curPhase >= 3
          ? Math.max(min10PctDex, newHeld - max10PctLive)
          : min10PctDex,
        directSoldLive: (prev.directSoldLive ?? 0) + (curPhase === 0 ? sellerSoldInPhase : 0),
        directSoldPhase2: (prev.directSoldPhase2 ?? 0) + (curPhase === 1 ? sellerSoldInPhase : 0),
        directSoldPhase3: (prev.directSoldPhase3 ?? 0) + (curPhase === 2 ? sellerSoldInPhase : 0),
        directSoldPhase4: (prev.directSoldPhase4 ?? 0) + (curPhase === 3 ? sellerSoldInPhase : 0),
        directEarningsUSD: Number(((prev.directEarningsUSD ?? 0) + (sellerSoldInPhase > 0 ? meta?.sellerPayoutUSD ?? 0 : 0)).toFixed(2)),
        communityPoolContributedUSD: Number(((prev.communityPoolContributedUSD ?? 0) + communityPoolAddUSD).toFixed(2)),
        planLocked: prev.planLocked,
        planLockedAt: prev.planLockedAt,
      };
      nextComputedPlan = updated;
      try {
        localStorage.setItem(STORAGE_KEY_PLAN, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    // Trigger live on-chain balance & router state re-sync
    setChainRefreshNonce((n) => n + 1);

    const commissionUSD = meta ? meta.referralCommissionUSD : Number((costUSD * 0.08).toFixed(2));
    const commissionBasis = meta ? meta.commissionBasisUSD : costUSD;
    const buyerDisplayWallet = meta?.buyerAddress || walletAddress || 'Connected Investor';
    const resolvedRefWallet = meta?.referrerWallet || referredByWallet || '';
    const tokensForMlm = meta ? meta.companyTokensFulfilled : purchasedTokens;

    void (async () => {
      try {
        const activeUser = firebaseUser || (await ensureWalletAuthSession(meta?.buyerAddress || walletAddress));
        if (activeUser) {
          const tasks: Promise<unknown>[] = [];
          if (nextComputedPlan) {
            tasks.push(
              saveSellPlanToDatabase(activeUser, nextComputedPlan, buyerDisplayWallet, { txHash })
            );
          }
          if (txHash) {
            tasks.push(
              recordTransactionToDatabase(activeUser, {
                walletAddress: buyerDisplayWallet,
                txHash,
                type: 'buy',
                currency: meta?.currency || 'USDT',
                amountUSD: costUSD,
                tokensUBTC: purchasedTokens,
                phaseId: Math.min(3, curPhase),
                phaseName: PHASES[Math.min(3, curPhase)].name,
                referrerWallet: resolvedRefWallet,
                directSellerWallet: meta?.directSellerUsed ? meta.directSellerWallet : '',
                note: meta?.directSellerUsed
                  ? `Direct split: ${meta.sellerTokensFulfilled} seller / ${meta.companyTokensFulfilled} company`
                  : 'Direct Company Treasury buy',
              })
            );

            tasks.push(
              recordMLMReferralToDatabase(activeUser, {
                buyerWallet: buyerDisplayWallet,
                referrerWallet: resolvedRefWallet,
                level: 1,
                totalInvestedUSD: Number(commissionBasis.toFixed(2)),
                tokensBought: tokensForMlm,
                commissionEarnedUSD: commissionUSD,
                txHash,
              })
            );

            if (meta?.directSellerUsed && meta.sellerTokensFulfilled > 0) {
              tasks.push(
                recordDirectSaleToDatabase(activeUser, {
                  id: `dbs-${Date.now()}`,
                  txHash,
                  buyerWallet: buyerDisplayWallet,
                  sellerWallet: meta.directSellerWallet,
                  phaseId: Math.min(3, curPhase),
                  phaseName: PHASES[Math.min(3, curPhase)].name,
                  totalTokensBought: purchasedTokens,
                  userTokensSold: meta.sellerTokensFulfilled,
                  companyTokensSold: meta.companyTokensFulfilled,
                  tokenPrice: PHASES[Math.min(3, curPhase)].price,
                  totalUSD: costUSD,
                  userPayoutUSD: meta.sellerPayoutUSD,
                  companyProceedsUSD: meta.companyProceedsUSD,
                  referralCommissionUSD: commissionUSD,
                  timestamp: new Date().toISOString().replace('T', ' ').substring(0, 16),
                  status: 'completed',
                })
              );
            }
          }

          const results = await Promise.allSettled(tasks);
          results.forEach((res, idx) => {
            if (res.status === 'rejected') {
              console.error(`Purchase sync task #${idx} failed:`, res.reason);
            }
          });
          emitLedgerRefresh();
        }
      } catch (err) {
        console.error('Purchase background sync failed:', err);
      }
    })();
  };

  const handleClearMlmLiveBonus = (feeUSD = 0) => {
    setMlmBonusClaimableUSD(0);
    if (feeUSD > 0) {
      setSellPlan((prev) => {
        const updated: SellPlan = {
          ...prev,
          withdrawalFeesPaidUSD: Number(((prev.withdrawalFeesPaidUSD ?? 0) + feeUSD).toFixed(2)),
        };
        try {
          localStorage.setItem(STORAGE_KEY_PLAN, JSON.stringify(updated));
        } catch {
          // ignore
        }
        if (firebaseUser) {
          void saveSellPlanToDatabase(firebaseUser, updated, walletAddress);
        }
        return updated;
      });
    }
    setChainRefreshNonce((n) => n + 1);
  };

  const handleOpenSwapVault = (tab: SwapModalTab = 'vault') => {
    setSwapVaultTab(tab);
    setSwapVaultOpen(true);
  };

  const handleSwapVault = (direction: 'usdt_to_zusd' | 'zusd_to_usdt', amount: number) => {
    if (direction === 'usdt_to_zusd') {
      setUsdtBalance((prev) => Math.max(0, Number((prev - amount).toFixed(2))));
      setZusdBalance((prev) => {
        const next = Number((prev + amount).toFixed(2));
        try {
          localStorage.setItem(STORAGE_KEY_ZUSD_BAL, String(next));
        } catch {
          // ignore
        }
        return next;
      });
    } else {
      setZusdBalance((prev) => {
        const next = Math.max(0, Number((prev - amount).toFixed(2)));
        try {
          localStorage.setItem(STORAGE_KEY_ZUSD_BAL, String(next));
        } catch {
          // ignore
        }
        return next;
      });
      setUsdtBalance((prev) => Number((prev + amount).toFixed(2)));
    }
    void (async () => {
      const activeUser = firebaseUser || (await ensureWalletAuthSession());
      if (activeUser && amount > 0) {
        await recordTransactionToDatabase(activeUser, {
          walletAddress,
          txHash: `swap-${Date.now().toString(16)}`,
          type: 'swap',
          currency: direction === 'usdt_to_zusd' ? 'USDT->zUSD' : 'zUSD->USDT',
          amountUSD: amount,
          tokensUBTC: 0,
          phaseId: Math.min(4, curPhase),
          phaseName: PHASES[curPhase]?.name || 'Listing',
          note: `1:1 Vault ${direction === 'usdt_to_zusd' ? 'Deposit' : 'Redeem'}`,
        });
      }
    })();
  };

  // Merge PostgreSQL publicStats with Live BSC On-Chain Sales Breakdown + FIFO Queue Orders
  const effectivePublicStats = useMemo<PublicPresaleStats | null>(() => {
    if (!publicStats && !onChainSales && !onChainFifo) return null;

    const basePhaseSummaries = publicStats?.phaseSummaries || {};
    const mergedSummaries: Record<number, PublicPhaseSummary> = {};

    for (let pid = 0; pid <= 4; pid++) {
      const dbSum = basePhaseSummaries[pid];
      const chainPhase = pid < 4 ? onChainSales?.phases?.find((p) => p.phase === pid) : undefined;
      const chainFifoList = pid < 4 && onChainFifo?.loaded ? onChainFifo.ordersByPhase[pid] || [] : [];

      const capUBTC =
        chainPhase?.companyCapUBTC ||
        (pid < 4 ? PHASES[pid]?.tokensAllocated || 0 : 1_000_000);
      const companySold = Math.max(dbSum?.tokensSold || 0, chainPhase?.companySoldUBTC || 0);
      const userSold = chainPhase?.userSoldUBTC || 0;
      const remainingSupply = pid < 4 ? Math.max(0, capUBTC - companySold) : capUBTC;

      const fifoOrders =
        chainFifoList.length > 0
          ? chainFifoList.map((o) => ({
              id: o.id,
              orderNumber: o.orderNumber,
              wallet: o.wallet,
              amount: o.amount,
              phaseId: o.phaseId,
              price: o.price,
              timestamp: o.timestamp,
              isUser: o.isUser,
              status: o.status,
              tokensFilled: o.tokensFilled,
            }))
          : dbSum?.fifoOrders || [];

      const queuedInitialFromChain = chainFifoList.reduce((sum, o) => sum + o.amount, 0);
      const queuedTokens = Math.max(
        dbSum?.queuedTokens || 0,
        chainPhase?.userQueuedRemainingUBTC || 0,
        queuedInitialFromChain
      );
      const filledFromChainOrders = chainFifoList.reduce((sum, o) => sum + (o.tokensFilled || 0), 0);
      const filledTokens = Math.max(
        dbSum?.filledTokens || 0,
        userSold,
        filledFromChainOrders
      );
      const raisedUSD = Math.max(
        dbSum?.raisedUSD || 0,
        (chainPhase?.companyRaisedUSDT || 0) + (chainPhase?.userSalesUSDT || 0)
      );

      mergedSummaries[pid] = {
        phaseId: pid,
        tokensSold: companySold,
        raisedUSD,
        queuedTokens,
        filledTokens,
        companyCapUBTC: capUBTC,
        userSoldUBTC: userSold,
        remainingSupplyUBTC: remainingSupply,
        fifoOrders,
      };
    }

    const chainTotalTurnover =
      (onChainSales?.companyRaisedTotalUSDT || 0) + (onChainSales?.userSalesTotalUSDT || 0);

    return {
      totalTurnoverUSD: Math.max(publicStats?.totalTurnoverUSD || 0, chainTotalTurnover),
      totalHolders: Math.max(
        publicStats?.totalHolders || 0,
        Object.values(mergedSummaries).some((s) => s.fifoOrders.length > 0) ? 1 : 0
      ),
      phaseSummaries: mergedSummaries,
      recentPurchases: publicStats?.recentPurchases || [],
    };
  }, [publicStats, onChainSales, onChainFifo]);

  // Helper to render screen content
  const renderScreenContent = (screenId: ScreenId) => {
    switch (screenId) {
      case 'goal':
        return (
          <ScreenGoal
            curPhase={curPhase}
            selectedGoal={selectedGoal}
            onSelectGoal={(idx) => setSelectedGoal(idx)}
            onContinue={handleGoalContinue}
          />
        );
      case 'home':
        return (
          <ScreenHome
            curPhase={curPhase}
            walletConnected={walletConnected}
            walletAddress={walletAddress}
            connectedWalletName={walletName}
            bnbBalance={bnbBalance}
            ubtcOnChainBalance={ubtcOnChainBalance}
            routerState={routerState}
            onToggleWallet={handleToggleWallet}
            sellPlan={sellPlan}
            usdtBalance={usdtBalance}
            zusdBalance={zusdBalance}
            userProfile={userProfile}
            publicStats={effectivePublicStats}
            mlmMembers={mlmLiveMembers}
            mlmClaimableUSD={mlmBonusClaimableUSD}
            rewardsStatus={rewardsStatus}
            rewardConfig={rewardConfig}
            globalConfig={globalConfig}
            onChainUpdated={() => setChainRefreshNonce((n) => n + 1)}
            onNavigate={navigateTo}
            onOpenBuy={() => setBuyModalOpen(true)}
            onOpenPlan={() => setPlanModalOpen(true)}
            onOpenSwapVault={handleOpenSwapVault}
          />
        );
      case 'fifo':
        return (
          <ScreenFIFO
            sellPlan={sellPlan}
            curPhase={curPhase}
            walletConnected={walletConnected}
            walletAddress={walletAddress}
            firebaseUser={firebaseUser}
            globalConfig={globalConfig}
            routerState={routerState}
            publicStats={effectivePublicStats}
            directSales={directSales}
            onChainUpdated={() => setChainRefreshNonce((n) => n + 1)}
            onToggleWallet={handleToggleWallet}
            onOpenPlan={() => setPlanModalOpen(true)}
            onOpenBuy={() => setBuyModalOpen(true)}
          />
        );
      case 'mlm':
        return (
          <ScreenMLM
            walletConnected={walletConnected}
            walletAddress={walletAddress}
            firebaseUser={firebaseUser}
            globalConfig={globalConfig}
            onToggleWallet={handleToggleWallet}
            onOpenBuy={() => setBuyModalOpen(true)}
            liveMembers={mlmLiveMembers}
            liveBonusClaimableUSD={mlmBonusClaimableUSD}
            onChainClaimableUSDT={routerState?.loaded ? routerState.claimableUSDT : 0}
            onChainUpdated={() => setChainRefreshNonce((n) => n + 1)}
            claimHistory={mlmClaimHistory}
            onClearLiveBonus={handleClearMlmLiveBonus}
            referredByWallet={referredByWallet}
            mlmConfig={rewardConfig.adminSettings?.mlmConfig}
            sellPlan={sellPlan}
            rewardsStatus={rewardsStatus}
            rewardConfig={rewardConfig}
          />
        );
      case 'rewards':
        return (
          <ScreenRewards
            walletConnected={walletConnected}
            walletAddress={walletAddress}
            firebaseUser={firebaseUser}
            globalConfig={globalConfig}
            sellPlan={sellPlan}
            onChainUpdated={() => setChainRefreshNonce((n) => n + 1)}
            onToggleWallet={handleToggleWallet}
            onOpenBuy={() => setBuyModalOpen(true)}
          />
        );
      case 'insights':
        return (
          <ScreenInsights
            onOpenBuy={() => setBuyModalOpen(true)}
            onOpenPlan={() => setPlanModalOpen(true)}
            recentPurchases={effectivePublicStats?.recentPurchases || []}
          />
        );
      case 'profile':
        return (
          <ScreenProfile
            walletConnected={walletConnected}
            walletAddress={walletAddress}
            onToggleWallet={handleToggleWallet}
            sellPlan={sellPlan}
            curPhase={curPhase}
            userProfile={userProfile}
            onUpdateProfile={handleUpdateProfile}
            onOpenPlan={() => setPlanModalOpen(true)}
            authEmail={firebaseUser?.email}
            isAnonymous={Boolean(firebaseUser?.isAnonymous)}
            onSignInGoogle={handleSignInGoogle}
            onSignOutGoogle={handleSignOutGoogle}
          />
        );
      default:
        return null;
    }
  };

  if (isAdminPortal) {
    const exitAdminUrl =
      typeof window !== 'undefined' &&
      (window.location.hostname === USER_DOMAIN ||
        window.location.hostname === `www.${USER_DOMAIN}` ||
        window.location.hostname === 'localhost')
        ? window.location.pathname || '/'
        : `https://${USER_DOMAIN}`;
    const currentPortalHost =
      typeof window !== 'undefined' ? window.location.hostname : USER_DOMAIN;

    return (
      <div className="min-h-screen text-[#e6f4f5] relative flex flex-col font-sans">
        <BackgroundCanvas />
        <header className="relative z-10 w-full max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-b border-[#1d3a4c]/50 bg-[#081826]/80 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-[#0b7f86] to-[#3ddbd0] grid place-items-center font-black text-sm text-[#04202a] shadow-md font-display">
              µB
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-base text-white tracking-wide font-display">
                  uBTC Admin Console
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#34e0a1]/15 text-[#34e0a1] border border-[#34e0a1]/30">
                  {currentPortalHost}
                </span>
              </div>
              <p className="text-[11px] text-[#8fb0b8]">
                Isolated Master Governance &amp; Presale Admin Portal
              </p>
            </div>
          </div>

          <a
            href={exitAdminUrl}
            className="bg-[#173246] hover:bg-[#1d3a4c] border border-[#1d3a4c] text-xs py-1.5 px-3.5 rounded-full text-[#3ddbd0] font-semibold transition-all whitespace-nowrap shrink-0"
          >
            Back to Presale Site
          </a>
        </header>

        <main className="relative z-10 flex-1 w-full max-w-6xl mx-auto p-3 sm:p-5 md:p-6">
          <ScreenAdmin
            firebaseUser={firebaseUser}
            curPhase={curPhase}
            globalConfig={globalConfig}
            rewardConfig={rewardConfig}
            onUpdateGlobalConfig={(cfg) => {
              setGlobalConfig(cfg);
              setCurPhase(cfg.curPhase);
            }}
            onUpdateRewardConfig={(rCfg) => setRewardConfig(rCfg)}
            onSignInAdmin={handleSignInGoogle}
            onSignOut={handleSignOutGoogle}
            onBackHome={() => {
              window.location.href = exitAdminUrl;
            }}
          />
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen text-[#e6f4f5] relative flex flex-col font-sans">
      {/* Dynamic Particle Constellation */}
      <BackgroundCanvas />

      {/* Top Blockchain Marquee */}
      <BlockchainTrack
        curPhase={curPhase}
        chainId={globalConfig.chainId}
        publicStats={effectivePublicStats}
      />

      {/* Desktop App Control Bar */}
      <header className="relative z-10 w-full max-w-6xl mx-auto px-4 py-2 flex flex-wrap items-center justify-between gap-3 border-b border-[#1d3a4c]/50 bg-[#081826]/70 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-[#0b7f86] to-[#3ddbd0] grid place-items-center font-black text-sm text-[#04202a] shadow-md font-display">
            µB
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-extrabold text-base text-white tracking-wide font-display">
                uBTC Presale
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#34e0a1]/15 text-[#34e0a1] border border-[#34e0a1]/30">
                {curPhase > 3 ? 'COMPLETED' : `${PHASES[curPhase].name} LIVE`}
              </span>
            </div>
            <p className="text-[11px] text-[#8fb0b8]">
              MicroBitcoin (uBTC) Official Presale dApp
            </p>
          </div>
        </div>

        {/* Quick Actions Header */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setBuyModalOpen(true)}
            className="bg-[#0b7f86] hover:brightness-110 active:scale-95 text-white rounded-full py-1.5 px-3.5 text-xs font-semibold transition-all shadow-md cursor-pointer"
          >
            Buy uBTC
          </button>
          <button
            type="button"
            onClick={handleToggleWallet}
            className="bg-[#173246] hover:bg-[#1d3a4c] border border-[#1d3a4c] text-xs py-1.5 px-3 rounded-full text-[#8fb0b8] hover:text-white transition-all whitespace-nowrap shrink-0 cursor-pointer"
          >
            {walletConnected ? `${walletAddress.slice(0, 6)}…${walletAddress.slice(-4)}` : 'Connect Wallet'}
          </button>
        </div>
      </header>

      {/* Main App Container */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-start p-2 sm:p-4 md:p-6 w-full">
        <div className="w-full max-w-[860px] mx-auto transition-all duration-300">
          <div className="screen on flex flex-col bg-[#0b1f31]/90 backdrop-blur-md rounded-[28px] sm:rounded-[36px] border border-[#1d3a4c] overflow-hidden shadow-[0_30px_90px_-30px_rgba(11,127,134,0.65)] min-h-[780px] max-h-[920px] h-[calc(100vh-130px)]">
            {/* Clean top spacing */}
            <div className="pt-2 sm:pt-3" />

            {/* Screen Body */}
            <div className="flex-1 flex flex-col overflow-hidden">
              {renderScreenContent(currentScreen)}
            </div>

            {/* Bottom Nav */}
            <Navigation currentScreen={currentScreen} onNavigate={navigateTo} />
          </div>
        </div>
      </main>

      {/* Floating Quick Action Drawer trigger on small screens if needed */}
      <BuyModal
        isOpen={buyModalOpen}
        onClose={() => setBuyModalOpen(false)}
        curPhase={curPhase}
        chainId={globalConfig.chainId}
        walletConnected={walletConnected}
        connectedWalletAddress={walletAddress}
        ubtcContract={globalConfig.ubtcContract || LIVE_CONTRACT_DEFAULTS.ubtcContract}
        usdtContract={globalConfig.usdtContract || LIVE_CONTRACT_DEFAULTS.usdtContract}
        presaleContract={globalConfig.presaleContract || LIVE_CONTRACT_DEFAULTS.presaleContract}
        sellPlan={sellPlan}
        usdtBalance={usdtBalance}
        zusdBalance={zusdBalance}
        referredByWallet={referredByWallet}
        directSellerWallet={directSellerWallet}
        mlmConfig={rewardConfig.adminSettings?.mlmConfig}
        onUpdateReferredBy={updateReferredByWallet}
        onUpdateDirectSeller={updateDirectSellerWallet}
        onConnectWallet={handleToggleWallet}
        onOpenSwapVault={() => handleOpenSwapVault('vault')}
        onTokensPurchased={handleTokensPurchased}
      />

      <SellPlanModal
        isOpen={planModalOpen}
        onClose={() => setPlanModalOpen(false)}
        plan={sellPlan}
        chainId={globalConfig.chainId}
        walletConnected={walletConnected}
        supportsIncrementalLock={Boolean(routerState?.supportsIncrementalLock)}
        ubtcContract={globalConfig.ubtcContract || LIVE_CONTRACT_DEFAULTS.ubtcContract}
        presaleContract={globalConfig.presaleContract || LIVE_CONTRACT_DEFAULTS.presaleContract}
        onConnectWallet={handleToggleWallet}
        onSavePlan={handleSavePlan}
      />

      <SwapVaultModal
        isOpen={swapVaultOpen}
        initialTab={swapVaultTab}
        onClose={() => setSwapVaultOpen(false)}
        usdtBalance={usdtBalance}
        zusdBalance={zusdBalance}
        ubtcBalance={ubtcOnChainBalance || sellPlan.tokensHeld}
        walletConnected={walletConnected}
        onConnectWallet={handleToggleWallet}
        onSwapVault={handleSwapVault}
        onProceedToBuyUBTC={() => setBuyModalOpen(true)}
      />

      <WalletConnectModal
        isOpen={walletModalOpen}
        onClose={() => setWalletModalOpen(false)}
        walletConnected={walletConnected}
        walletAddress={walletAddress}
        walletName={walletName}
        connectedChainId={connectedChainId}
        targetChainId={globalConfig.chainId}
        bnbBalance={bnbBalance}
        usdtBalance={usdtBalance}
        ubtcBalance={ubtcOnChainBalance || sellPlan.tokensHeld}
        onConnected={handleWalletConnected}
        onNetworkSwitched={(newChainId) => setConnectedChainId(newChainId)}
        onDisconnect={handleDisconnectWallet}
      />
    </div>
  );
}
