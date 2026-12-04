import { createHash } from 'crypto';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';

// Binku's reminders in the Mittmee app (Dashboard → Binku → Reminders). The phone shows them by itself,
// so nothing is sent from here: the app reads these settings with Binku's look (GET /api/app/binku).
//  - messages: "come back and play" reminders, planned each time a child leaves the app, each
//    `afterMinutes` after leaving (moved out of the quiet hours; with smart timing, to the child's usual
//    play time). They stop as soon as the child comes back.
//  - scheduled: one-time messages at a set date and time, for every child (a festival wish, news…).
//    A phone gets one if the app was opened after it was added and before its time.
// Stored as one AppSetting (JSON), like the Show-on-Home switch.

export const REMINDERS_KEY = 'binku.reminders';

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Times are HH:MM, e.g. 20:30');
const title = z.string().trim().min(1, 'Every message needs a title').max(65);
const body = z.string().trim().min(1, 'Every message needs a text').max(160);
export const OPENS = ['binku', 'rhymes', 'repeat'] as const;

const message = z.object({
  title,
  body,
  // minutes after the child left the app (1 minute for a quick test, up to 30 days)
  afterMinutes: z.number().int().min(1, 'A message can come 1 minute after leaving at the earliest').max(43200, 'At most 30 days'),
});
const scheduled = z.object({
  id: z.string().trim().min(1).max(40),
  title,
  body,
  sendAt: z.string().datetime({ offset: true }),
  opens: z.enum(OPENS),
});

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const isQuiet = (m: number, from: string, to: string) =>
  minutes(from) <= minutes(to) ? m >= minutes(from) && m < minutes(to) : m >= minutes(from) || m < minutes(to);

export const binkuRemindersSchema = z
  .object({
    // come-back reminders on/off
    enabled: z.boolean(),
    // scheduled one-time messages on/off (separate, so they can be sent with come-back reminders off)
    scheduledEnabled: z.boolean(),
    // no reminders between these times; one that would fall there comes at `eveningAt` instead
    quietFrom: time,
    quietTo: time,
    eveningAt: time,
    // smart timing: at the time of day this child usually plays (learnt on the phone), if it knows it
    smartTiming: z.boolean(),
    // {name} becomes the child's first name
    messages: z.array(message).min(1).max(5),
    scheduled: z.array(scheduled).max(10),
  })
  .refine((r) => !isQuiet(minutes(r.eveningAt), r.quietFrom, r.quietTo), {
    message: '"If in quiet hours, send at" must be outside the quiet hours',
    path: ['eveningAt'],
  });

export type BinkuReminders = z.infer<typeof binkuRemindersSchema>;

export const DEFAULT_REMINDERS: BinkuReminders = {
  enabled: true,
  scheduledEnabled: true,
  quietFrom: '20:30',
  quietTo: '09:00',
  eveningAt: '17:00',
  smartTiming: true,
  messages: [
    { title: 'Binku is waiting for you, {name}! 🧸', body: 'He wants to sing a rhyme with you. Come and say hi!', afterMinutes: 600 },
    { title: 'Binku misses you, {name}! 🥺', body: "He hasn't seen you all day. Come and play Repeat with Me together!", afterMinutes: 2040 },
    { title: "Knock knock! It's Binku 🐻", body: '{name}, your friend Binku is waiting on his island. Come and play!', afterMinutes: 4920 },
  ],
  scheduled: [],
};

// Whatever is stored, as a full valid settings object. Settings saved before each message had its own
// time (firstAfterHours + againAfterDays) are turned into per-message times; broken parts fall back to
// the defaults.
export function normalizeReminders(raw: unknown): BinkuReminders {
  if (!raw || typeof raw !== 'object') return DEFAULT_REMINDERS;
  const r = raw as Record<string, any>;
  const first = Number(r.firstAfterHours) || 10;
  const again: number[] = Array.isArray(r.againAfterDays) ? r.againAfterDays : [1, 3];
  const oldTimes = [first, ...again.map((d) => first + Number(d) * 24)];
  const messages = Array.isArray(r.messages)
    ? r.messages.map((m: any, i: number) => {
        // older settings kept hours (afterHours), or one time for all (firstAfterHours + againAfterDays)
        const { afterHours, ...rest } = m ?? {};
        const hours = afterHours ?? oldTimes[i] ?? first + i * 24;
        return { ...rest, afterMinutes: m?.afterMinutes ?? Math.round(hours * 60) };
      })
    : undefined;
  const merged = { ...DEFAULT_REMINDERS, ...r, ...(messages ? { messages } : {}), scheduled: r.scheduled ?? [] };
  delete (merged as any).firstAfterHours;
  delete (merged as any).againAfterDays;
  const parsed = binkuRemindersSchema.safeParse(merged);
  return parsed.success ? parsed.data : DEFAULT_REMINDERS;
}

export async function getReminders(): Promise<BinkuReminders> {
  const row = await prisma.appSetting.findUnique({ where: { key: REMINDERS_KEY } });
  if (!row) return DEFAULT_REMINDERS;
  try {
    return normalizeReminders(JSON.parse(row.value));
  } catch {
    return DEFAULT_REMINDERS;
  }
}

export async function setReminders(value: BinkuReminders): Promise<void> {
  // messages in the order they go out
  const sorted = { ...value, messages: [...value.messages].sort((a, b) => a.afterMinutes - b.afterMinutes) };
  const v = JSON.stringify(sorted);
  await prisma.appSetting.upsert({
    where: { key: REMINDERS_KEY },
    update: { value: v },
    create: { key: REMINDERS_KEY, value: v },
  });
}

// Short fingerprint, so the app's cached copy is replaced when the settings change.
export function remindersHash(value: BinkuReminders): string {
  return createHash('sha1').update(JSON.stringify(value)).digest('base64url').slice(0, 12);
}
