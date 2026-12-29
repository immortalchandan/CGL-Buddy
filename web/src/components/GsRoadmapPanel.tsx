import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileText,
  Flame,
  Layers,
  NotebookPen,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trophy,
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
import {
  type GsV2Chapter,
  type GsV2Episode,
  type GsV2Index,
  getGsV2Chapter,
  loadGsV2Index,
} from '@/lib/gsV2Data';
import { type GsPlanPace, getIstDateStr } from '@/lib/types';
import { useAppStore } from '@/store/useAppStore';
import { emitToast } from '@/components/ToastHost';
import { GsEpisodePlayer } from '@/components/GsEpisodePlayer';

type FilterMode = 'all' | 'live' | 'pending' | 'done' | 'due' | 'notes';

function boxBadgeStyle(box?: number, due?: boolean): { label: string; bg: string; fg: string } {
  if (due) return { label: `Box ${box ?? 1} · Due`, bg: 'var(--warning-bg)', fg: 'var(--warning)' };
  const b = box ?? 1;
  if (b >= 4) return { label: `Box ${b}`, bg: 'var(--success-bg)', fg: 'var(--success)' };
  return { label: `Box ${b}`, bg: 'var(--accent-bg)', fg: 'var(--accent)' };
}

export function GsRoadmapPanel() {
  const navigate = useNavigate();
  const {
    gsPlan,
    gsV2,
    setGsPlanMeta,
    toggleGsChapterDone,
    advanceGsChapterPages,
    reviewGsChapter,
    setGsChapterNote,
    setGsV2Lang,
    completeGsV2Episode,
    recordGsV2RevengeResult,
    submitGsV2CardReport,
  } = useAppStore();
  const todayStr = getIstDateStr();
  const lang = gsV2?.lang ?? 'en';

  const plan = useMemo(() => computeGsPlan(gsPlan, todayStr), [gsPlan, todayStr]);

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

  useEffect(() => {
    let alive = true;
    void loadGsV2Index().then((idx) => {
      if (alive) setV2Index(idx);
    });
    return () => {
      alive = false;
    };
  }, []);

  const defaultOpenId = plan.todayCoreBites[0]?.subjectId ?? 'polity';
  const [openSubjects, setOpenSubjects] = useState<Record<string, boolean>>({
    [defaultOpenId]: true,
    static_gk: true,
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
  const nowMs = Date.now();
  const dueEpisodes = useMemo(() => {
    if (!v2Index) return [];
    const list: Array<{ chapter: GsV2Chapter; episode: GsV2Episode; epIndex: number; stage: number }> = [];
    for (const [epId, prog] of Object.entries(epProgress)) {
      if (!prog.completed || !prog.nextReviewAt || prog.nextReviewAt > nowMs) continue;
      const meta = v2Index.episodesById.get(epId);
      if (meta) list.push({ ...meta, stage: prog.recallStage });
    }
    return list;
  }, [v2Index, epProgress, nowMs]);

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

  const firstLiveCh = useMemo(
    () => GS_CHAPTERS.find((c) => Boolean(getGsV2Chapter(v2Index, c))) ?? null,
    [v2Index]
  );

  const normQ = query.trim().toLowerCase();

  const matchesFilter = (ch: GsChapterDef): boolean => {
    const p = plan.config.chapters[ch.id];
    const done = Boolean(p?.done);
    const due = done && (p?.dueDate ?? '') <= todayStr;
    if (filter === 'live' && !getGsV2Chapter(v2Index, ch)) return false;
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
  }, [plan.config.chapters, filter, normQ, todayStr, v2Index]);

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
            className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-[11.5px] font-semibold leading-none transition-all hover:-translate-y-[1px] hover:border-[var(--accent)]"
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
                  : 'var(--surface-2)',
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
            <span>{ep.short_title}</span>
            {isDue && <span className="opacity-85">· Due</span>}
          </button>
        );
      })}
      <button
        type="button"
        onClick={() => openEpisode(planCh, v2Ch, 0, true)}
        className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-dashed px-2.5 text-[11.5px] font-semibold leading-none transition-all hover:-translate-y-[1px] hover:border-[var(--accent)]"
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

  return (
    <div className="space-y-5">
      {/* Header Row — pixel-aligned controls on shared h-9 baseline */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <div
            className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.06em]"
            style={{
              borderColor: 'color-mix(in srgb, var(--accent) 35%, var(--border))',
              backgroundColor: 'var(--accent-bg)',
              color: 'var(--accent)',
            }}
          >
            <Zap className="h-3 w-3 shrink-0" aria-hidden="true" />
            Zero-Miss GS v2 · Fatman 2026
          </div>
          <h2 className="mt-2 text-[24px] font-bold tracking-tight leading-tight sm:text-[28px]">
            GS Multi-Episode Roadmap
          </h2>
          <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            7 interactive card formats (Learn · Twin · Order · Swipe · Match · Cloze · 18s Blitz), spaced recall, Revenge Queue &amp; complete Cheat Sheets.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <div
            className="inline-flex h-9 items-center rounded-xl border p-1"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
            role="group"
            aria-label="Card language"
          >
            {(['en', 'hi'] as const).map((l) => (
              <button
                key={l}
                type="button"
                aria-pressed={lang === l}
                onClick={() => setGsV2Lang(l)}
                className="inline-flex h-7 items-center rounded-lg px-2.5 text-[11.5px] font-semibold leading-none transition-colors"
                style={{
                  backgroundColor: lang === l ? 'var(--accent)' : 'transparent',
                  color: lang === l ? '#fff' : 'var(--text-secondary)',
                }}
              >
                {l === 'en' ? 'EN' : 'Hinglish'}
              </button>
            ))}
          </div>
          <div
            className="inline-flex h-9 items-center rounded-xl border p-1"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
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
                  className="inline-flex h-7 items-center rounded-lg px-2.5 text-[11.5px] font-semibold leading-none transition-colors sm:px-3"
                  style={{
                    backgroundColor: active ? 'var(--accent)' : 'transparent',
                    color: active ? '#fff' : 'var(--text-secondary)',
                  }}
                >
                  {sp.shortLabel}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Balanced 4-Card KPI Bento with consistent icon badges */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="studio-card flex flex-col justify-between p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold tracking-tight" style={{ color: 'var(--text-muted)' }}>
              Episodes Done
            </span>
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg" style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="tabular-nums text-[26px] font-bold leading-none tracking-tight">
              {completedEpCount}
            </span>
            <span className="tabular-nums text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
              / {epTotal} live
            </span>
          </div>
          <div className="mt-2 text-[11px] leading-tight tabular-nums" style={{ color: 'var(--text-secondary)' }}>
            {plan.doneCount}/{plan.totalChapters} ch · {plan.donePages}/{plan.totalPages} pp
          </div>
        </div>

        <div className="studio-card flex flex-col justify-between p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold tracking-tight" style={{ color: 'var(--text-muted)' }}>
              GS XP Earned
            </span>
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg" style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}>
              <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </div>
          <div className="mt-2 tabular-nums text-[26px] font-bold leading-none tracking-tight" style={{ color: 'var(--accent)' }}>
            {gsV2?.xp ?? 0}
          </div>
          <div className="mt-2 text-[11px] leading-tight tabular-nums" style={{ color: 'var(--text-secondary)' }}>
            {v2Index?.totalCards ?? 0} cards · {v2Index?.totalSheetFacts ?? 0} facts
          </div>
        </div>

        <div className="studio-card flex flex-col justify-between p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold tracking-tight" style={{ color: 'var(--text-muted)' }}>
              Recall Due
            </span>
            <span
              className="inline-flex h-6 w-6 items-center justify-center rounded-lg"
              style={{
                backgroundColor: dueTotal > 0 ? 'var(--warning-bg)' : 'var(--success-bg)',
                color: dueTotal > 0 ? 'var(--warning)' : 'var(--success)',
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </div>
          <div
            className="mt-2 tabular-nums text-[26px] font-bold leading-none tracking-tight"
            style={{ color: dueTotal > 0 ? 'var(--warning)' : 'var(--success)' }}
          >
            {dueTotal}
          </div>
          <div className="mt-2 text-[11px] leading-tight" style={{ color: 'var(--text-secondary)' }}>
            Day 0 → 1 → 3 → 7 → 21
          </div>
        </div>

        <div className="studio-card flex flex-col justify-between p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold tracking-tight" style={{ color: 'var(--text-muted)' }}>
              Revenge Queue
            </span>
            <span
              className="inline-flex h-6 w-6 items-center justify-center rounded-lg"
              style={{
                backgroundColor: revengeCards.length > 0 ? 'var(--danger-bg)' : 'var(--success-bg)',
                color: revengeCards.length > 0 ? 'var(--danger)' : 'var(--success)',
              }}
            >
              <Flame className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </div>
          <div
            className="mt-2 tabular-nums text-[26px] font-bold leading-none tracking-tight"
            style={{ color: revengeCards.length > 0 ? 'var(--danger)' : 'var(--success)' }}
          >
            {revengeCards.length}
          </div>
          <div className="mt-2 text-[11px] leading-tight" style={{ color: 'var(--text-secondary)' }}>
            {revengeCards.length > 0 ? 'Nail 2× straight to clear' : 'Zero shaky cards'}
          </div>
        </div>
      </div>

      {/* Live Batch Spotlight Card — crisp 2-row aligned geometry */}
      {v2Index && (
        <section
          className="studio-card hero-surface relative overflow-hidden p-4 pl-5 sm:px-6 sm:py-5"
          style={{
            borderColor:
              revengeCards.length > 0
                ? 'var(--danger)'
                : 'color-mix(in srgb, var(--accent) 42%, var(--border))',
          }}
        >
          <span
            className="pointer-events-none absolute inset-y-4 left-0 w-[3.5px] rounded-r-full"
            style={{ backgroundColor: revengeCards.length > 0 ? 'var(--danger)' : 'var(--accent)' }}
            aria-hidden="true"
          />
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[15.5px] font-bold tracking-tight">
                  {v2Index.liveSummary} · Complete
                </h3>
                <span
                  className="tabular-nums rounded-full px-2 py-0.5 text-[10px] font-bold"
                  style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
                >
                  {v2Index.totalChapters} Chapters Live
                </span>
              </div>
              <p className="mt-1 tabular-nums text-xs" style={{ color: 'var(--text-secondary)' }}>
                {v2Index.totalEpisodes} interactive episodes · {v2Index.totalCards} cards · {v2Index.totalSheetFacts} complete Cheat Sheet facts
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {revengeCards.length > 0 && (
                <button
                  type="button"
                  onClick={() => setRevengeOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold text-white shadow-sm transition-transform hover:-translate-y-[1px]"
                  style={{ backgroundColor: '#e11d48' }}
                >
                  <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                  Revenge Drill ({revengeCards.length})
                </button>
              )}
              {firstLiveCh && (() => {
                const v2 = getGsV2Chapter(v2Index, firstLiveCh);
                if (!v2) return null;
                return (
                  <button
                    type="button"
                    onClick={() => openEpisode(firstLiveCh, v2, 0, false)}
                    className="btn-cta inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold shadow-sm"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    Launch Ch 1
                  </button>
                );
              })()}
            </div>
          </div>

          <div className="mt-3.5 flex items-center gap-3">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
              <div
                className="h-full rounded-full transition-[width] duration-300"
                style={{
                  width: `${epPct}%`,
                  background: 'linear-gradient(90deg, var(--accent), var(--success))',
                }}
              />
            </div>
            <span className="shrink-0 tabular-nums text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
              {completedEpCount} / {epTotal} ({epPct}%)
            </span>
          </div>
        </section>
      )}

      {/* Today's Bite Card with left subject-color accent rails */}
      {(plan.todayCoreBites.length > 0 || plan.todayStaticBite) && (
        <section
          className="studio-card overflow-hidden border"
          style={{ borderColor: 'color-mix(in srgb, var(--accent) 36%, var(--border))' }}
        >
          <div
            className="flex items-center justify-between gap-2 border-b px-4 py-3 sm:px-6"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
          >
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Sparkles className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
              <span className="text-[14px] font-bold tracking-tight">Today&apos;s Bite</span>
              <span
                className="tabular-nums rounded-full px-2 py-0.5 text-[10.5px] font-bold"
                style={{ backgroundColor: 'var(--surface)', color: 'var(--accent)' }}
              >
                {plan.todayTotalPages} pp · {plan.spec.estMins}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setGsPlanMeta({ startDate: todayStr });
                emitToast('GS schedule re-synced from today.', 'info');
              }}
              className="btn-subtle inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              Sync
            </button>
          </div>

          <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
            {plan.todayCoreBites.map((ch) => {
              const subj = GS_SUBJECT_BY_ID[ch.subjectId];
              const v2Ch = getGsV2Chapter(v2Index, ch);
              return (
                <div key={ch.id} className="relative px-4 py-4 pl-5 sm:px-6 sm:pl-7">
                  <span
                    className="pointer-events-none absolute inset-y-4 left-0 w-[3px] rounded-r-full"
                    style={{ backgroundColor: subj.accent }}
                    aria-hidden="true"
                  />
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                        <span
                          className="rounded-full px-2 py-0.5 text-[10px] font-bold text-white"
                          style={{ backgroundColor: subj.accent }}
                        >
                          {subj.name}
                        </span>
                        <span style={{ color: 'var(--text-muted)' }}>Core Track</span>
                        <span
                          className="tabular-nums rounded border px-1.5 py-0.5 text-[10px] font-bold"
                          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
                        >
                          {ch.pageStart === ch.pageEnd ? `p. ${ch.pageStart}` : `pp. ${ch.pageStart}–${ch.pageEnd}`} ({ch.pages}p)
                        </span>
                      </div>
                      <h3 className="mt-1.5 text-[15px] font-bold tracking-tight leading-snug">{ch.title}</h3>
                      {v2Ch && renderEpisodePills(ch, v2Ch)}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => launchGsPyqs(ch.subjectId)}
                        className="btn-subtle inline-flex h-8 items-center gap-1 rounded-lg px-3 text-xs font-semibold"
                      >
                        PYQs <ArrowRight className="h-3 w-3" aria-hidden="true" />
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
                  className="relative flex flex-col gap-3 px-4 py-4 pl-5 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:pl-7"
                >
                  <span
                    className="pointer-events-none absolute inset-y-4 left-0 w-[3px] rounded-r-full"
                    style={{ backgroundColor: subj.accent }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                      <span
                        className="rounded-full px-2 py-0.5 text-[10px] font-bold text-white"
                        style={{ backgroundColor: subj.accent }}
                      >
                        {subj.name}
                      </span>
                      <span style={{ color: 'var(--text-muted)' }}>
                        Drip{s.totalParts > 1 ? ` · Part ${s.partNo}/${s.totalParts}` : ''}
                      </span>
                      <span
                        className="tabular-nums rounded border px-1.5 py-0.5 text-[10px] font-bold"
                        style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
                      >
                        {s.pageStart === s.pageEnd ? `p. ${s.pageStart}` : `pp. ${s.pageStart}–${s.pageEnd}`} ({s.pages}p)
                      </span>
                    </div>
                    <h3 className="mt-1.5 text-[15px] font-bold tracking-tight leading-snug">{s.chapter.title}</h3>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => launchGsPyqs(s.chapter.subjectId)}
                      className="btn-subtle inline-flex h-8 items-center gap-1 rounded-lg px-3 text-xs font-semibold"
                    >
                      PYQs <ArrowRight className="h-3 w-3" aria-hidden="true" />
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
          </div>
        </section>
      )}

      {/* Aligned Search & Single-Line Filter Toolbar */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
            style={{ color: 'var(--text-muted)' }}
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search chapter, subject or page…"
            aria-label="Search GS chapters"
            className="input-studio h-9 w-full pl-8 pr-3 text-xs"
          />
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {([
            ['all', 'All'],
            ['live', `Live v2 (${v2Index?.totalChapters ?? 0})`],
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
                className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-lg border px-2.5 text-[11.5px] font-semibold leading-none transition-colors"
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
      </div>

      {/* 4-Tier Collapsible Syllabus */}
      <div className="space-y-5">
        {tiers.map((tier) => {
          const meta = GS_TIER_META[tier];
          const tierSubjects = GS_SUBJECTS.filter((s) => s.tier === tier);
          const visibleSubjects = tierSubjects.filter((s) => (filteredChaptersBySubj.get(s.id)?.length ?? 0) > 0);
          if (visibleSubjects.length === 0) return null;

          return (
            <section key={tier} className="space-y-2.5">
              <div className="px-0.5">
                <div className="flex items-center gap-2">
                  <h3 className="text-[14.5px] font-bold tracking-tight">{meta.title}</h3>
                  <span
                    className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                    style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
                  >
                    {meta.badge}
                  </span>
                </div>
                <p className="mt-0.5 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  {meta.desc}
                </p>
              </div>

              <div className="space-y-2.5">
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
                        onClick={() => toggleSubject(subj.id)}
                        className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[var(--surface-hover)] sm:px-5"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[10.5px] font-bold tabular-nums text-white shadow-sm"
                            style={{ backgroundColor: subj.accent }}
                          >
                            {String(subj.bookOrder).padStart(2, '0')}
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[14px] font-bold tracking-tight">{subj.name}</span>
                              <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                                pp. {subj.pageStart}–{subj.pageEnd} · {allSubjChs.length} ch
                              </span>
                              {liveCnt > 0 && (
                                <span
                                  className="tabular-nums rounded-full px-2 py-0.5 text-[9.5px] font-bold"
                                  style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}
                                >
                                  {liveCnt}/{allSubjChs.length} Live
                                </span>
                              )}
                            </div>
                            <div className="mt-1.5 h-1 w-32 overflow-hidden rounded-full sm:w-44" style={{ backgroundColor: 'var(--surface-2)' }}>
                              <div
                                className="h-full rounded-full transition-[width] duration-300"
                                style={{ width: `${subjPct}%`, backgroundColor: subj.accent }}
                              />
                            </div>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2.5">
                          <span
                            className="tabular-nums text-[11.5px] font-bold"
                            style={{ color: subjPct === 100 ? 'var(--success)' : 'var(--text-secondary)' }}
                          >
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
                        <div className="divide-y border-t" style={{ borderColor: 'var(--border)' }}>
                          {visibleChs.map((ch) => {
                            const prog = plan.config.chapters[ch.id];
                            const done = Boolean(prog?.done);
                            const due = done && (prog?.dueDate ?? '') <= todayStr;
                            const badge = done ? boxBadgeStyle(prog?.box, due) : null;
                            const isEditing = editingNoteId === ch.id;
                            const v2Ch = getGsV2Chapter(v2Index, ch);
                            const epDoneCnt = v2Ch
                              ? v2Ch.episodes.filter((ep) => epProgress[ep.id]?.completed).length
                              : 0;

                            return (
                              <div key={ch.id} className="px-4 py-3.5 sm:px-5">
                                <div className="flex items-start justify-between gap-3">
                                  <div className="flex min-w-0 flex-1 items-start gap-3">
                                    <button
                                      type="button"
                                      onClick={() => markBiteRead(ch)}
                                      aria-label={done ? `Mark ${ch.title} unread` : `Mark ${ch.title} read`}
                                      className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors"
                                      style={{
                                        borderColor: done ? 'var(--success)' : 'var(--border-strong)',
                                        backgroundColor: done ? 'var(--success)' : 'transparent',
                                        color: '#ffffff',
                                      }}
                                    >
                                      {done && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                                    </button>
                                    <div className="min-w-0 flex-1">
                                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                        <span className={`text-[13.5px] font-semibold leading-snug ${done ? 'line-through opacity-75' : ''}`}>
                                          <span className="mr-1 font-mono text-[11.5px] tabular-nums opacity-55">
                                            {String(ch.chapterNo).padStart(2, '0')}
                                          </span>
                                          {ch.title}
                                        </span>
                                        {v2Ch && (
                                          <span
                                            className="tabular-nums rounded-full px-1.5 py-0.5 text-[9.5px] font-bold leading-none"
                                            style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}
                                          >
                                            {epDoneCnt}/{v2Ch.episodes.length} Ep
                                          </span>
                                        )}
                                        {badge && (
                                          <span
                                            className="rounded-full px-1.5 py-0.5 text-[9.5px] font-bold leading-none"
                                            style={{ backgroundColor: badge.bg, color: badge.fg }}
                                          >
                                            {badge.label}
                                          </span>
                                        )}
                                      </div>
                                      <div className="mt-1 text-[11px] tabular-nums leading-tight" style={{ color: 'var(--text-muted)' }}>
                                        pp. {ch.pageStart === ch.pageEnd ? ch.pageStart : `${ch.pageStart}–${ch.pageEnd}`} · {ch.pages}p
                                        {done && prog?.dueDate && !due && ` · Next recall ${formatGsShortDate(prog.dueDate)}`}
                                      </div>
                                      {v2Ch && renderEpisodePills(ch, v2Ch)}
                                      {prog?.note && !isEditing && (
                                        <div
                                          className="mt-2 rounded-lg border px-2.5 py-1.5 text-[11.5px] leading-relaxed"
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

                                  <div className="flex shrink-0 items-center gap-1.5">
                                    {due && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          reviewGsChapter(ch.id, true);
                                          emitToast(`Promoted "${ch.title}" to next recall box!`, 'success');
                                        }}
                                        className="btn-subtle inline-flex h-8 items-center rounded-lg px-2.5 text-[11px] font-semibold"
                                        style={{ color: 'var(--success)' }}
                                      >
                                        Recall ✓
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => openNoteEditor(ch)}
                                      title="Add 3-line memory hook / mnemonic"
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
                                      className="btn-subtle inline-flex h-8 items-center rounded-lg px-2.5 text-[11px] font-semibold"
                                    >
                                      PYQs
                                    </button>
                                  </div>
                                </div>

                                {isEditing && (
                                  <div className="mt-2.5 ml-8 space-y-1.5">
                                    <textarea
                                      rows={2}
                                      maxLength={280}
                                      value={draftNote}
                                      onChange={(e) => setDraftNote(e.target.value)}
                                      placeholder="Key articles, dates, rivers, mnemonics (max 280 chars)…"
                                      className="input-studio w-full px-3 py-2 text-xs"
                                    />
                                    <div className="flex items-center justify-end gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => setEditingNoteId(null)}
                                        className="btn-subtle h-8 rounded-lg px-3 text-[11px] font-semibold"
                                      >
                                        Cancel
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => saveNote(ch.id)}
                                        className="btn-cta inline-flex h-8 items-center gap-1 rounded-lg px-3 text-[11px] font-semibold"
                                      >
                                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> Save Hook
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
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
          <div className="studio-card p-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
            No chapters match your current filter.
          </div>
        )}
      </div>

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
            subjectAccent="#e11d48"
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
    </div>
  );
}
