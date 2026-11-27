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

function clampStr(val: string | undefined, maxLen: number): string {
  return String(val || '').trim().slice(0, maxLen);
}

export async function getOrCreateUser(input: UpsertUserInput) {
  const uid = clampStr(input.uid, 128);
  const email = clampStr(input.email, 160);
  const walletAddress = clampStr(input.walletAddress, 64);
  const referredByWallet = clampStr(input.referredByWallet, 64);
  const directSellerWallet = clampStr(input.directSellerWallet, 64);
  const authType = input.authType === 'google' ? 'google' : 'wallet';
  const fallbackName =
    authType === 'wallet' && walletAddress
      ? `Wallet ${walletAddress.slice(0, 6)}…${walletAddress.slice(-4)}`
      : 'Investor';
  const displayName = clampStr(input.displayName, 80) || fallbackName;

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
          displayName,
          email,
          walletAddress,
          referredByWallet,
          directSellerWallet,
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
