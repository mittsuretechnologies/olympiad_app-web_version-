import { z } from 'zod';
import { binkuConfigSchema } from '@/lib/binkuConfig';
import { binkuRemindersSchema } from '@/lib/binkuReminders';

// Request bodies for the Binku module's dashboard API
// (POST /api/dashboard/binku, PATCH /api/dashboard/binku/[id]).

const dateOrNull = z
  .union([z.string().datetime({ offset: true }), z.null()])
  .transform((v) => (v ? new Date(v) : null));

const fields = {
  name: z.string().trim().min(1, 'Name is required').max(60),
  isActive: z.boolean(),
  startsAt: dateOrNull,
  endsAt: dateOrNull,
  priority: z.number().int().min(-100).max(100),
  config: binkuConfigSchema,
};

export const createBinkuLookSchema = z.object({
  ...fields,
  isActive: fields.isActive.default(false),
  startsAt: fields.startsAt.default(null),
  endsAt: fields.endsAt.default(null),
  priority: fields.priority.default(0),
  config: fields.config.default({}),
});

export const updateBinkuLookSchema = z.object(fields).partial();

// PATCH /api/dashboard/binku/settings: either or both.
export const binkuSettingsSchema = z
  .object({ showOnHome: z.boolean().optional(), reminders: binkuRemindersSchema.optional() })
  .refine((v) => v.showOnHome !== undefined || v.reminders !== undefined, 'Nothing to save');

export function checkWindow(startsAt: Date | null | undefined, endsAt: Date | null | undefined): string | null {
  if (startsAt && endsAt && endsAt <= startsAt) return 'End time must be after the start time';
  return null;
}

// First zod issue as one readable line, e.g. "config.sky.tint: Colours must be hex…".
export function zodMessage(err: z.ZodError): string {
  const i = err.issues[0];
  return i ? `${i.path.length ? `${i.path.join('.')}: ` : ''}${i.message}` : 'Invalid request';
}
