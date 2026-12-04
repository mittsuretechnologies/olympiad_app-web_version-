'use client';

import { useMemo, useRef, useState } from 'react';
import useSWR, { mutate } from 'swr';
import { loadXlsx, type XlsxModule } from '@/lib/lazy-libs';

// Loaded on first use (template download / file upload).
let XLSX: XlsxModule;
import { fetcher, authFetch } from '@/lib/swr';
import {
  Loader2, Upload, Download, FileSpreadsheet, Check, X, AlertTriangle, Lock, Unlock, Trash2,
} from 'lucide-react';

// Answer-sheet received dates from the dispatch department's sheet. Olympiad
// video uploads for a school stop 10 days after its date — see
// lib/olympiadEntryClose.ts. Other uploads are not affected.

interface SavedSchool {
  id: string; schoolId: string; name: string; olympiadId: string;
  district: string | null; state: string | null;
  sheetReceivedDate: string; lastDay: string; closed: boolean;
}

type RowStatus =
  | 'OK' | 'UNCHANGED' | 'NOT_FOUND' | 'INVALID_CRM' | 'INVALID_DATE'
  | 'FUTURE_DATE' | 'DUPLICATE' | 'AMBIGUOUS';

interface CheckedRow {
  row: number; crmId: string; name: string; date: string; status: RowStatus;
  nameMismatch?: boolean;
  school?: { id: string; schoolId: string; name: string; olympiadId: string };
  previousDate?: string | null; lastDay?: string | null; closed?: boolean;
}

interface FileRow { crmId: string; name: string; date: string; rawDate: string }

const KEY = '/api/dashboard/sheet-received-dates';

const STATUS_LABEL: Record<RowStatus, string> = {
  OK: 'Will be saved',
  UNCHANGED: 'Same date already saved',
  NOT_FOUND: 'No school with this CRM ID',
  INVALID_CRM: 'Invalid CRM ID',
  INVALID_DATE: 'Date not understood',
  FUTURE_DATE: 'Date is in the future',
  DUPLICATE: 'School repeated in file',
  AMBIGUOUS: 'More than one school has this CRM ID',
};

const fmt = (ymd: string | null | undefined) =>
  ymd
    ? new Date(`${ymd}T00:00:00.000Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
    : '-';

// DD-MM-YYYY, DD/MM/YYYY, DD.MM.YYYY, YYYY-MM-DD, or an Excel date serial →
// YYYY-MM-DD; '' if not understood. Day comes first (Indian format).
function parseDate(raw: string): string {
  const s = raw.trim();
  if (!s) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  const valid = (y: number, m: number, d: number) => {
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  };
  if (/^\d+(\.\d+)?$/.test(s)) {
    const serial = Number(s);
    if (serial < 20000 || serial > 80000) return '';
    const dc = XLSX.SSF.parse_date_code(serial);
    return dc && valid(dc.y, dc.m, dc.d) ? `${dc.y}-${pad(dc.m)}-${pad(dc.d)}` : '';
  }
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (iso) return valid(+iso[1], +iso[2], +iso[3]) ? `${iso[1]}-${pad(+iso[2])}-${pad(+iso[3])}` : '';
  const dmy = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(s);
  if (dmy) {
    const y = dmy[3].length === 2 ? 2000 + +dmy[3] : +dmy[3];
    return valid(y, +dmy[2], +dmy[1]) ? `${y}-${pad(+dmy[2])}-${pad(+dmy[1])}` : '';
  }
  return '';
}

// Finds the three columns by header text, whatever order or wording the
// department uses: "CRM ID" / "CRM No", "School Name" / "Name", "Date" /
// "Received Date".
function pickColumns(headers: string[]) {
  const norm = (h: string) => h.toLowerCase().replace(/[^a-z]/g, '');
  const find = (test: (h: string) => boolean) => headers.find(h => test(norm(h)));
  const crm = find(h => h.includes('crm'));
  const date = find(h => h.includes('date'));
  const name = find(h => h !== norm(crm ?? '') && (h.includes('school') || h.includes('name')));
  return { crm, date, name };
}

async function downloadTemplate() {
  XLSX = await loadXlsx();
  const ws = XLSX.utils.aoa_to_sheet([
    ['School Name', 'CRM ID', 'Sheet Received Date'],
    ['Sunrise Public School', 'S-112535', '20-11-2026'],
  ]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet Received Dates');
  XLSX.writeFile(wb, 'sheet-received-dates-template.xlsx');
}

export default function SheetReceivedDatesPage() {
  const { data, isLoading } = useSWR<SavedSchool[]>(KEY, fetcher);
  const saved: SavedSchool[] = Array.isArray(data) ? data : [];

  const fileInput = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [fileRows, setFileRows] = useState<FileRow[]>([]);
  const [checked, setChecked] = useState<CheckedRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [search, setSearch] = useState('');
  const [removing, setRemoving] = useState<SavedSchool | null>(null);

  const counts = useMemo(() => {
    const c = { ok: 0, unchanged: 0, problems: 0, mismatch: 0 };
    for (const r of checked ?? []) {
      if (r.status === 'OK') c.ok++;
      else if (r.status === 'UNCHANGED') c.unchanged++;
      else c.problems++;
      if (r.nameMismatch && (r.status === 'OK' || r.status === 'UNCHANGED')) c.mismatch++;
    }
    return c;
  }, [checked]);

  const closedCount = saved.filter(s => s.closed).length;
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return saved;
    return saved.filter(s => [s.name, s.schoolId, s.olympiadId, s.district, s.state].some(v => v?.toLowerCase().includes(q)));
  }, [saved, search]);

  const reset = () => {
    setFileName(''); setFileRows([]); setChecked(null);
    if (fileInput.current) fileInput.current.value = '';
  };

  async function send(rows: FileRow[], apply: boolean) {
    const res = await authFetch(KEY, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apply, rows: rows.map(r => ({ crmId: r.crmId, name: r.name, date: r.date })) }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.message || 'Request failed');
    return d as { saved: number; rows: CheckedRow[] };
  }

  async function onFile(file: File) {
    setMessage(null); setChecked(null); setFileName(file.name);
    setBusy(true);
    try {
      XLSX = await loadXlsx();
      const wb = XLSX.read(await file.arrayBuffer());
      const ws = wb.Sheets[wb.SheetNames[0]];
      const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '', raw: true });
      if (json.length === 0) throw new Error('The sheet is empty.');
      const cols = pickColumns(Object.keys(json[0]));
      if (!cols.crm || !cols.date) {
        throw new Error('Could not find the "CRM ID" and "Date" columns. Use the template headers.');
      }
      const rows: FileRow[] = json
        .map(r => {
          const rawDate = String(r[cols.date!] ?? '').trim();
          return {
            crmId: String(r[cols.crm!] ?? '').trim(),
            name: cols.name ? String(r[cols.name] ?? '').trim() : '',
            rawDate,
            date: parseDate(rawDate),
          };
        })
        .filter(r => r.crmId || r.name || r.rawDate);
      setFileRows(rows);
      const result = await send(rows, false);
      setChecked(result.rows);
    } catch (e: any) {
      setMessage({ tone: 'error', text: e.message || 'Could not read the file.' });
      setFileRows([]);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true); setMessage(null);
    try {
      const result = await send(fileRows, true);
      setMessage({ tone: 'ok', text: `${result.saved} school date${result.saved === 1 ? '' : 's'} saved.` });
      reset();
      mutate(KEY);
    } catch (e: any) {
      setMessage({ tone: 'error', text: e.message });
    } finally {
      setBusy(false);
    }
  }

  async function removeDate(s: SavedSchool) {
    setRemoving(null); setBusy(true); setMessage(null);
    try {
      const res = await authFetch(KEY, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ schoolId: s.id, date: null }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.message || 'Failed');
      setMessage({ tone: 'ok', text: `Date removed for ${s.name}. Its Olympiad entries are open again.` });
      mutate(KEY);
    } catch (e: any) {
      setMessage({ tone: 'error', text: e.message });
    } finally {
      setBusy(false);
    }
  }

  const th = 'px-4 py-2.5 text-left text-[11px] font-bold uppercase tracking-wider';

  return (
    <div className="space-y-2">
      {removing && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white max-w-md w-full p-5 space-y-3 shadow-xl">
            <div className="flex items-center gap-2">
              <AlertTriangle size={18} className="text-amber-600" />
              <h3 className="font-bold text-gray-800">Remove sheet received date?</h3>
            </div>
            <p className="text-sm text-gray-500">
              <span className="font-semibold text-gray-700">{removing.name}</span> ({removing.olympiadId}):{' '}
              {fmt(removing.sheetReceivedDate)}. Olympiad entries for this school will open again until a new date is uploaded.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button onClick={() => setRemoving(null)} className="px-3 py-2 text-sm font-semibold text-gray-500 hover:bg-gray-100">Cancel</button>
              <button onClick={() => removeDate(removing)} className="px-4 py-2 text-sm font-semibold text-white bg-[#06013E] hover:bg-[#09025c]">Remove</button>
            </div>
          </div>
        </div>
      )}

      <div>
        <h1 className="text-2xl font-medium text-[#004f9f]">Sheet Received Dates</h1>
        <p className="text-sm text-gray-400">
          Upload the dispatch department&apos;s sheet (School Name, CRM ID, Date). Each school&apos;s Olympiad video
          entries close 10 days after its date (the 10th day still counts). Other uploads are not affected. A new date for the same
          school replaces the old one.
        </p>
      </div>

      {/* Upload */}
      <div className="bg-white border border-gray-200 p-5 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <input ref={fileInput} type="file" accept=".xlsx,.xls,.csv" className="hidden"
            onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); }} />
          <button onClick={() => fileInput.current?.click()} disabled={busy}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#004f9f] hover:bg-[#003d7a] disabled:opacity-50">
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} Choose Excel / CSV
          </button>
          <button onClick={downloadTemplate}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-semibold text-gray-600 border border-gray-300 hover:bg-gray-50">
            <Download size={14} /> Template
          </button>
          {fileName && (
            <span className="inline-flex items-center gap-1.5 text-sm text-gray-500">
              <FileSpreadsheet size={14} /> {fileName}
              <button onClick={reset} className="text-gray-400 hover:text-gray-600" aria-label="Clear file"><X size={14} /></button>
            </span>
          )}
        </div>

        {message && (
          <p className={`text-sm ${message.tone === 'ok' ? 'text-[#009846]' : 'text-red-600'}`}>{message.text}</p>
        )}

        {checked && (
          <>
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <span><b className="text-[#009846]">{counts.ok}</b> <span className="text-gray-400">to save</span></span>
              <span><b className="text-gray-600">{counts.unchanged}</b> <span className="text-gray-400">unchanged</span></span>
              <span><b className="text-red-600">{counts.problems}</b> <span className="text-gray-400">with problems (skipped)</span></span>
              {counts.mismatch > 0 && (
                <span><b className="text-amber-700">{counts.mismatch}</b> <span className="text-gray-400">name differs, check before saving</span></span>
              )}
              <button onClick={save} disabled={busy || counts.ok === 0}
                className="ml-auto inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#009846] hover:bg-[#007a38] disabled:opacity-40 disabled:cursor-not-allowed">
                <Check size={14} /> Save {counts.ok} date{counts.ok === 1 ? '' : 's'}
              </button>
            </div>

            <div className="overflow-x-auto border border-gray-200 max-h-[420px] overflow-y-auto">
              <table className="w-full text-sm border-collapse min-w-[900px]">
                <thead className="sticky top-0">
                  <tr className="border-b border-gray-200 bg-gray-50 text-gray-500">
                    <th className={th}>#</th>
                    <th className={th}>In File</th>
                    <th className={th}>Matched School</th>
                    <th className={th}>Received</th>
                    <th className={th}>Olympiad Last Day</th>
                    <th className={th}>Result</th>
                  </tr>
                </thead>
                <tbody>
                  {checked.map((r, idx) => {
                    const raw = fileRows[r.row - 1]?.rawDate;
                    const good = r.status === 'OK' || r.status === 'UNCHANGED';
                    return (
                      <tr key={r.row} className={`border-b border-gray-100 align-top ${idx % 2 === 0 ? 'bg-white' : 'bg-gray-50/40'}`}>
                        <td className="px-4 py-2 text-xs text-gray-400">{r.row}</td>
                        <td className="px-4 py-2 text-xs">
                          <p className="text-gray-700">{r.name || <span className="text-gray-300">(no name)</span>}</p>
                          <p className="font-mono text-gray-400">{r.crmId || '-'}</p>
                        </td>
                        <td className="px-4 py-2 text-xs">
                          {r.school ? (
                            <>
                              <p className={`font-semibold ${r.nameMismatch ? 'text-amber-700' : 'text-gray-800'}`}>
                                {r.nameMismatch && <AlertTriangle size={11} className="inline mr-1 -mt-0.5" />}
                                {r.school.name}
                              </p>
                              <p className="font-mono text-[#004f9f]">{r.school.schoolId} · {r.school.olympiadId}</p>
                            </>
                          ) : <span className="text-gray-300">-</span>}
                        </td>
                        <td className="px-4 py-2 text-xs whitespace-nowrap">
                          {r.date ? <span className="font-semibold text-gray-800">{fmt(r.date)}</span> : <span className="text-red-500">{raw || '(empty)'}</span>}
                          {r.previousDate && r.previousDate !== r.date && (
                            <p className="text-gray-400">was {fmt(r.previousDate)}</p>
                          )}
                        </td>
                        <td className="px-4 py-2 text-xs whitespace-nowrap">
                          {r.lastDay ? (
                            <span className={r.closed ? 'text-red-600 font-semibold' : 'text-gray-700'}>
                              {fmt(r.lastDay)}{r.closed ? ' (closes now)' : ''}
                            </span>
                          ) : <span className="text-gray-300">-</span>}
                        </td>
                        <td className="px-4 py-2 text-xs">
                          <span className={`inline-flex items-center gap-1 font-bold px-2 py-0.5 border ${
                            r.status === 'OK' ? 'text-[#009846] bg-green-50 border-green-200'
                              : good ? 'text-gray-500 bg-gray-50 border-gray-200'
                              : 'text-red-600 bg-red-50 border-red-200'}`}>
                            {good ? <Check size={10} /> : <X size={10} />}{STATUS_LABEL[r.status]}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Stats */}
      <div className="flex items-stretch border border-gray-200 bg-white divide-x divide-gray-200">
        <div className="flex items-center gap-3 px-6 py-3">
          <FileSpreadsheet size={17} className="text-[#004f9f]" />
          <span className="text-2xl font-bold text-[#004f9f]">{saved.length}</span>
          <span className="text-sm text-gray-400">Schools with a date</span>
        </div>
        <div className="flex items-center gap-3 px-6 py-3">
          <Lock size={17} className="text-red-600" />
          <span className="text-2xl font-bold text-red-600">{closedCount}</span>
          <span className="text-sm text-gray-400">Olympiad closed</span>
        </div>
        <div className="flex items-center gap-3 px-6 py-3">
          <Unlock size={17} className="text-[#009846]" />
          <span className="text-2xl font-bold text-[#009846]">{saved.length - closedCount}</span>
          <span className="text-sm text-gray-400">Still open</span>
        </div>
      </div>

      {/* Saved list */}
      <div className="bg-white border border-gray-200">
        <div className="px-5 py-3 border-b border-gray-100 flex items-center justify-between gap-3">
          <p className="text-sm font-semibold text-gray-600">
            <span className="text-[#004f9f]">{filtered.length}</span> schools
          </p>
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search school, CRM, district…"
            className="border border-gray-300 px-3 py-1.5 text-sm w-64 focus:outline-none focus:border-[#004f9f]" />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse min-w-[860px]">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50 text-gray-500">
                <th className={th}>School</th>
                <th className={th}>Sheet Received</th>
                <th className={th}>Olympiad Last Day</th>
                <th className={th}>Olympiad Entries</th>
                <th className={th}></th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr><td colSpan={5} className="py-16 text-center">
                  <Loader2 className="w-5 h-5 animate-spin mx-auto text-[#004f9f]" />
                </td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={5} className="py-16 text-center text-gray-400 text-sm">No dates uploaded yet.</td></tr>
              ) : filtered.map((s, idx) => (
                <tr key={s.id} className={`border-b border-gray-100 ${idx % 2 === 0 ? 'bg-white' : 'bg-gray-50/40'}`}>
                  <td className="px-4 py-2.5">
                    <p className="font-semibold text-gray-800">{s.name}</p>
                    <p className="font-mono text-xs text-[#004f9f]">{s.schoolId} · {s.olympiadId}</p>
                    {(s.district || s.state) && <p className="text-xs text-gray-400">{[s.district, s.state].filter(Boolean).join(', ')}</p>}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-gray-700 whitespace-nowrap">{fmt(s.sheetReceivedDate)}</td>
                  <td className="px-4 py-2.5 text-xs font-semibold text-gray-800 whitespace-nowrap">{fmt(s.lastDay)}</td>
                  <td className="px-4 py-2.5">
                    {s.closed
                      ? <span className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600 bg-red-50 border border-red-200 px-2 py-0.5"><Lock size={10} />Closed</span>
                      : <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#009846] bg-green-50 border border-green-200 px-2 py-0.5"><Unlock size={10} />Open</span>}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <button onClick={() => setRemoving(s)} disabled={busy} title="Remove date"
                      className="text-gray-400 hover:text-red-600 disabled:opacity-40">
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
