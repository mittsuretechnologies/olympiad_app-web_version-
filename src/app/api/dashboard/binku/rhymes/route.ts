import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth-guard';
import { zodMessage } from '@/lib/binkuInput';
import { MAX_RHYMES, createRhymeSchema, lastPlace, rhymeError, rhymeOrder, toPublicRhyme } from '@/lib/binkuRhymes';

export const dynamic = 'force-dynamic';

// GET  /api/dashboard/binku/rhymes — every rhyme (both lists, hidden ones too), in order.
// POST /api/dashboard/binku/rhymes — add a rhyme (its recording uploaded first: ./upload), at the end of its list.
export async function GET(request: Request) {
  const { error } = await requireAdmin(request, 'binku');
  if (error) return error;
  try {
    const rows = await prisma.binkuRhyme.findMany({ orderBy: rhymeOrder });
    return NextResponse.json({ rhymes: rows.map(toPublicRhyme) });
  } catch (e) {
    const { message, status } = rhymeError(e);
    return NextResponse.json({ message }, { status });
  }
}

export async function POST(request: Request) {
  const { error } = await requireAdmin(request, 'binku');
  if (error) return error;
  try {
    const parsed = createRhymeSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ message: zodMessage(parsed.error) }, { status: 400 });
    if ((await prisma.binkuRhyme.count()) >= MAX_RHYMES) {
      return NextResponse.json({ message: `At most ${MAX_RHYMES} rhymes — remove an old one first` }, { status: 400 });
    }
    const row = await prisma.binkuRhyme.create({ data: { ...parsed.data, sortOrder: await lastPlace(parsed.data.language) } });
    return NextResponse.json(toPublicRhyme(row), { status: 201 });
  } catch (e) {
    const { message, status } = rhymeError(e);
    return NextResponse.json({ message }, { status });
  }
}
