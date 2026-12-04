import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth-guard';

export const dynamic = 'force-dynamic';

// GET /api/dashboard/binku/reminder-stats?days=30 — which Binku reminders appeared on children's
// phones in the last `days` days and how many brought the child back: totals, per message, and the
// most recent ones with the child's username.
export async function GET(request: Request) {
  const { error } = await requireAdmin(request, 'binku');
  if (error) return error;
  try {
    const days = Math.min(90, Math.max(1, Number(new URL(request.url).searchParams.get('days')) || 30));
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const where = { shownAt: { gte: since } };

    const [shown, byVia, byMessage, openedByMessage, recent] = await Promise.all([
      prisma.binkuReminderEvent.count({ where }),
      prisma.binkuReminderEvent.groupBy({ by: ['openedVia'], where, _count: { _all: true } }),
      prisma.binkuReminderEvent.groupBy({ by: ['messageIndex'], where, _count: { _all: true } }),
      prisma.binkuReminderEvent.groupBy({ by: ['messageIndex'], where: { ...where, openedVia: { not: null } }, _count: { _all: true } }),
      prisma.binkuReminderEvent.findMany({ where, orderBy: { shownAt: 'desc' }, take: 50 }),
    ]);

    const users = await prisma.appUser.findMany({
      where: { id: { in: [...new Set(recent.map((r) => r.appUserId))] } },
      select: { id: true, userId: true },
    });
    const usernames = new Map(users.map((u) => [u.id, u.userId]));
    const via = Object.fromEntries(byVia.map((v) => [v.openedVia ?? 'none', v._count._all]));
    const opened = shown - (via.none ?? 0);
    const openedOf = new Map(openedByMessage.map((m) => [m.messageIndex, m._count._all]));

    return NextResponse.json({
      days,
      shown,
      opened,
      via: { tap: via.tap ?? 0, rhymes: via.rhymes ?? 0, repeat: via.repeat ?? 0, returned: via.returned ?? 0 },
      messages: byMessage
        .map((m) => ({ index: m.messageIndex, shown: m._count._all, opened: openedOf.get(m.messageIndex) ?? 0 }))
        .sort((a, b) => a.index - b.index),
      recent: recent.map((r) => ({
        id: r.id,
        child: usernames.get(r.appUserId) ?? 'Unknown',
        index: r.messageIndex,
        title: r.title,
        shownAt: r.shownAt.toISOString(),
        openedAt: r.openedAt?.toISOString() ?? null,
        openedVia: r.openedVia,
      })),
    });
  } catch (e: any) {
    // The table comes from prisma/manual-migrations/2026-11-24-binku-reminder-events.sql
    if (e?.code === 'P2021') {
      return NextResponse.json(
        { message: 'Sent reminders are not set up on this server yet: run 2026-11-24-binku-reminder-events.sql' },
        { status: 503 },
      );
    }
    return NextResponse.json({ message: e.message }, { status: 500 });
  }
}
