'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Video as VideoIcon, User, School, MapPin, CheckCircle, X, Star, Loader2, LayoutGrid, PauseCircle, MessageSquare } from 'lucide-react';
import { KOSH_LABELS, KOSH_CRITERIA, criterionLabelFor, criterionRubricFor, MAX_PER_CRITERION, VIDEO_MAX_SCORE, type CriterionKey } from '@/lib/kosh';

interface ExistingScore {
  coordinationScore: number;
  memoryEnergyScore: number;
  imaginationEmotionScore: number;
  focusLanguageScore: number;
  creativityJoyScore: number;
  remarks: string | null;
}

interface HoldInfo {
  /** OPEN = waiting for management, RETURNED = management replied, RESOLVED = scored. */
  status: 'OPEN' | 'RETURNED' | 'RESOLVED';
  reason: string;
  heldByName: string | null;
  /** The hold remark(s) and management's message(s) back. */
  notes: { id: string; kind: string; message: string | null; authorName: string | null; createdAt: string }[];
}

interface QueueVideo {
  id: string;
  videoUrl: string;
  thumbnailUrl: string | null;
  caption: string;
  category: string;
  subCategory: string;
  createdAt: string;
  studentName: string;
  olympiadCode: string;
  className: string | null;
  schoolName: string | null;
  /** School's state — shown even to blind evaluators. */
  state?: string | null;
  slot: number;
  ownerKey: string;
  /** 'STATE' for a State Level competition video (its own card, one video). */
  stage?: string | null;
  existingScore: ExistingScore | null;
  hold?: HoldInfo | null;
  isFullyScored?: boolean;
  isFullyPublished?: boolean;
}

type ScoreState = Record<CriterionKey, number>;

const emptyScores: ScoreState = {
  coordinationScore: 0,
  memoryEnergyScore: 0,
  imaginationEmotionScore: 0,
  focusLanguageScore: 0,
  creativityJoyScore: 0,
};

function scoreTotal(s: ScoreState) {
  return Object.values(s).reduce((a, b) => a + b, 0);
}

function scorePercent(total: number) {
  return Math.round((total / VIDEO_MAX_SCORE) * 1000) / 10;
}

// This page is used both by real evaluators and by SuperAdmin/Reviewer
// (read-only oversight), so send whichever session token is present —
// same role-detection order as dashboard/layout.tsx.
function getAuthToken() {
  if (typeof window === 'undefined') return '';
  return (
    sessionStorage.getItem('token') ||
    sessionStorage.getItem('reviewerToken') ||
    sessionStorage.getItem('evaluatorToken') ||
    ''
  );
}

export default function EvaluateContentPage() {
  const [queue, setQueue] = useState<QueueVideo[]>([]);
  const [loading, setLoading] = useState(true);
  const [active, setActive] = useState<QueueVideo | null>(null);
  const [scores, setScores] = useState<ScoreState>(emptyScores);
  const [remarks, setRemarks] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  // Short confirmation when a finished student card leaves the page.
  const [notice, setNotice] = useState('');
  const [columns, setColumns] = useState(2);
  const [activeColor, setActiveColor] = useState('bg-blue-50');

  // Scoring unlocks only once the evaluator has played the video to the end.
  // Seeking past the furthest point watched is blocked; videos watched this
  // session, or already scored earlier, stay unlocked.
  const [watchedIds, setWatchedIds] = useState<Set<string>>(() => new Set());
  const [watchedPct, setWatchedPct] = useState(0);
  const maxWatchedRef = useRef(0);

  // Both TalentEvaluator and SuperAdmin accounts can submit scores.
  const [canScore, setCanScore] = useState(false);
  // Real evaluators are blind, to avoid bias: they see only the Olympiad ID and
  // state (the API strips name, school, class and caption for them).
  // SuperAdmin / MasterAdmin / Reviewer still see everything.
  const [hideIdentity, setHideIdentity] = useState(true);
  // Only evaluators (the same accounts that score blind) put videos on hold.
  const isEvaluator = hideIdentity;

  // HOLD form inside the scoring modal: an evaluator unsure of the marks sends
  // the video to management with a remark (dashboard → Evaluator → Held Videos).
  const [holdFormOpen, setHoldFormOpen] = useState(false);
  const [holdReason, setHoldReason] = useState('');
  const [holding, setHolding] = useState(false);
  useEffect(() => {
    setCanScore(!!sessionStorage.getItem('evaluatorToken') || !!sessionStorage.getItem('token'));
    setHideIdentity(
      !!sessionStorage.getItem('evaluatorToken') &&
      !sessionStorage.getItem('token') &&
      !sessionStorage.getItem('reviewerToken'),
    );
  }, []);

  const fetchQueue = () => {
    setLoading(true);
    setLoadError('');
    const query = typeof window !== 'undefined' ? window.location.search : '';
    fetch(`/api/evaluator/me/evaluation-queue${query}`, { headers: { Authorization: `Bearer ${getAuthToken()}` } })
      .then(async r => {
        if (!r.ok) {
          const data = await r.json().catch(() => ({}));
          throw new Error(data.message || 'Failed to load evaluation queue');
        }
        return r.json();
      })
      .then(setQueue)
      .catch(e => setLoadError(e.message || 'Failed to load evaluation queue'))
      .finally(() => setLoading(false));
  };

  useEffect(() => { fetchQueue(); }, []);

  useEffect(() => {
    if (queue.length > 0 && typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const targetId = params.get('videoId');
      if (targetId) {
        const found = queue.find(v => v.id === targetId);
        if (found) {
          openVideo(found, 'bg-blue-50');
        }
      }
    }
  }, [queue]);

  const openVideo = (v: QueueVideo, color: string) => {
    setActive(v);
    setActiveColor(color);
    if (v.existingScore) {
      setScores({
        coordinationScore: v.existingScore.coordinationScore,
        memoryEnergyScore: v.existingScore.memoryEnergyScore,
        imaginationEmotionScore: v.existingScore.imaginationEmotionScore,
        focusLanguageScore: v.existingScore.focusLanguageScore,
        creativityJoyScore: v.existingScore.creativityJoyScore,
      });
      setRemarks(v.existingScore.remarks || '');
    } else {
      setScores(emptyScores);
      setRemarks('');
    }
    setError('');
    setHoldFormOpen(false);
    setHoldReason('');
    maxWatchedRef.current = 0;
    setWatchedPct(0);
  };

  const handleHold = async () => {
    if (!active) return;
    const reason = holdReason.trim();
    if (!reason) { setError('Write why you are putting this video on hold.'); return; }
    setHolding(true);
    setError('');
    try {
      const res = await fetch('/api/evaluator/me/hold', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getAuthToken()}` },
        body: JSON.stringify({ videoId: active.id, reason }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to put on hold');
      const hold: HoldInfo = {
        status: 'OPEN', reason, heldByName: 'You',
        notes: [...(active.hold?.notes || []), { id: `local-${Date.now()}`, kind: 'HOLD', message: reason, authorName: 'You', createdAt: new Date().toISOString() }],
      };
      setQueue(prev => prev.map(v => v.id === active.id ? { ...v, hold } : v));
      setActive(null);
    } catch (e: any) {
      setError(e.message || 'Something went wrong');
    } finally {
      setHolding(false);
    }
  };

  const markWatched = (id: string) => setWatchedIds(prev => (prev.has(id) ? prev : new Set(prev).add(id)));

  // Group the queue into one card per student, with videos placed by slot
  // (Video 1 left, Video 2 right) regardless of queue order.
  const students = useMemo(() => {
    const map = new Map<string, { ownerKey: string; studentName: string; olympiadCode: string; schoolName: string | null; state: string | null; isState: boolean; slots: (QueueVideo | undefined)[] }>();
    for (const v of queue) {
      if (!map.has(v.ownerKey)) {
        const isState = v.stage === 'STATE';
        map.set(v.ownerKey, { ownerKey: v.ownerKey, studentName: v.studentName, olympiadCode: v.olympiadCode, schoolName: v.schoolName, state: v.state || null, isState, slots: isState ? [undefined] : [undefined, undefined] });
      }
      map.get(v.ownerKey)!.slots[v.stage === 'STATE' ? 0 : Math.min(Math.max(v.slot, 0), 1)] = v;
    }
    return Array.from(map.values());
  }, [queue]);

  const videoUnlocked = !!active && (watchedIds.has(active.id) || !!active.existingScore);
  // An OPEN hold blocks scoring for evaluators until management replies.
  // Management can still score a held video (that resolves the hold).
  const blockedByHold = isEvaluator && active?.hold?.status === 'OPEN';
  const canHold = isEvaluator && canScore && !!active && !active.existingScore && !active.isFullyPublished && active.hold?.status !== 'OPEN';

  const total = scoreTotal(scores);
  const percent = scorePercent(total);

  const handleSubmit = async () => {
    if (!active) return;
    if (!videoUnlocked) { setError('Please watch the full video before scoring.'); return; }
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch('/api/evaluator/me/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getAuthToken()}` },
        body: JSON.stringify({ videoId: active.id, ...scores, remarks }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to submit');
      // Mark the video as scored. Once every video in the student's card has
      // marks, the card leaves the page right away (it would on the next
      // refresh anyway) — it lives in Evaluation History from here.
      const updated = queue.map(v => v.id === active.id
        ? { ...v, isFullyScored: true, existingScore: { ...scores, remarks: remarks || null }, hold: v.hold ? { ...v.hold, status: 'RESOLVED' as const } : v.hold }
        : v);
      const ownerDone = updated.filter(v => v.ownerKey === active.ownerKey).every(v => v.isFullyScored);
      setQueue(ownerDone ? updated.filter(v => v.ownerKey !== active.ownerKey) : updated);
      if (ownerDone) {
        setNotice(`${active.olympiadCode}: all videos scored. Moved to Evaluation History.`);
        setTimeout(() => setNotice(''), 4000);
      }
      setActive(null);
    } catch (e: any) {
      setError(e.message || 'Something went wrong');
    } finally {
      setSubmitting(false);
    }
  };

  const CARD_COLORS = ['bg-blue-50', 'bg-rose-50', 'bg-amber-50', 'bg-emerald-50', 'bg-violet-50', 'bg-cyan-50'];
  const HEADER_COLORS: Record<string, string> = {
    'bg-blue-50': 'bg-blue-100',
    'bg-rose-50': 'bg-rose-100',
    'bg-amber-50': 'bg-amber-100',
    'bg-emerald-50': 'bg-emerald-100',
    'bg-violet-50': 'bg-violet-100',
    'bg-cyan-50': 'bg-cyan-100',
  };

  const GRID_COLS_CLASS: Record<number, string> = {
    1: 'grid-cols-1',
    2: 'grid-cols-1 sm:grid-cols-2',
    3: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3',
    4: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4',
    5: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-5',
    6: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-6',
    7: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-7',
  };

  const activeSlot = Math.min(Math.max(active?.slot ?? 0, 0), 1);
  const activeIsState = active?.stage === 'STATE';
  const videoTitle = (v: QueueVideo, slot: number) => (v.stage === 'STATE' ? 'State Level video' : `Video ${slot + 1}`);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-medium text-[#004f9f]">Evaluate Content</h1>
          <p className="text-sm text-gray-400 mt-1">Score each video out of {VIDEO_MAX_SCORE} (5 kosha criteria × {MAX_PER_CRITERION} marks).</p>
        </div>
        <div className="flex items-center gap-2 bg-white border border-gray-200 rounded-xl p-1">
          <LayoutGrid size={14} className="text-gray-400 ml-1.5" />
          {[1, 2, 3].map(n => (
            <button
              key={n}
              onClick={() => setColumns(n)}
              className={`w-7 h-7 rounded-lg text-xs font-bold transition-colors ${
                columns === n ? 'bg-[#004f9f] text-white' : 'text-gray-500 hover:bg-gray-100'
              }`}
            >
              {n}
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 px-4 py-2.5 text-sm font-semibold text-green-700" role="status">
          <CheckCircle className="w-4 h-4 flex-shrink-0" /> {notice}
        </div>
      )}

      {loading ? (
        <div className={`grid ${GRID_COLS_CLASS[columns]} gap-4`}>
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-56 bg-gray-100 rounded-2xl animate-pulse" />
          ))}
        </div>
      ) : loadError ? (
        <div className="bg-red-50 border border-red-100 rounded-2xl shadow-sm p-12 flex flex-col items-center justify-center gap-3 text-center">
          <div className="w-16 h-16 rounded-2xl bg-red-100 flex items-center justify-center">
            <X size={28} className="text-red-500" />
          </div>
          <h2 className="text-lg font-bold text-gray-800">Couldn't load the queue</h2>
          <p className="text-sm text-gray-400 max-w-sm">{loadError}</p>
        </div>
      ) : queue.length === 0 ? (
        <div className="bg-white border border-gray-100 rounded-2xl shadow-sm p-12 flex flex-col items-center justify-center gap-3 text-center">
          <div className="w-16 h-16 rounded-2xl bg-green-50 flex items-center justify-center">
            <CheckCircle size={28} className="text-green-500" />
          </div>
          <h2 className="text-lg font-bold text-gray-800">All caught up!</h2>
          <p className="text-sm text-gray-400 max-w-sm">No olympiad videos pending evaluation right now.</p>
        </div>
      ) : (
        <div className={`grid ${GRID_COLS_CLASS[columns]} gap-4`}>
          {students.map((s, i) => {
            const color = CARD_COLORS[i % CARD_COLORS.length];
            return (
              <div key={s.ownerKey} className={`border border-gray-100 rounded-2xl shadow-sm overflow-hidden ${color}`}>
                <div className="px-4 pt-3 pb-2">
                  <div className="flex items-center gap-1.5 text-sm font-bold text-gray-800 truncate">
                    <User className="w-3.5 h-3.5 flex-shrink-0 text-[#004f9f]" />
                    {hideIdentity ? (
                      <span className="truncate font-mono">{s.olympiadCode}</span>
                    ) : (
                      <>
                        <span className="truncate">{s.studentName}</span>
                        <span className="text-xs font-medium text-gray-400 flex-shrink-0">· {s.olympiadCode}</span>
                      </>
                    )}
                    {s.isState && <span className="ml-auto flex-shrink-0 text-[10px] font-bold bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full">State Level</span>}
                  </div>
                  {s.state && (
                    <div className="flex items-center gap-1.5 mt-0.5 text-xs text-gray-500 truncate">
                      <MapPin className="w-3 h-3 flex-shrink-0" /> <span className="truncate">{s.state}</span>
                    </div>
                  )}
                  {!hideIdentity && s.schoolName && (
                    <div className="flex items-center gap-1.5 mt-0.5 text-xs text-gray-400 truncate">
                      <School className="w-3 h-3 flex-shrink-0" /> <span className="truncate">{s.schoolName}</span>
                    </div>
                  )}
                </div>
                <div className={`grid ${s.isState ? 'grid-cols-1' : 'grid-cols-2'} gap-3 p-3 pt-1`}>
                  {s.slots.map((_, slot) => {
                    const v = s.slots[slot];
                    if (!v) {
                      return (
                        <div key={slot} className="rounded-xl border border-dashed border-gray-300 bg-white/50 aspect-video flex flex-col items-center justify-center text-center p-2">
                          <VideoIcon className="w-5 h-5 text-gray-300" />
                          <p className="text-xs font-semibold text-gray-400 mt-1">Video {slot + 1} not uploaded</p>
                        </div>
                      );
                    }
                    return (
                      <button key={v.id} onClick={() => openVideo(v, color)}
                        className="rounded-xl overflow-hidden bg-white text-left hover:shadow-md hover:ring-1 hover:ring-[#004f9f]/30 transition-all group">
                        <div className="relative aspect-video bg-gray-900 flex items-center justify-center overflow-hidden">
                          {v.thumbnailUrl ? (
                            <img src={v.thumbnailUrl} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <VideoIcon className="w-8 h-8 text-white/40" />
                          )}
                          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors" />
                          <span className="absolute top-1.5 left-1.5 text-[10px] font-bold bg-white/80 text-gray-700 px-2 py-0.5 rounded-full">{videoTitle(v, slot)}</span>
                          {(() => {
                            const held = !v.isFullyScored && v.hold?.status === 'OPEN';
                            const replied = !v.isFullyScored && v.hold?.status === 'RETURNED';
                            const cls = v.isFullyScored ? 'bg-green-100 text-green-700'
                              : held ? 'bg-orange-500 text-white'
                              : replied ? 'bg-blue-600 text-white'
                              : 'bg-amber-100 text-amber-700';
                            return (
                              <span className={`absolute top-1.5 right-1.5 text-[10px] font-bold px-2 py-0.5 rounded-full ${cls}`}>
                                {v.isFullyScored ? 'Scored' : held ? 'On Hold' : replied ? 'Reply received' : 'Pending'}
                              </span>
                            );
                          })()}
                        </div>
                        <div className="px-2.5 py-2">
                          <p className="text-[11px] font-bold text-[#004f9f] uppercase tracking-wide truncate">{v.category}</p>
                          <p className="text-xs text-gray-700 font-semibold truncate">{v.subCategory}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Evaluation modal */}
      {active && (
        <div className="fixed inset-0 left-72 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => !submitting && setActive(null)}>
          <div className={`rounded-2xl shadow-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto ${activeColor}`} onClick={e => e.stopPropagation()}>
            <div className={`flex items-center justify-between px-6 py-4 border-b border-gray-200 sticky top-0 z-10 ${HEADER_COLORS[activeColor] || activeColor}`}>
              <div>
                <h2 className="text-base font-bold text-gray-800">
                  {hideIdentity ? <span className="font-mono">{active.olympiadCode}</span> : <>{active.studentName} — {active.olympiadCode}</>}
                  {active.state && <span className="ml-2 text-xs font-semibold text-gray-500">· {active.state}</span>}
                </h2>
                <p className="text-xs text-gray-400">{active.category} · {active.subCategory} · {videoTitle(active, active.slot)}</p>
              </div>
              <button onClick={() => setActive(null)} className="text-gray-300 hover:text-gray-500 p-1">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 p-6">
              {/* Video */}
              <div>
                <div className="rounded-xl overflow-hidden bg-black">
                  <video
                    key={active.id}
                    src={active.videoUrl} controls controlsList="nodownload noplaybackrate" disablePictureInPicture
                    onContextMenu={e => e.preventDefault()}
                    onTimeUpdate={e => {
                      const v = e.currentTarget;
                      // Only count time reached by playing, not by a seek.
                      if (!v.seeking && v.currentTime <= maxWatchedRef.current + 1.5) {
                        maxWatchedRef.current = Math.max(maxWatchedRef.current, v.currentTime);
                      }
                      if (v.duration) {
                        setWatchedPct(Math.min(100, Math.round((maxWatchedRef.current / v.duration) * 100)));
                        if (maxWatchedRef.current >= v.duration - 0.5) markWatched(active.id);
                      }
                    }}
                    onSeeking={e => {
                      const v = e.currentTarget;
                      if (!videoUnlocked && v.currentTime > maxWatchedRef.current + 1) v.currentTime = maxWatchedRef.current;
                    }}
                    onRateChange={e => { if (!videoUnlocked && e.currentTarget.playbackRate > 1) e.currentTarget.playbackRate = 1; }}
                    onEnded={e => {
                      const v = e.currentTarget;
                      if (maxWatchedRef.current >= v.duration - 2) markWatched(active.id);
                    }}
                    className="w-full max-h-80 object-contain"
                  />
                </div>
                {!hideIdentity && active.caption && <p className="text-sm text-gray-500 mt-3">{active.caption}</p>}

                {/* Each criterion feeds its own kosha (0-4 per video; an Olympiad student's two videos sum to /8 per kosha) */}
                <div className="mt-3 flex items-center gap-2 flex-wrap">
                  {KOSH_CRITERIA.map(c => (
                    <span key={c.kosh} className="inline-flex items-center gap-1.5 text-[11px] font-bold bg-[#F6F9FF] text-[#004f9f] pl-2.5 pr-1 py-1 rounded-full border border-blue-100">
                      {KOSH_LABELS[c.kosh]}
                      <span className="bg-[#004f9f] text-white px-1.5 py-0.5 rounded-full">{scores[c.key]}/{MAX_PER_CRITERION}</span>
                    </span>
                  ))}
                </div>
              </div>

              {/* Scoring */}
              <div className="space-y-4">
                {!canScore && (
                  <div className="bg-amber-50 border border-amber-200 text-amber-700 text-xs font-semibold rounded-xl px-3 py-2">
                    View-only — sign in with an evaluator account to score this submission.
                  </div>
                )}
                {active.isFullyPublished && (
                  <div className="bg-green-50 border border-green-200 text-green-700 text-xs font-semibold rounded-xl px-3 py-2">
                    This evaluation is published and locked. Unpublish it from Evaluation History to make changes.
                  </div>
                )}
                {active.hold && active.hold.status !== 'RESOLVED' && !active.existingScore && (
                  <div className={`rounded-xl border px-3 py-2.5 text-xs ${active.hold.status === 'OPEN' ? 'bg-orange-50 border-orange-200 text-orange-800' : 'bg-blue-50 border-blue-200 text-[#004f9f]'}`}>
                    <p className="font-bold flex items-center gap-1.5">
                      {active.hold.status === 'OPEN' ? <PauseCircle className="w-3.5 h-3.5" /> : <MessageSquare className="w-3.5 h-3.5" />}
                      {active.hold.status === 'OPEN'
                        ? (isEvaluator ? 'On hold — waiting for management to reply.' : 'On hold by the evaluator.')
                        : (isEvaluator ? 'Management replied — you can give marks now.' : 'Sent back to the evaluator with a message.')}
                    </p>
                    <ul className="mt-1.5 space-y-1">
                      {active.hold.notes.filter(n => n.kind !== 'RESOLVED').map(n => (
                        <li key={n.id} className="leading-snug">
                          <span className="font-semibold">
                            {n.kind === 'HOLD' ? 'Hold remark' : 'Management'}
                            {n.authorName ? ` (${n.authorName})` : ''}:
                          </span>{' '}
                          {n.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {canScore && !active.isFullyPublished && !videoUnlocked && (
                  <div className="bg-blue-50 border border-blue-200 text-[#004f9f] text-xs font-semibold rounded-xl px-3 py-2">
                    Watch the full video to unlock scoring — {watchedPct}% watched.
                  </div>
                )}
                <fieldset disabled={!canScore || active.isFullyPublished || !videoUnlocked || blockedByHold} className="space-y-5 disabled:opacity-60">
                  {KOSH_CRITERIA.map(c => {
                    const rubric = criterionRubricFor(c, activeSlot, activeIsState);
                    const val = scores[c.key];
                    return (
                      <div key={c.key}>
                        <div className="flex items-start justify-between mb-1.5 gap-3">
                          <div className="min-w-0">
                            <label className="text-sm font-semibold text-gray-700">{criterionLabelFor(c, activeSlot, activeIsState)}</label>
                            <p className="text-[10px] font-bold text-[#004f9f] uppercase tracking-wide">{KOSH_LABELS[c.kosh]}</p>
                            <p className="text-[11px] text-gray-400 mt-0.5 leading-snug">{c.hint}</p>
                          </div>
                          <div className="flex items-center gap-1 flex-shrink-0">
                            <input
                              type="number" min={0} max={MAX_PER_CRITERION} step={1}
                              value={val}
                              onChange={e => {
                                const v = Math.min(MAX_PER_CRITERION, Math.max(0, Number(e.target.value) || 0));
                                setScores(prev => ({ ...prev, [c.key]: v }));
                              }}
                              className="w-16 h-9 border border-gray-300 rounded-lg text-base font-bold text-center text-[#004f9f] outline-none focus:border-[#06013E]/40"
                            />
                            <span className="text-sm font-bold text-[#004f9f]">/{MAX_PER_CRITERION}</span>
                          </div>
                        </div>
                        <input
                          type="range" min={0} max={MAX_PER_CRITERION} step={1}
                          value={val}
                          onChange={e => setScores(prev => ({ ...prev, [c.key]: Number(e.target.value) }))}
                          className="w-full accent-[#06013E]"
                        />
                        {/* Live descriptor for the selected level — keeps evaluators consistent */}
                        <div className="mt-1 flex items-start gap-1.5 bg-[#F6F9FF] border border-blue-50 rounded-lg px-2.5 py-1.5">
                          <span className="text-[10px] font-black text-white bg-[#004f9f] rounded px-1.5 py-0.5 flex-shrink-0 leading-none mt-px">{val}</span>
                          <span className="text-[11px] text-gray-600 leading-snug">{rubric[val]}</span>
                        </div>
                      </div>
                    );
                  })}

                  <div className="flex items-center justify-between bg-[#F6F9FF] rounded-xl px-4 py-3">
                    <span className="text-sm font-bold text-gray-600 flex items-center gap-1.5">
                      <Star className="w-4 h-4 text-[#FF9000]" /> Total Score
                    </span>
                    <span className="text-lg font-black text-[#06013E]">{total}/{VIDEO_MAX_SCORE} <span className="text-sm font-bold text-gray-400">({percent}%)</span></span>
                  </div>

                  <div>
                    <label className="text-sm font-semibold text-gray-700 mb-1.5 block">Remarks (optional)</label>
                    <textarea
                      value={remarks} onChange={e => setRemarks(e.target.value)}
                      rows={2}
                      placeholder="Any notes for this submission..."
                      className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm text-gray-700 placeholder-gray-300 outline-none focus:border-[#06013E]/40 resize-none"
                    />
                  </div>
                </fieldset>

                {error && <p className="text-sm text-red-500">{error}</p>}

                {canScore && !active.isFullyPublished && (
                  <button
                    onClick={handleSubmit}
                    disabled={submitting || !videoUnlocked || blockedByHold}
                    className="w-full bg-[#06013E] text-white py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 hover:bg-[#0a0258] transition-colors disabled:opacity-50"
                  >
                    {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
                    {submitting ? 'Submitting...' : 'Submit Evaluation'}
                  </button>
                )}

                {/* HOLD: for an evaluator who can't decide the marks. */}
                {canHold && (
                  holdFormOpen ? (
                    <div className="rounded-xl border border-orange-200 bg-orange-50 p-3 space-y-2">
                      <label className="text-xs font-bold text-orange-800 block">Why are you putting this video on hold?</label>
                      <textarea
                        value={holdReason} onChange={e => setHoldReason(e.target.value)}
                        rows={3} autoFocus maxLength={1000}
                        placeholder="e.g. Not sure how to mark the language criterion here"
                        className="w-full border border-orange-200 bg-white rounded-lg px-3 py-2 text-sm text-gray-700 placeholder-gray-300 outline-none focus:border-orange-400 resize-none"
                      />
                      <div className="flex gap-2">
                        <button
                          onClick={() => { setHoldFormOpen(false); setHoldReason(''); setError(''); }}
                          disabled={holding}
                          className="flex-1 py-2 rounded-lg border border-gray-200 bg-white text-xs font-bold text-gray-600 hover:bg-gray-50"
                        >
                          Cancel
                        </button>
                        <button
                          onClick={handleHold}
                          disabled={holding || !holdReason.trim()}
                          className="flex-1 py-2 rounded-lg bg-orange-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-orange-600 disabled:opacity-50"
                        >
                          {holding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PauseCircle className="w-3.5 h-3.5" />}
                          Put on Hold
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      onClick={() => { setHoldFormOpen(true); setError(''); }}
                      className="w-full py-2.5 rounded-xl border border-orange-300 text-orange-700 text-sm font-bold flex items-center justify-center gap-2 hover:bg-orange-50 transition-colors"
                    >
                      <PauseCircle className="w-4 h-4" /> Not sure? Put on Hold
                    </button>
                  )
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
