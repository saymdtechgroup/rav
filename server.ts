import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { requireAdmin, requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import { getOrCreateUser } from './src/db/users.ts';
import {
  claimAllMLMReferralsInSql,
  ensureInvestorProfileAndPlanInSql,
  getAdminDashboardFromSql,
  getPresaleConfigFromSql,
  getPublicPresaleStatsFromSql,
  getUserDirectSalesFromSql,
  getUserMLMReferralsFromSql,
  getUserSellPlanFromSql,
  recordDirectSaleInSql,
  recordMLMReferralInSql,
  recordTransactionInSql,
  savePresaleConfigInSql,
  saveSellPlanInSql,
} from './src/db/presaleRepo.ts';
import {
  claimRewardInSql,
  getRewardConfigFromSql,
  getUserRewardsStatusFromSql,
  resetRewardConfigInSql,
  saveRewardConfigInSql,
} from './src/db/rewardsRepo.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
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

// Public aggregated presale stats, phase progress, masked FIFO queue, and recent buys
app.get('/api/public/stats', async (req: Request, res: Response) => {
  try {
    const walletParam = typeof req.query?.wallet === 'string' ? req.query.wallet : '';
    const safeWallet = /^0x[a-fA-F0-9]{40}$/.test(walletParam.trim()) ? walletParam.trim() : '';
    const stats = await getPublicPresaleStatsFromSql(safeWallet);
    res.json({ stats });
  } catch (error) {
    console.error('GET /api/public/stats error:', error);
    res.status(500).json({ error: 'Failed to load public presale statistics' });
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
    const sellPlan = await getUserSellPlanFromSql(req.user!.uid);
    res.json({ sellPlan });
  } catch (error) {
    console.error('GET /api/sell-plan error:', error);
    res.status(500).json({ error: 'Failed to load sell plan' });
  }
});

// Save authenticated investor sell plan (enforces 10% Live Cap & irreversible lock)
app.put('/api/sell-plan', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const meta = resolveAuthMeta(req);
    const body = req.body || {};
    const sellPlan = await saveSellPlanInSql(
      {
        uid: meta.uid,
        email: meta.verifiedEmail,
        walletAddress: typeof body.walletAddress === 'string' ? body.walletAddress : '',
        authType: meta.authType,
      },
      body.sellPlan || {},
      typeof body.walletAddress === 'string' ? body.walletAddress : ''
    );
    res.json({ sellPlan });
  } catch (error) {
    console.error('PUT /api/sell-plan error:', error);
    res.status(500).json({ error: 'Failed to save sell plan' });
  }
});

// Record transaction ledger entry for authenticated investor
app.post('/api/transactions', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const meta = resolveAuthMeta(req);
    const body = req.body || {};
    const record = await recordTransactionInSql(
      {
        uid: meta.uid,
        email: meta.verifiedEmail,
        walletAddress: typeof body.walletAddress === 'string' ? body.walletAddress : '',
        authType: meta.authType,
      },
      body
    );
    res.status(201).json({ transaction: record });
  } catch (error) {
    console.error('POST /api/transactions error:', error);
    res.status(500).json({ error: 'Failed to record transaction' });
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
    res.status(500).json({ error: 'Failed to record direct sale' });
  }
});

// Get authenticated user's MLM referrals & unclaimed balance
app.get('/api/mlm-referrals', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const data = await getUserMLMReferralsFromSql(req.user!.uid);
    res.json(data);
  } catch (error) {
    console.error('GET /api/mlm-referrals error:', error);
    res.status(500).json({ error: 'Failed to fetch MLM referrals' });
  }
});

// Record MLM referral commission entry
app.post('/api/mlm-referrals', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const meta = resolveAuthMeta(req);
    const record = await recordMLMReferralInSql(
      {
        uid: meta.uid,
        email: meta.verifiedEmail,
        authType: meta.authType,
      },
      req.body || {}
    );
    res.status(201).json({ referral: record });
  } catch (error) {
    console.error('POST /api/mlm-referrals error:', error);
    res.status(500).json({ error: 'Failed to record MLM referral' });
  }
});

// Atomically claim all unclaimed MLM referral bonuses for authenticated user
app.post('/api/mlm-referrals/claim', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const result = await claimAllMLMReferralsInSql(req.user!.uid);
    res.json(result);
  } catch (error) {
    console.error('POST /api/mlm-referrals/claim error:', error);
    res.status(500).json({ error: 'Failed to claim MLM referral bonuses' });
  }
});

// Admin-only Master Ledger & Migration Dashboard
app.get('/api/admin/dashboard', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const payload = await getAdminDashboardFromSql();
    res.json(payload);
  } catch (error) {
    console.error('GET /api/admin/dashboard error:', error);
    res.status(500).json({ error: 'Failed to load admin dashboard data' });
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
    const status = await getUserRewardsStatusFromSql(req.user!.uid);
    res.json({ status });
  } catch (error) {
    console.error('GET /api/rewards/me error:', error);
    res.status(500).json({ error: 'Failed to load user rewards status' });
  }
});

// Server-validated reward/salary/fast-track claim persisted in PostgreSQL
app.post('/api/rewards/claim', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const meta = resolveAuthMeta(req);
    const body = req.body || {};
    const claimType = body.claimType;
    if (!['first_salary', 'monthly_salary', 'royalty', 'fast_track'].includes(claimType)) {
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
        claimType,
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
  });
}

void startServer();
