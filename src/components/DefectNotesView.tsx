import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Clock,
  FileSpreadsheet,
  Filter,
  Minus,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  ChangeRequestProposedNote,
  ChangeRequestSpec,
  ChangeRequestType,
  DefectNote,
  DispositionType,
  PartSpec,
  ProductModel,
  ProductionLineSpec,
  ResponsibleSectionSpec,
  SecuritySettings,
  StageType,
} from '../types/qc';
import {
  DefectEntryDraft,
  matchesSectionScope,
  normalizeSectionNames,
  validateDefectEntry,
} from '../utils/validation';
import { exportSummaryToExcel, generateQCSummary } from '../utils/summary';
import type { SectionAccountSpec } from '../services/qcCloudSync';

interface DefectNotesViewProps {
  models: ProductModel[];
  parts: PartSpec[];
  sections: ResponsibleSectionSpec[];
  lines: ProductionLineSpec[];
  notes: DefectNote[];
  nextDefectCode: string;
  activeSection: string;
  isSectionLocked?: boolean;
  sectionAccounts?: SectionAccountSpec[];
  security: SecuritySettings;
  currentUserUid?: string;
  currentInspectorName?: string;
  changeRequests?: ChangeRequestSpec[];
  onAddNote: (note: DefectNote) => void;
  onUpdateNote: (id: string, patch: Partial<DefectNote>) => void;
  onDeleteNote: (id: string) => void;
  onDeleteNotes: (ids: string[]) => void;
  onSubmitChangeRequest?: (payload: {
    noteId: string;
    requestType: ChangeRequestType;
    reason: string;
    proposedNote?: ChangeRequestProposedNote;
  }) => Promise<string | null>;
  onApproveChangeRequest?: (requestId: string) => Promise<void>;
  onRejectChangeRequest?: (requestId: string, reviewNote?: string) => Promise<void>;
  onNotify?: (title: string, message?: string, type?: 'success' | 'error') => void;
}

function getDispositionTextColor(disposition: DispositionType): string {
  return disposition === 'Rejected'
    ? 'text-red-700 font-semibold'
    : 'text-amber-700 font-semibold';
}

export const DefectNotesView: React.FC<DefectNotesViewProps> = ({
  models,
  parts,
  sections,
  lines,
  notes,
  nextDefectCode,
  activeSection,
  isSectionLocked = false,
  sectionAccounts = [],
  security,
  currentUserUid,
  currentInspectorName = '',
  changeRequests = [],
  onAddNote,
  onUpdateNote,
  onDeleteNote,
  onDeleteNotes,
  onSubmitChangeRequest,
  onApproveChangeRequest,
  onRejectChangeRequest,
  onNotify,
}) => {
  const [inspectionDate, setInspectionDate] = useState<string>(
    new Date().toISOString().slice(0, 10)
  );
  const [line, setLine] = useState<string>('');
  const [modelId, setModelId] = useState<string>('');
  const [partId, setPartId] = useState<string>('');
  const [stage, setStage] = useState<StageType>('Before');
  const [disposition, setDisposition] = useState<DispositionType>('Rejected');
  const [affectedQty, setAffectedQty] = useState<string>('');
  const [dispositionReason, setDispositionReason] = useState<string>('');
  const [responsibleSection, setResponsibleSection] = useState<string>('');

  const autoDefectCode = nextDefectCode.trim();

  const [showAllPartsForTest, setShowAllPartsForTest] = useState(false);
  const [showInactiveLinesForTest, setShowInactiveLinesForTest] = useState(false);
  const [showInactiveSectionsForTest, setShowInactiveSectionsForTest] = useState(false);
  const [submittedAttempt, setSubmittedAttempt] = useState(false);
  const [saveBanner, setSaveBanner] = useState<string | null>(null);

  // Mobile switcher (floor users only)
  const [mobileMode, setMobileMode] = useState<'entry' | 'log'>(() =>
    isSectionLocked ? 'entry' : 'log'
  );
  useEffect(() => {
    if (!isSectionLocked && mobileMode === 'entry') {
      setMobileMode('log');
    }
  }, [isSectionLocked, mobileMode]);

  // Filter state for Defect Ledger
  const [searchQuery, setSearchQuery] = useState('');
  const [filterEntrySection, setFilterEntrySection] = useState<string>('ALL');
  const [groupByEntrySection, setGroupByEntrySection] = useState<boolean>(true);
  const [filterLine, setFilterLine] = useState<string>('ALL');
  const [filterModel, setFilterModel] = useState<string>('ALL');
  const [filterStage, setFilterStage] = useState<StageType | 'ALL'>('ALL');
  const [filterDisposition, setFilterDisposition] = useState<DispositionType | 'ALL'>('ALL');
  const [filterSection, setFilterSection] = useState<string>('ALL');

  // Detail modal state
  const [selectedNote, setSelectedNote] = useState<DefectNote | null>(null);
  const [editDefectCode, setEditDefectCode] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editSectionName, setEditSectionName] = useState('');
  const [editLine, setEditLine] = useState('');
  const [editModelId, setEditModelId] = useState('');
  const [editPartId, setEditPartId] = useState('');
  const [editStage, setEditStage] = useState<StageType>('Before');
  const [editDisposition, setEditDisposition] = useState<DispositionType>('Rejected');
  const [editQty, setEditQty] = useState<string>('1');
  const [editReason, setEditReason] = useState('');
  const [editSection, setEditSection] = useState<string>('');
  const [editValidationError, setEditValidationError] = useState<string | null>(null);
  const [requestReason, setRequestReason] = useState('');
  const [requestSubmitting, setRequestSubmitting] = useState(false);

  // Floor User Delete Request modal state
  const [deleteRequestNote, setDeleteRequestNote] = useState<DefectNote | null>(null);
  const [deleteRequestReason, setDeleteRequestReason] = useState('');
  const [deleteRequestError, setDeleteRequestError] = useState<string | null>(null);

  // Admin approval processing state
  const [processingRequestId, setProcessingRequestId] = useState<string | null>(null);

  // Delete Old Entries modal state
  const [showDeleteOldModal, setShowDeleteOldModal] = useState(false);
  const [deleteBeforeDate, setDeleteBeforeDate] = useState<string>(
    new Date().toISOString().slice(0, 10)
  );

  // Confirmation & 4-Digit PIN Security Modal state
  const [pendingAction, setPendingAction] = useState<{
    type: 'edit' | 'delete' | 'deleteOld';
    note?: DefectNote;
  } | null>(null);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);

  // Validation-aware Search Window for Line, Model, Part & Responsible Section
  const [searchPickerMode, setSearchPickerMode] = useState<
    'model' | 'part' | 'line' | 'section' | null
  >(null);
  const [pickerSearchQuery, setPickerSearchQuery] = useState('');
  const [pickerSectionFilter, setPickerSectionFilter] = useState<string>('ALL');

  const effectiveEntrySection = isSectionLocked ? activeSection.trim() : '';

  const pickerAvailableSections = useMemo(() => {
    const set = new Set<string>();
    if (activeSection.trim()) set.add(activeSection.trim());
    for (const acc of sectionAccounts) {
      if (acc.sectionName.trim()) set.add(acc.sectionName.trim());
    }
    for (const m of models) {
      for (const sec of normalizeSectionNames(m.sectionNames)) {
        set.add(sec);
      }
    }
    for (const p of parts) {
      for (const sec of normalizeSectionNames(p.sectionNames)) {
        set.add(sec);
      }
    }
    for (const ln of lines) {
      for (const sec of normalizeSectionNames(ln.sectionNames)) {
        set.add(sec);
      }
    }
    for (const secItem of sections) {
      for (const sec of normalizeSectionNames(secItem.sectionNames)) {
        set.add(sec);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [activeSection, sectionAccounts, models, parts, lines, sections]);

  const visibleModels = useMemo(
    () => models.filter((m) => matchesSectionScope(m.sectionNames, effectiveEntrySection)),
    [models, effectiveEntrySection]
  );

  const selectedModel = useMemo(
    () => models.find((m) => m.id === modelId),
    [models, modelId]
  );

  const visibleParts = useMemo(() => {
    if (showAllPartsForTest) return parts;
    return parts.filter(
      (p) =>
        p.active &&
        matchesSectionScope(p.sectionNames, effectiveEntrySection) &&
        (!modelId || p.compatibleModelIds.includes(modelId))
    );
  }, [parts, modelId, showAllPartsForTest, effectiveEntrySection]);

  const visibleLines = useMemo(() => {
    if (showInactiveLinesForTest) return lines;
    return lines.filter(
      (l) => l.active && matchesSectionScope(l.sectionNames, effectiveEntrySection)
    );
  }, [lines, showInactiveLinesForTest, effectiveEntrySection]);

  const visibleSections = useMemo(() => {
    if (showInactiveSectionsForTest) return sections;
    return sections.filter(
      (s) => s.active && matchesSectionScope(s.sectionNames, effectiveEntrySection)
    );
  }, [sections, showInactiveSectionsForTest, effectiveEntrySection]);

  const selectedPart = useMemo(
    () => parts.find((p) => p.id === partId),
    [parts, partId]
  );

  useEffect(() => {
    if (!effectiveEntrySection) return;
    if (modelId) {
      const m = models.find((x) => x.id === modelId);
      if (m && !matchesSectionScope(m.sectionNames, effectiveEntrySection)) {
        setModelId('');
      }
    }
    if (partId) {
      const p = parts.find((x) => x.id === partId);
      if (p && !matchesSectionScope(p.sectionNames, effectiveEntrySection)) {
        setPartId('');
      }
    }
    if (line.trim()) {
      const ln = lines.find((x) => x.name.toLowerCase() === line.trim().toLowerCase());
      if (ln && !matchesSectionScope(ln.sectionNames, effectiveEntrySection)) {
        setLine('');
      }
    }
    if (responsibleSection.trim()) {
      const sec = sections.find(
        (x) => x.name.toLowerCase() === responsibleSection.trim().toLowerCase()
      );
      if (sec && !matchesSectionScope(sec.sectionNames, effectiveEntrySection)) {
        setResponsibleSection('');
      }
    }
  }, [effectiveEntrySection, modelId, partId, line, responsibleSection, models, parts, lines, sections]);

  const isLineEnabled = security.lineEnabled !== false;

  const draft: DefectEntryDraft = {
    defectCode: autoDefectCode,
    inspectionDate,
    ...(effectiveEntrySection ? { entrySection: effectiveEntrySection } : {}),
    ...(isLineEnabled ? { line } : {}),
    modelId,
    partId,
    stage,
    disposition,
    affectedQty,
    dispositionReason,
    responsibleSection,
  };

  const validation = useMemo(
    () => validateDefectEntry(draft, models, parts, sections, lines, isLineEnabled),
    [draft, models, parts, sections, lines, isLineEnabled]
  );

  const fieldIssueMap = useMemo(() => {
    const map = new Map<string, (typeof validation.issues)[0]>();
    for (const issue of validation.issues) {
      if (!map.has(issue.field)) {
        map.set(issue.field, issue);
      }
    }
    return map;
  }, [validation.issues]);

  const handleModelChange = (newModelId: string) => {
    setModelId(newModelId);
    if (!newModelId) {
      if (!showAllPartsForTest) setPartId('');
      return;
    }
    const matchingParts = parts.filter(
      (p) =>
        p.active &&
        matchesSectionScope(p.sectionNames, effectiveEntrySection) &&
        p.compatibleModelIds.includes(newModelId)
    );
    if (!showAllPartsForTest && partId && !matchingParts.some((p) => p.id === partId)) {
      setPartId('');
    }
  };

  const handlePartChange = (newPartId: string) => {
    setPartId(newPartId);
  };

  const todayIso = new Date().toISOString().slice(0, 10);

  const handleResetForm = () => {
    setInspectionDate(new Date().toISOString().slice(0, 10));
    setLine('');
    setModelId('');
    setPartId('');
    setStage('Before');
    setDisposition('Rejected');
    setAffectedQty('');
    setDispositionReason('');
    setResponsibleSection('');
    setSubmittedAttempt(false);
  };

  const handleStepQty = (delta: number) => {
    const current = parseInt(affectedQty, 10);
    const next = Number.isFinite(current) && current >= 1 ? Math.max(1, current + delta) : 1;
    setAffectedQty(String(next));
  };

  const hasDraftInput = Boolean(
    line ||
      modelId ||
      partId ||
      affectedQty ||
      dispositionReason.trim() ||
      responsibleSection
  );

  const entryProgress = useMemo(() => {
    const checks = [
      Boolean(inspectionDate.trim()),
      ...(isLineEnabled ? [Boolean(line.trim()) && !fieldIssueMap.has('line')] : []),
      Boolean(modelId) && !fieldIssueMap.has('modelId'),
      Boolean(partId) && !fieldIssueMap.has('partId'),
      Number.isInteger(Number(affectedQty)) && Number(affectedQty) >= 1,
      dispositionReason.trim().length >= 2,
      Boolean(responsibleSection.trim()) && !fieldIssueMap.has('responsibleSection'),
    ];
    const completed = checks.filter(Boolean).length;
    const total = checks.length;
    return {
      completed,
      total,
      percent: total > 0 ? Math.round((completed / total) * 100) : 0,
    };
  }, [
    inspectionDate,
    isLineEnabled,
    line,
    modelId,
    partId,
    affectedQty,
    dispositionReason,
    responsibleSection,
    fieldIssueMap,
  ]);

  const recentModelPicks = useMemo(() => {
    const seen = new Set<string>();
    const list: ProductModel[] = [];
    for (const n of notes) {
      if (seen.has(n.modelId)) continue;
      const m = models.find(
        (x) =>
          x.id === n.modelId &&
          x.status === 'Active' &&
          matchesSectionScope(x.sectionNames, effectiveEntrySection)
      );
      if (m) {
        seen.add(m.id);
        list.push(m);
      }
      if (list.length >= 3) break;
    }
    return list;
  }, [notes, models, effectiveEntrySection]);

  const recentSectionPicks = useMemo(() => {
    const seen = new Set<string>();
    const list: ResponsibleSectionSpec[] = [];
    for (const n of notes) {
      const key = n.responsibleSection.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      const sec = sections.find(
        (s) =>
          s.active &&
          s.name.toLowerCase() === key &&
          matchesSectionScope(s.sectionNames, effectiveEntrySection)
      );
      if (sec) {
        seen.add(key);
        list.push(sec);
      }
      if (list.length >= 3) break;
    }
    return list;
  }, [notes, sections, effectiveEntrySection]);

  const recentDefectReasons = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const n of notes) {
      const reason = n.dispositionReason.trim();
      const key = reason.toLowerCase();
      if (reason.length >= 2 && !seen.has(key)) {
        seen.add(key);
        list.push(reason);
      }
      if (list.length >= 3) break;
    }
    return list;
  }, [notes]);

  const handleFillSample = () => {
    const m =
      (selectedModel && matchesSectionScope(selectedModel.sectionNames, effectiveEntrySection)
        ? selectedModel
        : undefined) ??
      visibleModels.find((x) => x.status === 'Active') ??
      visibleModels[0];
    if (!m) {
      onNotify?.(
        'Add Model & Part First',
        effectiveEntrySection
          ? `Open Validation to add Models and Parts for ${effectiveEntrySection}.`
          : 'Open the Validation tab to add Models and Parts.',
        'error'
      );
      return;
    }
    const compatible = parts.filter(
      (p) =>
        p.active &&
        matchesSectionScope(p.sectionNames, effectiveEntrySection) &&
        p.compatibleModelIds.includes(m.id)
    );
    const p =
      compatible.find((x) => x.id === partId) ??
      compatible[0] ??
      parts.find((x) => x.active && matchesSectionScope(x.sectionNames, effectiveEntrySection));
    const sec = visibleSections.find((s) => s.active) ?? visibleSections[0];
    const ln = visibleLines.find((l) => l.active) ?? visibleLines[0];

    setInspectionDate(new Date().toISOString().slice(0, 10));
    if (ln) setLine(ln.name);
    setModelId(m.id);
    if (p) setPartId(p.id);
    setStage('Before');
    setDisposition('Rejected');
    setAffectedQty('3');
    setDispositionReason('Dimension out of tolerance — rejected');
    if (sec) setResponsibleSection(sec.name);
    setSubmittedAttempt(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSectionLocked) {
      onNotify?.(
        'Entry Restricted',
        'Super Admin and Main Office Cloud cannot enter defect notes. Entry is only for Floor Users.',
        'error'
      );
      return;
    }
    setSubmittedAttempt(true);
    if (!validation.isValid) {
      onNotify?.(
        'Check Required Fields',
        validation.issues[0]?.message ?? 'Please complete all required fields.',
        'error'
      );
      return;
    }

    const savedModelName = selectedModel?.name ?? '';
    const savedPartName = selectedPart?.name ?? '';
    const normalizedCode = autoDefectCode;
    const newNote: DefectNote = {
      id: `qcn-${Date.now().toString().slice(-6)}-${Math.random().toString(36).slice(2, 5)}`,
      createdAt: new Date().toISOString(),
      ...(normalizedCode ? { defectCode: normalizedCode } : {}),
      inspectionDate,
      sectionName: activeSection.trim(),
      ...(isLineEnabled && line.trim() ? { line: line.trim() } : {}),
      modelId,
      partId,
      stage,
      disposition,
      affectedQty: Number(affectedQty),
      dispositionReason: dispositionReason.trim(),
      responsibleSection: responsibleSection.trim(),
    };

    onAddNote(newNote);
    setLine('');
    setModelId('');
    setPartId('');
    setAffectedQty('');
    setDispositionReason('');
    setResponsibleSection('');
    setSubmittedAttempt(false);
    const codePrefix = normalizedCode ? `#${normalizedCode} · ` : '';
    const lineSegment = newNote.line ? `${newNote.line} · ` : '';
    const summaryText = `${codePrefix}${lineSegment}${newNote.stage} · ${newNote.disposition} (${newNote.affectedQty} qty) · ${savedModelName}${savedPartName ? ` · ${savedPartName}` : ''} · ${newNote.responsibleSection}`;
    setSaveBanner(`Saved ${summaryText}`);
    onNotify?.('Entry Saved!', summaryText, 'success');
    window.setTimeout(() => setSaveBanner(null), 4000);
  };

  const modelMap = useMemo(() => new Map(models.map((m) => [m.id, m])), [models]);
  const partMap = useMemo(() => new Map(parts.map((p) => [p.id, p])), [parts]);

  const allLinesInUse = useMemo(() => {
    const set = new Set<string>(
      lines
        .filter((l) => matchesSectionScope(l.sectionNames, effectiveEntrySection))
        .map((l) => l.name)
    );
    for (const n of notes) {
      if (n.line) set.add(n.line);
    }
    return Array.from(set);
  }, [lines, notes, effectiveEntrySection]);

  const allSectionsInUse = useMemo(() => {
    const set = new Set<string>(
      sections
        .filter((s) => matchesSectionScope(s.sectionNames, effectiveEntrySection))
        .map((s) => s.name)
    );
    for (const n of notes) {
      if (n.responsibleSection) set.add(n.responsibleSection);
    }
    return Array.from(set);
  }, [sections, notes, effectiveEntrySection]);

  const allEntrySections = useMemo(() => {
    const set = new Set<string>();
    for (const acc of sectionAccounts) {
      const name = acc.sectionName.trim();
      if (name) set.add(name);
    }
    if (activeSection.trim()) {
      set.add(activeSection.trim());
    }
    for (const n of notes) {
      const name = n.sectionName?.trim();
      if (name) set.add(name);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [notes, sectionAccounts, activeSection]);

  const entrySectionCounts = useMemo(() => {
    const map = new Map<string, number>();
    let unassignedCount = 0;
    for (const n of notes) {
      const sec = n.sectionName?.trim();
      if (!sec) {
        unassignedCount += 1;
      } else {
        map.set(sec, (map.get(sec) || 0) + 1);
      }
    }
    return { map, unassignedCount };
  }, [notes]);

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notes
      .filter((n) => {
        const entrySec = n.sectionName?.trim() || '';
        if (filterEntrySection === '__UNASSIGNED__') {
          if (entrySec !== '') return false;
        } else if (filterEntrySection !== 'ALL' && entrySec !== filterEntrySection) {
          return false;
        }
        if (isLineEnabled && filterLine !== 'ALL' && (n.line ?? '') !== filterLine) return false;
        if (filterModel !== 'ALL' && n.modelId !== filterModel) return false;
        if (filterStage !== 'ALL' && (n.stage ?? 'Before') !== filterStage) return false;
        if (filterDisposition !== 'ALL' && n.disposition !== filterDisposition) return false;
        if (filterSection !== 'ALL' && n.responsibleSection !== filterSection) return false;
        if (q) {
          const m = modelMap.get(n.modelId);
          const p = partMap.get(n.partId);
          const haystack = [
            n.defectCode ?? '',
            n.inspectionDate,
            n.sectionName ?? '',
            n.line ?? '',
            n.responsibleSection,
            n.stage ?? 'Before',
            n.disposition,
            n.dispositionReason,
            n.enteredByInspector ?? '',
            n.enteredByUsername ?? '',
            n.revisedByInspector ?? '',
            m?.name ?? '',
            p?.name ?? '',
          ]
            .join(' ')
            .toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          b.inspectionDate.localeCompare(a.inspectionDate) ||
          b.createdAt.localeCompare(a.createdAt)
      );
  }, [
    notes,
    filterEntrySection,
    isLineEnabled,
    filterLine,
    filterModel,
    filterStage,
    filterDisposition,
    filterSection,
    searchQuery,
    modelMap,
    partMap,
  ]);

  const groupedByEntrySection = useMemo(() => {
    const map = new Map<string, DefectNote[]>();
    for (const n of filteredNotes) {
      const key = n.sectionName?.trim() || '__UNASSIGNED__';
      const arr = map.get(key);
      if (arr) {
        arr.push(n);
      } else {
        map.set(key, [n]);
      }
    }
    return Array.from(map.entries())
      .sort(([aKey], [bKey]) => {
        if (aKey === '__UNASSIGNED__') return 1;
        if (bKey === '__UNASSIGNED__') return -1;
        return aKey.localeCompare(bKey);
      })
      .map(([key, list]) => ({
        key,
        sectionLabel: key === '__UNASSIGNED__' ? 'General / Unassigned' : key,
        isUnassigned: key === '__UNASSIGNED__',
        notes: list,
        rejectedQty: list
          .filter((n) => n.disposition === 'Rejected')
          .reduce((s, n) => s + n.affectedQty, 0),
        reworkQty: list
          .filter((n) => n.disposition === 'Rework')
          .reduce((s, n) => s + n.affectedQty, 0),
      }));
  }, [filteredNotes]);

  const handleExportFilteredExcel = async (
    targetNotes: DefectNote[] = filteredNotes,
    sectionOverride?: string
  ) => {
    const resolvedSection =
      sectionOverride ??
      (filterEntrySection !== 'ALL' && filterEntrySection !== '__UNASSIGNED__'
        ? filterEntrySection
        : activeSection);
    const slugSuffix =
      sectionOverride ||
      (filterEntrySection !== 'ALL' && filterEntrySection !== '__UNASSIGNED__'
        ? filterEntrySection
        : '');
    const filePrefix = slugSuffix
      ? `royal-fan-qc-${slugSuffix.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
      : 'royal-fan-qc-records';

    const computed = generateQCSummary(
      targetNotes,
      {
        datePreset: 'all',
        startDate: '',
        endDate: '',
        line: 'ALL',
        modelId: 'ALL',
        partId: 'ALL',
        stage: 'ALL',
        disposition: 'ALL',
        responsibleSection: 'ALL',
      },
      models,
      parts,
      resolvedSection
    );
    const res = await exportSummaryToExcel(
      computed,
      models,
      parts,
      filePrefix,
      resolvedSection
    );
    onNotify?.(
      res.ok ? 'Excel Exported' : 'Excel Export Failed',
      res.message,
      res.ok ? 'success' : 'error'
    );
  };

  const pendingRequests = useMemo(
    () => changeRequests.filter((r) => r.status === 'pending'),
    [changeRequests]
  );

  const pendingRequestByNoteId = useMemo(() => {
    const map = new Map<string, ChangeRequestSpec>();
    for (const r of pendingRequests) {
      if (!map.has(r.noteId)) {
        map.set(r.noteId, r);
      }
    }
    return map;
  }, [pendingRequests]);

  const myChangeRequests = useMemo(() => {
    if (!isSectionLocked) return [];
    return changeRequests
      .filter((r) => !currentUserUid || r.requestedByUid === currentUserUid)
      .slice(0, 10);
  }, [changeRequests, isSectionLocked, currentUserUid]);

  const noteMap = useMemo(() => new Map(notes.map((n) => [n.id, n])), [notes]);

  const openNoteDetail = (note: DefectNote) => {
    setSelectedNote(note);
    setEditDefectCode(note.defectCode ?? '');
    setEditDate(note.inspectionDate);
    setEditSectionName(note.sectionName ?? activeSection);
    setEditLine(note.line ?? '');
    setEditModelId(note.modelId);
    setEditPartId(note.partId);
    setEditStage(note.stage ?? 'Before');
    setEditDisposition(note.disposition);
    setEditQty(String(note.affectedQty));
    setEditReason(note.dispositionReason);
    setEditSection(note.responsibleSection);
    setEditValidationError(null);
    setRequestReason('');
  };

  const requestProtectedAction = (
    type: 'edit' | 'delete' | 'deleteOld',
    note?: DefectNote
  ) => {
    if (isSectionLocked) {
      if (type === 'deleteOld') {
        onNotify?.('Admin Only', 'Only Admin can delete old entries.', 'error');
        return;
      }
      if (type === 'edit' && note) {
        openNoteDetail(note);
        return;
      }
      if (type === 'delete' && note) {
        setDeleteRequestReason('');
        setDeleteRequestError(null);
        setDeleteRequestNote(note);
        return;
      }
      return;
    }
    setPinInput('');
    setPinError(null);
    setPendingAction({ type, note });
  };

  const handleConfirmProtectedAction = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingAction) return;

    if (security.pinEnabled && pinInput.trim() !== security.editDeletePin) {
      setPinError('Incorrect 4-digit PIN.');
      return;
    }

    const action = pendingAction;
    setPendingAction(null);
    setPinInput('');
    setPinError(null);

    if (action.type === 'edit' && action.note) {
      openNoteDetail(action.note);
    } else if (action.type === 'delete' && action.note) {
      onDeleteNote(action.note.id);
      if (selectedNote?.id === action.note.id) {
        setSelectedNote(null);
      }
      onNotify?.('Entry Deleted', 'QC defect note removed.', 'success');
    } else if (action.type === 'deleteOld') {
      setShowDeleteOldModal(true);
    }
  };

  const editLineEnabled = useMemo(() => {
    const sec = editSectionName.trim().toLowerCase();
    if (!sec) return isLineEnabled;
    const acc = sectionAccounts.find((a) => a.sectionName.trim().toLowerCase() === sec);
    return acc?.lineEnabled ?? isLineEnabled;
  }, [editSectionName, sectionAccounts, isLineEnabled]);

  const editCompatibleLines = useMemo(
    () =>
      lines.filter(
        (l) =>
          (l.active && matchesSectionScope(l.sectionNames, editSectionName.trim())) ||
          l.name === editLine
      ),
    [lines, editSectionName, editLine]
  );

  const editCompatibleSections = useMemo(
    () =>
      sections.filter(
        (s) =>
          (s.active && matchesSectionScope(s.sectionNames, editSectionName.trim())) ||
          s.name === editSection
      ),
    [sections, editSectionName, editSection]
  );

  const editCompatibleModels = useMemo(
    () =>
      models.filter(
        (m) =>
          matchesSectionScope(m.sectionNames, editSectionName.trim()) ||
          m.id === editModelId
      ),
    [models, editSectionName, editModelId]
  );

  const editCompatibleParts = useMemo(
    () =>
      parts.filter(
        (p) =>
          p.active &&
          (matchesSectionScope(p.sectionNames, editSectionName.trim()) ||
            p.id === editPartId) &&
          (!editModelId || p.compatibleModelIds.includes(editModelId))
      ),
    [parts, editModelId, editSectionName, editPartId]
  );

  const handleEditModelChange = (newModelId: string) => {
    setEditModelId(newModelId);
    setEditValidationError(null);
    const matchingParts = parts.filter(
      (p) =>
        p.active &&
        matchesSectionScope(p.sectionNames, editSectionName.trim()) &&
        p.compatibleModelIds.includes(newModelId)
    );
    if (matchingParts.length > 0 && !matchingParts.some((p) => p.id === editPartId)) {
      const nextPart = matchingParts[0];
      setEditPartId(nextPart.id);
      if (
        nextPart.allowedDispositions.length > 0 &&
        !nextPart.allowedDispositions.includes(editDisposition)
      ) {
        setEditDisposition(nextPart.allowedDispositions[0]);
      }
    }
  };

  const handleSaveDetail = async () => {
    if (!selectedNote) return;
    const normalizedEditCode = (selectedNote.defectCode ?? editDefectCode).trim();
    const resolvedSectionName = isSectionLocked
      ? activeSection.trim() || editSectionName.trim()
      : editSectionName.trim();
    const result = validateDefectEntry(
      {
        defectCode: normalizedEditCode,
        inspectionDate: editDate,
        ...(resolvedSectionName ? { entrySection: resolvedSectionName } : {}),
        ...(editLineEnabled ? { line: editLine } : {}),
        modelId: editModelId,
        partId: editPartId,
        stage: editStage,
        disposition: editDisposition,
        affectedQty: editQty,
        dispositionReason: editReason,
        responsibleSection: editSection,
      },
      models,
      parts,
      sections,
      lines,
      editLineEnabled
    );
    if (!result.isValid) {
      setEditValidationError(result.issues[0]?.message ?? 'Please fix validation errors.');
      return;
    }

    if (isSectionLocked) {
      if (requestReason.trim().length < 2) {
        setEditValidationError('Enter a reason for this Edit Request (minimum 2 characters).');
        return;
      }
      if (!onSubmitChangeRequest) {
        setEditValidationError('Edit request handler is unavailable.');
        return;
      }
      setRequestSubmitting(true);
      try {
        const err = await onSubmitChangeRequest({
          noteId: selectedNote.id,
          requestType: 'edit',
          reason: requestReason.trim(),
          proposedNote: {
            defectCode: normalizedEditCode,
            inspectionDate: editDate,
            sectionName: resolvedSectionName,
            line: editLineEnabled ? editLine.trim() : '',
            modelId: editModelId,
            partId: editPartId,
            stage: editStage,
            disposition: editDisposition,
            affectedQty: Number(editQty),
            dispositionReason: editReason.trim(),
            responsibleSection: editSection.trim(),
          },
        });
        if (err) {
          setEditValidationError(err);
          return;
        }
        setSelectedNote(null);
        setEditValidationError(null);
        setRequestReason('');
      } finally {
        setRequestSubmitting(false);
      }
      return;
    }

    onUpdateNote(selectedNote.id, {
      defectCode: normalizedEditCode || undefined,
      inspectionDate: editDate,
      sectionName: resolvedSectionName,
      ...(editLineEnabled ? { line: editLine.trim() } : {}),
      modelId: editModelId,
      partId: editPartId,
      stage: editStage,
      disposition: editDisposition,
      affectedQty: Number(editQty),
      dispositionReason: editReason.trim(),
      responsibleSection: editSection.trim(),
    });
    const updatedModelName = modelMap.get(editModelId)?.name ?? '';
    const editCodePrefix = normalizedEditCode ? `#${normalizedEditCode} · ` : '';
    onNotify?.(
      'Entry Updated!',
      `${editCodePrefix}${isLineEnabled && editLine.trim() ? `${editLine.trim()} · ` : ''}${editStage} · ${editDisposition} (${editQty} qty) · ${updatedModelName} · ${editSection.trim()}`,
      'success'
    );
    setSelectedNote(null);
    setEditValidationError(null);
  };

  const handleSubmitDeleteRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteRequestNote) return;
    if (deleteRequestReason.trim().length < 2) {
      setDeleteRequestError('Enter a reason for this Delete Request (minimum 2 characters).');
      return;
    }
    if (!onSubmitChangeRequest) {
      setDeleteRequestError('Delete request handler is unavailable.');
      return;
    }
    setRequestSubmitting(true);
    try {
      const err = await onSubmitChangeRequest({
        noteId: deleteRequestNote.id,
        requestType: 'delete',
        reason: deleteRequestReason.trim(),
      });
      if (err) {
        setDeleteRequestError(err);
        return;
      }
      setDeleteRequestNote(null);
      setDeleteRequestReason('');
      setDeleteRequestError(null);
    } finally {
      setRequestSubmitting(false);
    }
  };

  const oldEntriesMatchingDate = useMemo(
    () => notes.filter((n) => deleteBeforeDate && n.inspectionDate < deleteBeforeDate),
    [notes, deleteBeforeDate]
  );

  const handleConfirmDeleteOld = () => {
    if (oldEntriesMatchingDate.length === 0) return;
    const count = oldEntriesMatchingDate.length;
    onDeleteNotes(oldEntriesMatchingDate.map((n) => n.id));
    setShowDeleteOldModal(false);
    const msg = `Deleted ${count} old ${count === 1 ? 'entry' : 'entries'} before ${deleteBeforeDate}.`;
    setSaveBanner(msg);
    onNotify?.('Old Entries Deleted', msg, 'success');
    window.setTimeout(() => setSaveBanner(null), 4000);
  };

  const renderFieldError = (
    field: Parameters<typeof fieldIssueMap.get>[0],
    alwaysShow = false
  ) => {
    const issue = fieldIssueMap.get(field);
    if (!issue) return null;
    const isEmptyUnentered =
      (field === 'defectCode' && !autoDefectCode) ||
      (field === 'line' && !line.trim()) ||
      (field === 'modelId' && !modelId) ||
      (field === 'partId' && !partId) ||
      (field === 'affectedQty' && !String(affectedQty).trim()) ||
      (field === 'responsibleSection' && !responsibleSection.trim()) ||
      (field === 'dispositionReason' && !dispositionReason.trim());
    if (!submittedAttempt && (!alwaysShow || isEmptyUnentered)) return null;
    return (
      <p className="mt-1 flex items-start gap-1.5 text-xs text-red-700">
        <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>{issue.message}</span>
      </p>
    );
  };

  const renderLedgerRecords = (list: DefectNote[]) => (
    <>
      {/* Desktop Table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <th className="px-4 py-3">Defect Note</th>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Department Name</th>
              {isLineEnabled && <th className="px-4 py-3">Line</th>}
              <th className="px-4 py-3">Model Name</th>
              <th className="px-4 py-3">Part</th>
              <th className="px-4 py-3">Location</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Qty</th>
              <th className="px-4 py-3">Defect</th>
              <th className="px-4 py-3">Responsible Section</th>
              <th className="px-4 py-3">Entered By</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {list.map((n) => {
              const m = modelMap.get(n.modelId);
              const p = partMap.get(n.partId);
              const displaySectionName = n.sectionName?.trim() || 'Unassigned';
              const enteredByLabel = n.enteredByInspector?.trim() || n.enteredByUsername?.trim() || '—';
              const pendingReq = pendingRequestByNoteId.get(n.id);
              return (
                <tr
                  key={n.id}
                  onClick={() => requestProtectedAction('edit', n)}
                  className="cursor-pointer transition-colors hover:bg-slate-50"
                >
                  <td className="px-4 py-3 align-top font-mono text-xs font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                    {n.defectCode ? `#${n.defectCode}` : '—'}
                  </td>
                  <td className="px-4 py-3 align-top font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                    {n.inspectionDate}
                  </td>
                  <td className="px-4 py-3 align-top text-xs font-medium text-blue-800 whitespace-nowrap">
                    {displaySectionName}
                  </td>
                  {isLineEnabled && (
                    <td className="px-4 py-3 align-top text-xs font-semibold text-slate-900 whitespace-nowrap">
                      {n.line || '—'}
                    </td>
                  )}
                  <td className="px-4 py-3 align-top text-xs font-semibold text-slate-900">
                    {m?.name ?? n.modelId}
                  </td>
                  <td className="px-4 py-3 align-top text-xs font-medium text-slate-800">
                    {p?.name ?? n.partId}
                  </td>
                  <td className="px-4 py-3 align-top text-xs font-semibold text-blue-700 whitespace-nowrap">
                    {n.stage ?? 'Before'}
                  </td>
                  <td className="px-4 py-3 align-top whitespace-nowrap">
                    <span className={`text-xs ${getDispositionTextColor(n.disposition)}`}>
                      {n.disposition}
                    </span>
                  </td>
                  <td className="px-4 py-3 align-top text-right font-mono text-sm font-semibold tabular-nums text-slate-900">
                    {n.affectedQty}
                  </td>
                  <td className="px-4 py-3 align-top max-w-xs text-xs text-slate-800">
                    {n.dispositionReason}
                  </td>
                  <td className="px-4 py-3 align-top text-xs font-medium text-slate-900">
                    {n.responsibleSection}
                  </td>
                  <td className="px-4 py-3 align-top text-xs whitespace-nowrap">
                    <div className="font-semibold text-slate-800">{enteredByLabel}</div>
                    {n.revisedByInspector && (
                      <div className="mt-0.5 text-[11px] font-medium text-amber-700">
                        Rev: {n.revisedByInspector}
                      </div>
                    )}
                    {pendingReq && (
                      <div className="mt-0.5 inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                        <Clock className="h-2.5 w-2.5" />
                        <span>
                          {pendingReq.requestType === 'edit' ? 'Edit Pending' : 'Delete Pending'}
                        </span>
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2 align-top text-right whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          requestProtectedAction('edit', n);
                        }}
                        aria-label={isSectionLocked ? 'Request edit' : 'Edit entry'}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>{isSectionLocked ? 'Req Edit' : 'Edit'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          requestProtectedAction('delete', n);
                        }}
                        aria-label={isSectionLocked ? 'Request delete' : 'Delete entry'}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{isSectionLocked ? 'Req Del' : 'Delete'}</span>
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile / Android Touch List */}
      <div className="divide-y divide-slate-200 md:hidden">
        {list.map((n) => {
          const m = modelMap.get(n.modelId);
          const p = partMap.get(n.partId);
          const displaySectionName = n.sectionName?.trim() || 'Unassigned';
          const enteredByLabel = n.enteredByInspector?.trim() || n.enteredByUsername?.trim() || '—';
          const pendingReq = pendingRequestByNoteId.get(n.id);
          return (
            <div
              key={n.id}
              className="px-4 py-4 transition-colors hover:bg-slate-50"
            >
              <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                <div>
                  {n.defectCode ? (
                    <>
                      <span className="font-mono font-semibold text-slate-900">
                        #{n.defectCode}
                      </span>
                      <span aria-hidden="true"> · </span>
                    </>
                  ) : null}
                  <span className="font-mono">{n.inspectionDate}</span>
                  <span aria-hidden="true"> · </span>
                  <span className="font-semibold text-blue-700">
                    {displaySectionName}
                  </span>
                  {isLineEnabled && n.line ? (
                    <>
                      <span aria-hidden="true"> · </span>
                      <span className="font-semibold text-slate-800">
                        {n.line}
                      </span>
                    </>
                  ) : null}
                </div>
                <span className="font-semibold text-blue-700">
                  {n.stage ?? 'Before'}
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-900">
                  {m?.name ?? n.modelId} · {p?.name ?? n.partId}
                </span>
                <span className={getDispositionTextColor(n.disposition)}>
                  {n.disposition} · Qty {n.affectedQty}
                </span>
              </div>
              <p className="mt-1.5 text-sm font-medium text-slate-900">
                {n.dispositionReason}
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                <span>
                  Entered By: <strong className="text-slate-800">{enteredByLabel}</strong>
                </span>
                {n.revisedByInspector && (
                  <span className="font-medium text-amber-700">
                    · Rev By: {n.revisedByInspector}
                  </span>
                )}
                {pendingReq && (
                  <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                    <Clock className="h-2.5 w-2.5" />
                    <span>
                      {pendingReq.requestType === 'edit' ? 'Edit Pending' : 'Delete Pending'}
                    </span>
                  </span>
                )}
              </div>
              <div className="mt-2.5 flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-600">
                  {n.responsibleSection}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => requestProtectedAction('edit', n)}
                    className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>{isSectionLocked ? 'Request Edit' : 'Edit'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => requestProtectedAction('delete', n)}
                    className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>{isSectionLocked ? 'Request Del' : 'Delete'}</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );

  return (
    <div className="space-y-5">
      {/* Mobile switcher (floor users only) */}
      {isSectionLocked && (
        <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 xl:hidden">
          <button
            type="button"
            onClick={() => setMobileMode('entry')}
            className={`flex-1 min-h-[44px] rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              mobileMode === 'entry'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            New Entry
          </button>
          <button
            type="button"
            onClick={() => setMobileMode('log')}
            className={`flex-1 min-h-[44px] rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              mobileMode === 'log'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            QC Ledger ({filteredNotes.length})
          </button>
        </div>
      )}

      {saveBanner && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
            <span>{saveBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setSaveBanner(null)}
            className="text-xs font-semibold text-emerald-800 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <div
        className={
          isSectionLocked
            ? 'grid grid-cols-1 gap-6 xl:grid-cols-[460px_1fr] xl:items-start'
            : 'space-y-4'
        }
      >
        {/* LEFT: STREAMLINED 3-STEP ENTRY STUDIO (FLOOR USERS ONLY) */}
        {isSectionLocked && (
          <section
            className={`${
              mobileMode === 'entry' ? 'block' : 'hidden xl:block'
            } overflow-hidden rounded-2xl border border-slate-200 bg-white`}
          >
          {/* Studio Header */}
          <div className="px-5 pt-5 pb-4 sm:px-6">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display text-lg font-bold tracking-tight text-slate-900">
                  New Defect Entry
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {activeSection
                    ? `Department: ${activeSection}`
                    : 'Fast shop-floor defect recording'}
                  {currentInspectorName ? ` · Inspector: ${currentInspectorName}` : ''}
                  <span aria-hidden="true"> · </span>
                  <span className="tabular-nums font-medium text-slate-700">
                    {validation.isValid
                      ? 'Ready to save'
                      : `${entryProgress.completed}/${entryProgress.total} completed`}
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {hasDraftInput && (
                  <button
                    type="button"
                    onClick={handleResetForm}
                    className="inline-flex min-h-[38px] items-center rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap cursor-pointer"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleFillSample}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5 text-blue-700" />
                  <span>Sample</span>
                </button>
              </div>
            </div>
          </div>

          {/* Smooth Readiness Bar */}
          <div className="h-1 w-full bg-slate-100">
            <div
              className={`h-full transition-all duration-200 ${
                validation.isValid ? 'bg-emerald-600' : 'bg-[#0b1f3b]'
              }`}
              style={{ width: `${entryProgress.percent}%` }}
            />
          </div>

          <form onSubmit={handleSubmit} className="divide-y divide-slate-100">
            {/* STEP 01: REFERENCE & LINE */}
            <div className="space-y-4 px-5 py-5 sm:px-6">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-500">
                  01. Date, Serial &amp; {isLineEnabled ? 'Line' : 'Reference'}
                </h3>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_155px]">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="qc-date"
                      className="block text-xs font-semibold text-slate-800"
                    >
                      Inspection Date
                    </label>
                    {inspectionDate !== todayIso && (
                      <button
                        type="button"
                        onClick={() => setInspectionDate(todayIso)}
                        className="text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
                      >
                        Today
                      </button>
                    )}
                  </div>
                  <input
                    id="qc-date"
                    type="date"
                    value={inspectionDate}
                    onChange={(e) => setInspectionDate(e.target.value)}
                    className="mt-1.5 min-h-[46px] w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 font-mono text-sm font-medium text-slate-900 transition-colors focus:border-blue-600 focus:bg-white focus:outline-none"
                  />
                  {renderFieldError('inspectionDate', true)}
                </div>

                <div>
                  <div className="flex items-center justify-between gap-1">
                    <label
                      htmlFor="qc-defect-code"
                      className="block text-xs font-semibold text-slate-800"
                    >
                      Serial #
                    </label>
                    <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                      Auto
                    </span>
                  </div>
                  <input
                    id="qc-defect-code"
                    type="text"
                    readOnly
                    aria-readonly="true"
                    value={`#${autoDefectCode}`}
                    title="Auto-generated sequential serial number"
                    className="mt-1.5 min-h-[46px] w-full cursor-default select-all rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2 font-mono text-sm font-bold tracking-wider text-slate-800 focus:outline-none"
                  />
                  {renderFieldError('defectCode', true)}
                </div>
              </div>

              {isLineEnabled && (
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="block text-xs font-semibold text-slate-800">
                      Production Line
                    </span>
                    {visibleLines.length > 4 && (
                      <button
                        type="button"
                        onClick={() => {
                          setPickerSearchQuery('');
                          setPickerSectionFilter('ALL');
                          setSearchPickerMode('line');
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
                      >
                        <Search className="h-3 w-3" />
                        <span>Search all ({visibleLines.length})</span>
                      </button>
                    )}
                  </div>

                  {visibleLines.length === 0 ? (
                    <div className="mt-1.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3.5 py-3 text-xs text-slate-500">
                      No active lines configured. Add a Line in the Settings tab.
                    </div>
                  ) : visibleLines.length <= 4 ? (
                    <div
                      className={`mt-1.5 grid gap-2 ${
                        visibleLines.length === 1
                          ? 'grid-cols-1'
                          : visibleLines.length === 3
                            ? 'grid-cols-3'
                            : 'grid-cols-2'
                      }`}
                    >
                      {visibleLines.map((ln) => {
                        const isSelected = line.trim().toLowerCase() === ln.name.toLowerCase();
                        return (
                          <button
                            key={ln.id}
                            type="button"
                            onClick={() => setLine(ln.name)}
                            className={`flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-all duration-150 cursor-pointer ${
                              isSelected
                                ? 'border-[#0b1f3b] bg-[#0b1f3b] text-white shadow-xs'
                                : 'border-slate-200 bg-slate-50/70 text-slate-800 hover:border-slate-300 hover:bg-white'
                            }`}
                          >
                            {isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
                            <span className="truncate">{ln.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setPickerSearchQuery('');
                        setPickerSectionFilter('ALL');
                        setSearchPickerMode('line');
                      }}
                      className={`mt-1.5 flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                        line
                          ? 'border-blue-200 bg-blue-50/40 text-slate-900 hover:border-blue-300'
                          : 'border-slate-200 bg-slate-50/70 text-slate-500 hover:border-slate-300 hover:bg-white'
                      }`}
                    >
                      <span
                        className={`truncate text-sm ${
                          line ? 'font-semibold text-slate-900' : 'text-slate-400'
                        }`}
                      >
                        {line || 'Tap to choose Line...'}
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                    </button>
                  )}
                  {renderFieldError('line', true)}
                </div>
              )}
            </div>

            {/* STEP 02: ITEM & RESPONSIBLE SECTION */}
            <div className="space-y-4 px-5 py-5 sm:px-6">
              <h3 className="text-xs font-semibold text-slate-500">
                02. Product &amp; Responsible Section
              </h3>

              {/* Model Unified Selector */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-semibold text-slate-800">
                    Model
                    {effectiveEntrySection && (
                      <span className="ml-1.5 font-normal text-blue-700">
                        · {effectiveEntrySection} ({visibleModels.length})
                      </span>
                    )}
                  </label>
                  {modelId && (
                    <button
                      type="button"
                      onClick={() => handleModelChange('')}
                      className="text-[11px] font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPickerSearchQuery('');
                    setPickerSectionFilter('ALL');
                    setSearchPickerMode('model');
                  }}
                  className={`mt-1.5 flex min-h-[50px] w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                    selectedModel
                      ? 'border-blue-200 bg-blue-50/40 hover:border-blue-300'
                      : 'border-slate-200 bg-slate-50/70 hover:border-slate-300 hover:bg-white'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    {selectedModel ? (
                      <div className="truncate text-sm font-semibold text-slate-900">
                        {selectedModel.name}
                        {selectedModel.status === 'Discontinued' ? ' (Discontinued)' : ''}
                        {normalizeSectionNames(selectedModel.sectionNames).length > 0 && (
                          <span className="ml-1.5 text-[11px] font-medium text-blue-700">
                            · {normalizeSectionNames(selectedModel.sectionNames).join(', ')}
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="truncate text-sm text-slate-400">
                        {visibleModels.length === 0
                          ? effectiveEntrySection
                            ? `No models assigned to ${effectiveEntrySection}`
                            : 'No models added yet'
                          : 'Tap to choose Model...'}
                      </div>
                    )}
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 whitespace-nowrap shrink-0">
                    <Search className="h-3.5 w-3.5" />
                    <span>{selectedModel ? 'Change' : 'Select'}</span>
                  </span>
                </button>
                {!selectedModel && recentModelPicks.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-400">Recent:</span>
                    {recentModelPicks.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => handleModelChange(m.id)}
                        className="min-h-[30px] rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-800 cursor-pointer"
                      >
                        {m.name}
                      </button>
                    ))}
                  </div>
                )}
                {renderFieldError('modelId', true)}
              </div>

              {/* Part Unified Selector */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-semibold text-slate-800">
                    Part
                    {selectedModel && (
                      <span className="ml-1.5 font-normal text-slate-400">
                        · {visibleParts.length} compatible
                      </span>
                    )}
                  </label>
                  {partId && (
                    <button
                      type="button"
                      onClick={() => handlePartChange('')}
                      className="text-[11px] font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPickerSearchQuery('');
                    setPickerSectionFilter('ALL');
                    setSearchPickerMode('part');
                  }}
                  className={`mt-1.5 flex min-h-[50px] w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                    selectedPart
                      ? 'border-blue-200 bg-blue-50/40 hover:border-blue-300'
                      : 'border-slate-200 bg-slate-50/70 hover:border-slate-300 hover:bg-white'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    {selectedPart ? (
                      <div className="truncate text-sm font-semibold text-slate-900">
                        {selectedPart.name}
                        {!selectedPart.active ? ' (Inactive)' : ''}
                        {normalizeSectionNames(selectedPart.sectionNames).length > 0 && (
                          <span className="ml-1.5 text-[11px] font-medium text-blue-700">
                            · {normalizeSectionNames(selectedPart.sectionNames).join(', ')}
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="truncate text-sm text-slate-400">
                        {visibleParts.length === 0
                          ? selectedModel
                            ? 'No compatible active parts'
                            : effectiveEntrySection
                              ? `No parts assigned to ${effectiveEntrySection}`
                              : 'No parts added yet'
                          : 'Tap to choose Part...'}
                      </div>
                    )}
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 whitespace-nowrap shrink-0">
                    <Search className="h-3.5 w-3.5" />
                    <span>{selectedPart ? 'Change' : 'Select'}</span>
                  </span>
                </button>
                {renderFieldError('partId', true)}
              </div>

              {/* Responsible Section Unified Selector */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-semibold text-slate-800">
                    Responsible Section
                  </label>
                  {responsibleSection && (
                    <button
                      type="button"
                      onClick={() => setResponsibleSection('')}
                      className="text-[11px] font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPickerSearchQuery('');
                    setPickerSectionFilter('ALL');
                    setSearchPickerMode('section');
                  }}
                  className={`mt-1.5 flex min-h-[50px] w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                    responsibleSection
                      ? 'border-blue-200 bg-blue-50/40 hover:border-blue-300'
                      : 'border-slate-200 bg-slate-50/70 hover:border-slate-300 hover:bg-white'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    {responsibleSection ? (
                      <div className="truncate text-sm font-semibold text-slate-900">
                        {responsibleSection}
                      </div>
                    ) : (
                      <div className="truncate text-sm text-slate-400">
                        {visibleSections.length === 0
                          ? 'No responsible sections added yet'
                          : 'Tap to choose Responsible Section...'}
                      </div>
                    )}
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 whitespace-nowrap shrink-0">
                    <Search className="h-3.5 w-3.5" />
                    <span>{responsibleSection ? 'Change' : 'Select'}</span>
                  </span>
                </button>
                {!responsibleSection && recentSectionPicks.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-400">Recent:</span>
                    {recentSectionPicks.map((sec) => (
                      <button
                        key={sec.id}
                        type="button"
                        onClick={() => setResponsibleSection(sec.name)}
                        className="min-h-[30px] rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-800 cursor-pointer"
                      >
                        {sec.name}
                      </button>
                    ))}
                  </div>
                )}
                {renderFieldError('responsibleSection', true)}
              </div>
            </div>

            {/* STEP 03: INSPECTION, QUANTITY & DEFECT */}
            <div className="space-y-4 px-5 py-5 sm:px-6">
              <h3 className="text-xs font-semibold text-slate-500">
                03. Inspection &amp; Defect Details
              </h3>

              {/* Location & Status */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <span className="block text-xs font-semibold text-slate-800">Location</span>
                  <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => setStage('Before')}
                      className={`inline-flex min-h-[42px] items-center justify-center rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        stage === 'Before'
                          ? 'bg-[#0b1f3b] text-white shadow-xs'
                          : 'text-slate-700 hover:text-slate-900'
                      }`}
                    >
                      Before
                    </button>
                    <button
                      type="button"
                      onClick={() => setStage('After')}
                      className={`inline-flex min-h-[42px] items-center justify-center rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        stage === 'After'
                          ? 'bg-slate-800 text-white shadow-xs'
                          : 'text-slate-700 hover:text-slate-900'
                      }`}
                    >
                      After
                    </button>
                  </div>
                  {renderFieldError('stage', true)}
                </div>

                <div>
                  <span className="block text-xs font-semibold text-slate-800">Status</span>
                  <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => setDisposition('Rejected')}
                      className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        disposition === 'Rejected'
                          ? 'bg-red-700 text-white shadow-xs'
                          : 'text-slate-700 hover:text-slate-900'
                      }`}
                    >
                      <XCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>Rejected</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDisposition('Rework')}
                      className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        disposition === 'Rework'
                          ? 'bg-amber-600 text-white shadow-xs'
                          : 'text-slate-700 hover:text-slate-900'
                      }`}
                    >
                      <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                      <span>Rework</span>
                    </button>
                  </div>
                  {renderFieldError('disposition', true)}
                </div>
              </div>

              {/* Quantity Stepper + Quick Taps */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="qc-qty"
                    className="block text-xs font-semibold text-slate-800"
                  >
                    Quantity
                  </label>
                  <div className="flex items-center gap-1">
                    {[1, 2, 5, 10].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setAffectedQty(String(preset))}
                        className={`min-h-[28px] min-w-[32px] rounded-md border px-2 font-mono text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                          affectedQty === String(preset)
                            ? 'border-[#0b1f3b] bg-[#0b1f3b] text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="mt-1.5 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleStepQty(-1)}
                    aria-label="Decrease quantity"
                    className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 transition-colors hover:bg-slate-100 active:scale-[0.97] cursor-pointer"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <input
                    id="qc-qty"
                    type="number"
                    min={1}
                    step={1}
                    value={affectedQty}
                    onChange={(e) => setAffectedQty(e.target.value)}
                    placeholder="Enter Qty"
                    className="min-h-[48px] min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-center font-mono text-base font-bold tabular-nums text-slate-900 placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleStepQty(1)}
                    aria-label="Increase quantity"
                    className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 transition-colors hover:bg-slate-100 active:scale-[0.97] cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
                {renderFieldError('affectedQty', true)}
              </div>

              {/* Defect Description + Quick Logged Suggestions */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="qc-reason"
                    className="block text-xs font-semibold text-slate-800"
                  >
                    Defect Description
                  </label>
                  {dispositionReason && (
                    <button
                      type="button"
                      onClick={() => setDispositionReason('')}
                      className="text-[11px] font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <textarea
                  id="qc-reason"
                  rows={2}
                  value={dispositionReason}
                  onChange={(e) => setDispositionReason(e.target.value)}
                  placeholder={`Describe the ${disposition.toLowerCase()} defect...`}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-blue-600 focus:bg-white focus:outline-none"
                />
                {!dispositionReason.trim() && recentDefectReasons.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-400">Quick fill:</span>
                    {recentDefectReasons.map((reason) => (
                      <button
                        key={reason}
                        type="button"
                        onClick={() => setDispositionReason(reason)}
                        className="max-w-[220px] truncate rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-800 cursor-pointer"
                      >
                        {reason}
                      </button>
                    ))}
                  </div>
                )}
                {renderFieldError('dispositionReason')}
              </div>
            </div>

            {/* FOOTER: LIVE PREVIEW & PRIMARY SUBMIT CTA */}
            <div className="space-y-3 bg-slate-50/70 px-5 py-4 sm:px-6">
              {validation.isValid ? (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                  <span className="truncate font-medium">
                    {isLineEnabled && line ? `${line} · ` : ''}
                    {selectedModel?.name} · {selectedPart?.name} · {disposition} ({affectedQty})
                  </span>
                </div>
              ) : submittedAttempt ? (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-900">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <XCircle className="h-4 w-4 shrink-0 text-red-700" />
                    <span>
                      Please fix {validation.issues.length}{' '}
                      {validation.issues.length === 1 ? 'field' : 'fields'} before saving
                    </span>
                  </div>
                  <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-[11px] text-red-800">
                    {validation.issues.map((issue, idx) => (
                      <li key={`${issue.field}-${idx}`}>{issue.message}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <button
                type="submit"
                className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-3 text-sm font-semibold text-white transition-all duration-150 hover:bg-blue-800 active:scale-[0.99] cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Save Defect Entry</span>
              </button>
            </div>
          </form>
        </section>
        )}

        {/* RIGHT (OR FULL WIDTH): QC DEFECT NOTES LEDGER */}
        <section
          className={`${
            isSectionLocked && mobileMode === 'entry' ? 'hidden xl:block' : 'block'
          } rounded-2xl border border-slate-200 bg-white`}
        >
          {!isSectionLocked && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blue-100 bg-blue-50/70 px-5 py-3 text-xs text-blue-950 sm:px-6">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 shrink-0 text-blue-700" />
                <span>
                  <strong>Main Office Cloud Ledger:</strong> Defect note entry is for floor users only. Showing all live inspection records across factory sections.
                </span>
              </div>
              <span className="rounded-md bg-blue-700 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                Ledger &amp; Review Mode
              </span>
            </div>
          )}
          <div className="border-b border-slate-200 p-5 sm:p-6">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  QC Defect Notes Ledger
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                  {filteredNotes.length} records · Rejected{' '}
                  {filteredNotes
                    .filter((n) => n.disposition === 'Rejected')
                    .reduce((s, n) => s + n.affectedQty, 0)}{' '}
                  · Rework{' '}
                  {filteredNotes
                    .filter((n) => n.disposition === 'Rework')
                    .reduce((s, n) => s + n.affectedQty, 0)}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 sm:w-56 sm:flex-none">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search serial, model, part, reason..."
                    className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void handleExportFilteredExcel()}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
                  <span>Excel (.xlsx)</span>
                </button>
                {!isSectionLocked && (
                  <button
                    type="button"
                    onClick={() => requestProtectedAction('deleteOld')}
                    disabled={notes.length === 0}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4 text-red-600" />
                    <span>Delete Old</span>
                  </button>
                )}
              </div>
            </div>

            {/* ADMIN APPROVAL QUEUE FOR FLOOR USER EDIT / DELETE REQUESTS */}
            {!isSectionLocked && pendingRequests.length > 0 && (
              <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50/70 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
                    <ShieldCheck className="h-4 w-4 text-amber-700" />
                    <span>
                      Pending Floor User Edit / Delete Approvals ({pendingRequests.length})
                    </span>
                  </div>
                  <span className="text-[11px] font-medium text-amber-900">
                    Review &amp; Approve to apply changes
                  </span>
                </div>

                <div className="space-y-2.5">
                  {pendingRequests.map((req) => {
                    const target = noteMap.get(req.noteId);
                    const targetModelName = target
                      ? modelMap.get(target.modelId)?.name ?? target.modelId
                      : 'Deleted/Missing';
                    const targetPartName = target
                      ? partMap.get(target.partId)?.name ?? target.partId
                      : '';
                    const proposedModelName = req.proposedNote
                      ? modelMap.get(req.proposedNote.modelId)?.name ?? req.proposedNote.modelId
                      : '';
                    const proposedPartName = req.proposedNote
                      ? partMap.get(req.proposedNote.partId)?.name ?? req.proposedNote.partId
                      : '';
                    const isBusy = processingRequestId === req.id;

                    return (
                      <div
                        key={req.id}
                        className="rounded-lg border border-amber-200 bg-white p-3.5 text-xs space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded px-2 py-0.5 text-[11px] font-bold uppercase ${
                                req.requestType === 'delete'
                                  ? 'bg-red-100 text-red-800'
                                  : 'bg-blue-100 text-blue-800'
                              }`}
                            >
                              {req.requestType === 'delete' ? 'Delete Request' : 'Edit Request'}
                            </span>
                            <span className="font-semibold text-slate-900">
                              {req.requestedByInspector}
                            </span>
                            <span className="font-mono text-slate-500">
                              (@{req.requestedByUsername})
                            </span>
                            {req.sectionName && (
                              <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                                {req.sectionName}
                              </span>
                            )}
                          </div>
                          <span className="font-mono text-[11px] text-slate-400">
                            {req.createdAt.slice(0, 16).replace('T', ' ')}
                          </span>
                        </div>

                        {target && (
                          <div className="rounded bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-700">
                            <strong className="text-slate-900">Current Entry:</strong>{' '}
                            {target.defectCode ? `#${target.defectCode} · ` : ''}
                            {target.inspectionDate} · {targetModelName} · {targetPartName} ·{' '}
                            {target.disposition} ({target.affectedQty}) · {target.responsibleSection}
                            {target.enteredByInspector
                              ? ` · Entered By: ${target.enteredByInspector}`
                              : ''}
                          </div>
                        )}

                        {req.requestType === 'edit' && req.proposedNote && (
                          <div className="rounded border border-blue-200 bg-blue-50/60 px-2.5 py-1.5 text-[11px] text-blue-950">
                            <strong>Proposed Update:</strong>{' '}
                            {req.proposedNote.defectCode ? `#${req.proposedNote.defectCode} · ` : ''}
                            {req.proposedNote.inspectionDate} · {proposedModelName} · {proposedPartName} ·{' '}
                            {req.proposedNote.stage} · {req.proposedNote.disposition} (
                            {req.proposedNote.affectedQty}) · {req.proposedNote.responsibleSection} ·{' '}
                            &ldquo;{req.proposedNote.dispositionReason}&rdquo;
                          </div>
                        )}

                        <div className="text-[11px] text-slate-700">
                          <strong>Reason:</strong> {req.reason}
                        </div>

                        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              if (!onRejectChangeRequest) return;
                              setProcessingRequestId(req.id);
                              try {
                                await onRejectChangeRequest(req.id);
                              } finally {
                                setProcessingRequestId(null);
                              }
                            }}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50 cursor-pointer"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            <span>Reject</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              if (!onApproveChangeRequest) return;
                              setProcessingRequestId(req.id);
                              try {
                                await onApproveChangeRequest(req.id);
                              } finally {
                                setProcessingRequestId(null);
                              }
                            }}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Approve</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* FLOOR USER REQUEST STATUS SUMMARY */}
            {isSectionLocked && myChangeRequests.length > 0 && (
              <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-800">
                  <span>My Edit / Delete Requests ({myChangeRequests.length})</span>
                  <span className="text-[11px] font-normal text-slate-500">
                    Admin approval required before changes take effect
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {myChangeRequests.slice(0, 4).map((req) => (
                    <div
                      key={req.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px]"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-semibold uppercase text-slate-800">
                          {req.requestType}
                        </span>{' '}
                        · <span className="text-slate-600">{req.reason}</span>
                      </div>
                      <span
                        className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                          req.status === 'approved'
                            ? 'bg-emerald-100 text-emerald-800'
                            : req.status === 'rejected'
                              ? 'bg-red-100 text-red-800'
                              : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {req.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Department / Login Section Switcher Bar (Separate View per Section on Main Control) */}
            {!effectiveEntrySection &&
              (allEntrySections.length > 0 || entrySectionCounts.unassignedCount > 0) && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setFilterEntrySection('ALL')}
                    className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      filterEntrySection === 'ALL'
                        ? 'border-[#0b1f3b] bg-[#0b1f3b] text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span>All Sections</span>
                    <span className="font-mono opacity-80">({notes.length})</span>
                  </button>

                  {allEntrySections.map((secName) => {
                    const cnt = entrySectionCounts.map.get(secName) || 0;
                    const isSelected = filterEntrySection === secName;
                    return (
                      <button
                        key={secName}
                        type="button"
                        onClick={() => setFilterEntrySection(secName)}
                        className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          isSelected
                            ? 'border-blue-700 bg-blue-700 text-white'
                            : 'border-slate-200 bg-white text-slate-800 hover:border-blue-300 hover:bg-blue-50/40'
                        }`}
                      >
                        <span>{secName}</span>
                        <span className="font-mono opacity-80">({cnt})</span>
                      </button>
                    );
                  })}

                  {entrySectionCounts.unassignedCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setFilterEntrySection('__UNASSIGNED__')}
                      className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        filterEntrySection === '__UNASSIGNED__'
                          ? 'border-slate-800 bg-slate-800 text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      <span>Unassigned</span>
                      <span className="font-mono opacity-80">
                        ({entrySectionCounts.unassignedCount})
                      </span>
                    </button>
                  )}
                </div>

                {filterEntrySection === 'ALL' && (
                  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setGroupByEntrySection(true)}
                      className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                        groupByEntrySection
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Separate by Section
                    </button>
                    <button
                      type="button"
                      onClick={() => setGroupByEntrySection(false)}
                      className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                        !groupByEntrySection
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Single List
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Filter Row */}
            <div className="mt-3.5 flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                <Filter className="h-3.5 w-3.5" />
                <span>Filters:</span>
              </div>

              {isLineEnabled && (
                <select
                  aria-label="Filter by Line"
                  value={filterLine}
                  onChange={(e) => setFilterLine(e.target.value)}
                  className="min-h-[40px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
                >
                  <option value="ALL">All Lines</option>
                  {allLinesInUse.map((ln) => (
                    <option key={ln} value={ln}>
                      {ln}
                    </option>
                  ))}
                </select>
              )}

              <select
                aria-label="Filter by Model"
                value={filterModel}
                onChange={(e) => setFilterModel(e.target.value)}
                className="min-h-[40px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
              >
                <option value="ALL">All Models</option>
                {visibleModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by Location"
                value={filterStage}
                onChange={(e) =>
                  setFilterStage(e.target.value as StageType | 'ALL')
                }
                className="min-h-[40px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
              >
                <option value="ALL">All Locations</option>
                <option value="Before">Before</option>
                <option value="After">After</option>
              </select>

              <select
                aria-label="Filter by Status"
                value={filterDisposition}
                onChange={(e) =>
                  setFilterDisposition(e.target.value as DispositionType | 'ALL')
                }
                className="min-h-[40px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
              >
                <option value="ALL">All Statuses</option>
                <option value="Rejected">Rejected</option>
                <option value="Rework">Rework</option>
              </select>

              <select
                aria-label="Filter by Responsible Section"
                value={filterSection}
                onChange={(e) => setFilterSection(e.target.value)}
                className="min-h-[40px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
              >
                <option value="ALL">All Responsible</option>
                {allSectionsInUse.map((sec) => (
                  <option key={sec} value={sec}>
                    {sec}
                  </option>
                ))}
              </select>

              {(searchQuery ||
                filterEntrySection !== 'ALL' ||
                filterLine !== 'ALL' ||
                filterModel !== 'ALL' ||
                filterStage !== 'ALL' ||
                filterDisposition !== 'ALL' ||
                filterSection !== 'ALL') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setFilterEntrySection('ALL');
                    setFilterLine('ALL');
                    setFilterModel('ALL');
                    setFilterStage('ALL');
                    setFilterDisposition('ALL');
                    setFilterSection('ALL');
                  }}
                  className="min-h-[40px] px-2.5 text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                >
                  Clear filters
                </button>
              )}
            </div>
          </div>

          {filteredNotes.length === 0 ? (
            <div className="p-10 text-center">
              <ClipboardCheck className="mx-auto h-9 w-9 text-slate-300" />
              <p className="mt-3 text-sm font-medium text-slate-900">
                No records match your current filter
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Add a new entry or clear the active filters.
              </p>
            </div>
          ) : !effectiveEntrySection && filterEntrySection === 'ALL' && groupByEntrySection ? (
            <div className="space-y-4 p-4 sm:p-5">
              {groupedByEntrySection.map((group) => (
                <div
                  key={group.key}
                  className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-[#0b1f3b]">
                        Section: {group.sectionLabel}
                      </span>
                      <span className="rounded-md bg-blue-100 px-2 py-0.5 font-mono text-xs font-semibold text-blue-900 tabular-nums">
                        {group.notes.length} {group.notes.length === 1 ? 'entry' : 'entries'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-semibold text-red-700 tabular-nums">
                        Rejected {group.rejectedQty}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="font-mono font-semibold text-amber-700 tabular-nums">
                        Rework {group.reworkQty}
                      </span>
                      <button
                        type="button"
                        onClick={() => setFilterEntrySection(group.key)}
                        className="ml-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        View Only
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleExportFilteredExcel(
                            group.notes,
                            group.isUnassigned ? '' : group.sectionLabel
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                      >
                        <FileSpreadsheet className="h-3 w-3" />
                        <span>Excel</span>
                      </button>
                    </div>
                  </div>
                  {renderLedgerRecords(group.notes)}
                </div>
              ))}
            </div>
          ) : (
            renderLedgerRecords(filteredNotes)
          )}
        </section>
      </div>

      {/* NOTE EDIT / DELETE MODAL (ONLY THE CORE FIELDS) */}
      {selectedNote && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-5 sm:rounded-xl sm:p-6">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <p className="font-mono text-xs text-slate-500">
                  {selectedNote.defectCode ? `#${selectedNote.defectCode} · ` : ''}
                  {selectedNote.inspectionDate}
                </p>
                <h3 className="mt-1 text-base font-semibold text-slate-900">
                  {modelMap.get(selectedNote.modelId)?.name} ·{' '}
                  {partMap.get(selectedNote.partId)?.name}
                </h3>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                  <span>
                    Entered By:{' '}
                    <strong className="text-slate-900">
                      {selectedNote.enteredByInspector || selectedNote.enteredByUsername || '—'}
                    </strong>
                  </span>
                  {selectedNote.revisedByInspector && (
                    <span className="font-medium text-amber-700">
                      · Revision By: {selectedNote.revisedByInspector}
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedNote(null)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {isSectionLocked && (
              <div className="mt-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900">
                <strong>Edit Request Mode:</strong> Floor users submit changes for Admin approval.
              </div>
            )}

            {editValidationError && (
              <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                <span>{editValidationError}</span>
              </div>
            )}

            <div className="mt-4 space-y-3.5 text-sm">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[150px_1fr]">
                <div>
                  <div className="flex items-center justify-between gap-1">
                    <label className="block text-xs font-semibold text-slate-700">
                      Serial #
                    </label>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                      Auto
                    </span>
                  </div>
                  <input
                    type="text"
                    readOnly
                    aria-readonly="true"
                    value={editDefectCode ? `#${editDefectCode}` : 'Auto'}
                    className="mt-1.5 min-h-[44px] w-full cursor-default rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 font-mono text-sm font-bold tracking-wider text-slate-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Date
                  </label>
                  <input
                    type="date"
                    value={editDate}
                    onChange={(e) => {
                      setEditDate(e.target.value);
                      setEditValidationError(null);
                    }}
                    className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900"
                  />
                </div>
              </div>

              {editLineEnabled && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Line
                  </label>
                  <select
                    value={editLine}
                    onChange={(e) => {
                      setEditLine(e.target.value);
                      setEditValidationError(null);
                    }}
                    className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="">Select Line...</option>
                    {editCompatibleLines.map((ln) => (
                      <option key={ln.id} value={ln.name}>
                        {ln.name}
                        {!ln.active ? ' (Inactive)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Model
                </label>
                <select
                  value={editModelId}
                  onChange={(e) => handleEditModelChange(e.target.value)}
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  {editCompatibleModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                      {m.status === 'Discontinued' ? ' (Discontinued)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Part
                </label>
                <select
                  value={editPartId}
                  onChange={(e) => {
                    setEditPartId(e.target.value);
                    setEditValidationError(null);
                  }}
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  {editCompatibleParts.length === 0 ? (
                    <option value="">No compatible active parts</option>
                  ) : (
                    editCompatibleParts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Location
                  </label>
                  <select
                    value={editStage}
                    onChange={(e) => {
                      setEditStage(e.target.value as StageType);
                      setEditValidationError(null);
                    }}
                    className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="Before">Before</option>
                    <option value="After">After</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Status
                  </label>
                  <select
                    value={editDisposition}
                    onChange={(e) => {
                      setEditDisposition(e.target.value as DispositionType);
                      setEditValidationError(null);
                    }}
                    className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="Rejected">Rejected</option>
                    <option value="Rework">Rework</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Quantity
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={editQty}
                    onChange={(e) => {
                      setEditQty(e.target.value);
                      setEditValidationError(null);
                    }}
                    className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Defect
                </label>
                <textarea
                  rows={2}
                  value={editReason}
                  onChange={(e) => {
                    setEditReason(e.target.value);
                    setEditValidationError(null);
                  }}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  User Section (Department)
                </label>
                <input
                  type="text"
                  disabled={isSectionLocked}
                  value={editSectionName}
                  onChange={(e) => {
                    setEditSectionName(e.target.value);
                    setEditValidationError(null);
                  }}
                  placeholder="Department Name from Settings"
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Responsible Section Name
                </label>
                <select
                  value={editSection}
                  onChange={(e) => {
                    setEditSection(e.target.value);
                    setEditValidationError(null);
                  }}
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  {editCompatibleSections.map((sec) => (
                    <option key={sec.id} value={sec.name}>
                      {sec.name}
                      {!sec.active ? ' (Inactive)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              {isSectionLocked && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Reason for Edit Request *
                  </label>
                  <textarea
                    rows={2}
                    value={requestReason}
                    onChange={(e) => {
                      setRequestReason(e.target.value);
                      setEditValidationError(null);
                    }}
                    placeholder="Explain why this entry needs to be edited..."
                    className="mt-1.5 w-full rounded-lg border border-blue-300 bg-blue-50/40 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                  />
                </div>
              )}
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => {
                  const target = selectedNote;
                  setSelectedNote(null);
                  requestProtectedAction('delete', target);
                }}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
                <span>{isSectionLocked ? 'Request Delete' : 'Delete'}</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedNote(null)}
                  className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={requestSubmitting}
                  onClick={() => void handleSaveDetail()}
                  className="min-h-[44px] rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                >
                  {isSectionLocked
                    ? requestSubmitting
                      ? 'Sending...'
                      : 'Send Edit Request'
                    : 'Update'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* FLOOR USER DELETE REQUEST MODAL */}
      {deleteRequestNote && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleSubmitDeleteRequest(e)}
            className="w-full max-w-md rounded-t-2xl border border-slate-200 bg-white p-5 sm:rounded-xl sm:p-6"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Request Entry Delete
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {deleteRequestNote.defectCode ? `#${deleteRequestNote.defectCode} · ` : ''}
                  {deleteRequestNote.inspectionDate} ·{' '}
                  {modelMap.get(deleteRequestNote.modelId)?.name ?? ''} ·{' '}
                  {deleteRequestNote.disposition} ({deleteRequestNote.affectedQty})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDeleteRequestNote(null)}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                Floor users cannot delete entries directly. Your Delete Request will be sent to
                Main Office Admin for approval.
              </div>

              {deleteRequestError && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">
                  {deleteRequestError}
                </div>
              )}

              <div>
                <label
                  htmlFor="delete-req-reason"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Reason for Delete Request *
                </label>
                <textarea
                  id="delete-req-reason"
                  rows={3}
                  autoFocus
                  value={deleteRequestReason}
                  onChange={(e) => {
                    setDeleteRequestReason(e.target.value);
                    setDeleteRequestError(null);
                  }}
                  placeholder="Explain why this entry should be deleted..."
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setDeleteRequestNote(null)}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={requestSubmitting}
                className="min-h-[44px] rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50 cursor-pointer"
              >
                {requestSubmitting ? 'Sending...' : 'Send Delete Request'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* DELETE OLD ENTRIES MODAL */}
      {showDeleteOldModal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-5 sm:rounded-xl sm:p-6">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Delete Old Entries
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Remove entries with a date older than the selected cutoff date.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDeleteOldModal(false)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="delete-before-date"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Delete entries before date
                </label>
                <input
                  id="delete-before-date"
                  type="date"
                  value={deleteBeforeDate}
                  onChange={(e) => setDeleteBeforeDate(e.target.value)}
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
                {oldEntriesMatchingDate.length === 0 ? (
                  <span>No entries found older than {deleteBeforeDate}.</span>
                ) : (
                  <span>
                    <strong className="font-mono text-red-700">
                      {oldEntriesMatchingDate.length}
                    </strong>{' '}
                    {oldEntriesMatchingDate.length === 1 ? 'entry' : 'entries'} before{' '}
                    <span className="font-mono font-semibold">{deleteBeforeDate}</span>{' '}
                    will be permanently deleted.
                  </span>
                )}
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setShowDeleteOldModal(false)}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={oldEntriesMatchingDate.length === 0}
                onClick={handleConfirmDeleteOld}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-40 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
                <span>
                  Delete Old ({oldEntriesMatchingDate.length})
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VALIDATION-AWARE MODEL / PART / SECTION SEARCH WINDOW */}
      {searchPickerMode && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 backdrop-blur-[1px] p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={
            searchPickerMode === 'model'
              ? 'Search Model'
              : searchPickerMode === 'part'
                ? 'Search Part'
                : searchPickerMode === 'line'
                  ? 'Search Line'
                  : 'Search Responsible Section'
          }
        >
          <div className="flex max-h-[85vh] w-full max-w-md flex-col rounded-t-3xl border border-slate-200 bg-white p-5 sm:rounded-2xl sm:p-6">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-300 sm:hidden" />
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-3.5">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  {searchPickerMode === 'model'
                    ? 'Choose Model'
                    : searchPickerMode === 'part'
                      ? 'Choose Part'
                      : searchPickerMode === 'line'
                        ? 'Choose Production Line'
                        : 'Choose Responsible Section'}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {searchPickerMode === 'model'
                    ? 'Select an active model from the catalog'
                    : searchPickerMode === 'part'
                      ? selectedModel
                        ? `Showing parts compatible with ${selectedModel.name}`
                        : 'Select an active part from the catalog'
                      : searchPickerMode === 'line'
                        ? 'Active lines configured in Settings'
                        : 'Active responsible sections'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSearchPickerMode(null)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                aria-label="Close Search"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="relative mt-4">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                autoFocus
                value={pickerSearchQuery}
                onChange={(e) => setPickerSearchQuery(e.target.value)}
                placeholder={
                  searchPickerMode === 'model'
                    ? 'Type to filter models...'
                    : searchPickerMode === 'part'
                      ? 'Type to filter parts...'
                      : searchPickerMode === 'line'
                        ? 'Type to filter lines (AC Line, DC Line...)'
                        : 'Type to filter sections...'
                }
                className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-slate-50/80 pl-10 pr-10 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
              {pickerSearchQuery && (
                <button
                  type="button"
                  onClick={() => setPickerSearchQuery('')}
                  className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {(searchPickerMode === 'model' ||
              searchPickerMode === 'part' ||
              searchPickerMode === 'line' ||
              searchPickerMode === 'section') &&
              (effectiveEntrySection ? (
                <div className="mt-2.5 flex items-center justify-between rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-1.5 text-xs text-blue-900">
                  <span>
                    Showing items for section:{' '}
                    <strong className="font-semibold">{effectiveEntrySection}</strong> (+ Shared)
                  </span>
                </div>
              ) : (
                pickerAvailableSections.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPickerSectionFilter('ALL')}
                      className={`min-h-[30px] rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                        pickerSectionFilter === 'ALL'
                          ? 'border-[#0b1f3b] bg-[#0b1f3b] text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      All Sections
                    </button>
                    <button
                      type="button"
                      onClick={() => setPickerSectionFilter('__SHARED__')}
                      className={`min-h-[30px] rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                        pickerSectionFilter === '__SHARED__'
                          ? 'border-blue-700 bg-blue-700 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      Shared Only
                    </button>
                    {pickerAvailableSections.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => setPickerSectionFilter(sec)}
                        className={`min-h-[30px] rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                          pickerSectionFilter === sec
                            ? 'border-blue-700 bg-blue-700 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {sec}
                      </button>
                    ))}
                  </div>
                )
              ))}

            {(searchPickerMode === 'part' ||
              searchPickerMode === 'line' ||
              searchPickerMode === 'section') && (
              <div className="mt-2.5 flex items-center justify-end">
                {searchPickerMode === 'part' && (
                  <label className="flex items-center gap-1.5 text-xs text-slate-500 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showAllPartsForTest}
                      onChange={(e) => setShowAllPartsForTest(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                    />
                    <span>Show unmapped / inactive parts</span>
                  </label>
                )}
                {searchPickerMode === 'line' && (
                  <label className="flex items-center gap-1.5 text-xs text-slate-500 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showInactiveLinesForTest}
                      onChange={(e) => setShowInactiveLinesForTest(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                    />
                    <span>Show inactive lines</span>
                  </label>
                )}
                {searchPickerMode === 'section' && (
                  <label className="flex items-center gap-1.5 text-xs text-slate-500 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showInactiveSectionsForTest}
                      onChange={(e) => setShowInactiveSectionsForTest(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                    />
                    <span>Show inactive sections</span>
                  </label>
                )}
              </div>
            )}

            <div className="mt-3 flex-1 space-y-1.5 overflow-y-auto pr-0.5">
              {searchPickerMode === 'model' ? (
                (() => {
                  const q = pickerSearchQuery.trim().toLowerCase();
                  const matchesPickerFilter = (itemSections?: string[]) => {
                    if (effectiveEntrySection) {
                      return matchesSectionScope(itemSections, effectiveEntrySection);
                    }
                    if (pickerSectionFilter === 'ALL') return true;
                    if (pickerSectionFilter === '__SHARED__') {
                      return normalizeSectionNames(itemSections).length === 0;
                    }
                    return matchesSectionScope(itemSections, pickerSectionFilter);
                  };
                  const filtered = models
                    .filter(
                      (m) =>
                        matchesPickerFilter(m.sectionNames) &&
                        (!q || m.name.toLowerCase().includes(q))
                    )
                    .sort((a, b) => (a.status === b.status ? 0 : a.status === 'Active' ? -1 : 1));
                  if (filtered.length === 0) {
                    return (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500">
                        {effectiveEntrySection
                          ? `No models found for ${effectiveEntrySection}.`
                          : 'No matching model found in validation catalog.'}
                      </div>
                    );
                  }
                  return filtered.map((m) => {
                    const isBlocked = m.status === 'Discontinued';
                    const isSelected = modelId === m.id;
                    const secLabels = normalizeSectionNames(m.sectionNames);
                    const partCount = parts.filter(
                      (p) =>
                        p.active &&
                        matchesSectionScope(p.sectionNames, effectiveEntrySection) &&
                        p.compatibleModelIds.includes(m.id)
                    ).length;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        disabled={isBlocked}
                        onClick={() => {
                          handleModelChange(m.id);
                          setSearchPickerMode(null);
                        }}
                        className={`flex min-h-[48px] w-full items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                          isBlocked
                            ? 'border-red-100 bg-red-50/50 text-slate-400 cursor-not-allowed'
                            : isSelected
                              ? 'border-blue-600 bg-blue-50 text-blue-950 cursor-pointer'
                              : 'border-slate-200 bg-white text-slate-900 hover:bg-slate-50 cursor-pointer'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold">{m.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {secLabels.length > 0 ? secLabels.join(', ') : 'All Sections'} ·{' '}
                            {partCount} validated parts
                          </div>
                        </div>
                        <span
                          className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                            isBlocked ? 'text-red-700' : 'text-emerald-700'
                          }`}
                        >
                          {isBlocked ? 'Discontinued' : 'Active'}
                        </span>
                      </button>
                    );
                  });
                })()
              ) : searchPickerMode === 'part' ? (
                (() => {
                  const q = pickerSearchQuery.trim().toLowerCase();
                  const matchesPickerFilter = (itemSections?: string[]) => {
                    if (effectiveEntrySection) {
                      return matchesSectionScope(itemSections, effectiveEntrySection);
                    }
                    if (pickerSectionFilter === 'ALL') return true;
                    if (pickerSectionFilter === '__SHARED__') {
                      return normalizeSectionNames(itemSections).length === 0;
                    }
                    return matchesSectionScope(itemSections, pickerSectionFilter);
                  };
                  const activeValidatedParts = parts.filter(
                    (p) =>
                      p.active &&
                      matchesPickerFilter(p.sectionNames) &&
                      (!modelId || p.compatibleModelIds.includes(modelId)) &&
                      (!q || p.name.toLowerCase().includes(q))
                  );
                  const blockedParts = showAllPartsForTest
                    ? parts.filter(
                        (p) =>
                          (!p.active ||
                            !matchesPickerFilter(p.sectionNames) ||
                            (modelId && !p.compatibleModelIds.includes(modelId))) &&
                          (!q || p.name.toLowerCase().includes(q))
                      )
                    : [];
                  const combined = [...activeValidatedParts, ...blockedParts];

                  if (combined.length === 0) {
                    return (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500">
                        {selectedModel
                          ? `No validated parts matching "${pickerSearchQuery}" for ${selectedModel.name}.`
                          : effectiveEntrySection
                            ? `No active parts found for ${effectiveEntrySection}.`
                            : 'No active parts found in validation catalog.'}
                      </div>
                    );
                  }

                  return combined.map((p) => {
                    const isCompatible = !modelId || p.compatibleModelIds.includes(modelId);
                    const isSectionAllowed = matchesSectionScope(
                      p.sectionNames,
                      effectiveEntrySection
                    );
                    const isBlocked = !p.active || !isCompatible || !isSectionAllowed;
                    const isSelected = partId === p.id;
                    const secLabels = normalizeSectionNames(p.sectionNames);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={isBlocked && !showAllPartsForTest}
                        onClick={() => {
                          handlePartChange(p.id);
                          setSearchPickerMode(null);
                        }}
                        className={`flex min-h-[48px] w-full items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                          isBlocked
                            ? 'border-red-200 bg-red-50/50 text-slate-600 cursor-pointer'
                            : isSelected
                              ? 'border-blue-600 bg-blue-50 text-blue-950 cursor-pointer'
                              : 'border-slate-200 bg-white text-slate-900 hover:bg-slate-50 cursor-pointer'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold">{p.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {p.active ? 'Active part' : 'Inactive part'} ·{' '}
                            {secLabels.length > 0 ? secLabels.join(', ') : 'All Sections'}
                          </div>
                        </div>
                        <span
                          className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                            isBlocked ? 'text-red-700' : 'text-emerald-700'
                          }`}
                        >
                          {!p.active
                            ? 'Inactive'
                            : !isSectionAllowed
                              ? 'Other Section'
                              : !isCompatible
                                ? 'Unmapped'
                                : 'Validated'}
                        </span>
                      </button>
                    );
                  });
                })()
              ) : searchPickerMode === 'line' ? (
                (() => {
                  const q = pickerSearchQuery.trim().toLowerCase();
                  const matchesPickerFilter = (itemSections?: string[]) => {
                    if (effectiveEntrySection) {
                      return matchesSectionScope(itemSections, effectiveEntrySection);
                    }
                    if (pickerSectionFilter === 'ALL') return true;
                    if (pickerSectionFilter === '__SHARED__') {
                      return normalizeSectionNames(itemSections).length === 0;
                    }
                    return matchesSectionScope(itemSections, pickerSectionFilter);
                  };
                  const filtered = lines
                    .filter(
                      (ln) =>
                        (showInactiveLinesForTest || ln.active) &&
                        (showInactiveLinesForTest || matchesPickerFilter(ln.sectionNames)) &&
                        (!q || ln.name.toLowerCase().includes(q))
                    )
                    .sort((a, b) => (a.active === b.active ? 0 : a.active ? -1 : 1));

                  if (filtered.length === 0) {
                    return (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500">
                        {effectiveEntrySection
                          ? `No active lines found for ${effectiveEntrySection}.`
                          : 'No matching line found in Settings.'}
                      </div>
                    );
                  }

                  return filtered.map((ln) => {
                    const isSectionAllowed = matchesSectionScope(
                      ln.sectionNames,
                      effectiveEntrySection
                    );
                    const isBlocked = !ln.active || !isSectionAllowed;
                    const isSelected = line.trim().toLowerCase() === ln.name.toLowerCase();
                    const secLabels = normalizeSectionNames(ln.sectionNames);
                    const entryCount = notes.filter(
                      (n) => (n.line ?? '').toLowerCase() === ln.name.toLowerCase()
                    ).length;
                    return (
                      <button
                        key={ln.id}
                        type="button"
                        disabled={isBlocked && !showInactiveLinesForTest}
                        onClick={() => {
                          setLine(ln.name);
                          setSearchPickerMode(null);
                        }}
                        className={`flex min-h-[48px] w-full items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                          isBlocked
                            ? 'border-red-200 bg-red-50/50 text-slate-600 cursor-pointer'
                            : isSelected
                              ? 'border-blue-600 bg-blue-50 text-blue-950 cursor-pointer'
                              : 'border-slate-200 bg-white text-slate-900 hover:bg-slate-50 cursor-pointer'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold">{ln.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {secLabels.length > 0 ? secLabels.join(', ') : 'All Sections'} ·{' '}
                            {entryCount} logged {entryCount === 1 ? 'entry' : 'entries'}
                          </div>
                        </div>
                        <span
                          className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                            isBlocked ? 'text-red-700' : 'text-emerald-700'
                          }`}
                        >
                          {!ln.active
                            ? 'Inactive'
                            : !isSectionAllowed
                              ? 'Other Section'
                              : 'Active'}
                        </span>
                      </button>
                    );
                  });
                })()
              ) : (
                (() => {
                  const q = pickerSearchQuery.trim().toLowerCase();
                  const matchesPickerFilter = (itemSections?: string[]) => {
                    if (effectiveEntrySection) {
                      return matchesSectionScope(itemSections, effectiveEntrySection);
                    }
                    if (pickerSectionFilter === 'ALL') return true;
                    if (pickerSectionFilter === '__SHARED__') {
                      return normalizeSectionNames(itemSections).length === 0;
                    }
                    return matchesSectionScope(itemSections, pickerSectionFilter);
                  };
                  const filtered = sections
                    .filter(
                      (sec) =>
                        (showInactiveSectionsForTest || sec.active) &&
                        (showInactiveSectionsForTest || matchesPickerFilter(sec.sectionNames)) &&
                        (!q || sec.name.toLowerCase().includes(q))
                    )
                    .sort((a, b) => (a.active === b.active ? 0 : a.active ? -1 : 1));

                  if (filtered.length === 0) {
                    return (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500">
                        {effectiveEntrySection
                          ? `No active responsible sections found for ${effectiveEntrySection}.`
                          : 'No matching responsible section found in validation registry.'}
                      </div>
                    );
                  }

                  return filtered.map((sec) => {
                    const isSectionAllowed = matchesSectionScope(
                      sec.sectionNames,
                      effectiveEntrySection
                    );
                    const isBlocked = !sec.active || !isSectionAllowed;
                    const isSelected =
                      responsibleSection.trim().toLowerCase() === sec.name.toLowerCase();
                    const secLabels = normalizeSectionNames(sec.sectionNames);
                    const entryCount = notes.filter(
                      (n) => n.responsibleSection.toLowerCase() === sec.name.toLowerCase()
                    ).length;
                    return (
                      <button
                        key={sec.id}
                        type="button"
                        disabled={isBlocked && !showInactiveSectionsForTest}
                        onClick={() => {
                          setResponsibleSection(sec.name);
                          setSearchPickerMode(null);
                        }}
                        className={`flex min-h-[48px] w-full items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                          isBlocked
                            ? 'border-red-200 bg-red-50/50 text-slate-600 cursor-pointer'
                            : isSelected
                              ? 'border-blue-600 bg-blue-50 text-blue-950 cursor-pointer'
                              : 'border-slate-200 bg-white text-slate-900 hover:bg-slate-50 cursor-pointer'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold">{sec.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {secLabels.length > 0 ? secLabels.join(', ') : 'All Sections'} ·{' '}
                            {entryCount} logged {entryCount === 1 ? 'entry' : 'entries'}
                          </div>
                        </div>
                        <span
                          className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                            isBlocked ? 'text-red-700' : 'text-emerald-700'
                          }`}
                        >
                          {!sec.active
                            ? 'Inactive'
                            : !isSectionAllowed
                              ? 'Other Section'
                              : 'Active'}
                        </span>
                      </button>
                    );
                  });
                })()
              )}
            </div>
          </div>
        </div>
      )}

      {/* CONFIRMATION + 4-DIGIT PIN SECURITY MODAL */}
      {pendingAction && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmProtectedAction}
            className="w-full max-w-sm rounded-t-2xl border border-slate-200 bg-white p-5 sm:rounded-xl sm:p-6"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {pendingAction.type === 'edit'
                    ? 'Confirm Edit Entry'
                    : pendingAction.type === 'deleteOld'
                      ? 'Confirm Delete Old Entries'
                      : 'Confirm Delete Entry'}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {pendingAction.note
                    ? `${pendingAction.note.defectCode ? `#${pendingAction.note.defectCode} · ` : ''}${pendingAction.note.inspectionDate} · ${pendingAction.note.responsibleSection} · ${
                        modelMap.get(pendingAction.note.modelId)?.name ?? ''
                      }`
                    : 'Remove entries older than a cutoff date.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {security.pinEnabled ? (
                <div>
                  <label
                    htmlFor="action-pin-input"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Enter 4-Digit Security PIN
                  </label>
                  <input
                    id="action-pin-input"
                    type="password"
                    autoFocus
                    inputMode="numeric"
                    maxLength={4}
                    pattern="\d{4}"
                    value={pinInput}
                    onChange={(e) => {
                      setPinError(null);
                      setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4));
                    }}
                    placeholder="••••"
                    className="mt-1.5 min-h-[48px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-center font-mono text-lg tracking-[0.5em] text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                  {pinError && (
                    <p className="mt-1.5 text-xs font-medium text-red-700">{pinError}</p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-slate-600">
                  Are you sure you want to continue with this{' '}
                  {pendingAction.type === 'edit' ? 'edit' : 'delete'} action?
                </p>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className={`min-h-[44px] rounded-lg px-4 py-2 text-xs font-semibold text-white cursor-pointer ${
                  pendingAction.type === 'edit'
                    ? 'bg-blue-700 hover:bg-blue-800'
                    : 'bg-red-700 hover:bg-red-800'
                }`}
              >
                {pendingAction.type === 'edit' ? 'Confirm Edit' : 'Confirm Delete'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
