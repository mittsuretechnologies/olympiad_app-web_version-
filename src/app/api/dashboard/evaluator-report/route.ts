import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth-guard';
import { VIDEO_MAX_SCORE } from '@/lib/kosh';

export const dynamic = 'force-dynamic';

// GET /api/dashboard/evaluator-report?from=YYYY-MM-DD&to=YYYY-MM-DD
// Evaluator-wise report for management (dashboard → Evaluators Report): how
// many videos each evaluator scored, day by day, their average marks, drafts
// vs published, holds raised and what is still pending in their schools.
//
// Days are IST calendar days. from/to filter "evaluated" counts, averages and
// the day-wise numbers; today / all-time / pending / holds are always current.
// Without from/to the last 30 days are used.

const IST_OFFSET_MS = 330 * 60 * 1000;
const istDay = (d: Date) => new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
const isDay = (s: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const end = new Date(`${to}T00:00:00Z`).getTime();
  for (let t = new Date(`${from}T00:00:00Z`).getTime(); t <= end && out.length < 400; t += 86400000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

const pct = (total: number, count: number) =>
  count > 0 ? Math.round((total / (count * VIDEO_MAX_SCORE)) * 1000) / 10 : null;

export async function GET(request: Request) {
  const { error } = await requireAdmin(request, 'overview');
  if (error) return error;

  try {
    const url = new URL(request.url);
    const today = istDay(new Date());
    let to = isDay(url.searchParams.get('to')) ? url.searchParams.get('to')! : today;
    let from = isDay(url.searchParams.get('from'))
      ? url.searchParams.get('from')!
      : istDay(new Date(new Date(`${to}T00:00:00+05:30`).getTime() - 29 * 86400000));
    if (from > to) [from, to] = [to, from];
    const last7From = istDay(new Date(Date.now() - 6 * 86400000));

    const [evaluators, evaluations, assignments, pendingVideos, holds] = await Promise.all([
      prisma.talentEvaluator.findMany({
        select: { id: true, evaluatorId: true, name: true, isActive: true, createdAt: true },
        orderBy: { name: 'asc' },
      }),
      prisma.videoEvaluation.findMany({
        select: { evaluatorId: true, createdAt: true, totalScore: true, isPublished: true },
      }),
      prisma.evaluatorSchool.findMany({ select: { evaluatorId: true, schoolId: true } }),
      // Approved Olympiad / State Level videos with no marks yet.
      prisma.video.findMany({
        where: {
          status: 'APPROVED', deletedAt: null,
          OR: [{ isEvaluation: true }, { competitionStage: 'STATE' }],
          evaluations: { none: {} },
        },
        select: {
          id: true, appUserId: true,
          student: { select: { allocation: { select: { schoolId: true } } } },
        },
      }),
      // Best-effort: the hold tables may not exist on every database yet.
      Promise.resolve()
        .then(() => prisma.evaluationHold.findMany({ select: { heldById: true, status: true } }))
        .catch(() => [] as { heldById: string; status: string }[]),
    ]);

    // School of each pending app-user video, through the AppUser's Olympiad ID.
    const appUserIds = [...new Set(pendingVideos.map(v => v.appUserId).filter(Boolean) as string[])];
    const appUsers = appUserIds.length
      ? await prisma.appUser.findMany({ where: { id: { in: appUserIds } }, select: { id: true, olympiadId: true } })
      : [];
    const codes = appUsers.map(u => u.olympiadId).filter(Boolean) as string[];
    const allocs = codes.length
      ? await prisma.olympiadIdAllocation.findMany({ where: { code: { in: codes } }, select: { code: true, schoolId: true } })
      : [];
    const schoolByCode = new Map(allocs.map(a => [a.code, a.schoolId]));
    const codeByUser = new Map(appUsers.map(u => [u.id, u.olympiadId]));
    const pendingBySchool = new Map<string, number>();
    for (const v of pendingVideos) {
      const schoolId = v.student?.allocation?.schoolId
        ?? (v.appUserId ? schoolByCode.get(codeByUser.get(v.appUserId) || '') : undefined);
      if (schoolId) pendingBySchool.set(schoolId, (pendingBySchool.get(schoolId) || 0) + 1);
    }

    const schoolsByEvaluator = new Map<string, string[]>();
    for (const a of assignments) {
      if (!schoolsByEvaluator.has(a.evaluatorId)) schoolsByEvaluator.set(a.evaluatorId, []);
      schoolsByEvaluator.get(a.evaluatorId)!.push(a.schoolId);
    }

    type Acc = {
      inRange: number; inRangeScore: number; today: number; last7: number; allTime: number; allScore: number;
      published: number; drafts: number; firstAt: Date | null; lastAt: Date | null;
      daily: Map<string, number>; activeDays: Set<string>;
    };
    const acc = new Map<string, Acc>();
    const get = (id: string) => {
      if (!acc.has(id)) acc.set(id, {
        inRange: 0, inRangeScore: 0, today: 0, last7: 0, allTime: 0, allScore: 0,
        published: 0, drafts: 0, firstAt: null, lastAt: null, daily: new Map(), activeDays: new Set(),
      });
      return acc.get(id)!;
    };

    const dailyTotals = new Map<string, number>();
    for (const e of evaluations) {
      const a = get(e.evaluatorId);
      const day = istDay(e.createdAt);
      a.allTime += 1;
      a.allScore += e.totalScore;
      if (e.isPublished) a.published += 1; else a.drafts += 1;
      if (!a.firstAt || e.createdAt < a.firstAt) a.firstAt = e.createdAt;
      if (!a.lastAt || e.createdAt > a.lastAt) a.lastAt = e.createdAt;
      if (day === today) a.today += 1;
      if (day >= last7From) a.last7 += 1;
      if (day >= from && day <= to) {
        a.inRange += 1;
        a.inRangeScore += e.totalScore;
        a.daily.set(day, (a.daily.get(day) || 0) + 1);
        a.activeDays.add(day);
        dailyTotals.set(day, (dailyTotals.get(day) || 0) + 1);
      }
    }

    const holdsBy = new Map<string, { raised: number; open: number }>();
    for (const h of holds) {
      const x = holdsBy.get(h.heldById) || { raised: 0, open: 0 };
      x.raised += 1;
      if (h.status === 'OPEN') x.open += 1;
      holdsBy.set(h.heldById, x);
    }

    const rows = evaluators
      .map(ev => {
        // Shadow rows created when a SuperAdmin / MasterAdmin gives marks.
        const isAdmin = ev.evaluatorId.startsWith('ADMIN_') || ev.evaluatorId.startsWith('MADMIN_');
        const a = acc.get(ev.id) || get(ev.id);
        const schools = schoolsByEvaluator.get(ev.id) || [];
        const hb = holdsBy.get(ev.id) || { raised: 0, open: 0 };
        return {
          id: ev.id,
          evaluatorId: ev.evaluatorId,
          name: ev.name,
          isActive: ev.isActive,
          isAdmin,
          schools: schools.length,
          pending: isAdmin ? null : schools.reduce((n, s) => n + (pendingBySchool.get(s) || 0), 0),
          evaluated: a.inRange,
          avgPercent: pct(a.inRangeScore, a.inRange),
          activeDays: a.activeDays.size,
          perActiveDay: a.activeDays.size ? Math.round((a.inRange / a.activeDays.size) * 10) / 10 : 0,
          today: a.today,
          last7: a.last7,
          allTime: a.allTime,
          allTimeAvgPercent: pct(a.allScore, a.allTime),
          published: a.published,
          drafts: a.drafts,
          holdsRaised: hb.raised,
          openHolds: hb.open,
          firstAt: a.firstAt,
          lastAt: a.lastAt,
          daily: [...a.daily.entries()].sort((x, y) => (x[0] < y[0] ? 1 : -1)).map(([date, count]) => ({ date, count })),
        };
      })
      // Admin shadow rows only appear once they have actually given marks.
      .filter(r => !r.isAdmin || r.allTime > 0)
      .sort((x, y) => y.evaluated - x.evaluated || y.allTime - x.allTime || x.name.localeCompare(y.name));

    const real = rows.filter(r => !r.isAdmin);
    const inRangeAll = rows.reduce((n, r) => n + r.evaluated, 0);
    const inRangeScore = [...acc.values()].reduce((n, a) => n + a.inRangeScore, 0);

    return NextResponse.json({
      range: { from, to, today },
      summary: {
        evaluators: real.length,
        activeEvaluators: real.filter(r => r.isActive).length,
        workedInRange: real.filter(r => r.evaluated > 0).length,
        evaluatedInRange: inRangeAll,
        evaluatedToday: rows.reduce((n, r) => n + r.today, 0),
        avgPercent: pct(inRangeScore, inRangeAll),
        pendingTotal: pendingVideos.length,
        openHolds: holds.filter(h => h.status === 'OPEN').length,
        drafts: rows.reduce((n, r) => n + r.drafts, 0),
      },
      daily: daysBetween(from, to).map(date => ({ date, count: dailyTotals.get(date) || 0 })),
      evaluators: rows,
    });
  } catch (e: any) {
    console.error('GET evaluator-report failed:', e);
    return NextResponse.json({ message: e.message || 'Failed to load the evaluator report' }, { status: 500 });
  }
}
