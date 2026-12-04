import { z } from 'zod';

// What one Binku look (BinkuTheme.config) can change in the Mittmee app's Binku.
// Every field has a default that means "Binku's built-in look", so an empty
// config — or a field the app doesn't know yet — never changes anything.
//
//   greeting     text in a bubble next to floating Binku on Home and on Binku's screen
//   sky          a festival sky picture behind Binku, and/or a colour wash over his sky
//   sparkles     the twinkling symbols in his sky (✦ ★ ♪ by default), e.g. 🪔 ✨
//   decorations  up to 6 pictures (diya, rangoli, kite…) floating gently in his sky

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Colours must be hex like #FFAA00');
const optionalHex = z.union([hex, z.literal('')]);

// An uploaded image: a full http(s) URL, or a server path like /uploads/binku/x.png.
const imageUrl = z
  .string()
  .trim()
  .max(1000)
  .refine((v) => v === '' || /^https?:\/\//i.test(v) || v.startsWith('/'), 'Must be an uploaded image');

export const GREETING_SHOW = ['once', 'always'] as const;
export type GreetingShow = (typeof GREETING_SHOW)[number];

export const DECORATION_SIZES = ['small', 'medium', 'large'] as const;
export type DecorationSize = (typeof DECORATION_SIZES)[number];
export const MAX_DECORATIONS = 6;
export const MAX_SPARKLES = 8;

export const binkuConfigSchema = z.object({
  greeting: z
    .object({
      text: z.string().trim().max(60, 'Greeting can be at most 60 characters').default(''),
      onHome: z.boolean().default(true), // bubble next to floating Binku on Mittmee Home
      inBinku: z.boolean().default(true), // bubble on Binku's own screen
      // 'once' = pops up for a few seconds the first time it's seen after the app
      // opens, then fades away until the next app open; 'always' = stays.
      show: z.enum(GREETING_SHOW).default('once'),
    })
    .default({}),
  sky: z
    .object({
      imageUrl: imageUrl.default(''), // '' = Binku's built-in sky
      tint: optionalHex.default(''), // '' = no colour wash
      tintOpacity: z.number().min(0).max(0.7).default(0.25),
    })
    .default({}),
  sparkles: z
    .object({
      symbols: z
        .array(z.string().trim().min(1).max(4, 'Each sparkle is one symbol or emoji'))
        .max(MAX_SPARKLES, `At most ${MAX_SPARKLES} sparkles`)
        .default([]), // [] = built-in ✦ ✧ ★ ♪
      color: optionalHex.default(''), // '' = built-in colours
    })
    .default({}),
  decorations: z
    .array(
      z.object({
        imageUrl: imageUrl.refine((v) => v !== '', 'Upload a picture for every decoration'),
        size: z.enum(DECORATION_SIZES).default('medium'),
      }),
    )
    .max(MAX_DECORATIONS, `At most ${MAX_DECORATIONS} decorations`)
    .default([]),
});

export type BinkuConfig = z.infer<typeof binkuConfigSchema>;
export type BinkuConfigInput = z.input<typeof binkuConfigSchema>;

export const DEFAULT_BINKU_CONFIG: BinkuConfig = binkuConfigSchema.parse({});

// A stored config that no longer validates (hand-edited, older shape…) falls
// back to the built-in look instead of breaking the app.
export function normalizeBinkuConfig(raw: unknown): BinkuConfig {
  const parsed = binkuConfigSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : structuredClone(DEFAULT_BINKU_CONFIG);
}
