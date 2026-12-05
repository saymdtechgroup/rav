import type { User } from 'firebase/auth';
import { getAuthHeaders, isAdminUser } from './firebase';
import {
  SellPlan,
  MLMClaimRecord,
  MLMDownlineMember,
  DirectBuyerSaleRecord,
  TransactionRecord,
  TransactionType,
  PresaleGlobalConfig,
  PublicPresaleStats,
  AdminInvestorRecord,
  RewardGlobalConfig,
  UserRewardsStatus,
  RankClaimHistory,
} from '../types/presale';

const REFRESH_EVENT = 'ubtc:ledger-updated';

export function emitLedgerRefresh() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(REFRESH_EVENT));
  }
}

async function apiRequest<T>(
  url: string,
  options: {
    method?: string;
    user?: User | null;
    body?: unknown;
    requireAuth?: boolean;
  } = {}
): Promise<T> {
  const { method = 'GET', user, body, requireAuth = true } = options;
  const headers: Record<string, string> = requireAuth
    ? await getAuthHeaders(user)
    : { 'Content-Type': 'application/json' };

  const response = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const errJson = (await response.json()) as { error?: string };
      if (errJson?.error) message = errJson.error;
    } catch {
      // ignore non-json error body
    }
    throw new Error(message);
  }

  return (await response.json()) as T;
}

export async function ensureInvestorProfileAndPlan(
  user: User,
  localState: {
    displayName: string;
    email: string;
    walletAddress: string;
    referredByWallet: string;
    directSellerWallet: string;
    sellPlan: SellPlan;
  }
): Promise<void> {
  if (!user) return;
  await apiRequest<{ sellPlan: SellPlan }>('/api/profile/ensure', {
    method: 'POST',
    user,
    body: localState,
  });
  emitLedgerRefresh();
}

export async function saveProfileToDatabase(
  user: User,
  profile: {
    displayName: string;
    email: string;
    walletAddress: string;
    referredByWallet: string;
    directSellerWallet: string;
  }
): Promise<void> {
  if (!user) return;
  await apiRequest('/api/profile', {
    method: 'PUT',
    user,
    body: profile,
  });
  emitLedgerRefresh();
}

export async function saveSellPlanToDatabase(
  user: User,
  sellPlan: SellPlan,
  walletAddress = '',
  proof?: { txHash?: string; lockTxHash?: string; reconcileOnChain?: boolean }
): Promise<void> {
  if (!user) return;
  await apiRequest('/api/sell-plan', {
    method: 'PUT',
    user,
    body: {
      sellPlan,
      walletAddress,
      txHash: proof?.txHash,
      lockTxHash: proof?.lockTxHash,
      reconcileOnChain: proof?.reconcileOnChain,
    },
  });
  emitLedgerRefresh();
}

export async function recordTransactionToDatabase(
  user: User,
  tx: {
    walletAddress: string;
    txHash: string;
    type: TransactionType;
    currency: string;
    amountUSD: number;
    tokensUBTC: number;
    phaseId: number;
    phaseName: string;
    referrerWallet?: string;
    directSellerWallet?: string;
    note?: string;
  }
): Promise<void> {
  if (!user) return;
  await apiRequest('/api/transactions', {
    method: 'POST',
    user,
    body: tx,
  });
}

export async function recordDirectSaleToDatabase(
  user: User,
  record: DirectBuyerSaleRecord & { sellerWallet: string; referralCommissionUSD: number }
): Promise<void> {
  if (!user) return;
  await apiRequest('/api/direct-sales', {
    method: 'POST',
    user,
    body: record,
  });
}

export async function recordMLMReferralToDatabase(
  user: User,
  entry: {
    buyerWallet: string;
    referrerWallet: string;
    level: number;
    totalInvestedUSD: number;
    tokensBought: number;
    commissionEarnedUSD: number;
    txHash?: string;
  }
): Promise<void> {
  if (!user) return;
  await apiRequest('/api/mlm-referrals', {
    method: 'POST',
    user,
    body: entry,
  });
  emitLedgerRefresh();
}

export async function claimAllMLMReferralsInDatabase(
  user: User,
  proof?: { txHash?: string; walletAddress?: string }
): Promise<void> {
  if (!user) return;
  await apiRequest('/api/mlm-referrals/claim', {
    method: 'POST',
    user,
    body: proof || {},
  });
  emitLedgerRefresh();
}

export interface PreparedWithdrawVoucher {
  grossAmountRaw: string;
  grossUSD: number;
  nonce: string;
  deadline: number;
  signature: string;
  signerAddress: string;
}

export async function prepareWithdrawVoucherInBackend(
  user: User,
  payload: {
    source: 'mlm' | 'reward';
    walletAddress: string;
    claimType?: 'first_salary' | 'monthly_salary' | 'royalty';
    targetId?: string;
    cycleMonth?: number;
  }
): Promise<PreparedWithdrawVoucher> {
  const res = await apiRequest<{ voucher: PreparedWithdrawVoucher }>('/api/vouchers/prepare', {
    method: 'POST',
    user,
    body: payload,
  });
  return res.voucher;
}

export async function confirmWithdrawVoucherInBackend(
  user: User,
  payload: {
    source: 'mlm' | 'reward';
    txHash: string;
    walletAddress: string;
    claimType?: 'first_salary' | 'monthly_salary' | 'royalty';
    targetId?: string;
    cycleMonth?: number;
  }
): Promise<{ confirmed: boolean; txHash: string; claim?: RankClaimHistory; claimedUSD?: number }> {
  const res = await apiRequest<{
    confirmed: boolean;
    txHash: string;
    claim?: RankClaimHistory;
    claimedUSD?: number;
  }>('/api/vouchers/confirm', {
    method: 'POST',
    user,
    body: payload,
  });
  emitLedgerRefresh();
  return res;
}

export async function fetchAdminVoucherStatus(
  adminUser: User
): Promise<{ configured: boolean; address: string }> {
  if (!isAdminUser(adminUser)) {
    return { configured: false, address: '' };
  }
  return apiRequest<{ configured: boolean; address: string }>('/api/admin/voucher-status', {
    user: adminUser,
  });
}

export function subscribeToUserSellPlan(
  user: User,
  onPlanUpdate: (plan: SellPlan) => void,
  walletAddress = ''
): () => void {
  let active = true;

  const pull = async () => {
    try {
      const qs = walletAddress ? `?wallet=${encodeURIComponent(walletAddress)}` : '';
      const data = await apiRequest<{ sellPlan: SellPlan | null }>(`/api/sell-plan${qs}`, { user });
      if (active && data.sellPlan) {
        onPlanUpdate(data.sellPlan);
      }
    } catch (error) {
      console.error('Sell plan sync failed:', error);
    }
  };

  void pull();
  const intervalId = window.setInterval(() => void pull(), 25_000);
  const onRefresh = () => void pull();
  window.addEventListener(REFRESH_EVENT, onRefresh);

  return () => {
    active = false;
    window.clearInterval(intervalId);
    window.removeEventListener(REFRESH_EVENT, onRefresh);
  };
}

export function subscribeToMLMReferrals(
  user: User | null,
  onUpdate: (
    members: MLMDownlineMember[],
    unclaimedBonusUSD: number,
    claimHistory: MLMClaimRecord[]
  ) => void,
  walletAddress = ''
): () => void {
  let active = true;
  const hasWallet = /^0x[a-fA-F0-9]{40}$/.test(walletAddress.trim());

  const pull = async () => {
    try {
      const qs = hasWallet ? `?wallet=${encodeURIComponent(walletAddress.trim())}` : '';
      if (user) {
        try {
          const data = await apiRequest<{
            members: MLMDownlineMember[];
            unclaimedBonusUSD: number;
            claimHistory?: MLMClaimRecord[];
          }>(`/api/mlm-referrals${qs}`, { user });
          if (active) {
            onUpdate(data.members || [], data.unclaimedBonusUSD || 0, data.claimHistory || []);
          }
          return;
        } catch (authErr) {
          if (!hasWallet) throw authErr;
        }
      }
      if (hasWallet) {
        const pub = await apiRequest<{
          members: MLMDownlineMember[];
          unclaimedBonusUSD: number;
          claimHistory?: MLMClaimRecord[];
        }>(`/api/public/wallet-team?wallet=${encodeURIComponent(walletAddress.trim())}`, {
          requireAuth: false,
        });
        if (active) {
          onUpdate(pub.members || [], pub.unclaimedBonusUSD || 0, pub.claimHistory || []);
        }
      }
    } catch (error) {
      console.error('MLM referrals sync failed:', error);
    }
  };

  void pull();
  const intervalId = window.setInterval(() => void pull(), 25_000);
  const onRefresh = () => void pull();
  window.addEventListener(REFRESH_EVENT, onRefresh);

  return () => {
    active = false;
    window.clearInterval(intervalId);
    window.removeEventListener(REFRESH_EVENT, onRefresh);
  };
}

export function subscribeToPublicPresaleStats(
  walletAddress: string,
  onUpdate: (stats: PublicPresaleStats) => void
): () => void {
  let active = true;

  const pull = async () => {
    try {
      const qs = walletAddress ? `?wallet=${encodeURIComponent(walletAddress)}` : '';
      const data = await apiRequest<{ stats: PublicPresaleStats }>(`/api/public/stats${qs}`, {
        requireAuth: false,
      });
      if (active && data.stats) {
        onUpdate(data.stats);
      }
    } catch (error) {
      console.error('Public stats sync failed:', error);
    }
  };

  void pull();
  const intervalId = window.setInterval(() => void pull(), 20_000);
  const onRefresh = () => void pull();
  window.addEventListener(REFRESH_EVENT, onRefresh);

  return () => {
    active = false;
    window.clearInterval(intervalId);
    window.removeEventListener(REFRESH_EVENT, onRefresh);
  };
}

export function subscribeToDirectSales(
  user: User,
  walletAddress: string,
  onUpdate: (sales: DirectBuyerSaleRecord[]) => void
): () => void {
  let active = true;

  const pull = async () => {
    try {
      const qs = walletAddress ? `?wallet=${encodeURIComponent(walletAddress)}` : '';
      const data = await apiRequest<{ sales: DirectBuyerSaleRecord[] }>(`/api/direct-sales${qs}`, {
        user,
      });
      if (active) {
        onUpdate(data.sales || []);
      }
    } catch (error) {
      console.error('Direct sales sync failed:', error);
    }
  };

  void pull();
  const intervalId = window.setInterval(() => void pull(), 25_000);
  const onRefresh = () => void pull();
  window.addEventListener(REFRESH_EVENT, onRefresh);

  return () => {
    active = false;
    window.clearInterval(intervalId);
    window.removeEventListener(REFRESH_EVENT, onRefresh);
  };
}

export function subscribeToPresaleConfig(
  onUpdate: (config: PresaleGlobalConfig) => void
): () => void {
  let active = true;

  const pull = async () => {
    try {
      const data = await apiRequest<{ config: PresaleGlobalConfig }>('/api/config', {
        requireAuth: false,
      });
      if (active && data.config) {
        onUpdate(data.config);
      }
    } catch (error) {
      console.error('Presale config sync failed:', error);
    }
  };

  void pull();
  const intervalId = window.setInterval(() => void pull(), 20_000);
  const onRefresh = () => void pull();
  window.addEventListener(REFRESH_EVENT, onRefresh);

  return () => {
    active = false;
    window.clearInterval(intervalId);
    window.removeEventListener(REFRESH_EVENT, onRefresh);
  };
}

export async function savePresaleConfigToDatabase(
  adminUser: User,
  config: PresaleGlobalConfig
): Promise<void> {
  if (!isAdminUser(adminUser)) {
    throw new Error('Admin verification required to update global presale config.');
  }
  await apiRequest('/api/config', {
    method: 'PUT',
    user: adminUser,
    body: config,
  });
  emitLedgerRefresh();
}

export interface AdminDashboardPayload {
  investors: AdminInvestorRecord[];
  transactions: TransactionRecord[];
  referrals: Array<{
    id: string;
    ownerId: string;
    buyerWallet: string;
    referrerWallet: string;
    level: number;
    totalInvestedUSD: number;
    tokensBought: number;
    commissionEarnedUSD: number;
    claimed: boolean;
    createdAt: string;
  }>;
  directSales: Array<
    DirectBuyerSaleRecord & { ownerId: string; sellerWallet: string; referralCommissionUSD: number }
  >;
}

export async function fetchAdminDashboardData(adminUser: User): Promise<AdminDashboardPayload> {
  if (!isAdminUser(adminUser)) {
    throw new Error('Unauthorized: Admin verification required.');
  }
  return apiRequest<AdminDashboardPayload>('/api/admin/dashboard', { user: adminUser });
}

export async function assignAdminUplineInDatabase(
  adminUser: User,
  payload: { buyerWallet: string; uplineWallet: string }
): Promise<{
  buyerWallet: string;
  uplineWallet: string;
  rebuiltBuysCount: number;
  createdMlmRows: number;
}> {
  if (!isAdminUser(adminUser)) {
    throw new Error('Unauthorized: Admin verification required.');
  }
  const res = await apiRequest<{
    buyerWallet: string;
    uplineWallet: string;
    rebuiltBuysCount: number;
    createdMlmRows: number;
  }>('/api/admin/referrals/assign-upline', {
    method: 'POST',
    user: adminUser,
    body: payload,
  });
  emitLedgerRefresh();
  return res;
}

export function subscribeToRewardConfig(
  onUpdate: (config: RewardGlobalConfig) => void
): () => void {
  let active = true;

  const pull = async () => {
    try {
      const data = await apiRequest<{ config: RewardGlobalConfig }>('/api/rewards/config', {
        requireAuth: false,
      });
      if (active && data.config) {
        onUpdate(data.config);
      }
    } catch (error) {
      console.error('Reward config sync failed:', error);
    }
  };

  void pull();
  const intervalId = window.setInterval(() => void pull(), 20_000);
  const onRefresh = () => void pull();
  window.addEventListener(REFRESH_EVENT, onRefresh);

  return () => {
    active = false;
    window.clearInterval(intervalId);
    window.removeEventListener(REFRESH_EVENT, onRefresh);
  };
}

export async function saveRewardConfigToDatabase(
  adminUser: User,
  config: RewardGlobalConfig
): Promise<RewardGlobalConfig> {
  if (!isAdminUser(adminUser)) {
    throw new Error('Admin verification required to update global reward rules.');
  }
  const res = await apiRequest<{ config: RewardGlobalConfig }>('/api/rewards/config', {
    method: 'PUT',
    user: adminUser,
    body: config,
  });
  emitLedgerRefresh();
  return res.config;
}

export async function resetRewardConfigInDatabase(
  adminUser: User
): Promise<RewardGlobalConfig> {
  if (!isAdminUser(adminUser)) {
    throw new Error('Admin verification required to reset global reward rules.');
  }
  const res = await apiRequest<{ config: RewardGlobalConfig }>('/api/rewards/config/reset', {
    method: 'POST',
    user: adminUser,
  });
  emitLedgerRefresh();
  return res.config;
}

export function subscribeToUserRewardsStatus(
  user: User | null,
  onUpdate: (status: UserRewardsStatus) => void,
  walletAddress = ''
): () => void {
  let active = true;
  const hasWallet = /^0x[a-fA-F0-9]{40}$/.test(walletAddress.trim());

  const pull = async () => {
    try {
      const qs = hasWallet ? `?wallet=${encodeURIComponent(walletAddress.trim())}` : '';
      if (user) {
        try {
          const data = await apiRequest<{ status: UserRewardsStatus }>(`/api/rewards/me${qs}`, { user });
          if (active && data.status) {
            onUpdate(data.status);
          }
          return;
        } catch (authErr) {
          if (!hasWallet) throw authErr;
        }
      }
      if (hasWallet) {
        const pub = await apiRequest<{ rewardsStatus?: UserRewardsStatus }>(
          `/api/public/wallet-team?wallet=${encodeURIComponent(walletAddress.trim())}`,
          { requireAuth: false }
        );
        if (active && pub.rewardsStatus) {
          onUpdate(pub.rewardsStatus);
        }
      }
    } catch (error) {
      console.error('User rewards status sync failed:', error);
    }
  };

  void pull();
  const intervalId = window.setInterval(() => void pull(), 25_000);
  const onRefresh = () => void pull();
  window.addEventListener(REFRESH_EVENT, onRefresh);

  return () => {
    active = false;
    window.clearInterval(intervalId);
    window.removeEventListener(REFRESH_EVENT, onRefresh);
  };
}

export async function claimRewardInDatabase(
  user: User,
  payload: {
    claimType: 'first_salary' | 'monthly_salary' | 'royalty' | 'fast_track';
    targetId: string;
    cycleMonth?: number;
    walletAddress?: string;
  }
): Promise<RankClaimHistory> {
  const res = await apiRequest<{ claim: RankClaimHistory }>('/api/rewards/claim', {
    method: 'POST',
    user,
    body: payload,
  });
  emitLedgerRefresh();
  return res.claim;
}
