import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cloud,
  FileText,
  Flame,
  Headphones,
  Layers,
  NotebookPen,
  RefreshCw,
  Search,
  Shuffle,
  Sparkles,
  Swords,
  Zap,
} from 'lucide-react';
import {
  GS_CHAPTERS,
  GS_PACE_SPECS,
  GS_SUBJECTS,
  GS_SUBJECT_BY_ID,
  GS_TIER_META,
  computeGsPlan,
  formatGsShortDate,
  type GsChapterDef,
  type GsTier,
} from '@/lib/gsPlan';
import { computeGsMemoryLoop, type GsRetentionState } from '@/lib/gsRetention';
import {
  type GsV2Chapter,
  type GsV2Episode,
  type GsV2Index,
  getGsV2Chapter,
  loadGsV2Index,
} from '@/lib/gsV2Data';
import { type GsPlanPace, getIstDateStr } from '@/lib/types';
import { pullCloudProgress, pushCloudProgress } from '@/lib/cloudSync';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store/useAppStore';
import { emitToast } from '@/components/ToastHost';
import {
  GS_DAILY_MICRO_GOAL,
  buildRedChaptersDeck,
  buildReelsDeck,
  buildRescueDeck,
  computeStealthSummary,
} from '@/lib/gsStealthSrs';
import { CommuteAudioModal, ReelsFeedModal } from '@/components/GsStealthModes';
import { GsEpisodePlayer } from '@/components/GsEpisodePlayer';

type GsViewTab = 'today' | 'subjects' | 'syllabus' | 'retention';
type FilterMode = 'all' | 'pending' | 'done' | 'due' | 'notes';

function retentionTone(state: GsRetentionState): { fg: string; bg: string; bar: string } {
  if (state === 'fresh') return { fg: 'var(--success)', bg: 'var(--success-bg)', bar: 'var(--success)' };
  if (state === 'at_risk') return { fg: 'var(--danger)', bg: 'var(--danger-bg)', bar: 'var(--danger)' };
  return { fg: 'var(--warning)', bg: 'var(--warning-bg)', bar: 'var(--warning)' };
}

function boxBadgeStyle(box?: number, due?: boolean): { label: string; bg: string; fg: string } {
  if (due) return { label: `Box ${box ?? 1} · Due`, bg: 'var(--warning-bg)', fg: 'var(--warning)' };
  const b = box ?? 1;
  if (b >= 4) return { label: `Box ${b}`, bg: 'var(--success-bg)', fg: 'var(--success)' };
  return { label: `Box ${b}`, bg: 'var(--accent-bg)', fg: 'var(--accent)' };
}

export function GsRoadmapPanel() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    gsPlan,
    gsV2,
    syncStatus,
    lastSyncTs,
    session,
    setGsPlanMeta,
    toggleGsChapterDone,
    advanceGsChapterPages,
    reviewGsChapter,
    setGsChapterNote,
    setGsV2Lang,
    completeGsV2Episode,
    recordGsV2RevengeResult,
    recordGsStealthCard,
    submitGsV2CardReport,
  } = useAppStore(
    useShallow((s) => ({ gsPlan: s.gsPlan, gsV2: s.gsV2, syncStatus: s.syncStatus, lastSyncTs: s.lastSyncTs, session: s.session, setGsPlanMeta: s.setGsPlanMeta, toggleGsChapterDone: s.toggleGsChapterDone, advanceGsChapterPages: s.advanceGsChapterPages, reviewGsChapter: s.reviewGsChapter, setGsChapterNote: s.setGsChapterNote, setGsV2Lang: s.setGsV2Lang, completeGsV2Episode: s.completeGsV2Episode, recordGsV2RevengeResult: s.recordGsV2RevengeResult, recordGsStealthCard: s.recordGsStealthCard, submitGsV2CardReport: s.submitGsV2CardReport })),
  );
  const todayStr = getIstDateStr();
  const lang = gsV2?.lang ?? 'en';

  const plan = useMemo(() => computeGsPlan(gsPlan, todayStr), [gsPlan, todayStr]);

  const [view, setView] = useState<GsViewTab>('today');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState('');

  const [v2Index, setV2Index] = useState<GsV2Index | null>(null);
  const [activeEp, setActiveEp] = useState<{
    planChapter: GsChapterDef;
    chapter: GsV2Chapter;
    episode: GsV2Episode;
    epIndex: number;
    openSheet?: boolean;
  } | null>(null);
  const [revengeOpen, setRevengeOpen] = useState(false);
  const [mixedRecallOpen, setMixedRecallOpen] = useState(false);
  const [stealthMode, setStealthMode] = useState<null | 'rescue' | 'reels' | 'twins' | 'red'>(null);
  const [stealthSubject, setStealthSubject] = useState('all');
  const [commuteOpen, setCommuteOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    void loadGsV2Index().then((idx) => {
      if (alive) setV2Index(idx);
    });
    return () => {
      alive = false;
    };
  }, []);

  // Support direct deep-links (?mode=rescue|reels|twins|audio|heatmap) from Dashboard & Command Palette
  useEffect(() => {
    const mode = searchParams.get('mode');
    if (!mode || !v2Index) return;
    if (mode === 'rescue' || mode === 'reels' || mode === 'twins' || mode === 'red') {
      setStealthSubject('all');
      setStealthMode(mode);
    } else if (mode === 'audio') {
      setCommuteOpen(true);
    } else if (mode === 'heatmap') {
      setView('retention');
    }
    const next = new URLSearchParams(searchParams);
    next.delete('mode');
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, v2Index]);

  const defaultOpenId = plan.todayCoreBites[0]?.subjectId ?? 'polity';
  const [openSubjects, setOpenSubjects] = useState<Record<string, boolean>>({
    [defaultOpenId]: true,
  });

  const toggleSubject = (id: string) =>
    setOpenSubjects((prev) => ({ ...prev, [id]: !prev[id] }));

  const openNoteEditor = (ch: GsChapterDef) => {
    if (editingNoteId === ch.id) {
      setEditingNoteId(null);
      return;
    }
    setEditingNoteId(ch.id);
    setDraftNote(plan.config.chapters[ch.id]?.note ?? '');
  };

  const saveNote = (chId: string) => {
    setGsChapterNote(chId, draftNote);
    setEditingNoteId(null);
    emitToast('Memory hook saved & synced.', 'success');
  };

  const launchGsPyqs = (subjectId: keyof typeof GS_SUBJECT_BY_ID) => {
    const meta = GS_SUBJECT_BY_ID[subjectId];
    navigate(`/practice?subject=GS&topic=${encodeURIComponent(meta.practiceTopic)}`);
  };

  const markBiteRead = (ch: GsChapterDef) => {
    const already = Boolean(plan.config.chapters[ch.id]?.done);
    toggleGsChapterDone(ch.id);
    if (!already) emitToast(`Marked "${ch.title}" read · Box 1 recall tomorrow!`, 'success');
  };

  const openEpisode = (planCh: GsChapterDef, v2Ch: GsV2Chapter, epIndex = 0, openSheet = false) => {
    const ep = v2Ch.episodes[epIndex] ?? v2Ch.episodes[0];
    if (!ep) return;
    setActiveEp({ planChapter: planCh, chapter: v2Ch, episode: ep, epIndex, openSheet });
  };

  const epProgress = gsV2?.episodes ?? {};
  const completedEpCount = useMemo(
    () => Object.values(epProgress).filter((e) => e.completed).length,
    [epProgress]
  );

  const memoryLoop = useMemo(
    () => computeGsMemoryLoop({ gsPlan: plan.config, gsV2, v2Index, todayStr }),
    [plan.config, gsV2, v2Index, todayStr]
  );
  const stealth = useMemo(
    () => computeStealthSummary({ v2Index, gsV2, todayStr }),
    [v2Index, gsV2, todayStr]
  );
  const [activeStealthDeck, setActiveStealthDeck] = useState<ReturnType<typeof buildRescueDeck>>([]);
  const nowMs = Date.now();

  // Snapshot deck ONLY when opening a stealth mode or changing subject filter (never reshuffle mid-session when SRS updates!)
  useEffect(() => {
    if (!stealthMode) {
      setActiveStealthDeck([]);
      return;
    }
    if (stealthMode === 'rescue') {
      setActiveStealthDeck(buildRescueDeck(v2Index, gsV2, 12));
    } else if (stealthMode === 'twins') {
      setActiveStealthDeck(buildReelsDeck(v2Index, gsV2, { onlyTwins: true, subjectSlug: stealthSubject }));
    } else if (stealthMode === 'red') {
      setActiveStealthDeck(buildRedChaptersDeck(v2Index, gsV2, stealth.redChapterIds, 15));
    } else {
      setActiveStealthDeck(buildReelsDeck(v2Index, gsV2, { subjectSlug: stealthSubject }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stealthMode, stealthSubject, v2Index]);
  const dueEpisodes = memoryLoop.dueEpisodes;

  const revengeCards = useMemo(() => {
    if (!v2Index) return [];
    const out: Array<{ episodeId: string; card: GsV2Episode['cards'][number]; title: string }> = [];
    for (const item of Object.values(gsV2?.revengeQueue ?? {})) {
      const ref = v2Index.cardsByKey.get(`${item.episodeId}::${item.cardId}`);
      if (ref) {
        out.push({
          episodeId: item.episodeId,
          card: ref.card,
          title: `${ref.chapter.title} · ${ref.episode.short_title}`,
        });
      }
    }
    return out;
  }, [v2Index, gsV2?.revengeQueue]);

  const liveChapters = useMemo(
    () => GS_CHAPTERS.filter((c) => Boolean(getGsV2Chapter(v2Index, c))),
    [v2Index]
  );

  const nextHeroChapter = useMemo(() => {
    const firstUnfinished = liveChapters.find((ch) => {
      const v2 = getGsV2Chapter(v2Index, ch);
      return v2 && v2.episodes.some((ep) => !epProgress[ep.id]?.completed);
    });
    return firstUnfinished ?? liveChapters[0] ?? null;
  }, [liveChapters, v2Index, epProgress]);

  const nextHeroV2 = nextHeroChapter ? getGsV2Chapter(v2Index, nextHeroChapter) : null;
  const nextHeroEpIdx = nextHeroV2
    ? Math.max(0, nextHeroV2.episodes.findIndex((ep) => !epProgress[ep.id]?.completed))
    : 0;

  const normQ = query.trim().toLowerCase();

  const matchesFilter = (ch: GsChapterDef): boolean => {
    const p = plan.config.chapters[ch.id];
    const done = Boolean(p?.done);
    const due = done && (p?.dueDate ?? '') <= todayStr;
    if (filter === 'pending' && done) return false;
    if (filter === 'done' && !done) return false;
    if (filter === 'due' && !due) return false;
    if (filter === 'notes' && !p?.note?.trim()) return false;
    if (normQ) {
      const subjName = GS_SUBJECT_BY_ID[ch.subjectId].name.toLowerCase();
      return (
        ch.title.toLowerCase().includes(normQ) ||
        subjName.includes(normQ) ||
        String(ch.pageStart).includes(normQ)
      );
    }
    return true;
  };

  const filteredChaptersBySubj = useMemo(() => {
    const map = new Map<string, GsChapterDef[]>();
    for (const ch of GS_CHAPTERS) {
      if (!matchesFilter(ch)) continue;
      const list = map.get(ch.subjectId) ?? [];
      list.push(ch);
      map.set(ch.subjectId, list);
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan.config.chapters, view, filter, normQ, todayStr, v2Index]);

  const tiers: GsTier[] = [1, 2, 3, 4];
  const epTotal = v2Index?.totalEpisodes ?? 0;
  const epPct = Math.round((completedEpCount / Math.max(1, epTotal)) * 100);
  const dueTotal = dueEpisodes.length + plan.dueReviews.length;

  const renderEpisodePills = (planCh: GsChapterDef, v2Ch: GsV2Chapter) => (
    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
      {v2Ch.episodes.map((ep, ei) => {
        const epState = epProgress[ep.id];
        const done = Boolean(epState?.completed);
        const isDue = done && Boolean(epState?.nextReviewAt && epState.nextReviewAt <= nowMs);
        return (
          <button
            key={ep.id}
            type="button"
            onClick={() => openEpisode(planCh, v2Ch, ei, false)}
            className="inline-flex h-auto min-h-[36px] lg:min-h-[32px] max-w-full items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-left text-[11.5px] font-medium leading-snug transition-colors hover:border-[var(--accent)]"
            style={{
              borderColor: isDue
                ? 'var(--warning)'
                : done
                  ? 'var(--success-border)'
                  : 'var(--border)',
              backgroundColor: isDue
                ? 'var(--warning-bg)'
                : done
                  ? 'var(--success-bg)'
                  : 'var(--bg)',
              color: isDue ? 'var(--warning)' : done ? 'var(--success)' : 'var(--text)',
            }}
          >
            {done ? (
              <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
            ) : (
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: isDue ? 'var(--warning)' : 'var(--accent)' }}
                aria-hidden="true"
              />
            )}
            <span className="min-w-0 break-words">{ep.short_title}</span>
          </button>
        );
      })}
      <button
        type="button"
        onClick={() => openEpisode(planCh, v2Ch, 0, true)}
        className="inline-flex h-auto min-h-[36px] lg:min-h-[32px] max-w-full items-center gap-1.5 rounded-lg border border-dashed px-2.5 py-1.5 text-[11.5px] font-medium leading-snug transition-colors hover:border-[var(--accent)]"
        style={{
          borderColor: 'var(--border-strong)',
          backgroundColor: 'transparent',
          color: 'var(--text-secondary)',
        }}
      >
        <FileText className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>Cheat Sheet</span>
        <span className="tabular-nums opacity-70">{v2Ch.cheat_sheet.length}</span>
      </button>
    </div>
  );

  const renderChapterRow = (ch: GsChapterDef) => {
    const prog = plan.config.chapters[ch.id];
    const done = Boolean(prog?.done);
    const due = done && (prog?.dueDate ?? '') <= todayStr;
    const badge = done ? boxBadgeStyle(prog?.box, due) : null;
    const isEditing = editingNoteId === ch.id;
    const v2Ch = getGsV2Chapter(v2Index, ch);
    const epDoneCnt = v2Ch
      ? v2Ch.episodes.filter((ep) => epProgress[ep.id]?.completed).length
      : 0;
    const chRet = memoryLoop.byChapterId.get(ch.id);
    const rTone = chRet && chRet.state !== 'unseen' ? retentionTone(chRet.state) : null;

    return (
      <div key={ch.id} className="px-5 py-3.5 transition-colors hover:bg-[var(--surface-hover)] sm:px-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <button
              type="button"
              onClick={() => markBiteRead(ch)}
              aria-label={done ? `Mark ${ch.title} unread` : `Mark ${ch.title} read`}
              className="relative mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors before:absolute before:-inset-2"
              style={{
                borderColor: done ? 'var(--success)' : 'var(--border-strong)',
                backgroundColor: done ? 'var(--success)' : 'transparent',
                color: 'var(--success-ink)',
              }}
            >
              {done && <Check className="h-3 w-3" aria-hidden="true" />}
            </button>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-5 font-mono text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  {String(ch.chapterNo).padStart(2, '0')}
                </span>
                <span className={`text-[14px] font-semibold tracking-tight ${done ? 'line-through opacity-70' : ''}`}>
                  {ch.title}
                </span>
                {badge && (
                  <span
                    className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                    style={{ backgroundColor: badge.bg, color: badge.fg }}
                  >
                    {badge.label}
                  </span>
                )}
                {chRet && rTone && (
                  <span
                    className="rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums"
                    style={{ backgroundColor: rTone.bg, color: rTone.fg }}
                    title={`Memory retention ${chRet.retentionPct}% · ${chRet.boxLabel}`}
                  >
                    {chRet.retentionPct}%
                  </span>
                )}
              </div>
              <div className="mt-1 pl-7 text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                pp. {ch.pageStart === ch.pageEnd ? ch.pageStart : `${ch.pageStart}–${ch.pageEnd}`} · {ch.pages}p
                {v2Ch && ` · ${epDoneCnt}/${v2Ch.episodes.length} episodes`}
                {done && prog?.dueDate && !due && ` · Recall ${formatGsShortDate(prog.dueDate)}`}
              </div>
              {v2Ch && <div className="pl-7">{renderEpisodePills(ch, v2Ch)}</div>}
              {prog?.note && !isEditing && (
                <div
                  className="ml-7 mt-2 rounded-lg border px-3 py-1.5 text-xs leading-relaxed"
                  style={{
                    borderColor: 'var(--border)',
                    backgroundColor: 'var(--surface-2)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {prog.note}
                </div>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 pl-8 sm:pl-0">
            {due && (
              <button
                type="button"
                onClick={() => {
                  reviewGsChapter(ch.id, true);
                  emitToast(`Promoted "${ch.title}" to next recall box!`, 'success');
                }}
                className="btn-subtle h-8 rounded-lg px-2.5 text-[11px] font-semibold"
                style={{ color: 'var(--success)' }}
              >
                Recall ✓
              </button>
            )}
            <button
              type="button"
              onClick={() => openNoteEditor(ch)}
              title="Memory hook / mnemonic"
              aria-label={`Edit memory hook for ${ch.title}`}
              className="btn-ghost inline-flex h-8 w-8 items-center justify-center rounded-lg border"
              style={{
                borderColor: prog?.note || isEditing ? 'var(--accent)' : 'var(--border)',
                color: prog?.note || isEditing ? 'var(--accent)' : 'var(--text-muted)',
              }}
            >
              <NotebookPen className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => launchGsPyqs(ch.subjectId)}
              className="btn-subtle h-8 rounded-lg px-2.5 text-[11.5px] font-semibold"
            >
              PYQs
            </button>
          </div>
        </div>

        {isEditing && (
          <div className="ml-8 mt-2.5 space-y-1.5">
            <textarea
              rows={2}
              maxLength={280}
              value={draftNote}
              onChange={(e) => setDraftNote(e.target.value)}
              placeholder="Key articles, dates, rivers, mnemonics (max 280 chars)…"
              className="input-studio w-full px-3 py-2 text-base sm:text-xs"
            />
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setEditingNoteId(null)}
                className="btn-subtle min-h-[36px] rounded-lg px-3 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => saveNote(ch.id)}
                className="btn-cta inline-flex h-8 items-center gap-1 rounded-lg px-3 text-[11px] font-semibold"
              >
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                Save
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Clean Page Header (matches Quant Roadmap 1-to-1) */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold tracking-tight sm:text-[26px]">GS Roadmap</h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            <span>
              Fatman 2026 · {GS_SUBJECTS.length} subjects · {plan.totalChapters} chapters · {plan.totalPages} pages
            </span>
            {session && (
              <button
                type="button"
                disabled={syncStatus === 'syncing'}
                onClick={async () => {
                  const ok = await pullCloudProgress();
                  if (ok) {
                    await pushCloudProgress(false);
                    emitToast('GS progress synced to cloud.', 'success');
                  } else {
                    emitToast('Sync failed — saved locally.', 'info');
                  }
                }}
                title="Click to sync GS progress across devices now"
                className="inline-flex min-h-[36px] items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-opacity hover:opacity-85 disabled:opacity-60 lg:min-h-0 lg:px-2 lg:py-0.5 lg:text-[10.5px]"
                style={{
                  borderColor: syncStatus === 'error' ? 'var(--danger)' : 'var(--border)',
                  backgroundColor: 'var(--surface)',
                  color: syncStatus === 'error' ? 'var(--danger)' : syncStatus === 'synced' ? 'var(--success)' : 'var(--text-muted)',
                }}
              >
                <Cloud className={`h-3 w-3 ${syncStatus === 'syncing' ? 'animate-pulse' : ''}`} aria-hidden="true" />
                {syncStatus === 'syncing'
                  ? 'Syncing…'
                  : syncStatus === 'error'
                    ? 'Retry sync'
                    : lastSyncTs
                      ? `Synced ${new Date(lastSyncTs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                      : 'Cloud sync'}
              </button>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <div
            className="inline-flex items-center rounded-xl border p-0.5"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--seg-track-bg, var(--surface-2))' }}
            role="group"
            aria-label="Card language"
          >
            {(['en', 'hi'] as const).map((l) => (
              <button
                key={l}
                type="button"
                aria-pressed={lang === l}
                onClick={() => setGsV2Lang(l)}
                className="min-h-[36px] rounded-lg px-2.5 text-[11.5px] font-semibold transition-colors lg:h-8 lg:min-h-0"
                style={{
                  backgroundColor: lang === l ? 'var(--seg-active-bg, var(--surface))' : 'transparent',
                  color: lang === l ? 'var(--seg-active-ink, var(--text))' : 'var(--text-secondary)',
                  boxShadow: lang === l ? 'var(--seg-active-shadow, var(--shadow-sm))' : 'none',
                }}
              >
                {l === 'en' ? 'EN' : 'Hinglish'}
              </button>
            ))}
          </div>

          <div
            className="inline-flex items-center rounded-xl border p-0.5"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--seg-track-bg, var(--surface-2))' }}
            role="group"
            aria-label="GS daily reading pace"
          >
            {(['steady', 'balanced', 'sprint'] as GsPlanPace[]).map((pId) => {
              const sp = GS_PACE_SPECS[pId];
              const active = plan.config.pace === pId;
              return (
                <button
                  key={pId}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setGsPlanMeta({ pace: pId })}
                  className="min-h-[36px] rounded-lg px-2.5 text-[11.5px] font-semibold transition-colors lg:h-8 lg:min-h-0"
                  style={{
                    backgroundColor: active ? 'var(--seg-active-bg, var(--surface))' : 'transparent',
                    color: active ? 'var(--seg-active-ink, var(--text))' : 'var(--text-secondary)',
                    boxShadow: active ? 'var(--seg-active-shadow, var(--shadow-sm))' : 'none',
                  }}
                >
                  {sp.shortLabel}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Unified Executive Summary Card (Single Calm Focal Point — Zero KPI Box Soup) */}
      <section
        data-spotlight
        className="studio-card hero-surface hero-sheen relative grid overflow-hidden lg:grid-cols-[minmax(0,1.52fr)_minmax(290px,1fr)]"
        style={{
          background:
            'radial-gradient(540px circle at 8% -15%, color-mix(in srgb, var(--accent) 16%, transparent), transparent 58%), radial-gradient(460px circle at 95% 110%, rgba(16,185,129,0.10), transparent 55%), var(--surface)',
        }}
      >
        <span
          className="pointer-events-none absolute bottom-5 left-0 top-5 w-[3px] rounded-r-full"
          style={{ backgroundColor: revengeCards.length > 0 ? 'var(--danger)' : 'var(--accent)' }}
          aria-hidden="true"
        />

        {/* Left: Next Interactive Chapter */}
        <div className="flex flex-col justify-between gap-4 p-5 pl-6 sm:p-6 sm:pl-7">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className="inline-flex items-center gap-1.5 text-xs font-medium"
                style={{ color: 'var(--text-muted)' }}
                title="Active-recall engine: read hook → myth/fact swipe → lookalike twins → rapid quiz"
              >
                <span className="rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold" style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}>
                  v3.5
                </span>
                {v2Index ? `${v2Index.liveSummary} · 14-step active recall` : 'Interactive GS · active recall'}
              </span>
              <span
                className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums"
                style={{
                  backgroundColor: revengeCards.length > 0 ? 'var(--danger-bg)' : 'var(--success-bg)',
                  color: revengeCards.length > 0 ? 'var(--danger)' : 'var(--success)',
                }}
              >
                {revengeCards.length > 0
                  ? `${revengeCards.length} shaky`
                  : `${v2Index?.totalChapters ?? 0} chapters live`}
              </span>
            </div>

            <h2 className="mt-2.5 text-2xl font-bold tracking-tight sm:text-[27px]">
              {nextHeroChapter ? nextHeroChapter.title : 'GS Multi-Episode Roadmap'}
            </h2>

            {v2Index && (
              <p className="mt-1.5 text-[13px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                {v2Index.totalEpisodes} episodes · {v2Index.totalCards.toLocaleString('en-IN')} activities · {v2Index.totalSheetFacts} cheat facts
              </p>
            )}
          </div>

          <div className="space-y-4">
            <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
              <div
                className="h-full rounded-full transition-[width] duration-500"
                style={{
                  width: `${epPct}%`,
                  background: 'linear-gradient(90deg, var(--accent), var(--success))',
                }}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setStealthMode('rescue')}
                className="btn-cta inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold"
              >
                <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                2-Min Rescue
              </button>
              {nextHeroChapter && nextHeroV2 && (
                <button
                  type="button"
                  onClick={() => openEpisode(nextHeroChapter, nextHeroV2, nextHeroEpIdx, false)}
                  className="btn-subtle inline-flex min-h-[40px] lg:min-h-[36px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold"
                >
                  {completedEpCount > 0 ? 'Continue Episode' : 'Start Chapter 1'}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
              {revengeCards.length > 0 && (
                <button
                  type="button"
                  onClick={() => setRevengeOpen(true)}
                  className="btn-subtle inline-flex min-h-[40px] lg:min-h-[36px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold"
                  style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)', borderColor: 'color-mix(in srgb, var(--danger) 35%, var(--border))' }}
                >
                  <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                  Revenge ({revengeCards.length})
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Right: Exam-Score Framing Rail (Hairline-Divided) */}
        <div className="flex flex-col justify-between gap-4 border-t border-[var(--border)] p-5 sm:p-6 lg:border-l lg:border-t-0">
          <div className="grid grid-cols-3 gap-3 lg:grid-cols-1 lg:gap-0 lg:divide-y lg:divide-[var(--border)]">
            <div className="lg:flex lg:items-baseline lg:justify-between lg:pb-3">
              <div className="text-[11px] font-medium lg:text-xs" style={{ color: 'var(--text-muted)' }}>Est. GS Recall</div>
              <div className="mt-0.5 tabular-nums lg:mt-0 lg:text-right">
                <span className="text-[15px] font-bold sm:text-base">{stealth.estimatedScoreOutOf50}/50</span>
                <span className="ml-1.5 hidden text-[11px] sm:inline" style={{ color: 'var(--text-muted)' }}>
                  {completedEpCount}/{epTotal} ep
                </span>
              </div>
            </div>
            <div className="border-x border-[var(--border)] px-3 lg:flex lg:items-baseline lg:justify-between lg:border-x-0 lg:px-0 lg:py-3">
              <div className="text-[11px] font-medium lg:text-xs" style={{ color: 'var(--text-muted)' }}>Daily Goal</div>
              <div className="mt-0.5 tabular-nums lg:mt-0 lg:text-right">
                <span
                  className="text-[15px] font-bold sm:text-base"
                  style={{ color: stealth.goalMet ? 'var(--success)' : 'var(--accent)' }}
                >
                  {stealth.dailyCards}/{GS_DAILY_MICRO_GOAL}
                </span>
                <span className="ml-1.5 hidden text-[11px] sm:inline" style={{ color: 'var(--text-muted)' }}>
                  {stealth.goalMet ? 'safe ✓' : 'cards'}
                </span>
              </div>
            </div>
            <div className="lg:flex lg:items-baseline lg:justify-between lg:pt-3">
              <div className="text-[11px] font-medium lg:text-xs" style={{ color: 'var(--text-muted)' }}>Traps Cleared</div>
              <div className="mt-0.5 tabular-nums lg:mt-0 lg:text-right">
                <span
                  className="text-[15px] font-bold sm:text-base"
                  style={{ color: stealth.personalTrapCount > 0 ? 'var(--danger)' : 'var(--success)' }}
                >
                  {stealth.trapsClearedToday}
                </span>
                <span className="ml-1.5 hidden text-[11px] sm:inline" style={{ color: 'var(--text-muted)' }}>
                  {stealth.personalTrapCount > 0 ? `${stealth.personalTrapCount} open` : 'today'}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setView('today')}
            className="flex w-full items-center justify-between gap-2 text-left text-xs transition-colors hover:text-[var(--accent)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span
              className="inline-flex min-w-0 items-center gap-1.5 truncate"
              title="Target pages to cover today from the Fatman 2026 book"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
              Today&apos;s bite: <strong style={{ color: 'var(--text)' }}>{plan.todayTotalPages} pages</strong> · {gsV2?.xp ?? 0} XP
            </span>
            <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden="true" />
          </button>
        </div>
      </section>

      {/* Zero-Friction Micro-Revision Strip (Reels · Confusion Pairs · Commute Audio) */}
      <section className="flex gap-2.5 overflow-x-auto pb-1 sm:grid sm:grid-cols-2 sm:overflow-visible sm:pb-0 lg:grid-cols-3">
        <button
          type="button"
          onClick={() => {
            setStealthSubject('all');
            setStealthMode('reels');
          }}
          className="studio-card group flex min-w-[235px] shrink-0 items-center justify-between gap-3 px-4 py-3 text-left transition-all hover:-translate-y-0.5 hover:border-[var(--accent)] sm:min-w-0"
          style={{
            background: 'radial-gradient(220px circle at 0% 50%, color-mix(in srgb, var(--accent) 11%, transparent), transparent 72%), var(--surface)',
          }}
        >
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border"
              style={{
                borderColor: 'color-mix(in srgb, var(--accent) 28%, var(--border))',
                backgroundColor: 'var(--accent-bg)',
                color: 'var(--accent)',
              }}
            >
              <Layers className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="truncate text-[13px] font-bold">Reels Feed</div>
              <div
                className="text-[11px] leading-snug tabular-nums"
                style={{ color: 'var(--text-muted)' }}
                title="Swipe true/false myth cards and spot commonly confused fact pairs"
              >
                {v2Index ? `${(v2Index.totalSwipeCards + v2Index.totalEpisodes).toLocaleString('en-IN')} quick myth & pair cards` : '1,092 quick myth & pair cards'}
              </div>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 opacity-50 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => {
            setStealthSubject('all');
            setStealthMode('twins');
          }}
          className="studio-card group flex min-w-[235px] shrink-0 items-center justify-between gap-3 px-4 py-3 text-left transition-all hover:-translate-y-0.5 hover:border-[var(--accent)] sm:min-w-0"
          style={{
            background: 'radial-gradient(220px circle at 0% 50%, color-mix(in srgb, var(--danger) 11%, transparent), transparent 72%), var(--surface)',
          }}
        >
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border"
              style={{
                borderColor: 'color-mix(in srgb, var(--danger) 28%, var(--border))',
                backgroundColor: 'var(--danger-bg)',
                color: 'var(--danger)',
              }}
            >
              <Swords className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="truncate text-[13px] font-bold">Confusion Pairs</div>
              <div
                className="text-[11px] leading-snug tabular-nums"
                style={{ color: 'var(--text-muted)' }}
                title="Side-by-side drills on easily confused facts, dates, and articles"
              >
                {v2Index ? `${v2Index.totalTwinRounds} lookalike drill rounds` : '592 lookalike drill rounds'}
              </div>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 opacity-50 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => setCommuteOpen(true)}
          className="studio-card group flex min-w-[235px] shrink-0 items-center justify-between gap-3 px-4 py-3 text-left transition-all hover:-translate-y-0.5 hover:border-[var(--accent)] sm:min-w-0"
          style={{
            background: 'radial-gradient(220px circle at 0% 50%, color-mix(in srgb, var(--success) 11%, transparent), transparent 72%), var(--surface)',
          }}
        >
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border"
              style={{
                borderColor: 'color-mix(in srgb, var(--success) 28%, var(--border))',
                backgroundColor: 'var(--success-bg)',
                color: 'var(--success)',
              }}
            >
              <Headphones className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="truncate text-[13px] font-bold">Commute Audio</div>
              <div className="text-[11px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                320 notes · 2s pause recall
              </div>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 opacity-50 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </button>
      </section>

      {/* Clean Single View Switcher + Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex max-w-full overflow-x-auto rounded-xl border p-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
          role="tablist"
          aria-label="GS roadmap view"
        >
          {([
            ['today', 'Today'],
            ['subjects', `Subjects (${GS_SUBJECTS.length})`],
            ['syllabus', 'Syllabus'],
            ['retention', dueTotal + memoryLoop.revengeCount > 0 ? `Retention (${dueTotal + memoryLoop.revengeCount})` : 'Retention'],
          ] as Array<[GsViewTab, string]>).map(([id, label]) => {
            const on = view === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => {
                  setView(id);
                  setFilter('all');
                }}
                className="inline-flex h-8 shrink-0 items-center rounded-lg px-2.5 text-xs font-semibold transition-colors sm:px-3"
                style={{
                  backgroundColor: on ? 'var(--surface-2)' : 'transparent',
                  color: on ? 'var(--text)' : 'var(--text-secondary)',
                }}
              >
                <span className="whitespace-nowrap">{label}</span>
              </button>
            );
          })}
        </div>

        {(view === 'subjects' || view === 'syllabus') && (
          <div className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
              style={{ color: 'var(--text-muted)' }}
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search chapter or page…"
              aria-label="Search GS chapters"
              className="input-studio min-h-[40px] lg:min-h-[36px] w-full pl-8 pr-3 text-base sm:text-xs"
            />
          </div>
        )}
      </div>

      {/* VIEW 1: TODAY'S BITE (Zero Clutter Daily Focus) */}
      {view === 'today' && (
        <section className="studio-card overflow-hidden">
          <div
            className="flex items-center justify-between gap-2 border-b px-5 py-3.5 sm:px-6"
            style={{ borderColor: 'var(--border)' }}
          >
            <div>
              <h3 className="text-[15px] font-bold tracking-tight">Today&apos;s Reading Queue</h3>
              <p className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                {plan.todayTotalPages} pages · {plan.spec.estMins}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setGsPlanMeta({ startDate: todayStr });
                emitToast('GS schedule re-synced from today.', 'info');
              }}
              className="btn-subtle inline-flex min-h-[40px] lg:min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold"
              title="Re-anchor GS schedule from today"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Re-baseline
            </button>
          </div>

          <div className="divide-y divide-[var(--border)]">
            {plan.todayCoreBites.map((ch) => {
              const subj = GS_SUBJECT_BY_ID[ch.subjectId];
              const v2Ch = getGsV2Chapter(v2Index, ch);
              return (
                <div key={ch.id} className="relative px-5 py-4 pl-6 sm:px-6 sm:pl-7">
                  <span
                    className="pointer-events-none absolute inset-y-4 left-0 w-[3px] rounded-r-full"
                    style={{ backgroundColor: subj.accent }}
                    aria-hidden="true"
                  />
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>{subj.name}</span>
                        <span style={{ color: 'var(--text-muted)' }}>·</span>
                        <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          pp. {ch.pageStart === ch.pageEnd ? ch.pageStart : `${ch.pageStart}–${ch.pageEnd}`} ({ch.pages}p)
                        </span>
                      </div>
                      <h4 className="mt-1 text-[15px] font-bold tracking-tight">{ch.title}</h4>
                      {v2Ch && renderEpisodePills(ch, v2Ch)}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => launchGsPyqs(ch.subjectId)}
                        className="btn-subtle h-8 rounded-lg px-3 text-xs font-semibold"
                      >
                        PYQs
                      </button>
                      <button
                        type="button"
                        onClick={() => markBiteRead(ch)}
                        className="btn-subtle inline-flex h-8 items-center gap-1 rounded-lg px-3 text-xs font-semibold"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        Done
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}

            {plan.todayStaticBite && (() => {
              const s = plan.todayStaticBite;
              const subj = GS_SUBJECT_BY_ID[s.chapter.subjectId];
              return (
                <div
                  key={`${s.chapter.id}-p${s.partNo}`}
                  className="relative flex flex-col gap-3 px-5 py-4 pl-6 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:pl-7"
                >
                  <span
                    className="pointer-events-none absolute inset-y-4 left-0 w-[3px] rounded-r-full"
                    style={{ backgroundColor: subj.accent }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>{subj.name}</span>
                      <span style={{ color: 'var(--text-muted)' }}>·</span>
                      <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        pp. {s.pageStart === s.pageEnd ? s.pageStart : `${s.pageStart}–${s.pageEnd}`} ({s.pages}p)
                        {s.totalParts > 1 ? ` · Part ${s.partNo}/${s.totalParts}` : ''}
                      </span>
                    </div>
                    <h4 className="mt-1 text-[15px] font-bold tracking-tight">{s.chapter.title}</h4>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => launchGsPyqs(s.chapter.subjectId)}
                      className="btn-subtle h-8 rounded-lg px-3 text-xs font-semibold"
                    >
                      PYQs
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        advanceGsChapterPages(s.chapter.id, s.nextPagesRead, s.chapter.pages);
                        emitToast(
                          s.isFinalPart
                            ? `Finished "${s.chapter.title}" · Box 1 recall tomorrow!`
                            : `Read ${s.pages}p of "${s.chapter.title}" (${s.nextPagesRead}/${s.chapter.pages}p).`,
                          'success'
                        );
                      }}
                      className="btn-cta inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      {s.isFinalPart ? 'Mark Read' : `Done (${s.pages}p)`}
                    </button>
                  </div>
                </div>
              );
            })()}

            {plan.todayCoreBites.length === 0 && !plan.todayStaticBite && (
              <div className="px-6 py-10 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                All reading bites done for today. Open Subjects or Full Syllabus to revise ahead.
              </div>
            )}
          </div>
        </section>
      )}

      {/* VIEW 2: SUBJECT LIBRARY (Clean 11-Subject Card Grid — All 121 Chapters Live) */}
      {view === 'subjects' && (
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {GS_SUBJECTS.filter(
            (s) =>
              !normQ ||
              s.name.toLowerCase().includes(normQ) ||
              GS_CHAPTERS.some((c) => c.subjectId === s.id && c.title.toLowerCase().includes(normQ))
          ).map((subj) => {
            const chs = GS_CHAPTERS.filter((c) => c.subjectId === subj.id);
            const liveChs = chs.map((c) => getGsV2Chapter(v2Index, c)).filter((x): x is GsV2Chapter => Boolean(x));
            const totalEps = liveChs.reduce((acc, v2) => acc + v2.episodes.length, 0);
            const doneEps = liveChs.reduce(
              (acc, v2) => acc + v2.episodes.filter((ep) => epProgress[ep.id]?.completed).length,
              0
            );
            const totalCards = liveChs.reduce(
              (acc, v2) => acc + v2.episodes.reduce((a, ep) => a + ep.cards.length, 0),
              0
            );
            const pct = Math.round((doneEps / Math.max(1, totalEps)) * 100);
            const studiedSubj = chs
              .map((c) => memoryLoop.byChapterId.get(c.id))
              .filter((r): r is NonNullable<typeof r> => Boolean(r && r.state !== 'unseen'));
            const avgRet =
              studiedSubj.length > 0
                ? Math.round(studiedSubj.reduce((s, r) => s + r.retentionPct, 0) / studiedSubj.length)
                : null;
            const nextCh = chs.find((c) => {
              const v2 = getGsV2Chapter(v2Index, c);
              return v2 && v2.episodes.some((ep) => !epProgress[ep.id]?.completed);
            }) ?? chs[0];
            const nextV2 = nextCh ? getGsV2Chapter(v2Index, nextCh) : null;
            const nextEpI = nextV2 ? Math.max(0, nextV2.episodes.findIndex((ep) => !epProgress[ep.id]?.completed)) : 0;

            return (
              <div
                key={subj.id}
                className="studio-card relative flex flex-col justify-between gap-4 overflow-hidden p-4 pl-5 transition-colors hover:border-[var(--border-strong)]"
              >
                <span
                  className="pointer-events-none absolute inset-y-4 left-0 w-[3px] rounded-r-full"
                  style={{ backgroundColor: subj.accent }}
                  aria-hidden="true"
                />
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                      {GS_TIER_META[subj.tier].badge}
                    </span>
                    <span className="font-mono text-[10.5px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      pp. {subj.pageStart}–{subj.pageEnd}
                    </span>
                  </div>
                  <h3 className="text-[15.5px] font-bold tracking-tight">{subj.name}</h3>
                  <p className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                    {chs.length} chapters · {totalEps} episodes · {totalCards} cards
                  </p>
                </div>

                <div className="space-y-3">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] tabular-nums">
                      <span style={{ color: 'var(--text-muted)' }}>
                        {doneEps}/{totalEps} episodes
                        {avgRet !== null ? ` · ${avgRet}% mem` : ''}
                      </span>
                      <span className="font-semibold" style={{ color: pct === 100 ? 'var(--success)' : 'var(--text)' }}>
                        {pct}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
                      <div
                        className="h-full rounded-full transition-[width] duration-300"
                        style={{ width: `${pct}%`, backgroundColor: pct === 100 ? 'var(--success)' : subj.accent }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {nextCh && nextV2 && (
                      <button
                        type="button"
                        onClick={() => openEpisode(nextCh, nextV2, nextEpI, false)}
                        className="btn-subtle inline-flex min-h-[40px] lg:min-h-[34px] flex-1 items-center justify-center gap-1 rounded-lg text-xs font-semibold"
                        style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)', borderColor: 'color-mix(in srgb, var(--accent) 30%, var(--border))' }}
                      >
                        {doneEps > 0 && doneEps < totalEps ? 'Continue' : doneEps === totalEps ? 'Revise' : 'Start'}
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setOpenSubjects({ [subj.id]: true });
                        setFilter('all');
                        setQuery('');
                        setView('syllabus');
                      }}
                      className="btn-subtle inline-flex min-h-[40px] lg:min-h-[34px] items-center rounded-lg px-3 text-xs font-semibold"
                    >
                      Chapters
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* VIEW 3: FULL 4-TIER SYLLABUS (11 Subjects, 121 Chapters) */}
      {view === 'syllabus' && (
        <div className="space-y-4">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {([
              ['all', 'All'],
              ['pending', 'Unread'],
              ['done', 'Done'],
              ['due', `Due (${plan.dueReviews.length})`],
              ['notes', `Hooks (${plan.notesCount})`],
            ] as Array<[FilterMode, string]>).map(([id, label]) => {
              const active = filter === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilter(id)}
                  className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-lg border px-2.5 text-[11.5px] font-semibold transition-colors"
                  style={{
                    borderColor: active ? 'var(--accent)' : 'var(--border)',
                    backgroundColor: active ? 'var(--accent-bg)' : 'var(--surface)',
                    color: active ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {tiers.map((tier) => {
            const meta = GS_TIER_META[tier];
            const tierSubjects = GS_SUBJECTS.filter((s) => s.tier === tier);
            const visibleSubjects = tierSubjects.filter((s) => (filteredChaptersBySubj.get(s.id)?.length ?? 0) > 0);
            if (visibleSubjects.length === 0) return null;

            return (
              <section key={tier} className="space-y-2">
                <div className="flex items-baseline justify-between gap-2 px-0.5">
                  <h3 className="text-[14px] font-bold tracking-tight">{meta.title}</h3>
                  <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{meta.badge}</span>
                </div>

                <div className="space-y-2">
                  {visibleSubjects.map((subj) => {
                    const allSubjChs = GS_CHAPTERS.filter((c) => c.subjectId === subj.id);
                    const subjDonePages = allSubjChs.reduce((s, c) => {
                      const cp = plan.config.chapters[c.id];
                      if (cp?.done) return s + c.pages;
                      return s + Math.min(c.pages - 1, Math.max(0, cp?.pagesRead ?? 0));
                    }, 0);
                    const subjTotalPages = subj.pageEnd - subj.pageStart + 1;
                    const subjPct = Math.round((subjDonePages / Math.max(1, subjTotalPages)) * 100);
                    const visibleChs = filteredChaptersBySubj.get(subj.id) ?? [];
                    const expanded = Boolean(normQ || filter !== 'all' || openSubjects[subj.id]);
                    const liveCnt = allSubjChs.filter((c) => Boolean(getGsV2Chapter(v2Index, c))).length;

                    return (
                      <div key={subj.id} className="studio-card overflow-hidden">
                        <button
                          type="button"
                          aria-expanded={expanded}
                          onClick={() => toggleSubject(subj.id)}
                          className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors hover:bg-[var(--surface-hover)] sm:px-6"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span
                              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-[10px] font-bold tabular-nums"
                              style={{
                                borderColor: `color-mix(in srgb, ${subj.accent} 40%, transparent)`,
                                backgroundColor: `color-mix(in srgb, ${subj.accent} 14%, transparent)`,
                                color: 'var(--text)',
                              }}
                            >
                              {String(subj.bookOrder).padStart(2, '0')}
                            </span>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[14px] font-bold tracking-tight">{subj.name}</span>
                                <span className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                                  {allSubjChs.length} ch · pp. {subj.pageStart}–{subj.pageEnd}
                                </span>
                                {liveCnt > 0 && (
                                  <span
                                    className="text-[11px] font-semibold tabular-nums"
                                    style={{ color: 'var(--accent)' }}
                                  >
                                    {liveCnt} live
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-3">
                            <div className="hidden h-1.5 w-20 overflow-hidden rounded-full sm:block" style={{ backgroundColor: 'var(--surface-2)' }} aria-hidden="true">
                              <div className="h-full rounded-full" style={{ width: `${subjPct}%`, backgroundColor: subj.accent }} />
                            </div>
                            <span className="tabular-nums text-xs font-semibold" style={{ color: subjPct === 100 ? 'var(--success)' : 'var(--text-secondary)' }}>
                              {subjDonePages}/{subjTotalPages}p
                            </span>
                            {expanded ? (
                              <ChevronDown className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                            ) : (
                              <ChevronRight className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                            )}
                          </div>
                        </button>

                        {expanded && (
                          <div className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
                            {visibleChs.map(renderChapterRow)}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}

          {filteredChaptersBySubj.size === 0 && (
            <div className="studio-card flex flex-col items-center gap-3 p-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              <span>No chapters match your current filter.</span>
              {(query || filter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setFilter('all');
                  }}
                  className="btn-subtle inline-flex min-h-[36px] items-center rounded-lg px-3.5 text-xs font-semibold"
                  style={{ color: 'var(--accent)' }}
                >
                  Reset filters
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* VIEW 4: MEMORY RETENTION LOOP (Mirror of Quant Ebbinghaus Loop for GS) */}
      {view === 'retention' && (
        <div className="space-y-4">
          {/* 121-Chapter Decay Heatmap (Green / Amber / Red / Unseen) */}
          <section className="studio-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-5 py-3.5 sm:px-6">
              <div>
                <h3 className="text-[14.5px] font-bold tracking-tight">121-Chapter Decay Heatmap</h3>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-xs" style={{ backgroundColor: 'var(--success)' }} /> {stealth.freshCount} fresh</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-xs" style={{ backgroundColor: 'var(--warning)' }} /> {stealth.fadingCount} fading</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-xs" style={{ backgroundColor: 'var(--danger)' }} /> {stealth.weakCount} red</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-xs" style={{ backgroundColor: 'color-mix(in srgb, var(--border-strong) 45%, var(--surface-2))' }} /> {stealth.unseenCount} unseen</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStealthMode(stealth.redChapterIds.length > 0 ? 'red' : 'rescue')}
                className="btn-subtle inline-flex min-h-[40px] lg:min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold"
                style={
                  stealth.redChapterIds.length > 0
                    ? { backgroundColor: 'var(--danger-bg)', color: 'var(--danger)', borderColor: 'color-mix(in srgb, var(--danger) 35%, var(--border))' }
                    : { backgroundColor: 'var(--accent-bg)', color: 'var(--accent)', borderColor: 'color-mix(in srgb, var(--accent) 32%, var(--border))' }
                }
              >
                <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                {stealth.redChapterIds.length > 0 ? `Revise Red Only (${stealth.redChapterIds.length})` : '2-Min Rescue'}
              </button>
            </div>
            <div className="space-y-2.5 p-4 sm:p-5">
              {GS_SUBJECTS.map((subj) => {
                const cells = stealth.heatmap.filter((c) => c.chapter.subjectId === subj.id);
                return (
                  <div key={subj.id} className="grid grid-cols-1 gap-1.5 sm:grid-cols-[140px_1fr] sm:items-center sm:gap-3">
                    <span className="truncate text-[11.5px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                      {subj.name}
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {cells.map((cell) => {
                        const bg =
                          cell.status === 'fresh'
                            ? 'var(--success)'
                            : cell.status === 'fading'
                              ? 'var(--warning)'
                              : cell.status === 'weak'
                                ? 'var(--danger)'
                                : 'color-mix(in srgb, var(--border-strong) 35%, var(--surface-2))';
                        return (
                          <button
                            key={cell.chapter.id}
                            type="button"
                            disabled={!cell.v2Chapter}
                            onClick={() => {
                              if (cell.v2Chapter) openEpisode(cell.chapter, cell.v2Chapter, 0, false);
                            }}
                            title={`${cell.chapter.title} · ${cell.status === 'unseen' ? 'Unseen' : `${cell.pct}% recall`}${cell.trapCount > 0 ? ` · ${cell.trapCount} trap` : ''}`}
                            aria-label={`${cell.chapter.title}: ${cell.status}`}
                            className="h-6 w-6 rounded-[4px] transition-transform hover:scale-115 disabled:cursor-default disabled:hover:scale-100 sm:h-4 sm:w-4"
                            style={{ backgroundColor: bg }}
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="studio-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-5 py-3.5 sm:px-6">
              <div className="flex items-center gap-2">
                <Brain className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
                <h3 className="text-[14.5px] font-bold">Memory Retention</h3>
                {memoryLoop.avgRetentionPct !== null && (
                  <span className="tabular-nums text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                    · {memoryLoop.avgRetentionPct}% avg
                  </span>
                )}
              </div>
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Day 1 → 3 → 7 → 21 → 30 · 2× Revenge gate
              </span>
            </div>

            <div className="grid grid-cols-1 divide-y divide-[var(--border)] lg:grid-cols-3 lg:divide-x lg:divide-y-0">
              {/* Pillar 1: Interleaved Mixed Recall */}
              <div className="flex flex-col justify-between gap-3 p-5">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--accent)' }}>
                    <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
                    Interleaved Recall
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    Mixes quiz cards from your lowest-retention episodes and shaky queue so older chapters stay sharp.
                  </p>
                  {memoryLoop.interleaveChapters.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {memoryLoop.interleaveChapters.map((r) => (
                        <span
                          key={r.chapter.id}
                          className="rounded-md border px-2 py-0.5 text-[10.5px] font-medium"
                          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
                        >
                          {r.chapter.title} · {r.retentionPct}%
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (memoryLoop.mixedDeck.length > 0) {
                      setMixedRecallOpen(true);
                    } else if (nextHeroChapter && nextHeroV2) {
                      openEpisode(nextHeroChapter, nextHeroV2, nextHeroEpIdx, false);
                    }
                  }}
                  className="btn-cta h-9 w-full rounded-lg text-xs font-semibold"
                >
                  {memoryLoop.mixedDeck.length > 0
                    ? `Start Mixed Recall (${memoryLoop.mixedDeck.length})`
                    : 'Start Chapter 1'}
                </button>
              </div>

              {/* Pillar 2: Spaced Recall Queue */}
              <div className="flex flex-col justify-between gap-3 p-5">
                <div>
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--warning)' }}>
                      <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                      Spaced Recall Due
                    </span>
                    <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {dueTotal} due
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    Each completed episode promotes to the next interval (1d → 3d → 7d → 21d → 30d) right before forgetting.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const topEp = memoryLoop.dueEpisodes[0];
                    if (topEp) {
                      openEpisode(topEp.planChapter, topEp.chapter, topEp.epIndex, false);
                      return;
                    }
                    const topBook = plan.dueReviews[0];
                    if (topBook) {
                      reviewGsChapter(topBook.chapter.id, true);
                      emitToast(`Promoted "${topBook.chapter.title}" to next recall box!`, 'success');
                      return;
                    }
                    if (nextHeroChapter && nextHeroV2) {
                      openEpisode(nextHeroChapter, nextHeroV2, nextHeroEpIdx, false);
                    }
                  }}
                  className="btn-subtle h-9 w-full rounded-lg text-xs font-semibold"
                >
                  {memoryLoop.dueEpisodes.length > 0
                    ? `Replay Due Episode (${memoryLoop.dueEpisodes.length})`
                    : plan.dueReviews.length > 0
                      ? `Mark Book Recall (${plan.dueReviews.length})`
                      : 'Learn Next Episode'}
                </button>
              </div>

              {/* Pillar 3: Decay Rescue & Revenge */}
              <div className="flex flex-col justify-between gap-3 p-5">
                <div>
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--success)' }}>
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      Decay Rescue
                    </span>
                    <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {memoryLoop.fadingChapters.length} fading · {memoryLoop.revengeCount} shaky
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    Clear shaky cards 2× in a row or fast-scan the lowest-retention Cheat Sheet before recall drops under ~64%.
                  </p>
                </div>
                <div className="flex gap-2">
                  {memoryLoop.revengeCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setRevengeOpen(true)}
                      className="btn-subtle min-h-[40px] flex-1 rounded-lg px-3 text-xs font-semibold"
                      style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)', borderColor: 'color-mix(in srgb, var(--danger) 35%, var(--border))' }}
                    >
                      Revenge ({memoryLoop.revengeCount})
                    </button>
                  )}
                  {memoryLoop.decayRescueChapter?.v2Chapter && (
                    <button
                      type="button"
                      onClick={() =>
                        openEpisode(
                          memoryLoop.decayRescueChapter!.chapter,
                          memoryLoop.decayRescueChapter!.v2Chapter!,
                          0,
                          true
                        )
                      }
                      className="btn-subtle min-h-[40px] flex-1 rounded-lg px-3 text-xs font-semibold"
                    >
                      Cheat Sheet
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* Chapter Memory Map (Ebbinghaus decay sorted weakest first) */}
          <section className="studio-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-5 py-3.5 sm:px-6">
              <div>
                <h3 className="text-[14.5px] font-bold tracking-tight">Chapter Memory Map</h3>
                <p className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  {memoryLoop.studiedCount} studied · weakest memory shown first
                </p>
              </div>
            </div>

            {memoryLoop.studiedChapters.length === 0 ? (
              <div className="px-6 py-10 text-center">
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Finish any episode or mark a book chapter read to activate automatic Ebbinghaus recall tracking.
                </p>
                {nextHeroChapter && nextHeroV2 && (
                  <button
                    type="button"
                    onClick={() => openEpisode(nextHeroChapter, nextHeroV2, nextHeroEpIdx, false)}
                    className="btn-cta mt-3 inline-flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold"
                  >
                    Start Chapter 1
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {memoryLoop.studiedChapters.map((r) => {
                  const tone = retentionTone(r.state);
                  const subj = GS_SUBJECT_BY_ID[r.chapter.subjectId];
                  const recallLabel =
                    r.dueEpisodes > 0 || r.bookDue || (r.daysUntilRecall ?? 99) <= 0
                      ? 'Recall due now'
                      : r.daysUntilRecall === 1
                        ? 'Due tomorrow'
                        : r.nextRecallDate
                          ? `Due ${formatGsShortDate(r.nextRecallDate)}`
                          : 'Tracked';
                  return (
                    <div
                      key={r.chapter.id}
                      className="flex flex-col gap-2.5 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-6"
                    >
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: subj.accent }}
                              aria-hidden="true"
                            />
                            <span className="truncate text-[13.5px] font-semibold tracking-tight">
                              {r.chapter.title}
                            </span>
                            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              {r.boxLabel}
                            </span>
                            {r.shakyCount > 0 && (
                              <span
                                className="rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums"
                                style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
                              >
                                {r.shakyCount} shaky
                              </span>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-2 text-xs tabular-nums">
                            <span className="text-[11px]" style={{ color: r.dueEpisodes > 0 || r.bookDue ? 'var(--warning)' : 'var(--text-muted)' }}>
                              {recallLabel}
                            </span>
                            <span className="font-mono font-bold" style={{ color: tone.fg }}>
                              {r.retentionPct}%
                            </span>
                          </div>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
                          <div
                            className="h-full rounded-full transition-[width] duration-300"
                            style={{ width: `${Math.max(4, r.retentionPct)}%`, backgroundColor: tone.bar }}
                          />
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {r.v2Chapter && (
                          <button
                            type="button"
                            onClick={() => openEpisode(r.chapter, r.v2Chapter!, 0, true)}
                            className="btn-subtle h-8 rounded-lg px-2.5 text-[11px] font-semibold"
                          >
                            Sheet
                          </button>
                        )}
                        {r.v2Chapter ? (
                          <button
                            type="button"
                            onClick={() => {
                              const dueMatch = memoryLoop.dueEpisodes.find((d) => d.planChapter.id === r.chapter.id);
                              openEpisode(r.chapter, r.v2Chapter!, dueMatch?.epIndex ?? 0, false);
                            }}
                            className="btn-subtle inline-flex min-h-[40px] lg:min-h-[34px] items-center rounded-lg px-3 text-xs font-semibold"
                            style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)', borderColor: 'color-mix(in srgb, var(--accent) 30%, var(--border))' }}
                          >
                            Review
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              reviewGsChapter(r.chapter.id, true);
                              emitToast(`Reviewed "${r.chapter.title}" · pushed to next recall box!`, 'success');
                            }}
                            className="btn-subtle inline-flex min-h-[40px] lg:min-h-[34px] items-center rounded-lg px-3 text-xs font-semibold"
                            style={{ color: 'var(--success)' }}
                          >
                            Recall ✓
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Active Episode Player Modal */}
      {activeEp && (() => {
        const subj = GS_SUBJECT_BY_ID[activeEp.planChapter.subjectId];
        const nextEp = activeEp.chapter.episodes[activeEp.epIndex + 1] ?? null;
        return (
          <GsEpisodePlayer
            key={`${activeEp.episode.id}-${activeEp.openSheet ? 'sheet' : 'play'}`}
            chapter={activeEp.chapter}
            episode={activeEp.episode}
            episodeIndex={activeEp.epIndex}
            subjectName={subj.name}
            subjectAccent={subj.accent}
            lang={lang}
            onChangeLang={setGsV2Lang}
            initialSheetOpen={Boolean(activeEp.openSheet)}
            nextEpisode={nextEp}
            onStartNextEpisode={
              nextEp
                ? () =>
                    setActiveEp({
                      planChapter: activeEp.planChapter,
                      chapter: activeEp.chapter,
                      episode: nextEp,
                      epIndex: activeEp.epIndex + 1,
                    })
                : undefined
            }
            onComplete={({ xpGain, missedCardIds, passedCardIds }) => {
              const allDoneNow = activeEp.chapter.episodes.every(
                (ep) => ep.id === activeEp.episode.id || Boolean(epProgress[ep.id]?.completed)
              );
              completeGsV2Episode({
                episodeId: activeEp.episode.id,
                planChapterId: activeEp.planChapter.id,
                xpGain,
                missedCardIds,
                passedCardIds,
                allChapterDone: allDoneNow,
              });
              emitToast(
                allDoneNow
                  ? `Chapter done! +${xpGain} XP · Spaced Recall scheduled.`
                  : `+${xpGain} XP · ${missedCardIds.length > 0 ? `${missedCardIds.length} added to Revenge` : 'Clean episode!'}`,
                'success'
              );
            }}
            onReport={(rpt) => submitGsV2CardReport(rpt)}
            onStealthResult={(res) => recordGsStealthCard(res)}
            onClose={() => setActiveEp(null)}
          />
        );
      })()}

      {/* Revenge Queue Drill Modal */}
      {revengeOpen && revengeCards.length > 0 && v2Index && (() => {
        const fallbackCh = Array.from(v2Index.chaptersById.values())[0];
        const fallbackEp = fallbackCh.episodes[0];
        return (
          <GsEpisodePlayer
            key="revenge-drill"
            chapter={fallbackCh}
            episode={fallbackEp}
            episodeIndex={0}
            subjectName="Revenge"
            subjectAccent="var(--danger)"
            lang={lang}
            onChangeLang={setGsV2Lang}
            revengeMode={{
              cards: revengeCards,
              onCardResult: (epId, cardId, correct) => recordGsV2RevengeResult(epId, cardId, correct),
            }}
            onComplete={() => {}}
            onReport={(rpt) => submitGsV2CardReport(rpt)}
            onClose={() => setRevengeOpen(false)}
          />
        );
      })()}

      {/* Interleaved Mixed Recall Modal */}
      {mixedRecallOpen && memoryLoop.mixedDeck.length > 0 && v2Index && (() => {
        const fallbackCh = Array.from(v2Index.chaptersById.values())[0];
        const fallbackEp = fallbackCh.episodes[0];
        return (
          <GsEpisodePlayer
            key="mixed-recall-drill"
            chapter={fallbackCh}
            episode={fallbackEp}
            episodeIndex={0}
            subjectName="Recall"
            subjectAccent="var(--accent)"
            lang={lang}
            onChangeLang={setGsV2Lang}
            revengeMode={{
              cards: memoryLoop.mixedDeck,
              modeLabel: 'Recall',
              modeHeader: `Mixed Recall · ${memoryLoop.mixedDeck.length} Cards`,
              completeTitle: 'Recall Session Complete!',
              completeHint: 'Missed facts automatically enter Revenge Queue for 2× follow-up.',
              onCardResult: (epId, cardId, correct) => recordGsV2RevengeResult(epId, cardId, correct),
            }}
            onComplete={() => {}}
            onReport={(rpt) => submitGsV2CardReport(rpt)}
            onClose={() => setMixedRecallOpen(false)}
          />
        );
      })()}

      {/* Reels Feed / 2-Min Rescue / Confusion Pairs / Red-Only Modal */}
      {stealthMode && (
        <ReelsFeedModal
          title={
            stealthMode === 'rescue'
              ? '2-Min Rescue'
              : stealthMode === 'twins'
                ? 'Confusion Pairs'
                : stealthMode === 'red'
                  ? 'Revise Red Only'
                  : 'Reels Feed'
          }
          subtitle={
            stealthMode === 'rescue'
              ? 'Traps, due & high-ROI facts first'
              : stealthMode === 'twins'
                ? 'Lookalike Trap Killer sprint'
                : stealthMode === 'red'
                  ? 'Weak & trap-flagged chapters only'
                  : 'Swipe left = Myth · right = Fact'
          }
          initialDeck={activeStealthDeck}
          v2Index={v2Index}
          lang={lang}
          onChangeLang={setGsV2Lang}
          dailyCards={stealth.dailyCards}
          subjectFilter={stealthSubject}
          showSubjectChips={stealthMode === 'reels' || stealthMode === 'twins'}
          onChangeSubjectFilter={setStealthSubject}
          onRecordResult={(res) => recordGsStealthCard(res)}
          onClose={() => setStealthMode(null)}
        />
      )}

      {/* 60-Second Call-and-Response Commute Audio Mode */}
      {commuteOpen && (
        <CommuteAudioModal
          v2Index={v2Index}
          lang={lang}
          onClose={() => setCommuteOpen(false)}
        />
      )}
    </div>
  );
}
