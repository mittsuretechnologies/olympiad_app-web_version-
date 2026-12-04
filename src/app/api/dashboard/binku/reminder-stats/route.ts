import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth-guard';

export const dynamic = 'force-dynamic';

// GET /api/dashboard/binku/reminder-stats?days=30&kind=all — which Binku reminders appeared on children's
// phones in the last `days` days and how many brought the child back, counted both in children (each child
// once) and in reminders.
// `kind` narrows the totals and the children list: all | comeback (the come-back messages) | scheduled
// (the scheduled ones, index 50 and up) | m<index> (one message). The per-message list always shows all.
// `q` finds children by username (part of it, any case): it narrows only the children list.
const SCHEDULED_FROM = 50;
const IST = 330 * 60 * 1000; // days and hours are India's
const DAY = 24 * 60 * 60 * 1000;

type Ev = { appUserId: string; messageIndex: number; shownAt: Date; openedAt: Date | null; openedVia: string | null };

// Children reached / came back, and how many reminders worked, in a list of reminders.
function totals(evs: Ev[]) {
  const kids = new Set<string>(), back = new Set<string>();
  let opened = 0, tapped = 0, self = 0;
  for (const e of evs) {
    kids.add(e.appUserId);
    if (e.openedVia) { back.add(e.appUserId); opened++; if (e.openedVia === 'returned') self++; else tapped++; }
  }
  return { children: kids.size, childrenBack: back.size, shown: evs.length, opened, tapped, self };
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const v = [...xs].sort((a, b) => a - b);
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};
// minutes from the reminder to the child coming back
const backIn = (e: Ev) => (e.openedVia && e.openedAt ? Math.max(0, (e.openedAt.getTime() - e.shownAt.getTime()) / 60000) : null);

export async function GET(request: Request) {
  const { error } = await requireAdmin(request, 'binku');
  if (error) return error;
  try {
    const params = new URL(request.url).searchParams;
    const days = Math.min(90, Math.max(1, Number(params.get('days')) || 30));
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const kind = params.get('kind') || 'all';
    const one = /^m\d+$/.test(kind) ? Number(kind.slice(1)) : null;

    const inTime = { shownAt: { gte: since } };
    const where = {
      ...inTime,
      ...(kind === 'comeback' ? { messageIndex: { lt: SCHEDULED_FROM } } : {}),
      ...(kind === 'scheduled' ? { messageIndex: { gte: SCHEDULED_FROM } } : {}),
      ...(one !== null ? { messageIndex: one } : {}),
    };
    const back = { openedVia: { not: null } };
    const E = prisma.binkuReminderEvent;

    const q = (params.get('q') || '').trim().slice(0, 60);
    const found = q
      ? (await prisma.appUser.findMany({ where: { userId: { contains: q, mode: 'insensitive' } }, select: { id: true }, take: 2000 })).map((u) => u.id)
      : null;
    const listWhere = found ? { ...where, appUserId: { in: found } } : where;

    const [shown, byVia, reached, reachedBack, byChild, matched, perMessage, perMessageBack, msgChildren, msgChildrenBack, titles] =
      await Promise.all([
        E.count({ where }),
        E.groupBy({ by: ['openedVia'], where, _count: { _all: true } }),
        E.groupBy({ by: ['appUserId'], where }),
        E.groupBy({ by: ['appUserId'], where: { ...where, ...back } }),
        E.groupBy({
          by: ['appUserId'], where: listWhere, _count: { _all: true }, _max: { shownAt: true },
          orderBy: { _max: { shownAt: 'desc' } }, take: 100,
        }),
        found ? E.groupBy({ by: ['appUserId'], where: listWhere }) : Promise.resolve(null),
        E.groupBy({ by: ['messageIndex'], where: inTime, _count: { _all: true } }),
        E.groupBy({ by: ['messageIndex'], where: { ...inTime, ...back }, _count: { _all: true } }),
        E.groupBy({ by: ['messageIndex', 'appUserId'], where: inTime }),
        E.groupBy({ by: ['messageIndex', 'appUserId'], where: { ...inTime, ...back } }),
        // each message's newest wording (what the dashboard shows for it)
        E.findMany({ where: inTime, distinct: ['messageIndex'], orderBy: { shownAt: 'desc' }, select: { messageIndex: true, title: true } }),
      ]);

    // Everything in this period and the one before it (same length), for the chart, the best hours,
    // how fast children come back, who never did, and the change since the period before.
    const sel = { appUserId: true, messageIndex: true, shownAt: true, openedAt: true, openedVia: true } as const;
    const rest = { ...where, shownAt: undefined };
    const [evs, prevEvs]: [Ev[], Ev[]] = await Promise.all([
      E.findMany({ where, select: sel, take: 50000 }),
      E.findMany({ where: { ...rest, shownAt: { gte: new Date(since.getTime() - days * DAY), lt: since } }, select: sel, take: 50000 }),
    ]);

    const byDay = new Map<string, Ev[]>();
    for (let t = since.getTime(); t <= Date.now() + DAY; t += DAY) byDay.set(new Date(t + IST).toISOString().slice(0, 10), []);
    const byHour: Ev[][] = Array.from({ length: 24 }, () => []);
    const perKid = new Map<string, { shown: number; opened: number; last: Date }>();
    const minsOf = new Map<number, number[]>();
    for (const e of evs) {
      const local = new Date(e.shownAt.getTime() + IST);
      const d = local.toISOString().slice(0, 10);
      if (byDay.has(d)) byDay.get(d)!.push(e);
      byHour[local.getUTCHours()].push(e);
      const k = perKid.get(e.appUserId) ?? { shown: 0, opened: 0, last: e.shownAt };
      k.shown++;
      if (e.openedVia) k.opened++;
      if (e.shownAt > k.last) k.last = e.shownAt;
      perKid.set(e.appUserId, k);
      const m = backIn(e);
      if (m !== null) minsOf.set(e.messageIndex, [...(minsOf.get(e.messageIndex) ?? []), m]);
    }
    // children who got 2+ reminders and never came back after any of them
    const neverIds = [...perKid.entries()]
      .filter(([id, k]) => k.shown >= 2 && k.opened === 0 && (!found || found.includes(id)))
      .sort((a, b) => b[1].shown - a[1].shown || b[1].last.getTime() - a[1].last.getTime());

    // each listed child's latest reminders (up to 10 each) and how many brought them back
    const childIds = byChild.map((c) => c.appUserId);
    const [childEvents, openedByChild, users] = childIds.length || neverIds.length
      ? await Promise.all([
        E.findMany({ where: { ...where, appUserId: { in: childIds } }, orderBy: { shownAt: 'desc' }, take: 1000 }),
        E.groupBy({ by: ['appUserId'], where: { ...where, ...back, appUserId: { in: childIds } }, _count: { _all: true } }),
        prisma.appUser.findMany({ where: { id: { in: [...childIds, ...neverIds.slice(0, 100).map(([id]) => id)] } }, select: { id: true, userId: true } }),
      ])
      : [[], [], []];
    const eventsOf = new Map<string, typeof childEvents>();
    for (const e of childEvents) {
      const list = eventsOf.get(e.appUserId) ?? [];
      if (list.length < 10) list.push(e);
      eventsOf.set(e.appUserId, list);
    }
    const childOpened = new Map(openedByChild.map((c) => [c.appUserId, c._count._all]));
    const usernames = new Map(users.map((u) => [u.id, u.userId]));

    const via = Object.fromEntries(byVia.map((v) => [v.openedVia ?? 'none', v._count._all]));
    const count = (rows: { messageIndex: number }[]) => rows.reduce((m, r) => m.set(r.messageIndex, (m.get(r.messageIndex) ?? 0) + 1), new Map<number, number>());
    const shownOf = new Map(perMessage.map((m) => [m.messageIndex, m._count._all]));
    const openedOf = new Map(perMessageBack.map((m) => [m.messageIndex, m._count._all]));
    const kidsOf = count(msgChildren);
    const kidsBackOf = count(msgChildrenBack);
    const titleOf = new Map(titles.map((t) => [t.messageIndex, t.title]));

    const event = (r: (typeof childEvents)[number]) => ({
      id: r.id,
      index: r.messageIndex,
      title: r.title,
      shownAt: r.shownAt.toISOString(),
      openedAt: r.openedAt?.toISOString() ?? null,
      openedVia: r.openedVia,
    });

    return NextResponse.json({
      days,
      kind,
      children: reached.length,        // children who saw at least one reminder
      childrenBack: reachedBack.length, // of them, came back after one
      shown,                           // reminders shown (a child can get several)
      opened: shown - (via.none ?? 0),
      via: { tap: via.tap ?? 0, rhymes: via.rhymes ?? 0, repeat: via.repeat ?? 0, returned: via.returned ?? 0 },
      messages: [...shownOf.keys()].sort((a, b) => a - b).map((index) => ({
        index,
        title: titleOf.get(index) ?? null,
        scheduled: index >= SCHEDULED_FROM,
        shown: shownOf.get(index) ?? 0,
        opened: openedOf.get(index) ?? 0,
        children: kidsOf.get(index) ?? 0,
        childrenBack: kidsBackOf.get(index) ?? 0,
      })),
      list: byChild.map((c) => ({
        id: c.appUserId,
        child: usernames.get(c.appUserId) ?? 'Unknown',
        shown: c._count._all,
        opened: childOpened.get(c.appUserId) ?? 0,
        lastShownAt: c._max.shownAt?.toISOString() ?? null,
        events: (eventsOf.get(c.appUserId) ?? []).map(event),
      })),
      q,
      matched: matched ? matched.length : reached.length, // children in the list before the 100 cut
      more: Math.max(0, (matched ? matched.length : reached.length) - byChild.length),
      daily: [...byDay.entries()].map(([date, l]) => ({ date, ...totals(l) })),
      hours: byHour.map((l, hour) => ({ hour, ...totals(l) })),
      backMinutes: median(evs.map(backIn).filter((m): m is number => m !== null)),
      backMinutesOf: Object.fromEntries([...minsOf.entries()].map(([i, m]) => [i, median(m)])),
      previous: totals(prevEvs),
      never: neverIds.slice(0, 100).map(([id, k]) => ({ id, child: usernames.get(id) ?? 'Unknown', shown: k.shown, lastShownAt: k.last.toISOString() })),
      neverCount: neverIds.length,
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
