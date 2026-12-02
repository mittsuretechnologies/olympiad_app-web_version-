import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth-guard';
import { recordAccessLog } from '@/lib/audit-log';
import { parseReportRange, rangeDays } from '@/lib/report-range';
import { screenInfo, type SectionKey } from '@/lib/app-screens';
import { accountKindOf, schoolAccountDetails, SCHOOL_ACCOUNT_SELECT, USAGE_KINDS, type UsageKind } from '@/lib/account-kind';

// GET /api/dashboard/app-tabs?days=1|7|30|90  or  ?from=YYYY-MM-DD&to=YYYY-MM-DD
//  &kind=OLYMPIAD|GENERAL|OLYMPIAD_SCHOOL|GENERAL_SCHOOL|GUEST — only that
//  account type (every figure); without it, everyone. `kinds` always compares
//  all the types, whatever the filter.
// Reports → App Tab Activity: which parts of the app people use and for how
// long, from AppScreenVisit (screen visits sent by the app's usage tracker
// with each usage session). India time; a visit counts on the day it began.
//
// "Time" is active time (touching the screen, or a video playing), as in
// Reports → User Activity; idle time (app open, nobody using it) is returned
// beside it. "People" = distinct accounts, plus distinct devices for guests.
// "Opens" = app sessions (each time the app comes to the foreground).
//
// Screen time only exists for app versions with screen tracking; `coverage`
// says how many of the period's app opens carried it.
//
// The opening splash ('Launch') is left out of every figure: everyone passes
// through it on each start, so it says nothing about what people use.

const n = (v: unknown) => Number(v ?? 0);

type Agg = { people: Set<string>; accounts: Set<string>; sessions: Set<string>; visits: number; activeMs: number; idleMs: number };
const newAgg = (): Agg => ({ people: new Set(), accounts: new Set(), sessions: new Set(), visits: 0, activeMs: 0, idleMs: 0 });
const out = (a: Agg) => ({
  people: a.people.size, accounts: a.accounts.size, sessions: a.sessions.size,
  visits: a.visits, activeMs: a.activeMs, idleMs: a.idleMs,
});

export async function GET(request: Request) {
  const { error, payload } = await requireAdmin(request, 'reports.app-tabs');
  if (error) return error;

  const sp = new URL(request.url).searchParams;
  const kindParam = sp.get('kind');
  const kind = USAGE_KINDS.find(k => k === kindParam) ?? null;
  if (kindParam && !kind) return NextResponse.json({ message: 'Unknown account type' }, { status: 400 });
  const range = parseReportRange(sp);
  if ('error' in range) return NextResponse.json({ message: range.error }, { status: 400 });
  const { from, to } = range;

  try {
    const [allRows, transitions, exits, coverage] = await Promise.all([
      // One row per (session, screen).
      prisma.$queryRaw<{
        deviceId: string; sessionId: string; appUserId: string | null; screen: string;
        visits: number; active: number; idle: number; last: Date; day: string;
      }[]>`
        SELECT "deviceId", "sessionId", "appUserId", "screen",
               COUNT(*)::int AS visits,
               COALESCE(SUM("activeMs"), 0)::float8 AS active,
               COALESCE(SUM("idleMs"), 0)::float8 AS idle,
               MAX("enteredAt") AS last,
               to_char((MIN("enteredAt") AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day
        FROM "public"."AppScreenVisit"
        WHERE "enteredAt" >= ${from} AND "enteredAt" < ${to} AND "screen" <> 'Launch'
        GROUP BY 1, 2, 3, 4`,
      // Screen → next screen, within a session.
      prisma.$queryRaw<{ appUserId: string | null; prev: string; screen: string; count: number }[]>`
        SELECT "appUserId", prev, "screen", COUNT(*)::int AS count
        FROM (
          SELECT "appUserId", "screen", LAG("screen") OVER (PARTITION BY "deviceId", "sessionId" ORDER BY "seq") AS prev
          FROM "public"."AppScreenVisit"
          WHERE "enteredAt" >= ${from} AND "enteredAt" < ${to} AND "screen" <> 'Launch'
        ) t
        WHERE prev IS NOT NULL
        GROUP BY 1, 2, 3`,
      // The screen each session ended on (where people leave the app from).
      prisma.$queryRaw<{ appUserId: string | null; screen: string; count: number }[]>`
        SELECT "appUserId", "screen", COUNT(*)::int AS count
        FROM (
          SELECT DISTINCT ON ("deviceId", "sessionId") "appUserId", "screen"
          FROM "public"."AppScreenVisit"
          WHERE "enteredAt" >= ${from} AND "enteredAt" < ${to} AND "screen" <> 'Launch'
          ORDER BY "deviceId", "sessionId", "seq" DESC
        ) t
        GROUP BY 1, 2`,
      prisma.$queryRaw<{ appUserId: string | null; total: number; tracked: number }[]>`
        SELECT s."appUserId", COUNT(*)::int AS total,
               COUNT(*) FILTER (WHERE EXISTS (
                 SELECT 1 FROM "public"."AppScreenVisit" v
                 WHERE v."deviceId" = s."deviceId" AND v."sessionId" = s."sessionId"
               ))::int AS tracked
        FROM "public"."AppUsageSession" s
        WHERE s."startedAt" >= ${from} AND s."startedAt" < ${to}
        GROUP BY 1`,
    ]);

    // The logged-in accounts: their type and names.
    const allIds = [...new Set(allRows.map(r => r.appUserId).filter((x): x is string => !!x))];
    const accounts = allIds.length
      ? await prisma.appUser.findMany({
          where: { id: { in: allIds } },
          select: { id: true, userId: true, olympiadId: true, mobile: true, email: true, ...SCHOOL_ACCOUNT_SELECT },
        })
      : [];
    const accountById = new Map(accounts.map(a => [a.id, a]));
    const kindOf = (appUserId: string | null): UsageKind => {
      if (!appUserId) return 'GUEST';
      const a = accountById.get(appUserId);
      return a ? accountKindOf(a) : 'GENERAL';
    };
    const wanted = (appUserId: string | null) => !kind || kindOf(appUserId) === kind;

    // Every account type side by side (not affected by the filter).
    const byKind = new Map<UsageKind, { agg: Agg; sections: Map<SectionKey, number> }>();
    let allActiveMs = 0;
    for (const r of allRows) {
      const k = getOr(byKind, kindOf(r.appUserId), () => ({ agg: newAgg(), sections: new Map<SectionKey, number>() }));
      const { section } = screenInfo(r.screen);
      k.agg.people.add(r.appUserId ?? `device:${r.deviceId}`);
      k.agg.sessions.add(`${r.deviceId}|${r.sessionId}`);
      k.agg.visits += n(r.visits); k.agg.activeMs += n(r.active); k.agg.idleMs += n(r.idle);
      k.sections.set(section, (k.sections.get(section) ?? 0) + n(r.active));
      allActiveMs += n(r.active);
    }
    const rows = allRows.filter(r => wanted(r.appUserId));

    const total = newAgg();
    const bySection = new Map<SectionKey, Agg>();
    const byScreen = new Map<string, Agg>();
    const sectionsPerSession = new Map<string, Set<SectionKey>>();
    const dayKeys = rangeDays(range);
    const daily = new Map(dayKeys.map(d => [d, { people: new Set<string>(), sections: new Map<SectionKey, { activeMs: number; people: Set<string> }>() }]));
    type UserAgg = { sessions: Set<string>; visits: number; activeMs: number; idleMs: number; lastSeen: number; sections: Map<SectionKey, { activeMs: number; visits: number }> };
    const users = new Map<string, UserAgg>();

    for (const r of rows) {
      const person = r.appUserId ?? `device:${r.deviceId}`;
      const session = `${r.deviceId}|${r.sessionId}`;
      const { section } = screenInfo(r.screen);
      const visits = n(r.visits), active = n(r.active), idle = n(r.idle);

      for (const a of [total, getOr(bySection, section, newAgg), getOr(byScreen, r.screen, newAgg)]) {
        a.people.add(person);
        if (r.appUserId) a.accounts.add(r.appUserId);
        a.sessions.add(session);
        a.visits += visits; a.activeMs += active; a.idleMs += idle;
      }
      getOr(sectionsPerSession, session, () => new Set()).add(section);

      const d = daily.get(r.day);
      if (d) {
        d.people.add(person);
        const s = getOr(d.sections, section, () => ({ activeMs: 0, people: new Set<string>() }));
        s.activeMs += active; s.people.add(person);
      }

      if (r.appUserId) {
        const u = getOr(users, r.appUserId, () => ({ sessions: new Set<string>(), visits: 0, activeMs: 0, idleMs: 0, lastSeen: 0, sections: new Map() }));
        u.sessions.add(session);
        u.visits += visits; u.activeMs += active; u.idleMs += idle;
        u.lastSeen = Math.max(u.lastSeen, new Date(r.last).getTime());
        const us = getOr(u.sections, section, () => ({ activeMs: 0, visits: 0 }));
        us.activeMs += active; us.visits += visits;
      }
    }

    // Section → section moves (a move inside one section, e.g. Play tab → a
    // game, is not a move between sections).
    const moves = new Map<string, number>();
    for (const t of transitions.filter(x => wanted(x.appUserId))) {
      const a = screenInfo(t.prev).section, b = screenInfo(t.screen).section;
      if (a === b || a === 'launch' || b === 'launch') continue;
      moves.set(`${a}>${b}`, (moves.get(`${a}>${b}`) ?? 0) + n(t.count));
    }
    const exitCounts = new Map<SectionKey, number>();
    for (const e of exits.filter(x => wanted(x.appUserId))) {
      const k = screenInfo(e.screen).section;
      exitCounts.set(k, (exitCounts.get(k) ?? 0) + n(e.count));
    }


    const ids = [...users.keys()];
    const covered = coverage.filter(x => wanted(x.appUserId));
    const sessionSizes = [...sectionsPerSession.values()].map(s => s.size);
    const result = {
      days: range.days,
      from: from.toISOString(),
      coverage: {
        appOpens: covered.reduce((t, x) => t + n(x.total), 0),
        opensWithScreens: covered.reduce((t, x) => t + n(x.tracked), 0),
      },
      allActiveMs,
      kinds: USAGE_KINDS.map(k => {
        const v = byKind.get(k);
        return {
          kind: k,
          ...out(v?.agg ?? newAgg()),
          sections: Object.fromEntries([...(v?.sections ?? [])].map(([key, activeMs]) => [key, { activeMs }])),
        };
      }),
      totals: {
        ...out(total),
        guests: total.people.size - total.accounts.size,
        avgSectionsPerOpen: sessionSizes.length ? sessionSizes.reduce((x, y) => x + y, 0) / sessionSizes.length : 0,
      },
      sections: [...bySection.entries()].map(([key, a]) => ({
        key,
        ...out(a),
        exits: exitCounts.get(key) ?? 0,
        // Play is one figure: no per-game breakdown (the games keep changing).
        screens: [...byScreen.entries()]
          .filter(([screen]) => key !== 'play' && screenInfo(screen).section === key)
          .map(([screen, s]) => ({ screen, label: screenInfo(screen).label, ...out(s) }))
          .sort((x, y) => y.activeMs - x.activeMs),
      })).sort((x, y) => y.activeMs - x.activeMs),
      daily: dayKeys.map(day => {
        const d = daily.get(day)!;
        return {
          day,
          people: d.people.size,
          sections: Object.fromEntries([...d.sections.entries()].map(([k, v]) => [k, { activeMs: v.activeMs, people: v.people.size }])),
        };
      }),
      moves: [...moves.entries()]
        .map(([k, count]) => { const [fromKey, toKey] = k.split('>'); return { from: fromKey, to: toKey, count }; })
        .sort((x, y) => y.count - x.count),
      users: ids.map(id => {
        const u = users.get(id)!;
        const a = accountById.get(id);
        const school = a ? schoolAccountDetails(a) : null;
        return {
          appUserId: id,
          name: school?.name ?? a?.userId ?? '(deleted account)',
          identifier: school?.code ?? a?.olympiadId ?? a?.userId ?? null,
          accountKind: a ? accountKindOf(a) : 'GENERAL',
          contact: school ? school.phone || school.email : a?.mobile ?? a?.email ?? null,
          sessions: u.sessions.size,
          visits: u.visits,
          activeMs: u.activeMs,
          idleMs: u.idleMs,
          lastSeen: new Date(u.lastSeen).toISOString(),
          sections: Object.fromEntries([...u.sections.entries()]),
        };
      }).sort((x, y) => y.activeMs - x.activeMs),
    };

    await recordAccessLog(payload, {
      action: 'USER_DETAILS_VIEWED', entityType: 'AppUser', subjectIds: ids, request,
    });
    return NextResponse.json(result);
  } catch (e) {
    console.error('GET /api/dashboard/app-tabs failed:', e);
    return NextResponse.json({ message: 'Failed to load app tab activity' }, { status: 500 });
  }
}

function getOr<K, V>(m: Map<K, V>, k: K, make: () => V): V {
  let v = m.get(k);
  if (v === undefined) { v = make(); m.set(k, v); }
  return v;
}
