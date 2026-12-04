import { NextResponse } from 'next/server';
import { appRhymes } from '@/lib/binkuRhymes';

export const dynamic = 'force-dynamic';

// Open to read without a login: the Mittmee app sends one, the Binku app (Chatbot-app) has none. It is only
// the list children see (titles, colours, pictures and recordings), nothing about anyone.

// GET /api/app/binku/rhymes — the rhymes Binku sings, { english: [...], hindi: [...] }, in order: each
// { id, title, icon, glow, builtin (the app's own recording) or audioUrl (a recording to download) }.
// The app keeps its own list when this fails.
export async function GET() {
  try {
    return NextResponse.json(await appRhymes());
  } catch (e: any) {
    if (e?.code === 'P2021') return NextResponse.json({ message: 'Not ready' }, { status: 503 });
    console.error('GET /api/app/binku/rhymes failed:', e);
    return NextResponse.json({ message: 'Unavailable' }, { status: 500 });
  }
}
