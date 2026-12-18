import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  Check,
  CheckCircle2,
  ClipboardList,
  Cloud,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  GitBranch,
  Info,
  Link2,
  LogIn,
  LogOut,
  LayoutDashboard,
  Mail,
  Monitor,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldCheck,
  User,
  X,
  XCircle,
} from 'lucide-react';
import {
  INITIAL_DEFECT_DESCRIPTIONS,
  INITIAL_DEFECT_NOTES,
  INITIAL_LINES,
  INITIAL_LOCATIONS,
  INITIAL_MODELS,
  INITIAL_PARTS,
  INITIAL_SECTIONS,
} from './data/seedData';
import {
  ChangeRequestProposedNote,
  ChangeRequestSpec,
  ChangeRequestStatus,
  ChangeRequestType,
  DefectDescriptionSpec,
  DefectNote,
  LocationSpec,
  PartSpec,
  ProductModel,
  ProductionLineSpec,
  ResponsibleSectionSpec,
  SavedSummarySnapshot,
  SecuritySettings,
} from './types/qc';
import { DefectNotesView } from './components/DefectNotesView';
import { DashboardView } from './components/DashboardView';
import { SummaryView } from './components/SummaryView';
import { ValidationCatalogView } from './components/ValidationCatalogView';
import { CloudUserInfo, SettingsView } from './components/SettingsView';
import { OfflineIndicator } from './components/PWAInstallButton';
import { GitHubView } from './components/GitHubView';
import { RequestNotificationsPanel } from './components/RequestNotificationsPanel';
import { useIsAIStudio } from './hooks/useIsAIStudio';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { isLineEnabledForSection, sectionsOverlap } from './utils/validation';
import {
  OfflineQueueItem,
  enqueueOfflineQueueItem,
  loadOfflineQueue,
  makeOfflineQueueId,
  mergeCatalogWithOfflineQueue,
  mergeChangeRequestsWithOfflineQueue,
  mergeNotesWithOfflineQueue,
  mergeSnapshotsWithOfflineQueue,
  saveOfflineQueue,
} from './utils/offlineQueue';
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
  CatalogSyncValidationError,
  CloudWorkspaceDoc,
  OfflineSyncError,
  SectionAccountSpec,
  UserWorkspaceLink,
  WorkspaceAccessError,
  addDefectNoteToCloud,
  createChangeRequestInCloud,
  createSectionAccountInCloud,
  deleteDefectDescriptionFromCloud,
  deleteDefectNoteFromCloud,
  deleteDefectNotesBatchFromCloud,
  deleteLineFromCloud,
  deleteLocationFromCloud,
  deleteModelFromCloud,
  deletePartFromCloud,
  deleteSectionAccountFromCloud,
  deleteSectionFromCloud,
  deleteSnapshotFromCloud,
  ensureUserWorkspace,
  getUserWorkspaceLinkDetailed,
  isOfflineOrNetworkError,
  saveDefectDescriptionToCloud,
  saveLineToCloud,
  saveLocationToCloud,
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
  verifyWorkspaceMembershipDetailed,
} from './services/qcCloudSync';

type WorkspaceTab = 'dashboard' | 'defects' | 'ledger' | 'summary' | 'validation' | 'settings' | 'github';

const STORAGE_KEYS = {
  models: 'linespec_qc_models_v7',
  parts: 'linespec_qc_parts_v7',
  sections: 'linespec_qc_sections_v7',
  lines: 'royal_fan_qc_lines_v1',
  locations: 'royal_fan_qc_locations_v1',
  defectDescriptions: 'royal_fan_qc_defect_descriptions_v1',
  notes: 'linespec_qc_notes_v7',
  snapshots: 'linespec_qc_snapshots_v7',
  changeRequests: 'royal_fan_qc_change_requests_v1',
  activeSection: 'royal_fan_qc_active_section_v1',
  security: 'royal_fan_qc_security_v1',
  nextSerial: 'royal_fan_qc_next_serial_v1',
  workspaceId: 'royal_fan_qc_db_workspace_id_v1',
  cachedSession: 'royal_fan_qc_cached_session_v1',
  seenRequestNotifs: 'royal_fan_qc_seen_req_notifs_v1',
};

interface CachedCloudSession {
  uid: string;
  workspace: CloudWorkspaceDoc;
  userWorkspaceLink: UserWorkspaceLink | null;
  savedAt: string;
}

function loadCachedSession(uid: string): CachedCloudSession | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.cachedSession);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedCloudSession;
    if (!parsed || parsed.uid !== uid || !parsed.workspace?.workspaceId) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveCachedSession(session: CachedCloudSession): void {
  try {
    localStorage.setItem(STORAGE_KEYS.cachedSession, JSON.stringify(session));
  } catch {
    // Ignore storage errors
  }
}

function clearCachedSession(): void {
  try {
    localStorage.removeItem(STORAGE_KEYS.cachedSession);
  } catch {
    // Ignore storage errors
  }
}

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

function normalizeSectionSerialKey(sectionName: string): string {
  return sectionName.trim().toLowerCase() || '__default__';
}

function computeNextAutoSerial(existingNotes: DefectNote[], currentNextSerial: number): number {
  let maxExisting = 0;
  for (const n of existingNotes) {
    if (n.defectCode && /^\d+$/.test(n.defectCode.trim())) {
      maxExisting = Math.max(maxExisting, parseInt(n.defectCode.trim(), 10));
    }
  }
  const base = Number.isFinite(currentNextSerial) && currentNextSerial >= 1 ? Math.floor(currentNextSerial) : 1;
  return Math.max(base, maxExisting + 1);
}

function computeNextSectionAutoSerial(
  existingNotes: DefectNote[],
  sectionName: string
): number {
  const targetKey = normalizeSectionSerialKey(sectionName);
  let maxExisting = 0;
  for (const n of existingNotes) {
    if (normalizeSectionSerialKey(n.sectionName || '') !== targetKey) continue;
    if (n.defectCode && /^\d+$/.test(n.defectCode.trim())) {
      maxExisting = Math.max(maxExisting, parseInt(n.defectCode.trim(), 10));
    }
  }
  return maxExisting + 1;
}

function loadInitialNotes(): DefectNote[] {
  return loadStored<DefectNote[]>(STORAGE_KEYS.notes, INITIAL_DEFECT_NOTES);
}

function loadInitialNextSerial(existingNotes: DefectNote[]): number {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.nextSerial);
    const parsed = raw ? parseInt(raw, 10) : 1;
    const base = Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
    return computeNextAutoSerial(existingNotes, base);
  } catch {
    return computeNextAutoSerial(existingNotes, 1);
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

function playRequestNotificationChime(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const playTone = (freq: number, start: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.08, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration);
    };
    playTone(660, now, 0.14);
    playTone(880, now + 0.12, 0.18);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 600);
  } catch {
    // Ignore Web Audio autoplay/device restrictions
  }
}

function triggerBrowserRequestNotification(title: string, body: string): void {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try {
    const n = new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag: 'royal-fan-qc-request',
    });
    window.setTimeout(() => n.close(), 6500);
  } catch {
    // Ignore browser notification errors in restricted iframes
  }
}

export function App() {
  const isAIStudio = useIsAIStudio();
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('dashboard');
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
  const [locations, setLocations] = useState<LocationSpec[]>(() =>
    loadStored(STORAGE_KEYS.locations, INITIAL_LOCATIONS)
  );
  const [defectDescriptions, setDefectDescriptions] = useState<DefectDescriptionSpec[]>(() =>
    loadStored(STORAGE_KEYS.defectDescriptions, INITIAL_DEFECT_DESCRIPTIONS)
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
  const isOnline = useOnlineStatus();
  const [offlineQueue, setOfflineQueue] = useState<OfflineQueueItem[]>(() => loadOfflineQueue());
  const [isSyncingQueue, setIsSyncingQueue] = useState(false);
  const [isManualSyncing, setIsManualSyncing] = useState(false);
  const [showCloudModal, setShowCloudModal] = useState(false);
  const [modalUsername, setModalUsername] = useState('');
  const [modalPassword, setModalPassword] = useState('');
  const [modalShowPass, setModalShowPass] = useState(false);
  const [modalAuthError, setModalAuthError] = useState<string | null>(null);
  const [modalWorkspaceInput, setModalWorkspaceInput] = useState('');
  const [modalCloudError, setModalCloudError] = useState<string | null>(null);
  const [copiedModalId, setCopiedModalId] = useState<'ws' | 'uid' | null>(null);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [showRequestNotifications, setShowRequestNotifications] = useState(false);
  const [acknowledgedRequestKeys, setAcknowledgedRequestKeys] = useState<string[]>(() =>
    loadStored<string[]>(STORAGE_KEYS.seenRequestNotifs, [])
  );

  const cloudUnsubRef = useRef<(() => void) | null>(null);
  const sectionLockRef = useRef<string | null>(null);
  const offlineQueueRef = useRef<OfflineQueueItem[]>(offlineQueue);
  const isSyncingQueueRef = useRef(false);
  const inFlightQueueIdsRef = useRef<Set<string>>(new Set());
  const cloudUserRef = useRef<CloudUserInfo | null>(cloudUser);
  const cloudWorkspaceRef = useRef<CloudWorkspaceDoc | null>(cloudWorkspace);
  const usingOfflineSessionCacheRef = useRef(false);
  const seenRequestStatusRef = useRef<Map<string, ChangeRequestStatus>>(new Map());
  const requestsBaselineReadyRef = useRef<boolean>(false);
  const notifyRef = useRef(notify);
  const notesRef = useRef(notes);

  offlineQueueRef.current = offlineQueue;
  cloudUserRef.current = cloudUser;
  cloudWorkspaceRef.current = cloudWorkspace;
  notifyRef.current = notify;
  notesRef.current = notes;

  useEffect(() => {
    saveOfflineQueue(offlineQueue);
  }, [offlineQueue]);

  const latestSeedRef = useRef({
    activeSection,
    nextSerial,
    security,
    models,
    parts,
    sections,
    lines,
    locations,
    defectDescriptions,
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
    locations,
    defectDescriptions,
    notes,
    snapshots,
  };

  if (cloudFatalError) {
    throw cloudFatalError;
  }

  const withServerTimeout = async <T,>(promise: Promise<T>, timeoutMs = 12000): Promise<T> => {
    let timerId: number | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<never>((_, reject) => {
          timerId = window.setTimeout(() => {
            reject(new OfflineSyncError('Server did not respond in time; saved locally for sync.'));
          }, timeoutMs);
        }),
      ]);
    } finally {
      if (timerId !== undefined) {
        window.clearTimeout(timerId);
      }
    }
  };

  const executeOfflineQueueItem = async (
    ws: CloudWorkspaceDoc,
    uid: string,
    item: OfflineQueueItem
  ): Promise<void> => {
    switch (item.type) {
      case 'addNote':
        await addDefectNoteToCloud(ws, uid, item.note, item.nextSerialAfter);
        return;
      case 'updateNote':
        await updateDefectNoteInCloud(ws, item.noteId, item.note);
        return;
      case 'deleteNote':
        await deleteDefectNoteFromCloud(ws, item.noteId);
        return;
      case 'deleteNotes':
        await deleteDefectNotesBatchFromCloud(ws, item.noteIds);
        return;
      case 'saveSnapshot':
        await saveSnapshotToCloud(ws, uid, item.snapshot);
        return;
      case 'deleteSnapshot':
        await deleteSnapshotFromCloud(ws, item.snapshotId);
        return;
      case 'createChangeRequest':
        await createChangeRequestInCloud(ws, uid, item.request);
        return;
      case 'updateChangeRequestStatus':
        await updateChangeRequestStatusInCloud(
          ws,
          item.reviewerLabel,
          item.requestId,
          item.status,
          item.reviewNote
        );
        return;
      case 'saveModel':
        await saveModelToCloud(ws, uid, item.model);
        return;
      case 'deleteModel':
        await deleteModelFromCloud(ws, item.modelId);
        return;
      case 'savePart':
        await savePartToCloud(ws, uid, item.part);
        return;
      case 'deletePart':
        await deletePartFromCloud(ws, item.partId);
        return;
      case 'saveSection':
        await saveSectionToCloud(ws, uid, item.section);
        return;
      case 'deleteSection':
        await deleteSectionFromCloud(ws, item.sectionId);
        return;
      case 'saveLine':
        await saveLineToCloud(ws, uid, item.line);
        return;
      case 'deleteLine':
        await deleteLineFromCloud(ws, item.lineId);
        return;
      case 'saveLocation':
        await saveLocationToCloud(ws, uid, item.location);
        return;
      case 'deleteLocation':
        await deleteLocationFromCloud(ws, item.locationId);
        return;
      case 'saveDefectDescription':
        await saveDefectDescriptionToCloud(ws, uid, item.defectDescription);
        return;
      case 'deleteDefectDescription':
        await deleteDefectDescriptionFromCloud(ws, item.defectDescriptionId);
        return;
      case 'updateActiveSection':
        await updateWorkspaceSectionInCloud(ws, item.activeSection);
        return;
      case 'updateSecurity':
        await updateWorkspaceSecurityInCloud(ws, item.security);
        return;
    }
  };

  const flushOfflineQueue = async (silent = false): Promise<number> => {
    const user = cloudUserRef.current;
    let ws = cloudWorkspaceRef.current;
    if (!user || !ws) return 0;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return 0;
    if (isSyncingQueueRef.current) return 0;
    if (offlineQueueRef.current.length === 0) return 0;

    isSyncingQueueRef.current = true;
    setIsSyncingQueue(true);
    let syncedCount = 0;

    try {
      try {
        const freshRes = await withServerTimeout(
          verifyWorkspaceMembershipDetailed(ws.workspaceId, user.uid),
          6000
        );
        if (freshRes.status === 'ok') {
          ws = freshRes.workspace;
          cloudWorkspaceRef.current = freshRes.workspace;
          setCloudWorkspace(freshRes.workspace);
        } else if (freshRes.status === 'denied') {
          return 0;
        }
      } catch {
        // Proceed with current workspace snapshot if membership check timed out
      }

      const snapshotQueue = [...offlineQueueRef.current];
      for (const item of snapshotQueue) {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) break;
        if (inFlightQueueIdsRef.current.has(item.id)) continue;
        inFlightQueueIdsRef.current.add(item.id);
        try {
          await withServerTimeout(executeOfflineQueueItem(ws, user.uid, item), 12000);
          syncedCount += 1;
          setOfflineQueue((prev) => {
            const next = prev.filter((q) => q.id !== item.id);
            saveOfflineQueue(next);
            return next;
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          const lower = msg.toLowerCase();
          if (err instanceof OfflineSyncError || isOfflineOrNetworkError(err)) {
            break;
          }
          if (err instanceof WorkspaceAccessError) {
            setOfflineQueue((prev) => {
              const next = prev.filter((q) => q.id !== item.id);
              saveOfflineQueue(next);
              return next;
            });
            clearCachedSession();
            notify('Access Disabled', err.message, 'error');
            void signOutFirebase().catch(() => {});
            break;
          }
          if (
            err instanceof CatalogSyncValidationError ||
            lower.includes('no document to update') ||
            lower.includes('not-found')
          ) {
            setOfflineQueue((prev) => {
              const next = prev.filter((q) => q.id !== item.id);
              saveOfflineQueue(next);
              return next;
            });
            if (err instanceof CatalogSyncValidationError) {
              notify('Sync Validation Issue', err.message, 'error');
            }
            continue;
          }
          if (msg.startsWith('{') && msg.includes('"operationType"')) {
            setOfflineQueue((prev) => {
              const next = prev.filter((q) => q.id !== item.id);
              saveOfflineQueue(next);
              return next;
            });
            setCloudFatalError(err instanceof Error ? err : new Error(msg));
            break;
          }
          break;
        } finally {
          inFlightQueueIdsRef.current.delete(item.id);
        }
      }
      if (syncedCount > 0 && !silent) {
        notify(
          'Offline Data Synced',
          `${syncedCount} pending change(s) synced to cloud server.`,
          'success'
        );
      }
      return syncedCount;
    } finally {
      isSyncingQueueRef.current = false;
      setIsSyncingQueue(false);
    }
  };

  const handleManualCloudSync = async (): Promise<void> => {
    const user = cloudUserRef.current;
    const ws = cloudWorkspaceRef.current;
    if (!user || !ws) {
      setShowCloudModal(true);
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      notify(
        'Offline Mode',
        'Internet is offline. Changes remain saved locally and will sync automatically when online.',
        'error'
      );
      return;
    }
    if (isManualSyncing) return;

    setIsManualSyncing(true);
    try {
      const flushedCount = await flushOfflineQueue(true);
      const latestWs = cloudWorkspaceRef.current ?? ws;
      const lockedSec =
        userWorkspaceLink?.role === 'section'
          ? activeSection || userWorkspaceLink.sectionName || null
          : null;
      attachWorkspaceStream(latestWs, user.uid, lockedSec);
      setCloudFatalError(null);
      notify(
        flushedCount > 0 ? 'Cloud Synced & Refreshed' : 'Cloud Refreshed',
        flushedCount > 0
          ? `${flushedCount} pending change(s) uploaded and live cloud workspace refreshed.`
          : 'Live cloud sync refreshed. All records are up to date.',
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to refresh cloud sync right now.';
      notify('Sync Error', msg, 'error');
    } finally {
      setIsManualSyncing(false);
    }
  };

  const enqueueAndSyncMutation = (item: OfflineQueueItem, notifyWhenOffline = false) => {
    setOfflineQueue((prev) => {
      const next = enqueueOfflineQueueItem(prev, item);
      offlineQueueRef.current = next;
      saveOfflineQueue(next);
      return next;
    });

    const user = cloudUserRef.current;
    const ws = cloudWorkspaceRef.current;
    const online = typeof navigator === 'undefined' ? true : navigator.onLine;

    if (!user || !ws || !online) {
      if (notifyWhenOffline) {
        notify('Saved Offline', 'Change saved on this device and queued for sync.', 'success');
      }
      return;
    }

    if (isSyncingQueueRef.current || inFlightQueueIdsRef.current.has(item.id)) {
      return;
    }

    inFlightQueueIdsRef.current.add(item.id);
    void withServerTimeout(executeOfflineQueueItem(ws, user.uid, item), 12000)
      .then(() => {
        setOfflineQueue((prev) => {
          const next = prev.filter((q) => q.id !== item.id);
          saveOfflineQueue(next);
          return next;
        });
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        if (err instanceof WorkspaceAccessError) {
          setOfflineQueue((prev) => {
            const next = prev.filter((q) => q.id !== item.id);
            saveOfflineQueue(next);
            return next;
          });
          clearCachedSession();
          notify('Access Disabled', err.message, 'error');
          void signOutFirebase().catch(() => {});
        } else if (err instanceof CatalogSyncValidationError) {
          setOfflineQueue((prev) => {
            const next = prev.filter((q) => q.id !== item.id);
            saveOfflineQueue(next);
            return next;
          });
          notify('Sync Validation Issue', err.message, 'error');
        } else if (msg.startsWith('{') && msg.includes('"operationType"')) {
          setOfflineQueue((prev) => {
            const next = prev.filter((q) => q.id !== item.id);
            saveOfflineQueue(next);
            return next;
          });
          setCloudFatalError(err instanceof Error ? err : new Error(msg));
        } else if (notifyWhenOffline) {
          notify('Saved Locally', 'Server unreachable; queued on this device to sync later.', 'success');
        }
      })
      .finally(() => {
        inFlightQueueIdsRef.current.delete(item.id);
      });
  };

  const runCloudTask = (task: () => Promise<void>) => {
    void withServerTimeout(task(), 6000).catch((err) => {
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
    requestsBaselineReadyRef.current = false;
    seenRequestStatusRef.current = new Map();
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
        onModels: (list) =>
          setModels(mergeCatalogWithOfflineQueue({ models: list }, offlineQueueRef.current).models ?? list),
        onParts: (list) =>
          setParts(mergeCatalogWithOfflineQueue({ parts: list }, offlineQueueRef.current).parts ?? list),
        onSections: (list) =>
          setSections(
            mergeCatalogWithOfflineQueue({ sections: list }, offlineQueueRef.current).sections ?? list
          ),
        onLines: (list) =>
          setLines(mergeCatalogWithOfflineQueue({ lines: list }, offlineQueueRef.current).lines ?? list),
        onLocations: (list) => {
          const merged =
            mergeCatalogWithOfflineQueue({ locations: list }, offlineQueueRef.current).locations ??
            list;
          setLocations(merged);
          if (ws.ownerId === uid && list.length === 0) {
            const seedFlagKey = `royal_fan_qc_loc_seeded_${ws.workspaceId}`;
            let alreadySeeded = false;
            try {
              alreadySeeded = Boolean(localStorage.getItem(seedFlagKey));
            } catch {
              // ignore storage errors
            }
            if (!alreadySeeded) {
              try {
                localStorage.setItem(seedFlagKey, '1');
              } catch {
                // ignore storage errors
              }
              const nowIso = new Date().toISOString();
              for (const loc of INITIAL_LOCATIONS) {
                void saveLocationToCloud(ws, uid, { ...loc, updatedAt: nowIso }).catch(() => {});
              }
            }
          }
        },
        onDefectDescriptions: (list) =>
          setDefectDescriptions(
            mergeCatalogWithOfflineQueue({ defectDescriptions: list }, offlineQueueRef.current)
              .defectDescriptions ?? list
          ),
        onNotes: (list) => {
          const merged = mergeNotesWithOfflineQueue(list, offlineQueueRef.current);
          setNotes(merged);
          setNextSerial((prev) => computeNextAutoSerial(merged, prev));
        },
        onSnapshots: (list) =>
          setSnapshots(mergeSnapshotsWithOfflineQueue(list, offlineQueueRef.current)),
        onSectionAccounts: (list) => setSectionAccounts(list),
        onChangeRequests: (list) => {
          const merged = mergeChangeRequestsWithOfflineQueue(list, offlineQueueRef.current);
          if (!requestsBaselineReadyRef.current) {
            const baseline = new Map<string, ChangeRequestStatus>();
            merged.forEach((r) => baseline.set(r.id, r.status));
            seenRequestStatusRef.current = baseline;
            requestsBaselineReadyRef.current = true;
          } else {
            const prevMap = seenRequestStatusRef.current;
            const currentNotes = notesRef.current;
            const lockedSec = sectionLockRef.current?.trim().toLowerCase() || '';

            if (!lockedSec) {
              // Admin: alert on newly submitted pending user requests from other users
              const incomingPending = merged.filter(
                (r) =>
                  r.status === 'pending' &&
                  !prevMap.has(r.id) &&
                  r.requestedByUid !== uid
              );
              if (incomingPending.length > 0) {
                const latest = incomingPending[0];
                const targetNote = currentNotes.find((n) => n.id === latest.noteId);
                const serialLabel =
                  targetNote?.defectCode || latest.proposedNote?.defectCode
                    ? `#${targetNote?.defectCode || latest.proposedNote?.defectCode}`
                    : 'entry';
                const actionLabel = latest.requestType === 'delete' ? 'Delete' : 'Edit';
                const scopeLabel = latest.sectionName
                  ? `${latest.requestedByInspector} (${latest.sectionName})`
                  : latest.requestedByInspector;
                const msg =
                  incomingPending.length === 1
                    ? `${scopeLabel} requested ${actionLabel} on ${serialLabel}.`
                    : `${incomingPending.length} new floor user requests received (${scopeLabel} · ${actionLabel} ${serialLabel}).`;
                notifyRef.current('New User Request', msg, 'success');
                playRequestNotificationChime();
                triggerBrowserRequestNotification('Royal Fan QC — New User Request', msg);
              }
            } else {
              // Floor/Section User: alert when their pending request is approved or rejected
              const resolvedMine = merged.filter((r) => {
                const prevStatus = prevMap.get(r.id);
                if (prevStatus !== 'pending' || r.status === 'pending') return false;
                return (
                  r.requestedByUid === uid ||
                  r.sectionName.trim().toLowerCase() === lockedSec
                );
              });
              if (resolvedMine.length > 0) {
                const latest = resolvedMine[0];
                const targetNote = currentNotes.find((n) => n.id === latest.noteId);
                const serialLabel =
                  targetNote?.defectCode || latest.proposedNote?.defectCode
                    ? `#${targetNote?.defectCode || latest.proposedNote?.defectCode}`
                    : 'entry';
                const isApproved = latest.status === 'approved';
                const title = isApproved ? 'Request Approved' : 'Request Rejected';
                const msg = `${latest.requestType === 'delete' ? 'Delete' : 'Edit'} request for ${serialLabel} was ${latest.status} by ${latest.reviewedBy || 'Admin'}.`;
                notifyRef.current(title, msg, isApproved ? 'success' : 'error');
                playRequestNotificationChime();
                triggerBrowserRequestNotification(`Royal Fan QC — ${title}`, msg);
              }
            }

            const nextMap = new Map<string, ChangeRequestStatus>();
            merged.forEach((r) => nextMap.set(r.id, r.status));
            seenRequestStatusRef.current = nextMap;
          }
          setChangeRequests(merged);
        },
        onError: (err) => setCloudFatalError(err),
      },
      { isOwner: !lockedSectionName && ws.ownerId === uid }
    );
  };

  const initializeCloudSessionForUser = async (
    firebaseUser: { uid: string; email: string | null; displayName: string | null },
    isMountedCheck: () => boolean
  ) => {
    const cachedSession = loadCachedSession(firebaseUser.uid);
    const linkRes = await getUserWorkspaceLinkDetailed(firebaseUser.uid);
    if (!isMountedCheck()) return;

    if (linkRes.status === 'offline') {
      if (cachedSession) {
        usingOfflineSessionCacheRef.current = true;
        setUserWorkspaceLink(cachedSession.userWorkspaceLink);
        const lockedSec =
          cachedSession.userWorkspaceLink?.role === 'section'
            ? cachedSession.userWorkspaceLink.sectionName
            : null;
        if (lockedSec) setActiveSection(lockedSec);
        attachWorkspaceStream(cachedSession.workspace, firebaseUser.uid, lockedSec);
        return;
      }
      usingOfflineSessionCacheRef.current = true;
      return;
    }

    const link = linkRes.status === 'ok' ? linkRes.link : null;
    setUserWorkspaceLink(link);

    if (link?.role === 'section' && link.workspaceId) {
      const memberRes = await verifyWorkspaceMembershipDetailed(link.workspaceId, firebaseUser.uid);
      if (!isMountedCheck()) return;
      if (memberRes.status === 'offline') {
        usingOfflineSessionCacheRef.current = true;
        const offlineWs: CloudWorkspaceDoc =
          cachedSession?.workspace?.workspaceId === link.workspaceId
            ? cachedSession.workspace
            : {
                workspaceId: link.workspaceId,
                ownerId: link.workspaceId,
                name: 'Defect Note Database',
                activeSection: link.sectionName,
                nextSerial: latestSeedRef.current.nextSerial,
                memberUids: [link.workspaceId, firebaseUser.uid],
                security: latestSeedRef.current.security,
              };
        setActiveSection(link.sectionName);
        attachWorkspaceStream(offlineWs, firebaseUser.uid, link.sectionName);
        return;
      }
      if (memberRes.status === 'denied') {
        clearCachedSession();
        await signOutFirebase();
        if (!isMountedCheck()) return;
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
      usingOfflineSessionCacheRef.current = false;
      saveCachedSession({
        uid: firebaseUser.uid,
        workspace: memberRes.workspace,
        userWorkspaceLink: link,
        savedAt: new Date().toISOString(),
      });
      setActiveSection(link.sectionName);
      attachWorkspaceStream(memberRes.workspace, firebaseUser.uid, link.sectionName);
      return;
    }

    if (!link) {
      const emailLower = (firebaseUser.email || '').trim().toLowerCase();
      const isProvisionedSectionEmail =
        (emailLower.endsWith(`@${SECTION_EMAIL_DOMAIN}`) ||
          emailLower.endsWith(`@${LEGACY_SECTION_EMAIL_DOMAIN}`)) &&
        emailLower !== SUPER_ADMIN_EMAIL;
      if (isProvisionedSectionEmail) {
        const ownRes = await verifyWorkspaceMembershipDetailed(firebaseUser.uid, firebaseUser.uid);
        if (!isMountedCheck()) return;
        if (ownRes.status === 'offline') {
          usingOfflineSessionCacheRef.current = true;
          if (cachedSession) {
            setUserWorkspaceLink(cachedSession.userWorkspaceLink);
            const lockedSec =
              cachedSession.userWorkspaceLink?.role === 'section'
                ? cachedSession.userWorkspaceLink.sectionName
                : null;
            if (lockedSec) setActiveSection(lockedSec);
            attachWorkspaceStream(cachedSession.workspace, firebaseUser.uid, lockedSec);
          }
          return;
        }
        if (ownRes.status === 'denied') {
          clearCachedSession();
          await signOutFirebase();
          if (!isMountedCheck()) return;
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
      const targetRes = await verifyWorkspaceMembershipDetailed(targetWsId, firebaseUser.uid);
      if (targetRes.status === 'ok') {
        activeWs = targetRes.workspace;
      } else if (targetRes.status === 'offline' && cachedSession?.workspace?.workspaceId === targetWsId) {
        usingOfflineSessionCacheRef.current = true;
        activeWs = cachedSession.workspace;
      } else if (targetRes.status === 'denied') {
        try {
          localStorage.removeItem(STORAGE_KEYS.workspaceId);
        } catch {
          // Ignore storage errors
        }
      }
    }

    if (!activeWs) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false && cachedSession) {
        usingOfflineSessionCacheRef.current = true;
        activeWs = cachedSession.workspace;
      } else {
        activeWs = await ensureUserWorkspace(firebaseUser.uid, latestSeedRef.current);
      }
    }

    if (!isMountedCheck()) return;
    attachWorkspaceStream(activeWs, firebaseUser.uid, null);

    let ownerLink: UserWorkspaceLink | null = link;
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
      ).catch(() => {
        // Offline owner link sync is non-blocking
      });
      ownerLink = {
        uid: firebaseUser.uid,
        workspaceId: activeWs.workspaceId,
        username: ownerLabel,
        sectionName: '',
        inspectorName: ownerInspector,
        role: 'owner',
      };
      setUserWorkspaceLink(ownerLink);
    }

    usingOfflineSessionCacheRef.current = typeof navigator !== 'undefined' && navigator.onLine === false;
    saveCachedSession({
      uid: firebaseUser.uid,
      workspace: activeWs,
      userWorkspaceLink: ownerLink,
      savedAt: new Date().toISOString(),
    });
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
        await initializeCloudSessionForUser(info, () => isMounted);
      } catch (err) {
        if (!isMounted) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.startsWith('{') && msg.includes('"operationType"')) {
          setCloudFatalError(err instanceof Error ? err : new Error(msg));
        } else if (isOfflineOrNetworkError(err)) {
          const cachedSession = loadCachedSession(firebaseUser.uid);
          if (cachedSession) {
            usingOfflineSessionCacheRef.current = true;
            setUserWorkspaceLink(cachedSession.userWorkspaceLink);
            const lockedSec =
              cachedSession.userWorkspaceLink?.role === 'section'
                ? cachedSession.userWorkspaceLink.sectionName
                : null;
            if (lockedSec) setActiveSection(lockedSec);
            attachWorkspaceStream(cachedSession.workspace, firebaseUser.uid, lockedSec);
          }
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

  useEffect(() => {
    if (!isOnline || !cloudUser) return;
    let active = true;
    const reconnectAndFlush = async () => {
      if (usingOfflineSessionCacheRef.current || !cloudWorkspace) {
        try {
          await initializeCloudSessionForUser(cloudUser, () => active);
        } catch {
          // Will retry on next reconnect
        }
      }
      if (active && offlineQueueRef.current.length > 0) {
        await flushOfflineQueue(false);
      }
    };
    void reconnectAndFlush();
    return () => {
      active = false;
    };
  }, [isOnline, cloudUser?.uid, cloudWorkspace?.workspaceId]);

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

    const updatedLocations: LocationSpec[] = [];
    const nextLocations = locations.map((loc) => {
      const res = replaceSectionList(loc.sectionNames);
      if (!res.changed) return loc;
      const nextLoc = { ...loc, sectionNames: res.next, updatedAt: nowIso };
      updatedLocations.push(nextLoc);
      return nextLoc;
    });
    if (updatedLocations.length > 0) setLocations(nextLocations);

    const updatedDefectDescriptions: DefectDescriptionSpec[] = [];
    const nextDefectDescriptions = defectDescriptions.map((desc) => {
      const res = replaceSectionList(desc.sectionNames);
      if (!res.changed) return desc;
      const nextDesc = { ...desc, sectionNames: res.next, updatedAt: nowIso };
      updatedDefectDescriptions.push(nextDesc);
      return nextDesc;
    });
    if (updatedDefectDescriptions.length > 0) setDefectDescriptions(nextDefectDescriptions);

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
        for (const loc of updatedLocations) {
          await saveLocationToCloud(cloudWorkspace, cloudUser.uid, loc);
        }
        for (const desc of updatedDefectDescriptions) {
          await saveDefectDescriptionToCloud(cloudWorkspace, cloudUser.uid, desc);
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

    const locationsToDelete: LocationSpec[] = [];
    const locationsToUpdate: LocationSpec[] = [];
    const nextLocations: LocationSpec[] = [];
    for (const loc of locations) {
      const res = stripSection(loc.sectionNames);
      if (!res.changed) {
        nextLocations.push(loc);
      } else if (res.becameEmpty) {
        locationsToDelete.push(loc);
      } else {
        const updated = { ...loc, sectionNames: res.next, updatedAt: nowIso };
        locationsToUpdate.push(updated);
        nextLocations.push(updated);
      }
    }
    if (locationsToDelete.length > 0 || locationsToUpdate.length > 0) {
      setLocations(nextLocations);
    }

    const defectDescriptionsToDelete: DefectDescriptionSpec[] = [];
    const defectDescriptionsToUpdate: DefectDescriptionSpec[] = [];
    const nextDefectDescriptions: DefectDescriptionSpec[] = [];
    for (const desc of defectDescriptions) {
      const res = stripSection(desc.sectionNames);
      if (!res.changed) {
        nextDefectDescriptions.push(desc);
      } else if (res.becameEmpty) {
        defectDescriptionsToDelete.push(desc);
      } else {
        const updated = { ...desc, sectionNames: res.next, updatedAt: nowIso };
        defectDescriptionsToUpdate.push(updated);
        nextDefectDescriptions.push(updated);
      }
    }
    if (defectDescriptionsToDelete.length > 0 || defectDescriptionsToUpdate.length > 0) {
      setDefectDescriptions(nextDefectDescriptions);
    }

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
        for (const loc of locationsToDelete) {
          await deleteLocationFromCloud(syncedWs, loc.id);
        }
        for (const loc of locationsToUpdate) {
          await saveLocationToCloud(syncedWs, cloudUser.uid, loc);
        }
        for (const desc of defectDescriptionsToDelete) {
          await deleteDefectDescriptionFromCloud(syncedWs, desc.id);
        }
        for (const desc of defectDescriptionsToUpdate) {
          await saveDefectDescriptionToCloud(syncedWs, cloudUser.uid, desc);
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
      const deletedIds = new Set<string>();
      for (const acc of accountsToDelete) {
        try {
          await deleteSectionAuthAccount(acc.email || acc.username, acc.accessPassword);
        } catch {}
        await deleteSectionAccountFromCloud(cloudWorkspace, cloudUser.uid, acc.id, true);
        deletedIds.add(acc.id);
      }
      const remainingMembers = cloudWorkspace.memberUids.filter((m) => !deletedIds.has(m));
      await updateWorkspaceMembersInCloud(
        { ...cloudWorkspace, memberUids: remainingMembers },
        cloudUser.uid,
        remainingMembers
      );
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
      requestsBaselineReadyRef.current = false;
      seenRequestStatusRef.current = new Map();
      clearCachedSession();
      await signOutFirebase();
      setCloudUser(null);
      setCloudWorkspace(null);
      setUserWorkspaceLink(null);
      setSectionAccounts([]);
      setChangeRequests([]);
      setShowRequestNotifications(false);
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
    localStorage.setItem(STORAGE_KEYS.locations, JSON.stringify(locations));
  }, [locations]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.defectDescriptions, JSON.stringify(defectDescriptions));
  }, [defectDescriptions]);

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
      localStorage.setItem(
        STORAGE_KEYS.seenRequestNotifs,
        JSON.stringify(acknowledgedRequestKeys.slice(-100))
      );
    } catch {
      // Ignore storage errors
    }
  }, [acknowledgedRequestKeys]);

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
        enqueueAndSyncMutation({
          id: makeOfflineQueueId('sec'),
          createdAt: new Date().toISOString(),
          type: 'updateSecurity',
          security: merged,
        });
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
        enqueueAndSyncMutation({
          id: makeOfflineQueueId('ws-sec'),
          createdAt: new Date().toISOString(),
          type: 'updateActiveSection',
          activeSection: name,
        });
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
    if (!isSectionUser) {
      notify(
        'Entry Restricted',
        'Super Admin and Main Office Cloud cannot enter defect notes. Entry is only for Floor Users.',
        'error'
      );
      return;
    }
    // Strictly auto-assign independent sequential serial number per section (manual override disabled)
    const enforcedSection =
      activeSection.trim() || userWorkspaceLink?.sectionName?.trim() || newNote.sectionName?.trim() || '';
    const assignedNumber = computeNextSectionAutoSerial(notesRef.current, enforcedSection);
    const assignedCode = formatDefectCode(assignedNumber);
    const nextSerialAfter = Math.max(nextSerial, computeNextAutoSerial(notesRef.current, nextSerial));

    const noteWithCode: DefectNote = {
      ...newNote,
      sectionName: enforcedSection,
      defectCode: assignedCode,
      enteredByInspector: currentInspectorName,
      enteredByUsername: currentUsername,
      ...(cloudUser?.uid ? { enteredByUid: cloudUser.uid } : {}),
    };
    notesRef.current = [noteWithCode, ...notesRef.current];
    setNotes((prev) => [noteWithCode, ...prev]);
    setNextSerial(nextSerialAfter);

    enqueueAndSyncMutation({
      id: makeOfflineQueueId('add-note'),
      createdAt: new Date().toISOString(),
      type: 'addNote',
      note: noteWithCode,
      nextSerialAfter,
    });
  };

  const handleAddNotesBatch = (newNotes: DefectNote[]) => {
    if (!isSectionUser) {
      notify(
        'Entry Restricted',
        'Super Admin and Main Office Cloud cannot enter defect notes. Entry is only for Floor Users.',
        'error'
      );
      return;
    }
    if (newNotes.length === 0) return;

    const enforcedSection =
      activeSection.trim() ||
      userWorkspaceLink?.sectionName?.trim() ||
      newNotes[0]?.sectionName?.trim() ||
      '';
    const assignedNumber = computeNextSectionAutoSerial(notesRef.current, enforcedSection);
    const assignedCode = formatDefectCode(assignedNumber);
    const nextSerialAfter = Math.max(nextSerial, computeNextAutoSerial(notesRef.current, nextSerial));

    const preparedNotes: DefectNote[] = newNotes.map((note) => ({
      ...note,
      sectionName: enforcedSection,
      defectCode: assignedCode,
      enteredByInspector: currentInspectorName,
      enteredByUsername: currentUsername,
      ...(cloudUser?.uid ? { enteredByUid: cloudUser.uid } : {}),
    }));

    notesRef.current = [...preparedNotes, ...notesRef.current];
    setNotes((prev) => [...preparedNotes, ...prev]);
    setNextSerial(nextSerialAfter);

    const nowIso = new Date().toISOString();
    const batchItems: OfflineQueueItem[] = preparedNotes.map((noteWithCode) => ({
      id: makeOfflineQueueId('add-note'),
      createdAt: nowIso,
      type: 'addNote',
      note: noteWithCode,
      nextSerialAfter,
    }));

    setOfflineQueue((prev) => {
      let next = prev;
      for (const item of batchItems) {
        next = enqueueOfflineQueueItem(next, item);
      }
      offlineQueueRef.current = next;
      saveOfflineQueue(next);
      return next;
    });

    const online = typeof navigator === 'undefined' ? true : navigator.onLine;
    if (cloudUserRef.current && cloudWorkspaceRef.current && online) {
      void flushOfflineQueue(true);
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
    const preservedSerial = existing?.defectCode || patch.defectCode || undefined;
    const merged = existing
      ? { ...existing, ...patch, defectCode: preservedSerial, ...revisionMeta }
      : null;
    setNotes((prev) =>
      prev.map((n) =>
        n.id === id ? { ...n, ...patch, defectCode: preservedSerial, ...revisionMeta } : n
      )
    );
    if (merged) {
      enqueueAndSyncMutation({
        id: makeOfflineQueueId('upd-note'),
        createdAt: new Date().toISOString(),
        type: 'updateNote',
        noteId: id,
        note: merged,
      });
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
    enqueueAndSyncMutation({
      id: makeOfflineQueueId('del-note'),
      createdAt: new Date().toISOString(),
      type: 'deleteNote',
      noteId: id,
    });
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
    if (ids.length > 0) {
      enqueueAndSyncMutation({
        id: makeOfflineQueueId('del-notes'),
        createdAt: new Date().toISOString(),
        type: 'deleteNotes',
        noteIds: ids,
      });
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
        ? {
            proposedNote: {
              ...payload.proposedNote,
              defectCode: targetNote.defectCode || payload.proposedNote.defectCode || '',
            },
          }
        : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    setChangeRequests((prev) => [req, ...prev]);
    enqueueAndSyncMutation({
      id: makeOfflineQueueId('creq'),
      createdAt: nowIso,
      type: 'createChangeRequest',
      request: req,
    });
    const isOfflineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
    notify(
      payload.requestType === 'edit'
        ? isOfflineNow
          ? 'Edit Request Saved Offline'
          : 'Edit Request Sent'
        : isOfflineNow
          ? 'Delete Request Saved Offline'
          : 'Delete Request Sent',
      isOfflineNow
        ? 'Saved on this device; will sync to Main Office Admin automatically.'
        : 'Submitted to Main Office Admin for approval.',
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
          defectCode: existing.defectCode || req.proposedNote.defectCode || undefined,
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
        enqueueAndSyncMutation({
          id: makeOfflineQueueId('upd-note'),
          createdAt: nowIso,
          type: 'updateNote',
          noteId: existing.id,
          note: mergedNote,
        });
      }
    } else if (req.requestType === 'delete') {
      setNotes((prev) => prev.filter((n) => n.id !== req.noteId));
      enqueueAndSyncMutation({
        id: makeOfflineQueueId('del-note'),
        createdAt: nowIso,
        type: 'deleteNote',
        noteId: req.noteId,
      });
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
    enqueueAndSyncMutation({
      id: makeOfflineQueueId('creq-status'),
      createdAt: nowIso,
      type: 'updateChangeRequestStatus',
      requestId,
      status: 'approved',
      reviewerLabel: currentInspectorName,
    });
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
    enqueueAndSyncMutation({
      id: makeOfflineQueueId('creq-status'),
      createdAt: nowIso,
      type: 'updateChangeRequestStatus',
      requestId,
      status: 'rejected',
      reviewerLabel: currentInspectorName,
      reviewNote,
    });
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
    enqueueAndSyncMutation({
      id: makeOfflineQueueId('save-model'),
      createdAt: new Date().toISOString(),
      type: 'saveModel',
      model,
    });
    for (const p of partsToSync) {
      enqueueAndSyncMutation({
        id: makeOfflineQueueId('save-part'),
        createdAt: new Date().toISOString(),
        type: 'savePart',
        part: p,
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
    enqueueAndSyncMutation({
      id: makeOfflineQueueId('save-part'),
      createdAt: new Date().toISOString(),
      type: 'savePart',
      part: linkedPart,
    });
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
    enqueueAndSyncMutation({
      id: makeOfflineQueueId('save-sec'),
      createdAt: new Date().toISOString(),
      type: 'saveSection',
      section,
    });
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
    enqueueAndSyncMutation({
      id: makeOfflineQueueId('del-model'),
      createdAt: nowIso,
      type: 'deleteModel',
      modelId,
    });
    for (const p of partsToSync) {
      enqueueAndSyncMutation({
        id: makeOfflineQueueId('save-part'),
        createdAt: nowIso,
        type: 'savePart',
        part: p,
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
    enqueueAndSyncMutation({
      id: makeOfflineQueueId('del-part'),
      createdAt: new Date().toISOString(),
      type: 'deletePart',
      partId,
    });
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
    enqueueAndSyncMutation({
      id: makeOfflineQueueId('del-sec'),
      createdAt: new Date().toISOString(),
      type: 'deleteSection',
      sectionId,
    });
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
    const nowIso = new Date().toISOString();
    enqueueAndSyncMutation({
      id: makeOfflineQueueId('save-line'),
      createdAt: nowIso,
      type: 'saveLine',
      line,
    });
    for (const n of renamedNotes) {
      enqueueAndSyncMutation({
        id: makeOfflineQueueId('upd-note'),
        createdAt: nowIso,
        type: 'updateNote',
        noteId: n.id,
        note: n,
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
    enqueueAndSyncMutation({
      id: makeOfflineQueueId('del-line'),
      createdAt: new Date().toISOString(),
      type: 'deleteLine',
      lineId: id,
    });
  };

  const handleSaveLocation = (location: LocationSpec) => {
    if (isSectionUser) {
      notify(
        'Admin Access Required',
        'Floor users cannot add or edit Locations.',
        'error'
      );
      return;
    }
    setLocations((prev) => {
      const exists = prev.some((loc) => loc.id === location.id);
      if (exists) return prev.map((loc) => (loc.id === location.id ? location : loc));
      return [location, ...prev];
    });
    enqueueAndSyncMutation({
      id: makeOfflineQueueId('save-loc'),
      createdAt: new Date().toISOString(),
      type: 'saveLocation',
      location,
    });
  };

  const handleDeleteLocation = (locationId: string) => {
    if (isSectionUser) {
      notify(
        'Admin Access Required',
        'Floor users cannot delete Locations.',
        'error'
      );
      return;
    }
    const target = locations.find((loc) => loc.id === locationId);
    setLocations((prev) => prev.filter((loc) => loc.id !== locationId));
    enqueueAndSyncMutation({
      id: makeOfflineQueueId('del-loc'),
      createdAt: new Date().toISOString(),
      type: 'deleteLocation',
      locationId,
    });
    notify(
      'Location Deleted',
      target ? `"${target.name}" removed from Locations registry.` : 'Location removed.',
      'success'
    );
  };

  const handleSaveDefectDescription = (defectDescription: DefectDescriptionSpec) => {
    if (isSectionUser) {
      notify(
        'Admin Access Required',
        'Floor users cannot add or edit Defect Descriptions.',
        'error'
      );
      return;
    }
    setDefectDescriptions((prev) => {
      const exists = prev.some((d) => d.id === defectDescription.id);
      if (exists) return prev.map((d) => (d.id === defectDescription.id ? defectDescription : d));
      return [defectDescription, ...prev];
    });
    enqueueAndSyncMutation({
      id: makeOfflineQueueId('save-desc'),
      createdAt: new Date().toISOString(),
      type: 'saveDefectDescription',
      defectDescription,
    });
  };

  const handleDeleteDefectDescription = (defectDescriptionId: string) => {
    if (isSectionUser) {
      notify(
        'Admin Access Required',
        'Floor users cannot delete Defect Descriptions.',
        'error'
      );
      return;
    }
    const target = defectDescriptions.find((d) => d.id === defectDescriptionId);
    setDefectDescriptions((prev) => prev.filter((d) => d.id !== defectDescriptionId));
    enqueueAndSyncMutation({
      id: makeOfflineQueueId('del-desc'),
      createdAt: new Date().toISOString(),
      type: 'deleteDefectDescription',
      defectDescriptionId,
    });
    notify(
      'Defect Description Deleted',
      target
        ? `"${target.name}" removed from Defect Descriptions registry.`
        : 'Defect Description removed.',
      'success'
    );
  };

  const handleSaveSnapshot = (snap: SavedSummarySnapshot) => {
    setSnapshots((prev) => [snap, ...prev]);
    enqueueAndSyncMutation({
      id: makeOfflineQueueId('save-snap'),
      createdAt: new Date().toISOString(),
      type: 'saveSnapshot',
      snapshot: snap,
    });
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
    enqueueAndSyncMutation({
      id: makeOfflineQueueId('del-snap'),
      createdAt: new Date().toISOString(),
      type: 'deleteSnapshot',
      snapshotId: id,
    });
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
    setLocations(INITIAL_LOCATIONS);
    setDefectDescriptions(INITIAL_DEFECT_DESCRIPTIONS);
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

  const unreadNotificationsCount = useMemo(() => {
    if (!isSectionUser) return pendingApprovalsCount;
    const ack = new Set(acknowledgedRequestKeys);
    return visibleChangeRequests.filter(
      (r) => r.status !== 'pending' && !ack.has(`${r.id}:${r.status}`)
    ).length;
  }, [isSectionUser, pendingApprovalsCount, visibleChangeRequests, acknowledgedRequestKeys]);

  const handleMarkRequestNotificationsRead = () => {
    const keys = visibleChangeRequests
      .filter((r) => r.status !== 'pending')
      .map((r) => `${r.id}:${r.status}`);
    if (keys.length === 0) return;
    setAcknowledgedRequestKeys((prev) => Array.from(new Set([...prev, ...keys])));
  };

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
    if (
      isSectionUser &&
      activeTab !== 'defects' &&
      activeTab !== 'ledger' &&
      activeTab !== 'settings'
    ) {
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
    activeTab === 'dashboard'
      ? 'QC Dashboard'
      : activeTab === 'defects'
        ? isSectionUser
          ? 'Entry'
          : 'Defect Notes'
        : activeTab === 'ledger'
          ? 'QC Ledger'
          : activeTab === 'summary'
            ? 'Summary Builder'
            : activeTab === 'validation'
              ? 'Models & Parts'
              : activeTab === 'settings'
                ? isSectionUser
                  ? 'Cloud'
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
          {!isSectionUser && (
            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              className={`flex min-h-[44px] w-full items-center justify-between rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
                activeTab === 'dashboard'
                  ? 'bg-blue-700 text-white shadow-xs'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5 whitespace-nowrap">
                <LayoutDashboard className="h-4 w-4 shrink-0" />
                <span>QC Dashboard</span>
              </span>
              <span className={`font-mono text-xs tabular-nums ${activeTab === 'dashboard' ? 'text-blue-100' : 'text-slate-400'}`}>Live</span>
            </button>
          )}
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
            {!isSectionUser && (
              <span className="flex items-center gap-1.5">
                {pendingApprovalsCount > 0 && (
                  <span className="rounded bg-amber-400 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-950 tabular-nums">
                    {pendingApprovalsCount} req
                  </span>
                )}
                <span
                  className={`font-mono text-xs tabular-nums ${
                    activeTab === 'defects' ? 'text-blue-100' : 'text-slate-400'
                  }`}
                >
                  {visibleNotesForUser.length}
                </span>
              </span>
            )}
          </button>

          {isSectionUser && (
            <button
              type="button"
              onClick={() => setActiveTab('ledger')}
              className={`flex min-h-[44px] w-full items-center justify-between rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
                activeTab === 'ledger'
                  ? 'bg-blue-700 text-white shadow-xs'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5 whitespace-nowrap">
                <FileText className="h-4 w-4 shrink-0" />
                <span>QC Ledger</span>
              </span>
              <span
                className={`font-mono text-xs tabular-nums ${
                  activeTab === 'ledger' ? 'text-blue-100' : 'text-slate-400'
                }`}
              >
                {visibleNotesForUser.length}
              </span>
            </button>
          )}

          {!isSectionUser && (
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
                <span>Summary Builder</span>
              </span>
              <span
                className={`font-mono text-xs tabular-nums ${
                  activeTab === 'summary' ? 'text-blue-100' : 'text-slate-400'
                }`}
              >
                {snapshots.length}
              </span>
            </button>
          )}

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
                {models.length}/{parts.length}/{sections.length}/{locations.length}/
                {defectDescriptions.length}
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
              <span>{isSectionUser ? 'Cloud' : 'Settings'}</span>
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

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowCloudModal(true)}
              className="flex min-h-[42px] min-w-0 flex-1 items-center justify-between rounded-lg border border-white/15 bg-white/10 px-3 py-2 text-left text-xs font-medium text-white transition-colors hover:bg-white/15 cursor-pointer"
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

            {cloudUser && (
              <button
                type="button"
                disabled={cloudConnecting || isManualSyncing || isSyncingQueue}
                onClick={() => void handleManualCloudSync()}
                title="Sync Now / Refresh Cloud"
                aria-label="Sync Now / Refresh Cloud"
                className="flex min-h-[42px] min-w-[42px] shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/10 px-2.5 text-xs font-semibold text-sky-200 transition-colors hover:bg-white/20 hover:text-white disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw
                  className={`h-4 w-4 ${isManualSyncing || isSyncingQueue ? 'animate-spin' : ''}`}
                />
              </button>
            )}
          </div>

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
        <OfflineIndicator
          pendingSyncCount={offlineQueue.length}
          isSyncing={isSyncingQueue}
          onSyncNow={() => void flushOfflineQueue(false)}
        />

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
              onClick={() => {
                setShowRequestNotifications((prev) => !prev);
                if (isSectionUser) {
                  handleMarkRequestNotificationsRead();
                }
              }}
              aria-label={`User Request Notifications${unreadNotificationsCount > 0 ? ` (${unreadNotificationsCount} unread)` : ''}`}
              className={`relative inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                unreadNotificationsCount > 0
                  ? 'border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Bell className="h-4 w-4 shrink-0" />
              <span className="hidden lg:inline">Requests</span>
              {unreadNotificationsCount > 0 && (
                <span className="inline-flex min-w-[18px] items-center justify-center rounded bg-[#E9222A] px-1 py-0.5 font-mono text-[10px] font-bold leading-none text-white tabular-nums">
                  {unreadNotificationsCount}
                </span>
              )}
            </button>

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

            {cloudUser && (
              <button
                type="button"
                disabled={cloudConnecting || isManualSyncing || isSyncingQueue}
                onClick={() => void handleManualCloudSync()}
                title="Sync Now / Refresh Cloud"
                aria-label="Sync Now / Refresh Cloud"
                className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-2.5 py-2 text-xs font-semibold text-blue-900 transition-colors hover:bg-blue-100 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw
                  className={`h-4 w-4 shrink-0 ${
                    isManualSyncing || isSyncingQueue ? 'animate-spin' : ''
                  }`}
                />
                <span className="hidden sm:inline">
                  {isManualSyncing || isSyncingQueue
                    ? 'Syncing...'
                    : offlineQueue.length > 0
                      ? `Sync (${offlineQueue.length})`
                      : 'Sync Now'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowDevInfo(true)}
              aria-label="Developer Information"
              className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Info className="h-4 w-4 text-slate-600 shrink-0" />
              <span className="hidden sm:inline">Developer</span>
            </button>
            {!isSectionUser && activeTab !== 'summary' && (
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
            {!isSectionUser && activeTab === 'dashboard' && (
              <DashboardView
                notes={visibleNotesForUser}
                models={models}
                parts={parts}
                lines={lines}
                sections={sections}
                activeSection={activeSection || userWorkspaceLink?.sectionName || ''}
                inspectorName={currentInspectorName}
                pendingApprovalsCount={pendingApprovalsCount}
                onOpenEntries={() => setActiveTab('defects')}
                onOpenReports={() => setActiveTab('summary')}
              />
            )}
            {(activeTab === 'defects' || (isSectionUser && activeTab === 'ledger')) && (
              <DefectNotesView
                models={models}
                parts={parts}
                sections={sections}
                lines={lines}
                locations={locations}
                defectDescriptions={defectDescriptions}
                notes={visibleNotesForUser}
                nextDefectCode={formatDefectCode(
                  computeNextSectionAutoSerial(
                    notes,
                    isSectionUser ? activeSection || userWorkspaceLink?.sectionName || '' : activeSection
                  )
                )}
                activeSection={activeSection}
                isSectionLocked={isSectionUser}
                floorSectionTab={
                  isSectionUser ? (activeTab === 'ledger' ? 'ledger' : 'entry') : undefined
                }
                sectionAccounts={sectionAccounts}
                security={effectiveSecurity}
                currentUserUid={cloudUser?.uid}
                currentInspectorName={currentInspectorName}
                changeRequests={visibleChangeRequests}
                onAddNote={handleAddNote}
                onAddNotesBatch={handleAddNotesBatch}
                onUpdateNote={handleUpdateNote}
                onDeleteNote={handleDeleteNote}
                onDeleteNotes={handleDeleteNotes}
                onSubmitChangeRequest={handleSubmitChangeRequest}
                onApproveChangeRequest={handleApproveChangeRequest}
                onRejectChangeRequest={handleRejectChangeRequest}
                onNotify={notify}
              />
            )}

            {!isSectionUser && activeTab === 'summary' && (
              <SummaryView
                models={models}
                parts={parts}
                sections={sections}
                lines={lines}
                locations={locations}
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
                locations={locations}
                defectDescriptions={defectDescriptions}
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
                onSaveLocation={handleSaveLocation}
                onSaveDefectDescription={handleSaveDefectDescription}
                onDeleteModel={handleDeleteModel}
                onDeletePart={handleDeletePart}
                onDeleteSection={handleDeleteSectionItem}
                onDeleteLocation={handleDeleteLocation}
                onDeleteDefectDescription={handleDeleteDefectDescription}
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
                onManualCloudSync={handleManualCloudSync}
                isSyncingCloud={isManualSyncing || isSyncingQueue}
                pendingSyncCount={offlineQueue.length}
                onConnectWorkspace={handleConnectWorkspace}
                onUseOwnWorkspace={handleUseOwnWorkspace}
                onUpdateWorkspaceMembers={handleUpdateWorkspaceMembers}
              />
            )}

            {isAIStudio && !isSectionUser && activeTab === 'github' && <GitHubView />}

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
          isSectionUser ? 'grid-cols-3' : isAIStudio ? 'grid-cols-6' : 'grid-cols-5'
        } border-t border-slate-200 bg-white/95 backdrop-blur-md md:hidden`}
      >
        {!isSectionUser && (
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className={`relative flex min-h-[44px] flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors cursor-pointer ${
              activeTab === 'dashboard' ? 'bg-blue-50/70 text-blue-700' : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            {activeTab === 'dashboard' && <span className="absolute top-0 left-3 right-3 h-0.5 rounded-full bg-blue-700" />}
            <LayoutDashboard className="h-5 w-5" />
            <span className="whitespace-nowrap">Dashboard</span>
          </button>
        )}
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
          {!isSectionUser && pendingApprovalsCount > 0 && (
            <span className="absolute top-1 right-2 rounded bg-[#E9222A] px-1 py-0.5 font-mono text-[9px] font-bold leading-none text-white tabular-nums">
              {pendingApprovalsCount}
            </span>
          )}
          <ClipboardList className="h-5 w-5" />
          <span className="whitespace-nowrap">{isSectionUser ? 'Entry' : 'Defects'}</span>
        </button>

        {isSectionUser && (
          <button
            type="button"
            onClick={() => setActiveTab('ledger')}
            className={`relative flex min-h-[44px] flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors cursor-pointer ${
              activeTab === 'ledger'
                ? 'bg-blue-50/70 text-blue-700'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            {activeTab === 'ledger' && (
              <span className="absolute top-0 left-3 right-3 h-0.5 rounded-full bg-blue-700" />
            )}
            <FileText className="h-5 w-5" />
            <span className="whitespace-nowrap">QC Ledger</span>
          </button>
        )}

        {!isSectionUser && (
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
        )}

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
          <span className="whitespace-nowrap">{isSectionUser ? 'Cloud' : 'Settings'}</span>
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
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={cloudConnecting || isManualSyncing || isSyncingQueue}
                      onClick={() => void handleManualCloudSync()}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-900 hover:bg-blue-100 disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${
                          isManualSyncing || isSyncingQueue ? 'animate-spin' : ''
                        }`}
                      />
                      <span>
                        {isManualSyncing || isSyncingQueue
                          ? 'Syncing...'
                          : offlineQueue.length > 0
                            ? `Sync Now (${offlineQueue.length})`
                            : 'Sync Now'}
                      </span>
                    </button>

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
                  </div>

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

      {/* USER REQUEST NOTIFICATIONS PANEL */}
      <RequestNotificationsPanel
        isOpen={showRequestNotifications}
        onClose={() => setShowRequestNotifications(false)}
        isSectionUser={isSectionUser}
        requests={visibleChangeRequests}
        notes={visibleNotesForUser}
        models={models}
        parts={parts}
        acknowledgedKeys={acknowledgedRequestKeys}
        onMarkAllRead={handleMarkRequestNotificationsRead}
        onOpenDefectLog={() => setActiveTab('defects')}
        onApproveRequest={handleApproveChangeRequest}
        onRejectRequest={handleRejectChangeRequest}
      />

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
