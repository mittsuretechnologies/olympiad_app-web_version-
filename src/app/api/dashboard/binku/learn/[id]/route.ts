import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth-guard';
import { zodMessage } from '@/lib/binkuInput';
import { cardsOf, learnError, notReady, toPublicTopic, updateTopicSchema } from '@/lib/binkuLearn';

export const dynamic = 'force-dynamic';

// PATCH  /api/dashboard/binku/learn/[id] — change a topic. Alphabets and Counting (inside the app): only
//        their title, colours, being shown and "Coming soon!".
// DELETE /api/dashboard/binku/learn/[id] — remove a topic (Alphabets and Counting can only be hidden).
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { error } = await requireAdmin(request, 'binku');
  if (error) return error;
  const { id } = await params;
  try {
    const parsed = updateTopicSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ message: zodMessage(parsed.error) }, { status: 400 });
    const before = await prisma.binkuLearnTopic.findUnique({ where: { id } });
    if (!before) return NextResponse.json({ message: 'Topic not found' }, { status: 404 });
    const data = { ...parsed.data };
    if (before.builtin) {
      delete data.imageUrl;
      delete data.audioUrl;
      delete data.durationSec;
      delete data.cards;
    }
    const after = {
      builtin: before.builtin,
      audioUrl: data.audioUrl !== undefined ? data.audioUrl : before.audioUrl,
      cards: data.cards ?? cardsOf(before.cards),
    };
    const shown = data.isActive ?? before.isActive;
    const soon = data.comingSoon ?? before.comingSoon;
    const missing = notReady(after);
    if (shown && !soon && missing) {
      return NextResponse.json({ message: `${missing} — or save it as “Coming soon!” for now` }, { status: 400 });
    }
    const row = await prisma.binkuLearnTopic.update({ where: { id }, data });
    return NextResponse.json(toPublicTopic(row));
  } catch (e) {
    const { message, status } = learnError(e);
    return NextResponse.json({ message }, { status });
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { error } = await requireAdmin(request, 'binku');
  if (error) return error;
  const { id } = await params;
  try {
    const row = await prisma.binkuLearnTopic.findUnique({ where: { id }, select: { builtin: true } });
    if (!row) return NextResponse.json({ message: 'Topic not found' }, { status: 404 });
    if (row.builtin) return NextResponse.json({ message: 'This topic is inside the app: hide it instead' }, { status: 400 });
    await prisma.binkuLearnTopic.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    const { message, status } = learnError(e);
    return NextResponse.json({ message }, { status });
  }
}
