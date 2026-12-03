import { NextResponse } from 'next/server';
import { requireRole, requireModule } from '@/lib/auth-guard';
import { loadRejectedFollowUps } from '@/lib/rejectedFollowUpData';
import type { RejectedFollowUpRow } from '@/lib/rejectedFollowUp';

// GET /api/dashboard/rejected-follow-ups
//   ?view=all|NEW|IN_PROGRESS|CLOSED|DUE|REUPLOADED
//   &source=all|STUDENT|SCHOOL  &state=<state>  &q=<search>
//   &page=1&pageSize=25  (or &export=1 for every matching row)
// Rejected Olympiad videos and their follow-up. Counts per view honour the
// other filters, so the tabs always add up to what the table can show.

const FOLLOW_UP_PERMISSION = 'moderation.rejectedFollowUp';
const ROLES = ['SUPERADMIN', 'MASTER_ADMIN', 'MODERATOR'];
const EXPORT_MAX = 10000;

const isReuploadedOpen = (r: RejectedFollowUpRow) =>
  r.followUp.stage !== 'CLOSED' && !!r.reupload && r.reupload.status !== 'REJECTED';

const VIEWS: Record<string, (r: RejectedFollowUpRow) => boolean> = {
  all: () => true,
  NEW: r => r.followUp.stage === 'NEW',
  IN_PROGRESS: r => r.followUp.stage === 'IN_PROGRESS',
  CLOSED: r => r.followUp.stage === 'CLOSED',
  DUE: r => r.due,
  REUPLOADED: isReuploadedOpen,
};

export async function GET(request: Request) {
  const { error, payload } = requireRole(request, ROLES);
  if (error) return error;
  const moduleCheck = await requireModule(payload, FOLLOW_UP_PERMISSION, request);
  if ('error' in moduleCheck && moduleCheck.error) return moduleCheck.error;

  try {
    const url = new URL(request.url);
    const view = VIEWS[url.searchParams.get('view') || 'all'] ? (url.searchParams.get('view') || 'all') : 'all';
    const source = url.searchParams.get('source') || 'all';
    const state = url.searchParams.get('state') || '';
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();
    const isExport = url.searchParams.get('export') === '1';
    const pageSize = Math.min(100, Math.max(5, Number(url.searchParams.get('pageSize')) || 25));
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1);

    const rows = await loadRejectedFollowUps();
    const states = [...new Set(rows.map(r => r.school?.state).filter((s): s is string => !!s))].sort();

    const digits = q.replace(/\D/g, '');
    const scoped = rows.filter(r => {
      if (source === 'SCHOOL' && r.source !== 'SCHOOL') return false;
      if (source === 'STUDENT' && r.source === 'SCHOOL') return false;
      if (state && r.school?.state !== state) return false;
      if (!q) return true;
      const text = [
        r.videoId, r.student.name, r.student.olympiadCode, r.student.userId,
        r.school?.name, r.school?.schoolId, r.school?.crmId, r.school?.district,
        r.contact.name, r.rejectionReason,
      ].filter(Boolean).join(' ').toLowerCase();
      if (text.includes(q)) return true;
      // Phone search: match on digits, whatever spacing was stored.
      return digits.length >= 4 && [r.contact.phone, r.altContact?.phone]
        .some(p => (p || '').replace(/\D/g, '').includes(digits));
    });

    const counts = Object.fromEntries(Object.entries(VIEWS).map(([k, test]) => [k, scoped.filter(test).length]));
    let list = scoped.filter(VIEWS[view]);
    // Call-backs first by their date; everything else newest rejection first.
    if (view === 'DUE') list = list.sort((a, b) => (a.followUp.nextFollowUpAt ?? '').localeCompare(b.followUp.nextFollowUpAt ?? ''));

    if (isExport) {
      return NextResponse.json({ items: list.slice(0, EXPORT_MAX), total: list.length, counts, states });
    }
    const totalPages = Math.max(1, Math.ceil(list.length / pageSize));
    const current = Math.min(page, totalPages);
    return NextResponse.json({
      items: list.slice((current - 1) * pageSize, current * pageSize),
      total: list.length, page: current, pageSize, totalPages, counts, states,
    });
  } catch (e: any) {
    console.error('Rejected follow-up list error:', e);
    return NextResponse.json({ message: e.message }, { status: 500 });
  }
}
