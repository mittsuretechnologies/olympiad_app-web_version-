import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth-guard';

export const dynamic = 'force-dynamic';

// Speed: everything is fetched in ONE parallel round (it used to be four
// rounds one after another), the monthly chart is counted in SQL instead of
// loading every row, and the finished response is cached for a short while
// so opening the dashboard again (or by another admin) is instant. The
// permission check still runs on every request.
const CACHE_MS = 30_000;
const cache = new Map<string, { at: number; body: unknown }>();

export async function GET(request: Request) {
  const { error } = await requireAdmin(request, 'overview');
  if (error) return error;
  try {
    const { searchParams } = new URL(request.url);
    const fromParam = searchParams.get('from');
    const toParam = searchParams.get('to');
    const cacheKey = `${fromParam || ''}|${toParam || ''}`;
    const hit = cache.get(cacheKey);
    if (hit && Date.now() - hit.at < CACHE_MS && searchParams.get('fresh') !== '1') {
      return NextResponse.json(hit.body);
    }

    const createdAtRange = (fromParam || toParam) ? {
      ...(fromParam ? { gte: new Date(fromParam) } : {}),
      ...(toParam ? { lte: new Date(`${toParam}T23:59:59.999`) } : {}),
    } : undefined;

    const dateWhere = createdAtRange ? { createdAt: createdAtRange } : {};
    // Monthly trend for the current calendar year (IST months).
    const year = new Date(Date.now() + 330 * 60000).getUTCFullYear();
    const yearStart = new Date(`${year}-01-01T00:00:00+05:30`);

    const [
      totalSchools,
      activeSchools,
      totalAllocatedIds,
      totalUploaders,
      totalAppUsers,
      pendingVideos,
      approvedVideos,
      rejectedVideos,
      pendingOlympiadVideos,
      approvedOlympiadVideos,
      totalGeneralSchools,
      evaluatorRows,
      moderatorRows,
      reviewerRows,
      masterReviewerRows,
      uploaderRows,
      allocations,
      linkedAppUsers,
      recentVideos,
      schoolsPerMonth,
      appUsersPerMonth,
    ] = await Promise.all([
      prisma.school.count({ where: dateWhere }),
      prisma.school.count({ where: { isActive: true, ...dateWhere } }),
      prisma.olympiadIdAllocation.count({ where: dateWhere }),
      prisma.uploader.count({ where: dateWhere }),
      prisma.appUser.count({ where: dateWhere }),
      // User-deleted videos are retained in the DB for audit visibility but are
      // excluded here, the same way /api/dashboard/videos excludes them — so the
      // overview card and the moderation queue report the same numbers.
      prisma.video.count({ where: { status: 'PENDING', deletedAt: null, ...dateWhere } }),
      prisma.video.count({ where: { status: 'APPROVED', deletedAt: null, ...dateWhere } }),
      prisma.video.count({ where: { status: 'REJECTED', deletedAt: null, ...dateWhere } }),
      // Olympiad split of pending / approved (pending general = pending − this).
      prisma.video.count({ where: { isEvaluation: true, status: 'PENDING', deletedAt: null, ...dateWhere } }),
      prisma.video.count({ where: { isEvaluation: true, status: 'APPROVED', deletedAt: null, ...dateWhere } }),
      // Schools that signed up on their own in the mobile app (GeneralSchool).
      prisma.generalSchool.count({ where: dateWhere }),
      // Team accounts. Evaluator excludes the shadow rows created when a
      // SuperAdmin (ADMIN_…) or MasterAdmin (MADMIN_…) gives marks.
      // Names are listed on hover in the dashboard's team card.
      prisma.talentEvaluator.findMany({
        where: { ...dateWhere, NOT: [{ evaluatorId: { startsWith: 'ADMIN_' } }, { evaluatorId: { startsWith: 'MADMIN_' } }] },
        select: { name: true }, orderBy: { name: 'asc' },
      }),
      prisma.moderator.findMany({ where: dateWhere, select: { name: true }, orderBy: { name: 'asc' } }),
      prisma.reviewer.findMany({ where: dateWhere, select: { name: true }, orderBy: { name: 'asc' } }),
      prisma.masterReviewer.findMany({ where: dateWhere, select: { name: true }, orderBy: { name: 'asc' } }),
      prisma.uploader.findMany({ where: dateWhere, select: { name: true }, orderBy: { name: 'asc' } }),
      // An Olympiad ID counts as "registered" when either a web Student or a
      // verified mobile AppUser has claimed it — the same rule the school's own
      // dashboard uses (api/school/me/stats). Students mostly sign up through the
      // app, so counting the Student table alone reads as 0.
      // Only the school's id per row; names are looked up for the few shown.
      prisma.olympiadIdAllocation.findMany({
        select: {
          code: true,
          assignedName: true,
          assignedAt: true,
          schoolId: true,
          student: { select: { id: true, name: true, createdAt: true, lastLoginAt: true } },
        },
      }),
      prisma.appUser.findMany({
        where: { olympiadId: { not: null }, isVerified: true },
        select: { id: true, userId: true, olympiadId: true, createdAt: true, lastLoginAt: true },
      }),
      // Recent video uploads across all sources
      prisma.video.findMany({
        where: { deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: {
          id: true,
          caption: true,
          status: true,
          createdAt: true,
          uploaderType: true,
          student: { select: { name: true } },
        },
      }),
      prisma.$queryRaw<{ m: number; n: number }[]>`
        SELECT EXTRACT(MONTH FROM ("createdAt" + interval '330 minutes'))::int AS m, COUNT(*)::int AS n
        FROM "public"."School" WHERE "createdAt" >= ${yearStart} GROUP BY 1`,
      prisma.$queryRaw<{ m: number; n: number }[]>`
        SELECT EXTRACT(MONTH FROM ("createdAt" + interval '330 minutes'))::int AS m, COUNT(*)::int AS n
        FROM "public"."AppUser" WHERE "createdAt" >= ${yearStart} GROUP BY 1`,
    ]);
    const teamNames = {
      uploaders: uploaderRows.map(r => r.name),
      evaluators: evaluatorRows.map(r => r.name),
      moderators: moderatorRows.map(r => r.name),
      reviewers: reviewerRows.map(r => r.name),
      masterReviewers: masterReviewerRows.map(r => r.name),
    };
    const totalEvaluators = evaluatorRows.length;
    const totalModerators = moderatorRows.length;
    const totalReviewers = reviewerRows.length;
    const totalMasterReviewers = masterReviewerRows.length;

    const appUserByCode = new Map(linkedAppUsers.map(u => [u.olympiadId as string, u]));

    const inRange = (d: Date | null) => {
      if (!createdAtRange) return true;
      if (!d) return false;
      if (createdAtRange.gte && d < createdAtRange.gte) return false;
      if (createdAtRange.lte && d > createdAtRange.lte) return false;
      return true;
    };

    // One registration per allocation; the web Student wins if both exist.
    // Allotting an ID creates a pre-verified AppUser (api/school/me/olympiad-ids/allot),
    // so "registered" only means the school handed out credentials — loggedIn
    // (lastLoginAt stamped by the login routes) is what shows the student
    // actually used them.
    const registrations = allocations.flatMap(a => {
      if (a.student) {
        return [{ id: a.student.id, name: a.student.name, code: a.code, schoolId: a.schoolId, createdAt: a.student.createdAt, loggedIn: !!a.student.lastLoginAt }];
      }
      const u = appUserByCode.get(a.code);
      return u ? [{ id: u.id, name: a.assignedName || u.userId, code: a.code, schoolId: a.schoolId, createdAt: u.createdAt, loggedIn: !!u.lastLoginAt }] : [];
    });

    const registeredInRange = registrations.filter(r => inRange(r.createdAt));
    const totalRegisteredStudents = registeredInRange.length;
    const registeredLoggedIn = registeredInRange.filter(r => r.loggedIn).length;
    const registeredNotLoggedIn = totalRegisteredStudents - registeredLoggedIn;
    const schoolsWithRegistrations = new Set(registeredInRange.map(r => r.schoolId)).size;

    // IDs a school has put a student's name against (Olympiad IDs page → assign).
    const mappedInRange = allocations.filter(a => a.assignedName?.trim() && inRange(a.assignedAt));
    const totalMappedIds = mappedInRange.length;
    const schoolsMapping = new Set(mappedInRange.map(a => a.schoolId)).size;

    const totalPendingRegistrations = Math.max(totalAllocatedIds - totalRegisteredStudents, 0);
    const registrationRate = totalAllocatedIds > 0
      ? Math.round((totalRegisteredStudents / totalAllocatedIds) * 100)
      : 0;

    // Top schools by registered student count
    const registeredCodes = new Set(registrations.map(r => r.code));
    const schoolCounts = new Map<string, { allocated: number; registered: number }>();
    for (const a of allocations) {
      const entry = schoolCounts.get(a.schoolId) ?? { allocated: 0, registered: 0 };
      entry.allocated += 1;
      if (registeredCodes.has(a.code)) entry.registered += 1;
      schoolCounts.set(a.schoolId, entry);
    }
    const topSchoolCounts = Array.from(schoolCounts.entries())
      .filter(([, c]) => c.registered > 0)
      .sort((a, b) => b[1].registered - a[1].registered)
      .slice(0, 5);

    // Recent student registrations across all schools
    const recentStudents = [...registrations]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, 5);

    // School details only for the handful of schools actually shown.
    const shownSchoolIds = [...new Set([...topSchoolCounts.map(([id]) => id), ...recentStudents.map(r => r.schoolId)])];
    const shownSchools = shownSchoolIds.length
      ? await prisma.school.findMany({
          where: { id: { in: shownSchoolIds } },
          select: { id: true, name: true, schoolId: true, city: true, state: true },
        })
      : [];
    const schoolById = new Map(shownSchools.map(s => [s.id, s]));
    const topSchools = topSchoolCounts.map(([id, c]) => {
      const sc = schoolById.get(id);
      return {
        id, name: sc?.name || '-', schoolId: sc?.schoolId || '-', city: sc?.city ?? null, state: sc?.state ?? null,
        allocated: c.allocated, registered: c.registered,
        rate: c.allocated > 0 ? Math.round((c.registered / c.allocated) * 100) : 0,
      };
    });

    // Monthly trend for the current calendar year — schools, school
    // students, and app users registered per month, for the overview line chart.
    const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const fromSql = (rows: { m: number; n: number }[]) => {
      const counts = new Array(12).fill(0);
      for (const r of rows) if (r.m >= 1 && r.m <= 12) counts[r.m - 1] = Number(r.n);
      return counts;
    };
    const studentsByMonth = new Array(12).fill(0);
    for (const r of registrations) {
      if (r.createdAt < yearStart) continue;
      studentsByMonth[new Date(r.createdAt.getTime() + 330 * 60000).getUTCMonth()]++;
    }
    const schoolsByMonth = fromSql(schoolsPerMonth);
    const appUsersByMonth = fromSql(appUsersPerMonth);

    const monthlyTrend = monthNames.map((month, i) => ({
      month,
      schools: schoolsByMonth[i],
      schoolStudents: studentsByMonth[i],
      appUsers: appUsersByMonth[i],
    }));

    const body = {
      stats: {
        totalSchools,
        activeSchools,
        totalAllocatedIds,
        totalRegisteredStudents,
        totalPendingRegistrations,
        registrationRate,
        schoolsWithRegistrations,
        registeredLoggedIn,
        registeredNotLoggedIn,
        totalMappedIds,
        schoolsMapping,
        totalUploaders,
        totalEvaluators,
        totalModerators,
        totalReviewers,
        totalMasterReviewers,
        totalAppUsers,
        pendingVideos,
        approvedVideos,
        rejectedVideos,
        pendingOlympiadVideos,
        approvedOlympiadVideos,
        totalGeneralSchools,
      },
      teamNames,
      topSchools,
      recentStudents: recentStudents.map(s => ({
        id: s.id,
        name: s.name,
        olympiadCode: s.code,
        schoolName: schoolById.get(s.schoolId)?.name || '-',
        createdAt: s.createdAt.toISOString(),
      })),
      recentVideos: recentVideos.map(v => ({
        id: v.id,
        caption: v.caption,
        status: v.status,
        uploaderType: v.uploaderType,
        studentName: v.student?.name ?? null,
        createdAt: v.createdAt.toISOString(),
      })),
      monthlyTrend,
    };
    cache.set(cacheKey, { at: Date.now(), body });
    // Keep the cache small: only recent entries matter.
    if (cache.size > 20) cache.delete(cache.keys().next().value as string);
    return NextResponse.json(body);
  } catch (error) {
    console.error('GET dashboard/overview failed:', error);
    return NextResponse.json({ message: 'Failed to fetch overview' }, { status: 500 });
  }
}
