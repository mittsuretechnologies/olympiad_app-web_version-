import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth-guard';
import { zodMessage } from '@/lib/binkuInput';
import { reorderSchema, rhymeError } from '@/lib/binkuRhymes';

export const dynamic = 'force-dynamic';

// POST /api/dashboard/binku/rhymes/reorder — { language, ids }: that list in this order.
export async function POST(request: Request) {
  const { error } = await requireAdmin(request, 'binku');
  if (error) return error;
  try {
    const parsed = reorderSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ message: zodMessage(parsed.error) }, { status: 400 });
    const { language, ids } = parsed.data;
    await prisma.$transaction(
      ids.map((id, i) => prisma.binkuRhyme.updateMany({ where: { id, language }, data: { sortOrder: (i + 1) * 10 } })),
    );
    return NextResponse.json({ ok: true });
  } catch (e) {
    const { message, status } = rhymeError(e);
    return NextResponse.json({ message }, { status });
  }
}
