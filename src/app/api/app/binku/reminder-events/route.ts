import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { rateLimited, requireAppUser } from '@/lib/coins/appAuth';

export const dynamic = 'force-dynamic';

// POST /api/app/binku/reminder-events — from the Mittmee app (Components/binku/reminders): Binku
// reminders that appeared on this child's phone, and how the child came back. The phone shows the
// reminders by itself, so it reports them the next time the app opens (for Dashboard → Binku → Reminders).
//
// Resends are harmless: (appUserId, shownAt, messageIndex) is unique, a known reminder only gains its
// "opened" part, and a tap or button beats a plain "returned".

const MAX_AGE_MS = 31 * 24 * 60 * 60 * 1000;
const VIAS = ['tap', 'rhymes', 'repeat', 'returned'] as const;

const eventSchema = z.object({
  index: z.number().int().min(0).max(99), // 0-4: come-back reminders, 50+: one-time scheduled messages
  title: z.string().trim().max(120).default(''),
  shownAt: z.string().datetime({ offset: true }),
  openedAt: z.string().datetime({ offset: true }).nullable().optional(),
  openedVia: z.enum(VIAS).nullable().optional(),
});
const bodySchema = z.object({ events: z.array(eventSchema).max(30) });

export async function POST(request: Request) {
  const { userId, error } = requireAppUser(request);
  if (error) return error;
  if (rateLimited(`binku-reminders:${userId}`, 20, 60_000)) {
    return NextResponse.json({ message: 'Too many requests' }, { status: 429 });
  }
  try {
    const parsed = bodySchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ message: 'Invalid request' }, { status: 400 });
    const now = Date.now();
    let accepted = 0;
    for (const e of parsed.data.events) {
      const shownAt = new Date(e.shownAt);
      // a time that can't be right (far past or future) is dropped, but still counts as accepted
      if (Math.abs(now - shownAt.getTime()) > MAX_AGE_MS) {
        accepted++;
        continue;
      }
      const opened = e.openedAt && e.openedVia ? { openedAt: new Date(e.openedAt), openedVia: e.openedVia } : null;
      const key = { appUserId_shownAt_messageIndex: { appUserId: userId, shownAt, messageIndex: e.index } };
      const existing = await prisma.binkuReminderEvent.findUnique({ where: key });
      if (!existing) {
        await prisma.binkuReminderEvent.create({
          data: { appUserId: userId, messageIndex: e.index, title: e.title, shownAt, ...(opened ?? {}) },
        });
      } else {
        const data: { title?: string; openedAt?: Date; openedVia?: string } = {};
        // a tap can be reported before the reminder itself (which carries its title)
        if (!existing.title && e.title) data.title = e.title;
        if (opened && (!existing.openedVia || (existing.openedVia === 'returned' && opened.openedVia !== 'returned'))) {
          Object.assign(data, opened);
        }
        if (Object.keys(data).length) await prisma.binkuReminderEvent.update({ where: key, data });
      }
      accepted++;
    }
    return NextResponse.json({ accepted });
  } catch (e: any) {
    // table not created yet on this server: the phone keeps its reports and sends them later
    if (e?.code === 'P2021') return NextResponse.json({ message: 'Not ready' }, { status: 503 });
    console.error('POST /api/app/binku/reminder-events failed:', e);
    return NextResponse.json({ message: 'Unavailable' }, { status: 500 });
  }
}
