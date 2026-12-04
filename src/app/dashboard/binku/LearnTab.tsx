'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, BookOpen, Check, Clock, Eye, EyeOff, ImagePlus, Loader2, Minus, Music, Pause, Pencil, Play,
  Plus, Sparkles, Timer, Trash2, Upload, Wand2, X,
} from 'lucide-react';
import { ACCEPT, authHeaders, durationOf, prepareRecording, uploadAudio, uploadImage } from './binkuMedia';
import { BUILTIN_TOPICS } from './learnBuiltins';

// Dashboard → Binku → Learn: the topics in Learn with Me in the Mittmee app. A topic is a tile in the
// picker and a song Binku sings, with a card in his speech cloud for each thing sung (big writing, a line
// under it, a picture), each at the second it is sung. Alphabets and Counting are made inside the app:
// they can be renamed, recoloured, moved or hidden here.

interface Palette { fill: string; rim: string; deep: string; button: string; color: string }
interface Card { id: string; big: string; word: string; imageUrl: string | null; color: string; at: number | null }
interface Topic {
  id: string;
  title: string;
  builtin: string | null;
  palette: Palette;
  imageUrl: string | null;
  audioUrl: string | null;
  durationSec: number | null;
  cards: Card[];
  comingSoon: boolean;
  isActive: boolean;
  sortOrder: number;
  missing: string | null;
}
type Draft = Omit<Topic, 'id' | 'sortOrder' | 'missing'>;

// Tile colours, like Alphabets' and Counting's in the app.
const PALETTES: { name: string; palette: Palette }[] = [
  { name: 'Purple', palette: { fill: '#DFBCFC', rim: '#F1DEFF', deep: '#A67AEE', button: '#843CF9', color: '#4B2A94' } },
  { name: 'Green', palette: { fill: '#CDF7B9', rim: '#E8FFDD', deep: '#86DB6C', button: '#12C42B', color: '#1F6B3A' } },
  { name: 'Orange', palette: { fill: '#FFD9B0', rim: '#FFEBD6', deep: '#F4A259', button: '#F2780C', color: '#8A3F06' } },
  { name: 'Blue', palette: { fill: '#BFE0FF', rim: '#E0F0FF', deep: '#6EAEF0', button: '#1F7BEA', color: '#174A8C' } },
  { name: 'Pink', palette: { fill: '#FFC8E1', rim: '#FFE3F0', deep: '#F27BB2', button: '#EC3F8D', color: '#8C1E52' } },
  { name: 'Yellow', palette: { fill: '#FFF0A8', rim: '#FFF8D6', deep: '#F2CB3D', button: '#E8A400', color: '#7A5600' } },
  { name: 'Teal', palette: { fill: '#B5F0E8', rim: '#DDFAF5', deep: '#5CCFC0', button: '#0FA89A', color: '#0B5F57' } },
  { name: 'Red', palette: { fill: '#FFC2C2', rim: '#FFE0E0', deep: '#F07474', button: '#E5383B', color: '#8A1C1E' } },
];
const INK = ['#F20D16', '#0166F3', '#FDC504', '#37C303', '#FB2297', '#9C1EF3', '#FC6C01', '#04B7FC', '#4B2A94', '#1F6B3A', '#5B3A1E', '#22232B'];
const REACTION_LAG = 0.2; // a tap comes a moment after the sound: times are moved this much earlier (as in the app)

// Ready-made card lists to start a topic from (pictures are added after).
const STARTERS: { name: string; title: string; cards: [string, string, string][] }[] = [
  { name: 'Colours', title: 'Colours', cards: [['Red', 'Red like an apple', '#F20D16'], ['Blue', 'Blue like the sky', '#0166F3'], ['Yellow', 'Yellow like the sun', '#FDC504'], ['Green', 'Green like a leaf', '#37C303'], ['Pink', 'Pink like a flower', '#FB2297'], ['Purple', 'Purple like grapes', '#9C1EF3'], ['Orange', 'Orange like an orange', '#FC6C01'], ['Black', 'Black like the night', '#22232B'], ['White', 'White like milk', '#8A99A8'], ['Brown', 'Brown like a bear', '#5B3A1E']] },
  { name: 'Shapes', title: 'Shapes', cards: [['Circle', 'A round circle', '#F20D16'], ['Square', 'Four equal sides', '#0166F3'], ['Triangle', 'Three sides', '#37C303'], ['Rectangle', 'Two long sides', '#FC6C01'], ['Star', 'A shining star', '#FDC504'], ['Heart', 'A loving heart', '#FB2297'], ['Oval', 'Like an egg', '#9C1EF3'], ['Diamond', 'Like a kite', '#04B7FC']] },
  { name: 'Days of the week', title: 'Days', cards: [['Monday', 'Day one', '#F20D16'], ['Tuesday', 'Day two', '#FC6C01'], ['Wednesday', 'Day three', '#FDC504'], ['Thursday', 'Day four', '#37C303'], ['Friday', 'Day five', '#04B7FC'], ['Saturday', 'Day six', '#0166F3'], ['Sunday', 'Day seven', '#9C1EF3']] },
  { name: 'Fruits', title: 'Fruits', cards: [['Apple', 'A is for apple', '#F20D16'], ['Banana', 'Long and yellow', '#FDC504'], ['Mango', 'King of fruits', '#FC6C01'], ['Grapes', 'Small and sweet', '#9C1EF3'], ['Orange', 'Round and juicy', '#FC6C01'], ['Watermelon', 'Green outside, red inside', '#37C303'], ['Strawberry', 'Red with seeds', '#FB2297'], ['Pineapple', 'Spiky and sweet', '#E8A400']] },
  { name: 'Animals', title: 'Animals', cards: [['Lion', 'The king of the jungle', '#E8A400'], ['Elephant', 'Big with a long trunk', '#5B6B7C'], ['Monkey', 'Loves bananas', '#5B3A1E'], ['Tiger', 'Orange with stripes', '#FC6C01'], ['Giraffe', 'A very long neck', '#E8A400'], ['Zebra', 'Black and white stripes', '#22232B'], ['Cow', 'Gives us milk', '#5B3A1E'], ['Dog', 'Our best friend', '#5B3A1E']] },
  { name: 'Hindi vowels (स्वर)', title: 'स्वर', cards: [['अ', 'अ से अनार', '#F20D16'], ['आ', 'आ से आम', '#FC6C01'], ['इ', 'इ से इमली', '#37C303'], ['ई', 'ई से ईख', '#0166F3'], ['उ', 'उ से उल्लू', '#9C1EF3'], ['ऊ', 'ऊ से ऊन', '#FB2297'], ['ए', 'ए से एड़ी', '#04B7FC'], ['ऐ', 'ऐ से ऐनक', '#E8A400'], ['ओ', 'ओ से ओखली', '#F20D16'], ['औ', 'औ से औरत', '#0166F3'], ['अं', 'अं से अंगूर', '#37C303'], ['अः', 'अः', '#9C1EF3']] },
  { name: 'Numbers 11–20', title: '11 to 20', cards: [['11', 'Eleven', '#F20D16'], ['12', 'Twelve', '#0166F3'], ['13', 'Thirteen', '#FDC504'], ['14', 'Fourteen', '#37C303'], ['15', 'Fifteen', '#FB2297'], ['16', 'Sixteen', '#9C1EF3'], ['17', 'Seventeen', '#FC6C01'], ['18', 'Eighteen', '#04B7FC'], ['19', 'Nineteen', '#F20D16'], ['20', 'Twenty', '#0166F3']] },
];

const newId = () => Math.random().toString(36).slice(2, 10);
const fmt = (s: number | null | undefined) => (s == null || !Number.isFinite(s) ? '–' : `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`);
const tilePicture = (t: { builtin: string | null; imageUrl: string | null }) => t.imageUrl || (t.builtin ? `/binku/learn/${t.builtin}.png` : null);

// What is still missing before children can open it (as the server checks).
function missingOf(d: Draft): string | null {
  if (d.builtin) return null;
  if (!d.audioUrl) return 'Upload its song';
  if (!d.cards.length) return 'Add its cards';
  const untimed = d.cards.findIndex((c) => c.at == null);
  if (untimed >= 0) return `Card ${untimed + 1} has no time yet`;
  for (let i = 1; i < d.cards.length; i++) if ((d.cards[i].at as number) < (d.cards[i - 1].at as number)) return `Card ${i + 1} is timed before card ${i}`;
  return null;
}
// The card being sung `seconds` into the song.
function cardAt(cards: Card[], seconds: number): number {
  let at = -1;
  cards.forEach((c, i) => {
    if (c.at != null && seconds >= c.at) at = i;
  });
  return at;
}

// A topic's tile, as in the app's picker.
function Tile({ title, palette, picture, size = 150, soon = false }: { title: string; palette: Palette; picture: string | null; size?: number; soon?: boolean }) {
  return (
    <div className="relative flex flex-col items-center justify-between overflow-hidden"
      style={{ width: size, height: size, background: palette.fill, borderRadius: size * 0.2, border: `${Math.max(3, size * 0.03)}px solid ${palette.rim}`, borderBottom: `${Math.max(5, size * 0.06)}px solid ${palette.deep}`, padding: size * 0.07 }}>
      <div className="flex-1 w-full flex items-center justify-center min-h-0">
        {picture ? <img src={picture} alt="" className="max-w-[85%] max-h-full object-contain drop-shadow" /> : <ImagePlus size={size * 0.25} style={{ color: palette.deep }} />}
      </div>
      <div className="rounded-full px-3 flex items-center justify-center w-full" style={{ background: palette.button, height: size * 0.22 }}>
        <span className="text-white font-extrabold truncate" style={{ fontSize: Math.max(11, size * 0.1) }}>{title || 'Topic'}</span>
      </div>
      {soon && <span className="absolute top-2 right-2 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-white/90" style={{ color: palette.color }}>SOON</span>}
    </div>
  );
}

// Binku's speech cloud with one card in it, as in the app.
function CloudCard({ card, title, palette }: { card: Card | null; title: string; palette: Palette }) {
  return (
    <div className="bg-white rounded-[28px] shadow-lg px-4 py-3 min-h-[96px] flex items-center justify-center gap-3 relative">
      <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-5 h-5 bg-white rotate-45 rounded-sm" />
      {card ? (
        <>
          <div className="text-center min-w-0">
            <p className="font-black leading-tight break-words" style={{ color: card.color, fontSize: card.big.length > 6 ? 26 : 38 }}>{card.big}</p>
            {card.word && <p className="text-[13px] font-bold text-slate-500 leading-tight">{card.word}</p>}
          </div>
          {card.imageUrl && <img src={card.imageUrl} alt="" className="w-16 h-16 object-contain shrink-0" />}
        </>
      ) : (
        <div className="text-center">
          <p className="text-xl font-black" style={{ color: palette.color }}>{title || 'Topic'}</p>
          <p className="text-[13px] font-bold text-slate-500">Tap play</p>
        </div>
      )}
    </div>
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

// The song, played here: where it is, so the cards can follow and be timed.
function useSong(src: string | null) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [state, setState] = useState({ playing: false, at: 0, length: 0 });
  useEffect(() => {
    if (!src) return;
    const a = new Audio(src);
    audio.current = a;
    let frame = 0;
    const tick = () => {
      setState({ playing: !a.paused, at: a.currentTime, length: Number.isFinite(a.duration) ? a.duration : 0 });
      if (!a.paused) frame = requestAnimationFrame(tick);
    };
    a.onplay = () => { frame = requestAnimationFrame(tick); };
    a.onpause = tick;
    a.onloadedmetadata = tick;
    a.onended = tick;
    return () => {
      cancelAnimationFrame(frame);
      a.pause();
      audio.current = null;
      setState({ playing: false, at: 0, length: 0 });
    };
  }, [src]);
  return {
    ...state,
    play: (from?: number) => {
      const a = audio.current;
      if (!a) return;
      if (from != null) a.currentTime = Math.max(0, from);
      a.play().catch(() => {});
    },
    pause: () => audio.current?.pause(),
    seek: (s: number) => { if (audio.current) audio.current.currentTime = Math.max(0, s); },
    now: () => audio.current?.currentTime ?? 0,
  };
}

// A read-only look at a topic as children get it: the tile, then the song with its cards following.
function TopicPreview({ topic, onClose, onEdit }: { topic: Topic; onClose: () => void; onEdit: () => void }) {
  // Alphabets and Counting: the app's own song and cards (a copy here, learnBuiltins.ts)
  const own = topic.builtin ? BUILTIN_TOPICS[topic.builtin] : null;
  const audioUrl = own?.audioUrl ?? topic.audioUrl;
  const cards: Card[] = own?.cards ?? topic.cards;
  const song = useSong(audioUrl);
  const builtin = false; // both kinds play here
  const current = cardAt(cards, song.at);
  const shown = current >= 0 && (song.playing || song.at > 0) ? cards[current] : null;
  const length = song.length || topic.durationSec || 0;
  const close = () => { song.pause(); onClose(); };
  const status = !topic.isActive ? 'Hidden — children do not see it' : topic.comingSoon || topic.missing ? 'Coming soon — children see the tile but cannot open it' : 'Open for children';
  return (
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-3" onClick={close}>
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-3xl max-h-[95vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-6 py-3.5 border-b border-gray-100" style={{ background: `linear-gradient(90deg, ${topic.palette.fill}, #fff 60%)` }}>
          <div>
            <p className="text-lg font-bold leading-tight" style={{ color: topic.palette.color }}>Preview “{topic.title}”</p>
            <p className="text-xs text-gray-500">{status}</p>
          </div>
          <button onClick={close} className="p-1.5 rounded-lg hover:bg-white text-gray-400"><X size={18} /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 grid md:grid-cols-[1fr_280px] gap-6">
          <div className="space-y-5">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 mb-2">Its tile in the picker</p>
              <Tile title={topic.title} palette={topic.palette} picture={tilePicture(topic)} soon={topic.comingSoon || !!topic.missing} />
            </div>
            {builtin ? (
              <div className="rounded-2xl bg-gray-50 p-4 text-sm text-gray-500 flex gap-3">
                <BookOpen size={18} className="text-gray-400 shrink-0 mt-0.5" />
                {topic.title} is made inside the app.
              </div>
            ) : (
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 mb-2">Cards ({cards.length}) — click one to hear it</p>
                {!own && topic.missing && <p className="mb-2 rounded-xl bg-amber-50 text-amber-700 text-xs font-semibold px-3 py-2">Not ready yet: {topic.missing.toLowerCase()}</p>}
                <div className="flex flex-wrap gap-2">
                  {cards.map((c, i) => (
                    <button key={c.id} disabled={c.at == null || !audioUrl} onClick={() => song.play(Math.max(0, (c.at as number) - 0.3))}
                      title={c.at == null ? 'No time yet' : `Play from ${fmt(c.at)}`}
                      className={`rounded-xl border px-3 py-1.5 text-sm font-black disabled:opacity-60 ${i === current && song.playing ? 'border-transparent' : 'border-gray-100'}`}
                      style={{ color: c.color, ...(i === current && song.playing ? { background: `${c.color}14`, boxShadow: `0 0 0 2px ${c.color}` } : {}) }}>
                      {c.imageUrl && <img src={c.imageUrl} alt="" className="inline-block w-5 h-5 object-contain mr-1 -mt-0.5" />}{c.big || '…'}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 mb-2">In the app</p>
            <div className="rounded-[2rem] bg-gray-900 p-2.5 shadow-xl">
              <div className="rounded-[1.6rem] overflow-hidden bg-gradient-to-b from-sky-300 via-sky-400 to-blue-500 h-[400px] flex flex-col p-4 relative">
                <div className="flex justify-center -mt-2 mb-3"><div className="w-14 h-3.5 rounded-full bg-gray-900" /></div>
                <CloudCard card={shown} title={topic.title} palette={topic.palette} />
                {song.at > 0 && cards.length > 0 && (
                  <p className="text-center text-[11px] font-bold text-white/90 mt-3 drop-shadow">
                    {current >= 0 ? `Card ${current + 1} of ${cards.length}` : 'The song begins…'}
                  </p>
                )}
                <div className="flex-1 flex items-end justify-center pb-6">
                  <div className="text-7xl drop-shadow-lg" style={{ transform: song.playing ? `translateY(${Math.sin(song.at * 8) * 3}px)` : undefined }}>🧸</div>
                </div>
                {length > 0 && (
                  <div className="absolute left-4 right-4 bottom-[86px] h-1.5 rounded-full bg-white/30 overflow-hidden cursor-pointer"
                    onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); song.seek(((e.clientX - b.left) / b.width) * length); }}>
                    <div className="h-full bg-white rounded-full" style={{ width: `${(song.at / length) * 100}%` }} />
                  </div>
                )}
                <div className="absolute bottom-4 left-1/2 -translate-x-1/2">
                  <button onClick={() => (song.playing ? song.pause() : song.play())} disabled={!audioUrl}
                    className="w-14 h-14 rounded-full border-4 border-white text-white flex items-center justify-center disabled:opacity-50" style={{ background: topic.palette.color }}>
                    {song.playing ? <Pause size={20} /> : <Play size={20} className="ml-0.5" />}
                  </button>
                </div>
              </div>
            </div>
            <p className="text-[11px] text-gray-400 text-center mt-2">
              {!audioUrl ? 'No song uploaded yet.' : `Press play: Binku sings and the cards follow · ${fmt(song.at)} / ${fmt(length)}`}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 px-6 py-3.5 border-t border-gray-100 bg-gray-50/60">
          <button onClick={close} className="px-4 py-2 rounded-xl text-sm font-semibold text-gray-500 hover:bg-gray-100">Close</button>
          <button onClick={() => { song.pause(); onEdit(); }} className="inline-flex items-center gap-2 text-white px-5 py-2 rounded-xl text-sm font-semibold shadow-sm" style={{ background: '#004f9f' }}>
            <Pencil size={14} /> Edit
          </button>
        </div>
      </div>
    </div>
  );
}

function TopicEditor({ initial, editing, onClose, onSaved }: { initial: Draft; editing: Topic | null; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState<Draft>(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [timing, setTiming] = useState<number | null>(null); // setting the times: the card to time next
  const set = (patch: Partial<Draft>) => setD((v) => ({ ...v, ...patch }));
  const song = useSong(d.audioUrl);
  const songInput = useRef<HTMLInputElement>(null);
  const tileInput = useRef<HTMLInputElement>(null);
  const builtin = !!d.builtin;
  const missing = missingOf(d);
  const current = cardAt(d.cards, song.at);

  const setCard = (i: number, patch: Partial<Card>) => setD((v) => ({ ...v, cards: v.cards.map((c, k) => (k === i ? { ...c, ...patch } : c)) }));
  const addCard = () => set({ cards: [...d.cards, { id: newId(), big: '', word: '', imageUrl: null, color: INK[d.cards.length % INK.length], at: null }] });
  const moveCard = (i: number, by: number) => {
    const cards = [...d.cards];
    const to = i + by;
    if (to < 0 || to >= cards.length) return;
    [cards[i], cards[to]] = [cards[to], cards[i]];
    set({ cards });
  };
  const close = () => { song.pause(); onClose(); };

  const pickSong = async (f: File | undefined) => {
    if (!f) return;
    setError('');
    try {
      const file = await prepareRecording(f, setBusy);
      setBusy('Uploading the song…');
      const local = URL.createObjectURL(file);
      const [audioUrl, durationSec] = await Promise.all([uploadAudio(file), durationOf(local)]);
      URL.revokeObjectURL(local);
      set({ audioUrl, durationSec });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
      if (songInput.current) songInput.current.value = '';
    }
  };
  const pickPicture = async (f: File | undefined, apply: (url: string) => void) => {
    if (!f) return;
    setError('');
    setBusy('Uploading the picture…');
    try {
      apply(await uploadImage(f));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  // Setting the times: the song plays from the start and each tap of "Now!" (or Space) times the next card.
  const startTiming = () => {
    setTiming(0);
    song.play(0);
  };
  const tap = useCallback(() => {
    if (timing == null) return;
    const at = Math.max(0, +(song.now() - REACTION_LAG).toFixed(2));
    setD((v) => ({ ...v, cards: v.cards.map((c, k) => (k === timing ? { ...c, at } : c)) }));
    if (timing + 1 >= d.cards.length) {
      setTiming(null);
    } else {
      setTiming(timing + 1);
    }
  }, [timing, song, d.cards.length]);
  useEffect(() => {
    if (timing == null) return;
    const key = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        tap();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [timing, tap]);
  useEffect(() => {
    if (timing != null && !song.playing && song.at > 0 && song.length && song.at >= song.length - 0.05) setTiming(null);
  }, [timing, song.playing, song.at, song.length]);

  const applyStarter = (s: (typeof STARTERS)[number]) => {
    if (d.cards.length && !confirm(`Replace the ${d.cards.length} cards with ${s.name}?`)) return;
    set({ title: d.title.trim() ? d.title : s.title, cards: s.cards.map(([big, word, color]) => ({ id: newId(), big, word, imageUrl: null, color, at: null })) });
  };

  const save = async () => {
    setError('');
    if (!d.title.trim()) return setError('Give the topic a name');
    if (d.cards.some((c) => !c.big.trim())) return setError('Every card needs its big writing');
    if (d.isActive && !d.comingSoon && missing) return setError(`${missing} — or switch on “Coming soon!” to save it for now`);
    setBusy('Saving…');
    song.pause();
    try {
      const body = builtin
        ? { title: d.title.trim(), palette: d.palette, isActive: d.isActive, comingSoon: d.comingSoon }
        : { title: d.title.trim(), palette: d.palette, imageUrl: d.imageUrl, audioUrl: d.audioUrl, durationSec: d.durationSec, cards: d.cards.map((c) => ({ ...c, big: c.big.trim(), word: c.word.trim() })), isActive: d.isActive, comingSoon: d.comingSoon };
      const res = await fetch(editing ? `/api/dashboard/binku/learn/${editing.id}` : '/api/dashboard/binku/learn', {
        method: editing ? 'PATCH' : 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Could not save');
      onSaved();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  const label = 'block text-[10px] font-bold uppercase tracking-widest text-gray-400 mb-2';
  const step = (n: number, text: string) => (
    <p className="flex items-center gap-2 text-sm font-bold text-gray-700 mb-3">
      <span className="w-6 h-6 rounded-full text-white text-xs flex items-center justify-center" style={{ background: d.palette.button }}>{n}</span> {text}
    </p>
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-3" onClick={close}>
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-6xl h-[95vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
        {/* header */}
        <div className="flex items-center justify-between px-6 py-3.5 border-b border-gray-100" style={{ background: `linear-gradient(90deg, ${d.palette.fill}, #fff 60%)` }}>
          <div className="flex items-center gap-3">
            <Tile title={d.title} palette={d.palette} picture={tilePicture(d)} size={44} />
            <div>
              <p className="text-lg font-bold leading-tight" style={{ color: d.palette.color }}>{editing ? `Edit “${editing.title}”` : 'New topic'}</p>
              <p className="text-xs text-gray-500">{builtin ? 'Made inside the app: its song and cards stay as they are' : 'Tile · song · cards · times — the preview on the right shows it as children will'}</p>
            </div>
          </div>
          <button onClick={close} className="p-1.5 rounded-lg hover:bg-white text-gray-400"><X size={18} /></button>
        </div>

        <div className="flex-1 grid lg:grid-cols-[1fr_300px] min-h-0">
          <div className="overflow-y-auto p-6 space-y-7">
            {/* 1. tile */}
            <section>
              {step(1, 'Its tile in the picker')}
              <div className="grid sm:grid-cols-[1fr_auto] gap-5">
                <div className="space-y-4">
                  <div>
                    <label className={label}>Name</label>
                    <input value={d.title} maxLength={24} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. Colours"
                      className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm font-semibold focus:outline-none focus:border-[#004f9f] focus:ring-2 focus:ring-blue-100" />
                  </div>
                  <div>
                    <label className={label}>Colours</label>
                    <div className="flex flex-wrap gap-2">
                      {PALETTES.map((p) => {
                        const on = p.palette.button === d.palette.button;
                        return (
                          <button key={p.name} onClick={() => set({ palette: p.palette })} title={p.name}
                            className={`w-10 h-10 rounded-xl transition-transform ${on ? 'ring-2 ring-offset-2 ring-gray-700 scale-110' : 'hover:scale-105'}`}
                            style={{ background: p.palette.fill, border: `3px solid ${p.palette.rim}`, borderBottom: `5px solid ${p.palette.deep}` }}>
                            <span className="block w-4 h-4 rounded-full mx-auto" style={{ background: p.palette.button }} />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  {!builtin && (
                    <div>
                      <label className={label}>Picture</label>
                      <input ref={tileInput} type="file" accept="image/*" className="hidden" onChange={(e) => { pickPicture(e.target.files?.[0], (imageUrl) => set({ imageUrl })); e.target.value = ''; }} />
                      <div className="flex items-center gap-2">
                        <button onClick={() => tileInput.current?.click()} className="inline-flex items-center gap-2 border border-gray-200 rounded-xl px-3 py-2 text-sm font-semibold text-gray-600 hover:bg-gray-50">
                          <ImagePlus size={15} /> {d.imageUrl ? 'Change picture' : 'Upload a picture'}
                        </button>
                        {d.imageUrl && <button onClick={() => set({ imageUrl: null })} className="text-xs text-gray-400 hover:text-red-500">Remove</button>}
                      </div>
                      <p className="text-[11px] text-gray-400 mt-1">A PNG with a see-through background looks best (it floats on the tile).</p>
                    </div>
                  )}
                </div>
                <div className="flex flex-col items-center gap-1">
                  <Tile title={d.title} palette={d.palette} picture={tilePicture(d)} soon={d.comingSoon} />
                  <span className="text-[11px] text-gray-400">How the tile looks</span>
                </div>
              </div>
            </section>

            {builtin ? (
              <div className="rounded-2xl bg-gray-50 p-4 text-sm text-gray-500 flex gap-3">
                <BookOpen size={18} className="text-gray-400 shrink-0 mt-0.5" />
                {d.title} is made inside the app: its song, its cards and their times are part of the app. Its name and colours here change the tile; hide it to take it out of Learn with Me.
              </div>
            ) : (
              <>
                {/* 2. song */}
                <section>
                  {step(2, 'The song Binku sings')}
                  <input ref={songInput} type="file" accept={ACCEPT} className="hidden" onChange={(e) => pickSong(e.target.files?.[0])} />
                  <div className={`rounded-2xl border-2 border-dashed px-4 py-3.5 flex items-center gap-3 ${d.audioUrl ? 'border-emerald-300 bg-emerald-50/50' : 'border-gray-200'}`}
                    onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); pickSong(e.dataTransfer.files?.[0]); }}>
                    <div className={`w-11 h-11 rounded-xl flex items-center justify-center ${d.audioUrl ? 'bg-emerald-100 text-emerald-600' : 'bg-blue-100 text-[#004f9f]'}`}>
                      {busy && busy !== 'Saving…' && !busy.includes('picture') ? <Loader2 size={20} className="animate-spin" /> : <Music size={20} />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-gray-700">{d.audioUrl ? `Song ready · ${fmt(d.durationSec)}` : 'Drop the song here (MP3 or MP4)'}</p>
                      <p className="text-[11px] text-gray-400">A video gives just its sound. Binku&apos;s mouth follows the voice by itself.</p>
                    </div>
                    <button onClick={() => songInput.current?.click()} className="inline-flex items-center gap-1.5 bg-white border border-gray-200 rounded-xl px-3 py-2 text-sm font-semibold text-gray-600 hover:bg-gray-50">
                      <Upload size={14} /> {d.audioUrl ? 'Replace' : 'Choose'}
                    </button>
                  </div>
                  {d.audioUrl && (
                    <div className="mt-3 flex items-center gap-3">
                      <button onClick={() => (song.playing ? song.pause() : song.play())}
                        className="w-10 h-10 rounded-full text-white flex items-center justify-center shrink-0" style={{ background: d.palette.button }}>
                        {song.playing ? <Pause size={16} /> : <Play size={16} className="ml-0.5" />}
                      </button>
                      {/* the song's timeline, with each card's place on it */}
                      <div className="relative flex-1 h-8 cursor-pointer" onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); song.seek(((e.clientX - b.left) / b.width) * (song.length || d.durationSec || 0)); }}>
                        <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-2 rounded-full bg-gray-100" />
                        <div className="absolute left-0 top-1/2 -translate-y-1/2 h-2 rounded-full" style={{ width: `${(song.at / (song.length || d.durationSec || 1)) * 100}%`, background: d.palette.button }} />
                        {d.cards.map((c, i) => c.at != null && (
                          <span key={c.id} title={`${i + 1}. ${c.big} · ${fmt(c.at)}`} className="absolute top-0 w-1 h-8 rounded-full -translate-x-1/2"
                            style={{ left: `${(c.at / (song.length || d.durationSec || 1)) * 100}%`, background: c.color, opacity: i === current ? 1 : 0.55 }} />
                        ))}
                      </div>
                      <span className="text-xs text-gray-500 tabular-nums w-20 text-right">{fmt(song.at)} / {fmt(song.length || d.durationSec)}</span>
                    </div>
                  )}
                </section>

                {/* 3. cards */}
                <section>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    {step(3, `The cards (${d.cards.length})`)}
                    <div className="flex flex-wrap items-center gap-1.5 -mt-3">
                      <span className="text-[11px] text-gray-400 flex items-center gap-1"><Wand2 size={12} /> Start from:</span>
                      {STARTERS.map((s) => (
                        <button key={s.name} onClick={() => applyStarter(s)} className="text-[11px] font-semibold px-2 py-1 rounded-full bg-gray-100 text-gray-600 hover:bg-gray-200">{s.name}</button>
                      ))}
                    </div>
                  </div>
                  <p className="text-[11px] text-gray-400 -mt-1 mb-3">One card for each thing sung, in the order it is sung: big writing, a line under it and a picture, as in Binku&apos;s speech cloud.</p>
                  <div className="space-y-2">
                    {d.cards.map((c, i) => (
                      <div key={c.id} className={`flex items-center gap-2 rounded-2xl border px-2.5 py-2 transition-colors ${i === current && song.playing ? 'border-transparent' : 'border-gray-100'} ${timing === i ? 'ring-2 ring-amber-400' : ''}`}
                        style={i === current && song.playing ? { background: `${c.color}14`, boxShadow: `0 0 0 2px ${c.color}` } : undefined}>
                        <div className="flex flex-col">
                          <button onClick={() => moveCard(i, -1)} disabled={i === 0} className="p-0.5 text-gray-300 hover:text-gray-600 disabled:opacity-30"><ArrowUp size={12} /></button>
                          <button onClick={() => moveCard(i, 1)} disabled={i === d.cards.length - 1} className="p-0.5 text-gray-300 hover:text-gray-600 disabled:opacity-30"><ArrowDown size={12} /></button>
                        </div>
                        <span className="w-5 text-xs font-bold text-gray-300 text-right">{i + 1}</span>
                        <label className="w-12 h-12 rounded-xl border-2 border-dashed border-gray-200 flex items-center justify-center cursor-pointer overflow-hidden hover:border-[#004f9f]/50 shrink-0" title="Picture">
                          {c.imageUrl ? <img src={c.imageUrl} alt="" className="w-full h-full object-contain" /> : <ImagePlus size={16} className="text-gray-300" />}
                          <input type="file" accept="image/*" className="hidden" onChange={(e) => { pickPicture(e.target.files?.[0], (imageUrl) => setCard(i, { imageUrl })); e.target.value = ''; }} />
                        </label>
                        <input value={c.big} maxLength={14} onChange={(e) => setCard(i, { big: e.target.value })} placeholder="Big"
                          className="w-28 border border-gray-200 rounded-lg px-2 py-2 text-base font-black focus:outline-none focus:border-[#004f9f]" style={{ color: c.color }} />
                        <input value={c.word} maxLength={40} onChange={(e) => setCard(i, { word: e.target.value })} placeholder="Line under it (optional)"
                          className="flex-1 min-w-0 border border-gray-200 rounded-lg px-2 py-2 text-sm focus:outline-none focus:border-[#004f9f]" />
                        <div className="relative group/ink">
                          <span className="block w-7 h-7 rounded-full border-2 border-white shadow cursor-pointer" style={{ background: c.color }} />
                          <div className="absolute right-0 top-8 z-10 hidden group-hover/ink:grid grid-cols-6 gap-1 bg-white rounded-xl shadow-lg p-2 border border-gray-100 w-44">
                            {INK.map((k) => <button key={k} onClick={() => setCard(i, { color: k })} className="w-6 h-6 rounded-full" style={{ background: k }} />)}
                          </div>
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button onClick={() => setCard(i, { at: c.at == null ? null : Math.max(0, +(c.at - 0.1).toFixed(2)) })} disabled={c.at == null} className="p-1 text-gray-400 hover:text-gray-700 disabled:opacity-30" title="0.1 s earlier"><Minus size={12} /></button>
                          <button onClick={() => c.at != null && song.play(Math.max(0, c.at - 0.5))} disabled={c.at == null || !d.audioUrl}
                            className={`text-xs tabular-nums font-semibold w-14 py-1 rounded-lg ${c.at == null ? 'text-amber-600 bg-amber-50' : 'text-gray-600 bg-gray-50 hover:bg-gray-100'}`} title="Play from here">
                            {c.at == null ? 'no time' : fmt(c.at)}
                          </button>
                          <button onClick={() => setCard(i, { at: c.at == null ? null : +(c.at + 0.1).toFixed(2) })} disabled={c.at == null} className="p-1 text-gray-400 hover:text-gray-700 disabled:opacity-30" title="0.1 s later"><Plus size={12} /></button>
                        </div>
                        <button onClick={() => set({ cards: d.cards.filter((_, k) => k !== i) })} className="p-1.5 text-gray-300 hover:text-red-500" title="Remove card"><Trash2 size={14} /></button>
                      </div>
                    ))}
                  </div>
                  <button onClick={addCard} className="mt-2 w-full rounded-2xl border-2 border-dashed border-gray-200 py-2.5 text-sm font-semibold text-gray-500 hover:border-[#004f9f]/40 hover:text-[#004f9f] inline-flex items-center justify-center gap-1.5">
                    <Plus size={15} /> Add a card
                  </button>
                </section>

                {/* 4. times */}
                <section>
                  {step(4, 'When each card is sung')}
                  {timing == null ? (
                    <div className="rounded-2xl bg-gray-50 p-4 flex flex-wrap items-center gap-3">
                      <Timer size={20} className="text-gray-400" />
                      <p className="flex-1 min-w-[220px] text-sm text-gray-600">
                        Press <b>Set the times</b>: the song plays from the start — tap <b>Now!</b> (or the Space bar) each time the next card is sung. Fine-tune any time with − / +, and click a time to hear it.
                      </p>
                      <button onClick={startTiming} disabled={!d.audioUrl || !d.cards.length}
                        className="inline-flex items-center gap-2 text-white px-4 py-2.5 rounded-xl text-sm font-semibold disabled:opacity-40" style={{ background: d.palette.button }}>
                        <Clock size={15} /> Set the times
                      </button>
                    </div>
                  ) : (
                    <div className="rounded-2xl p-4 flex flex-wrap items-center gap-4" style={{ background: d.palette.fill }}>
                      <div className="flex-1 min-w-[200px]">
                        <p className="text-xs font-bold uppercase tracking-wider" style={{ color: d.palette.color }}>Listening… card {timing + 1} of {d.cards.length}</p>
                        <p className="text-2xl font-black" style={{ color: d.cards[timing]?.color }}>{d.cards[timing]?.big || '…'}</p>
                        <p className="text-xs text-gray-600">Tap the moment it is sung · {fmt(song.at)}</p>
                      </div>
                      <button onClick={tap} className="px-8 py-4 rounded-2xl text-white text-xl font-black shadow-lg active:scale-95 transition-transform" style={{ background: d.palette.button }}>
                        Now! <span className="text-xs font-semibold opacity-80 block">or Space</span>
                      </button>
                      <button onClick={() => { setTiming(null); song.pause(); }} className="text-sm font-semibold text-gray-600 hover:underline">Stop</button>
                    </div>
                  )}
                </section>
              </>
            )}

            {/* showing */}
            <section className="grid sm:grid-cols-2 gap-3">
              <div className="flex items-center justify-between rounded-xl bg-gray-50 px-4 py-3">
                <div>
                  <p className="text-sm font-semibold text-gray-700">Show it to children</p>
                  <p className="text-[11px] text-gray-400">Hidden topics aren&apos;t in Learn with Me</p>
                </div>
                <Switch on={d.isActive} onChange={() => set({ isActive: !d.isActive })} title="Show it to children" />
              </div>
              <div className="flex items-center justify-between rounded-xl bg-gray-50 px-4 py-3">
                <div>
                  <p className="text-sm font-semibold text-gray-700">“Coming soon!”</p>
                  <p className="text-[11px] text-gray-400">Its tile shows, but it can&apos;t be opened yet</p>
                </div>
                <Switch on={d.comingSoon} onChange={() => set({ comingSoon: !d.comingSoon })} title="Coming soon" />
              </div>
            </section>
          </div>

          {/* preview */}
          <div className="hidden lg:flex flex-col border-l border-gray-100 bg-gray-50/60 p-5 overflow-y-auto">
            <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 mb-3">In the app</p>
            <div className="rounded-[2rem] bg-gray-900 p-2.5 shadow-xl">
              <div className="rounded-[1.6rem] overflow-hidden bg-gradient-to-b from-sky-300 via-sky-400 to-blue-500 h-[440px] flex flex-col p-4 relative">
                <div className="flex justify-center -mt-2 mb-3"><div className="w-14 h-3.5 rounded-full bg-gray-900" /></div>
                <CloudCard card={!builtin && song.playing && current >= 0 ? d.cards[current] : !builtin && current >= 0 && song.at > 0 ? d.cards[current] : null} title={d.title} palette={d.palette} />
                <div className="flex-1 flex items-end justify-center pb-6">
                  <div className="text-7xl drop-shadow-lg" style={{ transform: song.playing ? `translateY(${Math.sin(song.at * 8) * 3}px)` : undefined }}>🧸</div>
                </div>
                <div className="absolute bottom-4 left-1/2 -translate-x-1/2">
                  <button onClick={() => (song.playing ? song.pause() : song.play())} disabled={!d.audioUrl}
                    className="w-14 h-14 rounded-full border-4 border-white text-white flex items-center justify-center disabled:opacity-50" style={{ background: d.palette.color }}>
                    {song.playing ? <Pause size={20} /> : <Play size={20} className="ml-0.5" />}
                  </button>
                </div>
              </div>
            </div>
            <p className="text-[11px] text-gray-400 text-center mt-2">{builtin ? 'Its cards are inside the app.' : 'Play to see the cards follow the song.'}</p>
            {!builtin && (
              <div className={`mt-4 rounded-xl px-3 py-2.5 text-xs font-semibold flex items-start gap-2 ${missing ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}>
                {missing ? <Sparkles size={14} className="shrink-0 mt-0.5" /> : <Check size={14} className="shrink-0 mt-0.5" />}
                {missing ? `To finish: ${missing.toLowerCase()}` : 'Ready for children'}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 px-6 py-3.5 border-t border-gray-100 bg-gray-50/60">
          <p className="text-sm text-red-500">{error || (busy && busy !== 'Saving…' ? busy : '')}</p>
          <div className="flex gap-2">
            <button onClick={close} className="px-4 py-2 rounded-xl text-sm font-semibold text-gray-500 hover:bg-gray-100">Cancel</button>
            <button onClick={save} disabled={!!busy}
              className="inline-flex items-center gap-2 text-white px-5 py-2 rounded-xl text-sm font-semibold disabled:opacity-60 shadow-sm" style={{ background: '#004f9f' }}>
              {busy === 'Saving…' && <Loader2 size={15} className="animate-spin" />} {busy === 'Saving…' ? 'Saving…' : editing ? 'Save changes' : 'Add topic'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LearnTab() {
  const [topics, setTopics] = useState<Topic[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [editor, setEditor] = useState<{ topic: Topic | null; draft: Draft } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState<Topic | null>(null);

  const load = useCallback(
    () =>
      fetch('/api/dashboard/binku/learn', { headers: authHeaders() })
        .then(async (r) => {
          const data = await r.json();
          if (!r.ok) throw new Error(data.message || 'Could not load the topics');
          setTopics(data.topics);
          setLoadError('');
        })
        .catch((e) => setLoadError(e.message)),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);

  const patch = async (t: Topic, body: Partial<Topic>) => {
    setBusy(t.id);
    const res = await fetch(`/api/dashboard/binku/learn/${t.id}`, { method: 'PATCH', headers: { ...authHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) alert((await res.json().catch(() => ({}))).message || 'Could not change it');
    await load();
    setBusy(null);
  };
  const remove = async (t: Topic) => {
    if (!confirm(`Remove “${t.title}”? Children won't see it any more.`)) return;
    setBusy(t.id);
    const res = await fetch(`/api/dashboard/binku/learn/${t.id}`, { method: 'DELETE', headers: authHeaders() });
    if (!res.ok) alert((await res.json().catch(() => ({}))).message || 'Could not remove it');
    await load();
    setBusy(null);
  };
  const move = async (i: number, by: number) => {
    if (!topics) return;
    const next = [...topics];
    const to = i + by;
    if (to < 0 || to >= next.length) return;
    [next[i], next[to]] = [next[to], next[i]];
    setTopics(next);
    await fetch('/api/dashboard/binku/learn/reorder', { method: 'POST', headers: { ...authHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: next.map((t) => t.id) }) });
    load();
  };
  const add = () =>
    setEditor({ topic: null, draft: { title: '', builtin: null, palette: PALETTES[(topics?.length ?? 0) % PALETTES.length].palette, imageUrl: null, audioUrl: null, durationSec: null, cards: [], comingSoon: false, isActive: true } });
  const edit = (t: Topic) =>
    setEditor({ topic: t, draft: { title: t.title, builtin: t.builtin, palette: t.palette, imageUrl: t.imageUrl, audioUrl: t.audioUrl, durationSec: t.durationSec, cards: t.cards, comingSoon: t.comingSoon, isActive: t.isActive } });

  if (loadError) return <div className="bg-red-50 border border-red-100 text-red-600 rounded-2xl p-5 text-sm">{loadError}</div>;
  if (!topics) return <div className="flex items-center gap-2 text-gray-400 text-sm p-8"><Loader2 className="w-4 h-4 animate-spin" /> Loading topics…</div>;

  const live = topics.filter((t) => t.isActive && !t.comingSoon && !t.missing).length;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2"><BookOpen size={20} className="text-[#004f9f]" /> Learn with Me</h2>
          <p className="text-xs text-gray-400 mt-0.5">
            Topics Binku teaches by singing, with a card for each thing sung. {live} open for children · {topics.filter((t) => t.comingSoon && t.isActive).length} coming soon · {topics.filter((t) => !t.isActive).length} hidden.
            Changes reach children the next time they open Learn with Me.
          </p>
        </div>
        <button onClick={add} className="inline-flex items-center gap-2 bg-[#004f9f] text-white px-4 py-2.5 rounded-xl text-sm font-semibold hover:bg-[#003d7a] shadow-sm">
          <Plus size={16} /> New topic
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
        {topics.map((t, i) => {
          const status = !t.isActive ? ['Hidden', 'bg-gray-100 text-gray-500'] : t.comingSoon || t.missing ? ['Coming soon', 'bg-amber-50 text-amber-700'] : ['Open for children', 'bg-emerald-50 text-emerald-700'];
          return (
            <div key={t.id} className={`group bg-white border border-gray-100 rounded-2xl shadow-sm p-3 flex flex-col items-center gap-2.5 transition-shadow hover:shadow-md ${busy === t.id ? 'animate-pulse' : ''}`}>
              <button onClick={() => edit(t)} className={`transition-transform hover:scale-[1.03] ${t.isActive ? '' : 'opacity-40 grayscale'}`}>
                <Tile title={t.title} palette={t.palette} picture={tilePicture(t)} size={140} soon={t.comingSoon || !!t.missing} />
              </button>
              <div className="w-full text-center">
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${status[1]}`}>{status[0].toUpperCase()}</span>
                <p className="text-[11px] text-gray-400 mt-1 truncate">
                  {t.builtin ? 'Inside the app' : `${t.cards.length} cards${t.durationSec ? ` · ${fmt(t.durationSec)}` : ''}`}
                  {t.isActive && t.missing && !t.comingSoon ? ` · ${t.missing}` : ''}
                </p>
              </div>
              <div className="flex items-center justify-center gap-0.5 w-full border-t border-gray-50 pt-2">
                <button onClick={() => move(i, -1)} disabled={i === 0} className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 disabled:opacity-25" title="Earlier"><ArrowLeft size={14} /></button>
                <button onClick={() => move(i, 1)} disabled={i === topics.length - 1} className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 disabled:opacity-25" title="Later"><ArrowRight size={14} /></button>
                <button onClick={() => setPreviewing(t)} className="p-1.5 rounded-lg text-gray-400 hover:bg-emerald-50 hover:text-emerald-600" title="Preview"><Play size={14} /></button>
                <button onClick={() => patch(t, { isActive: !t.isActive })} className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100" title={t.isActive ? 'Hide' : 'Show'}>
                  {t.isActive ? <Eye size={14} /> : <EyeOff size={14} />}
                </button>
                <button onClick={() => edit(t)} className="p-1.5 rounded-lg text-gray-400 hover:bg-blue-50 hover:text-[#004f9f]" title="Edit"><Pencil size={14} /></button>
                <button onClick={() => remove(t)} disabled={!!t.builtin} className="p-1.5 rounded-lg text-gray-400 hover:bg-red-50 hover:text-red-500 disabled:opacity-25 disabled:hover:bg-transparent disabled:hover:text-gray-400" title={t.builtin ? 'Inside the app: hide it instead' : 'Remove'}>
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          );
        })}
        <button onClick={add} className="rounded-2xl border-2 border-dashed border-gray-200 hover:border-[#004f9f]/40 hover:bg-blue-50/40 flex flex-col items-center justify-center gap-2 min-h-[230px] text-gray-400 hover:text-[#004f9f] transition-colors">
          <Plus size={28} />
          <span className="text-sm font-semibold">New topic</span>
          <span className="text-[11px] text-center px-4">Colours, shapes, fruits, Hindi letters…</span>
        </button>
      </div>

      {previewing && (
        <TopicPreview key={previewing.id} topic={previewing} onClose={() => setPreviewing(null)}
          onEdit={() => { const t = previewing; setPreviewing(null); edit(t); }} />
      )}
      {editor && (
        <TopicEditor key={editor.topic?.id ?? 'new'} initial={editor.draft} editing={editor.topic} onClose={() => setEditor(null)}
          onSaved={() => { setEditor(null); load(); }} />
      )}
    </div>
  );
}
