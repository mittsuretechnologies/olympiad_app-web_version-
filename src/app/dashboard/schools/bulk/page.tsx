'use client';

import { useState, useRef } from 'react';
import { Upload, FileSpreadsheet, Download, CheckCircle, AlertCircle, X, Copy } from 'lucide-react';
import { loadXlsx, type XlsxModule } from '@/lib/lazy-libs';

// Loaded on first use (template download / file parse / results download).
let XLSX: XlsxModule;

// â”€â”€â”€ Types â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function authHeaders(): Record<string, string> {
  const token = typeof window !== 'undefined' ? sessionStorage.getItem('token') || '' : '';
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
}

interface ParsedRow {
  name: string;
  olympiadId: string;
  state: string;
  district: string;
  city?: string;
  address?: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  pincode?: string;
  examDate?: string;
  classes: string; // raw string like "Class 1:30,Class 2:25"
  _rowIndex: number;
  _errors: string[];
}

interface CreatedSchool {
  schoolId: string;
  name: string;
  username: string;
  password: string;
  olympiadIdsGenerated?: number;
  firstCode?: string;
  lastCode?: string;
}

interface UploadResult {
  created: CreatedSchool[];
  errors: { name: string; reason: string }[];
  message: string;
}

// â”€â”€â”€ Constants â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

const VALID_CLASSES = ['Nursery', 'LKG', 'UKG', 'Class 1', 'Class 2', 'Class 3', 'Class 4', 'Class 5', 'Class 6', 'Class 7', 'Class 8'];

// Spellings schools actually type for the pre-primary classes, mapped to the
// canonical name stored in VALID_CLASSES. Keys are compared upper-cased.
const PRE_PRIMARY_ALIASES: Record<string, string> = {
  NUR: 'Nursery',
  NURSERY: 'Nursery',
  LKG: 'LKG',
  UKG: 'UKG',
};

const REQUIRED_COLS = ['School Name', 'CRM ID', 'State', 'District'];
const OPTIONAL_COLS = ['City', 'Address', 'Contact Person', 'Phone', 'Email', 'Pincode', 'Exam Date', 'Classes'];

// Accepts DD-MM-YYYY, DD/MM/YYYY, YYYY-MM-DD, or an Excel date serial; returns
// an ISO date string (YYYY-MM-DD) or null if unparseable.
//
// A cell formatted as a Date in Excel is stored as a serial number (days since
// 1899-12-30), and sheet_to_json hands back that number — e.g. 46342 for
// 16-11-2026 — even though Excel shows it as a date. Most real sheets arrive
// like that, so the serial has to be understood, not rejected.
function parseExamDate(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;

  const pad = (n: number) => String(n).padStart(2, '0');
  const valid = (y: number, m: number, d: number) => {
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  };

  // Excel serial: the 20000–80000 window is 1954–2119, well clear of any
  // other number a school might type into this column.
  if (/^\d+(\.\d+)?$/.test(s)) {
    const serial = Number(s);
    if (serial < 20000 || serial > 80000) return null;
    const dc = XLSX.SSF.parse_date_code(serial);
    if (!dc || !valid(dc.y, dc.m, dc.d)) return null;
    return `${dc.y}-${pad(dc.m)}-${pad(dc.d)}`;
  }

  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (iso) return valid(+iso[1], +iso[2], +iso[3]) ? s : null;

  const dmy = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
  if (dmy) {
    const [, d, m, y] = dmy;
    return valid(+y, +m, +d) ? `${y}-${pad(+m)}-${pad(+d)}` : null;
  }
  return null;
}

// Deliberately permissive: one @, no whitespace, a dot-suffixed domain. The credential
// mail is the real test of an address — this only catches typos worth blocking upfront.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@.]+$/;

// Indian mobile: 10 digits starting 6-9, optionally +91 / 0091 / 0 prefixed.
// Separators are stripped before this runs.
const PHONE_RE = /^(?:\+?91|0)?([6-9]\d{9})$/;

const PINCODE_RE = /^[1-9]\d{5}$/;

// Strip spaces, hyphens, dots and brackets that schools type into phone cells.
function normalizePhone(raw: string): string {
  return raw.replace(/[\s\-().]/g, '');
}

// Returns the canonical 10-digit number, or null when the input isn't a valid
// Indian mobile. Excel often turns a phone cell into a number (9876543210) or
// mangles it to scientific notation (9.87654e+9) — both arrive here as strings.
function canonicalPhone(raw: string): string | null {
  const cleaned = normalizePhone(raw);
  const m = PHONE_RE.exec(cleaned);
  return m ? m[1] : null;
}

// â”€â”€â”€ Template download â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

async function downloadTemplate() {
  XLSX = await loadXlsx();
  const headers = [...REQUIRED_COLS, ...OPTIONAL_COLS];
  const sample = [
    'Sunrise Public School',
    'OLY2026001',
    'Maharashtra',
    'Pune',
    'Pune City',
    '123 MG Road, Shivajinagar',
    'Ramesh Kumar',
    '9876543210',
    'sunrise@school.com',
    '411001',
    '15-03-2026',
    'Nur:20,LKG:25,UKG:25',
  ];
  const ws = XLSX.utils.aoa_to_sheet([headers, sample]);
  ws['!cols'] = headers.map(() => ({ wch: 22 }));

  // Style header row bold + green background (limited xlsx support)
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Schools');
  XLSX.writeFile(wb, 'bulk_school_template.xlsx');
}

// â”€â”€â”€ Parse Excel â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

async function parseExcel(file: File): Promise<ParsedRow[]> {
  XLSX = await loadXlsx();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target!.result as ArrayBuffer);
        const wb = XLSX.read(data, { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });

        if (rows.length < 2) {
          reject(new Error('File is empty or has no data rows'));
          return;
        }

        const headerRow = rows[0].map((h: any) => String(h).trim());
        const col = (name: string) => headerRow.indexOf(name);

        const missing = REQUIRED_COLS.filter((c) => col(c) === -1);
        if (missing.length) {
          reject(new Error(`Missing required columns: ${missing.join(', ')}`));
          return;
        }

        const parsed: ParsedRow[] = [];
        for (let i = 1; i < rows.length; i++) {
          const r = rows[i];
          const get = (name: string) => String(r[col(name)] ?? '').trim();

          const name = get('School Name');
          const olympiadId = get('CRM ID');
          const state = get('State');
          const district = get('District');

          if (!name && !olympiadId && !state && !district) continue; // blank row

          const errs: string[] = [];
          if (!name) errs.push('School Name missing');
          if (!olympiadId) errs.push('CRM ID missing');
          if (!state) errs.push('State missing');
          if (!district) errs.push('District missing');

          // Optional fields: only validate when the school actually filled them in.
          const rawEmail = get('Email');
          const rawPhone = get('Phone');
          const rawPincode = get('Pincode');
          const rawClasses = col('Classes') !== -1 ? get('Classes') : '';
          const rawExamDate = col('Exam Date') !== -1 ? get('Exam Date') : '';

          if (rawEmail && !EMAIL_RE.test(rawEmail)) errs.push(`Invalid email: ${rawEmail}`);

          const phone = rawPhone ? canonicalPhone(rawPhone) : null;
          if (rawPhone && !phone) errs.push(`Invalid phone: ${rawPhone}`);

          if (rawPincode && !PINCODE_RE.test(rawPincode)) errs.push(`Invalid pincode: ${rawPincode}`);

          if (rawClasses && !parseClasses(rawClasses)) errs.push(`Invalid classes: ${rawClasses}`);

          const examDate = rawExamDate ? parseExamDate(rawExamDate) : null;
          if (rawExamDate && !examDate) errs.push(`Invalid exam date: ${rawExamDate}`);

          parsed.push({
            name,
            olympiadId,
            state,
            district,
            city: get('City') || undefined,
            address: get('Address') || undefined,
            contactPerson: get('Contact Person') || undefined,
            phone: phone || undefined,
            email: rawEmail || undefined,
            pincode: rawPincode || undefined,
            examDate: examDate || undefined,
            classes: rawClasses,
            _rowIndex: i + 1,
            _errors: errs,
          });
        }

        resolve(parsed);
      } catch (err: any) {
        reject(new Error(err.message || 'Failed to parse file'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsArrayBuffer(file);
  });
}

// Normalize "Class LKG" â†’ "LKG", "Class UKG" â†’ "UKG", "Class Nursery" â†’ "Nursery"
function normalizeClassName(raw: string): string {
  const s = raw.trim();
  // Strip "Class " prefix for non-numeric classes (Nursery, LKG, UKG)
  const stripped = s.replace(/^Class\s+/i, '');
  const canonical = PRE_PRIMARY_ALIASES[stripped.toUpperCase()];
  if (canonical) return canonical;
  return s; // keep as-is for "Class 1", "Class 2" etc.
}

// Parse "Class 1:30,Class 2:25,Nur:15" â†’ [{ className, count }]
function parseClasses(raw: string): { className: string; count: number }[] | null {
  if (!raw.trim()) return null;
  const parts = raw.split(',').map((s) => s.trim()).filter(Boolean);
  const result: { className: string; count: number }[] = [];
  for (const part of parts) {
    const sep = part.lastIndexOf(':');
    if (sep === -1) return null;
    const className = normalizeClassName(part.slice(0, sep));
    const count = parseInt(part.slice(sep + 1).trim(), 10);
    if (!VALID_CLASSES.includes(className) || isNaN(count) || count < 1) return null;
    result.push({ className, count });
  }
  return result.length ? result : null;
}

// â”€â”€â”€ Download results as Excel â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

async function downloadResults(created: CreatedSchool[]) {
  XLSX = await loadXlsx();
  const headers = ['School Name', 'School ID (Username)', 'Password', 'Olympiad IDs Generated', 'First Code', 'Last Code'];
  const rows = created.map((s) => [
    s.name,
    s.username,
    s.password,
    s.olympiadIdsGenerated ?? '',
    s.firstCode ?? '',
    s.lastCode ?? '',
  ]);
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  ws['!cols'] = headers.map(() => ({ wch: 24 }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Created Schools');
  XLSX.writeFile(wb, 'created_schools_credentials.xlsx');
}

// â”€â”€â”€ Component â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export default function BulkUploadPage() {
  const [file, setFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [parsed, setParsed] = useState<ParsedRow[] | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') setDragActive(true);
    else if (e.type === 'dragleave') setDragActive(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const f = e.dataTransfer.files?.[0];
    if (f) selectFile(f);
  };

  const selectFile = async (f: File) => {
    setFile(f);
    setResult(null);
    setParseError(null);
    setParsed(null);
    try {
      const rows = await parseExcel(f);
      setParsed(rows);
    } catch (err: any) {
      setParseError(err.message);
    }
  };

  const clearFile = () => {
    setFile(null);
    setParsed(null);
    setParseError(null);
    setResult(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const validRows = parsed?.filter((r) => r._errors.length === 0) ?? [];
  const invalidRows = parsed?.filter((r) => r._errors.length > 0) ?? [];

  const handleUpload = async () => {
    if (!validRows.length) return;
    setUploading(true);
    setResult(null);

    const schools = validRows.map((r) => {
      const classesPayload = parseClasses(r.classes);
      return {
        name: r.name,
        olympiadId: r.olympiadId,
        state: r.state,
        district: r.district,
        city: r.city,
        address: r.address,
        contactPerson: r.contactPerson,
        phone: r.phone,
        email: r.email,
        pincode: r.pincode,
        examDate: r.examDate,
        ...(classesPayload ? { classes: classesPayload } : {}),
      };
    });

    // Call individual POST /api/schools for each (reuses existing logic + olympiad ID gen)
    const created: CreatedSchool[] = [];
    const errors: { name: string; reason: string }[] = [];

    for (const school of schools) {
      try {
        const res = await fetch('/api/schools', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify(school),
        });
        const data = await res.json();
        if (!res.ok) {
          errors.push({ name: school.name, reason: data.message || 'Failed' });
        } else {
          created.push({
            schoolId: data.schoolId,
            name: data.name,
            username: data.credentials?.username ?? data.schoolId,
            password: data.credentials?.password ?? '',
            olympiadIdsGenerated: data.olympiadIdsGenerated,
            firstCode: data.firstCode,
            lastCode: data.lastCode,
          });
        }
      } catch {
        errors.push({ name: school.name, reason: 'Network error' });
      }
    }

    setResult({
      created,
      errors,
      message: `${created.length} school(s) registered${errors.length ? `, ${errors.length} failed` : ''}.`,
    });
    setUploading(false);
  };

  const copyText = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const labelCls = 'block text-xs font-bold text-black mb-1 uppercase tracking-wide';

  return (
    <div className="space-y-3">
      <h1 className="text-2xl font-medium text-[#004f9f]">Bulk School Registration</h1>
      <div className="max-w-5xl bg-[#FFFEFE] border border-gray-300 shadow-sm">
      <div className="p-5 space-y-5">

        {/* Step 1: Download Template */}
        <div className="border border-gray-200 bg-gray-50 p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-black">Step 1 — Download Template</p>
            <p className="text-xs text-gray-500 mt-0.5">
              Fill in: <span className="font-semibold text-[#009846]">School Name, CRM ID, State, District</span> (required) +
              City, Address, Contact Person, Phone, Email, Pincode, Exam Date, Classes (optional)
            </p>
            <p className="text-xs text-gray-400 mt-0.5">
              Classes format: <span className="font-mono bg-gray-100 px-1">Nur:20,LKG:25,UKG:25</span>
              {' · '}Exam Date format: <span className="font-mono bg-gray-100 px-1">DD-MM-YYYY</span>
            </p>
          </div>
          <button
            onClick={downloadTemplate}
            className="flex items-center gap-2 bg-[#009846] text-white px-4 py-2 text-sm font-semibold hover:bg-[#007a38] transition-colors shrink-0 ml-4"
          >
            <Download size={15} />
            Download .xlsx
          </button>
        </div>

        {/* Step 2: Upload */}
        <div>
          <p className={`${labelCls} mb-2`}>Step 2 — Upload Filled Excel</p>
          {!file ? (
            <div
              className={`border-2 border-dashed p-10 text-center cursor-pointer transition-all ${
                dragActive ? 'border-[#009846] bg-[#009846]/5' : 'border-gray-300 hover:border-[#009846]/50'
              }`}
              onDragEnter={handleDrag}
              onDragLeave={handleDrag}
              onDragOver={handleDrag}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={36} className="mx-auto text-gray-300 mb-3" />
              <p className="font-semibold text-[#432818] text-sm">Drag & drop your Excel file here</p>
              <p className="text-xs text-gray-400 mt-1">or click to browse (.xlsx, .xls, .csv)</p>
            </div>
          ) : (
            <div className="border border-gray-300 p-3 flex items-center justify-between bg-white">
              <div className="flex items-center gap-3">
                <FileSpreadsheet size={20} className="text-green-600 shrink-0" />
                <div>
                  <p className="text-sm font-semibold text-[#432818]">{file.name}</p>
                  <p className="text-xs text-gray-400">{(file.size / 1024).toFixed(1)} KB</p>
                </div>
              </div>
              <button onClick={clearFile} className="text-gray-400 hover:text-red-500 transition-colors">
                <X size={18} />
              </button>
            </div>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={(e) => { if (e.target.files?.[0]) selectFile(e.target.files[0]); }}
          />
        </div>

        {/* Parse error */}
        {parseError && (
          <div className="flex items-center gap-2 bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
            <AlertCircle size={16} className="shrink-0" />
            {parseError}
          </div>
        )}

        {/* Preview Table */}
        {parsed && parsed.length > 0 && !result && (
          <div>
            <div className="flex items-center justify-between mb-2">
              <p className={labelCls}>
                Step 3 — Preview ({validRows.length} valid
                {invalidRows.length > 0 && <span className="text-red-600">, {invalidRows.length} with errors</span>})
              </p>
              {validRows.length > 0 && (
                <button
                  onClick={handleUpload}
                  disabled={uploading}
                  className="bg-[#009846] text-white px-5 py-2 text-sm font-semibold hover:bg-[#007a38] disabled:opacity-50 transition-colors"
                >
                  {uploading
                    ? `Registering… (0/${validRows.length})`
                    : `Register ${validRows.length} School${validRows.length > 1 ? 's' : ''}`}
                </button>
              )}
            </div>

            <div className="overflow-x-auto border border-gray-200">
              <table className="w-full text-xs min-w-[560px]">
                <thead>
                  <tr className="bg-gray-100 text-black uppercase tracking-wide">
                    <th className="text-left px-3 py-2 font-bold border-r border-gray-200">#</th>
                    <th className="text-left px-3 py-2 font-bold border-r border-gray-200">School Name</th>
                    <th className="text-left px-3 py-2 font-bold border-r border-gray-200">CRM ID</th>
                    <th className="text-left px-3 py-2 font-bold border-r border-gray-200">State</th>
                    <th className="text-left px-3 py-2 font-bold border-r border-gray-200">District</th>
                    <th className="text-left px-3 py-2 font-bold border-r border-gray-200">Email</th>
                    <th className="text-left px-3 py-2 font-bold border-r border-gray-200">Phone</th>
                    <th className="text-left px-3 py-2 font-bold border-r border-gray-200">Exam Date</th>
                    <th className="text-left px-3 py-2 font-bold border-r border-gray-200">Classes</th>
                    <th className="text-left px-3 py-2 font-bold">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {parsed.map((row) => (
                    <tr
                      key={row._rowIndex}
                      className={`border-t border-gray-100 ${row._errors.length ? 'bg-red-50' : 'bg-white hover:bg-gray-50'}`}
                    >
                      <td className="px-3 py-2 text-gray-400 border-r border-gray-100">{row._rowIndex}</td>
                      <td className="px-3 py-2 font-medium text-[#432818] border-r border-gray-100 max-w-[180px] truncate">{row.name || '—'}</td>
                      <td className="px-3 py-2 font-mono text-[#009846] border-r border-gray-100">{row.olympiadId || '—'}</td>
                      <td className="px-3 py-2 border-r border-gray-100">{row.state || '—'}</td>
                      <td className="px-3 py-2 border-r border-gray-100">{row.district || '—'}</td>
                      <td className="px-3 py-2 border-r border-gray-100 max-w-[160px] truncate">{row.email || <span className="text-gray-300 italic">—</span>}</td>
                      <td className="px-3 py-2 border-r border-gray-100 font-mono">{row.phone || <span className="text-gray-300 italic">—</span>}</td>
                      <td className="px-3 py-2 border-r border-gray-100">{row.examDate || <span className="text-gray-300 italic">—</span>}</td>
                      <td className="px-3 py-2 border-r border-gray-100 text-gray-500 max-w-[160px] truncate">
                        {row.classes || <span className="text-gray-300 italic">—</span>}
                      </td>
                      <td className="px-3 py-2">
                        {row._errors.length === 0 ? (
                          <span className="text-green-600 font-semibold">✓ OK</span>
                        ) : (
                          <span className="text-red-600" title={row._errors.join(', ')}>
                            ✗ {row._errors[0]}{row._errors.length > 1 ? ` +${row._errors.length - 1}` : ''}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {invalidRows.length > 0 && (
              <p className="text-xs text-red-600 mt-2">
                âš  {invalidRows.length} row(s) with errors will be skipped. Fix them in the Excel and re-upload.
              </p>
            )}
          </div>
        )}

        {/* Uploading progress indicator */}
        {uploading && (
          <div className="flex items-center gap-3 bg-blue-50 border border-blue-200 px-4 py-3 text-sm text-blue-700">
            <div className="w-4 h-4 border-2 border-blue-400 border-t-transparent rounded-full animate-spin shrink-0" />
            Registering schools and generating Olympiad IDs, please wait…
          </div>
        )}

        {/* Results */}
        {result && (
          <div className="space-y-4">
            {/* Summary bar */}
            <div className={`flex items-center gap-3 px-4 py-3 border text-sm font-semibold ${
              result.errors.length === 0
                ? 'bg-green-50 border-green-200 text-green-800'
                : result.created.length === 0
                ? 'bg-red-50 border-red-200 text-red-800'
                : 'bg-yellow-50 border-yellow-200 text-yellow-800'
            }`}>
              {result.errors.length === 0 ? (
                <CheckCircle size={18} className="shrink-0 text-green-600" />
              ) : (
                <AlertCircle size={18} className="shrink-0 text-yellow-600" />
              )}
              {result.message}
              {result.created.length > 0 && (
                <button
                  onClick={() => downloadResults(result.created)}
                  className="ml-auto flex items-center gap-1.5 bg-[#009846] text-white px-3 py-1.5 text-xs font-semibold hover:bg-[#007a38] transition-colors"
                >
                  <Download size={13} />
                  Download Credentials
                </button>
              )}
            </div>

            {/* Created schools table */}
            {result.created.length > 0 && (
              <div>
                <p className={`${labelCls} mb-2`}>Created Schools & Credentials</p>
                <div className="overflow-x-auto border border-gray-200">
                  <table className="w-full text-xs min-w-[560px]">
                    <thead>
                      <tr className="bg-[#009846] text-white uppercase tracking-wide">
                        <th className="text-left px-3 py-2 font-bold border-r border-green-700">#</th>
                        <th className="text-left px-3 py-2 font-bold border-r border-green-700">School Name</th>
                        <th className="text-left px-3 py-2 font-bold border-r border-green-700">Username</th>
                        <th className="text-left px-3 py-2 font-bold border-r border-green-700">Password</th>
                        <th className="text-left px-3 py-2 font-bold border-r border-green-700">IDs Generated</th>
                        <th className="text-left px-3 py-2 font-bold border-r border-green-700">First Code</th>
                        <th className="text-left px-3 py-2 font-bold">Last Code</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.created.map((s, i) => (
                        <tr key={s.schoolId} className="border-t border-gray-100 bg-white hover:bg-gray-50">
                          <td className="px-3 py-2 text-gray-400 border-r border-gray-100">{i + 1}</td>
                          <td className="px-3 py-2 font-medium text-[#432818] border-r border-gray-100 max-w-[180px] truncate">{s.name}</td>
                          <td className="px-3 py-2 border-r border-gray-100">
                            <span className="font-mono text-[#009846] font-semibold">{s.username}</span>
                          </td>
                          <td className="px-3 py-2 border-r border-gray-100">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-[#432818]">{s.password}</span>
                              <button
                                onClick={() => copyText(s.password, s.schoolId)}
                                className="text-gray-400 hover:text-[#009846] transition-colors"
                                title="Copy password"
                              >
                                {copiedId === s.schoolId
                                  ? <CheckCircle size={13} className="text-green-500" />
                                  : <Copy size={13} />}
                              </button>
                            </div>
                          </td>
                          <td className="px-3 py-2 text-center border-r border-gray-100 font-semibold text-[#009846]">
                            {s.olympiadIdsGenerated ?? '—'}
                          </td>
                          <td className="px-3 py-2 font-mono text-gray-500 border-r border-gray-100">{s.firstCode ?? '—'}</td>
                          <td className="px-3 py-2 font-mono text-gray-500">{s.lastCode ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Failed rows */}
            {result.errors.length > 0 && (
              <div>
                <p className={`${labelCls} mb-2 text-red-600`}>Failed ({result.errors.length})</p>
                <div className="border border-red-200 bg-red-50 divide-y divide-red-100">
                  {result.errors.map((e, i) => (
                    <div key={i} className="px-4 py-2 flex items-start gap-2 text-xs">
                      <AlertCircle size={13} className="text-red-500 shrink-0 mt-0.5" />
                      <span className="font-semibold text-red-700">{e.name}</span>
                      <span className="text-red-500">— {e.reason}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Upload another */}
            <button
              onClick={clearFile}
              className="text-xs text-gray-500 underline hover:text-[#009846] transition-colors"
            >
              Upload another file
            </button>
          </div>
        )}
      </div>
      </div>
    </div>
  );
}

