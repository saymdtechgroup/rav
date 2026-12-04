import { asc, eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import { users } from './schema.ts';

export interface UpsertUserInput {
  uid: string;
  displayName?: string;
  email?: string;
  walletAddress?: string;
  referredByWallet?: string;
  directSellerWallet?: string;
  authType?: 'wallet' | 'google';
}

const ZERO_WALLET = '0x0000000000000000000000000000000000000000';

function isNonZeroEvmWallet(addr: string): boolean {
  const clean = String(addr || '').trim();
  return /^0x[a-fA-F0-9]{40}$/.test(clean) && clean.toLowerCase() !== ZERO_WALLET;
}

function clampStr(val: string | undefined, maxLen: number): string {
  return String(val || '').trim().slice(0, maxLen);
}

/**
 * Prevents same-browser Firebase anonymous UID collisions when a user tests multiple wallets.
 * If an anonymous UID is already bound to Wallet A, Wallet B resolves cleanly to its own wallet-scoped UID.
 */
export async function resolveEffectiveOwnerUid(
  rawUid: string,
  authType: 'wallet' | 'google' = 'wallet',
  walletAddress = ''
): Promise<string> {
  const cleanUid = clampStr(rawUid, 128);
  const cleanWallet = clampStr(walletAddress, 64);
  if (authType === 'google' || !isNonZeroEvmWallet(cleanWallet)) {
    return cleanUid;
  }

  const lowerWallet = cleanWallet.toLowerCase();
  const [byUidRows, byWalletRows] = await Promise.all([
    db.select().from(users).where(eq(users.uid, cleanUid)).limit(1),
    db
      .select()
      .from(users)
      .where(sql`lower(${users.walletAddress}) = ${lowerWallet}`)
      .orderBy(asc(users.createdAt)),
  ]);

  const uidOwner = byUidRows[0];
  const existingWalletOwner =
    byWalletRows.find((u) => !u.uid.startsWith('wallet-')) || byWalletRows[0];

  if (existingWalletOwner) {
    return existingWalletOwner.uid;
  }

  if (
    uidOwner &&
    isNonZeroEvmWallet(uidOwner.walletAddress) &&
    uidOwner.walletAddress.toLowerCase() !== lowerWallet
  ) {
    return `wallet-${lowerWallet}`;
  }

  return cleanUid;
}

export async function getOrCreateUser(input: UpsertUserInput) {
  const email = clampStr(input.email, 160);
  const walletAddress = clampStr(input.walletAddress, 64);
  const referredByWallet = clampStr(input.referredByWallet, 64);
  const directSellerWallet = clampStr(input.directSellerWallet, 64);
  const authType = input.authType === 'google' ? 'google' : 'wallet';
  const uid = await resolveEffectiveOwnerUid(input.uid, authType, walletAddress);
  const fallbackName =
    authType === 'wallet' && walletAddress
      ? `Wallet ${walletAddress.slice(0, 6)}…${walletAddress.slice(-4)}`
      : 'Investor';
  const explicitName = clampStr(input.displayName, 80);
  const displayName = explicitName || fallbackName;

  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        displayName,
        email,
        walletAddress,
        referredByWallet,
        directSellerWallet,
        authType,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          displayName:
            explicitName && explicitName !== 'Investor'
              ? explicitName
              : sql`COALESCE(NULLIF(${users.displayName}, ''), ${displayName})`,
          email: email ? email : sql`${users.email}`,
          walletAddress: walletAddress ? walletAddress : sql`${users.walletAddress}`,
          referredByWallet:
            referredByWallet &&
            (!isNonZeroEvmWallet(walletAddress) ||
              referredByWallet.toLowerCase() !== walletAddress.toLowerCase())
              ? referredByWallet
              : sql`${users.referredByWallet}`,
          directSellerWallet: directSellerWallet
            ? directSellerWallet
            : sql`${users.directSellerWallet}`,
          authType,
          updatedAt: new Date(),
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Database query failed in getOrCreateUser:', error);
    throw new Error('Failed to synchronize user account. Please try again later.', {
      cause: error,
    });
  }
}

export async function getUsers() {
  try {
    return await db.select().from(users);
  } catch (error) {
    console.error('Database query failed in getUsers:', error);
    throw new Error('Failed to fetch investor accounts. Please try again later.', {
      cause: error,
    });
  }
}
