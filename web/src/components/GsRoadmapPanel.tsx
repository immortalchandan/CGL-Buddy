import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Flame,
  NotebookPen,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trophy,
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
  getGsStoryForChapter,
  loadGsStoryIndex,
  type GsChapterStoryBundle,
  type GsStoryIndex,
} from '@/lib/gsStoryData';
import { type GsPlanPace, getIstDateStr } from '@/lib/types';
import { useAppStore } from '@/store/useAppStore';
import { emitToast } from '@/components/ToastHost';
import { GsStoryModal } from '@/components/GsStoryModal';

type FilterMode = 'all' | 'story' | 'pending' | 'done' | 'due' | 'notes';

function boxBadgeStyle(box?: number, due?: boolean): { label: string; bg: string; fg: string } {
  if (due) {
    return { label: `Box ${box ?? 1} · Due`, bg: 'var(--warning-bg)', fg: 'var(--warning)' };
  }
  const b = box ?? 1;
  if (b >= 4) {
    return { label: `Box ${b}`, bg: 'var(--success-bg)', fg: 'var(--success)' };
  }
  return { label: `Box ${b}`, bg: 'var(--accent-bg)', fg: 'var(--accent)' };
}

export function GsRoadmapPanel() {
  const navigate = useNavigate();
  const {
    gsPlan,
    setGsPlanMeta,
    toggleGsChapterDone,
    advanceGsChapterPages,
    reviewGsChapter,
    setGsChapterNote,
    recordGsQuizScore,
  } = useAppStore();
  const todayStr = getIstDateStr();

  const plan = useMemo(() => computeGsPlan(gsPlan, todayStr), [gsPlan, todayStr]);

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState('');

  // Story-driven GS modules (Story + Audio + Cloze + Exam Traps + Chapter MCQs)
  const [storyIndex, setStoryIndex] = useState<GsStoryIndex | null>(null);
  const [activeStory, setActiveStory] = useState<{
    chapter: GsChapterDef;
    bundle: GsChapterStoryBundle;
    initialTab?: 'story' | 'cloze' | 'traps' | 'quiz';
  } | null>(null);

  useEffect(() => {
    let alive = true;
    void loadGsStoryIndex().then((idx) => {
      if (alive) setStoryIndex(idx);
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
    if (!already) {
      emitToast(`Marked "${ch.title}" read · Box 1 recall tomorrow!`, 'success');
    }
  };

  const openStoryModal = (
    ch: GsChapterDef,
    initialTab: 'story' | 'cloze' | 'traps' | 'quiz' = 'story'
  ) => {
    const bundle = getGsStoryForChapter(storyIndex, ch);
    if (!bundle) return;
    setActiveStory({ chapter: ch, bundle, initialTab });
  };

  const normQ = query.trim().toLowerCase();

  const matchesFilter = (ch: GsChapterDef): boolean => {
    const p = plan.config.chapters[ch.id];
    const done = Boolean(p?.done);
    const due = done && (p?.dueDate ?? '') <= todayStr;
    if (filter === 'story' && !getGsStoryForChapter(storyIndex, ch)) return false;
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
  }, [plan.config.chapters, filter, normQ, todayStr, storyIndex]);

  const firstStoryChapter = useMemo(
    () => GS_CHAPTERS.find((c) => Boolean(getGsStoryForChapter(storyIndex, c))) ?? null,
    [storyIndex]
  );

  const tiers: GsTier[] = [1, 2, 3, 4];

  return (
    <div className="space-y-5">
      {/* Compact Hero Header & Pace Picker */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div
            className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
          >
            <Sparkles className="h-3 w-3" style={{ color: 'var(--accent)' }} aria-hidden="true" />
            Story-Driven GS · Fatman 2026
          </div>
          <h2 className="mt-2 text-[22px] font-bold tracking-tight sm:text-[26px]">GS Bite-Size Roadmap</h2>
          <p className="mt-1 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            Narrative stories · 45s audio · cloze recall · exam traps · chapter MCQs · 5-box spaced revision.
          </p>
        </div>

        {/* Pace Switcher */}
        <div
          className="inline-flex items-center rounded-xl border p-1"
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
                className="rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors sm:px-3"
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

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="studio-card p-3.5 sm:p-4">
          <div className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>Book Pages Covered</div>
          <div className="tabular-nums mt-1 text-xl font-bold tracking-tight">
            {plan.donePages} <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>/ {plan.totalPages}</span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
            <div
              className="h-full rounded-full transition-[width] duration-300"
              style={{ width: `${plan.pct}%`, background: 'linear-gradient(90deg, var(--accent), var(--success))' }}
            />
          </div>
        </div>
        <div className="studio-card p-3.5 sm:p-4">
          <div className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>Chapters Done</div>
          <div className="tabular-nums mt-1 text-xl font-bold tracking-tight">
            {plan.doneCount} <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>/ {plan.totalChapters}</span>
          </div>
          <div className="mt-1.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            {plan.pct}% complete · {plan.notesCount} hooks
          </div>
        </div>
        <div className="studio-card p-3.5 sm:p-4">
          <div className="flex items-center gap-1 text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
            <Calendar className="h-3 w-3" aria-hidden="true" />
            Finish ETA
          </div>
          <div className="tabular-nums mt-1 text-xl font-bold tracking-tight">
            {plan.daysLeft > 0 ? formatGsShortDate(plan.etaDate) : 'Done!'}
          </div>
          <div className="mt-1.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            {plan.daysLeft > 0 ? `${plan.daysLeft}d left · ${plan.spec.totalPerDay}/day` : 'All 509 pp done'}
          </div>
        </div>
        <div className="studio-card p-3.5 sm:p-4">
          <div className="flex items-center gap-1 text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
            <Flame className="h-3 w-3" style={{ color: plan.dueReviews.length > 0 ? 'var(--warning)' : 'var(--success)' }} aria-hidden="true" />
            Recall Due
          </div>
          <div
            className="tabular-nums mt-1 text-xl font-bold tracking-tight"
            style={{ color: plan.dueReviews.length > 0 ? 'var(--warning)' : 'var(--success)' }}
          >
            {plan.dueReviews.length}
          </div>
          <div className="mt-1.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            {plan.dueReviews.length > 0 ? 'Quick 5-min SRS review' : 'Memory queue clear'}
          </div>
        </div>
      </div>

      {/* Story-Driven Modules Ready Strip */}
      {storyIndex && storyIndex.totalChapters > 0 && (
        <div
          className="studio-card flex flex-wrap items-center justify-between gap-2.5 px-4 py-3"
          style={{
            borderColor: 'color-mix(in srgb, var(--accent) 40%, var(--border))',
            backgroundColor: 'var(--accent-bg)',
          }}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <BookOpen className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
            <div className="min-w-0">
              <div className="truncate text-xs font-bold">
                {storyIndex.totalChapters} Story Modules Live · {storyIndex.totalQuizzes} MCQs · {storyIndex.totalClozeCards} Cloze Cards
              </div>
              <div className="truncate text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                Polity Ch 1–5 ready inside app with story, 45s audio, exam traps &amp; graded quizzes.
              </div>
            </div>
          </div>
          {firstStoryChapter && (
            <button
              type="button"
              onClick={() => openStoryModal(firstStoryChapter, 'story')}
              className="btn-cta inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Start Ch 1
            </button>
          )}
        </div>
      )}

      {/* Today's Bite Card (Core + Static GK Drip) */}
      {(plan.todayCoreBites.length > 0 || plan.todayStaticBite) && (
        <section
          className="studio-card overflow-hidden border"
          style={{ borderColor: 'color-mix(in srgb, var(--accent) 42%, var(--border))' }}
        >
          <div
            className="flex items-center justify-between gap-2 border-b px-4 py-3 sm:px-5"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
          >
            <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
              <Sparkles className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
              <span className="text-sm font-bold tracking-tight">Today&apos;s Bite</span>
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
              className="btn-subtle inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              Sync
            </button>
          </div>

          <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
            {plan.todayCoreBites.map((ch) => {
              const subj = GS_SUBJECT_BY_ID[ch.subjectId];
              const hasStory = Boolean(getGsStoryForChapter(storyIndex, ch));
              const bestScore = plan.config.chapters[ch.id]?.bestQuizScore;
              return (
                <div
                  key={ch.id}
                  className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                >
                  <div className="min-w-0">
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
                        style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
                      >
                        {ch.pageStart === ch.pageEnd ? `p. ${ch.pageStart}` : `pp. ${ch.pageStart}–${ch.pageEnd}`} ({ch.pages}p)
                      </span>
                      {typeof bestScore === 'number' && bestScore > 0 && (
                        <span
                          className="tabular-nums inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold"
                          style={{
                            backgroundColor: bestScore >= 60 ? 'var(--success-bg)' : 'var(--warning-bg)',
                            color: bestScore >= 60 ? 'var(--success)' : 'var(--warning)',
                          }}
                        >
                          <Trophy className="h-2.5 w-2.5" aria-hidden="true" />
                          {bestScore}%
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-[14.5px] font-bold tracking-tight">{ch.title}</div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {hasStory && (
                      <button
                        type="button"
                        onClick={() => openStoryModal(ch, 'story')}
                        className="btn-cta inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
                      >
                        <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                        Story · Quiz
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => launchGsPyqs(ch.subjectId)}
                      className="btn-subtle inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                    >
                      PYQs
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => markBiteRead(ch)}
                      className={hasStory ? 'btn-subtle inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold' : 'btn-cta inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold'}
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      Mark Read
                    </button>
                  </div>
                </div>
              );
            })}
            {plan.todayStaticBite && (() => {
              const s = plan.todayStaticBite;
              const subj = GS_SUBJECT_BY_ID[s.chapter.subjectId];
              const hasStory = Boolean(getGsStoryForChapter(storyIndex, s.chapter));
              return (
                <div
                  key={`${s.chapter.id}-p${s.partNo}`}
                  className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                >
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
                        style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
                      >
                        {s.pageStart === s.pageEnd ? `p. ${s.pageStart}` : `pp. ${s.pageStart}–${s.pageEnd}`} ({s.pages}p)
                      </span>
                    </div>
                    <div className="mt-1 text-[14.5px] font-bold tracking-tight">{s.chapter.title}</div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {hasStory && (
                      <button
                        type="button"
                        onClick={() => openStoryModal(s.chapter, 'story')}
                        className="btn-cta inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
                      >
                        <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                        Story · Quiz
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => launchGsPyqs(s.chapter.subjectId)}
                      className="btn-subtle inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                    >
                      PYQs
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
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
                      className={hasStory ? 'btn-subtle inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold' : 'btn-cta inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold'}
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

      {/* 5-Box Spaced Recall Queue */}
      {plan.dueReviews.length > 0 && (
        <section className="studio-card overflow-hidden border" style={{ borderColor: 'var(--warning)' }}>
          <div
            className="flex items-center justify-between border-b px-4 py-2.5 sm:px-5"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--warning-bg)' }}
          >
            <div className="flex items-center gap-2 text-xs font-bold" style={{ color: 'var(--warning)' }}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Spaced Recall Due ({plan.dueReviews.length} {plan.dueReviews.length === 1 ? 'chapter' : 'chapters'})
            </div>
            <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>Re-test cloze or quiz</span>
          </div>
          <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
            {plan.dueReviews.slice(0, 6).map(({ chapter, progress }) => {
              const subj = GS_SUBJECT_BY_ID[chapter.subjectId];
              const hasStory = Boolean(getGsStoryForChapter(storyIndex, chapter));
              return (
                <div
                  key={chapter.id}
                  className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="font-bold" style={{ color: subj.accent }}>{subj.name}</span>
                      <span style={{ color: 'var(--text-muted)' }}>
                        · pp. {chapter.pageStart === chapter.pageEnd ? chapter.pageStart : `${chapter.pageStart}–${chapter.pageEnd}`} · Box {progress.box ?? 1}
                      </span>
                    </div>
                    <div className="text-[13.5px] font-semibold">{chapter.title}</div>
                    {progress.note && (
                      <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                        Hook: {progress.note}
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {hasStory && (
                      <button
                        type="button"
                        onClick={() => openStoryModal(chapter, 'cloze')}
                        className="btn-subtle inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold"
                      >
                        <BookOpen className="h-3 w-3" aria-hidden="true" />
                        Recall
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        reviewGsChapter(chapter.id, false);
                        emitToast(`Reset "${chapter.title}" to Box 1 (due tomorrow).`, 'info');
                      }}
                      className="btn-subtle rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold"
                      style={{ color: 'var(--danger)' }}
                    >
                      Forgot
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        reviewGsChapter(chapter.id, true);
                        const nextB = Math.min(5, (progress.box ?? 1) + 1);
                        emitToast(`Promoted "${chapter.title}" to Box ${nextB}!`, 'success');
                      }}
                      className="btn-subtle rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold"
                      style={{ borderColor: 'var(--success-border)', backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
                    >
                      Got it ✓
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search chapter, subject or page…"
            aria-label="Search GS chapters"
            className="input-studio w-full py-1.5 pl-8 pr-3 text-xs"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {([
            ['all', 'All'],
            ['story', `Story Live (${storyIndex?.totalChapters ?? 0})`],
            ['pending', 'Unread'],
            ['done', 'Read'],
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
                className="rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors"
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

      {/* 4-Tier Collapsible Subject Syllabus */}
      <div className="space-y-4">
        {tiers.map((tier) => {
          const meta = GS_TIER_META[tier];
          const tierSubjects = GS_SUBJECTS.filter((s) => s.tier === tier);
          const visibleSubjects = tierSubjects.filter((s) => (filteredChaptersBySubj.get(s.id)?.length ?? 0) > 0);
          if (visibleSubjects.length === 0) return null;

          return (
            <section key={tier} className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold tracking-tight">{meta.title}</h3>
                    <span
                      className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                      style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
                    >
                      {meta.badge}
                    </span>
                  </div>
                  <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>{meta.desc}</p>
                </div>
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

                  return (
                    <div key={subj.id} className="studio-card overflow-hidden">
                      <button
                        type="button"
                        onClick={() => toggleSubject(subj.id)}
                        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--surface-hover)]"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[10px] font-bold text-white"
                            style={{ backgroundColor: subj.accent }}
                          >
                            {String(subj.bookOrder).padStart(2, '0')}
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[13.5px] font-bold">{subj.name}</span>
                              <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                                pp. {subj.pageStart}–{subj.pageEnd} · {allSubjChs.length} ch
                              </span>
                            </div>
                            <div className="mt-1 h-1 w-28 overflow-hidden rounded-full sm:w-40" style={{ backgroundColor: 'var(--surface-2)' }}>
                              <div
                                className="h-full rounded-full transition-[width] duration-300"
                                style={{ width: `${subjPct}%`, backgroundColor: subj.accent }}
                              />
                            </div>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <span className="tabular-nums text-[11.5px] font-bold" style={{ color: subjPct === 100 ? 'var(--success)' : 'var(--text-secondary)' }}>
                            {subjDonePages}/{subjTotalPages}p
                          </span>
                          {expanded ? (
                            <ChevronDown className="h-4 w-4" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
                          ) : (
                            <ChevronRight className="h-4 w-4" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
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
                            const storyBundle = getGsStoryForChapter(storyIndex, ch);
                            const bestScore = prog?.bestQuizScore;

                            return (
                              <div key={ch.id} className="px-4 py-2.5">
                                <div className="flex items-start justify-between gap-2.5">
                                  <div className="flex min-w-0 items-start gap-2.5">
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
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className={`text-[13px] font-semibold ${done ? 'line-through opacity-75' : ''}`}>
                                          {ch.chapterNo}. {ch.title}
                                        </span>
                                        {storyBundle && (
                                          <span
                                            className="rounded-full px-1.5 py-0.5 text-[9.5px] font-bold"
                                            style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}
                                          >
                                            Story + {storyBundle.quizzes.length}Q
                                          </span>
                                        )}
                                        {typeof bestScore === 'number' && bestScore > 0 && (
                                          <span
                                            className="tabular-nums rounded-full px-1.5 py-0.5 text-[9.5px] font-bold"
                                            style={{
                                              backgroundColor: bestScore >= 60 ? 'var(--success-bg)' : 'var(--warning-bg)',
                                              color: bestScore >= 60 ? 'var(--success)' : 'var(--warning)',
                                            }}
                                          >
                                            Quiz {bestScore}%
                                          </span>
                                        )}
                                        {badge && (
                                          <span
                                            className="rounded-full px-1.5 py-0.5 text-[9.5px] font-bold"
                                            style={{ backgroundColor: badge.bg, color: badge.fg }}
                                          >
                                            {badge.label}
                                          </span>
                                        )}
                                      </div>
                                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                                        <span>pp. {ch.pageStart === ch.pageEnd ? ch.pageStart : `${ch.pageStart}–${ch.pageEnd}`} ({ch.pages}p)</span>
                                        {done && prog?.dueDate && !due && (
                                          <span>· next recall {formatGsShortDate(prog.dueDate)}</span>
                                        )}
                                      </div>
                                      {prog?.note && !isEditing && (
                                        <div
                                          className="mt-1 rounded-md px-2 py-1 text-[11.5px]"
                                          style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
                                        >
                                          {prog.note}
                                        </div>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex shrink-0 items-center gap-1">
                                    {storyBundle && (
                                      <button
                                        type="button"
                                        onClick={() => openStoryModal(ch, 'story')}
                                        title={`Open story, audio, cloze & ${storyBundle.quizzes.length}-question quiz`}
                                        aria-label={`Study ${ch.title}`}
                                        className="btn-cta inline-flex h-7 items-center gap-1 rounded-md px-2 text-[10.5px] font-semibold"
                                      >
                                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                                        Study
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => openNoteEditor(ch)}
                                      title="Add 3-line memory hook / mnemonic"
                                      aria-label={`Edit memory hook for ${ch.title}`}
                                      className="btn-ghost inline-flex h-7 w-7 items-center justify-center rounded-md border"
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
                                      className="btn-subtle rounded-md px-2 py-1 text-[10.5px] font-semibold"
                                    >
                                      PYQs
                                    </button>
                                  </div>
                                </div>

                                {isEditing && (
                                  <div className="mt-2 ml-7 space-y-1.5">
                                    <textarea
                                      rows={2}
                                      maxLength={280}
                                      value={draftNote}
                                      onChange={(e) => setDraftNote(e.target.value)}
                                      placeholder="Key articles, dates, rivers, mnemonics (max 280 chars)…"
                                      className="input-studio w-full px-2.5 py-1.5 text-xs"
                                    />
                                    <div className="flex items-center justify-end gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => setEditingNoteId(null)}
                                        className="btn-subtle rounded-md px-2.5 py-1 text-[11px] font-semibold"
                                      >
                                        Cancel
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => saveNote(ch.id)}
                                        className="btn-cta inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold"
                                      >
                                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                        Save Hook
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

      {/* Story-Driven GS Learning Studio Modal */}
      {activeStory && (
        <GsStoryModal
          chapter={activeStory.chapter}
          bundle={activeStory.bundle}
          initialTab={activeStory.initialTab}
          isDone={Boolean(plan.config.chapters[activeStory.chapter.id]?.done)}
          bestQuizScore={plan.config.chapters[activeStory.chapter.id]?.bestQuizScore}
          onMarkDone={() => markBiteRead(activeStory.chapter)}
          onRecordQuizScore={(scorePct) => {
            recordGsQuizScore(activeStory.chapter.id, scorePct);
            if (scorePct >= 60) {
              emitToast(`Quiz ${scorePct}% · chapter marked read & recall set!`, 'success');
            }
          }}
          onLaunchPyqs={() => launchGsPyqs(activeStory.chapter.subjectId)}
          onClose={() => setActiveStory(null)}
        />
      )}
    </div>
  );
}
