import { prisma } from '@/lib/prisma';

// Evaluation HOLD. An evaluator who can't decide the marks for a video puts it
// on hold with a remark. Management sees it on dashboard → Evaluator → Held
// Videos, discusses it in their meeting, and then either scores it themselves
// or sends a message back to the evaluator. Scoring it, by anyone, resolves it.
//
//   OPEN      evaluator held it; scoring is blocked for evaluators
//   RETURNED  management left a message for the evaluator; evaluator can score
//   RESOLVED  the video has been scored

export const HOLD_STATUSES = ['OPEN', 'RETURNED', 'RESOLVED'] as const;
export type HoldStatus = (typeof HOLD_STATUSES)[number];

// HOLD     evaluator's remark when holding
// RETURNED management's message for the evaluator
// RESOLVED the video was scored
export type HoldNoteKind = 'HOLD' | 'RETURNED' | 'RESOLVED';

/** Note kinds shown to evaluators in their queue. */
export const EVALUATOR_VISIBLE_KINDS: HoldNoteKind[] = ['HOLD', 'RETURNED'];

export const HOLD_MESSAGE_MAX = 1000;

export const HOLD_PERMISSION = 'evaluator.holds';
export const HOLD_MANAGER_ROLES = ['SUPERADMIN', 'MASTER_ADMIN'];

export interface HoldNote {
  id: string;
  kind: HoldNoteKind;
  message: string | null;
  authorName: string | null;
  authorRole: string;
  createdAt: Date;
}

/** Display name for whoever is acting, from the JWT (evaluator tokens carry no name). */
export async function actorName(payload: any): Promise<string | null> {
  if (payload?.role === 'EVALUATOR') {
    const e = await prisma.talentEvaluator.findUnique({ where: { id: payload.id }, select: { name: true } });
    return e?.name || payload.evaluatorId || null;
  }
  return payload?.name || payload?.email || payload?.username || null;
}

/**
 * Called after a video's marks are saved: an OPEN / RETURNED hold on it is
 * closed, with a RESOLVED line in its timeline saying who scored it.
 */
export async function resolveHoldOnScore(videoId: string, payload: any): Promise<void> {
  const hold = await prisma.evaluationHold.findUnique({ where: { videoId }, select: { id: true, status: true } });
  if (!hold || hold.status === 'RESOLVED') return;
  const name = await actorName(payload);
  await prisma.$transaction([
    prisma.evaluationHold.update({
      where: { id: hold.id },
      data: { status: 'RESOLVED', resolvedAt: new Date(), resolvedById: String(payload.id), resolvedByName: name },
    }),
    prisma.evaluationHoldNote.create({
      data: {
        holdId: hold.id, kind: 'RESOLVED', message: 'Marks given',
        authorId: String(payload.id), authorRole: String(payload.role), authorName: name,
      },
    }),
  ]);
}

export interface HeldVideoRow {
  videoId: string;
  status: HoldStatus;
  reason: string;
  heldByName: string | null;
  createdAt: Date;
  updatedAt: Date;
  resolvedAt: Date | null;
  resolvedByName: string | null;
  video: {
    videoUrl: string;
    thumbnailUrl: string | null;
    category: string;
    subCategory: string;
    /** "Video 1", "Video 2" or "State Level video". */
    label: string;
    olympiadCode: string;
    state: string | null;
  };
  /** Present once the video has marks. */
  score: { totalScore: number; evaluatorName: string | null; isPublished: boolean } | null;
  notes: HoldNote[];
}

/**
 * Held videos for the management page, newest activity first. Identity is kept
 * to the Olympiad ID and state, the same as what the evaluator saw.
 */
export async function loadHeldVideos(where: { status?: HoldStatus; videoId?: string } = {}): Promise<HeldVideoRow[]> {
  const holds = await prisma.evaluationHold.findMany({
    where: { ...(where.status ? { status: where.status } : {}), ...(where.videoId ? { videoId: where.videoId } : {}) },
    orderBy: { updatedAt: 'desc' },
    include: {
      notes: {
        orderBy: { createdAt: 'asc' },
        select: { id: true, kind: true, message: true, authorName: true, authorRole: true, createdAt: true },
      },
      video: {
        select: {
          id: true, videoUrl: true, thumbnailUrl: true, category: true, subCategory: true,
          studentId: true, appUserId: true, competitionStage: true, createdAt: true,
          student: { select: { olympiadCode: true, allocation: { select: { school: { select: { state: true } } } } } },
          evaluations: { select: { totalScore: true, isPublished: true, evaluator: { select: { name: true } } } },
        },
      },
    },
  });
  if (holds.length === 0) return [];

  // App-user videos: Olympiad ID and state come through the AppUser's allocation.
  const appUserIds = [...new Set(holds.map(h => h.video.appUserId).filter(Boolean) as string[])];
  const appUsers = appUserIds.length
    ? await prisma.appUser.findMany({ where: { id: { in: appUserIds } }, select: { id: true, olympiadId: true } })
    : [];
  const codes = appUsers.map(u => u.olympiadId).filter(Boolean) as string[];
  const allocs = codes.length
    ? await prisma.olympiadIdAllocation.findMany({ where: { code: { in: codes } }, select: { code: true, school: { select: { state: true } } } })
    : [];
  const userById = new Map(appUsers.map(u => [u.id, u]));
  const stateByCode = new Map(allocs.map(a => [a.code, a.school?.state || null]));

  // Video 1 / Video 2 = the owner's approved Olympiad videos in upload order,
  // the same way the evaluation queue numbers them.
  const labels = new Map<string, string>();
  await Promise.all(holds.map(async h => {
    const v = h.video;
    if (v.competitionStage === 'STATE') { labels.set(v.id, 'State Level video'); return; }
    const before = await prisma.video.count({
      where: {
        isEvaluation: true, status: 'APPROVED', deletedAt: null, createdAt: { lt: v.createdAt },
        ...(v.studentId ? { studentId: v.studentId } : { appUserId: v.appUserId }),
      },
    });
    labels.set(v.id, `Video ${before + 1}`);
  }));

  return holds.map(h => {
    const v = h.video;
    let olympiadCode = '-';
    let state: string | null = null;
    if (v.studentId && v.student) {
      olympiadCode = v.student.olympiadCode || '-';
      state = v.student.allocation?.school?.state || null;
    } else if (v.appUserId) {
      const code = userById.get(v.appUserId)?.olympiadId || null;
      olympiadCode = code || '-';
      state = code ? stateByCode.get(code) ?? null : null;
    }
    const ev = v.evaluations[0];
    return {
      videoId: h.videoId,
      status: h.status as HoldStatus,
      reason: h.reason,
      heldByName: h.heldByName,
      createdAt: h.createdAt,
      updatedAt: h.updatedAt,
      resolvedAt: h.resolvedAt,
      resolvedByName: h.resolvedByName,
      video: {
        videoUrl: v.videoUrl,
        thumbnailUrl: v.thumbnailUrl || null,
        category: v.category || '',
        subCategory: v.subCategory || '',
        label: labels.get(v.id) || 'Video',
        olympiadCode,
        state,
      },
      score: ev ? { totalScore: ev.totalScore, evaluatorName: ev.evaluator?.name || null, isPublished: ev.isPublished } : null,
      notes: h.notes.map(n => ({ ...n, kind: n.kind as HoldNoteKind })),
    };
  });
}
