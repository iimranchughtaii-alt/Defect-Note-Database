import React, { useMemo, useState } from 'react';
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
  DefectNote,
  DispositionType,
  ModelStatus,
  PartSpec,
  ProductModel,
  ProductionLineSpec,
  ResponsibleSectionSpec,
  StageType,
} from '../types/qc';
import { auditSavedNote, validateDefectEntry } from '../utils/validation';

interface ValidationCatalogViewProps {
  models: ProductModel[];
  parts: PartSpec[];
  sections: ResponsibleSectionSpec[];
  lines: ProductionLineSpec[];
  lineEnabled?: boolean;
  notes: DefectNote[];
  validationLockEnabled: boolean;
  validationPassword: string;
  isUnlocked: boolean;
  onUnlock: () => void;
  onLock: () => void;
  onSaveModel: (model: ProductModel) => void;
  onSavePart: (part: PartSpec) => void;
  onSaveSection: (section: ResponsibleSectionSpec) => void;
}

type SubTab = 'models' | 'parts' | 'sections' | 'tester' | 'audit';

export const ValidationCatalogView: React.FC<ValidationCatalogViewProps> = ({
  models,
  parts,
  sections,
  lines,
  lineEnabled = true,
  notes,
  validationLockEnabled,
  validationPassword,
  isUnlocked,
  onUnlock,
  onLock,
  onSaveModel,
  onSavePart,
  onSaveSection,
}) => {
  const [subTab, setSubTab] = useState<SubTab>('models');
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

  // Live Validation Tester
  const [testDate, setTestDate] = useState<string>(
    new Date().toISOString().slice(0, 10)
  );
  const [testLine, setTestLine] = useState<string>(lines[0]?.name ?? '');
  const [testModelId, setTestModelId] = useState<string>(models[0]?.id ?? '');
  const [testPartId, setTestPartId] = useState<string>(parts[0]?.id ?? '');
  const [testSection, setTestSection] = useState<string>(
    sections[0]?.name ?? ''
  );
  const [testStage, setTestStage] = useState<StageType>('Before');
  const [testDisposition, setTestDisposition] =
    useState<DispositionType>('Rejected');
  const [testQty, setTestQty] = useState<string>('2');
  const [testReason, setTestReason] = useState<string>(
    'Manual validation test reason'
  );

  const testResult = useMemo(
    () =>
      validateDefectEntry(
        {
          inspectionDate: testDate,
          ...(lineEnabled ? { line: testLine } : {}),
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
        lineEnabled
      ),
    [
      testDate,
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
      lineEnabled,
    ]
  );

  const auditRows = useMemo(() => {
    const modelMap = new Map(models.map((m) => [m.id, m]));
    const partMap = new Map(parts.map((p) => [p.id, p]));
    return notes.map((note) => ({
      note,
      model: modelMap.get(note.modelId),
      part: partMap.get(note.partId),
      result: auditSavedNote(note, models, parts, sections, lines, lineEnabled),
    }));
  }, [notes, models, parts, sections, lines, lineEnabled]);

  const auditViolationCount = useMemo(
    () => auditRows.filter((r) => !r.result.isValid).length,
    [auditRows]
  );

  const openNewModel = () => {
    setModelFormError(null);
    setEditingModel({
      id: `mdl-${Date.now().toString().slice(-5)}`,
      name: '',
      status: 'Active',
      updatedAt: new Date().toISOString(),
    });
  };

  const handleSaveModelForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingModel) return;

    const name = editingModel.name.trim();
    if (!name) {
      setModelFormError('Model Name is required.');
      return;
    }
    const duplicate = models.find(
      (m) => m.name.toLowerCase() === name.toLowerCase() && m.id !== editingModel.id
    );
    if (duplicate) {
      setModelFormError(`Model "${name}" already exists.`);
      return;
    }

    onSaveModel({
      ...editingModel,
      name,
      updatedAt: new Date().toISOString(),
    });
    setEditingModel(null);
  };

  const openNewPart = () => {
    setPartFormError(null);
    setEditingPart({
      id: `prt-${Date.now().toString().slice(-5)}`,
      name: '',
      compatibleModelIds: models.map((m) => m.id),
      allowedDispositions: ['Rejected', 'Rework'],
      active: true,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleSavePartForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPart) return;

    const name = editingPart.name.trim();
    if (!name) {
      setPartFormError('Part Name is required.');
      return;
    }
    const duplicate = parts.find(
      (p) => p.name.toLowerCase() === name.toLowerCase() && p.id !== editingPart.id
    );
    if (duplicate) {
      setPartFormError(`Part "${name}" already exists.`);
      return;
    }

    onSavePart({
      ...editingPart,
      name,
      compatibleModelIds: models.map((m) => m.id),
      allowedDispositions: ['Rejected', 'Rework'],
      updatedAt: new Date().toISOString(),
    });
    setEditingPart(null);
  };

  const openNewSection = () => {
    setSectionFormError(null);
    setEditingSection({
      id: `sec-${Date.now().toString().slice(-5)}`,
      name: '',
      active: true,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleSaveSectionForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSection) return;

    const name = editingSection.name.trim();
    if (!name) {
      setSectionFormError('Responsible Section Name is required.');
      return;
    }
    const duplicateName = sections.find(
      (s) => s.name.toLowerCase() === name.toLowerCase() && s.id !== editingSection.id
    );
    if (duplicateName) {
      setSectionFormError(`Responsible Section "${name}" already exists.`);
      return;
    }

    onSaveSection({
      ...editingSection,
      name,
      updatedAt: new Date().toISOString(),
    });
    setEditingSection(null);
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

  if (validationLockEnabled && !isUnlocked) {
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
                Enter your security password to manage Models, Parts, and Sections.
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
            Models ({models.length})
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
            Parts ({parts.length})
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
            Responsible Sections ({sections.length})
          </button>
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
        </div>
      </div>

      {/* MODELS */}
      {subTab === 'models' && (
        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-4 sm:px-6">
            <h2 className="text-base font-semibold text-slate-900">
              Models Validation Registry
            </h2>
          </div>

          <div className="divide-y divide-slate-200">
            {models.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No Models added yet. Click <strong>Add Model</strong> to add one — it will
                automatically link with all Parts.
              </div>
            ) : (
              models.map((m) => {
                const mappedParts = parts.filter((p) =>
                  p.compatibleModelIds.includes(m.id)
                );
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
                    </div>
                    <div className="mt-1 text-xs text-slate-500">
                      {mappedParts.length} mapped compatible parts
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setModelFormError(null);
                      setEditingModel({ ...m });
                    }}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>Edit</span>
                  </button>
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
          <div className="border-b border-slate-200 px-5 py-4 sm:px-6">
            <h2 className="text-base font-semibold text-slate-900">
              Parts Validation &amp; Model Compatibility
            </h2>
          </div>

          <div className="divide-y divide-slate-200">
            {parts.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No Parts added yet. Click <strong>Add Part</strong> to add one — it will
                automatically link with all Models and allow both Rejected &amp; Rework.
              </div>
            ) : (
              parts.map((p) => {
                const modelNames = p.compatibleModelIds
                  .map((id) => models.find((m) => m.id === id)?.name ?? id)
                  .join(', ');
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
                      </div>
                      <div className="mt-1 text-xs text-slate-600">
                        {models.length === 0 ? (
                          <span>Auto-links automatically as Models are added</span>
                        ) : (
                          <>
                            Linked Models: <span className="font-medium">{modelNames || 'All'}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setPartFormError(null);
                        setEditingPart({
                          ...p,
                          compatibleModelIds: models.map((m) => m.id),
                          allowedDispositions: ['Rejected', 'Rework'],
                        });
                      }}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span>Edit</span>
                    </button>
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
          <div className="border-b border-slate-200 px-5 py-4 sm:px-6">
            <h2 className="text-base font-semibold text-slate-900">
              Responsible Sections Validation Registry
            </h2>
          </div>

          <div className="divide-y divide-slate-200">
            {sections.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No Responsible Sections added yet. You can write a Section Name directly on the
                Defect Notes screen or add preset Sections here.
              </div>
            ) : (
              sections.map((sec) => (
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
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setSectionFormError(null);
                      setEditingSection({ ...sec });
                    }}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>Edit</span>
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {/* VALIDATION TESTER */}
      {subTab === 'tester' && (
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
                    {models.map((m) => (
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
                    {parts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.active ? 'Active' : 'Inactive'})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {lineEnabled && (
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

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Before / After
                  </label>
                  <select
                    value={testStage}
                    onChange={(e) => setTestStage(e.target.value as StageType)}
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="Before">Before</option>
                    <option value="After">After</option>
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
                  Reason (Manual)
                </label>
                <input
                  type="text"
                  value={testReason}
                  onChange={(e) => setTestReason(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                />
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
                    Model, Part BOM mapping, and Responsible Section validation passed.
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
      {editingModel && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveModelForm}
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

            {modelFormError && (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                {modelFormError}
              </div>
            )}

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
          </form>
        </div>
      )}

      {/* PART MODAL */}
      {editingPart && (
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

              <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-3 text-xs text-blue-900">
                This part automatically links with all existing and newly added Models (
                <strong>{models.length}</strong> models currently) and supports both{' '}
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
      {editingSection && (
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
                <span>Section is Active</span>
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
    </div>
  );
};
