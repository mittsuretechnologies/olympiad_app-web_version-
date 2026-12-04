'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown, ArrowUp, CloudUpload, GripVertical, Headphones, Loader2, Music, Pause, Pencil, Play, Plus,
  RotateCcw, Search, Smartphone, Sparkles, Trash2, Upload, X,
} from 'lucide-react';
import { ACCEPT, authHeaders, durationOf, isAudio, isVideo, soundOfVideo, uploadAudio } from './binkuMedia';

// Dashboard → Binku → Rhymes: the rhymes Binku sings in the Mittmee app, an English list and a Hindi list,
// in the order children see them. Upload a recording to add one (or drop recordings on the page); rename,
// re-colour, move, hide or replace any of them, the ones inside the app too (those can be hidden, not removed).

type Language = 'english' | 'hindi';
interface Rhyme {
  id: string;
  title: string;
  language: Language;
  icon: string;
  glow: string;
  builtin: string | null;
  audioUrl: string | null;
  durationSec: number | null;
  isActive: boolean;
  sortOrder: number;
}
type Draft = Pick<Rhyme, 'title' | 'language' | 'icon' | 'glow' | 'audioUrl' | 'durationSec' | 'isActive'> & { builtin: string | null };

const LISTS: { id: Language; label: string; badge: string; tone: string }[] = [
  { id: 'english', label: 'English', badge: 'EN', tone: 'bg-sky-100 text-sky-700' },
  { id: 'hindi', label: 'Hindi', badge: 'हि', tone: 'bg-orange-100 text-orange-700' },
];
const ICONS = ['🐟', '👟', '🚦', '🐭', '🫖', '🌧️', '🙏', '🔢', '⭐', '🌙', '☀️', '🌈', '🐘', '🦁', '🐰', '🐻', '🐱', '🐶', '🦆', '🐸', '🦋', '🐒', '🥭', '🍎', '🥔', '🎒', '🚗', '🚂', '✈️', '🚌', '🎈', '🎂', '🌸', '🌳', '🌊', '🎵'];
const GLOWS = ['#3DE0D2', '#FF7AB6', '#FF5E5E', '#B39CFF', '#FF8FA3', '#5CC8FF', '#FFB347', '#6EE07A', '#C9A27A', '#FFD966', '#4DC9FF', '#FF9F43', '#7ED957', '#FF6B8B'];
const MAX_MB = 15;

const sound = (r: { builtin: string | null; audioUrl: string | null }) => r.audioUrl || (r.builtin ? `/binku/rhymes/${r.builtin}.mp3` : null);
const minutes = (s: number | null | undefined) => (s == null || !Number.isFinite(s) ? '' : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`);
const titleFromFile = (name: string) => name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 60);

// One player for the whole tab (a new rhyme stops the one playing), with how far through it is.
function usePlayer() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const [time, setTime] = useState({ at: 0, length: 0 });
  useEffect(() => () => audio.current?.pause(), []);
  const stop = useCallback(() => {
    audio.current?.pause();
    setPlaying(null);
  }, []);
  const toggle = (key: string, src: string | null) => {
    if (!src) return;
    if (playing === key) return stop();
    audio.current?.pause();
    const a = new Audio(src);
    audio.current = a;
    setTime({ at: 0, length: 0 });
    a.ontimeupdate = () => setTime({ at: a.currentTime, length: Number.isFinite(a.duration) ? a.duration : 0 });
    a.onended = () => setPlaying((p) => (p === key ? null : p));
    a.play().then(() => setPlaying(key)).catch(() => setPlaying(null));
  };
  const seek = (fraction: number) => {
    const a = audio.current;
    if (a && Number.isFinite(a.duration)) a.currentTime = fraction * a.duration;
  };
  return { playing, time, toggle, stop, seek };
}

function GlowIcon({ icon, glow, size = 44, live = false }: { icon: string; glow: string; size?: number; live?: boolean }) {
  return (
    <div className={`relative rounded-2xl flex items-center justify-center shrink-0 transition-transform ${live ? 'scale-105' : ''}`}
      style={{ width: size, height: size, background: `linear-gradient(145deg, ${glow}33, ${glow}14)`, boxShadow: `inset 0 0 0 2px ${glow}66, 0 ${live ? 6 : 3}px ${live ? 20 : 10}px ${glow}${live ? '99' : '44'}`, fontSize: size * 0.5 }}>
      <span className="leading-none">{icon}</span>
    </div>
  );
}

// Bars that bounce while a rhyme plays.
function Equalizer({ colour }: { colour: string }) {
  return (
    <span className="inline-flex items-end gap-[2px] h-3">
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className="w-[3px] rounded-full" style={{ background: colour, height: '100%', animation: `rhymeBar 0.9s ${i * 0.15}s ease-in-out infinite` }} />
      ))}
      <style>{'@keyframes rhymeBar{0%,100%{transform:scaleY(.3)}50%{transform:scaleY(1)}}'}</style>
    </span>
  );
}

function Switch({ on, onChange, title }: { on: boolean; onChange: () => void; title: string }) {
  return (
    <button onClick={onChange} title={title} role="switch" aria-checked={on}
      className={`relative w-10 h-6 rounded-full transition-colors shrink-0 ${on ? 'bg-emerald-500' : 'bg-gray-300'}`}>
      <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-4' : ''}`} />
    </button>
  );
}

function StatCard({ icon, label, value, tone }: { icon: React.ReactNode; label: string; value: number | string; tone: string }) {
  return (
    <div className="bg-white border border-gray-100 rounded-2xl px-4 py-3 shadow-sm flex items-center gap-3">
      <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${tone}`}>{icon}</div>
      <div>
        <p className="text-xl font-bold text-gray-800 leading-tight">{value}</p>
        <p className="text-[11px] font-semibold text-gray-400">{label}</p>
      </div>
    </div>
  );
}

// The list as children see it in the app: a phone with the rhyme cards.
function PhonePreview({ rhymes, language, playing }: { rhymes: Rhyme[]; language: Language; playing: string | null }) {
  const shown = rhymes.filter((r) => r.isActive);
  return (
    <div className="sticky top-4">
      <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 mb-2 flex items-center gap-1.5"><Smartphone size={12} /> In the app</p>
      <div className="mx-auto w-[250px] rounded-[2.2rem] bg-gray-900 p-2.5 shadow-xl">
        <div className="rounded-[1.7rem] overflow-hidden bg-gradient-to-b from-sky-400 via-sky-500 to-blue-600 h-[470px] flex flex-col">
          <div className="flex justify-center pt-2"><div className="w-16 h-4 rounded-full bg-gray-900" /></div>
          <div className="px-3 pt-3 pb-2 text-center">
            <p className="text-white font-extrabold text-sm drop-shadow">🎵 {language === 'english' ? 'English Rhymes' : 'हिंदी कविताएँ'}</p>
            <p className="text-white/80 text-[10px] font-semibold">Tap a rhyme — Binku sings it!</p>
          </div>
          <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-2">
            {shown.length === 0 && <p className="text-white/90 text-xs text-center mt-10">No rhymes shown in this list</p>}
            {shown.map((r) => (
              <div key={r.id} className="rounded-2xl bg-white/95 px-2.5 py-2 flex items-center gap-2.5 transition-shadow"
                style={{ boxShadow: playing === r.id ? `0 0 0 2.5px ${r.glow}, 0 0 18px ${r.glow}` : '0 2px 6px rgba(0,0,0,.12)' }}>
                <GlowIcon icon={r.icon} glow={r.glow} size={32} />
                <p className="text-[12px] font-extrabold text-[#0b3b8c] leading-tight flex-1 truncate">{r.title}</p>
                {playing === r.id ? <Equalizer colour={r.glow} /> : <Play size={12} className="text-[#0b3b8c]/50" />}
              </div>
            ))}
          </div>
        </div>
      </div>
      <p className="text-[11px] text-gray-400 text-center mt-2">Hidden rhymes aren&apos;t shown. Play one here to see it glow.</p>
    </div>
  );
}

function RhymeEditor({ initial, editing, file: firstFile, onClose, onSaved }: { initial: Draft; editing: Rhyme | null; file?: File | null; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState<Draft>(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const player = usePlayer();
  const set = (patch: Partial<Draft>) => setD((v) => ({ ...v, ...patch }));
  const src = sound(d);
  const close = () => { player.stop(); onClose(); };

  const pick = async (given: File | undefined | null) => {
    if (!given) return;
    let f: File = given;
    const name = given.name; // the title comes from the file chosen (a video's too)
    setError('');
    if (!isAudio(f)) return setError('That is not a recording — use an MP3 or MP4 (M4A, WAV, OGG work too)');
    player.stop();
    try {
      // a video: only its sound goes up
      if (isVideo(f)) {
        setBusy('Taking the sound out of the video…');
        f = await soundOfVideo(f);
      }
      if (f.size > MAX_MB * 1024 * 1024) throw new Error(`The recording is over ${MAX_MB} MB — please use a shorter one or an MP3`);
      setBusy('Uploading the recording…');
      const local = URL.createObjectURL(f);
      const [audioUrl, durationSec] = await Promise.all([uploadAudio(f), durationOf(local)]);
      URL.revokeObjectURL(local);
      setD((v) => ({ ...v, audioUrl, durationSec, title: v.title.trim() ? v.title : titleFromFile(name) }));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
      if (fileInput.current) fileInput.current.value = '';
    }
  };
  // a recording dropped on the page opens this with it: upload it at once
  const started = useRef(false);
  useEffect(() => {
    if (firstFile && !started.current) {
      started.current = true;
      pick(firstFile);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstFile]);

  const save = async () => {
    setError('');
    if (!d.title.trim()) return setError('Give the rhyme a title');
    if (!d.audioUrl && !d.builtin) return setError('Upload its recording');
    setBusy('Saving…');
    try {
      const body = { title: d.title.trim(), language: d.language, icon: d.icon.trim(), glow: d.glow, audioUrl: d.audioUrl, durationSec: d.durationSec, isActive: d.isActive };
      const res = await fetch(editing ? `/api/dashboard/binku/rhymes/${editing.id}` : '/api/dashboard/binku/rhymes', {
        method: editing ? 'PATCH' : 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Could not save');
      player.stop();
      onSaved();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  const label = 'block text-[10px] font-bold uppercase tracking-widest text-gray-400 mb-2';
  const live = player.playing === 'draft';
  return (
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4" onClick={close}>
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-3xl max-h-[94vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100" style={{ background: `linear-gradient(90deg, ${d.glow}22, transparent)` }}>
          <div className="flex items-center gap-3">
            <GlowIcon icon={d.icon || '🎵'} glow={d.glow} size={38} />
            <div>
              <p className="text-lg font-bold text-[#004f9f] leading-tight">{editing ? 'Edit rhyme' : 'New rhyme'}</p>
              <p className="text-xs text-gray-400">{editing?.builtin ? 'Inside the app — you can still change everything here' : 'Upload a recording, then give it a name, icon and colour'}</p>
            </div>
          </div>
          <button onClick={close} className="p-1.5 rounded-lg hover:bg-white/70 text-gray-400"><X size={18} /></button>
        </div>
        <div className="grid md:grid-cols-[230px_1fr] gap-6 p-6 overflow-y-auto">
          {/* how its card looks in the app */}
          <div>
            <label className={label}>Its card in the app</label>
            <div className="rounded-3xl p-4 text-center bg-gradient-to-b from-sky-400 to-blue-600">
              <div className="rounded-2xl bg-white/95 p-4 flex flex-col items-center gap-3 transition-shadow"
                style={{ boxShadow: live ? `0 0 0 3px ${d.glow}, 0 0 30px ${d.glow}` : `0 0 0 2px ${d.glow}88, 0 4px 14px rgba(0,0,0,.15)` }}>
                <GlowIcon icon={d.icon || '🎵'} glow={d.glow} size={64} live={live} />
                <p className="text-sm font-extrabold text-[#0b3b8c] leading-tight break-words">{d.title || 'Rhyme title'}</p>
                {live && <Equalizer colour={d.glow} />}
              </div>
              <p className="text-[11px] text-white/90 mt-2 font-semibold">{live ? 'Glowing — Binku is singing' : 'It glows while Binku sings'}</p>
            </div>
            {src && (
              <div className="mt-3">
                <button onClick={() => player.toggle('draft', src)}
                  className="w-full inline-flex items-center justify-center gap-2 bg-[#004f9f] text-white rounded-xl py-2.5 text-sm font-semibold hover:bg-[#003d7a]">
                  {live ? <Pause size={15} /> : <Play size={15} />} {live ? 'Stop' : 'Listen'} {d.durationSec ? `· ${minutes(d.durationSec)}` : ''}
                </button>
                {live && player.time.length > 0 && (
                  <div className="h-1.5 bg-gray-100 rounded-full mt-2 overflow-hidden cursor-pointer"
                    onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); player.seek((e.clientX - b.left) / b.width); }}>
                    <div className="h-full rounded-full" style={{ width: `${(player.time.at / player.time.length) * 100}%`, background: d.glow }} />
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="space-y-5">
            {/* recording */}
            <div>
              <label className={label}>1 · Recording</label>
              <input ref={fileInput} type="file" accept={ACCEPT} className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
              <div
                onClick={() => !busy && fileInput.current?.click()}
                onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => { e.preventDefault(); setDragging(false); pick(e.dataTransfer.files?.[0]); }}
                className={`rounded-2xl border-2 border-dashed px-4 py-4 flex items-center gap-3 cursor-pointer transition-colors ${dragging ? 'border-[#004f9f] bg-blue-50' : d.audioUrl ? 'border-emerald-300 bg-emerald-50/60' : 'border-gray-200 hover:border-[#004f9f]/50 hover:bg-blue-50/40'}`}>
                <div className={`w-11 h-11 rounded-xl flex items-center justify-center ${d.audioUrl ? 'bg-emerald-100 text-emerald-600' : 'bg-blue-100 text-[#004f9f]'}`}>
                  {busy && busy !== 'Saving…' ? <Loader2 size={20} className="animate-spin" /> : d.audioUrl ? <Headphones size={20} /> : <Upload size={20} />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-gray-700">
                    {busy && busy !== 'Saving…' ? busy : d.audioUrl ? `Recording ready${d.durationSec ? ` · ${minutes(d.durationSec)}` : ''}` : d.builtin ? "Using the app's own recording" : 'Drop the recording here, or click to choose'}
                  </p>
                  <p className="text-[11px] text-gray-400">{d.audioUrl || d.builtin ? 'Click or drop another file to replace it · ' : ''}MP3 or MP4 (a video: just its sound is used) · M4A, WAV, OGG too · up to {MAX_MB} MB</p>
                </div>
              </div>
              {d.builtin && d.audioUrl && (
                <button onClick={() => set({ audioUrl: null, durationSec: null })}
                  className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-gray-500 hover:text-gray-700 px-2 py-1 rounded-lg hover:bg-gray-100">
                  <RotateCcw size={13} /> Use the app&apos;s own recording again
                </button>
              )}
            </div>
            {/* title */}
            <div>
              <label className={label}>2 · Title</label>
              <input value={d.title} maxLength={60} onChange={(e) => set({ title: e.target.value })} placeholder={d.language === 'hindi' ? 'जैसे: मछली जल की रानी' : 'e.g. Twinkle Twinkle Little Star'}
                className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm font-semibold focus:outline-none focus:border-[#004f9f] focus:ring-2 focus:ring-blue-100" />
            </div>
            {/* list */}
            <div>
              <label className={label}>3 · List</label>
              <div className="grid grid-cols-2 gap-2">
                {LISTS.map((l) => (
                  <button key={l.id} onClick={() => set({ language: l.id })}
                    className={`rounded-xl border-2 px-3 py-2.5 text-sm font-semibold flex items-center justify-center gap-2 ${d.language === l.id ? 'border-[#004f9f] bg-blue-50 text-[#004f9f]' : 'border-gray-100 text-gray-500 hover:border-gray-300'}`}>
                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${l.tone}`}>{l.badge}</span> {l.label}
                  </button>
                ))}
              </div>
            </div>
            {/* icon */}
            <div>
              <label className={label}>4 · Icon</label>
              <div className="grid grid-cols-9 sm:grid-cols-12 gap-1.5">
                {ICONS.map((i) => (
                  <button key={i} onClick={() => set({ icon: i })}
                    className={`aspect-square rounded-lg text-lg flex items-center justify-center transition-transform ${d.icon === i ? 'bg-blue-100 ring-2 ring-[#004f9f] scale-110' : 'bg-gray-50 hover:bg-gray-100 hover:scale-105'}`}>{i}</button>
                ))}
              </div>
              <input value={ICONS.includes(d.icon) ? '' : d.icon} onChange={(e) => set({ icon: e.target.value.slice(0, 16) || '🎵' })} placeholder="Or type / paste any emoji…"
                className="mt-2 w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-[#004f9f]" />
            </div>
            {/* glow */}
            <div>
              <label className={label}>5 · Glow colour</label>
              <div className="flex flex-wrap items-center gap-2">
                {GLOWS.map((g) => (
                  <button key={g} onClick={() => set({ glow: g })} title={g}
                    className={`w-8 h-8 rounded-full transition-transform ${d.glow.toUpperCase() === g ? 'ring-2 ring-offset-2 ring-gray-700 scale-110' : 'hover:scale-110'}`} style={{ background: g }} />
                ))}
                <label className="w-8 h-8 rounded-full border-2 border-dashed border-gray-300 flex items-center justify-center cursor-pointer overflow-hidden relative" title="Any colour">
                  <Plus size={14} className="text-gray-400" />
                  <input type="color" value={d.glow} onChange={(e) => set({ glow: e.target.value.toUpperCase() })} className="absolute inset-0 opacity-0 cursor-pointer" />
                </label>
              </div>
            </div>
            <div className="flex items-center justify-between rounded-xl bg-gray-50 px-4 py-3">
              <div>
                <p className="text-sm font-semibold text-gray-700">Show it to children</p>
                <p className="text-[11px] text-gray-400">Hidden rhymes stay here but aren&apos;t in the app</p>
              </div>
              <Switch on={d.isActive} onChange={() => set({ isActive: !d.isActive })} title="Show it to children" />
            </div>
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-gray-100 bg-gray-50/60">
          <p className="text-sm text-red-500">{error}</p>
          <div className="flex gap-2">
            <button onClick={close} className="px-4 py-2 rounded-xl text-sm font-semibold text-gray-500 hover:bg-gray-100">Cancel</button>
            <button onClick={save} disabled={!!busy}
              className="inline-flex items-center gap-2 bg-[#004f9f] text-white px-5 py-2 rounded-xl text-sm font-semibold hover:bg-[#003d7a] disabled:opacity-60 shadow-sm">
              {busy && <Loader2 size={15} className="animate-spin" />} {busy ?? (editing ? 'Save changes' : 'Add rhyme')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function RhymesTab() {
  const [rhymes, setRhymes] = useState<Rhyme[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [language, setLanguage] = useState<Language>('english');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'shown' | 'hidden'>('all');
  const [editor, setEditor] = useState<{ rhyme: Rhyme | null; draft: Draft; file?: File | null } | null>(null);
  const [queue, setQueue] = useState<File[]>([]); // more recordings dropped at once: one editor after another
  const [busy, setBusy] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const player = usePlayer();

  const load = useCallback(
    () =>
      fetch('/api/dashboard/binku/rhymes', { headers: authHeaders() })
        .then(async (r) => {
          const data = await r.json();
          if (!r.ok) throw new Error(data.message || 'Could not load the rhymes');
          setRhymes(data.rhymes);
          setLoadError('');
        })
        .catch((e) => setLoadError(e.message)),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);

  const lists = useMemo(() => Object.fromEntries(LISTS.map((l) => [l.id, (rhymes ?? []).filter((r) => r.language === l.id)])) as Record<Language, Rhyme[]>, [rhymes]);
  const list = lists[language];
  const visible = list.filter((r) => (filter === 'all' || (filter === 'shown') === r.isActive) && (!query.trim() || r.title.toLowerCase().includes(query.trim().toLowerCase())));
  const filtered = visible.length !== list.length;
  const count = (fn: (r: Rhyme) => boolean) => (rhymes ?? []).filter(fn).length;

  const patch = async (r: Rhyme, body: Partial<Rhyme>) => {
    setBusy(r.id);
    setRhymes((all) => all?.map((x) => (x.id === r.id ? { ...x, ...body } : x)) ?? all); // at once
    await fetch(`/api/dashboard/binku/rhymes/${r.id}`, { method: 'PATCH', headers: { ...authHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    await load();
    setBusy(null);
  };
  const remove = async (r: Rhyme) => {
    if (!confirm(`Remove "${r.title}"? Children won't see it any more.`)) return;
    if (player.playing === r.id) player.stop();
    setBusy(r.id);
    const res = await fetch(`/api/dashboard/binku/rhymes/${r.id}`, { method: 'DELETE', headers: authHeaders() });
    if (!res.ok) alert((await res.json().catch(() => ({}))).message || 'Could not remove it');
    await load();
    setBusy(null);
  };
  const saveOrder = async (next: Rhyme[]) => {
    setRhymes((all) => (all ? [...all.filter((r) => r.language !== language), ...next] : all)); // at once
    await fetch('/api/dashboard/binku/rhymes/reorder', {
      method: 'POST', headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ language, ids: next.map((r) => r.id) }),
    });
    load();
  };
  const move = (id: string, by: number) => {
    const next = [...list];
    const from = next.findIndex((r) => r.id === id);
    const to = from + by;
    if (from < 0 || to < 0 || to >= next.length) return;
    [next[from], next[to]] = [next[to], next[from]];
    saveOrder(next);
  };
  const dropOn = (targetId: string) => {
    if (!dragId || dragId === targetId) return;
    const next = list.filter((r) => r.id !== dragId);
    const dragged = list.find((r) => r.id === dragId)!;
    next.splice(next.findIndex((r) => r.id === targetId) + (list.findIndex((r) => r.id === dragId) < list.findIndex((r) => r.id === targetId) ? 1 : 0), 0, dragged);
    saveOrder(next);
  };

  const blank = (lang: Language): Draft => ({ title: '', language: lang, icon: '🎵', glow: GLOWS[(lists[lang].length * 5) % GLOWS.length], audioUrl: null, durationSec: null, isActive: true, builtin: null });
  const add = (file?: File | null) => setEditor({ rhyme: null, draft: blank(language), file });
  const edit = (r: Rhyme) =>
    setEditor({ rhyme: r, draft: { title: r.title, language: r.language, icon: r.icon, glow: r.glow, audioUrl: r.audioUrl, durationSec: r.durationSec, isActive: r.isActive, builtin: r.builtin } });
  const nextFromQueue = () => {
    const [first, ...rest] = queue;
    setQueue(rest);
    if (first) add(first);
    else setEditor(null);
  };
  // recordings dropped anywhere on the tab: an editor for each, one after another
  const dropFiles = (files: FileList | null) => {
    const audio = Array.from(files ?? []).filter(isAudio);
    if (!audio.length) return;
    const [first, ...rest] = audio;
    setQueue(rest);
    add(first);
  };

  if (loadError) {
    return <div className="bg-red-50 border border-red-100 text-red-600 rounded-2xl p-5 text-sm">{loadError}</div>;
  }
  if (!rhymes) {
    return <div className="flex items-center gap-2 text-gray-400 text-sm p-8"><Loader2 className="w-4 h-4 animate-spin" /> Loading rhymes…</div>;
  }

  return (
    <div className="space-y-5"
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDropping(true); } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDropping(false); }}
      onDrop={(e) => { if (e.dataTransfer.files?.length) { e.preventDefault(); setDropping(false); dropFiles(e.dataTransfer.files); } }}>
      {/* header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2"><Music size={20} className="text-[#004f9f]" /> Rhymes</h2>
          <p className="text-xs text-gray-400 mt-0.5">What Binku sings in the app, in this order. Changes reach children the next time they open Rhymes.</p>
        </div>
        <button onClick={() => add()}
          className="inline-flex items-center gap-2 bg-[#004f9f] text-white px-4 py-2.5 rounded-xl text-sm font-semibold hover:bg-[#003d7a] shadow-sm">
          <Plus size={16} /> New rhyme
        </button>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard icon={<Music size={18} />} label="Shown to children" value={`${count((r) => r.isActive)} / ${rhymes.length}`} tone="bg-blue-50 text-[#004f9f]" />
        <StatCard icon={<span className="text-xs font-bold">EN</span>} label="English rhymes" value={lists.english.length} tone="bg-sky-50 text-sky-700" />
        <StatCard icon={<span className="text-sm font-bold">हि</span>} label="Hindi rhymes" value={lists.hindi.length} tone="bg-orange-50 text-orange-700" />
        <StatCard icon={<CloudUpload size={18} />} label="Uploaded here" value={count((r) => !!r.audioUrl)} tone="bg-emerald-50 text-emerald-700" />
      </div>

      <div className="grid xl:grid-cols-[1fr_290px] gap-5 items-start">
        <div className="bg-white border border-gray-100 rounded-2xl shadow-sm overflow-hidden">
          {/* toolbar */}
          <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-gray-100 bg-gray-50/50">
            <div className="flex bg-gray-100 rounded-xl p-1">
              {LISTS.map((l) => (
                <button key={l.id} onClick={() => setLanguage(l.id)}
                  className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold flex items-center gap-2 transition-colors ${language === l.id ? 'bg-white text-[#004f9f] shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>
                  <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${l.tone}`}>{l.badge}</span>
                  {l.label}
                  <span className="text-xs text-gray-400 font-normal">{lists[l.id].length}</span>
                </button>
              ))}
            </div>
            <div className="relative flex-1 min-w-[160px]">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search rhymes…"
                className="w-full bg-white border border-gray-200 rounded-xl pl-8 pr-3 py-2 text-sm focus:outline-none focus:border-[#004f9f]" />
            </div>
            <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}
              className="bg-white border border-gray-200 rounded-xl px-3 py-2 text-sm text-gray-600 focus:outline-none focus:border-[#004f9f]">
              <option value="all">All</option>
              <option value="shown">Shown</option>
              <option value="hidden">Hidden</option>
            </select>
          </div>

          {/* the list */}
          {visible.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-3xl">🎵</p>
              <p className="text-sm font-semibold text-gray-600 mt-2">{list.length ? 'No rhymes match' : 'No rhymes in this list yet'}</p>
              {!list.length && <button onClick={() => add()} className="mt-3 text-sm font-semibold text-[#004f9f] hover:underline">Upload the first one</button>}
            </div>
          ) : (
            <ul>
              {visible.map((r) => {
                const i = list.findIndex((x) => x.id === r.id);
                const live = player.playing === r.id;
                const src = sound(r);
                return (
                  <li key={r.id}
                    draggable={!filtered}
                    onDragStart={(e) => { setDragId(r.id); e.dataTransfer.effectAllowed = 'move'; }}
                    onDragEnd={() => { setDragId(null); setOverId(null); }}
                    onDragOver={(e) => { if (dragId) { e.preventDefault(); setOverId(r.id); } }}
                    onDrop={(e) => { if (dragId) { e.preventDefault(); e.stopPropagation(); dropOn(r.id); setDragId(null); setOverId(null); } }}
                    className={`group relative border-b border-gray-50 last:border-0 transition-colors ${live ? '' : 'hover:bg-gray-50/70'} ${dragId === r.id ? 'opacity-40' : ''} ${overId === r.id && dragId !== r.id ? 'bg-blue-50' : ''} ${busy === r.id ? 'animate-pulse' : ''}`}
                    style={live ? { background: `linear-gradient(90deg, ${r.glow}1f, transparent 70%)` } : undefined}>
                    <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full" style={{ background: r.isActive ? r.glow : '#d1d5db' }} />
                    <div className="flex items-center gap-3 pl-3 pr-4 py-3">
                      <div className={`flex items-center ${filtered ? 'opacity-0 pointer-events-none' : ''}`}>
                        <GripVertical size={16} className="text-gray-300 cursor-grab active:cursor-grabbing group-hover:text-gray-400" />
                        <div className="flex flex-col opacity-0 group-hover:opacity-100 transition-opacity">
                          <button onClick={() => move(r.id, -1)} disabled={i === 0} className="p-0.5 text-gray-400 hover:text-gray-700 disabled:opacity-30" title="Move up"><ArrowUp size={12} /></button>
                          <button onClick={() => move(r.id, 1)} disabled={i === list.length - 1} className="p-0.5 text-gray-400 hover:text-gray-700 disabled:opacity-30" title="Move down"><ArrowDown size={12} /></button>
                        </div>
                      </div>
                      <span className="w-5 text-xs text-gray-300 font-bold text-right tabular-nums">{i + 1}</span>
                      <GlowIcon icon={r.icon} glow={r.glow} live={live} />
                      <div className={`flex-1 min-w-0 ${r.isActive ? '' : 'opacity-50'}`}>
                        <p className="text-[15px] font-semibold text-gray-800 truncate flex items-center gap-2">
                          {r.title} {live && <Equalizer colour={r.glow} />}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                          {r.audioUrl ? (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">{r.builtin ? 'NEW RECORDING' : 'UPLOADED'}</span>
                          ) : (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-gray-100 text-gray-500">IN THE APP</span>
                          )}
                          {!r.isActive && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700">HIDDEN</span>}
                          {live && player.time.length > 0 ? (
                            <span className="text-[11px] text-gray-500 tabular-nums">{minutes(player.time.at)} / {minutes(player.time.length)}</span>
                          ) : r.durationSec ? <span className="text-[11px] text-gray-400 tabular-nums">{minutes(r.durationSec)}</span> : null}
                        </div>
                      </div>
                      <button onClick={() => player.toggle(r.id, src)} disabled={!src} title={live ? 'Stop' : 'Listen'}
                        className="w-10 h-10 rounded-full flex items-center justify-center transition-all shadow-sm hover:scale-105"
                        style={live ? { background: r.glow, color: '#fff' } : { background: `${r.glow}22`, color: '#004f9f' }}>
                        {live ? <Pause size={16} /> : <Play size={16} className="ml-0.5" />}
                      </button>
                      <Switch on={r.isActive} onChange={() => patch(r, { isActive: !r.isActive })} title={r.isActive ? 'Shown — click to hide' : 'Hidden — click to show'} />
                      <div className="flex items-center">
                        <button onClick={() => edit(r)} title="Edit" className="p-2 rounded-lg text-gray-400 hover:bg-blue-50 hover:text-[#004f9f]"><Pencil size={15} /></button>
                        <button onClick={() => remove(r)} disabled={!!r.builtin} title={r.builtin ? 'Inside the app: hide it instead' : 'Remove'}
                          className="p-2 rounded-lg text-gray-400 hover:bg-red-50 hover:text-red-500 disabled:opacity-25 disabled:hover:bg-transparent disabled:hover:text-gray-400"><Trash2 size={15} /></button>
                      </div>
                    </div>
                    {live && player.time.length > 0 && (
                      <div className="h-1 bg-gray-100 cursor-pointer"
                        onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); player.seek((e.clientX - b.left) / b.width); }}>
                        <div className="h-full transition-[width] duration-200" style={{ width: `${(player.time.at / player.time.length) * 100}%`, background: r.glow }} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {/* drop zone */}
          <button onClick={() => add()}
            className={`w-full flex items-center justify-center gap-3 px-4 py-5 border-t-2 border-dashed transition-colors ${dropping ? 'border-[#004f9f] bg-blue-50' : 'border-gray-100 hover:bg-blue-50/40'}`}>
            <CloudUpload size={20} className="text-[#004f9f]" />
            <span className="text-sm text-gray-500"><b className="text-[#004f9f]">Drop recordings here</b> or click to add a {language === 'english' ? 'English' : 'Hindi'} rhyme</span>
          </button>
          {filtered && <p className="text-[11px] text-gray-400 px-4 pb-3">Clear the search and filter to reorder.</p>}
        </div>

        <PhonePreview rhymes={list} language={language} playing={player.playing} />
      </div>

      <p className="text-[11px] text-gray-400 flex items-center gap-1"><Sparkles size={12} /> Drag the ⋮⋮ handle to reorder. The rhymes inside the app can be renamed, recoloured, moved, hidden or given a new recording, but not removed.</p>

      {dropping && (
        <div className="fixed inset-0 z-40 pointer-events-none bg-[#004f9f]/10 border-4 border-dashed border-[#004f9f] rounded-3xl flex items-center justify-center">
          <div className="bg-white rounded-2xl shadow-xl px-6 py-4 flex items-center gap-3">
            <CloudUpload className="text-[#004f9f]" /> <span className="font-semibold text-gray-700">Drop to add {language === 'english' ? 'English' : 'Hindi'} rhymes</span>
          </div>
        </div>
      )}

      {editor && (
        <RhymeEditor key={editor.file ? `${editor.file.name}:${editor.file.size}:${queue.length}` : editor.rhyme?.id ?? 'new'}
          initial={editor.draft} editing={editor.rhyme} file={editor.file}
          onClose={() => { setQueue([]); setEditor(null); }}
          onSaved={() => { load(); if (queue.length) nextFromQueue(); else setEditor(null); }} />
      )}
      {editor && queue.length > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[60] bg-gray-900 text-white text-sm rounded-full px-4 py-2 shadow-lg">
          {queue.length} more recording{queue.length > 1 ? 's' : ''} to add after this one
        </div>
      )}
    </div>
  );
}
