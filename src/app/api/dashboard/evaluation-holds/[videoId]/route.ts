import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireRole, requireModule } from '@/lib/auth-guard';
import { HOLD_MANAGER_ROLES, HOLD_MESSAGE_MAX, HOLD_PERMISSION, actorName, loadHeldVideos } from '@/lib/evaluationHold';

// POST /api/dashboard/evaluation-holds/:videoId  { action: 'return', message }
// Message for the evaluator (management discusses held videos in a meeting);
// the hold moves to RETURNED and the evaluator can score again. Giving marks
// is done on Evaluate Content; saving them resolves the hold.
export async function POST(request: Request, { params }: { params: Promise<{ videoId: string }> }) {
  const { error, payload } = requireRole(request, HOLD_MANAGER_ROLES);
  if (error) return error;
  const check = await requireModule(payload, HOLD_PERMISSION, request);
  if ('error' in check && check.error) return check.error;

  try {
    const { videoId } = await params;
    const body = await request.json().catch(() => ({}));
    const action = body?.action;
    const message = typeof body?.message === 'string' ? body.message.trim().slice(0, HOLD_MESSAGE_MAX) : '';
    if (action !== 'return') {
      return NextResponse.json({ message: 'Unknown action' }, { status: 400 });
    }
    if (!message) return NextResponse.json({ message: 'Write a message first' }, { status: 400 });

    const hold = await prisma.evaluationHold.findUnique({ where: { videoId }, select: { id: true, status: true } });
    if (!hold) return NextResponse.json({ message: 'This video is not on hold' }, { status: 404 });

    const author = { authorId: String(payload.id), authorRole: String(payload.role), authorName: await actorName(payload) };

    if (hold.status === 'RESOLVED') {
      return NextResponse.json({ message: 'This video already has marks' }, { status: 409 });
    }
    await prisma.$transaction([
      prisma.evaluationHold.update({ where: { id: hold.id }, data: { status: 'RETURNED' } }),
      prisma.evaluationHoldNote.create({ data: { holdId: hold.id, kind: 'RETURNED', message, ...author } }),
    ]);

    const [row] = await loadHeldVideos({ videoId });
    return NextResponse.json({ row: row ?? null });
  } catch (e: any) {
    console.error('POST evaluation-holds action failed:', e);
    return NextResponse.json({ message: e.message || 'Failed to save' }, { status: 500 });
  }
}
