import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireRole, requireModule } from '@/lib/auth-guard';
import { loadRejectedFollowUps, loadStudentOtherVideos } from '@/lib/rejectedFollowUpData';
import { REMARK_MAX, isCloseOutcome, isContactResult } from '@/lib/rejectedFollowUp';

// GET  /api/dashboard/rejected-follow-ups/:videoId → { row, notes, otherVideos }
//   otherVideos: the same student's other Olympiad videos, any status.
// POST /api/dashboard/rejected-follow-ups/:videoId
//   { action: 'log',    contactResult?, remark?, nextFollowUpAt?: 'YYYY-MM-DD' }
//   { action: 'close',  outcome, remark? }
//   { action: 'reopen', remark? }
// Every action adds a line to the follow-up's timeline, with who did it.

const PERMISSION = 'moderation.rejectedFollowUp';
const ROLES = ['SUPERADMIN', 'MASTER_ADMIN', 'MODERATOR'];

async function guard(request: Request) {
  const { error, payload } = requireRole(request, ROLES);
  if (error) return { error };
  const check = await requireModule(payload, PERMISSION, request);
  if ('error' in check && check.error) return { error: check.error };
  return { payload };
}

async function notesFor(videoId: string) {
  const f = await prisma.rejectedVideoFollowUp.findUnique({
    where: { videoId },
    select: {
      notes: {
        orderBy: { createdAt: 'desc' },
        select: { id: true, kind: true, contactResult: true, remark: true, authorName: true, authorRole: true, createdAt: true },
      },
    },
  });
  return f?.notes ?? [];
}

export async function GET(request: Request, { params }: { params: Promise<{ videoId: string }> }) {
  const { error } = await guard(request);
  if (error) return error;
  const { videoId } = await params;
  try {
    const [rows, notes, otherVideos] = await Promise.all([loadRejectedFollowUps([videoId]), notesFor(videoId), loadStudentOtherVideos(videoId)]);
    if (!rows[0]) {
      return NextResponse.json({ message: 'This video is no longer a rejected Olympiad video.' }, { status: 404 });
    }
    return NextResponse.json({ row: rows[0], notes, otherVideos });
  } catch (e: any) {
    return NextResponse.json({ message: e.message }, { status: 500 });
  }
}

function parseDay(s: unknown): Date | null | 'invalid' {
  if (s === undefined || s === null || s === '') return null;
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return 'invalid';
  const d = new Date(`${s}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? 'invalid' : d;
}

export async function POST(request: Request, { params }: { params: Promise<{ videoId: string }> }) {
  const { error, payload } = await guard(request);
  if (error) return error;
  const { videoId } = await params;

  try {
    const body = await request.json().catch(() => ({}));
    const action = body?.action;
    const remark = typeof body?.remark === 'string' ? body.remark.trim().slice(0, REMARK_MAX) || null : null;
    const author = { authorId: String(payload.id), authorRole: String(payload.role), authorName: payload.name || payload.email || null };
    const now = new Date();

    const video = await prisma.video.findUnique({
      where: { id: videoId },
      select: { isEvaluation: true, status: true, deletedAt: true },
    });
    if (!video || !video.isEvaluation || video.deletedAt) {
      return NextResponse.json({ message: 'Rejected Olympiad video not found.' }, { status: 404 });
    }

    if (action === 'log') {
      const contactResult = body?.contactResult || null;
      if (contactResult !== null && !isContactResult(contactResult)) {
        return NextResponse.json({ message: 'Unknown call result.' }, { status: 400 });
      }
      if (!contactResult && !remark) {
        return NextResponse.json({ message: 'Pick a call result or write a remark.' }, { status: 400 });
      }
      const next = parseDay(body?.nextFollowUpAt);
      if (next === 'invalid') return NextResponse.json({ message: 'Invalid follow-up date.' }, { status: 400 });
      if (video.status !== 'REJECTED') {
        return NextResponse.json({ message: 'This video is no longer rejected, so there is nothing to follow up.' }, { status: 409 });
      }

      const result = await prisma.$transaction(async (tx) => {
        const f = await tx.rejectedVideoFollowUp.upsert({
          where: { videoId }, create: { videoId }, update: {}, select: { id: true, status: true },
        });
        if (f.status === 'CLOSED') return 'CLOSED' as const;
        await tx.rejectedVideoFollowUpNote.create({
          data: { followUpId: f.id, kind: contactResult ? 'CONTACT' : 'NOTE', contactResult, remark, ...author },
        });
        await tx.rejectedVideoFollowUp.update({
          where: { id: f.id },
          data: contactResult
            ? { attempts: { increment: 1 }, lastContactAt: now, lastContactResult: contactResult, nextFollowUpAt: next }
            : (next ? { nextFollowUpAt: next } : {}),
        });
        return 'OK' as const;
      });
      if (result === 'CLOSED') {
        return NextResponse.json({ message: 'This follow-up is closed. Reopen it to log more.' }, { status: 409 });
      }
    } else if (action === 'close') {
      const outcome = body?.outcome;
      if (!isCloseOutcome(outcome)) return NextResponse.json({ message: 'Pick how it ended.' }, { status: 400 });
      const result = await prisma.$transaction(async (tx) => {
        const f = await tx.rejectedVideoFollowUp.upsert({
          where: { videoId }, create: { videoId }, update: {}, select: { id: true, status: true },
        });
        if (f.status === 'CLOSED') return 'ALREADY' as const;
        await tx.rejectedVideoFollowUp.update({
          where: { id: f.id },
          data: { status: 'CLOSED', closeOutcome: outcome, closedAt: now, closedById: author.authorId, closedByName: author.authorName, nextFollowUpAt: null },
        });
        await tx.rejectedVideoFollowUpNote.create({
          data: { followUpId: f.id, kind: 'CLOSED', contactResult: outcome, remark, ...author },
        });
        return 'OK' as const;
      });
      if (result === 'ALREADY') return NextResponse.json({ message: 'Someone has already closed this follow-up.' }, { status: 409 });
    } else if (action === 'reopen') {
      const result = await prisma.$transaction(async (tx) => {
        const { count } = await tx.rejectedVideoFollowUp.updateMany({
          where: { videoId, status: 'CLOSED' },
          data: { status: 'OPEN', closeOutcome: null, closedAt: null, closedById: null, closedByName: null },
        });
        if (count === 0) return 'NOT_CLOSED' as const;
        const f = await tx.rejectedVideoFollowUp.findUnique({ where: { videoId }, select: { id: true } });
        await tx.rejectedVideoFollowUpNote.create({ data: { followUpId: f!.id, kind: 'REOPENED', remark, ...author } });
        return 'OK' as const;
      });
      if (result === 'NOT_CLOSED') return NextResponse.json({ message: 'This follow-up is not closed.' }, { status: 409 });
    } else {
      return NextResponse.json({ message: 'Unknown action.' }, { status: 400 });
    }

    const [rows, notes, otherVideos] = await Promise.all([loadRejectedFollowUps([videoId]), notesFor(videoId), loadStudentOtherVideos(videoId)]);
    return NextResponse.json({ row: rows[0] ?? null, notes, otherVideos });
  } catch (e: any) {
    console.error('Rejected follow-up action error:', e);
    return NextResponse.json({ message: e.message }, { status: 500 });
  }
}
