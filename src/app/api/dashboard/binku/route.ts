import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth-guard';
import { getLiveBinku, getShowOnHome, invalidateLiveBinku, toPublicBinkuLook } from '@/lib/binkuTheme';
import { createBinkuLookSchema, checkWindow, zodMessage } from '@/lib/binkuInput';
import { getReminders } from '@/lib/binkuReminders';

export const dynamic = 'force-dynamic';

// GET  /api/dashboard/binku — every Binku look, which one is live, the Show-on-Home switch and the reminder settings.
// POST /api/dashboard/binku — create a look.
export async function GET(request: Request) {
  const { error } = await requireAdmin(request, 'binku');
  if (error) return error;
  try {
    const [rows, live, showOnHome, reminders] = await Promise.all([
      prisma.binkuTheme.findMany({
        orderBy: [{ startsAt: { sort: 'desc', nulls: 'first' } }, { createdAt: 'desc' }],
      }),
      getLiveBinku(),
      getShowOnHome(),
      getReminders(),
    ]);
    return NextResponse.json({
      showOnHome,
      reminders,
      liveId: live.look?.id ?? null,
      looks: rows.map((r) => ({
        ...toPublicBinkuLook(r),
        isActive: r.isActive,
        priority: r.priority,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (e: any) {
    return NextResponse.json({ message: e.message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const { error } = await requireAdmin(request, 'binku');
  if (error) return error;
  try {
    const parsed = createBinkuLookSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ message: zodMessage(parsed.error) }, { status: 400 });
    const d = parsed.data;
    const windowError = checkWindow(d.startsAt, d.endsAt);
    if (windowError) return NextResponse.json({ message: windowError }, { status: 400 });

    const row = await prisma.binkuTheme.create({
      data: { name: d.name, isActive: d.isActive, startsAt: d.startsAt, endsAt: d.endsAt, priority: d.priority, config: d.config },
    });
    invalidateLiveBinku();
    return NextResponse.json({ ...toPublicBinkuLook(row), isActive: row.isActive, priority: row.priority, createdAt: row.createdAt.toISOString() }, { status: 201 });
  } catch (e: any) {
    return NextResponse.json({ message: e.message }, { status: 500 });
  }
}
