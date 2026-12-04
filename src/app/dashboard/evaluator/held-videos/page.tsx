'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  PauseCircle, CheckCircle, X, Loader2, MapPin, Video as VideoIcon,
  Send, Star, Lock, AlertCircle,
} from 'lucide-react';

// Videos evaluators put on HOLD because they couldn't decide the marks
// (lib/evaluationHold.ts). Management discusses them in their meeting, then
// either gives the marks (on Evaluate Content) or sends a message to the evaluator.
// Kept blind like the evaluator's view: Olympiad ID and state only.

type HoldStatus = 'OPEN' | 'RETURNED' | 'RESOLVED';

interface HoldNote {
  id: string;
  kind: 'HOLD' | 'RETURNED' | 'RESOLVED';
  message: string | null;
  authorName: string | null;
  authorRole: string;
  createdAt: string;
}

interface HeldVideo {
  videoId: string;
  status: HoldStatus;
  reason: string;
  heldByName: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  resolvedByName: string | null;
  video: {
    videoUrl: string;
    thumbnailUrl: string | null;
    category: string;
    subCategory: string;
    label: string;
    olympiadCode: string;
    state: string | null;
  };
  score: { totalScore: number; evaluatorName: string | null; isPublished: boolean } | null;
  notes: HoldNote[];
}

type Tab = HoldStatus | 'all';

const TABS: { key: Tab; label: string }[] = [
  { key: 'OPEN', label: 'On Hold' },
  { key: 'RETURNED', label: 'Sent back to evaluator' },
  { key: 'RESOLVED', label: 'Marks given' },
  { key: 'all', label: 'All' },
];

const STATUS_BADGE: Record<HoldStatus, { label: string; cls: string }> = {
  OPEN: { label: 'On Hold', cls: 'bg-orange-100 text-orange-700 border-orange-200' },
  RETURNED: { label: 'Sent back', cls: 'bg-blue-50 text-[#004f9f] border-blue-200' },
  RESOLVED: { label: 'Marks given', cls: 'bg-green-50 text-green-700 border-green-200' },
};

const NOTE_STYLE: Record<HoldNote['kind'], { title: string; cls: string }> = {
  HOLD: { title: 'Evaluator put on hold', cls: 'border-orange-200 bg-orange-50' },
  RETURNED: { title: 'Message to evaluator', cls: 'border-blue-200 bg-blue-50' },
  RESOLVED: { title: 'Marks given', cls: 'border-green-200 bg-green-50' },
};

function fmt(d: string) {
  return new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
}

function authToken() {
  return typeof window === 'undefined' ? '' : sessionStorage.getItem('token') || '';
}

export default function HeldVideosPage() {
  const [tab, setTab] = useState<Tab>('OPEN');
  const [rows, setRows] = useState<HeldVideo[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [active, setActive] = useState<HeldVideo | null>(null);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [actionError, setActionError] = useState('');

  const load = (t: Tab = tab) => {
    setLoading(true);
    setLoadError('');
    fetch(`/api/dashboard/evaluation-holds?status=${t}`, { headers: { Authorization: `Bearer ${authToken()}` } })
      .then(async r => {
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(data.message || 'Failed to load held videos');
        setRows(data.rows || []);
        setCounts(data.counts || {});
      })
      .catch(e => setLoadError(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(tab); }, [tab]);

  const openRow = (r: HeldVideo) => {
    setActive(r);
    setMessage('');
    setActionError('');
  };

  const send = async () => {
    if (!active) return;
    if (!message.trim()) { setActionError('Write a message first.'); return; }
    setSending(true);
    setActionError('');
    try {
      const res = await fetch(`/api/dashboard/evaluation-holds/${active.videoId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken()}` },
        body: JSON.stringify({ action: 'return', message: message.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to save');
      setMessage('');
      if (data.row) setActive(data.row);
      load(tab);
    } catch (e: any) {
      setActionError(e.message || 'Something went wrong');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-medium text-[#004f9f]">Held Videos</h1>
        <p className="text-sm text-gray-400 mt-1">
          Videos evaluators put on hold because they weren&apos;t sure of the marks. After discussing them, give the marks or send a message back to the evaluator.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {TABS.map(t => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-bold border transition-colors ${
              tab === t.key ? 'bg-[#004f9f] text-white border-[#004f9f]' : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
            }`}
          >
            {t.label}
            <span className={`ml-1.5 ${tab === t.key ? 'text-white/80' : 'text-gray-400'}`}>{counts[t.key] ?? 0}</span>
          </button>
        ))}
      </div>

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-24 bg-gray-100 rounded-2xl animate-pulse" />)}
        </div>
      ) : loadError ? (
        <div className="bg-red-50 border border-red-100 rounded-2xl p-8 text-center">
          <p className="text-sm font-semibold text-red-600">{loadError}</p>
        </div>
      ) : rows.length === 0 ? (
        <div className="bg-white border border-gray-100 rounded-2xl shadow-sm p-12 flex flex-col items-center gap-3 text-center">
          <div className="w-14 h-14 rounded-2xl bg-green-50 flex items-center justify-center">
            <CheckCircle size={26} className="text-green-500" />
          </div>
          <p className="text-sm font-semibold text-gray-700">Nothing here</p>
          <p className="text-xs text-gray-400">{tab === 'OPEN' ? 'No video is waiting on management right now.' : 'No videos in this list.'}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map(r => {
            const badge = STATUS_BADGE[r.status];
            const lastNote = r.notes[r.notes.length - 1];
            return (
              <button
                key={r.videoId}
                onClick={() => openRow(r)}
                className="w-full text-left bg-white border border-gray-200/80 rounded-2xl p-4 flex gap-4 hover:shadow-md hover:border-gray-300 transition-all"
              >
                <div className="relative w-36 aspect-video rounded-xl overflow-hidden bg-gray-900 flex-shrink-0 flex items-center justify-center">
                  {r.video.thumbnailUrl
                    ? <img src={r.video.thumbnailUrl} alt="" className="w-full h-full object-cover" />
                    : <VideoIcon className="w-7 h-7 text-white/40" />}
                  <span className="absolute top-1 left-1 text-[9px] font-bold bg-white/85 text-gray-700 px-1.5 py-0.5 rounded-full">{r.video.label}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-semibold text-sm text-[#004f9f]">{r.video.olympiadCode}</span>
                    {r.video.state && (
                      <span className="flex items-center gap-1 text-xs text-gray-500"><MapPin size={11} /> {r.video.state}</span>
                    )}
                    <span className={`ml-auto text-[10px] font-bold px-2 py-0.5 rounded-full border ${badge.cls}`}>{badge.label}</span>
                  </div>
                  <p className="text-[11px] font-bold text-gray-500 uppercase tracking-wide mt-0.5 truncate">
                    {r.video.category}{r.video.subCategory ? ` · ${r.video.subCategory}` : ''}
                  </p>
                  <p className="text-sm text-gray-700 mt-1.5 line-clamp-2">
                    <span className="font-semibold text-orange-700">{r.heldByName || 'Evaluator'}:</span> {r.reason}
                  </p>
                  <p className="text-[11px] text-gray-400 mt-1">
                    Held {fmt(r.createdAt)}
                    {r.notes.length > 1 && lastNote && <> · last update {fmt(lastNote.createdAt)}</>}
                    {r.score && <> · Score {r.score.totalScore}{r.score.evaluatorName ? ` by ${r.score.evaluatorName}` : ''}</>}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {active && (
        <div className="fixed inset-0 left-72 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => !sending && setActive(null)}>
          <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 sticky top-0 z-10 bg-white">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-gray-800 flex items-center gap-2 flex-wrap">
                  <span className="font-mono">{active.video.olympiadCode}</span>
                  {active.video.state && <span className="text-xs font-semibold text-gray-500">· {active.video.state}</span>}
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${STATUS_BADGE[active.status].cls}`}>{STATUS_BADGE[active.status].label}</span>
                </h2>
                <p className="text-xs text-gray-400">{active.video.category} · {active.video.subCategory} · {active.video.label}</p>
              </div>
              <button onClick={() => setActive(null)} className="text-gray-300 hover:text-gray-500 p-1"><X className="w-5 h-5" /></button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 p-6">
              <div className="space-y-3">
                <div className="rounded-xl overflow-hidden bg-black">
                  <video key={active.videoId} src={active.video.videoUrl} controls controlsList="nodownload" className="w-full max-h-80 object-contain" />
                </div>
                {active.status !== 'RESOLVED' ? (
                  <Link
                    href={`/dashboard/evaluator/evaluate-content?videoId=${active.videoId}`}
                    className="w-full bg-[#06013E] text-white py-2.5 rounded-xl font-bold text-sm flex items-center justify-center gap-2 hover:bg-[#0a0258] transition-colors"
                  >
                    <Star className="w-4 h-4" /> Give marks
                  </Link>
                ) : active.score && (
                  <div className="rounded-xl border border-green-200 bg-green-50 px-3 py-2.5 text-xs text-green-800">
                    <p className="font-bold flex items-center gap-1.5">
                      {active.score.isPublished ? <Lock className="w-3.5 h-3.5" /> : <CheckCircle className="w-3.5 h-3.5" />}
                      Marks given: {active.score.totalScore}{active.score.evaluatorName ? ` by ${active.score.evaluatorName}` : ''}
                    </p>
                  </div>
                )}
                <p className="text-[11px] text-gray-400 leading-snug">
                  Giving marks closes the hold. To let the evaluator decide instead, send them a message — they can give marks once they see it.
                </p>
              </div>

              <div className="space-y-3 min-w-0">
                <p className="text-sm font-bold text-gray-700">History</p>
                <ul className="space-y-2">
                  {active.notes.map(n => (
                    <li key={n.id} className={`rounded-xl border px-3 py-2 ${NOTE_STYLE[n.kind]?.cls || 'border-gray-200 bg-white'}`}>
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-bold text-gray-700">
                          {NOTE_STYLE[n.kind]?.title || n.kind}
                          {n.authorName && <span className="font-semibold text-gray-500"> · {n.authorName}</span>}
                        </span>
                        <span className="text-gray-400 flex-shrink-0">{fmt(n.createdAt)}</span>
                      </div>
                      {n.message && <p className="text-sm text-gray-700 mt-0.5 whitespace-pre-wrap break-words">{n.message}</p>}
                    </li>
                  ))}
                </ul>

                {active.status !== 'RESOLVED' && (
                  <div className="space-y-2 pt-1">
                    <textarea
                      value={message}
                      onChange={e => { setMessage(e.target.value); setActionError(''); }}
                      rows={3}
                      maxLength={1000}
                      placeholder="Message for the evaluator, e.g. how to mark this video…"
                      className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm text-gray-700 placeholder-gray-300 outline-none focus:border-[#06013E]/40 resize-none"
                    />
                    {actionError && (
                      <p className="flex items-center gap-1.5 text-xs text-red-500"><AlertCircle size={12} /> {actionError}</p>
                    )}
                    <button
                      onClick={send}
                      disabled={sending || !message.trim()}
                      className="w-full py-2 rounded-xl bg-[#004f9f] text-white text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-[#003f80] disabled:opacity-50"
                    >
                      {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                      Send to evaluator
                    </button>
                    <p className="text-[11px] text-gray-400 leading-snug">
                      The evaluator sees this message and can then give the marks.
                    </p>
                  </div>
                )}
                {active.status === 'OPEN' && (
                  <p className="flex items-center gap-1.5 text-[11px] text-orange-700">
                    <PauseCircle size={12} /> The evaluator can&apos;t give marks until you reply.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
