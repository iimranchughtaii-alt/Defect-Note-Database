import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  FlaskConical,
  Lock,
  Pencil,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  X,
  XCircle,
} from 'lucide-react';
import {
  DefectDescriptionSpec,
  DefectNote,
  DispositionType,
  LocationSpec,
  ModelStatus,
  PartSpec,
  ProductModel,
  ProductionLineSpec,
  ResponsibleSectionSpec,
  StageType,
} from '../types/qc';
import {
  auditSavedNote,
  matchesSectionScope,
  normalizeSectionNames,
  sectionsOverlap,
  validateDefectEntry,
} from '../utils/validation';
import type { SectionAccountSpec } from '../services/qcCloudSync';

interface ValidationCatalogViewProps {
  models: ProductModel[];
  parts: PartSpec[];
  sections: ResponsibleSectionSpec[];
  lines: ProductionLineSpec[];
  locations?: LocationSpec[];
  defectDescriptions?: DefectDescriptionSpec[];
  lineEnabled?: boolean;
  notes: DefectNote[];
  activeSection?: string;
  sectionAccounts?: SectionAccountSpec[];
  userRole?: 'owner' | 'section';
  validationLockEnabled: boolean;
  validationPassword: string;
  pinEnabled?: boolean;
  editDeletePin?: string;
  isUnlocked: boolean;
  onUnlock: () => void;
  onLock: () => void;
  onSaveModel: (model: ProductModel) => void;
  onSavePart: (part: PartSpec) => void;
  onSaveSection: (section: ResponsibleSectionSpec) => void;
  onSaveLocation?: (location: LocationSpec) => void;
  onSaveDefectDescription?: (defectDescription: DefectDescriptionSpec) => void;
  onDeleteModel?: (modelId: string) => void;
  onDeletePart?: (partId: string) => void;
  onDeleteSection?: (sectionId: string, alsoDeleteUserIds?: boolean) => Promise<void> | void;
  onDeleteLocation?: (locationId: string) => void;
  onDeleteDefectDescription?: (defectDescriptionId: string) => void;
}

type SubTab = 'models' | 'parts' | 'sections' | 'locations' | 'defectDescriptions' | 'tester' | 'audit';

export const ValidationCatalogView: React.FC<ValidationCatalogViewProps> = ({
  models,
  parts,
  sections,
  lines,
  locations = [],
  defectDescriptions = [],
  lineEnabled = true,
  notes,
  activeSection = '',
  sectionAccounts = [],
  userRole,
  validationLockEnabled,
  validationPassword,
  pinEnabled = true,
  editDeletePin = '1234',
  isUnlocked,
  onUnlock,
  onLock,
  onSaveModel,
  onSavePart,
  onSaveSection,
  onSaveLocation,
  onSaveDefectDescription,
  onDeleteModel,
  onDeletePart,
  onDeleteSection,
  onDeleteLocation,
  onDeleteDefectDescription,
}) => {
  const isSectionUser = userRole === 'section';
  const lockedSectionName = activeSection.trim();
  const [subTab, setSubTab] = useState<SubTab>('models');
  const [catalogSectionFilter, setCatalogSectionFilter] = useState<string>(() =>
    userRole === 'section' && activeSection.trim() ? activeSection.trim() : 'ALL'
  );
  useEffect(() => {
    if (userRole === 'section' && activeSection.trim()) {
      setCatalogSectionFilter(activeSection.trim());
    }
  }, [userRole, activeSection]);
  useEffect(() => {
    if (isSectionUser && subTab === 'tester') {
      setSubTab('models');
    }
  }, [isSectionUser, subTab]);
  const [customModalSection, setCustomModalSection] = useState('');
  const [unlockPasswordInput, setUnlockPasswordInput] = useState('');
  const [showUnlockPassword, setShowUnlockPassword] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);

  const [editingModel, setEditingModel] = useState<ProductModel | null>(null);
  const [modelFormError, setModelFormError] = useState<string | null>(null);

  const [editingPart, setEditingPart] = useState<PartSpec | null>(null);
  const [partFormError, setPartFormError] = useState<string | null>(null);

  const [editingSection, setEditingSection] =
    useState<ResponsibleSectionSpec | null>(null);
  const [sectionFormError, setSectionFormError] = useState<string | null>(null);

  const [editingLocation, setEditingLocation] =
    useState<LocationSpec | null>(null);
  const [locationFormError, setLocationFormError] = useState<string | null>(null);

  const [editingDefectDescription, setEditingDefectDescription] =
    useState<DefectDescriptionSpec | null>(null);
  const [defectDescriptionFormError, setDefectDescriptionFormError] = useState<string | null>(null);

  const [deletingModelTarget, setDeletingModelTarget] = useState<ProductModel | null>(null);
  const [deletingPartTarget, setDeletingPartTarget] = useState<PartSpec | null>(null);
  const [deletingSectionTarget, setDeletingSectionTarget] = useState<ResponsibleSectionSpec | null>(null);
  const [catalogDeletePin, setCatalogDeletePin] = useState('');
  const [catalogDeleteError, setCatalogDeleteError] = useState<string | null>(null);
  const [alsoDeleteSectionUsers, setAlsoDeleteSectionUsers] = useState(true);

  const [modelModalTab, setModelModalTab] = useState<'details' | 'delete'>('details');
  const [modelDeletePin, setModelDeletePin] = useState('');
  const [modelDeleteError, setModelDeleteError] = useState<string | null>(null);

  const [partModalTab, setPartModalTab] = useState<'details' | 'delete'>('details');
  const [partDeletePin, setPartDeletePin] = useState('');
  const [partDeleteError, setPartDeleteError] = useState<string | null>(null);

  const [sectionModalTab, setSectionModalTab] = useState<'details' | 'delete'>('details');
  const [sectionDeletePin, setSectionDeletePin] = useState('');
  const [sectionDeleteError, setSectionDeleteError] = useState<string | null>(null);

  const [locationModalTab, setLocationModalTab] = useState<'details' | 'delete'>('details');
  const [locationDeletePin, setLocationDeletePin] = useState('');
  const [locationDeleteError, setLocationDeleteError] = useState<string | null>(null);

  const [defectDescriptionModalTab, setDefectDescriptionModalTab] = useState<'details' | 'delete'>('details');
  const [defectDescriptionDeletePin, setDefectDescriptionDeletePin] = useState('');
  const [defectDescriptionDeleteError, setDefectDescriptionDeleteError] = useState<string | null>(null);

  // Live Validation Tester
  const [testDate, setTestDate] = useState<string>(
    new Date().toISOString().slice(0, 10)
  );
  const [testEntrySection, setTestEntrySection] = useState<string>(() =>
    userRole === 'section' && activeSection.trim() ? activeSection.trim() : ''
  );
  useEffect(() => {
    if (userRole === 'section' && activeSection.trim()) {
      setTestEntrySection(activeSection.trim());
    }
  }, [userRole, activeSection]);
  const [testLine, setTestLine] = useState<string>(lines[0]?.name ?? '');
  const [testModelId, setTestModelId] = useState<string>(models[0]?.id ?? '');
  const [testPartId, setTestPartId] = useState<string>(parts[0]?.id ?? '');
  const [testSection, setTestSection] = useState<string>(
    sections[0]?.name ?? ''
  );
  const [testStage, setTestStage] = useState<StageType>(locations[0]?.name ?? 'Before');
  const [testDisposition, setTestDisposition] =
    useState<DispositionType>('Rejected');
  const [testQty, setTestQty] = useState<string>('2');
  const [testReason, setTestReason] = useState<string>(
    defectDescriptions[0]?.name ?? 'Manual validation test reason'
  );

  const availableSections = useMemo(() => {
    const map = new Map<string, string>();
    const add = (raw: string | undefined) => {
      const clean = (raw ?? '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!map.has(key)) map.set(key, clean);
    };
    for (const acc of sectionAccounts) add(acc.sectionName);
    add(activeSection);
    for (const m of models) {
      for (const s of m.sectionNames ?? []) add(s);
    }
    for (const p of parts) {
      for (const s of p.sectionNames ?? []) add(s);
    }
    for (const sec of sections) {
      for (const s of sec.sectionNames ?? []) add(s);
    }
    for (const ln of lines) {
      for (const s of ln.sectionNames ?? []) add(s);
    }
    for (const loc of locations) {
      for (const s of loc.sectionNames ?? []) add(s);
    }
    for (const desc of defectDescriptions) {
      for (const s of desc.sectionNames ?? []) add(s);
    }
    for (const n of notes) add(n.sectionName);
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [sectionAccounts, activeSection, models, parts, sections, lines, locations, defectDescriptions, notes]);

  const scopedModels = useMemo(
    () =>
      isSectionUser && lockedSectionName
        ? models.filter((m) => matchesSectionScope(m.sectionNames, lockedSectionName))
        : models,
    [isSectionUser, lockedSectionName, models]
  );

  const scopedParts = useMemo(
    () =>
      isSectionUser && lockedSectionName
        ? parts.filter((p) => matchesSectionScope(p.sectionNames, lockedSectionName))
        : parts,
    [isSectionUser, lockedSectionName, parts]
  );

  const scopedSections = useMemo(
    () =>
      isSectionUser && lockedSectionName
        ? sections.filter((s) => matchesSectionScope(s.sectionNames, lockedSectionName))
        : sections,
    [isSectionUser, lockedSectionName, sections]
  );

  const scopedLocations = useMemo(
    () =>
      isSectionUser && lockedSectionName
        ? locations.filter((l) => matchesSectionScope(l.sectionNames, lockedSectionName))
        : locations,
    [isSectionUser, lockedSectionName, locations]
  );

  const scopedDefectDescriptions = useMemo(
    () =>
      isSectionUser && lockedSectionName
        ? defectDescriptions.filter((d) => matchesSectionScope(d.sectionNames, lockedSectionName))
        : defectDescriptions,
    [isSectionUser, lockedSectionName, defectDescriptions]
  );

  const filteredModels = useMemo(() => {
    if (isSectionUser) return scopedModels;
    if (catalogSectionFilter === 'ALL') return models;
    if (catalogSectionFilter === '__SHARED__') {
      return models.filter((m) => normalizeSectionNames(m.sectionNames).length === 0);
    }
    const target = catalogSectionFilter.toLowerCase();
    return models.filter((m) =>
      normalizeSectionNames(m.sectionNames).some((s) => s.toLowerCase() === target)
    );
  }, [isSectionUser, scopedModels, models, catalogSectionFilter]);

  const filteredParts = useMemo(() => {
    if (isSectionUser) return scopedParts;
    if (catalogSectionFilter === 'ALL') return parts;
    if (catalogSectionFilter === '__SHARED__') {
      return parts.filter((p) => normalizeSectionNames(p.sectionNames).length === 0);
    }
    const target = catalogSectionFilter.toLowerCase();
    return parts.filter((p) =>
      normalizeSectionNames(p.sectionNames).some((s) => s.toLowerCase() === target)
    );
  }, [isSectionUser, scopedParts, parts, catalogSectionFilter]);

  const filteredSections = useMemo(() => {
    if (isSectionUser) return scopedSections;
    if (catalogSectionFilter === 'ALL') return sections;
    if (catalogSectionFilter === '__SHARED__') {
      return sections.filter((s) => normalizeSectionNames(s.sectionNames).length === 0);
    }
    const target = catalogSectionFilter.toLowerCase();
    return sections.filter((s) =>
      normalizeSectionNames(s.sectionNames).some((sec) => sec.toLowerCase() === target)
    );
  }, [isSectionUser, scopedSections, sections, catalogSectionFilter]);

  const filteredLocations = useMemo(() => {
    if (isSectionUser) return scopedLocations;
    if (catalogSectionFilter === 'ALL') return locations;
    if (catalogSectionFilter === '__SHARED__') {
      return locations.filter((l) => normalizeSectionNames(l.sectionNames).length === 0);
    }
    const target = catalogSectionFilter.toLowerCase();
    return locations.filter((l) =>
      normalizeSectionNames(l.sectionNames).some((sec) => sec.toLowerCase() === target)
    );
  }, [isSectionUser, scopedLocations, locations, catalogSectionFilter]);

  const filteredDefectDescriptions = useMemo(() => {
    if (isSectionUser) return scopedDefectDescriptions;
    if (catalogSectionFilter === 'ALL') return defectDescriptions;
    if (catalogSectionFilter === '__SHARED__') {
      return defectDescriptions.filter((d) => normalizeSectionNames(d.sectionNames).length === 0);
    }
    const target = catalogSectionFilter.toLowerCase();
    return defectDescriptions.filter((d) =>
      normalizeSectionNames(d.sectionNames).some((sec) => sec.toLowerCase() === target)
    );
  }, [isSectionUser, scopedDefectDescriptions, defectDescriptions, catalogSectionFilter]);

  const sharedModelsCount = useMemo(
    () => models.filter((m) => normalizeSectionNames(m.sectionNames).length === 0).length,
    [models]
  );
  const sharedPartsCount = useMemo(
    () => parts.filter((p) => normalizeSectionNames(p.sectionNames).length === 0).length,
    [parts]
  );
  const sharedSectionsCount = useMemo(
    () => sections.filter((s) => normalizeSectionNames(s.sectionNames).length === 0).length,
    [sections]
  );
  const sharedLocationsCount = useMemo(
    () => locations.filter((l) => normalizeSectionNames(l.sectionNames).length === 0).length,
    [locations]
  );
  const sharedDefectDescriptionsCount = useMemo(
    () => defectDescriptions.filter((d) => normalizeSectionNames(d.sectionNames).length === 0).length,
    [defectDescriptions]
  );

  const effectiveTestLineEnabled = useMemo(() => {
    const clean = testEntrySection.trim().toLowerCase();
    if (!clean) return lineEnabled;
    const matched = sectionAccounts.find(
      (a) => a.sectionName.trim().toLowerCase() === clean
    );
    return matched?.lineEnabled ?? lineEnabled;
  }, [testEntrySection, sectionAccounts, lineEnabled]);

  const testResult = useMemo(
    () =>
      validateDefectEntry(
        {
          inspectionDate: testDate,
          ...(testEntrySection.trim() ? { entrySection: testEntrySection.trim() } : {}),
          ...(effectiveTestLineEnabled ? { line: testLine } : {}),
          modelId: testModelId,
          partId: testPartId,
          stage: testStage,
          disposition: testDisposition,
          affectedQty: testQty,
          dispositionReason: testReason,
          responsibleSection: testSection,
        },
        models,
        parts,
        sections,
        lines,
        effectiveTestLineEnabled,
        locations,
        defectDescriptions
      ),
    [
      testDate,
      testEntrySection,
      testLine,
      testModelId,
      testPartId,
      testSection,
      testStage,
      testDisposition,
      testQty,
      testReason,
      models,
      parts,
      sections,
      lines,
      effectiveTestLineEnabled,
      locations,
      defectDescriptions,
    ]
  );

  const auditRows = useMemo(() => {
    const modelMap = new Map(models.map((m) => [m.id, m]));
    const partMap = new Map(parts.map((p) => [p.id, p]));
    const visibleAuditNotes =
      isSectionUser && lockedSectionName
        ? notes.filter(
            (n) => (n.sectionName ?? '').trim().toLowerCase() === lockedSectionName.toLowerCase()
          )
        : notes;
    return visibleAuditNotes.map((note) => {
      const noteSec = (note.sectionName ?? '').trim().toLowerCase();
      const matchedAcc = noteSec
        ? sectionAccounts.find((a) => a.sectionName.trim().toLowerCase() === noteSec)
        : undefined;
      const noteLineEnabled = matchedAcc?.lineEnabled ?? lineEnabled;
      return {
        note,
        model: modelMap.get(note.modelId),
        part: partMap.get(note.partId),
        result: auditSavedNote(
          note,
          models,
          parts,
          sections,
          lines,
          noteLineEnabled,
          locations,
          defectDescriptions
        ),
      };
    });
  }, [
    notes,
    models,
    parts,
    sections,
    lines,
    locations,
    defectDescriptions,
    lineEnabled,
    sectionAccounts,
    isSectionUser,
    lockedSectionName,
  ]);

  const auditViolationCount = useMemo(
    () => auditRows.filter((r) => !r.result.isValid).length,
    [auditRows]
  );

  const defaultNewSectionNames = (): string[] => {
    if (catalogSectionFilter !== 'ALL' && catalogSectionFilter !== '__SHARED__') {
      return [catalogSectionFilter];
    }
    if (userRole === 'section' && activeSection.trim()) {
      return [activeSection.trim()];
    }
    return [];
  };

  const openNewModel = () => {
    if (isSectionUser) return;
    setModelFormError(null);
    setCustomModalSection('');
    setModelModalTab('details');
    setModelDeletePin('');
    setModelDeleteError(null);
    setEditingModel({
      id: `mdl-${Date.now().toString().slice(-5)}`,
      name: '',
      status: 'Active',
      sectionNames: defaultNewSectionNames(),
      updatedAt: new Date().toISOString(),
    });
  };

  const handleSaveModelForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSectionUser || !editingModel) return;

    const name = editingModel.name.trim();
    if (!name) {
      setModelFormError('Model Name is required.');
      return;
    }
    const cleanSections = normalizeSectionNames(editingModel.sectionNames);
    const duplicate = models.find(
      (m) =>
        m.name.toLowerCase() === name.toLowerCase() &&
        m.id !== editingModel.id &&
        sectionsOverlap(m.sectionNames, cleanSections)
    );
    if (duplicate) {
      const scopeLabel =
        normalizeSectionNames(duplicate.sectionNames).length > 0
          ? normalizeSectionNames(duplicate.sectionNames).join(', ')
          : 'All Sections';
      setModelFormError(`Model "${name}" already exists in ${scopeLabel}.`);
      return;
    }

    onSaveModel({
      ...editingModel,
      name,
      sectionNames: cleanSections,
      updatedAt: new Date().toISOString(),
    });
    setEditingModel(null);
  };

  const openNewPart = () => {
    if (isSectionUser) return;
    setPartFormError(null);
    setCustomModalSection('');
    setPartModalTab('details');
    setPartDeletePin('');
    setPartDeleteError(null);
    const preselectedSections = defaultNewSectionNames();
    setEditingPart({
      id: `prt-${Date.now().toString().slice(-5)}`,
      name: '',
      compatibleModelIds: models
        .filter((m) => sectionsOverlap(m.sectionNames, preselectedSections))
        .map((m) => m.id),
      allowedDispositions: ['Rejected', 'Rework'],
      sectionNames: preselectedSections,
      active: true,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleSavePartForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSectionUser || !editingPart) return;

    const name = editingPart.name.trim();
    if (!name) {
      setPartFormError('Part Name is required.');
      return;
    }
    const cleanSections = normalizeSectionNames(editingPart.sectionNames);
    const duplicate = parts.find(
      (p) =>
        p.name.toLowerCase() === name.toLowerCase() &&
        p.id !== editingPart.id &&
        sectionsOverlap(p.sectionNames, cleanSections)
    );
    if (duplicate) {
      const scopeLabel =
        normalizeSectionNames(duplicate.sectionNames).length > 0
          ? normalizeSectionNames(duplicate.sectionNames).join(', ')
          : 'All Sections';
      setPartFormError(`Part "${name}" already exists in ${scopeLabel}.`);
      return;
    }

    onSavePart({
      ...editingPart,
      name,
      sectionNames: cleanSections,
      compatibleModelIds: models
        .filter((m) => sectionsOverlap(m.sectionNames, cleanSections))
        .map((m) => m.id),
      allowedDispositions: ['Rejected', 'Rework'],
      updatedAt: new Date().toISOString(),
    });
    setEditingPart(null);
  };

  const openNewSection = () => {
    if (isSectionUser) return;
    setSectionFormError(null);
    setCustomModalSection('');
    setSectionModalTab('details');
    setSectionDeletePin('');
    setSectionDeleteError(null);
    setAlsoDeleteSectionUsers(true);
    setEditingSection({
      id: `sec-${Date.now().toString().slice(-5)}`,
      name: '',
      sectionNames: defaultNewSectionNames(),
      active: true,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleSaveSectionForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSectionUser || !editingSection) return;

    const name = editingSection.name.trim();
    if (!name) {
      setSectionFormError('Responsible Section Name is required.');
      return;
    }
    const cleanSections = normalizeSectionNames(editingSection.sectionNames);
    const duplicateName = sections.find(
      (s) =>
        s.name.toLowerCase() === name.toLowerCase() &&
        s.id !== editingSection.id &&
        sectionsOverlap(s.sectionNames, cleanSections)
    );
    if (duplicateName) {
      const scopeLabel =
        normalizeSectionNames(duplicateName.sectionNames).length > 0
          ? normalizeSectionNames(duplicateName.sectionNames).join(', ')
          : 'All Sections';
      setSectionFormError(
        `Responsible Section "${name}" already exists in ${scopeLabel}.`
      );
      return;
    }

    onSaveSection({
      ...editingSection,
      name,
      sectionNames: cleanSections,
      updatedAt: new Date().toISOString(),
    });
    setEditingSection(null);
  };

  const openNewLocation = () => {
    if (isSectionUser) return;
    setLocationFormError(null);
    setCustomModalSection('');
    setLocationModalTab('details');
    setLocationDeletePin('');
    setLocationDeleteError(null);
    setEditingLocation({
      id: `loc-${Date.now().toString().slice(-5)}`,
      name: '',
      sectionNames: defaultNewSectionNames(),
      active: true,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleSaveLocationForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSectionUser || !editingLocation || !onSaveLocation) return;

    const name = editingLocation.name.trim();
    if (!name) {
      setLocationFormError('Location Name is required.');
      return;
    }
    const cleanSections = normalizeSectionNames(editingLocation.sectionNames);
    const duplicateName = locations.find(
      (l) =>
        l.name.toLowerCase() === name.toLowerCase() &&
        l.id !== editingLocation.id &&
        sectionsOverlap(l.sectionNames, cleanSections)
    );
    if (duplicateName) {
      const scopeLabel =
        normalizeSectionNames(duplicateName.sectionNames).length > 0
          ? normalizeSectionNames(duplicateName.sectionNames).join(', ')
          : 'All Sections';
      setLocationFormError(
        `Location "${name}" already exists in ${scopeLabel}.`
      );
      return;
    }

    onSaveLocation({
      ...editingLocation,
      name,
      sectionNames: cleanSections,
      updatedAt: new Date().toISOString(),
    });
    setEditingLocation(null);
  };

  const openNewDefectDescription = () => {
    if (isSectionUser) return;
    setDefectDescriptionFormError(null);
    setCustomModalSection('');
    setDefectDescriptionModalTab('details');
    setDefectDescriptionDeletePin('');
    setDefectDescriptionDeleteError(null);
    setEditingDefectDescription({
      id: `desc-${Date.now().toString().slice(-5)}`,
      name: '',
      sectionNames: defaultNewSectionNames(),
      active: true,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleSaveDefectDescriptionForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSectionUser || !editingDefectDescription || !onSaveDefectDescription) return;

    const name = editingDefectDescription.name.trim();
    if (name.length < 2) {
      setDefectDescriptionFormError('Defect Description must be at least 2 characters.');
      return;
    }
    const cleanSections = normalizeSectionNames(editingDefectDescription.sectionNames);
    const duplicateName = defectDescriptions.find(
      (d) =>
        d.name.trim().toLowerCase() === name.toLowerCase() &&
        d.id !== editingDefectDescription.id &&
        sectionsOverlap(d.sectionNames, cleanSections)
    );
    if (duplicateName) {
      const scopeLabel =
        normalizeSectionNames(duplicateName.sectionNames).length > 0
          ? normalizeSectionNames(duplicateName.sectionNames).join(', ')
          : 'All Sections';
      setDefectDescriptionFormError(
        `Defect Description "${name}" already exists in ${scopeLabel}.`
      );
      return;
    }

    onSaveDefectDescription({
      ...editingDefectDescription,
      name,
      sectionNames: cleanSections,
      updatedAt: new Date().toISOString(),
    });
    setEditingDefectDescription(null);
  };

  const handleUnlockSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (unlockPasswordInput === validationPassword) {
      setUnlockError(null);
      setUnlockPasswordInput('');
      onUnlock();
    } else {
      setUnlockError('Incorrect password. Please try again.');
    }
  };

  if (!isSectionUser && validationLockEnabled && !isUnlocked) {
    return (
      <div className="mx-auto max-w-md py-6">
        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex items-center gap-3 border-b border-slate-200 pb-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Validation Tab Locked
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Enter your security password to manage Models, Parts, Sections, Locations, and Defect Descriptions.
              </p>
            </div>
          </div>

          <form onSubmit={handleUnlockSubmit} className="mt-5 space-y-4">
            {unlockError && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                <span>{unlockError}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="validation-unlock-password"
                className="block text-xs font-semibold text-slate-700"
              >
                Security Password
              </label>
              <div className="relative mt-1.5">
                <input
                  id="validation-unlock-password"
                  type={showUnlockPassword ? 'text' : 'password'}
                  autoFocus
                  value={unlockPasswordInput}
                  onChange={(e) => {
                    setUnlockError(null);
                    setUnlockPasswordInput(e.target.value);
                  }}
                  placeholder="Enter password..."
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white py-2 pl-3 pr-10 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowUnlockPassword((prev) => !prev)}
                  aria-label={showUnlockPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  {showUnlockPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500">
                You can change or toggle this password anytime in the Security tab.
              </p>
            </div>

            <button
              type="submit"
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 cursor-pointer"
            >
              <Unlock className="h-4 w-4" />
              <span>Unlock Validation Tab</span>
            </button>
          </form>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {isSectionUser && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50/80 px-4 py-3 text-xs text-blue-950">
          <div className="flex items-center gap-2 font-medium">
            <Lock className="h-4 w-4 shrink-0 text-blue-700" />
            <span>
              <strong>View Only:</strong> Floor users cannot add, edit, or delete Models, Parts,
              Responsible Sections, Locations, or Defect Descriptions. Contact Admin for catalog changes.
            </span>
          </div>
          {lockedSectionName && (
            <span className="rounded-md bg-blue-700 px-2.5 py-1 text-[11px] font-semibold text-white">
              {lockedSectionName}
            </span>
          )}
        </div>
      )}

      {/* SUB-NAVIGATION */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setSubTab('models')}
            className={`min-h-[40px] rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'models'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Models ({isSectionUser ? scopedModels.length : models.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('parts')}
            className={`min-h-[40px] rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'parts'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Parts ({isSectionUser ? scopedParts.length : parts.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('sections')}
            className={`min-h-[40px] rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'sections'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Responsible Sections ({isSectionUser ? scopedSections.length : sections.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('locations')}
            className={`min-h-[40px] rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'locations'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Locations ({isSectionUser ? scopedLocations.length : locations.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('defectDescriptions')}
            className={`min-h-[40px] rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'defectDescriptions'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Defect Descriptions (
            {isSectionUser ? scopedDefectDescriptions.length : defectDescriptions.length})
          </button>
          {!isSectionUser && (
            <button
              type="button"
              onClick={() => setSubTab('tester')}
              className={`min-h-[40px] rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                subTab === 'tester'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Validation Tester
            </button>
          )}
          <button
            type="button"
            onClick={() => setSubTab('audit')}
            className={`min-h-[40px] rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              subTab === 'audit'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Audit ({auditViolationCount})
          </button>
        </div>

        {!isSectionUser && (
          <div className="flex flex-wrap items-center gap-2">
            {validationLockEnabled && (
              <button
                type="button"
                onClick={onLock}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
              >
                <Lock className="h-4 w-4 text-slate-600" />
                <span>Lock</span>
              </button>
            )}

            {subTab === 'models' && (
              <button
                type="button"
                onClick={openNewModel}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Add Model</span>
              </button>
            )}

            {subTab === 'parts' && (
              <button
                type="button"
                onClick={openNewPart}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Add Part</span>
              </button>
            )}

            {subTab === 'sections' && (
              <button
                type="button"
                onClick={openNewSection}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Add Section</span>
              </button>
            )}

            {subTab === 'locations' && onSaveLocation && (
              <button
                type="button"
                onClick={openNewLocation}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Add New Location</span>
              </button>
            )}

            {subTab === 'defectDescriptions' && onSaveDefectDescription && (
              <button
                type="button"
                onClick={openNewDefectDescription}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Add Defect Description</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* SECTION FILTER BAR FOR MODELS, PARTS, RESPONSIBLE SECTIONS, LOCATIONS & DEFECT DESCRIPTIONS */}
      {(subTab === 'models' ||
        subTab === 'parts' ||
        subTab === 'sections' ||
        subTab === 'locations' ||
        subTab === 'defectDescriptions') && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-3">
          {isSectionUser ? (
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
              <span className="font-semibold text-slate-500">User Section:</span>
              <span className="rounded-lg border border-blue-700 bg-blue-700 px-2.5 py-1 text-xs font-semibold text-white">
                {lockedSectionName || 'Assigned Section'}
              </span>
              <span className="text-[11px] text-slate-500">
                Showing items assigned to {lockedSectionName || 'your section'} + shared all-section items (Read Only).
              </span>
            </div>
          ) : (
            <>
              <span className="mr-1 text-xs font-semibold text-slate-500">
                User Section:
              </span>
              <button
                type="button"
                onClick={() => setCatalogSectionFilter('ALL')}
                className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                  catalogSectionFilter === 'ALL'
                    ? 'border-[#0b1f3b] bg-[#0b1f3b] text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span>All Sections</span>
                <span className="font-mono opacity-80">
                  (
                  {subTab === 'models'
                    ? models.length
                    : subTab === 'parts'
                      ? parts.length
                      : subTab === 'sections'
                        ? sections.length
                        : subTab === 'locations'
                          ? locations.length
                          : defectDescriptions.length}
                  )
                </span>
              </button>

              <button
                type="button"
                onClick={() => setCatalogSectionFilter('__SHARED__')}
                className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                  catalogSectionFilter === '__SHARED__'
                    ? 'border-slate-800 bg-slate-800 text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span>Shared (All)</span>
                <span className="font-mono opacity-80">
                  (
                  {subTab === 'models'
                    ? sharedModelsCount
                    : subTab === 'parts'
                      ? sharedPartsCount
                      : subTab === 'sections'
                        ? sharedSectionsCount
                        : subTab === 'locations'
                          ? sharedLocationsCount
                          : sharedDefectDescriptionsCount}
                  )
                </span>
              </button>

              {availableSections.map((secName) => {
                const count =
                  subTab === 'models'
                    ? models.filter((m) =>
                        normalizeSectionNames(m.sectionNames).some(
                          (s) => s.toLowerCase() === secName.toLowerCase()
                        )
                      ).length
                    : subTab === 'parts'
                      ? parts.filter((p) =>
                          normalizeSectionNames(p.sectionNames).some(
                            (s) => s.toLowerCase() === secName.toLowerCase()
                          )
                        ).length
                      : subTab === 'sections'
                        ? sections.filter((sec) =>
                            normalizeSectionNames(sec.sectionNames).some(
                              (s) => s.toLowerCase() === secName.toLowerCase()
                            )
                          ).length
                        : subTab === 'locations'
                          ? locations.filter((loc) =>
                              normalizeSectionNames(loc.sectionNames).some(
                                (s) => s.toLowerCase() === secName.toLowerCase()
                              )
                            ).length
                          : defectDescriptions.filter((desc) =>
                              normalizeSectionNames(desc.sectionNames).some(
                                (s) => s.toLowerCase() === secName.toLowerCase()
                              )
                            ).length;
                const isSelected = catalogSectionFilter.toLowerCase() === secName.toLowerCase();
                return (
                  <button
                    key={secName}
                    type="button"
                    onClick={() => setCatalogSectionFilter(secName)}
                    className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-blue-700 bg-blue-700 text-white'
                        : 'border-slate-200 bg-white text-slate-800 hover:border-blue-300 hover:bg-blue-50/40'
                    }`}
                  >
                    <span>{secName}</span>
                    <span className="font-mono opacity-80">({count})</span>
                  </button>
                );
              })}
            </>
          )}
        </div>
      )}

      {/* MODELS */}
      {subTab === 'models' && (
        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4 sm:px-6">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Models Validation Registry
              </h2>
              {catalogSectionFilter !== 'ALL' &&
                catalogSectionFilter !== '__SHARED__' &&
                sharedModelsCount > 0 && (
                  <p className="mt-0.5 text-xs text-slate-500">
                    Showing models assigned to <strong>{catalogSectionFilter}</strong> (+{' '}
                    {sharedModelsCount} shared all-section models also available).
                  </p>
                )}
            </div>
            {!isSectionUser && (
              <button
                type="button"
                onClick={openNewModel}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Add New Model</span>
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-200">
            {filteredModels.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                {models.length === 0 ? (
                  <>
                    No Models added yet. Click <strong>Add Model</strong> to add one — it will
                    automatically link with matching Parts.
                  </>
                ) : (
                  <>
                    No Models assigned specifically to{' '}
                    <strong>
                      {catalogSectionFilter === '__SHARED__'
                        ? 'Shared (All Sections)'
                        : catalogSectionFilter}
                    </strong>
                    . Click <strong>Add Model</strong> to create one for this section.
                  </>
                )}
              </div>
            ) : (
              filteredModels.map((m) => {
                const mappedParts = parts.filter((p) =>
                  p.compatibleModelIds.includes(m.id)
                );
                const modelSecs = normalizeSectionNames(m.sectionNames);
                return (
                  <div
                    key={m.id}
                    className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:px-6"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900">
                          {m.name}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span
                          className={`text-xs font-semibold ${
                            m.status === 'Active' ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {m.status}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            modelSecs.length > 0
                              ? 'bg-blue-50 text-blue-800 border border-blue-200'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {modelSecs.length > 0 ? modelSecs.join(', ') : 'All Sections'}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-slate-500">
                        {mappedParts.length} mapped compatible parts
                      </div>
                    </div>

                    {!isSectionUser && (
                      <button
                        type="button"
                        onClick={() => {
                          setModelFormError(null);
                          setCustomModalSection('');
                          setModelModalTab('details');
                          setModelDeletePin('');
                          setModelDeleteError(null);
                          setEditingModel({
                            ...m,
                            sectionNames: normalizeSectionNames(m.sectionNames),
                          });
                        }}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>Edit</span>
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      {/* PARTS */}
      {subTab === 'parts' && (
        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4 sm:px-6">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Parts Validation &amp; Model Compatibility
              </h2>
              {catalogSectionFilter !== 'ALL' &&
                catalogSectionFilter !== '__SHARED__' &&
                sharedPartsCount > 0 && (
                  <p className="mt-0.5 text-xs text-slate-500">
                    Showing parts assigned to <strong>{catalogSectionFilter}</strong> (+{' '}
                    {sharedPartsCount} shared all-section parts also available).
                  </p>
                )}
            </div>
            {!isSectionUser && (
              <button
                type="button"
                onClick={openNewPart}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Add New Part</span>
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-200">
            {filteredParts.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                {parts.length === 0 ? (
                  <>
                    No Parts added yet. Click <strong>Add Part</strong> to add one — it will
                    automatically link with matching Models and allow both Rejected &amp; Rework.
                  </>
                ) : (
                  <>
                    No Parts assigned specifically to{' '}
                    <strong>
                      {catalogSectionFilter === '__SHARED__'
                        ? 'Shared (All Sections)'
                        : catalogSectionFilter}
                    </strong>
                    . Click <strong>Add Part</strong> to create one for this section.
                  </>
                )}
              </div>
            ) : (
              filteredParts.map((p) => {
                const modelNames = p.compatibleModelIds
                  .map((id) => models.find((m) => m.id === id)?.name ?? id)
                  .join(', ');
                const partSecs = normalizeSectionNames(p.sectionNames);
                return (
                  <div
                    key={p.id}
                    className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:px-6"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900">
                          {p.name}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span
                          className={`text-xs font-semibold ${
                            p.active ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {p.active ? 'Active' : 'Inactive'}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            partSecs.length > 0
                              ? 'bg-blue-50 text-blue-800 border border-blue-200'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {partSecs.length > 0 ? partSecs.join(', ') : 'All Sections'}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-slate-600">
                        {models.length === 0 ? (
                          <span>Auto-links automatically as Models are added</span>
                        ) : (
                          <>
                            Linked Models:{' '}
                            <span className="font-medium">
                              {modelNames || 'None in selected section(s)'}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {!isSectionUser && (
                      <button
                        type="button"
                        onClick={() => {
                          setPartFormError(null);
                          setCustomModalSection('');
                          setPartModalTab('details');
                          setPartDeletePin('');
                          setPartDeleteError(null);
                          setEditingPart({
                            ...p,
                            sectionNames: normalizeSectionNames(p.sectionNames),
                            allowedDispositions: ['Rejected', 'Rework'],
                          });
                        }}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>Edit</span>
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      {/* RESPONSIBLE SECTIONS */}
      {subTab === 'sections' && (
        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4 sm:px-6">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Responsible Sections Validation Registry
              </h2>
              {!isSectionUser &&
                catalogSectionFilter !== 'ALL' &&
                catalogSectionFilter !== '__SHARED__' &&
                sharedSectionsCount > 0 && (
                  <p className="mt-0.5 text-xs text-slate-500">
                    Showing responsible sections assigned to <strong>{catalogSectionFilter}</strong> (+{' '}
                    {sharedSectionsCount} shared all-section entries also available).
                  </p>
                )}
            </div>
            {!isSectionUser && (
              <button
                type="button"
                onClick={openNewSection}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Add New Section</span>
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-200">
            {filteredSections.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                {sections.length === 0 ? (
                  <>
                    No Responsible Sections added yet. Click <strong>Add Section</strong> to add
                    responsible sections for defect attribution.
                  </>
                ) : (
                  <>
                    No Responsible Sections assigned specifically to{' '}
                    <strong>
                      {catalogSectionFilter === '__SHARED__'
                        ? 'Shared (All Sections)'
                        : catalogSectionFilter}
                    </strong>
                    . Click <strong>Add Section</strong> to create one for this user section.
                  </>
                )}
              </div>
            ) : (
              filteredSections.map((sec) => {
                const secScopes = normalizeSectionNames(sec.sectionNames);
                return (
                  <div
                    key={sec.id}
                    className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:px-6"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">
                        {sec.name}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span
                        className={`text-xs font-semibold ${
                          sec.active ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {sec.active ? 'Active' : 'Inactive'}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                          secScopes.length > 0
                            ? 'border border-blue-200 bg-blue-50 text-blue-800'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {secScopes.length > 0 ? secScopes.join(', ') : 'All Sections'}
                      </span>
                    </div>

                    {!isSectionUser && (
                      <button
                        type="button"
                        onClick={() => {
                          setSectionFormError(null);
                          setCustomModalSection('');
                          setSectionModalTab('details');
                          setSectionDeletePin('');
                          setSectionDeleteError(null);
                          setAlsoDeleteSectionUsers(true);
                          setEditingSection({
                            ...sec,
                            sectionNames: normalizeSectionNames(sec.sectionNames),
                          });
                        }}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>Edit</span>
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      {/* LOCATIONS */}
      {subTab === 'locations' && (
        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4 sm:px-6">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Locations Validation Registry
              </h2>
              {!isSectionUser &&
                catalogSectionFilter !== 'ALL' &&
                catalogSectionFilter !== '__SHARED__' &&
                sharedLocationsCount > 0 && (
                  <p className="mt-0.5 text-xs text-slate-500">
                    Showing locations assigned to <strong>{catalogSectionFilter}</strong> (+{' '}
                    {sharedLocationsCount} shared all-section entries also available).
                  </p>
                )}
            </div>
            {!isSectionUser && onSaveLocation && (
              <button
                type="button"
                onClick={openNewLocation}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Add New Location</span>
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-200">
            {filteredLocations.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 space-y-3">
                <p>
                  {locations.length === 0 ? (
                    <>
                      No Locations added yet. Click <strong>Add New Location</strong> to add inspection
                      locations (e.g. Before, After, Final Test).
                    </>
                  ) : (
                    <>
                      No Locations assigned specifically to{' '}
                      <strong>
                        {catalogSectionFilter === '__SHARED__'
                          ? 'Shared (All Sections)'
                          : catalogSectionFilter}
                      </strong>
                      . Click <strong>Add New Location</strong> to create one for this user section.
                    </>
                  )}
                </p>
                {!isSectionUser && onSaveLocation && (
                  <button
                    type="button"
                    onClick={openNewLocation}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Add New Location</span>
                  </button>
                )}
              </div>
            ) : (
              filteredLocations.map((loc) => {
                const locScopes = normalizeSectionNames(loc.sectionNames);
                return (
                  <div
                    key={loc.id}
                    className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:px-6"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">
                        {loc.name}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span
                        className={`text-xs font-semibold ${
                          loc.active ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {loc.active ? 'Active' : 'Inactive'}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                          locScopes.length > 0
                            ? 'border border-blue-200 bg-blue-50 text-blue-800'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {locScopes.length > 0 ? locScopes.join(', ') : 'All Sections'}
                      </span>
                    </div>

                    {!isSectionUser && onSaveLocation && (
                      <button
                        type="button"
                        onClick={() => {
                          setLocationFormError(null);
                          setCustomModalSection('');
                          setLocationModalTab('details');
                          setLocationDeletePin('');
                          setLocationDeleteError(null);
                          setEditingLocation({
                            ...loc,
                            sectionNames: normalizeSectionNames(loc.sectionNames),
                          });
                        }}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>Edit</span>
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      {/* DEFECT DESCRIPTIONS */}
      {subTab === 'defectDescriptions' && (
        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4 sm:px-6">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Defect Descriptions Validation Registry
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {defectDescriptions.length === 0
                  ? 'Add approved Defect Descriptions below to enforce strict validation on Defect Entry.'
                  : !isSectionUser &&
                      catalogSectionFilter !== 'ALL' &&
                      catalogSectionFilter !== '__SHARED__' &&
                      sharedDefectDescriptionsCount > 0
                    ? `Showing defect descriptions assigned to ${catalogSectionFilter} (+ ${sharedDefectDescriptionsCount} shared all-section entries also available).`
                    : 'Only active, section-matching Defect Descriptions from this registry are allowed on Defect Entry.'}
              </p>
            </div>
            {!isSectionUser && onSaveDefectDescription && (
              <button
                type="button"
                onClick={openNewDefectDescription}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Add Defect Description</span>
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-200">
            {filteredDefectDescriptions.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 space-y-3">
                <p>
                  {defectDescriptions.length === 0 ? (
                    <>
                      No Defect Descriptions added yet. Click{' '}
                      <strong>Add Defect Description</strong> to add approved defect descriptions so
                      Floor Users can search and select them on Defect Entry.
                    </>
                  ) : (
                    <>
                      No Defect Descriptions assigned specifically to{' '}
                      <strong>
                        {catalogSectionFilter === '__SHARED__'
                          ? 'Shared (All Sections)'
                          : catalogSectionFilter}
                      </strong>
                      . Click <strong>Add Defect Description</strong> to create one for this user
                      section.
                    </>
                  )}
                </p>
                {!isSectionUser && onSaveDefectDescription && (
                  <button
                    type="button"
                    onClick={openNewDefectDescription}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Add Defect Description</span>
                  </button>
                )}
              </div>
            ) : (
              filteredDefectDescriptions.map((desc) => {
                const descScopes = normalizeSectionNames(desc.sectionNames);
                return (
                  <div
                    key={desc.id}
                    className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:px-6"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">
                        {desc.name}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span
                        className={`text-xs font-semibold ${
                          desc.active ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {desc.active ? 'Active' : 'Inactive'}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                          descScopes.length > 0
                            ? 'border border-blue-200 bg-blue-50 text-blue-800'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {descScopes.length > 0 ? descScopes.join(', ') : 'All Sections'}
                      </span>
                    </div>

                    {!isSectionUser && onSaveDefectDescription && (
                      <button
                        type="button"
                        onClick={() => {
                          setDefectDescriptionFormError(null);
                          setCustomModalSection('');
                          setDefectDescriptionModalTab('details');
                          setDefectDescriptionDeletePin('');
                          setDefectDescriptionDeleteError(null);
                          setEditingDefectDescription({
                            ...desc,
                            sectionNames: normalizeSectionNames(desc.sectionNames),
                          });
                        }}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>Edit</span>
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      {/* VALIDATION TESTER */}
      {!isSectionUser && subTab === 'tester' && (
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <div className="flex items-center gap-2 border-b border-slate-200 pb-4">
              <FlaskConical className="h-5 w-5 text-blue-700" />
              <h2 className="text-base font-semibold text-slate-900">
                Model, Part &amp; Section Validation Tester
              </h2>
            </div>

            <div className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Date</label>
                <input
                  type="date"
                  value={testDate}
                  onChange={(e) => setTestDate(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Test User Section (Login Account)
                </label>
                <select
                  value={testEntrySection}
                  disabled={isSectionUser}
                  onChange={(e) => setTestEntrySection(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100"
                >
                  {!isSectionUser && <option value="">All / Unrestricted (Main Control)</option>}
                  {availableSections.map((secName) => (
                    <option key={secName} value={secName}>
                      {secName}
                    </option>
                  ))}
                </select>
                {testEntrySection.trim() && (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Line Option for {testEntrySection.trim()}:{' '}
                    <strong>{effectiveTestLineEnabled ? 'Enabled' : 'Disabled'}</strong>
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Test Model
                  </label>
                  <select
                    value={testModelId}
                    onChange={(e) => setTestModelId(e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    {scopedModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.status})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Test Part
                  </label>
                  <select
                    value={testPartId}
                    onChange={(e) => setTestPartId(e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    {scopedParts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.active ? 'Active' : 'Inactive'})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {effectiveTestLineEnabled && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Test Line
                  </label>
                  <select
                    value={testLine}
                    onChange={(e) => setTestLine(e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    {lines.map((ln) => (
                      <option key={ln.id} value={ln.name}>
                        {ln.name} ({ln.active ? 'Active' : 'Inactive'})
                      </option>
                    ))}
                    <option value="Unregistered Line">Unregistered Line</option>
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Test Responsible Section
                </label>
                <select
                  value={testSection}
                  onChange={(e) => setTestSection(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  {sections.map((s) => (
                    <option key={s.id} value={s.name}>
                      {s.name} ({s.active ? 'Active' : 'Inactive'})
                    </option>
                  ))}
                  <option value="Unregistered Section">Unregistered Section</option>
                </select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Location
                  </label>
                  <select
                    value={testStage}
                    onChange={(e) => setTestStage(e.target.value as StageType)}
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    {locations.length > 0 ? (
                      locations.map((loc) => (
                        <option key={loc.id} value={loc.name}>
                          {loc.name} ({loc.active ? 'Active' : 'Inactive'})
                        </option>
                      ))
                    ) : (
                      <>
                        <option value="Before">Before</option>
                        <option value="After">After</option>
                      </>
                    )}
                    <option value="Unregistered Location">Unregistered Location</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Rejected / Rework
                  </label>
                  <select
                    value={testDisposition}
                    onChange={(e) =>
                      setTestDisposition(e.target.value as DispositionType)
                    }
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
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
                    value={testQty}
                    onChange={(e) => setTestQty(e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Defect Description (Validated)
                </label>
                <select
                  value={testReason}
                  onChange={(e) => setTestReason(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  {defectDescriptions.length === 0 && (
                    <option value="">No Defect Descriptions added yet</option>
                  )}
                  {defectDescriptions.map((d) => (
                    <option key={d.id} value={d.name}>
                      {d.name} ({d.active ? 'Active' : 'Inactive'})
                    </option>
                  ))}
                  <option value="Unregistered Defect Description">
                    Unregistered Defect Description
                  </option>
                </select>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-4">
              <h3 className="text-base font-semibold text-slate-900">
                Validation Output
              </h3>
              <span
                className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                  testResult.isValid ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {testResult.isValid ? (
                  <>
                    <ShieldCheck className="h-4 w-4" />
                    <span>PASS</span>
                  </>
                ) : (
                  <>
                    <ShieldAlert className="h-4 w-4" />
                    <span>BLOCKED</span>
                  </>
                )}
              </span>
            </div>

            <div className="mt-4 space-y-3">
              {testResult.issues.length === 0 ? (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700" />
                  <span>
                    Model, Part BOM mapping, Location, Defect Description, and Responsible Section
                    validation passed.
                  </span>
                </div>
              ) : (
                testResult.issues.map((issue, i) => (
                  <div
                    key={i}
                    className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs text-red-900"
                  >
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                    <div>
                      <div className="font-semibold">{issue.ruleName}</div>
                      <p className="mt-0.5">{issue.message}</p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      )}

      {/* LOG AUDIT */}
      {subTab === 'audit' && (
        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-4 sm:px-6">
            <h2 className="text-base font-semibold text-slate-900">
              Validation Audit ({auditViolationCount} Issues)
            </h2>
          </div>

          <div className="divide-y divide-slate-200">
            {auditRows.map(({ note, model, part, result }) => (
              <div
                key={note.id}
                className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"
              >
                <div>
                  <div className="text-xs font-semibold text-slate-900">
                    <span className="font-mono">{note.inspectionDate}</span> ·{' '}
                    {model?.name ?? note.modelId} · {part?.name ?? note.partId} ·{' '}
                    {note.responsibleSection}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {note.disposition} ({note.affectedQty}) — {note.dispositionReason}
                  </p>
                  {!result.isValid && (
                    <p className="mt-1 text-xs text-red-700">
                      {result.issues.map((i) => i.message).join(' | ')}
                    </p>
                  )}
                </div>

                <div className="shrink-0 text-xs font-semibold">
                  {result.isValid ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700">
                      <CheckCircle2 className="h-4 w-4" />
                      <span>Valid</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-red-700">
                      <XCircle className="h-4 w-4" />
                      <span>Invalid</span>
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* MODEL MODAL */}
      {!isSectionUser && editingModel && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={modelModalTab === 'delete' ? (e) => e.preventDefault() : handleSaveModelForm}
            className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-5 sm:rounded-xl sm:p-6"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">Model Rule</h3>
              <button
                type="button"
                onClick={() => setEditingModel(null)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {models.some((m) => m.id === editingModel.id) && (
              <div className="mt-3 flex rounded-lg border border-slate-200 bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setModelModalTab('details')}
                  className={`flex-1 min-h-[36px] rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    modelModalTab === 'details' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Details
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setModelModalTab('delete');
                    setModelDeletePin('');
                    setModelDeleteError(null);
                  }}
                  className={`flex-1 min-h-[36px] rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    modelModalTab === 'delete' ? 'bg-red-600 text-white shadow-xs' : 'text-slate-600 hover:text-red-700'
                  }`}
                >
                  Delete Model
                </button>
              </div>
            )}

            {modelFormError && modelModalTab === 'details' && (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                {modelFormError}
              </div>
            )}

            {modelModalTab === 'delete' ? (
              <div className="mt-4 space-y-4">
                <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-900 space-y-2">
                  <div className="flex items-center gap-2 font-semibold">
                    <ShieldAlert className="h-4 w-4 text-red-700 shrink-0" />
                    <span>Confirm Model Deletion</span>
                  </div>
                  <p>
                    Are you sure you want to delete model <strong>{editingModel.name}</strong>? This action cannot be undone.
                  </p>
                </div>

                {pinEnabled && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      4-Digit Security PIN
                    </label>
                    <input
                      type="password"
                      maxLength={4}
                      value={modelDeletePin}
                      onChange={(e) => {
                        setModelDeletePin(e.target.value);
                        setModelDeleteError(null);
                      }}
                      placeholder="Enter 4-digit PIN..."
                      className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 font-mono tracking-widest"
                    />
                    {modelDeleteError && (
                      <p className="mt-1 text-xs text-red-700 font-medium">{modelDeleteError}</p>
                    )}
                  </div>
                )}

                <div className="mt-6 flex justify-end gap-2 border-t border-slate-200 pt-4">
                  <button
                    type="button"
                    onClick={() => setEditingModel(null)}
                    className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (pinEnabled && modelDeletePin.trim() !== editDeletePin) {
                        setModelDeleteError('Incorrect 4-digit PIN.');
                        return;
                      }
                      if (onDeleteModel) {
                        onDeleteModel(editingModel.id);
                      }
                      setEditingModel(null);
                    }}
                    className="min-h-[44px] rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 cursor-pointer"
                  >
                    Delete Model
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="mt-4 space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Model Name
                    </label>
                    <input
                      type="text"
                      required
                      value={editingModel.name}
                      onChange={(e) =>
                        setEditingModel({ ...editingModel, name: e.target.value })
                      }
                      placeholder="Passion 56"
                      className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Status
                    </label>
                    <select
                      value={editingModel.status}
                      onChange={(e) =>
                        setEditingModel({
                          ...editingModel,
                          status: e.target.value as ModelStatus,
                        })
                      }
                      className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="Active">Active</option>
                      <option value="Discontinued">Discontinued (Blocked)</option>
                    </select>
                  </div>

                  {/* Section Assignment for Model */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-800">
                        Section Assignment
                      </span>
                      <span className="text-[11px] font-medium text-slate-500">
                        {normalizeSectionNames(editingModel.sectionNames).length === 0
                          ? 'Shared (All Sections)'
                          : `${normalizeSectionNames(editingModel.sectionNames).length} selected`}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingModel({ ...editingModel, sectionNames: [] })}
                        className={`min-h-[38px] rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          normalizeSectionNames(editingModel.sectionNames).length === 0
                            ? 'border-[#0b1f3b] bg-[#0b1f3b] text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        All Sections (Shared)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const cur = normalizeSectionNames(editingModel.sectionNames);
                          if (cur.length === 0) {
                            const fallbackSec = availableSections[0] || activeSection.trim() || 'TQC';
                            setEditingModel({ ...editingModel, sectionNames: [fallbackSec] });
                          }
                        }}
                        className={`min-h-[38px] rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          normalizeSectionNames(editingModel.sectionNames).length > 0
                            ? 'border-blue-700 bg-blue-700 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        Specific Section(s)
                      </button>
                    </div>

                    {(() => {
                      const selectedSet = new Set(
                        normalizeSectionNames(editingModel.sectionNames).map((s) => s.toLowerCase())
                      );
                      const chipList = Array.from(
                        new Set([...availableSections, ...normalizeSectionNames(editingModel.sectionNames)])
                      );
                      return (
                        <>
                          {chipList.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {chipList.map((sec) => {
                                const active = selectedSet.has(sec.toLowerCase());
                                return (
                                  <button
                                    key={sec}
                                    type="button"
                                    onClick={() => {
                                      const cur = normalizeSectionNames(editingModel.sectionNames);
                                      const next = active
                                        ? cur.filter((x) => x.toLowerCase() !== sec.toLowerCase())
                                        : [...cur, sec];
                                      setEditingModel({ ...editingModel, sectionNames: next });
                                    }}
                                    className={`min-h-[34px] rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                                      active
                                        ? 'border-blue-700 bg-blue-50 text-blue-900'
                                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                                    }`}
                                  >
                                    {active ? '✓ ' : ''}
                                    {sec}
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          <div className="flex items-center gap-1.5 pt-1">
                            <input
                              type="text"
                              value={customModalSection}
                              onChange={(e) => setCustomModalSection(e.target.value)}
                              placeholder="Add section name (e.g. Winding)..."
                              className="min-h-[36px] flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const clean = customModalSection.trim();
                                if (!clean) return;
                                const cur = normalizeSectionNames(editingModel.sectionNames);
                                setEditingModel({
                                  ...editingModel,
                                  sectionNames: normalizeSectionNames([...cur, clean]),
                                });
                                setCustomModalSection('');
                              }}
                              className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
                            >
                              Add
                            </button>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </div>

                <div className="mt-6 flex justify-end gap-2 border-t border-slate-200 pt-4">
                  <button
                    type="button"
                    onClick={() => setEditingModel(null)}
                    className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="min-h-[44px] rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 cursor-pointer"
                  >
                    Save Model
                  </button>
                </div>
              </>
            )}
          </form>
        </div>
      )}

      {/* PART MODAL */}
      {!isSectionUser && editingPart && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSavePartForm}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-5 sm:rounded-xl sm:p-6"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">Part Rule</h3>
              <button
                type="button"
                onClick={() => setEditingPart(null)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {partFormError && (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                {partFormError}
              </div>
            )}

            <div className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Part Name
                </label>
                <input
                  type="text"
                  required
                  value={editingPart.name}
                  onChange={(e) =>
                    setEditingPart({ ...editingPart, name: e.target.value })
                  }
                  placeholder="Rotor"
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              {/* Section Assignment for Part */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800">
                    Section Assignment
                  </span>
                  <span className="text-[11px] font-medium text-slate-500">
                    {normalizeSectionNames(editingPart.sectionNames).length === 0
                      ? 'Shared (All Sections)'
                      : `${normalizeSectionNames(editingPart.sectionNames).length} selected`}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEditingPart({ ...editingPart, sectionNames: [] })}
                    className={`min-h-[38px] rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      normalizeSectionNames(editingPart.sectionNames).length === 0
                        ? 'border-[#0b1f3b] bg-[#0b1f3b] text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    All Sections (Shared)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const cur = normalizeSectionNames(editingPart.sectionNames);
                      if (cur.length === 0) {
                        const fallbackSec = availableSections[0] || activeSection.trim() || 'TQC';
                        setEditingPart({ ...editingPart, sectionNames: [fallbackSec] });
                      }
                    }}
                    className={`min-h-[38px] rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      normalizeSectionNames(editingPart.sectionNames).length > 0
                        ? 'border-blue-700 bg-blue-700 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Specific Section(s)
                  </button>
                </div>

                {(() => {
                  const selectedSet = new Set(
                    normalizeSectionNames(editingPart.sectionNames).map((s) => s.toLowerCase())
                  );
                  const chipList = Array.from(
                    new Set([...availableSections, ...normalizeSectionNames(editingPart.sectionNames)])
                  );
                  return (
                    <>
                      {chipList.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {chipList.map((sec) => {
                            const active = selectedSet.has(sec.toLowerCase());
                            return (
                              <button
                                key={sec}
                                type="button"
                                onClick={() => {
                                  const cur = normalizeSectionNames(editingPart.sectionNames);
                                  const next = active
                                    ? cur.filter((x) => x.toLowerCase() !== sec.toLowerCase())
                                    : [...cur, sec];
                                  setEditingPart({ ...editingPart, sectionNames: next });
                                }}
                                className={`min-h-[34px] rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                                  active
                                    ? 'border-blue-700 bg-blue-50 text-blue-900'
                                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                                }`}
                              >
                                {active ? '✓ ' : ''}
                                {sec}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      <div className="flex items-center gap-1.5 pt-1">
                        <input
                          type="text"
                          value={customModalSection}
                          onChange={(e) => setCustomModalSection(e.target.value)}
                          placeholder="Add section name (e.g. Winding)..."
                          className="min-h-[36px] flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const clean = customModalSection.trim();
                            if (!clean) return;
                            const cur = normalizeSectionNames(editingPart.sectionNames);
                            setEditingPart({
                              ...editingPart,
                              sectionNames: normalizeSectionNames([...cur, clean]),
                            });
                            setCustomModalSection('');
                          }}
                          className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
                        >
                          Add
                        </button>
                      </div>
                    </>
                  );
                })()}
              </div>

              <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-3 text-xs text-blue-900">
                Automatically links with{' '}
                <strong>
                  {
                    models.filter((m) =>
                      sectionsOverlap(m.sectionNames, editingPart.sectionNames)
                    ).length
                  }
                </strong>{' '}
                matching Models in the selected Section(s) and supports both{' '}
                <strong>Rejected</strong> and <strong>Rework</strong>.
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingPart.active}
                  onChange={(e) =>
                    setEditingPart({ ...editingPart, active: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-slate-300 text-blue-700"
                />
                <span>Part is Active</span>
              </label>
            </div>

            <div className="mt-6 flex justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setEditingPart(null)}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[44px] rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 cursor-pointer"
              >
                Save Part
              </button>
            </div>
          </form>
        </div>
      )}

      {/* RESPONSIBLE SECTION MODAL */}
      {!isSectionUser && editingSection && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveSectionForm}
            className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-5 sm:rounded-xl sm:p-6"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">
                Responsible Section Rule
              </h3>
              <button
                type="button"
                onClick={() => setEditingSection(null)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {sectionFormError && (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                {sectionFormError}
              </div>
            )}

            <div className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Responsible Section Name
                </label>
                <input
                  type="text"
                  required
                  value={editingSection.name}
                  onChange={(e) =>
                    setEditingSection({ ...editingSection, name: e.target.value })
                  }
                  placeholder="Buffing"
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              {/* User Section Assignment for Responsible Section */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800">
                    User Section Assignment
                  </span>
                  <span className="text-[11px] font-medium text-slate-500">
                    {normalizeSectionNames(editingSection.sectionNames).length === 0
                      ? 'Shared (All Sections)'
                      : `${normalizeSectionNames(editingSection.sectionNames).length} selected`}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEditingSection({ ...editingSection, sectionNames: [] })}
                    className={`min-h-[38px] rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      normalizeSectionNames(editingSection.sectionNames).length === 0
                        ? 'border-[#0b1f3b] bg-[#0b1f3b] text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    All Sections (Shared)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const cur = normalizeSectionNames(editingSection.sectionNames);
                      if (cur.length === 0) {
                        const fallbackSec = availableSections[0] || activeSection.trim() || 'TQC';
                        setEditingSection({ ...editingSection, sectionNames: [fallbackSec] });
                      }
                    }}
                    className={`min-h-[38px] rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      normalizeSectionNames(editingSection.sectionNames).length > 0
                        ? 'border-blue-700 bg-blue-700 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Specific Section(s)
                  </button>
                </div>

                {(() => {
                  const selectedSet = new Set(
                    normalizeSectionNames(editingSection.sectionNames).map((s) => s.toLowerCase())
                  );
                  const chipList = Array.from(
                    new Set([...availableSections, ...normalizeSectionNames(editingSection.sectionNames)])
                  );
                  return (
                    <>
                      {chipList.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {chipList.map((sec) => {
                            const active = selectedSet.has(sec.toLowerCase());
                            return (
                              <button
                                key={sec}
                                type="button"
                                onClick={() => {
                                  const cur = normalizeSectionNames(editingSection.sectionNames);
                                  const next = active
                                    ? cur.filter((x) => x.toLowerCase() !== sec.toLowerCase())
                                    : [...cur, sec];
                                  setEditingSection({ ...editingSection, sectionNames: next });
                                }}
                                className={`min-h-[34px] rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                                  active
                                    ? 'border-blue-700 bg-blue-50 text-blue-900'
                                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                                }`}
                              >
                                {active ? '✓ ' : ''}
                                {sec}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      <div className="flex items-center gap-1.5 pt-1">
                        <input
                          type="text"
                          value={customModalSection}
                          onChange={(e) => setCustomModalSection(e.target.value)}
                          placeholder="Add user section name (e.g. Winding)..."
                          className="min-h-[36px] flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const clean = customModalSection.trim();
                            if (!clean) return;
                            const cur = normalizeSectionNames(editingSection.sectionNames);
                            setEditingSection({
                              ...editingSection,
                              sectionNames: normalizeSectionNames([...cur, clean]),
                            });
                            setCustomModalSection('');
                          }}
                          className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
                        >
                          Add
                        </button>
                      </div>
                    </>
                  );
                })()}
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingSection.active}
                  onChange={(e) =>
                    setEditingSection({
                      ...editingSection,
                      active: e.target.checked,
                    })
                  }
                  className="h-4 w-4 rounded border-slate-300 text-blue-700"
                />
                <span>Responsible Section is Active</span>
              </label>
            </div>

            <div className="mt-6 flex justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setEditingSection(null)}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[44px] rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 cursor-pointer"
              >
                Save Section
              </button>
            </div>
          </form>
        </div>
      )}

      {/* LOCATION MODAL */}
      {!isSectionUser && editingLocation && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={locationModalTab === 'delete' ? (e) => e.preventDefault() : handleSaveLocationForm}
            className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-5 sm:rounded-xl sm:p-6"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">
                Location Rule
              </h3>
              <button
                type="button"
                onClick={() => setEditingLocation(null)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {locations.some((l) => l.id === editingLocation.id) && (
              <div className="mt-3 flex rounded-lg border border-slate-200 bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setLocationModalTab('details')}
                  className={`flex-1 min-h-[36px] rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    locationModalTab === 'details' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Details
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLocationModalTab('delete');
                    setLocationDeletePin('');
                    setLocationDeleteError(null);
                  }}
                  className={`flex-1 min-h-[36px] rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    locationModalTab === 'delete' ? 'bg-red-600 text-white shadow-xs' : 'text-slate-600 hover:text-red-700'
                  }`}
                >
                  Delete Location
                </button>
              </div>
            )}

            {locationFormError && locationModalTab === 'details' && (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                {locationFormError}
              </div>
            )}

            {locationModalTab === 'delete' ? (
              <div className="mt-4 space-y-4">
                <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-900 space-y-2">
                  <div className="flex items-center gap-2 font-semibold">
                    <ShieldAlert className="h-4 w-4 text-red-700 shrink-0" />
                    <span>Confirm Location Deletion</span>
                  </div>
                  <p>
                    Are you sure you want to delete location <strong>{editingLocation.name}</strong>? This action cannot be undone.
                  </p>
                </div>

                {pinEnabled && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      4-Digit Security PIN
                    </label>
                    <input
                      type="password"
                      maxLength={4}
                      value={locationDeletePin}
                      onChange={(e) => {
                        setLocationDeletePin(e.target.value);
                        setLocationDeleteError(null);
                      }}
                      placeholder="Enter 4-digit PIN..."
                      className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 font-mono tracking-widest"
                    />
                    {locationDeleteError && (
                      <p className="mt-1 text-xs text-red-700 font-medium">{locationDeleteError}</p>
                    )}
                  </div>
                )}

                <div className="mt-6 flex justify-end gap-2 border-t border-slate-200 pt-4">
                  <button
                    type="button"
                    onClick={() => setEditingLocation(null)}
                    className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (pinEnabled && locationDeletePin.trim() !== editDeletePin) {
                        setLocationDeleteError('Incorrect 4-digit PIN.');
                        return;
                      }
                      if (onDeleteLocation) {
                        onDeleteLocation(editingLocation.id);
                      }
                      setEditingLocation(null);
                    }}
                    className="min-h-[44px] rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 cursor-pointer"
                  >
                    Delete Location
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="mt-4 space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Location Name
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      value={editingLocation.name}
                      onChange={(e) =>
                        setEditingLocation({ ...editingLocation, name: e.target.value })
                      }
                      placeholder="e.g. Before, After, Final Test"
                      className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>

                  {/* User Section Assignment for Location */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-800">
                        User Section Assignment
                      </span>
                      <span className="text-[11px] font-medium text-slate-500">
                        {normalizeSectionNames(editingLocation.sectionNames).length === 0
                          ? 'Shared (All Sections)'
                          : `${normalizeSectionNames(editingLocation.sectionNames).length} selected`}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingLocation({ ...editingLocation, sectionNames: [] })}
                        className={`min-h-[38px] rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          normalizeSectionNames(editingLocation.sectionNames).length === 0
                            ? 'border-[#0b1f3b] bg-[#0b1f3b] text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        All Sections (Shared)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const cur = normalizeSectionNames(editingLocation.sectionNames);
                          if (cur.length === 0) {
                            const fallbackSec = availableSections[0] || activeSection.trim() || 'TQC';
                            setEditingLocation({ ...editingLocation, sectionNames: [fallbackSec] });
                          }
                        }}
                        className={`min-h-[38px] rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          normalizeSectionNames(editingLocation.sectionNames).length > 0
                            ? 'border-blue-700 bg-blue-700 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        Specific Section(s)
                      </button>
                    </div>

                    {(() => {
                      const selectedSet = new Set(
                        normalizeSectionNames(editingLocation.sectionNames).map((s) => s.toLowerCase())
                      );
                      const chipList = Array.from(
                        new Set([...availableSections, ...normalizeSectionNames(editingLocation.sectionNames)])
                      );
                      return (
                        <>
                          {chipList.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {chipList.map((sec) => {
                                const active = selectedSet.has(sec.toLowerCase());
                                return (
                                  <button
                                    key={sec}
                                    type="button"
                                    onClick={() => {
                                      const cur = normalizeSectionNames(editingLocation.sectionNames);
                                      const next = active
                                        ? cur.filter((x) => x.toLowerCase() !== sec.toLowerCase())
                                        : [...cur, sec];
                                      setEditingLocation({ ...editingLocation, sectionNames: next });
                                    }}
                                    className={`min-h-[34px] rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                                      active
                                        ? 'border-blue-700 bg-blue-50 text-blue-900'
                                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                                    }`}
                                  >
                                    {active ? '✓ ' : ''}
                                    {sec}
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          <div className="flex items-center gap-1.5 pt-1">
                            <input
                              type="text"
                              value={customModalSection}
                              onChange={(e) => setCustomModalSection(e.target.value)}
                              placeholder="Add user section name (e.g. Winding)..."
                              className="min-h-[36px] flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const clean = customModalSection.trim();
                                if (!clean) return;
                                const cur = normalizeSectionNames(editingLocation.sectionNames);
                                setEditingLocation({
                                  ...editingLocation,
                                  sectionNames: normalizeSectionNames([...cur, clean]),
                                });
                                setCustomModalSection('');
                              }}
                              className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
                            >
                              Add
                            </button>
                          </div>
                        </>
                      );
                    })()}
                  </div>

                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editingLocation.active}
                      onChange={(e) =>
                        setEditingLocation({
                          ...editingLocation,
                          active: e.target.checked,
                        })
                      }
                      className="h-4 w-4 rounded border-slate-300 text-blue-700"
                    />
                    <span>Location is Active</span>
                  </label>
                </div>

                <div className="mt-6 flex justify-end gap-2 border-t border-slate-200 pt-4">
                  <button
                    type="button"
                    onClick={() => setEditingLocation(null)}
                    className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="min-h-[44px] rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 cursor-pointer"
                  >
                    Save Location
                  </button>
                </div>
              </>
            )}
          </form>
        </div>
      )}

      {/* DEFECT DESCRIPTION MODAL */}
      {!isSectionUser && editingDefectDescription && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={
              defectDescriptionModalTab === 'delete'
                ? (e) => e.preventDefault()
                : handleSaveDefectDescriptionForm
            }
            className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-5 sm:rounded-xl sm:p-6"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">
                Defect Description Rule
              </h3>
              <button
                type="button"
                onClick={() => setEditingDefectDescription(null)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {defectDescriptions.some((d) => d.id === editingDefectDescription.id) && (
              <div className="mt-3 flex rounded-lg border border-slate-200 bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setDefectDescriptionModalTab('details')}
                  className={`flex-1 min-h-[36px] rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    defectDescriptionModalTab === 'details'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Details
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDefectDescriptionModalTab('delete');
                    setDefectDescriptionDeletePin('');
                    setDefectDescriptionDeleteError(null);
                  }}
                  className={`flex-1 min-h-[36px] rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    defectDescriptionModalTab === 'delete'
                      ? 'bg-red-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-red-700'
                  }`}
                >
                  Delete Description
                </button>
              </div>
            )}

            {defectDescriptionFormError && defectDescriptionModalTab === 'details' && (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                {defectDescriptionFormError}
              </div>
            )}

            {defectDescriptionModalTab === 'delete' ? (
              <div className="mt-4 space-y-4">
                <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-900 space-y-2">
                  <div className="flex items-center gap-2 font-semibold">
                    <ShieldAlert className="h-4 w-4 text-red-700 shrink-0" />
                    <span>Confirm Defect Description Deletion</span>
                  </div>
                  <p>
                    Are you sure you want to delete{' '}
                    <strong>{editingDefectDescription.name}</strong>? This action cannot be undone.
                  </p>
                </div>

                {pinEnabled && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      4-Digit Security PIN
                    </label>
                    <input
                      type="password"
                      maxLength={4}
                      value={defectDescriptionDeletePin}
                      onChange={(e) => {
                        setDefectDescriptionDeletePin(e.target.value);
                        setDefectDescriptionDeleteError(null);
                      }}
                      placeholder="Enter 4-digit PIN..."
                      className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 font-mono tracking-widest"
                    />
                    {defectDescriptionDeleteError && (
                      <p className="mt-1 text-xs text-red-700 font-medium">
                        {defectDescriptionDeleteError}
                      </p>
                    )}
                  </div>
                )}

                <div className="mt-6 flex justify-end gap-2 border-t border-slate-200 pt-4">
                  <button
                    type="button"
                    onClick={() => setEditingDefectDescription(null)}
                    className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (pinEnabled && defectDescriptionDeletePin.trim() !== editDeletePin) {
                        setDefectDescriptionDeleteError('Incorrect 4-digit PIN.');
                        return;
                      }
                      if (onDeleteDefectDescription) {
                        onDeleteDefectDescription(editingDefectDescription.id);
                      }
                      setEditingDefectDescription(null);
                    }}
                    className="min-h-[44px] rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 cursor-pointer"
                  >
                    Delete Description
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="mt-4 space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Defect Description
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={500}
                      value={editingDefectDescription.name}
                      onChange={(e) =>
                        setEditingDefectDescription({
                          ...editingDefectDescription,
                          name: e.target.value,
                        })
                      }
                      placeholder="e.g. Scratch on Blade, Winding Short, Unbalanced"
                      className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>

                  {/* User Section Assignment for Defect Description */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-800">
                        User Section Assignment
                      </span>
                      <span className="text-[11px] font-medium text-slate-500">
                        {normalizeSectionNames(editingDefectDescription.sectionNames).length === 0
                          ? 'Shared (All Sections)'
                          : `${normalizeSectionNames(editingDefectDescription.sectionNames).length} selected`}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setEditingDefectDescription({
                            ...editingDefectDescription,
                            sectionNames: [],
                          })
                        }
                        className={`min-h-[38px] rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          normalizeSectionNames(editingDefectDescription.sectionNames).length === 0
                            ? 'border-[#0b1f3b] bg-[#0b1f3b] text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        All Sections (Shared)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const cur = normalizeSectionNames(editingDefectDescription.sectionNames);
                          if (cur.length === 0) {
                            const fallbackSec =
                              availableSections[0] || activeSection.trim() || 'TQC';
                            setEditingDefectDescription({
                              ...editingDefectDescription,
                              sectionNames: [fallbackSec],
                            });
                          }
                        }}
                        className={`min-h-[38px] rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          normalizeSectionNames(editingDefectDescription.sectionNames).length > 0
                            ? 'border-blue-700 bg-blue-700 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        Specific Section(s)
                      </button>
                    </div>

                    {(() => {
                      const selectedSet = new Set(
                        normalizeSectionNames(editingDefectDescription.sectionNames).map((s) =>
                          s.toLowerCase()
                        )
                      );
                      const chipList = Array.from(
                        new Set([
                          ...availableSections,
                          ...normalizeSectionNames(editingDefectDescription.sectionNames),
                        ])
                      );
                      return (
                        <>
                          {chipList.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {chipList.map((sec) => {
                                const active = selectedSet.has(sec.toLowerCase());
                                return (
                                  <button
                                    key={sec}
                                    type="button"
                                    onClick={() => {
                                      const cur = normalizeSectionNames(
                                        editingDefectDescription.sectionNames
                                      );
                                      const next = active
                                        ? cur.filter(
                                            (x) => x.toLowerCase() !== sec.toLowerCase()
                                          )
                                        : [...cur, sec];
                                      setEditingDefectDescription({
                                        ...editingDefectDescription,
                                        sectionNames: next,
                                      });
                                    }}
                                    className={`min-h-[34px] rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                                      active
                                        ? 'border-blue-700 bg-blue-50 text-blue-900'
                                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                                    }`}
                                  >
                                    {active ? '✓ ' : ''}
                                    {sec}
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          <div className="flex items-center gap-1.5 pt-1">
                            <input
                              type="text"
                              value={customModalSection}
                              onChange={(e) => setCustomModalSection(e.target.value)}
                              placeholder="Add user section name (e.g. Winding)..."
                              className="min-h-[36px] flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const clean = customModalSection.trim();
                                if (!clean) return;
                                const cur = normalizeSectionNames(
                                  editingDefectDescription.sectionNames
                                );
                                setEditingDefectDescription({
                                  ...editingDefectDescription,
                                  sectionNames: normalizeSectionNames([...cur, clean]),
                                });
                                setCustomModalSection('');
                              }}
                              className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
                            >
                              Add
                            </button>
                          </div>
                        </>
                      );
                    })()}
                  </div>

                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editingDefectDescription.active}
                      onChange={(e) =>
                        setEditingDefectDescription({
                          ...editingDefectDescription,
                          active: e.target.checked,
                        })
                      }
                      className="h-4 w-4 rounded border-slate-300 text-blue-700"
                    />
                    <span>Defect Description is Active</span>
                  </label>
                </div>

                <div className="mt-6 flex justify-end gap-2 border-t border-slate-200 pt-4">
                  <button
                    type="button"
                    onClick={() => setEditingDefectDescription(null)}
                    className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="min-h-[44px] rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 cursor-pointer"
                  >
                    Save Defect Description
                  </button>
                </div>
              </>
            )}
          </form>
        </div>
      )}
    </div>
  );
};
