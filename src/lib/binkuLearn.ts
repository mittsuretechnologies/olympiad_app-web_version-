import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { portableUrl } from '@/lib/binkuTheme';

// Dashboard → Binku → Learn, and Learn with Me in the Mittmee app. A topic is a tile in the picker
// (title, colours, picture) and a song Binku sings, with a card in his speech cloud for each thing sung:
// big writing ("Aa", "Red", "🔺"), a line under it ("A for Apple"), a picture, at the second it is sung.
// Alphabets and Counting are made inside the app (`builtin`): only their title, order and being shown
// change here. A topic can be "Coming soon!" while its song and cards are being made.

export const MAX_TOPICS = 40;
export const MAX_CARDS = 60;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Colours must be like #FFAA00').transform((v) => v.toUpperCase());
// An uploaded file: a full http(s) URL, or a server path like /uploads/binku/x.png.
const fileUrl = z
  .string()
  .trim()
  .max(1000)
  .refine((v) => /^https?:\/\//i.test(v) || v.startsWith('/'), 'Upload the file first');

export const paletteSchema = z.object({ fill: hex, rim: hex, deep: hex, button: hex, color: hex });
export const cardSchema = z.object({
  id: z.string().trim().min(1).max(40),
  big: z.string().trim().min(1, 'Each card needs its big writing').max(14, 'The big writing can be at most 14 characters'),
  word: z.string().trim().max(40, 'The line under it can be at most 40 characters').default(''),
  imageUrl: fileUrl.nullable().default(null),
  color: hex,
  at: z.number().min(0).max(3600).nullable().default(null), // the second it is sung (null: not timed yet)
});
export type LearnCard = z.infer<typeof cardSchema>;

const fields = {
  title: z.string().trim().min(1, 'Give the topic a name').max(24, 'The name can be at most 24 characters'),
  palette: paletteSchema,
  imageUrl: fileUrl.nullable(),
  audioUrl: fileUrl.nullable(),
  durationSec: z.number().min(0).max(3600).nullable(),
  cards: z.array(cardSchema).max(MAX_CARDS, `At most ${MAX_CARDS} cards`),
  comingSoon: z.boolean(),
  isActive: z.boolean(),
};
export const createTopicSchema = z.object({
  ...fields,
  imageUrl: fields.imageUrl.default(null),
  audioUrl: fields.audioUrl.default(null),
  durationSec: fields.durationSec.default(null),
  cards: fields.cards.default([]),
  comingSoon: fields.comingSoon.default(false),
  isActive: fields.isActive.default(true),
});
export const updateTopicSchema = z.object(fields).partial();
export const reorderTopicsSchema = z.object({ ids: z.array(z.string().uuid()).min(1).max(MAX_TOPICS) });

// A topic children can open needs its song and every card timed, in order. What is missing, or null.
export function notReady(t: { builtin?: string | null; audioUrl: string | null; cards: LearnCard[] }): string | null {
  if (t.builtin) return null;
  if (!t.audioUrl) return 'Upload its song';
  if (!t.cards.length) return 'Add its cards';
  const untimed = t.cards.findIndex((c) => c.at == null);
  if (untimed >= 0) return `Card ${untimed + 1} has no time yet: use “Set the times”`;
  for (let i = 1; i < t.cards.length; i++) {
    if ((t.cards[i].at as number) < (t.cards[i - 1].at as number)) return `Card ${i + 1} comes before card ${i} in the song: check their times`;
  }
  return null;
}

type TopicRow = {
  id: string; title: string; builtin: string | null; palette: unknown; imageUrl: string | null; audioUrl: string | null;
  durationSec: number | null; cards: unknown; comingSoon: boolean; isActive: boolean; sortOrder: number; createdAt: Date; updatedAt: Date;
};
export const cardsOf = (v: unknown): LearnCard[] => {
  const parsed = z.array(cardSchema).safeParse(v);
  return parsed.success ? parsed.data : [];
};
const paletteOf = (v: unknown) => {
  const parsed = paletteSchema.safeParse(v);
  return parsed.success ? parsed.data : { fill: '#CFE3FF', rim: '#E8F1FF', deep: '#7FA8F0', button: '#2F6BFF', color: '#1D3F8F' };
};

export const topicOrder = [{ sortOrder: 'asc' as const }, { createdAt: 'asc' as const }];

export function toPublicTopic(r: TopicRow) {
  const cards = cardsOf(r.cards);
  return {
    id: r.id, title: r.title, builtin: r.builtin, palette: paletteOf(r.palette), imageUrl: r.imageUrl, audioUrl: r.audioUrl,
    durationSec: r.durationSec, cards, comingSoon: r.comingSoon, isActive: r.isActive, sortOrder: r.sortOrder,
    missing: notReady({ builtin: r.builtin, audioUrl: r.audioUrl, cards }),
    createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(),
  };
}

// What the app needs: the topics shown, in order. One that isn't finished shows as "Coming soon!".
export async function appTopics() {
  const rows = await prisma.binkuLearnTopic.findMany({ where: { isActive: true }, orderBy: topicOrder });
  return {
    topics: rows.map((r) => {
      const cards = cardsOf(r.cards);
      const ready = !r.comingSoon && !notReady({ builtin: r.builtin, audioUrl: r.audioUrl, cards });
      return {
        id: r.id, title: r.title, builtin: r.builtin, palette: paletteOf(r.palette), imageUrl: portableUrl(r.imageUrl),
        ready,
        audioUrl: ready ? portableUrl(r.audioUrl) : null,
        cards: ready && !r.builtin ? cards.map((c) => ({ id: c.id, big: c.big, word: c.word, imageUrl: portableUrl(c.imageUrl), color: c.color, at: c.at })) : [],
      };
    }),
  };
}

export async function lastTopicPlace() {
  const last = await prisma.binkuLearnTopic.findFirst({ orderBy: { sortOrder: 'desc' }, select: { sortOrder: true } });
  return (last?.sortOrder ?? 0) + 10;
}

export function learnError(e: any): { message: string; status: number } {
  if (e?.code === 'P2021') return { message: 'Learn topics need a database update first (prisma/manual-migrations/2026-11-27-binku-learn.sql)', status: 503 };
  if (e?.code === 'P2025') return { message: 'Topic not found', status: 404 };
  if (e?.name === 'PrismaClientValidationError' || /binkuLearnTopic/.test(String(e?.message))) {
    return { message: 'The server is on an old database setup — stop it, run "npx prisma generate", then "npm run dev"', status: 503 };
  }
  return { message: e?.message || 'Something went wrong', status: 500 };
}
