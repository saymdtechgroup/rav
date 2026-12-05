import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { requireAdmin, requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import { getOrCreateUser } from './src/db/users.ts';
import {
  adminAssignUplineAndRebuildMlmInSql,
  claimAllMLMReferralsInSql,
  distributeMlmUplinesInSql,
  ensureInvestorProfileAndPlanInSql,
  getAdminDashboardFromSql,
  getPresaleConfigFromSql,
  getPublicPresaleStatsFromSql,
  getUserDirectSalesFromSql,
  getUserMLMReferralsFromSql,
  getUserSellPlanFromSql,
  isWithdrawTxAlreadyRecordedInSql,
  pingSqlHealth,
  recordDirectSaleInSql,
  recordTransactionInSql,
  savePresaleConfigInSql,
  saveSellPlanInSql,
  syncRecentBscReferralsToSql,
  validateSellPlanLockRules,
} from './src/db/presaleRepo.ts';
import {
  claimRewardInSql,
  getRewardConfigFromSql,
  getUserRewardsStatusFromSql,
  resetRewardConfigInSql,
  saveRewardConfigInSql,
  validateRewardEligibilityInSql,
} from './src/db/rewardsRepo.ts';
import {
  getVoucherSignerInfo,
  isValidAddress,
  isValidTxHash,
  readWalletPresaleStateOnBsc,
  signWithdrawVoucherEip712,
  verifyRouterTxOnBsc,
} from './src/lib/bscVerify.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
app.use(express.json({ limit: '1mb' }));

function resolveAuthMeta(req: AuthRequest) {
  const user = req.user!;
  const isAnon = user.firebase?.sign_in_provider === 'anonymous';
  return {
    uid: user.uid,
    authType: (isAnon ? 'wallet' : 'google') as 'wallet' | 'google',
    verifiedEmail: isAnon ? '' : user.email || '',
  };
}

// Public production health & database connectivity check
app.get('/api/health', async (_req: Request, res: Response) => {
  try {
    await pingSqlHealth();
    const signerInfo = getVoucherSignerInfo();
    res.json({
      ok: true,
      db: 'connected',
      voucherSignerConfigured: signerInfo.configured,
      nodeEnv: process.env.NODE_ENV || 'development',
    });
  } catch (error) {
    console.error('GET /api/health error:', error);
    res.status(503).json({ ok: false, db: 'error' });
  }
});

// Public read of global presale configuration
app.get('/api/config', async (_req: Request, res: Response) => {
  try {
    const config = await getPresaleConfigFromSql();
    res.json({ config });
  } catch (error) {
    console.error('GET /api/config error:', error);
    res.status(500).json({ error: 'Failed to load presale configuration' });
  }
});

async function triggerBscBackfillSafe(force = false): Promise<{ syncedPurchases: number; syncedReferrals: number }> {
  try {
    const cfg = await getPresaleConfigFromSql();
    if (!isValidAddress(cfg.presaleContract)) {
      return { syncedPurchases: 0, syncedReferrals: 0 };
    }
    return await syncRecentBscReferralsToSql({
      chainId: cfg.chainId,
      presaleContract: cfg.presaleContract,
      force,
    });
  } catch (err) {
    console.warn('BSC backfill skipped:', err instanceof Error ? err.message : err);
    return { syncedPurchases: 0, syncedReferrals: 0 };
  }
}

// Public aggregated presale stats, phase progress, masked FIFO queue, and recent buys
app.get('/api/public/stats', async (req: Request, res: Response) => {
  try {
    await triggerBscBackfillSafe();
    const walletParam = typeof req.query?.wallet === 'string' ? req.query.wallet : '';
    const safeWallet = /^0x[a-fA-F0-9]{40}$/.test(walletParam.trim()) ? walletParam.trim() : '';
    const stats = await getPublicPresaleStatsFromSql(safeWallet);
    res.json({ stats });
  } catch (error) {
    console.error('GET /api/public/stats error:', error);
    res.status(500).json({ error: 'Failed to load public presale statistics' });
  }
});

// Read-only wallet-scoped MLM team & rank summary fallback for Web3 wallet browsers
app.get('/api/public/wallet-team', async (req: Request, res: Response) => {
  try {
    const walletParam = typeof req.query?.wallet === 'string' ? req.query.wallet.trim() : '';
    if (!isValidAddress(walletParam) || walletParam.toLowerCase() === '0x0000000000000000000000000000000000000000') {
      res.json({
        members: [],
        unclaimedBonusUSD: 0,
        claimHistory: [],
        rewardsStatus: {
          directsCount: 0,
          teamVolumeUSD: 0,
          monthlyVolumeUSD: 0,
          legAVolumeUSD: 0,
          legBVolumeUSD: 0,
          otherLegsVolumeUSD: 0,
          tokensHeld: 0,
          totalPresaleTurnoverUSD: 0,
          claimLogs: [],
        },
      });
      return;
    }
    await triggerBscBackfillSafe();
    const [mlmData, rewardsStatus] = await Promise.all([
      getUserMLMReferralsFromSql('', walletParam),
      getUserRewardsStatusFromSql('', walletParam),
    ]);
    res.json({
      members: mlmData.members,
      unclaimedBonusUSD: mlmData.unclaimedBonusUSD,
      claimHistory: mlmData.claimHistory,
      rewardsStatus,
    });
  } catch (error) {
    console.error('GET /api/public/wallet-team error:', error);
    res.status(500).json({ error: 'Failed to load wallet team summary' });
  }
});

// Admin-only update of global presale configuration
app.put('/api/config', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const adminEmail = req.user?.email || '';
    const saved = await savePresaleConfigInSql(adminEmail, req.body || {});
    res.json({ config: saved });
  } catch (error) {
    console.error('PUT /api/config error:', error);
    res.status(500).json({ error: 'Failed to update presale configuration' });
  }
});

// Ensure authenticated investor profile & sell plan exist
app.post('/api/profile/ensure', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const meta = resolveAuthMeta(req);
    const body = req.body || {};
    const sellPlan = await ensureInvestorProfileAndPlanInSql(
      {
        uid: meta.uid,
        displayName: typeof body.displayName === 'string' ? body.displayName : undefined,
        email: meta.verifiedEmail || (typeof body.email === 'string' ? body.email : ''),
        walletAddress: typeof body.walletAddress === 'string' ? body.walletAddress : '',
        referredByWallet: typeof body.referredByWallet === 'string' ? body.referredByWallet : '',
        directSellerWallet: typeof body.directSellerWallet === 'string' ? body.directSellerWallet : '',
        authType: meta.authType,
      },
      body.sellPlan || {
        tokensHeld: 0,
        buyPrice: 0.5,
        boughtPhase: 0,
        sellLive: 0,
        sellPhase2: 0,
        sellPhase3: 0,
        sellPhase4: 0,
        sellListing: 0,
        listingPrice: 312.5,
      }
    );
    res.json({ sellPlan });
  } catch (error) {
    console.error('POST /api/profile/ensure error:', error);
    res.status(500).json({ error: 'Failed to synchronize investor profile' });
  }
});

// Update authenticated investor profile
app.put('/api/profile', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const meta = resolveAuthMeta(req);
    const body = req.body || {};
    const profile = await getOrCreateUser({
      uid: meta.uid,
      displayName: typeof body.displayName === 'string' ? body.displayName : 'Investor',
      email: meta.verifiedEmail || (typeof body.email === 'string' ? body.email : ''),
      walletAddress: typeof body.walletAddress === 'string' ? body.walletAddress : '',
      referredByWallet: typeof body.referredByWallet === 'string' ? body.referredByWallet : '',
      directSellerWallet: typeof body.directSellerWallet === 'string' ? body.directSellerWallet : '',
      authType: meta.authType,
    });
    res.json({ profile });
  } catch (error) {
    console.error('PUT /api/profile error:', error);
    res.status(500).json({ error: 'Failed to update profile' });
  }
});

// Get authenticated investor sell plan
app.get('/api/sell-plan', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const walletParam = typeof req.query?.wallet === 'string' ? req.query.wallet.trim() : '';
    const safeWallet = isValidAddress(walletParam) ? walletParam : '';
    const sellPlan = await getUserSellPlanFromSql(req.user!.uid, safeWallet);
    res.json({ sellPlan });
  } catch (error) {
    console.error('GET /api/sell-plan error:', error);
    res.status(500).json({ error: 'Failed to load sell plan' });
  }
});

// Save authenticated investor sell plan (enforces 10% Live Cap & irreversible cumulative on-chain escrow batches)
app.put('/api/sell-plan', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const meta = resolveAuthMeta(req);
    const body = req.body || {};
    const cfg = await getPresaleConfigFromSql();
    const walletAddr = typeof body.walletAddress === 'string' ? body.walletAddress.trim() : '';
    const existing = await getUserSellPlanFromSql(meta.uid, walletAddr);
    const incomingPlan = body.sellPlan || {};

    if (body.reconcileOnChain === true && isValidAddress(walletAddr) && isValidAddress(cfg.presaleContract)) {
      const chainState = await readWalletPresaleStateOnBsc({
        chainId: cfg.chainId,
        presaleContract: cfg.presaleContract,
        ubtcContract: cfg.ubtcContract,
        walletAddress: walletAddr,
      });

      const [p1, p2, p3, p4] = chainState.phaseInitials;
      const totalChainEscrow = Number((p1 + p2 + p3 + p4).toFixed(4));
      const trueHeld = Math.max(
        chainState.userHeldUBTC,
        Number((chainState.ubtcWalletBalance + totalChainEscrow).toFixed(4))
      );
      const trueBuyPrice =
        chainState.userTotalInvestedUSD > 0 && trueHeld > 0
          ? Number((chainState.userTotalInvestedUSD / trueHeld).toFixed(4))
          : existing?.buyPrice || Number(incomingPlan.buyPrice) || 0.5;
      const chainLocked = chainState.hasLockedSellPlan || totalChainEscrow > 0;

      const authoritativePlan = {
        ...incomingPlan,
        tokensHeld: trueHeld,
        buyPrice: trueBuyPrice,
        sellLive: chainLocked ? p1 : trueHeld === 0 ? 0 : Number(incomingPlan.sellLive) || 0,
        sellPhase2: chainLocked ? p2 : trueHeld === 0 ? 0 : Number(incomingPlan.sellPhase2) || 0,
        sellPhase3: chainLocked ? p3 : trueHeld === 0 ? 0 : Number(incomingPlan.sellPhase3) || 0,
        sellPhase4: chainLocked ? p4 : trueHeld === 0 ? 0 : Number(incomingPlan.sellPhase4) || 0,
        sellListing: chainLocked
          ? Math.max(0, Number((trueHeld - totalChainEscrow).toFixed(4)))
          : trueHeld === 0
          ? 0
          : Math.max(0, Number(incomingPlan.sellListing) || 0),
        bonusTokensLocked: chainState.lockedBonusUBTC,
        planLocked: chainLocked,
      };

      const sellPlan = await saveSellPlanInSql(
        {
          uid: meta.uid,
          email: meta.verifiedEmail,
          walletAddress: walletAddr,
          authType: meta.authType,
        },
        authoritativePlan,
        walletAddr,
        { forceReconcileFromChain: true }
      );
      res.json({ sellPlan });
      return;
    }

    if (isValidAddress(cfg.presaleContract)) {
      const prevHeld = existing?.tokensHeld || 0;
      const nextHeld = Number(incomingPlan.tokensHeld) || 0;
      if (nextHeld > prevHeld + 0.0001) {
        const buyTxHash = typeof body.txHash === 'string' ? body.txHash : '';
        await verifyRouterTxOnBsc({
          chainId: cfg.chainId,
          txHash: buyTxHash,
          presaleContract: cfg.presaleContract,
          expectedEvent: 'PurchasedDirectUSDT',
          expectedActorWallet: walletAddr || undefined,
        });
      }

      const prevEscrowSum = existing
        ? (existing.sellLive || 0) +
          (existing.sellPhase2 || 0) +
          (existing.sellPhase3 || 0) +
          (existing.sellPhase4 || 0)
        : 0;
      const nextEscrowSum =
        (Number(incomingPlan.sellLive) || 0) +
        (Number(incomingPlan.sellPhase2) || 0) +
        (Number(incomingPlan.sellPhase3) || 0) +
        (Number(incomingPlan.sellPhase4) || 0);

      if (existing?.planLocked && nextEscrowSum < prevEscrowSum - 0.0001) {
        res.status(400).json({ error: 'Previously locked escrow tokens cannot be reduced.' });
        return;
      }

      const lockingNow =
        Boolean(incomingPlan.planLocked) &&
        (!existing?.planLocked || nextEscrowSum > prevEscrowSum + 0.0001);
      if (lockingNow) {
        validateSellPlanLockRules(incomingPlan);
      }
      if (lockingNow && nextEscrowSum > prevEscrowSum + 0.0001) {
        const lockTxHash = typeof body.lockTxHash === 'string' ? body.lockTxHash : '';
        await verifyRouterTxOnBsc({
          chainId: cfg.chainId,
          txHash: lockTxHash,
          presaleContract: cfg.presaleContract,
          expectedEvent: 'QueuedForSale',
          expectedActorWallet: walletAddr || undefined,
        });
      }
    }

    const sellPlan = await saveSellPlanInSql(
      {
        uid: meta.uid,
        email: meta.verifiedEmail,
        walletAddress: walletAddr,
        authType: meta.authType,
      },
      incomingPlan,
      walletAddr
    );
    res.json({ sellPlan });
  } catch (error) {
    console.error('PUT /api/sell-plan error:', error);
    const msg = error instanceof Error ? error.message : 'Failed to save sell plan';
    res.status(400).json({ error: msg });
  }
});

// Record transaction ledger entry for authenticated investor (verified on BSC when router is active)
app.post('/api/transactions', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const meta = resolveAuthMeta(req);
    const body = req.body || {};
    const cfg = await getPresaleConfigFromSql();
    const walletAddr = typeof body.walletAddress === 'string' ? body.walletAddress : '';
    const txHash = typeof body.txHash === 'string' ? body.txHash : '';
    const txType = String(body.type || 'buy');

    if (isValidAddress(cfg.presaleContract) && ['buy', 'plan_lock', 'withdraw'].includes(txType)) {
      if (txType === 'buy') {
        await verifyRouterTxOnBsc({
          chainId: cfg.chainId,
          txHash,
          presaleContract: cfg.presaleContract,
          expectedEvent: 'PurchasedDirectUSDT',
          expectedActorWallet: walletAddr || undefined,
        });
      } else if (txType === 'plan_lock') {
        await verifyRouterTxOnBsc({
          chainId: cfg.chainId,
          txHash,
          presaleContract: cfg.presaleContract,
          expectedEvent: 'QueuedForSale',
          expectedActorWallet: walletAddr || undefined,
        });
      } else if (txType === 'withdraw') {
        try {
          await verifyRouterTxOnBsc({
            chainId: cfg.chainId,
            txHash,
            presaleContract: cfg.presaleContract,
            expectedEvent: 'ProceedsWithdrawn',
            expectedActorWallet: walletAddr || undefined,
          });
        } catch {
          await verifyRouterTxOnBsc({
            chainId: cfg.chainId,
            txHash,
            presaleContract: cfg.presaleContract,
            expectedEvent: 'VoucherWithdrawn',
            expectedActorWallet: walletAddr || undefined,
          });
        }
      }
    }

    const record = await recordTransactionInSql(
      {
        uid: meta.uid,
        email: meta.verifiedEmail,
        walletAddress: walletAddr,
        authType: meta.authType,
      },
      body
    );
    res.status(201).json({ transaction: record });
  } catch (error) {
    console.error('POST /api/transactions error:', error);
    const msg = error instanceof Error ? error.message : 'Failed to record transaction';
    res.status(400).json({ error: msg });
  }
});

// Get authenticated user's direct buyer fast-track sales log
app.get('/api/direct-sales', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const walletParam = typeof req.query?.wallet === 'string' ? req.query.wallet : '';
    const safeWallet = /^0x[a-fA-F0-9]{40}$/.test(walletParam.trim()) ? walletParam.trim() : '';
    const sales = await getUserDirectSalesFromSql(req.user!.uid, safeWallet);
    res.json({ sales });
  } catch (error) {
    console.error('GET /api/direct-sales error:', error);
    res.status(500).json({ error: 'Failed to fetch direct buyer sales' });
  }
});

// Record direct buyer sale for authenticated investor
app.post('/api/direct-sales', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const meta = resolveAuthMeta(req);
    const body = req.body || {};
    const cfg = await getPresaleConfigFromSql();
    if (isValidAddress(cfg.presaleContract)) {
      await verifyRouterTxOnBsc({
        chainId: cfg.chainId,
        txHash: String(body.txHash || ''),
        presaleContract: cfg.presaleContract,
        expectedEvent: 'PurchasedDirectUSDT',
      });
    }
    const record = await recordDirectSaleInSql(
      {
        uid: meta.uid,
        email: meta.verifiedEmail,
        authType: meta.authType,
      },
      body
    );
    res.status(201).json({ directSale: record });
  } catch (error) {
    console.error('POST /api/direct-sales error:', error);
    const msg = error instanceof Error ? error.message : 'Failed to record direct sale';
    res.status(400).json({ error: msg });
  }
});

// Get authenticated user's MLM referrals & unclaimed balance (auto-backfills recent BSC events)
app.get('/api/mlm-referrals', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const walletParam = typeof req.query?.wallet === 'string' ? req.query.wallet.trim() : '';
    const safeWallet = isValidAddress(walletParam) ? walletParam : '';
    try {
      const cfg = await getPresaleConfigFromSql();
      if (isValidAddress(cfg.presaleContract)) {
        await syncRecentBscReferralsToSql({
          chainId: cfg.chainId,
          presaleContract: cfg.presaleContract,
        });
      }
    } catch (syncErr) {
      console.warn('GET /api/mlm-referrals BSC backfill warning:', syncErr);
    }
    const data = await getUserMLMReferralsFromSql(req.user!.uid, safeWallet);
    res.json(data);
  } catch (error) {
    console.error('GET /api/mlm-referrals error:', error);
    res.status(500).json({ error: 'Failed to fetch MLM referrals' });
  }
});

// Server-computed 20-level MLM upline distribution (verified against BSC buy tx)
app.post('/api/mlm-referrals', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const meta = resolveAuthMeta(req);
    const body = req.body || {};
    const cfg = await getPresaleConfigFromSql();
    const txHash = String(body.txHash || '').trim();
    const buyerWalletHint = String(body.buyerWallet || '').trim();

    if (!isValidAddress(cfg.presaleContract)) {
      res.status(400).json({ error: 'Presale Router contract address is not configured.' });
      return;
    }

    const verified = await verifyRouterTxOnBsc({
      chainId: cfg.chainId,
      txHash,
      presaleContract: cfg.presaleContract,
      expectedEvent: 'PurchasedDirectUSDT',
      expectedActorWallet: isValidAddress(buyerWalletHint) ? buyerWalletHint : undefined,
    });

    if (!verified.purchased) {
      res.status(400).json({ error: 'PurchasedDirectUSDT event missing from BSC transaction.' });
      return;
    }

    const distributed = await distributeMlmUplinesInSql({
      buyerInput: {
        uid: meta.uid,
        email: meta.verifiedEmail,
        walletAddress: verified.purchased.buyer,
        authType: meta.authType,
      },
      txHash: verified.txHash,
      buyerWallet: verified.purchased.buyer,
      referrerWalletHint: typeof body.referrerWallet === 'string' ? body.referrerWallet : '',
      usdtPaidUSD: verified.purchased.usdtPaidUSD,
      tokensBoughtUBTC: verified.purchased.ubtcDelivered,
      companyShareUSD: verified.companyGrossUSD ?? verified.purchased.usdtPaidUSD,
      onChainReferral: verified.referralCredited,
    });

    res.status(201).json({ distributedCount: distributed.length, referrals: distributed });
  } catch (error) {
    console.error('POST /api/mlm-referrals error:', error);
    const msg = error instanceof Error ? error.message : 'Failed to distribute MLM referrals';
    res.status(400).json({ error: msg });
  }
});

// Atomically claim all unclaimed MLM referral bonuses after on-chain confirmation
app.post('/api/mlm-referrals/claim', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const cfg = await getPresaleConfigFromSql();
    const txHash = String(req.body?.txHash || '').trim();
    const walletAddr = String(req.body?.walletAddress || '').trim();

    if (await isWithdrawTxAlreadyRecordedInSql(txHash)) {
      res.status(400).json({ error: 'This withdrawal transaction hash has already been processed.' });
      return;
    }

    if (isValidAddress(cfg.presaleContract)) {
      try {
        await verifyRouterTxOnBsc({
          chainId: cfg.chainId,
          txHash,
          presaleContract: cfg.presaleContract,
          expectedEvent: 'ProceedsWithdrawn',
          expectedActorWallet: walletAddr || undefined,
        });
      } catch {
        await verifyRouterTxOnBsc({
          chainId: cfg.chainId,
          txHash,
          presaleContract: cfg.presaleContract,
          expectedEvent: 'VoucherWithdrawn',
          expectedActorWallet: walletAddr || undefined,
        });
      }
    }
    const result = await claimAllMLMReferralsInSql(req.user!.uid, walletAddr);
    res.json(result);
  } catch (error) {
    console.error('POST /api/mlm-referrals/claim error:', error);
    const msg = error instanceof Error ? error.message : 'Failed to claim MLM referral bonuses';
    res.status(400).json({ error: msg });
  }
});

// Prepare signed EIP-712 WithdrawVoucher for eligible MLM or Reward payouts ($10+ USDT)
app.post('/api/vouchers/prepare', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const meta = resolveAuthMeta(req);
    const body = req.body || {};
    const source = String(body.source || '');
    const walletAddress = String(body.walletAddress || '').trim();
    if (!isValidAddress(walletAddress)) {
      res.status(400).json({ error: 'Valid connected BEP-20 wallet address is required.' });
      return;
    }

    const cfg = await getPresaleConfigFromSql();
    let grossUSD = 0;

    if (source === 'mlm') {
      const mlmData = await getUserMLMReferralsFromSql(meta.uid, walletAddress);
      grossUSD = mlmData.unclaimedBonusUSD;
      if (grossUSD < 10) {
        res.status(400).json({ error: `Minimum withdrawal is $10.00 USDT (available: $${grossUSD.toFixed(2)}).` });
        return;
      }
    } else if (source === 'reward') {
      const claimType = String(body.claimType || '');
      if (!['first_salary', 'monthly_salary', 'royalty'].includes(claimType)) {
        res.status(400).json({ error: 'Only USDT reward payouts use EIP-712 vouchers.' });
        return;
      }
      const eligible = await validateRewardEligibilityInSql(meta.uid, {
        claimType: claimType as 'first_salary' | 'monthly_salary' | 'royalty',
        targetId: String(body.targetId || ''),
        cycleMonth: body.cycleMonth !== undefined ? Number(body.cycleMonth) : undefined,
        walletAddress,
      });
      grossUSD = eligible.rewardValueUSD;
    } else {
      res.status(400).json({ error: 'Invalid voucher source.' });
      return;
    }

    const voucher = await signWithdrawVoucherEip712({
      chainId: cfg.chainId,
      presaleContract: cfg.presaleContract,
      recipient: walletAddress,
      grossUSD,
    });

    res.json({ voucher });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Failed to prepare EIP-712 withdrawal voucher';
    const status = msg.includes('VOUCHER_SIGNER_PRIVATE_KEY') ? 503 : 400;
    console.error('POST /api/vouchers/prepare error:', error);
    res.status(status).json({ error: msg });
  }
});

// Verify on-chain VoucherWithdrawn receipt and commit DB claim atomically
app.post('/api/vouchers/confirm', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const meta = resolveAuthMeta(req);
    const body = req.body || {};
    const source = String(body.source || '');
    const txHash = String(body.txHash || '').trim();
    const walletAddress = String(body.walletAddress || '').trim();

    if (!isValidTxHash(txHash)) {
      res.status(400).json({ error: 'Valid on-chain transaction hash (0x...) is required.' });
      return;
    }

    if (await isWithdrawTxAlreadyRecordedInSql(txHash)) {
      res.status(400).json({ error: 'This voucher transaction hash has already been confirmed.' });
      return;
    }

    const cfg = await getPresaleConfigFromSql();
    const verified = await verifyRouterTxOnBsc({
      chainId: cfg.chainId,
      txHash,
      presaleContract: cfg.presaleContract,
      expectedEvent: 'VoucherWithdrawn',
      expectedActorWallet: walletAddress || undefined,
    });

    const onChainGross = verified.voucherWithdrawn?.grossUSDT || 0;

    if (source === 'mlm') {
      const mlmData = await getUserMLMReferralsFromSql(meta.uid, walletAddress);
      if (mlmData.unclaimedBonusUSD < 10) {
        res.status(400).json({ error: 'No eligible unclaimed MLM bonus ($10+) pending.' });
        return;
      }
      if (onChainGross + 0.02 < mlmData.unclaimedBonusUSD) {
        res.status(400).json({ error: 'Voucher withdrawal amount does not match unclaimed MLM balance.' });
        return;
      }
      const claimRes = await claimAllMLMReferralsInSql(meta.uid, walletAddress);
      await recordTransactionInSql(
        {
          uid: meta.uid,
          email: meta.verifiedEmail,
          walletAddress,
          authType: meta.authType,
        },
        {
          walletAddress,
          txHash,
          type: 'withdraw',
          currency: 'USDT',
          amountUSD: verified.voucherWithdrawn?.netUSDT || claimRes.claimedUSD,
          tokensUBTC: 0,
          phaseId: Math.min(4, cfg.curPhase),
          phaseName: 'MLM Voucher Payout',
          note: `On-chain VoucherWithdrawn · Gross $${onChainGross.toFixed(2)} (5% fee deducted)`,
        }
      );
      res.json({ confirmed: true, txHash, claimedUSD: claimRes.claimedUSD });
      return;
    }

    if (source === 'reward') {
      const claimType = String(body.claimType || '');
      if (!['first_salary', 'monthly_salary', 'royalty'].includes(claimType)) {
        res.status(400).json({ error: 'Invalid reward claim type.' });
        return;
      }
      const eligible = await validateRewardEligibilityInSql(meta.uid, {
        claimType: claimType as 'first_salary' | 'monthly_salary' | 'royalty',
        targetId: String(body.targetId || ''),
        cycleMonth: body.cycleMonth !== undefined ? Number(body.cycleMonth) : undefined,
        walletAddress,
      });
      if (onChainGross + 0.02 < eligible.rewardValueUSD) {
        res.status(400).json({ error: 'Voucher withdrawal amount does not match eligible reward payout.' });
        return;
      }
      const claim = await claimRewardInSql(
        {
          uid: meta.uid,
          email: meta.verifiedEmail,
          walletAddress,
          authType: meta.authType,
        },
        {
          claimType: claimType as 'first_salary' | 'monthly_salary' | 'royalty',
          targetId: String(body.targetId || ''),
          cycleMonth: body.cycleMonth !== undefined ? Number(body.cycleMonth) : undefined,
          txHash,
        }
      );
      res.status(201).json({ confirmed: true, txHash, claim });
      return;
    }

    res.status(400).json({ error: 'Invalid voucher confirmation source.' });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Failed to confirm voucher transaction';
    console.error('POST /api/vouchers/confirm error:', error);
    res.status(400).json({ error: msg });
  }
});

// Admin-only public status of EIP-712 Voucher Signer configuration
app.get('/api/admin/voucher-status', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  res.json(getVoucherSignerInfo());
});

// Admin-only Master Ledger & Migration Dashboard
app.get('/api/admin/dashboard', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    await triggerBscBackfillSafe();
    const payload = await getAdminDashboardFromSql();
    res.json(payload);
  } catch (error) {
    console.error('GET /api/admin/dashboard error:', error);
    res.status(500).json({ error: 'Failed to load admin dashboard data' });
  }
});

// Admin-only: bind or fix a buyer's upline referrer wallet and rebuild downstream L1-L20 MLM rows
app.post('/api/admin/referrals/assign-upline', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const body = req.body || {};
    const buyerWallet = typeof body.buyerWallet === 'string' ? body.buyerWallet.trim() : '';
    const uplineWallet = typeof body.uplineWallet === 'string' ? body.uplineWallet.trim() : '';
    if (!isValidAddress(buyerWallet) || !isValidAddress(uplineWallet)) {
      res.status(400).json({ error: 'Valid non-zero BEP-20 Buyer Wallet and Upline Wallet (0x...) are required.' });
      return;
    }
    await triggerBscBackfillSafe();
    const result = await adminAssignUplineAndRebuildMlmInSql({ buyerWallet, uplineWallet });
    res.json(result);
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Failed to assign upline referrer';
    const isClientErr =
      msg.includes('Valid') ||
      msg.includes('cannot be the same') ||
      msg.includes('Circular') ||
      msg.includes('required');
    console.error('POST /api/admin/referrals/assign-upline error:', error);
    res.status(isClientErr ? 400 : 500).json({ error: msg });
  }
});

// Public read of global rank, salary, fast-track & celebrity club rules from PostgreSQL
app.get('/api/rewards/config', async (_req: Request, res: Response) => {
  try {
    const config = await getRewardConfigFromSql();
    res.json({ config });
  } catch (error) {
    console.error('GET /api/rewards/config error:', error);
    res.status(500).json({ error: 'Failed to load reward rules configuration' });
  }
});

// Admin-only update of global reward rules in PostgreSQL
app.put('/api/rewards/config', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const adminEmail = req.user?.email || '';
    const saved = await saveRewardConfigInSql(adminEmail, req.body || {});
    res.json({ config: saved });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to update reward rules';
    const isValidation = message.includes('100%') || message.includes('Invalid');
    console.error('PUT /api/rewards/config error:', error);
    res.status(isValidation ? 400 : 500).json({ error: message });
  }
});

// Admin-only reset of reward rules in PostgreSQL to factory defaults
app.post('/api/rewards/config/reset', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const adminEmail = req.user?.email || '';
    const saved = await resetRewardConfigInSql(adminEmail);
    res.json({ config: saved });
  } catch (error) {
    console.error('POST /api/rewards/config/reset error:', error);
    res.status(500).json({ error: 'Failed to reset reward rules' });
  }
});

// Authenticated user's live PostgreSQL rank, volume & claim history
app.get('/api/rewards/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const walletParam = typeof req.query?.wallet === 'string' ? req.query.wallet.trim() : '';
    const safeWallet = isValidAddress(walletParam) ? walletParam : '';
    try {
      const cfg = await getPresaleConfigFromSql();
      if (isValidAddress(cfg.presaleContract)) {
        await syncRecentBscReferralsToSql({
          chainId: cfg.chainId,
          presaleContract: cfg.presaleContract,
        });
      }
    } catch (syncErr) {
      console.warn('GET /api/rewards/me BSC backfill warning:', syncErr);
    }
    const status = await getUserRewardsStatusFromSql(req.user!.uid, safeWallet);
    res.json({ status });
  } catch (error) {
    console.error('GET /api/rewards/me error:', error);
    res.status(500).json({ error: 'Failed to load user rewards status' });
  }
});

// Server-validated Fast-Track locked uBTC sprint bonus claim (USDT payouts strictly require /api/vouchers/*)
app.post('/api/rewards/claim', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const meta = resolveAuthMeta(req);
    const body = req.body || {};
    const claimType = body.claimType;
    if (['first_salary', 'monthly_salary', 'royalty'].includes(claimType)) {
      res.status(400).json({
        error: 'USDT salary and royalty payouts require on-chain EIP-712 Withdraw Voucher verification.',
      });
      return;
    }
    if (claimType !== 'fast_track') {
      res.status(400).json({ error: 'Invalid reward claim type' });
      return;
    }
    const claim = await claimRewardInSql(
      {
        uid: meta.uid,
        email: meta.verifiedEmail,
        walletAddress: typeof body.walletAddress === 'string' ? body.walletAddress : '',
        authType: meta.authType,
      },
      {
        claimType: 'fast_track',
        targetId: String(body.targetId || ''),
        cycleMonth: body.cycleMonth !== undefined ? Number(body.cycleMonth) : undefined,
      }
    );
    res.status(201).json({ claim });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to process reward claim';
    const isClientErr =
      message.includes('requires') ||
      message.includes('already') ||
      message.includes('not yet') ||
      message.includes('No claimable') ||
      message.includes('not found') ||
      message.includes('Maximum') ||
      message.includes('disabled') ||
      message.includes('Unlock') ||
      message.includes('zero');
    console.error('POST /api/rewards/claim error:', error);
    res.status(isClientErr ? 400 : 500).json({ error: message });
  }
});

app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found' });
});

async function startServer() {
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
    void (async () => {
      const synced = await triggerBscBackfillSafe(true);
      console.log(
        `BSC startup backfill completed: ${synced.syncedPurchases} buy(s), ${synced.syncedReferrals} MLM row(s).`
      );
    })();
  });
}

void startServer();
