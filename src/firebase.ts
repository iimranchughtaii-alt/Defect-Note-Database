import { getApps, initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export const SECTION_EMAIL_DOMAIN = 'royalfanqc.com';
export const FIREBASE_AUTH_CONSOLE_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/providers`;

export function normalizeLoginToEmail(usernameOrEmail: string): string {
  const trimmed = usernameOrEmail.trim().toLowerCase();
  if (!trimmed) return '';
  if (trimmed.includes('@')) return trimmed;
  const slug = trimmed.replace(/[^a-z0-9._-]/g, '-').replace(/^-+|-+$/g, '');
  return slug ? `${slug}@${SECTION_EMAIL_DOMAIN}` : '';
}

export function formatUsernameDisplay(emailOrUsername: string): string {
  const trimmed = emailOrUsername.trim();
  if (trimmed.toLowerCase().endsWith(`@${SECTION_EMAIL_DOMAIN}`)) {
    return trimmed.slice(0, -(SECTION_EMAIL_DOMAIN.length + 1));
  }
  return trimmed;
}

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account',
});

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signInWithUsernamePassword(
  usernameOrEmail: string,
  password: string
): Promise<User> {
  const email = normalizeLoginToEmail(usernameOrEmail);
  if (!email) {
    throw new Error('Enter a valid Username or Email.');
  }
  const result = await signInWithEmailAndPassword(auth, email, password);
  return result.user;
}

export async function createOfficeAccountWithUsernamePassword(
  usernameOrEmail: string,
  password: string
): Promise<User> {
  const email = normalizeLoginToEmail(usernameOrEmail);
  if (!email) {
    throw new Error('Enter a valid Username or Email.');
  }
  const result = await createUserWithEmailAndPassword(auth, email, password);
  return result.user;
}

export async function provisionSectionAuthAccount(
  usernameOrEmail: string,
  password: string
): Promise<{ uid: string; username: string; email: string }> {
  const email = normalizeLoginToEmail(usernameOrEmail);
  const username = formatUsernameDisplay(email);
  if (!email || !username) {
    throw new Error('Enter a valid Section Username (letters, numbers, or hyphens).');
  }

  const secondaryApp =
    getApps().find((a) => a.name === 'section-provisioner') ||
    initializeApp(firebaseConfig, 'section-provisioner');
  const secondaryAuth = getAuth(secondaryApp);

  try {
    try {
      const cred = await createUserWithEmailAndPassword(secondaryAuth, email, password);
      return { uid: cred.user.uid, username, email };
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/email-already-in-use') {
        try {
          const existingCred = await signInWithEmailAndPassword(secondaryAuth, email, password);
          return { uid: existingCred.user.uid, username, email };
        } catch {
          throw new Error(
            `Username "${username}" already exists with a different password. Use another username or enter its existing password.`
          );
        }
      }
      throw err;
    }
  } finally {
    try {
      await signOut(secondaryAuth);
    } catch {
      // Ignore secondary signout errors
    }
  }
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

export { onAuthStateChanged };
export type { User };
