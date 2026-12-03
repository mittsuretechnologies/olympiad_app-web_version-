'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft, Download, Loader2, Users, CheckCircle2, Clock, PauseCircle, Star, CalendarDays,
  ChevronDown, ChevronUp, Search, FileEdit,
} from 'lucide-react';
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
} from 'recharts';

// Evaluator-wise report for management, opened from the dashboard's
// "Evaluators Report" button. Data: /api/dashboard/evaluator-report.

interface EvaluatorRow {
  id: string;
  evaluatorId: string;
  name: string;
  isActive: boolean;
  isAdmin: boolean;
  schools: number;
  pending: number | null;
  evaluated: number;
  avgPercent: number | null;
  activeDays: number;
  perActiveDay: number;
  today: number;
  last7: number;
  allTime: number;
  allTimeAvgPercent: number | null;
  published: number;
  drafts: number;
  holdsRaised: number;
  openHolds: number;
  firstAt: string | null;
  lastAt: string | null;
  daily: { date: string; count: number }[];
}

interface Report {
  range: { from: string; to: string; today: string };
  summary: {
    evaluators: number; activeEvaluators: number; workedInRange: number;
    evaluatedInRange: number; evaluatedToday: number; avgPercent: number | null;
    pendingTotal: number; openHolds: number; drafts: number;
  };
  daily: { date: string; count: number }[];
  evaluators: EvaluatorRow[];
}

const IST_OFFSET_MS = 330 * 60 * 1000;
const istDay = (d: Date) => new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
const daysAgo = (n: number) => istDay(new Date(Date.now() - n * 86400000));

const PRESETS: { key: string; label: string; range: () => { from: string; to: string } }[] = [
  { key: 'today', label: 'Today', range: () => ({ from: daysAgo(0), to: daysAgo(0) }) },
  { key: '7', label: 'Last 7 days', range: () => ({ from: daysAgo(6), to: daysAgo(0) }) },
  { key: '30', label: 'Last 30 days', range: () => ({ from: daysAgo(29), to: daysAgo(0) }) },
  { key: 'month', label: 'This month', range: () => ({ from: `${daysAgo(0).slice(0, 8)}01`, to: daysAgo(0) }) },
];

function fmtDay(d: string) {
  return new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
}
function fmtShortDay(d: string) {
  return new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' });
}
function fmtTime(d: string | null) {
  if (!d) return '—';
  return new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
}

function downloadCsv(name: string, rows: (string | number)[][]) {
  const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

function Tile({ label, value, sub, icon: Icon, tone }: { label: string; value: string | number; sub?: string; icon: any; tone: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm p-4">
      <div className="flex items-center gap-2 text-[13px] font-semibold text-slate-600">
        <span className={`w-8 h-8 rounded-full flex items-center justify-center ${tone}`}><Icon size={16} /></span>
        {label}
      </div>
      <p className="mt-2 text-2xl font-bold text-[#052E5C] tabular-nums">{value}</p>
      {sub && <p className="text-[11.5px] text-slate-400 mt-0.5">{sub}</p>}
    </div>
  );
}

export default function EvaluatorsReportPage() {
  const [preset, setPreset] = useState('30');
  const [from, setFrom] = useState(daysAgo(29));
  const [to, setTo] = useState(daysAgo(0));
  const [data, setData] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setError('');
    const token = sessionStorage.getItem('token') || '';
    fetch(`/api/dashboard/evaluator-report?from=${from}&to=${to}`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async r => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.message || 'Failed to load the report');
        setData(d);
      })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [from, to]);

  const applyPreset = (key: string) => {
    const p = PRESETS.find(x => x.key === key);
    if (!p) return;
    const r = p.range();
    setPreset(key); setFrom(r.from); setTo(r.to);
  };

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.evaluators || []).filter(r => !q || r.name.toLowerCase().includes(q) || r.evaluatorId.toLowerCase().includes(q));
  }, [data, search]);

  const s = data?.summary;
  const rangeLabel = data ? (data.range.from === data.range.to ? fmtDay(data.range.from) : `${fmtDay(data.range.from)} – ${fmtDay(data.range.to)}`) : '';

  const downloadSummary = () => {
    if (!data) return;
    downloadCsv(`evaluators-report-${data.range.from}_to_${data.range.to}.csv`, [
      ['Evaluator', 'Evaluator ID', 'Status', 'Schools assigned', `Evaluated (${data.range.from} to ${data.range.to})`,
        'Avg score % (range)', 'Days worked (range)', 'Videos per working day', 'Today', 'Last 7 days',
        'All time', 'Avg score % (all time)', 'Published', 'Draft (not published)', 'Holds raised', 'Holds open',
        'Pending in their schools', 'First evaluation', 'Last evaluation'],
      ...data.evaluators.map(r => [
        r.name + (r.isAdmin ? ' (Admin)' : ''), r.evaluatorId, r.isActive ? 'Active' : 'Inactive', r.schools, r.evaluated,
        r.avgPercent ?? '', r.activeDays, r.perActiveDay, r.today, r.last7,
        r.allTime, r.allTimeAvgPercent ?? '', r.published, r.drafts, r.holdsRaised, r.openHolds,
        r.pending ?? '', fmtTime(r.firstAt), fmtTime(r.lastAt),
      ]),
    ]);
  };

  const downloadDateWise = () => {
    if (!data) return;
    const days = data.daily.map(d => d.date);
    downloadCsv(`evaluators-date-wise-${data.range.from}_to_${data.range.to}.csv`, [
      ['Evaluator', 'Evaluator ID', ...days, 'Total'],
      ...data.evaluators.filter(r => r.evaluated > 0).map(r => {
        const byDay = new Map(r.daily.map(d => [d.date, d.count]));
        return [r.name + (r.isAdmin ? ' (Admin)' : ''), r.evaluatorId, ...days.map(d => byDay.get(d) || 0), r.evaluated];
      }),
      ['All evaluators', '', ...data.daily.map(d => d.count), s?.evaluatedInRange ?? 0],
    ]);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/dashboard" className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-[#004f9f]">
            <ArrowLeft size={13} /> Dashboard
          </Link>
          <h1 className="text-2xl font-medium text-[#004f9f] mt-1">Evaluators Report</h1>
          <p className="text-sm text-gray-400 mt-0.5">Who evaluated how many videos, day by day. {rangeLabel && <>Showing {rangeLabel}.</>}</p>
        </div>
        <div className="flex gap-2">
          <button onClick={downloadSummary} disabled={!data}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#052E5C] text-white text-sm font-semibold hover:bg-[#063a72] disabled:opacity-50">
            <Download size={15} /> Download Report
          </button>
          <button onClick={downloadDateWise} disabled={!data}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 bg-white text-[#052E5C] text-sm font-semibold hover:bg-slate-50 disabled:opacity-50">
            <CalendarDays size={15} /> Date-wise CSV
          </button>
        </div>
      </div>

      {/* Date range */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3">
        {PRESETS.map(p => (
          <button key={p.key} onClick={() => applyPreset(p.key)}
            className={`px-3 py-1.5 rounded-full text-xs font-bold border ${preset === p.key ? 'bg-[#004f9f] text-white border-[#004f9f]' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}>
            {p.label}
          </button>
        ))}
        <span className="mx-1 h-5 w-px bg-slate-200" />
        <label className="text-xs font-semibold text-slate-500">From</label>
        <input type="date" value={from} max={to} onChange={e => { if (e.target.value) { setFrom(e.target.value); setPreset(''); } }}
          className="border border-slate-200 rounded-lg px-2 py-1 text-sm text-slate-700" />
        <label className="text-xs font-semibold text-slate-500">To</label>
        <input type="date" value={to} min={from} max={daysAgo(0)} onChange={e => { if (e.target.value) { setTo(e.target.value); setPreset(''); } }}
          className="border border-slate-200 rounded-lg px-2 py-1 text-sm text-slate-700" />
        {loading && <Loader2 size={15} className="animate-spin text-slate-400 ml-1" />}
      </div>

      {error ? (
        <div className="bg-red-50 border border-red-100 rounded-2xl p-8 text-center text-sm font-semibold text-red-600">{error}</div>
      ) : !data ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-28 bg-slate-100 rounded-xl animate-pulse" />)}
        </div>
      ) : (
        <>
          {/* Summary */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Tile label="Videos evaluated" value={s!.evaluatedInRange.toLocaleString('en-IN')} sub={`In selected dates · ${s!.evaluatedToday} today`} icon={CheckCircle2} tone="bg-emerald-50 text-emerald-600" />
            <Tile label="Evaluators" value={`${s!.workedInRange} / ${s!.activeEvaluators}`} sub={`Worked in these dates / active (${s!.evaluators} total)`} icon={Users} tone="bg-blue-50 text-blue-600" />
            <Tile label="Average score" value={s!.avgPercent === null ? '—' : `${s!.avgPercent}%`} sub="Of marks given in these dates" icon={Star} tone="bg-amber-50 text-amber-600" />
            <Tile label="Still pending" value={s!.pendingTotal.toLocaleString('en-IN')} sub={`Approved videos without marks · ${s!.openHolds} on hold · ${s!.drafts} draft`} icon={Clock} tone="bg-orange-50 text-orange-600" />
          </div>

          {/* Day-wise chart */}
          <div className="rounded-xl border border-slate-200 bg-white shadow-sm p-4">
            <p className="text-sm font-semibold text-slate-700 mb-3">Videos evaluated per day</p>
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={data.daily} margin={{ top: 5, right: 10, left: -15, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#eef0f3" />
                <XAxis dataKey="date" tickFormatter={fmtShortDay} tick={{ fontSize: 11, fill: '#898781' }} axisLine={{ stroke: '#d9dce1' }} tickLine={false} minTickGap={12} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#898781' }} axisLine={false} tickLine={false} />
                <Tooltip labelFormatter={(d: any) => fmtDay(String(d))} formatter={(v: any) => [v, 'Videos evaluated']} />
                <Bar dataKey="count" fill="#2a78d6" radius={[4, 4, 0, 0]} maxBarSize={36} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Evaluator table */}
          <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-100">
              <p className="text-sm font-semibold text-slate-700">Evaluator-wise <span className="text-slate-400 font-normal">· click a row for the day-wise count</span></p>
              <div className="relative">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search evaluator…"
                  className="pl-7 pr-3 py-1.5 border border-slate-200 rounded-lg text-sm w-52" />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-bold">Evaluator</th>
                    <th className="text-right px-3 py-2.5 font-bold">Evaluated<br /><span className="normal-case font-semibold text-slate-400">selected dates</span></th>
                    <th className="text-right px-3 py-2.5 font-bold">Avg score</th>
                    <th className="text-right px-3 py-2.5 font-bold">Days worked</th>
                    <th className="text-right px-3 py-2.5 font-bold">Today</th>
                    <th className="text-right px-3 py-2.5 font-bold">Last 7 days</th>
                    <th className="text-right px-3 py-2.5 font-bold">All time</th>
                    <th className="text-right px-3 py-2.5 font-bold">Draft</th>
                    <th className="text-right px-3 py-2.5 font-bold">Holds</th>
                    <th className="text-right px-3 py-2.5 font-bold">Pending<br /><span className="normal-case font-semibold text-slate-400">their schools</span></th>
                    <th className="text-left px-3 py-2.5 font-bold">Last evaluated</th>
                    <th className="px-2" />
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr><td colSpan={12} className="px-4 py-10 text-center text-slate-400">No evaluators found.</td></tr>
                  ) : rows.map(r => {
                    const open = expanded === r.id;
                    return (
                      <Fragment key={r.id}>
                        <tr onClick={() => setExpanded(open ? null : r.id)}
                          className={`border-t border-slate-100 cursor-pointer hover:bg-slate-50 ${open ? 'bg-blue-50/40' : ''}`}>
                          <td className="px-4 py-2.5">
                            <p className="font-semibold text-slate-800 flex items-center gap-1.5">
                              {r.name}
                              {r.isAdmin && <span className="text-[10px] font-bold bg-slate-100 text-slate-500 px-1.5 py-0.5 rounded">Admin</span>}
                              {!r.isActive && <span className="text-[10px] font-bold bg-red-50 text-red-600 px-1.5 py-0.5 rounded">Inactive</span>}
                            </p>
                            <p className="text-[11px] text-slate-400 font-mono">{r.evaluatorId}{!r.isAdmin && <> · {r.schools} school{r.schools === 1 ? '' : 's'}</>}</p>
                          </td>
                          <td className="px-3 py-2.5 text-right font-bold text-[#052E5C] tabular-nums">{r.evaluated}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{r.avgPercent === null ? '—' : `${r.avgPercent}%`}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {r.activeDays}
                            {r.activeDays > 0 && <span className="block text-[10.5px] text-slate-400">{r.perActiveDay}/day</span>}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{r.today}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{r.last7}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{r.allTime}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{r.drafts > 0 ? <span className="text-amber-600 font-semibold">{r.drafts}</span> : 0}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {r.holdsRaised}
                            {r.openHolds > 0 && <span className="block text-[10.5px] text-orange-600 font-semibold">{r.openHolds} open</span>}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{r.pending ?? '—'}</td>
                          <td className="px-3 py-2.5 text-[12px] text-slate-500 whitespace-nowrap">{fmtTime(r.lastAt)}</td>
                          <td className="px-2 text-slate-400">{open ? <ChevronUp size={15} /> : <ChevronDown size={15} />}</td>
                        </tr>
                        {open && (
                          <tr className="bg-slate-50/70">
                            <td colSpan={12} className="px-4 py-3">
                              {r.daily.length === 0 ? (
                                <p className="text-xs text-slate-400">No videos evaluated in the selected dates.</p>
                              ) : (
                                <div className="flex flex-wrap gap-2">
                                  {r.daily.map(d => (
                                    <span key={d.date} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs">
                                      <span className="text-slate-500">{fmtDay(d.date)}</span>
                                      <span className="font-bold text-[#052E5C]">{d.count}</span>
                                    </span>
                                  ))}
                                </div>
                              )}
                              <p className="mt-2 text-[11px] text-slate-400 flex flex-wrap gap-x-4">
                                <span>First evaluation: {fmtTime(r.firstAt)}</span>
                                <span>Published: {r.published}</span>
                                <span className="inline-flex items-center gap-1"><FileEdit size={11} /> Draft: {r.drafts}</span>
                                <span>All-time avg: {r.allTimeAvgPercent === null ? '—' : `${r.allTimeAvgPercent}%`}</span>
                                <span className="inline-flex items-center gap-1"><PauseCircle size={11} /> Holds: {r.holdsRaised} ({r.openHolds} open)</span>
                              </p>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="px-4 py-2.5 border-t border-slate-100 text-[11px] text-slate-400 leading-snug">
              Days are counted in IST. &ldquo;Pending&rdquo; = approved Olympiad videos without marks from the schools assigned to that evaluator (two evaluators sharing a school both count them).
              &ldquo;Admin&rdquo; rows are marks given by SuperAdmin / Master Admin accounts.
            </p>
          </div>
        </>
      )}
    </div>
  );
}
