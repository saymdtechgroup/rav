import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInAnonymously, type User } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const ADMIN_EMAIL = 'Say.mdtechgroup@gmail.com';

export function isAdminUser(user: User | null | undefined): boolean {
  return Boolean(
    user &&
      user.emailVerified &&
      user.email &&
      user.email.toLowerCase() === ADMIN_EMAIL.toLowerCase()
  );
}

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });
export { signInAnonymously };

export async function getAuthHeaders(user?: User | null): Promise<Record<string, string>> {
  const activeUser = user || auth.currentUser;
  if (!activeUser) {
    throw new Error('Authentication session required.');
  }
  const idToken = await activeUser.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${idToken}`,
  };
}
