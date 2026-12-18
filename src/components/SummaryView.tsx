import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  BookmarkPlus,
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Lock,
  Printer,
  Trash2,
} from 'lucide-react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  LabelList,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  DefectNote,
  DispositionType,
  LocationSpec,
  PartSpec,
  ProductModel,
  ProductionLineSpec,
  ResponsibleSectionSpec,
  SavedSummarySnapshot,
  StageType,
  SummaryFilter,
} from '../types/qc';
import {
  exportCsvFile,
  exportSummaryToExcel,
  generateQCSummary,
  ParetoItem,
} from '../utils/summary';
import { matchesSectionScope } from '../utils/validation';

import type { SectionAccountSpec } from '../services/qcCloudSync';

interface SummaryViewProps {
  models: ProductModel[];
  parts: PartSpec[];
  sections: ResponsibleSectionSpec[];
  lines: ProductionLineSpec[];
  locations?: LocationSpec[];
  notes: DefectNote[];
  activeSection?: string;
  isSectionLocked?: boolean;
  lineEnabled?: boolean;
  sectionAccounts?: SectionAccountSpec[];
  savedSnapshots: SavedSummarySnapshot[];
  onSaveSnapshot: (snapshot: SavedSummarySnapshot) => void;
  onDeleteSnapshot: (id: string) => void;
  onNotify?: (title: string, message?: string, type?: 'success' | 'error') => void;
}

type ChartDimension =
  | 'combined'
  | 'section'
  | 'entrySection'
  | 'line'
  | 'model'
  | 'part'
  | 'date';

const DEFAULT_FILTER: SummaryFilter = {
  datePreset: 'all',
  startDate: '2026-11-01',
  endDate: '2026-11-29',
  line: 'ALL',
  modelId: 'ALL',
  partId: 'ALL',
  stage: 'ALL',
  disposition: 'ALL',
  responsibleSection: 'ALL',
  entrySection: 'ALL',
};

interface CombinedChartPoint {
  key: string;
  label: string;
  primaryTick: string;
  secondaryTick: string;
  sectionName?: string;
  modelName?: string;
  partName?: string;
  rejectedUnits: number;
  reworkUnits: number;
  unitCount: number;
  locationUnits?: Record<string, number>;
  noteCount: number;
  sharePercent: number;
  rejRatePct: number;
  rightMetricPct: number;
}

function truncateText(text: string, maxLen: number): string {
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: CombinedChartPoint }>;
  isDaily: boolean;
}

const CustomQCTooltip: React.FC<CustomTooltipProps> = ({ active, payload, isDaily }) => {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  return (
    <div className="min-w-[230px] rounded-xl border border-slate-700/80 bg-[#0b1f3b] px-4 py-3 text-xs text-white shadow-xl">
      {pt.sectionName && pt.modelName && pt.partName ? (
        <div className="border-b border-white/15 pb-2">
          <div className="font-semibold text-white">{pt.sectionName}</div>
          <div className="mt-0.5 text-[11px] text-sky-200">
            {pt.modelName} · {pt.partName}
          </div>
        </div>
      ) : (
        <div className="border-b border-white/15 pb-2 font-semibold text-white">
          {pt.label}
        </div>
      )}

      <div className="mt-2 space-y-1.5 font-mono tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 font-sans text-slate-300">
            <span className="h-2 w-2 rounded-xs bg-red-500" />
            Rejected Qty
          </span>
          <span className="font-semibold text-red-300">{pt.rejectedUnits}</span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 font-sans text-slate-300">
            <span className="h-2 w-2 rounded-xs bg-amber-400" />
            Rework Qty
          </span>
          <span className="font-semibold text-amber-300">{pt.reworkUnits}</span>
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-white/10 pt-1.5">
          <span className="inline-flex items-center gap-1.5 font-sans text-slate-200">
            <span className="h-2 w-2 rounded-full bg-blue-400" />
            Total Qty
          </span>
          <span className="font-bold text-white">{pt.unitCount}</span>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2 font-mono text-[11px] tabular-nums text-slate-300">
        <span>Rej Rate: {pt.rejRatePct}%</span>
        <span>
          {isDaily ? `Entries: ${pt.noteCount}` : `Cum. Pareto: ${pt.rightMetricPct}%`}
        </span>
      </div>

      {pt.locationUnits && Object.keys(pt.locationUnits).length > 0 && (
        <div className="mt-1 font-mono text-[11px] tabular-nums text-sky-200/90">
          Location:{' '}
          {Object.entries(pt.locationUnits)
            .sort((a, b) => b[1] - a[1])
            .map(([loc, qty]) => `${loc} ${qty}`)
            .join(' · ')}
        </div>
      )}
    </div>
  );
};

interface ExecutiveCombinedQCChartProps {
  data: CombinedChartPoint[];
  isCombinedView: boolean;
  isDaily: boolean;
}

const ExecutiveCombinedQCChart: React.FC<ExecutiveCombinedQCChartProps> = ({
  data,
  isCombinedView,
  isDaily,
}) => {
  const [showRejected, setShowRejected] = useState(true);
  const [showRework, setShowRework] = useState(true);
  const [showTrend, setShowTrend] = useState(true);
  const [showRightLine, setShowRightLine] = useState(true);
  const [showAllRows, setShowAllRows] = useState(false);

  const visibleData = useMemo(
    () => (showAllRows ? data : data.slice(0, isDaily ? 14 : 9)),
    [data, showAllRows, isDaily]
  );

  const topItem = data[0] ?? null;
  const minChartWidth = Math.max(580, visibleData.length * (isCombinedView ? 102 : 84));

  const renderAxisTick = (props: {
    x?: string | number;
    y?: string | number;
    index?: number;
  }) => {
    const xPos = Number(props.x ?? 0);
    const yPos = Number(props.y ?? 0);
    const idx = typeof props.index === 'number' ? props.index : -1;
    const item = idx >= 0 ? visibleData[idx] : undefined;
    if (!item) return <g />;

    const line1 = truncateText(item.primaryTick, isCombinedView ? 14 : 15);
    const line2 = truncateText(item.secondaryTick, isCombinedView ? 18 : 16);

    return (
      <g transform={`translate(${xPos},${yPos})`}>
        <text
          x={0}
          y={0}
          dy={14}
          textAnchor="middle"
          fill="#0f172a"
          fontSize={11}
          fontWeight={600}
        >
          {line1}
        </text>
        <text
          x={0}
          y={0}
          dy={29}
          textAnchor="middle"
          fill="#64748b"
          fontSize={10}
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        >
          {line2}
        </text>
      </g>
    );
  };

  return (
    <div className="mt-4 space-y-4">
      {/* Executive Spotlight Strip + Interactive Layer Controls */}
      <div className="flex flex-col gap-3 rounded-lg bg-slate-50 p-3.5 lg:flex-row lg:items-center lg:justify-between">
        {topItem ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span className="font-medium text-slate-500">Top Focus:</span>
            <span className="font-semibold text-slate-900">{topItem.label}</span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="font-mono font-semibold tabular-nums text-red-700">
              Rej {topItem.rejectedUnits}
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="font-mono font-semibold tabular-nums text-amber-700">
              Rew {topItem.reworkUnits}
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="font-mono font-semibold tabular-nums text-blue-700">
              Total {topItem.unitCount} ({topItem.sharePercent}%)
            </span>
          </div>
        ) : (
          <div className="text-xs text-slate-500">No items in scope</div>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowRejected((v) => !v)}
            className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
              showRejected
                ? 'border-red-200 bg-white text-slate-900 shadow-2xs'
                : 'border-slate-200 bg-slate-100 text-slate-400'
            }`}
          >
            <span
              className={`h-2.5 w-2.5 rounded-xs ${
                showRejected ? 'bg-red-600' : 'bg-slate-300'
              }`}
            />
            <span>Rejected</span>
          </button>

          <button
            type="button"
            onClick={() => setShowRework((v) => !v)}
            className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
              showRework
                ? 'border-amber-200 bg-white text-slate-900 shadow-2xs'
                : 'border-slate-200 bg-slate-100 text-slate-400'
            }`}
          >
            <span
              className={`h-2.5 w-2.5 rounded-xs ${
                showRework ? 'bg-amber-500' : 'bg-slate-300'
              }`}
            />
            <span>Rework</span>
          </button>

          <button
            type="button"
            onClick={() => setShowTrend((v) => !v)}
            className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
              showTrend
                ? 'border-blue-200 bg-white text-slate-900 shadow-2xs'
                : 'border-slate-200 bg-slate-100 text-slate-400'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                showTrend ? 'bg-blue-700' : 'bg-slate-300'
              }`}
            />
            <span>Total Trend</span>
          </button>

          <button
            type="button"
            onClick={() => setShowRightLine((v) => !v)}
            className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
              showRightLine
                ? 'border-teal-200 bg-white text-slate-900 shadow-2xs'
                : 'border-slate-200 bg-slate-100 text-slate-400'
            }`}
          >
            <span
              className={`h-0.5 w-3 ${showRightLine ? 'bg-teal-700' : 'bg-slate-300'}`}
            />
            <span>{isDaily ? 'Rej %' : 'Pareto %'}</span>
          </button>

          {data.length > (isDaily ? 14 : 9) && (
            <button
              type="button"
              onClick={() => setShowAllRows((v) => !v)}
              className="min-h-[32px] rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              {showAllRows ? 'Show Top' : `Show All (${data.length})`}
            </button>
          )}
        </div>
      </div>

      {/* Responsive Recharts ComposedChart */}
      {visibleData.length === 0 ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-8 text-center text-xs text-slate-500">
          No chart data available for the active filter.
        </div>
      ) : (
        <div className="w-full overflow-x-auto pb-1">
          <div style={{ minWidth: `${minChartWidth}px`, height: 350 }}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={visibleData}
                margin={{ top: 26, right: 18, left: 4, bottom: 16 }}
              >
                <defs>
                  <linearGradient id="qcRejGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#dc2626" stopOpacity={0.96} />
                    <stop offset="100%" stopColor="#ef4444" stopOpacity={0.88} />
                  </linearGradient>
                  <linearGradient id="qcRewGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#f59e0b" stopOpacity={0.96} />
                    <stop offset="100%" stopColor="#d97706" stopOpacity={0.88} />
                  </linearGradient>
                  <linearGradient id="qcAreaFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#1d4ed8" stopOpacity={0.18} />
                    <stop offset="100%" stopColor="#1d4ed8" stopOpacity={0.01} />
                  </linearGradient>
                </defs>

                <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />

                <XAxis
                  dataKey="key"
                  interval={0}
                  height={50}
                  tick={renderAxisTick}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />

                <YAxis
                  yAxisId="qty"
                  allowDecimals={false}
                  width={42}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#64748b', fontSize: 11, fontFamily: 'ui-monospace, monospace' }}
                />

                <YAxis
                  yAxisId="pct"
                  orientation="right"
                  domain={[0, 100]}
                  unit="%"
                  width={44}
                  axisLine={false}
                  tickLine={false}
                  hide={!showRightLine}
                  tick={{ fill: '#0f766e', fontSize: 11, fontFamily: 'ui-monospace, monospace' }}
                />

                <Tooltip
                  cursor={{ fill: 'rgba(29, 78, 216, 0.06)' }}
                  content={<CustomQCTooltip isDaily={isDaily} />}
                />

                {showTrend && (
                  <Area
                    yAxisId="qty"
                    type="monotone"
                    dataKey="unitCount"
                    stroke="#1d4ed8"
                    strokeWidth={2.5}
                    fill="url(#qcAreaFill)"
                    dot={{ r: 4, fill: '#1d4ed8', stroke: '#ffffff', strokeWidth: 2 }}
                    activeDot={{ r: 6, fill: '#1d4ed8', stroke: '#dbeafe', strokeWidth: 4 }}
                    animationDuration={450}
                  >
                    <LabelList
                      dataKey="unitCount"
                      position="top"
                      offset={10}
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        fill: '#1e3a8a',
                        fontFamily: 'ui-monospace, monospace',
                      }}
                    />
                  </Area>
                )}

                {showRejected && (
                  <Bar
                    yAxisId="qty"
                    dataKey="rejectedUnits"
                    stackId="qc"
                    fill="url(#qcRejGrad)"
                    stroke="#ffffff"
                    strokeWidth={1}
                    maxBarSize={44}
                    radius={[3, 3, 0, 0]}
                    animationDuration={420}
                  />
                )}

                {showRework && (
                  <Bar
                    yAxisId="qty"
                    dataKey="reworkUnits"
                    stackId="qc"
                    fill="url(#qcRewGrad)"
                    stroke="#ffffff"
                    strokeWidth={1}
                    maxBarSize={44}
                    radius={[5, 5, 0, 0]}
                    animationDuration={420}
                  />
                )}

                {showRightLine && (
                  <Line
                    yAxisId="pct"
                    type="monotone"
                    dataKey="rightMetricPct"
                    stroke="#0f766e"
                    strokeWidth={2}
                    strokeDasharray="5 4"
                    dot={{ r: 3, fill: '#0f766e', stroke: '#ffffff', strokeWidth: 1.5 }}
                    activeDot={{ r: 5, fill: '#0f766e', stroke: '#ccfbf1', strokeWidth: 3 }}
                    animationDuration={480}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
};

export const SummaryView: React.FC<SummaryViewProps> = ({
  models,
  parts,
  sections,
  lines,
  locations = [],
  notes,
  activeSection = '',
  isSectionLocked = false,
  sectionAccounts = [],
  savedSnapshots,
  onSaveSnapshot,
  onDeleteSnapshot,
  onNotify,
}) => {
  const lockedSectionName = activeSection.trim();
  const [filter, setFilter] = useState<SummaryFilter>(() => ({
    ...DEFAULT_FILTER,
    entrySection: isSectionLocked && lockedSectionName ? lockedSectionName : 'ALL',
  }));
  const [chartDimension, setChartDimension] = useState<ChartDimension>('combined');
  const [snapshotTitle, setSnapshotTitle] = useState('');
  const [copied, setCopied] = useState(false);
  const [activeReportModal, setActiveReportModal] =
    useState<SavedSummarySnapshot | null>(null);

  useEffect(() => {
    if (isSectionLocked && lockedSectionName) {
      setFilter((prev) =>
        prev.entrySection === lockedSectionName
          ? prev
          : { ...prev, entrySection: lockedSectionName }
      );
      if (chartDimension === 'entrySection') {
        setChartDimension('combined');
      }
    }
  }, [isSectionLocked, lockedSectionName, chartDimension]);

  const scopedModels = useMemo(
    () =>
      isSectionLocked && lockedSectionName
        ? models.filter((m) => matchesSectionScope(m.sectionNames, lockedSectionName))
        : models,
    [isSectionLocked, lockedSectionName, models]
  );

  const scopedParts = useMemo(
    () =>
      isSectionLocked && lockedSectionName
        ? parts.filter((p) => matchesSectionScope(p.sectionNames, lockedSectionName))
        : parts,
    [isSectionLocked, lockedSectionName, parts]
  );

  const scopedSections = useMemo(
    () =>
      isSectionLocked && lockedSectionName
        ? sections.filter((s) => matchesSectionScope(s.sectionNames, lockedSectionName))
        : sections,
    [isSectionLocked, lockedSectionName, sections]
  );

  const scopedLines = useMemo(
    () =>
      isSectionLocked && lockedSectionName
        ? lines.filter((l) => matchesSectionScope(l.sectionNames, lockedSectionName))
        : lines,
    [isSectionLocked, lockedSectionName, lines]
  );

  const scopedLocations = useMemo(
    () =>
      isSectionLocked && lockedSectionName
        ? locations.filter((loc) => matchesSectionScope(loc.sectionNames, lockedSectionName))
        : locations,
    [isSectionLocked, lockedSectionName, locations]
  );

  const visibleSnapshots = useMemo(() => {
    if (!isSectionLocked || !lockedSectionName) return savedSnapshots;
    const target = lockedSectionName.toLowerCase();
    return savedSnapshots.filter(
      (snap) => (snap.filter.entrySection ?? '').trim().toLowerCase() === target
    );
  }, [isSectionLocked, lockedSectionName, savedSnapshots]);

  const summary = useMemo(
    () => generateQCSummary(notes, filter, models, parts, activeSection),
    [notes, filter, models, parts, activeSection]
  );

  const combinedSectionModelPartData = useMemo<CombinedChartPoint[]>(() => {
    const modelMap = new Map(models.map((m) => [m.id, m.name]));
    const partMap = new Map(parts.map((p) => [p.id, p.name]));

    const map = new Map<
      string,
      {
        sectionName: string;
        modelName: string;
        partName: string;
        rejectedUnits: number;
        reworkUnits: number;
        unitCount: number;
        locationUnits: Record<string, number>;
        noteCount: number;
      }
    >();

    for (const n of summary.filteredNotes) {
      const secName = n.responsibleSection || 'Unassigned';
      const modName = modelMap.get(n.modelId) ?? 'Unknown Model';
      const prtName = partMap.get(n.partId) ?? 'Unknown Part';
      const k = `${secName}__${n.modelId}__${n.partId}`;
      const rej = n.disposition === 'Rejected' ? n.affectedQty : 0;
      const rew = n.disposition === 'Rework' ? n.affectedQty : 0;
      const locName = (n.stage ?? 'Before').trim() || 'Unspecified';

      const cur = map.get(k);
      if (cur) {
        cur.rejectedUnits += rej;
        cur.reworkUnits += rew;
        cur.unitCount += n.affectedQty;
        cur.locationUnits[locName] = (cur.locationUnits[locName] ?? 0) + n.affectedQty;
        cur.noteCount += 1;
      } else {
        map.set(k, {
          sectionName: secName,
          modelName: modName,
          partName: prtName,
          rejectedUnits: rej,
          reworkUnits: rew,
          unitCount: n.affectedQty,
          locationUnits: { [locName]: n.affectedQty },
          noteCount: 1,
        });
      }
    }

    const sorted = Array.from(map.entries())
      .map(([key, v]) => ({ key, ...v }))
      .sort((a, b) => b.unitCount - a.unitCount || b.rejectedUnits - a.rejectedUnits);

    let running = 0;
    const totalAll = summary.totalAffectedUnits || 1;
    return sorted.map((it) => {
      running += it.unitCount;
      const sharePercent =
        summary.totalAffectedUnits > 0
          ? Math.round((it.unitCount / summary.totalAffectedUnits) * 1000) / 10
          : 0;
      const rejRatePct =
        it.unitCount > 0 ? Math.round((it.rejectedUnits / it.unitCount) * 100) : 0;
      return {
        key: it.key,
        label: `${it.sectionName} · ${it.modelName} · ${it.partName}`,
        primaryTick: it.sectionName,
        secondaryTick: `${it.modelName} · ${it.partName}`,
        sectionName: it.sectionName,
        modelName: it.modelName,
        partName: it.partName,
        rejectedUnits: it.rejectedUnits,
        reworkUnits: it.reworkUnits,
        unitCount: it.unitCount,
        locationUnits: it.locationUnits,
        noteCount: it.noteCount,
        sharePercent,
        rejRatePct,
        rightMetricPct: Math.min(100, Math.round((running / totalAll) * 100)),
      };
    });
  }, [summary.filteredNotes, summary.totalAffectedUnits, models, parts]);

  const activeChartData = useMemo<CombinedChartPoint[]>(() => {
    if (chartDimension === 'combined') return combinedSectionModelPartData;

    const source: ParetoItem[] =
      chartDimension === 'section'
        ? summary.sectionPareto
        : chartDimension === 'entrySection'
          ? summary.entrySectionPareto
          : chartDimension === 'line'
            ? summary.linePareto
            : chartDimension === 'model'
              ? summary.modelPareto
              : chartDimension === 'part'
                ? summary.partPareto
                : summary.dateTrend;

    let running = 0;
    const totalAll = summary.totalAffectedUnits || 1;
    return source.map((it) => {
      running += it.unitCount;
      const rejRatePct =
        it.unitCount > 0 ? Math.round((it.rejectedUnits / it.unitCount) * 100) : 0;
      return {
        key: it.key,
        label: it.label,
        primaryTick: it.label,
        secondaryTick: `Rej ${it.rejectedUnits} · Rew ${it.reworkUnits}`,
        rejectedUnits: it.rejectedUnits,
        reworkUnits: it.reworkUnits,
        unitCount: it.unitCount,
        noteCount: it.noteCount,
        sharePercent: it.sharePercent,
        rejRatePct,
        rightMetricPct:
          chartDimension === 'date'
            ? rejRatePct
            : Math.min(100, Math.round((running / totalAll) * 100)),
      };
    });
  }, [chartDimension, combinedSectionModelPartData, summary]);

  const locationBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { name: string; rejected: number; rework: number; total: number }
    >();
    for (const n of summary.filteredNotes) {
      const stage = (n.stage ?? 'Before').trim() || 'Unspecified';
      const cur = map.get(stage) ?? { name: stage, rejected: 0, rework: 0, total: 0 };
      if (n.disposition === 'Rejected') cur.rejected += n.affectedQty;
      else cur.rework += n.affectedQty;
      cur.total += n.affectedQty;
      map.set(stage, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  }, [summary.filteredNotes]);

  const availablePartsForFilter = useMemo(() => {
    if (filter.modelId === 'ALL') return scopedParts;
    return scopedParts.filter((p) => p.compatibleModelIds.includes(filter.modelId));
  }, [scopedParts, filter.modelId]);

  const allLocations = useMemo(() => {
    const s = new Set<string>(
      scopedLocations.length > 0 ? scopedLocations.map((loc) => loc.name) : ['Before', 'After']
    );
    for (const n of notes) {
      if (n.stage?.trim()) s.add(n.stage.trim());
    }
    return Array.from(s);
  }, [scopedLocations, notes]);

  const allLines = useMemo(() => {
    const s = new Set<string>(scopedLines.map((ln) => ln.name));
    for (const n of notes) {
      if (n.line) s.add(n.line);
    }
    return Array.from(s);
  }, [scopedLines, notes]);

  const allSections = useMemo(() => {
    const s = new Set<string>(scopedSections.map((sec) => sec.name));
    for (const n of notes) {
      if (n.responsibleSection) s.add(n.responsibleSection);
    }
    return Array.from(s);
  }, [scopedSections, notes]);

  const { allEntrySections, hasUnassignedEntrySection, entrySectionBreakdown } = useMemo(() => {
    const s = new Set<string>();
    let hasUnassigned = false;
    for (const acc of sectionAccounts) {
      const trimmed = acc.sectionName.trim();
      if (trimmed) s.add(trimmed);
    }
    const map = new Map<
      string,
      { sectionLabel: string; entries: number; rejectedQty: number; reworkQty: number; totalQty: number }
    >();
    for (const n of notes) {
      const trimmed = n.sectionName?.trim();
      if (trimmed) s.add(trimmed);
      else hasUnassigned = true;

      const key = trimmed || 'Unassigned';
      const rej = n.disposition === 'Rejected' ? n.affectedQty : 0;
      const rew = n.disposition === 'Rework' ? n.affectedQty : 0;
      const cur = map.get(key);
      if (cur) {
        cur.entries += 1;
        cur.rejectedQty += rej;
        cur.reworkQty += rew;
        cur.totalQty += n.affectedQty;
      } else {
        map.set(key, {
          sectionLabel: key,
          entries: 1,
          rejectedQty: rej,
          reworkQty: rew,
          totalQty: n.affectedQty,
        });
      }
    }
    const breakdown = Array.from(map.values()).sort(
      (a, b) => b.totalQty - a.totalQty || a.sectionLabel.localeCompare(b.sectionLabel)
    );
    return {
      allEntrySections: Array.from(s).sort((a, b) => a.localeCompare(b)),
      hasUnassignedEntrySection: hasUnassigned,
      entrySectionBreakdown: breakdown,
    };
  }, [sectionAccounts, notes]);

  const activeModelsCount = useMemo(
    () => scopedModels.filter((m) => m.status === 'Active').length,
    [scopedModels]
  );
  const activePartsCount = useMemo(
    () => scopedParts.filter((p) => p.active).length,
    [scopedParts]
  );
  const activeLinesCount = useMemo(
    () => scopedLines.filter((l) => l.active).length,
    [scopedLines]
  );
  const activeSectionsCount = useMemo(
    () => scopedSections.filter((s) => s.active).length,
    [scopedSections]
  );

  const handleCopyReport = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const exportSectionLabel =
    filter.entrySection &&
    filter.entrySection !== 'ALL' &&
    filter.entrySection !== 'Unassigned'
      ? filter.entrySection
      : activeSection;

  const handleExportExcel = async (sectionOverride?: string) => {
    const targetSection = sectionOverride ?? exportSectionLabel;
    const targetSummary =
      sectionOverride !== undefined
        ? generateQCSummary(
            notes,
            { ...filter, entrySection: sectionOverride },
            models,
            parts,
            sectionOverride
          )
        : summary;
    const slug = sectionOverride
      ? `royal-fan-qc-${sectionOverride.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
      : 'royal-fan-qc-summary';
    const res = await exportSummaryToExcel(
      targetSummary,
      models,
      parts,
      slug,
      targetSection
    );
    onNotify?.(
      res.ok ? 'Excel Exported' : 'Excel Export Failed',
      res.message,
      res.ok ? 'success' : 'error'
    );
  };

  const handleExportCsv = async () => {
    const res = await exportCsvFile(
      summary.filteredNotes,
      models,
      parts,
      'qc-summary',
      exportSectionLabel
    );
    onNotify?.(
      res.ok ? 'CSV Exported' : 'CSV Export Failed',
      res.message,
      res.ok ? 'success' : 'error'
    );
  };

  const handleSaveSnapshot = (e: React.FormEvent) => {
    e.preventDefault();
    const title =
      snapshotTitle.trim() ||
      `QC Summary · ${
        filter.modelId === 'ALL'
          ? 'All Models'
          : models.find((m) => m.id === filter.modelId)?.name ?? 'Filtered'
      } (${new Date().toLocaleDateString()})`;

    const snap: SavedSummarySnapshot = {
      id: `sum-${Date.now().toString().slice(-6)}`,
      title,
      generatedAt: new Date().toISOString(),
      filter: { ...filter },
      totalNotes: summary.totalNotes,
      totalUnits: summary.totalAffectedUnits,
      rejectedUnits: summary.totalRejectedUnits,
      reworkUnits: summary.totalReworkUnits,
      reportText: summary.executiveText,
    };

    onSaveSnapshot(snap);
    setSnapshotTitle('');
  };

  return (
    <div className="space-y-6">
      {/* ROYAL FAN INDUSTRY OVERVIEW KPI STRIP (MOVED FROM ENTRY TAB) */}
      <section className="grid grid-cols-2 divide-x divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white lg:grid-cols-4 lg:divide-y-0">
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">Rejected Qty</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-red-700">
            {summary.totalRejectedUnits}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {summary.byDisposition.Rejected} entries
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">Rework Qty</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-amber-700">
            {summary.totalReworkUnits}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {summary.byDisposition.Rework} entries
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">Total Affected Qty</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-slate-900">
            {summary.totalAffectedUnits}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {summary.totalNotes} total entries
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">Catalog Active</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-blue-700">
            {activeModelsCount} / {activePartsCount}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {activeLinesCount} lines · {activeSectionsCount} sections
          </div>
        </div>
      </section>

      {/* SUMMARY SCOPE & EXPORT TOOLBAR */}
      <section className="no-print rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              QC Summary Builder
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Filter by Date, Line, Model, Part, Location, Status, or Responsible Section
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleExportExcel()}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap cursor-pointer"
            >
              <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
              <span>Export Excel (.xlsx)</span>
            </button>

            <button
              type="button"
              onClick={() => void handleExportCsv()}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              <Download className="h-4 w-4" />
              <span>Export CSV</span>
            </button>

            <button
              type="button"
              onClick={() => handleCopyReport(summary.executiveText)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4 text-emerald-700" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" />
                  <span>Copy Text</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              <Printer className="h-4 w-4" />
              <span>Print</span>
            </button>
          </div>
        </div>

        {/* Filter Controls */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          <div>
            <label
              htmlFor="sum-date"
              className="block text-xs font-semibold text-slate-700"
            >
              Date Window
            </label>
            <select
              id="sum-date"
              value={filter.datePreset}
              onChange={(e) =>
                setFilter((prev) => ({
                  ...prev,
                  datePreset: e.target.value as SummaryFilter['datePreset'],
                }))
              }
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="all">All Dates</option>
              <option value="today">Today</option>
              <option value="7d">Last 7 Days</option>
              <option value="30d">Last 30 Days</option>
              <option value="custom">Custom Range</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="sum-line"
              className="block text-xs font-semibold text-slate-700"
            >
              Line
            </label>
            <select
              id="sum-line"
              value={filter.line}
              onChange={(e) =>
                setFilter((prev) => ({ ...prev, line: e.target.value }))
              }
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="ALL">All Lines</option>
              {allLines.map((ln) => (
                <option key={ln} value={ln}>
                  {ln}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="sum-model"
              className="block text-xs font-semibold text-slate-700"
            >
              Model Name
            </label>
            <select
              id="sum-model"
              value={filter.modelId}
              onChange={(e) =>
                setFilter((prev) => ({
                  ...prev,
                  modelId: e.target.value,
                  partId: 'ALL',
                }))
              }
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="ALL">All Models</option>
              {scopedModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="sum-part"
              className="block text-xs font-semibold text-slate-700"
            >
              Part
            </label>
            <select
              id="sum-part"
              value={filter.partId}
              onChange={(e) =>
                setFilter((prev) => ({ ...prev, partId: e.target.value }))
              }
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="ALL">All Parts</option>
              {availablePartsForFilter.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="sum-stage"
              className="block text-xs font-semibold text-slate-700"
            >
              Location
            </label>
            <select
              id="sum-stage"
              value={filter.stage}
              onChange={(e) =>
                setFilter((prev) => ({
                  ...prev,
                  stage: e.target.value as StageType | 'ALL',
                }))
              }
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="ALL">All Locations</option>
              {allLocations.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="sum-disposition"
              className="block text-xs font-semibold text-slate-700"
            >
              Status
            </label>
            <select
              id="sum-disposition"
              value={filter.disposition}
              onChange={(e) =>
                setFilter((prev) => ({
                  ...prev,
                  disposition: e.target.value as DispositionType | 'ALL',
                }))
              }
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="ALL">All (Rejected &amp; Rework)</option>
              <option value="Rejected">Rejected Only</option>
              <option value="Rework">Rework Only</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="sum-section"
              className="block text-xs font-semibold text-slate-700"
            >
              Responsible Section
            </label>
            <select
              id="sum-section"
              value={filter.responsibleSection}
              onChange={(e) =>
                setFilter((prev) => ({
                  ...prev,
                  responsibleSection: e.target.value,
                }))
              }
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="ALL">All Sections</option>
              {allSections.map((sec) => (
                <option key={sec} value={sec}>
                  {sec}
                </option>
              ))}
            </select>
          </div>

          {!isSectionLocked && (
            <div>
              <label
                htmlFor="sum-entry-section"
                className="block text-xs font-semibold text-slate-700"
              >
                Entry Section (User)
              </label>
              <select
                id="sum-entry-section"
                value={filter.entrySection ?? 'ALL'}
                onChange={(e) =>
                  setFilter((prev) => ({
                    ...prev,
                    entrySection: e.target.value,
                  }))
                }
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value="ALL">All User Sections</option>
                {allEntrySections.map((sec) => (
                  <option key={sec} value={sec}>
                    {sec}
                  </option>
                ))}
                {hasUnassignedEntrySection && (
                  <option value="Unassigned">Unassigned</option>
                )}
              </select>
            </div>
          )}
        </div>

        {isSectionLocked && lockedSectionName ? (
          <div className="mt-4 flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-xs text-blue-950">
            <Lock className="h-4 w-4 shrink-0 text-blue-700" />
            <span>
              Summary scoped strictly to Section: <strong>{lockedSectionName}</strong>
            </span>
          </div>
        ) : (
          (allEntrySections.length > 0 || hasUnassignedEntrySection) && (
            <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3.5">
              <span className="mr-1 text-xs font-semibold text-slate-500">User Section:</span>
              <button
                type="button"
                onClick={() => setFilter((prev) => ({ ...prev, entrySection: 'ALL' }))}
                className={`min-h-[34px] rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                  (filter.entrySection ?? 'ALL') === 'ALL'
                    ? 'border-[#0b1f3b] bg-[#0b1f3b] text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                All Sections
              </button>
              {allEntrySections.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setFilter((prev) => ({ ...prev, entrySection: sec }))}
                  className={`min-h-[34px] rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                    filter.entrySection === sec
                      ? 'border-blue-700 bg-blue-700 text-white'
                      : 'border-slate-200 bg-white text-slate-800 hover:border-blue-300 hover:bg-blue-50/40'
                  }`}
                >
                  {sec}
                </button>
              ))}
              {hasUnassignedEntrySection && (
                <button
                  type="button"
                  onClick={() => setFilter((prev) => ({ ...prev, entrySection: 'Unassigned' }))}
                  className={`min-h-[34px] rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                    filter.entrySection === 'Unassigned'
                      ? 'border-slate-800 bg-slate-800 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Unassigned
                </button>
              )}
            </div>
          )
        )}

        {filter.datePreset === 'custom' && (
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:max-w-md">
            <div>
              <label
                htmlFor="sum-start"
                className="block text-xs font-semibold text-slate-700"
              >
                Start Date
              </label>
              <input
                id="sum-start"
                type="date"
                value={filter.startDate}
                onChange={(e) =>
                  setFilter((prev) => ({ ...prev, startDate: e.target.value }))
                }
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900"
              />
            </div>
            <div>
              <label
                htmlFor="sum-end"
                className="block text-xs font-semibold text-slate-700"
              >
                End Date
              </label>
              <input
                id="sum-end"
                type="date"
                value={filter.endDate}
                onChange={(e) =>
                  setFilter((prev) => ({ ...prev, endDate: e.target.value }))
                }
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900"
              />
            </div>
          </div>
        )}

        {/* Save Snapshot Form */}
        <form
          onSubmit={handleSaveSnapshot}
          className="mt-4 flex flex-col gap-2 border-t border-slate-200 pt-4 sm:flex-row sm:items-center"
        >
          <input
            type="text"
            value={snapshotTitle}
            onChange={(e) => setSnapshotTitle(e.target.value)}
            placeholder="Snapshot title (optional)"
            className="min-h-[44px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap cursor-pointer"
          >
            <BookmarkPlus className="h-4 w-4" />
            <span>Save Summary</span>
          </button>
        </form>
      </section>

      {/* BREAKDOWNS + COMBINED GRAPH */}
      {summary.totalNotes === 0 ? (
        <section className="rounded-xl border border-slate-200 bg-white p-10 text-center">
          <FileText className="mx-auto h-9 w-9 text-slate-300" />
          <p className="mt-3 text-sm font-medium text-slate-900">
            No records in this summary scope
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Adjust Date, Line, Model, Part, Status, or Responsible Section filters above.
          </p>
        </section>
      ) : (
        <>
          {/* EXECUTIVE COMBINED QC GRAPH (RESPONSIBLE SECTION + MODEL + PART) */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex items-start gap-2.5">
                <BarChart3 className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" />
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Combined QC Graph (Section · Model · Part)
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Responsible Section, Model, and Part combined with stacked Rejected/Rework bars, Total Trend, and Pareto %
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
                {(
                  [
                    { id: 'combined', label: 'Combined (Sec·Model·Part)' },
                    { id: 'entrySection', label: 'By User Section' },
                    { id: 'section', label: 'By Section' },
                    { id: 'line', label: 'By Line' },
                    { id: 'model', label: 'By Model' },
                    { id: 'part', label: 'By Part' },
                    { id: 'date', label: 'Daily Trend' },
                  ] as const
                )
                  .filter((tab) => !isSectionLocked || tab.id !== 'entrySection')
                  .map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setChartDimension(tab.id)}
                      className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        chartDimension === tab.id
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
              </div>
            </div>

            <ExecutiveCombinedQCChart
              data={activeChartData}
              isCombinedView={chartDimension === 'combined'}
              isDaily={chartDimension === 'date'}
            />

            {/* INLINE LOCATION & STATUS SUMMARY STRIP */}
            <div className="mt-5 grid grid-cols-1 divide-y divide-slate-200 border-t border-slate-200 pt-4 md:grid-cols-2 md:divide-x md:divide-y-0">
              <div className="pb-4 md:pb-0 md:pr-6">
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-900">
                    Location Split
                  </span>
                  <span className="font-mono tabular-nums text-slate-600">
                    {locationBreakdown.length > 0
                      ? locationBreakdown.map((item) => `${item.name} ${item.total}`).join(' · ')
                      : 'No data'}
                  </span>
                </div>
                <div className="mt-2 flex h-2 w-full overflow-hidden rounded-full bg-slate-200">
                  {summary.totalAffectedUnits > 0 &&
                    locationBreakdown.map((item, idx) => {
                      const barColors = [
                        'bg-blue-700',
                        'bg-sky-400',
                        'bg-indigo-500',
                        'bg-cyan-600',
                        'bg-slate-500',
                      ];
                      return (
                        <div
                          key={item.name}
                          className={`h-full ${barColors[idx % barColors.length]}`}
                          style={{
                            width: `${Math.round((item.total / summary.totalAffectedUnits) * 100)}%`,
                          }}
                          title={`${item.name}: ${item.total}`}
                        />
                      );
                    })}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums text-slate-600">
                  {locationBreakdown.map((item) => (
                    <span key={item.name}>
                      {item.name}: Rej {item.rejected} · Rew {item.rework}
                    </span>
                  ))}
                </div>
              </div>

              <div className="pt-4 md:pl-6 md:pt-0">
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-900">
                    Status Split (Rejected vs Rework)
                  </span>
                  <span className="font-mono tabular-nums text-slate-600">
                    {summary.totalAffectedUnits > 0
                      ? `${Math.round(
                          (summary.totalRejectedUnits / summary.totalAffectedUnits) * 100
                        )}% Rejected`
                      : '0% Rejected'}
                  </span>
                </div>
                <div className="mt-2 flex h-2 w-full overflow-hidden rounded-full bg-slate-200">
                  {summary.totalAffectedUnits > 0 && (
                    <>
                      <div
                        className="h-full bg-red-600"
                        style={{
                          width: `${Math.round(
                            (summary.totalRejectedUnits / summary.totalAffectedUnits) * 100
                          )}%`,
                        }}
                      />
                      <div
                        className="h-full bg-amber-500"
                        style={{
                          width: `${Math.round(
                            (summary.totalReworkUnits / summary.totalAffectedUnits) * 100
                          )}%`,
                        }}
                      />
                    </>
                  )}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums text-slate-600">
                  <span className="font-semibold text-red-700">
                    Rejected Qty: {summary.totalRejectedUnits}
                  </span>
                  <span className="font-semibold text-amber-700">
                    Rework Qty: {summary.totalReworkUnits}
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* MODEL -> PART SUMMARY DIGEST */}
          <section className="rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-5 py-4 sm:px-6">
              <h3 className="text-base font-semibold text-slate-900">
                Model &amp; Part Summary Digest
              </h3>
            </div>

            <div className="divide-y divide-slate-200">
              {summary.groupedByModel.map((group) => (
                <div key={group.modelId} className="p-5 sm:p-6">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="text-sm font-semibold text-slate-900">
                      {group.modelName}
                    </div>
                    <div className="font-mono text-xs tabular-nums text-slate-600">
                      <span className="font-semibold text-red-700">
                        Rejected {group.rejectedUnits}
                      </span>{' '}
                      ·{' '}
                      <span className="font-semibold text-amber-700">
                        Rework {group.reworkUnits}
                      </span>
                    </div>
                  </div>

                  <div className="mt-4 space-y-4">
                    {group.parts.map((partGrp) => (
                      <div
                        key={partGrp.partId}
                        className="rounded-lg border border-slate-200 bg-slate-50/70 p-4"
                      >
                        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-2.5">
                          <div className="text-xs font-semibold text-slate-900">
                            {partGrp.partName}
                          </div>
                          <div className="font-mono text-xs text-slate-600 tabular-nums">
                            Rej {partGrp.rejectedUnits} / Rew {partGrp.reworkUnits}
                          </div>
                        </div>

                        <ul className="mt-3 divide-y divide-slate-200/80">
                          {partGrp.notes.map((n) => {
                            const displaySectionName = n.sectionName || activeSection;
                            return (
                              <li key={n.id} className="py-2.5 first:pt-0 last:pb-0">
                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                  <span className="font-mono text-slate-600">
                                    {n.defectCode ? (
                                      <span className="mr-1.5 font-semibold text-slate-900">
                                        #{n.defectCode}
                                      </span>
                                    ) : null}
                                    {n.inspectionDate}
                                    {displaySectionName ? (
                                      <>
                                        {' · '}
                                        <span className="font-sans font-semibold text-blue-700">
                                          {displaySectionName}
                                        </span>
                                      </>
                                    ) : null}
                                  </span>
                                  <div className="tabular-nums text-slate-700">
                                    <span className="font-semibold text-blue-700">
                                      {n.stage ?? 'Before'}
                                    </span>{' '}
                                    ·{' '}
                                    <span
                                      className={
                                        n.disposition === 'Rejected'
                                          ? 'font-semibold text-red-700'
                                          : 'font-semibold text-amber-700'
                                      }
                                    >
                                      {n.disposition} Qty {n.affectedQty}
                                    </span>{' '}
                                    · {n.responsibleSection}
                                  </div>
                                </div>
                                <p className="mt-1 text-sm text-slate-900">
                                  {n.dispositionReason}
                                </p>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
          {/* ADMIN PER-USER SECTION SUMMARY BREAKDOWN */}
          {!isSectionLocked && entrySectionBreakdown.length > 0 && (
            <section className="no-print rounded-xl border border-slate-200 bg-white">
              <div className="border-b border-slate-200 px-5 py-4 sm:px-6">
                <h3 className="text-base font-semibold text-slate-900">
                  Per-Section Summary Breakdown
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Quick overview and 1-click Excel export per Floor Section.
                </p>
              </div>
              <div className="divide-y divide-slate-200">
                {entrySectionBreakdown.map((row) => (
                  <div
                    key={row.sectionLabel}
                    className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6"
                  >
                    <div>
                      <div className="text-sm font-semibold text-slate-900">
                        {row.sectionLabel}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums text-slate-600">
                        <span>{row.entries} entries</span>
                        <span>·</span>
                        <span className="font-semibold text-red-700">
                          Rejected {row.rejectedQty}
                        </span>
                        <span>·</span>
                        <span className="font-semibold text-amber-700">
                          Rework {row.reworkQty}
                        </span>
                        <span>·</span>
                        <span className="font-semibold text-slate-900">
                          Total {row.totalQty}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setFilter((prev) => ({ ...prev, entrySection: row.sectionLabel }))
                        }
                        className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        Filter
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleExportExcel(row.sectionLabel)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
                        <span>Excel (.xlsx)</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {/* SAVED SNAPSHOTS */}
      <section className="no-print rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4 sm:px-6">
          <h3 className="text-base font-semibold text-slate-900">
            Saved Summary Snapshots ({visibleSnapshots.length})
          </h3>
        </div>

        {visibleSnapshots.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            No snapshots saved yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {visibleSnapshots.map((snap) => (
              <div
                key={snap.id}
                className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"
              >
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    {snap.title}
                  </div>
                  <div className="mt-0.5 font-mono text-xs tabular-nums text-slate-500">
                    {snap.generatedAt.slice(0, 10)} · Rejected {snap.rejectedUnits} · Rework{' '}
                    {snap.reworkUnits} · {snap.totalNotes} entries
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveReportModal(snap)}
                    className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    View
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopyReport(snap.reportText)}
                    className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Copy
                  </button>
                  {!isSectionLocked && (
                    <button
                      type="button"
                      onClick={() => onDeleteSnapshot(snap.id)}
                      className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                      aria-label="Delete snapshot"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {activeReportModal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-t-2xl border border-slate-200 bg-white p-5 sm:rounded-xl sm:p-6">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">
                {activeReportModal.title}
              </h3>
              <button
                type="button"
                onClick={() => setActiveReportModal(null)}
                className="min-h-[40px] rounded-lg px-3 text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>
            <pre className="mt-4 flex-1 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-4 font-mono text-xs leading-relaxed text-slate-800 whitespace-pre-wrap">
              {activeReportModal.reportText}
            </pre>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => handleCopyReport(activeReportModal.reportText)}
                className="min-h-[44px] rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
              >
                Copy Report
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
