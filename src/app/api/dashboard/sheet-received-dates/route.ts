import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth-guard';
import { recordAuditLog } from '@/lib/audit-log';
import { olympiadPrefixForCrm } from '@/lib/olympiadIdFormat';
import { olympiadEntryStatus } from '@/lib/olympiadEntryClose';

// Answer-sheet received dates, from the dispatch department's sheet (school
// name, CRM ID, date). Saved on School.sheetReceivedDate; Olympiad uploads for
// a school stop 10 days later (lib/olympiadEntryClose.ts).
//
//   GET    → schools that have a date, with their open / closed status
//   POST   { rows: [{ crmId, name, date: 'YYYY-MM-DD' }], apply }
//          → apply=false: check every row and return what would be saved
//            apply=true : the same check, then save the rows that passed
//   PATCH  { schoolId: School.id, date: 'YYYY-MM-DD' | null } → one school

const PERMISSION = 'schools.sheetReceivedDates';
const MAX_ROWS = 5000;

type RowStatus =
  | 'OK' | 'UNCHANGED' | 'NOT_FOUND' | 'INVALID_CRM' | 'INVALID_DATE'
  | 'FUTURE_DATE' | 'DUPLICATE' | 'AMBIGUOUS';

interface InRow { crmId?: unknown; name?: unknown; date?: unknown }

interface OutRow {
  row: number; crmId: string; name: string; date: string; status: RowStatus;
  nameMismatch?: boolean;
  school?: { id: string; schoolId: string; name: string; olympiadId: string };
  previousDate?: string | null; lastDay?: string | null; closed?: boolean;
}

const dayToDate = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);

function validYmd(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = dayToDate(s);
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

function todayIst(): string {
  return new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
}

// Same key as lib/schoolCrm: the CRM digits, left-padded to 6.
const crmKey = (stored: string) => stored.replace(/\D/g, '').padStart(6, '0');

const normName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
function namesDiffer(a: string, b: string): boolean {
  const x = normName(a), y = normName(b);
  if (!x || !y) return false;
  return !(x.includes(y) || y.includes(x));
}

function schoolOut(s: { id: string; schoolId: string; name: string; olympiadId: string; district: string | null; state: string | null; sheetReceivedDate: Date | null }) {
  const status = olympiadEntryStatus(s.sheetReceivedDate);
  return {
    id: s.id, schoolId: s.schoolId, name: s.name, olympiadId: s.olympiadId,
    district: s.district, state: s.state,
    sheetReceivedDate: status.sheetReceivedDate, lastDay: status.lastDay, closed: status.closed,
  };
}

const SCHOOL_SELECT = {
  id: true, schoolId: true, name: true, olympiadId: true, district: true, state: true, sheetReceivedDate: true,
} as const;

export async function GET(request: Request) {
  const { error } = await requireAdmin(request, PERMISSION);
  if (error) return error;
  try {
    const schools = await prisma.school.findMany({
      where: { sheetReceivedDate: { not: null } },
      select: SCHOOL_SELECT,
      orderBy: [{ sheetReceivedDate: 'desc' }, { name: 'asc' }],
    });
    return NextResponse.json(schools.map(schoolOut));
  } catch (e: any) {
    return NextResponse.json({ message: e.message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const { payload, error } = await requireAdmin(request, PERMISSION);
  if (error) return error;
  try {
    const body = await request.json().catch(() => ({}));
    const rows: InRow[] = Array.isArray(body?.rows) ? body.rows : [];
    const apply = body?.apply === true;
    if (rows.length === 0) return NextResponse.json({ message: 'No rows in the file.' }, { status: 400 });
    if (rows.length > MAX_ROWS) {
      return NextResponse.json({ message: `Too many rows (${rows.length}). Upload at most ${MAX_ROWS} at a time.` }, { status: 400 });
    }

    const schools = await prisma.school.findMany({ select: SCHOOL_SELECT });
    const byCrm = new Map<string, typeof schools>();
    for (const s of schools) {
      if (!s.olympiadId) continue;
      const key = crmKey(s.olympiadId);
      byCrm.set(key, [...(byCrm.get(key) ?? []), s]);
    }

    const today = todayIst();
    const seen = new Set<string>();
    const results: OutRow[] = rows.map((r, i): OutRow => {
      const crmId = String(r.crmId ?? '').trim();
      const name = String(r.name ?? '').trim();
      const date = String(r.date ?? '').trim();
      const base = { row: i + 1, crmId, name, date };

      const prefix = olympiadPrefixForCrm(crmId);
      if (!prefix) return { ...base, status: 'INVALID_CRM' };
      if (!validYmd(date)) return { ...base, status: 'INVALID_DATE' };
      if (date > today) return { ...base, status: 'FUTURE_DATE' };

      const matches = byCrm.get(prefix) ?? [];
      if (matches.length === 0) return { ...base, status: 'NOT_FOUND' };
      if (matches.length > 1) return { ...base, status: 'AMBIGUOUS' };
      const school = matches[0];
      if (seen.has(school.id)) return { ...base, status: 'DUPLICATE' };
      seen.add(school.id);

      const previous = olympiadEntryStatus(school.sheetReceivedDate).sheetReceivedDate;
      const next = olympiadEntryStatus(dayToDate(date));
      return {
        ...base,
        status: previous === date ? 'UNCHANGED' : 'OK',
        nameMismatch: namesDiffer(name, school.name),
        school: { id: school.id, schoolId: school.schoolId, name: school.name, olympiadId: school.olympiadId },
        previousDate: previous,
        lastDay: next.lastDay,
        closed: next.closed,
      };
    });

    const toSave = results.filter(r => r.status === 'OK');
    let saved = 0;
    if (apply && toSave.length > 0) {
      await prisma.$transaction(
        toSave.map(r => prisma.school.update({
          where: { id: r.school!.id },
          data: { sheetReceivedDate: dayToDate(r.date) },
        })),
      );
      saved = toSave.length;
      await recordAuditLog({
        actorId: payload.id, actorRole: payload.role, actorName: payload.name || payload.email || null,
        action: 'SHEET_RECEIVED_DATES_UPLOADED',
        entityType: 'School', entityId: toSave.length === 1 ? toSave[0].school!.id : 'LIST',
        previousValue: toSave.map(r => ({ schoolId: r.school!.id, sheetReceivedDate: r.previousDate })),
        newValue: toSave.map(r => ({ schoolId: r.school!.id, crmId: r.crmId, sheetReceivedDate: r.date })),
      });
    }

    return NextResponse.json({ applied: apply, saved, rows: results });
  } catch (e: any) {
    return NextResponse.json({ message: e.message }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const { payload, error } = await requireAdmin(request, PERMISSION);
  if (error) return error;
  try {
    const body = await request.json().catch(() => ({}));
    const schoolId = typeof body?.schoolId === 'string' ? body.schoolId : '';
    const date: string | null = body?.date === null ? null : typeof body?.date === 'string' ? body.date.trim() : '';
    if (!schoolId) return NextResponse.json({ message: 'schoolId required' }, { status: 400 });
    if (date !== null && !validYmd(date)) return NextResponse.json({ message: 'Invalid date' }, { status: 400 });
    if (date !== null && date > todayIst()) return NextResponse.json({ message: 'Date cannot be in the future' }, { status: 400 });

    const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { id: true, sheetReceivedDate: true } });
    if (!school) return NextResponse.json({ message: 'School not found' }, { status: 404 });

    const updated = await prisma.school.update({
      where: { id: schoolId },
      data: { sheetReceivedDate: date ? dayToDate(date) : null },
      select: SCHOOL_SELECT,
    });
    await recordAuditLog({
      actorId: payload.id, actorRole: payload.role, actorName: payload.name || payload.email || null,
      action: date ? 'SHEET_RECEIVED_DATE_SET' : 'SHEET_RECEIVED_DATE_CLEARED',
      entityType: 'School', entityId: schoolId,
      previousValue: { sheetReceivedDate: olympiadEntryStatus(school.sheetReceivedDate).sheetReceivedDate },
      newValue: { sheetReceivedDate: date },
    });
    return NextResponse.json(schoolOut(updated));
  } catch (e: any) {
    return NextResponse.json({ message: e.message }, { status: 500 });
  }
}
