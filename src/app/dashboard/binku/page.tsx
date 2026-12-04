'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Loader2, Plus, X, Trash2, AlertCircle, ToggleLeft, ToggleRight, UploadCloud, Pencil, Info,
  PawPrint, CalendarClock, MessageCircle, Sparkles, ImageIcon, Smartphone, BellRing, Save,
  RefreshCw, ChevronDown, Search,
} from 'lucide-react';
import RhymesTab from './RhymesTab';
import LearnTab from './LearnTab';

// Dashboard → Binku. Binku's own looks in the Mittmee app (greeting, sky,
// sparkles, festival decorations), scheduled by date like festival themes, the
// switch that shows or hides floating Binku on Home, and his reminders (when and
// what his "come back and play" notifications say). Only touches Binku.

type DecorationSize = 'small' | 'medium' | 'large';

interface BinkuConfig {
  greeting: { text: string; onHome: boolean; inBinku: boolean; show: 'once' | 'always' };
  sky: { imageUrl: string; tint: string; tintOpacity: number };
  sparkles: { symbols: string[]; color: string };
  decorations: { imageUrl: string; size: DecorationSize }[];
}

interface BinkuLook {
  id: string;
  name: string;
  isActive: boolean;
  startsAt: string | null;
  endsAt: string | null;
  priority: number;
  updatedAt: string;
  createdAt: string;
  config: BinkuConfig;
}

const EMPTY_CONFIG: BinkuConfig = {
  greeting: { text: '', onHome: true, inBinku: true, show: 'once' },
  sky: { imageUrl: '', tint: '', tintOpacity: 0.25 },
  sparkles: { symbols: [], color: '' },
  decorations: [],
};
// Binku's "come back and play" reminders (lib/binkuReminders.ts). The app shows them by itself after a
// child has been away; these settings say when and what.
type Opens = 'binku' | 'rhymes' | 'repeat';
interface ScheduledMessage { id: string; title: string; body: string; sendAt: string; opens: Opens }
interface BinkuReminders {
  enabled: boolean;
  scheduledEnabled: boolean;
  quietFrom: string;
  quietTo: string;
  eveningAt: string;
  smartTiming: boolean;
  messages: { title: string; body: string; afterMinutes: number }[];
  scheduled: ScheduledMessage[];
}
const MAX_MESSAGES = 5;
const MAX_SCHEDULED = 10;
const OPENS_LABEL: Record<Opens, string> = { binku: 'Binku', rhymes: '🎵 Rhymes', repeat: '🎤 Repeat with Me' };
const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
// The times "If in quiet hours, send at" can be: every half hour outside the quiet hours.
const pad2 = (n: number) => String(n).padStart(2, '0');
const hhmm = (m: number) => `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
const ampm = (m: number) => {
  const h = Math.floor(m / 60);
  return `${((h + 11) % 12) + 1}:${pad2(m % 60)} ${h < 12 ? 'AM' : 'PM'}`;
};
function allowedTimes(quietFrom: string, quietTo: string): string[] {
  const [from, to] = [minutesOf(quietFrom), minutesOf(quietTo)];
  const quiet = (m: number) => (from <= to ? m >= from && m < to : m >= from || m < to);
  const out: string[] = [];
  for (let m = 0; m < 1440; m += 30) if (!quiet(m)) out.push(hhmm(m));
  return out;
}
const inQuiet = (r: BinkuReminders) => {
  const m = minutesOf(r.eveningAt);
  const [from, to] = [minutesOf(r.quietFrom), minutesOf(r.quietTo)];
  return from <= to ? m >= from && m < to : m >= from || m < to;
};

// "after 30 minutes" / "after 10 hours" / "after 3 days" for one reminder; stored as minutes.
type Unit = 'minutes' | 'hours' | 'days';
const UNIT_MINUTES: Record<Unit, number> = { minutes: 1, hours: 60, days: 1440 };
const bestUnit = (m: number): Unit => (m % 1440 === 0 ? 'days' : m % 60 === 0 ? 'hours' : 'minutes');
function AfterInput({ minutes, onChange, className }: { minutes: number; onChange: (m: number) => void; className: string }) {
  const [unit, setUnit] = useState<Unit>(bestUnit(minutes));
  const value = Math.round((minutes / UNIT_MINUTES[unit]) * 100) / 100;
  return (
    <div className="flex gap-1">
      <input type="number" min={1} className={`${className} w-20`} value={value}
        onChange={(e) => onChange(Math.max(1, Math.round((Number(e.target.value) || 1) * UNIT_MINUTES[unit])))} />
      <select className={`${className} w-28`} value={unit}
        onChange={(e) => { const u = e.target.value as Unit; setUnit(u); onChange(Math.max(1, Math.round(Math.max(1, Math.round(value)) * UNIT_MINUTES[u]))); }}>
        <option value="minutes">minutes</option>
        <option value="hours">hours</option>
        <option value="days">days</option>
      </select>
    </div>
  );
}

const toLocalDateTime = (iso: string) => {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

// The page's sections, one at a time.
type Tab = 'looks' | 'rhymes' | 'learn' | 'reminders' | 'home';
const TABS: { id: Tab; label: string; hint: string }[] = [
  { id: 'looks', label: '🎨 Looks', hint: 'Festival looks: greeting, sky, sparkles and decorations' },
  { id: 'rhymes', label: '🎵 Rhymes', hint: 'The rhymes Binku sings: upload new ones, rename, reorder or hide them' },
  { id: 'learn', label: '📚 Learn', hint: 'Learn with Me topics: a song with a card for each thing Binku sings' },
  { id: 'reminders', label: '🔔 Reminders', hint: 'When Binku says "come back and play", and what he says' },
  { id: 'home', label: '🏠 Home', hint: 'Floating Binku on the Mittmee Home screen' },
];

const MAX_DECORATIONS = 6;
const BUILT_IN_SPARKLES = ['✦', '✧', '★', '♪'];

function authHeaders(): Record<string, string> {
  const token = sessionStorage.getItem('token');
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function uploadImage(file: File): Promise<string> {
  const fd = new FormData();
  fd.append('image', file);
  const res = await fetch('/api/dashboard/binku/upload', { method: 'POST', headers: authHeaders(), body: fd });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || 'Upload failed');
  return data.imageUrl as string;
}

// ISO ⇄ <input type="datetime-local"> (local time, no seconds).
function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function fromLocalInput(v: string): string | null {
  return v ? new Date(v).toISOString() : null;
}
function fmt(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
}

type Status = 'live' | 'scheduled' | 'ended' | 'off' | 'waiting';
function statusOf(l: BinkuLook, liveId: string | null): Status {
  if (!l.isActive) return 'off';
  if (l.id === liveId) return 'live';
  const now = Date.now();
  if (l.startsAt && new Date(l.startsAt).getTime() > now) return 'scheduled';
  if (l.endsAt && new Date(l.endsAt).getTime() <= now) return 'ended';
  return 'waiting'; // on and in its window, but a higher-priority look is live
}
const STATUS_CHIP: Record<Status, { label: string; cls: string }> = {
  live: { label: 'Live now', cls: 'bg-green-50 text-green-700 border-green-200' },
  scheduled: { label: 'Scheduled', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  ended: { label: 'Ended', cls: 'bg-gray-100 text-gray-500 border-gray-200' },
  off: { label: 'Off', cls: 'bg-red-50 text-red-600 border-red-200' },
  waiting: { label: 'Behind another look', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
};

const DECOR_PX: Record<DecorationSize, number> = { small: 26, medium: 36, large: 48 };

// A small phone-shaped picture of the look, so it can be checked before saving.
function PhonePreview({ config }: { config: BinkuConfig }) {
  const symbols = config.sparkles.symbols.length ? config.sparkles.symbols : BUILT_IN_SPARKLES;
  const spots = [
    { x: 10, y: 18 }, { x: 82, y: 14 }, { x: 70, y: 58 }, { x: 18, y: 62 },
    { x: 30, y: 30 }, { x: 62, y: 22 }, { x: 24, y: 44 }, { x: 74, y: 44 },
  ];
  const decorSpots = [{ x: 8, y: 30 }, { x: 76, y: 32 }, { x: 14, y: 70 }, { x: 78, y: 68 }, { x: 44, y: 12 }, { x: 46, y: 76 }];
  return (
    <div className="mx-auto w-[190px] h-[380px] rounded-[28px] border-[6px] border-gray-800 bg-gray-800 shadow-lg overflow-hidden relative">
      <div className="absolute inset-0"
        style={config.sky.imageUrl
          ? { backgroundImage: `url(${config.sky.imageUrl})`, backgroundSize: 'cover', backgroundPosition: 'center' }
          : { background: 'linear-gradient(#2E76CE, #8EC5FF)' }} />
      {config.sky.tint && (
        <div className="absolute inset-0" style={{ backgroundColor: config.sky.tint, opacity: config.sky.tintOpacity }} />
      )}
      {symbols.slice(0, 8).map((s, i) => (
        <span key={i} className="absolute select-none"
          style={{ left: `${spots[i].x}%`, top: `${spots[i].y}%`, color: config.sparkles.color || '#FFFFFF', fontSize: 13 }}>
          {s}
        </span>
      ))}
      {config.decorations.map((d, i) => (
        <img key={i} src={d.imageUrl} alt="" className="absolute object-contain"
          style={{ left: `${decorSpots[i].x}%`, top: `${decorSpots[i].y}%`, width: DECOR_PX[d.size], height: DECOR_PX[d.size] }} />
      ))}
      {config.greeting.text && config.greeting.inBinku && (
        <div className="absolute left-1/2 -translate-x-1/2 top-[30%] bg-white rounded-xl px-2.5 py-1.5 text-[10px] font-bold text-[#3B1FB8] shadow max-w-[85%] text-center">
          {config.greeting.text}
        </div>
      )}
      <div className="absolute left-1/2 -translate-x-1/2 bottom-[18%] text-5xl select-none">🧸</div>
      <div className="absolute left-1/2 -translate-x-1/2 bottom-[10%] w-28 h-6 rounded-[50%] bg-green-500/80" />
      <p className="absolute bottom-1.5 inset-x-0 text-center text-[8px] text-white/70">Binku&apos;s screen (preview)</p>
    </div>
  );
}

// Reminders tab: which reminders appeared on children's phones and how many brought the child back.
// Phones report them the next time the app opens, so the newest can take a while to show up here.
interface ReminderStats {
  days: number;
  kind: string;
  children: number;
  childrenBack: number;
  shown: number;
  opened: number;
  via: { tap: number; rhymes: number; repeat: number; returned: number };
  messages: { index: number; title: string | null; scheduled: boolean; shown: number; opened: number; children: number; childrenBack: number }[];
  list: { id: string; child: string; shown: number; opened: number; lastShownAt: string | null; events: ReminderEvent[] }[];
  q?: string;
  matched: number;
  more: number;
  daily?: (Totals & { date: string })[];
  hours?: (Totals & { hour: number })[];
  backMinutes?: number | null;
  backMinutesOf?: Record<string, number | null>;
  previous?: Totals;
  never?: { id: string; child: string; shown: number; lastShownAt: string }[];
  neverCount?: number;
}

interface Totals { children: number; childrenBack: number; shown: number; opened: number; tapped: number; self: number }

// "4 min", "1 h 20 min", "2 days"
const minutesLabel = (m: number | null | undefined) => {
  if (m === null || m === undefined) return '—';
  if (m < 1) return '< 1 min';
  if (m < 60) return `${Math.round(m)} min`;
  if (m < 24 * 60) { const h = Math.floor(m / 60), r = Math.round(m % 60); return r ? `${h} h ${r} min` : `${h} h`; }
  return `${Math.round(m / (24 * 60))} days`;
};
const hourLabel = (h: number) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;

// ↑ / ↓ against the period before (`points`: a change in percentage points)
function Change({ now, before, points }: { now: number; before: number | undefined; points?: boolean }) {
  if (before === undefined) return null;
  const d = now - before;
  if (!points && before === 0 && now === 0) return null;
  const text = points ? `${Math.abs(Math.round(d))} pts` : before ? `${Math.abs(Math.round((d / before) * 100))}%` : 'new';
  const cls = d > 0 ? 'text-green-700 bg-green-50' : d < 0 ? 'text-red-600 bg-red-50' : 'text-gray-500 bg-gray-100';
  return (
    <span className={`ml-1.5 align-middle text-[10px] font-semibold rounded-full px-1.5 py-0.5 ${cls}`} title="Against the same number of days before">
      {d > 0 ? '↑' : d < 0 ? '↓' : '='} {d === 0 ? 'same' : text}
    </span>
  );
}

// Bars: grey = children reached, green = of them came back. Hover for numbers.
function Bars({ rows, label, best }: { rows: (Totals & { key: string })[]; label: (k: string) => string; best?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.children));
  return (
    <div>
      <div className="flex items-end gap-[3px] h-28">
        {rows.map((r) => (
          <div key={r.key} className="group relative flex-1 h-full flex items-end min-w-0">
            <div className={`relative w-full rounded-t-[3px] ${r.key === best ? 'bg-amber-200' : 'bg-gray-200'} group-hover:bg-blue-200`}
              style={{ height: r.children ? `${Math.max(4, (r.children / max) * 100)}%` : '2px' }}>
              {r.childrenBack > 0 && (
                <div className="absolute bottom-0 inset-x-0 rounded-t-[3px] bg-green-500" style={{ height: `${(r.childrenBack / r.children) * 100}%` }} />
              )}
            </div>
            <div className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-1 hidden group-hover:block z-10 whitespace-nowrap rounded-lg bg-gray-900 text-white text-[11px] px-2 py-1 shadow">
              <b>{label(r.key)}</b> · {r.children} reached · {r.childrenBack} came back{r.children ? ` (${Math.round((r.childrenBack / r.children) * 100)}%)` : ''}
            </div>
          </div>
        ))}
      </div>
      <div className="flex justify-between text-[10px] text-gray-400 mt-1">
        <span>{rows[0] && label(rows[0].key)}</span>
        <span>{rows.length > 2 && label(rows[Math.floor(rows.length / 2)].key)}</span>
        <span>{rows.length > 1 && label(rows[rows.length - 1].key)}</span>
      </div>
    </div>
  );
}

interface ReminderEvent { id: string; index: number; title: string; shownAt: string; openedAt: string | null; openedVia: string | null }

const VIA_LABEL: Record<string, string> = {
  tap: 'Tapped it',
  rhymes: '🎵 Sing a rhyme',
  repeat: '🎤 Repeat with Me',
  returned: 'Came back by self',
};

// Reminders tab: how a message looks as a notification on an Android phone, with the same pictures the
// app uses (public/binku-reminders, copies of the app's res/drawable-nodpi/binku_reminder_*.webp).
// Collapsed: his 3D face on the right. Opened out: the big picture of him on his island, and the buttons.
const afterLabel = (m: number) => {
  const u = bestUnit(m);
  const n = m / UNIT_MINUTES[u];
  return u === 'days' ? `${n} day${n === 1 ? '' : 's'}` : u === 'hours' ? `${n} h` : `${n} min`;
};

function NotificationPreview({ reminders }: { reminders: BinkuReminders }) {
  const items = [
    ...reminders.messages.map((m, i) => ({
      key: `m${i}`,
      label: `Come-back ${i + 1} · after ${afterLabel(m.afterMinutes)}`,
      title: m.title,
      body: m.body,
      look: i % 3, // same picture choice as the app (BinkuNudges.kt)
      opens: null as Opens | null,
    })),
    ...reminders.scheduled.map((m, i) => ({
      key: `s${m.id}`,
      label: `⏰ Scheduled · ${m.sendAt ? fmt(m.sendAt) : 'no time yet'}`,
      title: m.title,
      body: m.body,
      look: (50 + i) % 3,
      opens: m.opens,
    })),
  ];
  const [pick, setPick] = useState(0);
  const [expanded, setExpanded] = useState(true);
  const [dark, setDark] = useState(false);
  const [name, setName] = useState('Aarav');
  if (!items.length) return null;
  const item = items[Math.min(pick, items.length - 1)];
  const named = (t: string) => t.split('{name}').join(name.trim() || 'friend');
  const card = dark ? 'bg-[#2b2d31] text-gray-100' : 'bg-white text-gray-900';
  const sub = dark ? 'text-gray-400' : 'text-gray-500';
  const chip = 'px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors';

  return (
    <div className="rounded-2xl border border-gray-100 bg-gray-50 p-4">
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 mr-auto">Preview on a phone</p>
        <select value={Math.min(pick, items.length - 1)} onChange={(e) => setPick(Number(e.target.value))}
          className="border border-gray-200 rounded-lg px-2 py-1 text-xs bg-white">
          {items.map((it, i) => <option key={it.key} value={i}>{it.label}</option>)}
        </select>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={14} placeholder="Child's name"
          className="border border-gray-200 rounded-lg px-2 py-1 text-xs w-28 bg-white" title="Example name for {name}" />
        <div className="inline-flex rounded-lg bg-white border border-gray-200 p-0.5">
          <button onClick={() => setExpanded(false)} className={`${chip} ${!expanded ? 'bg-[#004f9f] text-white' : 'text-gray-500'}`}>Collapsed</button>
          <button onClick={() => setExpanded(true)} className={`${chip} ${expanded ? 'bg-[#004f9f] text-white' : 'text-gray-500'}`}>Opened out</button>
        </div>
        <button onClick={() => setDark((d) => !d)} className={`${chip} bg-white border border-gray-200 text-gray-500`}>{dark ? '☀️ Light' : '🌙 Dark'}</button>
      </div>

      {/* the phone's notification shade */}
      <div className={`mx-auto max-w-sm rounded-[28px] p-3 ${dark ? 'bg-gradient-to-b from-slate-800 to-slate-900' : 'bg-gradient-to-b from-sky-200 to-indigo-200'}`}>
        <div className={`flex justify-between px-2 pb-2 text-[11px] font-semibold ${dark ? 'text-gray-300' : 'text-gray-700'}`}>
          <span>17:00</span><span>▾ ◢ ▮</span>
        </div>
        <div className={`rounded-3xl shadow-md p-3.5 ${card}`}>
          <div className="flex items-center gap-1.5 text-[11px]">
            <span className="w-5 h-5 rounded-full bg-[#3E82E0] flex items-center justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/binku-reminders/logo.png" alt="" className="w-3.5 h-3.5" />
            </span>
            <span className="font-medium">Mittmee</span>
            <span className={sub}>· now</span>
            <button onClick={() => setExpanded((e) => !e)} className={`ml-auto ${sub}`} title={expanded ? 'Collapse' : 'Open out'}>{expanded ? '⌃' : '⌄'}</button>
          </div>
          <div className="flex gap-3 mt-1.5">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold leading-snug">{named(item.title) || 'Title'}</p>
              <p className={`text-[13px] leading-snug ${sub} ${expanded ? '' : 'truncate'}`}>{named(item.body) || 'Text'}</p>
            </div>
            {!expanded && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`/binku-reminders/binku_reminder_face_${item.look + 1}.webp`} alt="" className="w-10 h-10 rounded-full object-cover shrink-0" />
            )}
          </div>
          {expanded && (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/binku-reminders/binku_reminder_${item.look + 1}.webp`} alt="" className="mt-3 w-full aspect-[2/1] object-cover rounded-2xl" />
              <div className="flex gap-5 mt-3 text-[13px] font-semibold text-[#3E82E0]">
                <span>🎵 Sing a rhyme</span>
                <span>🎤 Repeat with Me</span>
              </div>
            </>
          )}
        </div>
      </div>
      <p className="text-[11px] text-gray-400 mt-3 text-center">
        Tapping it opens {item.opens && item.opens !== 'binku' ? <strong>{OPENS_LABEL[item.opens]}</strong> : <strong>Binku</strong>}
        {item.opens ? '' : ', where he greets the child by name'}. Each phone shows it in its own style, so colours and spacing can differ a little.
      </p>
    </div>
  );
}

function ReminderActivity({ messages }: { messages: { title: string }[] }) {
  const [days, setDays] = useState(30);
  const [kind, setKind] = useState('all'); // all | comeback | scheduled | m<index>
  const [stats, setStats] = useState<ReminderStats | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState(''); // `query`, once typing stops: what the server searches
  const [open, setOpen] = useState<string | null>(null);
  const [who, setWho] = useState<'all' | 'never'>('all');

  useEffect(() => {
    const t = setTimeout(() => setSearch(query.trim()), 350);
    return () => clearTimeout(t);
  }, [query]);

  // the numbers stay on screen while they refresh; only the first load shows a spinner
  const load = () => {
    setLoading(true);
    setError('');
    fetch(`/api/dashboard/binku/reminder-stats?days=${days}&kind=${kind}&q=${encodeURIComponent(search)}`, { headers: authHeaders(), cache: 'no-store' })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.message || 'Could not load');
        setStats(data);
        setUpdatedAt(new Date());
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  };
  useEffect(load, [days, kind, search]);

  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');
  const tile = 'rounded-xl border border-gray-100 px-4 py-3';
  const tileLabel = 'text-[10px] font-bold uppercase tracking-widest text-gray-400';
  const nameOf = (i: number, title?: string | null) =>
    i >= 50 ? (title || 'Scheduled message') : messages[i]?.title || title || `Message ${i + 1}`;
  const kids = (n: number) => `${n} ${n === 1 ? 'child' : 'children'}`;

  // filtered here at once while typing; the server's search (all children, not just these 100) follows
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = stats?.list ?? [];
    return q ? all.filter((c) => c.child.toLowerCase().includes(q)) : all;
  }, [stats, query]);
  const searching = query.trim() !== '' && (query.trim() !== search || loading);

  // the matching part of a username, highlighted
  const mark = (name: string) => {
    const q = query.trim();
    const i = q ? name.toLowerCase().indexOf(q.toLowerCase()) : -1;
    if (i < 0) return name;
    return <>{name.slice(0, i)}<mark className="bg-yellow-100 text-gray-900 rounded px-0.5">{name.slice(i, i + q.length)}</mark>{name.slice(i + q.length)}</>;
  };

  const picked = stats?.messages.find((m) => `m${m.index}` === kind);
  const tabs: [string, string][] = [['all', 'All'], ['comeback', 'Come-back'], ['scheduled', 'Scheduled']];

  return (
    <div className="bg-white border border-gray-100 rounded-2xl p-4 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-gray-700">Sent reminders</p>
          <p className="text-xs text-gray-400">Phones report a reminder the next time the app is opened, so the newest ones can take a while to appear.</p>
        </div>
        <div className="flex items-center gap-2">
          {updatedAt && <span className="text-[11px] text-gray-400 hidden sm:inline">Updated {updatedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>}
          <button type="button" onClick={load} disabled={loading} title="Refresh"
            className="inline-flex items-center gap-1.5 border border-gray-200 rounded-lg px-3 py-2 text-sm font-medium text-[#004f9f] hover:bg-blue-50 disabled:opacity-60">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <select value={days} onChange={(e) => setDays(Number(e.target.value))}
            className="border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#004f9f]">
            <option value={1}>Today</option>
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
          </select>
        </div>
      </div>

      {/* what to count: every reminder, only the come-back ones, only the scheduled ones, or one message */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-xl bg-gray-100 p-1">
          {tabs.map(([k, l]) => (
            <button key={k} type="button" onClick={() => setKind(k)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${kind === k ? 'bg-white text-[#004f9f] shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>
              {k === 'scheduled' && '⏰ '}{l}
            </button>
          ))}
        </div>
        {kind.startsWith('m') && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#004f9f]/10 text-[#004f9f] text-xs font-semibold pl-3 pr-1.5 py-1 max-w-full">
            <span className="truncate">Only: {picked ? nameOf(picked.index, picked.title) : 'one message'}</span>
            <button type="button" onClick={() => setKind('all')} title="Show all" className="rounded-full hover:bg-[#004f9f]/15 p-0.5"><X className="w-3.5 h-3.5" /></button>
          </span>
        )}
      </div>

      {error && <p className="text-xs text-red-600">{error}</p>}
      {!stats && !error && <div className="py-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-gray-400" /></div>}

      {stats && (
        <div className={`space-y-4 transition-opacity ${loading ? 'opacity-60' : ''}`}>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className={`${tile} bg-blue-50/50`}>
              <p className={tileLabel}>Children reached</p>
              <p className="text-2xl font-semibold text-[#004f9f]">{stats.children}<Change now={stats.children} before={stats.previous?.children} /></p>
              <p className="text-[11px] text-gray-400">{stats.shown} {stats.shown === 1 ? 'reminder' : 'reminders'} shown in all</p>
            </div>
            <div className={`${tile} bg-green-50/50`}>
              <p className={tileLabel}>Children who came back</p>
              <p className="text-2xl font-semibold text-green-700">{stats.childrenBack} <span className="text-sm text-gray-400">{pct(stats.childrenBack, stats.children)}</span>
                {stats.previous && stats.previous.children > 0 && stats.children > 0 && (
                  <Change now={(stats.childrenBack / stats.children) * 100} before={(stats.previous.childrenBack / stats.previous.children) * 100} points />
                )}
              </p>
              <p className="text-[11px] text-gray-400">{stats.opened} of {stats.shown} reminders worked</p>
            </div>
            <div className={tile}>
              <p className={tileLabel}>Tapped the reminder</p>
              <p className="text-2xl font-semibold text-gray-800">{stats.via.tap + stats.via.rhymes + stats.via.repeat}<Change now={stats.via.tap + stats.via.rhymes + stats.via.repeat} before={stats.previous?.tapped} /></p>
              <p className="text-[11px] text-gray-400">🎵 {stats.via.rhymes} · 🎤 {stats.via.repeat} · plain {stats.via.tap}</p>
            </div>
            <div className={tile}>
              <p className={tileLabel}>Came back by self</p>
              <p className="text-2xl font-semibold text-gray-800">{stats.via.returned}<Change now={stats.via.returned} before={stats.previous?.self} /></p>
              <p className="text-[11px] text-gray-400">within a day, without tapping</p>
            </div>
          </div>


          {stats.previous && (
            <p className="text-[11px] text-gray-400 -mt-2">↑ ↓ against the {stats.days === 1 ? 'day' : `${stats.days} days`} before.</p>
          )}

          {(() => {
            // the hour that brings the most children back (at least 3 children reached at that hour)
            const hours = stats.hours ?? [];
            const fair = hours.filter((h) => h.children >= 3);
            const best = fair.length ? fair.reduce((a, b) => (b.childrenBack / b.children > a.childrenBack / a.children ? b : a)) : null;
            const busiest = hours.reduce<typeof hours[number] | null>((a, b) => (!a || b.children > a.children ? b : a), null);
            const daily = stats.daily ?? [];
            return (
              <div className="grid lg:grid-cols-2 gap-3">
                {daily.length > 1 && (
                  <div className={tile}>
                    <div className="flex items-center justify-between mb-2">
                      <p className={tileLabel}>Day by day</p>
                      <span className="text-[10px] text-gray-400 flex items-center gap-2">
                        <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-gray-300" />reached</span>
                        <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-green-500" />came back</span>
                      </span>
                    </div>
                    <Bars rows={daily.map((d) => ({ ...d, key: d.date }))}
                      label={(k) => new Date(`${k}T00:00:00`).toLocaleDateString([], { day: 'numeric', month: 'short' })} />
                  </div>
                )}
                <div className={`${tile} ${daily.length > 1 ? '' : 'lg:col-span-2'}`}>
                  <div className="flex items-center justify-between mb-2">
                    <p className={tileLabel}>Best time to send</p>
                    <span className="text-[10px] text-gray-400">by the hour the reminder was shown (India time)</span>
                  </div>
                  <Bars rows={hours.map((h) => ({ ...h, key: String(h.hour) }))} label={(k) => hourLabel(Number(k))} best={best ? String(best.hour) : undefined} />
                  <p className="text-xs text-gray-600 mt-2">
                    {best ? (
                      <>⭐ Best: <b>{hourLabel(best.hour)} – {hourLabel((best.hour + 1) % 24)}</b>, {Math.round((best.childrenBack / best.children) * 100)}% of {best.children} children came back.</>
                    ) : (
                      <span className="text-gray-400">Not enough reminders yet to tell the best hour (needs 3+ children at an hour).</span>
                    )}
                    {busiest && busiest.children > 0 && <span className="text-gray-400"> Most sent at {hourLabel(busiest.hour)}.</span>}
                  </p>
                </div>
              </div>
            );
          })()}

          <div className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-xl border border-gray-100 px-4 py-3">
            <span className="text-sm text-gray-700">⏱ Children came back in <b className="text-[#004f9f]">{minutesLabel(stats.backMinutes)}</b> <span className="text-gray-400 text-xs">(typical, after seeing the reminder)</span></span>
            {(stats.neverCount ?? 0) > 0 && (
              <button type="button" onClick={() => setWho('never')} className="text-sm text-red-600 hover:underline">
                😴 {stats.neverCount} {stats.neverCount === 1 ? 'child' : 'children'} never came back after 2+ reminders →
              </button>
            )}
          </div>

          {stats.messages.length > 0 && (
            <div>
              <p className={`${tileLabel} mb-1.5`}>By message <span className="normal-case tracking-normal font-normal">· tap one to see only it</span></p>
              <div className="divide-y divide-gray-100 rounded-xl border border-gray-100 overflow-hidden">
                {stats.messages.map((m) => {
                  const on = kind === `m${m.index}`;
                  const rate = m.children ? m.childrenBack / m.children : 0;
                  return (
                    <button key={m.index} type="button" onClick={() => setKind(on ? 'all' : `m${m.index}`)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm text-left transition ${on ? 'bg-blue-50' : 'hover:bg-gray-50'}`}>
                      <span className={`w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 ${m.scheduled ? 'bg-amber-50' : 'bg-gray-100 text-gray-500'}`}>
                        {m.scheduled ? '⏰' : m.index + 1}
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className="block truncate text-gray-700">{nameOf(m.index, m.title)}</span>
                        <span className="block text-[11px] text-gray-400">
                          {m.scheduled ? 'Scheduled' : 'Come-back'} · {kids(m.children)} · {m.shown} shown
                          {stats.backMinutesOf?.[m.index] != null && <> · back in ~{minutesLabel(stats.backMinutesOf[m.index])}</>}
                        </span>
                      </span>
                      <div className="hidden sm:block w-24 h-1.5 rounded-full bg-gray-100 overflow-hidden">
                        <div className="h-full bg-green-500 rounded-full" style={{ width: `${Math.round(rate * 100)}%` }} />
                      </div>
                      <span className="text-right w-28 shrink-0">
                        <span className="block text-green-700 text-xs font-semibold">{m.childrenBack} came back</span>
                        <span className="block text-[11px] text-gray-400">{pct(m.childrenBack, m.children)} of children</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2 flex-wrap">
              <div className="inline-flex rounded-lg bg-gray-100 p-0.5">
                <button type="button" onClick={() => setWho('all')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold ${who === 'all' ? 'bg-white text-[#004f9f] shadow-sm' : 'text-gray-500'}`}>All children</button>
                <button type="button" onClick={() => setWho('never')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold ${who === 'never' ? 'bg-white text-red-600 shadow-sm' : 'text-gray-500'}`}>
                  😴 Never came back{stats.neverCount ? ` (${stats.neverCount})` : ''}
                </button>
              </div>
              <p className={tileLabel}>
                {' '}
                <span className="normal-case tracking-normal font-normal">
                  {who === 'never'
                    ? 'got 2+ reminders, opened none'
                    : query.trim() && !searching ? `${stats.matched} found for “${query.trim()}”` : 'newest first, tap one to see their reminders'}
                </span>
              </p>
              </div>
              <label className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search a child by username"
                  onKeyDown={(e) => { if (e.key === 'Escape') setQuery(''); }}
                  className="w-full border border-gray-200 rounded-lg pl-9 pr-9 py-2 text-sm focus:outline-none focus:border-[#004f9f] focus:ring-2 focus:ring-[#004f9f]/10" />
                {searching ? (
                  <Loader2 className="w-4 h-4 text-gray-400 animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
                ) : query && (
                  <button type="button" onClick={() => setQuery('')} title="Clear"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600">
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </label>
            </div>
            {who === 'never' ? (
              (stats.never ?? []).length === 0 ? (
                <p className="text-xs text-gray-400 py-6 text-center rounded-xl border border-dashed border-gray-200">
                  {query.trim() ? 'No such child here.' : '🎉 Every child who got 2+ reminders came back at least once.'}
                </p>
              ) : (
                <div className="rounded-xl border border-red-100 divide-y divide-gray-100 overflow-hidden">
                  {(stats.never ?? []).map((c) => (
                    <div key={c.id} className="flex items-center gap-3 px-3 py-2.5">
                      <span className="w-8 h-8 rounded-full bg-red-50 text-red-500 text-sm font-bold flex items-center justify-center shrink-0">{c.child.charAt(0).toUpperCase()}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-gray-800 truncate">{mark(c.child)}</span>
                        <span className="block text-xs text-gray-400">Last reminder {fmt(c.lastShownAt)}</span>
                      </span>
                      <span className="text-[11px] font-semibold rounded-full bg-red-50 text-red-600 px-2 py-0.5 shrink-0">{c.shown} reminders, none opened</span>
                    </div>
                  ))}
                  {(stats.neverCount ?? 0) > (stats.never ?? []).length && (
                    <p className="text-[11px] text-gray-400 py-2 text-center">+ {(stats.neverCount ?? 0) - (stats.never ?? []).length} more: search a name to find them.</p>
                  )}
                </div>
              )
            ) : list.length === 0 ? (
              <p className="text-xs text-gray-400 py-6 text-center rounded-xl border border-dashed border-gray-200">
                {query.trim()
                  ? (searching ? 'Searching…' : <>No child named “{query.trim()}” got a reminder{kind === 'all' ? '' : ' of this kind'} in this time.</>)
                  : 'No reminders reported yet.'}
              </p>
            ) : (
              <div className="rounded-xl border border-gray-100 divide-y divide-gray-100 overflow-hidden">
                {list.map((c) => {
                  const last = c.events[0];
                  const isOpen = open === c.id;
                  return (
                    <div key={c.id}>
                      <button type="button" onClick={() => setOpen(isOpen ? null : c.id)}
                        className={`w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-gray-50 ${isOpen ? 'bg-gray-50' : ''}`}>
                        <span className={`w-8 h-8 rounded-full text-sm font-bold flex items-center justify-center shrink-0 ${c.opened ? 'bg-green-100 text-green-700' : 'bg-[#004f9f]/10 text-[#004f9f]'}`}>
                          {c.child.charAt(0).toUpperCase()}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold text-gray-800 truncate">{mark(c.child)}</span>
                          <span className="block text-xs text-gray-400 truncate">
                            Last: {last ? nameOf(last.index, last.title) : '—'} · {fmt(c.lastShownAt)}
                          </span>
                        </span>
                        <span className="hidden sm:flex items-center gap-1.5 shrink-0">
                          <span className="text-[11px] font-semibold rounded-full bg-gray-100 text-gray-600 px-2 py-0.5">{c.shown} shown</span>
                          <span className={`text-[11px] font-semibold rounded-full px-2 py-0.5 ${c.opened ? 'bg-green-50 text-green-700' : 'bg-gray-50 text-gray-400'}`}>
                            {c.opened ? `came back ${c.opened}×` : 'not back yet'}
                          </span>
                        </span>
                        <ChevronDown className={`w-4 h-4 text-gray-400 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                      </button>
                      {isOpen && (
                        <ol className="bg-gray-50/60 px-4 pb-3 pt-1 space-y-2">
                          {c.events.map((r) => (
                            <li key={r.id} className="flex items-start gap-3 text-sm">
                              <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${r.openedVia ? 'bg-green-500' : 'bg-gray-300'}`} />
                              <span className="min-w-0 flex-1">
                                <span className="block text-gray-700 truncate">{r.index >= 50 ? '⏰ ' : `${r.index + 1}. `}{r.title}</span>
                                <span className="block text-[11px] text-gray-400">Shown {fmt(r.shownAt)}</span>
                              </span>
                              {r.openedVia ? (
                                <span className="text-xs text-green-700 font-medium text-right whitespace-nowrap">
                                  {VIA_LABEL[r.openedVia] ?? r.openedVia}<span className="block text-[11px] text-gray-400 font-normal">{fmt(r.openedAt)}</span>
                                </span>
                              ) : (
                                <span className="text-xs text-gray-400 whitespace-nowrap">Not yet</span>
                              )}
                            </li>
                          ))}
                          {c.shown > c.events.length && (
                            <li className="text-[11px] text-gray-400 pl-5">+ {c.shown - c.events.length} older</li>
                          )}
                        </ol>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {who === 'all' && stats.more > 0 && !query && (
              <p className="text-[11px] text-gray-400 mt-1.5 text-center">Showing the 100 children reminded most recently, {stats.more} more: search a name to find them.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function BinkuPage() {
  const [looks, setLooks] = useState<BinkuLook[]>([]);
  const [liveId, setLiveId] = useState<string | null>(null);
  const [showOnHome, setShowOnHome] = useState(true);
  const [savingSwitch, setSavingSwitch] = useState(false);
  const [tab, setTab] = useState<Tab>('looks');
  const [reminders, setReminders] = useState<BinkuReminders | null>(null);
  const [remindersNote, setRemindersNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [scheduledNote, setScheduledNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [savedReminders, setSavedReminders] = useState<BinkuReminders | null>(null); // as last saved
  const [savingPart, setSavingPart] = useState<'comeback' | 'scheduled' | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [priority, setPriority] = useState(0);
  const [config, setConfig] = useState<BinkuConfig>(EMPTY_CONFIG);
  const [sparkleText, setSparkleText] = useState('');
  const [uploading, setUploading] = useState<string | null>(null); // which slot is uploading
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const skyFileRef = useRef<HTMLInputElement>(null);
  const decorFileRef = useRef<HTMLInputElement>(null);

  const load = () => {
    setLoading(true);
    setLoadError('');
    fetch('/api/dashboard/binku', { headers: authHeaders() })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.message || 'Failed to load Binku looks');
        setLooks(Array.isArray(data.looks) ? data.looks : []);
        setLiveId(data.liveId ?? null);
        setShowOnHome(data.showOnHome !== false);
        if (data.reminders) {
          setReminders(data.reminders);
          setSavedReminders(data.reminders);
        }
      })
      .catch((e) => setLoadError(e.message))
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  const liveLook = useMemo(() => looks.find((l) => l.id === liveId) ?? null, [looks, liveId]);

  const toggleShowOnHome = async () => {
    const next = !showOnHome;
    setSavingSwitch(true);
    try {
      const res = await fetch('/api/dashboard/binku/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ showOnHome: next }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Could not save');
      setShowOnHome(next);
    } catch (e: any) {
      alert(e.message);
    } finally {
      setSavingSwitch(false);
    }
  };

  const setReminder = (patch: Partial<BinkuReminders>) => {
    setReminders((r) => (r ? { ...r, ...patch } : r));
    if ('scheduled' in patch || 'scheduledEnabled' in patch) setScheduledNote(null);
    else setRemindersNote(null);
  };

  // The page has two parts, each saved on its own: come-back reminders (everything but the scheduled
  // messages) and scheduled messages. Saving one keeps the other as it was last saved.
  const scheduledPart = (r: BinkuReminders) => ({ scheduled: r.scheduled, scheduledEnabled: r.scheduledEnabled });
  const comebackPart = (r: BinkuReminders) => {
    const rest: Partial<BinkuReminders> = { ...r };
    delete rest.scheduled;
    delete rest.scheduledEnabled;
    return rest;
  };
  const comebackDirty = !!reminders && !!savedReminders && JSON.stringify(comebackPart(reminders)) !== JSON.stringify(comebackPart(savedReminders));
  const scheduledDirty = !!reminders && !!savedReminders && JSON.stringify(scheduledPart(reminders)) !== JSON.stringify(scheduledPart(savedReminders));
  const setMessage = (i: number, patch: Partial<BinkuReminders['messages'][number]>) =>
    setReminder({ messages: (reminders?.messages || []).map((m, j) => (j === i ? { ...m, ...patch } : m)) });

  const saveReminders = async (part: 'comeback' | 'scheduled') => {
    if (!reminders || !savedReminders) return;
    const note = part === 'comeback' ? setRemindersNote : setScheduledNote;
    if (part === 'comeback' && inQuiet(reminders)) {
      note({ ok: false, text: '"If in quiet hours, send at" must be outside the quiet hours (e.g. 5:00 PM, not 5:00 AM)' });
      return;
    }
    if (part === 'scheduled' && reminders.scheduled.some((m) => !m.title.trim() || !m.body.trim() || !m.sendAt)) {
      note({ ok: false, text: 'Every scheduled message needs a title, a text and a date and time' });
      return;
    }
    setSavingPart(part);
    note(null);
    try {
      const body = part === 'comeback'
        ? { ...reminders, ...scheduledPart(savedReminders) }
        : { ...savedReminders, ...scheduledPart(reminders) };
      const res = await fetch('/api/dashboard/binku/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ reminders: body }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Could not save');
      const saved: BinkuReminders = data.reminders;
      setSavedReminders(saved);
      // the part just saved takes the server's version; unsaved edits to the other part stay
      setReminders((r) => (!r ? saved : part === 'comeback' ? { ...comebackPart(saved), ...scheduledPart(r) } as BinkuReminders : { ...r, ...scheduledPart(saved) }));
      note({ ok: true, text: 'Saved. Phones pick it up within about an hour in the daytime (sooner when the app is opened).' });
    } catch (e: any) {
      note({ ok: false, text: e.message });
    } finally {
      setSavingPart(null);
    }
  };

  const setGreeting = (patch: Partial<BinkuConfig['greeting']>) => setConfig((c) => ({ ...c, greeting: { ...c.greeting, ...patch } }));
  const setSky = (patch: Partial<BinkuConfig['sky']>) => setConfig((c) => ({ ...c, sky: { ...c.sky, ...patch } }));

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setIsActive(true);
    setStartsAt('');
    setEndsAt('');
    setPriority(0);
    setConfig(structuredClone(EMPTY_CONFIG));
    setSparkleText('');
    setFormError('');
  };
  const openCreate = () => { resetForm(); setShowForm(true); };
  const openEdit = (l: BinkuLook) => {
    setEditingId(l.id);
    setName(l.name);
    setIsActive(l.isActive);
    setStartsAt(toLocalInput(l.startsAt));
    setEndsAt(toLocalInput(l.endsAt));
    setPriority(l.priority);
    setConfig(structuredClone(l.config));
    setSparkleText(l.config.sparkles.symbols.join(' '));
    setFormError('');
    setShowForm(true);
  };

  const onSparkleText = (v: string) => {
    setSparkleText(v);
    const symbols = v.split(/\s+/).map((s) => s.trim()).filter(Boolean).slice(0, 8);
    setConfig((c) => ({ ...c, sparkles: { ...c.sparkles, symbols } }));
  };

  const uploadSky = async (file: File) => {
    setUploading('sky');
    setFormError('');
    try { setSky({ imageUrl: await uploadImage(file) }); } catch (e: any) { setFormError(e.message); } finally { setUploading(null); }
  };
  const addDecoration = async (file: File) => {
    setUploading('decor');
    setFormError('');
    try {
      const imageUrl = await uploadImage(file);
      const added: BinkuConfig['decorations'][number] = { imageUrl, size: 'medium' };
      setConfig((c) => ({ ...c, decorations: [...c.decorations, added].slice(0, MAX_DECORATIONS) }));
    } catch (e: any) {
      setFormError(e.message);
    } finally {
      setUploading(null);
    }
  };
  const setDecorationSize = (i: number, size: DecorationSize) =>
    setConfig((c) => ({ ...c, decorations: c.decorations.map((d, j) => (j === i ? { ...d, size } : d)) }));
  const removeDecoration = (i: number) =>
    setConfig((c) => ({ ...c, decorations: c.decorations.filter((_, j) => j !== i) }));

  const handleSave = async () => {
    if (!name.trim()) { setFormError('Give this look a name, e.g. "Diwali 2026"'); return; }
    setSubmitting(true);
    setFormError('');
    try {
      const payload = {
        name: name.trim(),
        isActive,
        startsAt: fromLocalInput(startsAt),
        endsAt: fromLocalInput(endsAt),
        priority: Number(priority) || 0,
        config,
      };
      const res = await fetch(editingId ? `/api/dashboard/binku/${editingId}` : '/api/dashboard/binku', {
        method: editingId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Save failed');
      setShowForm(false);
      resetForm();
      load(); // refreshes which look is live
    } catch (e: any) {
      setFormError(e.message);
    } finally {
      setSubmitting(false);
    }
  };

  const toggleActive = async (l: BinkuLook) => {
    const res = await fetch(`/api/dashboard/binku/${l.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ isActive: !l.isActive }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      alert(data.message || 'Could not change this look');
    }
    load();
  };

  const handleDelete = async (l: BinkuLook) => {
    if (!confirm(`Delete the Binku look “${l.name}”? This cannot be undone.`)) return;
    const res = await fetch(`/api/dashboard/binku/${l.id}`, { method: 'DELETE', headers: authHeaders() });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      alert(data.message || 'Failed to delete');
      return;
    }
    load();
  };

  const label = 'block text-[10px] font-bold uppercase tracking-widest text-gray-400 mb-1.5';
  const input = 'w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-[#004f9f]';

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-medium text-[#004f9f]">Binku</h1>
          <p className="text-xs text-gray-400 mt-0.5">{TABS.find((t) => t.id === tab)?.hint}</p>
        </div>
        {tab === 'looks' && (
          <button onClick={openCreate}
            className="inline-flex items-center gap-2 bg-[#004f9f] text-white px-4 py-2 rounded-xl text-sm font-semibold hover:bg-[#003d7a] transition-colors">
            <Plus size={15} /> New Look
          </button>
        )}
      </div>

      {/* Sections */}
      <div className="inline-flex gap-1 rounded-xl bg-gray-100 p-1">
        {TABS.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${tab === t.id ? 'bg-white text-[#004f9f] shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'rhymes' && <RhymesTab />}
      {tab === 'learn' && <LearnTab />}

      {/* Show on Home switch */}
      {tab === 'home' && (
      <div className="bg-white border border-gray-100 rounded-2xl p-4 shadow-sm flex items-center gap-4">
        <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-blue-50 text-[#004f9f]"><PawPrint size={18} /></div>
        <div className="flex-1">
          <p className="text-sm font-semibold text-gray-700">Show floating Binku on Mittmee Home</p>
          <p className="text-xs text-gray-400">Turns the floating 3D Binku on the app&apos;s Home screen on or off for everyone — no app update needed.</p>
        </div>
        <button onClick={toggleShowOnHome} disabled={savingSwitch || loading}
          className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-semibold transition-colors disabled:opacity-50 ${showOnHome ? 'bg-green-50 text-green-700 hover:bg-green-100' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}>
          {savingSwitch ? <Loader2 size={16} className="animate-spin" /> : showOnHome ? <ToggleRight size={18} /> : <ToggleLeft size={18} />}
          {showOnHome ? 'On' : 'Off'}
        </button>
      </div>
      )}

      {/* Reminders: Binku's "come back and play" notifications */}
      {tab === 'reminders' && !reminders && (
        <div className="py-20 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-gray-400" /></div>
      )}
      {tab === 'reminders' && reminders && (
        <div className="bg-white border border-gray-100 rounded-2xl p-4 shadow-sm space-y-4">
          <div className="flex items-center gap-4">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-amber-50 text-amber-600"><BellRing size={18} /></div>
            <div className="flex-1">
              <p className="text-sm font-semibold text-gray-700">Come-back reminders</p>
              <p className="text-xs text-gray-400">
                When a child hasn&apos;t opened the app for a while, Binku sends a notification (with his 3D picture and the
                child&apos;s name). The phone shows it by itself; nothing is sent from here. It stops as soon as the child comes back.
                Scheduled messages (below) have their own switch.
              </p>
            </div>
            <button onClick={() => setReminder({ enabled: !reminders.enabled })}
              className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-semibold transition-colors ${reminders.enabled ? 'bg-green-50 text-green-700 hover:bg-green-100' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}>
              {reminders.enabled ? <ToggleRight size={18} /> : <ToggleLeft size={18} />}
              {reminders.enabled ? 'On' : 'Off'}
            </button>
          </div>

          <div className={`grid grid-cols-1 md:grid-cols-3 gap-3 ${reminders.enabled ? '' : 'opacity-50 pointer-events-none'}`}>
            <div>
              <label className={label}>Quiet from</label>
              <input type="time" className={input} value={reminders.quietFrom} onChange={(e) => setReminder({ quietFrom: e.target.value })} />
            </div>
            <div>
              <label className={label}>Quiet until</label>
              <input type="time" className={input} value={reminders.quietTo} onChange={(e) => setReminder({ quietTo: e.target.value })} />
            </div>
            <div>
              <label className={label}>If in quiet hours, send at</label>
              <select className={`${input} ${inQuiet(reminders) ? 'border-red-300 bg-red-50' : ''}`} value={reminders.eveningAt}
                onChange={(e) => setReminder({ eveningAt: e.target.value })}>
                {/* only times outside the quiet hours can be picked */}
                {inQuiet(reminders) && <option value={reminders.eveningAt}>{ampm(minutesOf(reminders.eveningAt))} (in quiet hours)</option>}
                {allowedTimes(reminders.quietFrom, reminders.quietTo).map((t) => (
                  <option key={t} value={t}>{ampm(minutesOf(t))}</option>
                ))}
              </select>
              {inQuiet(reminders) ? (
                <p className="text-[11px] text-red-600 mt-1">Inside the quiet hours now: pick another time.</p>
              ) : (
                <p className="text-[11px] text-gray-400 mt-1">A reminder that would come in the quiet hours waits for this time.</p>
              )}
            </div>
          </div>

          <label className={`flex items-start gap-3 rounded-xl border border-gray-100 px-3 py-2.5 cursor-pointer ${reminders.enabled ? '' : 'opacity-50 pointer-events-none'}`}>
            <input type="checkbox" className="mt-0.5" checked={reminders.smartTiming} onChange={(e) => setReminder({ smartTiming: e.target.checked })} />
            <span>
              <span className="block text-sm font-semibold text-gray-700">Smart timing</span>
              <span className="block text-xs text-gray-400">
                Each phone learns when its child usually plays (e.g. around 6:30 pm) and sends the reminder at that time, once
                the child has been away long enough. Until it knows (a few visits), and if that time is in the quiet hours, the rule above is used.
              </span>
            </span>
          </label>

          <div className={`space-y-2 ${reminders.enabled ? '' : 'opacity-50 pointer-events-none'}`}>
            <p className={label}>
              Come-back messages: each goes this long after the child leaves the app{' '}
              <span className="normal-case tracking-normal font-normal text-gray-400">({'{name}'} becomes the child&apos;s first name; none come once the child is back)</span>
            </p>
            {reminders.messages.map((m, i) => (
              <div key={i} className="flex gap-2 items-start">
                <span className="mt-2.5 text-xs font-bold text-gray-400 w-4">{i + 1}</span>
                <div className="flex-1 grid md:grid-cols-[1fr_1fr_auto] gap-2">
                  <input className={input} maxLength={65} value={m.title} placeholder="Title" onChange={(e) => setMessage(i, { title: e.target.value })} />
                  <input className={input} maxLength={160} value={m.body} placeholder="Text" onChange={(e) => setMessage(i, { body: e.target.value })} />
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-gray-400">after</span>
                    <AfterInput className={input} minutes={m.afterMinutes} onChange={(mins) => setMessage(i, { afterMinutes: mins })} />
                  </div>
                </div>
                <button disabled={reminders.messages.length <= 1}
                  onClick={() => setReminder({ messages: reminders.messages.filter((_, j) => j !== i) })}
                  className="mt-1.5 p-2 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50 disabled:opacity-30" title="Remove">
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
            {reminders.messages.length < MAX_MESSAGES && (
              <button onClick={() => setReminder({ messages: [...reminders.messages, { title: 'Binku is waiting for you, {name}! 🧸', body: '', afterMinutes: (reminders.messages[reminders.messages.length - 1]?.afterMinutes ?? 600) + 1440 }] })}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#004f9f] hover:underline">
                <Plus size={13} /> Add message
              </button>
            )}
          </div>

          <div className="flex items-center justify-end gap-3">
            {comebackDirty && !remindersNote && <p className="text-xs text-amber-600">Unsaved changes</p>}
            {remindersNote && (
              <p className={`text-xs ${remindersNote.ok ? 'text-green-700' : 'text-red-600'}`}>{remindersNote.text}</p>
            )}
            <button onClick={() => saveReminders('comeback')} disabled={!!savingPart}
              className="inline-flex items-center gap-2 bg-[#004f9f] text-white px-4 py-2 rounded-xl text-sm font-semibold hover:bg-[#003d7a] transition-colors disabled:opacity-50">
              {savingPart === 'comeback' ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} Save come-back reminders
            </button>
          </div>

          <div className="space-y-2 rounded-xl border border-gray-100 p-3">
            <div className="flex items-center gap-3">
              <p className={label + ' mb-0 flex-1'}>
                Scheduled messages: sent once, to every child, at a set time{' '}
                <span className="normal-case tracking-normal font-normal text-gray-400">(phones check for new ones about every hour in the daytime, even with the app closed: add them at least 1–2 hours ahead)</span>
              </p>
              <button onClick={() => setReminder({ scheduledEnabled: !reminders.scheduledEnabled })}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-sm font-semibold transition-colors ${reminders.scheduledEnabled ? 'bg-green-50 text-green-700 hover:bg-green-100' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}>
                {reminders.scheduledEnabled ? <ToggleRight size={18} /> : <ToggleLeft size={18} />}
                {reminders.scheduledEnabled ? 'On' : 'Off'}
              </button>
            </div>
            <div className={`space-y-2 ${reminders.scheduledEnabled ? '' : 'opacity-50 pointer-events-none'}`}>
            {reminders.scheduled.length === 0 ? (
              <p className="text-xs text-gray-400">None yet, e.g. a festival wish on the evening of Diwali.</p>
            ) : (() => {
              const upcoming = reminders.scheduled
                .filter((m) => m.sendAt && new Date(m.sendAt).getTime() > Date.now())
                .sort((a, b) => a.sendAt.localeCompare(b.sendAt));
              return (
                <p className="text-xs text-gray-500">
                  <strong>{upcoming.length}</strong> upcoming
                  {upcoming[0] ? <> · next: <strong>{fmt(upcoming[0].sendAt)}</strong></> : null}
                  {reminders.scheduled.length - upcoming.length > 0 ? <> · {reminders.scheduled.length - upcoming.length} already sent</> : null}
                </p>
              );
            })()}
            {reminders.scheduled.map((m, i) => {
              const past = !!m.sendAt && new Date(m.sendAt).getTime() < Date.now();
              const setOne = (patch: Partial<ScheduledMessage>) =>
                setReminder({ scheduled: reminders.scheduled.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
              return (
                <div key={m.id} className={`flex gap-2 items-start ${past ? 'opacity-60' : ''}`}>
                  <span className={`mt-2.5 shrink-0 text-[10px] font-bold uppercase tracking-wide rounded-md px-1.5 py-0.5 w-[74px] text-center ${
                    !m.sendAt ? 'bg-amber-50 text-amber-700' : past ? 'bg-gray-100 text-gray-500' : 'bg-green-50 text-green-700'}`}>
                    {!m.sendAt ? 'No time' : past ? 'Sent' : 'Upcoming'}
                  </span>
                  <div className="flex-1 grid md:grid-cols-[1fr_1fr_auto_auto] gap-2">
                    <input className={input} maxLength={65} value={m.title} placeholder="Title" onChange={(e) => setOne({ title: e.target.value })} />
                    <input className={input} maxLength={160} value={m.body} placeholder="Text" onChange={(e) => setOne({ body: e.target.value })} />
                    <div className="flex gap-1">
                      <input type="datetime-local" className={input} value={m.sendAt ? toLocalDateTime(m.sendAt) : ''}
                        onChange={(e) => setOne({ sendAt: e.target.value ? new Date(e.target.value).toISOString() : '' })} />
                      <button type="button" title="Set to 5 minutes from now (quick test)"
                        onClick={() => setOne({ sendAt: new Date(Date.now() + 5 * 60 * 1000).toISOString() })}
                        className="shrink-0 px-2 rounded-lg border border-gray-200 text-[11px] font-semibold text-[#004f9f] hover:bg-blue-50">+5 min</button>
                    </div>
                    <select className={input} value={m.opens} onChange={(e) => setOne({ opens: e.target.value as Opens })} title="What tapping it opens">
                      {(Object.keys(OPENS_LABEL) as Opens[]).map((o) => <option key={o} value={o}>Opens {OPENS_LABEL[o]}</option>)}
                    </select>
                  </div>
                  <button onClick={() => setReminder({ scheduled: reminders.scheduled.filter((_, j) => j !== i) })}
                    className="mt-1.5 p-2 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50" title="Remove">
                    <Trash2 size={15} />
                  </button>
                </div>
              );
            })}
            {reminders.scheduled.length < MAX_SCHEDULED && (
              <button onClick={() => setReminder({ scheduled: [...reminders.scheduled, {
                id: `s${Date.now().toString(36)}`, title: 'Binku has a surprise for you, {name}! 🎁', body: '', sendAt: '', opens: 'binku' }] })}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#004f9f] hover:underline">
                <Plus size={13} /> Add scheduled message
              </button>
            )}
            </div>
          <div className="flex items-center justify-end gap-3 pt-1">
            {scheduledDirty && !scheduledNote && <p className="text-xs text-amber-600">Unsaved changes</p>}
            {scheduledNote && (
              <p className={`text-xs ${scheduledNote.ok ? 'text-green-700' : 'text-red-600'}`}>{scheduledNote.text}</p>
            )}
            <button onClick={() => saveReminders('scheduled')} disabled={!!savingPart}
              className="inline-flex items-center gap-2 bg-[#004f9f] text-white px-4 py-2 rounded-xl text-sm font-semibold hover:bg-[#003d7a] transition-colors disabled:opacity-50">
              {savingPart === 'scheduled' ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} Save scheduled messages
            </button>
          </div>
          </div>

          <NotificationPreview reminders={reminders} />

        </div>
      )}
      {tab === 'reminders' && reminders && <ReminderActivity messages={reminders.messages} />}

      {tab === 'looks' && (
        <>
      <div className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs ${liveLook ? 'bg-green-50 border-green-100 text-green-800' : 'bg-blue-50 border-blue-100 text-blue-800'}`}>
        <Info size={14} className="mt-0.5 shrink-0" />
        {liveLook ? (
          <p>
            <strong>“{liveLook.name}”</strong> is live in the app right now
            {liveLook.endsAt ? <> until <strong>{fmt(liveLook.endsAt)}</strong></> : null}. Phones pick up changes within about a minute.
          </p>
        ) : (
          <p>No look is live — Binku shows his <strong>built-in look</strong>. Create a look and switch it on (with or without dates) to change it.</p>
        )}
      </div>

      <div className="bg-white border border-gray-100 rounded-2xl shadow-sm overflow-hidden">
        {loading ? (
          <div className="py-20 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-gray-400" /></div>
        ) : loadError ? (
          <div className="py-16 flex flex-col items-center gap-2 text-red-500 text-sm"><AlertCircle size={18} /> {loadError}</div>
        ) : looks.length === 0 ? (
          <div className="py-20 text-center text-gray-400 text-sm">No Binku looks yet. Create one — e.g. “Diwali 2026”.</div>
        ) : (
          <div className="divide-y divide-gray-50">
            {looks.map((l) => {
              const st = statusOf(l, liveId);
              return (
                <div key={l.id} className="flex items-center gap-4 px-5 py-3 hover:bg-gray-50/50 transition-colors">
                  <div className="w-16 h-16 rounded-lg overflow-hidden shrink-0 border border-gray-100 relative"
                    style={l.config.sky.imageUrl
                      ? { backgroundImage: `url(${l.config.sky.imageUrl})`, backgroundSize: 'cover', backgroundPosition: 'center' }
                      : { background: 'linear-gradient(#2E76CE, #8EC5FF)' }}>
                    {l.config.sky.tint && <div className="absolute inset-0" style={{ backgroundColor: l.config.sky.tint, opacity: l.config.sky.tintOpacity }} />}
                    <span className="absolute inset-0 flex items-center justify-center text-lg" style={{ color: l.config.sparkles.color || '#fff' }}>
                      {(l.config.sparkles.symbols[0] ?? '✦')}
                    </span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-gray-700 truncate font-medium">{l.name}</p>
                    <div className="flex flex-wrap items-center gap-2 mt-0.5 text-[10px] text-gray-400">
                      <span className="inline-flex items-center gap-1"><CalendarClock size={10} />
                        {l.startsAt || l.endsAt ? `${l.startsAt ? fmt(l.startsAt) : 'Now'} → ${l.endsAt ? fmt(l.endsAt) : 'No end'}` : 'Always (no dates)'}
                      </span>
                      {l.config.greeting.text && <span className="inline-flex items-center gap-1"><MessageCircle size={10} /> “{l.config.greeting.text}”</span>}
                      {l.config.decorations.length > 0 && <span className="inline-flex items-center gap-1"><ImageIcon size={10} /> {l.config.decorations.length} decoration{l.config.decorations.length === 1 ? '' : 's'}</span>}
                      {l.priority !== 0 && <span>Priority {l.priority}</span>}
                    </div>
                  </div>
                  <span className={`px-2 py-0.5 text-[10px] font-bold border rounded-full ${STATUS_CHIP[st].cls}`}>{STATUS_CHIP[st].label}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button onClick={() => openEdit(l)} title="Edit"
                      className="p-1.5 rounded-lg bg-[#004f9f]/5 text-[#004f9f] hover:bg-[#004f9f]/10 transition-colors"><Pencil size={13} /></button>
                    <button onClick={() => toggleActive(l)} title={l.isActive ? 'Switch off' : 'Switch on'}
                      className={`p-1.5 rounded-lg transition-colors ${l.isActive ? 'bg-green-50 text-green-600 hover:bg-green-100' : 'bg-gray-100 text-gray-400 hover:bg-gray-200'}`}>
                      {l.isActive ? <ToggleRight size={14} /> : <ToggleLeft size={14} />}
                    </button>
                    <button onClick={() => handleDelete(l)} title="Delete"
                      className="p-1.5 rounded-lg bg-red-50 text-red-500 hover:bg-red-100 transition-colors"><Trash2 size={13} /></button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
        </>
      )}

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl my-8 overflow-hidden">
            <div className="bg-[#004f9f] px-5 py-4 flex items-center justify-between">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-white/50">{editingId ? 'Edit Look' : 'New Look'}</p>
                <p className="text-white font-bold text-sm mt-0.5">{editingId ? `Update “${name || 'Binku look'}”` : 'Create a Binku look'}</p>
              </div>
              <button onClick={() => setShowForm(false)} className="text-white/50 hover:text-white"><X size={18} /></button>
            </div>

            <div className="grid md:grid-cols-[1fr_220px] gap-5 p-5 max-h-[75vh] overflow-y-auto">
              <div className="space-y-5">
                {/* Name + schedule */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="col-span-2">
                    <label className={label}>Name</label>
                    <input placeholder="e.g. Diwali 2026" value={name} onChange={(e) => setName(e.target.value)} className={input} maxLength={60} />
                  </div>
                  <div>
                    <label className={label}>Starts (optional)</label>
                    <input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} className={input} />
                  </div>
                  <div>
                    <label className={label}>Ends (optional)</label>
                    <input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} className={input} />
                  </div>
                  <div>
                    <label className={label}>Priority</label>
                    <input type="number" min={-100} max={100} value={priority} onChange={(e) => setPriority(Number(e.target.value))} className={input} />
                    <p className="text-[10px] text-gray-400 mt-1">If two looks are live at once, the higher number wins.</p>
                  </div>
                  <div>
                    <label className={label}>Switched on</label>
                    <button type="button" onClick={() => setIsActive((v) => !v)}
                      className={`inline-flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm font-semibold ${isActive ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                      {isActive ? <ToggleRight size={16} /> : <ToggleLeft size={16} />} {isActive ? 'On' : 'Off'}
                    </button>
                    <p className="text-[10px] text-gray-400 mt-1">On + inside its dates = live. No dates = live while switched on.</p>
                  </div>
                </div>

                {/* Greeting */}
                <div className="border-t border-gray-100 pt-4">
                  <label className={`${label} flex items-center gap-1.5`}><MessageCircle size={11} /> Greeting</label>
                  <input placeholder="e.g. Happy Diwali! 🪔" value={config.greeting.text} onChange={(e) => setGreeting({ text: e.target.value })}
                    className={input} maxLength={60} />
                  <div className="flex flex-wrap gap-4 mt-2 text-xs text-gray-600">
                    <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={config.greeting.onHome} onChange={(e) => setGreeting({ onHome: e.target.checked })} /> Next to floating Binku on Home</label>
                    <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={config.greeting.inBinku} onChange={(e) => setGreeting({ inBinku: e.target.checked })} /> On Binku&apos;s own screen</label>
                  </div>
                  <div className="mt-3">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 mb-1">How long it shows</p>
                    <div className="flex flex-wrap gap-2">
                      {([
                        ['once', 'Once each time the app opens', 'Pops up for a few seconds, then fades away until the app is opened again'],
                        ['always', 'Always', 'Stays on screen the whole time'],
                      ] as const).map(([value, title, hint]) => (
                        <button key={value} type="button" onClick={() => setGreeting({ show: value })}
                          className={`text-left px-3 py-2 rounded-lg border text-xs max-w-[260px] ${config.greeting.show === value ? 'border-[#004f9f] bg-[#004f9f]/5 text-[#004f9f]' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
                          <span className="font-semibold block">{title}</span>
                          <span className="text-[10px] text-gray-400">{hint}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <p className="text-[10px] text-gray-400 mt-1">Leave the text empty for no greeting. Up to 60 characters.</p>
                </div>

                {/* Sky */}
                <div className="border-t border-gray-100 pt-4">
                  <label className={`${label} flex items-center gap-1.5`}><Smartphone size={11} /> Sky</label>
                  <div className="flex items-start gap-3">
                    <div onClick={() => skyFileRef.current?.click()}
                      className="w-24 h-40 rounded-xl border-2 border-dashed border-gray-200 bg-gray-50 hover:bg-gray-100 hover:border-[#004f9f]/40 cursor-pointer overflow-hidden flex items-center justify-center shrink-0">
                      {uploading === 'sky' ? <Loader2 className="w-5 h-5 animate-spin text-[#004f9f]" />
                        : config.sky.imageUrl ? <img src={config.sky.imageUrl} alt="Sky" className="w-full h-full object-cover" />
                          : <div className="flex flex-col items-center gap-1 text-gray-400 px-2 text-center"><UploadCloud size={18} /><span className="text-[10px]">Upload sky picture</span></div>}
                      <input ref={skyFileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
                        onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadSky(f); e.target.value = ''; }} />
                    </div>
                    <div className="flex-1 space-y-2">
                      <p className="text-[10px] text-gray-400">Tall picture works best (about 1080 × 2160). Empty = Binku&apos;s normal sky. Max 3 MB.</p>
                      {config.sky.imageUrl && (
                        <button type="button" onClick={() => setSky({ imageUrl: '' })} className="text-xs text-red-500 hover:underline">Remove sky picture</button>
                      )}
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 mb-1">Colour wash (optional)</p>
                        <div className="flex items-center gap-2">
                          <input type="color" value={config.sky.tint || '#FF8A1F'} onChange={(e) => setSky({ tint: e.target.value.toUpperCase() })}
                            className={`w-10 h-10 rounded-lg border border-gray-200 cursor-pointer p-0.5 bg-white ${config.sky.tint ? '' : 'opacity-40'}`} />
                          <span className="text-xs text-gray-500 font-mono">{config.sky.tint || 'None'}</span>
                          {config.sky.tint && <button type="button" onClick={() => setSky({ tint: '' })} className="text-xs text-red-500 hover:underline">Reset</button>}
                        </div>
                        {config.sky.tint && (
                          <div className="flex items-center gap-2 mt-2">
                            <span className="text-[10px] text-gray-400">Strength</span>
                            <input type="range" min={0} max={0.7} step={0.05} value={config.sky.tintOpacity}
                              onChange={(e) => setSky({ tintOpacity: Number(e.target.value) })} className="flex-1" />
                            <span className="text-[10px] text-gray-500 w-8">{Math.round(config.sky.tintOpacity * 100)}%</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Sparkles */}
                <div className="border-t border-gray-100 pt-4">
                  <label className={`${label} flex items-center gap-1.5`}><Sparkles size={11} /> Sparkles</label>
                  <div className="flex items-center gap-3">
                    <input placeholder="✦ ★ ♪   (built-in)" value={sparkleText} onChange={(e) => onSparkleText(e.target.value)} className={input} />
                    <input type="color" value={config.sparkles.color || '#FFD76A'}
                      onChange={(e) => setConfig((c) => ({ ...c, sparkles: { ...c.sparkles, color: e.target.value.toUpperCase() } }))}
                      className={`w-10 h-10 rounded-lg border border-gray-200 cursor-pointer p-0.5 bg-white shrink-0 ${config.sparkles.color ? '' : 'opacity-40'}`} />
                    {config.sparkles.color && (
                      <button type="button" onClick={() => setConfig((c) => ({ ...c, sparkles: { ...c.sparkles, color: '' } }))} className="text-xs text-red-500 hover:underline shrink-0">Reset</button>
                    )}
                  </div>
                  <p className="text-[10px] text-gray-400 mt-1">Up to 8 symbols or emoji, separated by spaces (e.g. <span className="font-mono">🪔 ✨ ★ 🎆</span>). Empty = Binku&apos;s normal sparkles.</p>
                </div>

                {/* Decorations */}
                <div className="border-t border-gray-100 pt-4">
                  <label className={`${label} flex items-center gap-1.5`}><ImageIcon size={11} /> Festival decorations ({config.decorations.length}/{MAX_DECORATIONS})</label>
                  <div className="flex flex-wrap gap-3">
                    {config.decorations.map((d, i) => (
                      <div key={i} className="w-24 border border-gray-100 rounded-xl p-2 flex flex-col items-center gap-1.5 relative">
                        <button type="button" onClick={() => removeDecoration(i)} title="Remove"
                          className="absolute -top-2 -right-2 bg-white border border-gray-200 rounded-full p-0.5 text-red-500 hover:bg-red-50"><X size={12} /></button>
                        <img src={d.imageUrl} alt="" className="w-14 h-14 object-contain" />
                        <select value={d.size} onChange={(e) => setDecorationSize(i, e.target.value as DecorationSize)}
                          className="w-full border border-gray-200 rounded-md text-[11px] px-1 py-1 bg-white">
                          <option value="small">Small</option><option value="medium">Medium</option><option value="large">Large</option>
                        </select>
                      </div>
                    ))}
                    {config.decorations.length < MAX_DECORATIONS && (
                      <div onClick={() => decorFileRef.current?.click()}
                        className="w-24 h-[104px] rounded-xl border-2 border-dashed border-gray-200 bg-gray-50 hover:bg-gray-100 hover:border-[#004f9f]/40 cursor-pointer flex flex-col items-center justify-center gap-1 text-gray-400">
                        {uploading === 'decor' ? <Loader2 className="w-5 h-5 animate-spin text-[#004f9f]" /> : <><UploadCloud size={18} /><span className="text-[10px]">Add picture</span></>}
                        <input ref={decorFileRef} type="file" accept="image/png,image/webp,image/gif" className="hidden"
                          onChange={(e) => { const f = e.target.files?.[0]; if (f) addDecoration(f); e.target.value = ''; }} />
                      </div>
                    )}
                  </div>
                  <p className="text-[10px] text-gray-400 mt-1">Pictures with a transparent background (PNG/WebP) — diya, rangoli, kite… They float gently in Binku&apos;s sky; his toys stay.</p>
                </div>

                {formError && (
                  <div className="flex items-center gap-2 text-xs text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2"><AlertCircle size={13} /> {formError}</div>
                )}
                <div className="flex gap-2 pt-1">
                  <button onClick={() => setShowForm(false)}
                    className="flex-1 py-2.5 border border-gray-200 text-gray-600 text-sm font-semibold rounded-lg hover:bg-gray-50">Cancel</button>
                  <button onClick={handleSave} disabled={submitting || !!uploading}
                    className="flex-1 py-2.5 bg-[#004f9f] text-white text-sm font-bold rounded-lg hover:bg-[#003d7a] disabled:opacity-50 flex items-center justify-center gap-2">
                    {submitting ? <Loader2 size={14} className="animate-spin" /> : <PawPrint size={14} />}
                    {editingId ? 'Save Changes' : 'Create Look'}
                  </button>
                </div>
              </div>

              <div>
                <p className={label}>Preview</p>
                <PhonePreview config={config} />
                {config.greeting.text && config.greeting.onHome && (
                  <p className="text-[10px] text-gray-400 mt-2 text-center">On Home, the greeting also shows in a bubble next to floating Binku.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
