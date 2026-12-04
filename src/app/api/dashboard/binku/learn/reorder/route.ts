import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth-guard';
import { zodMessage } from '@/lib/binkuInput';
import { learnError, reorderTopicsSchema } from '@/lib/binkuLearn';

export const dynamic = 'force-dynamic';

// POST /api/dashboard/binku/learn/reorder — { ids }: the topics in this order.
export async function POST(request: Request) {
  const { error } = await requireAdmin(request, 'binku');
  if (error) return error;
  try {
    const parsed = reorderTopicsSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ message: zodMessage(parsed.error) }, { status: 400 });
    await prisma.$transaction(parsed.data.ids.map((id, i) => prisma.binkuLearnTopic.updateMany({ where: { id }, data: { sortOrder: (i + 1) * 10 } })));
    return NextResponse.json({ ok: true });
  } catch (e) {
    const { message, status } = learnError(e);
    return NextResponse.json({ message }, { status });
  }
}
