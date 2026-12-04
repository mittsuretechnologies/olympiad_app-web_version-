import { NextResponse } from 'next/server';
import { writeFile, mkdir } from 'fs/promises';
import path from 'path';
import { randomUUID } from 'crypto';
import { requireAdmin } from '@/lib/auth-guard';
import { detectImageExtension } from '@/lib/fileSignature';
import { s3Enabled, uploadBufferToS3, imageContentType } from '@/lib/s3';

// Sky pictures are shown full-screen behind Binku; decorations are small. Kept
// small on purpose: every phone downloads these, often on mobile data.
const MAX_BYTES = 3 * 1024 * 1024;

export const dynamic = 'force-dynamic';

// POST /api/dashboard/binku/upload — one image (form field "image") for a Binku
// look: a sky picture or a decoration. Returns { imageUrl }.
export async function POST(request: Request) {
  const { error } = await requireAdmin(request, 'binku');
  if (error) return error;

  try {
    const formData = await request.formData();
    const file = formData.get('image') as File | null;
    if (!file || file.size === 0) {
      return NextResponse.json({ message: 'No image file received' }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ message: 'Image exceeds 3 MB — please use a smaller picture (WebP or JPG works best)' }, { status: 413 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const ext = detectImageExtension(buffer);
    if (!ext) {
      return NextResponse.json({ message: 'File must be a valid JPG, PNG, GIF, or WebP image' }, { status: 400 });
    }

    const fileName = `${Date.now()}_${randomUUID().slice(0, 8)}.${ext}`;

    if (s3Enabled()) {
      const imageUrl = await uploadBufferToS3(buffer, `uploads/binku/${fileName}`, imageContentType(ext));
      return NextResponse.json({ imageUrl }, { status: 200 });
    }

    const uploadDir = path.join(process.cwd(), 'public', 'uploads', 'binku');
    await mkdir(uploadDir, { recursive: true });
    await writeFile(path.join(uploadDir, fileName), buffer);

    const serverUrl = process.env.SERVER_URL || 'http://localhost:3000';
    return NextResponse.json({ imageUrl: `${serverUrl}/uploads/binku/${fileName}` }, { status: 200 });
  } catch (e: any) {
    console.error('Binku upload error:', e);
    return NextResponse.json({ message: e.message || 'Upload failed' }, { status: 500 });
  }
}
