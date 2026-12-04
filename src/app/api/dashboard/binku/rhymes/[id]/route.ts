import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth-guard';
import { zodMessage } from '@/lib/binkuInput';
import { lastPlace, rhymeError, toPublicRhyme, updateRhymeSchema } from '@/lib/binkuRhymes';

export const dynamic = 'force-dynamic';

// PATCH  /api/dashboard/binku/rhymes/[id] — change a rhyme (title, list, icon, colour, recording, shown or hidden).
// DELETE /api/dashboard/binku/rhymes/[id] — remove an uploaded rhyme (the app's own can only be hidden).
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { error } = await requireAdmin(request, 'binku');
  if (error) return error;
  const { id } = await params;
  try {
    const parsed = updateRhymeSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ message: zodMessage(parsed.error) }, { status: 400 });
    const before = await prisma.binkuRhyme.findUnique({ where: { id } });
    if (!before) return NextResponse.json({ message: 'Rhyme not found' }, { status: 404 });
    const data: Record<string, unknown> = { ...parsed.data };
    // an uploaded rhyme always keeps a recording (a built-in one falls back to the app's own)
    if (data.audioUrl === null && !before.builtin) delete data.audioUrl;
    // moved to the other list: at its end
    if (data.language && data.language !== before.language) data.sortOrder = await lastPlace(data.language as string);
    const row = await prisma.binkuRhyme.update({ where: { id }, data });
    return NextResponse.json(toPublicRhyme(row));
  } catch (e) {
    const { message, status } = rhymeError(e);
    return NextResponse.json({ message }, { status });
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { error } = await requireAdmin(request, 'binku');
  if (error) return error;
  const { id } = await params;
  try {
    const row = await prisma.binkuRhyme.findUnique({ where: { id }, select: { builtin: true } });
    if (!row) return NextResponse.json({ message: 'Rhyme not found' }, { status: 404 });
    if (row.builtin) {
      return NextResponse.json({ message: "This rhyme is inside the app: hide it instead" }, { status: 400 });
    }
    await prisma.binkuRhyme.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    const { message, status } = rhymeError(e);
    return NextResponse.json({ message }, { status });
  }
}
