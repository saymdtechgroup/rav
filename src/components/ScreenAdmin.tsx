import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { ADMIN_EMAIL, isAdminUser } from '../lib/firebase';
import {
  assignAdminUplineInDatabase,
  fetchAdminDashboardData,
  fetchAdminVoucherStatus,
  resetRewardConfigInDatabase,
  savePresaleConfigToDatabase,
  saveRewardConfigToDatabase,
  type AdminDashboardPayload,
} from '../lib/presaleDb';
import { PHASES, PresaleGlobalConfig, RewardGlobalConfig } from '../types/presale';
import { MlmAdminControlPanel } from './MlmAdminControlPanel';
import { RewardAdminPanel } from './RewardAdminPanel';
import { SOLIDITY_BLUEPRINTS } from '../data/solidityBlueprints';
import {
  executeRouterOwnerTx,
  executeUbtcAdminTx,
  executeUsdtApproveRouterTx,
  fetchBscReserveTelemetry,
  fetchRouterSalesAnalytics,
  fetchUbtcOnChainAdminStatus,
  isValidEvmAddress,
  type BscReserveTelemetry,
  type RouterSalesAnalytics,
  type UbtcOnChainAdminStatus,
} from '../lib/bscMonitor';

interface ScreenAdminProps {
  firebaseUser: User | null;
  curPhase: number;
  globalConfig: PresaleGlobalConfig;
  rewardConfig: RewardGlobalConfig;
  onUpdateGlobalConfig: (config: PresaleGlobalConfig) => void;
  onUpdateRewardConfig: (config: RewardGlobalConfig) => void;
  onSignInAdmin: () => void;
  onSignOut: () => void;
  onBackHome: () => void;
}

const shortAddr = (addr: string) => {
  if (!addr) return '—';
  if (addr.length <= 14) return addr;
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
};

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const ScreenAdmin: React.FC<ScreenAdminProps> = ({
  firebaseUser,
  curPhase,
  globalConfig,
  rewardConfig,
  onUpdateGlobalConfig,
  onUpdateRewardConfig,
  onSignInAdmin,
  onSignOut,
  onBackHome,
}) => {
  const isAdmin = isAdminUser(firebaseUser);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [payload, setPayload] = useState<AdminDashboardPayload>({
    investors: [],
    transactions: [],
    referrals: [],
    directSales: [],
  });

  const [activeTab, setActiveTab] = useState<'investors' | 'transactions' | 'referrals'>('investors');
  const [showRewardPanel, setShowRewardPanel] = useState(false);
  const [isSavingRewards, setIsSavingRewards] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [lockFilter, setLockFilter] = useState<'all' | 'locked' | 'unlocked'>('all');
  const [txTypeFilter, setTxTypeFilter] = useState<string>('all');

  const [draftConfig, setDraftConfig] = useState<PresaleGlobalConfig>({
    ...globalConfig,
    curPhase,
  });
  const [savingConfig, setSavingConfig] = useState(false);
  const [bscTelemetry, setBscTelemetry] = useState<BscReserveTelemetry | null>(null);
  const [bscLoading, setBscLoading] = useState(false);
  const [ubtcAdminStatus, setUbtcAdminStatus] = useState<UbtcOnChainAdminStatus | null>(null);
  const [routerAnalytics, setRouterAnalytics] = useState<RouterSalesAnalytics | null>(null);
  const [newPrivateTraderInput, setNewPrivateTraderInput] = useState('');
  const [onChainBusyKey, setOnChainBusyKey] = useState<string | null>(null);
  const [confirmOpenPublic, setConfirmOpenPublic] = useState(false);
  const [confirmAdvancePhase, setConfirmAdvancePhase] = useState(false);
  const [confirmUnlockBonus, setConfirmUnlockBonus] = useState(false);
  const [allowanceBudgetInput, setAllowanceBudgetInput] = useState('25000');
  const [voucherStatus, setVoucherStatus] = useState<{ configured: boolean; address: string } | null>(null);
  const [showSolidityContracts, setShowSolidityContracts] = useState(false);
  const [selectedContractId, setSelectedContractId] = useState<'zusd' | 'ubtc' | 'router'>('router');
  const [copiedSolKey, setCopiedSolKey] = useState<string | null>(null);
  const [assignBuyerWallet, setAssignBuyerWallet] = useState('');
  const [assignUplineWallet, setAssignUplineWallet] = useState('');
  const [assigningUpline, setAssigningUpline] = useState(false);

  useEffect(() => {
    setDraftConfig({
      ...globalConfig,
      curPhase,
      dexPairContract: globalConfig.dexPairContract || '',
      privateTraders: Array.isArray(globalConfig.privateTraders) ? globalConfig.privateTraders : [],
    });
  }, [globalConfig, curPhase]);

  const refreshBscMonitor = async (cfg: PresaleGlobalConfig = draftConfig) => {
    setBscLoading(true);
    try {
      const [telemetry, tokenCtrl, salesTracker] = await Promise.all([
        fetchBscReserveTelemetry({
          chainId: Number(cfg.chainId) || 56,
          usdtContract: cfg.usdtContract,
          ubtcContract: cfg.ubtcContract,
          presaleContract: cfg.presaleContract,
          depositWallet: cfg.depositWallet || cfg.adminWallet,
          withdrawalWallet: cfg.withdrawalWallet,
        }),
        fetchUbtcOnChainAdminStatus({
          chainId: Number(cfg.chainId) || 56,
          ubtcContract: cfg.ubtcContract,
          depositWallet: cfg.depositWallet || cfg.adminWallet,
          privateTraders: Array.isArray(cfg.privateTraders) ? cfg.privateTraders : [],
        }),
        fetchRouterSalesAnalytics({
          chainId: Number(cfg.chainId) || 56,
          presaleContract: cfg.presaleContract,
        }),
      ]);
      setBscTelemetry(telemetry);
      setUbtcAdminStatus(tokenCtrl);
      setRouterAnalytics(salesTracker);
    } finally {
      setBscLoading(false);
    }
  };

  useEffect(() => {
    if (isAdmin) {
      void refreshBscMonitor(globalConfig);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isAdmin,
    globalConfig.chainId,
    globalConfig.usdtContract,
    globalConfig.ubtcContract,
    globalConfig.presaleContract,
    globalConfig.depositWallet,
    globalConfig.adminWallet,
    globalConfig.withdrawalWallet,
    JSON.stringify(globalConfig.privateTraders || []),
  ]);

  const handleAddPrivateTraderWallet = async () => {
    const addr = newPrivateTraderInput.trim();
    if (!isValidEvmAddress(addr)) {
      setErrorMsg('Sahi BEP-20 wallet address (0x...) enter karein.');
      return;
    }
    const existing = Array.isArray(draftConfig.privateTraders) ? draftConfig.privateTraders : [];
    if (existing.some((w) => w.toLowerCase() === addr.toLowerCase())) {
      setErrorMsg('Ye wallet pehle se list me hai.');
      return;
    }
    if (existing.length >= 4) {
      setErrorMsg('Maximum 4 Private Trader wallets allowed during presale.');
      return;
    }
    const updatedList = [...existing, addr];
    const nextCfg: PresaleGlobalConfig = {
      ...draftConfig,
      privateTraders: updatedList,
      adminWallet: draftConfig.depositWallet || draftConfig.adminWallet,
    };
    setDraftConfig(nextCfg);
    setNewPrivateTraderInput('');
    setErrorMsg(null);
    if (firebaseUser && isAdmin) {
      setSavingConfig(true);
      try {
        await savePresaleConfigToDatabase(firebaseUser, nextCfg);
        onUpdateGlobalConfig(nextCfg);
        setStatusMsg(`Wallet ${shortAddr(addr)} PostgreSQL me save ho gaya. Ab "Authorize On-Chain" dabayein.`);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to save private trader list.');
      } finally {
        setSavingConfig(false);
      }
    }
  };

  const handleRemovePrivateTraderWallet = async (addr: string) => {
    const existing = Array.isArray(draftConfig.privateTraders) ? draftConfig.privateTraders : [];
    const updatedList = existing.filter((w) => w.toLowerCase() !== addr.toLowerCase());
    const nextCfg: PresaleGlobalConfig = {
      ...draftConfig,
      privateTraders: updatedList,
      adminWallet: draftConfig.depositWallet || draftConfig.adminWallet,
    };
    setDraftConfig(nextCfg);
    if (firebaseUser && isAdmin) {
      setSavingConfig(true);
      try {
        await savePresaleConfigToDatabase(firebaseUser, nextCfg);
        onUpdateGlobalConfig(nextCfg);
        setStatusMsg(`Wallet ${shortAddr(addr)} list se hata diya gaya.`);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to update private trader list.');
      } finally {
        setSavingConfig(false);
      }
    }
  };

  const handleRunUbtcOwnerAction = async (
    busyKey: string,
    method:
      | 'setPrivateTrader'
      | 'setExempt'
      | 'setTreasury'
      | 'setPresaleRouter'
      | 'setDexPair'
      | 'openPublicTrading',
    args: unknown[],
    successLabel: string
  ) => {
    setOnChainBusyKey(busyKey);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const txHash = await executeUbtcAdminTx({
        chainId: Number(draftConfig.chainId) || 56,
        ubtcContract: draftConfig.ubtcContract,
        method,
        args,
      });
      setStatusMsg(`✓ On-chain confirmed (${successLabel}) · Tx: ${txHash.slice(0, 12)}…`);
      setConfirmOpenPublic(false);
      await refreshBscMonitor(draftConfig);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'On-chain transaction failed.');
    } finally {
      setOnChainBusyKey(null);
    }
  };

  const handleRunRouterOwnerAction = async (
    busyKey: string,
    method: 'advancePhase' | 'unlockListingBonus' | 'setDepositWallet' | 'setWithdrawalWallet' | 'setVoucherSigner',
    args: unknown[],
    successLabel: string
  ) => {
    setOnChainBusyKey(busyKey);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const txHash = await executeRouterOwnerTx({
        chainId: Number(draftConfig.chainId) || 56,
        presaleContract: draftConfig.presaleContract,
        method,
        args,
      });
      setStatusMsg(`✓ Router confirmed (${successLabel}) · Tx: ${txHash.slice(0, 12)}…`);
      setConfirmAdvancePhase(false);
      setConfirmUnlockBonus(false);
      await refreshBscMonitor(draftConfig);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Router on-chain transaction failed.');
    } finally {
      setOnChainBusyKey(null);
    }
  };

  const handleApproveRouterUsdtBudget = async () => {
    const budget = parseFloat(allowanceBudgetInput) || 0;
    if (budget <= 0) {
      setErrorMsg('Sahi USDT allowance budget ($ USD) enter karein.');
      return;
    }
    setOnChainBusyKey('approve-usdt');
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const txHash = await executeUsdtApproveRouterTx({
        chainId: Number(draftConfig.chainId) || 56,
        usdtContract: draftConfig.usdtContract,
        presaleContract: draftConfig.presaleContract,
        budgetUSD: budget,
      });
      setStatusMsg(`✓ Router USDT Allowance set to $${budget.toLocaleString('en-US')} · Tx: ${txHash.slice(0, 12)}…`);
      await refreshBscMonitor(draftConfig);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'USDT allowance approval failed.');
    } finally {
      setOnChainBusyKey(null);
    }
  };

  const loadData = async () => {
    if (!firebaseUser || !isAdmin) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [data, vStat] = await Promise.all([
        fetchAdminDashboardData(firebaseUser),
        fetchAdminVoucherStatus(firebaseUser).catch(() => null),
      ]);
      setPayload(data);
      if (vStat) setVoucherStatus(vStat);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load admin records.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isAdmin && firebaseUser) {
      void loadData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, firebaseUser?.uid]);

  const handleAssignUpline = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!firebaseUser || !isAdmin) return;
    const buyer = assignBuyerWallet.trim();
    const upline = assignUplineWallet.trim();
    if (!isValidEvmAddress(buyer) || !isValidEvmAddress(upline)) {
      setErrorMsg('Buyer Wallet aur Upline Wallet dono valid non-zero BEP-20 address (0x...) hone chahiye.');
      return;
    }
    if (buyer.toLowerCase() === upline.toLowerCase()) {
      setErrorMsg('Buyer aur Upline wallet same nahi ho sakte.');
      return;
    }
    setAssigningUpline(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await assignAdminUplineInDatabase(firebaseUser, {
        buyerWallet: buyer,
        uplineWallet: upline,
      });
      await loadData();
      setAssignBuyerWallet('');
      setStatusMsg(
        `✓ Upline ${shortAddr(res.uplineWallet)} linked to ${shortAddr(res.buyerWallet)} · ${res.rebuiltBuysCount} buy(s) rebuilt (${res.createdMlmRows} MLM row(s)).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to bind upline referrer.');
    } finally {
      setAssigningUpline(false);
    }
  };

  const summary = useMemo(() => {
    const totalWallets = payload.investors.length;
    const totalHeldUBTC = payload.investors.reduce((acc, inv) => acc + (inv.sellPlan.tokensHeld || 0), 0);
    const totalLockedPlans = payload.investors.filter((inv) => inv.sellPlan.planLocked).length;
    const totalQueuedUBTC = payload.investors.reduce(
      (acc, inv) =>
        acc +
        (inv.sellPlan.sellLive || 0) +
        (inv.sellPlan.sellPhase2 || 0) +
        (inv.sellPlan.sellPhase3 || 0) +
        (inv.sellPlan.sellPhase4 || 0) +
        (inv.sellPlan.sellListing || 0),
      0
    );
    const totalTxVolumeUSD = payload.transactions
      .filter((t) => t.type === 'buy')
      .reduce((acc, t) => acc + (t.amountUSD || 0), 0);
    const totalReferralUSD = payload.referrals.reduce((acc, r) => acc + (r.commissionEarnedUSD || 0), 0);
    const unclaimedMLMUSD = payload.referrals
      .filter((r) => !r.claimed)
      .reduce((acc, r) => acc + (r.commissionEarnedUSD || 0), 0);
    const totalDirectPayoutUSD = payload.investors.reduce(
      (acc, inv) => acc + (inv.sellPlan.directEarningsUSD || 0),
      0
    );
    const totalWithdrawnUSD = payload.transactions
      .filter((t) => t.type === 'withdraw')
      .reduce((acc, t) => acc + (t.amountUSD || 0), 0);
    const estimatedPendingDirectUSD = Math.max(0, totalDirectPayoutUSD - totalWithdrawnUSD);
    const pendingPayoutLiabilitiesUSD = Number((unclaimedMLMUSD + estimatedPendingDirectUSD).toFixed(2));

    return {
      totalWallets,
      totalHeldUBTC,
      totalLockedPlans,
      totalQueuedUBTC,
      totalTxVolumeUSD,
      totalReferralUSD,
      unclaimedMLMUSD,
      totalDirectPayoutUSD,
      pendingPayoutLiabilitiesUSD,
    };
  }, [payload]);

  const filteredInvestors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return payload.investors.filter((inv) => {
      if (lockFilter === 'locked' && !inv.sellPlan.planLocked) return false;
      if (lockFilter === 'unlocked' && inv.sellPlan.planLocked) return false;
      if (!q) return true;
      return (
        inv.walletAddress.toLowerCase().includes(q) ||
        inv.displayName.toLowerCase().includes(q) ||
        inv.email.toLowerCase().includes(q) ||
        inv.referredByWallet.toLowerCase().includes(q)
      );
    });
  }, [payload.investors, searchQuery, lockFilter]);

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return payload.transactions.filter((tx) => {
      if (txTypeFilter !== 'all' && tx.type !== txTypeFilter) return false;
      if (!q) return true;
      return (
        tx.walletAddress.toLowerCase().includes(q) ||
        tx.txHash.toLowerCase().includes(q) ||
        tx.phaseName.toLowerCase().includes(q)
      );
    });
  }, [payload.transactions, searchQuery, txTypeFilter]);

  const filteredReferrals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return payload.referrals.filter((r) => {
      if (!q) return true;
      return (
        r.buyerWallet.toLowerCase().includes(q) ||
        r.referrerWallet.toLowerCase().includes(q)
      );
    });
  }, [payload.referrals, searchQuery]);

  const handleSaveConfig = async () => {
    if (!firebaseUser || !isAdmin) return;
    setSavingConfig(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const normalizedConfig: PresaleGlobalConfig = {
        ...draftConfig,
        adminWallet: draftConfig.depositWallet || draftConfig.adminWallet,
      };
      await savePresaleConfigToDatabase(firebaseUser, normalizedConfig);
      onUpdateGlobalConfig(normalizedConfig);
      setDraftConfig(normalizedConfig);
      setStatusMsg('Global Presale phase & dual-wallet config saved successfully.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save config.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleExportGenesisJSON = () => {
    const dateTag = new Date().toISOString().slice(0, 10);
    const snapshot = {
      exportedAt: new Date().toISOString(),
      sourceNetwork: draftConfig.networkName,
      sourceChainId: draftConfig.chainId,
      contracts: {
        ubtc: draftConfig.ubtcContract,
        presaleRouter: draftConfig.presaleContract,
        usdt: draftConfig.usdtContract,
        depositWallet: draftConfig.depositWallet || draftConfig.adminWallet,
        withdrawalWallet: draftConfig.withdrawalWallet,
        voucherSigner: draftConfig.voucherSigner,
      },
      activePhase: draftConfig.curPhase,
      totals: summary,
      walletBalancesAndQueues: payload.investors.map((inv) => ({
        walletAddress: inv.walletAddress,
        uid: inv.uid,
        authType: inv.authType,
        displayName: inv.displayName,
        referredByWallet: inv.referredByWallet,
        directSellerWallet: inv.directSellerWallet,
        tokensHeldUBTC: inv.sellPlan.tokensHeld,
        buyPriceUSD: inv.sellPlan.buyPrice,
        boughtPhase: inv.sellPlan.boughtPhase,
        sellQueue: {
          livePhase1: inv.sellPlan.sellLive,
          phase2: inv.sellPlan.sellPhase2,
          phase3: inv.sellPlan.sellPhase3,
          phase4: inv.sellPlan.sellPhase4 || 0,
          listing: inv.sellPlan.sellListing,
          listingPriceUSD: inv.sellPlan.listingPrice,
        },
        directSold: {
          livePhase1: inv.sellPlan.directSoldLive || 0,
          phase2: inv.sellPlan.directSoldPhase2 || 0,
          phase3: inv.sellPlan.directSoldPhase3 || 0,
          phase4: inv.sellPlan.directSoldPhase4 || 0,
        },
        directEarningsUSD: inv.sellPlan.directEarningsUSD || 0,
        planLocked: Boolean(inv.sellPlan.planLocked),
        planLockedAt: inv.sellPlan.planLockedAt || null,
      })),
      transactions: payload.transactions,
      directSales: payload.directSales,
      referrals: payload.referrals,
    };
    triggerDownload(
      `ubtc-genesis-snapshot-${dateTag}.json`,
      JSON.stringify(snapshot, null, 2),
      'application/json'
    );
    setStatusMsg(`Exported ${payload.investors.length} wallets into ubtc-genesis-snapshot-${dateTag}.json`);
  };

  const handleExportInvestorsCSV = () => {
    const dateTag = new Date().toISOString().slice(0, 10);
    const headers = [
      'WalletAddress',
      'AuthType',
      'DisplayName',
      'Email',
      'TokensHeldUBTC',
      'AvgBuyPriceUSD',
      'LiveQueue10Pct',
      'Phase2Queue',
      'Phase3Queue',
      'Phase4Queue',
      'ListingQueue',
      'PlanLocked',
      'PlanLockedAt',
      'DirectEarningsUSD',
      'ReferredByWallet',
    ];
    const rows = payload.investors.map((inv) => [
      inv.walletAddress,
      inv.authType,
      `"${inv.displayName.replace(/"/g, '""')}"`,
      inv.email,
      inv.sellPlan.tokensHeld,
      inv.sellPlan.buyPrice,
      inv.sellPlan.sellLive,
      inv.sellPlan.sellPhase2,
      inv.sellPlan.sellPhase3,
      inv.sellPlan.sellPhase4 || 0,
      inv.sellPlan.sellListing,
      inv.sellPlan.planLocked ? 'YES' : 'NO',
      inv.sellPlan.planLockedAt || '',
      inv.sellPlan.directEarningsUSD || 0,
      inv.referredByWallet,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    triggerDownload(`ubtc-investors-${dateTag}.csv`, csv, 'text/csv;charset=utf-8;');
    setStatusMsg(`Exported ${payload.investors.length} rows into ubtc-investors-${dateTag}.csv`);
  };

  if (!isAdmin) {
    return (
      <div className="space-y-4">
        <div className="rounded-2xl bg-[#0b1f31] border border-[#1d3a4c] p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-lg font-bold text-white font-display">Master Presale Admin Console</h2>
              <p className="text-xs text-[#8fb0b8] mt-1">
                Verified Admin access required · Authorized account: <span className="font-mono text-[#3ddbd0]">{ADMIN_EMAIL}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={onBackHome}
              className="px-3 py-1.5 rounded-lg bg-[#173246] hover:bg-[#1d3a4c] text-xs font-medium text-[#e6f4f5] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Back to Home
            </button>
          </div>

          <div className="rounded-xl bg-[#081826] border border-[#1d3a4c] p-4 space-y-3">
            <p className="text-xs text-[#c7dee0] leading-relaxed">
              Normal DApp users connect silently using their Trust Wallet without Gmail. To inspect all wallet balances,
              locked sell queues, transaction history, and export your Blockchain Migration Snapshot, sign in with your verified Admin Google account.
            </p>
            <div className="text-xs text-[#8fb0b8]">
              Current session:{' '}
              <span className="text-white font-medium">
                {firebaseUser
                  ? firebaseUser.isAnonymous
                    ? 'Anonymous Wallet Session (Non-Admin)'
                    : `${firebaseUser.email || firebaseUser.uid} (Not Authorized)`
                  : 'Not signed in'}
              </span>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={onSignInAdmin}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#0b7f86] to-[#3ddbd0] text-[#04202a] font-bold text-xs whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign in with Admin Google
              </button>
              {firebaseUser && !firebaseUser.isAnonymous && (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="px-4 py-2 rounded-xl bg-[#173246] hover:bg-[#1d3a4c] text-[#e6f4f5] font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Switch Account
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-4">
      {/* Top Action Bar */}
      <div className="rounded-2xl bg-[#0b1f31] border border-[#1d3a4c] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs text-[#8fb0b8]">
            Presale Admin <span aria-hidden="true">·</span> {firebaseUser?.email}
          </div>
          <h2 className="text-lg font-bold text-white font-display mt-0.5">
            Master Ledger &amp; Blockchain Migration Console
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="px-3 py-2 rounded-lg bg-[#173246] hover:bg-[#1d3a4c] text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            {loading ? 'Refreshing…' : 'Refresh Data'}
          </button>
          <button
            type="button"
            onClick={handleExportInvestorsCSV}
            disabled={payload.investors.length === 0}
            className="px-3 py-2 rounded-lg bg-[#173246] hover:bg-[#1d3a4c] text-xs font-semibold text-[#3ddbd0] border border-[#1d3a4c] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            Export CSV
          </button>
          <button
            type="button"
            onClick={handleExportGenesisJSON}
            disabled={payload.investors.length === 0}
            className="px-3.5 py-2 rounded-lg bg-gradient-to-r from-[#0b7f86] to-[#3ddbd0] text-[#04202a] text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            Export Genesis JSON
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="px-3 py-2 rounded-lg bg-[#173246] hover:bg-rose-500/20 text-xs font-semibold text-[#e6f4f5] hover:text-rose-200 border border-[#1d3a4c] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Sign Out
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-xl bg-[#34e0a1]/10 border border-[#34e0a1]/30 px-4 py-2.5 text-xs text-[#34e0a1]">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-2.5 text-xs text-rose-300">
          {errorMsg}
        </div>
      )}

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl bg-[#0b1f31] border border-[#1d3a4c] p-3.5">
          <div className="text-[11px] text-[#8fb0b8]">Registered Wallets</div>
          <div className="text-xl font-bold text-white font-mono tabular-nums mt-1">
            {summary.totalWallets.toLocaleString('en-US')}
          </div>
          <div className="text-[11px] text-[#8fb0b8] mt-1 tabular-nums">
            {summary.totalLockedPlans} plans locked
          </div>
        </div>

        <div className="rounded-xl bg-[#0b1f31] border border-[#1d3a4c] p-3.5">
          <div className="text-[11px] text-[#8fb0b8]">Total Held uBTC</div>
          <div className="text-xl font-bold text-[#3ddbd0] font-mono tabular-nums mt-1">
            {summary.totalHeldUBTC.toLocaleString('en-US')}
          </div>
          <div className="text-[11px] text-[#8fb0b8] mt-1 tabular-nums">
            {summary.totalQueuedUBTC.toLocaleString('en-US')} uBTC queued
          </div>
        </div>

        <div className="rounded-xl bg-[#0b1f31] border border-[#1d3a4c] p-3.5">
          <div className="text-[11px] text-[#8fb0b8]">Recorded Buy Volume</div>
          <div className="text-xl font-bold text-[#34e0a1] font-mono tabular-nums mt-1">
            ${summary.totalTxVolumeUSD.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="text-[11px] text-[#8fb0b8] mt-1 tabular-nums">
            {payload.transactions.length} ledger entries
          </div>
        </div>

        <div className="rounded-xl bg-[#0b1f31] border border-[#1d3a4c] p-3.5">
          <div className="text-[11px] text-[#8fb0b8]">Direct &amp; 8% Payouts</div>
          <div className="text-xl font-bold text-white font-mono tabular-nums mt-1">
            ${(summary.totalDirectPayoutUSD + summary.totalReferralUSD).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="text-[11px] text-[#8fb0b8] mt-1 tabular-nums">
            ${summary.pendingPayoutLiabilitiesUSD.toFixed(2)} pending claims
          </div>
        </div>
      </div>

      {/* Live BNB Smart Chain (BEP-20) Withdrawal Reserve & Allowance Monitor */}
      {(() => {
        const alertThreshold = Math.max(0, Number(draftConfig.minWithdrawalAlertUSD ?? 1000));
        const hasWithdrawalAddr = isValidEvmAddress(draftConfig.withdrawalWallet);
        const hasDepositAddr = isValidEvmAddress(draftConfig.depositWallet || draftConfig.adminWallet);
        const hasRouterAddr = isValidEvmAddress(draftConfig.presaleContract);
        const wUsdt = bscTelemetry?.withdrawalUSDT ?? null;
        const wAllow = bscTelemetry?.withdrawalUSDTAllowance ?? null;
        const wBnb = bscTelemetry?.withdrawalBNB ?? null;
        const requiredTarget = Math.max(alertThreshold, summary.pendingPayoutLiabilitiesUSD);
        const usdtShortfall = wUsdt !== null ? Math.max(0, Number((requiredTarget - wUsdt).toFixed(2))) : 0;
        const isLowUSDT = hasWithdrawalAddr && wUsdt !== null && wUsdt < requiredTarget;
        const isLowAllowance =
          hasWithdrawalAddr &&
          hasRouterAddr &&
          wAllow !== null &&
          !bscTelemetry?.isUSDTAllowanceUnlimited &&
          wAllow < Math.max(10, Math.min(alertThreshold || 10, requiredTarget || 10));
        const isLowGas = hasWithdrawalAddr && wBnb !== null && wBnb < 0.005;
        const explorerBase = bscTelemetry?.explorerBaseUrl || (draftConfig.chainId === 97 ? 'https://testnet.bscscan.com' : 'https://bscscan.com');

        return (
          <div
            className={`rounded-2xl border p-4 sm:p-5 space-y-3 ${
              isLowUSDT || isLowAllowance
                ? 'bg-rose-950/25 border-rose-500/60'
                : isLowGas || bscTelemetry?.isUSDTAllowanceUnlimited
                ? 'bg-amber-950/20 border-[#ffb347]/50'
                : 'bg-[#0b1f31] border-[#1d3a4c]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-white font-display">
                    BNB Smart Chain (BEP-20) Reserve Monitor
                  </h3>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#081826] border border-[#1d3a4c] text-[#ffd700]">
                    BSC Chain {draftConfig.chainId === 97 ? '97 (Testnet)' : '56 (Mainnet)'} · 18 Decimals
                  </span>
                </div>
                <p className="text-xs text-[#8fb0b8] mt-0.5">
                  Live on-chain USDT balance, Router <span className="font-mono">safeTransferFrom</span> allowance, aur BNB gas check
                  {bscTelemetry?.fetchedAt ? ` · Last check: ${bscTelemetry.fetchedAt}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {hasWithdrawalAddr && (
                  <a
                    href={`${explorerBase}/address/${draftConfig.withdrawalWallet}`}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-1.5 rounded-lg bg-[#081826] border border-[#1d3a4c] text-xs text-[#3ddbd0] hover:text-white"
                  >
                    BscScan ↗
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => void refreshBscMonitor(draftConfig)}
                  disabled={bscLoading}
                  className="px-3 py-1.5 rounded-lg bg-[#173246] hover:bg-[#1f425b] border border-[#1d3a4c] text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                >
                  {bscLoading ? 'Scanning BSC…' : 'Refresh BSC Live'}
                </button>
              </div>
            </div>

            {!hasWithdrawalAddr ? (
              <div className="rounded-xl bg-[#081826] border border-[#1d3a4c] px-3.5 py-2.5 text-xs text-[#8fb0b8]">
                Live BEP-20 alert chalu karne ke liye niche <b className="text-[#34e0a1]">Withdrawal Wallet (0x...)</b> aur{' '}
                <b className="text-white">Presale Router</b> address daal kar <b className="text-white">Save Global Config</b> karein.
              </div>
            ) : bscTelemetry?.error ? (
              <div className="rounded-xl bg-amber-500/10 border border-[#ffb347]/40 px-3.5 py-2.5 text-xs text-[#ffb347]">
                ⚠️ BSC RPC query temporary issue: {bscTelemetry.error} (Dobara Refresh BSC Live dabayein).
              </div>
            ) : isLowUSDT || isLowAllowance ? (
              <div className="rounded-xl bg-rose-500/15 border border-rose-500/50 px-3.5 py-2.5 text-xs text-rose-200 space-y-1">
                <b className="text-rose-300 block">
                  🚨 LOW WITHDRAWAL RESERVE ALERT (Users ka Withdrawal Fail Ho Sakta Hai!)
                </b>
                <p>
                  {isLowUSDT && (
                    <span>
                      Withdrawal Wallet me abhi sirf <b>${wUsdt?.toLocaleString('en-US', { minimumFractionDigits: 2 })} BEP-20 USDT</b> hai, jabki minimum target <b>${requiredTarget.toLocaleString('en-US', { minimumFractionDigits: 2 })}</b> hai — kam se kam{' '}
                      <b className="text-white">${usdtShortfall.toLocaleString('en-US', { minimumFractionDigits: 2 })} USDT</b> Deposit Wallet se transfer karein.{' '}
                    </span>
                  )}
                  {isLowAllowance && (
                    <span>
                      Router USDT Allowance kam/zero hai (<b>${wAllow?.toLocaleString('en-US', { minimumFractionDigits: 2 })}</b>) — Withdrawal Wallet se <code className="text-white font-mono">USDT.approve(Router, budget)</code> chalayein.
                    </span>
                  )}
                </p>
              </div>
            ) : isLowGas || bscTelemetry?.isUSDTAllowanceUnlimited ? (
              <div className="rounded-xl bg-[#ffb347]/10 border border-[#ffb347]/40 px-3.5 py-2.5 text-xs text-[#ffd79a]">
                {isLowGas && (
                  <span>
                    ⚠️ Withdrawal Wallet me BNB gas kam hai (<b>{wBnb} BNB</b>) — kam se kam <b>0.01 BNB</b> rakhein.{' '}
                  </span>
                )}
                {bscTelemetry?.isUSDTAllowanceUnlimited && (
                  <span>
                    🛡️ Security Tip: Router par <b>Unlimited USDT Allowance</b> hai — extra safety ke liye ise capped budget (e.g. $25,000) par set karein.
                  </span>
                )}
              </div>
            ) : (
              <div className="rounded-xl bg-[#34e0a1]/10 border border-[#34e0a1]/35 px-3.5 py-2 text-xs text-[#34e0a1]">
                ✅ BEP-20 Withdrawal Reserve Healthy: Withdrawal Wallet balance aur Router allowance aapke ${requiredTarget.toLocaleString('en-US')} reserve target ko cover karte hain.
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="rounded-xl bg-[#081826] border border-[#1d3a4c] p-3">
                <div className="text-[11px] text-[#8fb0b8]">Withdrawal Wallet (BEP-20)</div>
                <div className={`text-lg font-bold font-mono tabular-nums mt-0.5 ${isLowUSDT ? 'text-rose-400' : 'text-[#34e0a1]'}`}>
                  {wUsdt !== null ? `$${wUsdt.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT` : '—'}
                </div>
                <div className="text-[11px] text-[#8fb0b8] mt-1 font-mono tabular-nums">
                  Gas: {wBnb !== null ? `${wBnb} BNB` : '—'} · Alert &lt; ${alertThreshold.toLocaleString('en-US')}
                </div>
              </div>

              <div className="rounded-xl bg-[#081826] border border-[#1d3a4c] p-3">
                <div className="text-[11px] text-[#8fb0b8]">Router USDT Allowance</div>
                <div className={`text-lg font-bold font-mono tabular-nums mt-0.5 ${isLowAllowance ? 'text-rose-400' : 'text-white'}`}>
                  {!hasRouterAddr
                    ? 'Set Router Addr'
                    : bscTelemetry?.isUSDTAllowanceUnlimited
                    ? 'Unlimited'
                    : wAllow !== null
                    ? `$${wAllow.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                    : '—'}
                </div>
                <div className="text-[11px] text-[#8fb0b8] mt-1 tabular-nums">
                  Pending Claims: ${summary.pendingPayoutLiabilitiesUSD.toFixed(2)} (${summary.unclaimedMLMUSD.toFixed(2)} MLM)
                </div>
              </div>

              <div className="rounded-xl bg-[#081826] border border-[#1d3a4c] p-3">
                <div className="text-[11px] text-[#8fb0b8]">Deposit Wallet (Cold Treasury)</div>
                <div className="text-lg font-bold text-[#3ddbd0] font-mono tabular-nums mt-0.5">
                  {hasDepositAddr && bscTelemetry?.depositUSDT !== null
                    ? `$${bscTelemetry?.depositUSDT.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT`
                    : '—'}
                </div>
                <div className="text-[11px] text-[#8fb0b8] mt-1 font-mono tabular-nums">
                  uBTC: {bscTelemetry?.depositUBTC !== null && bscTelemetry?.depositUBTC !== undefined ? bscTelemetry.depositUBTC.toLocaleString('en-US') : '—'} · BNB: {bscTelemetry?.depositBNB !== null && bscTelemetry?.depositBNB !== undefined ? bscTelemetry.depositBNB : '—'}
                </div>
              </div>
            </div>

            {/* 1-Click Withdrawal Allowance & Backend Voucher Signer Readiness */}
            <div className="rounded-xl bg-[#081826] border border-[#1d3a4c] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-white">
                    Router USDT Budget Approval &amp; EIP-712 Server Voucher Status
                  </div>
                  <div className="text-[11px] text-[#8fb0b8] mt-0.5">
                    Server Signer:{' '}
                    {voucherStatus?.configured ? (
                      <span className="text-[#34e0a1] font-mono">
                        ✓ Configured ({shortAddr(voucherStatus.address)})
                      </span>
                    ) : (
                      <span className="text-rose-300 font-mono">
                        ⚠ VOUCHER_SIGNER_PRIVATE_KEY Missing in Server .env
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="number"
                    min={10}
                    value={allowanceBudgetInput}
                    onChange={(e) => setAllowanceBudgetInput(e.target.value)}
                    aria-label="USDT Allowance Budget USD"
                    className="w-28 rounded-lg bg-[#0b1f31] border border-[#1d3a4c] px-2.5 py-1.5 text-xs text-white font-mono focus:outline-none focus:border-[#34e0a1]"
                  />
                  <button
                    type="button"
                    disabled={onChainBusyKey !== null || !hasRouterAddr}
                    onClick={() => void handleApproveRouterUsdtBudget()}
                    className="px-3.5 py-1.5 rounded-lg bg-[#34e0a1] hover:brightness-110 text-[#04202a] text-xs font-bold cursor-pointer disabled:opacity-40 whitespace-nowrap"
                  >
                    {onChainBusyKey === 'approve-usdt' ? 'Signing…' : 'Approve Router USDT Budget'}
                  </button>
                </div>
              </div>

              {/* On-Chain Router Owner Controls */}
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#1d3a4c]/60 text-[11px]">
                <button
                  type="button"
                  disabled={onChainBusyKey !== null || !hasRouterAddr || !hasDepositAddr}
                  onClick={() =>
                    void handleRunRouterOwnerAction(
                      'r-dep',
                      'setDepositWallet',
                      [(draftConfig.depositWallet || draftConfig.adminWallet).trim()],
                      'Router Deposit Wallet Updated'
                    )
                  }
                  className="px-2.5 py-1.5 rounded-lg bg-[#173246] hover:bg-[#1d3a4c] text-[#3ddbd0] font-semibold cursor-pointer disabled:opacity-40"
                >
                  {onChainBusyKey === 'r-dep' ? 'Signing…' : 'Set Router Deposit Wallet'}
                </button>
                <button
                  type="button"
                  disabled={onChainBusyKey !== null || !hasRouterAddr || !hasWithdrawalAddr}
                  onClick={() =>
                    void handleRunRouterOwnerAction(
                      'r-with',
                      'setWithdrawalWallet',
                      [draftConfig.withdrawalWallet.trim()],
                      'Router Withdrawal Wallet Updated'
                    )
                  }
                  className="px-2.5 py-1.5 rounded-lg bg-[#173246] hover:bg-[#1d3a4c] text-[#34e0a1] font-semibold cursor-pointer disabled:opacity-40"
                >
                  {onChainBusyKey === 'r-with' ? 'Signing…' : 'Set Router Withdrawal Wallet'}
                </button>
                <button
                  type="button"
                  disabled={onChainBusyKey !== null || !hasRouterAddr || !isValidEvmAddress(draftConfig.voucherSigner)}
                  onClick={() =>
                    void handleRunRouterOwnerAction(
                      'r-signer',
                      'setVoucherSigner',
                      [draftConfig.voucherSigner.trim()],
                      'Router Voucher Signer Updated'
                    )
                  }
                  className="px-2.5 py-1.5 rounded-lg bg-[#173246] hover:bg-[#1d3a4c] text-[#ffb347] font-semibold cursor-pointer disabled:opacity-40"
                >
                  {onChainBusyKey === 'r-signer' ? 'Signing…' : 'Set Router Voucher Signer'}
                </button>

                {!confirmAdvancePhase ? (
                  <button
                    type="button"
                    disabled={onChainBusyKey !== null || !hasRouterAddr}
                    onClick={() => setConfirmAdvancePhase(true)}
                    className="px-2.5 py-1.5 rounded-lg bg-[#0b7f86] hover:brightness-110 text-white font-semibold cursor-pointer disabled:opacity-40"
                  >
                    Advance Router Phase →
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={onChainBusyKey !== null}
                      onClick={() =>
                        void handleRunRouterOwnerAction('r-adv', 'advancePhase', [], 'Router Phase Advanced')
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-amber-500 text-[#04202a] font-bold cursor-pointer"
                    >
                      {onChainBusyKey === 'r-adv' ? 'Advancing…' : 'Confirm Advance Phase'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmAdvancePhase(false)}
                      className="px-2 py-1.5 rounded-lg bg-[#173246] text-[#8fb0b8] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </span>
                )}

                {!confirmUnlockBonus ? (
                  <button
                    type="button"
                    disabled={onChainBusyKey !== null || !hasRouterAddr}
                    onClick={() => setConfirmUnlockBonus(true)}
                    className="px-2.5 py-1.5 rounded-lg bg-[#ffd700]/20 hover:bg-[#ffd700]/30 border border-[#ffd700]/40 text-[#ffd700] font-semibold cursor-pointer disabled:opacity-40"
                  >
                    Unlock Listing Bonus
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={onChainBusyKey !== null}
                      onClick={() =>
                        void handleRunRouterOwnerAction(
                          'r-unlock',
                          'unlockListingBonus',
                          [],
                          'Listing Bonus & Escrow Reclaim Unlocked'
                        )
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white font-bold cursor-pointer"
                    >
                      {onChainBusyKey === 'r-unlock' ? 'Unlocking…' : 'Confirm Unlock Listing'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmUnlockBonus(false)}
                      className="px-2 py-1.5 rounded-lg bg-[#173246] text-[#8fb0b8] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </span>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Global Presale Config Control */}
      <div className="rounded-2xl bg-[#0b1f31] border border-[#1d3a4c] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-white font-display">Live Phase &amp; Contract Registry</h3>
            <p className="text-xs text-[#8fb0b8]">
              Updates global presale configuration so all Trust Wallet users read the active phase and deployed contract addresses.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleSaveConfig()}
            disabled={savingConfig}
            className="px-3.5 py-2 rounded-lg bg-[#0b7f86] hover:bg-[#0d949c] text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            {savingConfig ? 'Saving…' : 'Save Global Config'}
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5 bg-[#081826] p-1 rounded-xl border border-[#1d3a4c]">
          {[
            { id: 0, label: 'Phase 1 · $0.50' },
            { id: 1, label: 'Phase 2 · $2.50' },
            { id: 2, label: 'Phase 3 · $12.50' },
            { id: 3, label: 'Phase 4 · $62.50' },
            { id: 4, label: 'Listing · $312.50' },
          ].map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setDraftConfig((prev) => ({ ...prev, curPhase: p.id }))}
              className={`flex-1 min-w-[110px] py-2 px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                draftConfig.curPhase === p.id
                  ? 'bg-[#0b7f86] text-white'
                  : 'text-[#8fb0b8] hover:text-white'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          <label className="block space-y-1">
            <span className="text-[#8fb0b8]">Network Name</span>
            <input
              type="text"
              value={draftConfig.networkName}
              onChange={(e) => setDraftConfig((p) => ({ ...p, networkName: e.target.value }))}
              className="w-full rounded-lg bg-[#081826] border border-[#1d3a4c] px-3 py-2 text-white font-mono text-xs focus:outline-none focus:border-[#3ddbd0]"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[#8fb0b8]">Chain ID</span>
            <input
              type="number"
              value={draftConfig.chainId}
              onChange={(e) => setDraftConfig((p) => ({ ...p, chainId: Number(e.target.value) || 56 }))}
              className="w-full rounded-lg bg-[#081826] border border-[#1d3a4c] px-3 py-2 text-white font-mono text-xs focus:outline-none focus:border-[#3ddbd0]"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[#3ddbd0] font-semibold">Deposit Wallet (Cold Treasury)</span>
            <input
              type="text"
              placeholder="0x... (Incoming USDT + 5% Fee + uBTC)"
              value={draftConfig.depositWallet || draftConfig.adminWallet}
              onChange={(e) =>
                setDraftConfig((p) => ({
                  ...p,
                  depositWallet: e.target.value,
                  adminWallet: e.target.value,
                }))
              }
              className="w-full rounded-lg bg-[#081826] border border-[#1d3a4c] px-3 py-2 text-white font-mono text-xs focus:outline-none focus:border-[#3ddbd0]"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[#34e0a1] font-semibold">Withdrawal Wallet (Payout Source)</span>
            <input
              type="text"
              placeholder="0x... (safeTransferFrom USDT Payouts)"
              value={draftConfig.withdrawalWallet}
              onChange={(e) => setDraftConfig((p) => ({ ...p, withdrawalWallet: e.target.value }))}
              className="w-full rounded-lg bg-[#081826] border border-[#1d3a4c] px-3 py-2 text-white font-mono text-xs focus:outline-none focus:border-[#34e0a1]"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[#ffb347] font-semibold">Voucher Signer (0-Balance EIP-712)</span>
            <input
              type="text"
              placeholder="0x... (Off-chain Voucher Key Only)"
              value={draftConfig.voucherSigner}
              onChange={(e) => setDraftConfig((p) => ({ ...p, voucherSigner: e.target.value }))}
              className="w-full rounded-lg bg-[#081826] border border-[#1d3a4c] px-3 py-2 text-white font-mono text-xs focus:outline-none focus:border-[#ffb347]"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[#8fb0b8]">uBTC Token Contract</span>
            <input
              type="text"
              placeholder="0x..."
              value={draftConfig.ubtcContract}
              onChange={(e) => setDraftConfig((p) => ({ ...p, ubtcContract: e.target.value }))}
              className="w-full rounded-lg bg-[#081826] border border-[#1d3a4c] px-3 py-2 text-white font-mono text-xs focus:outline-none focus:border-[#3ddbd0]"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[#8fb0b8]">Presale Router Contract</span>
            <input
              type="text"
              placeholder="0x..."
              value={draftConfig.presaleContract}
              onChange={(e) => setDraftConfig((p) => ({ ...p, presaleContract: e.target.value }))}
              className="w-full rounded-lg bg-[#081826] border border-[#1d3a4c] px-3 py-2 text-white font-mono text-xs focus:outline-none focus:border-[#3ddbd0]"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[#8fb0b8]">USDT Contract (BEP-20)</span>
            <input
              type="text"
              value={draftConfig.usdtContract}
              onChange={(e) => setDraftConfig((p) => ({ ...p, usdtContract: e.target.value }))}
              className="w-full rounded-lg bg-[#081826] border border-[#1d3a4c] px-3 py-2 text-white font-mono text-xs focus:outline-none focus:border-[#3ddbd0]"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-rose-300 font-semibold">Low Reserve Alert Limit ($ USDT)</span>
            <input
              type="number"
              min={0}
              value={draftConfig.minWithdrawalAlertUSD ?? 1000}
              onChange={(e) =>
                setDraftConfig((p) => ({
                  ...p,
                  minWithdrawalAlertUSD: Math.max(0, Number(e.target.value) || 0),
                }))
              }
              className="w-full rounded-lg bg-[#081826] border border-[#1d3a4c] px-3 py-2 text-white font-mono text-xs focus:outline-none focus:border-rose-400"
            />
          </label>
        </div>

        <div className="rounded-xl bg-[#081826] border border-[#1d3a4c] px-3.5 py-2.5 text-[11px] text-[#8fb0b8] leading-relaxed">
          <b className="text-white">Dual-Wallet Security Flow:</b>{' '}
          <span className="text-[#3ddbd0]">Deposit Wallet</span> sirf cold storage me <code className="text-white font-mono">uBTC.approve(Router, 9_500_000e18)</code> deta hai aur Company USDT + 5% Fee receive karta hai.{' '}
          <span className="text-[#34e0a1]">Withdrawal Wallet</span> capped <code className="text-white font-mono">USDT.approve(Router, budget)</code> se <code className="text-white font-mono">safeTransferFrom</code> payouts bhejta hai; server par sirf 0-balance <span className="text-[#ffb347]">Voucher Signer</span> rehta hai.
        </div>
      </div>

      {/* Pre-Launch Private Traders (Max 4) & MetaMask/BSC Token Governance */}
      <div className="rounded-2xl bg-[#0b1f31] border border-[#1d3a4c] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-bold text-white font-display">
                Token Governance &amp; Pre-Launch Private Traders (Max 4)
              </h3>
              <span
                className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                  ubtcAdminStatus?.publicTrading
                    ? 'bg-[#34e0a1]/15 border-[#34e0a1]/40 text-[#34e0a1]'
                    : 'bg-[#ffb347]/15 border-[#ffb347]/40 text-[#ffb347]'
                }`}
              >
                {ubtcAdminStatus?.deployed
                  ? ubtcAdminStatus.publicTrading
                    ? 'PUBLIC TRADING OPEN (1% Presale Limit Active)'
                    : `PRE-LAUNCH LOCKED · ${ubtcAdminStatus.privateTraderCount}/4 Private Traders`
                  : 'Deploy uBTC.sol & Save Contract Addr'}
              </span>
            </div>
            <p className="text-xs text-[#8fb0b8] mt-0.5">
              MetaMask Owner se Deposit Wallet set karein, aur max 4 selected user wallets ko Presale ke dauran live PancakeSwap trade permission dein.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void refreshBscMonitor(draftConfig)}
            disabled={bscLoading}
            className="px-3 py-1.5 rounded-lg bg-[#173246] hover:bg-[#1f425b] border border-[#1d3a4c] text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
          >
            {bscLoading ? 'Checking Chain…' : 'Sync On-Chain State'}
          </button>
        </div>

        {/* Step 1: MetaMask -> Deposit Wallet + Router + DEX Pair quick on-chain buttons */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl bg-[#081826] border border-[#1d3a4c] p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <b className="text-[#3ddbd0]">1. MetaMask → Deposit Wallet &amp; Router Setup</b>
              {ubtcAdminStatus?.deployed && (
                <span className={`font-mono text-[11px] ${ubtcAdminStatus.depositExempt ? 'text-[#34e0a1]' : 'text-[#ffb347]'}`}>
                  {ubtcAdminStatus.depositExempt ? 'Deposit Exempt ✓' : 'Not Exempt'}
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#8fb0b8] leading-relaxed">
              Agar Admin ne MetaMask se token deploy kiya hai, to pehle Deposit Wallet ko{' '}
              <code className="text-white font-mono">Set Treasury &amp; Exempt</code> karein, fir 21M uBTC transfer karein aur Presale Router link karein.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={onChainBusyKey !== null || !isValidEvmAddress(draftConfig.depositWallet || draftConfig.adminWallet)}
                onClick={() =>
                  void handleRunUbtcOwnerAction(
                    'set-treasury',
                    'setTreasury',
                    [(draftConfig.depositWallet || draftConfig.adminWallet).trim()],
                    'Deposit Wallet marked Treasury & Exempt'
                  )
                }
                className="px-3 py-1.5 rounded-lg bg-[#173246] hover:bg-[#1d3a4c] border border-[#3ddbd0]/40 text-[#3ddbd0] text-[11px] font-semibold cursor-pointer disabled:opacity-40"
              >
                {onChainBusyKey === 'set-treasury' ? 'Signing…' : 'Set Treasury / Deposit Wallet'}
              </button>
              <button
                type="button"
                disabled={onChainBusyKey !== null || !isValidEvmAddress(draftConfig.presaleContract)}
                onClick={() =>
                  void handleRunUbtcOwnerAction(
                    'set-router',
                    'setPresaleRouter',
                    [draftConfig.presaleContract.trim()],
                    'PresaleRouter Whitelisted'
                  )
                }
                className="px-3 py-1.5 rounded-lg bg-[#0b7f86] hover:brightness-110 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-40"
              >
                {onChainBusyKey === 'set-router' ? 'Signing…' : 'Link Presale Router'}
              </button>
            </div>
          </div>

          <div className="rounded-xl bg-[#081826] border border-[#1d3a4c] p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <b className="text-[#34e0a1]">2. PancakeSwap Pair &amp; Public Launch</b>
              {ubtcAdminStatus?.deployed && isValidEvmAddress(ubtcAdminStatus.dexPair) && (
                <span className="font-mono text-[11px] text-[#3ddbd0]">
                  Pair: {shortAddr(ubtcAdminStatus.dexPair)}
                </span>
              )}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="PancakeSwap LP Pair Address (0x...)"
                value={draftConfig.dexPairContract || ''}
                onChange={(e) => setDraftConfig((p) => ({ ...p, dexPairContract: e.target.value }))}
                className="flex-1 min-w-0 rounded-lg bg-[#0b1f31] border border-[#1d3a4c] px-2.5 py-1.5 text-white font-mono text-[11px] focus:outline-none focus:border-[#34e0a1]"
              />
              <button
                type="button"
                disabled={onChainBusyKey !== null || !isValidEvmAddress(draftConfig.dexPairContract || '')}
                onClick={() =>
                  void handleRunUbtcOwnerAction(
                    'set-pair',
                    'setDexPair',
                    [(draftConfig.dexPairContract || '').trim()],
                    'PancakeSwap DEX Pair Set'
                  )
                }
                className="px-3 py-1.5 rounded-lg bg-[#173246] hover:bg-[#1d3a4c] border border-[#34e0a1]/40 text-[#34e0a1] text-[11px] font-semibold cursor-pointer disabled:opacity-40 shrink-0"
              >
                {onChainBusyKey === 'set-pair' ? 'Signing…' : 'Set DEX Pair'}
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              {!confirmOpenPublic ? (
                <button
                  type="button"
                  disabled={onChainBusyKey !== null || Boolean(ubtcAdminStatus?.publicTrading)}
                  onClick={() => setConfirmOpenPublic(true)}
                  className="px-3 py-1.5 rounded-lg bg-[#ffb347]/20 hover:bg-[#ffb347]/30 border border-[#ffb347]/50 text-[#ffd79a] text-[11px] font-semibold cursor-pointer disabled:opacity-40"
                >
                  {ubtcAdminStatus?.publicTrading ? '✓ Public Trading Already Open' : 'Open Public Trading (Irreversible)'}
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={onChainBusyKey !== null}
                    onClick={() =>
                      void handleRunUbtcOwnerAction(
                        'open-public',
                        'openPublicTrading',
                        [],
                        'Public Trading Opened (1% Presale Sell Limit Active)'
                      )
                    }
                    className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer"
                  >
                    {onChainBusyKey === 'open-public' ? 'Opening…' : 'Confirm Open Public Trading'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmOpenPublic(false)}
                    className="px-2.5 py-1.5 rounded-lg bg-[#173246] text-[#8fb0b8] hover:text-white text-[11px] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Step 2: 4 Private Traders Wallet Manager */}
        <div className="rounded-xl bg-[#081826] border border-[#1d3a4c] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <b className="text-xs text-white block">
                Pre-Launch Private Traders (Max 4 User Wallets for Live PancakeSwap During Presale)
              </b>
              <span className="text-[11px] text-[#8fb0b8]">
                Yahan Admin max 4 user wallets daal kar PostgreSQL me save aur MetaMask Owner se BSC par live authorize/revoke kar sakta hai.
              </span>
            </div>
            <span className="text-xs font-mono font-bold text-[#3ddbd0]">
              {(draftConfig.privateTraders || []).length} / 4 Wallets Saved
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              placeholder="User Wallet Address (0x...)"
              value={newPrivateTraderInput}
              onChange={(e) => setNewPrivateTraderInput(e.target.value)}
              disabled={(draftConfig.privateTraders || []).length >= 4}
              className="flex-1 min-w-[220px] rounded-lg bg-[#0b1f31] border border-[#1d3a4c] px-3 py-2 text-white font-mono text-xs focus:outline-none focus:border-[#3ddbd0] disabled:opacity-50"
            />
            <button
              type="button"
              disabled={savingConfig || (draftConfig.privateTraders || []).length >= 4}
              onClick={() => void handleAddPrivateTraderWallet()}
              className="px-4 py-2 rounded-lg bg-[#0b7f86] hover:brightness-110 text-white text-xs font-semibold cursor-pointer disabled:opacity-40"
            >
              + Add Wallet Slot
            </button>
          </div>

          {(draftConfig.privateTraders || []).length === 0 ? (
            <div className="text-[11px] text-[#8fb0b8] py-2">
              Abhi koi Private Trader wallet add nahi hai (Owner &amp; Deposit Wallet hamesha automatic authorized rehte hain).
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(draftConfig.privateTraders || []).map((wallet, idx) => {
                const isLiveOnChain = ubtcAdminStatus?.traderStatuses?.[wallet.toLowerCase()];
                return (
                  <div
                    key={wallet}
                    className="rounded-xl bg-[#0b1f31] border border-[#1d3a4c] p-3 flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[10px] text-[#8fb0b8] uppercase tracking-wider block">
                          Slot #{idx + 1}
                        </span>
                        <code className="text-xs font-mono text-white truncate block">{wallet}</code>
                      </div>
                      <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded shrink-0 ${
                          isLiveOnChain
                            ? 'bg-[#34e0a1]/15 text-[#34e0a1] border border-[#34e0a1]/40'
                            : 'bg-[#173246] text-[#8fb0b8] border border-[#1d3a4c]'
                        }`}
                      >
                        {isLiveOnChain ? 'On-Chain ✓' : 'Pending Tx'}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={onChainBusyKey !== null || Boolean(ubtcAdminStatus?.publicTrading)}
                        onClick={() =>
                          void handleRunUbtcOwnerAction(
                            `pt-on-${wallet}`,
                            'setPrivateTrader',
                            [wallet, true],
                            `Private Trader #${idx + 1} Authorized`
                          )
                        }
                        className="flex-1 py-1.5 px-2 rounded-lg bg-[#34e0a1]/15 hover:bg-[#34e0a1]/25 border border-[#34e0a1]/40 text-[#34e0a1] text-[11px] font-semibold cursor-pointer disabled:opacity-40"
                      >
                        {onChainBusyKey === `pt-on-${wallet}` ? 'Signing…' : 'Authorize On-Chain'}
                      </button>
                      <button
                        type="button"
                        disabled={onChainBusyKey !== null || Boolean(ubtcAdminStatus?.publicTrading)}
                        onClick={() =>
                          void handleRunUbtcOwnerAction(
                            `pt-off-${wallet}`,
                            'setPrivateTrader',
                            [wallet, false],
                            `Private Trader #${idx + 1} Revoked`
                          )
                        }
                        className="py-1.5 px-2.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 text-[11px] font-semibold cursor-pointer disabled:opacity-40"
                      >
                        Revoke
                      </button>
                      <button
                        type="button"
                        disabled={savingConfig}
                        onClick={() => void handleRemovePrivateTraderWallet(wallet)}
                        className="py-1.5 px-2.5 rounded-lg bg-[#173246] hover:bg-[#1d3a4c] text-[#8fb0b8] hover:text-white text-[11px] cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* On-Chain Company vs User Sales Tracker (from uBTCPresaleRouter) */}
      <div className="rounded-2xl bg-[#0b1f31] border border-[#1d3a4c] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-white font-display">
              On-Chain Sales Tracker: Company vs User Escrow (Live Smart Contract)
            </h3>
            <p className="text-xs text-[#8fb0b8] mt-0.5">
              Seedha <code className="text-white font-mono">uBTCPresaleRouter</code> se read hota hai — kitna uBTC Company ne becha aur kitna User Escrow se bika.
            </p>
          </div>
          <span className="text-[11px] font-mono px-2.5 py-1 rounded bg-[#081826] border border-[#1d3a4c] text-[#3ddbd0]">
            {routerAnalytics?.deployed
              ? `Phase ${routerAnalytics.activePhase + 1} Active`
              : 'Router Pending Deploy'}
          </span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="rounded-xl bg-[#081826] border border-[#1d3a4c] p-3">
            <div className="text-[11px] text-[#8fb0b8]">Company Tokens Sold</div>
            <div className="text-lg font-bold text-[#3ddbd0] font-mono tabular-nums mt-0.5">
              {(routerAnalytics?.companySoldTotalUBTC ?? 0).toLocaleString('en-US')} uBTC
            </div>
            <div className="text-[11px] text-[#8fb0b8] mt-1 font-mono">
              Cap: 8,000,000 uBTC
            </div>
          </div>

          <div className="rounded-xl bg-[#081826] border border-[#1d3a4c] p-3">
            <div className="text-[11px] text-[#8fb0b8]">Company USDT Raised</div>
            <div className="text-lg font-bold text-[#34e0a1] font-mono tabular-nums mt-0.5">
              ${(routerAnalytics?.companyRaisedTotalUSDT ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
            </div>
            <div className="text-[11px] text-[#8fb0b8] mt-1 font-mono">
              L1 Referral: ${(routerAnalytics?.referralPaidTotalUSDT ?? 0).toFixed(2)}
            </div>
          </div>

          <div className="rounded-xl bg-[#081826] border border-[#1d3a4c] p-3">
            <div className="text-[11px] text-[#8fb0b8]">User Escrow Tokens Sold</div>
            <div className="text-lg font-bold text-[#ffb347] font-mono tabular-nums mt-0.5">
              {(routerAnalytics?.userSoldTotalUBTC ?? 0).toLocaleString('en-US')} uBTC
            </div>
            <div className="text-[11px] text-[#8fb0b8] mt-1 font-mono">
              FIFO + Direct 50/50
            </div>
          </div>

          <div className="rounded-xl bg-[#081826] border border-[#1d3a4c] p-3">
            <div className="text-[11px] text-[#8fb0b8]">User Resale USDT Volume</div>
            <div className="text-lg font-bold text-white font-mono tabular-nums mt-0.5">
              ${(routerAnalytics?.userSalesTotalUSDT ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
            </div>
            <div className="text-[11px] text-[#8fb0b8] mt-1 font-mono">
              Salary Pool: ${(routerAnalytics?.poolUSDT ?? 0).toFixed(2)}
            </div>
          </div>
        </div>

        {routerAnalytics?.deployed && routerAnalytics.phases.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1d3a4c] text-[#8fb0b8]">
                  <th className="py-2 pr-3 font-medium">Phase</th>
                  <th className="py-2 px-3 font-medium text-right">Price</th>
                  <th className="py-2 px-3 font-medium text-right">Company Sold / Cap</th>
                  <th className="py-2 px-3 font-medium text-right">Company USDT</th>
                  <th className="py-2 px-3 font-medium text-right">User Sold</th>
                  <th className="py-2 px-3 font-medium text-right">User Queued Left</th>
                  <th className="py-2 pl-3 font-medium text-right">User Sales USDT</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1d3a4c]/50">
                {routerAnalytics.phases.map((row) => (
                  <tr key={row.phase} className="hover:bg-[#081826]/60">
                    <td className="py-2 pr-3 font-semibold text-white">Phase {row.phase + 1}</td>
                    <td className="py-2 px-3 text-right font-mono text-[#8fb0b8]">${row.priceUSD.toFixed(2)}</td>
                    <td className="py-2 px-3 text-right font-mono text-[#3ddbd0]">
                      {row.companySoldUBTC.toLocaleString('en-US')} / {row.companyCapUBTC.toLocaleString('en-US')}
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-[#34e0a1]">
                      ${row.companyRaisedUSDT.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-[#ffb347]">
                      {row.userSoldUBTC.toLocaleString('en-US')}
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-white">
                      {row.userQueuedRemainingUBTC.toLocaleString('en-US')}
                    </td>
                    <td className="py-2 pl-3 text-right font-mono text-white">
                      ${row.userSalesUSDT.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="rounded-xl bg-[#081826] border border-[#1d3a4c] px-3.5 py-2.5 text-xs text-[#8fb0b8]">
            {routerAnalytics?.error || 'Presale Router deploy karke upar address Save Global Config karein — yahan Company aur User ki har phase ki real on-chain sales dikhne lagegi.'}
          </div>
        )}
      </div>

      {/* Admin Full MLM Control Center */}
      <MlmAdminControlPanel
        firebaseUser={firebaseUser}
        globalConfig={draftConfig}
        rewardConfig={rewardConfig}
        onUpdateRewardConfig={onUpdateRewardConfig}
      />

      {/* Admin Rank, Salary, 40:40:20 Leg Ratio & Fast-Track Engine */}
      <div className="rounded-2xl bg-[#0b1f31] border border-[#1d3a4c] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-white font-display">
              Rank, Salary &amp; Fast-Track Reward Engine
            </h3>
            <p className="text-[11px] text-[#8fb0b8] mt-0.5">
              Edit 40:40:20 leg ratio, rank salary tiers, weaker-leg maintenance rules, Fast-Track sprints &amp; Celebrity Club from the dedicated Admin Console.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowRewardPanel((prev) => !prev)}
            className="px-3.5 py-2 rounded-xl bg-[#173246] hover:bg-[#1d3a4c] border border-[#1d3a4c] text-xs font-semibold text-[#3ddbd0] whitespace-nowrap shrink-0 cursor-pointer"
          >
            {showRewardPanel ? 'Hide Salary & Rank Controls' : 'Open Salary & Rank Controls'}
          </button>
        </div>

        {showRewardPanel && (
          <RewardAdminPanel
            rewardConfig={rewardConfig}
            isSaving={isSavingRewards}
            onSaveConfig={async (next) => {
              if (!firebaseUser || !isAdmin) throw new Error('Verified Admin login required.');
              setIsSavingRewards(true);
              try {
                const saved = await saveRewardConfigToDatabase(firebaseUser, next);
                onUpdateRewardConfig(saved);
                setStatusMsg('Rank, Salary & Reward settings saved.');
              } finally {
                setIsSavingRewards(false);
              }
            }}
            onResetDefaults={async () => {
              if (!firebaseUser || !isAdmin) throw new Error('Verified Admin login required.');
              setIsSavingRewards(true);
              try {
                const reset = await resetRewardConfigInDatabase(firebaseUser);
                onUpdateRewardConfig(reset);
                setStatusMsg('Rank, Salary & Reward settings reset to defaults.');
              } finally {
                setIsSavingRewards(false);
              }
            }}
            onCloseAdmin={() => setShowRewardPanel(false)}
          />
        )}
      </div>

      {/* Admin Smart Contract Solidity (.sol) Blueprints */}
      <div className="rounded-2xl bg-[#0b1f31] border border-[#1d3a4c] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-white font-display">
              Smart Contract Solidity Blueprints (.sol)
            </h3>
            <p className="text-[11px] text-[#8fb0b8] mt-0.5">
              Admin-only Remix / Hardhat deployment code for <span className="font-mono text-[#3ddbd0]">uBTCPresaleRouter.sol</span>, <span className="font-mono text-[#3ddbd0]">uBTC.sol</span> &amp; <span className="font-mono text-[#3ddbd0]">zUSD.sol</span>.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowSolidityContracts((prev) => !prev)}
            className="px-3.5 py-2 rounded-xl bg-[#173246] hover:bg-[#1d3a4c] border border-[#1d3a4c] text-xs font-semibold text-[#34e0a1] whitespace-nowrap shrink-0 cursor-pointer"
          >
            {showSolidityContracts ? 'Hide .sol Contracts' : 'Open .sol Contracts'}
          </button>
        </div>

        {showSolidityContracts && (() => {
          const activeBlueprint =
            SOLIDITY_BLUEPRINTS.find((b) => b.id === selectedContractId) || SOLIDITY_BLUEPRINTS[0];
          return (
            <div className="space-y-3 pt-1">
              <div className="flex items-center gap-1 bg-[#081826] p-1 rounded-xl border border-[#1d3a4c]">
                {SOLIDITY_BLUEPRINTS.map((bp) => (
                  <button
                    key={bp.id}
                    type="button"
                    onClick={() => setSelectedContractId(bp.id)}
                    className={`flex-1 py-2 px-2 rounded-lg text-xs font-mono font-semibold transition-all cursor-pointer truncate ${
                      selectedContractId === bp.id
                        ? 'bg-[#3ddbd0] text-[#04202a]'
                        : 'text-[#8fb0b8] hover:text-white'
                    }`}
                  >
                    {bp.filename.replace('contracts/', '')}
                  </button>
                ))}
              </div>

              <div className="bg-[#081826] border border-[#1d3a4c] rounded-2xl p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <b className="text-sm text-white block">{activeBlueprint.title}</b>
                    <p className="text-xs text-[#8fb0b8] mt-0.5">{activeBlueprint.summary}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(activeBlueprint.code);
                      setCopiedSolKey(activeBlueprint.id);
                      setTimeout(() => setCopiedSolKey(null), 2000);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-[#0b7f86] hover:brightness-110 text-white text-xs font-semibold shrink-0 cursor-pointer"
                  >
                    {copiedSolKey === activeBlueprint.id ? '✓ Copied .sol' : 'Copy Code'}
                  </button>
                </div>

                <pre className="bg-[#040d16] border border-[#1d3a4c] rounded-xl p-3 text-[11px] font-mono text-[#c8e6e8] overflow-x-auto max-h-[340px] leading-relaxed">
                  <code>{activeBlueprint.code}</code>
                </pre>
              </div>

              <div className="bg-[#081826] border border-[#1d3a4c] rounded-xl p-3 text-xs text-[#8fb0b8] space-y-1">
                <b className="text-[#34e0a1] block">Dual-Wallet Deploy Order (Remix IDE / Hardhat):</b>
                <p>1. Apna <code className="text-white font-mono">uBTC.sol</code> deploy karein (pass <code className="text-white font-mono">treasuryWallet</code> &amp; <code className="text-white font-mono">initialOwner</code> — 21M supply Deposit Wallet me mint hogi).</p>
                <p>2. Deploy <code className="text-white font-mono">uBTCPresaleRouter.sol</code> (pass <code className="text-white font-mono">usdt</code>, <code className="text-white font-mono">ubtc</code>, <code className="text-white font-mono">depositWallet</code>, <code className="text-white font-mono">withdrawalWallet</code>, <code className="text-white font-mono">voucherSigner</code>, <code className="text-white font-mono">18</code>, <code className="text-white font-mono">initialOwner</code>).</p>
                <p>3. <b className="text-[#3ddbd0]">Owner</b> se <code className="text-white font-mono">uBTC.setPresaleRouter(Router)</code>, <b className="text-[#3ddbd0]">Deposit Wallet</b> se <code className="text-white font-mono">uBTC.approve(Router, 9_500_000e18)</code> aur <b className="text-[#34e0a1]">Withdrawal Wallet</b> se capped <code className="text-white font-mono">USDT.approve(Router, 25_000e18)</code> chalayein.</p>
                <p>4. DEX Listing par <code className="text-white font-mono">uBTC.setDexPair(pair)</code> + <code className="text-white font-mono">uBTC.openPublicTrading()</code> run karke 1% daily sell limit ke saath PancakeSwap khol dein.</p>
              </div>
            </div>
          );
        })()}
      </div>

      {/* Multi-Tab Searchable Data Grid */}
      <div className="rounded-2xl bg-[#0b1f31] border border-[#1d3a4c] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 bg-[#081826] p-1 rounded-xl border border-[#1d3a4c]">
            {[
              { id: 'investors' as const, label: `Wallets (${payload.investors.length})` },
              { id: 'transactions' as const, label: `Ledger (${payload.transactions.length})` },
              { id: 'referrals' as const, label: `Referrals (${payload.referrals.length})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  activeTab === t.id
                    ? 'bg-[#0b7f86] text-white'
                    : 'text-[#8fb0b8] hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 flex-1 sm:flex-initial justify-end">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search wallet, name, txHash…"
              className="w-full sm:w-56 rounded-lg bg-[#081826] border border-[#1d3a4c] px-3 py-1.5 text-xs text-white placeholder-[#567483] focus:outline-none focus:border-[#3ddbd0]"
            />
            {activeTab === 'investors' && (
              <select
                value={lockFilter}
                onChange={(e) => setLockFilter(e.target.value as 'all' | 'locked' | 'unlocked')}
                aria-label="Filter by plan lock status"
                className="rounded-lg bg-[#081826] border border-[#1d3a4c] px-2.5 py-1.5 text-xs text-white focus:outline-none"
              >
                <option value="all">All Plans</option>
                <option value="locked">Locked Only</option>
                <option value="unlocked">Unlocked Only</option>
              </select>
            )}
            {activeTab === 'transactions' && (
              <select
                value={txTypeFilter}
                onChange={(e) => setTxTypeFilter(e.target.value)}
                aria-label="Filter by transaction type"
                className="rounded-lg bg-[#081826] border border-[#1d3a4c] px-2.5 py-1.5 text-xs text-white focus:outline-none"
              >
                <option value="all">All Types</option>
                <option value="buy">Buy</option>
                <option value="plan_lock">Plan Lock</option>
                <option value="direct_sale">Direct Sale</option>
                <option value="withdraw">Withdraw</option>
                <option value="swap">Swap</option>
              </select>
            )}
          </div>
        </div>

        {/* Loading Skeleton */}
        {loading && payload.investors.length === 0 ? (
          <div className="space-y-2 py-4">
            {[1, 2, 3, 4].map((row) => (
              <div
                key={row}
                className="h-10 rounded-lg bg-[#081826] border border-[#1d3a4c]/50 animate-pulse"
              />
            ))}
          </div>
        ) : activeTab === 'investors' ? (
          filteredInvestors.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#8fb0b8]">
              No matching wallet records found yet. Once users connect Trust Wallet or Google, their balances and sell queues appear here.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#1d3a4c] text-[#8fb0b8]">
                    <th className="py-2.5 pr-3 font-medium">Wallet &amp; Identity</th>
                    <th className="py-2.5 px-3 font-medium">Upline (?ref=)</th>
                    <th className="py-2.5 px-3 font-medium text-right">Held uBTC</th>
                    <th className="py-2.5 px-3 font-medium text-right">P1 (10%)</th>
                    <th className="py-2.5 px-3 font-medium text-right">Phase 2</th>
                    <th className="py-2.5 px-3 font-medium text-right">Phase 3</th>
                    <th className="py-2.5 px-3 font-medium text-right">Phase 4</th>
                    <th className="py-2.5 px-3 font-medium text-right">Listing</th>
                    <th className="py-2.5 px-3 font-medium">Plan State</th>
                    <th className="py-2.5 pl-3 font-medium text-right">Direct USD</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1d3a4c]/50">
                  {filteredInvestors.map((inv) => (
                    <tr key={inv.uid} className="hover:bg-[#0f2536]/60 transition-colors">
                      <td className="py-2.5 pr-3">
                        <div className="font-mono text-white font-medium">
                          {shortAddr(inv.walletAddress || inv.uid)}
                        </div>
                        <div className="text-[11px] text-[#8fb0b8]">
                          {inv.displayName} <span aria-hidden="true">·</span> {inv.authType === 'wallet' ? 'Wallet session' : inv.email || 'Google'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        {inv.referredByWallet ? (
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[#3ddbd0]">{shortAddr(inv.referredByWallet)}</span>
                            {inv.walletAddress && (
                              <button
                                type="button"
                                onClick={() => {
                                  setAssignBuyerWallet(inv.walletAddress);
                                  setActiveTab('referrals');
                                }}
                                className="text-[10px] text-[#8fb0b8] hover:text-white underline cursor-pointer"
                              >
                                Edit
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <span className="text-[#8fb0b8]">No Referrer</span>
                            {inv.walletAddress && (
                              <button
                                type="button"
                                onClick={() => {
                                  setAssignBuyerWallet(inv.walletAddress);
                                  setActiveTab('referrals');
                                }}
                                className="px-2 py-0.5 rounded bg-[#173246] hover:bg-[#0b7f86] text-[#3ddbd0] hover:text-white text-[10px] font-semibold cursor-pointer"
                              >
                                + Bind
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-white font-semibold">
                        {inv.sellPlan.tokensHeld.toLocaleString('en-US')}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#35d68a]">
                        {inv.sellPlan.sellLive.toLocaleString('en-US')}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#3ddbd0]">
                        {inv.sellPlan.sellPhase2.toLocaleString('en-US')}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#3fc1ff]">
                        {inv.sellPlan.sellPhase3.toLocaleString('en-US')}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#a78bfa]">
                        {(inv.sellPlan.sellPhase4 || 0).toLocaleString('en-US')}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#c7dee0]">
                        {inv.sellPlan.sellListing.toLocaleString('en-US')}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className={inv.sellPlan.planLocked ? 'text-[#34e0a1] font-medium' : 'text-[#8fb0b8]'}>
                          {inv.sellPlan.planLocked ? 'Locked permanently' : 'Unlocked'}
                        </span>
                      </td>
                      <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-white">
                        ${(inv.sellPlan.directEarningsUSD || 0).toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : activeTab === 'transactions' ? (
          filteredTransactions.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#8fb0b8]">
              No transaction ledger entries found yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#1d3a4c] text-[#8fb0b8]">
                    <th className="py-2.5 pr-3 font-medium">Timestamp</th>
                    <th className="py-2.5 px-3 font-medium">Type</th>
                    <th className="py-2.5 px-3 font-medium">Wallet</th>
                    <th className="py-2.5 px-3 font-medium">Phase</th>
                    <th className="py-2.5 px-3 font-medium text-right">uBTC</th>
                    <th className="py-2.5 px-3 font-medium text-right">USD</th>
                    <th className="py-2.5 pl-3 font-medium text-right">TxHash</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1d3a4c]/50">
                  {filteredTransactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-[#0f2536]/60 transition-colors">
                      <td className="py-2.5 pr-3 font-mono tabular-nums text-[#8fb0b8]">
                        {tx.createdAt.replace('T', ' ').slice(0, 16)}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-white capitalize">
                        {tx.type.replace('_', ' ')}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[#c7dee0]">
                        {shortAddr(tx.walletAddress)}
                      </td>
                      <td className="py-2.5 px-3 text-[#8fb0b8]">
                        {tx.phaseName || PHASES[Math.min(3, tx.phaseId)]?.name}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#3ddbd0]">
                        {tx.tokensUBTC.toLocaleString('en-US')}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#34e0a1]">
                        ${tx.amountUSD.toFixed(2)} {tx.currency}
                      </td>
                      <td className="py-2.5 pl-3 text-right font-mono text-[#8fb0b8]">
                        {shortAddr(tx.txHash)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : (
          <div className="space-y-4">
            <form
              onSubmit={(e) => void handleAssignUpline(e)}
              className="rounded-xl bg-[#081826] border border-[#1d3a4c] p-3.5 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold text-[#3ddbd0]">
                    Attach / Fix Upline Referrer (?ref=) &amp; Rebuild MLM Tree
                  </h4>
                  <p className="text-[11px] text-[#8fb0b8] mt-0.5">
                    Agar kisi investor ne bina referral link ke buy kiya hai to yahan unka Upline Sponsor wallet link karein. Missing L1 (8%) aur downstream L2–L20 commissions turant Upline ke EIP-712 Voucher balance me credit ho jayenge.
                  </p>
                </div>
              </div>

              <datalist id="admin-wallet-options">
                {payload.investors
                  .filter((inv) => isValidEvmAddress(inv.walletAddress))
                  .map((inv) => (
                    <option key={inv.uid} value={inv.walletAddress}>
                      {shortAddr(inv.walletAddress)} · {inv.sellPlan.tokensHeld.toLocaleString('en-US')} uBTC
                    </option>
                  ))}
              </datalist>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                <div>
                  <label className="block text-[11px] text-[#8fb0b8] mb-1">
                    Buyer / Downline Wallet (0x...)
                  </label>
                  <input
                    type="text"
                    list="admin-wallet-options"
                    value={assignBuyerWallet}
                    onChange={(e) => setAssignBuyerWallet(e.target.value)}
                    placeholder="0x... (e.g. 300 uBTC buyer)"
                    className="w-full rounded-lg bg-[#0b1f31] border border-[#1d3a4c] px-3 py-2 text-xs font-mono text-white placeholder-[#567483] focus:outline-none focus:border-[#3ddbd0]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#8fb0b8] mb-1">
                    Upline / Sponsor Wallet (0x...)
                  </label>
                  <input
                    type="text"
                    list="admin-wallet-options"
                    value={assignUplineWallet}
                    onChange={(e) => setAssignUplineWallet(e.target.value)}
                    placeholder="0x... (e.g. 290 uBTC upline)"
                    className="w-full rounded-lg bg-[#0b1f31] border border-[#1d3a4c] px-3 py-2 text-xs font-mono text-white placeholder-[#567483] focus:outline-none focus:border-[#3ddbd0]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={assigningUpline}
                  className="px-4 py-2 rounded-lg bg-gradient-to-r from-[#0b7f86] to-[#3ddbd0] text-[#04202a] text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  {assigningUpline ? 'Rebuilding Tree…' : 'Attach Upline & Rebuild MLM'}
                </button>
              </div>
            </form>

            {filteredReferrals.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#8fb0b8]">
                No referral commission entries found yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#1d3a4c] text-[#8fb0b8]">
                      <th className="py-2.5 pr-3 font-medium">Buyer Wallet</th>
                      <th className="py-2.5 px-3 font-medium">Referrer Wallet</th>
                      <th className="py-2.5 px-3 font-medium text-right">Level</th>
                      <th className="py-2.5 px-3 font-medium text-right">Basis USD</th>
                      <th className="py-2.5 px-3 font-medium text-right">Commission</th>
                      <th className="py-2.5 pl-3 font-medium text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1d3a4c]/50">
                    {filteredReferrals.map((r) => (
                      <tr key={r.id} className="hover:bg-[#0f2536]/60 transition-colors">
                        <td className="py-2.5 pr-3 font-mono text-white">{shortAddr(r.buyerWallet)}</td>
                        <td className="py-2.5 px-3 font-mono text-[#3ddbd0]">{shortAddr(r.referrerWallet)}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#8fb0b8]">L{r.level}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-white">
                          ${r.totalInvestedUSD.toFixed(2)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#34e0a1] font-semibold">
                          ${r.commissionEarnedUSD.toFixed(2)}
                        </td>
                        <td className="py-2.5 pl-3 text-right">
                          <span className={r.claimed ? 'text-[#34e0a1]' : 'text-[#ffd700]'}>
                            {r.claimed ? 'Settled / Paid' : 'Voucher Pending'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
