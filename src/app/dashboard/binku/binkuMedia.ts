// Dashboard → Binku: uploading pictures and recordings (Rhymes, Learn). A video's sound is taken out in the
// browser, so children's phones only ever download sound.
export function authHeaders(): Record<string, string> {
  const token = sessionStorage.getItem('token');
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export const isVideo = (f: File) => f.type.startsWith('video/') || /\.(mp4|mov|webm|mkv|3gp)$/i.test(f.name);
export const isAudio = (f: File) => f.type.startsWith('audio/') || /\.(mp3|m4a|aac|wav|ogg)$/i.test(f.name) || isVideo(f);
export const ACCEPT = 'audio/*,video/*,.mp3,.m4a,.aac,.wav,.ogg,.mp4,.mov,.webm';
export const MAX_AUDIO_MB = 15;

// A bare path for this server (works in the Dashboard and the app whichever server address is set).
function portable(url: string): string {
  try {
    const u = new URL(url);
    return /^(localhost|127\.0\.0\.1|10\.0\.2\.2)$/.test(u.hostname) ? u.pathname : url;
  } catch {
    return url;
  }
}

// A video's sound, as a small WAV (one channel, 22 kHz): children's phones download only the sound, in a
// format they all play. Decoded by the browser, so any video it can play works.
export async function soundOfVideo(file: File): Promise<File> {
  const ctx = new AudioContext();
  try {
    const decoded = await ctx.decodeAudioData(await file.arrayBuffer());
    const RATE = 22050;
    const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * RATE), RATE);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    const pcm = (await offline.startRendering()).getChannelData(0);
    const out = new DataView(new ArrayBuffer(44 + pcm.length * 2));
    const text = (at: number, t: string) => [...t].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
    text(0, 'RIFF'); out.setUint32(4, 36 + pcm.length * 2, true); text(8, 'WAVE'); text(12, 'fmt ');
    out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
    out.setUint32(24, RATE, true); out.setUint32(28, RATE * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
    text(36, 'data'); out.setUint32(40, pcm.length * 2, true);
    for (let i = 0; i < pcm.length; i++) out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
    return new File([out.buffer], file.name.replace(/\.[^.]+$/, '') + '.wav', { type: 'audio/wav' });
  } catch {
    throw new Error("Couldn't read the sound in that video — try an MP3 or MP4 with sound");
  } finally {
    ctx.close();
  }
}

// How long a recording is (read by the browser).
export function durationOf(src: string): Promise<number | null> {
  return new Promise((resolve) => {
    const a = new Audio();
    a.preload = 'metadata';
    a.onloadedmetadata = () => resolve(Number.isFinite(a.duration) ? Math.round(a.duration * 10) / 10 : null);
    a.onerror = () => resolve(null);
    a.src = src;
  });
}

// Uploads a recording; a bare path works in the Dashboard and the app whichever server address is set.
export async function uploadAudio(file: File): Promise<string> {
  const fd = new FormData();
  fd.append('audio', file);
  const res = await fetch('/api/dashboard/binku/rhymes/upload', { method: 'POST', headers: authHeaders(), body: fd });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || 'Could not upload the recording');
  return portable(data.audioUrl);
}

// A recording ready to upload: a video becomes just its sound. Checks the size.
export async function prepareRecording(file: File, onStep?: (what: string) => void): Promise<File> {
  if (!isAudio(file)) throw new Error('That is not a recording — use an MP3 or MP4 (M4A, WAV, OGG work too)');
  let f = file;
  if (isVideo(f)) {
    onStep?.('Taking the sound out of the video…');
    f = await soundOfVideo(f);
  }
  if (f.size > MAX_AUDIO_MB * 1024 * 1024) throw new Error(`The recording is over ${MAX_AUDIO_MB} MB — please use a shorter one or an MP3`);
  return f;
}

// Uploads a picture (JPG, PNG, WebP or GIF, up to 3 MB).
export async function uploadImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('That is not a picture — use a PNG, JPG or WebP');
  if (file.size > 3 * 1024 * 1024) throw new Error('The picture is over 3 MB — please use a smaller one (WebP or PNG)');
  const fd = new FormData();
  fd.append('image', file);
  const res = await fetch('/api/dashboard/binku/upload', { method: 'POST', headers: authHeaders(), body: fd });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || 'Could not upload the picture');
  return portable(data.imageUrl);
}
