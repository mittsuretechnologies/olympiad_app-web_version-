'use client';

import { Fragment, useMemo, useState } from 'react';
import useSWR from 'swr';
import * as XLSX from 'xlsx';
import { fetcher } from '@/lib/swr';
import {
  LayoutGrid, Loader2, Search, Download, Users, Timer, Clock, Activity, TrendingUp,
  ChevronDown, ChevronRight, X, ArrowRight, LogOut, Info, Eye,
} from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import {
  SECTIONS, SECTION_BY_KEY, OTHER_COLOR, sectionColor, sectionLabel, type SectionKey,
} from '@/lib/app-screens';
import { ACCOUNT_KINDS, ACCOUNT_KIND_LABEL, type AccountKind } from '@/lib/account-kind';
import AccountBadge from '@/components/AccountBadge';

// ── API shapes (api/dashboard/app-tabs) ─────────────────────────────────────
interface Stat { people: number; sessions: number; visits: number; activeMs: number; idleMs: number }
interface SectionRow extends Stat { key: SectionKey; exits: number; screens: (Stat & { screen: string; label: string })[] }
interface UserRow {
  appUserId: string; name: string; identifier: string | null; accountKind: AccountKind; contact: string | null;
  sessions: number; visits: number; activeMs: number; idleMs: number; lastSeen: string;
  sections: Partial<Record<SectionKey, { activeMs: number; visits: number }>>;
}
interface TabsData {
  days: number;
  from: string;
  coverage: { appOpens: number; opensWithScreens: number };
  allActiveMs: number;
  kinds: (Stat & { kind: AccountKind; sections: Partial<Record<SectionKey, { activeMs: number }>> })[];
  totals: Stat & { avgSectionsPerOpen: number };
  sections: SectionRow[];
  daily: { day: string; people: number; sections: Partial<Record<SectionKey, { activeMs: number; people: number }>> }[];
  moves: { from: SectionKey; to: SectionKey; count: number }[];
  users: UserRow[];
}

// ── Formatting (same conventions as Reports → User Activity) ────────────────
const RANGES: [number, string][] = [[1, 'Today'], [7, '7 days'], [30, '30 days'], [90, '90 days']];

// 45s / 12m / 3h 20m
function fmtDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m${s % 60 && m < 10 ? ` ${s % 60}s` : ''}`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
}
const pct = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '—');

function relativeTime(iso: string): string {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return days < 30 ? `${days}d ago` : `${Math.floor(days / 30)}mo ago`;
}
const absoluteTime = (iso: string) => new Date(iso).toLocaleString('en-IN', {
  day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true,
});
const dayLabel = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseYmd = (s: string) => new Date(`${s}T00:00:00`);
const niceDate = (s: string) => parseYmd(s).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
const addDays = (s: string, k: number) => { const d = parseYmd(s); d.setDate(d.getDate() + k); return ymd(d); };

const QUICK_DATES: [string, () => { from: string; to: string }][] = [
  ['Yesterday', () => { const y = addDays(ymd(new Date()), -1); return { from: y, to: y }; }],
  ['This month', () => { const t = new Date(); return { from: ymd(new Date(t.getFullYear(), t.getMonth(), 1)), to: ymd(t) }; }],
  ['Last month', () => {
    const t = new Date();
    return { from: ymd(new Date(t.getFullYear(), t.getMonth() - 1, 1)), to: ymd(new Date(t.getFullYear(), t.getMonth(), 0)) };
  }],
];

// Sections a person can't choose (the splash, login) aren't "favourites".
const NOT_A_CHOICE = new Set<SectionKey>(['launch', 'account', 'other']);
// Chart series: the eight sections with their own colour, then "Other".
const CHARTED = SECTIONS.filter(s => s.charted);

type Metric = 'time' | 'visits';
const METRICS: [Metric, string][] = [['time', 'Time spent'], ['visits', 'Visits']];
const metricValue = (s: Stat, m: Metric) => (m === 'time' ? s.activeMs : s.visits);
const metricText = (s: Stat, m: Metric) => (m === 'time' ? fmtDuration(s.activeMs) : String(metricValue(s, m)));

// A real Excel file rather than CSV, which can't carry column widths and is
// misread by Excel (the dash in date ranges turns into junk characters).
function downloadExcel(name: string, headers: (string | number)[], rows: (string | number)[][]) {
  const sheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  // "42%" becomes a number shown as a percentage, so Excel can sort and add it.
  for (const [ref, cell] of Object.entries(sheet)) {
    if (!ref.startsWith('!') && /^\d+%$/.test(String(cell.v))) sheet[ref] = { t: 'n', v: parseInt(cell.v, 10) / 100, z: '0%' };
  }
  sheet['!cols'] = headers.map((h, i) => ({
    wch: Math.min(45, Math.max(String(h).length, ...rows.map(r => String(r[i]).length)) + 2),
  }));
  if (sheet['!ref']) sheet['!autofilter'] = { ref: sheet['!ref'] };
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Report');
  XLSX.writeFile(book, `${name}-${new Date().toISOString().split('T')[0]}.xlsx`);
}

function StatTile({ icon, label, value, sub, swatch }: { icon: React.ReactNode; label: string; value: string; sub?: string; swatch?: string }) {
  return (
    <div className="bg-white border border-gray-200 px-4 py-3">
      <p className="flex items-center gap-1.5 text-[10px] font-bold text-gray-400 uppercase tracking-wider">{icon}{label}</p>
      <p className="text-2xl font-bold text-[#004f9f] mt-1 leading-none flex items-center gap-2">
        {swatch && <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: swatch }} />}
        {value}
      </p>
      {sub && <p className="text-[11px] text-gray-400 mt-1">{sub}</p>}
    </div>
  );
}

const Swatch = ({ k }: { k: SectionKey }) => (
  <span className="inline-block w-2.5 h-2.5 rounded-full shrink-0" style={{ background: sectionColor(k) }} />
);

// One person's time split across sections, as a thin stacked bar (2px gaps
// between segments). Sections without their own colour are merged as Other.
function MixBar({ sections, total }: { sections: Partial<Record<SectionKey, { activeMs: number }>>; total: number }) {
  if (total <= 0) return <span className="text-gray-300">-</span>;
  let other = 0;
  const parts: { key: string; label: string; ms: number; color: string }[] = [];
  for (const s of CHARTED) {
    const ms = sections[s.key]?.activeMs ?? 0;
    if (ms > 0) parts.push({ key: s.key, label: s.label, ms, color: s.color });
  }
  for (const [k, v] of Object.entries(sections)) {
    if (!SECTION_BY_KEY.get(k as SectionKey)?.charted) other += v?.activeMs ?? 0;
  }
  if (other > 0) parts.push({ key: 'other', label: 'Other', ms: other, color: OTHER_COLOR });
  const title = parts.map(p => `${p.label}: ${fmtDuration(p.ms)} (${pct(p.ms, total)})`).join('\n');
  return (
    <div className="flex h-2.5 w-40 gap-[2px] bg-white" title={title}>
      {parts.map(p => (
        <div key={p.key} className="h-full first:rounded-l last:rounded-r" style={{ flexGrow: p.ms, flexBasis: 0, background: p.color, minWidth: 2 }} />
      ))}
    </div>
  );
}

function ChartTooltip({ active, payload }: { active?: boolean; payload?: { payload: Record<string, number | string> }[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  const rows = [...CHARTED.map(s => ({ label: s.label, color: s.color, min: Number(p[s.key] ?? 0) })),
    { label: 'Other', color: OTHER_COLOR, min: Number(p.other ?? 0) }].filter(r => r.min > 0).sort((a, b) => b.min - a.min);
  return (
    <div className="bg-white border border-gray-200 shadow-md px-3 py-2 text-xs text-gray-700 min-w-[180px]">
      <p className="font-semibold text-gray-800 mb-1">{String(p.label)} · {p.people} people</p>
      {rows.length === 0 ? <p className="text-gray-400">No screen time</p> : rows.map(r => (
        <p key={r.label} className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full" style={{ background: r.color }} />
          <span className="flex-1">{r.label}</span>
          <span className="font-semibold">{fmtDuration(r.min * 60_000)}</span>
        </p>
      ))}
    </div>
  );
}

function favouriteOf(sections: Partial<Record<SectionKey, { activeMs: number }>>, total: number) {
  let best: SectionKey | null = null, ms = 0;
  for (const [k, v] of Object.entries(sections)) {
    if (!NOT_A_CHOICE.has(k as SectionKey) && (v?.activeMs ?? 0) > ms) { best = k as SectionKey; ms = v!.activeMs; }
  }
  return best ? { key: best, share: pct(ms, total) } : null;
}

export default function AppTabActivityPage() {
  const [days, setDays] = useState(7);
  const [custom, setCustom] = useState<{ from: string; to: string } | null>(null);
  const todayStr = ymd(new Date());
  const [fromInput, setFromInput] = useState(addDays(todayStr, -6));
  const [toInput, setToInput] = useState(todayStr);
  const dateError = fromInput && toInput && fromInput > toInput ? '"To" date must be after "From" date' : '';
  const applyCustom = (r: { from: string; to: string }) => { setFromInput(r.from); setToInput(r.to); setCustom(r); };
  const rangeQuery = custom ? `from=${custom.from}&to=${custom.to}` : `days=${days}`;
  // Account type for the whole report; null = everyone.
  const [kind, setKind] = useState<AccountKind | null>(null);
  const kindLabel = kind ? ACCOUNT_KIND_LABEL[kind] : 'All account types';
  const { data, isLoading, error } = useSWR<TabsData>(
    `/api/dashboard/app-tabs?${rangeQuery}${kind ? `&kind=${kind}` : ''}`, fetcher, { keepPreviousData: true });
  const spanDays = custom
    ? Math.round((parseYmd(custom.to).getTime() - parseYmd(custom.from).getTime()) / 86_400_000) + 1
    : days;
  const rangeLabel = custom
    ? (custom.from === custom.to ? niceDate(custom.from) : `${niceDate(custom.from)} – ${niceDate(custom.to)}`)
    : RANGES.find(([d]) => d === days)?.[1] ?? `${days} days`;

  const [metric, setMetric] = useState<Metric>('time');
  const [expanded, setExpanded] = useState<SectionKey | null>(null);
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState('Time spent');
  const [showUsers, setShowUsers] = useState(100);
  const [openUser, setOpenUser] = useState<UserRow | null>(null);

  const totals = data?.totals;
  const sections = useMemo(
    () => [...(data?.sections ?? [])].sort((a, b) => metricValue(b, metric) - metricValue(a, metric)),
    [data, metric],
  );
  const maxMetric = Math.max(1, ...sections.map(s => metricValue(s, metric)));
  const choices = (data?.sections ?? []).filter(s => !NOT_A_CHOICE.has(s.key));
  const topTime = choices.reduce<SectionRow | null>((m, s) => (s.activeMs > (m?.activeMs ?? 0) ? s : m), null);
  const topReach = choices.reduce<SectionRow | null>((m, s) => (s.people > (m?.people ?? 0) ? s : m), null);

  const dailyData = useMemo(() => (data?.daily ?? []).map(d => {
    const row: Record<string, number | string> = { day: d.day, label: dayLabel(d.day), people: d.people, other: 0 };
    for (const s of CHARTED) row[s.key] = Math.round(((d.sections[s.key]?.activeMs ?? 0) / 60_000) * 10) / 10;
    for (const [k, v] of Object.entries(d.sections)) {
      if (!SECTION_BY_KEY.get(k as SectionKey)?.charted) row.other = Number(row.other) + (v?.activeMs ?? 0) / 60_000;
    }
    row.other = Math.round(Number(row.other) * 10) / 10;
    return row;
  }), [data]);

  // Moves between sections, with each move's share of all moves out of its section.
  const moves = useMemo(() => {
    const outOf = new Map<string, number>();
    for (const m of data?.moves ?? []) outOf.set(m.from, (outOf.get(m.from) ?? 0) + m.count);
    return (data?.moves ?? []).slice(0, 12).map(m => ({ ...m, share: pct(m.count, outOf.get(m.from) ?? 0) }));
  }, [data]);
  const exits = useMemo(
    () => (data?.sections ?? []).filter(s => s.exits > 0).sort((a, b) => b.exits - a.exits).slice(0, 10),
    [data],
  );
  const totalExits = exits.reduce((t, s) => t + s.exits, 0);

  const favourite = (u: UserRow) => favouriteOf(u.sections, u.activeMs);

  const users = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (data?.users ?? []).filter(u => {
      if (q && !u.name.toLowerCase().includes(q) && !(u.identifier ?? '').toLowerCase().includes(q) && !(u.contact ?? '').toLowerCase().includes(q)) return false;
      return true;
    });
    if (sortBy === 'Times opened') return [...list].sort((a, b) => b.sessions - a.sessions);
    if (sortBy === 'Last used') return [...list].sort((a, b) => +new Date(b.lastSeen) - +new Date(a.lastSeen));
    return list;   // API order: time spent
  }, [data, search, sortBy]);

  const exportSections = () => {
    if (!data) return;
    const t = data.totals;
    downloadExcel('app-tab-activity-sections',
      ['Account type', 'Section', 'Screen', `People (${rangeLabel})`, '% of people', 'App opens that included it', 'Visits', 'Time spent (min)', '% of time', 'Avg per visit (s)', 'Avg per person (min)', 'Idle time (min)', 'Left the app from here'],
      data.sections.flatMap(s => [s, ...s.screens.map(sc => ({ ...sc, exits: '' as const }))].map((r, i) => [
        kindLabel, sectionLabel(s.key), i === 0 ? '(all)' : (r as { label: string }).label,
        r.people, pct(r.people, t.people), r.sessions, r.visits,
        Math.round(r.activeMs / 60_000), pct(r.activeMs, t.activeMs),
        Math.round(r.activeMs / Math.max(r.visits, 1) / 1000), Math.round(r.activeMs / Math.max(r.people, 1) / 60_000),
        Math.round(r.idleMs / 60_000), i === 0 ? s.exits : '',
      ])));
  };
  const exportUsers = () => {
    downloadExcel('app-tab-activity-people',
      ['#', 'Name', 'Identifier', 'Account Type', 'Contact', `Time spent (${rangeLabel}, min)`, 'Times opened', 'Visits', 'Favourite section', 'Last used app',
        ...SECTIONS.map(s => `${s.label} (min)`)],
      users.map((u, i) => {
        const f = favourite(u);
        return [i + 1, u.name, u.identifier ?? '-', ACCOUNT_KIND_LABEL[u.accountKind], u.contact ?? '-',
          Math.round(u.activeMs / 60_000), u.sessions, u.visits, f ? `${sectionLabel(f.key)} (${f.share})` : '-', absoluteTime(u.lastSeen),
          ...SECTIONS.map(s => Math.round((u.sections[s.key]?.activeMs ?? 0) / 60_000))];
      }));
  };

  const noData = !isLoading && !error && (totals?.visits ?? 0) === 0;
  const cov = data?.coverage;
  const sel = 'h-9 border border-gray-200 bg-white px-3 text-sm text-gray-700 focus:outline-none focus:border-[#06013E] focus:ring-1 focus:ring-[#06013E] w-full';

  return (
    <div className="space-y-2">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-medium text-[#004f9f]">App Tab Activity</h1>
          <p className="text-xs text-gray-400 mt-0.5">Which parts of the Mittmee app people use, how often, and how long they stay on each — overall and person by person</p>
        </div>
        <button onClick={exportSections} disabled={!data || noData}
          className="inline-flex items-center gap-2 bg-[#06013E] text-white px-4 py-2.5 text-sm font-semibold hover:bg-[#09025c] transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
          <Download size={14} /> Export sections
        </button>
      </div>

      {/* Dates */}
      <div className="bg-white border border-gray-200">
        <div className="px-5 py-3 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-gray-700">
            <LayoutGrid size={14} className="text-gray-400" /> Screen time
            {isLoading && <Loader2 size={13} className="animate-spin text-gray-400" />}
          </div>
          <div className="flex border border-gray-200">
            {RANGES.map(([d, label]) => (
              <button key={d} onClick={() => { setDays(d); setCustom(null); }}
                className={`px-3 py-1.5 text-xs font-semibold ${!custom && days === d ? 'bg-[#06013E] text-white' : 'text-gray-500 hover:bg-gray-50'}`}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="px-5 py-3 flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">From date</label>
            <input type="date" value={fromInput} max={todayStr} onChange={e => setFromInput(e.target.value)}
              className="h-9 border border-gray-200 bg-white px-2 text-sm text-gray-700 focus:outline-none focus:border-[#06013E]" />
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">To date</label>
            <input type="date" value={toInput} max={todayStr} onChange={e => setToInput(e.target.value)}
              className="h-9 border border-gray-200 bg-white px-2 text-sm text-gray-700 focus:outline-none focus:border-[#06013E]" />
          </div>
          <button onClick={() => applyCustom({ from: fromInput, to: toInput })} disabled={!fromInput || !toInput || !!dateError}
            className="h-9 px-4 bg-[#004f9f] text-white text-xs font-semibold hover:bg-[#003d7c] disabled:opacity-40 disabled:cursor-not-allowed">
            Show data
          </button>
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] text-gray-400">Quick:</span>
            {QUICK_DATES.map(([label, get]) => (
              <button key={label} onClick={() => applyCustom(get())}
                className="h-7 px-2.5 border border-gray-200 text-[11px] font-semibold text-gray-500 hover:bg-gray-50">{label}</button>
            ))}
            {custom && (
              <>
                <button onClick={() => applyCustom({ from: addDays(custom.from, -spanDays), to: addDays(custom.to, -spanDays) })}
                  className="h-7 px-2 border border-gray-200 text-[11px] font-semibold text-gray-500 hover:bg-gray-50">← Earlier</button>
                <button onClick={() => applyCustom({ from: addDays(custom.from, spanDays), to: addDays(custom.to, spanDays) })}
                  disabled={custom.to >= todayStr}
                  className="h-7 px-2 border border-gray-200 text-[11px] font-semibold text-gray-500 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed">Later →</button>
              </>
            )}
          </div>
          <div className="w-full space-y-1">
            <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Account type — applies to the whole report</span>
            <div className="flex flex-wrap gap-1.5">
              {([null, ...ACCOUNT_KINDS] as (AccountKind | null)[]).map(k => (
                <button key={k ?? 'all'} onClick={() => setKind(k)} aria-pressed={kind === k}
                  className={`h-8 px-3 border text-xs font-semibold ${kind === k ? 'bg-[#06013E] border-[#06013E] text-white' : 'border-gray-200 text-gray-500 hover:bg-gray-50'}`}>
                  {k ? ACCOUNT_KIND_LABEL[k] : 'All'}
                </button>
              ))}
            </div>
          </div>
          {dateError && <p className="text-xs text-red-500 w-full">{dateError}</p>}
          <p className="text-xs text-gray-400 w-full flex items-start gap-1.5">
            <Info size={12} className="mt-0.5 shrink-0" />
            <span>
              Showing <span className="font-semibold text-gray-600">{kindLabel}</span>, <span className="font-semibold text-gray-600">{rangeLabel}</span> (India time).
              {cov && cov.appOpens > 0 && <> Screen data is in <span className="font-semibold text-gray-600">{cov.opensWithScreens} of {cov.appOpens}</span> app opens ({pct(cov.opensWithScreens, cov.appOpens)}) — only app versions with screen tracking send it, so older versions are not counted here.</>}
              {' '}&ldquo;Time spent&rdquo; is active time (using the screen or watching a video), as in User Activity.
            </span>
          </p>
        </div>
      </div>

      {/* Account types side by side */}
      {!error && data && data.allActiveMs > 0 && (
        <div className="bg-white border border-gray-200">
          <p className="px-5 py-3 border-b border-gray-100 text-sm font-semibold text-gray-700 flex items-center gap-2">
            <Users size={14} className="text-gray-400" /> Which account type uses the app more
            <span className="text-xs font-normal text-gray-400">— click a row to see the whole report for that type</span>
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse min-w-[900px]">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50 text-gray-500 text-[11px] uppercase tracking-wider">
                  <th className="px-4 py-2.5 text-left font-bold">Account type</th>
                  <th className="px-3 py-2.5 text-right font-bold">People</th>
                  <th className="px-3 py-2.5 text-right font-bold">Time spent</th>
                  <th className="px-3 py-2.5 text-right font-bold">Share of all time</th>
                  <th className="px-3 py-2.5 text-right font-bold">Avg / person</th>
                  <th className="px-3 py-2.5 text-right font-bold">Opens / person</th>
                  <th className="px-4 py-2.5 text-left font-bold">Favourite section</th>
                  <th className="px-4 py-2.5 text-left font-bold">Time split</th>
                </tr>
              </thead>
              <tbody>
                {data.kinds.map(k => {
                  const f = favouriteOf(k.sections, k.activeMs);
                  const on = kind === k.kind;
                  return (
                    <tr key={k.kind} onClick={() => setKind(on ? null : k.kind)}
                      className={`border-b border-gray-100 cursor-pointer hover:bg-blue-50/40 ${on ? 'bg-blue-50' : ''}`}>
                      <td className="px-4 py-2.5 font-semibold text-gray-800">{ACCOUNT_KIND_LABEL[k.kind]}</td>
                      <td className="px-3 py-2.5 text-right text-gray-600">{k.people}</td>
                      <td className="px-3 py-2.5 text-right font-semibold text-[#004f9f]">{fmtDuration(k.activeMs)}</td>
                      <td className="px-3 py-2.5 text-right text-gray-600">{pct(k.activeMs, data.allActiveMs)}</td>
                      <td className="px-3 py-2.5 text-right text-gray-600">{k.people ? fmtDuration(k.activeMs / k.people) : '-'}</td>
                      <td className="px-3 py-2.5 text-right text-gray-600">{k.people ? (k.sessions / k.people).toFixed(1) : '-'}</td>
                      <td className="px-4 py-2.5">
                        {f ? <span className="flex items-center gap-1.5 text-gray-700"><Swatch k={f.key} />{sectionLabel(f.key)}<span className="text-gray-400">{f.share}</span></span>
                          : <span className="text-gray-300">-</span>}
                      </td>
                      <td className="px-4 py-2.5"><MixBar sections={k.sections} total={k.activeMs} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {error ? (
        <div className="bg-white border border-gray-200 px-5 py-10 text-center text-sm text-red-500">Could not load app tab activity.</div>
      ) : isLoading && !data ? (
        <div className="bg-white border border-gray-200 py-16 text-center">
          <Loader2 className="w-5 h-5 animate-spin mx-auto text-[#004f9f] mb-2" />
          <p className="text-gray-400 text-sm">Loading...</p>
        </div>
      ) : noData ? (
        <div className="bg-white border border-gray-200 px-5 py-10 text-center text-sm text-gray-400">
          No screen activity for {kind ? kindLabel : 'anyone'} in {rangeLabel}. Try other dates or account types. (Screen time is recorded only by app versions with screen tracking, from when people update.)
        </div>
      ) : data && totals && (
        <>
          {/* Headline numbers */}
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2">
            <StatTile icon={<Users size={11} />} label="People" value={String(totals.people)}
              sub="logged-in accounts" />
            <StatTile icon={<Timer size={11} />} label="Time spent" value={fmtDuration(totals.activeMs)}
              sub={`${totals.sessions} app opens · ${fmtDuration(totals.activeMs / Math.max(totals.people, 1))} per person`} />
            <StatTile icon={<TrendingUp size={11} />} label="Most time spent in" value={topTime ? sectionLabel(topTime.key) : '—'}
              swatch={topTime ? sectionColor(topTime.key) : undefined}
              sub={topTime ? `${pct(topTime.activeMs, totals.activeMs)} of all time · ${fmtDuration(topTime.activeMs)}` : undefined} />
            <StatTile icon={<Eye size={11} />} label="Most people visit" value={topReach ? sectionLabel(topReach.key) : '—'}
              swatch={topReach ? sectionColor(topReach.key) : undefined}
              sub={topReach ? `${topReach.people} of ${totals.people} people (${pct(topReach.people, totals.people)})` : undefined} />
            <StatTile icon={<LayoutGrid size={11} />} label="Sections per app open" value={totals.avgSectionsPerOpen.toFixed(1)}
              sub="different sections visited, on average" />
            <StatTile icon={<Clock size={11} />} label="Avg time per visit" value={fmtDuration(totals.activeMs / Math.max(totals.visits, 1))}
              sub={`${totals.visits} screen visits`} />
          </div>

          {/* Sections ranked */}
          <div className="bg-white border border-gray-200">
            <div className="px-5 py-3 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-gray-700 flex items-center gap-2">
                <Activity size={14} className="text-gray-400" /> Sections of the app
                <span className="text-xs font-normal text-gray-400">— click a section with an arrow to see its screens</span>
              </p>
              <div className="flex border border-gray-200">
                {METRICS.map(([k, label]) => (
                  <button key={k} onClick={() => setMetric(k)}
                    className={`px-2.5 py-1 text-[11px] font-semibold ${metric === k ? 'bg-[#004f9f] text-white' : 'text-gray-500 hover:bg-gray-50'}`}>
                    Rank by {label.toLowerCase()}
                  </button>
                ))}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse min-w-[1050px]">
                <thead>
                  <tr className="border-b border-gray-200 bg-gray-50 text-gray-500 text-[11px] uppercase tracking-wider">
                    <th className="px-4 py-2.5 text-left font-bold">Section</th>
                    <th className="px-4 py-2.5 text-left font-bold w-[26%]">{METRICS.find(([k]) => k === metric)?.[1]}</th>
                    <th className="px-3 py-2.5 text-right font-bold">People</th>
                    <th className="px-3 py-2.5 text-right font-bold" title="App opens in which this section was visited">Opens</th>
                    <th className="px-3 py-2.5 text-right font-bold">Visits</th>
                    <th className="px-3 py-2.5 text-right font-bold">Time spent</th>
                    <th className="px-3 py-2.5 text-right font-bold">Avg / visit</th>
                    <th className="px-3 py-2.5 text-right font-bold">Avg / person</th>
                  </tr>
                </thead>
                <tbody>
                  {sections.map(s => {
                    const open = expanded === s.key;
                    return (
                      <Fragment key={s.key}>
                        <tr onClick={() => s.screens.length > 0 && setExpanded(open ? null : s.key)}
                          className={`border-b border-gray-100 hover:bg-blue-50/30 ${s.screens.length > 0 ? 'cursor-pointer' : ''}`}>
                          <td className="px-4 py-2.5">
                            <span className="flex items-center gap-2 font-semibold text-gray-800">
                              {s.screens.length === 0 ? <span className="w-[13px]" />
                                : open ? <ChevronDown size={13} className="text-gray-400" /> : <ChevronRight size={13} className="text-gray-400" />}
                              <Swatch k={s.key} />
                              {sectionLabel(s.key)}
                            </span>
                            <span className="block pl-[38px] text-[10px] text-gray-400">{SECTION_BY_KEY.get(s.key)?.description}</span>
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="flex items-center gap-2">
                              <div className="flex-1 h-2.5 bg-gray-100 rounded-r">
                                <div className="h-full rounded-r" style={{ width: `${(metricValue(s, metric) / maxMetric) * 100}%`, background: sectionColor(s.key), minWidth: 2 }} />
                              </div>
                              <span className="w-16 text-right text-xs font-semibold text-gray-700">{metricText(s, metric)}</span>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right text-xs text-gray-600">{s.people} <span className="text-gray-400">({pct(s.people, totals.people)})</span></td>
                          <td className="px-3 py-2.5 text-right text-xs text-gray-600">{s.sessions}</td>
                          <td className="px-3 py-2.5 text-right text-xs text-gray-600">{s.visits}</td>
                          <td className="px-3 py-2.5 text-right text-xs">
                            <span className="font-semibold text-[#004f9f]">{fmtDuration(s.activeMs)}</span>
                            <span className="block text-[10px] text-gray-400">{pct(s.activeMs, totals.activeMs)} of all time</span>
                          </td>
                          <td className="px-3 py-2.5 text-right text-xs text-gray-600">{fmtDuration(s.activeMs / Math.max(s.visits, 1))}</td>
                          <td className="px-3 py-2.5 text-right text-xs text-gray-600">{fmtDuration(s.activeMs / Math.max(s.people, 1))}</td>
                        </tr>
                        {open && s.screens.map(sc => (
                          <tr key={sc.screen} className="border-b border-gray-50 bg-gray-50/60 text-xs">
                            <td className="pl-[54px] pr-4 py-1.5 text-gray-600">{sc.label}</td>
                            <td className="px-4 py-1.5">
                              <div className="flex items-center gap-2">
                                <div className="flex-1 h-1.5 bg-gray-100 rounded-r">
                                  <div className="h-full rounded-r opacity-70" style={{ width: `${(metricValue(sc, metric) / maxMetric) * 100}%`, background: sectionColor(s.key), minWidth: 2 }} />
                                </div>
                                <span className="w-16 text-right text-gray-600">{metricText(sc, metric)}</span>
                              </div>
                            </td>
                            <td className="px-3 py-1.5 text-right text-gray-500">{sc.people}</td>
                            <td className="px-3 py-1.5 text-right text-gray-500">{sc.sessions}</td>
                            <td className="px-3 py-1.5 text-right text-gray-500">{sc.visits}</td>
                            <td className="px-3 py-1.5 text-right text-gray-600 font-semibold">{fmtDuration(sc.activeMs)}</td>
                            <td className="px-3 py-1.5 text-right text-gray-500">{fmtDuration(sc.activeMs / Math.max(sc.visits, 1))}</td>
                            <td className="px-3 py-1.5 text-right text-gray-500">{fmtDuration(sc.activeMs / Math.max(sc.people, 1))}</td>
                          </tr>
                        ))}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Day by day */}
          {spanDays > 1 && (
            <div className="bg-white border border-gray-200 p-4">
              <p className="text-xs font-bold text-gray-600 mb-1">
                Time spent in each section, day by day <span className="font-normal text-gray-400">— minutes; click a bar to see that day</span>
              </p>
              <div className="flex flex-wrap gap-x-4 gap-y-1 mb-2">
                {[...CHARTED.map(s => ({ label: s.label, color: s.color })), { label: 'Other', color: OTHER_COLOR }].map(l => (
                  <span key={l.label} className="flex items-center gap-1.5 text-[11px] text-gray-600">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ background: l.color }} />{l.label}
                  </span>
                ))}
              </div>
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={dailyData} margin={{ top: 4, right: 4, left: -16, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="#EEF0F3" />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#9CA3AF' }} tickLine={false} axisLine={{ stroke: '#E5E7EB' }}
                    interval={dailyData.length > 14 ? Math.ceil(dailyData.length / 10) - 1 : 0} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#9CA3AF' }} tickLine={false} axisLine={false} />
                  <Tooltip cursor={{ fill: 'rgba(0,79,159,0.06)' }} content={<ChartTooltip />} />
                  {[...CHARTED.map(s => ({ key: s.key as string, color: s.color })), { key: 'other', color: OTHER_COLOR }].map(s => (
                    <Bar key={s.key} dataKey={s.key} stackId="t" fill={s.color} stroke="#fff" strokeWidth={1} maxBarSize={28} cursor="pointer"
                      onClick={(d: { payload?: { day?: string } }) => { const day = d?.payload?.day; if (day) applyCustom({ from: day, to: day }); }} />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* Flows */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
            <div className="bg-white border border-gray-200">
              <p className="px-4 py-2.5 border-b border-gray-100 text-xs font-bold text-gray-600 flex items-center gap-1.5">
                <ArrowRight size={12} className="text-gray-400" /> Where people go next
                <span className="font-normal text-gray-400">— moves from one section to another</span>
              </p>
              {moves.length === 0 ? <p className="px-4 py-4 text-xs text-gray-400">No moves between sections yet.</p> : (
                <table className="w-full text-xs">
                  <thead><tr className="text-gray-400 text-[10px] uppercase tracking-wider">
                    <th className="text-left px-4 py-1.5 font-bold">From</th><th />
                    <th className="text-left px-2 py-1.5 font-bold">To</th>
                    <th className="text-right px-3 py-1.5 font-bold">Times</th>
                    <th className="text-right px-4 py-1.5 font-bold" title="Share of all moves out of the 'From' section">Of moves out</th>
                  </tr></thead>
                  <tbody>
                    {moves.map(m => (
                      <tr key={`${m.from}>${m.to}`} className="border-t border-gray-50">
                        <td className="px-4 py-1.5 text-gray-700"><span className="flex items-center gap-1.5"><Swatch k={m.from} />{sectionLabel(m.from)}</span></td>
                        <td className="text-gray-300"><ArrowRight size={11} /></td>
                        <td className="px-2 py-1.5 text-gray-700"><span className="flex items-center gap-1.5"><Swatch k={m.to} />{sectionLabel(m.to)}</span></td>
                        <td className="px-3 py-1.5 text-right font-semibold text-gray-700">{m.count}</td>
                        <td className="px-4 py-1.5 text-right text-gray-500">{m.share}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div className="bg-white border border-gray-200">
              <p className="px-4 py-2.5 border-b border-gray-100 text-xs font-bold text-gray-600 flex items-center gap-1.5">
                <LogOut size={12} className="text-gray-400" /> Last section before leaving the app
                <span className="font-normal text-gray-400">— where app opens ended</span>
              </p>
              {exits.length === 0 ? <p className="px-4 py-4 text-xs text-gray-400">No data yet.</p> : (
                <table className="w-full text-xs">
                  <thead><tr className="text-gray-400 text-[10px] uppercase tracking-wider">
                    <th className="text-left px-4 py-1.5 font-bold">Section</th>
                    <th className="text-right px-3 py-1.5 font-bold">App opens</th>
                    <th className="text-right px-4 py-1.5 font-bold">Share</th>
                  </tr></thead>
                  <tbody>
                    {exits.map(s => (
                      <tr key={s.key} className="border-t border-gray-50">
                        <td className="px-4 py-1.5 text-gray-700"><span className="flex items-center gap-1.5"><Swatch k={s.key} />{sectionLabel(s.key)}</span></td>
                        <td className="px-3 py-1.5 text-right font-semibold text-gray-700">{s.exits}</td>
                        <td className="px-4 py-1.5 text-right text-gray-500">{pct(s.exits, totalExits)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          {/* People */}
          <div className="bg-white border border-gray-200">
            <div className="px-5 py-3 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-gray-600">
                <span className="text-[#004f9f]">{users.length}</span> people
                <span className="ml-2 text-xs font-normal text-gray-400">click a person to see where their time goes · {rangeLabel}</span>
              </p>
              <button onClick={exportUsers} disabled={users.length === 0}
                className="inline-flex items-center gap-1.5 border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-600 hover:bg-gray-50 disabled:opacity-40">
                <Download size={12} /> Export people
              </button>
            </div>
            <div className="px-5 py-3 border-b border-gray-100 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Sort by</label>
                <select value={sortBy} onChange={e => setSortBy(e.target.value)} className={sel}>
                  <option>Time spent</option><option>Times opened</option><option>Last used</option>
                </select>
              </div>
              <div className="space-y-1 md:col-span-2">
                <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Search</label>
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" size={13} />
                  <input type="text" placeholder="Name / ID / mobile / email..." value={search} onChange={e => setSearch(e.target.value)} autoComplete="off"
                    className="h-9 w-full border border-gray-200 pl-8 pr-3 text-sm focus:outline-none focus:border-[#06013E] focus:ring-1 focus:ring-[#06013E]" />
                </div>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse min-w-[1000px]">
                <thead>
                  <tr className="border-b border-gray-200 bg-gray-50 text-gray-500 text-[11px] uppercase tracking-wider">
                    <th className="px-4 py-2.5 text-left font-bold w-10">S.No</th>
                    <th className="px-4 py-2.5 text-left font-bold">Person</th>
                    <th className="px-4 py-2.5 text-left font-bold">Type</th>
                    <th className="px-4 py-2.5 text-right font-bold">Time spent</th>
                    <th className="px-4 py-2.5 text-right font-bold">Times opened</th>
                    <th className="px-4 py-2.5 text-left font-bold">Favourite section</th>
                    <th className="px-4 py-2.5 text-left font-bold">Time split</th>
                    <th className="px-4 py-2.5 text-left font-bold">Last used app</th>
                  </tr>
                </thead>
                <tbody>
                  {users.length === 0 ? (
                    <tr><td colSpan={8} className="py-12 text-center text-gray-400 text-sm">
                      {(data.users.length ?? 0) === 0 ? 'No screen activity in these dates.' : 'No people match your search.'}
                    </td></tr>
                  ) : users.slice(0, showUsers).map((u, idx) => {
                    const f = favourite(u);
                    return (
                      <tr key={u.appUserId} onClick={() => setOpenUser(u)}
                        className={`border-b border-gray-100 hover:bg-blue-50/40 cursor-pointer ${idx % 2 === 0 ? 'bg-white' : 'bg-gray-50/40'}`}>
                        <td className="px-4 py-2.5 text-gray-400 text-xs">{idx + 1}</td>
                        <td className="px-4 py-2.5">
                          <span className="font-semibold text-gray-800">{u.name}</span>
                          {u.identifier && u.identifier !== u.name && <span className="block font-mono text-[11px] text-[#004f9f]">{u.identifier}</span>}
                        </td>
                        <td className="px-4 py-2.5">
                          <AccountBadge kind={u.accountKind} />
                        </td>
                        <td className="px-4 py-2.5 text-right text-xs whitespace-nowrap">
                          <span className="font-semibold text-[#004f9f]">{fmtDuration(u.activeMs)}</span>
                          <span className="block text-[10px] text-gray-400">{u.visits} screen visits</span>
                        </td>
                        <td className="px-4 py-2.5 text-right text-xs text-gray-600">{u.sessions}</td>
                        <td className="px-4 py-2.5 text-xs">
                          {f ? <span className="flex items-center gap-1.5 text-gray-700"><Swatch k={f.key} />{sectionLabel(f.key)}<span className="text-gray-400">{f.share}</span></span>
                            : <span className="text-gray-300">-</span>}
                        </td>
                        <td className="px-4 py-2.5"><MixBar sections={u.sections} total={u.activeMs} /></td>
                        <td className="px-4 py-2.5 text-xs whitespace-nowrap">
                          <span className="font-semibold text-gray-600">{relativeTime(u.lastSeen)}</span>
                          <span className="block text-[10px] text-gray-400">{absoluteTime(u.lastSeen)}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {users.length > showUsers && (
              <div className="px-5 py-2.5 border-t border-gray-100 text-center">
                <button onClick={() => setShowUsers(c => c + 100)} className="text-xs font-semibold text-[#004f9f] hover:underline">
                  Show more ({users.length - showUsers} more)
                </button>
              </div>
            )}
          </div>
        </>
      )}

      {openUser && <UserPanel user={openUser} rangeLabel={rangeLabel} onClose={() => setOpenUser(null)} />}
    </div>
  );
}

// ── One person: how much they use the app and which sections their time goes to ──
function UserPanel({ user, rangeLabel, onClose }: { user: UserRow; rangeLabel: string; onClose: () => void }) {
  const breakdown = Object.entries(user.sections)
    .map(([k, v]) => ({ key: k as SectionKey, activeMs: v?.activeMs ?? 0, visits: v?.visits ?? 0 }))
    .sort((a, b) => b.activeMs - a.activeMs);
  const max = Math.max(1, ...breakdown.map(b => b.activeMs));

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/30" onClick={onClose} />
      <div className="relative w-full max-w-2xl h-full bg-white shadow-xl overflow-y-auto">
        <div className="sticky top-0 bg-white border-b border-gray-200 px-5 py-3 flex items-start justify-between z-10">
          <div>
            <p className="text-lg font-semibold text-[#004f9f]">{user.name}</p>
            <p className="text-xs text-gray-400">
              {[user.identifier !== user.name ? user.identifier : null, user.contact, ACCOUNT_KIND_LABEL[user.accountKind]].filter(Boolean).join(' · ')}
            </p>
          </div>
          <button onClick={onClose} className="p-1.5 text-gray-400 hover:text-gray-700" aria-label="Close"><X size={18} /></button>
        </div>

        <div className="p-5 space-y-5">
          <div className="grid grid-cols-3 gap-2">
            <StatTile icon={<Timer size={11} />} label="Time spent" value={fmtDuration(user.activeMs)} sub={rangeLabel} />
            <StatTile icon={<Activity size={11} />} label="Times opened" value={String(user.sessions)} sub={`${fmtDuration(user.activeMs / Math.max(user.sessions, 1))} per open`} />
            <StatTile icon={<LayoutGrid size={11} />} label="Screen visits" value={String(user.visits)} sub={`${breakdown.length} sections used`} />
          </div>

          <div>
            <p className="text-xs font-bold text-gray-600 mb-2">Where their time goes</p>
            <table className="w-full text-xs">
              <tbody>
                {breakdown.map(b => (
                  <tr key={b.key} className="border-t border-gray-50">
                    <td className="py-1.5 pr-3 w-40"><span className="flex items-center gap-1.5 text-gray-700"><Swatch k={b.key} />{sectionLabel(b.key)}</span></td>
                    <td className="py-1.5">
                      <div className="h-2 bg-gray-100 rounded-r">
                        <div className="h-full rounded-r" style={{ width: `${(b.activeMs / max) * 100}%`, background: sectionColor(b.key), minWidth: 2 }} />
                      </div>
                    </td>
                    <td className="py-1.5 pl-3 text-right font-semibold text-gray-700 w-16">{fmtDuration(b.activeMs)}</td>
                    <td className="py-1.5 pl-2 text-right text-gray-400 w-12">{pct(b.activeMs, user.activeMs)}</td>
                    <td className="py-1.5 pl-2 text-right text-gray-400 w-16">{b.visits} visits</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
