import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth-guard';
import { invalidateLiveBinku, toPublicBinkuLook } from '@/lib/binkuTheme';
import { updateBinkuLookSchema, checkWindow, zodMessage } from '@/lib/binkuInput';

export const dynamic = 'force-dynamic';

// PATCH  /api/dashboard/binku/[id] — edit a Binku look (any subset of its fields).
// DELETE /api/dashboard/binku/[id] — remove it; Binku falls back to the next live look or his built-in one.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { error } = await requireAdmin(request, 'binku');
  if (error) return error;
  try {
    const { id } = await params;
    const parsed = updateBinkuLookSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ message: zodMessage(parsed.error) }, { status: 400 });
    const d = parsed.data;

    const existing = await prisma.binkuTheme.findUnique({ where: { id }, select: { startsAt: true, endsAt: true } });
    if (!existing) return NextResponse.json({ message: 'Binku look not found' }, { status: 404 });
    const windowError = checkWindow(
      d.startsAt !== undefined ? d.startsAt : existing.startsAt,
      d.endsAt !== undefined ? d.endsAt : existing.endsAt,
    );
    if (windowError) return NextResponse.json({ message: windowError }, { status: 400 });

    const row = await prisma.binkuTheme.update({ where: { id }, data: d });
    invalidateLiveBinku();
    return NextResponse.json({ ...toPublicBinkuLook(row), isActive: row.isActive, priority: row.priority, createdAt: row.createdAt.toISOString() });
  } catch (e: any) {
    return NextResponse.json({ message: e.message }, { status: 500 });
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { error } = await requireAdmin(request, 'binku');
  if (error) return error;
  try {
    const { id } = await params;
    await prisma.binkuTheme.delete({ where: { id } });
    invalidateLiveBinku();
    return NextResponse.json({ success: true });
  } catch (e: any) {
    return NextResponse.json({ message: e.message }, { status: 500 });
  }
}
