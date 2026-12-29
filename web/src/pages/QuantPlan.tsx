import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  Brain,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileDown,
  Flame,
  RefreshCw,
  ShieldCheck,
  Shuffle,
  Sparkles,
  Target,
  Trophy,
} from 'lucide-react';
import {
  PACE_SPECS,
  computeQuantPlan,
  computeReplanStartDate,
  formatShortDate,
  subSprintKey,
  type ChapterStatus,
} from '@/lib/quantPlan';
import { exportQuantPlanPdf } from '@/lib/exportQuantPlanPdf';
import { computeQuantMemoryLoop } from '@/lib/quantRetention';
import { summarizeTypeSrs } from '@/lib/typeSrs';
import { type QuantPlanPace, getIstDateStr } from '@/lib/types';
import { useAppStore } from '@/store/useAppStore';
import { emitToast } from '@/components/ToastHost';
import { RoadmapRivalsCard } from '@/components/RoadmapRivalsCard';
import { GsRoadmapPanel } from '@/components/GsRoadmapPanel';
import { SegmentedTabs } from '@/components/SegmentedTabs';

function statusStyle(status: ChapterStatus): { label: string; bg: string; fg: string } {
  if (status === 'mastered') {
    return { label: 'Mastered', bg: 'var(--success-bg)', fg: 'var(--success)' };
  }
  if (status === 'overdue') {
    return { label: 'Overdue', bg: 'rgba(244,63,94,0.12)', fg: '#fb7185' };
  }
  if (status === 'due_today') {
    return { label: 'Due today', bg: 'var(--warning-bg)', fg: 'var(--warning)' };
  }
  if (status === 'active') {
    return { label: 'In progress', bg: 'var(--accent-bg)', fg: 'var(--accent)' };
  }
  return { label: 'Upcoming', bg: 'var(--surface-2)', fg: 'var(--text-muted)' };
}

export function QuantPlanPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab: 'quant' | 'gs' = searchParams.get('tab') === 'gs' ? 'gs' : 'quant';
  const setActiveTab = (next: 'quant' | 'gs') => {
    const p = new URLSearchParams(searchParams);
    if (next === 'gs') p.set('tab', 'gs');
    else p.delete('tab');
    setSearchParams(p, { replace: true });
  };
  const {
    hunterName,
    quantPlan,
    setQuantPlan,
    targetExamDate,
    streak,
    solvedById = {},
    patternStats = {},
    mockHistory = [],
    typeSrs,
    togglePatternFlag,
  } = useAppStore();
  const [exportingPdf, setExportingPdf] = useState(false);

  const todayStr = getIstDateStr();
  const srsSummary = useMemo(() => summarizeTypeSrs(typeSrs, todayStr), [typeSrs, todayStr]);

  const plan = useMemo(
    () =>
      computeQuantPlan({
        config: quantPlan,
        todayStr,
        targetExamDate,
        streak,
        solvedById,
        patternStats,
        mockHistory,
      }),
    [quantPlan, todayStr, targetExamDate, streak, solvedById, patternStats, mockHistory]
  );

  const memoryLoop = useMemo(
    () =>
      computeQuantMemoryLoop({
        chapters: plan.allChapters,
        solvedById,
        typeSrs,
        activeTopic: plan.activeChapter?.topic ?? null,
        todayStr,
      }),
    [plan.allChapters, plan.activeChapter?.topic, solvedById, typeSrs, todayStr]
  );

  // Expand the phase containing the active chapter by default (all others toggleable)
  const defaultPhase = plan.activeChapter?.phase ?? 1;
  const [openPhases, setOpenPhases] = useState<Record<number, boolean>>({ [defaultPhase]: true });
  const [showAllWeeks, setShowAllWeeks] = useState(false);

  // Scroll straight to Roadmap Rivals when linked from Dashboard compact card
  useEffect(() => {
    if (searchParams.get('focus') !== 'rivals') return;
    const t = window.setTimeout(() => {
      document.getElementById('quant-rivals-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 120);
    return () => window.clearTimeout(t);
  }, [searchParams]);

  const togglePhase = (phase: number) =>
    setOpenPhases((prev) => ({ ...prev, [phase]: !prev[phase] }));

  const overallPct = Math.round((plan.totalSolvedQs / Math.max(1, plan.totalQs)) * 100);
  const rankProgress = plan.rank.nextMin
    ? Math.min(
        100,
        Math.round(
          ((plan.masteredCount - plan.rank.minMastered) /
            Math.max(1, plan.rank.nextMin - plan.rank.minMastered)) *
            100
        )
      )
    : 100;

  const launchChapterTest = (chapter: string) => {
    navigate(
      `/mocks?tab=chapter&subject=Quant&topic=${encodeURIComponent(chapter)}&autostart=1`
    );
  };

  const adjustChapterDays = (topic: string, nextDays: number, recommendedDays: number) => {
    const clamped = Math.max(1, Math.min(30, Math.round(nextDays)));
    const nextMap: Record<string, number> = { ...(plan.config.chapterDays ?? {}) };
    if (clamped === recommendedDays) delete nextMap[topic];
    else nextMap[topic] = clamped;
    setQuantPlan({
      startDate: plan.config.startDate,
      pace: plan.config.pace,
      chapterDays: Object.keys(nextMap).length > 0 ? nextMap : undefined,
    });
  };

  const launchMultiChapterTest = (opts: {
    prefix: string;
    title: string;
    chapters: string[];
  }) => {
    const params = new URLSearchParams({
      tab: 'chapter',
      weekly: '1',
      prefix: opts.prefix,
      title: opts.title,
      chapters: opts.chapters.join('||'),
      autostart: '1',
    });
    navigate(`/mocks?${params.toString()}`);
  };

  const visibleWeeks = showAllWeeks
    ? plan.weeklyCheckpoints
    : (() => {
        const focusWeek = plan.currentWeeklyDue?.week ?? plan.nextUpcomingWeekly?.week ?? 1;
        const startIdx = Math.max(
          0,
          Math.min(focusWeek - 1, Math.max(0, plan.weeklyCheckpoints.length - 4))
        );
        return plan.weeklyCheckpoints.slice(startIdx, startIdx + 4);
      })();

  const pacePillText =
    plan.startsInDays > 0
      ? plan.totalSolvedQs > 0
        ? `+${plan.totalSolvedQs} Qs early`
        : plan.startsInDays === 1
          ? 'Starts tomorrow'
          : `Starts in ${plan.startsInDays}d`
      : plan.todaySurplusQs > 0
        ? `+${plan.todaySurplusQs} extra today`
        : plan.paceDeltaDays > 0
          ? `${plan.paceDeltaDays}d ahead`
          : plan.paceDeltaDays < 0
            ? `${Math.abs(plan.paceDeltaDays)}d behind`
            : 'On track';

  const pacePillColor =
    plan.paceDeltaDays > 0 || (plan.startsInDays > 0 && plan.totalSolvedQs > 0) || plan.todaySurplusQs > 0
      ? 'var(--success)'
      : plan.paceDeltaDays < 0
        ? 'var(--danger)'
        : 'var(--accent)';

  const pacePillBg =
    plan.paceDeltaDays > 0 || (plan.startsInDays > 0 && plan.totalSolvedQs > 0) || plan.todaySurplusQs > 0
      ? 'var(--success-bg)'
      : plan.paceDeltaDays < 0
        ? 'var(--danger-bg)'
        : 'var(--accent-bg)';

  return (
    <div className="page-enter space-y-5">
      {/* Compact Roadmap Track Switcher (keeps bottom nav at 7 icons!) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="inline-flex items-center gap-1 text-xs font-medium transition-colors hover:text-[var(--accent)]"
          style={{ color: 'var(--text-muted)' }}
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Dashboard
        </button>
        <SegmentedTabs
          ariaLabel="Roadmap subject track"
          value={activeTab}
          onChange={setActiveTab}
          items={[
            { value: 'quant', label: 'Quant Roadmap' },
            { value: 'gs', label: 'GS · Fatman 2026' },
          ]}
        />
      </div>

      {activeTab === 'gs' ? (
        <GsRoadmapPanel />
      ) : (
        <>
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold sm:text-[26px]">Quant Mastery Roadmap</h1>
          <p className="mt-1 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            Active book: <strong>25-26 PYQ</strong> ({plan.totalQs.toLocaleString()} Qs · 26 chapters) in 3 priority tiers · CGL PYQ book (6,680 Qs) linked per chapter.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {(plan.daysSavedByProgress > 0 || plan.autoShiftedDays > 0 || plan.startsInDays > 0 || plan.todaySurplusQs > 0) && (
              <span
                className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold tabular-nums"
                style={{
                  borderColor:
                    plan.daysSavedByProgress > 0 || plan.todaySurplusQs > 0 || (plan.startsInDays > 0 && plan.totalSolvedQs > 0)
                      ? 'var(--success)'
                      : 'var(--accent)',
                  backgroundColor:
                    plan.daysSavedByProgress > 0 || plan.todaySurplusQs > 0 || (plan.startsInDays > 0 && plan.totalSolvedQs > 0)
                      ? 'var(--success-bg)'
                      : 'var(--accent-bg)',
                  color:
                    plan.daysSavedByProgress > 0 || plan.todaySurplusQs > 0 || (plan.startsInDays > 0 && plan.totalSolvedQs > 0)
                      ? 'var(--success)'
                      : 'var(--accent)',
                }}
              >
                Auto-adjust on
                {plan.startsInDays > 0
                  ? plan.totalSolvedQs > 0
                    ? ` · ${plan.totalSolvedQs} Qs head start (${plan.daysSavedByProgress}d saved)`
                    : ` · starts ${formatShortDate(plan.config.startDate)}`
                  : plan.todaySurplusQs > 0
                    ? ` · +${plan.todaySurplusQs} extra today`
                    : plan.daysSavedByProgress > 0
                      ? ` · ${plan.daysSavedByProgress}d saved`
                      : ` · shifted to today (+${plan.autoShiftedDays}d)`}
              </span>
            )}
            {srsSummary.total > 0 && (
              <button
                type="button"
                onClick={() => navigate('/mocks?tab=chapter')}
                className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors hover:border-[var(--accent)]"
                style={{
                  borderColor: srsSummary.due.length > 0 ? 'var(--warning)' : 'var(--border)',
                  backgroundColor: srsSummary.due.length > 0 ? 'var(--warning-bg)' : 'var(--surface-2)',
                  color: srsSummary.due.length > 0 ? 'var(--warning)' : 'var(--text-secondary)',
                }}
              >
                Type SRS: {srsSummary.due.length} due · {srsSummary.slow.length} slow (&gt;45s) · {srsSummary.mastered.length} mastered →
              </button>
            )}
          </div>
        </div>

        {/* Pace Switcher */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-lg border p-0.5"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
            role="group"
            aria-label="Quant roadmap pace"
          >
            {(['sprint', 'standard', 'steady'] as QuantPlanPace[]).map((p) => {
              const active = plan.config.pace === p;
              return (
                <button
                  key={p}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setQuantPlan({ startDate: plan.config.startDate, pace: p });
                    emitToast(`Switched to ${PACE_SPECS[p].label} (${PACE_SPECS[p].qsPerDay} Qs/day)`, 'info');
                  }}
                  className="rounded-md px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--cta-bg)' : 'transparent',
                    color: active ? 'var(--cta-ink)' : 'var(--text-secondary)',
                  }}
                >
                  {PACE_SPECS[p].shortLabel}
                </button>
              );
            })}
          </div>
          <label className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px]" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)', color: 'var(--text-secondary)' }}>
            <Calendar className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="sr-only">Roadmap start date</span>
            <input
              type="date"
              value={plan.config.startDate}
              aria-label="Roadmap start date"
              onChange={(e) => {
                if (e.target.value) {
                  setQuantPlan({ startDate: e.target.value, pace: plan.config.pace, chapterDays: plan.config.chapterDays });
                  emitToast(`Deadlines anchored to ${formatShortDate(e.target.value)}`, 'success');
                }
              }}
              className="bg-transparent text-[11.5px] font-semibold tabular-nums outline-none"
              style={{ color: 'var(--text)' }}
            />
          </label>
          <button
            type="button"
            disabled={exportingPdf}
            onClick={async () => {
              setExportingPdf(true);
              try {
                await exportQuantPlanPdf(plan, targetExamDate, hunterName || 'Aspirant');
                emitToast('Exported Quant Roadmap wall-chart PDF', 'success');
              } catch {
                emitToast('Could not export roadmap PDF', 'warning');
              } finally {
                setExportingPdf(false);
              }
            }}
            className="btn-subtle inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold disabled:opacity-50"
          >
            <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
            {exportingPdf ? 'Exporting…' : 'Wall-Chart PDF'}
          </button>
        </div>
      </div>

      {/* Hero Summary Bento: Rank + Deadline Finish + Active Mission */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(280px,1fr)]">
        {/* Active Chapter Mission Card */}
        <section
          data-spotlight
          className="studio-card hero-surface studio-spotlight relative overflow-hidden p-5 pl-6 sm:p-6 sm:pl-7"
        >
          <span
            className="pointer-events-none absolute bottom-4 left-0 top-4 w-[3.5px] rounded-r-full"
            style={{ backgroundColor: 'var(--accent)' }}
            aria-hidden="true"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--accent)' }}>
              <Target className="h-3.5 w-3.5" aria-hidden="true" />
              {plan.activeChapter ? `Active Mission · Chapter #${plan.activeChapter.order} of 26` : 'Syllabus Complete'}
            </div>
            <span
              className="rounded-full px-2 py-0.5 text-[10.5px] font-bold tabular-nums"
              style={{ backgroundColor: pacePillBg, color: pacePillColor }}
            >
              {pacePillText}
            </span>
          </div>

          {plan.activeChapter ? (
            <>
              <div className="mt-2 flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
                <div className="min-w-0">
                  <h2 className="text-xl font-bold tracking-tight sm:text-[22px]">
                    {plan.activeChapter.topic}
                  </h2>
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
                    <span className="whitespace-nowrap">
                      Deadline <strong style={{ color: 'var(--text)' }}>{formatShortDate(plan.activeChapter.deadlineDate)}</strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="whitespace-nowrap">
                      {plan.activeChapter.daysRemaining > 0
                        ? `${plan.activeChapter.daysRemaining}d left`
                        : plan.activeChapter.daysRemaining === 0
                          ? 'Due today'
                          : `${Math.abs(plan.activeChapter.daysRemaining)}d overdue`}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="whitespace-nowrap">
                      {plan.activeChapter.solvedQs}/{plan.activeChapter.totalQs} solved ({plan.activeChapter.pct}%)
                    </span>
                  </p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                    <span className="whitespace-nowrap">
                      Fixed <strong className="tabular-nums" style={{ color: 'var(--text)' }}>{plan.activeChapter.daysAllocated}d</strong> for {plan.activeChapter.totalQs} Qs (~{plan.activeChapter.qsPerDayForChapter}/day)
                    </span>
                    <span className="hidden sm:inline" aria-hidden="true">·</span>
                    <span className="whitespace-nowrap">
                      {plan.startsInDays > 0
                        ? `Day 1 target: `
                        : plan.todaySurplusQs > 0
                          ? `Target hit (+${plan.todaySurplusQs} extra) · next: `
                          : `Today's target: `}
                      <strong className="tabular-nums" style={{ color: 'var(--text)' }}>{plan.dailyMissionQs} Qs</strong>
                      {plan.activeChapter.remainingQs < plan.dailyMissionQs && (
                        <span className="opacity-75"> ({plan.activeChapter.remainingQs} here + {plan.dailyMissionQs - plan.activeChapter.remainingQs} next)</span>
                      )}
                    </span>
                    {plan.activeChapter.subSprints && (
                      <>
                        <span className="hidden sm:inline" aria-hidden="true">·</span>
                        <span className="whitespace-nowrap">{plan.activeChapter.subSprints.length} sub-sprints</span>
                      </>
                    )}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => navigate(`/practice?subject=Quant&topic=${encodeURIComponent(plan.activeChapter!.topic)}&book=pyq2526`)}
                    className="btn-cta inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold"
                  >
                    Practice Now
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => launchChapterTest(plan.activeChapter!.topic)}
                    className="btn-subtle rounded-xl px-3 py-2 text-xs font-semibold"
                  >
                    Chapter Test
                  </button>
                </div>
              </div>

              {plan.activeChapter.subSprints && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {plan.activeChapter.subSprints.map((sp, i) => (
                    <span
                      key={sp}
                      className="rounded-full border px-2 py-0.5 text-[10.5px]"
                      style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
                    >
                      Part {i + 1}: {sp}
                    </span>
                  ))}
                </div>
              )}

              <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
                <div
                  className="h-full rounded-full transition-[width] duration-500"
                  style={{
                    width: `${plan.activeChapter.pct}%`,
                    background: 'linear-gradient(90deg, var(--accent), var(--success))',
                  }}
                />
              </div>
            </>
          ) : (
            <div className="mt-2">
              <h2 className="text-xl font-bold">All 26 Quant Chapters Mastered</h2>
              <p className="mt-1 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
                Maintain sharpness with full mocks and weekly mixed boss tests.
              </p>
            </div>
          )}

          {plan.paceDeltaDays < 0 && plan.activeChapter && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[11.5px]" style={{ borderColor: 'var(--warning-border, var(--border))', backgroundColor: 'var(--warning-bg, var(--surface-2))' }}>
              <span style={{ color: 'var(--text)' }}>
                {plan.catchUpBonusQs > 0
                  ? `Catch-up split: do +${plan.catchUpBonusQs} Qs/day for next 3 days to keep ${formatShortDate(plan.projectedFinishDate)} finish date — or re-anchor.`
                  : 'Behind schedule — re-anchor remaining deadlines to today.'}
              </span>
              <button
                type="button"
                onClick={() => {
                  const nextStart = computeReplanStartDate(plan.allChapters, plan.config.pace, todayStr);
                  setQuantPlan({ startDate: nextStart, pace: plan.config.pace, chapterDays: plan.config.chapterDays });
                  emitToast('Remaining deadlines re-anchored from today', 'success');
                }}
                className="btn-subtle inline-flex shrink-0 items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                Re-plan from today
              </button>
            </div>
          )}
        </section>

        {/* Rank, Projected Finish & Weekly Boss Card */}
        <section className="studio-card flex flex-col justify-between gap-4 p-5 sm:p-6">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--accent)' }}>
                <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                Rank {plan.rank.level} · {plan.rank.title}
              </span>
              <span className="tabular-nums text-[11.5px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                {plan.masteredCount}/26 mastered
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
              <div
                className="h-full rounded-full transition-[width] duration-500"
                style={{ width: `${rankProgress}%`, backgroundColor: 'var(--success)' }}
              />
            </div>
            <p className="mt-1.5 tabular-nums text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              {plan.rank.nextMin
                ? `${plan.rank.nextMin - plan.masteredCount} more chapter${plan.rank.nextMin - plan.masteredCount === 1 ? '' : 's'} to next rank · ${overallPct}% of bank solved`
                : 'Top Quant Rank achieved · keep revising via mocks'}
            </p>
          </div>

          <div className="space-y-2.5">
            <div className="grid grid-cols-3 gap-2 rounded-xl border p-3 text-center" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}>
              <div>
                <div className="tabular-nums text-sm font-bold">{formatShortDate(plan.projectedFinishDate)}</div>
                <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                  Syllabus ({plan.totalDays}d)
                </div>
              </div>
              <div className="border-x" style={{ borderColor: 'var(--border)' }}>
                <div
                  className="tabular-nums text-sm font-bold"
                  style={{ color: plan.examMarginDays >= 60 ? 'var(--success)' : plan.examMarginDays >= 0 ? 'var(--warning)' : '#fb7185' }}
                >
                  {plan.examMarginDays}d
                </div>
                <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                  For mocks
                </div>
              </div>
              <div>
                <div className="tabular-nums text-sm font-bold">
                  {plan.completedWeeklyCount}/{plan.totalWeeks}
                </div>
                <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Weekly tests</div>
              </div>
            </div>

            {plan.examMarginDays > 0 && (() => {
              const totalWindow = Math.max(1, plan.totalDays + plan.examMarginDays);
              const sylPct = Math.min(100, Math.max(12, Math.round((plan.totalDays / totalWindow) * 100)));
              const mockMonths = (plan.examMarginDays / 30.4).toFixed(1);
              return (
                <div className="space-y-1">
                  <div className="flex h-2 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
                    <div style={{ width: `${sylPct}%`, backgroundColor: 'var(--accent)' }} title={`Syllabus: ${plan.totalDays}d`} />
                    <div style={{ width: `${100 - sylPct}%`, backgroundColor: 'var(--success)', opacity: 0.78 }} title={`Mocks & Revision: ${plan.examMarginDays}d`} />
                  </div>
                  <div className="flex justify-between gap-2 text-[10px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    <span>Syllabus: {plan.totalDays}d from {formatShortDate(plan.config.startDate)}</span>
                    <span style={{ color: 'var(--success)' }}>Mocks: {mockMonths} mo (→ {formatShortDate(targetExamDate)})</span>
                  </div>
                </div>
              );
            })()}
          </div>

          {plan.currentWeeklyDue ? (
            <button
              type="button"
              onClick={() =>
                launchMultiChapterTest({
                  prefix: plan.currentWeeklyDue!.testIdPrefix,
                  title: `Weekly Quant Test · Week ${plan.currentWeeklyDue!.week}`,
                  chapters: plan.currentWeeklyDue!.chapters,
                })
              }
              className="btn-cta flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-xs font-semibold"
            >
              <span className="min-w-0 truncate">
                Take Week {plan.currentWeeklyDue.week} Test Today (25 Qs · 15m)
              </span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </button>
          ) : plan.nextUpcomingWeekly ? (
            <div className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
              <span className="inline-flex min-w-0 items-center gap-1.5 sm:gap-2">
                <Calendar className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
                <span className="truncate">
                  <span className="sm:hidden">Next: </span>
                  <span className="hidden sm:inline">Next Weekly Test: </span>
                  <strong style={{ color: 'var(--text)' }}>Week {plan.nextUpcomingWeekly.week}</strong> · {formatShortDate(plan.nextUpcomingWeekly.endDate)}
                </span>
              </span>
              <span className="shrink-0 text-[10.5px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Locked till date
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-xl border px-3 py-2 text-xs" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}>
              <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              All scheduled weekly checkpoints done.
            </div>
          )}
        </section>
      </div>

      {/* Cognitive Memory Retention Loop (Spacing · Interleaving · Retrieval Practice) */}
      <section className="studio-card overflow-hidden">
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3 sm:px-6"
          style={{ backgroundColor: 'var(--surface-2)' }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <Brain className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
            <h2 className="text-[14px] font-bold tracking-tight">Memory Retention Loop</h2>
            {memoryLoop.avgRetentionPct !== null && (
              <span
                className="tabular-nums rounded-full px-2 py-0.5 text-[10px] font-bold"
                style={{
                  backgroundColor:
                    memoryLoop.avgRetentionPct >= 75
                      ? 'var(--success-bg)'
                      : memoryLoop.avgRetentionPct >= 45
                        ? 'var(--warning-bg)'
                        : 'var(--danger-bg)',
                  color:
                    memoryLoop.avgRetentionPct >= 75
                      ? 'var(--success)'
                      : memoryLoop.avgRetentionPct >= 45
                        ? 'var(--warning)'
                        : 'var(--danger)',
                }}
              >
                Avg retention {memoryLoop.avgRetentionPct}%
              </span>
            )}
          </div>
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            Ebbinghaus spacing · Bjork interleaving · 36s speed gate
          </span>
        </div>

        <div className="grid grid-cols-1 divide-y divide-[var(--border)] lg:grid-cols-3 lg:divide-x lg:divide-y-0">
          {/* 1) Interleaved 3-Chapter Mix */}
          <div className="flex flex-col justify-between gap-3 p-4 sm:p-5">
            <div>
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
                <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
                Interleaved Recall Mix
              </div>
              <p className="mt-1.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Mix active + fading chapters to train <strong>pattern selection</strong> under exam pressure (not blocked drills).
              </p>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {memoryLoop.interleaveChapters.map((topic) => {
                  const r = memoryLoop.byTopic.get(topic);
                  return (
                    <span
                      key={topic}
                      className="rounded-md border px-2 py-0.5 text-[10.5px] font-semibold"
                      style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
                    >
                      {topic}
                      {r && r.state !== 'unseen' ? (
                        <span className="ml-1 tabular-nums opacity-70">{r.retentionPct}%</span>
                      ) : null}
                    </span>
                  );
                })}
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                launchMultiChapterTest({
                  prefix: `mix-${todayStr}`,
                  title: `Interleaved Mix · ${memoryLoop.interleaveChapters.join(' + ')}`,
                  chapters: memoryLoop.interleaveChapters,
                })
              }
              className="btn-cta inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold"
            >
              <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
              Start Mixed Recall Sprint
            </button>
          </div>

          {/* 2) Due Types SRS Queue (Pre-testing anticipation) */}
          <div className="flex flex-col justify-between gap-3 p-4 sm:p-5">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--warning)' }}>
                  <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                  Due Types SRS
                </span>
                <span className="tabular-nums text-[10.5px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  {memoryLoop.dueTypesCount} due · {memoryLoop.slowTypesCount} slow
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Recall your exact formula before solving. Right in <strong>≤36s</strong> promotes Box 1→5 (1→3→7→14→30d).
              </p>
              {memoryLoop.topDueTypes.length > 0 ? (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {memoryLoop.topDueTypes.slice(0, 3).map((e) => (
                    <span
                      key={e.key}
                      title={`${e.chapter} · ${e.pattern} (Box ${e.box})`}
                      className="max-w-full truncate rounded-md border px-2 py-0.5 text-[10.5px] font-medium"
                      style={{ borderColor: 'var(--warning-border, var(--border))', backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
                    >
                      {e.chapter}: {e.pattern.slice(0, 18)}
                    </span>
                  ))}
                </div>
              ) : (
                <div className="mt-2.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {memoryLoop.masteredTypesCount > 0
                    ? `Queue clear · ${memoryLoop.masteredTypesCount} Types mastered ≤36s.`
                    : 'Solve a timed chapter test to seed your Type SRS queue.'}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => navigate('/mocks?tab=chapter')}
              className="btn-subtle inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold"
            >
              Open Due Types SRS
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {/* 3) Fading Chapters Rescue (Desirable Difficulty Window) */}
          <div className="flex flex-col justify-between gap-3 p-4 sm:p-5">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--success)' }}>
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  Decay Rescue
                </span>
                <span className="tabular-nums text-[10.5px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  {memoryLoop.fadingChapters.length} fading
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Review right around <strong>~64% retention</strong> — hard enough to strengthen memory without full forgetting.
              </p>
              {memoryLoop.fadingChapters.length > 0 ? (
                <div className="mt-2.5 space-y-1.5">
                  {memoryLoop.fadingChapters.slice(0, 3).map((fc) => (
                    <button
                      key={fc.topic}
                      type="button"
                      onClick={() => launchChapterTest(fc.topic)}
                      className="flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-[11.5px] font-semibold transition-colors hover:border-[var(--accent)]"
                      style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
                    >
                      <span className="truncate">{fc.topic}</span>
                      <span
                        className="tabular-nums shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold"
                        style={{
                          backgroundColor: fc.state === 'at_risk' ? 'var(--danger-bg)' : 'var(--warning-bg)',
                          color: fc.state === 'at_risk' ? 'var(--danger)' : 'var(--warning)',
                        }}
                      >
                        {fc.retentionPct}%
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="mt-2.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {memoryLoop.studiedCount > 0
                    ? 'All studied chapters are fresh (≥75% retention).'
                    : 'Retention curve activates automatically once you start solving Quant.'}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => navigate('/vault?subject=Quant')}
              className="btn-subtle inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold"
            >
              Formula &amp; Shortcut Recall
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      {/* Milestone Badges Strip */}
      <section className="studio-card p-4 sm:px-5">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold">
            <Award className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} aria-hidden="true" />
            Milestone Badges
          </div>
          <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {plan.badges.filter((b) => b.unlocked).length}/{plan.badges.length} unlocked · {streak}d streak
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {plan.badges.map((b) => (
            <div
              key={b.id}
              className="flex min-w-0 items-center gap-2 rounded-lg border px-2.5 py-2"
              style={{
                borderColor: b.unlocked ? 'var(--success)' : 'var(--border)',
                backgroundColor: b.unlocked ? 'var(--success-bg)' : 'var(--surface-2)',
                opacity: b.unlocked ? 1 : 0.65,
              }}
              title={b.hint}
            >
              {b.unlocked ? (
                <Sparkles className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--success)' }} aria-hidden="true" />
              ) : (
                <Flame className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
              )}
              <div className="min-w-0">
                <div className="truncate text-[11.5px] font-semibold leading-tight">{b.title}</div>
                <div className="mt-0.5 line-clamp-2 text-[9.5px] leading-snug" style={{ color: 'var(--text-muted)' }}>{b.hint}</div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Healthy Competition: Roadmap Rivals (Live Chapter Progress, Daily Qs & Streak Race) */}
      <div id="quant-rivals-section" className="scroll-mt-20">
        <RoadmapRivalsCard plan={plan} />
      </div>

      {/* Weekly Revision Checkpoints */}
      <section className="studio-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-5 py-3.5 sm:px-6">
          <div>
            <h2 className="text-[15px] font-bold">Weekly Checkpoint Schedule</h2>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Scheduled every 7 days (25 Qs · 15m) — test unlocks strictly on its specified date.
            </p>
          </div>
          {plan.weeklyCheckpoints.length > visibleWeeks.length && (
            <button
              type="button"
              onClick={() => setShowAllWeeks((v) => !v)}
              className="btn-subtle rounded-lg px-2.5 py-1 text-[11px] font-semibold"
            >
              {showAllWeeks ? 'Show focus window' : `Show all ${plan.weeklyCheckpoints.length} weeks`}
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
          {visibleWeeks.map((w) => (
            <div
              key={w.week}
              className="flex flex-col justify-between gap-2 border-b border-r border-[var(--border)] p-3.5"
              style={{ backgroundColor: w.doneDate ? 'var(--success-bg)' : w.isCurrent ? 'var(--accent-bg)' : undefined }}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold">Week {w.week}</span>
                  <span
                    className="tabular-nums text-[10px] font-semibold"
                    style={{
                      color: w.doneDate
                        ? 'var(--success)'
                        : w.isTestDay
                          ? 'var(--accent)'
                          : 'var(--text-muted)',
                    }}
                  >
                    {w.doneDate
                      ? `Done · ${w.bestPct ?? 0}%`
                      : w.isTestDay
                        ? 'Live today'
                        : formatShortDate(w.endDate)}
                  </span>
                </div>
                <div className="mt-1 line-clamp-2 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  {w.chapters.join(', ')}
                </div>
              </div>
              {w.doneDate ? (
                <div
                  className="rounded-lg border px-2.5 py-1.5 text-center text-[11px] font-semibold"
                  style={{ borderColor: 'var(--success)', backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
                >
                  Completed on {formatShortDate(w.doneDate)}
                </div>
              ) : w.isTestDay ? (
                <button
                  type="button"
                  onClick={() =>
                    launchMultiChapterTest({
                      prefix: w.testIdPrefix,
                      title: `Weekly Quant Test · Week ${w.week}`,
                      chapters: w.chapters,
                    })
                  }
                  className="btn-cta w-full rounded-lg px-2.5 py-1.5 text-[11px] font-semibold"
                >
                  Start Today&apos;s Test (25 Qs · 15m)
                </button>
              ) : (
                <div
                  className="flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold tabular-nums"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)', color: 'var(--text-muted)' }}
                >
                  <Calendar className="h-3 w-3 shrink-0" aria-hidden="true" />
                  {w.isPastDate
                    ? `Closed (${formatShortDate(w.endDate)})`
                    : `Date: ${formatShortDate(w.endDate)}`}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Visual Horizontal Phase Stepper (P1 -> P6) */}
      <nav
        className="studio-card flex items-center gap-1.5 overflow-x-auto px-4 py-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:px-5"
        aria-label="Jump to phase"
      >
        {plan.phases.map((ph, pi) => {
          const phDone = ph.masteredCount === ph.chapters.length;
          const isActivePh = plan.activeChapter?.phase === ph.phase;
          return (
            <div key={ph.phase} className="flex min-w-0 flex-1 items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setOpenPhases((prev) => ({ ...prev, [ph.phase]: true }));
                  window.setTimeout(() => {
                    document.getElementById(`quant-phase-${ph.phase}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }, 40);
                }}
                className="flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors hover:border-[var(--accent)]"
                style={{
                  borderColor: phDone ? 'var(--success)' : isActivePh ? 'var(--accent)' : 'var(--border)',
                  backgroundColor: phDone ? 'var(--success-bg)' : isActivePh ? 'var(--accent-bg)' : 'var(--surface-2)',
                  color: phDone ? 'var(--success)' : isActivePh ? 'var(--accent)' : 'var(--text-secondary)',
                }}
              >
                <span className="font-mono font-bold">T{ph.phase}</span>
                <span className="hidden truncate md:inline">{ph.shortTitle}</span>
                <span className="tabular-nums text-[10px] opacity-80">{ph.masteredCount}/{ph.chapters.length}</span>
              </button>
              {pi < plan.phases.length - 1 && (
                <span
                  className="hidden h-px flex-1 sm:block"
                  style={{ backgroundColor: phDone ? 'var(--success)' : 'var(--border)' }}
                  aria-hidden="true"
                />
              )}
            </div>
          );
        })}
      </nav>

      {/* 6-Phase Ordered Syllabus Timeline */}
      <div className="space-y-3">
        {plan.phases.map((ph) => {
          const isOpen = Boolean(openPhases[ph.phase]);
          const phDone = ph.masteredCount === ph.chapters.length;
          const phPct = Math.round((ph.solvedQs / Math.max(1, ph.totalQs)) * 100);
          return (
            <section id={`quant-phase-${ph.phase}`} key={ph.phase} className="studio-card scroll-mt-16 overflow-hidden">
              <button
                type="button"
                onClick={() => togglePhase(ph.phase)}
                aria-expanded={isOpen}
                className="flex w-full flex-wrap items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-[var(--surface-hover)] sm:px-6"
              >
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  {isOpen ? (
                    <ChevronDown className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
                  ) : (
                    <ChevronRight className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[14.5px] font-bold">{ph.title}</span>
                      <span
                        className="rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums"
                        style={{
                          backgroundColor: phDone ? 'var(--success-bg)' : 'var(--surface-2)',
                          color: phDone ? 'var(--success)' : 'var(--text-secondary)',
                        }}
                      >
                        {ph.masteredCount}/{ph.chapters.length} done
                      </span>
                      {ph.bossTestedDate && (
                        <span className="rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums" style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}>
                          Boss {ph.bossBestPct ?? 0}%
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                      <span className="whitespace-nowrap tabular-nums">{formatShortDate(ph.startDate)} → {formatShortDate(ph.endDate)}</span>
                      {' · '}
                      <span className="whitespace-nowrap tabular-nums">{ph.totalQs.toLocaleString()} Qs ({phPct}%)</span>
                      {' · '}
                      <span className="whitespace-nowrap">
                        {ph.bufferDays > 0 ? `+${ph.bufferDays}d buffer` : 'No buffer'}
                      </span>
                    </p>
                  </div>
                </div>
                <span className="hidden h-1.5 w-28 overflow-hidden rounded-full sm:block" style={{ backgroundColor: 'var(--surface-2)' }} aria-hidden="true">
                  <span
                    className="block h-full rounded-full"
                    style={{
                      width: `${phDone ? 100 : phPct}%`,
                      backgroundColor: phDone ? 'var(--success)' : 'var(--accent)',
                    }}
                  />
                </span>
              </button>

              {isOpen && (
                <div className="border-t border-[var(--border)]">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-xs sm:px-6" style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
                    <span className="min-w-0 flex-1">{ph.rationale}</span>
                    <div className="flex shrink-0 items-center gap-2">
                      {plan.customDaysCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setQuantPlan({ startDate: plan.config.startDate, pace: plan.config.pace });
                            emitToast('Reset all chapter days to Q-count auto pace', 'info');
                          }}
                          className="btn-subtle rounded-lg px-2 py-1 text-[10.5px] font-semibold"
                        >
                          Reset days
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          launchMultiChapterTest({
                            prefix: ph.bossTestIdPrefix,
                            title: `Phase ${ph.phase} Boss · ${ph.shortTitle}`,
                            chapters: ph.chapters.map((c) => c.topic),
                          })
                        }
                        className="btn-cta shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                      >
                        {ph.bossTestedDate ? 'Retake Boss Test' : `Phase ${ph.phase} Boss (25 Qs)`}
                      </button>
                    </div>
                  </div>

                  <div className="divide-y divide-[var(--border)]">
                    {ph.chapters.map((ch) => {
                      const st = statusStyle(ch.status);
                      const ret = memoryLoop.byTopic.get(ch.topic);
                      const retBg =
                        ret?.state === 'fresh'
                          ? 'var(--success-bg)'
                          : ret?.state === 'at_risk'
                            ? 'var(--danger-bg)'
                            : 'var(--warning-bg)';
                      const retFg =
                        ret?.state === 'fresh'
                          ? 'var(--success)'
                          : ret?.state === 'at_risk'
                            ? 'var(--danger)'
                            : 'var(--warning)';
                      return (
                        <div
                          key={ch.topic}
                          className="flex flex-col justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-[var(--surface-hover)] sm:flex-row sm:items-center sm:px-6"
                        >
                          <div className="flex min-w-0 flex-1 items-start gap-3">
                            <span
                              role="img"
                              aria-label={
                                ch.isMastered
                                  ? `${ch.topic} completed automatically (${ch.pct}% solved)`
                                  : `${ch.topic} ${ch.pct}% solved — auto-completes at 80%`
                              }
                              className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border"
                              style={{
                                borderColor: ch.isMastered ? 'var(--success)' : ch.solvedQs > 0 ? 'var(--accent)' : 'var(--border-strong)',
                                backgroundColor: ch.isMastered ? 'var(--success)' : ch.solvedQs > 0 ? 'var(--accent-bg)' : 'transparent',
                                color: ch.isMastered ? '#fff' : 'var(--accent)',
                              }}
                              title={
                                ch.isMastered
                                  ? `Auto-completed (${ch.solvedQs}/${ch.totalQs} Qs · ${ch.pct}%)`
                                  : `Auto-completes at 80% (${Math.max(0, Math.ceil(ch.totalQs * 0.8) - ch.solvedQs)} more Qs needed)`
                              }
                            >
                              {ch.isMastered ? (
                                <Check className="h-3 w-3" aria-hidden="true" />
                              ) : ch.solvedQs > 0 ? (
                                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: 'var(--accent)' }} aria-hidden="true" />
                              ) : null}
                            </span>

                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="tabular-nums text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                                  #{ch.order}
                                </span>
                                <span className="text-[13.5px] font-semibold">{ch.topic}</span>
                                <span
                                  className="rounded-full px-1.5 py-0.5 text-[9.5px] font-bold"
                                  style={{ backgroundColor: st.bg, color: st.fg }}
                                >
                                  {st.label}
                                </span>
                                {ret && ret.state !== 'unseen' && (
                                  <span
                                    title={`Estimated Ebbinghaus retention: ${ret.retentionPct}% (stability ${ret.stabilityDays}d · ${ret.dueTypes} due Types)`}
                                    className="tabular-nums rounded-full px-1.5 py-0.5 text-[9.5px] font-bold"
                                    style={{ backgroundColor: retBg, color: retFg }}
                                  >
                                    {ret.state === 'at_risk' ? `Risk ${ret.retentionPct}%` : ret.state === 'fading' ? `Fading ${ret.retentionPct}%` : `Retain ${ret.retentionPct}%`}
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                {ch.isMastered ? (
                                  <span
                                    className="whitespace-nowrap font-semibold"
                                    style={{
                                      color:
                                        ret && (ret.daysUntilRecall ?? 99) <= 0
                                          ? 'var(--warning)'
                                          : 'var(--success)',
                                    }}
                                  >
                                    {ret && ret.daysUntilRecall !== null
                                      ? ret.daysUntilRecall <= 0
                                        ? 'Mastered · Recall due now'
                                        : `Mastered · Recall in ${ret.daysUntilRecall}d`
                                      : 'Completed · 0d remaining'}
                                  </span>
                                ) : (
                                  <>
                                    <span className="whitespace-nowrap">
                                      Due <strong style={{ color: 'var(--text-secondary)' }}>{formatShortDate(ch.deadlineDate)}</strong>
                                    </span>
                                    <span>·</span>
                                    <span className="whitespace-nowrap">
                                      {ch.solvedQs}/{ch.totalQs} Qs ({ch.pct}%) · {ch.remainingQs} left · ~{ch.qsPerDayForChapter}/day
                                    </span>
                                  </>
                                )}
                                {ch.pyq2526Total > 0 && (
                                  <>
                                    <span>·</span>
                                    <button
                                      type="button"
                                      onClick={() => navigate(`/practice?subject=Quant&topic=${encodeURIComponent(ch.topic)}&book=aditya`)}
                                      className="whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-semibold transition-colors hover:opacity-85"
                                      style={{
                                        backgroundColor: ch.pyq2526Solved >= ch.pyq2526Total ? 'var(--success-bg)' : 'var(--accent-bg)',
                                        color: ch.pyq2526Solved >= ch.pyq2526Total ? 'var(--success)' : 'var(--accent)',
                                      }}
                                      title={`Open ${ch.pyq2526Total} CGL PYQ book questions for ${ch.topic}`}
                                    >
                                      CGL PYQ: {ch.pyq2526Solved}/{ch.pyq2526Total}
                                    </button>
                                  </>
                                )}
                                {ch.lastTestedDate && (
                                  <>
                                    <span>·</span>
                                    <span className="whitespace-nowrap">
                                      Tested {formatShortDate(ch.lastTestedDate)}
                                      {ch.seenTypeCount > 0 ? ` · ${ch.seenTypeCount} types` : ''}
                                    </span>
                                  </>
                                )}
                              </div>
                              {ch.subSprints && !ch.isMastered && (
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                  {ch.subSprints.map((sp) => {
                                    const sk = subSprintKey(ch.topic, sp);
                                    const done = Boolean(patternStats[sk]?.mastered);
                                    return (
                                      <button
                                        key={sp}
                                        type="button"
                                        aria-pressed={done}
                                        onClick={() => togglePatternFlag(sk)}
                                        className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium transition-colors"
                                        style={{
                                          borderColor: done ? 'var(--success)' : 'var(--border)',
                                          backgroundColor: done ? 'var(--success-bg)' : 'var(--surface-2)',
                                          color: done ? 'var(--success)' : 'var(--text-secondary)',
                                        }}
                                      >
                                        <span aria-hidden="true">{done ? '✓' : '○'}</span>
                                        <span className={done ? 'line-through opacity-85' : ''}>{sp}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex shrink-0 flex-wrap items-center gap-2 pl-8 sm:pl-0">
                            {ch.isMastered ? (
                              <span
                                className="rounded-lg border px-2.5 py-1 font-mono text-[11px] font-semibold"
                                style={{ borderColor: 'var(--success)', backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
                              >
                                Done · 0d
                              </span>
                            ) : (
                            <div
                              className="inline-flex items-center overflow-hidden rounded-lg border"
                              style={{ borderColor: ch.isCustomDays ? 'var(--accent)' : 'var(--border)', backgroundColor: 'var(--surface-2)' }}
                              title={ch.isCustomDays ? `Custom fixed days (auto: ${ch.recommendedDays}d from ${ch.remainingQs} remaining Qs)` : `Auto-fixed from ${ch.remainingQs} remaining Qs ÷ ${plan.spec.qsPerDay}/day`}
                            >
                              <button
                                type="button"
                                aria-label={`Decrease fixed days for ${ch.topic}`}
                                disabled={ch.daysAllocated <= 1}
                                onClick={() => adjustChapterDays(ch.topic, ch.daysAllocated - 1, ch.recommendedDays)}
                                className="px-2 py-1 text-xs font-bold disabled:opacity-35 hover:bg-[var(--surface-hover)]"
                              >
                                −
                              </button>
                              <span
                                className="min-w-[34px] text-center font-mono text-[11px] font-semibold tabular-nums"
                                style={{ color: ch.isCustomDays ? 'var(--accent)' : 'var(--text)' }}
                              >
                                {ch.daysAllocated}d
                              </span>
                              <button
                                type="button"
                                aria-label={`Increase fixed days for ${ch.topic}`}
                                disabled={ch.daysAllocated >= 30}
                                onClick={() => adjustChapterDays(ch.topic, ch.daysAllocated + 1, ch.recommendedDays)}
                                className="px-2 py-1 text-xs font-bold disabled:opacity-35 hover:bg-[var(--surface-hover)]"
                              >
                                +
                              </button>
                            </div>
                            )}
                            <button
                              type="button"
                              onClick={() => navigate(`/practice?subject=Quant&topic=${encodeURIComponent(ch.topic)}&book=pyq2526`)}
                              className="btn-subtle rounded-lg px-2.5 py-1.5 text-[11px] font-semibold"
                            >
                              Practice
                            </button>
                            <button
                              type="button"
                              onClick={() => launchChapterTest(ch.topic)}
                              className="btn-subtle inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold"
                            >
                              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                              Test
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          );
        })}
      </div>
        </>
      )}
    </div>
  );
}
