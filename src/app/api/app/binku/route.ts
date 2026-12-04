import { NextResponse } from 'next/server';
import { getLiveBinku } from '@/lib/binkuTheme';

export const dynamic = 'force-dynamic';

// GET /api/app/binku — public (same for everyone, asked before login too).
// Returns whether floating Binku shows on Home, his reminder settings (Dashboard → Binku →
// Reminders) and the live Binku look, or `look: null` for his built-in look.
//
// Answered from an in-memory cache (lib/binkuTheme.ts); the app sends back the
// ETag it already has, so the usual reply is an empty 304. The app never waits
// on this — it uses what it saved last time and swaps in a new look when it arrives.
export async function GET(request: Request) {
  try {
    const live = await getLiveBinku();
    const headers = {
      ETag: live.etag,
      'Cache-Control': 'public, max-age=30, s-maxage=30, stale-while-revalidate=300',
    };
    if (request.headers.get('if-none-match') === live.etag) {
      return new NextResponse(null, { status: 304, headers });
    }
    return NextResponse.json(
      { showOnHome: live.showOnHome, reminders: live.reminders, look: live.look, nextChangeAt: live.nextChangeAt, serverTime: new Date().toISOString() },
      { headers },
    );
  } catch (e) {
    console.error('GET /api/app/binku failed:', e);
    // The app keeps whatever it had (or Binku's built-in look) on any error.
    return NextResponse.json({ message: 'Unavailable' }, { status: 500, headers: { 'Cache-Control': 'no-store' } });
  }
}
