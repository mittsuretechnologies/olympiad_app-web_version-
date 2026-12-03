// Olympiad entry close-off.
//
// The dispatch department sends a sheet of when each school's exam answer
// sheets were received (school name, CRM ID, date) — uploaded on dashboard →
// Schools → Sheet Received Dates, saved as School.sheetReceivedDate. From that
// date + 10 days (the whole 10th day still counts, IST) no new Olympiad video
// (Video.isEvaluation = true) can be uploaded for that school's students —
// not by the student, not by the school on their behalf. Every other upload
// (normal videos, the school's own videos, State Level) is untouched, and
// videos already uploaded keep going through moderation as before.
//
// No sheet date for a school = its Olympiad entries stay open.

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const OLYMPIAD_ENTRY_DAYS_AFTER_SHEETS = 10;

const DAY_MS = 24 * 60 * 60 * 1000;
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

export interface OlympiadEntryStatus {
  closed: boolean;
  /** YYYY-MM-DD, the sheet received date (IST calendar day). */
  sheetReceivedDate: string | null;
  /** YYYY-MM-DD, the last day Olympiad videos can still be uploaded. */
  lastDay: string | null;
  /** ISO instant entries close: midnight IST at the end of lastDay. */
  closesAt: string | null;
}

const OPEN: OlympiadEntryStatus = { closed: false, sheetReceivedDate: null, lastDay: null, closesAt: null };

/** The IST calendar day of a stored date, as a UTC-midnight timestamp. */
function istDayStart(d: Date): number {
  const shifted = new Date(d.getTime() + IST_OFFSET_MS);
  return Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate());
}

const ymd = (utcMidnight: number) => new Date(utcMidnight).toISOString().slice(0, 10);

export function olympiadEntryStatus(sheetReceivedDate: Date | null | undefined, now = new Date()): OlympiadEntryStatus {
  if (!sheetReceivedDate) return OPEN;
  const received = istDayStart(sheetReceivedDate);
  const lastDay = received + OLYMPIAD_ENTRY_DAYS_AFTER_SHEETS * DAY_MS;
  // Midnight IST after the last day = 18:30 UTC on the last day.
  const closesAt = lastDay + DAY_MS - IST_OFFSET_MS;
  return {
    closed: now.getTime() >= closesAt,
    sheetReceivedDate: ymd(received),
    lastDay: ymd(lastDay),
    closesAt: new Date(closesAt).toISOString(),
  };
}

/** By School.id. */
export async function olympiadEntryStatusForSchool(schoolDbId: string | null | undefined): Promise<OlympiadEntryStatus> {
  if (!schoolDbId) return OPEN;
  const school = await prisma.school.findUnique({ where: { id: schoolDbId }, select: { sheetReceivedDate: true } });
  return olympiadEntryStatus(school?.sheetReceivedDate);
}

/** By a student's Olympiad ID (allocation → school). */
export async function olympiadEntryStatusForCode(olympiadCode: string | null | undefined): Promise<OlympiadEntryStatus> {
  if (!olympiadCode) return OPEN;
  const allocation = await prisma.olympiadIdAllocation.findUnique({
    where: { code: olympiadCode },
    select: { school: { select: { sheetReceivedDate: true } } },
  });
  return olympiadEntryStatus(allocation?.school?.sheetReceivedDate);
}

function fmtDay(day: string): string {
  return new Date(`${day}T00:00:00.000Z`).toLocaleDateString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC',
  });
}

export function olympiadClosedMessage(status: OlympiadEntryStatus): string {
  const when = status.lastDay ? ` The last date was ${fmtDay(status.lastDay)}.` : '';
  return `Olympiad entries for this school are closed.${when} Other videos can still be uploaded.`;
}

/** 403 for an Olympiad upload after the close-off, or null while it is open. */
export function olympiadClosedResponse(status: OlympiadEntryStatus): NextResponse | null {
  if (!status.closed) return null;
  return NextResponse.json(
    { error: olympiadClosedMessage(status), code: 'OLYMPIAD_CLOSED', lastDay: status.lastDay },
    { status: 403 },
  );
}
