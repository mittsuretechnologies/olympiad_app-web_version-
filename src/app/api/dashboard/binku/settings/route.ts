import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth-guard';
import { invalidateLiveBinku, setShowOnHome } from '@/lib/binkuTheme';
import { getReminders, setReminders } from '@/lib/binkuReminders';
import { binkuSettingsSchema, zodMessage } from '@/lib/binkuInput';

export const dynamic = 'force-dynamic';

// PATCH /api/dashboard/binku/settings — { showOnHome?, reminders? }:
//  - showOnHome: the floating Binku on Mittmee Home appears or disappears for everyone;
//  - reminders: Binku's "come back and play" reminder settings (lib/binkuReminders.ts).
// Both reach phones without an app update.
export async function PATCH(request: Request) {
  const { error } = await requireAdmin(request, 'binku');
  if (error) return error;
  try {
    const parsed = binkuSettingsSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ message: zodMessage(parsed.error) }, { status: 400 });
    const { showOnHome, reminders } = parsed.data;
    if (showOnHome !== undefined) await setShowOnHome(showOnHome);
    if (reminders !== undefined) {
      await setReminders(reminders);
      invalidateLiveBinku();
    }
    return NextResponse.json({ showOnHome, reminders: reminders !== undefined ? await getReminders() : undefined });
  } catch (e: any) {
    return NextResponse.json({ message: e.message }, { status: 500 });
  }
}
