import React, { useState, useEffect, useRef } from 'react';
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
import {
  PHASES,
  HYBRID_10X_CONFIG,
  PackageTierId,
  ScreenId,
  SellPlan,
  UserProfile,
  MLMDownlineMember,
  PresaleGlobalConfig,
  RewardGlobalConfig,
} from './types/presale';
import { DEFAULT_REWARD_CONFIG } from './data/rewardDefaults';
import { auth, googleAuthProvider, signInAnonymously } from './lib/firebase';
import { ADMIN_DOMAIN, USER_DOMAIN, isAdminPortalHost } from './lib/portalMode';
import {
  ensureInvestorProfileAndPlan,
  saveProfileToDatabase,
  saveSellPlanToDatabase,
  recordDirectSaleToDatabase,
  recordMLMReferralToDatabase,
  recordTransactionToDatabase,
  claimAllMLMReferralsInDatabase,
  subscribeToUserSellPlan,
  subscribeToMLMReferrals,
  subscribeToPresaleConfig,
  subscribeToRewardConfig,
} from './lib/presaleDb';

const STORAGE_KEY_PLAN = 'ubtc-plan-v2';
const STORAGE_KEY_PROFILE = 'ubtc-profile-v1';
const STORAGE_KEY_REF = 'ubtc-ref-v1';
const STORAGE_KEY_DIRECT_SELLER = 'ubtc-direct-seller-v1';
const STORAGE_KEY_MLM_MEMBERS = 'ubtc-mlm-live-members-v1';
const STORAGE_KEY_MLM_BONUS = 'ubtc-mlm-live-bonus-v1';
const STORAGE_KEY_USDT_BAL = 'ubtc-usdt-bal-v1';
const STORAGE_KEY_ZUSD_BAL = 'ubtc-zusd-bal-v1';

export interface PurchaseMeta {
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

  // Width preset state for desktop/tablet: 'compact' (480px) | 'wide' (860px) | 'max' (1060px)
  const [containerWidth, setContainerWidth] = useState<'compact' | 'wide' | 'max'>('wide');

  // Desktop View Mode: 'showcase' (side-by-side) | 'phone' (single focused view) | 'full' (expanded web tabs)
  const [viewMode, setViewMode] = useState<'showcase' | 'phone' | 'full'>('phone');

  const getContainerMaxWidth = () => {
    switch (containerWidth) {
      case 'compact':
        return 'max-w-[480px]';
      case 'max':
        return 'max-w-[1060px]';
      case 'wide':
      default:
        return 'max-w-[860px]';
    }
  };

  // Presale progression & global contract config (synced via backend ledger)
  const [curPhase, setCurPhase] = useState<number>(0);
  const [globalConfig, setGlobalConfig] = useState<PresaleGlobalConfig>({
    curPhase: 0,
    networkName: 'BNB Smart Chain (BEP-20)',
    chainId: 56,
    ubtcContract: '0x3a9Db88cE8863A29c0f9F2a6D1244E36e1c2E74B',
    presaleContract: '',
    usdtContract: '0x55d398326f99059fF775485246999027B3197955',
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
  // Clear old legacy demo storage on first boot
  useEffect(() => {
    try {
      const booted = localStorage.getItem('ubtc-booted-clean-v2');
      if (!booted) {
        localStorage.removeItem('ubtc-plan-v2');
        localStorage.removeItem('ubtc-wallet-addr-v1');
        localStorage.setItem('ubtc-booted-clean-v2', 'true');
      }
    } catch {
      // ignore
    }
  }, []);

  const [swapVaultOpen, setSwapVaultOpen] = useState(false);
  const [swapVaultTab, setSwapVaultTab] = useState<SwapModalTab>('vault');

  // Simulated Wallet Stablecoin Balances (USDT <-> zUSD 1:1 Peg)
  const [usdtBalance, setUsdtBalance] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_USDT_BAL);
      if (saved !== null) return parseFloat(saved) || 0;
    } catch {
      // ignore
    }
    return 0;
  });

  const [zusdBalance, setZusdBalance] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_ZUSD_BAL);
      if (saved !== null) return parseFloat(saved) || 0;
    } catch {
      // ignore
    }
    return 0;
  });

  // Wallet & Firebase Auth User (Supports Wallet-Only Anonymous Sessions + Admin Google Auth)
  const [walletConnected, setWalletConnected] = useState(false);
  const [walletAddress, setWalletAddress] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('ubtc-wallet-addr-v1');
      if (saved && saved.trim()) return saved.trim();
    } catch {
      // ignore
    }
    return '';
  });
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const sellPlanRef = useRef<SellPlan | null>(null);

  // Captured ?ref= and ?directSeller= URL query parameters (persisted in localStorage)
  const [referredByWallet, setReferredByWallet] = useState<string>(() => {
    try {
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        const urlRef = params.get('ref');
        if (urlRef && urlRef.trim()) {
          localStorage.setItem(STORAGE_KEY_REF, urlRef.trim());
          return urlRef.trim();
        }
      }
      return localStorage.getItem(STORAGE_KEY_REF) || walletAddress;
    } catch {
      return walletAddress;
    }
  });

  const [directSellerWallet, setDirectSellerWallet] = useState<string>(() => {
    try {
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        const urlSeller = params.get('directSeller') || params.get('sellerRef');
        if (urlSeller && urlSeller.trim()) {
          localStorage.setItem(STORAGE_KEY_DIRECT_SELLER, urlSeller.trim());
          return urlSeller.trim();
        }
      }
      return localStorage.getItem(STORAGE_KEY_DIRECT_SELLER) || walletAddress;
    } catch {
      return walletAddress;
    }
  });

  // Live MLM purchases tracked from BuyModal
  const [mlmLiveMembers, setMlmLiveMembers] = useState<MLMDownlineMember[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_MLM_MEMBERS);
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return [];
  });

  const [mlmBonusClaimableUSD, setMlmBonusClaimableUSD] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_MLM_BONUS);
      if (saved) return parseFloat(saved) || 0;
    } catch {
      // ignore
    }
    return 0;
  });

  // Sell Plan state
  const [sellPlan, setSellPlan] = useState<SellPlan>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_PLAN);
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
    return {
      tokensHeld: 0,
      buyPrice: 0.5,
      boughtPhase: 0,
      sellLive: 0,
      sellPhase2: 0,
      sellPhase3: 0,
      sellPhase4: 0,
      sellListing: 0,
      listingPrice: 312.5,
    };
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
    const handleHash = () => {
      const hash = window.location.hash.replace('#', '') as ScreenId;
      if (['goal', 'home', 'fifo', 'mlm', 'rewards', 'insights', 'profile'].includes(hash)) {
        setCurrentScreen(hash);
      } else if (hash === 'admin') {
        setCurrentScreen('home');
      }
    };
    handleHash();

    const params = new URLSearchParams(window.location.search);
    const urlRef = params.get('ref');
    const urlSeller = params.get('directSeller');
    if (urlRef && urlRef.trim()) {
      setReferredByWallet(urlRef.trim());
      try {
        localStorage.setItem(STORAGE_KEY_REF, urlRef.trim());
      } catch {
        // ignore
      }
    }
    if (urlSeller && urlSeller.trim()) {
      setDirectSellerWallet(urlSeller.trim());
      try {
        localStorage.setItem(STORAGE_KEY_DIRECT_SELLER, urlSeller.trim());
      } catch {
        // ignore
      }
      setBuyModalOpen(true);
    }

    window.addEventListener('hashchange', handleHash);
    return () => window.removeEventListener('hashchange', handleHash);
  }, []);

  // Keep latest sellPlan ref synced for async sync callbacks
  useEffect(() => {
    sellPlanRef.current = sellPlan;
  }, [sellPlan]);

  // Subscribe to Global Presale Config & Admin MLM/Rewards Config
  useEffect(() => {
    const unsubConfig = subscribeToPresaleConfig((cfg) => {
      setGlobalConfig(cfg);
      setCurPhase(cfg.curPhase);
    });
    const unsubReward = subscribeToRewardConfig((rCfg) => {
      setRewardConfig(rCfg);
    });
    return () => {
      unsubConfig();
      unsubReward();
    };
  }, []);

  // Ensure silent Firebase Anonymous session for Trust Wallet DApp users (no Gmail required)
  const ensureWalletAuthSession = async (overrideAddr?: string): Promise<User | null> => {
    if (auth.currentUser) return auth.currentUser;
    try {
      const cred = await signInAnonymously(auth);
      const activeAddr = overrideAddr || walletAddress;
      const activePlan = sellPlanRef.current || sellPlan;
      await ensureInvestorProfileAndPlan(cred.user, {
        displayName: userProfile.name || `Wallet ${activeAddr.slice(0, 6)}…${activeAddr.slice(-4)}`,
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

  // Firebase Auth listener + Cloud SQL ledger sync (runs for BOTH Wallet-anonymous & Google users)
  useEffect(() => {
    let unsubPlan: (() => void) | null = null;
    let unsubMlm: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);

      if (unsubPlan) {
        unsubPlan();
        unsubPlan = null;
      }
      if (unsubMlm) {
        unsubMlm();
        unsubMlm = null;
      }

      if (user) {
        const activePlan = sellPlanRef.current || sellPlan;
        await ensureInvestorProfileAndPlan(user, {
          displayName: userProfile.name || user.displayName || 'Investor',
          email: userProfile.email || user.email || '',
          walletAddress,
          referredByWallet,
          directSellerWallet,
          sellPlan: activePlan,
        });

        unsubPlan = subscribeToUserSellPlan(user, (cloudPlan) => {
          setSellPlan(cloudPlan);
          try {
            localStorage.setItem(STORAGE_KEY_PLAN, JSON.stringify(cloudPlan));
          } catch {
            // ignore
          }
        });

        unsubMlm = subscribeToMLMReferrals(user, (members, unclaimedBonusUSD) => {
          setMlmLiveMembers(members);
          setMlmBonusClaimableUSD(unclaimedBonusUSD);
          try {
            localStorage.setItem(STORAGE_KEY_MLM_MEMBERS, JSON.stringify(members));
            localStorage.setItem(STORAGE_KEY_MLM_BONUS, String(unclaimedBonusUSD));
          } catch {
            // ignore
          }
        });
      }
    });

    return () => {
      unsubAuth();
      if (unsubPlan) unsubPlan();
      if (unsubMlm) unsubMlm();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  const handleToggleWallet = async () => {
    if (walletConnected) {
      setWalletConnected(false);
      return;
    }

    let resolvedAddress = walletAddress;
    const eth = (window as unknown as { ethereum?: { request: (args: { method: string }) => Promise<string[]> } }).ethereum;
    if (eth) {
      try {
        const accounts = await eth.request({ method: 'eth_requestAccounts' });
        if (accounts && accounts[0]) {
          resolvedAddress = accounts[0];
          setWalletAddress(resolvedAddress);
          try {
            localStorage.setItem('ubtc-wallet-addr-v1', resolvedAddress);
          } catch {
            // ignore
          }
        }
      } catch {
        // Fallback to local wallet address if user cancelled injected prompt
      }
    }

    setWalletConnected(true);
    const activeUser = await ensureWalletAuthSession(resolvedAddress);
    if (activeUser) {
      void saveProfileToDatabase(activeUser, {
        displayName: userProfile.name,
        email: userProfile.email,
        walletAddress: resolvedAddress,
        referredByWallet,
        directSellerWallet,
      });
    }
  };

  const handleSavePlan = (updated: SellPlan) => {
    setSellPlan((prev) => {
      if (prev.planLocked) return prev;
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
        const activeUser = firebaseUser || (await ensureWalletAuthSession());
        if (activeUser) {
          await saveSellPlanToDatabase(activeUser, lockedPlan, walletAddress);
          await recordTransactionToDatabase(activeUser, {
            walletAddress,
            txHash: `lock-${Date.now().toString(16)}`,
            type: 'plan_lock',
            currency: 'uBTC',
            amountUSD: 0,
            tokensUBTC:
              (lockedPlan.sellLive || 0) +
              (lockedPlan.sellPhase2 || 0) +
              (lockedPlan.sellPhase3 || 0) +
              (lockedPlan.sellPhase4 || 0) +
              (lockedPlan.sellListing || 0),
            phaseId: Math.min(4, curPhase),
            phaseName: PHASES[curPhase]?.name || 'Listing',
            note: `P1:${lockedPlan.sellLive} P2:${lockedPlan.sellPhase2} P3:${lockedPlan.sellPhase3} P4:${lockedPlan.sellPhase4 || 0} List:${lockedPlan.sellListing}`,
          });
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

      // If simulating an External Buyer (User B) buying via User A's Direct Seller link,
      // User A's phase sale allocation decreases (e.g. 10 -> 5 -> 0) and earnings credit,
      // while Buyer B keeps the bought tokens!
      if (meta?.buyerRole === 'external_buyer') {
        const updated: SellPlan = {
          ...prev,
          sellLive: updatedLiveAfterDirect,
          sellPhase2: updatedP2AfterDirect,
          sellPhase3: updatedP3AfterDirect,
          sellPhase4: updatedP4AfterDirect,
          directSoldLive: (prev.directSoldLive ?? 0) + (curPhase === 0 ? sellerSoldInPhase : 0),
          directSoldPhase2: (prev.directSoldPhase2 ?? 0) + (curPhase === 1 ? sellerSoldInPhase : 0),
          directSoldPhase3: (prev.directSoldPhase3 ?? 0) + (curPhase === 2 ? sellerSoldInPhase : 0),
          directSoldPhase4: (prev.directSoldPhase4 ?? 0) + (curPhase === 3 ? sellerSoldInPhase : 0),
          directEarningsUSD: Number(((prev.directEarningsUSD ?? 0) + (sellerSoldInPhase > 0 ? meta?.sellerPayoutUSD ?? 0 : 0)).toFixed(2)),
          communityPoolContributedUSD: Number(((prev.communityPoolContributedUSD ?? 0) + communityPoolAddUSD).toFixed(2)),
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
      }

      // Self-buy: add newly purchased tokens to connected wallet's portfolio + Elite +3% locked bonus
      const newHeld = prev.tokensHeld + purchasedTokens;
      const max10PctLive = Math.floor(newHeld * 0.10);
      const remaining = Math.max(0, newHeld - max10PctLive);
      const updatedBonusLocked = Number(((prev.bonusTokensLocked ?? 0) + (meta?.eliteBonusTokens ?? 0)).toFixed(4));
      const defP2 = curPhase < 1 ? Math.round(newHeld * 0.20) : 0;
      const defP3 = curPhase < 2 ? Math.round(newHeld * 0.30) : 0;
      const updated: SellPlan = {
        ...prev,
        tokensHeld: newHeld,
        boughtPhase: prev.planLocked ? prev.boughtPhase : Math.min(3, curPhase),
        packageTier: meta?.packageTier || prev.packageTier || 'community',
        bonusTokensLocked: updatedBonusLocked,
        // weighted average buy price
        buyPrice: Number(((prev.tokensHeld * prev.buyPrice + costUSD) / newHeld).toFixed(4)),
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
          ? Math.min(defP3, Math.max(0, remaining - defP2))
          : updatedP3AfterDirect,
        sellPhase4: prev.planLocked
          ? updatedP4AfterDirect
          : curPhase < 3
          ? Math.max(0, remaining - defP2 - Math.min(defP3, Math.max(0, remaining - defP2)))
          : updatedP4AfterDirect,
        sellListing: prev.planLocked ? prev.sellListing : curPhase >= 3 ? remaining : 0,
        directSoldLive: (prev.directSoldLive ?? 0) + (curPhase === 0 ? sellerSoldInPhase : 0),
        directSoldPhase2: (prev.directSoldPhase2 ?? 0) + (curPhase === 1 ? sellerSoldInPhase : 0),
        directSoldPhase3: (prev.directSoldPhase3 ?? 0) + (curPhase === 2 ? sellerSoldInPhase : 0),
        directSoldPhase4: (prev.directSoldPhase4 ?? 0) + (curPhase === 3 ? sellerSoldInPhase : 0),
        directEarningsUSD: Number(((prev.directEarningsUSD ?? 0) + (sellerSoldInPhase > 0 ? meta?.sellerPayoutUSD ?? 0 : 0)).toFixed(2)),
        communityPoolContributedUSD: Number(((prev.communityPoolContributedUSD ?? 0) + communityPoolAddUSD).toFixed(2)),
        planLocked: prev.planLocked,
        planLockedAt: prev.planLockedAt,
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

    // Update simulated zUSD / USDT wallet balances for Self-Buy & Seller Payouts
    if (meta?.buyerRole !== 'external_buyer') {
      if (meta?.currency === 'zUSD') {
        setZusdBalance((prev) => {
          const next = Math.max(0, Number((prev - costUSD).toFixed(2)));
          try {
            localStorage.setItem(STORAGE_KEY_ZUSD_BAL, String(next));
          } catch {
            // ignore
          }
          return next;
        });
      } else if (meta?.currency === 'USDT') {
        setUsdtBalance((prev) => {
          const next = Math.max(0, Number((prev - costUSD).toFixed(2)));
          try {
            localStorage.setItem(STORAGE_KEY_USDT_BAL, String(next));
          } catch {
            // ignore
          }
          return next;
        });
      }
    }

    if (
      meta?.directSellerUsed &&
      meta.sellerPayoutUSD > 0 &&
      meta.directSellerWallet.toLowerCase() === walletAddress.toLowerCase()
    ) {
      setZusdBalance((prev) => {
        const next = Number((prev + meta.sellerPayoutUSD).toFixed(2));
        try {
          localStorage.setItem(STORAGE_KEY_ZUSD_BAL, String(next));
        } catch {
          // ignore
        }
        return next;
      });
    }

    // Live MLM Level 1 Commission Logging (Anti-Double-Payout: only 8% of Company's share in Direct Sale!)
    const commissionUSD = meta ? meta.referralCommissionUSD : Number((costUSD * 0.08).toFixed(2));
    const commissionBasis = meta ? meta.commissionBasisUSD : costUSD;
    const randomHex = () => Math.random().toString(16).substring(2, 6);
    const buyerShort = `0x${randomHex()}…${randomHex()}`;
    const txHash = `0x${randomHex()}${randomHex()}${randomHex()}`;
    const tokensForMlm = meta ? meta.companyTokensFulfilled : purchasedTokens;
    const newMember: MLMDownlineMember = {
      id: `live-${Date.now()}`,
      wallet: buyerShort,
      level: 1,
      joinDate: new Date().toISOString().replace('T', ' ').substring(0, 16),
      totalInvestedUSD: Number(commissionBasis.toFixed(2)),
      tokensBought: tokensForMlm,
      commissionEarnedUSD: commissionUSD,
      status: 'active',
      referredBy: 'You',
      avatarSeed: String.fromCharCode(65 + Math.floor(Math.random() * 26)),
    };

    void (async () => {
      const activeUser = firebaseUser || (await ensureWalletAuthSession());
      if (activeUser) {
        await recordTransactionToDatabase(activeUser, {
          walletAddress: meta?.buyerRole === 'external_buyer' ? buyerShort : walletAddress,
          txHash,
          type: 'buy',
          currency: meta?.currency || 'USDT',
          amountUSD: costUSD,
          tokensUBTC: purchasedTokens,
          phaseId: Math.min(3, curPhase),
          phaseName: PHASES[Math.min(3, curPhase)].name,
          referrerWallet: meta?.referrerWallet || referredByWallet,
          directSellerWallet: meta?.directSellerUsed ? meta.directSellerWallet : '',
          note: meta?.directSellerUsed
            ? `Direct split: ${meta.sellerTokensFulfilled} seller / ${meta.companyTokensFulfilled} company`
            : 'Direct Company Treasury buy',
        });

        await recordMLMReferralToDatabase(activeUser, {
          buyerWallet: buyerShort,
          referrerWallet: meta?.referrerWallet || referredByWallet,
          level: 1,
          totalInvestedUSD: Number(commissionBasis.toFixed(2)),
          tokensBought: tokensForMlm,
          commissionEarnedUSD: commissionUSD,
        });

        if (meta?.directSellerUsed && meta.sellerTokensFulfilled > 0) {
          await recordDirectSaleToDatabase(activeUser, {
            id: `dbs-${Date.now()}`,
            txHash,
            buyerWallet: buyerShort,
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
          });
        }
      } else {
        setMlmLiveMembers((prev) => {
          const next = [newMember, ...prev];
          try {
            localStorage.setItem(STORAGE_KEY_MLM_MEMBERS, JSON.stringify(next));
          } catch {
            // ignore
          }
          return next;
        });

        if (commissionUSD > 0) {
          setMlmBonusClaimableUSD((prev) => {
            const next = Number((prev + commissionUSD).toFixed(2));
            try {
              localStorage.setItem(STORAGE_KEY_MLM_BONUS, String(next));
            } catch {
              // ignore
            }
            return next;
          });
        }
      }
    })();
  };

  const handleClearMlmLiveBonus = () => {
    const gross = mlmBonusClaimableUSD;
    if (gross < HYBRID_10X_CONFIG.minWithdrawalUSD && gross > 0) {
      return;
    }
    const feeRate = HYBRID_10X_CONFIG.withdrawalFeePercent / 100;
    const feeUSD = Number((gross * feeRate).toFixed(2));
    const netUSD = Number((gross - feeUSD).toFixed(2));

    setMlmBonusClaimableUSD(0);
    try {
      localStorage.setItem(STORAGE_KEY_MLM_BONUS, '0');
    } catch {
      // ignore
    }
    if (netUSD > 0) {
      setZusdBalance((prev) => {
        const next = Number((prev + netUSD).toFixed(2));
        try {
          localStorage.setItem(STORAGE_KEY_ZUSD_BAL, String(next));
        } catch {
          // ignore
        }
        return next;
      });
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
    void (async () => {
      const activeUser = firebaseUser || (await ensureWalletAuthSession());
      if (activeUser) {
        await claimAllMLMReferralsInDatabase(activeUser);
        if (netUSD > 0) {
          await recordTransactionToDatabase(activeUser, {
            walletAddress,
            txHash: `claim-${Date.now().toString(16)}`,
            type: 'withdraw',
            currency: 'USDT',
            amountUSD: netUSD,
            tokensUBTC: 0,
            phaseId: Math.min(4, curPhase),
            phaseName: PHASES[curPhase]?.name || 'Listing',
            note: `Gross $${gross.toFixed(2)} - 5% Admin Fee ($${feeUSD.toFixed(2)}) -> $${netUSD.toFixed(2)} Net USDT`,
          });
        }
      }
    })();
  };

  const handleOpenSwapVault = (tab: SwapModalTab = 'vault') => {
    setSwapVaultTab(tab);
    setSwapVaultOpen(true);
  };

  const handleSwapVault = (direction: 'usdt_to_zusd' | 'zusd_to_usdt', amount: number) => {
    if (direction === 'usdt_to_zusd') {
      setUsdtBalance((prev) => {
        const next = Math.max(0, Number((prev - amount).toFixed(2)));
        try {
          localStorage.setItem(STORAGE_KEY_USDT_BAL, String(next));
        } catch {
          // ignore
        }
        return next;
      });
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
      setUsdtBalance((prev) => {
        const next = Number((prev + amount).toFixed(2));
        try {
          localStorage.setItem(STORAGE_KEY_USDT_BAL, String(next));
        } catch {
          // ignore
        }
        return next;
      });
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
            onToggleWallet={handleToggleWallet}
            sellPlan={sellPlan}
            usdtBalance={usdtBalance}
            zusdBalance={zusdBalance}
            userProfile={userProfile}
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
            onOpenPlan={() => setPlanModalOpen(true)}
            onOpenBuy={() => setBuyModalOpen(true)}
          />
        );
      case 'mlm':
        return (
          <ScreenMLM
            walletConnected={walletConnected}
            walletAddress={walletAddress}
            onToggleWallet={handleToggleWallet}
            onOpenBuy={() => setBuyModalOpen(true)}
            liveMembers={mlmLiveMembers}
            liveBonusClaimableUSD={mlmBonusClaimableUSD}
            onClearLiveBonus={handleClearMlmLiveBonus}
            referredByWallet={referredByWallet}
            mlmConfig={rewardConfig.adminSettings?.mlmConfig}
            sellPlan={sellPlan}
          />
        );
      case 'rewards':
        return (
          <ScreenRewards
            walletConnected={walletConnected}
            walletAddress={walletAddress}
            firebaseUser={firebaseUser}
            sellPlan={sellPlan}
            onToggleWallet={handleToggleWallet}
            onOpenBuy={() => setBuyModalOpen(true)}
          />
        );
      case 'insights':
        return (
          <ScreenInsights
            onOpenBuy={() => setBuyModalOpen(true)}
            onOpenPlan={() => setPlanModalOpen(true)}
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
                  {ADMIN_DOMAIN}
                </span>
              </div>
              <p className="text-[11px] text-[#8fb0b8]">
                Isolated Master Governance &amp; Presale Admin Portal
              </p>
            </div>
          </div>

          <a
            href={`https://${USER_DOMAIN}`}
            className="bg-[#173246] hover:bg-[#1d3a4c] border border-[#1d3a4c] text-xs py-1.5 px-3.5 rounded-full text-[#3ddbd0] font-semibold transition-all whitespace-nowrap shrink-0"
          >
            Open User Site ({USER_DOMAIN})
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
              window.location.href = `https://${USER_DOMAIN}`;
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
      <BlockchainTrack />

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

        {/* Width & View Mode Switcher (Visible on desktop/tablet) */}
        <div className="hidden md:flex items-center gap-2">
          {/* Width Presets */}
          <div className="flex items-center gap-1 bg-[#0f2536] p-1 rounded-xl border border-[#1d3a4c]">
            <span className="text-[11px] text-[#8fb0b8] pl-2 pr-1 font-medium select-none">Width:</span>
            <button
              type="button"
              onClick={() => {
                setViewMode('phone');
                setContainerWidth('compact');
              }}
              title="Compact Phone (480px)"
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                viewMode === 'phone' && containerWidth === 'compact'
                  ? 'bg-[#0b7f86] text-white shadow'
                  : 'text-[#8fb0b8] hover:text-white'
              }`}
            >
              📱 480px
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('phone');
                setContainerWidth('wide');
              }}
              title="Wide View (860px) - Recommended"
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                viewMode === 'phone' && containerWidth === 'wide'
                  ? 'bg-[#0b7f86] text-white shadow'
                  : 'text-[#8fb0b8] hover:text-white'
              }`}
            >
              💻 860px (Wide)
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('phone');
                setContainerWidth('max');
              }}
              title="Max Expansive (1060px)"
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                viewMode === 'phone' && containerWidth === 'max'
                  ? 'bg-[#0b7f86] text-white shadow'
                  : 'text-[#8fb0b8] hover:text-white'
              }`}
            >
              🖥️ 1060px (Max)
            </button>
          </div>

          {/* Dual Showcase Mode Button */}
          <div className="bg-[#0f2536] p-1 rounded-xl border border-[#1d3a4c]">
            <button
              type="button"
              onClick={() => setViewMode(viewMode === 'showcase' ? 'phone' : 'showcase')}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                viewMode === 'showcase'
                  ? 'bg-[#0b7f86] text-white shadow'
                  : 'text-[#8fb0b8] hover:text-white'
              }`}
            >
              🖼️ Showcase
            </button>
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
        {/* MODE 1: PRIMARY APPLICATION VIEW (Configurable Width) */}
        {viewMode === 'phone' && (
          <div className={`w-full ${getContainerMaxWidth()} mx-auto transition-all duration-300`}>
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
        )}

        {/* MODE 2: SHOWCASE GRID (Reference design with side-by-side devices) */}
        {viewMode === 'showcase' && (
          <div className="w-full max-w-6xl mx-auto">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6 justify-center">
              {/* Device 1: Goal */}
              <div className="screen flex flex-col bg-[#0b1f31]/90 backdrop-blur-md rounded-[34px] border border-[#1d3a4c] overflow-hidden shadow-[0_30px_70px_-30px_rgba(11,127,134,0.55)] h-[760px]">
                <div className="sb flex justify-center items-center px-5 pt-3.5 pb-1 text-xs font-semibold text-[#8fb0b8]">
                  <span className="text-[#3ddbd0] font-mono text-[11px]">1 · GOAL</span>
                </div>
                <div className="flex-1 flex flex-col overflow-hidden">
                  {renderScreenContent('goal')}
                </div>
                <Navigation currentScreen="goal" onNavigate={navigateTo} />
              </div>

              {/* Device 2: Home */}
              <div className="screen flex flex-col bg-[#0b1f31]/90 backdrop-blur-md rounded-[34px] border border-[#1d3a4c] overflow-hidden shadow-[0_30px_70px_-30px_rgba(11,127,134,0.55)] h-[760px]">
                <div className="sb flex justify-center items-center px-5 pt-3.5 pb-1 text-xs font-semibold text-[#8fb0b8]">
                  <span className="text-[#3ddbd0] font-mono text-[11px]">2 · HOME</span>
                </div>
                <div className="flex-1 flex flex-col overflow-hidden">
                  {renderScreenContent('home')}
                </div>
                <Navigation currentScreen="home" onNavigate={navigateTo} />
              </div>

              {/* Device 3: Global FIFO Queue */}
              <div className="screen flex flex-col bg-[#0b1f31]/90 backdrop-blur-md rounded-[34px] border border-[#1d3a4c] overflow-hidden shadow-[0_30px_70px_-30px_rgba(11,127,134,0.55)] h-[760px]">
                <div className="sb flex justify-center items-center px-5 pt-3.5 pb-1 text-xs font-semibold text-[#8fb0b8]">
                  <span className="text-[#3ddbd0] font-mono text-[11px]">3 · FIFO</span>
                </div>
                <div className="flex-1 flex flex-col overflow-hidden">
                  {renderScreenContent('fifo')}
                </div>
                <Navigation currentScreen="fifo" onNavigate={navigateTo} />
              </div>

              {/* Device 4: MLM Team */}
              <div className="screen flex flex-col bg-[#0b1f31]/90 backdrop-blur-md rounded-[34px] border border-[#1d3a4c] overflow-hidden shadow-[0_30px_70px_-30px_rgba(11,127,134,0.55)] h-[760px]">
                <div className="sb flex justify-center items-center px-5 pt-3.5 pb-1 text-xs font-semibold text-[#8fb0b8]">
                  <span className="text-[#3ddbd0] font-mono text-[11px]">4 · TEAM</span>
                </div>
                <div className="flex-1 flex flex-col overflow-hidden">
                  {renderScreenContent('mlm')}
                </div>
                <Navigation currentScreen="mlm" onNavigate={navigateTo} />
              </div>

              {/* Device 5: Rank Rewards */}
              <div className="screen flex flex-col bg-[#0b1f31]/90 backdrop-blur-md rounded-[34px] border border-[#1d3a4c] overflow-hidden shadow-[0_30px_70px_-30px_rgba(11,127,134,0.55)] h-[760px]">
                <div className="sb flex justify-center items-center px-5 pt-3.5 pb-1 text-xs font-semibold text-[#8fb0b8]">
                  <span className="text-[#3ddbd0] font-mono text-[11px]">5 · REWARDS</span>
                </div>
                <div className="flex-1 flex flex-col overflow-hidden">
                  {renderScreenContent('rewards')}
                </div>
                <Navigation currentScreen="rewards" onNavigate={navigateTo} />
              </div>

              {/* Device 6: Insights */}
              <div className="screen flex flex-col bg-[#0b1f31]/90 backdrop-blur-md rounded-[34px] border border-[#1d3a4c] overflow-hidden shadow-[0_30px_70px_-30px_rgba(11,127,134,0.55)] h-[760px]">
                <div className="sb flex justify-center items-center px-5 pt-3.5 pb-1 text-xs font-semibold text-[#8fb0b8]">
                  <span className="text-[#3ddbd0] font-mono text-[11px]">6 · INSIGHTS</span>
                </div>
                <div className="flex-1 flex flex-col overflow-hidden">
                  {renderScreenContent('insights')}
                </div>
                <Navigation currentScreen="insights" onNavigate={navigateTo} />
              </div>

              {/* Device 7: Profile */}
              <div className="screen flex flex-col bg-[#0b1f31]/90 backdrop-blur-md rounded-[34px] border border-[#1d3a4c] overflow-hidden shadow-[0_30px_70px_-30px_rgba(11,127,134,0.55)] h-[760px]">
                <div className="sb flex justify-center items-center px-5 pt-3.5 pb-1 text-xs font-semibold text-[#8fb0b8]">
                  <span className="text-[#3ddbd0] font-mono text-[11px]">7 · PROFILE</span>
                </div>
                <div className="flex-1 flex flex-col overflow-hidden">
                  {renderScreenContent('profile')}
                </div>
                <Navigation currentScreen="profile" onNavigate={navigateTo} />
              </div>
            </div>
          </div>
        )}

        {/* MODE 3: WIDE LAYOUT (Expansive responsive dApp container) */}
        {viewMode === 'full' && (
          <div className="w-full max-w-5xl mx-auto bg-[#0b1f31]/90 backdrop-blur-md rounded-3xl border border-[#1d3a4c] overflow-hidden shadow-2xl p-4 sm:p-6 mb-8">
            {/* Top Navigation Tabs */}
            <div className="flex border-b border-[#1d3a4c] pb-3 mb-4 gap-2 overflow-x-auto">
              {[
                { id: 'goal', label: '1. Goal Selection' },
                { id: 'home', label: '2. Presale Dashboard' },
                { id: 'fifo', label: '3. FIFO' },
                { id: 'mlm', label: '4. Team' },
                { id: 'rewards', label: '5. Rewards' },
                { id: 'insights', label: '6. Insights' },
                { id: 'profile', label: '7. Profile' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => navigateTo(tab.id as ScreenId)}
                  className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
                    currentScreen === tab.id
                      ? 'bg-[#0b7f86] text-white shadow'
                      : 'text-[#8fb0b8] hover:text-white hover:bg-[#0f2536]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="w-full">
              {renderScreenContent(currentScreen)}
            </div>
          </div>
        )}
      </main>

      {/* Floating Quick Action Drawer trigger on small screens if needed */}
      <BuyModal
        isOpen={buyModalOpen}
        onClose={() => setBuyModalOpen(false)}
        curPhase={curPhase}
        walletConnected={walletConnected}
        connectedWalletAddress={walletAddress}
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
        onSavePlan={handleSavePlan}
      />

      <SwapVaultModal
        isOpen={swapVaultOpen}
        initialTab={swapVaultTab}
        onClose={() => setSwapVaultOpen(false)}
        usdtBalance={usdtBalance}
        zusdBalance={zusdBalance}
        ubtcBalance={sellPlan.tokensHeld}
        walletConnected={walletConnected}
        onConnectWallet={handleToggleWallet}
        onSwapVault={handleSwapVault}
        onProceedToBuyUBTC={() => setBuyModalOpen(true)}
      />
    </div>
  );
}
