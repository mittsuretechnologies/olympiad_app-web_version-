import { NextResponse } from 'next/server';
import jwt from 'jsonwebtoken';
import { prisma } from '@/lib/prisma';
import { requireModule } from '@/lib/auth-guard';
import { getJwtSecret } from '@/lib/jwt-secret';
import { evaluatorCanAccessVideo } from '@/lib/evaluatorRegion';
import { HOLD_MESSAGE_MAX, actorName } from '@/lib/evaluationHold';

// POST /api/evaluator/me/hold  { videoId, reason }
// An evaluator who can't decide the marks puts the video on HOLD with a remark.
// Management sees it on dashboard → Evaluator → Held Videos. While it is OPEN,
// evaluators can't score it. Holding a video whose earlier hold was answered
// reopens the same hold.
export async function POST(request: Request) {
  try {
    const auth = request.headers.get('authorization') || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
    if (!token) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });

    let payload: any;
    try { payload = jwt.verify(token, getJwtSecret()); }
    catch { return NextResponse.json({ message: 'Invalid token' }, { status: 401 }); }
    if (payload?.role !== 'EVALUATOR' || !payload?.id) {
      return NextResponse.json({ message: 'Only evaluators can put a video on hold' }, { status: 403 });
    }
    const moduleCheck = await requireModule(payload, 'evaluator.content', request);
    if (moduleCheck.error) return moduleCheck.error;

    const body = await request.json().catch(() => ({}));
    const videoId = typeof body?.videoId === 'string' ? body.videoId : '';
    const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, HOLD_MESSAGE_MAX) : '';
    if (!videoId) return NextResponse.json({ message: 'videoId is required' }, { status: 400 });
    if (!reason) return NextResponse.json({ message: 'Write why you are putting this video on hold' }, { status: 400 });

    const video = await prisma.video.findUnique({
      where: { id: videoId, deletedAt: null },
      select: { id: true, studentId: true, appUserId: true, isEvaluation: true, competitionStage: true, status: true, evaluations: { select: { id: true } } },
    });
    if (!video || (!video.isEvaluation && video.competitionStage !== 'STATE') || video.status !== 'APPROVED') {
      return NextResponse.json({ message: 'Video not found' }, { status: 404 });
    }
    if (!(await evaluatorCanAccessVideo(payload.id, video))) {
      return NextResponse.json({ message: 'This video is not from a school assigned to you' }, { status: 403 });
    }
    if (video.evaluations.length > 0) {
      return NextResponse.json({ message: 'This video already has marks, so it can no longer be put on hold' }, { status: 409 });
    }

    const name = await actorName(payload);
    const author = { authorId: String(payload.id), authorRole: 'EVALUATOR', authorName: name };

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.evaluationHold.findUnique({ where: { videoId }, select: { id: true, status: true } });
      if (existing?.status === 'OPEN') return 'ALREADY' as const;
      const hold = existing
        ? await tx.evaluationHold.update({
            where: { id: existing.id },
            data: { status: 'OPEN', reason, heldById: author.authorId, heldByName: name, resolvedAt: null, resolvedById: null, resolvedByName: null },
          })
        : await tx.evaluationHold.create({
            data: { videoId, reason, heldById: author.authorId, heldByName: name },
          });
      await tx.evaluationHoldNote.create({ data: { holdId: hold.id, kind: 'HOLD', message: reason, ...author } });
      return 'OK' as const;
    });
    if (result === 'ALREADY') {
      return NextResponse.json({ message: 'This video is already on hold' }, { status: 409 });
    }
    return NextResponse.json({ success: true });
  } catch (error: any) {
    if (error?.code === 'P2002') return NextResponse.json({ message: 'This video is already on hold' }, { status: 409 });
    // Hold tables not created yet (manual migration 2026-12-02-evaluation-hold.sql not run).
    if (error?.code === 'P2021') return NextResponse.json({ message: 'Hold is not set up yet. Please contact admin.' }, { status: 503 });
    console.error('POST evaluator/me/hold failed:', error);
    return NextResponse.json({ message: 'Failed to put the video on hold' }, { status: 500 });
  }
}
