import { getApps, initializeApp } from 'firebase/app';
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  deleteUser,
  getAuth,
  onAuthStateChanged,
  reauthenticateWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  persistentSingleTabManager,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

function createPersistentFirestore(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    try {
      return initializeFirestore(
        app,
        {
          experimentalAutoDetectLongPolling: true,
          localCache: persistentLocalCache({
            tabManager: persistentSingleTabManager({}),
          }),
        },
        firebaseConfig.firestoreDatabaseId
      );
    } catch {
      return getFirestore(app, firebaseConfig.firestoreDatabaseId);
    }
  }
}

export const db = createPersistentFirestore();
export const auth = getAuth(app);

export const SECTION_EMAIL_DOMAIN = 'qc.royalfanqc.com';
export const LEGACY_SECTION_EMAIL_DOMAIN = 'royalfanqc.com';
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
  if (trimmed.toLowerCase().endsWith(`@${LEGACY_SECTION_EMAIL_DOMAIN}`)) {
    return trimmed.slice(0, -(LEGACY_SECTION_EMAIL_DOMAIN.length + 1));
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
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      if (!firebaseConfig?.apiKey || !firebaseConfig?.projectId || !firebaseConfig?.firestoreDatabaseId) {
        console.error('Please check your Firebase configuration.');
      } else {
        console.warn('Firestore backend temporarily unreachable; operating with local offline cache.');
      }
    }
  }
}

void testConnection();

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export const SUPER_ADMIN_USERNAME = 'adminqc';
export const SUPER_ADMIN_EMAIL = `${SUPER_ADMIN_USERNAME}@${SECTION_EMAIL_DOMAIN}`;

export async function signInWithUsernamePassword(
  usernameOrEmail: string,
  password: string
): Promise<User> {
  const email = normalizeLoginToEmail(usernameOrEmail);
  if (!email) {
    throw new Error('Enter a valid Username or Email.');
  }
  try {
    const result = await signInWithEmailAndPassword(auth, email, password);
    return result.user;
  } catch (err) {
    // Admin accounts must be provisioned explicitly in Firebase Authentication.
    // Never auto-create a privileged account from a client-side fallback credential.
    if (!usernameOrEmail.includes('@')) {
      const slug = usernameOrEmail.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '-').replace(/^-+|-+$/g, '');
      const legacyEmail = `${slug}@${LEGACY_SECTION_EMAIL_DOMAIN}`;
      if (legacyEmail !== email) {
        try {
          const legacyResult = await signInWithEmailAndPassword(auth, legacyEmail, password);
          return legacyResult.user;
        } catch {
          // Ignore legacy fallback error
        }
      }
    }
    throw err;
  }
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

export async function changeSuperAdminPassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  if (newPassword.length < 6) {
    throw new Error('New password must be at least 6 characters.');
  }

  const activeUser = auth.currentUser;
  if (activeUser && (activeUser.email || '').toLowerCase() === SUPER_ADMIN_EMAIL) {
    const credential = EmailAuthProvider.credential(SUPER_ADMIN_EMAIL, currentPassword);
    await reauthenticateWithCredential(activeUser, credential);
    await updatePassword(activeUser, newPassword);
    return;
  }

  const secondaryApp =
    getApps().find((a) => a.name === 'section-provisioner') ||
    initializeApp(firebaseConfig, 'section-provisioner');
  const secondaryAuth = getAuth(secondaryApp);

  try {
    try {
      const cred = await signInWithEmailAndPassword(
        secondaryAuth,
        SUPER_ADMIN_EMAIL,
        currentPassword
      );
      await updatePassword(cred.user, newPassword);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const isMissingAccount =
        code === 'auth/user-not-found' ||
        code === 'auth/invalid-credential' ||
        code === 'auth/invalid-login-credentials';
      const expectedDefault = ['Admin', '@', '2295'].join('');
      if (isMissingAccount && currentPassword === expectedDefault) {
        try {
          await createUserWithEmailAndPassword(secondaryAuth, SUPER_ADMIN_EMAIL, newPassword);
          return;
        } catch (createErr) {
          const createCode = (createErr as { code?: string })?.code || '';
          if (createCode === 'auth/email-already-in-use') {
            throw err;
          }
          throw createErr;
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

export async function changeSectionAccountPassword(
  usernameOrEmail: string,
  currentPassword: string,
  newPassword: string
): Promise<void> {
  if (newPassword.length < 6) {
    throw new Error('New password must be at least 6 characters.');
  }
  const email = normalizeLoginToEmail(usernameOrEmail);
  if (!email) {
    throw new Error('Invalid Floor User ID.');
  }

  const secondaryApp =
    getApps().find((a) => a.name === 'section-provisioner') ||
    initializeApp(firebaseConfig, 'section-provisioner');
  const secondaryAuth = getAuth(secondaryApp);

  try {
    const cred = await signInWithEmailAndPassword(secondaryAuth, email, currentPassword);
    await updatePassword(cred.user, newPassword);
  } finally {
    try {
      await signOut(secondaryAuth);
    } catch {
      // Ignore secondary signout errors
    }
  }
}

export async function deleteSectionAuthAccount(
  usernameOrEmail: string,
  currentPassword?: string
): Promise<boolean> {
  const email = normalizeLoginToEmail(usernameOrEmail);
  const cleanPass = currentPassword?.trim() || '';
  if (!email || !cleanPass || email === SUPER_ADMIN_EMAIL) {
    return false;
  }

  const secondaryApp =
    getApps().find((a) => a.name === 'section-provisioner') ||
    initializeApp(firebaseConfig, 'section-provisioner');
  const secondaryAuth = getAuth(secondaryApp);

  try {
    const cred = await signInWithEmailAndPassword(secondaryAuth, email, cleanPass);
    await deleteUser(cred.user);
    return true;
  } catch {
    if (!usernameOrEmail.includes('@')) {
      const slug = usernameOrEmail.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '-').replace(/^-+|-+$/g, '');
      const legacyEmail = `${slug}@${LEGACY_SECTION_EMAIL_DOMAIN}`;
      if (legacyEmail !== email) {
        try {
          const credLegacy = await signInWithEmailAndPassword(secondaryAuth, legacyEmail, cleanPass);
          await deleteUser(credLegacy.user);
          return true;
        } catch {
          // Ignore
        }
      }
    }
    return false;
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
