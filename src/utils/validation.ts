import {
  DefectDescriptionSpec,
  DefectNote,
  DispositionType,
  LocationSpec,
  PartSpec,
  ProductModel,
  ProductionLineSpec,
  ResponsibleSectionSpec,
  StageType,
  ValidationIssue,
  ValidationResult,
} from '../types/qc';

export interface DefectEntryDraft {
  defectCode?: string;
  inspectionDate: string;
  entrySection?: string;
  line?: string;
  modelId: string;
  partId: string;
  stage: StageType;
  disposition: DispositionType;
  affectedQty: number | string;
  dispositionReason: string;
  responsibleSection: string;
}

export function normalizeSectionNames(names?: string[]): string[] {
  if (!Array.isArray(names)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of names) {
    const trimmed = String(raw ?? '').trim().slice(0, 120);
    const key = trimmed.toLowerCase();
    if (!trimmed || seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= 30) break;
  }
  return out;
}

export function matchesSectionScope(
  itemSections: string[] | undefined,
  targetSection: string | undefined
): boolean {
  const sec = (targetSection ?? '').trim().toLowerCase();
  if (!sec) return true;
  const cleaned = normalizeSectionNames(itemSections);
  if (cleaned.length === 0) return true;
  return cleaned.some((s) => s.toLowerCase() === sec);
}

export function sectionsOverlap(
  a: string[] | undefined,
  b: string[] | undefined
): boolean {
  const listA = normalizeSectionNames(a).map((s) => s.toLowerCase());
  const listB = normalizeSectionNames(b).map((s) => s.toLowerCase());
  if (listA.length === 0 || listB.length === 0) return true;
  return listA.some((s) => listB.includes(s));
}

export interface SectionLineConfig {
  sectionName: string;
  lineEnabled?: boolean;
}

export function isLineEnabledForSection(
  sectionName: string | undefined,
  sectionAccounts: SectionLineConfig[] = [],
  fallbackLineEnabled = true
): boolean {
  const clean = (sectionName ?? '').trim().toLowerCase();
  if (!clean) return fallbackLineEnabled;
  const matching = sectionAccounts.filter(
    (a) => a.sectionName.trim().toLowerCase() === clean
  );
  if (matching.length === 0) return fallbackLineEnabled;
  if (matching.some((a) => a.lineEnabled === false)) return false;
  return matching[0].lineEnabled ?? fallbackLineEnabled;
}

export function shouldIncludeLineInExport(
  targetSection: string | undefined,
  notes: DefectNote[],
  sectionAccounts: SectionLineConfig[] = [],
  fallbackLineEnabled = true
): boolean {
  const cleanTarget = (targetSection ?? '').trim();
  if (
    cleanTarget &&
    cleanTarget !== 'ALL' &&
    cleanTarget !== '__UNASSIGNED__' &&
    cleanTarget !== 'Unassigned'
  ) {
    return isLineEnabledForSection(cleanTarget, sectionAccounts, fallbackLineEnabled);
  }
  if (notes.length > 0) {
    return notes.some((n) => {
      const sec = n.sectionName?.trim();
      return sec
        ? isLineEnabledForSection(sec, sectionAccounts, fallbackLineEnabled)
        : fallbackLineEnabled;
    });
  }
  if (sectionAccounts.length > 0) {
    return sectionAccounts.some((a) => a.lineEnabled !== false);
  }
  return fallbackLineEnabled;
}

/**
 * Data Validation strictly for Line, Models, Parts, Location, Defect Description, Disposition, and Section Name.
 */
export function validateDefectEntry(
  draft: DefectEntryDraft,
  models: ProductModel[],
  parts: PartSpec[],
  sections: ResponsibleSectionSpec[],
  lines: ProductionLineSpec[] = [],
  lineEnabled = true,
  locations: LocationSpec[] = [],
  defectDescriptions: DefectDescriptionSpec[] = []
): ValidationResult {
  const issues: ValidationIssue[] = [];

  const model = models.find((m) => m.id === draft.modelId);
  const part = parts.find((p) => p.id === draft.partId);
  const trimmedSection = draft.responsibleSection.trim();
  const matchedSection = sections.find(
    (s) => s.name.toLowerCase() === trimmedSection.toLowerCase()
  );

  // 0. Optional Defect Note Serial Check (when provided — any digit length allowed)
  if (draft.defectCode !== undefined && draft.defectCode.trim() !== '') {
    const code = draft.defectCode.trim();
    if (!/^\d+$/.test(code)) {
      issues.push({
        field: 'defectCode',
        level: 'error',
        ruleName: 'Defect Note Serial',
        message: 'Defect Note serial must contain numbers only.',
      });
    }
  }

  // 1. Date Check
  if (!draft.inspectionDate.trim()) {
    issues.push({
      field: 'inspectionDate',
      level: 'error',
      ruleName: 'Date Required',
      message: 'Select an inspection date.',
    });
  }

  // 1b. Line Data Validation (only enforced when Line is enabled in Settings)
  if (lineEnabled && draft.line !== undefined) {
    const trimmedLine = draft.line.trim();
    const matchedLine = lines.find(
      (l) => l.name.toLowerCase() === trimmedLine.toLowerCase()
    );
    if (!trimmedLine) {
      issues.push({
        field: 'line',
        level: 'error',
        ruleName: 'Line Validation',
        message:
          lines.length === 0
            ? 'No Lines configured yet. Add a Line in the Settings tab first.'
            : 'Select a valid Line (e.g. AC Line / DC Line) from Settings.',
      });
    } else if (!matchedLine) {
      issues.push({
        field: 'line',
        level: 'error',
        ruleName: 'Line Registry',
        message: `Line "${trimmedLine}" is NOT in the Settings Line list.`,
      });
    } else if (!matchedLine.active) {
      issues.push({
        field: 'line',
        level: 'error',
        ruleName: 'Line Active Status',
        message: `Line "${matchedLine.name}" is Inactive and blocked.`,
      });
    } else if (
      draft.entrySection?.trim() &&
      !matchesSectionScope(matchedLine.sectionNames, draft.entrySection)
    ) {
      issues.push({
        field: 'line',
        level: 'error',
        ruleName: 'Section Line Scope',
        message: `Line "${matchedLine.name}" belongs to ${normalizeSectionNames(matchedLine.sectionNames).join(', ')}, not "${draft.entrySection.trim()}".`,
      });
    }
  }

  // 2. Responsible Section Name Data Validation
  if (!trimmedSection) {
    issues.push({
      field: 'responsibleSection',
      level: 'error',
      ruleName: 'Responsible Section Validation',
      message:
        sections.length === 0
          ? 'No Responsible Sections added yet. Add one in the Validation tab first.'
          : 'Select a valid Responsible Section from the registry.',
    });
  } else if (!matchedSection) {
    issues.push({
      field: 'responsibleSection',
      level: 'error',
      ruleName: 'Responsible Section Registry',
      message: `Responsible Section "${trimmedSection}" is NOT in the validated registry.`,
    });
  } else if (!matchedSection.active) {
    issues.push({
      field: 'responsibleSection',
      level: 'error',
      ruleName: 'Section Active Status',
      message: `Responsible Section "${matchedSection.name}" is Inactive and blocked.`,
    });
  } else if (
    draft.entrySection?.trim() &&
    !matchesSectionScope(matchedSection.sectionNames, draft.entrySection)
  ) {
    issues.push({
      field: 'responsibleSection',
      level: 'error',
      ruleName: 'Section Responsible Scope',
      message: `Responsible Section "${matchedSection.name}" belongs to ${normalizeSectionNames(matchedSection.sectionNames).join(', ')}, not "${draft.entrySection.trim()}".`,
    });
  }

  // 3. Model Data Validation
  if (!model) {
    issues.push({
      field: 'modelId',
      level: 'error',
      ruleName: 'Model Validation',
      message:
        models.length === 0
          ? 'No Models added yet. Add a Model in the Validation tab first.'
          : 'Select a valid Model from the registry.',
    });
  } else if (model.status === 'Discontinued') {
    issues.push({
      field: 'modelId',
      level: 'error',
      ruleName: 'Active Model Policy',
      message: `Model "${model.name}" is Discontinued and blocked.`,
    });
  } else if (
    draft.entrySection?.trim() &&
    !matchesSectionScope(model.sectionNames, draft.entrySection)
  ) {
    issues.push({
      field: 'modelId',
      level: 'error',
      ruleName: 'Section Model Scope',
      message: `Model "${model.name}" belongs to ${normalizeSectionNames(model.sectionNames).join(', ')}, not "${draft.entrySection.trim()}".`,
    });
  }

  // 4. Part Data Validation & Model-Part Compatibility
  if (!part) {
    issues.push({
      field: 'partId',
      level: 'error',
      ruleName: 'Part Validation',
      message:
        parts.length === 0
          ? 'No Parts added yet. Add a Part in the Validation tab first.'
          : 'Select a valid Part from the catalog.',
    });
  } else {
    if (!part.active) {
      issues.push({
        field: 'partId',
        level: 'error',
        ruleName: 'Part Active Status',
        message: `Part "${part.name}" is marked Inactive.`,
      });
    }
    if (
      draft.entrySection?.trim() &&
      !matchesSectionScope(part.sectionNames, draft.entrySection)
    ) {
      issues.push({
        field: 'partId',
        level: 'error',
        ruleName: 'Section Part Scope',
        message: `Part "${part.name}" belongs to ${normalizeSectionNames(part.sectionNames).join(', ')}, not "${draft.entrySection.trim()}".`,
      });
    }
    if (model && !part.compatibleModelIds.includes(model.id)) {
      issues.push({
        field: 'partId',
        level: 'error',
        ruleName: 'Model-Part Compatibility',
        message: `Part "${part.name}" is NOT mapped to "${model.name}".`,
      });
    }
  }

  // 5. Location Validation
  const trimmedStage = (draft.stage ?? '').trim();
  if (locations.length > 0) {
    const matchedLocation = locations.find(
      (loc) => loc.name.trim().toLowerCase() === trimmedStage.toLowerCase()
    );
    if (!trimmedStage) {
      issues.push({
        field: 'stage',
        level: 'error',
        ruleName: 'Location Validation',
        message: 'Select a valid Location from the Models & Parts validation registry.',
      });
    } else if (!matchedLocation) {
      issues.push({
        field: 'stage',
        level: 'error',
        ruleName: 'Location Registry',
        message: `Location "${trimmedStage}" is NOT in the validated Location list.`,
      });
    } else if (!matchedLocation.active) {
      issues.push({
        field: 'stage',
        level: 'error',
        ruleName: 'Location Active Status',
        message: `Location "${matchedLocation.name}" is Inactive and blocked.`,
      });
    } else if (
      draft.entrySection?.trim() &&
      !matchesSectionScope(matchedLocation.sectionNames, draft.entrySection)
    ) {
      issues.push({
        field: 'stage',
        level: 'error',
        ruleName: 'Section Location Scope',
        message: `Location "${matchedLocation.name}" belongs to ${normalizeSectionNames(matchedLocation.sectionNames).join(', ')}, not "${draft.entrySection.trim()}".`,
      });
    }
  } else if (trimmedStage !== 'Before' && trimmedStage !== 'After') {
    issues.push({
      field: 'stage',
      level: 'error',
      ruleName: 'Location Required',
      message: 'Select Location (Before or After).',
    });
  }

  // 6. Quantity Check
  const qty = Number(draft.affectedQty);
  if (!Number.isInteger(qty) || qty < 1) {
    issues.push({
      field: 'affectedQty',
      level: 'error',
      ruleName: `${draft.disposition} Quantity`,
      message: `Quantity must be a whole number of at least 1.`,
    });
  }

  // 7. Defect Description Validation
  const trimmedReason = draft.dispositionReason.trim();
  const matchedDescription = defectDescriptions.find(
    (d) => d.name.trim().toLowerCase() === trimmedReason.toLowerCase()
  );
  if (!trimmedReason) {
    issues.push({
      field: 'dispositionReason',
      level: 'error',
      ruleName: 'Defect Description Validation',
      message:
        defectDescriptions.length === 0
          ? 'No Defect Descriptions added yet. Add one in the Models & Parts tab first.'
          : 'Select a valid Defect Description from the Models & Parts registry.',
    });
  } else if (defectDescriptions.length === 0) {
    issues.push({
      field: 'dispositionReason',
      level: 'error',
      ruleName: 'Defect Description Validation',
      message: 'No Defect Descriptions added yet. Add one in the Models & Parts tab first.',
    });
  } else if (!matchedDescription) {
    issues.push({
      field: 'dispositionReason',
      level: 'error',
      ruleName: 'Defect Description Registry',
      message: `Defect Description "${trimmedReason}" is NOT in the validated Defect Description list.`,
    });
  } else if (!matchedDescription.active) {
    issues.push({
      field: 'dispositionReason',
      level: 'error',
      ruleName: 'Defect Description Active Status',
      message: `Defect Description "${matchedDescription.name}" is Inactive and blocked.`,
    });
  } else if (
    draft.entrySection?.trim() &&
    !matchesSectionScope(matchedDescription.sectionNames, draft.entrySection)
  ) {
    issues.push({
      field: 'dispositionReason',
      level: 'error',
      ruleName: 'Section Defect Description Scope',
      message: `Defect Description "${matchedDescription.name}" belongs to ${normalizeSectionNames(matchedDescription.sectionNames).join(', ')}, not "${draft.entrySection.trim()}".`,
    });
  }

  return {
    isValid: issues.length === 0,
    issues,
  };
}

export function auditSavedNote(
  note: DefectNote,
  models: ProductModel[],
  parts: PartSpec[],
  sections: ResponsibleSectionSpec[],
  lines: ProductionLineSpec[] = [],
  lineEnabled = true,
  locations: LocationSpec[] = [],
  defectDescriptions: DefectDescriptionSpec[] = []
): ValidationResult {
  return validateDefectEntry(
    {
      inspectionDate: note.inspectionDate,
      entrySection: note.sectionName,
      ...(lineEnabled && note.line !== undefined ? { line: note.line } : {}),
      modelId: note.modelId,
      partId: note.partId,
      stage: note.stage ?? 'Before',
      disposition: note.disposition,
      affectedQty: note.affectedQty,
      dispositionReason: note.dispositionReason,
      responsibleSection: note.responsibleSection,
    },
    models,
    parts,
    sections,
    lines,
    lineEnabled,
    locations,
    defectDescriptions
  );
}
