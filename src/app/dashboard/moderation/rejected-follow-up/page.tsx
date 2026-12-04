'use client';

import { useEffect, useMemo, useState } from 'react';
import useSWR, { mutate as globalMutate } from 'swr';
import { loadXlsx } from '@/lib/lazy-libs';
import { fetcher, authFetch } from '@/lib/swr';
import {
  Loader2, Search, Download, RefreshCw, X, Phone, MessageCircle, Copy, Check, ChevronRight, ChevronLeft,
  Inbox, PhoneOutgoing, CalendarClock, UploadCloud, CheckCircle2, ListChecks, School, Smartphone, Globe,
  AlertTriangle, Lock, RotateCcw, StickyNote, PhoneCall, Ban, Mail, Clock,
} from 'lucide-react';
import {
  CONTACT_RESULTS, CLOSE_OUTCOMES, SOURCE_LABEL, REMARK_MAX, dialable, contactResultLabel, closeOutcomeLabel,
  type RejectedFollowUpRow, type FollowUpNote, type ContactPerson, type FollowUpStage, type StudentOtherVideo,
} from '@/lib/rejectedFollowUp';

// Rejected Olympiad videos, followed up one by one: call the family (or the
// school, when the school uploaded it), log what happened, close it once a new
// video is in or it is clear none is coming. Server: /api/dashboard/rejected-follow-ups.

const API = '/api/dashboard/rejected-follow-ups';

type View = 'all' | 'NEW' | 'IN_PROGRESS' | 'DUE' | 'REUPLOADED' | 'CLOSED';
type Source = 'all' | 'STUDENT' | 'SCHOOL';

interface ListResponse {
  items: RejectedFollowUpRow[];
  total: number; page: number; pageSize: number; totalPages: number;
  counts: Record<string, number>;
  states: string[];
}
interface DetailResponse { row: RejectedFollowUpRow | null; notes: FollowUpNote[]; otherVideos?: StudentOtherVideo[] }

const VIEW_CARDS: { key: View; label: string; hint: string; icon: typeof Inbox; color: string; bg: string }[] = [
  { key: 'all',         label: 'All rejected',   hint: 'Every rejected Olympiad video',   icon: ListChecks,    color: '#004f9f', bg: '#EAF2FB' },
  { key: 'NEW',         label: 'Not contacted',  hint: 'Nobody has called yet',           icon: Inbox,         color: '#B45309', bg: '#FEF3C7' },
  { key: 'IN_PROGRESS', label: 'In progress',    hint: 'Contacted, still open',           icon: PhoneOutgoing, color: '#6D28D9', bg: '#EDE9FE' },
  { key: 'DUE',         label: 'Call-back due',  hint: 'Call-back date is today or past', icon: CalendarClock, color: '#DC2626', bg: '#FEE2E2' },
  { key: 'REUPLOADED',  label: 'Re-uploaded',    hint: 'New video in, ready to close',    icon: UploadCloud,   color: '#009846', bg: '#DCFCE7' },
  { key: 'CLOSED',      label: 'Closed',         hint: 'Follow-up finished',              icon: CheckCircle2,  color: '#475569', bg: '#F1F5F9' },
];

const STAGE_STYLE: Record<FollowUpStage, { label: string; cls: string }> = {
  NEW:         { label: 'Not contacted', cls: 'text-amber-700 bg-amber-50 border-amber-200' },
  IN_PROGRESS: { label: 'In progress',   cls: 'text-violet-700 bg-violet-50 border-violet-200' },
  CLOSED:      { label: 'Closed',        cls: 'text-slate-600 bg-slate-50 border-slate-200' },
};

// ── formatting ──────────────────────────────────────────────────────────────
const fmtDate = (s: string | null | undefined) =>
  s ? new Date(s).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '-';
const fmtDateTime = (s: string | null | undefined) =>
  s ? new Date(s).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }) : '-';
const fmtDay = (s: string | null | undefined) =>
  s ? new Date(s).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '-';

function ago(s: string | null | undefined): string {
  if (!s) return '';
  const mins = Math.round((Date.now() - new Date(s).getTime()) / 60000);
  if (mins < 60) return `${Math.max(mins, 1)}m ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  return d < 30 ? `${d}d ago` : `${Math.round(d / 30)}mo ago`;
}

function todayIst(): string {
  return new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
}

function whatsappText(r: RejectedFollowUpRow): string {
  const reason = r.rejectionReason ? ` Reason: ${r.rejectionReason}.` : '';
  const cat = r.category ? ` (${r.category})` : '';
  return r.source === 'SCHOOL'
    ? `Hello, this is the MittMee Olympiad team. The Olympiad video${cat} your school uploaded for ${r.student.name} (${r.student.olympiadCode ?? ''}) was not approved.${reason} Please upload a new video for this student from the School Panel.`
    : `Hello, this is the MittMee Olympiad team. ${r.student.name}'s Olympiad video${cat} was not approved.${reason} Please upload a new video in the MittMee app.`;
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

// ── small pieces ────────────────────────────────────────────────────────────
function SourceBadge({ source }: { source: RejectedFollowUpRow['source'] }) {
  const Icon = source === 'SCHOOL' ? School : source === 'STUDENT_APP' ? Smartphone : Globe;
  const cls = source === 'SCHOOL' ? 'text-[#004f9f] bg-blue-50 border-blue-200' : 'text-teal-700 bg-teal-50 border-teal-200';
  return (
    <span className={`inline-flex items-center gap-1 border px-1.5 py-0.5 text-[10.5px] font-bold ${cls}`}>
      <Icon size={10} /> {SOURCE_LABEL[source]}
    </span>
  );
}

function StageBadge({ stage }: { stage: FollowUpStage }) {
  const s = STAGE_STYLE[stage];
  return <span className={`inline-flex items-center border px-2 py-0.5 text-[11px] font-bold ${s.cls}`}>{s.label}</span>;
}

function CopyButton({ text, title = 'Copy' }: { text: string; title?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" title={title}
      onClick={e => { e.stopPropagation(); navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1200); }); }}
      className="p-1 text-gray-400 hover:text-[#004f9f]">
      {done ? <Check size={13} className="text-[#009846]" /> : <Copy size={13} />}
    </button>
  );
}

function PhoneActions({ phone, row, compact }: { phone: string | null; row: RejectedFollowUpRow; compact?: boolean }) {
  const num = dialable(phone);
  if (!phone) return <span className="text-xs text-red-500">No number on record</span>;
  const btn = compact
    ? 'p-1 text-gray-400 hover:text-[#004f9f]'
    : 'inline-flex items-center gap-1.5 border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:border-[#004f9f] hover:text-[#004f9f]';
  return (
    <div className="flex flex-wrap items-center gap-1" onClick={e => e.stopPropagation()}>
      <span className={`font-mono ${compact ? 'text-[12.5px] text-gray-800' : 'text-sm font-semibold text-gray-900 mr-1'}`}>{phone}</span>
      {num && (
        <>
          <a href={`tel:+91${num}`} title="Call" className={btn}><Phone size={13} />{!compact && 'Call'}</a>
          <a href={`https://wa.me/91${num}?text=${encodeURIComponent(whatsappText(row))}`} target="_blank" rel="noopener noreferrer"
            title="WhatsApp with a ready message" className={btn}>
            <MessageCircle size={13} />{!compact && 'WhatsApp'}
          </a>
        </>
      )}
      <CopyButton text={phone} title="Copy number" />
    </div>
  );
}

// ── page ────────────────────────────────────────────────────────────────────
export default function RejectedFollowUpPage() {
  const [view, setView] = useState<View>('NEW');
  const [source, setSource] = useState<Source>('all');
  const [state, setState] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const q = useDebounced(search, 300);

  useEffect(() => { setPage(1); }, [view, source, state, q]);

  const params = useMemo(() => {
    const p = new URLSearchParams({ view, source, page: String(page), pageSize: '25' });
    if (state) p.set('state', state);
    if (q.trim()) p.set('q', q.trim());
    return p.toString();
  }, [view, source, state, q, page]);
  const listKey = `${API}?${params}`;
  const { data, error, isLoading, isValidating, mutate } = useSWR<ListResponse>(listKey, fetcher, { keepPreviousData: true });

  const items = data?.items ?? [];
  const counts = data?.counts ?? {};

  async function exportExcel() {
    setExporting(true);
    try {
      const p = new URLSearchParams(params);
      p.set('export', '1'); p.delete('page');
      const res = await authFetch(`${API}?${p}`);
      if (!res.ok) throw new Error('Export failed');
      const d: ListResponse = await res.json();
      const XLSX = await loadXlsx();
      const sheet = XLSX.utils.json_to_sheet(d.items.map(r => ({
        'Student': r.student.name,
        'Olympiad ID': r.student.olympiadCode ?? '',
        'Class': r.student.className ?? '',
        'Uploaded By': SOURCE_LABEL[r.source],
        'Contact Person': r.contact.name ?? '',
        'Contact Number': r.contact.phone ?? '',
        'Alternate Number': r.altContact?.phone ?? '',
        'School': r.school?.name ?? '',
        'CRM ID': r.school?.crmId ?? '',
        'School ID': r.school?.schoolId ?? '',
        'District': r.school?.district ?? '',
        'State': r.school?.state ?? '',
        'Category': [r.category, r.subCategory].filter(Boolean).join(' / '),
        'Rejection Reason': r.rejectionReason ?? '',
        'Rejected On': fmtDate(r.rejectedAt),
        'Rejected By': r.rejectedBy ?? '',
        'Follow-up': STAGE_STYLE[r.followUp.stage].label,
        'Attempts': r.followUp.attempts,
        'Last Result': contactResultLabel(r.followUp.lastContactResult),
        'Last Contact': r.followUp.lastContactAt ? fmtDateTime(r.followUp.lastContactAt) : '',
        'Call-back On': r.followUp.nextFollowUpAt ? fmtDay(r.followUp.nextFollowUpAt) : '',
        'Closed As': closeOutcomeLabel(r.followUp.closeOutcome),
        'Re-uploaded': r.reupload ? `${r.reupload.status} (${fmtDate(r.reupload.uploadedAt)})` : '',
        'Olympiad Entries': r.entriesClosed ? `Closed (last day ${fmtDay(r.entriesLastDay)})` : 'Open',
        'Video ID': r.videoId,
      })));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, sheet, 'Rejected Follow-up');
      XLSX.writeFile(wb, `rejected-follow-up-${todayIst()}.xlsx`);
    } catch (e: any) {
      alert(e.message || 'Export failed');
    } finally {
      setExporting(false);
    }
  }

  const th = 'px-4 py-2.5 text-left text-[11px] font-bold uppercase tracking-wider';

  return (
    <div className="space-y-3">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-medium text-[#004f9f]">Rejected Follow-up</h1>
          <p className="text-sm text-gray-400 max-w-3xl">
            Rejected Olympiad videos only. Call the family, or the school when the school uploaded it, log every call,
            and close the follow-up once a new video is in. A new video in the same category is detected on its own.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => mutate()} title="Refresh"
            className="inline-flex items-center gap-1.5 border border-gray-300 bg-white px-3 py-2 text-sm font-semibold text-gray-600 hover:bg-gray-50">
            <RefreshCw size={14} className={isValidating ? 'animate-spin' : ''} /> Refresh
          </button>
          <button onClick={exportExcel} disabled={exporting || !data?.total}
            className="inline-flex items-center gap-1.5 bg-[#004f9f] px-3 py-2 text-sm font-semibold text-white hover:bg-[#003d7a] disabled:opacity-50">
            {exporting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Export Excel
          </button>
        </div>
      </div>

      {/* View cards */}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        {VIEW_CARDS.map(c => {
          const active = view === c.key;
          const Icon = c.icon;
          return (
            <button key={c.key} onClick={() => setView(c.key)} title={c.hint}
              className={`group relative border bg-white px-4 py-3 text-left transition-all ${active ? 'shadow-md' : 'border-gray-200 hover:border-gray-300 hover:shadow-sm'}`}
              style={active ? { borderColor: c.color } : undefined}>
              <span className="absolute inset-x-0 top-0 h-[3px]" style={{ background: active ? c.color : 'transparent' }} />
              <div className="flex items-center justify-between">
                <span className="flex h-8 w-8 items-center justify-center" style={{ background: c.bg, color: c.color }}>
                  <Icon size={16} />
                </span>
                <span className="text-2xl font-bold" style={{ color: c.color }}>
                  {data ? (counts[c.key] ?? 0) : <Loader2 size={16} className="animate-spin text-gray-300" />}
                </span>
              </div>
              <p className="mt-2 text-sm font-semibold text-gray-700">{c.label}</p>
              <p className="text-[11px] text-gray-400 truncate">{c.hint}</p>
            </button>
          );
        })}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2 border border-gray-200 bg-white px-4 py-3">
        <div className="relative min-w-[260px] flex-1">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={search} onChange={e => setSearch(e.target.value)}
            placeholder="Search student, Olympiad ID, school, CRM ID, phone, video ID…"
            className="w-full border border-gray-300 py-2 pl-9 pr-8 text-sm focus:border-[#004f9f] focus:outline-none" />
          {search && (
            <button onClick={() => setSearch('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"><X size={14} /></button>
          )}
        </div>
        <div className="flex border border-gray-300">
          {([['all', 'All uploads'], ['STUDENT', 'By student'], ['SCHOOL', 'By school']] as [Source, string][]).map(([k, label]) => (
            <button key={k} onClick={() => setSource(k)}
              className={`px-3 py-2 text-sm font-semibold ${source === k ? 'bg-[#004f9f] text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}>
              {label}
            </button>
          ))}
        </div>
        <select value={state} onChange={e => setState(e.target.value)}
          className="border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700 focus:border-[#004f9f] focus:outline-none">
          <option value="">All states</option>
          {(data?.states ?? []).map(s => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>

      {/* Table */}
      <div className="border border-gray-200 bg-white">
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-3">
          <p className="text-sm font-semibold text-gray-600">
            <span className="text-[#004f9f]">{data?.total ?? 0}</span> videos
            <span className="font-normal text-gray-400"> · {VIEW_CARDS.find(c => c.key === view)?.label}</span>
          </p>
          {isValidating && <Loader2 size={14} className="animate-spin text-gray-400" />}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1180px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50 text-gray-500">
                <th className={th}>Student</th>
                <th className={th}>School</th>
                <th className={th}>Contact</th>
                <th className={th}>Rejection</th>
                <th className={th}>Follow-up</th>
                <th className={th}></th>
              </tr>
            </thead>
            <tbody>
              {error ? (
                <tr><td colSpan={6} className="py-16 text-center text-sm text-red-500">
                  {(error as any).status === 403 ? 'You do not have access to this page.' : 'Could not load the list. Try Refresh.'}
                </td></tr>
              ) : isLoading && !data ? (
                <tr><td colSpan={6} className="py-16 text-center"><Loader2 className="mx-auto h-5 w-5 animate-spin text-[#004f9f]" /></td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan={6} className="py-16 text-center text-sm text-gray-400">
                  <CheckCircle2 className="mx-auto mb-2 h-8 w-8 text-gray-300" />
                  Nothing here{q ? ' for this search' : ''}.
                </td></tr>
              ) : items.map((r, idx) => (
                <tr key={r.videoId} onClick={() => setOpenId(r.videoId)}
                  className={`cursor-pointer border-b border-gray-100 align-top transition-colors hover:bg-blue-50/40 ${openId === r.videoId ? 'bg-blue-50/60' : idx % 2 ? 'bg-gray-50/40' : 'bg-white'}`}>
                  <td className="px-4 py-3">
                    <div className="flex items-start gap-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center bg-[#EAF2FB] text-sm font-bold text-[#004f9f]">
                        {r.student.name.charAt(0).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-gray-800">{r.student.name}</p>
                        <p className="font-mono text-xs text-[#004f9f]">{r.student.olympiadCode ?? '-'}{r.student.className ? <span className="font-sans text-gray-400"> · {r.student.className}</span> : null}</p>
                        <div className="mt-1"><SourceBadge source={r.source} /></div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {r.school ? (
                      <>
                        <p className="font-semibold text-gray-800 text-sm">{r.school.name}</p>
                        <p className="font-mono text-[#004f9f]">{r.school.crmId} · {r.school.schoolId}</p>
                        <p className="text-gray-400">{[r.school.district, r.school.state].filter(Boolean).join(', ')}</p>
                        {r.entriesClosed && (
                          <span className="mt-1 inline-flex items-center gap-1 border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10.5px] font-bold text-red-600">
                            <Lock size={10} /> Entries closed {fmtDay(r.entriesLastDay)}
                          </span>
                        )}
                      </>
                    ) : <span className="text-gray-300">Not linked</span>}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <p className="text-[10.5px] font-bold uppercase tracking-wider text-gray-400">{r.contact.role}</p>
                    <p className="truncate font-medium text-gray-700 max-w-[200px]">{r.contact.name || '-'}</p>
                    <PhoneActions phone={r.contact.phone} row={r} compact />
                  </td>
                  <td className="px-4 py-3 text-xs max-w-[260px]">
                    <p className="line-clamp-2 font-medium text-red-700">{r.rejectionReason || 'No reason given'}</p>
                    <p className="mt-0.5 text-gray-500">{r.category}{r.subCategory ? ` · ${r.subCategory}` : ''}</p>
                    <p className="text-gray-400">{ago(r.rejectedAt)}{r.rejectedBy ? ` · by ${r.rejectedBy}` : ''}</p>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <div className="flex flex-wrap items-center gap-1"><StageBadge stage={r.followUp.stage} /></div>
                    {r.followUp.stage === 'CLOSED' ? (
                      <p className="mt-1 text-gray-500">{closeOutcomeLabel(r.followUp.closeOutcome)} · {fmtDate(r.followUp.closedAt)}</p>
                    ) : r.followUp.attempts > 0 ? (
                      <p className="mt-1 text-gray-500">
                        {r.followUp.attempts} call{r.followUp.attempts === 1 ? '' : 's'} · {contactResultLabel(r.followUp.lastContactResult)}
                        <span className="text-gray-400"> · {ago(r.followUp.lastContactAt)}</span>
                      </p>
                    ) : null}
                    {r.followUp.nextFollowUpAt && r.followUp.stage !== 'CLOSED' && (
                      <p className={`mt-0.5 inline-flex items-center gap-1 ${r.due ? 'font-bold text-red-600' : 'text-gray-500'}`}>
                        <CalendarClock size={11} /> Call back {fmtDay(r.followUp.nextFollowUpAt)}
                      </p>
                    )}
                    {r.reupload && (
                      <p className={`mt-1 inline-flex items-center gap-1 border px-1.5 py-0.5 text-[10.5px] font-bold ${
                        r.reupload.status === 'REJECTED' ? 'border-red-200 bg-red-50 text-red-600' : 'border-green-200 bg-green-50 text-[#009846]'}`}>
                        <UploadCloud size={10} /> {r.reupload.status === 'REJECTED' ? 'Re-uploaded, rejected again' : `Re-uploaded · ${r.reupload.status.toLowerCase()}`}
                      </p>
                    )}
                  </td>
                  <td className="px-3 py-3 text-right"><ChevronRight size={16} className="ml-auto text-gray-300" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data && data.totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-gray-100 px-5 py-2.5 text-sm text-gray-500">
            <span>Page {data.page} of {data.totalPages}</span>
            <div className="flex gap-1">
              <button disabled={data.page <= 1} onClick={() => setPage(p => p - 1)}
                className="inline-flex items-center gap-1 border border-gray-300 px-2.5 py-1 font-semibold hover:bg-gray-50 disabled:opacity-40"><ChevronLeft size={14} /> Prev</button>
              <button disabled={data.page >= data.totalPages} onClick={() => setPage(p => p + 1)}
                className="inline-flex items-center gap-1 border border-gray-300 px-2.5 py-1 font-semibold hover:bg-gray-50 disabled:opacity-40">Next <ChevronRight size={14} /></button>
            </div>
          </div>
        )}
      </div>

      {openId && (
        <FollowUpDrawer
          videoId={openId}
          onClose={() => setOpenId(null)}
          onChanged={() => globalMutate((k: unknown) => typeof k === 'string' && k.startsWith(`${API}?`))}
        />
      )}
    </div>
  );
}

// ── detail drawer ───────────────────────────────────────────────────────────
function ContactCard({ person, row, primary }: { person: ContactPerson; row: RejectedFollowUpRow; primary?: boolean }) {
  return (
    <div className={`border p-3 ${primary ? 'border-[#004f9f]/40 bg-[#F5F9FE]' : 'border-gray-200 bg-white'}`}>
      <div className="flex items-center justify-between">
        <p className="text-[10.5px] font-bold uppercase tracking-wider text-gray-500">
          {primary ? 'Call first · ' : 'Alternate · '}{person.role}
        </p>
        {primary && <span className="text-[10.5px] font-bold text-[#004f9f]">{row.source === 'SCHOOL' ? 'School uploaded this' : 'Student uploaded this'}</span>}
      </div>
      <p className="mt-1 text-sm font-semibold text-gray-800">{person.name || '-'}</p>
      <div className="mt-2"><PhoneActions phone={person.phone} row={row} /></div>
      {person.email && (
        <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-gray-500">
          <Mail size={12} /> {person.email} <CopyButton text={person.email} title="Copy email" />
        </p>
      )}
    </div>
  );
}

const VIDEO_STATUS_CLS: Record<string, string> = {
  APPROVED: 'text-[#009846] bg-green-50 border-green-200',
  REJECTED: 'text-red-600 bg-red-50 border-red-200',
  PENDING:  'text-amber-700 bg-amber-50 border-amber-200',
};

// The same student's other Olympiad videos, each playable in place.
function OtherVideos({ videos }: { videos: StudentOtherVideo[] }) {
  const [playing, setPlaying] = useState<string | null>(null);
  return (
    <section className="border border-gray-200 bg-white">
      <div className="border-b border-gray-100 px-4 py-2.5">
        <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
          Other Olympiad videos <span className="font-normal normal-case text-gray-400">· {videos.length}</span>
        </h3>
      </div>
      {videos.length === 0 ? (
        <p className="px-4 py-3 text-xs text-gray-400">This student has no other Olympiad video.</p>
      ) : (
        <ul className="divide-y divide-gray-100">
          {videos.map(v => (
            <li key={v.videoId}>
              <div className="flex items-start justify-between gap-3 px-4 py-2.5">
                <div className="min-w-0 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`inline-flex border px-1.5 py-0.5 text-[10.5px] font-bold ${VIDEO_STATUS_CLS[v.status] ?? 'text-slate-600 bg-slate-50 border-slate-200'}`}>
                      {v.status.charAt(0) + v.status.slice(1).toLowerCase()}
                    </span>
                    <span className="font-medium text-gray-700">{v.category ?? '-'}{v.subCategory ? ` · ${v.subCategory}` : ''}</span>
                    {v.bySchool && <span className="text-[10.5px] font-bold text-[#004f9f]">by school</span>}
                  </div>
                  <p className="mt-0.5 text-gray-400">Uploaded {fmtDateTime(v.uploadedAt)}</p>
                  {v.status === 'REJECTED' && v.rejectionReason && (
                    <p className="mt-0.5 line-clamp-2 text-red-700">{v.rejectionReason}</p>
                  )}
                </div>
                <button onClick={() => setPlaying(p => (p === v.videoId ? null : v.videoId))}
                  className="shrink-0 text-xs font-semibold text-[#004f9f] hover:underline">
                  {playing === v.videoId ? 'Hide' : 'Watch'}
                </button>
              </div>
              {playing === v.videoId && (
                <div className="bg-black">
                  <video src={v.videoUrl} poster={v.thumbnailUrl ?? undefined} controls autoPlay className="mx-auto max-h-[360px] w-full object-contain" />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const NOTE_ICON: Record<FollowUpNote['kind'], { icon: typeof PhoneCall; color: string }> = {
  CONTACT:  { icon: PhoneCall,    color: '#6D28D9' },
  NOTE:     { icon: StickyNote,   color: '#475569' },
  CLOSED:   { icon: CheckCircle2, color: '#009846' },
  REOPENED: { icon: RotateCcw,    color: '#B45309' },
};

function FollowUpDrawer({ videoId, onClose, onChanged }: { videoId: string; onClose: () => void; onChanged: () => void }) {
  const key = `${API}/${videoId}`;
  const { data, error, isLoading, mutate } = useSWR<DetailResponse>(key, fetcher);
  const row = data?.row ?? null;
  const notes = data?.notes ?? [];

  const [result, setResult] = useState<string>('');
  const [remark, setRemark] = useState('');
  const [nextDate, setNextDate] = useState('');
  const [outcome, setOutcome] = useState<string>('');
  const [closeRemark, setCloseRemark] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [showVideo, setShowVideo] = useState(false);

  useEffect(() => {
    setResult(''); setRemark(''); setNextDate(''); setOutcome(''); setCloseRemark(''); setMsg(null); setShowVideo(false);
  }, [videoId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function act(body: object, success: string) {
    setBusy(true); setMsg(null);
    try {
      const res = await authFetch(key, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.message || 'Could not save');
      await mutate(d, { revalidate: false });
      onChanged();
      setMsg({ ok: true, text: success });
      return true;
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
      mutate();
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function logCall() {
    const ok = await act({ action: 'log', contactResult: result || null, remark, nextFollowUpAt: nextDate || null }, 'Saved.');
    if (ok) { setResult(''); setRemark(''); setNextDate(''); }
  }
  async function close(out = outcome) {
    const ok = await act({ action: 'close', outcome: out, remark: closeRemark }, 'Follow-up closed.');
    if (ok) { setOutcome(''); setCloseRemark(''); }
  }

  const closed = row?.followUp.stage === 'CLOSED';
  const reuploadOk = row?.reupload && row.reupload.status !== 'REJECTED';

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/30" onClick={onClose} />
      <aside className="relative flex h-full w-full max-w-[620px] flex-col bg-[#F7F9FC] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-gray-200 bg-white px-5 py-4">
          {row ? (
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-lg font-bold text-gray-800">{row.student.name}</h2>
                <StageBadge stage={row.followUp.stage} />
              </div>
              <p className="mt-0.5 text-xs text-gray-500">
                <span className="font-mono text-[#004f9f]">{row.student.olympiadCode ?? '-'}</span>
                {row.student.className ? ` · ${row.student.className}` : ''}
                {row.student.userId ? ` · @${row.student.userId}` : ''}
              </p>
              <div className="mt-1.5"><SourceBadge source={row.source} /></div>
            </div>
          ) : <div className="h-12" />}
          <button onClick={onClose} className="p-1 text-gray-400 hover:text-gray-700" aria-label="Close"><X size={20} /></button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {error ? (
            <div className="border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              {(error as any).status === 404 ? 'This video is no longer rejected (it may have been moved back to Pending or approved).' : 'Could not load this follow-up.'}
            </div>
          ) : isLoading || !row ? (
            <div className="py-20 text-center"><Loader2 className="mx-auto h-6 w-6 animate-spin text-[#004f9f]" /></div>
          ) : (
            <>
              {/* Alerts */}
              {reuploadOk && !closed && (
                <div className="flex items-start justify-between gap-3 border border-green-200 bg-green-50 p-3">
                  <div className="text-sm">
                    <p className="flex items-center gap-1.5 font-bold text-[#009846]"><UploadCloud size={15} /> New video uploaded</p>
                    <p className="text-xs text-green-800">
                      Same category, uploaded {fmtDateTime(row.reupload!.uploadedAt)} · now {row.reupload!.status.toLowerCase()}.
                    </p>
                  </div>
                  <button disabled={busy} onClick={() => close('REUPLOADED')}
                    className="shrink-0 bg-[#009846] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#007a38] disabled:opacity-50">
                    Close as re-uploaded
                  </button>
                </div>
              )}
              {row.reupload?.status === 'REJECTED' && (
                <div className="flex items-start gap-2 border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                  <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                  A newer video in this category was also rejected ({fmtDate(row.reupload.uploadedAt)}). Follow that one up too.
                </div>
              )}
              {row.entriesClosed && (
                <div className="flex items-start gap-2 border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                  <Lock size={14} className="mt-0.5 shrink-0" />
                  Olympiad entries for this school closed on {fmtDay(row.entriesLastDay)}. A new video can no longer be uploaded.
                </div>
              )}

              {/* Rejection */}
              <section className="border border-gray-200 bg-white">
                <div className="flex items-center justify-between border-b border-gray-100 px-4 py-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">Rejected video</h3>
                  <button onClick={() => setShowVideo(v => !v)} className="text-xs font-semibold text-[#004f9f] hover:underline">
                    {showVideo ? 'Hide video' : 'Watch video'}
                  </button>
                </div>
                {showVideo && (
                  <div className="bg-black">
                    <video src={row.videoUrl} poster={row.thumbnailUrl ?? undefined} controls className="mx-auto max-h-[360px] w-full object-contain" />
                  </div>
                )}
                <div className="space-y-2 p-4 text-sm">
                  <div className="border-l-[3px] border-red-500 bg-red-50/60 px-3 py-2">
                    <p className="text-[10.5px] font-bold uppercase tracking-wider text-red-500">Reason</p>
                    <p className="font-medium text-red-800">{row.rejectionReason || 'No reason given'}</p>
                  </div>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                    <div><dt className="text-gray-400">Category</dt><dd className="font-medium text-gray-700">{row.category ?? '-'}{row.subCategory ? ` · ${row.subCategory}` : ''}</dd></div>
                    <div><dt className="text-gray-400">Caption</dt><dd className="truncate font-medium text-gray-700">{row.caption || '-'}</dd></div>
                    <div><dt className="text-gray-400">Uploaded</dt><dd className="font-medium text-gray-700">{fmtDateTime(row.uploadedAt)}</dd></div>
                    <div><dt className="text-gray-400">Rejected</dt><dd className="font-medium text-gray-700">{fmtDateTime(row.rejectedAt)}{row.rejectedBy ? ` · ${row.rejectedBy}` : ''}</dd></div>
                    <div className="col-span-2"><dt className="text-gray-400">Video ID</dt>
                      <dd className="flex items-center font-mono text-[11px] text-gray-600">{row.videoId}<CopyButton text={row.videoId} /></dd></div>
                  </dl>
                </div>
              </section>

              {/* Same student's other Olympiad videos */}
              <OtherVideos key={videoId} videos={data?.otherVideos ?? []} />

              {/* School */}
              {row.school && (
                <section className="border border-gray-200 bg-white p-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">School</h3>
                  <p className="mt-1 text-sm font-semibold text-gray-800">{row.school.name}</p>
                  <p className="text-xs"><span className="font-mono text-[#004f9f]">CRM {row.school.crmId}</span> · <span className="font-mono text-gray-600">{row.school.schoolId}</span></p>
                  <p className="text-xs text-gray-400">{[row.school.city, row.school.district, row.school.state].filter(Boolean).join(', ')}</p>
                </section>
              )}

              {/* Contacts */}
              <section className="space-y-2">
                <ContactCard person={row.contact} row={row} primary />
                {row.altContact && <ContactCard person={row.altContact} row={row} />}
              </section>

              {/* Log a call */}
              {!closed ? (
                <section className="border border-gray-200 bg-white p-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">Log a call / remark</h3>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {CONTACT_RESULTS.map(c => (
                      <button key={c.key} type="button" onClick={() => setResult(result === c.key ? '' : c.key)}
                        className={`border px-2.5 py-1 text-xs font-semibold transition-colors ${
                          result === c.key
                            ? (c.good ? 'border-[#009846] bg-[#009846] text-white' : 'border-[#06013E] bg-[#06013E] text-white')
                            : 'border-gray-300 bg-white text-gray-600 hover:border-gray-400'}`}>
                        {c.label}
                      </button>
                    ))}
                  </div>
                  <textarea value={remark} onChange={e => setRemark(e.target.value)} rows={3} maxLength={REMARK_MAX}
                    placeholder="What was discussed? e.g. Parent will re-record in better light and upload by Friday."
                    className="mt-2 w-full border border-gray-300 px-3 py-2 text-sm focus:border-[#004f9f] focus:outline-none" />
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs text-gray-500">
                      <CalendarClock size={13} /> Call back on
                      <input type="date" value={nextDate} min={todayIst()} onChange={e => setNextDate(e.target.value)}
                        className="border border-gray-300 px-2 py-1 text-xs focus:border-[#004f9f] focus:outline-none" />
                    </label>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-gray-400">{remark.length}/{REMARK_MAX}</span>
                      <button onClick={logCall} disabled={busy || (!result && !remark.trim())}
                        className="inline-flex items-center gap-1.5 bg-[#004f9f] px-4 py-1.5 text-sm font-semibold text-white hover:bg-[#003d7a] disabled:opacity-40">
                        {busy ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Save
                      </button>
                    </div>
                  </div>

                  <div className="mt-4 border-t border-dashed border-gray-200 pt-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">Close follow-up</h3>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {CLOSE_OUTCOMES.map(o => (
                        <button key={o.key} type="button" onClick={() => setOutcome(outcome === o.key ? '' : o.key)}
                          className={`border px-2.5 py-1 text-xs font-semibold ${outcome === o.key ? 'border-[#06013E] bg-[#06013E] text-white' : 'border-gray-300 bg-white text-gray-600 hover:border-gray-400'}`}>
                          {o.label}
                        </button>
                      ))}
                    </div>
                    {outcome && (
                      <div className="mt-2 flex gap-2">
                        <input value={closeRemark} onChange={e => setCloseRemark(e.target.value)} maxLength={REMARK_MAX}
                          placeholder="Closing note (optional)"
                          className="flex-1 border border-gray-300 px-3 py-1.5 text-sm focus:border-[#004f9f] focus:outline-none" />
                        <button onClick={() => close()} disabled={busy}
                          className="inline-flex items-center gap-1.5 bg-[#06013E] px-4 py-1.5 text-sm font-semibold text-white hover:bg-[#09025c] disabled:opacity-40">
                          <Ban size={13} /> Close
                        </button>
                      </div>
                    )}
                  </div>
                </section>
              ) : (
                <section className="flex items-center justify-between gap-3 border border-gray-200 bg-white p-4">
                  <div className="text-sm">
                    <p className="font-semibold text-gray-800">Closed · {closeOutcomeLabel(row.followUp.closeOutcome)}</p>
                    <p className="text-xs text-gray-400">{fmtDateTime(row.followUp.closedAt)}{row.followUp.closedByName ? ` · ${row.followUp.closedByName}` : ''}</p>
                  </div>
                  <button disabled={busy} onClick={() => act({ action: 'reopen' }, 'Reopened.')}
                    className="inline-flex items-center gap-1.5 border border-gray-300 bg-white px-3 py-1.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40">
                    <RotateCcw size={13} /> Reopen
                  </button>
                </section>
              )}

              {msg && <p className={`text-sm ${msg.ok ? 'text-[#009846]' : 'text-red-600'}`}>{msg.text}</p>}

              {/* Timeline */}
              <section className="border border-gray-200 bg-white p-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                  History <span className="font-normal normal-case text-gray-400">· {row.followUp.attempts} call{row.followUp.attempts === 1 ? '' : 's'} logged</span>
                </h3>
                {notes.length === 0 ? (
                  <p className="mt-3 flex items-center gap-1.5 text-xs text-gray-400"><Clock size={12} /> No calls or remarks yet.</p>
                ) : (
                  <ol className="relative mt-3 space-y-4 border-l border-gray-200 pl-5">
                    {notes.map(n => {
                      const { icon: Icon, color } = NOTE_ICON[n.kind] ?? NOTE_ICON.NOTE;
                      const title = n.kind === 'CONTACT' ? contactResultLabel(n.contactResult)
                        : n.kind === 'CLOSED' ? `Closed · ${closeOutcomeLabel(n.contactResult)}`
                        : n.kind === 'REOPENED' ? 'Reopened' : 'Remark';
                      return (
                        <li key={n.id} className="relative">
                          <span className="absolute -left-[31px] flex h-5 w-5 items-center justify-center rounded-full border-2 border-white" style={{ background: color }}>
                            <Icon size={10} className="text-white" />
                          </span>
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <p className="text-sm font-semibold" style={{ color }}>{title}</p>
                            <p className="text-[11px] text-gray-400">{fmtDateTime(n.createdAt)}</p>
                          </div>
                          {n.remark && <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-gray-700">{n.remark}</p>}
                          <p className="text-[11px] text-gray-400">{n.authorName || n.authorRole}</p>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </section>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
