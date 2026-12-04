// Server side of the rejected Olympiad video follow-up (dashboard → Moderation
// → Rejected Follow-up). Builds one row per rejected Olympiad video with
// everything the caller needs: who uploaded it (the student's own account or
// the school on their behalf), whom to call and on which number, the school
// and CRM ID, why and when it was rejected, whether the student has uploaded a
// new video in that category since, and the follow-up so far.
//
// The list is always read live from Video (isEvaluation, REJECTED, not
// deleted), so every rejection shows up — past ones included — without any
// hook in the moderation code. A RejectedVideoFollowUp row only exists once
// someone logs a call or remark.

import { prisma } from '@/lib/prisma';
import { loadCategoriesSafe } from '@/lib/uploadCategories';
import { olympiadSlotOf } from '@/lib/olympiadSlots';
import { olympiadEntryStatus } from '@/lib/olympiadEntryClose';
import type { RejectedFollowUpRow, UploadSource, FollowUpStage, ContactPerson, StudentOtherVideo } from '@/lib/rejectedFollowUp';

const CHUNK = 5000;

async function inChunks<T>(ids: string[], load: (part: string[]) => Promise<T[]>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) out.push(...await load(ids.slice(i, i + CHUNK)));
  return out;
}

const uniq = (xs: (string | null | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))];
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

const SCHOOL_SELECT = {
  id: true, schoolId: true, name: true, olympiadId: true, phone: true, email: true, contactPerson: true,
  district: true, state: true, city: true, sheetReceivedDate: true,
} as const;

/** End of today in IST, for "call-back due". */
function endOfTodayIst(): number {
  const ist = 330 * 60_000;
  const now = Date.now() + ist;
  const startUtc = Math.floor(now / 86_400_000) * 86_400_000;
  return startUtc + 86_400_000 - ist;
}

/** Every rejected Olympiad video (or just `videoIds`), newest rejection first. */
export async function loadRejectedFollowUps(videoIds?: string[]): Promise<RejectedFollowUpRow[]> {
  const videos = await prisma.video.findMany({
    where: {
      isEvaluation: true, status: 'REJECTED', deletedAt: null,
      ...(videoIds ? { id: { in: videoIds } } : {}),
    },
    select: {
      id: true, appUserId: true, studentId: true, uploaderType: true, uploadedBySchoolId: true,
      videoUrl: true, thumbnailUrl: true, category: true, subCategory: true, caption: true,
      rejectionReason: true, createdAt: true, updatedAt: true,
      rejectedFollowUp: {
        select: {
          status: true, attempts: true, lastContactAt: true, lastContactResult: true, nextFollowUpAt: true,
          closeOutcome: true, closedAt: true, closedByName: true, updatedAt: true,
        },
      },
    },
  });
  if (videos.length === 0) return [];

  const ids = videos.map(v => v.id);
  const [appUsers, students, rejections, categories] = await Promise.all([
    inChunks(uniq(videos.map(v => v.appUserId)), part => prisma.appUser.findMany({
      where: { id: { in: part } },
      select: { id: true, userId: true, mobile: true, email: true, olympiadId: true, guardianName: true, childName: true },
    })),
    inChunks(uniq(videos.map(v => v.studentId)), part => prisma.student.findMany({
      where: { id: { in: part } },
      select: { id: true, name: true, phone: true, olympiadCode: true },
    })),
    // When and by whom: the moderation audit trail (newest first).
    inChunks(ids, part => prisma.auditLog.findMany({
      where: { action: 'VIDEO_REJECTED', entityType: 'Video', entityId: { in: part } },
      select: { entityId: true, actorName: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    })),
    loadCategoriesSafe(),
  ]);
  const appUserById = new Map(appUsers.map(u => [u.id, u]));
  const studentById = new Map(students.map(s => [s.id, s]));
  const rejectionById = new Map<string, { actorName: string | null; createdAt: Date }>();
  for (const r of rejections) if (!rejectionById.has(r.entityId)) rejectionById.set(r.entityId, r);

  const codeOf = (v: { appUserId: string | null; studentId: string | null }) =>
    (v.appUserId ? appUserById.get(v.appUserId)?.olympiadId : null)
    || (v.studentId ? studentById.get(v.studentId)?.olympiadCode : null)
    || null;
  const codes = uniq(videos.map(codeOf));

  // The student's school (through the Olympiad ID), plus the uploading school.
  const allocations = await inChunks(codes, part => prisma.olympiadIdAllocation.findMany({
    where: { code: { in: part } },
    select: { code: true, className: true, classCode: true, assignedName: true, school: { select: SCHOOL_SELECT } },
  }));
  const allocationByCode = new Map(allocations.map(a => [a.code, a]));
  const knownSchoolIds = new Set(allocations.map(a => a.school.id));
  const extraSchools = await inChunks(
    uniq(videos.map(v => v.uploadedBySchoolId)).filter(id => !knownSchoolIds.has(id)),
    part => prisma.school.findMany({ where: { id: { in: part } }, select: SCHOOL_SELECT }),
  );
  const schoolById = new Map([...allocations.map(a => [a.school.id, a.school] as const), ...extraSchools.map(s => [s.id, s] as const)]);

  // Every Olympiad video of these students, across both their accounts (app +
  // web), to see whether a newer one sits in the same category.
  const [linkedUsers, linkedStudents] = await Promise.all([
    inChunks(codes, part => prisma.appUser.findMany({ where: { olympiadId: { in: part } }, select: { id: true, olympiadId: true } })),
    inChunks(codes, part => prisma.student.findMany({ where: { olympiadCode: { in: part } }, select: { id: true, olympiadCode: true } })),
  ]);
  const codeByAppUser = new Map(linkedUsers.map(u => [u.id, u.olympiadId!]));
  const codeByStudent = new Map(linkedStudents.map(s => [s.id, s.olympiadCode]));
  const siblingVideos = [
    ...await inChunks([...codeByAppUser.keys()], part => prisma.video.findMany({
      where: { isEvaluation: true, deletedAt: null, appUserId: { in: part } },
      select: { id: true, appUserId: true, studentId: true, category: true, subCategory: true, status: true, createdAt: true },
    })),
    ...await inChunks([...codeByStudent.keys()], part => prisma.video.findMany({
      where: { isEvaluation: true, deletedAt: null, studentId: { in: part } },
      select: { id: true, appUserId: true, studentId: true, category: true, subCategory: true, status: true, createdAt: true },
    })),
  ];
  const byCodeSlot = new Map<string, { id: string; status: string; createdAt: Date }[]>();
  const seenSibling = new Set<string>();
  for (const s of siblingVideos) {
    if (seenSibling.has(s.id)) continue;
    seenSibling.add(s.id);
    const code = (s.appUserId && codeByAppUser.get(s.appUserId)) || (s.studentId && codeByStudent.get(s.studentId));
    const slot = olympiadSlotOf(s.category, s.subCategory, categories);
    if (!code || !slot) continue;
    const key = `${code}|${slot}`;
    byCodeSlot.set(key, [...(byCodeSlot.get(key) ?? []), s]);
  }

  const dueBy = endOfTodayIst();

  const rows = videos.map((v): RejectedFollowUpRow => {
    const appUser = v.appUserId ? appUserById.get(v.appUserId) : undefined;
    const student = v.studentId ? studentById.get(v.studentId) : undefined;
    const code = codeOf(v);
    const allocation = code ? allocationByCode.get(code) : undefined;
    const bySchool = v.uploaderType === 'SCHOOL';
    const school = (bySchool && v.uploadedBySchoolId ? schoolById.get(v.uploadedBySchoolId) : null) ?? allocation?.school ?? null;

    const source: UploadSource = bySchool ? 'SCHOOL' : v.appUserId ? 'STUDENT_APP' : 'STUDENT_WEB';
    const studentName = allocation?.assignedName || student?.name || appUser?.childName || appUser?.userId || code || 'Unknown';

    const family: ContactPerson = {
      role: 'Parent / Student',
      name: appUser?.guardianName || studentName,
      phone: appUser?.mobile || student?.phone || null,
      email: appUser?.email || null,
    };
    const schoolContact: ContactPerson | null = school
      ? { role: 'School', name: school.contactPerson || school.name, phone: school.phone, email: school.email }
      : null;
    // School uploaded it → call the school; the student did → call the family.
    const contact = bySchool && schoolContact ? schoolContact : family;
    const altContact = bySchool ? (family.phone ? family : null) : schoolContact;

    const slot = olympiadSlotOf(v.category, v.subCategory, categories);
    const later = code && slot
      ? (byCodeSlot.get(`${code}|${slot}`) ?? [])
          .filter(s => s.id !== v.id && s.createdAt > v.createdAt)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0]
      : undefined;

    const entry = olympiadEntryStatus(school?.sheetReceivedDate);
    const rejection = rejectionById.get(v.id);
    const f = v.rejectedFollowUp;
    // The follow-up row is only created by a first call / remark.
    const stage: FollowUpStage = f?.status === 'CLOSED' ? 'CLOSED' : f ? 'IN_PROGRESS' : 'NEW';

    return {
      videoId: v.id,
      videoUrl: v.videoUrl,
      thumbnailUrl: v.thumbnailUrl,
      category: v.category,
      subCategory: v.subCategory,
      caption: v.caption,
      rejectionReason: v.rejectionReason,
      uploadedAt: v.createdAt.toISOString(),
      rejectedAt: (rejection?.createdAt ?? v.updatedAt).toISOString(),
      rejectedBy: rejection?.actorName ?? null,
      source,
      student: { name: studentName, olympiadCode: code, className: allocation?.className || allocation?.classCode || null, userId: appUser?.userId ?? null },
      contact,
      altContact,
      school: school
        ? { id: school.id, schoolId: school.schoolId, name: school.name, crmId: school.olympiadId, district: school.district, state: school.state, city: school.city }
        : null,
      entriesClosed: entry.closed,
      entriesLastDay: entry.lastDay,
      reupload: later ? { videoId: later.id, status: later.status, uploadedAt: later.createdAt.toISOString() } : null,
      followUp: {
        stage,
        attempts: f?.attempts ?? 0,
        lastContactAt: iso(f?.lastContactAt),
        lastContactResult: f?.lastContactResult ?? null,
        nextFollowUpAt: iso(f?.nextFollowUpAt),
        closeOutcome: f?.closeOutcome ?? null,
        closedAt: iso(f?.closedAt),
        closedByName: f?.closedByName ?? null,
        updatedAt: iso(f?.updatedAt),
      },
      due: stage !== 'CLOSED' && !!f?.nextFollowUpAt && f.nextFollowUpAt.getTime() <= dueBy,
    };
  });

  return rows.sort((a, b) => b.rejectedAt.localeCompare(a.rejectedAt));
}

/**
 * The student's other Olympiad videos (any status, newest first), so the
 * person following up can watch what else they sent. The student is matched
 * through their Olympiad ID across both accounts (app + web), and through the
 * video's own account when there is no Olympiad ID.
 */
export async function loadStudentOtherVideos(videoId: string, limit = 20): Promise<StudentOtherVideo[]> {
  const video = await prisma.video.findUnique({
    where: { id: videoId },
    select: { appUserId: true, studentId: true },
  });
  if (!video) return [];

  const [appUser, student] = await Promise.all([
    video.appUserId ? prisma.appUser.findUnique({ where: { id: video.appUserId }, select: { olympiadId: true } }) : null,
    video.studentId ? prisma.student.findUnique({ where: { id: video.studentId }, select: { olympiadCode: true } }) : null,
  ]);
  const code = appUser?.olympiadId || student?.olympiadCode || null;

  const [linkedUsers, linkedStudents] = code
    ? await Promise.all([
        prisma.appUser.findMany({ where: { olympiadId: code }, select: { id: true } }),
        prisma.student.findMany({ where: { olympiadCode: code }, select: { id: true } }),
      ])
    : [[], []];
  const appUserIds = uniq([video.appUserId, ...linkedUsers.map(u => u.id)]);
  const studentIds = uniq([video.studentId, ...linkedStudents.map(s => s.id)]);
  if (appUserIds.length === 0 && studentIds.length === 0) return [];

  const others = await prisma.video.findMany({
    where: {
      isEvaluation: true, deletedAt: null, id: { not: videoId },
      OR: [
        ...(appUserIds.length ? [{ appUserId: { in: appUserIds } }] : []),
        ...(studentIds.length ? [{ studentId: { in: studentIds } }] : []),
      ],
    },
    select: {
      id: true, videoUrl: true, thumbnailUrl: true, category: true, subCategory: true, caption: true,
      status: true, rejectionReason: true, createdAt: true, uploaderType: true,
    },
    orderBy: { createdAt: 'desc' },
    take: limit,
  });

  return others.map(o => ({
    videoId: o.id,
    videoUrl: o.videoUrl,
    thumbnailUrl: o.thumbnailUrl,
    category: o.category,
    subCategory: o.subCategory,
    caption: o.caption,
    status: String(o.status),
    rejectionReason: o.rejectionReason,
    uploadedAt: o.createdAt.toISOString(),
    bySchool: o.uploaderType === 'SCHOOL',
  }));
}
