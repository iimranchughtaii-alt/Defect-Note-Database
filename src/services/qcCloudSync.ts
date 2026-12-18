import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../firebase';
import {
  ChangeRequestSpec,
  DefectDescriptionSpec,
  DefectNote,
  LocationSpec,
  PartSpec,
  ProductModel,
  ProductionLineSpec,
  ResponsibleSectionSpec,
  SavedSummarySnapshot,
  SecuritySettings,
} from '../types/qc';

export interface CloudWorkspaceDoc {
  workspaceId: string;
  ownerId: string;
  name: string;
  activeSection: string;
  nextSerial: number;
  memberUids: string[];
  security: SecuritySettings;
}

export interface WorkspaceSeedPayload {
  activeSection: string;
  nextSerial: number;
  security: SecuritySettings;
  models: ProductModel[];
  parts: PartSpec[];
  sections: ResponsibleSectionSpec[];
  lines: ProductionLineSpec[];
  locations: LocationSpec[];
  defectDescriptions?: DefectDescriptionSpec[];
  notes: DefectNote[];
  snapshots: SavedSummarySnapshot[];
}

export interface UserWorkspaceLink {
  uid: string;
  workspaceId: string;
  username: string;
  sectionName: string;
  inspectorName?: string;
  role: 'owner' | 'section';
}

export interface SectionAccountSpec {
  id: string;
  username: string;
  email: string;
  sectionName: string;
  inspectorName: string;
  accessPassword?: string;
  active: boolean;
  lineEnabled?: boolean;
  updatedAt: string;
}

export interface WorkspaceCallbacks {
  onWorkspace: (ws: CloudWorkspaceDoc) => void;
  onModels: (models: ProductModel[]) => void;
  onParts: (parts: PartSpec[]) => void;
  onSections: (sections: ResponsibleSectionSpec[]) => void;
  onLines: (lines: ProductionLineSpec[]) => void;
  onLocations: (locations: LocationSpec[]) => void;
  onDefectDescriptions?: (defectDescriptions: DefectDescriptionSpec[]) => void;
  onNotes: (notes: DefectNote[]) => void;
  onSnapshots: (snapshots: SavedSummarySnapshot[]) => void;
  onSectionAccounts?: (accounts: SectionAccountSpec[]) => void;
  onChangeRequests?: (requests: ChangeRequestSpec[]) => void;
  onError?: (err: Error) => void;
}

function sanitizeId(raw: string, fallbackPrefix = 'item'): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  return cleaned || `${fallbackPrefix}-${Date.now()}`;
}

function clampString(val: unknown, maxLen: number): string {
  return typeof val === 'string' ? val.trim().slice(0, maxLen) : '';
}

function normalizeSectionNamesList(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of val) {
    const clean = clampString(item, 120);
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 30) break;
  }
  return out;
}

function toIsoString(ts: unknown): string {
  if (ts instanceof Timestamp) {
    return ts.toDate().toISOString();
  }
  if (ts && typeof (ts as { toDate?: () => Date }).toDate === 'function') {
    try {
      return (ts as { toDate: () => Date }).toDate().toISOString();
    } catch {
      // Fallback below
    }
  }
  if (typeof ts === 'string' && ts.trim()) {
    return ts;
  }
  return new Date().toISOString();
}

function normalizeMemberUids(memberUids: string[], ownerId: string): string[] {
  const unique = Array.from(
    new Set([ownerId, ...memberUids.map((u) => sanitizeId(u, 'uid'))])
  ).slice(0, 20);
  return unique;
}

export class OfflineSyncError extends Error {
  constructor(message = 'Server unreachable; change saved locally for sync.') {
    super(message);
    this.name = 'OfflineSyncError';
  }
}

export class WorkspaceAccessError extends Error {
  constructor(message = 'Your access to this workspace was disabled or removed by Admin.') {
    super(message);
    this.name = 'WorkspaceAccessError';
  }
}

export class CatalogSyncValidationError extends Error {
  constructor(
    message = 'Selected Model or Part is not active on the server. Tap Sync Now and re-select.'
  ) {
    super(message);
    this.name = 'CatalogSyncValidationError';
  }
}

export function isOfflineOrNetworkError(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  const code = ((error as { code?: string })?.code || '').toLowerCase();
  if (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    code === 'aborted' ||
    code === 'cancelled' ||
    code === 'internal' ||
    code === 'unknown'
  ) {
    return true;
  }
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    msg.includes('unavailable') ||
    msg.includes('network') ||
    msg.includes('failed to fetch') ||
    msg.includes('offline') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes("didn't respond") ||
    msg.includes('deadline-exceeded') ||
    msg.includes('err_internet_disconnected') ||
    msg.includes('could not reach cloud firestore')
  );
}

function isPermissionDeniedError(error: unknown): boolean {
  const code = ((error as { code?: string })?.code || '').toLowerCase();
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return code === 'permission-denied' || msg.includes('missing or insufficient permissions');
}

function assertNotPermissionError(error: unknown, op: OperationType, path: string): never {
  if (
    error instanceof OfflineSyncError ||
    error instanceof WorkspaceAccessError ||
    error instanceof CatalogSyncValidationError
  ) {
    throw error;
  }
  if (isOfflineOrNetworkError(error)) {
    throw new OfflineSyncError();
  }
  handleFirestoreError(error, op, path);
}

async function resolveServerWorkspaceMeta(
  ws: CloudWorkspaceDoc,
  currentUid: string
): Promise<{ ownerId: string; memberUids: string[]; nextSerial: number }> {
  const wsRef = doc(db, 'workspaces', ws.workspaceId);
  try {
    const snap = await getDocFromServer(wsRef);
    if (!snap.exists()) {
      throw new WorkspaceAccessError('Cloud workspace was not found on the server.');
    }
    const data = snap.data();
    const serverOwnerId = String(data.ownerId || ws.ownerId);
    const serverMemberUids = Array.isArray(data.memberUids)
      ? data.memberUids.map(String)
      : normalizeMemberUids(ws.memberUids, serverOwnerId);
    const cleanUid = sanitizeId(currentUid, 'uid');
    if (cleanUid !== serverOwnerId && !serverMemberUids.includes(cleanUid)) {
      throw new WorkspaceAccessError(
        'This User ID was disabled or removed by Main Office Admin.'
      );
    }
    const serverNextSerial = Number.isInteger(data.nextSerial)
      ? Number(data.nextSerial)
      : ws.nextSerial;
    return {
      ownerId: serverOwnerId,
      memberUids: serverMemberUids,
      nextSerial: serverNextSerial,
    };
  } catch (err) {
    if (err instanceof WorkspaceAccessError) throw err;
    if (isOfflineOrNetworkError(err)) {
      throw new OfflineSyncError();
    }
    if (isPermissionDeniedError(err)) {
      throw new WorkspaceAccessError(
        'This User ID was disabled or removed by Main Office Admin.'
      );
    }
    throw err;
  }
}

function mapWorkspaceDocSnapshot(wsId: string, data: Record<string, unknown>): CloudWorkspaceDoc {
  const ownerId = String(data.ownerId || wsId);
  const members = Array.isArray(data.memberUids) ? data.memberUids.map(String) : [ownerId];
  return {
    workspaceId: wsId,
    ownerId,
    name: String(data.name || 'Defect Note Database'),
    activeSection: String(data.activeSection || ''),
    nextSerial: Number.isInteger(data.nextSerial) ? Number(data.nextSerial) : 1,
    memberUids: normalizeMemberUids(members, ownerId),
    security: {
      lineEnabled: data.lineEnabled !== false,
      pinEnabled: data.pinEnabled !== false,
      editDeletePin: /^\d{4}$/.test(String(data.editDeletePin || ''))
        ? String(data.editDeletePin)
        : '1234',
      validationLockEnabled: data.validationLockEnabled !== false,
      settingsLockEnabled: data.settingsLockEnabled !== false,
      settingsPassword: String(data.settingsPassword || '1234'),
      validationPassword: String(data.settingsPassword || '1234'),
      sectionLockEnabled: false,
      sectionPassword: String(data.settingsPassword || '1234'),
    },
  };
}

export async function ensureUserWorkspace(
  uid: string,
  seed: WorkspaceSeedPayload
): Promise<CloudWorkspaceDoc> {
  const wsId = sanitizeId(uid, 'ws');
  const wsPath = `workspaces/${wsId}`;
  const wsRef = doc(db, 'workspaces', wsId);

  const safePin = /^\d{4}$/.test(seed.security.editDeletePin)
    ? seed.security.editDeletePin
    : '1234';
  const safePass =
    seed.security.settingsPassword.trim().length >= 4
      ? seed.security.settingsPassword.trim().slice(0, 64)
      : '1234';
  const rawNextSerial = Number(seed.nextSerial);
  const safeNextSerial = Number.isFinite(rawNextSerial)
    ? Math.max(1, Math.min(99999999, Math.floor(rawNextSerial)))
    : 1;
  const memberUids = [wsId];

  const buildOfflineFallback = (): CloudWorkspaceDoc => ({
    workspaceId: wsId,
    ownerId: wsId,
    name: 'Defect Note Database',
    activeSection: clampString(seed.activeSection, 120),
    nextSerial: safeNextSerial,
    memberUids,
    security: {
      ...seed.security,
      editDeletePin: safePin,
      settingsPassword: safePass,
      validationPassword: safePass,
      sectionPassword: safePass,
    },
  });

  let existingSnap;
  try {
    existingSnap = await getDocFromServer(wsRef);
  } catch (serverErr) {
    if (isOfflineOrNetworkError(serverErr)) {
      try {
        const cachedSnap = await getDoc(wsRef);
        if (cachedSnap.exists()) {
          return mapWorkspaceDocSnapshot(wsId, cachedSnap.data() as Record<string, unknown>);
        }
      } catch {
        // Ignore offline cache miss and return safe fallback
      }
      return buildOfflineFallback();
    }
    handleFirestoreError(serverErr, OperationType.GET, wsPath);
  }

  if (existingSnap.exists()) {
    return mapWorkspaceDocSnapshot(wsId, existingSnap.data() as Record<string, unknown>);
  }

  try {
    await setDoc(wsRef, {
      ownerId: wsId,
      name: 'Defect Note Database',
      activeSection: clampString(seed.activeSection, 120),
      nextSerial: safeNextSerial,
      lineEnabled: seed.security.lineEnabled !== false,
      pinEnabled: seed.security.pinEnabled !== false,
      editDeletePin: safePin,
      validationLockEnabled: seed.security.validationLockEnabled !== false,
      settingsLockEnabled: seed.security.settingsLockEnabled !== false,
      settingsPassword: safePass,
      memberUids,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (isOfflineOrNetworkError(error)) {
      return buildOfflineFallback();
    }
    if (isPermissionDeniedError(error)) {
      try {
        const retrySnap = await getDocFromServer(wsRef);
        if (retrySnap.exists()) {
          return mapWorkspaceDocSnapshot(wsId, retrySnap.data() as Record<string, unknown>);
        }
      } catch {
        // Fall through to structured error handler
      }
    }
    handleFirestoreError(error, OperationType.CREATE, wsPath);
  }

  // Seed initial models, parts, sections, and lines first (before notes, so exists() checks pass)
  const validModelIds = new Set<string>();
  const validPartIds = new Set<string>();

  for (const m of seed.models) {
    const id = sanitizeId(m.id, 'model');
    validModelIds.add(id);
    const path = `${wsPath}/models/${id}`;
    try {
      await setDoc(doc(db, 'workspaces', wsId, 'models', id), {
        id,
        workspaceOwnerId: wsId,
        memberUids,
        name: clampString(m.name, 120) || 'Unnamed Model',
        status: m.status === 'Discontinued' ? 'Discontinued' : 'Active',
        sectionNames: normalizeSectionNamesList(m.sectionNames),
        createdBy: wsId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  for (const p of seed.parts) {
    const id = sanitizeId(p.id, 'part');
    validPartIds.add(id);
    const path = `${wsPath}/parts/${id}`;
    try {
      await setDoc(doc(db, 'workspaces', wsId, 'parts', id), {
        id,
        workspaceOwnerId: wsId,
        memberUids,
        name: clampString(p.name, 120) || 'Unnamed Part',
        compatibleModelIds: (p.compatibleModelIds || [])
          .map((mid) => sanitizeId(mid, 'model'))
          .slice(0, 200),
        allowedDispositions: ['Rejected', 'Rework'],
        sectionNames: normalizeSectionNamesList(p.sectionNames),
        active: p.active !== false,
        createdBy: wsId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  for (const sec of seed.sections) {
    const id = sanitizeId(sec.id, 'sec');
    const path = `${wsPath}/sections/${id}`;
    try {
      await setDoc(doc(db, 'workspaces', wsId, 'sections', id), {
        id,
        workspaceOwnerId: wsId,
        memberUids,
        name: clampString(sec.name, 120) || 'Section',
        sectionNames: normalizeSectionNamesList(sec.sectionNames),
        active: sec.active !== false,
        createdBy: wsId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  for (const ln of seed.lines) {
    const id = sanitizeId(ln.id, 'line');
    const path = `${wsPath}/lines/${id}`;
    try {
      await setDoc(doc(db, 'workspaces', wsId, 'lines', id), {
        id,
        workspaceOwnerId: wsId,
        memberUids,
        name: clampString(ln.name, 80) || 'AC Line',
        sectionNames: normalizeSectionNamesList(ln.sectionNames),
        active: ln.active !== false,
        createdBy: wsId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  for (const loc of seed.locations) {
    const id = sanitizeId(loc.id, 'loc');
    const path = `${wsPath}/locations/${id}`;
    try {
      await setDoc(doc(db, 'workspaces', wsId, 'locations', id), {
        id,
        workspaceOwnerId: wsId,
        memberUids,
        name: clampString(loc.name, 80) || 'Before',
        sectionNames: normalizeSectionNamesList(loc.sectionNames),
        active: loc.active !== false,
        createdBy: wsId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  for (const desc of seed.defectDescriptions ?? []) {
    const id = sanitizeId(desc.id, 'desc');
    const cleanName = clampString(desc.name, 500);
    if (cleanName.length < 2) continue;
    const path = `${wsPath}/defectDescriptions/${id}`;
    try {
      await setDoc(doc(db, 'workspaces', wsId, 'defectDescriptions', id), {
        id,
        workspaceOwnerId: wsId,
        memberUids,
        name: cleanName,
        sectionNames: normalizeSectionNamesList(desc.sectionNames),
        active: desc.active !== false,
        createdBy: wsId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  for (const n of seed.notes) {
    const mId = sanitizeId(n.modelId, 'model');
    const pId = sanitizeId(n.partId, 'part');
    if (!validModelIds.has(mId) || !validPartIds.has(pId)) continue;
    const id = sanitizeId(n.id, 'qcn');
    const path = `${wsPath}/notes/${id}`;
    const rawCode = clampString(n.defectCode ?? '', 32).replace(/\D/g, '');
    const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(n.inspectionDate)
      ? n.inspectionDate
      : new Date().toISOString().slice(0, 10);
    const reasonStr = clampString(n.dispositionReason, 500);
    const respSec = clampString(n.responsibleSection, 120);
    if (reasonStr.length < 2 || respSec.length < 1) continue;

    try {
      await setDoc(doc(db, 'workspaces', wsId, 'notes', id), {
        id,
        workspaceOwnerId: wsId,
        memberUids,
        defectCode: rawCode,
        inspectionDate: dateStr,
        sectionName: clampString(n.sectionName ?? '', 120),
        line: clampString(n.line ?? '', 80),
        modelId: mId,
        partId: pId,
        stage: clampString(n.stage, 80) || 'Before',
        disposition: n.disposition === 'Rework' ? 'Rework' : 'Rejected',
        affectedQty: Math.max(1, Math.min(1000000, Math.floor(Number(n.affectedQty) || 1))),
        dispositionReason: reasonStr,
        responsibleSection: respSec,
        createdBy: wsId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  for (const snap of seed.snapshots) {
    const id = sanitizeId(snap.id, 'snap');
    const path = `${wsPath}/snapshots/${id}`;
    try {
      await setDoc(doc(db, 'workspaces', wsId, 'snapshots', id), {
        id,
        workspaceOwnerId: wsId,
        memberUids,
        title: clampString(snap.title, 160) || 'QC Summary',
        generatedAt: clampString(snap.generatedAt, 64) || new Date().toISOString(),
        filter: {
          datePreset: snap.filter?.datePreset ?? 'all',
          startDate: clampString(snap.filter?.startDate ?? '', 20),
          endDate: clampString(snap.filter?.endDate ?? '', 20),
          line: clampString(snap.filter?.line ?? 'ALL', 80) || 'ALL',
          modelId: clampString(snap.filter?.modelId ?? 'ALL', 128) || 'ALL',
          partId: clampString(snap.filter?.partId ?? 'ALL', 128) || 'ALL',
          stage: clampString(snap.filter?.stage ?? 'ALL', 80) || 'ALL',
          disposition: snap.filter?.disposition ?? 'ALL',
          responsibleSection: clampString(snap.filter?.responsibleSection ?? 'ALL', 120) || 'ALL',
        },
        totalNotes: Math.max(0, Math.floor(snap.totalNotes || 0)),
        totalUnits: Math.max(0, Math.floor(snap.totalUnits || 0)),
        rejectedUnits: Math.max(0, Math.floor(snap.rejectedUnits || 0)),
        reworkUnits: Math.max(0, Math.floor(snap.reworkUnits || 0)),
        reportText: clampString(snap.reportText, 20000),
        createdBy: wsId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  return {
    workspaceId: wsId,
    ownerId: wsId,
    name: 'Defect Note Database',
    activeSection: clampString(seed.activeSection, 120),
    nextSerial: safeNextSerial,
    memberUids,
    security: {
      ...seed.security,
      editDeletePin: safePin,
      settingsPassword: safePass,
      validationPassword: safePass,
      sectionPassword: safePass,
    },
  };
}

export type VerifyWorkspaceMembershipResult =
  | { status: 'ok'; workspace: CloudWorkspaceDoc }
  | { status: 'denied' }
  | { status: 'offline' };

export async function verifyWorkspaceMembershipDetailed(
  workspaceId: string,
  currentUid: string
): Promise<VerifyWorkspaceMembershipResult> {
  const wsId = sanitizeId(workspaceId, 'ws');
  const wsPath = `workspaces/${wsId}`;
  const wsRef = doc(db, 'workspaces', wsId);
  try {
    let snap;
    try {
      snap = await getDocFromServer(wsRef);
    } catch (serverErr) {
      if (isOfflineOrNetworkError(serverErr)) {
        return { status: 'offline' };
      }
      throw serverErr;
    }
    if (!snap.exists()) return { status: 'denied' };
    const data = snap.data() as Record<string, unknown>;
    const mapped = mapWorkspaceDocSnapshot(wsId, data);
    if (mapped.ownerId !== currentUid && !mapped.memberUids.includes(currentUid)) {
      return { status: 'denied' };
    }
    return {
      status: 'ok',
      workspace: mapped,
    };
  } catch (error) {
    if (isOfflineOrNetworkError(error)) {
      return { status: 'offline' };
    }
    if (isPermissionDeniedError(error)) {
      return { status: 'denied' };
    }
    handleFirestoreError(error, OperationType.GET, wsPath);
  }
}

export async function verifyWorkspaceMembership(
  workspaceId: string,
  currentUid: string
): Promise<CloudWorkspaceDoc | null> {
  const res = await verifyWorkspaceMembershipDetailed(workspaceId, currentUid);
  return res.status === 'ok' ? res.workspace : null;
}

export function subscribeToWorkspaceBundle(
  workspaceId: string,
  currentUid: string,
  callbacks: WorkspaceCallbacks,
  options?: { isOwner?: boolean }
): Unsubscribe {
  const wsId = sanitizeId(workspaceId, 'ws');
  const isOwner = options?.isOwner ?? wsId === currentUid;
  const unsubs: Unsubscribe[] = [];

  const wsPath = `workspaces/${wsId}`;
  unsubs.push(
    onSnapshot(
      doc(db, 'workspaces', wsId),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data();
        const ownerId = String(data.ownerId || wsId);
        const members = Array.isArray(data.memberUids)
          ? data.memberUids.map(String)
          : [ownerId];
        callbacks.onWorkspace({
          workspaceId: wsId,
          ownerId,
          name: String(data.name || 'Defect Note Database'),
          activeSection: String(data.activeSection || ''),
          nextSerial: Number.isInteger(data.nextSerial) ? data.nextSerial : 1,
          memberUids: normalizeMemberUids(members, ownerId),
          security: {
            lineEnabled: data.lineEnabled !== false,
            pinEnabled: data.pinEnabled !== false,
            editDeletePin: /^\d{4}$/.test(String(data.editDeletePin || ''))
              ? String(data.editDeletePin)
              : '1234',
            validationLockEnabled: data.validationLockEnabled !== false,
            settingsLockEnabled: data.settingsLockEnabled !== false,
            settingsPassword: String(data.settingsPassword || '1234'),
            validationPassword: String(data.settingsPassword || '1234'),
            sectionLockEnabled: false,
            sectionPassword: String(data.settingsPassword || '1234'),
          },
        });
      },
      (error) => {
        if (isOfflineOrNetworkError(error)) return;
        try {
          handleFirestoreError(error, OperationType.GET, wsPath);
        } catch (wrapped) {
          callbacks.onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    )
  );

  const modelsPath = `${wsPath}/models`;
  unsubs.push(
    onSnapshot(
      query(collection(db, 'workspaces', wsId, 'models'), where('memberUids', 'array-contains', currentUid)),
      (snap) => {
        const list: ProductModel[] = snap.docs.map((d) => {
          const x = d.data();
          const secList = normalizeSectionNamesList(x.sectionNames);
          return {
            id: String(x.id || d.id),
            name: String(x.name || ''),
            status: x.status === 'Discontinued' ? 'Discontinued' : 'Active',
            ...(secList.length > 0 ? { sectionNames: secList } : {}),
            updatedAt: toIsoString(x.updatedAt),
          };
        });
        list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        callbacks.onModels(list);
      },
      (error) => {
        if (isOfflineOrNetworkError(error)) return;
        try {
          handleFirestoreError(error, OperationType.LIST, modelsPath);
        } catch (wrapped) {
          callbacks.onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    )
  );

  const partsPath = `${wsPath}/parts`;
  unsubs.push(
    onSnapshot(
      query(collection(db, 'workspaces', wsId, 'parts'), where('memberUids', 'array-contains', currentUid)),
      (snap) => {
        const list: PartSpec[] = snap.docs.map((d) => {
          const x = d.data();
          const secList = normalizeSectionNamesList(x.sectionNames);
          return {
            id: String(x.id || d.id),
            name: String(x.name || ''),
            compatibleModelIds: Array.isArray(x.compatibleModelIds)
              ? x.compatibleModelIds.map(String)
              : [],
            allowedDispositions: ['Rejected', 'Rework'],
            ...(secList.length > 0 ? { sectionNames: secList } : {}),
            active: x.active !== false,
            updatedAt: toIsoString(x.updatedAt),
          };
        });
        list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        callbacks.onParts(list);
      },
      (error) => {
        if (isOfflineOrNetworkError(error)) return;
        try {
          handleFirestoreError(error, OperationType.LIST, partsPath);
        } catch (wrapped) {
          callbacks.onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    )
  );

  const sectionsPath = `${wsPath}/sections`;
  unsubs.push(
    onSnapshot(
      query(collection(db, 'workspaces', wsId, 'sections'), where('memberUids', 'array-contains', currentUid)),
      (snap) => {
        const list: ResponsibleSectionSpec[] = snap.docs.map((d) => {
          const x = d.data();
          const secList = normalizeSectionNamesList(x.sectionNames);
          return {
            id: String(x.id || d.id),
            name: String(x.name || ''),
            ...(secList.length > 0 ? { sectionNames: secList } : {}),
            active: x.active !== false,
            updatedAt: toIsoString(x.updatedAt),
          };
        });
        list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        callbacks.onSections(list);
      },
      (error) => {
        if (isOfflineOrNetworkError(error)) return;
        try {
          handleFirestoreError(error, OperationType.LIST, sectionsPath);
        } catch (wrapped) {
          callbacks.onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    )
  );

  const linesPath = `${wsPath}/lines`;
  unsubs.push(
    onSnapshot(
      query(collection(db, 'workspaces', wsId, 'lines'), where('memberUids', 'array-contains', currentUid)),
      (snap) => {
        const list: ProductionLineSpec[] = snap.docs.map((d) => {
          const x = d.data();
          const secList = normalizeSectionNamesList(x.sectionNames);
          return {
            id: String(x.id || d.id),
            name: String(x.name || ''),
            ...(secList.length > 0 ? { sectionNames: secList } : {}),
            active: x.active !== false,
            updatedAt: toIsoString(x.updatedAt),
          };
        });
        list.sort((a, b) => a.name.localeCompare(b.name));
        callbacks.onLines(list);
      },
      (error) => {
        if (isOfflineOrNetworkError(error)) return;
        try {
          handleFirestoreError(error, OperationType.LIST, linesPath);
        } catch (wrapped) {
          callbacks.onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    )
  );

  const locationsPath = `${wsPath}/locations`;
  unsubs.push(
    onSnapshot(
      query(collection(db, 'workspaces', wsId, 'locations'), where('memberUids', 'array-contains', currentUid)),
      (snap) => {
        const list: LocationSpec[] = snap.docs.map((d) => {
          const x = d.data();
          const secList = normalizeSectionNamesList(x.sectionNames);
          return {
            id: String(x.id || d.id),
            name: String(x.name || ''),
            ...(secList.length > 0 ? { sectionNames: secList } : {}),
            active: x.active !== false,
            updatedAt: toIsoString(x.updatedAt),
          };
        });
        list.sort((a, b) => {
          const aLower = a.name.trim().toLowerCase();
          const bLower = b.name.trim().toLowerCase();
          if (aLower === 'before' && bLower !== 'before') return -1;
          if (bLower === 'before' && aLower !== 'before') return 1;
          if (aLower === 'after' && bLower !== 'after') return -1;
          if (bLower === 'after' && aLower !== 'after') return 1;
          return a.name.localeCompare(b.name);
        });
        callbacks.onLocations(list);
      },
      (error) => {
        if (isOfflineOrNetworkError(error)) return;
        try {
          handleFirestoreError(error, OperationType.LIST, locationsPath);
        } catch (wrapped) {
          callbacks.onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    )
  );

  const defectDescriptionsPath = `${wsPath}/defectDescriptions`;
  if (callbacks.onDefectDescriptions) {
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'workspaces', wsId, 'defectDescriptions'),
          where('memberUids', 'array-contains', currentUid)
        ),
        (snap) => {
          const list: DefectDescriptionSpec[] = snap.docs.map((d) => {
            const x = d.data();
            const secList = normalizeSectionNamesList(x.sectionNames);
            return {
              id: String(x.id || d.id),
              name: String(x.name || ''),
              ...(secList.length > 0 ? { sectionNames: secList } : {}),
              active: x.active !== false,
              updatedAt: toIsoString(x.updatedAt),
            };
          });
          list.sort((a, b) => a.name.localeCompare(b.name));
          callbacks.onDefectDescriptions?.(list);
        },
        (error) => {
          if (isOfflineOrNetworkError(error)) return;
          try {
            handleFirestoreError(error, OperationType.LIST, defectDescriptionsPath);
          } catch (wrapped) {
            callbacks.onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
          }
        }
      )
    );
  }

  const notesPath = `${wsPath}/notes`;
  unsubs.push(
    onSnapshot(
      query(collection(db, 'workspaces', wsId, 'notes'), where('memberUids', 'array-contains', currentUid)),
      (snap) => {
        const list: DefectNote[] = snap.docs.map((d) => {
          const x = d.data();
          const code = typeof x.defectCode === 'string' && x.defectCode.trim() ? x.defectCode.trim() : undefined;
          const secName = typeof x.sectionName === 'string' && x.sectionName.trim() ? x.sectionName.trim() : undefined;
          const lineName = typeof x.line === 'string' && x.line.trim() ? x.line.trim() : undefined;
          const enteredByInspector =
            typeof x.enteredByInspector === 'string' && x.enteredByInspector.trim()
              ? x.enteredByInspector.trim()
              : undefined;
          const enteredByUsername =
            typeof x.enteredByUsername === 'string' && x.enteredByUsername.trim()
              ? x.enteredByUsername.trim()
              : undefined;
          const enteredByUid =
            typeof x.createdBy === 'string' && x.createdBy.trim() ? x.createdBy.trim() : undefined;
          const revisedByInspector =
            typeof x.revisedByInspector === 'string' && x.revisedByInspector.trim()
              ? x.revisedByInspector.trim()
              : undefined;
          const revisedAt =
            typeof x.revisedAt === 'string' && x.revisedAt.trim() ? x.revisedAt.trim() : undefined;
          return {
            id: String(x.id || d.id),
            ...(code ? { defectCode: code } : {}),
            createdAt: toIsoString(x.createdAt),
            inspectionDate: String(x.inspectionDate || ''),
            ...(secName ? { sectionName: secName } : {}),
            ...(lineName ? { line: lineName } : {}),
            modelId: String(x.modelId || ''),
            partId: String(x.partId || ''),
            stage: clampString(x.stage, 80) || 'Before',
            disposition: x.disposition === 'Rework' ? 'Rework' : 'Rejected',
            affectedQty: Number(x.affectedQty) || 1,
            dispositionReason: String(x.dispositionReason || ''),
            responsibleSection: String(x.responsibleSection || ''),
            ...(enteredByInspector ? { enteredByInspector } : {}),
            ...(enteredByUsername ? { enteredByUsername } : {}),
            ...(enteredByUid ? { enteredByUid } : {}),
            ...(revisedByInspector ? { revisedByInspector } : {}),
            ...(revisedAt ? { revisedAt } : {}),
          };
        });
        list.sort(
          (a, b) =>
            b.inspectionDate.localeCompare(a.inspectionDate) ||
            b.createdAt.localeCompare(a.createdAt)
        );
        callbacks.onNotes(list);
      },
      (error) => {
        if (isOfflineOrNetworkError(error)) return;
        try {
          handleFirestoreError(error, OperationType.LIST, notesPath);
        } catch (wrapped) {
          callbacks.onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    )
  );

  const snapshotsPath = `${wsPath}/snapshots`;
  unsubs.push(
    onSnapshot(
      query(collection(db, 'workspaces', wsId, 'snapshots'), where('memberUids', 'array-contains', currentUid)),
      (snap) => {
        const list: SavedSummarySnapshot[] = snap.docs.map((d) => {
          const x = d.data();
          return {
            id: String(x.id || d.id),
            title: String(x.title || ''),
            generatedAt: String(x.generatedAt || ''),
            filter: x.filter,
            totalNotes: Number(x.totalNotes) || 0,
            totalUnits: Number(x.totalUnits) || 0,
            rejectedUnits: Number(x.rejectedUnits) || 0,
            reworkUnits: Number(x.reworkUnits) || 0,
            reportText: String(x.reportText || ''),
          };
        });
        list.sort((a, b) => b.generatedAt.localeCompare(a.generatedAt));
        callbacks.onSnapshots(list);
      },
      (error) => {
        if (isOfflineOrNetworkError(error)) return;
        try {
          handleFirestoreError(error, OperationType.LIST, snapshotsPath);
        } catch (wrapped) {
          callbacks.onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    )
  );

  if (callbacks.onSectionAccounts) {
    if (isOwner) {
      const accountsPath = `${wsPath}/sectionAccounts`;
      unsubs.push(
        onSnapshot(
          query(
            collection(db, 'workspaces', wsId, 'sectionAccounts'),
            where('workspaceOwnerId', '==', currentUid)
          ),
          (snap) => {
            const list: SectionAccountSpec[] = snap.docs.map((d) => {
              const x = d.data();
              return {
                id: String(x.id || d.id),
                username: String(x.username || ''),
                email: String(x.email || ''),
                sectionName: String(x.sectionName || ''),
                inspectorName: String(x.inspectorName || x.username || ''),
                ...(typeof x.accessPassword === 'string' && x.accessPassword
                  ? { accessPassword: x.accessPassword }
                  : {}),
                active: x.active !== false,
                ...(typeof x.lineEnabled === 'boolean' ? { lineEnabled: x.lineEnabled } : {}),
                updatedAt: toIsoString(x.updatedAt),
              };
            });
            list.sort(
              (a, b) =>
                a.sectionName.localeCompare(b.sectionName) || a.username.localeCompare(b.username)
            );
            callbacks.onSectionAccounts?.(list);
          },
          (error) => {
            if (isOfflineOrNetworkError(error)) return;
            try {
              handleFirestoreError(error, OperationType.LIST, accountsPath);
            } catch (wrapped) {
              callbacks.onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
            }
          }
        )
      );
    } else {
      const cleanUid = sanitizeId(currentUid, 'uid');
      const ownAccountPath = `${wsPath}/sectionAccounts/${cleanUid}`;
      unsubs.push(
        onSnapshot(
          doc(db, 'workspaces', wsId, 'sectionAccounts', cleanUid),
          (snap) => {
            if (!snap.exists()) {
              callbacks.onSectionAccounts?.([]);
              return;
            }
            const x = snap.data();
            callbacks.onSectionAccounts?.([
              {
                id: String(x.id || snap.id),
                username: String(x.username || ''),
                email: String(x.email || ''),
                sectionName: String(x.sectionName || ''),
                inspectorName: String(x.inspectorName || x.username || ''),
                active: x.active !== false,
                ...(typeof x.lineEnabled === 'boolean' ? { lineEnabled: x.lineEnabled } : {}),
                updatedAt: toIsoString(x.updatedAt),
              },
            ]);
          },
          (error) => {
            if (isOfflineOrNetworkError(error)) return;
            try {
              handleFirestoreError(error, OperationType.GET, ownAccountPath);
            } catch (wrapped) {
              callbacks.onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
            }
          }
        )
      );
    }
  }

  if (callbacks.onChangeRequests) {
    const requestsPath = `${wsPath}/changeRequests`;
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'workspaces', wsId, 'changeRequests'),
          where('memberUids', 'array-contains', currentUid)
        ),
        (snap) => {
          const list: ChangeRequestSpec[] = snap.docs.map((d) => {
            const x = d.data();
            const p = x.proposedNote as Record<string, unknown> | undefined;
            return {
              id: String(x.id || d.id),
              noteId: String(x.noteId || ''),
              requestType: x.requestType === 'delete' ? 'delete' : 'edit',
              status:
                x.status === 'approved'
                  ? 'approved'
                  : x.status === 'rejected'
                    ? 'rejected'
                    : 'pending',
              sectionName: String(x.sectionName || ''),
              requestedByUid: String(x.requestedByUid || ''),
              requestedByUsername: String(x.requestedByUsername || ''),
              requestedByInspector: String(x.requestedByInspector || x.requestedByUsername || ''),
              reason: String(x.reason || ''),
              ...(p && typeof p === 'object'
                ? {
                    proposedNote: {
                      defectCode: String(p.defectCode || ''),
                      inspectionDate: String(p.inspectionDate || ''),
                      sectionName: String(p.sectionName || ''),
                      line: String(p.line || ''),
                      modelId: String(p.modelId || ''),
                      partId: String(p.partId || ''),
                      stage: clampString(p.stage, 80) || 'Before',
                      disposition: p.disposition === 'Rework' ? 'Rework' : 'Rejected',
                      affectedQty: Number(p.affectedQty) || 1,
                      dispositionReason: String(p.dispositionReason || ''),
                      responsibleSection: String(p.responsibleSection || ''),
                    },
                  }
                : {}),
              ...(typeof x.reviewedBy === 'string' && x.reviewedBy
                ? { reviewedBy: x.reviewedBy }
                : {}),
              ...(typeof x.reviewedAt === 'string' && x.reviewedAt
                ? { reviewedAt: x.reviewedAt }
                : {}),
              ...(typeof x.reviewNote === 'string' && x.reviewNote
                ? { reviewNote: x.reviewNote }
                : {}),
              createdAt: toIsoString(x.createdAt),
              updatedAt: toIsoString(x.updatedAt),
            };
          });
          list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          callbacks.onChangeRequests?.(list);
        },
        (error) => {
          if (isOfflineOrNetworkError(error)) return;
          try {
            handleFirestoreError(error, OperationType.LIST, requestsPath);
          } catch (wrapped) {
            callbacks.onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
          }
        }
      )
    );
  }

  return () => {
    for (const u of unsubs) {
      u();
    }
  };
}

export async function saveModelToCloud(
  ws: CloudWorkspaceDoc,
  currentUid: string,
  model: ProductModel
): Promise<void> {
  const id = sanitizeId(model.id, 'model');
  const path = `workspaces/${ws.workspaceId}/models/${id}`;
  const ref = doc(db, 'workspaces', ws.workspaceId, 'models', id);
  const sectionNames = normalizeSectionNamesList(model.sectionNames);
  try {
    let existingExists = false;
    try {
      const existing = await getDoc(ref);
      existingExists = existing.exists();
    } catch (readErr) {
      if (isOfflineOrNetworkError(readErr)) {
        throw new OfflineSyncError();
      }
      throw readErr;
    }
    if (existingExists) {
      await updateDoc(ref, {
        name: clampString(model.name, 120) || 'Unnamed Model',
        status: model.status === 'Discontinued' ? 'Discontinued' : 'Active',
        sectionNames,
        updatedAt: serverTimestamp(),
      });
    } else {
      const meta = await resolveServerWorkspaceMeta(ws, currentUid);
      await setDoc(ref, {
        id,
        workspaceOwnerId: meta.ownerId,
        memberUids: meta.memberUids,
        name: clampString(model.name, 120) || 'Unnamed Model',
        status: model.status === 'Discontinued' ? 'Discontinued' : 'Active',
        sectionNames,
        createdBy: sanitizeId(currentUid, 'uid'),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    assertNotPermissionError(error, OperationType.WRITE, path);
  }
}

export async function deleteModelFromCloud(
  ws: CloudWorkspaceDoc,
  modelId: string
): Promise<void> {
  const id = sanitizeId(modelId, 'model');
  const path = `workspaces/${ws.workspaceId}/models/${id}`;
  try {
    await deleteDoc(doc(db, 'workspaces', ws.workspaceId, 'models', id));
  } catch (error) {
    assertNotPermissionError(error, OperationType.DELETE, path);
  }
}

export async function savePartToCloud(
  ws: CloudWorkspaceDoc,
  currentUid: string,
  part: PartSpec
): Promise<void> {
  const id = sanitizeId(part.id, 'part');
  const path = `workspaces/${ws.workspaceId}/parts/${id}`;
  const ref = doc(db, 'workspaces', ws.workspaceId, 'parts', id);
  const compat = (part.compatibleModelIds || [])
    .map((mid) => sanitizeId(mid, 'model'))
    .slice(0, 200);
  const sectionNames = normalizeSectionNamesList(part.sectionNames);
  try {
    let existingExists = false;
    try {
      const existing = await getDoc(ref);
      existingExists = existing.exists();
    } catch (readErr) {
      if (isOfflineOrNetworkError(readErr)) {
        throw new OfflineSyncError();
      }
      throw readErr;
    }
    if (existingExists) {
      await updateDoc(ref, {
        name: clampString(part.name, 120) || 'Unnamed Part',
        compatibleModelIds: compat,
        allowedDispositions: ['Rejected', 'Rework'],
        sectionNames,
        active: part.active !== false,
        updatedAt: serverTimestamp(),
      });
    } else {
      const meta = await resolveServerWorkspaceMeta(ws, currentUid);
      await setDoc(ref, {
        id,
        workspaceOwnerId: meta.ownerId,
        memberUids: meta.memberUids,
        name: clampString(part.name, 120) || 'Unnamed Part',
        compatibleModelIds: compat,
        allowedDispositions: ['Rejected', 'Rework'],
        sectionNames,
        active: part.active !== false,
        createdBy: sanitizeId(currentUid, 'uid'),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    assertNotPermissionError(error, OperationType.WRITE, path);
  }
}

export async function deletePartFromCloud(
  ws: CloudWorkspaceDoc,
  partId: string
): Promise<void> {
  const id = sanitizeId(partId, 'part');
  const path = `workspaces/${ws.workspaceId}/parts/${id}`;
  try {
    await deleteDoc(doc(db, 'workspaces', ws.workspaceId, 'parts', id));
  } catch (error) {
    assertNotPermissionError(error, OperationType.DELETE, path);
  }
}

export async function saveSectionToCloud(
  ws: CloudWorkspaceDoc,
  currentUid: string,
  section: ResponsibleSectionSpec
): Promise<void> {
  const id = sanitizeId(section.id, 'sec');
  const path = `workspaces/${ws.workspaceId}/sections/${id}`;
  const ref = doc(db, 'workspaces', ws.workspaceId, 'sections', id);
  const sectionNames = normalizeSectionNamesList(section.sectionNames);
  try {
    let existingExists = false;
    try {
      const existing = await getDoc(ref);
      existingExists = existing.exists();
    } catch (readErr) {
      if (isOfflineOrNetworkError(readErr)) {
        throw new OfflineSyncError();
      }
      throw readErr;
    }
    if (existingExists) {
      await updateDoc(ref, {
        name: clampString(section.name, 120) || 'Section',
        sectionNames,
        active: section.active !== false,
        updatedAt: serverTimestamp(),
      });
    } else {
      const meta = await resolveServerWorkspaceMeta(ws, currentUid);
      await setDoc(ref, {
        id,
        workspaceOwnerId: meta.ownerId,
        memberUids: meta.memberUids,
        name: clampString(section.name, 120) || 'Section',
        sectionNames,
        active: section.active !== false,
        createdBy: sanitizeId(currentUid, 'uid'),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    assertNotPermissionError(error, OperationType.WRITE, path);
  }
}

export async function deleteSectionFromCloud(
  ws: CloudWorkspaceDoc,
  sectionId: string
): Promise<void> {
  const id = sanitizeId(sectionId, 'sec');
  const path = `workspaces/${ws.workspaceId}/sections/${id}`;
  try {
    await deleteDoc(doc(db, 'workspaces', ws.workspaceId, 'sections', id));
  } catch (error) {
    assertNotPermissionError(error, OperationType.DELETE, path);
  }
}

export async function saveLineToCloud(
  ws: CloudWorkspaceDoc,
  currentUid: string,
  line: ProductionLineSpec
): Promise<void> {
  const id = sanitizeId(line.id, 'line');
  const path = `workspaces/${ws.workspaceId}/lines/${id}`;
  const ref = doc(db, 'workspaces', ws.workspaceId, 'lines', id);
  const sectionNames = normalizeSectionNamesList(line.sectionNames);
  try {
    let existingExists = false;
    try {
      const existing = await getDoc(ref);
      existingExists = existing.exists();
    } catch (readErr) {
      if (isOfflineOrNetworkError(readErr)) {
        throw new OfflineSyncError();
      }
      throw readErr;
    }
    if (existingExists) {
      await updateDoc(ref, {
        name: clampString(line.name, 80) || 'AC Line',
        sectionNames,
        active: line.active !== false,
        updatedAt: serverTimestamp(),
      });
    } else {
      const meta = await resolveServerWorkspaceMeta(ws, currentUid);
      await setDoc(ref, {
        id,
        workspaceOwnerId: meta.ownerId,
        memberUids: meta.memberUids,
        name: clampString(line.name, 80) || 'AC Line',
        sectionNames,
        active: line.active !== false,
        createdBy: sanitizeId(currentUid, 'uid'),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    assertNotPermissionError(error, OperationType.WRITE, path);
  }
}

export async function deleteLineFromCloud(
  ws: CloudWorkspaceDoc,
  lineId: string
): Promise<void> {
  const id = sanitizeId(lineId, 'line');
  const path = `workspaces/${ws.workspaceId}/lines/${id}`;
  try {
    await deleteDoc(doc(db, 'workspaces', ws.workspaceId, 'lines', id));
  } catch (error) {
    assertNotPermissionError(error, OperationType.DELETE, path);
  }
}

export async function saveLocationToCloud(
  ws: CloudWorkspaceDoc,
  currentUid: string,
  location: LocationSpec
): Promise<void> {
  const id = sanitizeId(location.id, 'loc');
  const path = `workspaces/${ws.workspaceId}/locations/${id}`;
  const ref = doc(db, 'workspaces', ws.workspaceId, 'locations', id);
  const sectionNames = normalizeSectionNamesList(location.sectionNames);
  try {
    let existingExists = false;
    try {
      const existing = await getDoc(ref);
      existingExists = existing.exists();
    } catch (readErr) {
      if (isOfflineOrNetworkError(readErr)) {
        throw new OfflineSyncError();
      }
      throw readErr;
    }
    if (existingExists) {
      await updateDoc(ref, {
        name: clampString(location.name, 80) || 'Before',
        sectionNames,
        active: location.active !== false,
        updatedAt: serverTimestamp(),
      });
    } else {
      const meta = await resolveServerWorkspaceMeta(ws, currentUid);
      await setDoc(ref, {
        id,
        workspaceOwnerId: meta.ownerId,
        memberUids: meta.memberUids,
        name: clampString(location.name, 80) || 'Before',
        sectionNames,
        active: location.active !== false,
        createdBy: sanitizeId(currentUid, 'uid'),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    assertNotPermissionError(error, OperationType.WRITE, path);
  }
}

export async function deleteLocationFromCloud(
  ws: CloudWorkspaceDoc,
  locationId: string
): Promise<void> {
  const id = sanitizeId(locationId, 'loc');
  const path = `workspaces/${ws.workspaceId}/locations/${id}`;
  try {
    await deleteDoc(doc(db, 'workspaces', ws.workspaceId, 'locations', id));
  } catch (error) {
    assertNotPermissionError(error, OperationType.DELETE, path);
  }
}

export async function saveDefectDescriptionToCloud(
  ws: CloudWorkspaceDoc,
  currentUid: string,
  defectDescription: DefectDescriptionSpec
): Promise<void> {
  const id = sanitizeId(defectDescription.id, 'desc');
  const path = `workspaces/${ws.workspaceId}/defectDescriptions/${id}`;
  const ref = doc(db, 'workspaces', ws.workspaceId, 'defectDescriptions', id);
  const sectionNames = normalizeSectionNamesList(defectDescription.sectionNames);
  const cleanName = clampString(defectDescription.name, 500);
  if (cleanName.length < 2) {
    throw new Error('Defect Description must be at least 2 characters.');
  }
  try {
    let existingExists = false;
    try {
      const existing = await getDoc(ref);
      existingExists = existing.exists();
    } catch (readErr) {
      if (isOfflineOrNetworkError(readErr)) {
        throw new OfflineSyncError();
      }
      throw readErr;
    }
    if (existingExists) {
      await updateDoc(ref, {
        name: cleanName,
        sectionNames,
        active: defectDescription.active !== false,
        updatedAt: serverTimestamp(),
      });
    } else {
      const meta = await resolveServerWorkspaceMeta(ws, currentUid);
      await setDoc(ref, {
        id,
        workspaceOwnerId: meta.ownerId,
        memberUids: meta.memberUids,
        name: cleanName,
        sectionNames,
        active: defectDescription.active !== false,
        createdBy: sanitizeId(currentUid, 'uid'),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    assertNotPermissionError(error, OperationType.WRITE, path);
  }
}

export async function deleteDefectDescriptionFromCloud(
  ws: CloudWorkspaceDoc,
  defectDescriptionId: string
): Promise<void> {
  const id = sanitizeId(defectDescriptionId, 'desc');
  const path = `workspaces/${ws.workspaceId}/defectDescriptions/${id}`;
  try {
    await deleteDoc(doc(db, 'workspaces', ws.workspaceId, 'defectDescriptions', id));
  } catch (error) {
    assertNotPermissionError(error, OperationType.DELETE, path);
  }
}

export async function addDefectNoteToCloud(
  ws: CloudWorkspaceDoc,
  currentUid: string,
  note: DefectNote,
  nextSerialAfter?: number
): Promise<void> {
  const id = sanitizeId(note.id, 'qcn');
  const path = `workspaces/${ws.workspaceId}/notes/${id}`;
  const ref = doc(db, 'workspaces', ws.workspaceId, 'notes', id);
  const rawCode = clampString(note.defectCode ?? '', 32).replace(/\D/g, '');
  const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(note.inspectionDate)
    ? note.inspectionDate
    : new Date().toISOString().slice(0, 10);
  const enteredByInspector = clampString(note.enteredByInspector ?? '', 120);
  const enteredByUsername = clampString(note.enteredByUsername ?? '', 80);
  const modelId = sanitizeId(note.modelId, 'model');
  const partId = sanitizeId(note.partId, 'part');

  try {
    const meta = await resolveServerWorkspaceMeta(ws, currentUid);
    let alreadyPersisted = false;
    try {
      await setDoc(ref, {
        id,
        workspaceOwnerId: meta.ownerId,
        memberUids: meta.memberUids,
        defectCode: rawCode,
        inspectionDate: dateStr,
        sectionName: clampString(note.sectionName ?? '', 120),
        line: clampString(note.line ?? '', 80),
        modelId,
        partId,
        stage: clampString(note.stage, 80) || 'Before',
        disposition: note.disposition === 'Rework' ? 'Rework' : 'Rejected',
        affectedQty: Math.max(1, Math.min(1000000, Math.floor(Number(note.affectedQty) || 1))),
        dispositionReason: clampString(note.dispositionReason, 500),
        responsibleSection: clampString(note.responsibleSection, 120),
        ...(enteredByInspector ? { enteredByInspector } : {}),
        ...(enteredByUsername ? { enteredByUsername } : {}),
        createdBy: sanitizeId(currentUid, 'uid'),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (writeErr) {
      if (isPermissionDeniedError(writeErr)) {
        try {
          const [existingNoteSnap, modelSnap, partSnap] = await Promise.all([
            getDocFromServer(ref),
            getDocFromServer(doc(db, 'workspaces', ws.workspaceId, 'models', modelId)),
            getDocFromServer(doc(db, 'workspaces', ws.workspaceId, 'parts', partId)),
          ]);
          if (existingNoteSnap.exists()) {
            alreadyPersisted = true;
          } else if (!modelSnap.exists() || !partSnap.exists()) {
            throw new CatalogSyncValidationError(
              'Selected Model or Part is not synced on the server. Tap Sync Now and re-select Model & Part.'
            );
          }
        } catch (checkErr) {
          if (checkErr instanceof CatalogSyncValidationError) throw checkErr;
          if (isPermissionDeniedError(checkErr)) {
            throw new WorkspaceAccessError(
              'This User ID was disabled or removed by Main Office Admin.'
            );
          }
        }
      }
      if (!alreadyPersisted) {
        throw writeErr;
      }
    }

    if (nextSerialAfter && Number.isInteger(nextSerialAfter)) {
      const targetSerial = Math.min(99999999, Math.max(1, nextSerialAfter));
      if (targetSerial > meta.nextSerial) {
        try {
          await updateDoc(doc(db, 'workspaces', ws.workspaceId), {
            nextSerial: targetSerial,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Non-fatal: note is already persisted and auto-serial self-heals from notes collection
        }
      }
    }
  } catch (error) {
    assertNotPermissionError(error, OperationType.CREATE, path);
  }
}

export async function updateDefectNoteInCloud(
  ws: CloudWorkspaceDoc,
  noteId: string,
  merged: DefectNote
): Promise<void> {
  const id = sanitizeId(noteId, 'qcn');
  const path = `workspaces/${ws.workspaceId}/notes/${id}`;
  const ref = doc(db, 'workspaces', ws.workspaceId, 'notes', id);
  const rawCode = clampString(merged.defectCode ?? '', 32).replace(/\D/g, '');
  const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(merged.inspectionDate)
    ? merged.inspectionDate
    : new Date().toISOString().slice(0, 10);
  const enteredByInspector = clampString(merged.enteredByInspector ?? '', 120);
  const enteredByUsername = clampString(merged.enteredByUsername ?? '', 80);
  const revisedByInspector = clampString(merged.revisedByInspector ?? '', 120);
  const revisedAt = clampString(merged.revisedAt ?? '', 64);

  try {
    await updateDoc(ref, {
      defectCode: rawCode,
      inspectionDate: dateStr,
      sectionName: clampString(merged.sectionName ?? '', 120),
      line: clampString(merged.line ?? '', 80),
      modelId: sanitizeId(merged.modelId, 'model'),
      partId: sanitizeId(merged.partId, 'part'),
      stage: clampString(merged.stage, 80) || 'Before',
      disposition: merged.disposition === 'Rework' ? 'Rework' : 'Rejected',
      affectedQty: Math.max(1, Math.min(1000000, Math.floor(Number(merged.affectedQty) || 1))),
      dispositionReason: clampString(merged.dispositionReason, 500),
      responsibleSection: clampString(merged.responsibleSection, 120),
      ...(enteredByInspector ? { enteredByInspector } : {}),
      ...(enteredByUsername ? { enteredByUsername } : {}),
      ...(revisedByInspector ? { revisedByInspector } : {}),
      ...(revisedAt ? { revisedAt } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    assertNotPermissionError(error, OperationType.UPDATE, path);
  }
}

export async function deleteDefectNoteFromCloud(
  ws: CloudWorkspaceDoc,
  noteId: string
): Promise<void> {
  const id = sanitizeId(noteId, 'qcn');
  const path = `workspaces/${ws.workspaceId}/notes/${id}`;
  try {
    await deleteDoc(doc(db, 'workspaces', ws.workspaceId, 'notes', id));
  } catch (error) {
    assertNotPermissionError(error, OperationType.DELETE, path);
  }
}

export async function deleteDefectNotesBatchFromCloud(
  ws: CloudWorkspaceDoc,
  noteIds: string[]
): Promise<void> {
  const path = `workspaces/${ws.workspaceId}/notes`;
  try {
    for (let i = 0; i < noteIds.length; i += 400) {
      const batch = writeBatch(db);
      for (const rawId of noteIds.slice(i, i + 400)) {
        const id = sanitizeId(rawId, 'qcn');
        batch.delete(doc(db, 'workspaces', ws.workspaceId, 'notes', id));
      }
      await batch.commit();
    }
  } catch (error) {
    assertNotPermissionError(error, OperationType.DELETE, path);
  }
}

export async function saveSnapshotToCloud(
  ws: CloudWorkspaceDoc,
  currentUid: string,
  snap: SavedSummarySnapshot
): Promise<void> {
  const id = sanitizeId(snap.id, 'snap');
  const path = `workspaces/${ws.workspaceId}/snapshots/${id}`;
  const snapRef = doc(db, 'workspaces', ws.workspaceId, 'snapshots', id);
  try {
    const meta = await resolveServerWorkspaceMeta(ws, currentUid);
    try {
      await setDoc(snapRef, {
        id,
        workspaceOwnerId: meta.ownerId,
        memberUids: meta.memberUids,
        title: clampString(snap.title, 160) || 'QC Summary',
        generatedAt: clampString(snap.generatedAt, 64) || new Date().toISOString(),
        filter: {
          datePreset: snap.filter?.datePreset ?? 'all',
          startDate: clampString(snap.filter?.startDate ?? '', 20),
          endDate: clampString(snap.filter?.endDate ?? '', 20),
          entrySection: clampString(snap.filter?.entrySection ?? 'ALL', 120) || 'ALL',
          line: clampString(snap.filter?.line ?? 'ALL', 80) || 'ALL',
          modelId: clampString(snap.filter?.modelId ?? 'ALL', 128) || 'ALL',
          partId: clampString(snap.filter?.partId ?? 'ALL', 128) || 'ALL',
          stage: clampString(snap.filter?.stage ?? 'ALL', 80) || 'ALL',
          disposition: snap.filter?.disposition ?? 'ALL',
          responsibleSection: clampString(snap.filter?.responsibleSection ?? 'ALL', 120) || 'ALL',
        },
        totalNotes: Math.max(0, Math.floor(snap.totalNotes || 0)),
        totalUnits: Math.max(0, Math.floor(snap.totalUnits || 0)),
        rejectedUnits: Math.max(0, Math.floor(snap.rejectedUnits || 0)),
        reworkUnits: Math.max(0, Math.floor(snap.reworkUnits || 0)),
        reportText: clampString(snap.reportText, 20000),
        createdBy: sanitizeId(currentUid, 'uid'),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (writeErr) {
      if (isPermissionDeniedError(writeErr)) {
        try {
          const existingSnap = await getDocFromServer(snapRef);
          if (existingSnap.exists()) {
            return;
          }
        } catch (checkErr) {
          if (isPermissionDeniedError(checkErr)) {
            throw new WorkspaceAccessError(
              'This User ID was disabled or removed by Main Office Admin.'
            );
          }
        }
      }
      throw writeErr;
    }
  } catch (error) {
    assertNotPermissionError(error, OperationType.CREATE, path);
  }
}

export async function deleteSnapshotFromCloud(
  ws: CloudWorkspaceDoc,
  snapshotId: string
): Promise<void> {
  const id = sanitizeId(snapshotId, 'snap');
  const path = `workspaces/${ws.workspaceId}/snapshots/${id}`;
  try {
    await deleteDoc(doc(db, 'workspaces', ws.workspaceId, 'snapshots', id));
  } catch (error) {
    assertNotPermissionError(error, OperationType.DELETE, path);
  }
}

export async function updateWorkspaceSectionInCloud(
  ws: CloudWorkspaceDoc,
  activeSection: string
): Promise<void> {
  const path = `workspaces/${ws.workspaceId}`;
  try {
    await updateDoc(doc(db, 'workspaces', ws.workspaceId), {
      name: clampString(ws.name, 120) || 'Defect Note Database',
      activeSection: clampString(activeSection, 120),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    assertNotPermissionError(error, OperationType.UPDATE, path);
  }
}

export async function updateWorkspaceSecurityInCloud(
  ws: CloudWorkspaceDoc,
  security: SecuritySettings
): Promise<void> {
  const path = `workspaces/${ws.workspaceId}`;
  const safePin = /^\d{4}$/.test(security.editDeletePin) ? security.editDeletePin : '1234';
  const safePass =
    security.settingsPassword.trim().length >= 4
      ? security.settingsPassword.trim().slice(0, 64)
      : '1234';
  try {
    await updateDoc(doc(db, 'workspaces', ws.workspaceId), {
      lineEnabled: security.lineEnabled !== false,
      pinEnabled: security.pinEnabled !== false,
      editDeletePin: safePin,
      validationLockEnabled: security.validationLockEnabled !== false,
      settingsLockEnabled: security.settingsLockEnabled !== false,
      settingsPassword: safePass,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    assertNotPermissionError(error, OperationType.UPDATE, path);
  }
}

export async function updateWorkspaceMembersInCloud(
  ws: CloudWorkspaceDoc,
  currentUid: string,
  nextMemberUids: string[]
): Promise<void> {
  const cleaned = normalizeMemberUids(nextMemberUids, ws.ownerId);
  const wsPath = `workspaces/${ws.workspaceId}`;
  try {
    await updateDoc(doc(db, 'workspaces', ws.workspaceId), {
      memberUids: cleaned,
      updatedAt: serverTimestamp(),
    });
    const subcollections = [
      'sectionAccounts',
      'models',
      'parts',
      'sections',
      'lines',
      'locations',
      'defectDescriptions',
      'notes',
      'snapshots',
      'changeRequests',
    ] as const;
    for (const sub of subcollections) {
      const snap = await getDocs(
        query(
          collection(db, 'workspaces', ws.workspaceId, sub),
          sub === 'sectionAccounts'
            ? where('workspaceOwnerId', '==', currentUid)
            : where('memberUids', 'array-contains', currentUid)
        )
      );
      for (let i = 0; i < snap.docs.length; i += 400) {
        const batch = writeBatch(db);
        for (const d of snap.docs.slice(i, i + 400)) {
          batch.update(d.ref, {
            memberUids: cleaned,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
    }
  } catch (error) {
    assertNotPermissionError(error, OperationType.UPDATE, wsPath);
  }
}

export type GetUserWorkspaceLinkResult =
  | { status: 'ok'; link: UserWorkspaceLink }
  | { status: 'not-found' }
  | { status: 'offline' };

export async function getUserWorkspaceLinkDetailed(
  uid: string
): Promise<GetUserWorkspaceLinkResult> {
  const cleanUid = sanitizeId(uid, 'uid');
  const path = `userWorkspaces/${cleanUid}`;
  const linkRef = doc(db, 'userWorkspaces', cleanUid);
  try {
    let snap;
    try {
      snap = await getDocFromServer(linkRef);
    } catch (serverErr) {
      if (isOfflineOrNetworkError(serverErr)) {
        return { status: 'offline' };
      }
      throw serverErr;
    }
    if (!snap.exists()) return { status: 'not-found' };
    const x = snap.data();
    const inspectorName = clampString(x.inspectorName ?? '', 120);
    return {
      status: 'ok',
      link: {
        uid: String(x.uid || cleanUid),
        workspaceId: String(x.workspaceId || ''),
        username: String(x.username || ''),
        sectionName: String(x.sectionName || ''),
        ...(inspectorName ? { inspectorName } : {}),
        role: x.role === 'section' ? 'section' : 'owner',
      },
    };
  } catch (error) {
    if (isOfflineOrNetworkError(error)) return { status: 'offline' };
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function getUserWorkspaceLink(uid: string): Promise<UserWorkspaceLink | null> {
  const res = await getUserWorkspaceLinkDetailed(uid);
  return res.status === 'ok' ? res.link : null;
}

export async function upsertOwnerWorkspaceLink(
  wsId: string,
  uid: string,
  username: string,
  inspectorName?: string
): Promise<void> {
  const cleanUid = sanitizeId(uid, 'uid');
  const cleanWsId = sanitizeId(wsId, 'ws');
  const path = `userWorkspaces/${cleanUid}`;
  try {
    const ref = doc(db, 'userWorkspaces', cleanUid);
    let existingExists = false;
    let existingSectionName = '';
    try {
      const existing = await getDocFromServer(ref);
      existingExists = existing.exists();
      existingSectionName = clampString(existing.data()?.sectionName ?? '', 120);
    } catch (readErr) {
      if (isOfflineOrNetworkError(readErr)) {
        throw new OfflineSyncError();
      }
      throw readErr;
    }
    const cleanUser = clampString(username, 80) || 'office-admin';
    const cleanInspector = clampString(inspectorName ?? '', 120);
    if (existingExists) {
      await updateDoc(ref, {
        username: cleanUser,
        sectionName: existingSectionName,
        ...(cleanInspector ? { inspectorName: cleanInspector } : {}),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(
        ref,
        {
          uid: cleanUid,
          workspaceId: cleanWsId,
          username: cleanUser,
          sectionName: '',
          ...(cleanInspector ? { inspectorName: cleanInspector } : {}),
          role: 'owner',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
  } catch (error) {
    assertNotPermissionError(error, OperationType.WRITE, path);
  }
}

export async function createSectionAccountInCloud(
  ws: CloudWorkspaceDoc,
  ownerUid: string,
  payload: {
    uid: string;
    username: string;
    email: string;
    sectionName: string;
    inspectorName: string;
    accessPassword: string;
    lineEnabled?: boolean;
  }
): Promise<void> {
  const cleanMemberUid = sanitizeId(payload.uid, 'uid');
  const meta = await resolveServerWorkspaceMeta(ws, ownerUid);
  if (!meta.memberUids.includes(cleanMemberUid) && meta.memberUids.length >= 20) {
    throw new Error(
      'Maximum 20 logins/devices reached in this workspace. Delete unused accounts first.'
    );
  }
  const nextMembers = normalizeMemberUids([...meta.memberUids, cleanMemberUid], meta.ownerId);
  await updateWorkspaceMembersInCloud(
    { ...ws, ownerId: meta.ownerId, memberUids: meta.memberUids },
    ownerUid,
    nextMembers
  );

  const accountPath = `workspaces/${ws.workspaceId}/sectionAccounts/${cleanMemberUid}`;
  const cleanUsername = clampString(payload.username, 80) || 'section-user';
  const cleanSection = clampString(payload.sectionName, 120) || 'General';
  const cleanInspector = clampString(payload.inspectorName, 120) || cleanUsername;
  const cleanPassword = clampString(payload.accessPassword, 64);
  const cleanEmail = clampString(payload.email, 160);
  const lineEnabled = payload.lineEnabled !== false;

  try {
    await setDoc(doc(db, 'workspaces', ws.workspaceId, 'sectionAccounts', cleanMemberUid), {
      id: cleanMemberUid,
      workspaceOwnerId: ws.ownerId,
      memberUids: nextMembers,
      username: cleanUsername,
      email: cleanEmail,
      sectionName: cleanSection,
      inspectorName: cleanInspector,
      ...(cleanPassword.length >= 4 ? { accessPassword: cleanPassword } : {}),
      active: true,
      lineEnabled,
      createdBy: sanitizeId(ownerUid, 'uid'),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    assertNotPermissionError(error, OperationType.CREATE, accountPath);
  }

  const linkPath = `userWorkspaces/${cleanMemberUid}`;
  try {
    await setDoc(doc(db, 'userWorkspaces', cleanMemberUid), {
      uid: cleanMemberUid,
      workspaceId: ws.workspaceId,
      username: cleanUsername,
      sectionName: cleanSection,
      inspectorName: cleanInspector,
      role: 'section',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    assertNotPermissionError(error, OperationType.WRITE, linkPath);
  }
}

export async function updateSectionAccountsLineEnabledInCloud(
  ws: CloudWorkspaceDoc,
  accountIds: string[],
  lineEnabled: boolean
): Promise<void> {
  for (const rawId of accountIds) {
    const cleanId = sanitizeId(rawId, 'uid');
    const accountPath = `workspaces/${ws.workspaceId}/sectionAccounts/${cleanId}`;
    try {
      await updateDoc(doc(db, 'workspaces', ws.workspaceId, 'sectionAccounts', cleanId), {
        lineEnabled,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      assertNotPermissionError(error, OperationType.UPDATE, accountPath);
    }
  }
}

export async function updateSectionAccountDetailsInCloud(
  ws: CloudWorkspaceDoc,
  accountId: string,
  updates: {
    sectionName?: string;
    inspectorName?: string;
    accessPassword?: string;
  }
): Promise<void> {
  const cleanId = sanitizeId(accountId, 'uid');
  const accountPath = `workspaces/${ws.workspaceId}/sectionAccounts/${cleanId}`;
  const patch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  const linkPatch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (typeof updates.sectionName === 'string') {
    const cleanSection = clampString(updates.sectionName, 120);
    if (cleanSection) {
      patch.sectionName = cleanSection;
      linkPatch.sectionName = cleanSection;
    }
  }
  if (typeof updates.inspectorName === 'string') {
    const cleanInspector = clampString(updates.inspectorName, 120);
    if (cleanInspector) {
      patch.inspectorName = cleanInspector;
      linkPatch.inspectorName = cleanInspector;
    }
  }
  if (typeof updates.accessPassword === 'string') {
    const cleanPassword = clampString(updates.accessPassword, 64);
    if (cleanPassword.length >= 4) {
      patch.accessPassword = cleanPassword;
    }
  }

  if (Object.keys(patch).length <= 1) {
    return;
  }

  try {
    await updateDoc(doc(db, 'workspaces', ws.workspaceId, 'sectionAccounts', cleanId), patch);
  } catch (error) {
    assertNotPermissionError(error, OperationType.UPDATE, accountPath);
  }

  if (cleanId === ws.ownerId || Object.keys(linkPatch).length <= 1) {
    return;
  }

  const linkPath = `userWorkspaces/${cleanId}`;
  try {
    const linkRef = doc(db, 'userWorkspaces', cleanId);
    const snap = await getDoc(linkRef);
    if (snap.exists() && snap.data()?.role === 'section') {
      await updateDoc(linkRef, linkPatch);
    }
  } catch (error) {
    assertNotPermissionError(error, OperationType.UPDATE, linkPath);
  }
}

export async function toggleSectionAccountActiveInCloud(
  ws: CloudWorkspaceDoc,
  ownerUid: string,
  accountId: string,
  active: boolean
): Promise<void> {
  const cleanId = sanitizeId(accountId, 'uid');
  const accountPath = `workspaces/${ws.workspaceId}/sectionAccounts/${cleanId}`;
  try {
    const meta = await resolveServerWorkspaceMeta(ws, ownerUid);
    if (active) {
      const nextMembers = normalizeMemberUids([...meta.memberUids, cleanId], meta.ownerId);
      await updateWorkspaceMembersInCloud(
        { ...ws, ownerId: meta.ownerId, memberUids: meta.memberUids },
        ownerUid,
        nextMembers
      );
      await updateDoc(doc(db, 'workspaces', ws.workspaceId, 'sectionAccounts', cleanId), {
        active: true,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'workspaces', ws.workspaceId, 'sectionAccounts', cleanId), {
        active: false,
        updatedAt: serverTimestamp(),
      });
      const nextMembers = meta.memberUids.filter((m) => m !== cleanId);
      await updateWorkspaceMembersInCloud(
        { ...ws, ownerId: meta.ownerId, memberUids: meta.memberUids },
        ownerUid,
        nextMembers
      );
    }
  } catch (error) {
    assertNotPermissionError(error, OperationType.UPDATE, accountPath);
  }
}

export async function deleteSectionAccountFromCloud(
  ws: CloudWorkspaceDoc,
  ownerUid: string,
  accountId: string,
  skipMemberSync = false
): Promise<void> {
  const cleanId = sanitizeId(accountId, 'uid');
  const accountPath = `workspaces/${ws.workspaceId}/sectionAccounts/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'workspaces', ws.workspaceId, 'sectionAccounts', cleanId));
  } catch (error) {
    assertNotPermissionError(error, OperationType.DELETE, accountPath);
  }

  const linkPath = `userWorkspaces/${cleanId}`;
  try {
    const linkRef = doc(db, 'userWorkspaces', cleanId);
    const linkSnap = await getDoc(linkRef);
    if (linkSnap.exists()) {
      await deleteDoc(linkRef);
    }
  } catch (error) {
    assertNotPermissionError(error, OperationType.DELETE, linkPath);
  }

  if (!skipMemberSync) {
    const meta = await resolveServerWorkspaceMeta(ws, ownerUid);
    const nextMembers = meta.memberUids.filter((m) => m !== cleanId);
    await updateWorkspaceMembersInCloud(
      { ...ws, ownerId: meta.ownerId, memberUids: meta.memberUids },
      ownerUid,
      nextMembers
    );
  }
}

export async function createChangeRequestInCloud(
  ws: CloudWorkspaceDoc,
  currentUid: string,
  req: ChangeRequestSpec
): Promise<void> {
  const id = sanitizeId(req.id, 'creq');
  const path = `workspaces/${ws.workspaceId}/changeRequests/${id}`;
  const cleanUid = sanitizeId(currentUid, 'uid');
  const noteId = sanitizeId(req.noteId, 'qcn');
  const p = req.proposedNote;
  const reqRef = doc(db, 'workspaces', ws.workspaceId, 'changeRequests', id);
  try {
    const meta = await resolveServerWorkspaceMeta(ws, currentUid);
    try {
      await setDoc(reqRef, {
        id,
        workspaceOwnerId: meta.ownerId,
        memberUids: meta.memberUids,
        noteId,
        requestType: req.requestType === 'delete' ? 'delete' : 'edit',
        status: 'pending',
        sectionName: clampString(req.sectionName, 120),
        requestedByUid: cleanUid,
        requestedByUsername: clampString(req.requestedByUsername, 80) || 'floor-user',
        requestedByInspector: clampString(req.requestedByInspector, 120) || 'Inspector',
        reason: clampString(req.reason, 500),
        ...(req.requestType === 'edit' && p
          ? {
              proposedNote: {
                defectCode: clampString(p.defectCode ?? '', 32).replace(/\D/g, ''),
                inspectionDate: /^\d{4}-\d{2}-\d{2}$/.test(p.inspectionDate)
                  ? p.inspectionDate
                  : new Date().toISOString().slice(0, 10),
                sectionName: clampString(p.sectionName ?? '', 120),
                line: clampString(p.line ?? '', 80),
                modelId: sanitizeId(p.modelId, 'model'),
                partId: sanitizeId(p.partId, 'part'),
                stage: clampString(p.stage, 80) || 'Before',
                disposition: p.disposition === 'Rework' ? 'Rework' : 'Rejected',
                affectedQty: Math.max(1, Math.min(1000000, Math.floor(Number(p.affectedQty) || 1))),
                dispositionReason: clampString(p.dispositionReason, 500),
                responsibleSection: clampString(p.responsibleSection, 120),
              },
            }
          : {}),
        createdBy: cleanUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (writeErr) {
      if (isPermissionDeniedError(writeErr)) {
        try {
          const [existingReqSnap, noteSnap] = await Promise.all([
            getDocFromServer(reqRef),
            getDocFromServer(doc(db, 'workspaces', ws.workspaceId, 'notes', noteId)),
          ]);
          if (existingReqSnap.exists()) {
            return;
          }
          if (!noteSnap.exists()) {
            throw new CatalogSyncValidationError(
              'The target defect note no longer exists on the server. Tap Sync Now to refresh.'
            );
          }
        } catch (checkErr) {
          if (checkErr instanceof CatalogSyncValidationError) throw checkErr;
          if (isPermissionDeniedError(checkErr)) {
            throw new WorkspaceAccessError(
              'This User ID was disabled or removed by Main Office Admin.'
            );
          }
        }
      }
      throw writeErr;
    }
  } catch (error) {
    assertNotPermissionError(error, OperationType.CREATE, path);
  }
}

export async function updateChangeRequestStatusInCloud(
  ws: CloudWorkspaceDoc,
  reviewerLabel: string,
  requestId: string,
  status: 'approved' | 'rejected',
  reviewNote?: string
): Promise<void> {
  const id = sanitizeId(requestId, 'creq');
  const path = `workspaces/${ws.workspaceId}/changeRequests/${id}`;
  try {
    await updateDoc(doc(db, 'workspaces', ws.workspaceId, 'changeRequests', id), {
      status,
      reviewedBy: clampString(reviewerLabel, 128) || 'Admin',
      reviewedAt: new Date().toISOString(),
      ...(reviewNote ? { reviewNote: clampString(reviewNote, 300) } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    assertNotPermissionError(error, OperationType.UPDATE, path);
  }
}

export async function deleteChangeRequestFromCloud(
  ws: CloudWorkspaceDoc,
  requestId: string
): Promise<void> {
  const id = sanitizeId(requestId, 'creq');
  const path = `workspaces/${ws.workspaceId}/changeRequests/${id}`;
  try {
    await deleteDoc(doc(db, 'workspaces', ws.workspaceId, 'changeRequests', id));
  } catch (error) {
    assertNotPermissionError(error, OperationType.DELETE, path);
  }
}
