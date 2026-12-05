import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Check,
  CheckCircle2,
  ClipboardList,
  Cloud,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  GitBranch,
  Info,
  Link2,
  LogIn,
  LogOut,
  Mail,
  Monitor,
  RotateCcw,
  Settings,
  ShieldCheck,
  User,
  X,
  XCircle,
} from 'lucide-react';
import {
  INITIAL_DEFECT_NOTES,
  INITIAL_LINES,
  INITIAL_MODELS,
  INITIAL_PARTS,
  INITIAL_SECTIONS,
} from './data/seedData';
import {
  ChangeRequestProposedNote,
  ChangeRequestSpec,
  ChangeRequestType,
  DefectNote,
  PartSpec,
  ProductModel,
  ProductionLineSpec,
  ResponsibleSectionSpec,
  SavedSummarySnapshot,
  SecuritySettings,
} from './types/qc';
import { DefectNotesView } from './components/DefectNotesView';
import { SummaryView } from './components/SummaryView';
import { ValidationCatalogView } from './components/ValidationCatalogView';
import { CloudUserInfo, SettingsView } from './components/SettingsView';
import { OfflineIndicator } from './components/PWAInstallButton';
import { GitHubView } from './components/GitHubView';
import { useIsAIStudio } from './hooks/useIsAIStudio';
import { isLineEnabledForSection, sectionsOverlap } from './utils/validation';
import {
  FIREBASE_AUTH_CONSOLE_URL,
  SECTION_EMAIL_DOMAIN,
  LEGACY_SECTION_EMAIL_DOMAIN,
  SUPER_ADMIN_EMAIL,
  SUPER_ADMIN_USERNAME,
  auth,
  changeSectionAccountPassword,
  changeSuperAdminPassword,
  deleteSectionAuthAccount,
  formatUsernameDisplay,
  onAuthStateChanged,
  provisionSectionAuthAccount,
  signInWithGoogle,
  signInWithUsernamePassword,
  signOutFirebase,
} from './firebase';
import {
  CloudWorkspaceDoc,
  SectionAccountSpec,
  UserWorkspaceLink,
  addDefectNoteToCloud,
  createChangeRequestInCloud,
  createSectionAccountInCloud,
  deleteDefectNoteFromCloud,
  deleteDefectNotesBatchFromCloud,
  deleteLineFromCloud,
  deleteModelFromCloud,
  deletePartFromCloud,
  deleteSectionAccountFromCloud,
  deleteSectionFromCloud,
  deleteSnapshotFromCloud,
  ensureUserWorkspace,
  getUserWorkspaceLink,
  saveLineToCloud,
  saveModelToCloud,
  savePartToCloud,
  saveSectionToCloud,
  saveSnapshotToCloud,
  subscribeToWorkspaceBundle,
  toggleSectionAccountActiveInCloud,
  updateChangeRequestStatusInCloud,
  updateDefectNoteInCloud,
  updateSectionAccountDetailsInCloud,
  updateSectionAccountsLineEnabledInCloud,
  updateWorkspaceMembersInCloud,
  updateWorkspaceSectionInCloud,
  updateWorkspaceSecurityInCloud,
  upsertOwnerWorkspaceLink,
  verifyWorkspaceMembership,
} from './services/qcCloudSync';

type WorkspaceTab = 'defects' | 'summary' | 'validation' | 'settings' | 'github';

const STORAGE_KEYS = {
  models: 'linespec_qc_models_v7',
  parts: 'linespec_qc_parts_v7',
  sections: 'linespec_qc_sections_v7',
  lines: 'royal_fan_qc_lines_v1',
  notes: 'linespec_qc_notes_v7',
  snapshots: 'linespec_qc_snapshots_v7',
  changeRequests: 'royal_fan_qc_change_requests_v1',
  activeSection: 'royal_fan_qc_active_section_v1',
  security: 'royal_fan_qc_security_v1',
  nextSerial: 'royal_fan_qc_next_serial_v1',
  workspaceId: 'royal_fan_qc_db_workspace_id_v1',
};

const DEFAULT_SECURITY: SecuritySettings = {
  pinEnabled: true,
  editDeletePin: '1234',
  validationLockEnabled: true,
  validationPassword: '1234',
  sectionLockEnabled: false,
  sectionPassword: '1234',
  settingsLockEnabled: true,
  settingsPassword: '1234',
  lineEnabled: true,
};

function loadStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function formatDefectCode(num: number): string {
  const safe = Number.isFinite(num) && num >= 1 ? Math.floor(num) : 1;
  return String(safe).padStart(4, '0');
}

function loadInitialNotes(): DefectNote[] {
  return loadStored<DefectNote[]>(STORAGE_KEYS.notes, INITIAL_DEFECT_NOTES);
}

function loadInitialNextSerial(existingNotes: DefectNote[]): number {
  let maxExisting = 0;
  for (const n of existingNotes) {
    if (n.defectCode && /^\d+$/.test(n.defectCode)) {
      maxExisting = Math.max(maxExisting, parseInt(n.defectCode, 10));
    }
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.nextSerial);
    const parsed = raw ? parseInt(raw, 10) : 1;
    const base = Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
    return Math.max(base, maxExisting + 1);
  } catch {
    return Math.max(1, maxExisting + 1);
  }
}

const ROYAL_LOGO_SRC = '/assets/aistudio/images_c0a7cd1d.png';

function mapFirebaseAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  if (code === 'auth/operation-not-allowed') {
    return 'Email/Password sign-in is not enabled yet in Firebase Console. Enable Email/Password under Authentication → Sign-in method, then try again.';
  }
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return 'Incorrect Username or Password.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'This Username already exists. Sign in or pick another username.';
  }
  if (code === 'auth/weak-password') {
    return 'Password must be at least 6 characters.';
  }
  if (code === 'auth/invalid-email') {
    return 'Enter a valid Username (letters, numbers, or hyphens).';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many login attempts. Wait a minute and try again.';
  }
  return err instanceof Error ? err.message : 'Unable to authenticate right now.';
}

export interface AppToast {
  id: number;
  type: 'success' | 'error';
  title: string;
  message?: string;
}

export function App() {
  const isAIStudio = useIsAIStudio();
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('defects');
  const [showDevInfo, setShowDevInfo] = useState(false);
  const [toast, setToast] = useState<AppToast | null>(null);

  const notify = (title: string, message?: string, type: 'success' | 'error' = 'success') => {
    const id = Date.now();
    setToast({ id, type, title, message });
    if (type === 'success' && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(35);
      } catch {
        // Ignore vibrate restrictions
      }
    }
    window.setTimeout(() => {
      setToast((prev) => (prev && prev.id === id ? null : prev));
    }, 4500);
  };
  const [models, setModels] = useState<ProductModel[]>(() =>
    loadStored(STORAGE_KEYS.models, INITIAL_MODELS)
  );
  const [parts, setParts] = useState<PartSpec[]>(() =>
    loadStored(STORAGE_KEYS.parts, INITIAL_PARTS)
  );
  const [sections, setSections] = useState<ResponsibleSectionSpec[]>(() =>
    loadStored(STORAGE_KEYS.sections, INITIAL_SECTIONS)
  );
  const [lines, setLines] = useState<ProductionLineSpec[]>(() =>
    loadStored(STORAGE_KEYS.lines, INITIAL_LINES)
  );
  const [notes, setNotes] = useState<DefectNote[]>(() => loadInitialNotes());
  const [nextSerial, setNextSerial] = useState<number>(() =>
    loadInitialNextSerial(loadInitialNotes())
  );
  const [snapshots, setSnapshots] = useState<SavedSummarySnapshot[]>(() =>
    loadStored(STORAGE_KEYS.snapshots, [])
  );
  const [activeSection, setActiveSection] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.activeSection) ?? '';
    } catch {
      return '';
    }
  });
  const [security, setSecurity] = useState<SecuritySettings>(() => {
    const stored = loadStored<Partial<SecuritySettings>>(
      STORAGE_KEYS.security,
      DEFAULT_SECURITY
    );
    const unifiedPass =
      stored.settingsPassword ||
      stored.validationPassword ||
      stored.sectionPassword ||
      DEFAULT_SECURITY.settingsPassword;
    return {
      ...DEFAULT_SECURITY,
      ...stored,
      lineEnabled: stored.lineEnabled ?? true,
      settingsPassword: unifiedPass,
      validationPassword: unifiedPass,
      sectionPassword: unifiedPass,
    };
  });
  const [validationUnlocked, setValidationUnlocked] = useState(false);
  const [settingsUnlocked, setSettingsUnlocked] = useState(false);

  // Firebase Auth & Cloud Sync state
  const [cloudUser, setCloudUser] = useState<CloudUserInfo | null>(null);
  const [cloudWorkspace, setCloudWorkspace] = useState<CloudWorkspaceDoc | null>(null);
  const [userWorkspaceLink, setUserWorkspaceLink] = useState<UserWorkspaceLink | null>(null);
  const [sectionAccounts, setSectionAccounts] = useState<SectionAccountSpec[]>([]);
  const [changeRequests, setChangeRequests] = useState<ChangeRequestSpec[]>(() =>
    loadStored(STORAGE_KEYS.changeRequests, [])
  );
  const [cloudConnecting, setCloudConnecting] = useState(false);
  const [cloudFatalError, setCloudFatalError] = useState<Error | null>(null);
  const [showCloudModal, setShowCloudModal] = useState(false);
  const [modalUsername, setModalUsername] = useState('');
  const [modalPassword, setModalPassword] = useState('');
  const [modalShowPass, setModalShowPass] = useState(false);
  const [modalAuthError, setModalAuthError] = useState<string | null>(null);
  const [modalWorkspaceInput, setModalWorkspaceInput] = useState('');
  const [modalCloudError, setModalCloudError] = useState<string | null>(null);
  const [copiedModalId, setCopiedModalId] = useState<'ws' | 'uid' | null>(null);
  const [showResetConfirm, setShowResetConfirm] = useState(false);

  const cloudUnsubRef = useRef<(() => void) | null>(null);
  const sectionLockRef = useRef<string | null>(null);
  const latestSeedRef = useRef({
    activeSection,
    nextSerial,
    security,
    models,
    parts,
    sections,
    lines,
    notes,
    snapshots,
  });

  latestSeedRef.current = {
    activeSection,
    nextSerial,
    security,
    models,
    parts,
    sections,
    lines,
    notes,
    snapshots,
  };

  if (cloudFatalError) {
    throw cloudFatalError;
  }

  const runCloudTask = (task: () => Promise<void>) => {
    void task().catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.startsWith('{') && msg.includes('"operationType"')) {
        setCloudFatalError(err instanceof Error ? err : new Error(msg));
      } else {
        notify('Saved Locally', 'Changes saved on this device.', 'success');
      }
    });
  };

  const attachWorkspaceStream = (
    ws: CloudWorkspaceDoc,
    uid: string,
    lockedSectionName: string | null = null
  ) => {
    cloudUnsubRef.current?.();
    sectionLockRef.current = lockedSectionName;
    setCloudWorkspace(ws);
    cloudUnsubRef.current = subscribeToWorkspaceBundle(
      ws.workspaceId,
      uid,
      {
        onWorkspace: (nextWs) => {
          setCloudWorkspace(nextWs);
          if (sectionLockRef.current) {
            setActiveSection(sectionLockRef.current);
          } else {
            setActiveSection(nextWs.activeSection);
          }
          setNextSerial((prev) => Math.max(prev, nextWs.nextSerial));
          setSecurity({
            ...nextWs.security,
            validationPassword: nextWs.security.settingsPassword,
            sectionPassword: nextWs.security.settingsPassword,
          });
        },
        onModels: (list) => setModels(list),
        onParts: (list) => setParts(list),
        onSections: (list) => setSections(list),
        onLines: (list) => setLines(list),
        onNotes: (list) => setNotes(list),
        onSnapshots: (list) => setSnapshots(list),
        onSectionAccounts: (list) => setSectionAccounts(list),
        onChangeRequests: (list) => setChangeRequests(list),
        onError: (err) => setCloudFatalError(err),
      },
      { isOwner: !lockedSectionName && ws.ownerId === uid }
    );
  };

  useEffect(() => {
    let isMounted = true;
    const unsubAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      cloudUnsubRef.current?.();
      cloudUnsubRef.current = null;
      sectionLockRef.current = null;

      if (!firebaseUser) {
        if (!isMounted) return;
        setCloudUser(null);
        setCloudWorkspace(null);
        setUserWorkspaceLink(null);
        setSectionAccounts([]);
        setCloudConnecting(false);
        return;
      }

      const info: CloudUserInfo = {
        uid: firebaseUser.uid,
        email: firebaseUser.email,
        displayName: firebaseUser.displayName,
      };
      if (!isMounted) return;
      setCloudUser(info);
      setCloudConnecting(true);

      try {
        const link = await getUserWorkspaceLink(firebaseUser.uid);
        if (!isMounted) return;
        setUserWorkspaceLink(link);

        if (link?.role === 'section' && link.workspaceId) {
          const verified = await verifyWorkspaceMembership(link.workspaceId, firebaseUser.uid);
          if (!isMounted) return;
          if (!verified) {
            await signOutFirebase();
            if (!isMounted) return;
            setCloudUser(null);
            setCloudWorkspace(null);
            setUserWorkspaceLink(null);
            setSectionAccounts([]);
            setChangeRequests([]);
            sectionLockRef.current = null;
            notify(
              'Access Disabled',
              'This Section login was disabled or removed by Main Office Admin.',
              'error'
            );
            return;
          }
          setActiveSection(link.sectionName);
          attachWorkspaceStream(verified, firebaseUser.uid, link.sectionName);
          return;
        }

        if (!link) {
          const emailLower = (firebaseUser.email || '').trim().toLowerCase();
          const isProvisionedSectionEmail =
            (emailLower.endsWith(`@${SECTION_EMAIL_DOMAIN}`) ||
             emailLower.endsWith(`@${LEGACY_SECTION_EMAIL_DOMAIN}`)) &&
            emailLower !== SUPER_ADMIN_EMAIL;
          if (isProvisionedSectionEmail) {
            const ownExistingWs = await verifyWorkspaceMembership(
              firebaseUser.uid,
              firebaseUser.uid
            );
            if (!isMounted) return;
            if (!ownExistingWs) {
              await signOutFirebase();
              if (!isMounted) return;
              setCloudUser(null);
              setCloudWorkspace(null);
              setUserWorkspaceLink(null);
              setSectionAccounts([]);
              setChangeRequests([]);
              sectionLockRef.current = null;
              notify(
                'Access Removed',
                'This Section User ID was deleted or disabled by Main Office Admin.',
                'error'
              );
              return;
            }
          }
        }

        let targetWsId = '';
        try {
          targetWsId = localStorage.getItem(STORAGE_KEYS.workspaceId)?.trim() || '';
        } catch {
          targetWsId = '';
        }

        let activeWs: CloudWorkspaceDoc | null = null;
        if (targetWsId && targetWsId !== firebaseUser.uid) {
          activeWs = await verifyWorkspaceMembership(targetWsId, firebaseUser.uid);
          if (!activeWs) {
            try {
              localStorage.removeItem(STORAGE_KEYS.workspaceId);
            } catch {
              // Ignore storage errors
            }
          }
        }

        if (!activeWs) {
          activeWs = await ensureUserWorkspace(firebaseUser.uid, latestSeedRef.current);
        }

        if (!isMounted) return;
        attachWorkspaceStream(activeWs, firebaseUser.uid, null);

        if (activeWs.ownerId === firebaseUser.uid) {
          const ownerLabel = formatUsernameDisplay(
            firebaseUser.email || firebaseUser.displayName || 'office-admin'
          );
          const ownerInspector =
            ownerLabel.toLowerCase() === SUPER_ADMIN_USERNAME
              ? 'Super Admin'
              : firebaseUser.displayName?.trim() || ownerLabel;
          await upsertOwnerWorkspaceLink(
            activeWs.workspaceId,
            firebaseUser.uid,
            ownerLabel,
            ownerInspector
          );
          setUserWorkspaceLink({
            uid: firebaseUser.uid,
            workspaceId: activeWs.workspaceId,
            username: ownerLabel,
            sectionName: '',
            inspectorName: ownerInspector,
            role: 'owner',
          });
        }
      } catch (err) {
        if (!isMounted) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.startsWith('{') && msg.includes('"operationType"')) {
          setCloudFatalError(err instanceof Error ? err : new Error(msg));
        }
      } finally {
        if (isMounted) {
          setCloudConnecting(false);
        }
      }
    });

    return () => {
      isMounted = false;
      unsubAuth();
      cloudUnsubRef.current?.();
      cloudUnsubRef.current = null;
    };
  }, []);

  const handleCloudSignIn = async () => {
    setCloudConnecting(true);
    setModalCloudError(null);
    setModalAuthError(null);
    try {
      const user = await signInWithGoogle();
      setShowCloudModal(false);
      notify(
        'Cloud Sync Active',
        `Signed in as ${user.email || user.displayName || 'Google User'}.`,
        'success'
      );
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      if (code === 'auth/popup-blocked') {
        notify('Popup Blocked', 'Allow browser popups to sign in with Google.', 'error');
        return;
      }
      notify(
        'Sign-In Failed',
        err instanceof Error ? err.message : 'Unable to sign in with Google.',
        'error'
      );
    } finally {
      setCloudConnecting(false);
    }
  };

  const handleUsernameSignIn = async (
    username: string,
    password: string
  ): Promise<string | null> => {
    setCloudConnecting(true);
    setModalAuthError(null);
    try {
      const user = await signInWithUsernamePassword(username, password);
      setShowCloudModal(false);
      setModalUsername('');
      setModalPassword('');
      notify(
        'Cloud Sync Active',
        `Signed in as ${formatUsernameDisplay(user.email || username)}.`,
        'success'
      );
      return null;
    } catch (err) {
      const msg = mapFirebaseAuthError(err);
      setModalAuthError(msg);
      return msg;
    } finally {
      setCloudConnecting(false);
    }
  };

  const handleCreateSectionAccount = async (
    username: string,
    password: string,
    sectionName: string,
    inspectorName: string,
    lineEnabled = true
  ): Promise<string | null> => {
    if (!cloudUser || !cloudWorkspace || cloudWorkspace.ownerId !== cloudUser.uid) {
      return 'Only Main Office Admin can create section logins.';
    }
    const cleanInspector = inspectorName.trim();
    if (cleanInspector.length < 2) {
      return 'Enter Inspector Name (at least 2 characters).';
    }
    setCloudConnecting(true);
    try {
      const cred = await provisionSectionAuthAccount(username, password);
      await createSectionAccountInCloud(cloudWorkspace, cloudUser.uid, {
        ...cred,
        sectionName: sectionName.trim(),
        inspectorName: cleanInspector,
        accessPassword: password,
        lineEnabled,
      });
      notify(
        'Section Login Created',
        `${cleanInspector} (@${cred.username}) assigned to "${sectionName.trim()}".`,
        'success'
      );
      return null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.startsWith('{') && msg.includes('"operationType"')) {
        setCloudFatalError(err instanceof Error ? err : new Error(msg));
        return 'Permission error while creating section login.';
      }
      return mapFirebaseAuthError(err);
    } finally {
      setCloudConnecting(false);
    }
  };

  const handleUpdateSectionAccountsLineEnabled = async (
    accountIds: string[],
    lineEnabled: boolean
  ): Promise<void> => {
    if (!cloudUser || !cloudWorkspace || cloudWorkspace.ownerId !== cloudUser.uid) {
      notify('Owner Required', 'Only Main Office Admin can update section line settings.', 'error');
      return;
    }
    setCloudConnecting(true);
    try {
      await updateSectionAccountsLineEnabledInCloud(cloudWorkspace, accountIds, lineEnabled);
      notify(
        lineEnabled ? 'Section Line Enabled' : 'Section Line Disabled',
        lineEnabled
          ? 'Line field is enabled for the selected section login.'
          : 'Line field is disabled for the selected section login.',
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.startsWith('{') && msg.includes('"operationType"')) {
        setCloudFatalError(err instanceof Error ? err : new Error(msg));
      }
    } finally {
      setCloudConnecting(false);
    }
  };

  const handleUpdateSectionAccount = async (
    accountId: string,
    updates: { sectionName?: string; inspectorName?: string }
  ): Promise<string | null> => {
    if (!cloudUser || !cloudWorkspace || cloudWorkspace.ownerId !== cloudUser.uid) {
      return 'Only Main Office Admin can edit section accounts.';
    }
    setCloudConnecting(true);
    try {
      await updateSectionAccountDetailsInCloud(cloudWorkspace, accountId, updates);
      notify('User Updated', 'Inspector and section details synced to cloud.', 'success');
      return null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.startsWith('{') && msg.includes('"operationType"')) {
        setCloudFatalError(err instanceof Error ? err : new Error(msg));
        return 'Permission error while updating section account.';
      }
      return msg || 'Unable to update user right now.';
    } finally {
      setCloudConnecting(false);
    }
  };

  const handleChangeSectionAccountPassword = async (
    accountId: string,
    currentPassword: string,
    newPassword: string
  ): Promise<string | null> => {
    if (!cloudUser || !cloudWorkspace || cloudWorkspace.ownerId !== cloudUser.uid) {
      return 'Only Main Office Admin can change Floor User passwords.';
    }
    const targetAcc = sectionAccounts.find((a) => a.id === accountId);
    if (!targetAcc) {
      return 'Floor User account not found.';
    }
    if (newPassword.length < 6) {
      return 'New password must be at least 6 characters.';
    }
    setCloudConnecting(true);
    try {
      await changeSectionAccountPassword(
        targetAcc.email || targetAcc.username,
        currentPassword,
        newPassword
      );
      await updateSectionAccountDetailsInCloud(cloudWorkspace, accountId, {
        accessPassword: newPassword,
      });
      notify(
        'Floor User Password Updated',
        `New password saved for ${targetAcc.inspectorName || targetAcc.username} (@${targetAcc.username}).`,
        'success'
      );
      return null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.startsWith('{') && msg.includes('"operationType"')) {
        setCloudFatalError(err instanceof Error ? err : new Error(msg));
        return 'Permission error while saving updated password.';
      }
      const code = (err as { code?: string })?.code || '';
      if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/invalid-login-credentials'
      ) {
        return 'Current password is incorrect for this Floor User ID.';
      }
      return mapFirebaseAuthError(err);
    } finally {
      setCloudConnecting(false);
    }
  };

  const handleChangeSuperAdminPassword = async (
    currentPassword: string,
    newPassword: string
  ): Promise<string | null> => {
    if (isSectionUser) {
      return 'Only Main Office Admin can change Super Admin password.';
    }
    if (newPassword.length < 6) {
      return 'New password must be at least 6 characters.';
    }
    setCloudConnecting(true);
    try {
      await changeSuperAdminPassword(currentPassword, newPassword);
      notify(
        'Super Admin Password Updated',
        'Use your new password next time you sign in as adminqc.',
        'success'
      );
      return null;
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/invalid-login-credentials'
      ) {
        return 'Current Super Admin password is incorrect.';
      }
      return mapFirebaseAuthError(err);
    } finally {
      setCloudConnecting(false);
    }
  };

  const handleRenameSection = async (
    oldName: string,
    newName: string
  ): Promise<string | null> => {
    if (isSectionUser) {
      return 'Only Admin can edit sections.';
    }
    const cleanOld = oldName.trim();
    const cleanNew = newName.trim();
    if (!cleanOld || !cleanNew) {
      return 'Enter a valid Section Name.';
    }

    const oldLower = cleanOld.toLowerCase();
    const replaceSectionList = (list?: string[]): { changed: boolean; next: string[] } => {
      if (!Array.isArray(list) || list.length === 0) {
        return { changed: false, next: [] };
      }
      let changed = false;
      const seen = new Set<string>();
      const out: string[] = [];
      for (const raw of list) {
        const t = raw.trim();
        if (!t) continue;
        const replaced = t.toLowerCase() === oldLower ? cleanNew : t;
        if (replaced !== t) changed = true;
        const key = replaced.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          out.push(replaced);
        }
      }
      return { changed, next: out };
    };

    const nowIso = new Date().toISOString();
    const updatedLines: ProductionLineSpec[] = [];
    const nextLines = lines.map((ln) => {
      const res = replaceSectionList(ln.sectionNames);
      if (!res.changed) return ln;
      const nextLn = { ...ln, sectionNames: res.next, updatedAt: nowIso };
      updatedLines.push(nextLn);
      return nextLn;
    });
    if (updatedLines.length > 0) setLines(nextLines);

    const updatedModels: ProductModel[] = [];
    const nextModels = models.map((m) => {
      const res = replaceSectionList(m.sectionNames);
      if (!res.changed) return m;
      const nextM = { ...m, sectionNames: res.next, updatedAt: nowIso };
      updatedModels.push(nextM);
      return nextM;
    });
    if (updatedModels.length > 0) setModels(nextModels);

    const updatedParts: PartSpec[] = [];
    const nextParts = parts.map((p) => {
      const res = replaceSectionList(p.sectionNames);
      if (!res.changed) return p;
      const nextP = { ...p, sectionNames: res.next, updatedAt: nowIso };
      updatedParts.push(nextP);
      return nextP;
    });
    if (updatedParts.length > 0) setParts(nextParts);

    const updatedSections: ResponsibleSectionSpec[] = [];
    const nextSections = sections.map((s) => {
      const res = replaceSectionList(s.sectionNames);
      if (!res.changed) return s;
      const nextS = { ...s, sectionNames: res.next, updatedAt: nowIso };
      updatedSections.push(nextS);
      return nextS;
    });
    if (updatedSections.length > 0) setSections(nextSections);

    const updatedNotes: DefectNote[] = [];
    const nextNotes = notes.map((n) => {
      if ((n.sectionName ?? '').trim().toLowerCase() !== oldLower) return n;
      const nextN = { ...n, sectionName: cleanNew };
      updatedNotes.push(nextN);
      return nextN;
    });
    if (updatedNotes.length > 0) setNotes(nextNotes);

    if (activeSection.trim().toLowerCase() === oldLower) {
      handleChangeActiveSection(cleanNew);
    }

    if (cloudUser && cloudWorkspace && cloudWorkspace.ownerId === cloudUser.uid) {
      setCloudConnecting(true);
      try {
        const matchingAccounts = sectionAccounts.filter(
          (a) => a.sectionName.trim().toLowerCase() === oldLower
        );
        for (const acc of matchingAccounts) {
          await updateSectionAccountDetailsInCloud(cloudWorkspace, acc.id, {
            sectionName: cleanNew,
          });
        }
        for (const ln of updatedLines) {
          await saveLineToCloud(cloudWorkspace, cloudUser.uid, ln);
        }
        for (const m of updatedModels) {
          await saveModelToCloud(cloudWorkspace, cloudUser.uid, m);
        }
        for (const p of updatedParts) {
          await savePartToCloud(cloudWorkspace, cloudUser.uid, p);
        }
        for (const s of updatedSections) {
          await saveSectionToCloud(cloudWorkspace, cloudUser.uid, s);
        }
        for (const n of updatedNotes) {
          await updateDefectNoteInCloud(cloudWorkspace, n.id, n);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.startsWith('{') && msg.includes('"operationType"')) {
          setCloudFatalError(err instanceof Error ? err : new Error(msg));
          return 'Permission error while renaming section.';
        }
        return msg || 'Unable to rename section in cloud.';
      } finally {
        setCloudConnecting(false);
      }
    }

    notify('Section Updated', `"${cleanOld}" updated to "${cleanNew}".`, 'success');
    return null;
  };

  const handleDeleteSection = async (sectionName: string): Promise<string | null> => {
    if (isSectionUser) {
      return 'Only Admin can delete sections.';
    }
    const cleanTarget = sectionName.trim();
    if (!cleanTarget) {
      return 'Invalid Section Name.';
    }
    const targetLower = cleanTarget.toLowerCase();

    const stripSection = (
      list?: string[]
    ): { changed: boolean; becameEmpty: boolean; next: string[] } => {
      if (!Array.isArray(list) || list.length === 0) {
        return { changed: false, becameEmpty: false, next: [] };
      }
      const hadTarget = list.some((s) => s.trim().toLowerCase() === targetLower);
      if (!hadTarget) {
        return { changed: false, becameEmpty: false, next: list };
      }
      const next = list.filter((s) => s.trim().toLowerCase() !== targetLower);
      return { changed: true, becameEmpty: next.length === 0, next };
    };

    const nowIso = new Date().toISOString();
    const linesToDelete: ProductionLineSpec[] = [];
    const linesToUpdate: ProductionLineSpec[] = [];
    const nextLines: ProductionLineSpec[] = [];
    for (const ln of lines) {
      const res = stripSection(ln.sectionNames);
      if (!res.changed) {
        nextLines.push(ln);
      } else if (res.becameEmpty) {
        linesToDelete.push(ln);
      } else {
        const updated = { ...ln, sectionNames: res.next, updatedAt: nowIso };
        linesToUpdate.push(updated);
        nextLines.push(updated);
      }
    }
    if (linesToDelete.length > 0 || linesToUpdate.length > 0) {
      setLines(nextLines);
    }

    const modelsToUpdate: ProductModel[] = [];
    const nextModels = models.map((m) => {
      const res = stripSection(m.sectionNames);
      if (!res.changed) return m;
      const updated = { ...m, sectionNames: res.next, updatedAt: nowIso };
      modelsToUpdate.push(updated);
      return updated;
    });
    if (modelsToUpdate.length > 0) setModels(nextModels);

    const partsToUpdate: PartSpec[] = [];
    const nextParts = parts.map((p) => {
      const res = stripSection(p.sectionNames);
      if (!res.changed) return p;
      const updated = { ...p, sectionNames: res.next, updatedAt: nowIso };
      partsToUpdate.push(updated);
      return updated;
    });
    if (partsToUpdate.length > 0) setParts(nextParts);

    const sectionsToUpdate: ResponsibleSectionSpec[] = [];
    const nextSections = sections.map((s) => {
      const res = stripSection(s.sectionNames);
      if (!res.changed) return s;
      const updated = { ...s, sectionNames: res.next, updatedAt: nowIso };
      sectionsToUpdate.push(updated);
      return updated;
    });
    if (sectionsToUpdate.length > 0) setSections(nextSections);

    if (activeSection.trim().toLowerCase() === targetLower) {
      handleChangeActiveSection('');
    }

    const matchingAccounts = sectionAccounts.filter(
      (a) => a.sectionName.trim().toLowerCase() === targetLower
    );
    if (matchingAccounts.length > 0) {
      setSectionAccounts((prev) =>
        prev.filter((a) => a.sectionName.trim().toLowerCase() !== targetLower)
      );
    }

    if (cloudUser && cloudWorkspace && cloudWorkspace.ownerId === cloudUser.uid) {
      setCloudConnecting(true);
      try {
        let runningMembers = [...cloudWorkspace.memberUids];
        for (const acc of matchingAccounts) {
          await deleteSectionAuthAccount(acc.email || acc.username, acc.accessPassword);
          await deleteSectionAccountFromCloud(
            { ...cloudWorkspace, memberUids: runningMembers },
            cloudUser.uid,
            acc.id,
            true
          );
          runningMembers = runningMembers.filter((m) => m !== acc.id);
        }
        const syncedWs: CloudWorkspaceDoc = {
          ...cloudWorkspace,
          memberUids: runningMembers,
        };
        if (matchingAccounts.length > 0) {
          await updateWorkspaceMembersInCloud(syncedWs, cloudUser.uid, runningMembers);
        }
        for (const ln of linesToDelete) {
          await deleteLineFromCloud(syncedWs, ln.id);
        }
        for (const ln of linesToUpdate) {
          await saveLineToCloud(syncedWs, cloudUser.uid, ln);
        }
        for (const m of modelsToUpdate) {
          await saveModelToCloud(syncedWs, cloudUser.uid, m);
        }
        for (const p of partsToUpdate) {
          await savePartToCloud(syncedWs, cloudUser.uid, p);
        }
        for (const s of sectionsToUpdate) {
          await saveSectionToCloud(syncedWs, cloudUser.uid, s);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.startsWith('{') && msg.includes('"operationType"')) {
          setCloudFatalError(err instanceof Error ? err : new Error(msg));
          return 'Permission error while deleting section.';
        }
        return msg || 'Unable to delete section in cloud.';
      } finally {
        setCloudConnecting(false);
      }
    }

    notify(
      'Section Deleted',
      matchingAccounts.length > 0
        ? `"${cleanTarget}" and ${matchingAccounts.length} linked User ID(s) removed.`
        : `"${cleanTarget}" removed from Sections.`,
      'success'
    );
    return null;
  };

  const handleToggleSectionAccount = async (
    accountId: string,
    active: boolean
  ): Promise<void> => {
    if (!cloudUser || !cloudWorkspace || cloudWorkspace.ownerId !== cloudUser.uid) {
      notify('Owner Required', 'Only Main Office Admin can manage section logins.', 'error');
      return;
    }
    setCloudConnecting(true);
    try {
      await toggleSectionAccountActiveInCloud(cloudWorkspace, cloudUser.uid, accountId, active);
      notify(
        active ? 'Section Login Enabled' : 'Section Login Disabled',
        active
          ? 'Operator can sign in and sync entries again.'
          : 'Operator login has been blocked.',
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.startsWith('{') && msg.includes('"operationType"')) {
        setCloudFatalError(err instanceof Error ? err : new Error(msg));
      }
    } finally {
      setCloudConnecting(false);
    }
  };

  const handleDeleteSectionAccount = async (accountId: string): Promise<void> => {
    if (!cloudUser || !cloudWorkspace || cloudWorkspace.ownerId !== cloudUser.uid) {
      notify('Owner Required', 'Only Main Office Admin can remove section logins.', 'error');
      return;
    }
    const targetAcc = sectionAccounts.find((a) => a.id === accountId);
    setSectionAccounts((prev) => prev.filter((a) => a.id !== accountId));
    setCloudConnecting(true);
    try {
      if (targetAcc) {
        await deleteSectionAuthAccount(targetAcc.email || targetAcc.username, targetAcc.accessPassword);
      }
      await deleteSectionAccountFromCloud(cloudWorkspace, cloudUser.uid, accountId);
      notify('Section Login Removed', 'User ID permanently deleted.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.startsWith('{') && msg.includes('"operationType"')) {
        setCloudFatalError(err instanceof Error ? err : new Error(msg));
      }
    } finally {
      setCloudConnecting(false);
    }
  };

  const handleDeleteAllSectionAccounts = async (): Promise<void> => {
    if (!cloudUser || !cloudWorkspace || cloudWorkspace.ownerId !== cloudUser.uid) {
      notify('Owner Required', 'Only Main Office Admin can remove user logins.', 'error');
      return;
    }
    const accountsToDelete = sectionAccounts.filter(
      (a) => a.id !== cloudUser.uid
    );
    if (accountsToDelete.length === 0) {
      notify('No Users Found', 'No subordinate user accounts to delete.', 'success');
      return;
    }
    setCloudConnecting(true);
    try {
      for (const acc of accountsToDelete) {
        try {
          await deleteSectionAuthAccount(acc.email || acc.username, acc.accessPassword);
        } catch {}
        await deleteSectionAccountFromCloud(cloudWorkspace, cloudUser.uid, acc.id);
      }
      setSectionAccounts((prev) =>
        prev.filter((a) => a.id === cloudUser.uid)
      );
      notify(
        'All Users Deleted',
        `Successfully removed ${accountsToDelete.length} subordinate user accounts (excluding super user).`,
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      notify('Deletion Error', msg, 'error');
    } finally {
      setCloudConnecting(false);
    }
  };

  const handleCloudSignOut = async () => {
    const wasSectionUser = userWorkspaceLink?.role === 'section';
    setCloudConnecting(true);
    try {
      cloudUnsubRef.current?.();
      cloudUnsubRef.current = null;
      sectionLockRef.current = null;
      await signOutFirebase();
      setCloudUser(null);
      setCloudWorkspace(null);
      setUserWorkspaceLink(null);
      setSectionAccounts([]);
      setChangeRequests([]);
      if (wasSectionUser) {
        setActiveTab('defects');
        setShowCloudModal(true);
      }
      notify('Signed Out', 'Switched to local device cache.', 'success');
    } catch {
      notify('Sign-Out Error', 'Unable to sign out right now.', 'error');
    } finally {
      setCloudConnecting(false);
    }
  };

  const handleConnectWorkspace = async (targetWorkspaceId: string): Promise<boolean> => {
    if (!cloudUser) return false;
    const cleanTarget = targetWorkspaceId.trim();
    if (!cleanTarget) return false;
    setCloudConnecting(true);
    try {
      const verified = await verifyWorkspaceMembership(cleanTarget, cloudUser.uid);
      if (!verified) {
        return false;
      }
      try {
        localStorage.setItem(STORAGE_KEYS.workspaceId, verified.workspaceId);
      } catch {
        // Ignore storage errors
      }
      attachWorkspaceStream(verified, cloudUser.uid, null);
      notify(
        'Connected to Office PC',
        `Live sync linked to workspace ${verified.workspaceId}.`,
        'success'
      );
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.startsWith('{') && msg.includes('"operationType"')) {
        setCloudFatalError(err instanceof Error ? err : new Error(msg));
      }
      return false;
    } finally {
      setCloudConnecting(false);
    }
  };

  const handleUseOwnWorkspace = async () => {
    if (!cloudUser) return;
    setCloudConnecting(true);
    try {
      try {
        localStorage.removeItem(STORAGE_KEYS.workspaceId);
      } catch {
        // Ignore storage errors
      }
      const ownWs = await ensureUserWorkspace(cloudUser.uid, latestSeedRef.current);
      attachWorkspaceStream(ownWs, cloudUser.uid, null);
      notify('Own Workspace Active', 'Switched back to your own cloud database.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.startsWith('{') && msg.includes('"operationType"')) {
        setCloudFatalError(err instanceof Error ? err : new Error(msg));
      }
    } finally {
      setCloudConnecting(false);
    }
  };

  const handleUpdateWorkspaceMembers = async (memberUids: string[]): Promise<boolean> => {
    if (!cloudUser || !cloudWorkspace) return false;
    if (cloudWorkspace.ownerId !== cloudUser.uid) {
      notify('Owner Required', 'Only the Workspace Owner can manage floor devices.', 'error');
      return false;
    }
    setCloudConnecting(true);
    try {
      await updateWorkspaceMembersInCloud(cloudWorkspace, cloudUser.uid, memberUids);
      notify('Floor Devices Updated', 'Authorized device list synced to cloud.', 'success');
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.startsWith('{') && msg.includes('"operationType"')) {
        setCloudFatalError(err instanceof Error ? err : new Error(msg));
      }
      return false;
    } finally {
      setCloudConnecting(false);
    }
  };

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.models, JSON.stringify(models));
  }, [models]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.parts, JSON.stringify(parts));
  }, [parts]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.sections, JSON.stringify(sections));
  }, [sections]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.lines, JSON.stringify(lines));
  }, [lines]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.notes, JSON.stringify(notes));
  }, [notes]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.snapshots, JSON.stringify(snapshots));
  }, [snapshots]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.changeRequests, JSON.stringify(changeRequests));
  }, [changeRequests]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.activeSection, activeSection);
    } catch {
      // Ignore storage errors
    }
  }, [activeSection]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.security, JSON.stringify(security));
  }, [security]);

  const handleUpdateSecurity = (next: SecuritySettings) => {
    const unifiedPass =
      next.settingsPassword ||
      next.validationPassword ||
      next.sectionPassword ||
      security.settingsPassword;
    const merged: SecuritySettings = {
      ...next,
      settingsPassword: unifiedPass,
      validationPassword: unifiedPass,
      sectionPassword: unifiedPass,
    };
    setSecurity(merged);
    if (cloudUser && cloudWorkspace) {
      if (cloudWorkspace.ownerId === cloudUser.uid) {
        runCloudTask(() => updateWorkspaceSecurityInCloud(cloudWorkspace, merged));
      } else {
        notify(
          'Office PC Owner Only',
          'Only the Office PC Owner can update cloud security locks.',
          'error'
        );
      }
    }
  };

  const handleChangeActiveSection = (name: string) => {
    if (userWorkspaceLink?.role === 'section') {
      notify(
        'Section Locked',
        `Your account is assigned to "${userWorkspaceLink.sectionName}" by Main Office Admin.`,
        'error'
      );
      return;
    }
    setActiveSection(name);
    if (cloudUser && cloudWorkspace) {
      if (cloudWorkspace.ownerId === cloudUser.uid) {
        runCloudTask(() => updateWorkspaceSectionInCloud(cloudWorkspace, name));
      } else {
        notify(
          'Office PC Owner Only',
          'Only the Office PC Owner can update the cloud Section Name.',
          'error'
        );
      }
    }
  };

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.nextSerial, String(nextSerial));
    } catch {
      // Ignore storage errors
    }
  }, [nextSerial]);

  const isSectionUser = userWorkspaceLink?.role === 'section';

  const activeSectionAccount = useMemo(() => {
    if (!isSectionUser) return null;
    return (
      sectionAccounts.find((a) => a.id === cloudUser?.uid) ||
      sectionAccounts.find(
        (a) =>
          a.sectionName.trim().toLowerCase() ===
          userWorkspaceLink.sectionName.trim().toLowerCase()
      ) ||
      null
    );
  }, [isSectionUser, sectionAccounts, cloudUser, userWorkspaceLink]);

  const currentUsername = useMemo(() => {
    if (userWorkspaceLink?.username?.trim()) return userWorkspaceLink.username.trim();
    if (cloudUser?.email) return formatUsernameDisplay(cloudUser.email);
    return isSectionUser ? 'floor-user' : 'admin';
  }, [userWorkspaceLink, cloudUser, isSectionUser]);

  const currentInspectorName = useMemo(() => {
    if (userWorkspaceLink?.inspectorName?.trim()) {
      return userWorkspaceLink.inspectorName.trim();
    }
    if (activeSectionAccount?.inspectorName?.trim()) {
      return activeSectionAccount.inspectorName.trim();
    }
    if (currentUsername.toLowerCase() === SUPER_ADMIN_USERNAME) {
      return 'Super Admin';
    }
    if (cloudUser?.displayName?.trim()) {
      return cloudUser.displayName.trim();
    }
    return isSectionUser ? currentUsername : 'Office Admin';
  }, [userWorkspaceLink, activeSectionAccount, currentUsername, cloudUser, isSectionUser]);

  const handleAddNote = (newNote: DefectNote) => {
    const assignedCode = newNote.defectCode?.trim() || undefined;
    const enforcedSection = isSectionUser
      ? activeSection.trim() || userWorkspaceLink?.sectionName?.trim() || newNote.sectionName
      : newNote.sectionName;
    const noteWithCode: DefectNote = {
      ...newNote,
      sectionName: enforcedSection,
      defectCode: assignedCode,
      enteredByInspector: currentInspectorName,
      enteredByUsername: currentUsername,
      ...(cloudUser?.uid ? { enteredByUid: cloudUser.uid } : {}),
    };
    setNotes((prev) => [noteWithCode, ...prev]);

    let nextSerialAfter: number | undefined;
    if (assignedCode) {
      const numericCode = parseInt(assignedCode, 10);
      if (Number.isFinite(numericCode)) {
        nextSerialAfter = Math.max(nextSerial + 1, numericCode + 1);
        setNextSerial((prev) => Math.max(prev + 1, numericCode + 1));
      }
    }

    if (cloudUser && cloudWorkspace) {
      runCloudTask(() =>
        addDefectNoteToCloud(cloudWorkspace, cloudUser.uid, noteWithCode, nextSerialAfter)
      );
    }
  };

  const handleUpdateNote = (id: string, patch: Partial<DefectNote>) => {
    if (isSectionUser) {
      notify(
        'Approval Required',
        'Floor users cannot edit entries directly. Submit an Edit Request for Admin approval.',
        'error'
      );
      return;
    }
    const existing = notes.find((n) => n.id === id);
    const isDifferentEditor = existing
      ? Boolean(
          (existing.enteredByUid && cloudUser?.uid && existing.enteredByUid !== cloudUser.uid) ||
            (existing.enteredByInspector &&
              existing.enteredByInspector.trim().toLowerCase() !==
                currentInspectorName.trim().toLowerCase())
        )
      : false;
    const revisionMeta: Partial<DefectNote> = isDifferentEditor
      ? {
          revisedByInspector: currentInspectorName,
          ...(cloudUser?.uid ? { revisedByUid: cloudUser.uid } : {}),
          revisedAt: new Date().toISOString(),
        }
      : {};
    const merged = existing ? { ...existing, ...patch, ...revisionMeta } : null;
    setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, ...patch, ...revisionMeta } : n)));
    if (cloudUser && cloudWorkspace && merged) {
      runCloudTask(() => updateDefectNoteInCloud(cloudWorkspace, id, merged));
    }
  };

  const handleDeleteNote = (id: string) => {
    if (isSectionUser) {
      notify(
        'Approval Required',
        'Floor users cannot delete entries directly. Submit a Delete Request for Admin approval.',
        'error'
      );
      return;
    }
    setNotes((prev) => prev.filter((n) => n.id !== id));
    if (cloudUser && cloudWorkspace) {
      runCloudTask(() => deleteDefectNoteFromCloud(cloudWorkspace, id));
    }
  };

  const handleDeleteNotes = (ids: string[]) => {
    if (isSectionUser) {
      notify(
        'Approval Required',
        'Floor users cannot delete entries directly. Submit a Delete Request for Admin approval.',
        'error'
      );
      return;
    }
    const idSet = new Set(ids);
    setNotes((prev) => prev.filter((n) => !idSet.has(n.id)));
    if (cloudUser && cloudWorkspace && ids.length > 0) {
      runCloudTask(() => deleteDefectNotesBatchFromCloud(cloudWorkspace, ids));
    }
  };

  const handleSubmitChangeRequest = async (payload: {
    noteId: string;
    requestType: ChangeRequestType;
    reason: string;
    proposedNote?: ChangeRequestProposedNote;
  }): Promise<string | null> => {
    const targetNote = notes.find((n) => n.id === payload.noteId);
    if (!targetNote) {
      return 'Target entry was not found.';
    }
    const nowIso = new Date().toISOString();
    const req: ChangeRequestSpec = {
      id: `creq-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      noteId: targetNote.id,
      requestType: payload.requestType,
      status: 'pending',
      sectionName:
        activeSection.trim() ||
        userWorkspaceLink?.sectionName?.trim() ||
        targetNote.sectionName ||
        '',
      requestedByUid: cloudUser?.uid || 'floor-user',
      requestedByUsername: currentUsername,
      requestedByInspector: currentInspectorName,
      reason: payload.reason.trim(),
      ...(payload.requestType === 'edit' && payload.proposedNote
        ? { proposedNote: payload.proposedNote }
        : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    setChangeRequests((prev) => [req, ...prev]);
    if (cloudUser && cloudWorkspace) {
      try {
        await createChangeRequestInCloud(cloudWorkspace, cloudUser.uid, req);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.startsWith('{') && msg.includes('"operationType"')) {
          setCloudFatalError(err instanceof Error ? err : new Error(msg));
        }
        return 'Unable to submit request right now.';
      }
    }
    notify(
      payload.requestType === 'edit' ? 'Edit Request Sent' : 'Delete Request Sent',
      'Submitted to Main Office Admin for approval.',
      'success'
    );
    return null;
  };

  const handleApproveChangeRequest = async (requestId: string): Promise<void> => {
    if (isSectionUser) {
      notify('Admin Access Required', 'Only Admin can approve change requests.', 'error');
      return;
    }
    const req = changeRequests.find((r) => r.id === requestId);
    if (!req || req.status !== 'pending') return;
    const nowIso = new Date().toISOString();

    if (req.requestType === 'edit' && req.proposedNote) {
      const existing = notes.find((n) => n.id === req.noteId);
      if (existing) {
        const isDifferentUser = Boolean(
          (existing.enteredByUid && req.requestedByUid && existing.enteredByUid !== req.requestedByUid) ||
            (existing.enteredByInspector &&
              existing.enteredByInspector.trim().toLowerCase() !==
                req.requestedByInspector.trim().toLowerCase())
        );
        const mergedNote: DefectNote = {
          ...existing,
          defectCode: req.proposedNote.defectCode || undefined,
          inspectionDate: req.proposedNote.inspectionDate,
          sectionName: req.proposedNote.sectionName,
          line: req.proposedNote.line || undefined,
          modelId: req.proposedNote.modelId,
          partId: req.proposedNote.partId,
          stage: req.proposedNote.stage,
          disposition: req.proposedNote.disposition,
          affectedQty: req.proposedNote.affectedQty,
          dispositionReason: req.proposedNote.dispositionReason,
          responsibleSection: req.proposedNote.responsibleSection,
          ...(isDifferentUser
            ? {
                revisedByInspector: req.requestedByInspector,
                revisedByUid: req.requestedByUid,
                revisedAt: nowIso,
              }
            : {}),
        };
        setNotes((prev) => prev.map((n) => (n.id === existing.id ? mergedNote : n)));
        if (cloudUser && cloudWorkspace) {
          runCloudTask(() => updateDefectNoteInCloud(cloudWorkspace, existing.id, mergedNote));
        }
      }
    } else if (req.requestType === 'delete') {
      setNotes((prev) => prev.filter((n) => n.id !== req.noteId));
      if (cloudUser && cloudWorkspace) {
        runCloudTask(() => deleteDefectNoteFromCloud(cloudWorkspace, req.noteId));
      }
    }

    setChangeRequests((prev) =>
      prev.map((r) =>
        r.id === requestId
          ? {
              ...r,
              status: 'approved',
              reviewedBy: currentInspectorName,
              reviewedAt: nowIso,
              updatedAt: nowIso,
            }
          : r
      )
    );
    if (cloudUser && cloudWorkspace) {
      runCloudTask(() =>
        updateChangeRequestStatusInCloud(
          cloudWorkspace,
          currentInspectorName,
          requestId,
          'approved'
        )
      );
    }
    notify(
      'Request Approved',
      req.requestType === 'edit'
        ? `Entry updated (${req.requestedByInspector}).`
        : 'Entry deleted after admin approval.',
      'success'
    );
  };

  const handleRejectChangeRequest = async (
    requestId: string,
    reviewNote?: string
  ): Promise<void> => {
    if (isSectionUser) {
      notify('Admin Access Required', 'Only Admin can reject change requests.', 'error');
      return;
    }
    const req = changeRequests.find((r) => r.id === requestId);
    if (!req || req.status !== 'pending') return;
    const nowIso = new Date().toISOString();

    setChangeRequests((prev) =>
      prev.map((r) =>
        r.id === requestId
          ? {
              ...r,
              status: 'rejected',
              reviewedBy: currentInspectorName,
              reviewedAt: nowIso,
              ...(reviewNote ? { reviewNote: reviewNote.trim() } : {}),
              updatedAt: nowIso,
            }
          : r
      )
    );
    if (cloudUser && cloudWorkspace) {
      runCloudTask(() =>
        updateChangeRequestStatusInCloud(
          cloudWorkspace,
          currentInspectorName,
          requestId,
          'rejected',
          reviewNote
        )
      );
    }
    notify('Request Rejected', 'Floor user change request was declined.', 'success');
  };

  const handleSaveModel = (model: ProductModel) => {
    if (isSectionUser) {
      notify(
        'Admin Access Required',
        'Floor users cannot add or edit Models.',
        'error'
      );
      return;
    }
    setModels((prev) => {
      const exists = prev.some((m) => m.id === model.id);
      if (exists) return prev.map((m) => (m.id === model.id ? model : m));
      return [model, ...prev];
    });
    const partsToSync: PartSpec[] = [];
    // Automatically link Parts whose section scope overlaps with this Model
    setParts((prev) =>
      prev.map((p) => {
        const shouldLink = sectionsOverlap(model.sectionNames, p.sectionNames);
        const alreadyLinked = p.compatibleModelIds.includes(model.id);
        if (shouldLink === alreadyLinked) {
          return p;
        }
        const nextCompat = shouldLink
          ? [...p.compatibleModelIds, model.id]
          : p.compatibleModelIds.filter((id) => id !== model.id);
        const updated: PartSpec = {
          ...p,
          compatibleModelIds: nextCompat,
          allowedDispositions: ['Rejected', 'Rework'],
          updatedAt: new Date().toISOString(),
        };
        partsToSync.push(updated);
        return updated;
      })
    );
    if (cloudUser && cloudWorkspace) {
      runCloudTask(async () => {
        await saveModelToCloud(cloudWorkspace, cloudUser.uid, model);
        for (const p of partsToSync) {
          await savePartToCloud(cloudWorkspace, cloudUser.uid, p);
        }
      });
    }
  };

  const handleSavePart = (part: PartSpec) => {
    if (isSectionUser) {
      notify(
        'Admin Access Required',
        'Floor users cannot add or edit Parts.',
        'error'
      );
      return;
    }
    const matchingModelIds = models
      .filter((m) => sectionsOverlap(m.sectionNames, part.sectionNames))
      .map((m) => m.id);
    const linkedPart: PartSpec = {
      ...part,
      compatibleModelIds: matchingModelIds,
      allowedDispositions: ['Rejected', 'Rework'],
    };
    setParts((prev) => {
      const exists = prev.some((p) => p.id === linkedPart.id);
      if (exists) return prev.map((p) => (p.id === linkedPart.id ? linkedPart : p));
      return [linkedPart, ...prev];
    });
    if (cloudUser && cloudWorkspace) {
      runCloudTask(() => savePartToCloud(cloudWorkspace, cloudUser.uid, linkedPart));
    }
  };

  const handleSaveSection = (section: ResponsibleSectionSpec) => {
    if (isSectionUser) {
      notify(
        'Admin Access Required',
        'Floor users cannot add or edit Responsible Sections.',
        'error'
      );
      return;
    }
    setSections((prev) => {
      const exists = prev.some((s) => s.id === section.id);
      if (exists) return prev.map((s) => (s.id === section.id ? section : s));
      return [section, ...prev];
    });
    if (cloudUser && cloudWorkspace) {
      runCloudTask(() => saveSectionToCloud(cloudWorkspace, cloudUser.uid, section));
    }
  };

  const handleDeleteModel = (modelId: string) => {
    if (isSectionUser) {
      notify('Admin Access Required', 'Floor users cannot delete Models.', 'error');
      return;
    }
    const target = models.find((m) => m.id === modelId);
    setModels((prev) => prev.filter((m) => m.id !== modelId));
    const nowIso = new Date().toISOString();
    const partsToSync: PartSpec[] = [];
    const nextParts = parts.map((p) => {
      if (!p.compatibleModelIds.includes(modelId)) return p;
      const updated: PartSpec = {
        ...p,
        compatibleModelIds: p.compatibleModelIds.filter((id) => id !== modelId),
        updatedAt: nowIso,
      };
      partsToSync.push(updated);
      return updated;
    });
    if (partsToSync.length > 0) {
      setParts(nextParts);
    }
    if (cloudUser && cloudWorkspace) {
      runCloudTask(async () => {
        await deleteModelFromCloud(cloudWorkspace, modelId);
        for (const p of partsToSync) {
          await savePartToCloud(cloudWorkspace, cloudUser.uid, p);
        }
      });
    }
    notify(
      'Model Deleted',
      target ? `"${target.name}" removed from Models registry.` : 'Model removed.',
      'success'
    );
  };

  const handleDeletePart = (partId: string) => {
    if (isSectionUser) {
      notify('Admin Access Required', 'Floor users cannot delete Parts.', 'error');
      return;
    }
    const target = parts.find((p) => p.id === partId);
    setParts((prev) => prev.filter((p) => p.id !== partId));
    if (cloudUser && cloudWorkspace) {
      runCloudTask(() => deletePartFromCloud(cloudWorkspace, partId));
    }
    notify(
      'Part Deleted',
      target ? `"${target.name}" removed from Parts registry.` : 'Part removed.',
      'success'
    );
  };

  const handleDeleteSectionItem = async (
    sectionId: string,
    alsoDeleteUserIds = false
  ): Promise<void> => {
    if (isSectionUser) {
      notify(
        'Admin Access Required',
        'Floor users cannot delete Responsible Sections.',
        'error'
      );
      return;
    }
    const target = sections.find((s) => s.id === sectionId);
    setSections((prev) => prev.filter((s) => s.id !== sectionId));
    if (cloudUser && cloudWorkspace) {
      runCloudTask(() => deleteSectionFromCloud(cloudWorkspace, sectionId));
    }
    if (alsoDeleteUserIds && target) {
      const targetLower = target.name.trim().toLowerCase();
      const matchingAccounts = sectionAccounts.filter(
        (a) => a.sectionName.trim().toLowerCase() === targetLower
      );
      if (matchingAccounts.length > 0) {
        setSectionAccounts((prev) =>
          prev.filter((a) => a.sectionName.trim().toLowerCase() !== targetLower)
        );
        if (cloudUser && cloudWorkspace && cloudWorkspace.ownerId === cloudUser.uid) {
          setCloudConnecting(true);
          try {
            let runningMembers = [...cloudWorkspace.memberUids];
            for (const acc of matchingAccounts) {
              await deleteSectionAuthAccount(
                acc.email || acc.username,
                acc.accessPassword
              );
              await deleteSectionAccountFromCloud(
                { ...cloudWorkspace, memberUids: runningMembers },
                cloudUser.uid,
                acc.id,
                true
              );
              runningMembers = runningMembers.filter((m) => m !== acc.id);
            }
            await updateWorkspaceMembersInCloud(
              { ...cloudWorkspace, memberUids: runningMembers },
              cloudUser.uid,
              runningMembers
            );
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            if (msg.startsWith('{') && msg.includes('"operationType"')) {
              setCloudFatalError(err instanceof Error ? err : new Error(msg));
            }
          } finally {
            setCloudConnecting(false);
          }
        }
        notify(
          'Responsible Section & User IDs Deleted',
          `"${target.name}" and ${matchingAccounts.length} linked Floor User ID(s) deleted.`,
          'success'
        );
        return;
      }
    }
    notify(
      'Responsible Section Deleted',
      target ? `"${target.name}" removed from Responsible Sections.` : 'Section removed.',
      'success'
    );
  };

  const handleSaveLine = (line: ProductionLineSpec, previousName?: string) => {
    if (isSectionUser) {
      notify(
        'Admin Access Required',
        'Floor users cannot add or edit Production Lines.',
        'error'
      );
      return;
    }
    setLines((prev) => {
      const exists = prev.some((l) => l.id === line.id);
      if (exists) return prev.map((l) => (l.id === line.id ? line : l));
      return [...prev, line];
    });
    const renamedNotes: DefectNote[] = [];
    if (previousName && previousName !== line.name) {
      setNotes((prev) =>
        prev.map((n) => {
          if (n.line !== previousName) return n;
          const updated = { ...n, line: line.name };
          renamedNotes.push(updated);
          return updated;
        })
      );
    }
    if (cloudUser && cloudWorkspace) {
      runCloudTask(async () => {
        await saveLineToCloud(cloudWorkspace, cloudUser.uid, line);
        for (const n of renamedNotes) {
          await updateDefectNoteInCloud(cloudWorkspace, n.id, n);
        }
      });
    }
  };

  const handleDeleteLine = (id: string) => {
    if (isSectionUser) {
      notify(
        'Admin Access Required',
        'Floor users cannot delete Production Lines.',
        'error'
      );
      return;
    }
    setLines((prev) => prev.filter((l) => l.id !== id));
    if (cloudUser && cloudWorkspace) {
      runCloudTask(() => deleteLineFromCloud(cloudWorkspace, id));
    }
  };

  const handleSaveSnapshot = (snap: SavedSummarySnapshot) => {
    setSnapshots((prev) => [snap, ...prev]);
    if (cloudUser && cloudWorkspace) {
      runCloudTask(() => saveSnapshotToCloud(cloudWorkspace, cloudUser.uid, snap));
    }
    notify('Summary Snapshot Saved', snap.title);
  };

  const handleDeleteSnapshot = (id: string) => {
    if (isSectionUser) {
      notify(
        'Admin Access Required',
        'Floor users cannot delete saved summary snapshots.',
        'error'
      );
      return;
    }
    setSnapshots((prev) => prev.filter((s) => s.id !== id));
    if (cloudUser && cloudWorkspace) {
      runCloudTask(() => deleteSnapshotFromCloud(cloudWorkspace, id));
    }
    notify('Snapshot Deleted');
  };

  const handleConfirmResetDefaults = () => {
    setShowResetConfirm(false);
    if (isSectionUser) {
      notify(
        'Admin Access Required',
        'Floor users cannot restore defaults. Contact Main Office Admin.',
        'error'
      );
      return;
    }
    if (cloudUser && cloudWorkspace) {
      runCloudTask(async () => {
        for (const line of INITIAL_LINES) {
          await saveLineToCloud(cloudWorkspace, cloudUser.uid, {
            ...line,
            updatedAt: new Date().toISOString(),
          });
        }
      });
      notify(
        'Default Lines Restored',
        'AC Line & DC Line restored cleanly in your cloud workspace.',
        'success'
      );
      return;
    }

    setModels(INITIAL_MODELS);
    setParts(INITIAL_PARTS);
    setSections(INITIAL_SECTIONS);
    setLines(INITIAL_LINES);
    setNotes(INITIAL_DEFECT_NOTES);
    setNextSerial(1);
    setSnapshots([]);
    notify('Defaults Restored', 'Local workspace reset to AC Line & DC Line.', 'success');
  };

  const effectiveSecurity = useMemo<SecuritySettings>(() => {
    if (isSectionUser) {
      const secName = activeSectionAccount?.sectionName || activeSection || userWorkspaceLink?.sectionName;
      return {
        ...security,
        lineEnabled:
          activeSectionAccount?.lineEnabled ??
          isLineEnabledForSection(secName, sectionAccounts, security.lineEnabled),
      };
    }
    if (activeSection.trim()) {
      return {
        ...security,
        lineEnabled: isLineEnabledForSection(
          activeSection,
          sectionAccounts,
          security.lineEnabled
        ),
      };
    }
    return security;
  }, [security, isSectionUser, activeSectionAccount, activeSection, userWorkspaceLink, sectionAccounts]);

  const visibleNotesForUser = useMemo(() => {
    if (!isSectionUser) return notes;
    const target = (activeSection || userWorkspaceLink?.sectionName || '').trim().toLowerCase();
    if (!target) return [];
    return notes.filter((n) => (n.sectionName?.trim() || '').toLowerCase() === target);
  }, [notes, isSectionUser, activeSection, userWorkspaceLink]);

  const visibleChangeRequests = useMemo(() => {
    if (!isSectionUser) return changeRequests;
    const target = (activeSection || userWorkspaceLink?.sectionName || '').trim().toLowerCase();
    if (!target) {
      return changeRequests.filter((r) => r.requestedByUid === cloudUser?.uid);
    }
    return changeRequests.filter(
      (r) =>
        r.requestedByUid === cloudUser?.uid ||
        r.sectionName.trim().toLowerCase() === target
    );
  }, [changeRequests, isSectionUser, activeSection, userWorkspaceLink, cloudUser]);

  const pendingApprovalsCount = useMemo(
    () => changeRequests.filter((r) => r.status === 'pending').length,
    [changeRequests]
  );

  const totalRejectedQty = useMemo(
    () =>
      visibleNotesForUser
        .filter((n) => n.disposition === 'Rejected')
        .reduce((s, n) => s + n.affectedQty, 0),
    [visibleNotesForUser]
  );

  const totalReworkQty = useMemo(
    () =>
      visibleNotesForUser
        .filter((n) => n.disposition === 'Rework')
        .reduce((s, n) => s + n.affectedQty, 0),
    [visibleNotesForUser]
  );

  useEffect(() => {
    if (!isAIStudio && activeTab === 'github') {
      setActiveTab('defects');
    }
    if (isSectionUser && (activeTab === 'validation' || activeTab === 'github')) {
      setActiveTab('defects');
    }
    if (activeTab !== 'validation') {
      setValidationUnlocked(false);
    }
    if (activeTab !== 'settings') {
      setSettingsUnlocked(false);
    }
  }, [isAIStudio, isSectionUser, activeTab]);

  const pageTitle =
    activeTab === 'defects'
      ? isSectionUser
        ? 'Entry'
        : 'Defect Notes'
      : activeTab === 'summary'
        ? isSectionUser
          ? 'Summary'
          : 'Summary Builder'
        : activeTab === 'validation'
          ? 'Models & Parts'
          : activeTab === 'settings'
            ? isSectionUser
              ? 'Cloud Setting'
              : 'Settings & Security'
            : 'GitHub & Workflow';

  return (
    <div className="min-h-screen bg-[#f4f6f9] text-slate-900 md:flex">
      {/* ROYAL NAVY DESKTOP SIDEBAR (264px) */}
      <aside className="no-print hidden md:flex md:w-66 md:shrink-0 md:flex-col md:bg-[#0b1f3b] md:text-slate-100">
        <div className="flex h-16 items-center gap-3 border-b border-white/10 px-4">
          <div className="flex h-10 shrink-0 items-center rounded-lg bg-white px-2.5 py-1 shadow-xs">
            <img
              src={ROYAL_LOGO_SRC}
              alt="Royal Fan"
              referrerPolicy="no-referrer"
              className="h-6 w-auto object-contain"
            />
          </div>
          <div className="min-w-0">
            <div className="truncate font-display text-xs font-bold tracking-tight text-white">
              Defect Note Database
            </div>
            <div className="truncate text-[11px] font-medium text-red-200/90">
              Royal Fan Industry
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-1.5 p-4" aria-label="Workspace sections">
          <button
            type="button"
            onClick={() => setActiveTab('defects')}
            className={`flex min-h-[44px] w-full items-center justify-between rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
              activeTab === 'defects'
                ? 'bg-blue-700 text-white shadow-xs'
                : 'text-slate-300 hover:bg-white/10 hover:text-white'
            }`}
          >
            <span className="flex items-center gap-2.5 whitespace-nowrap">
              <ClipboardList className="h-4 w-4 shrink-0" />
              <span>{isSectionUser ? 'Entry' : 'Defect Notes'}</span>
            </span>
            <span
              className={`font-mono text-xs tabular-nums ${
                activeTab === 'defects' ? 'text-blue-100' : 'text-slate-400'
              }`}
            >
              {visibleNotesForUser.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('summary')}
            className={`flex min-h-[44px] w-full items-center justify-between rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
              activeTab === 'summary'
                ? 'bg-blue-700 text-white shadow-xs'
                : 'text-slate-300 hover:bg-white/10 hover:text-white'
            }`}
          >
            <span className="flex items-center gap-2.5 whitespace-nowrap">
              <BarChart3 className="h-4 w-4 shrink-0" />
              <span>{isSectionUser ? 'Summary' : 'Summary Builder'}</span>
            </span>
            <span
              className={`font-mono text-xs tabular-nums ${
                activeTab === 'summary' ? 'text-blue-100' : 'text-slate-400'
              }`}
            >
              {snapshots.length}
            </span>
          </button>

          {!isSectionUser && (
            <button
              type="button"
              onClick={() => setActiveTab('validation')}
              className={`flex min-h-[44px] w-full items-center justify-between rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
                activeTab === 'validation'
                  ? 'bg-blue-700 text-white shadow-xs'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5 whitespace-nowrap">
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>Models &amp; Parts</span>
              </span>
              <span
                className={`font-mono text-xs tabular-nums ${
                  activeTab === 'validation' ? 'text-blue-100' : 'text-slate-400'
                }`}
              >
                {models.length}/{parts.length}/{sections.length}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className={`flex min-h-[44px] w-full items-center justify-between rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
              activeTab === 'settings'
                ? 'bg-blue-700 text-white shadow-xs'
                : 'text-slate-300 hover:bg-white/10 hover:text-white'
            }`}
          >
            <span className="flex items-center gap-2.5 whitespace-nowrap">
              {isSectionUser ? (
                <Cloud className="h-4 w-4 shrink-0" />
              ) : (
                <Settings className="h-4 w-4 shrink-0" />
              )}
              <span>{isSectionUser ? 'Cloud Setting' : 'Settings'}</span>
            </span>
            <span
              className={`text-[11px] font-medium ${
                activeTab === 'settings' ? 'text-blue-100' : 'text-slate-400'
              }`}
            >
              {isSectionUser ? (cloudUser ? 'Online' : 'Login') : 'PIN/Lock'}
            </span>
          </button>

          {isAIStudio && !isSectionUser && (
            <button
              type="button"
              onClick={() => setActiveTab('github')}
              className={`flex min-h-[44px] w-full items-center justify-between rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
                activeTab === 'github'
                  ? 'bg-blue-700 text-white shadow-xs'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5 whitespace-nowrap">
                <GitBranch className="h-4 w-4 shrink-0" />
                <span>GitHub</span>
              </span>
              <span
                className={`text-[11px] font-medium ${
                  activeTab === 'github' ? 'text-blue-100' : 'text-slate-400'
                }`}
              >
                Preview
              </span>
            </button>
          )}
        </nav>

        <div className="border-t border-white/10 p-4 space-y-3">
          <div className="rounded-lg border border-white/10 bg-white/5 p-3 text-xs space-y-2">
            <div className="font-medium text-slate-300">Floor Totals</div>
            <div className="flex justify-between tabular-nums">
              <span className="text-slate-400">Rejected Qty</span>
              <span className="font-mono font-semibold text-red-300">
                {totalRejectedQty}
              </span>
            </div>
            <div className="flex justify-between tabular-nums">
              <span className="text-slate-400">Rework Qty</span>
              <span className="font-mono font-semibold text-amber-300">
                {totalReworkQty}
              </span>
            </div>
            {!isSectionUser && pendingApprovalsCount > 0 && (
              <div className="flex justify-between border-t border-white/10 pt-2 tabular-nums">
                <span className="text-amber-200">Pending Approvals</span>
                <span className="font-mono font-bold text-amber-300">
                  {pendingApprovalsCount}
                </span>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowCloudModal(true)}
            className="flex min-h-[42px] w-full items-center justify-between rounded-lg border border-white/15 bg-white/10 px-3 py-2 text-left text-xs font-medium text-white transition-colors hover:bg-white/15 cursor-pointer"
          >
            <span className="flex min-w-0 items-center gap-2">
              <Cloud className="h-4 w-4 shrink-0 text-sky-300" />
              <span className="truncate">
                {cloudUser
                  ? userWorkspaceLink?.role === 'section'
                    ? `${currentInspectorName} · ${userWorkspaceLink.sectionName}`
                    : formatUsernameDisplay(
                        userWorkspaceLink?.username ||
                          cloudUser.email ||
                          cloudUser.displayName ||
                          'Office Cloud'
                      )
                  : 'Sign In'}
              </span>
            </span>
          </button>

          {!isSectionUser && (
            <button
              type="button"
              onClick={() => setShowResetConfirm(true)}
              className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Defaults</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowDevInfo(true)}
            className="flex min-h-[40px] w-full items-center justify-between rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-left text-xs text-slate-300 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <span className="flex items-center gap-2 min-w-0">
              <Info className="h-3.5 w-3.5 shrink-0 text-red-300" />
              <span className="truncate font-medium">Developer Info</span>
            </span>
            <span className="text-[11px] text-slate-400">v2.0</span>
          </button>
        </div>
      </aside>

      {/* MAIN CONTENT VIEWPORT */}
      <div className="flex min-w-0 flex-1 flex-col">
        <OfflineIndicator />

        {/* TOP HEADER (Mobile compact 56px + Desktop 64px) */}
        <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-sm md:h-16 md:px-8">
          <div className="flex min-w-0 items-center gap-2.5 text-sm">
            <img
              src={ROYAL_LOGO_SRC}
              alt="Royal Fan"
              referrerPolicy="no-referrer"
              className="h-6 w-auto shrink-0 object-contain md:hidden"
            />
            <span className="text-slate-300 md:hidden">/</span>
            <span className="hidden font-semibold text-[#E9222A] md:inline whitespace-nowrap">
              Defect Note Database
            </span>
            <span className="hidden text-slate-300 md:inline">/</span>
            <h1 className="truncate font-display text-sm font-semibold text-slate-900 md:text-base">
              {pageTitle}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={cloudConnecting}
              onClick={() => setShowCloudModal(true)}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                cloudUser
                  ? 'border border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                  : 'bg-slate-900 text-white hover:bg-slate-800'
              }`}
            >
              <Cloud className="h-4 w-4 shrink-0" />
              <span>
                {cloudConnecting
                  ? 'Syncing...'
                  : cloudUser
                    ? userWorkspaceLink?.role === 'section'
                      ? `Section: ${userWorkspaceLink.sectionName}`
                      : 'Office Cloud'
                    : 'Sign In'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowDevInfo(true)}
              aria-label="Developer Information"
              className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Info className="h-4 w-4 text-slate-600 shrink-0" />
              <span className="hidden sm:inline">Developer</span>
            </button>
            {activeTab !== 'summary' && (
              <button
                type="button"
                onClick={() => setActiveTab('summary')}
                className="hidden sm:inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <BarChart3 className="h-4 w-4" />
                <span>Generate Summary</span>
              </button>
            )}
          </div>
        </header>

        {!cloudUser && !cloudConnecting && (
          <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-blue-200 bg-blue-50 px-4 py-2.5 text-xs text-blue-950 md:px-8">
            <div className="flex min-w-0 items-center gap-2">
              <Cloud className="h-4 w-4 shrink-0 text-blue-700" />
              <span className="font-medium">
                Sign in with your <strong>Section Username &amp; Password</strong> to sync entries live to Main Office PC.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowCloudModal(true)}
              className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap cursor-pointer"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>Section Login</span>
            </button>
          </div>
        )}

        {/* PRINT BRAND HEADER */}
        <div className="hidden print:flex items-center gap-3 border-b border-slate-300 px-6 py-4">
          <img
            src={ROYAL_LOGO_SRC}
            alt="Royal Fan"
            referrerPolicy="no-referrer"
            className="h-8 w-auto shrink-0 object-contain"
          />
          <div>
            <div className="font-display text-lg font-bold text-slate-900">
              Defect Note Database — Royal Fan Industry
            </div>
            <div className="mt-0.5 font-mono text-xs text-slate-600">
              Generated {new Date().toISOString().slice(0, 10)}
            </div>
          </div>
        </div>

        {/* WORKSPACE BODY */}
        <main className="print-full flex-1 px-4 py-5 pb-24 sm:px-6 md:px-8 md:py-6 md:pb-10">
          <div className="mx-auto max-w-7xl">
            {activeTab === 'defects' && (
              <DefectNotesView
                models={models}
                parts={parts}
                sections={sections}
                lines={lines}
                notes={visibleNotesForUser}
                nextDefectCode={formatDefectCode(nextSerial)}
                activeSection={activeSection}
                isSectionLocked={isSectionUser}
                sectionAccounts={sectionAccounts}
                security={effectiveSecurity}
                currentUserUid={cloudUser?.uid}
                currentInspectorName={currentInspectorName}
                changeRequests={visibleChangeRequests}
                onAddNote={handleAddNote}
                onUpdateNote={handleUpdateNote}
                onDeleteNote={handleDeleteNote}
                onDeleteNotes={handleDeleteNotes}
                onSubmitChangeRequest={handleSubmitChangeRequest}
                onApproveChangeRequest={handleApproveChangeRequest}
                onRejectChangeRequest={handleRejectChangeRequest}
                onNotify={notify}
              />
            )}

            {activeTab === 'summary' && (
              <SummaryView
                models={models}
                parts={parts}
                sections={sections}
                lines={lines}
                lineEnabled={effectiveSecurity.lineEnabled}
                notes={visibleNotesForUser}
                activeSection={activeSection}
                isSectionLocked={isSectionUser}
                sectionAccounts={sectionAccounts}
                savedSnapshots={snapshots}
                onSaveSnapshot={handleSaveSnapshot}
                onDeleteSnapshot={handleDeleteSnapshot}
                onNotify={notify}
              />
            )}

            {!isSectionUser && activeTab === 'validation' && (
              <ValidationCatalogView
                models={models}
                parts={parts}
                sections={sections}
                lines={lines}
                lineEnabled={effectiveSecurity.lineEnabled}
                notes={visibleNotesForUser}
                activeSection={activeSection}
                sectionAccounts={sectionAccounts}
                userRole={userWorkspaceLink?.role}
                validationLockEnabled={security.validationLockEnabled}
                validationPassword={security.settingsPassword}
                pinEnabled={security.pinEnabled}
                editDeletePin={security.editDeletePin}
                isUnlocked={validationUnlocked}
                onUnlock={() => setValidationUnlocked(true)}
                onLock={() => setValidationUnlocked(false)}
                onSaveModel={handleSaveModel}
                onSavePart={handleSavePart}
                onSaveSection={handleSaveSection}
                onDeleteModel={handleDeleteModel}
                onDeletePart={handleDeletePart}
                onDeleteSection={handleDeleteSectionItem}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsView
                security={isSectionUser ? effectiveSecurity : security}
                activeSection={activeSection}
                sections={sections}
                lines={lines}
                models={models}
                parts={parts}
                isSettingsUnlocked={settingsUnlocked}
                onUnlockSettings={() => setSettingsUnlocked(true)}
                onLockSettings={() => setSettingsUnlocked(false)}
                onChangeActiveSection={handleChangeActiveSection}
                onSaveLine={handleSaveLine}
                onDeleteLine={handleDeleteLine}
                onUpdateSecurity={handleUpdateSecurity}
                onNotify={notify}
                cloudUser={cloudUser}
                cloudWorkspace={cloudWorkspace}
                userWorkspaceLink={userWorkspaceLink}
                sectionAccounts={sectionAccounts}
                cloudConnecting={cloudConnecting}
                onCloudSignIn={handleCloudSignIn}
                onUsernameSignIn={handleUsernameSignIn}
                onCreateSectionAccount={handleCreateSectionAccount}
                onToggleSectionAccount={handleToggleSectionAccount}
                onUpdateSectionAccount={handleUpdateSectionAccount}
                onChangeSectionAccountPassword={handleChangeSectionAccountPassword}
                onChangeSuperAdminPassword={handleChangeSuperAdminPassword}
                onRenameSection={handleRenameSection}
                onDeleteSection={handleDeleteSection}
                onUpdateSectionAccountsLineEnabled={handleUpdateSectionAccountsLineEnabled}
                onDeleteSectionAccount={handleDeleteSectionAccount}
                onDeleteAllSectionAccounts={handleDeleteAllSectionAccounts}
                onCloudSignOut={handleCloudSignOut}
                onConnectWorkspace={handleConnectWorkspace}
                onUseOwnWorkspace={handleUseOwnWorkspace}
                onUpdateWorkspaceMembers={handleUpdateWorkspaceMembers}
              />
            )}

            {isAIStudio && activeTab === 'github' && <GitHubView />}

            <footer className="no-print mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4 text-xs text-slate-500">
              <div>
                <span className="font-semibold text-slate-700">Developer:</span> Imran Chughtai ·{' '}
                <a
                  href="mailto:iimranchughtaii@gmail.com"
                  className="font-mono text-slate-600 hover:text-[#E9222A] hover:underline"
                >
                  iimranchughtaii@gmail.com
                </a>
              </div>
              <button
                type="button"
                onClick={() => setShowDevInfo(true)}
                className="font-semibold text-blue-700 hover:underline cursor-pointer"
              >
                Developer Information
              </button>
            </footer>
          </div>
        </main>
      </div>

      {/* MOBILE / ANDROID BOTTOM THUMB NAVIGATION BAR */}
      <nav
        aria-label="Mobile navigation"
        className={`no-print fixed bottom-0 left-0 right-0 z-40 grid h-16 ${
          isSectionUser ? 'grid-cols-3' : isAIStudio ? 'grid-cols-5' : 'grid-cols-4'
        } border-t border-slate-200 bg-white/95 backdrop-blur-md md:hidden`}
      >
        <button
          type="button"
          onClick={() => setActiveTab('defects')}
          className={`relative flex min-h-[44px] flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors cursor-pointer ${
            activeTab === 'defects'
              ? 'bg-blue-50/70 text-blue-700'
              : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          {activeTab === 'defects' && (
            <span className="absolute top-0 left-3 right-3 h-0.5 rounded-full bg-blue-700" />
          )}
          <ClipboardList className="h-5 w-5" />
          <span className="whitespace-nowrap">{isSectionUser ? 'Entry' : 'Defects'}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('summary')}
          className={`relative flex min-h-[44px] flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors cursor-pointer ${
            activeTab === 'summary'
              ? 'bg-blue-50/70 text-blue-700'
              : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          {activeTab === 'summary' && (
            <span className="absolute top-0 left-3 right-3 h-0.5 rounded-full bg-blue-700" />
          )}
          <BarChart3 className="h-5 w-5" />
          <span className="whitespace-nowrap">Summary</span>
        </button>

        {!isSectionUser && (
          <button
            type="button"
            onClick={() => setActiveTab('validation')}
            className={`relative flex min-h-[44px] flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors cursor-pointer ${
              activeTab === 'validation'
                ? 'bg-blue-50/70 text-blue-700'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            {activeTab === 'validation' && (
              <span className="absolute top-0 left-3 right-3 h-0.5 rounded-full bg-blue-700" />
            )}
            <ShieldCheck className="h-5 w-5" />
            <span className="whitespace-nowrap">Validation</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setActiveTab('settings')}
          className={`relative flex min-h-[44px] flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors cursor-pointer ${
            activeTab === 'settings'
              ? 'bg-blue-50/70 text-blue-700'
              : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          {activeTab === 'settings' && (
            <span className="absolute top-0 left-3 right-3 h-0.5 rounded-full bg-blue-700" />
          )}
          {isSectionUser ? <Cloud className="h-5 w-5" /> : <Settings className="h-5 w-5" />}
          <span className="whitespace-nowrap">{isSectionUser ? 'Cloud Setting' : 'Settings'}</span>
        </button>

        {isAIStudio && !isSectionUser && (
          <button
            type="button"
            onClick={() => setActiveTab('github')}
            className={`relative flex min-h-[44px] flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors cursor-pointer ${
              activeTab === 'github'
                ? 'bg-blue-50/70 text-blue-700'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            {activeTab === 'github' && (
              <span className="absolute top-0 left-3 right-3 h-0.5 rounded-full bg-blue-700" />
            )}
            <GitBranch className="h-5 w-5" />
            <span className="whitespace-nowrap">GitHub</span>
          </button>
        )}
      </nav>

      {/* DEVELOPER INFORMATION MODAL */}
      {showDevInfo && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dev-info-title"
        >
          <div className="w-full max-w-md rounded-t-2xl border border-slate-200 bg-white p-6 sm:rounded-xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div className="flex items-center gap-3">
                <img
                  src={ROYAL_LOGO_SRC}
                  alt="Royal Fan"
                  referrerPolicy="no-referrer"
                  className="h-7 w-auto shrink-0 object-contain"
                />
                <div>
                  <h2 id="dev-info-title" className="text-base font-bold text-slate-900">
                    Developer Information
                  </h2>
                    <p className="text-xs text-slate-500">
                      Defect Note Database · Royal Fan Industry
                    </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowDevInfo(false)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                aria-label="Close Developer Information"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <User className="mt-0.5 h-4 w-4 shrink-0 text-[#E9222A]" />
                <div>
                  <dt className="text-xs font-medium text-slate-500">Developer Name</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">Imran Chughtai</dd>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <Mail className="mt-0.5 h-4 w-4 shrink-0 text-[#E9222A]" />
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-slate-500">Contact Email</dt>
                  <dd className="mt-0.5 truncate">
                    <a
                      href="mailto:iimranchughtaii@gmail.com"
                      className="font-mono text-xs font-semibold text-blue-700 hover:underline"
                    >
                      iimranchughtaii@gmail.com
                    </a>
                  </dd>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#E9222A]" />
                <div>
                  <dt className="text-xs font-medium text-slate-500">Application &amp; Version</dt>
                  <dd className="mt-0.5 text-xs font-semibold text-slate-900">
                    Defect Note Database v2.0.0
                  </dd>
                  <dd className="mt-0.5 text-xs text-slate-500">
                    Cloud Defect Entry · Model &amp; Part Validation · Excel Summary Export
                  </dd>
                </div>
              </div>
            </dl>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setShowDevInfo(false)}
                className="min-h-[44px] rounded-lg bg-slate-900 px-5 py-2 text-sm font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* OFFICE PC CLOUD SYNC QUICK MODAL */}
      {showCloudModal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cloud-modal-title"
        >
          <div className="w-full max-w-md rounded-t-2xl border border-slate-200 bg-white p-6 sm:rounded-xl space-y-4">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div className="flex items-center gap-2.5">
                <Cloud className="h-5 w-5 text-blue-700 shrink-0" />
                <div>
                  <h2 id="cloud-modal-title" className="text-base font-bold text-slate-900">
                    Sign In — Defect Note Database
                  </h2>
                  <p className="text-xs text-slate-500">
                    Sign in only. Floor User IDs are created by Admin.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCloudModal(false)}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Close Cloud Sync"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {!cloudUser ? (
              <div className="space-y-4">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setModalAuthError(null);
                    if (!modalUsername.trim()) {
                      setModalAuthError('Enter a Username or Email.');
                      return;
                    }
                    if (modalPassword.length < 6) {
                      setModalAuthError('Password must be at least 6 characters.');
                      return;
                    }
                    await handleUsernameSignIn(modalUsername, modalPassword);
                  }}
                  className="space-y-3"
                >
                  {modalAuthError && (
                    <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 space-y-1.5">
                      <div>{modalAuthError}</div>
                      {modalAuthError.toLowerCase().includes('firebase console') && (
                        <a
                          href={FIREBASE_AUTH_CONSOLE_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-semibold text-red-900 underline"
                        >
                          <span>Open Firebase Authentication Providers</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="modal-auth-username"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      User ID / Username
                    </label>
                    <input
                      id="modal-auth-username"
                      type="text"
                      autoComplete="username"
                      value={modalUsername}
                      onChange={(e) => {
                        setModalAuthError(null);
                        setModalUsername(e.target.value);
                      }}
                      placeholder="e.g. adminqc, winding, assembly"
                      className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="modal-auth-password"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={() => setModalShowPass((prev) => !prev)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        {modalShowPass ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                        <span>{modalShowPass ? 'Hide' : 'Show'}</span>
                      </button>
                    </div>
                    <input
                      id="modal-auth-password"
                      type={modalShowPass ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={modalPassword}
                      onChange={(e) => {
                        setModalAuthError(null);
                        setModalPassword(e.target.value);
                      }}
                      placeholder="Enter password"
                      className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={cloudConnecting}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                  >
                    <LogIn className="h-4 w-4" />
                    <span>{cloudConnecting ? 'Connecting...' : 'Sign In'}</span>
                  </button>
                </form>

                <div className="flex items-center gap-3">
                  <div className="h-px flex-1 bg-slate-200" />
                  <span className="text-[11px] font-medium text-slate-400">OR</span>
                  <div className="h-px flex-1 bg-slate-200" />
                </div>

                <button
                  type="button"
                  disabled={cloudConnecting}
                  onClick={() => void handleCloudSignIn()}
                  className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                >
                  <Monitor className="h-4 w-4 text-blue-700" />
                  <span>Continue with Google Account</span>
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-emerald-950">
                      {formatUsernameDisplay(
                        userWorkspaceLink?.username ||
                          cloudUser.email ||
                          cloudUser.displayName ||
                          'qc-user'
                      )}
                    </span>
                    <span className="rounded bg-white px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                      {userWorkspaceLink?.role === 'section'
                        ? `Section: ${userWorkspaceLink.sectionName}`
                        : cloudWorkspace?.ownerId === cloudUser.uid
                          ? 'Main Office Admin'
                          : 'Member'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="truncate font-mono text-[11px] text-slate-700">
                      Workspace: {cloudWorkspace?.workspaceId || cloudUser.uid}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(
                          cloudWorkspace?.workspaceId || cloudUser.uid
                        );
                        setCopiedModalId('ws');
                        window.setTimeout(() => setCopiedModalId(null), 1600);
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded border border-emerald-300 bg-white px-2 py-1 text-[11px] font-semibold text-emerald-900 cursor-pointer"
                    >
                      {copiedModalId === 'ws' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedModalId === 'ws' ? 'Copied' : 'Copy ID'}</span>
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-[11px] text-slate-600">
                      Device UID: {cloudUser.uid}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(cloudUser.uid);
                        setCopiedModalId('uid');
                        window.setTimeout(() => setCopiedModalId(null), 1600);
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 cursor-pointer"
                    >
                      {copiedModalId === 'uid' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedModalId === 'uid' ? 'Copied' : 'Copy UID'}</span>
                    </button>
                  </div>
                </div>

                {modalCloudError && (
                  <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">
                    {modalCloudError}
                  </div>
                )}

                {userWorkspaceLink?.role !== 'section' && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setModalCloudError(null);
                      const id = modalWorkspaceInput.trim();
                      if (!id) {
                        setModalCloudError('Paste the Office PC Workspace ID first.');
                        return;
                      }
                      const ok = await handleConnectWorkspace(id);
                      if (ok) {
                        setModalWorkspaceInput('');
                        setShowCloudModal(false);
                      } else {
                        setModalCloudError(
                          'Workspace not found or this Device UID is not authorized yet.'
                        );
                      }
                    }}
                    className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3"
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                      <Link2 className="h-3.5 w-3.5 text-blue-700" />
                      <span>Join Main Office PC Workspace</span>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={modalWorkspaceInput}
                        onChange={(e) => {
                          setModalCloudError(null);
                          setModalWorkspaceInput(e.target.value);
                        }}
                        placeholder="Office Workspace ID..."
                        className="min-h-[40px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={cloudConnecting}
                        className="min-h-[40px] rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                      >
                        Link
                      </button>
                    </div>
                  </form>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShowCloudModal(false);
                      setActiveTab('settings');
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                  >
                    <Monitor className="h-3.5 w-3.5 text-blue-700" />
                    <span>
                      {cloudWorkspace?.ownerId === cloudUser.uid
                        ? 'Manage Section Logins'
                        : 'Cloud Settings'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowCloudModal(false);
                      void handleCloudSignOut();
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* RESET CONFIRMATION MODAL */}
      {showResetConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-t-2xl border border-slate-200 bg-white p-6 sm:rounded-xl">
            <h3 className="text-base font-bold text-slate-900">
              {cloudUser ? 'Restore Default Lines?' : 'Reset Local Defaults?'}
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              {cloudUser
                ? 'This restores AC Line and DC Line in your cloud workspace without deleting your saved Defect Notes.'
                : 'This clears local device defect notes and restores default AC Line & DC Line.'}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowResetConfirm(false)}
                className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmResetDefaults}
                className="min-h-[42px] rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800 cursor-pointer"
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FLOATING TOAST NOTIFICATION */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`no-print fixed top-16 left-4 right-4 z-50 mx-auto max-w-md rounded-xl border p-3.5 shadow-lg sm:left-auto sm:right-6 sm:w-96 ${
            toast.type === 'error'
              ? 'border-red-300 bg-red-50 text-red-950'
              : 'border-emerald-300 bg-emerald-50 text-emerald-950'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {toast.type === 'error' ? (
              <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-700" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
            )}
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold">{toast.title}</div>
              {toast.message && (
                <div className="mt-0.5 text-xs leading-snug opacity-90">{toast.message}</div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Close notification"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg hover:bg-black/5 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
