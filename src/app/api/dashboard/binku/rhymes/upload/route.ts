import { NextResponse } from 'next/server';
import { writeFile, mkdir } from 'fs/promises';
import path from 'path';
import { randomUUID } from 'crypto';
import { requireAdmin } from '@/lib/auth-guard';
import { s3Enabled, uploadBufferToS3 } from '@/lib/s3';
import { AUDIO_TYPES, detectAudioExtension } from '@/lib/binkuRhymes';

// Children's phones download each rhyme when it is first sung, often on mobile data.
const MAX_BYTES = 15 * 1024 * 1024;

export const dynamic = 'force-dynamic';

// POST /api/dashboard/binku/rhymes/upload — one recording (form field "audio": mp3, m4a, wav or ogg,
// up to 15 MB) for a rhyme. Returns { audioUrl }.
export async function POST(request: Request) {
  const { error } = await requireAdmin(request, 'binku');
  if (error) return error;
  try {
    const formData = await request.formData();
    const file = formData.get('audio') as File | null;
    if (!file || file.size === 0) {
      return NextResponse.json({ message: 'No recording received' }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ message: 'The recording is over 15 MB — please use an MP3 (a rhyme is usually under 3 MB)' }, { status: 413 });
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    const ext = detectAudioExtension(buffer);
    if (!ext) {
      return NextResponse.json({ message: 'The file must be an MP3, M4A, WAV or OGG recording' }, { status: 400 });
    }
    const fileName = `${Date.now()}_${randomUUID().slice(0, 8)}.${ext}`;
    if (s3Enabled()) {
      const audioUrl = await uploadBufferToS3(buffer, `uploads/binku/rhymes/${fileName}`, AUDIO_TYPES[ext]);
      return NextResponse.json({ audioUrl });
    }
    const dir = path.join(process.cwd(), 'public', 'uploads', 'binku', 'rhymes');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, fileName), buffer);
    const serverUrl = process.env.SERVER_URL || 'http://localhost:3000';
    return NextResponse.json({ audioUrl: `${serverUrl}/uploads/binku/rhymes/${fileName}` });
  } catch (e: any) {
    console.error('Binku rhyme upload error:', e);
    return NextResponse.json({ message: e.message || 'Upload failed' }, { status: 500 });
  }
}
