'use client';

import { useState, useMemo, useEffect, useRef, useCallback, type ReactNode, type SyntheticEvent } from 'react';
import useSWR from 'swr';
import useSWRInfinite from 'swr/infinite';
import { fetcher, getDashboardToken } from '@/lib/swr';
import {
  Play, CheckCircle, XCircle, Clock, School,
  Eye, Globe, Lock, Award, RefreshCw, Trash2, RotateCcw,
  Search, Filter, ChevronDown, X, Copy, Check, Star, MoreHorizontal,
} from 'lucide-react';
import {
  OLYMPIAD_CAT_A_SUBS, OLYMPIAD_CAT_B_SUBS, OLYMPIAD_CAT_A_OPTIONS, OLYMPIAD_CAT_B_OPTIONS,
  OLYMPIAD_CAT_A_LABEL, OLYMPIAD_CAT_B_LABEL,
} from '@/lib/olympiad-categories';
import { SCHOOL_ACTIVITY_LABEL, categoryGroupsFor, currentGroupLabel } from '@/lib/moderationCategories';
import { MAX_CAPTION_LENGTH, MAX_CUSTOM_TAGS, cleanHashtag } from '@/lib/uploadRules';
import { CLAIM_RENEW_MS, claimIsLive } from '@/lib/videoClaim';
import { mergeTags, videoDefaultTags, withoutCategoryTags } from '@/lib/videoAutoTags';
import { isSlot, uniqueNames, type CategoryDTO } from '@/lib/uploadCategoryShared';

// ─── Types ────────────────────────────────────────────────────────────────────

interface Video {
  id: string;
  videoUrl: string;
  thumbnailUrl: string | null;
  caption: string;
  category: string;
  subCategory: string;
  tags: string;
  /** The student's school tags (state, district, name, CRM ID), from the API. */
  schoolTags?: string[];
  isPublic: boolean;
  isEvaluation: boolean;
  isMittfest: boolean;
  /** Moderator's influencer pick: leads its category's row on the app home. */
  isInfluencer?: boolean;
  olympiadVisibility: string | null;
  status: string;
  rejectionReason: string | null;
  quality: string | null;
  createdAt: string;
  deletedAt: string | null;
  uploaderType: string | null;
  /** 'STATE' for a State Level competition video, else null. */
  competitionStage?: string | null;
  /** Live review claim by a moderator (see lib/videoClaim.ts). */
  claimedById?: string | null;
  claimedByName?: string | null;
  claimedAt?: string | null;
  /** Jury evaluations recorded — an evaluated video can't be un-approved. */
  _count?: { evaluations: number };
  appUser: {
    userId: string; email: string | null; mobile: string | null; olympiadId: string | null; assignedName: string | null;
    /** School account linked to a School row (Olympiad school); else General school. */
    isOlympiadSchool?: boolean;
    school: { name: string; city: string; district: string; state: string } | null;
    /** Set when this is a school's own app account (its video is the school's own). */
    schoolAccount?: { name: string; kind: 'GENERAL' | 'OLYMPIAD'; district: string | null; state: string | null } | null;
  } | null;
  student: {
    name: string;
    olympiadCode: string;
    allocation: {
      school: { name: string; city: string; district: string; state: string };
    };
  } | null;
}

/** Who to name on a video: the student, else a school account's school name, else the username. */
function uploaderName(v: Pick<Video, 'student' | 'appUser'>): string | null {
  return v.student?.name ?? v.appUser?.assignedName ?? v.appUser?.schoolAccount?.name ?? v.appUser?.userId ?? null;
}

// A video is a student's when it carries an Olympiad ID: either a Student row, or
// an app account that holds one (that is how a video a school uploads on a
// student's behalf is stored - under the student's own app account).
function isStudentVideo(v: Pick<Video, 'uploaderType' | 'student' | 'appUser'>): boolean {
  return v.uploaderType === 'STUDENT' || !!v.student || !!v.appUser?.olympiadId;
}

interface ApiResponse {
  videos: Video[];
  counts: { PENDING: number; APPROVED: number; REJECTED: number };
  nextCursor?: string | null;
}

// Videos are loaded this many at a time; more load as the moderator scrolls.
const PAGE_SIZE = 60;

type StatusFilter = 'PENDING' | 'APPROVED' | 'REJECTED';

// ─── Constants ────────────────────────────────────────────────────────────────

const REJECTION_TEMPLATES = [
  'Video quality is too low.',
  'Content is not relevant to the category.',
  'Background noise / audio issue.',
  'Student not clearly visible in the video.',
  'Video duration is too short.',
  'Inappropriate content detected.',
  'Wrong category submitted.',
  'Already Uploaded.',
  'Same video in both categories.',
  'Same talent in both categories.',
  'Video uploaded of incorrect student.',
];

// ─── Preview modal building blocks ────────────────────────────────────────────

function PanelSection({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2 min-h-[22px]">
        <h3 className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-white/40">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** One on/off setting with a switch, e.g. MittFest or Influencer. */
function FeatureRow({ title, icon, description, checked, saving, onToggle }: {
  title: string; icon?: ReactNode; description: string; checked: boolean; saving: boolean; onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 text-[13px] font-semibold text-white">{icon}{title}</p>
        <p className="text-[11.5px] text-white/40">{saving ? 'Saving…' : description}</p>
      </div>
      <button type="button" role="switch" aria-checked={checked} aria-label={title} onClick={onToggle} disabled={saving}
        className={`relative shrink-0 w-10 h-[22px] rounded-full transition-colors disabled:opacity-50 ${checked ? 'bg-green-500' : 'bg-white/15'}`}>
        <span className={`absolute top-[3px] left-[3px] w-4 h-4 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-[18px]' : ''}`} />
      </button>
    </div>
  );
}

const QUALITY_OPTIONS: { value: 'HIGH' | 'MEDIUM' | 'LOW'; label: string; hint: string }[] = [
  { value: 'HIGH',   label: 'High',   hint: 'Clear footage, good lighting and audio' },
  { value: 'MEDIUM', label: 'Medium', hint: 'Watchable, but with some issues' },
  { value: 'LOW',    label: 'Low',    hint: 'Blurry, dark, or hard to follow' },
];

const TAB_CFG = {
  PENDING:  { label: 'Pending',  activeClass: 'bg-amber-500 text-white shadow-sm',  dot: 'bg-amber-400' },
  APPROVED: { label: 'Approved', activeClass: 'bg-green-600 text-white shadow-sm',  dot: 'bg-green-500' },
  REJECTED: { label: 'Rejected', activeClass: 'bg-red-600   text-white shadow-sm',  dot: 'bg-red-400'   },
};

// ─── Helper ───────────────────────────────────────────────────────────────────

// An approved video that a jury evaluator has already scored can't be pulled
// back — the API refuses it too (see POST /api/dashboard/videos).
function isEvaluated(video: { _count?: { evaluations: number } }) {
  return (video._count?.evaluations ?? 0) > 0;
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

// The app's isMittfest flag (set via the "Is this video for MittFest?"
// checkbox or a #mittfest tag at upload) is the source of truth for MittFest
// membership — see src/lib/mittfest.ts. Surface it as a #mittfest chip here
// too, even on videos where the uploader ticked the checkbox but didn't
// separately type the tag, so moderators always see it on the card/preview.
function displayTags(video: { tags: string; isMittfest: boolean }): string[] {
  const list = video.tags ? video.tags.split(',').map(t => t.trim()).filter(Boolean) : [];
  if (video.isMittfest && !list.some(t => t.toLowerCase() === 'mittfest')) list.unshift('mittfest');
  return list;
}

// Sub-category options for the recategorize dropdown: the app's list, plus the
// video's current value when it is a retired spelling not in that list.
function withCurrent(options: string[], current: string | null | undefined): string[] {
  return current && !options.includes(current) ? [...options, current] : options;
}

// Default tags (school + main category) are added by the server on every save
// and follow the video's category, so the preview shows them locked and the
// editable list holds only the rest. Pass the category being picked in the
// preview to see the tag it will get.
function defaultTagsOf(video: Video, category?: string, subCategory?: string): string[] {
  return videoDefaultTags(video.schoolTags ?? [], {
    isEvaluation: video.isEvaluation,
    category: category ?? video.category,
    subCategory: subCategory ?? video.subCategory,
  });
}

function editableTags(video: Video): string[] {
  const defaults = new Set(defaultTagsOf(video).map(t => t.toLowerCase()));
  const own = displayTags(video).filter(t => !defaults.has(t.toLowerCase()));
  return video.isEvaluation ? withoutCategoryTags(own) : own;
}

/** Every tag the video ends up with, defaults first — for the card. */
function allTags(video: Video): string[] {
  return mergeTags(defaultTagsOf(video), editableTags(video)).split(',').filter(Boolean);
}

// Built-in filter lists, used until dashboard → Upload Categories loads (or if
// it can't). What a video can be moved to is decided per uploader by
// categoryGroupsFor (lib/moderationCategories.ts).
const GENERAL_ONLY_CATEGORIES = ['Learning', 'Parenting', 'Others'];
const BUILT_IN_MAIN_CATEGORIES = [
  'Talent Performance', 'Rhymes', 'Speech & Presentation', ...GENERAL_ONLY_CATEGORIES, SCHOOL_ACTIVITY_LABEL,
];

/** Slot badge from the sub-category: the slot lists (current + built-in spellings). */
function getCategoryLabel(cat: string, opts: { a: string[]; b: string[] }) {
  const has = (list: string[]) => list.some(s => s.toLowerCase() === (cat ?? '').toLowerCase());
  if (has(opts.a) || OLYMPIAD_CAT_A_SUBS.includes(cat)) return { label: OLYMPIAD_CAT_A_LABEL, color: 'bg-violet-50 text-violet-700 border-violet-200' };
  if (has(opts.b) || OLYMPIAD_CAT_B_SUBS.includes(cat)) return { label: OLYMPIAD_CAT_B_LABEL, color: 'bg-teal-50 text-teal-700 border-teal-200' };
  return null;
}

/** The uploader as the category lists see it (lib/uploadCategoryShared → videoAudiences). */
function uploaderOf(video: Pick<Video, 'isEvaluation' | 'uploaderType' | 'appUser' | 'competitionStage'>) {
  const known = video.uploaderType === 'SCHOOL_OWN' && video.appUser?.isOlympiadSchool !== undefined;
  return {
    isEvaluation: video.isEvaluation,
    uploaderType: video.uploaderType,
    // A State Level video only moves within the State Level category.
    competitionStage: video.competitionStage ?? null,
    schoolKind: known ? (video.appUser!.isOlympiadSchool ? 'OLYMPIAD' as const : 'GENERAL' as const) : null,
  };
}

// Videos uploaded under Learning / Parenting are shown on the app's home
// Learning / Parenting rows once approved, so moderators get a distinct badge.
function homeSectionBadge(category: string | null) {
  const c = (category ?? '').trim().toLowerCase();
  if (c === 'learning')  return { label: 'Learning Section',  card: 'text-white bg-blue-600',  modal: 'bg-blue-500 text-white' };
  if (c === 'parenting') return { label: 'Parenting Section', card: 'text-white bg-pink-600',  modal: 'bg-pink-500 text-white' };
  return null;
}

// Seeds the main-category dropdown. Older rows store the raw 'Cat A' / 'Cat B'
// values instead of the display labels, and some have no usable category at all
// — fall back to deriving it from the subcategory so the select is never blank.
function normalizeCat(
  video: Pick<Video, 'isEvaluation' | 'uploaderType' | 'appUser' | 'competitionStage' | 'category' | 'subCategory'>,
  categories?: CategoryDTO[] | null,
): string {
  return currentGroupLabel({ ...uploaderOf(video), category: video.category, subCategory: video.subCategory }, categories);
}

// Must check every role's token key (token / reviewerToken / evaluatorToken /
// moderatorToken), same as the GET requests on this page already do via
// fetcher() — a moderator's token lives under moderatorToken, not token.
function authHeaders(): Record<string, string> {
  const token = getDashboardToken() || '';
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
}

// Same role-detection pattern as dashboard/layout.tsx: whichever token key is
// populated tells us the signed-in role. Permanent delete is SUPERADMIN-only
// (the DELETE endpoint already enforces this — requireRole(['SUPERADMIN']) —
// this just keeps the button from being shown to roles that can't use it).
function isSuperAdmin(): boolean {
  if (typeof window === 'undefined') return false;
  return !!sessionStorage.getItem('token');
}

// Same detection as dashboard/layout.tsx. Moderators can only remove hashtags,
// not add them (the PATCH endpoint enforces this too); admins can do both.
function isModerator(): boolean {
  if (typeof window === 'undefined') return false;
  return !!sessionStorage.getItem('moderatorToken') && !sessionStorage.getItem('token');
}

/** The role in the signed-in token (SUPERADMIN, MASTER_ADMIN, MODERATOR…). */
function myRole(): string | null {
  if (typeof window === 'undefined') return null;
  const token = getDashboardToken();
  if (!token) return null;
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(part))?.role ?? null;
  } catch {
    return null;
  }
}

/** The signed-in staff member's id, read from their token — used to tell
 *  their own review claims apart from other moderators'. */
function myUserId(): string | null {
  if (typeof window === 'undefined') return null;
  const token = getDashboardToken();
  if (!token) return null;
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(part))?.id ?? null;
  } catch {
    return null;
  }
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function VideoModerationPage() {
  // Computed once on mount from sessionStorage — the signed-in role doesn't
  // change during the page's lifetime, so this doesn't need to be reactive.
  const [canDelete] = useState(isSuperAdmin);
  // Approved → Rejected and Approved/Rejected → Pending are SuperAdmin-only
  // overrides (enforced by the API too).
  const [canUnapprove] = useState(isSuperAdmin);
  const [canAddTags] = useState(() => !isModerator());
  // Public/Private override: Super Admin only (the API enforces it too).
  const [canChangeVisibility] = useState(() => myRole() === 'SUPERADMIN');
  const [myId] = useState(myUserId);

  // Options for the category filter and the recategorise dropdowns: the current
  // lists from dashboard → Upload Categories (the built-in ones until they load,
  // or if they can't).
  const [catOptions, setCatOptions] = useState({
    a: OLYMPIAD_CAT_A_OPTIONS, b: OLYMPIAD_CAT_B_OPTIONS, general: GENERAL_ONLY_CATEGORIES,
    main: BUILT_IN_MAIN_CATEGORIES,
  });
  // The full lists, for what each video may be moved to. Null until loaded.
  const [managedCategories, setManagedCategories] = useState<CategoryDTO[] | null>(null);
  useEffect(() => {
    fetch('/api/app/categories')
      .then(r => (r.ok ? r.json() : null))
      .then((d: { categories?: CategoryDTO[] } | null) => {
        if (!Array.isArray(d?.categories)) return;
        const labels = (slot: string) => uniqueNames(
          d.categories!.filter(c => c.slotKind === slot).flatMap(c => c.subs.map(s => s.label)),
        );
        const a = labels('OLY_A');
        const b = labels('OLY_B');
        if (!a.length || !b.length) return;
        const inSlots = new Set([...a, ...b].map(s => s.toLowerCase()));
        const general = uniqueNames(
          d.categories!.filter(c => !isSlot(c)).flatMap(c => c.subs.map(s => s.label)),
        ).filter(s => !inSlots.has(s.toLowerCase()));
        const main = uniqueNames(d.categories!.filter(c => !isSlot(c)).map(c => c.label));
        setCatOptions({ a, b, general, main });
        setManagedCategories(d.categories!);
      })
      .catch(() => {});
  }, []);

  // ── Tab & Filters ─────────────────────────────────────────────────────────
  const [filter,       setFilter]       = useState<StatusFilter>('PENDING');
  const [search,       setSearch]       = useState('');
  const [catFilter,    setCatFilter]    = useState('');
  const [typeFilter,   setTypeFilter]   = useState('');
  const [filterOpen,   setFilterOpen]   = useState(false);
  // Content-type split: MittFest (isMittfest) vs Olympiad/jury (isEvaluation)
  // vs General (neither) — a video can't be both, since jury videos don't set
  // isMittfest. Sent to the server with search, since the list is paged.
  const [contentFilter, setContentFilter] = useState<'ALL' | 'MITTFEST' | 'OLYMPIAD' | 'STATE' | 'GENERAL' | 'INFLUENCER'>('ALL');

  // ── Selection ─────────────────────────────────────────────────────────────
  const [selected,     setSelected]     = useState<Set<string>>(new Set());

  // ── Modals ────────────────────────────────────────────────────────────────
  const [previewVideo, setPreviewVideo] = useState<Video | null>(null);
  // Moderators must watch a video through once (no skipping ahead) before they
  // can approve it. Admins are exempt. Tracked for this page session only.
  const [mustWatch] = useState(isModerator);
  const [watchedIds, setWatchedIds] = useState<Set<string>>(() => new Set());
  const [watchPct, setWatchPct] = useState(0);
  const maxWatchedRef = useRef(0);
  const hasWatched = (id: string) => !mustWatch || watchedIds.has(id);
  const [editedCat,    setEditedCat]    = useState<string>('');
  const [editedSubCat, setEditedSubCat] = useState<string>('');
  // Backfilling quality on approved videos that predate the quality feature
  // (their quality is null since there was nothing to set at approval time).
  const [editedQuality, setEditedQuality] = useState<'HIGH' | 'MEDIUM' | 'LOW' | null>(null);
  // Hashtag chip editor state for the preview modal.
  const [editedTags,   setEditedTags]   = useState<string[]>([]);
  const [tagInput,     setTagInput]     = useState('');
  const [savingTags,   setSavingTags]   = useState(false);
  const [savingMittfest, setSavingMittfest] = useState(false);
  const [savingInfluencer, setSavingInfluencer] = useState(false);
  const [editedCaption, setEditedCaption] = useState('');
  const [savingCaption, setSavingCaption] = useState(false);
  // The preview's "⋯" menu (Make private/public, Delete).
  const [previewMenuOpen, setPreviewMenuOpen] = useState(false);
  const [rejectModal,  setRejectModal]  = useState<{ video: Video | null; bulk: boolean }>({ video: null, bulk: false });
  const [rejectReason, setRejectReason] = useState('');
  // Approval is gated behind picking a quality — see QUALITY_OPTIONS. Always
  // single-video: bulk-approve doesn't exist, since quality is necessarily a
  // per-video judgment call (see the API route, which also rejects a bulk
  // APPROVED call as defense in depth).
  const [approveModal,  setApproveModal]  = useState<{ video: Video; subCategoryOverride?: string; categoryOverride?: string } | null>(null);
  const [approveQuality, setApproveQuality] = useState<'HIGH' | 'MEDIUM' | 'LOW' | null>(null);
  const [deleteModal,  setDeleteModal]  = useState<{ ids: string[] } | null>(null);

  // ── Processing ────────────────────────────────────────────────────────────
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [bulkWorking,  setBulkWorking]  = useState(false);
  const [deleting,     setDeleting]     = useState(false);
  const [copiedId,     setCopiedId]     = useState<string | null>(null);
  const [refreshing,   setRefreshing]   = useState(false);

  const copyVideoId = (id: string) => {
    navigator.clipboard.writeText(id);
    setCopiedId(id);
    setTimeout(() => setCopiedId(cur => (cur === id ? null : cur)), 1500);
  };

  // ── SWR ───────────────────────────────────────────────────────────────────
  // Search is sent to the server (it covers every video, not only the loaded
  // batches), so wait for typing to pause before reloading.
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);

  const params = new URLSearchParams();
  params.set('status', filter);
  if (catFilter) params.set('category', catFilter);
  if (typeFilter) params.set('uploaderType', typeFilter);
  if (contentFilter !== 'ALL') params.set('content', contentFilter);
  if (debouncedSearch) params.set('search', debouncedSearch);
  params.set('limit', String(PAGE_SIZE));
  const baseKey = `/api/dashboard/videos?${params.toString()}`;

  const {
    data: pages, isLoading: loading, isValidating, mutate: mutatePages, size, setSize,
  } = useSWRInfinite<ApiResponse>(
    (index, prev: ApiResponse | null) => {
      if (index === 0) return baseKey;
      if (!prev?.nextCursor) return null;
      return `${baseKey}&cursor=${encodeURIComponent(prev.nextCursor)}`;
    },
    fetcher,
    { revalidateFirstPage: false },
  );

  // Only the tab counts are polled. On the Pending tab, a change in the count
  // (a new upload, or another moderator's decision) reloads the list.
  const { data: liveCounts, mutate: mutateCounts } = useSWR<{ counts: ApiResponse['counts'] }>(
    '/api/dashboard/videos?countsOnly=1', fetcher, { refreshInterval: 20_000 },
  );

  // The list helpers below were written for a single response; apply each
  // update to every loaded batch (they only ever touch `videos`), and refresh
  // the tab counts after any change.
  const mutate = useCallback(
    (update?: (cur: ApiResponse | undefined) => ApiResponse | undefined, opts?: { revalidate?: boolean }) => {
      mutateCounts();
      if (!update) return mutatePages();
      return mutatePages(cur => cur?.map(p => update(p) ?? p), opts);
    },
    [mutatePages, mutateCounts],
  );

  const data = useMemo<ApiResponse | undefined>(() => {
    if (!pages?.length) return undefined;
    const seen = new Set<string>();
    const all: Video[] = [];
    for (const p of pages) for (const v of p?.videos ?? []) {
      if (seen.has(v.id)) continue;
      seen.add(v.id);
      all.push(v);
    }
    return { videos: all, counts: pages[0].counts, nextCursor: pages[pages.length - 1]?.nextCursor ?? null };
  }, [pages]);
  const hasMore = Boolean(data?.nextCursor);
  const loadingMore = isValidating && size > (pages?.length ?? 0);

  const lastPending = useRef<number | null>(null);
  useEffect(() => {
    const n = liveCounts?.counts?.PENDING;
    if (n == null) return;
    if (filter === 'PENDING' && lastPending.current != null && lastPending.current !== n) mutatePages();
    lastPending.current = n;
  }, [liveCounts, filter, mutatePages]);

  // Switching tabs (or filters) shows that list from the cache, which never
  // refetches its pages on its own (revalidateFirstPage is off). Reload it, so
  // a video approved, rejected or moved since it was last opened is in its new
  // tab without refreshing the page. A list opened for the first time is
  // already being fetched, so it is left alone.
  const shownKey = useRef(baseKey);
  useEffect(() => {
    if (shownKey.current === baseKey) return;
    shownKey.current = baseKey;
    if (pages?.length) mutatePages();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseKey]);

  // Load the next batch when the end of the grid scrolls into view.
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || !hasMore) return;
    const io = new IntersectionObserver(entries => {
      if (entries[0]?.isIntersecting && !loadingMore) setSize(s => s + 1);
    }, { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, loadingMore, setSize, loading, data?.videos.length]);

  // Another moderator is reviewing this video right now (live claim).
  const claimedByOther = useCallback(
    (v: Video) => Boolean(v.claimedById && v.claimedById !== myId && claimIsLive(v.claimedAt)),
    [myId],
  );

  const counts = liveCounts?.counts ?? data?.counts ?? { PENDING: 0, APPROVED: 0, REJECTED: 0 };

  // Search and the content-type chips are applied by the server.
  const videos = useMemo(() => {
    const allVideos: Video[] = Array.isArray(data?.videos) ? data!.videos : [];
    // Videos someone else is reviewing go to the end of the pending queue, so
    // each moderator naturally picks up a different one.
    if (filter !== 'PENDING') return allVideos;
    return [...allVideos].sort((a, b) => Number(claimedByOther(a)) - Number(claimedByOther(b)));
  }, [data, filter, claimedByOther]);

  const fetchVideos = async () => {
    setRefreshing(true);
    try { await mutate(); } finally { setRefreshing(false); }
    setSelected(new Set());
  };

  // ── Selection helpers ─────────────────────────────────────────────────────
  const allSelected  = videos.length > 0 && videos.every(v => selected.has(v.id));
  const someSelected = videos.some(v => selected.has(v.id));
  const selectedIds  = [...selected].filter(id => videos.some(v => v.id === id));

  const toggleOne = (id: string) =>
    setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const toggleAll = () =>
    setSelected(allSelected ? new Set() : new Set(videos.filter(v => !claimedByOther(v)).map(v => v.id)));

  // ── Review claims ─────────────────────────────────────────────────────────
  // Opening a pending video (preview, approve or reject) claims it so other
  // moderators skip it; the claim is renewed while it stays open and released
  // when everything is closed. A claim also lapses on its own server-side.
  const heldClaim = useRef<string | null>(null);
  const [heldId, setHeldId] = useState<string | null>(null);

  const releaseHeld = useCallback(() => {
    const id = heldClaim.current;
    if (!id) return;
    heldClaim.current = null;
    setHeldId(null);
    fetch('/api/dashboard/videos/claim', { method: 'DELETE', headers: authHeaders(), body: JSON.stringify({ videoId: id }) })
      .catch(() => {});
  }, []);

  const claimVideo = async (video: Video): Promise<boolean> => {
    if (video.status !== 'PENDING') return true;
    if (heldClaim.current === video.id) return true;
    if (heldClaim.current) releaseHeld();
    const res = await fetch('/api/dashboard/videos/claim', {
      method: 'POST', headers: authHeaders(), body: JSON.stringify({ videoId: video.id }),
    }).catch(() => null);
    if (res?.ok) {
      heldClaim.current = video.id;
      setHeldId(video.id);
      return true;
    }
    const body = res ? await res.json().catch(() => null) : null;
    alert(body?.message || 'Could not open this video for review. Please try again.');
    mutate();
    return false;
  };

  useEffect(() => {
    if (!heldId) return;
    const t = setInterval(() => {
      fetch('/api/dashboard/videos/claim', { method: 'POST', headers: authHeaders(), body: JSON.stringify({ videoId: heldId }) })
        .catch(() => {});
    }, CLAIM_RENEW_MS);
    return () => clearInterval(t);
  }, [heldId]);

  useEffect(() => () => releaseHeld(), [releaseHeld]);

  const openPreview = async (video: Video) => {
    if (!(await claimVideo(video))) return;
    maxWatchedRef.current = 0;
    setWatchPct(0);
    setPreviewVideo(video);
    setEditedSubCat(video.subCategory || '');
    setEditedCat(normalizeCat(video, managedCategories));
    setEditedQuality(video.quality as 'HIGH' | 'MEDIUM' | 'LOW' | null);
    setEditedTags(editableTags(video));
    setEditedCaption(video.caption || '');
    setTagInput('');
    setPreviewMenuOpen(false);
  };

  // A 409 means someone else decided or is reviewing the video: say who, drop
  // whatever was open for it, and reload the list.
  const handleConflict = async (res: Response, video: Video, fallback: string) => {
    const body = await res.json().catch(() => null);
    alert(body?.message || fallback);
    // The student already has an Olympiad video in the category picked: nothing
    // was saved and nobody else touched the video, so keep it open for the
    // moderator to choose another category (or reject it).
    if (body?.code === 'OLYMPIAD_SLOT_TAKEN') return;
    if (res.status === 409) {
      if (previewVideo?.id === video.id) setPreviewVideo(null);
      mutate();
    }
  };

  const approve = async (
    video: Video, quality: 'HIGH' | 'MEDIUM' | 'LOW', subCategoryOverride?: string, categoryOverride?: string,
  ) => {
    setProcessingId(video.id);
    try {
      const res = await fetch('/api/dashboard/videos', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          videoId: video.id,
          status: 'APPROVED',
          quality,
          expectedStatus: video.status,
          ...(subCategoryOverride && subCategoryOverride !== video.subCategory ? { subCategory: subCategoryOverride } : {}),
          // Without this the server checks the new option against the video's
          // old main category (e.g. a Rhymes option under "Others") and refuses.
          ...(categoryOverride ? { category: categoryOverride } : {}),
        }),
      });
      if (res.ok) {
        mutate(cur => cur ? { ...cur, videos: cur.videos.filter(v => v.id !== video.id) } : cur, { revalidate: false });
        setSelected(prev => { const n = new Set(prev); n.delete(video.id); return n; });
        if (previewVideo?.id === video.id) setPreviewVideo(null);
      } else {
        await handleConflict(res, video, 'Failed to approve');
      }
    } finally { setProcessingId(null); }
  };

  // Re-saves an already-approved video's category and/or quality without
  // touching its status. Reuses the approve endpoint (it always requires
  // status + quality), but — unlike a fresh approve — the video must stay in
  // the Approved list, updated in place, rather than being removed from it.
  // qualityOverride backfills quality on videos approved before that field
  // existed (their quality is null, and the endpoint requires a value).
  const saveRecategorization = async (
    video: Video,
    subCategoryOverride: string,
    categoryOverride: string,
    qualityOverride: 'HIGH' | 'MEDIUM' | 'LOW' | null,
  ) => {
    setProcessingId(video.id);
    try {
      const res = await fetch('/api/dashboard/videos', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          videoId: video.id,
          status: 'APPROVED',
          quality: qualityOverride ?? video.quality,
          expectedStatus: video.status,
          ...(subCategoryOverride !== video.subCategory ? { subCategory: subCategoryOverride } : {}),
          ...(categoryOverride !== video.category ? { category: categoryOverride } : {}),
        }),
      });
      if (res.ok) {
        // The new category swaps the video's category tag on the server.
        const body = await res.json().catch(() => null);
        mutate(cur => cur ? {
          ...cur,
          videos: cur.videos.map(v => v.id === video.id ? {
            ...v, category: categoryOverride, subCategory: subCategoryOverride, quality: qualityOverride ?? v.quality,
            tags: body?.video?.tags ?? v.tags,
          } : v),
        } : cur, { revalidate: false });
        setPreviewVideo(null);
      } else {
        await handleConflict(res, video, 'Failed to update category');
      }
    } finally { setProcessingId(null); }
  };

  // SuperAdmin override: send an approved/rejected video back to the Pending
  // queue so it can be decided again. The API clears quality and reason.
  const moveToPending = async (video: Video) => {
    const from = video.status === 'APPROVED' ? 'approved' : 'rejected';
    if (!confirm(`Move this ${from} video back to Pending? Its ${video.status === 'APPROVED' ? 'approval and quality' : 'rejection reason'} will be cleared and it will need to be reviewed again.`)) return;
    setProcessingId(video.id);
    try {
      const res = await fetch('/api/dashboard/videos', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ videoId: video.id, status: 'PENDING', expectedStatus: video.status }),
      });
      if (res.ok) {
        mutate(cur => cur ? { ...cur, videos: cur.videos.filter(v => v.id !== video.id) } : cur, { revalidate: false });
        setSelected(prev => { const n = new Set(prev); n.delete(video.id); return n; });
        if (previewVideo?.id === video.id) setPreviewVideo(null);
        mutate();
      } else {
        await handleConflict(res, video, 'Failed to move video to Pending');
      }
    } finally { setProcessingId(null); }
  };

  // Super Admin: flip a video between public and private, whatever its status.
  const changeVisibility = async (video: Video) => {
    const isPublicNow = video.isEvaluation ? video.olympiadVisibility === 'public' : video.isPublic;
    const next = isPublicNow ? 'private' : 'public';
    if (!confirm(next === 'private'
      ? 'Make this video Private? It will disappear from feeds, search and profiles for everyone except its owner.'
      : 'Make this video Public? It will show in feeds, search and profiles again (subject to the owner\'s account privacy).')) return;
    setProcessingId(video.id);
    try {
      const res = await fetch('/api/dashboard/videos', {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({ videoId: video.id, visibility: next }),
      });
      const body = await res.json().catch(() => null);
      if (res.ok && body?.video) {
        const patch = { isPublic: body.video.isPublic, olympiadVisibility: body.video.olympiadVisibility };
        mutate(cur => cur ? { ...cur, videos: cur.videos.map(v => v.id === video.id ? { ...v, ...patch } : v) } : cur, { revalidate: false });
        setPreviewVideo(cur => cur && cur.id === video.id ? { ...cur, ...patch } : cur);
      } else {
        alert(body?.message || 'Failed to change visibility');
      }
    } finally { setProcessingId(null); }
  };

  // Tags-only save — works regardless of status (Pending/Approved/Rejected),
  // via the dedicated PATCH endpoint so it never touches moderation status.
  const saveTags = async (video: Video, tags: string[]) => {
    setSavingTags(true);
    try {
      const res = await fetch('/api/dashboard/videos', {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({ videoId: video.id, tags: tags.join(',') }),
      });
      if (res.ok) {
        const body = await res.json();
        const newTags: string = body.video?.tags || '';
        mutate(cur => cur ? {
          ...cur,
          videos: cur.videos.map(v => v.id === video.id ? { ...v, tags: newTags, isMittfest: body.video?.isMittfest ?? v.isMittfest } : v),
        } : cur, { revalidate: false });
        setPreviewVideo(cur => cur && cur.id === video.id ? { ...cur, tags: newTags, isMittfest: body.video?.isMittfest ?? cur.isMittfest } : cur);
        setEditedTags(editableTags({ ...video, tags: newTags, isMittfest: body.video?.isMittfest ?? video.isMittfest }));
      } else {
        const body = await res.json().catch(() => null);
        alert(body?.message || 'Failed to update tags');
      }
    } finally { setSavingTags(false); }
  };

  // Add to / remove from MittFest — open to moderators and admins, and
  // independent of moderation status like the tag and caption edits.
  const setMittfest = async (video: Video, mittfest: boolean) => {
    setSavingMittfest(true);
    try {
      const res = await fetch('/api/dashboard/videos', {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({ videoId: video.id, mittfest }),
      });
      const body = await res.json().catch(() => null);
      if (res.ok) {
        const newTags: string = body?.video?.tags || '';
        const isMittfest: boolean = !!body?.video?.isMittfest;
        mutate(cur => cur ? {
          ...cur,
          videos: cur.videos.map(v => v.id === video.id ? { ...v, tags: newTags, isMittfest } : v),
        } : cur, { revalidate: false });
        setPreviewVideo(cur => cur && cur.id === video.id ? { ...cur, tags: newTags, isMittfest } : cur);
        setEditedTags(editableTags({ ...video, tags: newTags, isMittfest }));
      } else {
        alert(body?.message || 'Failed to update MittFest');
      }
    } finally { setSavingMittfest(false); }
  };

  // Mark / unmark as an influencer video — open to moderators and admins. The
  // app home puts influencer videos first in their category's row.
  const setInfluencer = async (video: Video, influencer: boolean) => {
    setSavingInfluencer(true);
    try {
      const res = await fetch('/api/dashboard/videos', {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({ videoId: video.id, influencer }),
      });
      const body = await res.json().catch(() => null);
      if (res.ok) {
        const isInfluencer: boolean = !!body?.video?.isInfluencer;
        mutate(cur => cur ? {
          ...cur,
          videos: cur.videos.map(v => v.id === video.id ? { ...v, isInfluencer } : v),
        } : cur, { revalidate: false });
        setPreviewVideo(cur => cur && cur.id === video.id ? { ...cur, isInfluencer } : cur);
      } else {
        alert(body?.message || 'Failed to update influencer');
      }
    } finally { setSavingInfluencer(false); }
  };

  // Caption save — same status-independent PATCH endpoint as tags.
  const saveCaption = async (video: Video) => {
    setSavingCaption(true);
    try {
      const res = await fetch('/api/dashboard/videos', {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({ videoId: video.id, caption: editedCaption }),
      });
      if (res.ok) {
        const body = await res.json();
        const newCaption: string = body.video?.caption || '';
        mutate(cur => cur ? {
          ...cur,
          videos: cur.videos.map(v => v.id === video.id ? { ...v, caption: newCaption } : v),
        } : cur, { revalidate: false });
        setPreviewVideo(cur => cur && cur.id === video.id ? { ...cur, caption: newCaption } : cur);
        setEditedCaption(newCaption);
      } else {
        const body = await res.json().catch(() => null);
        alert(body?.message || 'Failed to update caption');
      }
    } finally { setSavingCaption(false); }
  };

  // Same cleaning and 30-tag limit as the app's hashtag box.
  const addTagFromInput = () => {
    const cleaned = cleanHashtag(tagInput);
    if (!cleaned) return;
    if (editedTags.length >= MAX_CUSTOM_TAGS && !editedTags.some(t => t.toLowerCase() === cleaned.toLowerCase())) {
      alert(`Max ${MAX_CUSTOM_TAGS} hashtags.`);
      return;
    }
    setEditedTags(prev => prev.some(t => t.toLowerCase() === cleaned.toLowerCase()) ? prev : [...prev, cleaned]);
    setTagInput('');
  };

  const removeTag = (tag: string) => setEditedTags(prev => prev.filter(t => t !== tag));

  const openRejectModal = async (video: Video) => {
    if (!(await claimVideo(video))) return;
    setRejectReason('');
    setRejectModal({ video, bulk: false });
  };

  const openBulkRejectModal = () => {
    setRejectReason('');
    setRejectModal({ video: null, bulk: true });
  };

  const openApproveModal = async (video: Video, subCategoryOverride?: string, categoryOverride?: string) => {
    // Not watched yet: open the player instead, so the moderator watches it first.
    if (!hasWatched(video.id)) {
      if (previewVideo?.id !== video.id) await openPreview(video);
      return;
    }
    if (!(await claimVideo(video))) return;
    setApproveQuality(null);
    setApproveModal({ video, subCategoryOverride, categoryOverride });
  };

  const confirmApprove = async () => {
    if (!approveModal || !approveQuality || !hasWatched(approveModal.video.id)) return;
    await approve(approveModal.video, approveQuality, approveModal.subCategoryOverride, approveModal.categoryOverride);
    setApproveModal(null);
    setApproveQuality(null);
  };

  const confirmReject = async () => {
    if (!rejectReason.trim()) { alert('Please enter a rejection reason.'); return; }

    if (rejectModal.bulk) {
      // Bulk reject
      setRejectModal({ video: null, bulk: false });
      setBulkWorking(true);
      try {
        const res = await fetch('/api/dashboard/videos', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({ videoIds: selectedIds, status: 'REJECTED', rejectionReason: rejectReason.trim(), expectedStatus: filter }),
        });
        if (res.ok) {
          const body = await res.json().catch(() => null);
          const done = new Set<string>(Array.isArray(body?.updated) ? body.updated : selectedIds);
          mutate(cur => cur ? { ...cur, videos: cur.videos.filter(v => !done.has(v.id)) } : cur, { revalidate: false });
          setSelected(new Set());
          if (body?.skipped) { alert(body.message); mutate(); }
        } else alert('Failed to bulk reject');
      } finally { setBulkWorking(false); }
    } else {
      // Single reject
      const video = rejectModal.video!;
      setRejectModal({ video: null, bulk: false });
      setProcessingId(video.id);
      try {
        const res = await fetch('/api/dashboard/videos', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({ videoId: video.id, status: 'REJECTED', rejectionReason: rejectReason.trim(), expectedStatus: video.status }),
        });
        if (res.ok) {
          mutate(cur => cur ? { ...cur, videos: cur.videos.filter(v => v.id !== video.id) } : cur, { revalidate: false });
          setSelected(prev => { const n = new Set(prev); n.delete(video.id); return n; });
          if (previewVideo?.id === video.id) setPreviewVideo(null);
        } else await handleConflict(res, video, 'Failed to reject');
      } finally { setProcessingId(null); }
    }
  };

  // ── Bulk approve ──────────────────────────────────────────────────────────
  const bulkApprove = async () => {
    if (!selectedIds.length) return;
    setBulkWorking(true);
    try {
      const res = await fetch('/api/dashboard/videos', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ videoIds: selectedIds, status: 'APPROVED' }),
      });
      if (res.ok) {
        const approved = new Set(selectedIds);
        mutate(cur => cur ? { ...cur, videos: cur.videos.filter(v => !approved.has(v.id)) } : cur, { revalidate: false });
        setSelected(new Set());
      } else alert('Failed to bulk approve');
    } finally { setBulkWorking(false); }
  };

  // ── Delete ────────────────────────────────────────────────────────────────
  const openDeleteModal = (ids: string[]) => setDeleteModal({ ids });

  const confirmDelete = async () => {
    if (!deleteModal) return;
    setDeleting(true);
    try {
      const res = await fetch('/api/dashboard/videos', {
        method: 'DELETE',
        headers: authHeaders(),
        body: JSON.stringify({ videoIds: deleteModal.ids }),
      });
      if (res.ok) {
        const deleted = new Set(deleteModal.ids);
        mutate(cur => cur ? { ...cur, videos: cur.videos.filter(v => !deleted.has(v.id)) } : cur, { revalidate: false });
        setSelected(prev => { const n = new Set(prev); deleted.forEach(id => n.delete(id)); return n; });
        if (previewVideo && deleted.has(previewVideo.id)) setPreviewVideo(null);
      } else alert('Failed to delete video(s).');
    } finally { setDeleting(false); setDeleteModal(null); }
  };

  useEffect(() => {
    if (!previewVideo && !approveModal && !rejectModal.video) releaseHeld();
  }, [previewVideo, approveModal, rejectModal.video, releaseHeld]);

  const activeFilters = [catFilter, typeFilter].filter(Boolean).length;

  // Category is editable on pending videos (bundled into the approve action)
  // and, separately, on already-approved videos (saved on its own via
  // saveRecategorization) — but not on rejected ones, where the category no
  // longer matters, and not on soft-deleted ones. Jury (isEvaluation) videos
  // additionally get a slot-conflict check server-side; non-evaluation videos
  // don't occupy an A/B slot so there's nothing to conflict with.
  const canEditCategory = !!previewVideo && !previewVideo.deletedAt &&
    (filter === 'PENDING' || filter === 'APPROVED');
  // The groups this uploader gets in the app (see lib/moderationCategories.ts).
  // Plus the video's own category when it is no longer offered (closed, or an
  // older name), so the select shows what is saved.
  const categoryGroups = (() => {
    if (!previewVideo) return [];
    const groups = categoryGroupsFor(uploaderOf(previewVideo), managedCategories);
    const own = normalizeCat(previewVideo, managedCategories);
    return own && !groups.some(g => g.label === own)
      ? [...groups, { label: own, subs: previewVideo.subCategory ? [previewVideo.subCategory] : [] }]
      : groups;
  })();
  const subsOf = (label: string) => categoryGroups.find(g => g.label === label)?.subs ?? [];

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-4">

      {/* ── Header ──────────────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-medium text-[#004f9f]">Video Moderation</h1>
        </div>
        <button
          onClick={fetchVideos}
          disabled={refreshing}
          className="flex items-center gap-2 px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs font-bold text-gray-500 hover:bg-gray-50 active:scale-95 active:bg-gray-100 transition-all duration-150 shadow-sm disabled:cursor-not-allowed"
        >
          <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} /> Refresh
        </button>
      </div>

      {/* ── Stats bar ───────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-3 gap-3">
        {(Object.keys(TAB_CFG) as StatusFilter[]).map(s => (
          <button
            key={s}
            onClick={() => { setFilter(s); setSelected(new Set()); }}
            className={`flex items-center justify-between p-3 rounded-2xl border transition-all ${
              filter === s
                ? s === 'PENDING'  ? 'border-amber-300 bg-amber-50'
                : s === 'APPROVED' ? 'border-green-300 bg-green-50'
                                   : 'border-red-300 bg-red-50'
                : 'border-gray-100 bg-white hover:border-gray-200'
            }`}
          >
            <div className="text-left">
              <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">{TAB_CFG[s].label}</p>
              <p className={`text-2xl font-black mt-0.5 ${
                s === 'PENDING'  ? 'text-amber-600'
                : s === 'APPROVED' ? 'text-green-700'
                                   : 'text-red-600'
              }`}>{counts[s]}</p>
            </div>
            <div className={`w-10 h-10 rounded-full flex items-center justify-center ${
              s === 'PENDING'  ? 'bg-amber-100'
              : s === 'APPROVED' ? 'bg-green-100'
                                 : 'bg-red-100'
            }`}>
              {s === 'PENDING'  && <Clock       size={18} className="text-amber-500" />}
              {s === 'APPROVED' && <CheckCircle size={18} className="text-green-600" />}
              {s === 'REJECTED' && <XCircle     size={18} className="text-red-500"   />}
            </div>
          </button>
        ))}
      </div>

      {/* ── Content-type filter ─────────────────────────────────────────────── */}
      <div className="flex items-center gap-2">
        <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Show</span>
        {([
          { value: 'ALL',      label: 'All' },
          { value: 'MITTFEST', label: 'MittFest' },
          { value: 'OLYMPIAD', label: 'Olympiad' },
          { value: 'STATE',    label: 'State Level' },
          { value: 'GENERAL',  label: 'General' },
          { value: 'INFLUENCER', label: 'Influencer' },
        ] as const).map(opt => (
          <button
            key={opt.value}
            onClick={() => setContentFilter(opt.value)}
            className={`px-3 py-1.5 rounded-full text-[11px] font-bold border transition-colors ${
              contentFilter === opt.value
                ? 'bg-[#014584] text-white border-[#014584]'
                : 'border-gray-200 text-gray-500 bg-white hover:bg-gray-50'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {/* ── Search + Filter bar ─────────────────────────────────────────────── */}
      <div className="flex gap-2">
        {/* Search */}
        <div className="flex-1 relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-300" />
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search by name, school, olympiad code, caption, tags…"
            className="w-full pl-9 pr-4 h-9 border border-gray-200 rounded-xl text-xs text-gray-700 placeholder:text-gray-300 focus:outline-none focus:ring-2 focus:ring-[#014584]/20 focus:border-[#014584]/40 bg-white"
          />
          {search && (
            <button onClick={() => setSearch('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-300 hover:text-gray-500">
              <X size={13} />
            </button>
          )}
        </div>

        {/* Filter button */}
        <div className="relative">
          <button
            onClick={() => setFilterOpen(o => !o)}
            className={`flex items-center gap-2 h-9 px-3.5 rounded-xl border text-xs font-bold transition-colors ${
              activeFilters ? 'border-[#014584] bg-[#014584]/5 text-[#014584]' : 'border-gray-200 bg-white text-gray-500 hover:bg-gray-50'
            }`}
          >
            <Filter size={13} />
            Filters
            {activeFilters > 0 && (
              <span className="w-4 h-4 rounded-full bg-[#014584] text-white text-[10px] font-black flex items-center justify-center">
                {activeFilters}
              </span>
            )}
            <ChevronDown size={12} className={`transition-transform ${filterOpen ? 'rotate-180' : ''}`} />
          </button>

          {filterOpen && (
            <div className="absolute right-0 top-11 z-20 bg-white border border-gray-200 rounded-2xl shadow-lg p-4 w-64 space-y-3">
              <div>
                <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">Category</p>
                <select
                  value={catFilter}
                  onChange={e => { setCatFilter(e.target.value); setFilterOpen(false); }}
                  className="w-full h-8 border border-gray-200 rounded-lg px-2 text-xs text-gray-700 focus:outline-none focus:ring-1 focus:ring-[#014584]/30"
                >
                  <option value="">All categories</option>
                  <optgroup label={OLYMPIAD_CAT_A_LABEL}>
                    {catOptions.a.map(s => <option key={s} value={s}>{s}</option>)}
                  </optgroup>
                  <optgroup label={OLYMPIAD_CAT_B_LABEL}>
                    {catOptions.b.map(s => <option key={s} value={s}>{s}</option>)}
                  </optgroup>
                  {/* "cat:<name>": every video saved under that main category. */}
                  <optgroup label="Main categories">
                    {catOptions.main.map(c => <option key={c} value={`cat:${c}`}>{c} (all)</option>)}
                  </optgroup>
                  <optgroup label="Other options">
                    {catOptions.general.map(s => <option key={s} value={s}>{s}</option>)}
                  </optgroup>
                </select>
              </div>
              <div>
                <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">Uploader Type</p>
                <div className="flex gap-2">
                  {['', 'STUDENT', 'VIEWER'].map(t => (
                    <button
                      key={t}
                      onClick={() => { setTypeFilter(t); setFilterOpen(false); }}
                      className={`flex-1 h-7 rounded-lg text-[11px] font-bold border transition-colors ${
                        typeFilter === t ? 'bg-[#014584] text-white border-[#014584]' : 'border-gray-200 text-gray-500 hover:bg-gray-50'
                      }`}
                    >
                      {t || 'All'}
                    </button>
                  ))}
                </div>
              </div>
              {activeFilters > 0 && (
                <button
                  onClick={() => { setCatFilter(''); setTypeFilter(''); setFilterOpen(false); }}
                  className="w-full h-7 text-[11px] font-bold text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                >
                  Clear all filters
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── Bulk action bar ─────────────────────────────────────────────────── */}
      {someSelected && (
        <div className="flex items-center justify-between bg-[#014584]/5 border border-[#014584]/20 rounded-2xl px-4 py-2.5">
          <span className="text-xs font-black text-[#014584]">
            {selectedIds.length} video{selectedIds.length !== 1 ? 's' : ''} selected
          </span>
          <div className="flex gap-2 items-center">
            <button
              onClick={() => setSelected(new Set())}
              className="px-3 py-1.5 text-[11px] font-bold text-gray-500 border border-gray-200 bg-white rounded-xl hover:bg-gray-50 transition-colors"
            >
              Deselect
            </button>
            {/* Bulk approve is intentionally not offered — quality is a
                per-video judgment call (see openApproveModal/approve), so
                every approval goes through the single-video modal below,
                even one reached by selecting just one video in the grid. */}
            {filter === 'PENDING' && (
              <button
                onClick={openBulkRejectModal}
                disabled={bulkWorking}
                className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-black text-white bg-red-500 hover:bg-red-600 rounded-xl transition-colors disabled:opacity-50"
              >
                <XCircle size={11} /> Reject {selectedIds.length}
              </button>
            )}
            {canDelete && (
              <button
                onClick={() => openDeleteModal(selectedIds)}
                disabled={bulkWorking}
                className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-black text-white bg-red-700 hover:bg-red-800 rounded-xl transition-colors disabled:opacity-50"
              >
                <Trash2 size={11} /> Delete {selectedIds.length}
              </button>
            )}
          </div>
        </div>
      )}

      {/* ── Content ─────────────────────────────────────────────────────────── */}
      {loading ? (
        <div className="flex items-center justify-center py-24 gap-3">
          <Clock size={26} className="animate-spin text-gray-300" />
          <span className="text-gray-400 text-sm font-bold">Loading…</span>
        </div>
      ) : videos.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-24 bg-white border border-dashed border-gray-200 rounded-2xl">
          <Play size={40} className="text-gray-200 mb-3" />
          <p className="text-gray-400 font-bold text-sm">No {filter.toLowerCase()} videos found</p>
          {(search || activeFilters > 0 || contentFilter !== 'ALL') && (
            <button
              onClick={() => { setSearch(''); setCatFilter(''); setTypeFilter(''); setContentFilter('ALL'); }}
              className="mt-2 text-xs text-[#014584] underline"
            >
              Clear search & filters
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Select-all bar */}
          <div className="flex items-center gap-2 px-1">
            <input type="checkbox" checked={allSelected} onChange={toggleAll}
              className="w-3.5 h-3.5 rounded accent-[#014584] cursor-pointer" />
            <span className="text-[11px] text-gray-400 font-semibold">
              {allSelected ? 'Deselect all' : `Select all ${videos.length}`}
            </span>
            <span className="text-[11px] text-gray-300 ml-1">
              {hasMore ? `${videos.length} loaded, scroll for more` : `${videos.length} video${videos.length !== 1 ? 's' : ''}`}
            </span>
          </div>

          {/* Card grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {videos.map((video) => {
              const school    = video.student?.allocation?.school;
              const busy      = processingId === video.id;
              const tagList   = allTags(video);
              const isChecked = selected.has(video.id);
              const catBadge  = getCategoryLabel(video.subCategory, catOptions);
              const isStudent = isStudentVideo(video);
              const lockedBy  = claimedByOther(video) ? (video.claimedByName || 'Another moderator') : null;

              return (
                <div
                  key={video.id}
                  className={`group relative bg-[#F0F4FF] rounded-2xl border overflow-hidden shadow-sm transition-all duration-200 hover:shadow-md hover:-translate-y-0.5 ${
                    isChecked ? 'border-[#014584] ring-2 ring-[#014584]/20' : 'border-[#C7D8FF]'
                  } ${lockedBy ? 'opacity-70' : ''}`}
                >
                  {/* Thumbnail */}
                  <div
                    className="relative w-full aspect-video bg-black cursor-pointer overflow-hidden"
                    onClick={() => openPreview(video)}
                  >
                    {video.thumbnailUrl ? (
                      <img src={video.thumbnailUrl} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />
                    ) : (
                      <video src={video.videoUrl} className="w-full h-full object-cover" preload="none" muted />
                    )}
                    {/* Dark overlay on hover */}
                    <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                      <div className="w-10 h-10 rounded-full bg-white/20 backdrop-blur-sm flex items-center justify-center">
                        <Play size={18} className="text-white fill-current ml-0.5" />
                      </div>
                    </div>

                    {/* Top-left: checkbox */}
                    <div className="absolute top-2 left-2" onClick={e => e.stopPropagation()}>
                      <input type="checkbox" checked={isChecked} onChange={() => toggleOne(video.id)} disabled={!!lockedBy}
                        className="w-4 h-4 rounded accent-[#014584] cursor-pointer shadow disabled:cursor-not-allowed" />
                    </div>

                    {/* Someone else is reviewing this one right now */}
                    {lockedBy && (
                      <div className="absolute inset-x-2 bottom-2 flex items-center gap-1.5 rounded-lg bg-black/70 px-2 py-1 text-[10.5px] font-semibold text-white backdrop-blur-sm">
                        <Lock size={10} className="flex-shrink-0" />
                        <span className="truncate">Reviewing: {lockedBy}</span>
                      </div>
                    )}

                    {/* Top-right: jury / deleted badges */}
                    <div className="absolute top-2 right-2 flex flex-col items-end gap-1">
                      {video.deletedAt && (
                        <span className="flex items-center gap-0.5 text-[10px] font-black text-white bg-red-600 px-2 py-0.5 rounded-full shadow">
                          <Trash2 size={9} /> Deleted
                        </span>
                      )}
                      {video.isEvaluation && (
                        <span className="flex items-center gap-0.5 text-[10px] font-black text-amber-700 bg-amber-400 px-2 py-0.5 rounded-full shadow">
                          <Award size={9} /> Olympiad
                        </span>
                      )}
                      {video.competitionStage === 'STATE' && (
                        <span className="flex items-center gap-0.5 text-[10px] font-black text-white bg-[#B8860B] px-2 py-0.5 rounded-full shadow">
                          <Award size={9} /> State Level
                        </span>
                      )}
                      {(() => { const hb = homeSectionBadge(video.category); return hb ? (
                        <span className={`text-[10px] font-black px-2 py-0.5 rounded-full shadow ${hb.card}`}>{hb.label}</span>
                      ) : null; })()}
                    </div>

                    {/* Bottom gradient + date */}
                    <div className="absolute bottom-0 left-0 right-0 h-10 bg-gradient-to-t from-black/60 to-transparent flex items-end px-2.5 pb-1.5">
                      <span className="text-[10px] text-white/70 font-medium">{formatDate(video.createdAt)}</span>
                    </div>
                  </div>

                  {/* Card body */}
                  <div className="p-3 space-y-2 bg-[#F0F4FF]">

                    {/* Badges row */}
                    <div className="flex items-center gap-1 flex-wrap">
                      <span className="text-[10px] font-black text-[#014584] bg-blue-50 border border-blue-100 px-2 py-0.5 rounded-full truncate max-w-[120px]">
                        {video.subCategory || video.category}
                      </span>
                      {catBadge && (
                        <span className={`text-[9px] font-black px-1.5 py-0.5 rounded-full border ${catBadge.color}`}>
                          {catBadge.label}
                        </span>
                      )}
                      {video.isInfluencer && (
                        <span title="Influencer — shown first in its category on the app home"
                          className="flex items-center gap-0.5 text-[9px] font-black px-1.5 py-0.5 rounded-full border text-amber-700 bg-amber-50 border-amber-200">
                          <Star size={8} className="fill-amber-500 text-amber-500" /> Influencer
                        </span>
                      )}
                      {(() => {
                        // Olympiad (jury) videos carry their own public/private flag,
                        // independent of the general isPublic feed-visibility field.
                        const isVisPublic = video.isEvaluation ? video.olympiadVisibility !== 'private' : video.isPublic;
                        const badgeClass = `flex items-center gap-0.5 text-[9px] font-black px-1.5 py-0.5 rounded-full border ml-auto ${isVisPublic ? 'text-emerald-600 bg-emerald-50 border-emerald-100' : 'text-purple-600 bg-purple-50 border-purple-100'}`;
                        const label = <>{isVisPublic ? <Globe size={8} /> : <Lock size={8} />}{isVisPublic ? 'Public' : 'Private'}</>;
                        return canChangeVisibility && !video.deletedAt ? (
                          <button
                            type="button"
                            onClick={() => changeVisibility(video)}
                            disabled={processingId === video.id}
                            title={isVisPublic ? 'Super Admin: click to make Private' : 'Super Admin: click to make Public'}
                            className={`${badgeClass} cursor-pointer hover:brightness-95 disabled:opacity-50`}
                          >
                            {label} <RotateCcw size={8} className="opacity-60" />
                          </button>
                        ) : (
                          <span className={badgeClass}>{label}</span>
                        );
                      })()}
                    </div>

                    {/* Caption + Tags row */}
                    <div className="flex items-start gap-2 min-w-0">
                      {video.caption && (
                        <span className="flex-1 min-w-0 text-[11px] font-semibold text-gray-700 bg-gray-100 rounded-lg px-2 py-1 truncate">
                          {video.caption}
                        </span>
                      )}
                      {tagList.length > 0 && (
                        <span className="shrink-0 text-[10px] text-indigo-400 bg-indigo-50 border border-indigo-100 px-1.5 py-1 rounded-lg font-semibold">
                          #{tagList[0]}{tagList.length > 1 ? ` +${tagList.length - 1}` : ''}
                        </span>
                      )}
                    </div>

                    {/* Rejection reason */}
                    {video.status === 'REJECTED' && video.rejectionReason && (
                      <p className="text-[10px] text-red-400 bg-red-50 rounded-lg px-2 py-1 truncate">
                        • {video.rejectionReason}
                      </p>
                    )}

                    {/* Quality — set by the moderator at approval time */}
                    {video.status === 'APPROVED' && (video.quality ? (
                      <span className={`inline-block w-fit text-[10px] font-black rounded-lg px-2 py-1 ${
                        video.quality === 'HIGH'   ? 'text-green-600 bg-green-50' :
                        video.quality === 'MEDIUM' ? 'text-amber-600 bg-amber-50' :
                                                      'text-red-500 bg-red-50'
                      }`}>
                        {video.quality === 'HIGH' ? 'High' : video.quality === 'MEDIUM' ? 'Medium' : 'Low'} quality
                      </span>
                    ) : (
                      <span className="inline-block w-fit text-[10px] font-black rounded-lg px-2 py-1 text-orange-600 bg-orange-50">
                        Quality not set
                      </span>
                    ))}

                    {/* Deleted-by-user notice */}
                    {video.deletedAt && (
                      <p className="text-[10px] text-red-500 bg-red-50 border border-red-100 rounded-lg px-2 py-1">
                        Deleted by user on {formatDate(video.deletedAt)} — record retained for admin review
                      </p>
                    )}

                    {/* Divider */}
                    <div className="border-t border-gray-100 pt-2">
                      {/* Student / viewer info */}
                      <div className="flex items-center gap-2">
                        <div className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-black shrink-0 ${
                          isStudent ? 'bg-amber-100 text-amber-700' : 'bg-blue-100 text-blue-600'
                        }`}>
                          {(uploaderName(video) || '?')[0]?.toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-[11px] font-black text-[#004f9f] truncate">
                            {uploaderName(video) ?? 'Unknown'}
                          </p>
                          <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                            {video.appUser?.userId && (
                              <span className="text-[9px] font-bold text-gray-500 bg-gray-100 border border-gray-200 rounded-full px-1.5 py-0.5 truncate max-w-[110px]">
                                @{video.appUser.userId}
                              </span>
                            )}
                            {video.appUser?.schoolAccount && (
                              <span className={`text-[9px] font-bold rounded-full px-1.5 py-0.5 border ${
                                video.appUser.schoolAccount.kind === 'GENERAL'
                                  ? 'text-teal-700 bg-teal-50 border-teal-200'
                                  : 'text-indigo-700 bg-indigo-50 border-indigo-200'
                              }`}>
                                {video.appUser.schoolAccount.kind === 'GENERAL' ? 'General School' : 'Olympiad School'}
                              </span>
                            )}
                            {video.student?.olympiadCode && (
                              <span className="text-[10px] text-gray-400 font-mono truncate">{video.student.olympiadCode}</span>
                            )}
                          </div>
                        </div>
                        <span className={`text-[9px] font-black px-1.5 py-0.5 rounded-full shrink-0 ${
                          isStudent ? 'bg-amber-50 text-amber-700 border border-amber-200' : 'bg-blue-50 text-blue-600 border border-blue-200'
                        }`}>
                          {isStudent ? '🎓' : '📱'}
                        </span>
                      </div>

                      {/* School */}
                      {school && (
                        <div className="flex items-center gap-1 mt-1.5">
                          <School size={9} className="text-gray-300 shrink-0" />
                          <p className="text-[10px] text-gray-400 truncate">{school.name}</p>
                          {(school.district || school.state) && (
                            <span className="text-[9px] text-gray-300 shrink-0">· {school.district || school.state}</span>
                          )}
                        </div>
                      )}

                      {/* Video ID + copy (for looking it up in the Activity Log) */}
                      <button
                        onClick={() => copyVideoId(video.id)}
                        title="Copy video ID"
                        className="w-full flex items-center gap-1 mt-1.5 text-left group/copy"
                      >
                        {copiedId === video.id ? (
                          <Check size={9} className="text-green-500 shrink-0" />
                        ) : (
                          <Copy size={9} className="text-gray-300 shrink-0 group-hover/copy:text-gray-500" />
                        )}
                        <span className={`text-[9px] font-mono truncate ${copiedId === video.id ? 'text-green-600' : 'text-gray-300 group-hover/copy:text-gray-500'}`}>
                          {copiedId === video.id ? 'Copied!' : video.id}
                        </span>
                      </button>
                    </div>

                    {/* Action buttons */}
                    <div className={`flex gap-1.5 pt-1 ${filter === 'PENDING' ? '' : 'justify-between'}`}>
                      {filter === 'PENDING' ? (
                        <>
                          {/* No subcategory editor on the card grid, so no override — just quality. */}
                          <button onClick={() => openApproveModal(video)} disabled={busy || !!lockedBy}
                            title={hasWatched(video.id) ? undefined : 'Watch the full video once before approving'}
                            className="flex-1 flex items-center justify-center gap-1 py-2 bg-green-600 hover:bg-green-700 text-white rounded-xl text-[11px] font-black transition-colors disabled:opacity-40">
                            {busy ? <Clock size={11} className="animate-spin" /> : hasWatched(video.id) ? <CheckCircle size={11} /> : <Play size={11} />}
                            {hasWatched(video.id) ? 'Approve' : 'Watch & Approve'}
                          </button>
                          <button onClick={() => openRejectModal(video)} disabled={busy || !!lockedBy}
                            className="flex-1 flex items-center justify-center gap-1 py-2 bg-red-500 hover:bg-red-600 text-white rounded-xl text-[11px] font-black transition-colors disabled:opacity-40">
                            <XCircle size={11} /> Reject
                          </button>
                          <button onClick={() => openPreview(video)} disabled={busy}
                            className="px-2.5 py-2 rounded-xl border border-gray-200 text-gray-400 hover:bg-gray-50 transition-colors disabled:opacity-40">
                            <Eye size={13} />
                          </button>
                        </>
                      ) : (
                        <>
                          <button onClick={() => openPreview(video)} disabled={busy}
                            className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 text-gray-500 hover:bg-gray-50 text-[11px] font-bold transition-colors disabled:opacity-40">
                            <Eye size={12} /> Preview
                          </button>
                          {canUnapprove && !video.deletedAt && (
                            <button onClick={() => moveToPending(video)} disabled={busy || isEvaluated(video)}
                              title={isEvaluated(video) ? 'Already evaluated by the jury — cannot be moved back' : 'Move back to Pending for re-review'}
                              className="flex items-center gap-1 px-3 py-2 rounded-xl border border-amber-200 text-amber-600 hover:bg-amber-50 text-[11px] font-bold transition-colors disabled:opacity-40">
                              <RotateCcw size={12} /> Pending
                            </button>
                          )}
                          {filter === 'APPROVED' && canUnapprove && !video.deletedAt && (
                            <button onClick={() => openRejectModal(video)} disabled={busy || isEvaluated(video)}
                              title={isEvaluated(video) ? 'Already evaluated by the jury — cannot be rejected' : 'Reject this approved video'}
                              className="flex items-center gap-1 px-3 py-2 rounded-xl border border-red-200 text-red-500 hover:bg-red-50 text-[11px] font-bold transition-colors disabled:opacity-40">
                              <XCircle size={12} /> Reject
                            </button>
                          )}
                          {canDelete && (
                            <button onClick={() => openDeleteModal([video.id])} disabled={busy}
                              className="px-3 py-2 rounded-xl border border-red-200 text-red-400 hover:bg-red-50 transition-colors disabled:opacity-40">
                              <Trash2 size={13} />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Next batch: loads on its own when scrolled into view. */}
          {hasMore && (
            <div ref={loadMoreRef} className="flex justify-center py-6">
              <button
                onClick={() => setSize(s => s + 1)}
                disabled={loadingMore}
                className="px-5 py-2 rounded-xl border border-[#C7D8FF] bg-white text-xs font-bold text-[#014584] hover:bg-[#F0F4FF] disabled:opacity-60"
              >
                {loadingMore ? 'Loading…' : 'Load more videos'}
              </button>
            </div>
          )}
        </>
      )}

      {/* ── Preview modal ────────────────────────────────────────────────────── */}
      {/* Video on the left, details on the right (stacked on a phone). The
          header and the action footer stay put; only the details scroll. */}
      {previewVideo && (() => {
        const v = previewVideo;
        const busy = processingId === v.id;
        const school = v.student?.allocation?.school ?? v.appUser?.school ?? null;
        const olympiadCode = v.student?.olympiadCode ?? v.appUser?.olympiadId ?? null;
        const contact = !v.student && v.appUser ? (v.appUser.email || v.appUser.mobile) : null;
        const displayName = uploaderName(v) ?? '—';
        const schoolAccount = v.appUser?.schoolAccount ?? null;
        const studentVid = isStudentVideo(v);
        const recategorized = canEditCategory &&
          ((!!editedSubCat && editedSubCat !== v.subCategory) ||
           (!!editedCat && editedCat !== normalizeCat(v, managedCategories)));
        // Only a read-only view needs the derived category badge — while
        // editing, the main-category select already shows it.
        const catBadge = !canEditCategory ? getCategoryLabel(v.subCategory, catOptions) : null;
        const homeBadge = homeSectionBadge(v.category);
        const isPub = v.isEvaluation ? v.olympiadVisibility === 'public' : v.isPublic;
        const currentTags = editableTags(v);
        const tagsChanged = currentTags.length !== editedTags.length || currentTags.some(t => !editedTags.includes(t));
        const captionChanged = editedCaption.trim() !== (v.caption || '').trim();
        const defaultTags = defaultTagsOf(v, editedCat || undefined, editedSubCat || undefined);
        const showVisibility = canChangeVisibility && !v.deletedAt;
        const showPending = filter !== 'PENDING' && canUnapprove && !v.deletedAt;
        const showUnapprove = filter === 'APPROVED' && canUnapprove && !v.deletedAt;
        const showSave = filter === 'APPROVED' && canEditCategory;
        const hasMenu = showVisibility || canDelete;
        const location = school ? [school.district, school.state].filter(Boolean).join(', ') : '';
        // Footer buttons: one size and shape; colour only says what kind of
        // action it is. Disabled turns neutral grey instead of a faded colour.
        const btnBase = 'inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-lg text-[13px] font-medium tracking-[0.01em] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0e0f11] disabled:cursor-not-allowed';
        const btnSecondary = `${btnBase} border border-white/12 bg-white/[0.04] text-white/80 hover:bg-white/[0.08] hover:text-white focus-visible:ring-white/30 disabled:bg-transparent disabled:text-white/25 disabled:border-white/5`;
        const btnDanger = `${btnBase} border border-red-500/30 bg-transparent text-red-400 hover:bg-red-500/10 hover:border-red-500/50 focus-visible:ring-red-500/40 disabled:text-red-400/30 disabled:border-red-500/10 disabled:hover:bg-transparent`;
        const btnPrimary = (tone: 'green' | 'blue') => `${btnBase} px-5 text-white shadow-sm ${
          tone === 'green' ? 'bg-emerald-600 hover:bg-emerald-500 focus-visible:ring-emerald-500/50' : 'bg-indigo-600 hover:bg-indigo-500 focus-visible:ring-indigo-500/50'
        } disabled:bg-white/[0.06] disabled:text-white/30 disabled:shadow-none`;
        const selectCls = 'w-full text-[13px] font-medium text-white bg-white/[0.06] border border-white/10 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-400/40 focus:border-indigo-400/60';
        return (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4" onClick={() => setPreviewVideo(null)}>
          <div className="w-full max-w-5xl h-[calc(100dvh-1.5rem)] sm:h-[min(calc(100dvh-2rem),760px)] bg-[#121316] border border-white/10 rounded-2xl overflow-hidden shadow-2xl flex flex-col md:flex-row"
            onClick={e => e.stopPropagation()}>

            {/* Video */}
            <div className="bg-black flex items-center justify-center shrink-0 h-[36dvh] md:h-auto md:w-[44%]">
              <video key={v.id} src={v.videoUrl} controls autoPlay controlsList="nodownload" disablePictureInPicture
                onContextMenu={e => e.preventDefault()} className="w-full h-full object-contain"
                {...(mustWatch && !watchedIds.has(v.id) ? {
                  // Only continuous playback counts: a jump ahead of the furthest
                  // point watched is pulled back, and speed is capped at 2x.
                  onTimeUpdate: (e: SyntheticEvent<HTMLVideoElement>) => {
                    const el = e.currentTarget;
                    if (el.currentTime <= maxWatchedRef.current + 1.5) {
                      maxWatchedRef.current = Math.max(maxWatchedRef.current, el.currentTime);
                    }
                    if (el.duration > 0) {
                      const pct = Math.min(100, Math.floor((maxWatchedRef.current / el.duration) * 100));
                      setWatchPct(p => (p === pct ? p : pct));
                    }
                  },
                  onSeeking: (e: SyntheticEvent<HTMLVideoElement>) => {
                    const el = e.currentTarget;
                    if (el.currentTime > maxWatchedRef.current + 1.5) el.currentTime = maxWatchedRef.current;
                  },
                  onRateChange: (e: SyntheticEvent<HTMLVideoElement>) => {
                    if (e.currentTarget.playbackRate > 2) e.currentTarget.playbackRate = 2;
                  },
                  onEnded: (e: SyntheticEvent<HTMLVideoElement>) => {
                    const el = e.currentTarget;
                    if (el.duration > 0 && maxWatchedRef.current >= el.duration - 1.5) {
                      setWatchPct(100);
                      setWatchedIds(prev => new Set(prev).add(v.id));
                    }
                  },
                } : {})} />
            </div>

            <div className="flex-1 min-w-0 min-h-0 flex flex-col">

              {/* Header — who uploaded it */}
              <div className="shrink-0 flex items-start gap-3 px-5 py-4 border-b border-white/10">
                <div className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold shrink-0 uppercase ${
                  studentVid ? 'bg-amber-400/15 text-amber-300' : 'bg-blue-400/15 text-blue-300'
                }`}>
                  {displayName[0] ?? '?'}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-[15px] font-bold text-white truncate">{displayName}</p>
                    <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${
                      studentVid ? 'bg-amber-400/15 text-amber-300' : 'bg-blue-400/15 text-blue-300'
                    }`}>
                      {schoolAccount
                        ? (schoolAccount.kind === 'GENERAL' ? 'General School' : 'Olympiad School')
                        : v.uploaderType === 'SCHOOL_OWN' ? 'School' : studentVid ? 'Student' : 'Viewer'}
                    </span>
                  </div>
                  {(olympiadCode || contact) && (
                    <p className="text-[12px] text-white/45 truncate mt-0.5">
                      {olympiadCode && <span className="font-mono text-amber-300/80">{olympiadCode}</span>}
                      {olympiadCode && contact && ' · '}
                      {contact}
                    </p>
                  )}
                  {school && (
                    <p className="flex items-center gap-1 text-[12px] text-white/60 mt-0.5 min-w-0">
                      <School size={11} className="text-blue-400 shrink-0" />
                      <span className="truncate">{school.name}{location && <span className="text-white/35"> · {location}</span>}</span>
                    </p>
                  )}
                  {!school && schoolAccount && (schoolAccount.district || schoolAccount.state) && (
                    <p className="flex items-center gap-1 text-[12px] text-white/60 mt-0.5 min-w-0">
                      <School size={11} className="text-blue-400 shrink-0" />
                      <span className="truncate">@{v.appUser?.userId} <span className="text-white/35">· {[schoolAccount.district, schoolAccount.state].filter(Boolean).join(', ')}</span></span>
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="hidden sm:inline text-[11px] text-white/35">{formatDate(v.createdAt)}</span>
                  <button onClick={() => setPreviewVideo(null)} aria-label="Close"
                    className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center transition-colors">
                    <X size={15} className="text-white/70" />
                  </button>
                </div>
              </div>

              {/* Details */}
              <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-5">

                {/* Status badges */}
                {(v.isEvaluation || v.competitionStage === 'STATE' || homeBadge || catBadge || v.deletedAt) && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {v.isEvaluation && (
                      <span className="flex items-center gap-1 text-[10.5px] font-bold bg-amber-400 text-amber-950 px-2 py-0.5 rounded-md">
                        <Award size={11} /> Olympiad
                      </span>
                    )}
                    {v.competitionStage === 'STATE' && (
                      <span className="flex items-center gap-1 text-[10.5px] font-bold bg-[#B8860B] text-white px-2 py-0.5 rounded-md">
                        <Award size={11} /> State Level
                      </span>
                    )}
                    {catBadge && (
                      <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-md bg-white/10 text-white/70">{catBadge.label}</span>
                    )}
                    {homeBadge && (
                      <span className={`text-[10.5px] font-bold px-2 py-0.5 rounded-md ${homeBadge.modal}`}>{homeBadge.label}</span>
                    )}
                    {v.deletedAt && (
                      <span className="flex items-center gap-1 text-[10.5px] font-bold bg-red-600 text-white px-2 py-0.5 rounded-md">
                        <Trash2 size={11} /> Deleted by user
                      </span>
                    )}
                  </div>
                )}

                {/* Rejection reason */}
                {v.status === 'REJECTED' && v.rejectionReason && (
                  <div className="bg-red-500/10 border border-red-500/25 rounded-xl px-3.5 py-2.5">
                    <p className="text-[10.5px] font-bold text-red-400 uppercase tracking-[0.08em] mb-0.5">Rejected</p>
                    <p className="text-[13px] text-red-200">{v.rejectionReason}</p>
                  </div>
                )}

                {/* Category */}
                <PanelSection title="Category" aside={recategorized && (
                  <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-md bg-amber-400/15 text-amber-300">Recategorized</span>
                )}>
                  {canEditCategory ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {/* Main category — switching it also moves the subcategory
                          into that category's list, so the two can't disagree. */}
                      <label className="space-y-1 min-w-0">
                        <span className="block text-[11px] text-white/40">Main category</span>
                        <select
                          value={editedCat}
                          onChange={e => {
                            const cat = e.target.value;
                            setEditedCat(cat);
                            const subs = subsOf(cat);
                            if (!subs.includes(editedSubCat)) setEditedSubCat(subs[0] ?? '');
                          }}
                          className={selectCls}
                        >
                          {categoryGroups.map(g => (
                            <option key={g.label} value={g.label} className="text-black">{g.label}</option>
                          ))}
                        </select>
                      </label>
                      <label className="space-y-1 min-w-0">
                        <span className="block text-[11px] text-white/40">Subcategory</span>
                        <select value={editedSubCat} onChange={e => setEditedSubCat(e.target.value)} className={selectCls}>
                          {/* The app's options, plus the video's own value if it is an
                              older spelling, so the dropdown shows what is saved. */}
                          {(editedCat === normalizeCat(v, managedCategories)
                            ? withCurrent(subsOf(editedCat), v.subCategory)
                            : subsOf(editedCat))
                            .map(s => <option key={s} value={s} className="text-black">{s}</option>)}
                        </select>
                      </label>
                    </div>
                  ) : (
                    <p className="text-[13px] font-medium text-white/85">{v.subCategory || v.category}</p>
                  )}
                </PanelSection>

                {/* Caption — editable by moderators via the same status-independent
                    PATCH endpoint as hashtags. */}
                {v.deletedAt ? (v.caption && (
                  <PanelSection title="Caption">
                    <p className="text-[13px] text-white/85 whitespace-pre-wrap">{v.caption}</p>
                  </PanelSection>
                )) : (
                  <PanelSection title="Caption" aside={
                    <span className="text-[10.5px] text-white/30 tabular-nums">{editedCaption.length}/{MAX_CAPTION_LENGTH}</span>
                  }>
                    <textarea
                      value={editedCaption}
                      onChange={e => setEditedCaption(e.target.value)}
                      maxLength={MAX_CAPTION_LENGTH}
                      rows={3}
                      placeholder="Add a caption…"
                      className="w-full text-[13px] text-white bg-white/[0.06] border border-white/10 rounded-lg px-3 py-2 resize-none placeholder-white/30 focus:outline-none focus:ring-2 focus:ring-indigo-400/40 focus:border-indigo-400/60"
                    />
                    {captionChanged && (
                      <div className="flex justify-end gap-1.5">
                        <button type="button" onClick={() => setEditedCaption(v.caption || '')} disabled={savingCaption}
                          className="px-3 py-1.5 rounded-lg text-white/60 text-[12px] font-semibold hover:bg-white/10 disabled:opacity-30 transition-colors">
                          Cancel
                        </button>
                        <button type="button" onClick={() => saveCaption(v)} disabled={savingCaption}
                          className="px-3 py-1.5 rounded-lg bg-indigo-500 text-white text-[12px] font-semibold hover:bg-indigo-600 disabled:opacity-40 transition-colors whitespace-nowrap">
                          {savingCaption ? 'Saving…' : 'Save caption'}
                        </button>
                      </div>
                    )}
                  </PanelSection>
                )}

                {/* Hashtags — editable regardless of status/tab, via the tags-only
                    PATCH endpoint, so fixing/adding a tag never touches the
                    video's moderation status. */}
                {!v.deletedAt && (
                  <PanelSection title="Hashtags" aside={tagsChanged && (
                    <button type="button" onClick={() => saveTags(v, editedTags)} disabled={savingTags}
                      className="px-2.5 py-1 rounded-md bg-indigo-500 text-white text-[11px] font-semibold hover:bg-indigo-600 disabled:opacity-40 transition-colors whitespace-nowrap">
                      {savingTags ? 'Saving…' : 'Save tags'}
                    </button>
                  )}>
                    <div className="flex flex-wrap gap-1.5">
                      {/* Default tags — added automatically, can't be removed; the
                          category one follows the category picked above. */}
                      {defaultTags.map(tag => (
                        <span key={`default-${tag}`} title="Default tag — added automatically"
                          className="flex items-center gap-1 text-[11.5px] font-semibold text-amber-200 bg-amber-500/10 border border-amber-400/20 px-2 py-0.5 rounded-md">
                          <Lock size={9} className="opacity-70" />
                          #{tag}
                        </span>
                      ))}
                      {editedTags.map((tag, i) => (
                        <span key={i} className="flex items-center gap-1 text-[11.5px] font-semibold text-indigo-200 bg-indigo-500/10 border border-indigo-400/20 px-2 py-0.5 rounded-md">
                          #{tag}
                          <button type="button" onClick={() => removeTag(tag)} aria-label={`Remove #${tag}`} className="text-indigo-300/60 hover:text-white">
                            <X size={10} />
                          </button>
                        </span>
                      ))}
                      {editedTags.length === 0 && defaultTags.length === 0 && (
                        <span className="text-[12px] text-white/30">No hashtags</span>
                      )}
                    </div>
                    {canAddTags ? (
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={tagInput}
                          onChange={e => setTagInput(e.target.value)}
                          onKeyDown={e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTagFromInput(); } }}
                          placeholder="Add a hashtag and press Enter"
                          className="flex-1 min-w-0 text-[12.5px] bg-white/[0.06] border border-white/10 rounded-lg px-3 py-1.5 text-white placeholder-white/30 focus:outline-none focus:ring-2 focus:ring-indigo-400/40 focus:border-indigo-400/60"
                        />
                        <button type="button" onClick={addTagFromInput} disabled={!tagInput.trim()}
                          className="px-3 py-1.5 rounded-lg bg-white/10 text-white/80 text-[12px] font-semibold hover:bg-white/15 disabled:opacity-30 transition-colors">
                          Add
                        </button>
                      </div>
                    ) : (
                      <p className="text-[11px] text-white/35">Moderators can remove hashtags (✕) but not add new ones.</p>
                    )}
                  </PanelSection>
                )}

                {/* Quality — set by the moderator at approval time. Editable here too,
                    mainly to backfill videos approved before this field existed
                    (quality is null on those — the badge above never showed). */}
                {v.status === 'APPROVED' && canEditCategory ? (
                  <PanelSection title="Quality">
                    <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-white/[0.04] border border-white/10">
                      {QUALITY_OPTIONS.map(opt => (
                        <button key={opt.value} type="button" onClick={() => setEditedQuality(opt.value)} title={opt.hint}
                          className={`py-1.5 rounded-md text-[12px] font-semibold transition-colors ${
                            editedQuality === opt.value
                              ? (opt.value === 'HIGH' ? 'bg-green-500 text-white' : opt.value === 'MEDIUM' ? 'bg-amber-500 text-white' : 'bg-red-500 text-white')
                              : 'text-white/55 hover:bg-white/10'
                          }`}>
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    {!v.quality && !editedQuality && (
                      <p className="text-[11px] text-amber-300">Not set — this video predates the quality feature.</p>
                    )}
                  </PanelSection>
                ) : v.status === 'APPROVED' && v.quality && (
                  <PanelSection title="Quality">
                    <span className={`inline-block text-[12px] font-semibold px-2.5 py-1 rounded-md ${
                      v.quality === 'HIGH' ? 'bg-green-500/15 text-green-300' : v.quality === 'MEDIUM' ? 'bg-amber-500/15 text-amber-300' : 'bg-red-500/15 text-red-300'
                    }`}>
                      {v.quality === 'HIGH' ? 'High' : v.quality === 'MEDIUM' ? 'Medium' : 'Low'}
                    </span>
                  </PanelSection>
                )}

                {/* Featuring — MittFest row and the influencer pick that leads its
                    category's row on the app home (once it's approved). */}
                {!v.deletedAt && (
                  <PanelSection title="Featuring in the app">
                    <div className="rounded-xl border border-white/10 divide-y divide-white/10">
                      <FeatureRow
                        title="MittFest"
                        description={v.isMittfest ? 'Shown in the MittFest row in the app.' : 'Not in the MittFest row.'}
                        checked={v.isMittfest}
                        saving={savingMittfest}
                        onToggle={() => setMittfest(v, !v.isMittfest)}
                      />
                      <FeatureRow
                        title="Influencer"
                        icon={<Star size={12} className={v.isInfluencer ? 'fill-amber-400 text-amber-400' : 'text-white/50'} />}
                        description={v.isInfluencer
                          ? `Shown first in "${v.category}" on the app home.`
                          : `Turn on to show it first in "${v.category}" on the app home.`}
                        checked={!!v.isInfluencer}
                        saving={savingInfluencer}
                        onToggle={() => setInfluencer(v, !v.isInfluencer)}
                      />
                    </div>
                  </PanelSection>
                )}
              </div>

              {/* Actions */}
              <div className="shrink-0 flex items-center gap-2 px-5 py-3 border-t border-white/10 bg-[#0e0f11]">
                {hasMenu && (
                  <div className="relative">
                    <button type="button" onClick={() => setPreviewMenuOpen(o => !o)} disabled={busy} aria-label="More actions"
                      className="w-9 h-9 rounded-lg border border-white/12 bg-white/[0.04] text-white/70 hover:bg-white/[0.08] hover:text-white flex items-center justify-center transition-colors disabled:opacity-40">
                      <MoreHorizontal size={18} />
                    </button>
                    {previewMenuOpen && (
                      <>
                        <div className="fixed inset-0 z-10" onClick={() => setPreviewMenuOpen(false)} />
                        <div className="absolute bottom-full left-0 mb-2 z-20 w-52 rounded-xl border border-white/10 bg-[#1b1c20] shadow-xl py-1">
                          {showVisibility && (
                            <button type="button" title="Super Admin only"
                              onClick={() => { setPreviewMenuOpen(false); changeVisibility(v); }}
                              className="w-full flex items-center gap-2.5 px-3 py-2 text-[13px] text-white/85 hover:bg-white/5 text-left">
                              {isPub ? <Lock size={14} /> : <Globe size={14} />} {isPub ? 'Make private' : 'Make public'}
                            </button>
                          )}
                          {canDelete && (
                            <button type="button"
                              onClick={() => { setPreviewMenuOpen(false); setPreviewVideo(null); openDeleteModal([v.id]); }}
                              className="w-full flex items-center gap-2.5 px-3 py-2 text-[13px] text-red-400 hover:bg-red-500/10 text-left">
                              <Trash2 size={14} /> Delete video
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                )}

                <div className="flex-1" />

                {showPending && (
                  <button onClick={() => moveToPending(v)} disabled={busy || isEvaluated(v)}
                    title={isEvaluated(v) ? 'Already evaluated by the jury — cannot be moved back' : 'Move back to Pending for re-review'}
                    className={btnSecondary}>
                    <RotateCcw size={14} strokeWidth={2.25} />
                    <span className="hidden sm:inline">Move to Pending</span>
                    <span className="sm:hidden">Pending</span>
                  </button>
                )}
                {(filter === 'PENDING' || showUnapprove) && (
                  <button onClick={() => openRejectModal(v)} disabled={busy || (showUnapprove && isEvaluated(v))}
                    title={showUnapprove ? (isEvaluated(v) ? 'Already evaluated by the jury — cannot be rejected' : 'Reject this approved video') : undefined}
                    className={btnDanger}>
                    <XCircle size={14} strokeWidth={2.25} /> Reject
                  </button>
                )}
                {filter === 'PENDING' && (
                  <button onClick={() => openApproveModal(
                      v,
                      editedSubCat !== v.subCategory ? editedSubCat : undefined,
                      // Compared with the dropdown's starting value, so an untouched
                      // legacy name ("Cat A") isn't sent as a change.
                      editedCat !== normalizeCat(v, managedCategories) ? editedCat : undefined,
                    )} disabled={busy || !hasWatched(v.id)}
                    title={hasWatched(v.id) ? undefined : 'Watch the full video once (no skipping) to approve'}
                    className={btnPrimary('green')}>
                    {hasWatched(v.id)
                      ? <><CheckCircle size={14} strokeWidth={2.25} /> Approve</>
                      : <><Play size={14} strokeWidth={2.25} /> Watched {watchPct}%</>}
                  </button>
                )}
                {showSave && (
                  <button
                    onClick={() => saveRecategorization(v, editedSubCat, editedCat, editedQuality)}
                    disabled={
                      busy || !editedQuality ||
                      (editedSubCat === v.subCategory && editedCat === normalizeCat(v, managedCategories) && editedQuality === v.quality)
                    }
                    title={!editedQuality ? 'Pick a quality first' : undefined}
                    className={btnPrimary('blue')}>
                    <Check size={14} strokeWidth={2.5} /> {v.quality ? 'Save changes' : 'Set quality & save'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
        );
      })()}

      {/* ── Reject modal (single + bulk) ─────────────────────────────────────── */}
      {(rejectModal.video || rejectModal.bulk) && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-5 max-w-md w-full shadow-2xl">
            <h2 className="text-sm font-black text-[#004f9f] mb-0.5">
              {rejectModal.bulk ? `Reject ${selectedIds.length} Videos` : 'Reject Video'}
            </h2>
            <p className="text-[11px] text-gray-400 mb-3">
              {rejectModal.bulk
                ? `All ${selectedIds.length} selected videos will be rejected with this reason.`
                : rejectModal.video?.status === 'APPROVED'
                  ? 'This video is already approved and live. Rejecting it takes it down and notifies the student with this reason.'
                  : 'The student will see this reason on their profile.'}
            </p>

            {/* Quick-select templates */}
            <div className="mb-2">
              <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">Quick select</p>
              <div className="flex flex-wrap gap-1.5">
                {REJECTION_TEMPLATES.map(t => (
                  <button
                    key={t}
                    onClick={() => setRejectReason(t)}
                    className={`text-[11px] px-2.5 py-1 rounded-full border transition-colors ${
                      rejectReason === t
                        ? 'bg-red-600 text-white border-red-600'
                        : 'border-gray-200 text-gray-500 hover:border-red-300 hover:text-red-500'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <textarea
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-xs text-gray-700 resize-none focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-400 min-h-[70px] mt-2"
              placeholder="Or type a custom reason…"
              value={rejectReason}
              onChange={e => setRejectReason(e.target.value)}
            />

            <div className="flex gap-2 mt-3">
              <button onClick={() => setRejectModal({ video: null, bulk: false })}
                className="flex-1 py-2.5 border border-gray-200 rounded-xl text-xs font-bold text-gray-500 hover:bg-gray-50 transition-colors">
                Cancel
              </button>
              <button onClick={confirmReject}
                className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-black transition-colors">
                Confirm Reject
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Approve modal — quality is mandatory, so Confirm stays disabled
          until one of the three options is picked. */}
      {approveModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-5 max-w-md w-full shadow-2xl">
            <h2 className="text-sm font-black text-[#004f9f] mb-0.5">Approve Video</h2>
            <p className="text-[11px] text-gray-400 mb-3">
              Rate the video&apos;s quality before approving. This is required.
            </p>

            <div className="flex flex-col gap-2">
              {QUALITY_OPTIONS.map(opt => (
                <button
                  key={opt.value}
                  onClick={() => setApproveQuality(opt.value)}
                  className={`text-left px-3 py-2.5 rounded-xl border transition-colors ${
                    approveQuality === opt.value
                      ? 'bg-green-600 border-green-600 text-white'
                      : 'border-gray-200 text-gray-600 hover:border-green-300'
                  }`}
                >
                  <span className="block text-xs font-black">{opt.label}</span>
                  <span className={`block text-[11px] mt-0.5 ${approveQuality === opt.value ? 'text-white/80' : 'text-gray-400'}`}>
                    {opt.hint}
                  </span>
                </button>
              ))}
            </div>

            <div className="flex gap-2 mt-3">
              <button onClick={() => setApproveModal(null)}
                className="flex-1 py-2.5 border border-gray-200 rounded-xl text-xs font-bold text-gray-500 hover:bg-gray-50 transition-colors">
                Cancel
              </button>
              <button onClick={confirmApprove} disabled={!approveQuality}
                className="flex-1 py-2.5 bg-green-600 hover:bg-green-700 text-white rounded-xl text-xs font-black transition-colors disabled:opacity-40 disabled:hover:bg-green-600">
                Confirm Approve
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Ã¢ââ¬Ã¢ââ¬ Delete confirmation modal Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬Ã¢ââ¬ */}
      {deleteModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-5 max-w-sm w-full shadow-2xl">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center shrink-0">
                <Trash2 size={18} className="text-red-600" />
              </div>
              <div>
                <h2 className="text-sm font-black text-[#004f9f]">
                  Delete {deleteModal.ids.length > 1 ? `${deleteModal.ids.length} Videos` : 'Video'}?
                </h2>
                <p className="text-[11px] text-gray-400">This cannot be undone.</p>
              </div>
            </div>
            <div className="flex gap-2 mt-4">
              <button onClick={() => setDeleteModal(null)} disabled={deleting}
                className="flex-1 py-2.5 border border-gray-200 rounded-xl text-xs font-bold text-gray-500 hover:bg-gray-50 transition-colors disabled:opacity-40">
                Cancel
              </button>
              <button onClick={confirmDelete} disabled={deleting}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-black transition-colors disabled:opacity-40">
                {deleting ? <Clock size={13} className="animate-spin" /> : <Trash2 size={13} />}
                {deleting ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

