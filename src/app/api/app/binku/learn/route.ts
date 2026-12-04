import { NextResponse } from 'next/server';
import { appTopics } from '@/lib/binkuLearn';

export const dynamic = 'force-dynamic';

// Open to read without a login: the Mittmee app sends one, the Binku app (Chatbot-app) has none. It is only
// the list children see (titles, colours, pictures and recordings), nothing about anyone.

// GET /api/app/binku/learn — the Learn with Me topics, in order: { topics: [{ id, title, builtin, palette,
// imageUrl, ready, audioUrl, cards }] }. Not ready: shown as "Coming soon!". The app keeps its own
// (Alphabets, Counting) when this fails.
export async function GET() {
  try {
    return NextResponse.json(await appTopics());
  } catch (e: any) {
    if (e?.code === 'P2021') return NextResponse.json({ message: 'Not ready' }, { status: 503 });
    console.error('GET /api/app/binku/learn failed:', e);
    return NextResponse.json({ message: 'Unavailable' }, { status: 500 });
  }
}
