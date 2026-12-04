import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { portableUrl } from '@/lib/binkuTheme';

// Dashboard → Binku → Rhymes, and the Mittmee app's Rhymes (Binku sings them, an English list and a
// Hindi list). A rhyme is one recording sung start to finish, with a title, an emoji and a glow colour
// for its card. The rhymes inside the app (`builtin`) are listed here too, so they can be renamed,
// hidden and reordered; an uploaded recording on one replaces the app's own. The app shows the
// visible rhymes in this order, and its own list when it can't reach the server.

export const LANGUAGES = ['english', 'hindi'] as const;
export type RhymeLanguage = (typeof LANGUAGES)[number];
export const MAX_RHYMES = 200;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'The colour must be like #FFAA00');
// An uploaded recording: a full http(s) URL, or a server path like /uploads/binku/rhymes/x.mp3.
const audioUrl = z
  .string()
  .trim()
  .max(1000)
  .refine((v) => /^https?:\/\//i.test(v) || v.startsWith('/'), 'Upload the recording first');

const fields = {
  title: z.string().trim().min(1, 'Give the rhyme a title').max(60, 'The title can be at most 60 characters'),
  language: z.enum(LANGUAGES, { errorMap: () => ({ message: 'Pick English or Hindi' }) }),
  icon: z.string().trim().min(1, 'Pick an icon').max(16, 'The icon is one emoji'),
  glow: hex.transform((v) => v.toUpperCase()),
  audioUrl: audioUrl.nullable(),
  durationSec: z.number().min(0).max(3600).nullable(),
  isActive: z.boolean(),
};

// A new rhyme is always an uploaded one (the app's own are already here).
export const createRhymeSchema = z.object({
  ...fields,
  audioUrl,
  durationSec: fields.durationSec.default(null),
  isActive: fields.isActive.default(true),
});
export const updateRhymeSchema = z.object(fields).partial();
export const reorderSchema = z.object({
  language: z.enum(LANGUAGES),
  ids: z.array(z.string().uuid()).min(1).max(MAX_RHYMES),
});

type RhymeRow = {
  id: string; title: string; language: string; icon: string; glow: string; builtin: string | null;
  audioUrl: string | null; durationSec: number | null; isActive: boolean; sortOrder: number; createdAt: Date; updatedAt: Date;
};

export const rhymeOrder = [{ sortOrder: 'asc' as const }, { createdAt: 'asc' as const }];

export function toPublicRhyme(r: RhymeRow) {
  return {
    id: r.id, title: r.title, language: r.language, icon: r.icon, glow: r.glow, builtin: r.builtin,
    audioUrl: r.audioUrl, durationSec: r.durationSec, isActive: r.isActive, sortOrder: r.sortOrder,
    createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(),
  };
}

// What the app needs: the visible rhymes of each list, in order. `audioUrl` (a path on this server when
// it is stored here) wins over `builtin` (the app's own recording).
export async function appRhymes() {
  const rows = await prisma.binkuRhyme.findMany({ where: { isActive: true }, orderBy: rhymeOrder });
  const one = (r: RhymeRow) => ({
    id: r.id, title: r.title, icon: r.icon, glow: r.glow, builtin: r.builtin, audioUrl: portableUrl(r.audioUrl),
  });
  return {
    english: rows.filter((r) => r.language === 'english').filter((r) => r.audioUrl || r.builtin).map(one),
    hindi: rows.filter((r) => r.language === 'hindi').filter((r) => r.audioUrl || r.builtin).map(one),
  };
}

// The next place at the end of a list.
export async function lastPlace(language: string) {
  const last = await prisma.binkuRhyme.findFirst({ where: { language }, orderBy: { sortOrder: 'desc' }, select: { sortOrder: true } });
  return (last?.sortOrder ?? 0) + 10;
}

// What kind of recording a file is, from its first bytes (not its name): mp3, m4a, wav or ogg.
export function detectAudioExtension(b: Buffer): 'mp3' | 'm4a' | 'wav' | 'ogg' | null {
  if (b.length < 12) return null;
  if (b.toString('latin1', 0, 3) === 'ID3') return 'mp3';
  // an MPEG audio frame, also after some empty bytes some programs put first
  for (let i = 0; i < Math.min(b.length - 1, 8192); i++) {
    if (b[i] === 0xff && (b[i + 1] & 0xe0) === 0xe0 && (b[i + 1] & 0x06) !== 0) return 'mp3';
    if (b[i] !== 0) break;
  }
  if (b.toString('latin1', 4, 8) === 'ftyp') return 'm4a';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WAVE') return 'wav';
  if (b.toString('latin1', 0, 4) === 'OggS') return 'ogg';
  return null;
}
export const AUDIO_TYPES: Record<string, string> = { mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg' };

export function rhymeError(e: any): { message: string; status: number } {
  if (e?.code === 'P2021') return { message: 'Rhymes need a database update first (prisma/manual-migrations/2026-11-27-binku-rhymes.sql)', status: 503 };
  if (e?.code === 'P2025') return { message: 'Rhyme not found', status: 404 };
  if (e?.name === 'PrismaClientValidationError' || /binkuRhyme/.test(String(e?.message)) && /undefined/.test(String(e?.message))) {
    return { message: 'The server is on an old database setup — stop it, run "npx prisma generate", then "npm run dev"', status: 503 };
  }
  return { message: e?.message || 'Something went wrong', status: 500 };
}
