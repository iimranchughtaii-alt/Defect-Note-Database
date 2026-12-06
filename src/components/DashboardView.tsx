import React, { useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  ClipboardCheck,
  Factory,
  PackageCheck,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import type { DefectNote, PartSpec, ProductModel } from '../types/qc';

interface DashboardViewProps {
  notes: DefectNote[];
  models: ProductModel[];
  parts: PartSpec[];
  activeSection: string;
  inspectorName: string;
  onOpenEntries: () => void;
  onOpenReports: () => void;
}

function localDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function MetricCard({
  label,
  value,
  detail,
  icon: Icon,
  tone,
}: {
  label: string;
  value: string | number;
  detail: string;
  icon: React.ElementType;
  tone: 'blue' | 'red' | 'amber' | 'green';
}) {
  const tones = {
    blue: 'bg-blue-50 text-blue-700 ring-blue-100',
    red: 'bg-red-50 text-red-700 ring-red-100',
    amber: 'bg-amber-50 text-amber-700 ring-amber-100',
    green: 'bg-emerald-50 text-emerald-700 ring-emerald-100',
  };
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
          <p className="mt-2 font-display text-2xl font-bold tracking-tight text-slate-950 tabular-nums sm:text-3xl">{value}</p>
          <p className="mt-1 text-xs text-slate-500">{detail}</p>
        </div>
        <span className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ${tones[tone]}`}>
          <Icon className="h-5 w-5" />
        </span>
      </div>
    </article>
  );
}

export function DashboardView({
  notes,
  models,
  parts,
  activeSection,
  inspectorName,
  onOpenEntries,
  onOpenReports,
}: DashboardViewProps) {
  const data = useMemo(() => {
    const today = localDateString(new Date());
    const rejected = notes.filter((note) => note.disposition === 'Rejected');
    const rework = notes.filter((note) => note.disposition === 'Rework');
    const todayNotes = notes.filter((note) => note.inspectionDate === today);
    const last7Days = Array.from({ length: 7 }, (_, index) => {
      const date = new Date();
      date.setHours(12, 0, 0, 0);
      date.setDate(date.getDate() - (6 - index));
      const key = localDateString(date);
      return {
        key,
        label: date.toLocaleDateString(undefined, { weekday: 'short' }),
        count: notes.filter((note) => note.inspectionDate === key).length,
      };
    });
    const maxTrend = Math.max(1, ...last7Days.map((day) => day.count));
    const modelMap = new Map(models.map((model) => [model.id, model.name]));
    const partMap = new Map(parts.map((part) => [part.id, part.name]));
    const modelCounts = new Map<string, { name: string; qty: number; notes: number }>();
    notes.forEach((note) => {
      const key = note.modelId;
      const existing = modelCounts.get(key) || {
        name: modelMap.get(key) || 'Unknown Model',
        qty: 0,
        notes: 0,
      };
      existing.qty += note.affectedQty;
      existing.notes += 1;
      modelCounts.set(key, existing);
    });
    const topModels = [...modelCounts.values()].sort((a, b) => b.qty - a.qty).slice(0, 5);
    const maxModelQty = Math.max(1, ...topModels.map((item) => item.qty));
    const sectionCounts = new Map<string, { name: string; qty: number; entries: number }>();
    notes.forEach((note) => {
      const name = note.responsibleSection?.trim() || 'Not specified';
      const item = sectionCounts.get(name) || { name, qty: 0, entries: 0 };
      item.qty += note.affectedQty;
      item.entries += 1;
      sectionCounts.set(name, item);
    });
    const topSections = [...sectionCounts.values()].sort((a, b) => b.qty - a.qty).slice(0, 5);
    const maxSectionQty = Math.max(1, ...topSections.map((item) => item.qty));
    const totalDispositionQty = rejected.reduce((sum, note) => sum + note.affectedQty, 0) +
      rework.reduce((sum, note) => sum + note.affectedQty, 0);
    const rejectedShare = totalDispositionQty > 0
      ? Math.round((rejected.reduce((sum, note) => sum + note.affectedQty, 0) / totalDispositionQty) * 100)
      : 0;
    const recent = [...notes]
      .sort((a, b) =>
        b.inspectionDate.localeCompare(a.inspectionDate) ||
        b.createdAt.localeCompare(a.createdAt)
      )
      .slice(0, 6)
      .map((note) => ({
        ...note,
        modelName: modelMap.get(note.modelId) || 'Unknown Model',
        partName: partMap.get(note.partId) || 'Unknown Part',
      }));
    return {
      today,
      rejectedQty: rejected.reduce((sum, note) => sum + note.affectedQty, 0),
      reworkQty: rework.reduce((sum, note) => sum + note.affectedQty, 0),
      todayCount: todayNotes.length,
      last7Days,
      maxTrend,
      topModels,
      maxModelQty,
      topSections,
      maxSectionQty,
      totalDispositionQty,
      rejectedShare,
      recent,
      rejectedCount: rejected.length,
      reworkCount: rework.length,
    };
  }, [notes, models, parts]);

  return (
    <div className="space-y-5 sm:space-y-6">
      <section className="relative overflow-hidden rounded-2xl bg-[#0b1f3b] px-5 py-6 text-white shadow-sm sm:px-7 sm:py-7">
        <div className="pointer-events-none absolute -right-12 -top-20 h-64 w-64 rounded-full border-[36px] border-white/5" />
        <div className="pointer-events-none absolute -bottom-28 right-24 h-56 w-56 rounded-full border-[28px] border-red-500/10" />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-blue-100">
              <Activity className="h-3.5 w-3.5" /> QC Control Center
            </div>
            <h2 className="mt-3 font-display text-2xl font-bold tracking-tight sm:text-3xl">Quality Overview</h2>
            <p className="mt-1 max-w-xl text-sm text-blue-100/80">
              {inspectorName ? `Welcome, ${inspectorName}. ` : ''}
              {activeSection ? `Showing records for ${activeSection}.` : 'Live overview of recorded quality defects.'}
            </p>
            <p className="mt-3 text-xs font-medium text-blue-200/70">Report date: {new Date(`${data.today}T12:00:00`).toLocaleDateString()}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onOpenEntries} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-white px-4 py-2 text-xs font-bold text-[#0b1f3b] transition hover:bg-blue-50">
              <ClipboardCheck className="h-4 w-4" /> New / View Entry
            </button>
            <button type="button" onClick={onOpenReports} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-xs font-bold text-white transition hover:bg-white/15">
              <Activity className="h-4 w-4" /> QC Reports
            </button>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-2 gap-3 xl:grid-cols-4 sm:gap-4">
        <MetricCard label="Total Defect Notes" value={notes.length.toLocaleString()} detail={`${data.todayCount} recorded today`} icon={ClipboardCheck} tone="blue" />
        <MetricCard label="Rejected Quantity" value={data.rejectedQty.toLocaleString()} detail={`${data.rejectedCount} rejected entries`} icon={ShieldAlert} tone="red" />
        <MetricCard label="Rework Quantity" value={data.reworkQty.toLocaleString()} detail={`${data.reworkCount} rework entries`} icon={RefreshCw} tone="amber" />
        <MetricCard label="Active Models" value={models.filter((model) => model.status === 'Active').length.toLocaleString()} detail={`${parts.filter((part) => part.active).length} active parts`} icon={Factory} tone="green" />
      </section>

      <section className="grid grid-cols-1 gap-4 xl:grid-cols-5">
        <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 xl:col-span-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900">7-Day Entry Trend</h3>
              <p className="mt-0.5 text-xs text-slate-500">Defect notes by inspection date</p>
            </div>
            <span className="rounded-lg bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700">Last 7 days</span>
          </div>
          <div className="mt-6 grid h-40 grid-cols-7 items-end gap-2 sm:gap-4">
            {data.last7Days.map((day) => (
              <div key={day.key} className="flex h-full flex-col items-center justify-end gap-2">
                <span className="text-[11px] font-semibold tabular-nums text-slate-600">{day.count}</span>
                <div className="flex h-28 w-full items-end rounded-lg bg-slate-50 p-1">
                  <div className="w-full rounded-md bg-gradient-to-t from-blue-800 to-blue-500 transition-all" style={{ height: `${Math.max(day.count > 0 ? 8 : 2, (day.count / data.maxTrend) * 100)}%` }} />
                </div>
                <span className="text-[10px] font-medium text-slate-500">{day.label}</span>
              </div>
            ))}
          </div>
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 xl:col-span-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900">Top Models by Quantity</h3>
              <p className="mt-0.5 text-xs text-slate-500">Affected units recorded</p>
            </div>
            <PackageCheck className="h-5 w-5 text-slate-400" />
          </div>
          {data.topModels.length ? (
            <div className="mt-5 space-y-4">
              {data.topModels.map((model, index) => (
                <div key={`${model.name}-${index}`}>
                  <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
                    <span className="truncate font-semibold text-slate-700">{model.name}</span>
                    <span className="shrink-0 font-mono font-bold tabular-nums text-slate-900">{model.qty.toLocaleString()}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-blue-600" style={{ width: `${(model.qty / data.maxModelQty) * 100}%` }} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="mt-6 rounded-xl border border-dashed border-slate-200 p-5 text-center text-xs text-slate-500">No defect records available yet.</div>
          )}
        </article>
      </section>

      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900">Disposition Mix</h3>
              <p className="mt-0.5 text-xs text-slate-500">Affected quantity by recorded disposition</p>
            </div>
            <ShieldAlert className="h-5 w-5 text-slate-400" />
          </div>
          {data.totalDispositionQty > 0 ? (
            <>
              <div className="mt-5 flex h-3 overflow-hidden rounded-full bg-slate-100" role="img" aria-label={`${data.rejectedShare}% rejected and ${100 - data.rejectedShare}% rework`}>
                <div className="h-full bg-red-500 transition-all" style={{ width: `${data.rejectedShare}%` }} />
                <div className="h-full flex-1 bg-amber-400" />
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-red-50 p-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-red-700"><span className="h-2 w-2 rounded-full bg-red-500" /> Rejected</div>
                  <p className="mt-1 text-xl font-bold tabular-nums text-red-900">{data.rejectedQty.toLocaleString()}</p>
                  <p className="text-[11px] text-red-700">{data.rejectedShare}% of affected quantity</p>
                </div>
                <div className="rounded-xl bg-amber-50 p-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-amber-800"><span className="h-2 w-2 rounded-full bg-amber-400" /> Rework</div>
                  <p className="mt-1 text-xl font-bold tabular-nums text-amber-950">{data.reworkQty.toLocaleString()}</p>
                  <p className="text-[11px] text-amber-800">{100 - data.rejectedShare}% of affected quantity</p>
                </div>
              </div>
            </>
          ) : (
            <div className="mt-5 rounded-xl border border-dashed border-slate-200 p-5 text-center text-xs text-slate-500">Disposition data will appear when defect entries are recorded.</div>
          )}
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900">Top Responsible Sections</h3>
              <p className="mt-0.5 text-xs text-slate-500">Affected quantity by responsible section</p>
            </div>
            <Factory className="h-5 w-5 text-slate-400" />
          </div>
          {data.topSections.length ? (
            <div className="mt-5 space-y-3">
              {data.topSections.map((section) => (
                <div key={section.name}>
                  <div className="mb-1 flex items-center justify-between gap-3 text-xs">
                    <span className="truncate font-semibold text-slate-700">{section.name}</span>
                    <span className="shrink-0 font-mono font-bold tabular-nums text-slate-900">{section.qty.toLocaleString()} <span className="font-sans font-normal text-slate-400">· {section.entries} entries</span></span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-indigo-500" style={{ width: `${(section.qty / data.maxSectionQty) * 100}%` }} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="mt-5 rounded-xl border border-dashed border-slate-200 p-5 text-center text-xs text-slate-500">No responsible-section data available yet.</div>
          )}
        </article>
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-4 sm:px-5">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">Recent Defect Entries</h3>
            <p className="mt-0.5 text-xs text-slate-500">Latest six records in the selected workspace</p>
          </div>
          <button type="button" onClick={onOpenEntries} className="text-xs font-bold text-blue-700 hover:text-blue-900">View all entries →</button>
        </div>
        {data.recent.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-left text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-bold sm:px-5">Defect Code</th>
                  <th className="px-4 py-3 font-bold">Inspection Date</th>
                  <th className="px-4 py-3 font-bold">Model / Part</th>
                  <th className="px-4 py-3 font-bold">Disposition</th>
                  <th className="px-4 py-3 text-right font-bold sm:px-5">Qty</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.recent.map((note) => (
                  <tr key={note.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono font-bold text-slate-800 sm:px-5">{note.defectCode || '—'}</td>
                    <td className="px-4 py-3 text-slate-600">{note.inspectionDate}</td>
                    <td className="px-4 py-3"><div className="font-semibold text-slate-800">{note.modelName}</div><div className="mt-0.5 text-[11px] text-slate-500">{note.partName}</div></td>
                    <td className="px-4 py-3"><span className={`inline-flex rounded-full px-2 py-1 text-[10px] font-bold ${note.disposition === 'Rejected' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'}`}>{note.disposition}</span></td>
                    <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-slate-900 sm:px-5">{note.affectedQty}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="px-5 py-10 text-center"><AlertTriangle className="mx-auto h-7 w-7 text-slate-300" /><p className="mt-2 text-sm font-semibold text-slate-600">No defect entries yet</p><p className="mt-1 text-xs text-slate-500">Create your first entry to populate the QC dashboard.</p><button type="button" onClick={onOpenEntries} className="mt-4 rounded-lg bg-blue-700 px-4 py-2 text-xs font-bold text-white hover:bg-blue-800">Create Defect Entry</button></div>
        )}
      </section>
      <div className="flex items-center justify-between gap-3 px-1 text-[11px] text-slate-400">
        <span>Royal Fan Industry · Quality Control</span>
        <span className="inline-flex items-center gap-1"><ArrowUpRight className="h-3 w-3" /> Data reflects currently loaded workspace records</span>
      </div>
    </div>
  );
}
