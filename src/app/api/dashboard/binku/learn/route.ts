import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth-guard';
import { zodMessage } from '@/lib/binkuInput';
import { MAX_TOPICS, createTopicSchema, lastTopicPlace, learnError, notReady, toPublicTopic, topicOrder } from '@/lib/binkuLearn';

export const dynamic = 'force-dynamic';

// GET  /api/dashboard/binku/learn — every Learn with Me topic (hidden ones too), in order.
// POST /api/dashboard/binku/learn — add a topic, at the end.
export async function GET(request: Request) {
  const { error } = await requireAdmin(request, 'binku');
  if (error) return error;
  try {
    const rows = await prisma.binkuLearnTopic.findMany({ orderBy: topicOrder });
    return NextResponse.json({ topics: rows.map(toPublicTopic) });
  } catch (e) {
    const { message, status } = learnError(e);
    return NextResponse.json({ message }, { status });
  }
}

export async function POST(request: Request) {
  const { error } = await requireAdmin(request, 'binku');
  if (error) return error;
  try {
    const parsed = createTopicSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ message: zodMessage(parsed.error) }, { status: 400 });
    const data = parsed.data;
    // shown to children only when finished (or as "Coming soon!")
    const missing = notReady(data);
    if (data.isActive && !data.comingSoon && missing) {
      return NextResponse.json({ message: `${missing} — or save it as “Coming soon!” for now` }, { status: 400 });
    }
    if ((await prisma.binkuLearnTopic.count()) >= MAX_TOPICS) {
      return NextResponse.json({ message: `At most ${MAX_TOPICS} topics — remove an old one first` }, { status: 400 });
    }
    const row = await prisma.binkuLearnTopic.create({ data: { ...data, sortOrder: await lastTopicPlace() } });
    return NextResponse.json(toPublicTopic(row), { status: 201 });
  } catch (e) {
    const { message, status } = learnError(e);
    return NextResponse.json({ message }, { status });
  }
}
