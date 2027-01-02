import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Check, CheckCircle2, ChevronDown, FileDown, Layers, PenTool, Play, Printer, Star, Trash2, XCircle } from 'lucide-react';
const RoughSheet = lazy(() => import('@/components/RoughSheet').then((m) => ({ default: m.RoughSheet })));
import { loadPinnacleBank, loadPyq202526Bank } from '@/lib/banks';
import { exportMistakesRevisionPdf } from '@/lib/exportMistakesPdf';
import { exportWeakTypesCheatSheetPdf } from '@/lib/exportCheatSheetPdf';
import type { MockQuestion } from '@/lib/mockBuilder';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '@/lib/supabase';
import { renderMathText } from '@/lib/mathFormat';
const SimilarPracticeModal = lazy(() => import('@/components/SimilarPracticeModal').then((m) => ({ default: m.SimilarPracticeModal })));
import { SolutionCard } from '@/components/SolutionCard';
import { ReportQuestionButton, ReportedQuestionsPill } from '@/components/ReportQuestionButton';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useWakeLock } from '@/hooks/useWakeLock';
import { type MistakeTag, type StarredSnapshot } from '@/lib/types';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store/useAppStore';
import { SegmentedTabs } from '@/components/SegmentedTabs';
import { emitToast } from '@/components/ToastHost';

const MISTAKE_TAGS: MistakeTag[] = ['Silly', 'Formula', 'Concept', 'Time'];

async function fetchMissingStarred(ids: string[]): Promise<StarredSnapshot[]> {
  const numeric = ids.filter((id) => /^\d+$/.test(id)).slice(0, 60);
  if (!numeric.length) return [];
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 12_000);
  let res: Response;
  try {
    res = await fetch(
      `${SUPABASE_URL}/rest/v1/questions?select=id,subject,topic,year,q,opts,ans,sol,shortcut&id=in.(${numeric.join(',')})`,
      {
        signal: ctrl.signal,
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        },
      }
    );
  } finally {
    window.clearTimeout(timer);
  }
  if (!res.ok) return [];
  const rows = (await res.json()) as Array<StarredSnapshot & { id: string | number }>;
  return (Array.isArray(rows) ? rows : []).map((r) => ({ ...r, id: String(r.id) }));
}

export function MistakesPage() {
  const navigate = useNavigate();
  const {
    shadows,
    solvedById = {},
    starredIds = [],
    starredMap = {},
    questionNotes = {},
    hunterName,
    reviewShadow,
    tagMistake,
    setQuestionNote,
    removeShadow,
    toggleStarId,
  } = useAppStore(
    useShallow((s) => ({ shadows: s.shadows, solvedById: s.solvedById, starredIds: s.starredIds, starredMap: s.starredMap, questionNotes: s.questionNotes, hunterName: s.hunterName, reviewShadow: s.reviewShadow, tagMistake: s.tagMistake, setQuestionNote: s.setQuestionNote, removeShadow: s.removeShadow, toggleStarId: s.toggleStarId })),
  );
  const [exportingKind, setExportingKind] = useState<'weak' | 'top20' | 'all' | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!exportOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) setExportOpen(false);
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onEsc);
    };
  }, [exportOpen]);
  const isOnline = useOnlineStatus();
  const [tab, setTab] = useState<'mistakes' | 'starred'>('mistakes');
  const [subjFilter, setSubjFilter] = useState(() => {
    try {
      return localStorage.getItem('cgl_mistakes_subj') || '';
    } catch {
      return '';
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('cgl_mistakes_subj', subjFilter);
    } catch {
      // ignore
    }
  }, [subjFilter]);
  const [tagFilter, setTagFilter] = useState<string>('');
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [retryPick, setRetryPick] = useState<number | null>(null);
  const [openStarSol, setOpenStarSol] = useState<Record<string, boolean>>({});
  const [similarSource, setSimilarSource] = useState<MockQuestion | null>(null);
  const retryStartRef = useRef<number>(0);

  // Focused "Re-attempt Due" Zen Queue state
  const [zenQueue, setZenQueue] = useState<typeof shadows>([]);
  const [zenIdx, setZenIdx] = useState(0);
  const [zenPick, setZenPick] = useState<number | null>(null);
  const [zenRight, setZenRight] = useState(0);
  const [zenCleared, setZenCleared] = useState(0);
  const [zenSummary, setZenSummary] = useState(false);
  const [zenElapsed, setZenElapsed] = useState(0);
  const [roughOpen, setRoughOpen] = useState(false);
  const zenStartRef = useRef<number>(0);
  const zenActive = zenQueue.length > 0 && !zenSummary;
  const zenCurrent = zenActive ? zenQueue[zenIdx] : undefined;
  useWakeLock(zenActive);

  useEffect(() => {
    if (!zenActive || zenPick !== null) return;
    zenStartRef.current = Date.now();
    setZenElapsed(0);
    const id = window.setInterval(() => {
      const next = (Date.now() - zenStartRef.current) / 1000;
      setZenElapsed((prev) => (Math.floor(next) === Math.floor(prev) ? prev : next));
    }, 500);
    return () => window.clearInterval(id);
  }, [zenActive, zenIdx, zenPick]);

  const startZenQueue = () => {
    const dueList = filtered.filter((s) => s.level < 4 && Date.now() >= (s.nextReviewTs ?? 0) && Array.isArray(s.opts) && s.opts.length >= 2);
    const pool = dueList.length > 0 ? dueList : filtered.filter((s) => Array.isArray(s.opts) && s.opts.length >= 2);
    if (pool.length === 0) {
      emitToast('No MCQ mistakes available to re-attempt', 'info');
      return;
    }
    setZenQueue(pool);
    setZenIdx(0);
    setZenPick(null);
    setZenRight(0);
    setZenCleared(0);
    setZenSummary(false);
    zenStartRef.current = Date.now();
  };

  const handleZenPick = (oi: number) => {
    if (!zenCurrent || zenPick !== null) return;
    const sec = Math.max(0.5, (Date.now() - zenStartRef.current) / 1000);
    const ok = oi === (zenCurrent.ans ?? 0);
    setZenPick(oi);
    const res = reviewShadow(zenCurrent.id, ok, sec);
    if (ok) setZenRight((r) => r + 1);
    if (res.cleared) setZenCleared((c) => c + 1);
  };

  const handleZenNext = () => {
    if (zenIdx + 1 >= zenQueue.length) {
      setZenSummary(true);
    } else {
      setZenIdx((i) => i + 1);
      setZenPick(null);
    }
  };

  useEffect(() => {
    if (!zenActive || !zenCurrent) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || el?.isContentEditable) return;
      const k = e.key.toLowerCase();
      if (k === 'r' && !el?.closest?.('[role="dialog"]:not([data-no-stack-recede])')) {
        e.preventDefault();
        setRoughOpen((v) => !v);
        return;
      }
      if (roughOpen) return;
      if (el?.closest?.('[role="dialog"]')) return;
      if (zenPick === null) {
        const map: Record<string, number> = { '1': 0, a: 0, '2': 1, b: 1, '3': 2, c: 2, '4': 3, d: 3 };
        if (k in map && map[k] < (zenCurrent.opts?.length ?? 0)) {
          e.preventDefault();
          handleZenPick(map[k]);
        }
      } else if (k === 'enter' || k === 'arrowright' || k === ' ') {
        e.preventDefault();
        handleZenNext();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const { data: pinnacle } = useQuery({
    queryKey: ['bank-pinnacle'],
    queryFn: loadPinnacleBank,
    enabled: tab === 'starred' && starredIds.length > 0,
    staleTime: Infinity,
  });

  const { data: pyq2526 } = useQuery({
    queryKey: ['bank-pyq2526'],
    queryFn: loadPyq202526Bank,
    enabled: tab === 'starred' && starredIds.length > 0,
    staleTime: Infinity,
  });

  const dueCount = useMemo(
    () => shadows.filter((s) => s.level < 4 && Date.now() >= (s.nextReviewTs ?? 0)).length,
    [shadows]
  );

  const filtered = useMemo(() => {
    return shadows.filter((s) => {
      if (subjFilter && (s.subject ?? '').toLowerCase() !== subjFilter.toLowerCase()) return false;
      if (tagFilter && (s.mistakeTag ?? '') !== tagFilter) return false;
      return true;
    });
  }, [shadows, subjFilter, tagFilter]);

  const missingRemoteIds = useMemo(
    () => starredIds.filter((id) => !id.startsWith('pin_') && !id.startsWith('PYQ2526-') && !starredMap[id]),
    [starredIds, starredMap]
  );

  const { data: fetchedStars = [] } = useQuery({
    queryKey: ['starred-remote', missingRemoteIds.join(',')],
    queryFn: () => fetchMissingStarred(missingRemoteIds),
    enabled: tab === 'starred' && missingRemoteIds.length > 0,
    staleTime: 10 * 60_000,
  });

  const starredItems = useMemo(() => {
    const byId = new Map<string, StarredSnapshot>();
    // 1. Snapshots stored on star click (instant offline support for ALL banks!)
    for (const [id, snap] of Object.entries(starredMap)) {
      if (snap?.q) byId.set(id, snap);
    }
    // 2. Pinnacle & 25-26 PYQ local JSON fallback
    if (pinnacle) {
      for (const q of pinnacle.questions) {
        if (!byId.has(q.id)) {
          byId.set(q.id, {
            id: q.id,
            subject: 'Quant',
            topic: q.topic,
            year: q.year,
            q: q.q,
            opts: q.opts,
            ans: q.ans,
            sol: q.sol,
            shortcut: q.shortcut,
          });
        }
      }
    }
    if (pyq2526) {
      for (const q of pyq2526.questions) {
        if (!byId.has(q.id)) {
          byId.set(q.id, {
            id: q.id,
            subject: 'Quant',
            topic: q.topic,
            year: q.year,
            q: q.q,
            img: q.img,
            opts: q.opts,
            ans: q.ans,
            sol: q.sol,
          });
        }
      }
    }
    // 3. Supabase fetch fallback for legacy numeric starred IDs
    for (const r of fetchedStars) {
      if (!byId.has(r.id)) byId.set(r.id, r);
    }
    return starredIds.map((id) => byId.get(id)).filter((x): x is StarredSnapshot => Boolean(x));
  }, [starredIds, starredMap, pinnacle, pyq2526, fetchedStars]);

  return (
    <div className="page-enter space-y-4 overflow-x-clip">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[24px] font-medium tracking-tight sm:text-[26px]">Mistake Vault</h1>
            {!isOnline && (
              <span
                className="rounded-full border px-2 py-0.5 text-[11px] font-semibold"
                style={{
                  borderColor: 'var(--warning-border)',
                  backgroundColor: 'var(--warning-bg)',
                  color: 'var(--warning)',
                }}
                title="Reviews save locally and sync automatically when back online"
              >
                Offline · syncs later
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            Solve each missed question right twice in a row to clear it permanently.
          </p>
        </div>

        <SegmentedTabs
          ariaLabel="Mistake Vault sections"
          value={tab}
          onChange={setTab}
          items={[
            { value: 'mistakes', label: `Mistakes (${dueCount} due · ${shadows.length})` },
            { value: 'starred', label: `Starred (${starredIds.length})` },
          ]}
        />
      </div>

      {tab === 'mistakes' && (
        <section className="tab-panel-enter studio-card overflow-hidden">
          {shadows.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <div
                className="mx-auto mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl border"
                style={{ backgroundColor: 'var(--success-bg)', borderColor: 'var(--success-border)', color: 'var(--success)' }}
                aria-hidden="true"
              >
                <Check className="icon-draw h-6 w-6" />
              </div>
              <h2 className="text-base font-semibold">Zero debt today</h2>
              <p className="mx-auto mt-1 max-w-sm text-sm" style={{ color: 'var(--text-secondary)' }}>
                Wrong answers from Topic Practice and Mock Tests land here automatically for quick spaced revision.
              </p>
              <button
                type="button"
                onClick={() => navigate('/practice')}
                className="btn-cta mt-4 min-h-[40px] rounded-xl px-4 py-2 text-xs font-semibold lg:min-h-0"
              >
                Start Topic Practice →
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-5 py-3.5 sm:px-6">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Filter mistakes by subject"
                    value={subjFilter}
                    onChange={(e) => setSubjFilter(e.target.value)}
                    className="input-studio h-9 px-3 py-1 text-xs font-medium"
                  >
                    <option value="">All Subjects</option>
                    <option value="Quant">Quant</option>
                    <option value="Reasoning">Reasoning</option>
                    <option value="English">English</option>
                    <option value="GS">GS</option>
                    <option value="Computer">Computer</option>
                  </select>
                  <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter mistakes by cause">
                    {(['', ...MISTAKE_TAGS] as const).map((t) => {
                      const cnt = t === ''
                        ? shadows.filter((s) => !subjFilter || s.subject === subjFilter).length
                        : shadows.filter((s) => (!subjFilter || s.subject === subjFilter) && s.mistakeTag === t).length;
                      const active = tagFilter === t;
                      return (
                        <button
                          key={t || 'all'}
                          type="button"
                          onClick={() => setTagFilter(t)}
                          className="min-h-[34px] tabular-nums rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors xl:min-h-[28px]"
                          style={{
                            borderColor: active ? 'var(--accent)' : 'var(--border)',
                            backgroundColor: active ? 'var(--accent-bg)' : 'var(--surface-2)',
                            color: active ? 'var(--accent)' : 'var(--text-secondary)',
                          }}
                        >
                          {t || 'All'} ({cnt})
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <ReportedQuestionsPill />
                  <button
                    type="button"
                    onClick={startZenQueue}
                    className="btn-cta inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold"
                  >
                    <Play className="h-3 w-3" aria-hidden="true" />
                    Re-attempt {dueCount > 0 ? `Due (${dueCount})` : `All (${filtered.length})`}
                  </button>
                  <div ref={exportMenuRef} className="relative">
                    <button
                      type="button"
                      aria-haspopup="menu"
                      aria-expanded={exportOpen}
                      disabled={exportingKind !== null}
                      onClick={() => setExportOpen((v) => !v)}
                      className="btn-subtle inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold disabled:opacity-50"
                    >
                      <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{exportingKind ? 'Building…' : 'Export'}</span>
                      <ChevronDown className="h-3 w-3 opacity-70" aria-hidden="true" />
                    </button>
                    {exportOpen && (
                      <div
                        role="menu"
                        className="absolute right-0 top-[calc(100%+6px)] z-30 min-w-[180px] overflow-hidden rounded-xl border p-1 shadow-lg"
                        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border-strong)' }}
                      >
                        <button
                          type="button"
                          role="menuitem"
                          onClick={async () => {
                            setExportOpen(false);
                            setExportingKind('weak');
                            try {
                              await exportWeakTypesCheatSheetPdf({ hunterName, shadows, solvedById, questionNotes });
                              emitToast('Exported Weak Types Cheat Sheet PDF', 'success');
                            } finally {
                              setExportingKind(null);
                            }
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium hover:bg-[var(--surface-hover)]"
                        >
                          <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                          Weak Types PDF
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          disabled={shadows.length === 0}
                          onClick={async () => {
                            setExportOpen(false);
                            setExportingKind('top20');
                            try {
                              await exportMistakesRevisionPdf(filtered.slice(0, 20), questionNotes, hunterName);
                              emitToast(`Exported top ${Math.min(20, filtered.length)} mistakes PDF`, 'success');
                            } finally {
                              setExportingKind(null);
                            }
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium hover:bg-[var(--surface-hover)] disabled:opacity-45"
                        >
                          <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                          Top 20 PDF
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          disabled={shadows.length === 0}
                          onClick={async () => {
                            setExportOpen(false);
                            setExportingKind('all');
                            try {
                              await exportMistakesRevisionPdf(filtered, questionNotes, hunterName);
                            } finally {
                              setExportingKind(null);
                            }
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium hover:bg-[var(--surface-hover)] disabled:opacity-45"
                        >
                          <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                          All Mistakes PDF
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setExportOpen(false);
                            window.print();
                          }}
                          className="flex w-full items-center gap-2 rounded-lg border-t px-2.5 py-2 text-left text-xs font-medium hover:bg-[var(--surface-hover)]"
                          style={{ borderColor: 'var(--border)' }}
                        >
                          <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                          Print sheet
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid-stagger divide-y divide-[var(--border)]">
                {filtered.length === 0 ? (
                  <div className="px-4 py-10 text-center">
                    <p className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
                      No mistakes match these filters.
                    </p>
                    <button
                      type="button"
                      onClick={() => { setSubjFilter(''); setTagFilter(''); }}
                      className="btn-subtle mt-3 rounded-lg px-3 py-1.5 text-xs font-semibold"
                    >
                      Reset filters
                    </button>
                  </div>
                ) : filtered.map((s) => {
                  const open = retryingId === s.id;
                  const streak = s.fixStreak ?? 0;
                  return (
                    <div
                      key={s.id}
                      className={`space-y-2.5 px-5 py-4 text-xs transition-colors sm:px-6 ${open ? '' : 'hover:bg-[var(--surface-hover)]'}`}
                      style={open ? { backgroundColor: 'var(--bg)' } : undefined}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <span className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                            {s.subject || 'Quant'} · {s.pattern || 'Practice'}
                          </span>
                          <span className="opacity-35" aria-hidden="true">·</span>
                          <span
                            className="tabular-nums font-mono text-[11px]"
                            style={{ color: streak >= 1 ? 'var(--success)' : 'var(--text-muted)' }}
                          >
                            {streak}/2 cleared
                          </span>
                          {s.mistakeTag && (
                            <span
                              className="rounded-md px-1.5 py-0.5 text-[11px] font-medium"
                              style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
                            >
                              {s.mistakeTag}
                            </span>
                          )}
                          {s.lastSec !== undefined && (
                            <span
                              className="tabular-nums font-mono text-[11px]"
                              style={{
                                color:
                                  s.prevSec !== undefined && s.lastSec < s.prevSec
                                    ? 'var(--success)'
                                    : 'var(--text-muted)',
                              }}
                            >
                              {s.prevSec !== undefined
                                ? `${s.prevSec.toFixed(0)}s → ${s.lastSec.toFixed(0)}s`
                                : `${s.lastSec.toFixed(0)}s`}
                            </span>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setSimilarSource({
                                id: s.id,
                                subject: s.subject || 'Quant',
                                topic: s.pattern || 'Practice',
                                subTopic: s.subTopic,
                                timeSec: s.targetSec,
                                passTag: s.passTag,
                                q: s.q || '',
                                opts: Array.isArray(s.opts) ? s.opts : [],
                                ans: s.ans ?? 0,
                                sol: s.sol || '',
                                shortcut: s.shortcut,
                              })
                            }
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-opacity hover:opacity-85 xl:min-h-[30px]"
                            style={{
                              borderColor: 'var(--border-strong)',
                              backgroundColor: 'var(--accent-bg)',
                              color: 'var(--accent)',
                            }}
                          >
                            <Layers className="h-3 w-3" aria-hidden="true" />
                            Similar
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRetryingId(open ? null : s.id);
                              setRetryPick(null);
                              if (!open) retryStartRef.current = Date.now();
                            }}
                            className="btn-subtle rounded-lg px-2.5 py-1 text-[11.5px] font-semibold"
                          >
                            {open ? 'Hide' : 'Revise'}
                          </button>
                          {s.q && (
                            <ReportQuestionButton
                              question={{
                                id: s.id,
                                subject: s.subject || 'Quant',
                                topic: s.pattern || s.subTopic || s.subject || 'General',
                                q: s.q,
                                opts: Array.isArray(s.opts) ? s.opts : [],
                                ans: s.ans ?? 0,
                                sol: s.sol,
                              }}
                              className="btn-subtle inline-flex h-7 w-7 items-center justify-center rounded-lg border"
                              iconClassName="h-3.5 w-3.5"
                            />
                          )}
                          <button
                            type="button"
                            onClick={() => removeShadow(s.id)}
                            className="btn-subtle inline-flex h-7 w-7 items-center justify-center rounded-lg"
                            aria-label="Remove mistake"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                      <p className="editorial-measure text-[14px] font-normal leading-relaxed">{renderMathText(s.q)}</p>

                      {open && (
                        <div className="space-y-2.5 pt-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span style={{ color: 'var(--text-muted)' }}>Cause:</span>
                            {MISTAKE_TAGS.map((tag) => {
                              const on = s.mistakeTag === tag;
                              return (
                                <button
                                  key={tag}
                                  type="button"
                                  aria-pressed={on}
                                  onClick={() => tagMistake(s.id, tag)}
                                  className="rounded-full border px-2 py-0.5 font-semibold"
                                  style={{
                                    borderColor: on ? 'var(--accent)' : 'var(--border)',
                                    backgroundColor: on ? 'var(--accent-bg)' : 'var(--surface)',
                                    color: on ? 'var(--accent)' : 'var(--text-secondary)',
                                  }}
                                >
                                  {tag}
                                </button>
                              );
                            })}
                          </div>

                          <div>
                            <input
                              type="text"
                              maxLength={240}
                              aria-label="Personal note for this question"
                              placeholder="My note / shortcut trick…"
                              value={questionNotes[s.id] ?? ''}
                              onChange={(e) => setQuestionNote(s.id, e.target.value)}
                              className="input-studio w-full px-2.5 py-1.5 text-[11.5px]"
                            />
                          </div>

                          {Array.isArray(s.opts) &&
                            s.opts.map((opt, oi) => {
                              const right = oi === s.ans;
                              let border = 'var(--border)';
                              let bg = 'var(--surface)';
                              if (retryPick !== null) {
                                if (right) {
                                  border = 'var(--success)';
                                  bg = 'var(--success-bg)';
                                } else if (retryPick === oi) {
                                  border = 'var(--danger)';
                                  bg = 'var(--danger-bg)';
                                }
                              }
                              return (
                                <button
                                  key={oi}
                                  type="button"
                                  disabled={retryPick !== null}
                                  onClick={() => {
                                    setRetryPick(oi);
                                    const dt = retryStartRef.current > 0 ? (Date.now() - retryStartRef.current) / 1000 : undefined;
                                    const res = reviewShadow(s.id, right, dt);
                                    const timeNote = dt ? ` (${dt.toFixed(1)}s)` : '';
                                    if (res.cleared) {
                                      emitToast(`Mastered · 2× right${timeNote} — cleared from Vault`, 'success');
                                      setRetryingId(null);
                                    } else if (right) {
                                      emitToast(`1/2 right${timeNote} — solve once more tomorrow`, 'success');
                                    } else {
                                      emitToast(`Streak reset to 0/2${timeNote} — check solution`, 'warning');
                                    }
                                  }}
                                  className="w-full rounded-lg border px-3 py-2 text-left text-xs"
                                  style={{ borderColor: border, backgroundColor: bg }}
                                >
                                  {renderMathText(opt)}
                                </button>
                              );
                            })}
                          {retryPick !== null && (
                            <div className="space-y-2 pt-1">
                              {(s.sol || s.shortcut) && (
                                <SolutionCard sol={s.sol} shortcut={s.shortcut} subject={s.subject} questionId={s.id} />
                              )}
                              {retryPick === s.ans && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    removeShadow(s.id);
                                    setRetryingId(null);
                                  }}
                                  className="btn-subtle inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11.5px] font-semibold"
                                  style={{ color: 'var(--success)' }}
                                >
                                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                  Clear Immediately
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>
      )}

      {tab === 'starred' && (
        <section className="tab-panel-enter studio-card overflow-hidden">
          {starredIds.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <div
                className="mx-auto mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl border"
                style={{ backgroundColor: 'var(--surface-2)', borderColor: 'var(--border)', color: 'var(--warning)' }}
                aria-hidden="true"
              >
                <Star className="h-5 w-5" />
              </div>
              <h2 className="text-base font-semibold">No Starred PYQs Yet</h2>
              <p className="mx-auto mt-1 max-w-sm text-sm" style={{ color: 'var(--text-secondary)' }}>
                Tap the Star button on any tricky question during Practice to save it here.
              </p>
              <button
                type="button"
                onClick={() => navigate('/practice')}
                className="btn-cta mt-4 min-h-[40px] rounded-xl px-4 py-2 text-xs font-semibold lg:min-h-0"
              >
                Start Topic Practice →
              </button>
            </div>
          ) : (
            <div className="grid-stagger divide-y divide-[var(--border)]">
              {starredItems.map((q) => (
                <div
                  key={q.id}
                  className="space-y-1.5 px-5 py-4 text-xs transition-colors hover:bg-[var(--surface-hover)] sm:px-6"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold" style={{ color: 'var(--accent)' }}>
                      {q.subject} · {q.topic}
                      {q.year ? ` · ${q.year}` : ''}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <ReportQuestionButton
                        question={{
                          id: q.id,
                          subject: q.subject,
                          topic: q.topic,
                          year: q.year,
                          q: q.q,
                          img: q.img,
                          opts: q.opts,
                          ans: q.ans,
                          sol: q.sol,
                        }}
                        className="btn-subtle rounded-lg px-2 py-1 text-[11px]"
                        iconClassName="h-3 w-3"
                      />
                      <button
                        type="button"
                        onClick={() => toggleStarId(q.id)}
                        className="btn-subtle rounded-lg px-2 py-1 text-[11px]"
                      >
                        Unstar
                      </button>
                    </div>
                  </div>
                  {q.img ? (
                    <div className="q-scan-frame">
                      <img
                        src={q.img}
                        alt={`${q.topic} question`}
                        loading="lazy" decoding="async"
                        className="q-scan-img max-h-[340px]"
                      />
                    </div>
                  ) : (
                    <p className="text-[13.5px] font-medium leading-relaxed">{renderMathText(q.q)}</p>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <div style={{ color: 'var(--success)' }}>
                      <strong>Ans:</strong> {renderMathText(q.opts[q.ans])}
                    </div>
                    {(q.sol || q.shortcut) && (
                      <button
                        type="button"
                        onClick={() => setOpenStarSol((prev) => ({ ...prev, [q.id]: !prev[q.id] }))}
                        className="btn-subtle rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                      >
                        {openStarSol[q.id] ? 'Hide Solution' : 'Show Solution'}
                      </button>
                    )}
                  </div>
                  {openStarSol[q.id] && (q.sol || q.shortcut) && (
                    <SolutionCard sol={q.sol} shortcut={q.shortcut} topic={q.topic} subject={q.subject} questionId={q.id} />
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}
      {similarSource && (
        <Suspense fallback={null}><SimilarPracticeModal source={similarSource} onClose={() => setSimilarSource(null)} /></Suspense>
      )}

      {/* Full-Screen Mistake Vault Zen Re-attempt Queue */}
      {zenQueue.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Mistake review queue"
          className="zen-backdrop fixed inset-0 z-50 flex flex-col overflow-y-auto"
          style={{ color: 'var(--text)' }}
        >
          <div className="sticky top-0 z-20 flex items-center justify-between border-b border-[var(--border)] px-4 py-3 sm:px-6" style={{ backgroundColor: 'var(--bg)' }}>
            <button
              type="button"
              onClick={() => {
                if (zenSummary) {
                  setZenQueue([]);
                  setZenSummary(false);
                } else {
                  setZenSummary(true);
                }
              }}
              className="btn-subtle inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              {zenSummary ? 'Back to Vault' : 'Stop Queue'}
            </button>
            {!zenSummary && (
              <div className="flex items-center gap-2">
                <div className="shrink-0 whitespace-nowrap font-mono text-xs font-semibold tabular-nums">
                  {zenIdx + 1}/{zenQueue.length} · <span style={{ color: 'var(--text-muted)' }}>{zenElapsed.toFixed(0)}s</span>
                </div>
                <button
                  type="button"
                  onClick={() => setRoughOpen((v) => !v)}
                  aria-label="Toggle rough sheet"
                  aria-pressed={roughOpen}
                  className="btn-subtle inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                  style={roughOpen ? { borderColor: 'var(--accent)', backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' } : undefined}
                >
                  <PenTool className="h-3 w-3" aria-hidden="true" />
                  <span className="hidden sm:inline">Rough</span>
                </button>
                {zenCurrent && zenCurrent.q && (
                  <ReportQuestionButton
                    question={{
                      id: zenCurrent.id,
                      subject: zenCurrent.subject || 'Quant',
                      topic: zenCurrent.pattern || zenCurrent.subTopic || zenCurrent.subject || 'General',
                      q: zenCurrent.q,
                      opts: zenCurrent.opts ?? [],
                      ans: zenCurrent.ans ?? 0,
                      sol: zenCurrent.sol,
                    }}
                    className="btn-subtle h-7 w-7 rounded-lg border"
                    iconClassName="h-3.5 w-3.5"
                    onSkipNext={handleZenNext}
                  />
                )}
              </div>
            )}
          </div>

          <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-4 py-8">
            {zenSummary ? (
              <div className="studio-card space-y-4 p-6 text-center sm:p-8">
                <div className="text-xs font-semibold" style={{ color: 'var(--accent)' }}>
                  Mistake Vault Queue Complete
                </div>
                <h2 className="text-2xl font-semibold tabular-nums">
                  {zenRight} / {Math.max(1, zenIdx + (zenPick !== null ? 1 : 0))} Right
                </h2>
                <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                  {zenCleared > 0
                    ? `${zenCleared} mistake${zenCleared === 1 ? '' : 's'} fully cleared from your vault.`
                    : 'Every attempted card updated its spaced-repetition interval.'}
                </p>
                <div className="flex justify-center gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setZenQueue([]);
                      setZenSummary(false);
                    }}
                    className="btn-cta rounded-xl px-5 py-2.5 text-xs font-semibold"
                  >
                    Back to Vault
                  </button>
                </div>
              </div>
            ) : zenCurrent ? (
              <div key={zenCurrent.id} className="studio-card tab-panel-enter space-y-4 p-5 sm:p-6">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                  <span className="rounded-full px-2.5 py-0.5" style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}>
                    {zenCurrent.subject || 'Quant'} · {zenCurrent.pattern || 'Practice'}
                  </span>
                  {zenCurrent.mistakeTag && (
                    <span className="rounded-full px-2 py-0.5" style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}>
                      {zenCurrent.mistakeTag}
                    </span>
                  )}
                  <span className="rounded-full border px-2 py-0.5 tabular-nums" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
                    {zenCurrent.fixStreak ?? 0}/2 cleared
                  </span>
                </div>
                <p className="text-[16px] font-semibold leading-relaxed sm:text-[17px]">
                  {renderMathText(zenCurrent.q)}
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {(zenCurrent.opts ?? []).map((opt, oi) => {
                    const locked = zenPick !== null;
                    const isRight = oi === (zenCurrent.ans ?? 0);
                    const isPick = oi === zenPick;
                    return (
                      <button
                        key={oi}
                        type="button"
                        disabled={locked}
                        onClick={() => handleZenPick(oi)}
                        className="flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-left text-[13.5px] transition-colors"
                        style={{
                          borderColor: locked
                            ? isRight
                              ? 'var(--success)'
                              : isPick
                                ? 'var(--danger)'
                                : 'var(--border)'
                            : 'var(--border)',
                          backgroundColor: locked
                            ? isRight
                              ? 'var(--success-bg)'
                              : isPick
                                ? 'var(--danger-bg)'
                                : 'var(--bg)'
                            : 'var(--bg)',
                        }}
                      >
                        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border font-mono text-[11px] font-semibold" style={{ borderColor: 'var(--border)' }}>
                          {['A', 'B', 'C', 'D', 'E'][oi] ?? oi + 1}
                        </span>
                        <span className="min-w-0 flex-1 leading-snug">{renderMathText(opt)}</span>
                        {locked && isRight && <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: 'var(--success)' }} aria-hidden="true" />}
                        {locked && isPick && !isRight && <XCircle className="h-4 w-4 shrink-0" style={{ color: 'var(--danger)' }} aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>

                {zenPick !== null && (
                  <div className="space-y-3 pt-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className="rounded-full px-3 py-1 text-xs font-semibold"
                        style={{
                          backgroundColor: zenPick === (zenCurrent.ans ?? 0) ? 'var(--success-bg)' : 'var(--danger-bg)',
                          color: zenPick === (zenCurrent.ans ?? 0) ? 'var(--success)' : 'var(--danger)',
                        }}
                      >
                        {zenPick === (zenCurrent.ans ?? 0) ? 'Nailed it! SRS advanced' : 'Still tricky — stays in due queue'}
                      </span>
                      <button
                        type="button"
                        onClick={handleZenNext}
                        className="btn-cta inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
                      >
                        {zenIdx + 1 >= zenQueue.length ? 'Finish Queue' : 'Next Mistake'}
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    <SolutionCard sol={zenCurrent.sol} shortcut={zenCurrent.shortcut} subject={zenCurrent.subject} questionId={zenCurrent.id} />
                  </div>
                )}
              </div>
            ) : null}
          </div>
          <Suspense fallback={null}><RoughSheet
            open={roughOpen}
            onClose={() => setRoughOpen(false)}
            contextLabel="Mistake Queue"
          /></Suspense>
        </div>
      )}
    </div>
  );
}
