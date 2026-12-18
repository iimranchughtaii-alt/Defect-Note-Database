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

export type OfflineQueueItem =
  | { id: string; createdAt: string; type: 'addNote'; note: DefectNote; nextSerialAfter?: number }
  | { id: string; createdAt: string; type: 'updateNote'; noteId: string; note: DefectNote }
  | { id: string; createdAt: string; type: 'deleteNote'; noteId: string }
  | { id: string; createdAt: string; type: 'deleteNotes'; noteIds: string[] }
  | { id: string; createdAt: string; type: 'saveSnapshot'; snapshot: SavedSummarySnapshot }
  | { id: string; createdAt: string; type: 'deleteSnapshot'; snapshotId: string }
  | { id: string; createdAt: string; type: 'createChangeRequest'; request: ChangeRequestSpec }
  | {
      id: string;
      createdAt: string;
      type: 'updateChangeRequestStatus';
      requestId: string;
      status: 'approved' | 'rejected';
      reviewerLabel: string;
      reviewNote?: string;
    }
  | { id: string; createdAt: string; type: 'saveModel'; model: ProductModel }
  | { id: string; createdAt: string; type: 'deleteModel'; modelId: string }
  | { id: string; createdAt: string; type: 'savePart'; part: PartSpec }
  | { id: string; createdAt: string; type: 'deletePart'; partId: string }
  | { id: string; createdAt: string; type: 'saveSection'; section: ResponsibleSectionSpec }
  | { id: string; createdAt: string; type: 'deleteSection'; sectionId: string }
  | { id: string; createdAt: string; type: 'saveLine'; line: ProductionLineSpec }
  | { id: string; createdAt: string; type: 'deleteLine'; lineId: string }
  | { id: string; createdAt: string; type: 'saveLocation'; location: LocationSpec }
  | { id: string; createdAt: string; type: 'deleteLocation'; locationId: string }
  | { id: string; createdAt: string; type: 'saveDefectDescription'; defectDescription: DefectDescriptionSpec }
  | { id: string; createdAt: string; type: 'deleteDefectDescription'; defectDescriptionId: string }
  | { id: string; createdAt: string; type: 'updateActiveSection'; activeSection: string }
  | { id: string; createdAt: string; type: 'updateSecurity'; security: SecuritySettings };

export const OFFLINE_QUEUE_STORAGE_KEY = 'royal_fan_qc_offline_queue_v1';

export function loadOfflineQueue(): OfflineQueueItem[] {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfflineQueueItem[]) : [];
  } catch {
    return [];
  }
}

export function saveOfflineQueue(queue: OfflineQueueItem[]): void {
  try {
    localStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(queue));
  } catch {
    // Ignore storage quota errors
  }
}

export function makeOfflineQueueId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function enqueueOfflineQueueItem(
  queue: OfflineQueueItem[],
  item: OfflineQueueItem
): OfflineQueueItem[] {
  let next = [...queue];

  if (item.type === 'updateNote') {
    next = next.filter((q) => !(q.type === 'updateNote' && q.noteId === item.noteId));
  } else if (item.type === 'deleteNote') {
    const wasOnlyAddedOffline = next.some((q) => q.type === 'addNote' && q.note.id === item.noteId);
    if (wasOnlyAddedOffline) {
      return next.filter(
        (q) =>
          !(q.type === 'addNote' && q.note.id === item.noteId) &&
          !(q.type === 'updateNote' && q.noteId === item.noteId)
      );
    }
    next = next.filter((q) => !(q.type === 'updateNote' && q.noteId === item.noteId));
  } else if (item.type === 'saveModel') {
    next = next.filter((q) => !(q.type === 'saveModel' && q.model.id === item.model.id));
  } else if (item.type === 'savePart') {
    next = next.filter((q) => !(q.type === 'savePart' && q.part.id === item.part.id));
  } else if (item.type === 'saveSection') {
    next = next.filter((q) => !(q.type === 'saveSection' && q.section.id === item.section.id));
  } else if (item.type === 'saveLine') {
    next = next.filter((q) => !(q.type === 'saveLine' && q.line.id === item.line.id));
  } else if (item.type === 'saveLocation') {
    next = next.filter((q) => !(q.type === 'saveLocation' && q.location.id === item.location.id));
  } else if (item.type === 'saveDefectDescription') {
    next = next.filter(
      (q) => !(q.type === 'saveDefectDescription' && q.defectDescription.id === item.defectDescription.id)
    );
  } else if (item.type === 'updateActiveSection') {
    next = next.filter((q) => q.type !== 'updateActiveSection');
  } else if (item.type === 'updateSecurity') {
    next = next.filter((q) => q.type !== 'updateSecurity');
  }

  next.push(item);
  return next;
}

export function mergeNotesWithOfflineQueue(
  cloudNotes: DefectNote[],
  queue: OfflineQueueItem[]
): DefectNote[] {
  if (queue.length === 0) return cloudNotes;
  const map = new Map<string, DefectNote>(cloudNotes.map((n) => [n.id, n]));
  for (const item of queue) {
    if (item.type === 'addNote') {
      map.set(item.note.id, item.note);
    } else if (item.type === 'updateNote') {
      map.set(item.noteId, item.note);
    } else if (item.type === 'deleteNote') {
      map.delete(item.noteId);
    } else if (item.type === 'deleteNotes') {
      for (const id of item.noteIds) {
        map.delete(id);
      }
    }
  }
  return Array.from(map.values()).sort(
    (a, b) =>
      b.inspectionDate.localeCompare(a.inspectionDate) ||
      b.createdAt.localeCompare(a.createdAt)
  );
}

export function mergeSnapshotsWithOfflineQueue(
  cloudSnapshots: SavedSummarySnapshot[],
  queue: OfflineQueueItem[]
): SavedSummarySnapshot[] {
  if (queue.length === 0) return cloudSnapshots;
  const map = new Map<string, SavedSummarySnapshot>(cloudSnapshots.map((s) => [s.id, s]));
  for (const item of queue) {
    if (item.type === 'saveSnapshot') {
      map.set(item.snapshot.id, item.snapshot);
    } else if (item.type === 'deleteSnapshot') {
      map.delete(item.snapshotId);
    }
  }
  return Array.from(map.values()).sort((a, b) => b.generatedAt.localeCompare(a.generatedAt));
}

export function mergeChangeRequestsWithOfflineQueue(
  cloudRequests: ChangeRequestSpec[],
  queue: OfflineQueueItem[]
): ChangeRequestSpec[] {
  if (queue.length === 0) return cloudRequests;
  const map = new Map<string, ChangeRequestSpec>(cloudRequests.map((r) => [r.id, r]));
  for (const item of queue) {
    if (item.type === 'createChangeRequest') {
      map.set(item.request.id, item.request);
    } else if (item.type === 'updateChangeRequestStatus') {
      const existing = map.get(item.requestId);
      if (existing) {
        map.set(item.requestId, {
          ...existing,
          status: item.status,
          reviewedBy: item.reviewerLabel,
          reviewedAt: item.createdAt,
          ...(item.reviewNote ? { reviewNote: item.reviewNote } : {}),
          updatedAt: item.createdAt,
        });
      }
    }
  }
  return Array.from(map.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function mergeCatalogWithOfflineQueue(
  data: {
    models?: ProductModel[];
    parts?: PartSpec[];
    sections?: ResponsibleSectionSpec[];
    lines?: ProductionLineSpec[];
    locations?: LocationSpec[];
    defectDescriptions?: DefectDescriptionSpec[];
  },
  queue: OfflineQueueItem[]
) {
  if (queue.length === 0) return data;
  const modelMap = data.models ? new Map(data.models.map((m) => [m.id, m])) : null;
  const partMap = data.parts ? new Map(data.parts.map((p) => [p.id, p])) : null;
  const sectionMap = data.sections ? new Map(data.sections.map((s) => [s.id, s])) : null;
  const lineMap = data.lines ? new Map(data.lines.map((l) => [l.id, l])) : null;
  const locationMap = data.locations ? new Map(data.locations.map((loc) => [loc.id, loc])) : null;
  const defectDescriptionMap = data.defectDescriptions
    ? new Map(data.defectDescriptions.map((d) => [d.id, d]))
    : null;

  for (const item of queue) {
    if (item.type === 'saveModel' && modelMap) modelMap.set(item.model.id, item.model);
    if (item.type === 'deleteModel' && modelMap) modelMap.delete(item.modelId);
    if (item.type === 'savePart' && partMap) partMap.set(item.part.id, item.part);
    if (item.type === 'deletePart' && partMap) partMap.delete(item.partId);
    if (item.type === 'saveSection' && sectionMap) sectionMap.set(item.section.id, item.section);
    if (item.type === 'deleteSection' && sectionMap) sectionMap.delete(item.sectionId);
    if (item.type === 'saveLine' && lineMap) lineMap.set(item.line.id, item.line);
    if (item.type === 'deleteLine' && lineMap) lineMap.delete(item.lineId);
    if (item.type === 'saveLocation' && locationMap) locationMap.set(item.location.id, item.location);
    if (item.type === 'deleteLocation' && locationMap) locationMap.delete(item.locationId);
    if (item.type === 'saveDefectDescription' && defectDescriptionMap) {
      defectDescriptionMap.set(item.defectDescription.id, item.defectDescription);
    }
    if (item.type === 'deleteDefectDescription' && defectDescriptionMap) {
      defectDescriptionMap.delete(item.defectDescriptionId);
    }
  }

  return {
    ...(modelMap ? { models: Array.from(modelMap.values()) } : {}),
    ...(partMap ? { parts: Array.from(partMap.values()) } : {}),
    ...(sectionMap ? { sections: Array.from(sectionMap.values()) } : {}),
    ...(lineMap ? { lines: Array.from(lineMap.values()).sort((a, b) => a.name.localeCompare(b.name)) } : {}),
    ...(locationMap ? { locations: Array.from(locationMap.values()) } : {}),
    ...(defectDescriptionMap
      ? {
          defectDescriptions: Array.from(defectDescriptionMap.values()).sort((a, b) =>
            a.name.localeCompare(b.name)
          ),
        }
      : {}),
  };
}
