import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  ClipboardCheck,
  Plus,
  RefreshCw,
  Search,
  X,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  DefectNote,
  DispositionType,
  PartSpec,
  ProductModel,
  ProductionLineSpec,
  ResponsibleSectionSpec,
} from '../types/qc';

interface DashboardViewProps {
  notes: DefectNote[];
  models: ProductModel[];
  parts: PartSpec[];
  lines?: ProductionLineSpec[];
  sections?: ResponsibleSectionSpec[];
  activeSection: string;
  inspectorName: string;
  pendingApprovalsCount?: number;
  onOpenEntries: () => void;
  onOpenReports: () => void;
}

type TimeframeKey = 'today' | '7d' | '30d' | 'all';
type ChartMetric = 'units' | 'notes';
type LogDispositionFilter = 'ALL' | DispositionType;

interface TrendBucket {
  dateKey: string;
  axisLabel: string;
  fullDate: string;
  rejectedUnits: number;
  reworkUnits: number;
  totalUnits: number;
  rejectedNotes: number;
  reworkNotes: number;
  totalNotes: number;
}

function localDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function shiftDays(base: Date, delta: number): Date {
  const d = new Date(base);
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + delta);
  return d;
}

function formatShortDate(dateKey: string): string {
  const parsed = new Date(`${dateKey}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateKey;
  return parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: TrendBucket }>;
}

const TrendTooltip: React.FC<CustomTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  return (
    <div className="min-w-[200px] rounded-md border border-slate-700 bg-[#0b1f3b] px-3.5 py-2.5 text-xs text-white shadow-lg">
      <div className="border-b border-white/15 pb-1.5 font-mono font-semibold text-white tabular-nums">
        {pt.fullDate}
      </div>
      <div className="mt-2 space-y-1 font-mono tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="font-sans text-slate-300">Rejected Qty</span>
          <span className="font-semibold text-red-300">{pt.rejectedUnits.toLocaleString()}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="font-sans text-slate-300">Rework Qty</span>
          <span className="font-semibold text-amber-300">{pt.reworkUnits.toLocaleString()}</span>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-white/10 pt-1">
          <span className="font-sans text-slate-200">Total Units</span>
          <span className="font-bold text-white">{pt.totalUnits.toLocaleString()}</span>
        </div>
        <div className="flex items-center justify-between gap-4 text-[11px] text-slate-300">
          <span className="font-sans">Defect Notes</span>
          <span>
            {pt.totalNotes} ({pt.rejectedNotes} rej / {pt.reworkNotes} rwk)
          </span>
        </div>
      </div>
    </div>
  );
};

export function DashboardView({
  notes,
  models,
  parts,
  lines = [],
  activeSection,
  inspectorName,
  pendingApprovalsCount = 0,
  onOpenEntries,
  onOpenReports,
}: DashboardViewProps) {
  const [timeframe, setTimeframe] = useState<TimeframeKey>('30d');
  const [lineFilter, setLineFilter] = useState<string>('ALL');
  const [chartMetric, setChartMetric] = useState<ChartMetric>('units');
  const [logDisposition, setLogDisposition] = useState<LogDispositionFilter>('ALL');
  const [logSearch, setLogSearch] = useState<string>('');

  const availableLines = useMemo(() => {
    const names = new Set<string>();
    lines.forEach((l) => {
      if (l.name?.trim()) names.add(l.name.trim());
    });
    notes.forEach((n) => {
      if (n.line?.trim()) names.add(n.line.trim());
    });
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [lines, notes]);

  const analytics = useMemo(() => {
    const now = new Date();
    now.setHours(12, 0, 0, 0);
    const today = localDateString(now);
    const start7d = localDateString(shiftDays(now, -6));
    const start30d = localDateString(shiftDays(now, -29));

    const scopedNotes = notes.filter((note) => {
      if (lineFilter !== 'ALL' && (note.line?.trim() || '') !== lineFilter) {
        return false;
      }
      if (timeframe === 'today') return note.inspectionDate === today;
      if (timeframe === '7d') return note.inspectionDate >= start7d;
      if (timeframe === '30d') return note.inspectionDate >= start30d;
      return true;
    });

    const modelMap = new Map(models.map((m) => [m.id, m.name]));
    const partMap = new Map(parts.map((p) => [p.id, p.name]));

    let rejectedQty = 0;
    let reworkQty = 0;
    let rejectedCount = 0;
    let reworkCount = 0;
    let todayCount = 0;
    let todayUnits = 0;

    const affectedModelIds = new Set<string>();

    const modelStats = new Map<
      string,
      { id: string; name: string; rejected: number; rework: number; total: number; notes: number }
    >();
    const sectionStats = new Map<
      string,
      { name: string; rejected: number; rework: number; total: number; notes: number }
    >();
    const lineStats = new Map<
      string,
      { name: string; rejected: number; rework: number; total: number; notes: number }
    >();
    const stageStats = new Map<
      string,
      { name: string; rejected: number; rework: number; total: number; notes: number }
    >();

    for (const note of scopedNotes) {
      const qty = Number.isFinite(note.affectedQty) ? note.affectedQty : 0;
      const isRejected = note.disposition === 'Rejected';
      if (isRejected) {
        rejectedQty += qty;
        rejectedCount += 1;
      } else {
        reworkQty += qty;
        reworkCount += 1;
      }

      if (note.inspectionDate === today) {
        todayCount += 1;
        todayUnits += qty;
      }

      affectedModelIds.add(note.modelId);

      // Model aggregation
      const mName = modelMap.get(note.modelId) || 'Unknown Model';
      const mEntry = modelStats.get(note.modelId) || {
        id: note.modelId,
        name: mName,
        rejected: 0,
        rework: 0,
        total: 0,
        notes: 0,
      };
      mEntry.total += qty;
      mEntry.notes += 1;
      if (isRejected) mEntry.rejected += qty;
      else mEntry.rework += qty;
      modelStats.set(note.modelId, mEntry);

      // Responsible section aggregation
      const secName = note.responsibleSection?.trim() || 'Unspecified';
      const sEntry = sectionStats.get(secName) || {
        name: secName,
        rejected: 0,
        rework: 0,
        total: 0,
        notes: 0,
      };
      sEntry.total += qty;
      sEntry.notes += 1;
      if (isRejected) sEntry.rejected += qty;
      else sEntry.rework += qty;
      sectionStats.set(secName, sEntry);

      // Line aggregation
      const lineName = note.line?.trim() || 'Unassigned';
      const lEntry = lineStats.get(lineName) || {
        name: lineName,
        rejected: 0,
        rework: 0,
        total: 0,
        notes: 0,
      };
      lEntry.total += qty;
      lEntry.notes += 1;
      if (isRejected) lEntry.rejected += qty;
      else lEntry.rework += qty;
      lineStats.set(lineName, lEntry);

      // Location (stage) aggregation
      const stageName = note.stage?.trim() || 'Unspecified';
      const stEntry = stageStats.get(stageName) || {
        name: stageName,
        rejected: 0,
        rework: 0,
        total: 0,
        notes: 0,
      };
      stEntry.total += qty;
      stEntry.notes += 1;
      if (isRejected) stEntry.rejected += qty;
      else stEntry.rework += qty;
      stageStats.set(stageName, stEntry);
    }

    const totalUnits = rejectedQty + reworkQty;
    const rejectedShare = totalUnits > 0 ? Math.round((rejectedQty / totalUnits) * 1000) / 10 : 0;
    const reworkShare = totalUnits > 0 ? Math.round((100 - rejectedShare) * 10) / 10 : 0;
    const avgUnitsPerNote =
      scopedNotes.length > 0 ? (totalUnits / scopedNotes.length).toFixed(1) : '0.0';

    // Build Trend Chart Buckets (use line-filtered notes for 'today' so 7-day baseline stays visible)
    const trendSourceNotes =
      timeframe === 'today'
        ? notes.filter(
            (note) => lineFilter === 'ALL' || (note.line?.trim() || '') === lineFilter
          )
        : scopedNotes;

    const byDate = new Map<
      string,
      { rejectedUnits: number; reworkUnits: number; rejectedNotes: number; reworkNotes: number }
    >();
    for (const note of trendSourceNotes) {
      const k = note.inspectionDate;
      const cur = byDate.get(k) || {
        rejectedUnits: 0,
        reworkUnits: 0,
        rejectedNotes: 0,
        reworkNotes: 0,
      };
      if (note.disposition === 'Rejected') {
        cur.rejectedUnits += note.affectedQty;
        cur.rejectedNotes += 1;
      } else {
        cur.reworkUnits += note.affectedQty;
        cur.reworkNotes += 1;
      }
      byDate.set(k, cur);
    }

    let trendKeys: string[] = [];
    if (timeframe === 'today' || timeframe === '7d') {
      trendKeys = Array.from({ length: 7 }, (_, i) => localDateString(shiftDays(now, -(6 - i))));
    } else if (timeframe === '30d') {
      trendKeys = Array.from({ length: 14 }, (_, i) => localDateString(shiftDays(now, -(13 - i))));
    } else {
      const sortedDates = [...byDate.keys()].sort((a, b) => a.localeCompare(b));
      trendKeys = sortedDates.slice(-14);
    }

    // If timeframe is 30d and older records fall between -29 and -14 with activity, fall back to active dates inside 30d if last 14 are empty
    if (timeframe === '30d' && trendKeys.every((k) => !byDate.has(k)) && byDate.size > 0) {
      trendKeys = [...byDate.keys()].sort((a, b) => a.localeCompare(b)).slice(-14);
    }

    const trendSeries: TrendBucket[] = trendKeys.map((dateKey) => {
      const bucket = byDate.get(dateKey) || {
        rejectedUnits: 0,
        reworkUnits: 0,
        rejectedNotes: 0,
        reworkNotes: 0,
      };
      return {
        dateKey,
        axisLabel: formatShortDate(dateKey),
        fullDate: dateKey,
        rejectedUnits: bucket.rejectedUnits,
        reworkUnits: bucket.reworkUnits,
        totalUnits: bucket.rejectedUnits + bucket.reworkUnits,
        rejectedNotes: bucket.rejectedNotes,
        reworkNotes: bucket.reworkNotes,
        totalNotes: bucket.rejectedNotes + bucket.reworkNotes,
      };
    });

    // Top Models with cumulative Pareto percentage
    const sortedModels = [...modelStats.values()].sort((a, b) => b.total - a.total);
    let runningModelQty = 0;
    const topModels = sortedModels.slice(0, 6).map((item) => {
      runningModelQty += item.total;
      return {
        ...item,
        sharePct: totalUnits > 0 ? Math.round((item.total / totalUnits) * 100) : 0,
        cumPct: totalUnits > 0 ? Math.round((runningModelQty / totalUnits) * 100) : 0,
      };
    });
    const maxModelQty = Math.max(1, ...topModels.map((m) => m.total));

    const topSections = [...sectionStats.values()]
      .sort((a, b) => b.total - a.total)
      .slice(0, 6)
      .map((item) => ({
        ...item,
        sharePct: totalUnits > 0 ? Math.round((item.total / totalUnits) * 100) : 0,
      }));
    const maxSectionQty = Math.max(1, ...topSections.map((s) => s.total));

    const orderedLines = [...lineStats.values()].sort((a, b) => b.total - a.total);
    const orderedStages = [...stageStats.values()].sort((a, b) => b.total - a.total);

    const enrichedNotes = [...scopedNotes]
      .sort(
        (a, b) =>
          b.inspectionDate.localeCompare(a.inspectionDate) ||
          b.createdAt.localeCompare(a.createdAt)
      )
      .map((note) => ({
        ...note,
        modelName: modelMap.get(note.modelId) || 'Unknown Model',
        partName: partMap.get(note.partId) || 'Unknown Part',
      }));

    return {
      today,
      scopedCount: scopedNotes.length,
      todayCount,
      todayUnits,
      rejectedQty,
      reworkQty,
      totalUnits,
      rejectedCount,
      reworkCount,
      rejectedShare,
      reworkShare,
      avgUnitsPerNote,
      activeModelsCount: models.filter((m) => m.status === 'Active').length,
      activePartsCount: parts.filter((p) => p.active).length,
      affectedModelsCount: affectedModelIds.size,
      trendSeries,
      topModels,
      maxModelQty,
      topSections,
      maxSectionQty,
      orderedLines,
      orderedStages,
      enrichedNotes,
    };
  }, [notes, models, parts, timeframe, lineFilter]);

  const filteredLogRows = useMemo(() => {
    const query = logSearch.trim().toLowerCase();
    return analytics.enrichedNotes
      .filter((note) => {
        if (logDisposition !== 'ALL' && note.disposition !== logDisposition) {
          return false;
        }
        if (!query) return true;
        return (
          (note.defectCode || '').toLowerCase().includes(query) ||
          note.modelName.toLowerCase().includes(query) ||
          note.partName.toLowerCase().includes(query) ||
          (note.responsibleSection || '').toLowerCase().includes(query) ||
          (note.dispositionReason || '').toLowerCase().includes(query) ||
          (note.line || '').toLowerCase().includes(query)
        );
      })
      .slice(0, 10);
  }, [analytics.enrichedNotes, logDisposition, logSearch]);

  const timeframeLabel =
    timeframe === 'today'
      ? 'Today'
      : timeframe === '7d'
        ? 'Last 7 Days'
        : timeframe === '30d'
          ? 'Last 30 Days'
          : 'All Records';

  return (
    <div className="space-y-5">
      {/* 1. INDUSTRIAL QMS CONTROL HEADER BAR */}
      <section className="rounded-lg border border-slate-200 bg-white px-5 py-4 sm:px-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <h2 className="font-display text-xl font-bold tracking-tight text-slate-950 sm:text-2xl [text-wrap:balance]">
              Quality Management Overview
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
              <span className="font-medium text-slate-700">Royal Fan Industry</span>
              <span aria-hidden="true">·</span>
              <span>Scope: {activeSection || 'All Plant Sections'}</span>
              {inspectorName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Inspector: {inspectorName}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                Date: {analytics.today}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {/* Timeframe Segmented Control */}
            <div
              role="group"
              aria-label="Dashboard timeframe filter"
              className="inline-flex items-center rounded-md border border-slate-200 bg-slate-100 p-1"
            >
              {(
                [
                  { id: 'today', label: 'Today' },
                  { id: '7d', label: '7 Days' },
                  { id: '30d', label: '30 Days' },
                  { id: 'all', label: 'All' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTimeframe(item.id)}
                  className={`min-h-[32px] rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    timeframe === item.id
                      ? 'bg-white text-slate-950 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {/* Production Line Quick Filter */}
            {availableLines.length > 0 && (
              <select
                aria-label="Filter by production line"
                value={lineFilter}
                onChange={(e) => setLineFilter(e.target.value)}
                className="min-h-[40px] rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-700 focus:outline-none"
              >
                <option value="ALL">All Lines</option>
                {availableLines.map((lineName) => (
                  <option key={lineName} value={lineName}>
                    {lineName}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={onOpenEntries}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-md bg-[#0b1f3b] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#132f57] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>Log Defect Entry</span>
            </button>

            <button
              type="button"
              onClick={onOpenReports}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <BarChart3 className="h-3.5 w-3.5 shrink-0" />
              <span>Reports</span>
            </button>
          </div>
        </div>
      </section>

      {/* Pending Change Requests Operational Notice (Admin only when pending > 0) */}
      {pendingApprovalsCount > 0 && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50/70 px-5 py-3 text-xs text-amber-950">
          <div className="flex items-center gap-2 font-medium">
            <ClipboardCheck className="h-4 w-4 shrink-0 text-amber-700" />
            <span>
              <strong className="font-mono tabular-nums">{pendingApprovalsCount}</strong> pending
              edit or deletion request{pendingApprovalsCount === 1 ? '' : 's'} awaiting supervisor
              review.
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenEntries}
            className="font-semibold text-amber-900 underline underline-offset-2 hover:text-amber-950 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Review Queue →
          </button>
        </section>
      )}

      {/* 2. UNIFIED 4-COLUMN KPI SPECIFICATION STRIP */}
      <section
        aria-label="Key quality indicators"
        className="overflow-hidden rounded-lg border border-slate-200 bg-white"
      >
        <div className="grid grid-cols-1 divide-y divide-slate-200 sm:grid-cols-2 sm:divide-y-0 xl:grid-cols-4 xl:divide-x">
          {/* KPI 1 */}
          <div className="p-5 sm:border-b sm:border-r sm:border-slate-200 xl:border-b-0 xl:border-r-0">
            <div className="text-xs font-medium text-slate-500">
              Defect Notes ({timeframeLabel})
            </div>
            <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-950 tabular-nums sm:text-3xl">
              {analytics.scopedCount.toLocaleString()}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-2 text-xs text-slate-500 tabular-nums">
              <span>{analytics.todayCount} today</span>
              <span aria-hidden="true">·</span>
              <span>{analytics.avgUnitsPerNote} avg units/note</span>
            </div>
          </div>

          {/* KPI 2 */}
          <div className="p-5 sm:border-b sm:border-slate-200 xl:border-b-0">
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
              <span>Rejected Units</span>
              <span className="font-mono font-semibold text-red-700 tabular-nums">
                {analytics.rejectedShare}%
              </span>
            </div>
            <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-red-700 tabular-nums sm:text-3xl">
              {analytics.rejectedQty.toLocaleString()}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-2 text-xs text-slate-500 tabular-nums">
              <span>{analytics.rejectedCount} rejected entries</span>
              <span aria-hidden="true">·</span>
              <span>Scrap / Reject</span>
            </div>
          </div>

          {/* KPI 3 */}
          <div className="p-5 sm:border-r sm:border-slate-200 xl:border-r-0">
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
              <span>Rework Units</span>
              <span className="font-mono font-semibold text-amber-700 tabular-nums">
                {analytics.reworkShare}%
              </span>
            </div>
            <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-amber-700 tabular-nums sm:text-3xl">
              {analytics.reworkQty.toLocaleString()}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-2 text-xs text-slate-500 tabular-nums">
              <span>{analytics.reworkCount} rework entries</span>
              <span aria-hidden="true">·</span>
              <span>Corrective Hold</span>
            </div>
          </div>

          {/* KPI 4 */}
          <div className="p-5">
            <div className="text-xs font-medium text-slate-500">
              Catalog &amp; Total Affected
            </div>
            <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-950 tabular-nums sm:text-3xl">
              {analytics.totalUnits.toLocaleString()}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-2 text-xs text-slate-500 tabular-nums">
              <span>
                {analytics.activeModelsCount}/{models.length} active models
              </span>
              <span aria-hidden="true">·</span>
              <span>{analytics.activePartsCount} parts</span>
            </div>
          </div>
        </div>
      </section>

      {/* 3. PRIMARY ANALYTICS ROW: TREND CHART + MODEL PARETO */}
      <section className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Left: Daily Defect Trend (Recharts) */}
        <article className="flex flex-col rounded-lg border border-slate-200 bg-white xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-950 sm:text-base">
                Inspection Volume Trend
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                {timeframe === 'today'
                  ? 'Daily Rejected vs. Rework breakdown (7-day context ending today)'
                  : `Daily Rejected vs. Rework breakdown (${timeframeLabel})`}
              </p>
            </div>

            <div className="flex items-center gap-3">
              <div className="hidden sm:flex items-center gap-3 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-[#dc2626]" />
                  <span>Rejected</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-[#d97706]" />
                  <span>Rework</span>
                </span>
              </div>

              <div
                role="group"
                aria-label="Chart metric toggle"
                className="inline-flex items-center rounded-md border border-slate-200 bg-slate-100 p-0.5"
              >
                <button
                  type="button"
                  onClick={() => setChartMetric('units')}
                  className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    chartMetric === 'units'
                      ? 'bg-white text-slate-950 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Units
                </button>
                <button
                  type="button"
                  onClick={() => setChartMetric('notes')}
                  className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    chartMetric === 'notes'
                      ? 'bg-white text-slate-950 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Notes
                </button>
              </div>
            </div>
          </div>

          <div className="flex-1 p-5">
            {!analytics.trendSeries.some((bucket) => bucket.totalNotes > 0) ? (
              <div className="flex h-[250px] flex-col items-center justify-center rounded-md border border-dashed border-slate-200 bg-slate-50/50 px-4 text-center">
                <p className="text-sm font-medium text-slate-700">
                  No inspection activity in {timeframeLabel}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Switch timeframe to All or log a new defect entry to populate trend telemetry.
                </p>
              </div>
            ) : (
              <div className="h-[250px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={analytics.trendSeries}
                    margin={{ top: 8, right: 8, left: -14, bottom: 0 }}
                    barCategoryGap="26%"
                  >
                    <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="axisLabel"
                      tick={{ fill: '#64748b', fontSize: 11 }}
                      axisLine={{ stroke: '#cbd5e1' }}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fill: '#64748b', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip content={<TrendTooltip />} cursor={{ fill: 'rgba(15, 23, 42, 0.04)' }} />
                    <Bar
                      dataKey={chartMetric === 'units' ? 'rejectedUnits' : 'rejectedNotes'}
                      name="Rejected"
                      stackId="qc"
                      fill="#dc2626"
                      radius={[0, 0, 0, 0]}
                    />
                    <Bar
                      dataKey={chartMetric === 'units' ? 'reworkUnits' : 'reworkNotes'}
                      name="Rework"
                      stackId="qc"
                      fill="#d97706"
                      radius={[2, 2, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </article>

        {/* Right: Top Affected Fan Models Pareto */}
        <article className="flex flex-col rounded-lg border border-slate-200 bg-white xl:col-span-5">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-950 sm:text-base">
                Model Non-Conformance Pareto
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Top affected fan models ranked by unit quantity
              </p>
            </div>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {analytics.affectedModelsCount} models
            </span>
          </div>

          <div className="flex-1 divide-y divide-slate-100">
            {analytics.topModels.length > 0 ? (
              analytics.topModels.map((model, index) => {
                const rejWidth = (model.rejected / analytics.maxModelQty) * 100;
                const rwkWidth = (model.rework / analytics.maxModelQty) * 100;
                return (
                  <div key={model.id} className="px-5 py-3">
                    <div className="flex items-baseline justify-between gap-3 text-xs">
                      <div className="flex min-w-0 items-baseline gap-2">
                        <span className="font-mono text-[11px] font-medium text-slate-400 tabular-nums">
                          {String(index + 1).padStart(2, '0')}
                        </span>
                        <span className="truncate font-semibold text-slate-900">{model.name}</span>
                        <span className="shrink-0 text-[11px] text-slate-400 tabular-nums">
                          · {model.notes} {model.notes === 1 ? 'note' : 'notes'}
                        </span>
                      </div>
                      <div className="shrink-0 font-mono tabular-nums">
                        <span className="font-semibold text-slate-950">
                          {model.total.toLocaleString()}
                        </span>
                        <span className="ml-2 text-[11px] text-slate-500">
                          {model.sharePct}% (Σ {model.cumPct}%)
                        </span>
                      </div>
                    </div>
                    <div className="mt-2 flex h-1.5 w-full overflow-hidden rounded-xs bg-slate-100">
                      {rejWidth > 0 && (
                        <div className="h-full bg-[#dc2626]" style={{ width: `${rejWidth}%` }} />
                      )}
                      {rwkWidth > 0 && (
                        <div className="h-full bg-[#d97706]" style={{ width: `${rwkWidth}%` }} />
                      )}
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="flex h-full min-h-[220px] items-center justify-center p-6 text-center text-xs text-slate-500">
                No model defect records in the selected timeframe.
              </div>
            )}
          </div>
        </article>
      </section>

      {/* 4. OPERATIONAL BREAKDOWN: STAGE & LINE MATRIX + RESPONSIBLE SECTIONS */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Disposition, Inspection Stage & Production Line Breakdown */}
        <article className="flex flex-col rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-950 sm:text-base">
                Disposition, Stage &amp; Line Matrix
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Unit impact split across inspection stage and production line
              </p>
            </div>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              Total: {analytics.totalUnits.toLocaleString()}
            </span>
          </div>

          <div className="p-5 space-y-5">
            {analytics.totalUnits > 0 ? (
              <>
                <div>
                  <div
                    className="flex h-2.5 w-full overflow-hidden rounded-xs bg-slate-100"
                    role="img"
                    aria-label={`${analytics.rejectedShare}% rejected and ${analytics.reworkShare}% rework`}
                  >
                    <div
                      className="h-full bg-[#dc2626]"
                      style={{ width: `${analytics.rejectedShare}%` }}
                    />
                    <div className="h-full flex-1 bg-[#d97706]" />
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 text-xs tabular-nums">
                    <div className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-xs bg-[#dc2626]" />
                      <span className="font-medium text-slate-700">Rejected</span>
                      <span className="font-mono font-semibold text-red-700">
                        {analytics.rejectedQty.toLocaleString()} ({analytics.rejectedShare}%)
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-xs bg-[#d97706]" />
                      <span className="font-medium text-slate-700">Rework</span>
                      <span className="font-mono font-semibold text-amber-700">
                        {analytics.reworkQty.toLocaleString()} ({analytics.reworkShare}%)
                      </span>
                    </div>
                  </div>
                </div>

                {/* Production Lines Table */}
                <div className="border-t border-slate-200 pt-4">
                  <div className="mb-2 text-xs font-semibold text-slate-700">
                    By Production Line &amp; Inspection Location
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2 pr-3 font-medium">Dimension</th>
                          <th className="px-2 py-2 text-right font-medium">Notes</th>
                          <th className="px-2 py-2 text-right font-medium">Rejected</th>
                          <th className="px-2 py-2 text-right font-medium">Rework</th>
                          <th className="py-2 pl-2 text-right font-medium">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                        {analytics.orderedLines.map((row) => (
                          <tr key={`line-${row.name}`} className="h-9">
                            <td className="py-2 pr-3 font-sans font-medium text-slate-800">
                              Line · {row.name}
                            </td>
                            <td className="px-2 py-2 text-right text-slate-600">{row.notes}</td>
                            <td className="px-2 py-2 text-right text-red-700">
                              {row.rejected.toLocaleString()}
                            </td>
                            <td className="px-2 py-2 text-right text-amber-700">
                              {row.rework.toLocaleString()}
                            </td>
                            <td className="py-2 pl-2 text-right font-semibold text-slate-950">
                              {row.total.toLocaleString()}
                            </td>
                          </tr>
                        ))}
                        {analytics.orderedStages.map((row) => (
                          <tr key={`stage-${row.name}`} className="h-9 bg-slate-50/50">
                            <td className="py-2 pr-3 font-sans font-medium text-slate-700">
                              Location · {row.name}
                            </td>
                            <td className="px-2 py-2 text-right text-slate-600">{row.notes}</td>
                            <td className="px-2 py-2 text-right text-red-700">
                              {row.rejected.toLocaleString()}
                            </td>
                            <td className="px-2 py-2 text-right text-amber-700">
                              {row.rework.toLocaleString()}
                            </td>
                            <td className="py-2 pl-2 text-right font-semibold text-slate-950">
                              {row.total.toLocaleString()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            ) : (
              <div className="py-12 text-center text-xs text-slate-500">
                Disposition and line telemetry will appear once defect entries are logged.
              </div>
            )}
          </div>
        </article>

        {/* Top Responsible Sections */}
        <article className="flex flex-col rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-950 sm:text-base">
                Responsible Section Attribution
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Affected quantity attributed to each production or assembly section
              </p>
            </div>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {analytics.topSections.length} active
            </span>
          </div>

          <div className="flex-1 p-5">
            {analytics.topSections.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-3 font-medium">Section</th>
                      <th className="px-2 py-2 text-right font-medium">Notes</th>
                      <th className="px-2 py-2 text-right font-medium">Rejected</th>
                      <th className="px-2 py-2 text-right font-medium">Rework</th>
                      <th className="py-2 pl-2 text-right font-medium">Units / Share</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {analytics.topSections.map((section) => {
                      const barWidth = (section.total / analytics.maxSectionQty) * 100;
                      return (
                        <tr key={section.name}>
                          <td className="py-2.5 pr-3">
                            <div className="font-semibold text-slate-900">{section.name}</div>
                            <div className="mt-1.5 h-1.5 w-full max-w-[160px] overflow-hidden rounded-xs bg-slate-100">
                              <div
                                className="h-full bg-[#0b1f3b]"
                                style={{ width: `${barWidth}%` }}
                              />
                            </div>
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono text-slate-600 tabular-nums">
                            {section.notes}
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono text-red-700 tabular-nums">
                            {section.rejected.toLocaleString()}
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono text-amber-700 tabular-nums">
                            {section.rework.toLocaleString()}
                          </td>
                          <td className="py-2.5 pl-2 text-right font-mono tabular-nums">
                            <span className="font-semibold text-slate-950">
                              {section.total.toLocaleString()}
                            </span>
                            <span className="ml-1.5 text-[11px] text-slate-500">
                              ({section.sharePct}%)
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="py-12 text-center text-xs text-slate-500">
                No responsible-section attribution recorded in this scope.
              </div>
            )}
          </div>
        </article>
      </section>

      {/* 5. NON-CONFORMANCE LOG TABLE */}
      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-950 sm:text-base">
              Non-Conformance Defect Log
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
              Showing latest {filteredLogRows.length} of {analytics.enrichedNotes.length} entries in
              current filter
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1 sm:w-56 sm:flex-initial">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Search serial, model, part..."
                aria-label="Search recent defect log"
                className="min-h-[36px] w-full rounded-md border border-slate-300 bg-white pl-8 pr-7 py-1 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
              />
              {logSearch && (
                <button
                  type="button"
                  onClick={() => setLogSearch('')}
                  aria-label="Clear search"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div
              role="group"
              aria-label="Filter log by disposition"
              className="inline-flex items-center rounded-md border border-slate-200 bg-slate-100 p-0.5"
            >
              {(['ALL', 'Rejected', 'Rework'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setLogDisposition(status)}
                  className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    logDisposition === status
                      ? 'bg-white text-slate-950 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {status === 'ALL' ? 'All' : status}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onOpenEntries}
              className="min-h-[36px] rounded-md border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open Full Log →
            </button>
          </div>
        </div>

        {filteredLogRows.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[740px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="px-5 py-2.5 font-semibold">Serial #</th>
                  <th className="px-4 py-2.5 font-semibold">Date</th>
                  <th className="px-4 py-2.5 font-semibold">Line / Stage</th>
                  <th className="px-4 py-2.5 font-semibold">Model &amp; Part</th>
                  <th className="px-4 py-2.5 font-semibold">Responsible Section</th>
                  <th className="px-4 py-2.5 font-semibold">Disposition</th>
                  <th className="px-5 py-2.5 text-right font-semibold">Qty</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLogRows.map((note) => (
                  <tr
                    key={note.id}
                    onClick={onOpenEntries}
                    className="h-11 transition-colors hover:bg-slate-50/80 cursor-pointer"
                    title="Click to inspect or manage in Defect Notes"
                  >
                    <td className="px-5 py-2.5 font-mono font-semibold text-[#0b1f3b] tabular-nums">
                      {note.defectCode || '—'}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-600 tabular-nums whitespace-nowrap">
                      {note.inspectionDate}
                    </td>
                    <td className="px-4 py-2.5 text-slate-700 whitespace-nowrap">
                      <span>{note.line || '—'}</span>
                      {note.stage && (
                        <span className="text-slate-400"> · {note.stage}</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-slate-900">{note.modelName}</div>
                      <div className="text-[11px] text-slate-500">{note.partName}</div>
                    </td>
                    <td className="px-4 py-2.5 text-slate-700">
                      {note.responsibleSection || '—'}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      {note.disposition === 'Rejected' ? (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-red-700">
                          <XCircle className="h-3.5 w-3.5 shrink-0" />
                          <span>Rejected</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700">
                          <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                          <span>Rework</span>
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-2.5 text-right font-mono font-semibold text-slate-950 tabular-nums">
                      {note.affectedQty.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="px-5 py-12 text-center">
            <p className="text-sm font-semibold text-slate-800">
              {notes.length === 0
                ? 'No defect notes logged yet'
                : 'No entries match your active filters'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {notes.length === 0
                ? 'Log your first quality inspection record to begin tracking non-conformance trends.'
                : 'Adjust timeframe, production line, disposition, or search keywords.'}
            </p>
            <div className="mt-4 flex items-center justify-center gap-2">
              {notes.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setTimeframe('all');
                    setLineFilter('ALL');
                    setLogDisposition('ALL');
                    setLogSearch('');
                  }}
                  className="min-h-[38px] rounded-md border border-slate-300 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Reset Filters
                </button>
              )}
              <button
                type="button"
                onClick={onOpenEntries}
                className="min-h-[38px] rounded-md bg-[#0b1f3b] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#132f57] cursor-pointer"
              >
                {notes.length === 0 ? 'Log First Defect Entry' : 'Open Defect Log'}
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
