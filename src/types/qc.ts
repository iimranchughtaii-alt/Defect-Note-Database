export type ModelStatus = 'Active' | 'Discontinued';

export type DispositionType = 'Rejected' | 'Rework';

export type StageType = string;

export interface ProductModel {
  id: string;
  name: string;
  status: ModelStatus;
  sectionNames?: string[]; // Empty or omitted = All Sections (Shared)
  updatedAt: string;
}

export interface PartSpec {
  id: string;
  name: string;
  compatibleModelIds: string[];
  allowedDispositions: DispositionType[];
  sectionNames?: string[]; // Empty or omitted = All Sections (Shared)
  active: boolean;
  updatedAt: string;
}

export interface ResponsibleSectionSpec {
  id: string;
  name: string;
  sectionNames?: string[]; // Empty or omitted = All Sections (Shared)
  active: boolean;
  updatedAt: string;
}

export interface ProductionLineSpec {
  id: string;
  name: string;
  sectionNames?: string[]; // Empty or omitted = All Sections (Shared)
  active: boolean;
  updatedAt: string;
}

export interface LocationSpec {
  id: string;
  name: string;
  sectionNames?: string[]; // Empty or omitted = All Sections (Shared)
  active: boolean;
  updatedAt: string;
}

export interface DefectDescriptionSpec {
  id: string;
  name: string;
  sectionNames?: string[]; // Empty or omitted = All Sections (Shared)
  active: boolean;
  updatedAt: string;
}

export interface DefectNote {
  id: string;
  defectCode?: string; // 4-digit Defect Code serial (e.g. 0001)
  createdAt: string;
  inspectionDate: string; // Date (YYYY-MM-DD)
  sectionName?: string; // One-time Section Name from Settings
  line?: string; // Data-Validated Line (e.g. AC Line, DC Line)
  modelId: string; // Model
  partId: string; // Part
  stage?: StageType; // Before or After
  disposition: DispositionType; // Rejected or Rework
  affectedQty: number; // Quantity
  dispositionReason: string; // Manual Reason
  responsibleSection: string; // Data-Validated Responsible Section
  enteredByInspector?: string; // Inspector who created the entry
  enteredByUsername?: string; // Login username that created the entry
  enteredByUid?: string; // Firebase UID that created the entry
  revisedByInspector?: string; // Inspector/Admin who edited another user's entry
  revisedByUid?: string; // Firebase UID of editor
  revisedAt?: string; // ISO timestamp of revision
}

export type ChangeRequestType = 'edit' | 'delete';
export type ChangeRequestStatus = 'pending' | 'approved' | 'rejected';

export interface ChangeRequestProposedNote {
  defectCode: string;
  inspectionDate: string;
  sectionName: string;
  line: string;
  modelId: string;
  partId: string;
  stage: StageType;
  disposition: DispositionType;
  affectedQty: number;
  dispositionReason: string;
  responsibleSection: string;
}

export interface ChangeRequestSpec {
  id: string;
  noteId: string;
  requestType: ChangeRequestType;
  status: ChangeRequestStatus;
  sectionName: string;
  requestedByUid: string;
  requestedByUsername: string;
  requestedByInspector: string;
  reason: string;
  proposedNote?: ChangeRequestProposedNote;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ValidationIssue {
  field:
    | 'defectCode'
    | 'inspectionDate'
    | 'line'
    | 'modelId'
    | 'partId'
    | 'stage'
    | 'disposition'
    | 'affectedQty'
    | 'dispositionReason'
    | 'responsibleSection';
  level: 'error';
  ruleName: string;
  message: string;
}

export interface ValidationResult {
  isValid: boolean;
  issues: ValidationResultIssues;
}

type ValidationResultIssues = ValidationIssue[];

export interface SummaryFilter {
  datePreset: 'today' | '7d' | '30d' | 'all' | 'custom';
  startDate: string;
  endDate: string;
  line: string; // 'ALL' or line name
  modelId: string; // 'ALL' or id
  partId: string; // 'ALL' or id
  stage: StageType | 'ALL';
  disposition: DispositionType | 'ALL';
  responsibleSection: string; // 'ALL' or section name
  entrySection?: string; // 'ALL' or login/department section name
}

export interface SavedSummarySnapshot {
  id: string;
  title: string;
  generatedAt: string;
  filter: SummaryFilter;
  totalNotes: number;
  totalUnits: number;
  rejectedUnits: number;
  reworkUnits: number;
  reportText: string;
}

export interface SecuritySettings {
  pinEnabled: boolean;
  editDeletePin: string;
  validationLockEnabled: boolean;
  validationPassword: string;
  sectionLockEnabled: boolean;
  sectionPassword: string;
  settingsLockEnabled: boolean;
  settingsPassword: string;
  lineEnabled: boolean;
}
