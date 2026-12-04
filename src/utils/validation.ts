import {
  DefectNote,
  DispositionType,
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
  line?: string;
  modelId: string;
  partId: string;
  stage: StageType;
  disposition: DispositionType;
  affectedQty: number | string;
  dispositionReason: string;
  responsibleSection: string;
}

/**
 * Data Validation strictly for Line, Models, Parts, Stage (Before/After), Disposition, and Section Name.
 */
export function validateDefectEntry(
  draft: DefectEntryDraft,
  models: ProductModel[],
  parts: PartSpec[],
  sections: ResponsibleSectionSpec[],
  lines: ProductionLineSpec[] = [],
  lineEnabled = true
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
    if (model && !part.compatibleModelIds.includes(model.id)) {
      issues.push({
        field: 'partId',
        level: 'error',
        ruleName: 'Model-Part Compatibility',
        message: `Part "${part.name}" is NOT mapped to "${model.name}".`,
      });
    }
  }

  // 5. Location (Before / After)
  if (draft.stage !== 'Before' && draft.stage !== 'After') {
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

  // 7. Defect Description Check
  if (draft.dispositionReason.trim().length < 2) {
    issues.push({
      field: 'dispositionReason',
      level: 'error',
      ruleName: `${draft.disposition} Defect`,
      message: `Enter the defect description for ${draft.disposition.toLowerCase()}.`,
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
  lineEnabled = true
): ValidationResult {
  return validateDefectEntry(
    {
      inspectionDate: note.inspectionDate,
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
    lineEnabled
  );
}
