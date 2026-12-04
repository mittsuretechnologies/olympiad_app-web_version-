// Notifications for a rejected Olympiad video (Video.isEvaluation).
//
// A rejected Olympiad video frees its A/B slot, so the people who can fill it
// are told two things: the video was cancelled, and a new one is needed.
//
//   Student  - their app account (found through the Olympiad ID when the video
//              sits only on their web Student record).
//   School   - only for a video the school uploaded for the student: its app
//              account and its School Panel bell, naming the student.
//
// The second ("upload a new video") is left out when it couldn't be acted on:
// Olympiad entries have closed for the school, or the slot isn't free (another
// video already in it, or locked by marks).
//
// Every other video keeps the single ordinary notification (see the dashboard
// videos route).

import { prisma } from '@/lib/prisma';
import { createNotification } from '@/lib/notifications';
import { notifySchools } from '@/lib/schoolNotifications';
import { ensureSchoolAccount } from '@/lib/schoolAccount';
import { olympiadSlotOf, slotsForStudent } from '@/lib/olympiadSlots';
import { loadCategoriesSafe, slotCategory } from '@/lib/uploadCategories';
import { olympiadEntryStatusForCode } from '@/lib/olympiadEntryClose';
import { OLYMPIAD_CAT_A_LABEL, OLYMPIAD_CAT_B_LABEL } from '@/lib/olympiad-categories';

export type RejectedVideo = {
  id: string;
  isEvaluation: boolean;
  appUserId: string | null;
  studentId: string | null;
  uploadedBySchoolId: string | null;
  caption: string | null;
  category: string | null;
  subCategory: string | null;
};

// The second notification is sent as an ANNOUNCEMENT with a link: app builds
// already installed show its "Open" button, which opens Upload; newer builds
// recognise `reupload=olympiad` and open Upload straight from the tap.
const REUPLOAD_TYPE = 'ANNOUNCEMENT';
export const appReuploadLink = (studentKey?: string | null) =>
  `app://Upload?reupload=olympiad${studentKey ? `&student=${encodeURIComponent(studentKey)}` : ''}`;

const fmtDay = (day: string) => new Date(`${day}T00:00:00.000Z`).toLocaleDateString('en-IN', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
});

// Who the video belongs to: the student's two records under one Olympiad ID.
async function findStudent(video: RejectedVideo) {
  const [web, app] = await Promise.all([
    video.studentId
      ? prisma.student.findUnique({ where: { id: video.studentId }, select: { id: true, name: true, olympiadCode: true } })
      : null,
    video.appUserId
      ? prisma.appUser.findUnique({ where: { id: video.appUserId }, select: { id: true, userId: true, olympiadId: true } })
      : null,
  ]);
  const code = web?.olympiadCode ?? app?.olympiadId ?? null;
  if (!code) return null;

  const [otherWeb, otherApp, allocation] = await Promise.all([
    web ?? prisma.student.findFirst({ where: { olympiadCode: code }, select: { id: true, name: true, olympiadCode: true } }),
    app ?? prisma.appUser.findFirst({ where: { olympiadId: code }, select: { id: true, userId: true, olympiadId: true } }),
    prisma.olympiadIdAllocation.findUnique({ where: { code }, select: { assignedName: true, classCode: true, className: true } }),
  ]);

  return {
    studentRowId: otherWeb?.id ?? null,
    appUserId: otherApp?.id ?? null,
    olympiadCode: code,
    name: allocation?.assignedName || otherWeb?.name || otherApp?.userId || code,
    classCode: allocation?.classCode ?? null,
    className: allocation?.className ?? null,
  };
}

/**
 * Sends the Olympiad rejection notifications. Returns false when this video
 * isn't an Olympiad one (or its student can't be worked out), so the caller
 * sends the ordinary notification instead. Call it after the rejection is saved.
 */
export async function notifyOlympiadRejection(video: RejectedVideo, rejectionReason?: string | null): Promise<boolean> {
  if (!video.isEvaluation) return false;

  let student: NonNullable<Awaited<ReturnType<typeof findStudent>>>;
  let categoryName: string;
  let canReupload = false;
  let lastDay: string | null = null;
  let closed = false;
  let school: { id: string; username: string | null; schoolId: string; name: string } | null = null;

  // Everything is looked up before anything is sent: if a lookup fails, the
  // caller still sends the ordinary notification.
  try {
    const found = await findStudent(video);
    if (!found) return false;
    student = found;

    const categories = await loadCategoriesSafe();
    const slot = olympiadSlotOf(video.category, video.subCategory, categories);
    categoryName = slot
      ? slotCategory(categories, slot)?.label ?? (slot === 'A' ? OLYMPIAD_CAT_A_LABEL : OLYMPIAD_CAT_B_LABEL)
      : video.category || 'its category';

    const entry = await olympiadEntryStatusForCode(student.olympiadCode);
    closed = entry.closed;
    lastDay = entry.lastDay;
    if (slot && !closed) {
      const slots = await slotsForStudent(student);
      canReupload = !(slot === 'A' ? slots.slotA : slots.slotB);
    }

    if (video.uploadedBySchoolId) {
      school = await prisma.school.findUnique({
        where: { id: video.uploadedBySchoolId },
        select: { id: true, username: true, schoolId: true, name: true },
      });
    }
  } catch (error) {
    console.error('Olympiad rejection notifications: lookup failed', error, video.id);
    return false;
  }

  const label = video.caption?.trim() || video.subCategory || '';
  const named = label ? ` "${label}"` : '';
  const why = rejectionReason?.trim() ?? '';
  const reason = why ? ` Reason: ${why}${/[.!?।]$/.test(why) ? '' : '.'}` : '';
  const closedNote = closed ? ' Olympiad uploads have now closed.' : '';
  const by = lastDay ? ` by ${fmtDay(lastDay)}` : '';

  if (student.appUserId) {
    await createNotification({
      userId:  student.appUserId,
      type:    'VIDEO_REJECTED',
      title:   'Olympiad Video Cancelled',
      message: `Your Olympiad video${named} in ${categoryName} was cancelled.${reason}${closedNote}`,
      videoId: video.id,
    });
    if (canReupload) {
      await createNotification({
        userId:  student.appUserId,
        type:    REUPLOAD_TYPE,
        title:   'Upload a New Olympiad Video',
        message: `Upload a new video in ${categoryName}${by} to continue in the Olympiad.`
          + (school ? ' If your school has already uploaded one, you don\'t need to.' : ' Tap Open to go to Upload.'),
        videoId: video.id,
        link:    appReuploadLink(),
      });
    }
  }

  if (school) {
    const cancelled = {
      title:   'Olympiad Video Cancelled',
      message: `${student.name}'s Olympiad video${named} in ${categoryName} (${student.olympiadCode}) was cancelled.${reason}${closedNote}`,
    };
    const reupload = {
      title:   'Upload a New Olympiad Video',
      message: `Upload a new video for ${student.name} in ${categoryName}${by} so they can continue in the Olympiad.`,
    };
    // The id the school's upload screens list this student under.
    const studentKey = student.studentRowId ?? student.appUserId;

    // School Panel (web) bell.
    await notifySchools([school.id], { type: 'OLYMPIAD_VIDEO_CANCELLED', ...cancelled, link: '/school/upload-status' });
    if (canReupload) {
      await notifySchools([school.id], {
        type: 'OLYMPIAD_REUPLOAD', ...reupload,
        link: `/school/upload-video${studentKey ? `?student=${encodeURIComponent(studentKey)}` : ''}`,
      });
    }

    // The school's app account.
    try {
      const account = await ensureSchoolAccount(school);
      await createNotification({ userId: account.id, type: 'VIDEO_REJECTED', videoId: video.id, ...cancelled });
      if (canReupload) {
        await createNotification({
          userId: account.id, type: REUPLOAD_TYPE, videoId: video.id, ...reupload, link: appReuploadLink(studentKey),
        });
      }
    } catch (error) {
      console.error('Olympiad rejection notifications: school app account failed', error, video.id);
    }
  }

  return true;
}
