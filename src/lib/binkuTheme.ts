import { createHash } from 'crypto';
import { prisma } from '@/lib/prisma';
import { normalizeBinkuConfig, type BinkuConfig } from '@/lib/binkuConfig';
import { getReminders, remindersHash, type BinkuReminders } from '@/lib/binkuReminders';

// Which Binku look is live right now, plus the "Show Binku on Home" switch,
// for GET /api/app/binku. Same rules as the App Theme, but only for Binku:
//
// Live = isActive AND (startsAt null or <= now) AND (endsAt null or > now).
// Several live at once: highest priority wins, then the most recently started.
//
// Every app launch asks, so the answer is kept in memory for CACHE_MS — never
// past the next scheduled switch, so a look starts/ends on the minute. Dashboard
// writes call invalidateLiveBinku() so changes show up immediately.

const CACHE_MS = 30_000;
// Bump when the payload gains fields, so phones holding an older copy download
// it once more instead of being told "unchanged".
const PAYLOAD_FORMAT = 'binku-v3-reminders';
export const SHOW_ON_HOME_KEY = 'binku.showOnHome';

export interface PublicBinkuLook {
  id: string;
  name: string;
  startsAt: string | null;
  endsAt: string | null;
  updatedAt: string;
  config: BinkuConfig;
}

export interface LiveBinku {
  showOnHome: boolean;
  reminders: BinkuReminders; // Dashboard → Binku → Reminders
  look: PublicBinkuLook | null;
  nextChangeAt: string | null;
  etag: string;
}

let cache: { value: LiveBinku; expiresAt: number } | null = null;
let inflight: Promise<LiveBinku> | null = null;
let generation = 0;

export function invalidateLiveBinku() {
  cache = null;
  inflight = null;
  generation += 1;
}

// Images uploaded without S3 are stored as `${SERVER_URL}/uploads/…`; on a dev
// machine that's localhost, which a phone can't reach. Sent to the app as a bare
// path instead, and the app prefixes the server it already talks to. S3/CDN URLs
// are left untouched.
export function portableUrl(url: string): string;
export function portableUrl(url: string | null): string | null;
export function portableUrl(url: string | null): string | null {
  if (!url) return url;
  try {
    const u = new URL(url);
    let own = '';
    try { own = process.env.SERVER_URL ? new URL(process.env.SERVER_URL).origin : ''; } catch { /* unset/invalid */ }
    const local = ['localhost', '127.0.0.1', '0.0.0.0', '10.0.2.2'].includes(u.hostname);
    return local || u.origin === own ? `${u.pathname}${u.search}` : url;
  } catch {
    return url; // already a path
  }
}

export function toPublicBinkuLook(
  row: { id: string; name: string; startsAt: Date | null; endsAt: Date | null; updatedAt: Date; config: unknown },
  { forApp = false }: { forApp?: boolean } = {},
): PublicBinkuLook {
  const config = structuredClone(normalizeBinkuConfig(row.config));
  if (forApp) {
    config.sky.imageUrl = portableUrl(config.sky.imageUrl);
    config.decorations = config.decorations.map((d) => ({ ...d, imageUrl: portableUrl(d.imageUrl) }));
  }
  return {
    id: row.id,
    name: row.name,
    startsAt: row.startsAt?.toISOString() ?? null,
    endsAt: row.endsAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
    config,
  };
}

export async function getShowOnHome(): Promise<boolean> {
  const row = await prisma.appSetting.findUnique({ where: { key: SHOW_ON_HOME_KEY } });
  return row ? row.value !== 'false' : true; // on until switched off
}

export async function setShowOnHome(value: boolean): Promise<void> {
  const v = value ? 'true' : 'false';
  await prisma.appSetting.upsert({
    where: { key: SHOW_ON_HOME_KEY },
    update: { value: v },
    create: { key: SHOW_ON_HOME_KEY, value: v },
  });
  invalidateLiveBinku();
}

async function resolve(now: Date): Promise<LiveBinku> {
  const [live, upcoming, showOnHome, reminders] = await Promise.all([
    prisma.binkuTheme.findFirst({
      where: {
        isActive: true,
        AND: [
          { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
          { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
        ],
      },
      orderBy: [{ priority: 'desc' }, { startsAt: { sort: 'desc', nulls: 'last' } }, { updatedAt: 'desc' }],
    }),
    prisma.binkuTheme.findFirst({
      where: { isActive: true, startsAt: { gt: now } },
      orderBy: { startsAt: 'asc' },
      select: { startsAt: true },
    }),
    getShowOnHome(),
    getReminders(),
  ]);

  const candidates = [live?.endsAt, upcoming?.startsAt].filter((d): d is Date => !!d);
  const next = candidates.length ? new Date(Math.min(...candidates.map((d) => d.getTime()))) : null;
  const look = live ? toPublicBinkuLook(live, { forApp: true }) : null;
  const etag = `"${createHash('sha1')
    .update(`${PAYLOAD_FORMAT}|${showOnHome}|${remindersHash(reminders)}|${look?.id ?? 'none'}|${look?.updatedAt ?? ''}|${next?.toISOString() ?? ''}`)
    .digest('base64url')}"`;

  return { showOnHome, reminders, look, nextChangeAt: next?.toISOString() ?? null, etag };
}

export async function getLiveBinku(): Promise<LiveBinku> {
  const nowMs = Date.now();
  if (cache && cache.expiresAt > nowMs) return cache.value;
  if (inflight) return inflight;

  const gen = generation;
  const p: Promise<LiveBinku> = resolve(new Date(nowMs))
    .then((value) => {
      if (gen === generation) {
        const nextMs = value.nextChangeAt ? new Date(value.nextChangeAt).getTime() : Infinity;
        cache = { value, expiresAt: Math.min(nowMs + CACHE_MS, nextMs) };
      }
      return value;
    })
    .finally(() => { if (inflight === p) inflight = null; });
  inflight = p;
  return p;
}
