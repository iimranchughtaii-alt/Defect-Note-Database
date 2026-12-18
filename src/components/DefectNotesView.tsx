import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Copy,
  FileSpreadsheet,
  Filter,
  Layers,
  LayoutGrid,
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
  DefectDescriptionSpec,
  DefectNote,
  DispositionType,
  LocationSpec,
  PartSpec,
  ProductModel,
  ProductionLineSpec,
  ResponsibleSectionSpec,
  SecuritySettings,
  StageType,
} from '../types/qc';
import { INITIAL_LOCATIONS } from '../data/seedData';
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
  locations?: LocationSpec[];
  defectDescriptions?: DefectDescriptionSpec[];
  notes: DefectNote[];
  nextDefectCode: string;
  activeSection: string;
  isSectionLocked?: boolean;
  floorSectionTab?: 'entry' | 'ledger';
  sectionAccounts?: SectionAccountSpec[];
  security: SecuritySettings;
  currentUserUid?: string;
  currentInspectorName?: string;
  changeRequests?: ChangeRequestSpec[];
  onAddNote: (note: DefectNote) => void;
  onAddNotesBatch?: (notes: DefectNote[]) => void;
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

interface MultiEntryRow {
  modelId: string;
  partId: string;
  affectedQty: string;
  responsibleSection: string;
  dispositionReason: string;
}

const MULTI_ENTRY_ROW_COUNT = 10;

function createEmptyMultiRows(): MultiEntryRow[] {
  return Array.from({ length: MULTI_ENTRY_ROW_COUNT }, () => ({
    modelId: '',
    partId: '',
    affectedQty: '',
    responsibleSection: '',
    dispositionReason: '',
  }));
}

function isMultiRowStarted(row: MultiEntryRow): boolean {
  return Boolean(
    row.modelId ||
      row.partId ||
      row.affectedQty.trim() ||
      row.responsibleSection.trim() ||
      row.dispositionReason.trim()
  );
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
  locations = [],
  defectDescriptions = [],
  notes,
  nextDefectCode,
  activeSection,
  isSectionLocked = false,
  floorSectionTab,
  sectionAccounts = [],
  security,
  currentUserUid,
  currentInspectorName = '',
  changeRequests = [],
  onAddNote,
  onAddNotesBatch,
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
  const [showInactiveLocationsForTest, setShowInactiveLocationsForTest] = useState(false);
  const [showInactiveDefectDescriptionsForTest, setShowInactiveDefectDescriptionsForTest] =
    useState(false);
  const [submittedAttempt, setSubmittedAttempt] = useState(false);
  const [saveBanner, setSaveBanner] = useState<string | null>(null);

  // Entry mode: Single Entry vs Multiple Entry (10 Rows)
  const [entryMode, setEntryMode] = useState<'single' | 'multiple'>('single');
  const [multiLayout, setMultiLayout] = useState<'cards' | 'sheet'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'cards' : 'sheet'
  );
  const [showAllMultiRows, setShowAllMultiRows] = useState(false);
  const [multiRows, setMultiRows] = useState<MultiEntryRow[]>(() => createEmptyMultiRows());
  const [multiSubmittedAttempt, setMultiSubmittedAttempt] = useState(false);

  type MultiColKey = 'model' | 'part' | 'qty' | 'section' | 'reason';
  const multiGridRef = useRef<HTMLDivElement | null>(null);
  const multiSaveBtnRef = useRef<HTMLButtonElement | null>(null);

  const focusMultiCell = (rowIndex: number, col: MultiColKey) => {
    if (rowIndex < 0) return;
    if (rowIndex >= MULTI_ENTRY_ROW_COUNT) {
      multiSaveBtnRef.current?.focus();
      multiSaveBtnRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }
    const target = multiGridRef.current?.querySelector<HTMLElement>(
      `[data-multi-row="${rowIndex}"][data-multi-col="${col}"]`
    );
    if (!target) return;
    target.focus();
    target.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest',
      inline: col === 'model' ? 'start' : 'nearest',
    });
    if (target instanceof HTMLInputElement) {
      target.select?.();
    }
  };

  const advanceMultiToNextRow = (rowIndex: number, col: MultiColKey) => {
    if (rowIndex + 1 >= MULTI_ENTRY_ROW_COUNT) {
      focusMultiCell(MULTI_ENTRY_ROW_COUNT, col);
      return;
    }
    const nextRowHasModel = Boolean(multiRows[rowIndex + 1]?.modelId);
    const nextCol: MultiColKey =
      col === 'reason'
        ? nextRowHasModel
          ? 'reason'
          : 'model'
        : nextRowHasModel
          ? 'qty'
          : dispositionReason.trim()
            ? 'model'
            : 'qty';
    focusMultiCell(rowIndex + 1, nextCol);
  };

  const isEnterKeyEvent = (e: React.KeyboardEvent<HTMLElement>): boolean =>
    e.key === 'Enter' ||
    e.code === 'Enter' ||
    e.code === 'NumpadEnter' ||
    e.keyCode === 13 ||
    e.which === 13;

  const handleMultiCellKeyDown = (
    e: React.KeyboardEvent<HTMLElement>,
    rowIndex: number,
    col: MultiColKey
  ) => {
    if (isEnterKeyEvent(e) && !e.shiftKey && (col === 'qty' || col === 'reason')) {
      e.preventDefault();
      e.stopPropagation();
      advanceMultiToNextRow(rowIndex, col);
      return;
    }

    if (col !== 'qty' && e.key === 'ArrowDown') {
      e.preventDefault();
      if (rowIndex + 1 < MULTI_ENTRY_ROW_COUNT) {
        focusMultiCell(rowIndex + 1, col);
      }
      return;
    }

    if (col !== 'qty' && e.key === 'ArrowUp') {
      e.preventDefault();
      if (rowIndex - 1 >= 0) {
        focusMultiCell(rowIndex - 1, col);
      }
    }
  };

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

  // Validation-aware Search Window for Line, Location, Model, Part, Section & Defect Description
  const [searchPickerMode, setSearchPickerMode] = useState<
    'model' | 'part' | 'line' | 'section' | 'location' | 'defectDescription' | null
  >(null);
  const [activeMultiRowIndex, setActiveMultiRowIndex] = useState<number | null>(null);
  const [pickerSearchQuery, setPickerSearchQuery] = useState('');
  const [pickerSectionFilter, setPickerSectionFilter] = useState<string>('ALL');

  const effectiveEntrySection = isSectionLocked ? activeSection.trim() : '';

  const effectiveCatalogLocations = useMemo(
    () => (locations.length > 0 ? locations : INITIAL_LOCATIONS),
    [locations]
  );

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
    for (const loc of effectiveCatalogLocations) {
      for (const sec of normalizeSectionNames(loc.sectionNames)) {
        set.add(sec);
      }
    }
    for (const desc of defectDescriptions) {
      for (const sec of normalizeSectionNames(desc.sectionNames)) {
        set.add(sec);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [
    activeSection,
    sectionAccounts,
    models,
    parts,
    lines,
    sections,
    effectiveCatalogLocations,
    defectDescriptions,
  ]);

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

  const visibleLocations = useMemo(() => {
    if (showInactiveLocationsForTest) return effectiveCatalogLocations;
    return effectiveCatalogLocations.filter(
      (loc) => loc.active && matchesSectionScope(loc.sectionNames, effectiveEntrySection)
    );
  }, [effectiveCatalogLocations, showInactiveLocationsForTest, effectiveEntrySection]);

  const visibleDefectDescriptions = useMemo(() => {
    if (showInactiveDefectDescriptionsForTest) return defectDescriptions;
    return defectDescriptions.filter(
      (d) => d.active && matchesSectionScope(d.sectionNames, effectiveEntrySection)
    );
  }, [defectDescriptions, showInactiveDefectDescriptionsForTest, effectiveEntrySection]);

  const selectedDefectDescription = useMemo(
    () =>
      defectDescriptions.find(
        (d) => d.name.trim().toLowerCase() === dispositionReason.trim().toLowerCase()
      ),
    [defectDescriptions, dispositionReason]
  );

  const getDefaultLocationName = (): string => {
    const activeScoped = effectiveCatalogLocations.filter(
      (loc) => loc.active && matchesSectionScope(loc.sectionNames, effectiveEntrySection)
    );
    const beforeLoc = activeScoped.find((loc) => loc.name.toLowerCase() === 'before');
    return beforeLoc?.name ?? activeScoped[0]?.name ?? '';
  };

  const selectedPart = useMemo(
    () => parts.find((p) => p.id === partId),
    [parts, partId]
  );

  const pickerModelId =
    activeMultiRowIndex !== null ? (multiRows[activeMultiRowIndex]?.modelId ?? '') : modelId;
  const pickerPartId =
    activeMultiRowIndex !== null ? (multiRows[activeMultiRowIndex]?.partId ?? '') : partId;
  const pickerResponsibleSection =
    activeMultiRowIndex !== null
      ? (multiRows[activeMultiRowIndex]?.responsibleSection ?? '')
      : responsibleSection;
  const pickerDefectDescription =
    activeMultiRowIndex !== null
      ? (multiRows[activeMultiRowIndex]?.dispositionReason ?? '')
      : dispositionReason;
  const pickerSelectedModel = useMemo(
    () => models.find((m) => m.id === pickerModelId),
    [models, pickerModelId]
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
    if (stage.trim()) {
      const loc = effectiveCatalogLocations.find(
        (x) => x.name.toLowerCase() === stage.trim().toLowerCase()
      );
      if (loc && !matchesSectionScope(loc.sectionNames, effectiveEntrySection)) {
        setStage(getDefaultLocationName());
      }
    }
    if (dispositionReason.trim() && defectDescriptions.length > 0) {
      const desc = defectDescriptions.find(
        (d) => d.name.toLowerCase() === dispositionReason.trim().toLowerCase()
      );
      if (desc && !matchesSectionScope(desc.sectionNames, effectiveEntrySection)) {
        setDispositionReason('');
      }
    }
  }, [
    effectiveEntrySection,
    modelId,
    partId,
    line,
    responsibleSection,
    stage,
    dispositionReason,
    models,
    parts,
    lines,
    sections,
    effectiveCatalogLocations,
    defectDescriptions,
  ]);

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
    () =>
      validateDefectEntry(
        draft,
        models,
        parts,
        sections,
        lines,
        isLineEnabled,
        locations,
        defectDescriptions
      ),
    [draft, models, parts, sections, lines, isLineEnabled, locations, defectDescriptions]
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

  useEffect(() => {
    if (isLineEnabled && visibleLines.length === 1 && !line.trim()) {
      setLine(visibleLines[0].name);
    }
  }, [isLineEnabled, visibleLines, line]);

  useEffect(() => {
    const activeScoped = effectiveCatalogLocations.filter(
      (loc) => loc.active && matchesSectionScope(loc.sectionNames, effectiveEntrySection)
    );
    if (activeScoped.length === 0) return;
    if (!stage.trim()) {
      const beforeLoc = activeScoped.find((loc) => loc.name.toLowerCase() === 'before');
      setStage(beforeLoc?.name ?? activeScoped[0].name);
      return;
    }
    if (!showInactiveLocationsForTest) {
      const matched = activeScoped.some(
        (loc) => loc.name.toLowerCase() === stage.trim().toLowerCase()
      );
      if (!matched) {
        const beforeLoc = activeScoped.find((loc) => loc.name.toLowerCase() === 'before');
        setStage(beforeLoc?.name ?? activeScoped[0].name);
      }
    }
  }, [effectiveCatalogLocations, effectiveEntrySection, stage, showInactiveLocationsForTest]);

  const handleModelChange = (newModelId: string): 'auto_part' | 'needs_part' | 'cleared' => {
    setModelId(newModelId);
    if (!newModelId) {
      if (!showAllPartsForTest) setPartId('');
      return 'cleared';
    }
    const matchingParts = parts.filter(
      (p) =>
        p.active &&
        matchesSectionScope(p.sectionNames, effectiveEntrySection) &&
        p.compatibleModelIds.includes(newModelId)
    );
    if (matchingParts.length === 1) {
      setPartId(matchingParts[0].id);
      return 'auto_part';
    }
    if (!showAllPartsForTest && partId && !matchingParts.some((p) => p.id === partId)) {
      setPartId('');
      return matchingParts.length > 1 ? 'needs_part' : 'auto_part';
    }
    return partId ? 'auto_part' : matchingParts.length > 1 ? 'needs_part' : 'auto_part';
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
    setStage(getDefaultLocationName() || 'Before');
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

  const hasMultiDraftInput = useMemo(
    () => Boolean(line || dispositionReason.trim() || multiRows.some(isMultiRowStarted)),
    [line, dispositionReason, multiRows]
  );

  const handleResetMultiForm = () => {
    setInspectionDate(new Date().toISOString().slice(0, 10));
    setLine('');
    setStage(getDefaultLocationName() || 'Before');
    setDisposition('Rejected');
    setDispositionReason('');
    setMultiRows(createEmptyMultiRows());
    setMultiSubmittedAttempt(false);
  };

  const handleMultiRowModelChange = (
    rowIndex: number,
    newModelId: string
  ): 'auto_part' | 'needs_part' | 'cleared' => {
    if (!newModelId) {
      setMultiRows((prev) =>
        prev.map((row, idx) =>
          idx !== rowIndex
            ? row
            : {
                ...row,
                modelId: '',
                partId: showAllPartsForTest ? row.partId : '',
              }
        )
      );
      return 'cleared';
    }
    const matchingParts = parts.filter(
      (p) =>
        p.active &&
        matchesSectionScope(p.sectionNames, effectiveEntrySection) &&
        p.compatibleModelIds.includes(newModelId)
    );
    const existingRowPartId = multiRows[rowIndex]?.partId ?? '';
    const keepPart =
      showAllPartsForTest ||
      (Boolean(existingRowPartId) && matchingParts.some((p) => p.id === existingRowPartId));
    const nextPartId =
      matchingParts.length === 1
        ? matchingParts[0].id
        : keepPart
          ? existingRowPartId
          : '';

    setMultiRows((prev) =>
      prev.map((row, idx) =>
        idx !== rowIndex
          ? row
          : {
              ...row,
              modelId: newModelId,
              partId: nextPartId,
            }
      )
    );
    return nextPartId ? 'auto_part' : matchingParts.length > 1 ? 'needs_part' : 'auto_part';
  };

  const handleCopyPrevMultiRow = (rowIndex: number) => {
    if (rowIndex <= 0) return;
    const prevRow = multiRows[rowIndex - 1];
    if (!prevRow || !isMultiRowStarted(prevRow)) return;
    setMultiRows((prev) =>
      prev.map((row, idx) =>
        idx === rowIndex
          ? {
              ...row,
              modelId: prevRow.modelId,
              partId: prevRow.partId,
              responsibleSection: prevRow.responsibleSection,
              dispositionReason: prevRow.dispositionReason,
            }
          : row
      )
    );
    window.setTimeout(() => focusMultiCell(rowIndex, 'qty'), 40);
  };

  const handleMultiRowFieldChange = (
    rowIndex: number,
    field: keyof MultiEntryRow,
    value: string
  ) => {
    setMultiRows((prev) =>
      prev.map((row, idx) => (idx === rowIndex ? { ...row, [field]: value } : row))
    );
  };

  const handleClearMultiRow = (rowIndex: number) => {
    setMultiRows((prev) =>
      prev.map((row, idx) =>
        idx === rowIndex
          ? {
              modelId: '',
              partId: '',
              affectedQty: '',
              responsibleSection: '',
              dispositionReason: '',
            }
          : row
      )
    );
  };

  const multiRowValidations = useMemo(() => {
    return multiRows.map((row, index) => {
      const active = isMultiRowStarted(row);
      const effectiveReason = row.dispositionReason.trim() || dispositionReason.trim();
      const rowDraft: DefectEntryDraft = {
        defectCode: autoDefectCode,
        inspectionDate,
        ...(effectiveEntrySection ? { entrySection: effectiveEntrySection } : {}),
        ...(isLineEnabled ? { line } : {}),
        modelId: row.modelId,
        partId: row.partId,
        stage,
        disposition,
        affectedQty: row.affectedQty,
        dispositionReason: effectiveReason,
        responsibleSection: row.responsibleSection,
      };
      const result = active
        ? validateDefectEntry(
            rowDraft,
            models,
            parts,
            sections,
            lines,
            isLineEnabled,
            locations,
            defectDescriptions
          )
        : { isValid: true, issues: [] };
      return {
        index,
        active,
        effectiveReason,
        result,
      };
    });
  }, [
    multiRows,
    dispositionReason,
    autoDefectCode,
    inspectionDate,
    effectiveEntrySection,
    isLineEnabled,
    line,
    stage,
    disposition,
    models,
    parts,
    sections,
    lines,
    locations,
    defectDescriptions,
  ]);

  const activeMultiRowCount = useMemo(
    () => multiRowValidations.filter((r) => r.active).length,
    [multiRowValidations]
  );

  const validMultiRowCount = useMemo(
    () => multiRowValidations.filter((r) => r.active && r.result.isValid).length,
    [multiRowValidations]
  );

  const multiHeaderIssues = useMemo(() => {
    const headerDraft: DefectEntryDraft = {
      defectCode: autoDefectCode,
      inspectionDate,
      ...(effectiveEntrySection ? { entrySection: effectiveEntrySection } : {}),
      ...(isLineEnabled ? { line } : {}),
      modelId: models[0]?.id ?? 'placeholder',
      partId: parts[0]?.id ?? 'placeholder',
      stage,
      disposition,
      affectedQty: 1,
      dispositionReason: defectDescriptions[0]?.name ?? 'Batch Check',
      responsibleSection: sections[0]?.name ?? 'placeholder',
    };
    const res = validateDefectEntry(
      headerDraft,
      models,
      parts,
      sections,
      lines,
      isLineEnabled,
      locations,
      defectDescriptions
    );
    return res.issues.filter(
      (issue) =>
        issue.field === 'inspectionDate' ||
        issue.field === 'line' ||
        issue.field === 'defectCode' ||
        issue.field === 'stage'
    );
  }, [
    autoDefectCode,
    inspectionDate,
    effectiveEntrySection,
    isLineEnabled,
    line,
    stage,
    disposition,
    models,
    parts,
    sections,
    lines,
    locations,
    defectDescriptions,
  ]);

  const multiHasValidationErrors = useMemo(
    () =>
      activeMultiRowCount === 0 ||
      multiHeaderIssues.length > 0 ||
      multiRowValidations.some((r) => r.active && !r.result.isValid),
    [activeMultiRowCount, multiHeaderIssues, multiRowValidations]
  );

  const entryProgress = useMemo(() => {
    const checks = [
      Boolean(inspectionDate.trim()),
      ...(isLineEnabled ? [Boolean(line.trim()) && !fieldIssueMap.has('line')] : []),
      Boolean(modelId) && !fieldIssueMap.has('modelId'),
      Boolean(partId) && !fieldIssueMap.has('partId'),
      Number.isInteger(Number(affectedQty)) && Number(affectedQty) >= 1,
      dispositionReason.trim().length >= 2 && !fieldIssueMap.has('dispositionReason'),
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

  const recentPartPicks = useMemo(() => {
    const seen = new Set<string>();
    const list: PartSpec[] = [];
    for (const n of notes) {
      if (seen.has(n.partId)) continue;
      const p = parts.find(
        (x) =>
          x.id === n.partId &&
          x.active &&
          matchesSectionScope(x.sectionNames, effectiveEntrySection) &&
          (!modelId || x.compatibleModelIds.includes(modelId))
      );
      if (p) {
        seen.add(p.id);
        list.push(p);
      }
      if (list.length >= 3) break;
    }
    return list;
  }, [notes, parts, effectiveEntrySection, modelId]);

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
      if (reason.length < 2 || seen.has(key)) continue;
      const matched = defectDescriptions.find(
        (d) =>
          d.active &&
          d.name.trim().toLowerCase() === key &&
          matchesSectionScope(d.sectionNames, effectiveEntrySection)
      );
      if (!matched) continue;
      seen.add(key);
      list.push(matched.name);
      if (list.length >= 3) break;
    }
    return list;
  }, [notes, defectDescriptions, effectiveEntrySection]);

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
    const sampleDesc =
      defectDescriptions.find(
        (d) => d.active && matchesSectionScope(d.sectionNames, effectiveEntrySection)
      )?.name ?? '';

    setInspectionDate(new Date().toISOString().slice(0, 10));
    if (ln) setLine(ln.name);
    setModelId(m.id);
    if (p) setPartId(p.id);
    setStage(getDefaultLocationName() || 'Before');
    setDisposition('Rejected');
    setAffectedQty('3');
    setDispositionReason(sampleDesc);
    if (sec) setResponsibleSection(sec.name);
    setSubmittedAttempt(false);
  };

  const handleFillMultiSample = () => {
    const activeModels = visibleModels.filter((x) => x.status === 'Active');
    const poolModels = activeModels.length > 0 ? activeModels : visibleModels;
    const sec = visibleSections.find((s) => s.active) ?? visibleSections[0];
    const ln = visibleLines.find((l) => l.active) ?? visibleLines[0];

    if (poolModels.length === 0) {
      onNotify?.(
        'Add Model & Part First',
        effectiveEntrySection
          ? `Open Validation to add Models and Parts for ${effectiveEntrySection}.`
          : 'Open the Validation tab to add Models and Parts.',
        'error'
      );
      return;
    }

    const nextRows = createEmptyMultiRows();
    const fillCount = Math.min(3, MULTI_ENTRY_ROW_COUNT);
    for (let i = 0; i < fillCount; i += 1) {
      const m = poolModels[i % poolModels.length];
      const compatible = parts.filter(
        (p) =>
          p.active &&
          matchesSectionScope(p.sectionNames, effectiveEntrySection) &&
          p.compatibleModelIds.includes(m.id)
      );
      const p =
        compatible[i % Math.max(1, compatible.length)] ??
        compatible[0] ??
        parts.find((x) => x.active && matchesSectionScope(x.sectionNames, effectiveEntrySection));
      nextRows[i] = {
        modelId: m.id,
        partId: p?.id ?? '',
        affectedQty: String(i + 1),
        responsibleSection: visibleSections[i % Math.max(1, visibleSections.length)]?.name ?? sec?.name ?? '',
        dispositionReason: '',
      };
    }

    const sampleDesc =
      defectDescriptions.find(
        (d) => d.active && matchesSectionScope(d.sectionNames, effectiveEntrySection)
      )?.name ?? '';

    setInspectionDate(new Date().toISOString().slice(0, 10));
    if (ln) setLine(ln.name);
    setStage(getDefaultLocationName() || 'Before');
    setDisposition('Rejected');
    setDispositionReason(sampleDesc);
    setMultiRows(nextRows);
    setMultiSubmittedAttempt(false);
  };

  const handleMultiSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSectionLocked) {
      onNotify?.(
        'Entry Restricted',
        'Super Admin and Main Office Cloud cannot enter defect notes. Entry is only for Floor Users.',
        'error'
      );
      return;
    }
    setMultiSubmittedAttempt(true);

    if (activeMultiRowCount === 0) {
      onNotify?.(
        'No Rows Filled',
        'Fill at least 1 row with Model, Part, Qty, and Responsible Section before saving.',
        'error'
      );
      return;
    }

    if (multiHeaderIssues.length > 0) {
      onNotify?.(
        'Check Header Fields',
        multiHeaderIssues[0]?.message ?? 'Please check Date and Line before saving.',
        'error'
      );
      return;
    }

    const invalidRow = multiRowValidations.find((r) => r.active && !r.result.isValid);
    if (invalidRow) {
      onNotify?.(
        `Check Row ${invalidRow.index + 1}`,
        invalidRow.result.issues[0]?.message ?? `Row ${invalidRow.index + 1} has incomplete fields.`,
        'error'
      );
      return;
    }

    const baseStamp = Date.now().toString().slice(-6);
    const createdIso = new Date().toISOString();
    const normalizedCode = autoDefectCode;
    const notesToSave: DefectNote[] = multiRowValidations
      .filter((r) => r.active && r.result.isValid)
      .map((entry, idx) => {
        const row = multiRows[entry.index];
        return {
          id: `qcn-${baseStamp}-r${entry.index + 1}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
          createdAt: createdIso,
          ...(normalizedCode ? { defectCode: normalizedCode } : {}),
          inspectionDate,
          sectionName: activeSection.trim(),
          ...(isLineEnabled && line.trim() ? { line: line.trim() } : {}),
          modelId: row.modelId,
          partId: row.partId,
          stage,
          disposition,
          affectedQty: Number(row.affectedQty),
          dispositionReason: entry.effectiveReason,
          responsibleSection: row.responsibleSection.trim(),
        };
      });

    if (notesToSave.length === 0) return;

    if (onAddNotesBatch) {
      onAddNotesBatch(notesToSave);
    } else {
      for (const note of notesToSave) {
        onAddNote(note);
      }
    }

    const totalQtySaved = notesToSave.reduce((sum, n) => sum + n.affectedQty, 0);
    // Keep current Line sticky for consecutive shift entries unless no longer active
    setDispositionReason('');
    setMultiRows(createEmptyMultiRows());
    setMultiSubmittedAttempt(false);

    const codePrefix = normalizedCode ? `#${normalizedCode} · ` : '';
    const lineSegment = notesToSave[0]?.line ? `${notesToSave[0].line} · ` : '';
    const summaryText = `${codePrefix}${lineSegment}${notesToSave.length} rows saved (${totalQtySaved} total qty) · ${stage} · ${disposition}`;
    setSaveBanner(`Saved ${summaryText}`);
    onNotify?.(`${notesToSave.length} Entries Saved!`, summaryText, 'success');
    window.setTimeout(() => setSaveBanner(null), 5000);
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
    // Keep current Line sticky for fast consecutive entries on the same floor line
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

  const allLocationsInUse = useMemo(() => {
    const set = new Set<string>(
      effectiveCatalogLocations
        .filter((loc) => matchesSectionScope(loc.sectionNames, effectiveEntrySection))
        .map((loc) => loc.name)
    );
    for (const n of notes) {
      if (n.stage) set.add(n.stage);
    }
    return Array.from(set);
  }, [effectiveCatalogLocations, notes, effectiveEntrySection]);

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

  const editCompatibleLocations = useMemo(
    () =>
      effectiveCatalogLocations.filter(
        (loc) =>
          (loc.active && matchesSectionScope(loc.sectionNames, editSectionName.trim())) ||
          loc.name.trim().toLowerCase() === editStage.trim().toLowerCase()
      ),
    [effectiveCatalogLocations, editSectionName, editStage]
  );

  const editCompatibleDefectDescriptions = useMemo(
    () =>
      defectDescriptions.filter(
        (d) =>
          (d.active && matchesSectionScope(d.sectionNames, editSectionName.trim())) ||
          d.name.trim().toLowerCase() === editReason.trim().toLowerCase()
      ),
    [defectDescriptions, editSectionName, editReason]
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
      editLineEnabled,
      locations,
      defectDescriptions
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
      {/* Mobile switcher (only when Entry & Ledger share one tab) */}
      {isSectionLocked && !floorSectionTab && (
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
          isSectionLocked && !floorSectionTab
            ? entryMode === 'multiple'
              ? 'grid grid-cols-1 gap-6'
              : 'grid grid-cols-1 gap-6 xl:grid-cols-[460px_1fr] xl:items-start'
            : 'space-y-4'
        }
      >
        {/* LEFT: STREAMLINED ENTRY STUDIO (FLOOR USERS ONLY) */}
        {isSectionLocked && floorSectionTab !== 'ledger' && (
          <section
            className={`${
              floorSectionTab === 'entry'
                ? entryMode === 'single'
                  ? 'mx-auto w-full max-w-2xl'
                  : 'w-full'
                : mobileMode === 'entry'
                  ? 'block'
                  : 'hidden xl:block'
            } overflow-hidden rounded-2xl border border-slate-200 bg-white`}
          >
          {/* Studio Header */}
          <div className="px-5 pt-5 pb-4 sm:px-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display text-lg font-bold tracking-tight text-slate-900">
                  {entryMode === 'multiple'
                    ? 'Multiple Defect Entry (10 Rows)'
                    : 'New Defect Entry'}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {activeSection
                    ? `Department: ${activeSection}`
                    : 'Fast shop-floor defect recording'}
                  {currentInspectorName ? ` · Inspector: ${currentInspectorName}` : ''}
                  <span aria-hidden="true"> · </span>
                  <span className="tabular-nums font-medium text-slate-700">
                    {entryMode === 'multiple'
                      ? `${activeMultiRowCount}/10 rows filled · ${validMultiRowCount} valid`
                      : validation.isValid
                        ? 'Ready to save'
                        : `${entryProgress.completed}/${entryProgress.total} completed`}
                  </span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {((entryMode === 'single' && hasDraftInput) ||
                  (entryMode === 'multiple' && hasMultiDraftInput)) && (
                  <button
                    type="button"
                    onClick={entryMode === 'multiple' ? handleResetMultiForm : handleResetForm}
                    className="inline-flex min-h-[38px] items-center rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap cursor-pointer"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={entryMode === 'multiple' ? handleFillMultiSample : handleFillSample}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5 text-blue-700" />
                  <span>Sample</span>
                </button>
              </div>
            </div>

            {/* Single vs Multiple Entry Mode Switcher */}
            <div className="mt-4 grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setEntryMode('single')}
                className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  entryMode === 'single'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span>Single Entry</span>
              </button>
              <button
                type="button"
                onClick={() => setEntryMode('multiple')}
                className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  entryMode === 'multiple'
                    ? 'bg-[#0b1f3b] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Layers className="h-3.5 w-3.5 shrink-0" />
                <span>Multiple Entry (10 Rows)</span>
              </button>
            </div>
          </div>

          {/* Smooth Readiness Bar */}
          <div className="h-1 w-full bg-slate-100">
            <div
              className={`h-full transition-all duration-200 ${
                entryMode === 'multiple'
                  ? !multiHasValidationErrors && validMultiRowCount > 0
                    ? 'bg-emerald-600'
                    : 'bg-[#0b1f3b]'
                  : validation.isValid
                    ? 'bg-emerald-600'
                    : 'bg-[#0b1f3b]'
              }`}
              style={{
                width:
                  entryMode === 'multiple'
                    ? `${Math.round((validMultiRowCount / MULTI_ENTRY_ROW_COUNT) * 100)}%`
                    : `${entryProgress.percent}%`,
              }}
            />
          </div>

          {entryMode === 'multiple' ? (
          <form onSubmit={handleMultiSubmit} className="divide-y divide-slate-200">
            {/* EXCEL-STYLE TOP SHEET METADATA STRIP (SERIAL, DATE, STATUS, LOCATION, LINE) */}
            <div className="bg-slate-50 px-4 py-4 sm:px-6">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">
                  Sheet Header — Enter Once for All 10 Rows
                </span>
                <span className="text-xs font-medium text-slate-600">
                  Section: <strong className="text-slate-900">{effectiveEntrySection || 'Current Section'}</strong>
                </span>
              </div>

              <div
                className={`grid grid-cols-2 gap-[1px] overflow-hidden rounded-lg border border-slate-300 bg-slate-300 ${
                  isLineEnabled
                    ? 'lg:grid-cols-[110px_165px_1fr_1fr_1fr]'
                    : 'lg:grid-cols-[125px_185px_1fr_1fr]'
                }`}
              >
                {/* Serial */}
                <div className="flex flex-col bg-white">
                  <div className="border-b border-slate-200 bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700">
                    Serial
                  </div>
                  <div className="flex flex-1 items-center bg-slate-50/70 px-2.5 py-2 font-mono text-sm font-bold text-[#0b1f3b] tabular-nums">
                    #{autoDefectCode}
                  </div>
                </div>

                {/* Date */}
                <div className="flex flex-col bg-white">
                  <div className="flex items-center justify-between border-b border-slate-200 bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700">
                    <label htmlFor="multi-qc-date">Date</label>
                    {inspectionDate !== todayIso && (
                      <button
                        type="button"
                        onClick={() => setInspectionDate(todayIso)}
                        className="text-[10px] font-semibold text-blue-700 hover:underline cursor-pointer"
                      >
                        Today
                      </button>
                    )}
                  </div>
                  <div className="flex flex-1 items-center p-1">
                    <input
                      id="multi-qc-date"
                      type="date"
                      value={inspectionDate}
                      onChange={(e) => setInspectionDate(e.target.value)}
                      onKeyDown={(e) => {
                        if (isEnterKeyEvent(e)) {
                          e.preventDefault();
                          focusMultiCell(0, 'model');
                        }
                      }}
                      aria-label="Inspection Date"
                      className="min-h-[36px] w-full rounded px-1.5 font-mono text-xs font-medium text-slate-900 focus:bg-blue-50/40 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Status (Rejected / Rework) */}
                <div className="flex flex-col bg-white">
                  <div className="border-b border-slate-200 bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700">
                    Status
                  </div>
                  <div className="grid flex-1 grid-cols-2 gap-1 p-1">
                    <button
                      type="button"
                      onClick={() => setDisposition('Rejected')}
                      className={`min-h-[36px] rounded px-1.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                        disposition === 'Rejected'
                          ? 'bg-red-700 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      Rejected
                    </button>
                    <button
                      type="button"
                      onClick={() => setDisposition('Rework')}
                      className={`min-h-[36px] rounded px-1.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                        disposition === 'Rework'
                          ? 'bg-amber-600 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      Rework
                    </button>
                  </div>
                </div>

                {/* Location */}
                <div className="flex flex-col bg-white">
                  <div className="border-b border-slate-200 bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700">
                    Location
                  </div>
                  {visibleLocations.length > 0 && visibleLocations.length <= 4 ? (
                    <div
                      className={`grid flex-1 gap-1 p-1 ${
                        visibleLocations.length === 1
                          ? 'grid-cols-1'
                          : visibleLocations.length === 3
                            ? 'grid-cols-3'
                            : 'grid-cols-2'
                      }`}
                    >
                      {visibleLocations.map((loc) => {
                        const isSelected = stage.trim().toLowerCase() === loc.name.toLowerCase();
                        return (
                          <button
                            key={loc.id}
                            type="button"
                            onClick={() => setStage(loc.name)}
                            className={`min-h-[36px] truncate rounded px-1.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-[#0b1f3b] text-white'
                                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                            }`}
                          >
                            {loc.name}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="flex flex-1 items-center p-1">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveMultiRowIndex(null);
                          setPickerSearchQuery('');
                          setPickerSectionFilter('ALL');
                          setSearchPickerMode('location');
                        }}
                        className={`flex min-h-[36px] w-full items-center justify-between gap-1.5 rounded px-2.5 py-1 text-left text-xs transition-colors cursor-pointer ${
                          stage
                            ? 'bg-blue-50/70 font-semibold text-slate-900 hover:bg-blue-100/70'
                            : 'bg-slate-100 text-slate-400 hover:bg-slate-200'
                        }`}
                      >
                        <span className="truncate">{stage || 'Select Location...'}</span>
                        <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Line */}
                {isLineEnabled && (
                  <div className="col-span-2 flex flex-col bg-white lg:col-span-1">
                    <div className="border-b border-slate-200 bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700">
                      Line
                    </div>
                    {visibleLines.length > 0 && visibleLines.length <= 4 ? (
                      <div
                        className={`grid flex-1 gap-1 p-1 ${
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
                              className={`min-h-[36px] truncate rounded px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-[#0b1f3b] text-white'
                                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                              }`}
                            >
                              {ln.name}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="flex flex-1 items-center p-1">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveMultiRowIndex(null);
                            setPickerSearchQuery('');
                            setPickerSectionFilter('ALL');
                            setSearchPickerMode('line');
                          }}
                          className={`flex min-h-[36px] w-full items-center justify-between gap-1.5 rounded px-2.5 py-1 text-left text-xs transition-colors cursor-pointer ${
                            line
                              ? 'bg-blue-50/70 font-semibold text-slate-900 hover:bg-blue-100/70'
                              : 'bg-slate-50 text-slate-400 hover:bg-slate-100'
                          }`}
                        >
                          <span className="truncate">{line || 'Select Line...'}</span>
                          <Search className="h-3.5 w-3.5 shrink-0 text-blue-700" />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {multiSubmittedAttempt && multiHeaderIssues.length > 0 && (
                <p className="mt-2 text-xs font-medium text-red-700">
                  {multiHeaderIssues.map((i) => i.message).join(' · ')}
                </p>
              )}

              {/* Optional Common Defect Quick-Fill Bar */}
              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="flex flex-1 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveMultiRowIndex(null);
                      setPickerSearchQuery('');
                      setPickerSectionFilter('ALL');
                      setSearchPickerMode('defectDescription');
                    }}
                    className={`flex min-h-[42px] flex-1 items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                      dispositionReason.trim()
                        ? 'border-blue-300 bg-white font-semibold text-slate-900'
                        : 'border-slate-300 bg-white text-slate-500 hover:border-blue-400'
                    }`}
                  >
                    <span className="truncate">
                      {dispositionReason.trim() ||
                        (visibleDefectDescriptions.length === 0
                          ? effectiveEntrySection
                            ? `No defect descriptions assigned to ${effectiveEntrySection}`
                            : 'No defect descriptions added yet'
                          : 'Optional: Choose Common Defect Description (for blank rows)...')}
                    </span>
                    <Search className="h-3.5 w-3.5 shrink-0 text-blue-700" />
                  </button>
                  {dispositionReason.trim() && (
                    <button
                      type="button"
                      onClick={() => setDispositionReason('')}
                      className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
                {recentDefectReasons.length > 0 && !dispositionReason.trim() && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-500">Quick:</span>
                    {recentDefectReasons.map((reason) => (
                      <button
                        key={reason}
                        type="button"
                        onClick={() => setDispositionReason(reason)}
                        className="max-w-[180px] truncate rounded border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:border-blue-400 hover:bg-blue-50 cursor-pointer"
                      >
                        {reason}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* FAST MOBILE CARDS OR EXCEL SPREADSHEET TABLE */}
            <div className="px-4 py-4 sm:px-6">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5">
                  <button
                    type="button"
                    onClick={() => setMultiLayout('cards')}
                    className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                      multiLayout === 'cards'
                        ? 'bg-white text-[#0b1f3b] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                    <span>Fast Cards</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMultiLayout('sheet')}
                    className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                      multiLayout === 'sheet'
                        ? 'bg-white text-[#0b1f3b] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    <span>Excel Sheet</span>
                  </button>
                </div>

                <div className="text-xs font-mono font-semibold text-slate-700 tabular-nums">
                  {activeMultiRowCount} / 10 Rows ·{' '}
                  {multiRows.reduce(
                    (sum, r) =>
                      sum +
                      (Number.isInteger(Number(r.affectedQty)) && Number(r.affectedQty) > 0
                        ? Number(r.affectedQty)
                        : 0),
                    0
                  )}{' '}
                  Qty
                </div>
              </div>

              <div ref={multiGridRef}>
                {multiLayout === 'cards' ? (
                  <div className="space-y-3">
                    {(() => {
                      let lastActiveIdx = -1;
                      for (let i = MULTI_ENTRY_ROW_COUNT - 1; i >= 0; i -= 1) {
                        if (isMultiRowStarted(multiRows[i])) {
                          lastActiveIdx = i;
                          break;
                        }
                      }
                      const visibleCardCount = showAllMultiRows
                        ? MULTI_ENTRY_ROW_COUNT
                        : Math.min(MULTI_ENTRY_ROW_COUNT, Math.max(3, lastActiveIdx + 2));

                      return (
                        <>
                          {multiRows.slice(0, visibleCardCount).map((row, idx) => {
                            const rowModel = models.find((m) => m.id === row.modelId);
                            const rowPart = parts.find((p) => p.id === row.partId);
                            const rowValidation = multiRowValidations[idx];
                            const showRowError =
                              multiSubmittedAttempt &&
                              rowValidation.active &&
                              !rowValidation.result.isValid;
                            const prevStarted =
                              idx > 0 && isMultiRowStarted(multiRows[idx - 1]);

                            return (
                              <div
                                key={idx}
                                className={`overflow-hidden rounded-xl border transition-colors ${
                                  showRowError
                                    ? 'border-red-300 bg-red-50/40'
                                    : rowValidation.active && rowValidation.result.isValid
                                      ? 'border-emerald-300 bg-emerald-50/20'
                                      : 'border-slate-300 bg-white'
                                }`}
                              >
                                {/* Card Row Header */}
                                <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span className="font-mono text-xs font-bold text-[#0b1f3b] tabular-nums">
                                      Row {idx + 1}
                                    </span>
                                    <span
                                      className={`truncate text-[11px] font-medium ${
                                        showRowError
                                          ? 'text-red-700'
                                          : rowValidation.active && rowValidation.result.isValid
                                            ? 'text-emerald-700'
                                            : rowValidation.active
                                              ? 'text-blue-700'
                                              : 'text-slate-400'
                                      }`}
                                    >
                                      {showRowError
                                        ? 'Incomplete'
                                        : rowValidation.active && rowValidation.result.isValid
                                          ? 'Ready'
                                          : rowValidation.active
                                            ? 'In progress'
                                            : 'Blank'}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {prevStarted && !row.modelId && (
                                      <button
                                        type="button"
                                        tabIndex={-1}
                                        onClick={() => handleCopyPrevMultiRow(idx)}
                                        className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 cursor-pointer"
                                      >
                                        <Copy className="h-3 w-3" />
                                        <span>Same as Row {idx}</span>
                                      </button>
                                    )}
                                    {rowValidation.active && (
                                      <button
                                        type="button"
                                        tabIndex={-1}
                                        onClick={() => handleClearMultiRow(idx)}
                                        aria-label={`Clear Row ${idx + 1}`}
                                        className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                                      >
                                        <X className="h-4 w-4" />
                                      </button>
                                    )}
                                  </div>
                                </div>

                                <div className="space-y-2 p-2.5">
                                  {/* Line 1: Model + Part */}
                                  <div className="grid grid-cols-2 gap-2">
                                    <button
                                      type="button"
                                      data-multi-row={idx}
                                      data-multi-col="model"
                                      onKeyDown={(e) => handleMultiCellKeyDown(e, idx, 'model')}
                                      onClick={() => {
                                        setActiveMultiRowIndex(idx);
                                        setPickerSearchQuery('');
                                        setPickerSectionFilter('ALL');
                                        setSearchPickerMode('model');
                                      }}
                                      className={`flex min-h-[46px] items-center justify-between gap-1.5 rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors focus:border-blue-600 focus:outline-none cursor-pointer ${
                                        rowModel
                                          ? 'border-blue-200 bg-blue-50/40 font-semibold text-slate-900'
                                          : 'border-slate-200 bg-slate-50/70 text-slate-400'
                                      }`}
                                    >
                                      <div className="min-w-0">
                                        <div className="text-[10px] font-medium text-slate-500">
                                          Model
                                        </div>
                                        <div className="truncate">
                                          {rowModel ? rowModel.name : 'Select model'}
                                        </div>
                                      </div>
                                      <Search className="h-3.5 w-3.5 shrink-0 text-blue-700" />
                                    </button>

                                    <button
                                      type="button"
                                      data-multi-row={idx}
                                      data-multi-col="part"
                                      onKeyDown={(e) => handleMultiCellKeyDown(e, idx, 'part')}
                                      onClick={() => {
                                        setActiveMultiRowIndex(idx);
                                        setPickerSearchQuery('');
                                        setPickerSectionFilter('ALL');
                                        setSearchPickerMode('part');
                                      }}
                                      className={`flex min-h-[46px] items-center justify-between gap-1.5 rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors focus:border-blue-600 focus:outline-none cursor-pointer ${
                                        rowPart
                                          ? 'border-blue-200 bg-blue-50/40 font-semibold text-slate-900'
                                          : 'border-slate-200 bg-slate-50/70 text-slate-400'
                                      }`}
                                    >
                                      <div className="min-w-0">
                                        <div className="text-[10px] font-medium text-slate-500">
                                          Part
                                        </div>
                                        <div className="truncate">
                                          {rowPart ? rowPart.name : 'Select part'}
                                        </div>
                                      </div>
                                      <Search className="h-3.5 w-3.5 shrink-0 text-blue-700" />
                                    </button>
                                  </div>

                                  {/* Line 2: Qty + Responsible Section */}
                                  <div className="grid grid-cols-[92px_1fr] gap-2">
                                    <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-2 py-1 focus-within:border-blue-600 focus-within:bg-white">
                                      <div className="text-[10px] font-medium text-slate-500">
                                        Qty
                                      </div>
                                      <input
                                        type="number"
                                        inputMode="numeric"
                                        min={1}
                                        step={1}
                                        data-multi-row={idx}
                                        data-multi-col="qty"
                                        enterKeyHint={
                                          idx === MULTI_ENTRY_ROW_COUNT - 1 ? 'done' : 'next'
                                        }
                                        value={row.affectedQty}
                                        onChange={(e) =>
                                          handleMultiRowFieldChange(
                                            idx,
                                            'affectedQty',
                                            e.target.value
                                          )
                                        }
                                        onKeyDown={(e) => handleMultiCellKeyDown(e, idx, 'qty')}
                                        placeholder="0"
                                        aria-label={`Row ${idx + 1} quantity`}
                                        className="w-full bg-transparent font-mono text-sm font-bold tabular-nums text-slate-900 placeholder:font-normal placeholder:text-slate-300 focus:outline-none"
                                      />
                                    </div>

                                    <button
                                      type="button"
                                      data-multi-row={idx}
                                      data-multi-col="section"
                                      onKeyDown={(e) => handleMultiCellKeyDown(e, idx, 'section')}
                                      onClick={() => {
                                        setActiveMultiRowIndex(idx);
                                        setPickerSearchQuery('');
                                        setPickerSectionFilter('ALL');
                                        setSearchPickerMode('section');
                                      }}
                                      className={`flex min-h-[46px] items-center justify-between gap-1.5 rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors focus:border-blue-600 focus:outline-none cursor-pointer ${
                                        row.responsibleSection
                                          ? 'border-blue-200 bg-blue-50/40 font-semibold text-slate-900'
                                          : 'border-slate-200 bg-slate-50/70 text-slate-400'
                                      }`}
                                    >
                                      <div className="min-w-0">
                                        <div className="text-[10px] font-medium text-slate-500">
                                          Responsible Section
                                        </div>
                                        <div className="truncate">
                                          {row.responsibleSection || 'Select section'}
                                        </div>
                                      </div>
                                      <Search className="h-3.5 w-3.5 shrink-0 text-blue-700" />
                                    </button>
                                  </div>

                                  {/* Line 3: Defect Description */}
                                  <button
                                    type="button"
                                    data-multi-row={idx}
                                    data-multi-col="reason"
                                    onKeyDown={(e) => handleMultiCellKeyDown(e, idx, 'reason')}
                                    onClick={() => {
                                      setActiveMultiRowIndex(idx);
                                      setPickerSearchQuery('');
                                      setPickerSectionFilter('ALL');
                                      setSearchPickerMode('defectDescription');
                                    }}
                                    aria-label={`Row ${idx + 1} defect description`}
                                    className={`flex min-h-[46px] w-full items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-left text-xs transition-colors focus:border-blue-600 focus:outline-none cursor-pointer ${
                                      showRowError &&
                                      rowValidation.result.issues.some(
                                        (i) => i.field === 'dispositionReason'
                                      )
                                        ? 'border-red-300 bg-red-50/50 text-red-900'
                                        : row.dispositionReason
                                          ? 'border-blue-200 bg-blue-50/40 font-semibold text-slate-900'
                                          : 'border-slate-200 bg-slate-50/70 text-slate-400'
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <div className="text-[10px] font-medium text-slate-500">
                                        Defect Description
                                      </div>
                                      <div className="truncate">
                                        {row.dispositionReason ||
                                          (dispositionReason.trim()
                                            ? `Common: ${dispositionReason.trim()}`
                                            : 'Select defect description')}
                                      </div>
                                    </div>
                                    <Search className="h-3.5 w-3.5 shrink-0 text-blue-700" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}

                          {visibleCardCount < MULTI_ENTRY_ROW_COUNT && (
                            <button
                              type="button"
                              onClick={() => setShowAllMultiRows(true)}
                              className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-2 text-xs font-semibold text-slate-700 hover:border-blue-400 hover:bg-blue-50/40 cursor-pointer"
                            >
                              <Plus className="h-3.5 w-3.5 text-blue-700" />
                              <span>
                                Show All {MULTI_ENTRY_ROW_COUNT} Rows (
                                {MULTI_ENTRY_ROW_COUNT - visibleCardCount} more)
                              </span>
                            </button>
                          )}
                        </>
                      );
                    })()}
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-slate-300 bg-white">
                    <table className="w-full min-w-[920px] border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-300 bg-slate-100/90 text-[10px] font-semibold text-slate-500">
                          <th className="sticky left-0 z-10 w-12 border-r border-slate-300 bg-slate-100 py-1 text-center font-mono">
                            A
                          </th>
                          <th className="w-[185px] border-r border-slate-300 py-1 text-center font-mono">
                            B
                          </th>
                          <th className="w-[185px] border-r border-slate-300 py-1 text-center font-mono">
                            C
                          </th>
                          <th className="w-[92px] border-r border-slate-300 py-1 text-center font-mono">
                            D
                          </th>
                          <th className="w-[180px] border-r border-slate-300 py-1 text-center font-mono">
                            E
                          </th>
                          <th className="min-w-[230px] border-r border-slate-300 py-1 text-center font-mono">
                            F
                          </th>
                          <th className="w-10 py-1 text-center font-mono" aria-label="Clear" />
                        </tr>
                        <tr className="border-b-2 border-slate-400 bg-[#0b1f3b] text-left text-xs font-semibold text-white">
                          <th className="sticky left-0 z-10 border-r border-slate-600 bg-[#0b1f3b] px-2 py-2.5 text-center">
                            Sr.no
                          </th>
                          <th className="border-r border-slate-600 px-3 py-2.5">Model</th>
                          <th className="border-r border-slate-600 px-3 py-2.5">Parts</th>
                          <th className="border-r border-slate-600 px-2.5 py-2.5 text-center">
                            Quantity
                          </th>
                          <th className="border-r border-slate-600 px-3 py-2.5">
                            Responsible Section
                          </th>
                          <th className="border-r border-slate-600 px-3 py-2.5">
                            Defect Description
                          </th>
                          <th className="px-1.5 py-2.5 text-center" title="Clear Row">
                            ×
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-300">
                        {multiRows.map((row, idx) => {
                          const rowModel = models.find((m) => m.id === row.modelId);
                          const rowPart = parts.find((p) => p.id === row.partId);
                          const rowValidation = multiRowValidations[idx];
                          const showRowError =
                            multiSubmittedAttempt &&
                            rowValidation.active &&
                            !rowValidation.result.isValid;

                          const rowBgClass = showRowError
                            ? 'bg-red-50/70'
                            : rowValidation.active && rowValidation.result.isValid
                              ? 'bg-emerald-50/35'
                              : idx % 2 === 0
                                ? 'bg-white'
                                : 'bg-slate-50/40';

                          return (
                            <tr key={idx} className={`${rowBgClass} transition-colors`}>
                              {/* Col A: Sr.no (Sticky) */}
                              <td
                                className={`sticky left-0 z-10 border-r border-slate-300 px-2 py-1 text-center font-mono text-xs font-bold tabular-nums ${
                                  showRowError
                                    ? 'bg-red-100 text-red-800'
                                    : rowValidation.active && rowValidation.result.isValid
                                      ? 'bg-emerald-100 text-emerald-900'
                                      : rowValidation.active
                                        ? 'bg-blue-50 text-[#0b1f3b]'
                                        : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                {idx + 1}
                              </td>

                              {/* Col B: Model Cell */}
                              <td className="border-r border-slate-300 p-0">
                                <button
                                  type="button"
                                  data-multi-row={idx}
                                  data-multi-col="model"
                                  onKeyDown={(e) => handleMultiCellKeyDown(e, idx, 'model')}
                                  onClick={() => {
                                    setActiveMultiRowIndex(idx);
                                    setPickerSearchQuery('');
                                    setPickerSectionFilter('ALL');
                                    setSearchPickerMode('model');
                                  }}
                                  className={`flex min-h-[42px] w-full items-center justify-between gap-1.5 px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-blue-50/60 focus:bg-blue-50 focus:ring-2 focus:ring-inset focus:ring-blue-600 focus:outline-none cursor-pointer ${
                                    rowModel ? 'font-semibold text-slate-900' : 'text-slate-400'
                                  }`}
                                >
                                  <span className="truncate">
                                    {rowModel ? rowModel.name : 'Select model...'}
                                  </span>
                                  <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                </button>
                              </td>

                              {/* Col C: Parts Cell */}
                              <td className="border-r border-slate-300 p-0">
                                <button
                                  type="button"
                                  data-multi-row={idx}
                                  data-multi-col="part"
                                  onKeyDown={(e) => handleMultiCellKeyDown(e, idx, 'part')}
                                  onClick={() => {
                                    setActiveMultiRowIndex(idx);
                                    setPickerSearchQuery('');
                                    setPickerSectionFilter('ALL');
                                    setSearchPickerMode('part');
                                  }}
                                  className={`flex min-h-[42px] w-full items-center justify-between gap-1.5 px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-blue-50/60 focus:bg-blue-50 focus:ring-2 focus:ring-inset focus:ring-blue-600 focus:outline-none cursor-pointer ${
                                    rowPart ? 'font-semibold text-slate-900' : 'text-slate-400'
                                  }`}
                                >
                                  <span className="truncate">
                                    {rowPart ? rowPart.name : 'Select part...'}
                                  </span>
                                  <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                </button>
                              </td>

                              {/* Col D: Quantity Cell */}
                              <td className="border-r border-slate-300 p-0">
                                <input
                                  type="number"
                                  inputMode="numeric"
                                  min={1}
                                  step={1}
                                  data-multi-row={idx}
                                  data-multi-col="qty"
                                  enterKeyHint={idx === MULTI_ENTRY_ROW_COUNT - 1 ? 'done' : 'next'}
                                  value={row.affectedQty}
                                  onChange={(e) =>
                                    handleMultiRowFieldChange(idx, 'affectedQty', e.target.value)
                                  }
                                  onKeyDown={(e) => handleMultiCellKeyDown(e, idx, 'qty')}
                                  placeholder="0"
                                  aria-label={`Row ${idx + 1} quantity`}
                                  className="min-h-[42px] w-full bg-transparent px-2 py-1.5 text-center font-mono text-sm font-bold tabular-nums text-slate-900 placeholder:font-normal placeholder:text-slate-300 focus:bg-blue-50/60 focus:ring-2 focus:ring-inset focus:ring-blue-600 focus:outline-none"
                                />
                              </td>

                              {/* Col E: Responsible Section Cell */}
                              <td className="border-r border-slate-300 p-0">
                                <button
                                  type="button"
                                  data-multi-row={idx}
                                  data-multi-col="section"
                                  onKeyDown={(e) => handleMultiCellKeyDown(e, idx, 'section')}
                                  onClick={() => {
                                    setActiveMultiRowIndex(idx);
                                    setPickerSearchQuery('');
                                    setPickerSectionFilter('ALL');
                                    setSearchPickerMode('section');
                                  }}
                                  className={`flex min-h-[42px] w-full items-center justify-between gap-1.5 px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-blue-50/60 focus:bg-blue-50 focus:ring-2 focus:ring-inset focus:ring-blue-600 focus:outline-none cursor-pointer ${
                                    row.responsibleSection
                                      ? 'font-semibold text-slate-900'
                                      : 'text-slate-400'
                                  }`}
                                >
                                  <span className="truncate">
                                    {row.responsibleSection || 'Select section...'}
                                  </span>
                                  <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                </button>
                              </td>

                              {/* Col F: Defect Description Cell */}
                              <td className="border-r border-slate-300 p-0">
                                <button
                                  type="button"
                                  data-multi-row={idx}
                                  data-multi-col="reason"
                                  onKeyDown={(e) => handleMultiCellKeyDown(e, idx, 'reason')}
                                  onClick={() => {
                                    setActiveMultiRowIndex(idx);
                                    setPickerSearchQuery('');
                                    setPickerSectionFilter('ALL');
                                    setSearchPickerMode('defectDescription');
                                  }}
                                  aria-label={`Row ${idx + 1} defect description`}
                                  className={`flex min-h-[42px] w-full items-center justify-between gap-1.5 px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-blue-50/60 focus:bg-blue-50 focus:ring-2 focus:ring-inset focus:ring-blue-600 focus:outline-none cursor-pointer ${
                                    row.dispositionReason
                                      ? 'font-semibold text-slate-900'
                                      : 'text-slate-400'
                                  }`}
                                >
                                  <span className="truncate">
                                    {row.dispositionReason ||
                                      (dispositionReason.trim()
                                        ? dispositionReason.trim()
                                        : 'Select defect...')}
                                  </span>
                                  <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                </button>
                              </td>

                              {/* Clear Cell */}
                              <td className="p-0 text-center">
                                <button
                                  type="button"
                                  tabIndex={-1}
                                  disabled={!rowValidation.active}
                                  onClick={() => handleClearMultiRow(idx)}
                                  title={`Clear Row ${idx + 1}`}
                                  aria-label={`Clear Row ${idx + 1}`}
                                  className="flex min-h-[42px] w-full items-center justify-center text-slate-400 hover:bg-red-50 hover:text-red-700 disabled:opacity-20 cursor-pointer"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 border-slate-400 bg-slate-100 text-xs font-semibold text-slate-800">
                          <td className="sticky left-0 z-10 border-r border-slate-300 bg-slate-200 px-2 py-2.5 text-center font-mono">
                            SUM
                          </td>
                          <td colSpan={2} className="border-r border-slate-300 px-3 py-2.5">
                            {validMultiRowCount} valid / {activeMultiRowCount} filled rows
                          </td>
                          <td className="border-r border-slate-300 px-2.5 py-2.5 text-center font-mono text-sm font-bold text-[#0b1f3b] tabular-nums">
                            {multiRows.reduce(
                              (sum, r) =>
                                sum +
                                (Number.isInteger(Number(r.affectedQty)) && Number(r.affectedQty) > 0
                                  ? Number(r.affectedQty)
                                  : 0),
                              0
                            )}
                          </td>
                          <td colSpan={3} className="px-3 py-2.5 font-normal text-slate-600">
                            {activeMultiRowCount === 0
                              ? 'Fill Model, Parts, Qty, Section & Defect to save'
                              : !multiHasValidationErrors
                                ? `Ready to save under Serial #${autoDefectCode}`
                                : 'Complete missing cells in filled rows'}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </div>

              {/* Row-by-Row Validation Details (Shown cleanly beneath sheet on submit attempt) */}
              {multiSubmittedAttempt &&
                multiRowValidations.some((r) => r.active && !r.result.isValid) && (
                  <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
                    <div className="flex items-center gap-1.5 font-semibold">
                      <XCircle className="h-4 w-4 shrink-0 text-red-700" />
                      <span>Please complete the highlighted rows:</span>
                    </div>
                    <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-[11px] text-red-800">
                      {multiRowValidations
                        .filter((r) => r.active && !r.result.isValid)
                        .map((r) => (
                          <li key={r.index}>
                            <strong>Row {r.index + 1}:</strong>{' '}
                            {r.result.issues.map((i) => i.message).join(' · ')}
                          </li>
                        ))}
                    </ul>
                  </div>
                )}
            </div>

            {/* FOOTER: BATCH SUMMARY & SAVE CTA */}
            <div className="space-y-3 bg-slate-50/70 px-5 py-4 sm:px-6">
              {activeMultiRowCount > 0 && !multiHasValidationErrors ? (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                  <span className="truncate font-medium">
                    Serial #{autoDefectCode} · {inspectionDate} ·{' '}
                    {isLineEnabled && line ? `${line} · ` : ''}
                    {validMultiRowCount} {validMultiRowCount === 1 ? 'row' : 'rows'} ready ·{' '}
                    {stage} · {disposition}
                  </span>
                </div>
              ) : multiSubmittedAttempt && activeMultiRowCount === 0 ? (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-900">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <XCircle className="h-4 w-4 shrink-0 text-red-700" />
                    <span>Fill at least 1 row in the sheet before saving.</span>
                  </div>
                </div>
              ) : null}

              <button
                ref={multiSaveBtnRef}
                type="submit"
                className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-3 text-sm font-semibold text-white transition-all duration-150 hover:bg-blue-800 active:scale-[0.99] cursor-pointer"
              >
                <Layers className="h-4 w-4" />
                <span>
                  {validMultiRowCount > 0
                    ? `Save ${validMultiRowCount} ${validMultiRowCount === 1 ? 'Row' : 'Rows'} Under Serial #${autoDefectCode}`
                    : 'Save Sheet Entries'}
                </span>
              </button>
            </div>
          </form>
          ) : (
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
                    <span className="truncate max-w-[130px] rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                      {effectiveEntrySection ? `${effectiveEntrySection} · Auto` : 'Auto'}
                    </span>
                  </div>
                  <input
                    id="qc-defect-code"
                    type="text"
                    readOnly
                    aria-readonly="true"
                    value={`#${autoDefectCode}`}
                    title="Auto-generated per-section sequential serial number"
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
                          setActiveMultiRowIndex(null);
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
                        setActiveMultiRowIndex(null);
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
                    setActiveMultiRowIndex(null);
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
                    setActiveMultiRowIndex(null);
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
                {!selectedPart && recentPartPicks.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-400">Recent:</span>
                    {recentPartPicks.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handlePartChange(p.id)}
                        className="min-h-[34px] rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-800 cursor-pointer"
                      >
                        {p.name}
                      </button>
                    ))}
                  </div>
                )}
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
                    setActiveMultiRowIndex(null);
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
                  {visibleLocations.length > 0 && visibleLocations.length <= 4 ? (
                    <div
                      className={`mt-1.5 grid gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 ${
                        visibleLocations.length === 1
                          ? 'grid-cols-1'
                          : visibleLocations.length === 3
                            ? 'grid-cols-3'
                            : 'grid-cols-2'
                      }`}
                    >
                      {visibleLocations.map((loc) => {
                        const isSelected = stage.trim().toLowerCase() === loc.name.toLowerCase();
                        return (
                          <button
                            key={loc.id}
                            type="button"
                            onClick={() => setStage(loc.name)}
                            className={`inline-flex min-h-[42px] items-center justify-center truncate rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-[#0b1f3b] text-white shadow-xs'
                                : 'text-slate-700 hover:text-slate-900'
                            }`}
                          >
                            {loc.name}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveMultiRowIndex(null);
                        setPickerSearchQuery('');
                        setPickerSectionFilter('ALL');
                        setSearchPickerMode('location');
                      }}
                      className={`mt-1.5 flex min-h-[46px] w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-sm transition-colors cursor-pointer ${
                        stage
                          ? 'border-blue-200 bg-blue-50/40 font-semibold text-slate-900 hover:border-blue-300'
                          : 'border-slate-300 bg-white text-slate-400 hover:border-slate-400'
                      }`}
                    >
                      <span className="truncate">{stage || 'Select Location...'}</span>
                      <Search className="h-4 w-4 shrink-0 text-slate-400" />
                    </button>
                  )}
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
                    inputMode="numeric"
                    enterKeyHint="next"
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

              {/* Defect Description Unified Selector */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="qc-reason"
                    className="block text-xs font-semibold text-slate-800"
                  >
                    Defect Description
                    {effectiveEntrySection && (
                      <span className="ml-1.5 font-normal text-blue-700">
                        · {effectiveEntrySection} ({visibleDefectDescriptions.length})
                      </span>
                    )}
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
                <button
                  id="qc-reason"
                  type="button"
                  onClick={() => {
                    setActiveMultiRowIndex(null);
                    setPickerSearchQuery('');
                    setPickerSectionFilter('ALL');
                    setSearchPickerMode('defectDescription');
                  }}
                  className={`mt-1.5 flex min-h-[50px] w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                    dispositionReason.trim()
                      ? 'border-blue-200 bg-blue-50/40 hover:border-blue-300'
                      : 'border-slate-200 bg-slate-50/70 hover:border-slate-300 hover:bg-white'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    {dispositionReason.trim() ? (
                      <div className="truncate text-sm font-semibold text-slate-900">
                        {selectedDefectDescription?.name ?? dispositionReason.trim()}
                        {selectedDefectDescription && !selectedDefectDescription.active
                          ? ' (Inactive)'
                          : ''}
                        {selectedDefectDescription &&
                          normalizeSectionNames(selectedDefectDescription.sectionNames).length >
                            0 && (
                            <span className="ml-1.5 text-[11px] font-medium text-blue-700">
                              ·{' '}
                              {normalizeSectionNames(selectedDefectDescription.sectionNames).join(
                                ', '
                              )}
                            </span>
                          )}
                      </div>
                    ) : (
                      <div className="truncate text-sm text-slate-400">
                        {visibleDefectDescriptions.length === 0
                          ? effectiveEntrySection
                            ? `No defect descriptions assigned to ${effectiveEntrySection}`
                            : 'No defect descriptions added yet'
                          : 'Tap to choose Defect Description...'}
                      </div>
                    )}
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 whitespace-nowrap shrink-0">
                    <Search className="h-3.5 w-3.5" />
                    <span>{dispositionReason.trim() ? 'Change' : 'Select'}</span>
                  </span>
                </button>
                {!dispositionReason.trim() && recentDefectReasons.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-400">Recent:</span>
                    {recentDefectReasons.map((reason) => (
                      <button
                        key={reason}
                        type="button"
                        onClick={() => setDispositionReason(reason)}
                        className="min-h-[30px] max-w-[220px] truncate rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-800 cursor-pointer"
                      >
                        {reason}
                      </button>
                    ))}
                  </div>
                )}
                {renderFieldError('dispositionReason', true)}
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
          )}
        </section>
        )}

        {/* RIGHT (OR FULL WIDTH): QC DEFECT NOTES LEDGER */}
        {floorSectionTab !== 'entry' && (
        <section
          className={`${
            !floorSectionTab && isSectionLocked && mobileMode === 'entry'
              ? 'hidden xl:block'
              : 'block'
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
                {allLocationsInUse.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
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
        )}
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
                    <option value="">Select Location...</option>
                    {editCompatibleLocations.map((loc) => (
                      <option key={loc.id} value={loc.name}>
                        {loc.name}
                        {!loc.active ? ' (Inactive)' : ''}
                      </option>
                    ))}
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
                <select
                  value={editReason}
                  onChange={(e) => {
                    setEditReason(e.target.value);
                    setEditValidationError(null);
                  }}
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  <option value="">
                    {defectDescriptions.length === 0
                      ? 'No Defect Descriptions added yet'
                      : 'Select Defect Description...'}
                  </option>
                  {editCompatibleDefectDescriptions.map((desc) => (
                    <option key={desc.id} value={desc.name}>
                      {desc.name}
                      {!desc.active ? ' (Inactive)' : ''}
                    </option>
                  ))}
                  {editReason.trim() &&
                    !editCompatibleDefectDescriptions.some(
                      (d) => d.name.trim().toLowerCase() === editReason.trim().toLowerCase()
                    ) && <option value={editReason}>{editReason} (Legacy/Unlisted)</option>}
                </select>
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
                  : searchPickerMode === 'location'
                    ? 'Search Location'
                    : searchPickerMode === 'defectDescription'
                      ? 'Search Defect Description'
                      : 'Search Responsible Section'
          }
        >
          <div className="flex max-h-[85vh] w-full max-w-md flex-col rounded-t-3xl border border-slate-200 bg-white p-5 sm:rounded-2xl sm:p-6">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-300 sm:hidden" />
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-3.5">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  {activeMultiRowIndex !== null ? `Row ${activeMultiRowIndex + 1} · ` : ''}
                  {searchPickerMode === 'model'
                    ? 'Choose Model'
                    : searchPickerMode === 'part'
                      ? 'Choose Part'
                      : searchPickerMode === 'line'
                        ? 'Choose Production Line'
                        : searchPickerMode === 'location'
                          ? 'Choose Location'
                          : searchPickerMode === 'defectDescription'
                            ? 'Choose Defect Description'
                            : 'Choose Responsible Section'}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {searchPickerMode === 'model'
                    ? 'Select an active model from the catalog'
                    : searchPickerMode === 'part'
                      ? pickerSelectedModel
                        ? `Showing parts compatible with ${pickerSelectedModel.name}`
                        : 'Select an active part from the catalog'
                      : searchPickerMode === 'line'
                        ? 'Active lines configured in Settings'
                        : searchPickerMode === 'location'
                          ? 'Active locations configured in Models & Parts'
                          : searchPickerMode === 'defectDescription'
                            ? 'Active defect descriptions configured in Models & Parts'
                            : 'Active responsible sections'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSearchPickerMode(null);
                  setActiveMultiRowIndex(null);
                }}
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
                enterKeyHint="search"
                value={pickerSearchQuery}
                onChange={(e) => setPickerSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (!isEnterKeyEvent(e)) return;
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
                  if (searchPickerMode === 'model') {
                    const activeFiltered = models.filter(
                      (m) =>
                        m.status === 'Active' &&
                        matchesPickerFilter(m.sectionNames) &&
                        (!q || m.name.toLowerCase().includes(q))
                    );
                    if (activeFiltered.length === 1) {
                      e.preventDefault();
                      const m = activeFiltered[0];
                      const targetRow = activeMultiRowIndex;
                      if (targetRow !== null) {
                        const res = handleMultiRowModelChange(targetRow, m.id);
                        setSearchPickerMode(null);
                        setActiveMultiRowIndex(null);
                        window.setTimeout(
                          () => focusMultiCell(targetRow, res === 'auto_part' ? 'qty' : 'part'),
                          40
                        );
                      } else {
                        const res = handleModelChange(m.id);
                        if (res === 'needs_part') {
                          setPickerSearchQuery('');
                          setSearchPickerMode('part');
                        } else {
                          setSearchPickerMode(null);
                        }
                      }
                    }
                  } else if (searchPickerMode === 'part') {
                    const activeFiltered = parts.filter(
                      (p) =>
                        p.active &&
                        matchesPickerFilter(p.sectionNames) &&
                        (!pickerModelId || p.compatibleModelIds.includes(pickerModelId)) &&
                        (!q || p.name.toLowerCase().includes(q))
                    );
                    if (activeFiltered.length === 1) {
                      e.preventDefault();
                      const p = activeFiltered[0];
                      const targetRow = activeMultiRowIndex;
                      if (targetRow !== null) {
                        handleMultiRowFieldChange(targetRow, 'partId', p.id);
                        setSearchPickerMode(null);
                        setActiveMultiRowIndex(null);
                        window.setTimeout(() => focusMultiCell(targetRow, 'qty'), 40);
                      } else {
                        handlePartChange(p.id);
                        setSearchPickerMode(null);
                      }
                    }
                  } else if (searchPickerMode === 'line') {
                    const activeFiltered = lines.filter(
                      (ln) =>
                        ln.active &&
                        matchesPickerFilter(ln.sectionNames) &&
                        (!q || ln.name.toLowerCase().includes(q))
                    );
                    if (activeFiltered.length === 1) {
                      e.preventDefault();
                      setLine(activeFiltered[0].name);
                      setSearchPickerMode(null);
                    }
                  } else if (searchPickerMode === 'location') {
                    const activeFiltered = effectiveCatalogLocations.filter(
                      (loc) =>
                        loc.active &&
                        matchesPickerFilter(loc.sectionNames) &&
                        (!q || loc.name.toLowerCase().includes(q))
                    );
                    if (activeFiltered.length === 1) {
                      e.preventDefault();
                      setStage(activeFiltered[0].name);
                      setSearchPickerMode(null);
                    }
                  } else if (searchPickerMode === 'defectDescription') {
                    const activeFiltered = defectDescriptions.filter(
                      (d) =>
                        d.active &&
                        matchesPickerFilter(d.sectionNames) &&
                        (!q || d.name.toLowerCase().includes(q))
                    );
                    if (activeFiltered.length === 1) {
                      e.preventDefault();
                      const desc = activeFiltered[0];
                      const targetRow = activeMultiRowIndex;
                      if (targetRow !== null) {
                        handleMultiRowFieldChange(targetRow, 'dispositionReason', desc.name);
                        setSearchPickerMode(null);
                        setActiveMultiRowIndex(null);
                        window.setTimeout(() => advanceMultiToNextRow(targetRow, 'reason'), 40);
                      } else {
                        setDispositionReason(desc.name);
                        setSearchPickerMode(null);
                      }
                    }
                  } else if (searchPickerMode === 'section') {
                    const activeFiltered = sections.filter(
                      (sec) =>
                        sec.active &&
                        matchesPickerFilter(sec.sectionNames) &&
                        (!q || sec.name.toLowerCase().includes(q))
                    );
                    if (activeFiltered.length === 1) {
                      e.preventDefault();
                      const sec = activeFiltered[0];
                      const targetRow = activeMultiRowIndex;
                      if (targetRow !== null) {
                        handleMultiRowFieldChange(targetRow, 'responsibleSection', sec.name);
                        setSearchPickerMode(null);
                        setActiveMultiRowIndex(null);
                        window.setTimeout(() => focusMultiCell(targetRow, 'reason'), 40);
                      } else {
                        setResponsibleSection(sec.name);
                        setSearchPickerMode(null);
                      }
                    }
                  }
                }}
                placeholder={
                  searchPickerMode === 'model'
                    ? 'Type to filter models...'
                    : searchPickerMode === 'part'
                      ? 'Type to filter parts...'
                      : searchPickerMode === 'line'
                        ? 'Type to filter lines (AC Line, DC Line...)'
                        : searchPickerMode === 'location'
                          ? 'Type to filter locations...'
                          : searchPickerMode === 'defectDescription'
                            ? 'Type to filter defect descriptions...'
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
              searchPickerMode === 'location' ||
              searchPickerMode === 'defectDescription' ||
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
              searchPickerMode === 'location' ||
              searchPickerMode === 'defectDescription' ||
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
                {searchPickerMode === 'location' && (
                  <label className="flex items-center gap-1.5 text-xs text-slate-500 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showInactiveLocationsForTest}
                      onChange={(e) => setShowInactiveLocationsForTest(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                    />
                    <span>Show inactive locations</span>
                  </label>
                )}
                {searchPickerMode === 'defectDescription' && (
                  <label className="flex items-center gap-1.5 text-xs text-slate-500 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showInactiveDefectDescriptionsForTest}
                      onChange={(e) =>
                        setShowInactiveDefectDescriptionsForTest(e.target.checked)
                      }
                      className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                    />
                    <span>Show inactive descriptions</span>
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
                  const quickRecentModels = !q ? recentModelPicks : [];
                  return (
                    <>
                      {quickRecentModels.length > 0 && (
                        <div className="mb-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
                          <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                            Recent Quick Pick
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {quickRecentModels.map((rm) => (
                              <button
                                key={`recent-m-${rm.id}`}
                                type="button"
                                onClick={() => {
                                  const targetRow = activeMultiRowIndex;
                                  if (targetRow !== null) {
                                    const res = handleMultiRowModelChange(targetRow, rm.id);
                                    setSearchPickerMode(null);
                                    setActiveMultiRowIndex(null);
                                    window.setTimeout(
                                      () =>
                                        focusMultiCell(
                                          targetRow,
                                          res === 'auto_part' ? 'qty' : 'part'
                                        ),
                                      40
                                    );
                                  } else {
                                    const res = handleModelChange(rm.id);
                                    if (res === 'needs_part') {
                                      setPickerSearchQuery('');
                                      setSearchPickerMode('part');
                                    } else {
                                      setSearchPickerMode(null);
                                    }
                                  }
                                }}
                                className="min-h-[36px] rounded-md border border-blue-200 bg-white px-2.5 py-1 text-xs font-semibold text-blue-900 hover:bg-blue-50 cursor-pointer"
                              >
                                {rm.name}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      {filtered.map((m) => {
                        const isBlocked = m.status === 'Discontinued';
                        const isSelected = pickerModelId === m.id;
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
                              const targetRow = activeMultiRowIndex;
                              if (targetRow !== null) {
                                const res = handleMultiRowModelChange(targetRow, m.id);
                                setSearchPickerMode(null);
                                setActiveMultiRowIndex(null);
                                window.setTimeout(
                                  () =>
                                    focusMultiCell(
                                      targetRow,
                                      res === 'auto_part' ? 'qty' : 'part'
                                    ),
                                  40
                                );
                              } else {
                                const res = handleModelChange(m.id);
                                if (res === 'needs_part') {
                                  setPickerSearchQuery('');
                                  setSearchPickerMode('part');
                                } else {
                                  setSearchPickerMode(null);
                                }
                              }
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
                      })}
                    </>
                  );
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
                      (!pickerModelId || p.compatibleModelIds.includes(pickerModelId)) &&
                      (!q || p.name.toLowerCase().includes(q))
                  );
                  const blockedParts = showAllPartsForTest
                    ? parts.filter(
                        (p) =>
                          (!p.active ||
                            !matchesPickerFilter(p.sectionNames) ||
                            (pickerModelId && !p.compatibleModelIds.includes(pickerModelId))) &&
                          (!q || p.name.toLowerCase().includes(q))
                      )
                    : [];
                  const combined = [...activeValidatedParts, ...blockedParts];

                  if (combined.length === 0) {
                    return (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500">
                        {pickerSelectedModel
                          ? `No validated parts matching "${pickerSearchQuery}" for ${pickerSelectedModel.name}.`
                          : effectiveEntrySection
                            ? `No active parts found for ${effectiveEntrySection}.`
                            : 'No active parts found in validation catalog.'}
                      </div>
                    );
                  }

                  const quickRecentParts = !q
                    ? activeValidatedParts.filter((p) =>
                        notes.some((n) => n.partId === p.id)
                      ).slice(0, 3)
                    : [];

                  return (
                    <>
                      {quickRecentParts.length > 0 && (
                        <div className="mb-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
                          <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                            Recent Quick Pick
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {quickRecentParts.map((rp) => (
                              <button
                                key={`recent-p-${rp.id}`}
                                type="button"
                                onClick={() => {
                                  const targetRow = activeMultiRowIndex;
                                  if (targetRow !== null) {
                                    handleMultiRowFieldChange(targetRow, 'partId', rp.id);
                                  } else {
                                    handlePartChange(rp.id);
                                  }
                                  setSearchPickerMode(null);
                                  setActiveMultiRowIndex(null);
                                  if (targetRow !== null) {
                                    window.setTimeout(() => focusMultiCell(targetRow, 'qty'), 40);
                                  }
                                }}
                                className="min-h-[36px] rounded-md border border-blue-200 bg-white px-2.5 py-1 text-xs font-semibold text-blue-900 hover:bg-blue-50 cursor-pointer"
                              >
                                {rp.name}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      {combined.map((p) => {
                        const isCompatible = !pickerModelId || p.compatibleModelIds.includes(pickerModelId);
                        const isSectionAllowed = matchesSectionScope(
                          p.sectionNames,
                          effectiveEntrySection
                        );
                        const isBlocked = !p.active || !isCompatible || !isSectionAllowed;
                        const isSelected = pickerPartId === p.id;
                        const secLabels = normalizeSectionNames(p.sectionNames);
                        return (
                          <button
                            key={p.id}
                            type="button"
                            disabled={isBlocked && !showAllPartsForTest}
                            onClick={() => {
                              const targetRow = activeMultiRowIndex;
                              if (targetRow !== null) {
                                handleMultiRowFieldChange(targetRow, 'partId', p.id);
                              } else {
                                handlePartChange(p.id);
                              }
                              setSearchPickerMode(null);
                              setActiveMultiRowIndex(null);
                              if (targetRow !== null) {
                                window.setTimeout(() => focusMultiCell(targetRow, 'qty'), 40);
                              }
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
                      })}
                    </>
                  );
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
              ) : searchPickerMode === 'location' ? (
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
                  const filtered = effectiveCatalogLocations
                    .filter(
                      (loc) =>
                        (showInactiveLocationsForTest || loc.active) &&
                        (showInactiveLocationsForTest || matchesPickerFilter(loc.sectionNames)) &&
                        (!q || loc.name.toLowerCase().includes(q))
                    )
                    .sort((a, b) => (a.active === b.active ? 0 : a.active ? -1 : 1));

                  if (filtered.length === 0) {
                    return (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500">
                        {effectiveEntrySection
                          ? `No active locations found for ${effectiveEntrySection}.`
                          : 'No matching location found in Models & Parts.'}
                      </div>
                    );
                  }

                  return filtered.map((loc) => {
                    const isSectionAllowed = matchesSectionScope(
                      loc.sectionNames,
                      effectiveEntrySection
                    );
                    const isBlocked = !loc.active || !isSectionAllowed;
                    const isSelected = stage.trim().toLowerCase() === loc.name.toLowerCase();
                    const secLabels = normalizeSectionNames(loc.sectionNames);
                    const entryCount = notes.filter(
                      (n) => (n.stage ?? '').toLowerCase() === loc.name.toLowerCase()
                    ).length;
                    return (
                      <button
                        key={loc.id}
                        type="button"
                        disabled={isBlocked && !showInactiveLocationsForTest}
                        onClick={() => {
                          setStage(loc.name);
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
                          <div className="truncate text-sm font-semibold">{loc.name}</div>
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
                          {!loc.active
                            ? 'Inactive'
                            : !isSectionAllowed
                              ? 'Other Section'
                              : 'Active'}
                        </span>
                      </button>
                    );
                  });
                })()
              ) : searchPickerMode === 'defectDescription' ? (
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
                  const filtered = defectDescriptions
                    .filter(
                      (d) =>
                        (showInactiveDefectDescriptionsForTest || d.active) &&
                        (showInactiveDefectDescriptionsForTest ||
                          matchesPickerFilter(d.sectionNames)) &&
                        (!q || d.name.toLowerCase().includes(q))
                    )
                    .sort((a, b) => (a.active === b.active ? 0 : a.active ? -1 : 1));

                  if (filtered.length === 0) {
                    return (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500">
                        {defectDescriptions.length === 0
                          ? 'No Defect Descriptions added yet. Ask Admin to add them in Models & Parts → Defect Descriptions.'
                          : effectiveEntrySection
                            ? `No active defect descriptions found for ${effectiveEntrySection}.`
                            : 'No matching defect description found in Models & Parts.'}
                      </div>
                    );
                  }

                  const quickRecentDescs = !q ? recentDefectReasons : [];
                  return (
                    <>
                      {quickRecentDescs.length > 0 && (
                        <div className="mb-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
                          <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                            Recent Quick Pick
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {quickRecentDescs.map((reason) => (
                              <button
                                key={`recent-d-${reason}`}
                                type="button"
                                onClick={() => {
                                  const targetRow = activeMultiRowIndex;
                                  if (targetRow !== null) {
                                    handleMultiRowFieldChange(
                                      targetRow,
                                      'dispositionReason',
                                      reason
                                    );
                                  } else {
                                    setDispositionReason(reason);
                                  }
                                  setSearchPickerMode(null);
                                  setActiveMultiRowIndex(null);
                                  if (targetRow !== null) {
                                    window.setTimeout(
                                      () => advanceMultiToNextRow(targetRow, 'reason'),
                                      40
                                    );
                                  }
                                }}
                                className="min-h-[36px] rounded-md border border-blue-200 bg-white px-2.5 py-1 text-xs font-semibold text-blue-900 hover:bg-blue-50 cursor-pointer"
                              >
                                {reason}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      {filtered.map((desc) => {
                        const isSectionAllowed = matchesSectionScope(
                          desc.sectionNames,
                          effectiveEntrySection
                        );
                        const isBlocked = !desc.active || !isSectionAllowed;
                        const isSelected =
                          pickerDefectDescription.trim().toLowerCase() ===
                          desc.name.trim().toLowerCase();
                        const secLabels = normalizeSectionNames(desc.sectionNames);
                        const entryCount = notes.filter(
                          (n) =>
                            n.dispositionReason.trim().toLowerCase() ===
                            desc.name.trim().toLowerCase()
                        ).length;
                        return (
                          <button
                            key={desc.id}
                            type="button"
                            disabled={isBlocked && !showInactiveDefectDescriptionsForTest}
                            onClick={() => {
                              const targetRow = activeMultiRowIndex;
                              if (targetRow !== null) {
                                handleMultiRowFieldChange(
                                  targetRow,
                                  'dispositionReason',
                                  desc.name
                                );
                              } else {
                                setDispositionReason(desc.name);
                              }
                              setSearchPickerMode(null);
                              setActiveMultiRowIndex(null);
                              if (targetRow !== null) {
                                window.setTimeout(
                                  () => advanceMultiToNextRow(targetRow, 'reason'),
                                  40
                                );
                              }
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
                              <div className="truncate text-sm font-semibold">{desc.name}</div>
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
                              {!desc.active
                                ? 'Inactive'
                                : !isSectionAllowed
                                  ? 'Other Section'
                                  : 'Active'}
                            </span>
                          </button>
                        );
                      })}
                    </>
                  );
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

                  const quickRecentSections = !q ? recentSectionPicks : [];
                  return (
                    <>
                      {quickRecentSections.length > 0 && (
                        <div className="mb-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
                          <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                            Recent Quick Pick
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {quickRecentSections.map((rSec) => (
                              <button
                                key={`recent-s-${rSec.id}`}
                                type="button"
                                onClick={() => {
                                  const targetRow = activeMultiRowIndex;
                                  if (targetRow !== null) {
                                    handleMultiRowFieldChange(
                                      targetRow,
                                      'responsibleSection',
                                      rSec.name
                                    );
                                  } else {
                                    setResponsibleSection(rSec.name);
                                  }
                                  setSearchPickerMode(null);
                                  setActiveMultiRowIndex(null);
                                  if (targetRow !== null) {
                                    window.setTimeout(() => focusMultiCell(targetRow, 'reason'), 40);
                                  }
                                }}
                                className="min-h-[36px] rounded-md border border-blue-200 bg-white px-2.5 py-1 text-xs font-semibold text-blue-900 hover:bg-blue-50 cursor-pointer"
                              >
                                {rSec.name}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      {filtered.map((sec) => {
                        const isSectionAllowed = matchesSectionScope(
                          sec.sectionNames,
                          effectiveEntrySection
                        );
                        const isBlocked = !sec.active || !isSectionAllowed;
                        const isSelected =
                          pickerResponsibleSection.trim().toLowerCase() === sec.name.toLowerCase();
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
                              const targetRow = activeMultiRowIndex;
                              if (targetRow !== null) {
                                handleMultiRowFieldChange(
                                  targetRow,
                                  'responsibleSection',
                                  sec.name
                                );
                              } else {
                                setResponsibleSection(sec.name);
                              }
                              setSearchPickerMode(null);
                              setActiveMultiRowIndex(null);
                              if (targetRow !== null) {
                                window.setTimeout(() => focusMultiCell(targetRow, 'reason'), 40);
                              }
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
                      })}
                    </>
                  );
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
