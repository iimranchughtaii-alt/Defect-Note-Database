import type ExcelJS from 'exceljs';
import {
  DefectNote,
  DispositionType,
  PartSpec,
  ProductModel,
  SummaryFilter,
} from '../types/qc';

export interface ParetoItem {
  key: string;
  label: string;
  noteCount: number;
  unitCount: number;
  rejectedUnits: number;
  reworkUnits: number;
  sharePercent: number;
}

export interface GroupedModelSummary {
  modelId: string;
  modelName: string;
  noteCount: number;
  unitCount: number;
  rejectedUnits: number;
  reworkUnits: number;
  parts: {
    partId: string;
    partName: string;
    noteCount: number;
    unitCount: number;
    rejectedUnits: number;
    reworkUnits: number;
    notes: DefectNote[];
  }[];
}

export interface ComputedQCSummary {
  filteredNotes: DefectNote[];
  totalNotes: number;
  totalAffectedUnits: number;
  totalRejectedUnits: number;
  totalReworkUnits: number;
  byDisposition: Record<DispositionType, number>;
  modelPareto: ParetoItem[];
  partPareto: ParetoItem[];
  sectionPareto: ParetoItem[];
  entrySectionPareto: ParetoItem[];
  linePareto: ParetoItem[];
  dateTrend: ParetoItem[];
  groupedByModel: GroupedModelSummary[];
  executiveText: string;
}

export function getDateThreshold(
  preset: SummaryFilter['datePreset'],
  referenceDate = '2026-11-29'
): string {
  const ref = new Date(`${referenceDate}T00:00:00Z`);
  if (preset === 'today') return referenceDate;
  if (preset === '7d') {
    ref.setUTCDate(ref.getUTCDate() - 6);
    return ref.toISOString().slice(0, 10);
  }
  if (preset === '30d') {
    ref.setUTCDate(ref.getUTCDate() - 29);
    return ref.toISOString().slice(0, 10);
  }
  return '1970-01-01';
}

export function filterDefectNotes(notes: DefectNote[], filter: SummaryFilter): DefectNote[] {
  const todayStr = new Date().toISOString().slice(0, 10);
  const presetMin =
    filter.datePreset === 'custom'
      ? filter.startDate || '1970-01-01'
      : filter.datePreset === 'all'
        ? '1970-01-01'
        : getDateThreshold(filter.datePreset, todayStr);
  const presetMax =
    filter.datePreset === 'custom' && filter.endDate ? filter.endDate : '9999-12-31';

  return notes.filter((n) => {
    if (n.inspectionDate < presetMin || n.inspectionDate > presetMax) return false;
    if (filter.line !== 'ALL' && (n.line ?? '') !== filter.line) return false;
    if (filter.modelId !== 'ALL' && n.modelId !== filter.modelId) return false;
    if (filter.partId !== 'ALL' && n.partId !== filter.partId) return false;
    if (filter.stage !== 'ALL' && (n.stage ?? 'Before') !== filter.stage) return false;
    if (filter.disposition !== 'ALL' && n.disposition !== filter.disposition) return false;
    if (
      filter.responsibleSection !== 'ALL' &&
      n.responsibleSection !== filter.responsibleSection
    )
      return false;
    if (filter.entrySection && filter.entrySection !== 'ALL') {
      const noteSec = n.sectionName?.trim() || 'Unassigned';
      if (noteSec !== filter.entrySection) return false;
    }
    return true;
  });
}

function buildPareto(
  entries: {
    key: string;
    label: string;
    unitCount: number;
    disposition: DispositionType;
  }[],
  totalUnits: number,
  sortMode: 'units' | 'keyAsc' = 'units'
): ParetoItem[] {
  const map = new Map<
    string,
    {
      label: string;
      noteCount: number;
      unitCount: number;
      rejectedUnits: number;
      reworkUnits: number;
    }
  >();

  for (const e of entries) {
    const existing = map.get(e.key);
    const rej = e.disposition === 'Rejected' ? e.unitCount : 0;
    const rew = e.disposition === 'Rework' ? e.unitCount : 0;
    if (existing) {
      existing.noteCount += 1;
      existing.unitCount += e.unitCount;
      existing.rejectedUnits += rej;
      existing.reworkUnits += rew;
    } else {
      map.set(e.key, {
        label: e.label,
        noteCount: 1,
        unitCount: e.unitCount,
        rejectedUnits: rej,
        reworkUnits: rew,
      });
    }
  }

  const items = Array.from(map.entries()).map(([key, v]) => ({
    key,
    ...v,
    sharePercent: totalUnits > 0 ? Math.round((v.unitCount / totalUnits) * 1000) / 10 : 0,
  }));

  if (sortMode === 'keyAsc') {
    return items.sort((a, b) => a.key.localeCompare(b.key));
  }
  return items.sort((a, b) => b.unitCount - a.unitCount || b.noteCount - a.noteCount);
}

export function generateQCSummary(
  allNotes: DefectNote[],
  filter: SummaryFilter,
  models: ProductModel[],
  parts: PartSpec[],
  defaultSectionName = '',
  showLineColumn = true
): ComputedQCSummary {
  const filteredNotes = filterDefectNotes(allNotes, filter).sort(
    (a, b) =>
      b.inspectionDate.localeCompare(a.inspectionDate) ||
      b.createdAt.localeCompare(a.createdAt)
  );

  const modelMap = new Map(models.map((m) => [m.id, m]));
  const partMap = new Map(parts.map((p) => [p.id, p]));

  const totalNotes = filteredNotes.length;
  let totalAffectedUnits = 0;
  let totalRejectedUnits = 0;
  let totalReworkUnits = 0;

  const byDisposition: Record<DispositionType, number> = {
    Rejected: 0,
    Rework: 0,
  };

  for (const n of filteredNotes) {
    totalAffectedUnits += n.affectedQty;
    if (n.disposition === 'Rejected') {
      totalRejectedUnits += n.affectedQty;
    } else {
      totalReworkUnits += n.affectedQty;
    }
    byDisposition[n.disposition] += 1;
  }

  const modelPareto = buildPareto(
    filteredNotes.map((n) => {
      const m = modelMap.get(n.modelId);
      return {
        key: n.modelId,
        label: m ? m.name : 'Unknown Model',
        unitCount: n.affectedQty,
        disposition: n.disposition,
      };
    }),
    totalAffectedUnits
  );

  const partPareto = buildPareto(
    filteredNotes.map((n) => {
      const p = partMap.get(n.partId);
      return {
        key: n.partId,
        label: p ? p.name : 'Unknown Part',
        unitCount: n.affectedQty,
        disposition: n.disposition,
      };
    }),
    totalAffectedUnits
  );

  const sectionPareto = buildPareto(
    filteredNotes.map((n) => ({
      key: n.responsibleSection,
      label: n.responsibleSection,
      unitCount: n.affectedQty,
      disposition: n.disposition,
    })),
    totalAffectedUnits
  );

  const entrySectionPareto = buildPareto(
    filteredNotes.map((n) => {
      const label = n.sectionName?.trim() || defaultSectionName || 'Unassigned';
      return {
        key: label,
        label,
        unitCount: n.affectedQty,
        disposition: n.disposition,
      };
    }),
    totalAffectedUnits
  );

  const linePareto = buildPareto(
    filteredNotes.map((n) => ({
      key: n.line?.trim() || 'Unassigned',
      label: n.line?.trim() || 'Unassigned',
      unitCount: n.affectedQty,
      disposition: n.disposition,
    })),
    totalAffectedUnits
  );

  const dateTrend = buildPareto(
    filteredNotes.map((n) => ({
      key: n.inspectionDate,
      label: formatDisplayDate(n.inspectionDate),
      unitCount: n.affectedQty,
      disposition: n.disposition,
    })),
    totalAffectedUnits,
    'keyAsc'
  );

  // Group Model -> Part -> Notes
  const groupMap = new Map<string, GroupedModelSummary>();
  for (const n of filteredNotes) {
    const m = modelMap.get(n.modelId);
    const p = partMap.get(n.partId);
    const rej = n.disposition === 'Rejected' ? n.affectedQty : 0;
    const rew = n.disposition === 'Rework' ? n.affectedQty : 0;

    let g = groupMap.get(n.modelId);
    if (!g) {
      g = {
        modelId: n.modelId,
        modelName: m ? m.name : 'Unknown Model',
        noteCount: 0,
        unitCount: 0,
        rejectedUnits: 0,
        reworkUnits: 0,
        parts: [],
      };
      groupMap.set(n.modelId, g);
    }
    g.noteCount += 1;
    g.unitCount += n.affectedQty;
    g.rejectedUnits += rej;
    g.reworkUnits += rew;

    let pGroup = g.parts.find((x) => x.partId === n.partId);
    if (!pGroup) {
      pGroup = {
        partId: n.partId,
        partName: p ? p.name : 'Unknown Part',
        noteCount: 0,
        unitCount: 0,
        rejectedUnits: 0,
        reworkUnits: 0,
        notes: [],
      };
      g.parts.push(pGroup);
    }
    pGroup.noteCount += 1;
    pGroup.unitCount += n.affectedQty;
    pGroup.rejectedUnits += rej;
    pGroup.reworkUnits += rew;
    pGroup.notes.push(n);
  }

  const groupedByModel = Array.from(groupMap.values()).sort(
    (a, b) => b.unitCount - a.unitCount
  );

  for (const g of groupedByModel) {
    g.parts.sort((a, b) => b.unitCount - a.unitCount);
  }

  const lines: string[] = [];
  lines.push(`ROYAL FAN INDUSTRY — QC SUMMARY REPORT (${new Date().toISOString().slice(0, 10)})`);
  lines.push(
    `Entries: ${totalNotes} | Total Qty: ${totalAffectedUnits} | Rejected: ${totalRejectedUnits} | Rework: ${totalReworkUnits}`
  );
  lines.push('------------------------------------------------------------');

  if (groupedByModel.length === 0) {
    lines.push('No records matched the selected filter.');
  } else {
    lines.push('BY RESPONSIBLE SECTION:');
    for (const s of sectionPareto) {
      lines.push(`  • ${s.label}: Rejected ${s.rejectedUnits} / Rework ${s.reworkUnits}`);
    }
    lines.push('\nBY MODEL & PART:');
    for (const g of groupedByModel) {
      lines.push(
        `\n${g.modelName} — Rejected ${g.rejectedUnits} | Rework ${g.reworkUnits}`
      );
      for (const p of g.parts) {
        lines.push(
          `  • ${p.partName}: Rejected ${p.rejectedUnits} / Rework ${p.reworkUnits}`
        );
        for (const n of p.notes) {
          const secLabel = n.sectionName || defaultSectionName;
          const lineLabel = showLineColumn && n.line?.trim() ? ` | ${n.line.trim()}` : '';
          const codeLabel = n.defectCode ? `#${n.defectCode} | ` : '';
          lines.push(
            `     - ${codeLabel}${formatDisplayDate(n.inspectionDate)}${secLabel ? ` | ${secLabel}` : ''}${lineLabel} | ${n.stage ?? 'Before'} | ${n.disposition} Qty ${n.affectedQty} | Section: ${n.responsibleSection} | Defect: ${n.dispositionReason}`
          );
        }
      }
    }
  }

  return {
    filteredNotes,
    totalNotes,
    totalAffectedUnits,
    totalRejectedUnits,
    totalReworkUnits,
    byDisposition,
    modelPareto,
    partPareto,
    sectionPareto,
    entrySectionPareto,
    linePareto,
    dateTrend,
    groupedByModel,
    executiveText: lines.join('\n'),
  };
}

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function formatDisplayDate(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!m) return isoDate;
  const monthIdx = parseInt(m[2], 10) - 1;
  const mon = SHORT_MONTHS[monthIdx] ?? m[2];
  return `${m[3]}-${mon}-${m[1]}`;
}

function parseUtcDate(isoDate: string): Date | string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!m) return isoDate;
  return new Date(Date.UTC(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10)));
}

export function exportNotesToCsv(
  notes: DefectNote[],
  models: ProductModel[],
  parts: PartSpec[],
  defaultSectionName = '',
  showLineColumn = true
): string {
  const modelMap = new Map(models.map((m) => [m.id, m]));
  const partMap = new Map(parts.map((p) => [p.id, p]));
  const hasSerials = notes.some((n) => Boolean(n.defectCode?.trim()));
  const escape = (val: unknown) => {
    const s = String(val ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const headers = [
    'Department Name',
    'Date',
    ...(showLineColumn ? ['Line'] : []),
    'Model Name',
    'Part',
    'Defect',
    'Quantity',
    'Location',
    'Responsible Section',
    'Status',
    ...(hasSerials ? ['Defect Note'] : []),
    'Entered By',
    'Revision By',
  ];

  const rows = notes.map((n) => {
    const m = modelMap.get(n.modelId);
    const p = partMap.get(n.partId);
    const cols: unknown[] = [
      n.sectionName || defaultSectionName,
      formatDisplayDate(n.inspectionDate),
      ...(showLineColumn ? [n.line ?? ''] : []),
      m?.name ?? n.modelId,
      p?.name ?? n.partId,
      n.dispositionReason,
      n.affectedQty,
      n.stage ?? 'Before',
      n.responsibleSection,
      n.disposition,
    ];
    if (hasSerials) {
      cols.push(n.defectCode ?? '');
    }
    cols.push(n.enteredByInspector || n.enteredByUsername || '');
    cols.push(n.revisedByInspector || '');
    return cols.map(escape).join(',');
  });

  return [headers.join(','), ...rows].join('\n');
}

export interface ExportFileResult {
  ok: boolean;
  message: string;
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

interface CapacitorFilesystemPlugin {
  writeFile(options: {
    path: string;
    data: string;
    directory: string;
    recursive?: boolean;
  }): Promise<{ uri: string }>;
  getUri(options: { path: string; directory: string }): Promise<{ uri: string }>;
}

interface CapacitorSharePlugin {
  share(options: {
    title?: string;
    text?: string;
    url?: string;
    dialogTitle?: string;
  }): Promise<unknown>;
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  Plugins?: {
    Filesystem?: CapacitorFilesystemPlugin;
    Share?: CapacitorSharePlugin;
  };
}

async function saveOrShareFile(
  bytes: Uint8Array,
  fileName: string,
  mimeType: string
): Promise<ExportFileResult> {
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  const isNative = Boolean(cap?.isNativePlatform?.());
  const fsPlugin = cap?.Plugins?.Filesystem;
  const sharePlugin = cap?.Plugins?.Share;

  if (isNative && fsPlugin) {
    const base64Data = uint8ToBase64(bytes);
    let savedToDocuments = false;

    try {
      await fsPlugin.writeFile({
        path: `RoyalFanQC/${fileName}`,
        data: base64Data,
        directory: 'DOCUMENTS',
        recursive: true,
      });
      savedToDocuments = true;
    } catch {
      // Documents write can be restricted on some Android 14 devices; fallback to Cache + Share
    }

    try {
      await fsPlugin.writeFile({
        path: fileName,
        data: base64Data,
        directory: 'CACHE',
        recursive: true,
      });
      const uriRes = await fsPlugin.getUri({
        path: fileName,
        directory: 'CACHE',
      });
      if (sharePlugin && uriRes?.uri) {
        await sharePlugin.share({
          title: fileName,
          text: 'Royal Fan Industry — QC Report',
          url: uriRes.uri,
          dialogTitle: 'Save or Open Excel Report',
        });
        return {
          ok: true,
          message: savedToDocuments
            ? `${fileName} saved to Documents/RoyalFanQC & ready to share.`
            : `${fileName} ready — choose Files, Excel, or WhatsApp to save.`,
        };
      }
      if (savedToDocuments) {
        return {
          ok: true,
          message: `${fileName} saved to Documents/RoyalFanQC.`,
        };
      }
    } catch (err) {
      if (savedToDocuments) {
        return {
          ok: true,
          message: `${fileName} saved to Documents/RoyalFanQC.`,
        };
      }
      return {
        ok: false,
        message:
          err instanceof Error
            ? `Export failed: ${err.message}`
            : 'Unable to save file on device.',
      };
    }
  }

  const copiedBytes = new Uint8Array(bytes.length);
  copiedBytes.set(bytes);
  const blob = new Blob([copiedBytes.buffer], { type: mimeType });

  if (
    isNative &&
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof File === 'function'
  ) {
    try {
      const file = new File([blob], fileName, { type: mimeType });
      const canShare =
        typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] });
      if (canShare) {
        await navigator.share({
          title: fileName,
          files: [file],
        });
        return { ok: true, message: `${fileName} shared.` };
      }
    } catch {
      // Continue to anchor download fallback
    }
  }

  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 2500);
    return { ok: true, message: `${fileName} exported successfully.` };
  } catch {
    return { ok: false, message: 'Unable to export file on this device.' };
  }
}

function sanitizeFileSegment(raw: string): string {
  return raw
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function resolveExportSectionLabel(
  notes: DefectNote[],
  defaultSectionName: string
): string {
  const cleanDefault = defaultSectionName.trim();
  if (cleanDefault) return cleanDefault;
  const fromNote = notes.find((n) => n.sectionName?.trim())?.sectionName?.trim();
  if (fromNote) return fromNote;
  const respSet = new Set(
    notes.map((n) => n.responsibleSection?.trim()).filter((v): v is string => Boolean(v))
  );
  if (respSet.size === 1) {
    return Array.from(respSet)[0];
  }
  return '';
}

export async function exportCsvFile(
  notes: DefectNote[],
  models: ProductModel[],
  parts: PartSpec[],
  filenamePrefix = 'qc-summary',
  defaultSectionName = '',
  showLineColumn = true
): Promise<ExportFileResult> {
  const csv = exportNotesToCsv(notes, models, parts, defaultSectionName, showLineColumn);
  const encoder = new TextEncoder();
  const bytes = encoder.encode(`\uFEFF${csv}`);
  const dateTag = new Date().toISOString().slice(0, 10);
  const sectionLabel = resolveExportSectionLabel(notes, defaultSectionName);
  const sectionSlug = sectionLabel ? sanitizeFileSegment(sectionLabel) : '';
  const fileName = sectionSlug
    ? `${sectionSlug}-${filenamePrefix}-${dateTag}.csv`
    : `${filenamePrefix}-${dateTag}.csv`;
  return saveOrShareFile(bytes, fileName, 'text/csv;charset=utf-8;');
}

const CELL_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FF6B7280' } },
  left: { style: 'thin', color: { argb: 'FF6B7280' } },
  bottom: { style: 'thin', color: { argb: 'FF6B7280' } },
  right: { style: 'thin', color: { argb: 'FF6B7280' } },
};

const HEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF6F98C1' },
};

const ROW_FILL_EVEN: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFE7ECF2' },
};

const ROW_FILL_ODD: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF5F7FA' },
};

function styleTableHeaderRow(row: ExcelJS.Row) {
  row.height = 36;
  row.eachCell((cell) => {
    cell.font = {
      name: 'Times New Roman',
      size: 11,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    cell.fill = HEADER_FILL;
    cell.alignment = {
      horizontal: 'center',
      vertical: 'middle',
      wrapText: true,
    };
    cell.border = CELL_BORDER;
  });
}

function styleTableBodyRow(row: ExcelJS.Row, rowIndex: number) {
  row.height = 22;
  const fill = rowIndex % 2 === 0 ? ROW_FILL_EVEN : ROW_FILL_ODD;
  row.eachCell((cell) => {
    cell.font = {
      name: 'Times New Roman',
      size: 11,
      color: { argb: 'FF111827' },
    };
    cell.fill = fill;
    cell.alignment = {
      horizontal: 'center',
      vertical: 'middle',
      wrapText: true,
    };
    cell.border = CELL_BORDER;
  });
}

function applyAutoColumnWidths(ws: ExcelJS.Worksheet, minWidths: number[]) {
  ws.columns.forEach((col, idx) => {
    let maxLen = minWidths[idx] ?? 13;
    col.eachCell?.({ includeEmpty: false }, (cell) => {
      const val = cell.value;
      const str =
        val instanceof Date
          ? '20-Nov-2026'
          : val != null
            ? String(val)
            : '';
      maxLen = Math.max(maxLen, Math.min(str.length + 4, 42));
    });
    col.width = maxLen;
  });
}

export async function exportSummaryToExcel(
  summary: ComputedQCSummary,
  models: ProductModel[],
  parts: PartSpec[],
  filenamePrefix = 'qc-summary',
  defaultSectionName = '',
  showLineColumn = true
): Promise<ExportFileResult> {
  const modelMap = new Map(models.map((m) => [m.id, m]));
  const partMap = new Map(parts.map((p) => [p.id, p]));
  const hasSerials = summary.filteredNotes.some((n) => Boolean(n.defectCode?.trim()));

  const ExcelJSModule = await import('exceljs');
  const ExcelJSLib = (ExcelJSModule.default ?? ExcelJSModule) as typeof ExcelJS;
  const wb = new ExcelJSLib.Workbook();
  wb.creator = 'Royal Fan Industry QC System';
  wb.created = new Date();

  // Sheet 1: Entry Sheet (Matches reference layout & formatting)
  const wsEntry = wb.addWorksheet('Entry Sheet', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  const headers = [
    'Department Name',
    'Date',
    ...(showLineColumn ? ['Line'] : []),
    'Model Name',
    'Part',
    'Defect',
    'Quantity',
    'Location',
    'Responsible section',
    'Status',
    ...(hasSerials ? ['Defect Note'] : []),
    'Entered By',
    'Revision By',
  ];

  const headerRow = wsEntry.addRow(headers);
  styleTableHeaderRow(headerRow);

  const qtyColIndex = showLineColumn ? 7 : 6;
  summary.filteredNotes.forEach((n, idx) => {
    const m = modelMap.get(n.modelId);
    const p = partMap.get(n.partId);
    const parsedDate = parseUtcDate(n.inspectionDate);
    const rowValues: unknown[] = [
      n.sectionName || defaultSectionName,
      parsedDate,
      ...(showLineColumn ? [n.line ?? ''] : []),
      m?.name ?? n.modelId,
      p?.name ?? n.partId,
      n.dispositionReason,
      n.affectedQty,
      n.stage ?? 'Before',
      n.responsibleSection,
      n.disposition,
    ];
    if (hasSerials) {
      rowValues.push(n.defectCode ?? '');
    }
    rowValues.push(n.enteredByInspector || n.enteredByUsername || '');
    rowValues.push(n.revisedByInspector || '');

    const row = wsEntry.addRow(rowValues);
    styleTableBodyRow(row, idx);
    const dateCell = row.getCell(2);
    if (parsedDate instanceof Date) {
      dateCell.numFmt = 'dd-mmm-yyyy';
    }
    row.getCell(qtyColIndex).numFmt = '#,##0';
  });

  wsEntry.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: headers.length },
  };
  const colMinWidths = [
    19,
    14,
    ...(showLineColumn ? [14] : []),
    19,
    14,
    22,
    11,
    12,
    20,
    12,
    ...(hasSerials ? [13] : []),
    18,
    18,
  ];
  applyAutoColumnWidths(wsEntry, colMinWidths);

  // Sheet 2: Pivot (Section & Model Pivot Summary with matching Times New Roman Steel Blue styling)
  const resolvedSectionLabel = resolveExportSectionLabel(
    summary.filteredNotes,
    defaultSectionName
  );
  const wsPivot = wb.addWorksheet('Pivot');
  const titleRow = wsPivot.addRow([
    resolvedSectionLabel
      ? `Royal Fan Industry — ${resolvedSectionLabel} QC Pivot Summary`
      : 'Royal Fan Industry — QC Pivot Summary',
  ]);
  titleRow.height = 28;
  titleRow.getCell(1).font = {
    name: 'Times New Roman',
    size: 13,
    bold: true,
    color: { argb: 'FF0F172A' },
  };
  wsPivot.mergeCells('A1:E1');

  const metaRow = wsPivot.addRow([
    resolvedSectionLabel ? `Section: ${resolvedSectionLabel}` : 'Section: All',
    parseUtcDate(new Date().toISOString().slice(0, 10)),
    'Total Entries',
    summary.totalNotes,
    `Rejected: ${summary.totalRejectedUnits} | Rework: ${summary.totalReworkUnits}`,
  ]);
  metaRow.height = 21;
  metaRow.eachCell((cell) => {
    cell.font = { name: 'Times New Roman', size: 11, color: { argb: 'FF1E293B' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });
  if (metaRow.getCell(2).value instanceof Date) {
    metaRow.getCell(2).numFmt = 'dd-mmm-yyyy';
  }
  wsPivot.addRow([]);

  const overviewHeader = wsPivot.addRow([
    'Metric',
    'Rejected Qty',
    'Rework Qty',
    'Total Qty',
    'Entries',
  ]);
  styleTableHeaderRow(overviewHeader);
  const overviewData = wsPivot.addRow([
    'Overall QC Total',
    summary.totalRejectedUnits,
    summary.totalReworkUnits,
    summary.totalAffectedUnits,
    summary.totalNotes,
  ]);
  styleTableBodyRow(overviewData, 0);
  wsPivot.addRow([]);

  const secHeader = wsPivot.addRow([
    'Responsible section',
    'Rejected Qty',
    'Rework Qty',
    'Total Qty',
    'Share %',
  ]);
  styleTableHeaderRow(secHeader);
  summary.sectionPareto.forEach((s, idx) => {
    const r = wsPivot.addRow([
      s.label,
      s.rejectedUnits,
      s.reworkUnits,
      s.unitCount,
      `${s.sharePercent}%`,
    ]);
    styleTableBodyRow(r, idx);
  });
  wsPivot.addRow([]);

  const modelHeader = wsPivot.addRow([
    'Model Name',
    'Rejected Qty',
    'Rework Qty',
    'Total Qty',
    'Share %',
  ]);
  styleTableHeaderRow(modelHeader);
  summary.modelPareto.forEach((m, idx) => {
    const r = wsPivot.addRow([
      m.label,
      m.rejectedUnits,
      m.reworkUnits,
      m.unitCount,
      `${m.sharePercent}%`,
    ]);
    styleTableBodyRow(r, idx);
  });
  applyAutoColumnWidths(wsPivot, [24, 15, 15, 14, 14]);

  // Sheet 3: Model & Part Summary
  const wsModelPart = wb.addWorksheet('Model & Part Summary', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  const mpHeader = wsModelPart.addRow([
    'Model Name',
    'Part',
    'Rejected Qty',
    'Rework Qty',
    'Total Qty',
    'Entries',
  ]);
  styleTableHeaderRow(mpHeader);

  let mpIdx = 0;
  for (const g of summary.groupedByModel) {
    for (const p of g.parts) {
      const r = wsModelPart.addRow([
        g.modelName,
        p.partName,
        p.rejectedUnits,
        p.reworkUnits,
        p.unitCount,
        p.noteCount,
      ]);
      styleTableBodyRow(r, mpIdx);
      mpIdx += 1;
    }
  }
  wsModelPart.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: 6 },
  };
  applyAutoColumnWidths(wsModelPart, [22, 18, 15, 15, 14, 12]);

  const dateTag = new Date().toISOString().slice(0, 10);
  const sectionSlug = resolvedSectionLabel
    ? sanitizeFileSegment(resolvedSectionLabel)
    : '';
  const fileName = sectionSlug
    ? `${sectionSlug}-${filenamePrefix}-${dateTag}.xlsx`
    : `${filenamePrefix}-${dateTag}.xlsx`;
  const rawBuffer = await wb.xlsx.writeBuffer();
  const bytes =
    rawBuffer instanceof Uint8Array
      ? rawBuffer
      : new Uint8Array(rawBuffer as ArrayBuffer);

  return saveOrShareFile(
    bytes,
    fileName,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
}
