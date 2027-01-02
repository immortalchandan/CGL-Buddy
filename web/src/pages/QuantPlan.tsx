import { useEffect, useMemo, useState } from 'react';
import { usePyq202526TopicMap } from '@/hooks/usePyq202526TopicMap';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  Brain,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  FileDown,
  Flame,
  RefreshCw,
  ShieldCheck,
  Shuffle,
  Sparkles,
  Trophy,
} from 'lucide-react';
import {
  PACE_SPECS,
  computeQuantPlan,
  computeReplanStartDate,
  formatShortDate,
  subSprintKey,
} from '@/lib/quantPlan';
import { exportQuantPlanPdf } from '@/lib/exportQuantPlanPdf';
import { computeQuantMemoryLoop } from '@/lib/quantRetention';
import { type QuantPlanPace, getIstDateStr } from '@/lib/types';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store/useAppStore';
import { emitToast } from '@/components/ToastHost';
import { RoadmapRivalsCard } from '@/components/RoadmapRivalsCard';
import { GsRoadmapPanel } from '@/components/GsRoadmapPanel';
import { SegmentedTabs } from '@/components/SegmentedTabs';

type PlanSection = 'syllabus' | 'weekly' | 'insights';

export function QuantPlanPage({ defaultTab = 'quant' }: { defaultTab?: 'quant' | 'gs' } = {}) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const activeTab: 'quant' | 'gs' =
    tabParam === 'gs' ? 'gs' : tabParam === 'quant' ? 'quant' : defaultTab;
  const focusRivals = searchParams.get('focus') === 'rivals';

  const setActiveTab = (next: 'quant' | 'gs') => {
    const p = new URLSearchParams(searchParams);
    p.delete('tab');
    const qs = p.toString();
    const targetPath = next === 'gs' ? '/gs-plan' : '/quant-plan';
    navigate(qs ? `${targetPath}?${qs}` : targetPath, { replace: true });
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
  } = useAppStore(
    useShallow((s) => ({ hunterName: s.hunterName, quantPlan: s.quantPlan, setQuantPlan: s.setQuantPlan, targetExamDate: s.targetExamDate, streak: s.streak, solvedById: s.solvedById, patternStats: s.patternStats, mockHistory: s.mockHistory, typeSrs: s.typeSrs, togglePatternFlag: s.togglePatternFlag })),
  );

  const [exportingPdf, setExportingPdf] = useState(false);
  const [section, setSection] = useState<PlanSection>(() => (focusRivals ? 'insights' : 'syllabus'));
  const [showAllWeeks, setShowAllWeeks] = useState(false);

  const todayStr = getIstDateStr();

  const pyqTopicMap = usePyq202526TopicMap();
  const plan = useMemo(
    () =>
      computeQuantPlan({
        config: quantPlan,
        todayStr,
        targetExamDate,
        streak,
        solvedById,
        validPyqTopicById: pyqTopicMap,
        patternStats,
        mockHistory,
      }),
    [quantPlan, todayStr, targetExamDate, streak, solvedById, pyqTopicMap, patternStats, mockHistory]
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

  const defaultPhase = plan.activeChapter?.phase ?? 1;
  const [openPhases, setOpenPhases] = useState<Record<number, boolean>>({ [defaultPhase]: true });

  // Jump cleanly to Roadmap Rivals when linked from Dashboard (?focus=rivals)
  useEffect(() => {
    if (!focusRivals) return;
    setSection('insights');
    const t = window.setTimeout(() => {
      document.getElementById('quant-rivals-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 120);
    return () => window.clearTimeout(t);
  }, [focusRivals]);

  const togglePhase = (phase: number) =>
    setOpenPhases((prev) => ({ ...prev, [phase]: !prev[phase] }));

  const overallPct = Math.round((plan.totalSolvedQs / Math.max(1, plan.totalQs)) * 100);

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
    const p = new URLSearchParams({
      tab: 'chapter',
      weekly: '1',
      prefix: opts.prefix,
      title: opts.title,
      chapters: opts.chapters.join('||'),
      autostart: '1',
    });
    navigate(`/mocks?${p.toString()}`);
  };

  const visibleWeeks = showAllWeeks
    ? plan.weeklyCheckpoints
    : (() => {
        const idx = plan.weeklyCheckpoints.findIndex((w) => w.isCurrent || w.isDue);
        const startIdx = idx >= 0 ? Math.max(0, idx) : 0;
        return plan.weeklyCheckpoints.slice(startIdx, startIdx + 4);
      })();

  const statusTone =
    plan.paceDeltaDays > 0 || (plan.startsInDays > 0 && plan.totalSolvedQs > 0) || plan.todaySurplusQs > 0
      ? { fg: 'var(--success)', bg: 'var(--success-bg)' }
      : plan.paceDeltaDays < 0
        ? { fg: 'var(--danger)', bg: 'var(--danger-bg)' }
        : { fg: 'var(--accent)', bg: 'var(--accent-bg)' };

  const statusText =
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

  const weeklyAlertCount = plan.currentWeeklyDue ? 1 : 0;
  const insightsAlertCount = memoryLoop.dueTypesCount + memoryLoop.fadingChapters.length;

  return (
    <div className="page-enter space-y-5">
      {/* Unified Top Header & Track Switcher */}
      {activeTab === 'gs' ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => navigate('/')}
              className="inline-flex min-h-[40px] items-center gap-1 text-xs font-medium transition-colors hover:text-[var(--accent)] lg:hidden"
              style={{ color: 'var(--text-muted)' }}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Dashboard
            </button>
            <div className="hidden lg:block" />
            <SegmentedTabs
              ariaLabel="Roadmap subject track"
              value={activeTab}
              onChange={setActiveTab}
              items={[
                { value: 'quant', label: 'Quant' },
                { value: 'gs', label: 'GS · Fatman 2026' },
              ]}
            />
          </div>
          <GsRoadmapPanel />
        </>
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
              <button
                type="button"
                onClick={() => navigate('/')}
                className="mb-1 inline-flex min-h-[36px] items-center gap-1 text-xs font-medium transition-colors hover:text-[var(--accent)] lg:hidden"
                style={{ color: 'var(--text-muted)' }}
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Dashboard
              </button>
              <h1 className="text-[24px] font-medium tracking-tight sm:text-[26px]">Quant Roadmap</h1>
              <p className="mt-0.5 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
                25-26 PYQ · {plan.totalQs.toLocaleString()} questions · Auto-adjusts from {formatShortDate(plan.config.startDate)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <SegmentedTabs
                ariaLabel="Roadmap subject track"
                value={activeTab}
                onChange={setActiveTab}
                items={[
                  { value: 'quant', label: 'Quant' },
                  { value: 'gs', label: 'GS · Fatman 2026' },
                ]}
              />
              <button
                type="button"
                disabled={exportingPdf}
                aria-busy={exportingPdf}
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
                className="btn-subtle inline-flex min-h-[40px] lg:min-h-[36px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold disabled:opacity-50"
              >
                <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                {exportingPdf ? 'Exporting…' : 'Export PDF'}
              </button>
            </div>
          </div>

          {/* Unified Executive Summary Card (Single Calm Focal Point — Zero Nested Box Clutter) */}
          <section
            data-spotlight
            className="studio-card hero-surface relative grid overflow-hidden lg:grid-cols-[minmax(0,1.5fr)_minmax(290px,1fr)]"
          >
            <span
              className="pointer-events-none absolute bottom-5 left-0 top-5 w-[3px] rounded-r-full"
              style={{ backgroundColor: 'var(--accent)' }}
              aria-hidden="true"
            />

            {/* Left: Today's Active Mission */}
            <div className="flex flex-col justify-between gap-4 p-5 pl-6 sm:p-6 sm:pl-7">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                    {plan.activeChapter
                      ? `Up next · Chapter ${plan.activeChapter.order} of 26`
                      : 'All chapters completed'}
                  </span>
                  <span
                    className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums"
                    style={{ backgroundColor: statusTone.bg, color: statusTone.fg }}
                  >
                    {statusText}
                  </span>
                </div>

                {plan.activeChapter ? (
                  <>
                    <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-[28px]">
                      {plan.activeChapter.topic}
                    </h2>
                    <p className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                      <span>Due <strong style={{ color: 'var(--text)' }}>{formatShortDate(plan.activeChapter.deadlineDate)}</strong></span>
                      <span aria-hidden="true" style={{ color: 'var(--border-strong)' }}>·</span>
                      <span>{plan.activeChapter.solvedQs}/{plan.activeChapter.totalQs} solved</span>
                      <span aria-hidden="true" style={{ color: 'var(--border-strong)' }}>·</span>
                      <span>
                        {plan.startsInDays > 0 ? 'Day 1 target: ' : plan.todaySurplusQs > 0 ? 'Next target: ' : 'Today: '}
                        <strong style={{ color: 'var(--text)' }}>{plan.dailyMissionQs} Qs</strong>
                        {plan.activeChapter.remainingQs < plan.dailyMissionQs && (
                          <span style={{ color: 'var(--text-muted)' }}>
                            {' '}({plan.activeChapter.remainingQs} + {plan.dailyMissionQs - plan.activeChapter.remainingQs} next)
                          </span>
                        )}
                      </span>
                    </p>
                  </>
                ) : (
                  <h2 className="mt-2 text-2xl font-semibold tracking-tight">Syllabus Complete</h2>
                )}
              </div>

              <div className="space-y-4">
                {plan.activeChapter && (
                  <div
                    role="progressbar"
                    aria-valuenow={plan.activeChapter.pct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={`${plan.activeChapter.topic} completion`}
                    className="h-1.5 w-full overflow-hidden rounded-full"
                    style={{ backgroundColor: 'var(--surface-2)' }}
                  >
                    <div
                      className="h-full rounded-full transition-[width] duration-500"
                      style={{
                        width: `${plan.activeChapter.pct}%`,
                        backgroundColor: 'var(--accent)',
                      }}
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2.5">
                  {plan.activeChapter && (
                    <>
                      <button
                        type="button"
                        onClick={() => navigate(`/practice?subject=Quant&topic=${encodeURIComponent(plan.activeChapter!.topic)}&book=pyq2526`)}
                        className="btn-cta inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold sm:h-9 sm:w-auto"
                      >
                        Practice Now
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => launchChapterTest(plan.activeChapter!.topic)}
                        className="btn-subtle h-10 flex-1 rounded-xl px-3.5 text-xs font-semibold sm:h-9 sm:flex-none"
                      >
                        Chapter Test
                      </button>
                      {(() => {
                        const chNum =
                          {
                            'Number System': 1,
                            'LCM & HCF': 2,
                            Percentage: 3,
                            Ratio: 4,
                            Proportion: 4,
                            Age: 4,
                            Partnership: 4,
                            'Profit & Loss': 5,
                            Discount: 6,
                            'Time & Work': 7,
                            'Pipe & Cistern': 7,
                            'Simple Interest': 8,
                            'Compound Interest': 9,
                            'Mixture & Alligation': 10,
                            'Time & Distance': 11,
                            'Boat & Stream': 12,
                            Train: 12,
                            'Race & Circular Motion': 12,
                            Geometry: 13,
                            'Mensuration 2D & 3D': 14,
                            'Co-ordinate Geometry': 15,
                            Algebra: 16,
                          }[plan.activeChapter.topic] ?? null;
                        if (!chNum) return null;
                        return (
                          <button
                            type="button"
                            onClick={() => navigate(`/maths-revision?ch=${chNum}`)}
                            className="btn-subtle inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold sm:h-9 sm:flex-none"
                          >
                            Revision Guide
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        );
                      })()}
                    </>
                  )}
                  {plan.paceDeltaDays < 0 && plan.activeChapter && (
                    <button
                      type="button"
                      onClick={() => {
                        const nextStart = computeReplanStartDate(plan.allChapters, plan.config.pace, todayStr);
                        setQuantPlan({ startDate: nextStart, pace: plan.config.pace, chapterDays: plan.config.chapterDays });
                        emitToast('Remaining deadlines re-anchored from today', 'success');
                      }}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold transition-colors hover:text-[var(--accent)]"
                      style={{ color: 'var(--warning)' }}
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      Re-plan from today
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Right: Calm Key Metrics Rail (Hairline-Divided, No Box Soup) */}
            <div className="flex flex-col justify-between gap-4 border-t border-[var(--border)] p-5 sm:p-6 lg:border-l lg:border-t-0">
              <div className="grid grid-cols-3 gap-3 lg:grid-cols-1 lg:gap-0 lg:divide-y lg:divide-[var(--border)]">
                <div className="lg:flex lg:items-baseline lg:justify-between lg:pb-3">
                  <div className="text-[11px] font-medium lg:text-xs" style={{ color: 'var(--text-muted)' }}>Projected finish</div>
                  <div className="mt-0.5 tabular-nums lg:mt-0 lg:text-right">
                    <span className="text-[15px] font-semibold sm:text-base">{formatShortDate(plan.projectedFinishDate)}</span>
                    <span className="ml-1.5 hidden text-[11px] sm:inline" style={{ color: 'var(--text-muted)' }}>
                      {plan.totalDays}d
                    </span>
                  </div>
                </div>
                <div className="border-x border-[var(--border)] px-3 lg:flex lg:items-baseline lg:justify-between lg:border-x-0 lg:px-0 lg:py-3">
                  <div className="text-[11px] font-medium lg:text-xs" style={{ color: 'var(--text-muted)' }}>Mock buffer</div>
                  <div className="mt-0.5 tabular-nums lg:mt-0 lg:text-right">
                    <span
                      className="text-[15px] font-semibold sm:text-base"
                      style={{ color: plan.examMarginDays >= 60 ? 'var(--success)' : plan.examMarginDays >= 0 ? 'var(--warning)' : 'var(--danger)' }}
                    >
                      {plan.examMarginDays}d
                    </span>
                    <span className="ml-1.5 hidden text-[11px] sm:inline" style={{ color: 'var(--text-muted)' }}>
                      {(plan.examMarginDays / 30.4).toFixed(1)} mo
                    </span>
                  </div>
                </div>
                <div className="lg:flex lg:items-baseline lg:justify-between lg:pt-3">
                  <div className="text-[11px] font-medium lg:text-xs" style={{ color: 'var(--text-muted)' }}>Mastered</div>
                  <div className="mt-0.5 tabular-nums lg:mt-0 lg:text-right">
                    <span className="text-[15px] font-semibold sm:text-base">{plan.masteredCount}/26</span>
                    <span className="ml-1.5 hidden text-[11px] sm:inline" style={{ color: 'var(--text-muted)' }}>
                      {overallPct}%
                    </span>
                  </div>
                </div>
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
                  className="btn-subtle flex min-h-[40px] w-full items-center justify-between rounded-xl px-3.5 py-2 text-xs font-semibold"
                  style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)', borderColor: 'color-mix(in srgb, var(--accent) 32%, var(--border))' }}
                >
                  <span className="truncate">Start Week {plan.currentWeeklyDue.week} Test</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </button>
              ) : plan.nextUpcomingWeekly ? (
                <button
                  type="button"
                  onClick={() => setSection('weekly')}
                  className="flex min-h-[36px] w-full items-center justify-between gap-2 text-left text-xs transition-colors hover:text-[var(--accent)] xl:min-h-[32px]"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
                    <Calendar className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
                    Next weekly test: <strong style={{ color: 'var(--text)' }}>Week {plan.nextUpcomingWeekly.week}</strong> ({formatShortDate(plan.nextUpcomingWeekly.endDate)})
                  </span>
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden="true" />
                </button>
              ) : (
                <div className="flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--success)' }}>
                  <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                  All weekly tests completed
                </div>
              )}
            </div>
          </section>

          {/* Clean Single Controls & View Bar (Brings Chapter Roadmap Straight Above the Fold!) */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              className="inline-flex rounded-xl border p-0.5"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
              role="tablist"
              aria-label="Roadmap view"
            >
              {([
                ['syllabus', 'Syllabus', ''],
                ['weekly', 'Weekly Tests', weeklyAlertCount > 0 ? String(weeklyAlertCount) : ''],
                ['insights', 'Retention & Rivals', insightsAlertCount > 0 ? String(insightsAlertCount) : ''],
              ] as const).map(([key, label, badge]) => {
                const on = section === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    onClick={() => setSection(key)}
                    className="inline-flex min-h-[40px] lg:min-h-[34px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors"
                    style={{
                      backgroundColor: on ? 'var(--surface-2)' : 'transparent',
                      color: on ? 'var(--text)' : 'var(--text-secondary)',
                    }}
                  >
                    <span className="whitespace-nowrap">{label}</span>
                    {badge && (
                      <span
                        className="rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums leading-none"
                        style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}
                      >
                        {badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex items-center rounded-xl border p-0.5"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--seg-track-bg, var(--surface-2))' }}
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
                        setQuantPlan({ startDate: plan.config.startDate, pace: p, chapterDays: plan.config.chapterDays });
                        emitToast(`${PACE_SPECS[p].label} · ${PACE_SPECS[p].qsPerDay} Qs/day`, 'info');
                      }}
                      className="min-h-[40px] lg:min-h-[34px] rounded-lg px-3 text-xs font-semibold transition-colors"
                      style={{
                        backgroundColor: active ? 'var(--seg-active-bg, var(--surface))' : 'transparent',
                        color: active ? 'var(--seg-active-ink, var(--text))' : 'var(--text-secondary)',
                        boxShadow: active ? 'var(--seg-active-shadow, var(--shadow-sm))' : 'none',
                      }}
                      title={PACE_SPECS[p].tagline}
                    >
                      {PACE_SPECS[p].shortLabel}
                    </button>
                  );
                })}
              </div>

              <label
                className="relative inline-flex min-h-[40px] lg:min-h-[36px] cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs focus-within:ring-2 focus-within:ring-[var(--accent)]"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)', color: 'var(--text-secondary)' }}
                title="Click to change roadmap start date"
              >
                <Calendar className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="sr-only">Roadmap start date</span>
                <span className="whitespace-nowrap font-semibold tabular-nums" style={{ color: 'var(--text)' }}>
                  {formatShortDate(plan.config.startDate, true)}
                </span>
                <input
                  type="date"
                  value={plan.config.startDate}
                  aria-label="Roadmap start date"
                  onChange={(e) => {
                    if (e.target.value) {
                      setQuantPlan({ startDate: e.target.value, pace: plan.config.pace, chapterDays: plan.config.chapterDays });
                      emitToast(`Deadlines anchored to ${formatShortDate(e.target.value, true)}`, 'success');
                    }
                  }}
                  className="absolute inset-0 h-full w-full cursor-pointer text-base sm:text-xs opacity-0"
                />
              </label>
            </div>
          </div>

          {/* TAB 1: CLEAN 3-TIER SYLLABUS TIMELINE */}
          {section === 'syllabus' && (
            <div className="space-y-3">
              {plan.customDaysCount > 0 && (
                <div
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)', color: 'var(--text-secondary)' }}
                >
                  <span>{plan.customDaysCount} chapter day override{plan.customDaysCount === 1 ? '' : 's'} active</span>
                  <button
                    type="button"
                    onClick={() => {
                      setQuantPlan({ startDate: plan.config.startDate, pace: plan.config.pace });
                      emitToast('Reset all chapter days to auto pace', 'info');
                    }}
                    className="min-h-[32px] font-semibold underline-offset-2 hover:underline"
                    style={{ color: 'var(--accent)' }}
                  >
                    Reset to auto
                  </button>
                </div>
              )}
              {plan.phases.map((ph) => {
                const isOpen = Boolean(openPhases[ph.phase]);
                const phDone = ph.masteredCount === ph.chapters.length;
                const phPct = Math.round((ph.solvedQs / Math.max(1, ph.totalQs)) * 100);
                return (
                  <section id={`quant-phase-${ph.phase}`} key={ph.phase} className="studio-card scroll-mt-16 overflow-hidden">
                    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6">
                      <button
                        type="button"
                        onClick={() => togglePhase(ph.phase)}
                        aria-expanded={isOpen}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        {isOpen ? (
                          <ChevronDown className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
                        ) : (
                          <ChevronRight className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
                        )}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-[15px] font-semibold tracking-tight">{ph.title}</h3>
                            <span
                              className="text-xs font-semibold tabular-nums"
                              style={{ color: phDone ? 'var(--success)' : 'var(--text-muted)' }}
                            >
                              {ph.masteredCount}/{ph.chapters.length}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                            {formatShortDate(ph.startDate)} → {formatShortDate(ph.endDate)} · {ph.totalQs.toLocaleString()} Qs · {phPct}% done
                          </p>
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-3">
                        <div className="hidden h-1.5 w-24 overflow-hidden rounded-full sm:block" style={{ backgroundColor: 'var(--surface-2)' }} aria-hidden="true">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${phDone ? 100 : phPct}%`,
                              backgroundColor: phDone ? 'var(--success)' : 'var(--accent)',
                            }}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            launchMultiChapterTest({
                              prefix: ph.bossTestIdPrefix,
                              title: `Tier ${ph.phase} Test · ${ph.shortTitle}`,
                              chapters: ph.chapters.map((c) => c.topic),
                            })
                          }
                          className="btn-subtle inline-flex min-h-[40px] lg:min-h-[34px] items-center rounded-lg px-3 text-xs font-semibold"
                        >
                          {ph.bossTestedDate ? `Retake (${ph.bossBestPct ?? 0}%)` : `Tier ${ph.phase} Test`}
                        </button>
                      </div>
                    </div>

                    {isOpen && (
                      <div className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
                        {ph.chapters.map((ch) => {
                          const isCurrent = plan.activeChapter?.topic === ch.topic;
                          const ret = memoryLoop.byTopic.get(ch.topic);
                          return (
                            <div
                              key={ch.topic}
                              className="flex flex-col justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-[var(--surface-hover)] sm:flex-row sm:items-center sm:px-6"
                              style={isCurrent ? { backgroundColor: 'color-mix(in srgb, var(--accent-bg) 45%, transparent)' } : undefined}
                            >
                              <div className="flex min-w-0 flex-1 items-start gap-3">
                                <span
                                  className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border"
                                  style={{
                                    borderColor: ch.isMastered ? 'var(--success)' : isCurrent ? 'var(--accent)' : 'var(--border-strong)',
                                    backgroundColor: ch.isMastered ? 'var(--success)' : isCurrent ? 'var(--accent-bg)' : 'transparent',
                                    color: ch.isMastered ? 'var(--success-ink)' : 'var(--accent)',
                                  }}
                                  title={
                                    ch.isMastered
                                      ? `Completed (${ch.solvedQs}/${ch.totalQs} Qs)`
                                      : `Completes at 100% (${ch.remainingQs} more Qs)`
                                  }
                                >
                                  {ch.isMastered ? (
                                    <Check className="h-3 w-3" aria-hidden="true" />
                                  ) : isCurrent ? (
                                    <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: 'var(--accent)' }} aria-hidden="true" />
                                  ) : null}
                                </span>

                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="w-5 font-mono text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                                      {String(ch.order).padStart(2, '0')}
                                    </span>
                                    <span className="text-[14px] font-semibold tracking-tight">{ch.topic}</span>
                                    {isCurrent && (
                                      <span
                                        className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                                        style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}
                                      >
                                        Active
                                      </span>
                                    )}
                                    {ret && ret.state === 'at_risk' && (
                                      <span
                                        className="rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums"
                                        style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
                                      >
                                        {ret.retentionPct}% retain
                                      </span>
                                    )}
                                  </div>

                                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums sm:pl-7" style={{ color: 'var(--text-muted)' }}>
                                    {ch.isMastered ? (
                                      <span style={{ color: 'var(--success)' }}>Done · {ch.solvedQs}/{ch.totalQs} Qs</span>
                                    ) : (
                                      <span>
                                        {ch.solvedQs}/{ch.totalQs} Qs · Due {formatShortDate(ch.deadlineDate)}
                                      </span>
                                    )}
                                    {ch.cglPyqTotal > 0 && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <button
                                          type="button"
                                          onClick={() => navigate(`/practice?subject=Quant&topic=${encodeURIComponent(ch.topic)}&book=aditya`)}
                                          className="inline-flex min-h-[32px] items-center underline-offset-2 transition-colors hover:text-[var(--accent)] hover:underline xl:min-h-[28px]"
                                          title={`Practice ${ch.cglPyqTotal} CGL PYQ book questions (separate from 25-26 PYQ roadmap)`}
                                        >
                                          CGL PYQ {ch.cglPyqSolved}/{ch.cglPyqTotal}
                                        </button>
                                      </>
                                    )}
                                  </div>

                                  {/* Show sub-sprints inline ONLY for the active chapter to keep other rows quiet */}
                                  {isCurrent && ch.subSprints && !ch.isMastered && (
                                    <div className="mt-2.5 flex flex-wrap gap-1.5 sm:pl-7">
                                      {ch.subSprints.map((sp) => {
                                        const sk = subSprintKey(ch.topic, sp);
                                        const done = Boolean(patternStats[sk]?.mastered);
                                        return (
                                          <button
                                            key={sp}
                                            type="button"
                                            aria-pressed={done}
                                            onClick={() => togglePatternFlag(sk)}
                                            className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors"
                                            style={{
                                              borderColor: done ? 'var(--success)' : 'var(--border)',
                                              backgroundColor: done ? 'var(--success-bg)' : 'var(--surface-2)',
                                              color: done ? 'var(--success)' : 'var(--text-secondary)',
                                            }}
                                          >
                                            <span aria-hidden="true">{done ? '✓' : '○'}</span>
                                            <span className={done ? 'line-through opacity-80' : ''}>{sp}</span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              </div>

                              <div className="flex shrink-0 flex-wrap items-center gap-2">
                                {!ch.isMastered && (
                                  <div
                                    className="inline-flex h-10 items-center overflow-hidden rounded-lg border xl:h-9"
                                    style={{ borderColor: ch.isCustomDays ? 'var(--accent)' : 'var(--border)', backgroundColor: 'var(--bg)' }}
                                    title={ch.isCustomDays ? `Custom ${ch.daysAllocated}d (auto: ${ch.recommendedDays}d)` : 'Auto-packed day span'}
                                  >
                                    <button
                                      type="button"
                                      aria-label={`Decrease days for ${ch.topic}`}
                                      disabled={ch.daysAllocated <= 1}
                                      onClick={() => adjustChapterDays(ch.topic, ch.daysAllocated - 1, ch.recommendedDays)}
                                      className="inline-flex h-full min-w-[36px] items-center justify-center px-2 text-sm font-semibold hover:bg-[var(--surface-hover)] disabled:opacity-30 xl:min-w-[32px]"
                                    >
                                      −
                                    </button>
                                    <span
                                      className="min-w-[28px] text-center font-mono text-[11px] font-semibold tabular-nums"
                                      style={{ color: ch.isCustomDays ? 'var(--accent)' : 'var(--text-secondary)' }}
                                    >
                                      {ch.daysAllocated}d
                                    </span>
                                    <button
                                      type="button"
                                      aria-label={`Increase days for ${ch.topic}`}
                                      disabled={ch.daysAllocated >= 30}
                                      onClick={() => adjustChapterDays(ch.topic, ch.daysAllocated + 1, ch.recommendedDays)}
                                      className="inline-flex h-full min-w-[36px] items-center justify-center px-2 text-sm font-semibold hover:bg-[var(--surface-hover)] disabled:opacity-30 xl:min-w-[32px]"
                                    >
                                      +
                                    </button>
                                  </div>
                                )}
                                <button
                                  type="button"
                                  onClick={() => navigate(`/practice?subject=Quant&topic=${encodeURIComponent(ch.topic)}&book=pyq2526`)}
                                  className="btn-subtle inline-flex min-h-[40px] lg:min-h-[34px] items-center rounded-lg px-3 text-xs font-semibold"
                                  style={isCurrent ? { backgroundColor: 'var(--accent-bg)', color: 'var(--accent)', borderColor: 'color-mix(in srgb, var(--accent) 32%, var(--border))' } : undefined}
                                >
                                  Practice
                                </button>
                                <button
                                  type="button"
                                  onClick={() => launchChapterTest(ch.topic)}
                                  className="btn-subtle inline-flex min-h-[40px] lg:min-h-[34px] items-center rounded-lg px-3 text-xs font-semibold"
                                >
                                  Test
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          )}

          {/* TAB 2: WEEKLY CHECKPOINT TESTS */}
          {section === 'weekly' && (
            <section className="studio-card overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-5 py-4 sm:px-6">
                <div>
                  <h2 className="text-[15px] font-semibold">Weekly Checkpoint Schedule</h2>
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    25 Qs · 15m · unlocks strictly on each scheduled date
                  </p>
                </div>
                {plan.weeklyCheckpoints.length > 4 && (
                  <button
                    type="button"
                    onClick={() => setShowAllWeeks((v) => !v)}
                    className="btn-subtle inline-flex min-h-[40px] lg:min-h-[34px] items-center rounded-lg px-3 text-xs font-semibold"
                  >
                    {showAllWeeks ? 'Focus window' : `Show all ${plan.weeklyCheckpoints.length} weeks`}
                  </button>
                )}
              </div>
              <div className="divide-y divide-[var(--border)]">
                {visibleWeeks.map((w) => {
                  const statusColor = w.doneDate
                    ? 'var(--success)'
                    : w.isTestDay || w.isCurrent
                      ? 'var(--accent)'
                      : 'var(--text-muted)';
                  return (
                    <div
                      key={w.week}
                      className="flex flex-col gap-3 px-5 py-4 transition-colors sm:flex-row sm:items-center sm:justify-between sm:px-6"
                      style={{
                        backgroundColor: w.doneDate
                          ? 'var(--success-bg)'
                          : w.isCurrent
                            ? 'var(--accent-bg)'
                            : 'transparent',
                        boxShadow: w.isCurrent && !w.doneDate ? 'inset 2.5px 0 0 var(--accent)' : undefined,
                      }}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[14px] font-semibold">Week {w.week}</span>
                          <span
                            className="text-[11px] font-medium tabular-nums"
                            style={{ color: statusColor }}
                          >
                            {w.doneDate
                              ? `Completed · ${w.bestPct ?? 0}%`
                              : w.isTestDay
                                ? 'Live today'
                                : w.isCurrent
                                  ? 'Active week'
                                  : 'Upcoming'}
                          </span>
                          <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                            · {w.chapters.length} {w.chapters.length === 1 ? 'chapter' : 'chapters'}
                          </span>
                        </div>
                        <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                          {w.chapters.join(' · ')}
                        </p>
                      </div>

                      <div className="shrink-0">
                        {w.doneDate ? (
                          <div
                            className="inline-flex min-h-[34px] items-center justify-center rounded-lg border px-3 text-[11px] font-semibold tabular-nums"
                            style={{ borderColor: 'var(--success)', color: 'var(--success)' }}
                          >
                            Done {formatShortDate(w.doneDate)}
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
                            className="btn-cta min-h-[40px] lg:min-h-[34px] rounded-lg px-4 text-xs font-semibold"
                          >
                            Start Test (25 Qs)
                          </button>
                        ) : (
                          <div
                            className="inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg border px-3 text-[11px] font-medium tabular-nums"
                            style={{
                              borderColor: 'var(--border)',
                              backgroundColor: 'var(--surface-2)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            <Calendar className="h-3 w-3 shrink-0" aria-hidden="true" />
                            {w.isPastDate ? `Closed ${formatShortDate(w.endDate)}` : `Opens ${formatShortDate(w.endDate)}`}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* TAB 3: RETENTION LOOP, RIVALS & BADGES */}
          {section === 'insights' && (
            <div className="space-y-4">
              {/* Memory Retention Loop */}
              <section className="studio-card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-5 py-3.5 sm:px-6">
                  <div className="flex items-center gap-2">
                    <Brain className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
                    <h2 className="text-[14.5px] font-semibold">Memory Retention</h2>
                    {memoryLoop.avgRetentionPct !== null && (
                      <span className="tabular-nums text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                        · {memoryLoop.avgRetentionPct}% avg
                      </span>
                    )}
                  </div>
                  <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    Spacing · Interleaving · 36s speed gate
                  </span>
                </div>

                <div className="grid grid-cols-1 divide-y divide-[var(--border)] lg:grid-cols-3 lg:divide-x lg:divide-y-0">
                  <div className="flex flex-col justify-between gap-3 p-5">
                    <div>
                      <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--accent)' }}>
                        <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
                        Interleaved Mix
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        Practice active and fading chapters together for real exam switching.
                      </p>
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {memoryLoop.interleaveChapters.map((topic) => (
                          <span
                            key={topic}
                            className="rounded-md border px-2 py-0.5 text-[11px] font-medium"
                            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
                          >
                            {topic}
                          </span>
                        ))}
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
                      className="btn-subtle min-h-[40px] w-full rounded-lg text-xs font-semibold"
                      style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)', borderColor: 'color-mix(in srgb, var(--accent) 32%, var(--border))' }}
                    >
                      Start Mixed Sprint
                    </button>
                  </div>

                  <div className="flex flex-col justify-between gap-3 p-5">
                    <div>
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--warning)' }}>
                          <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                          Due Types SRS
                        </span>
                        <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {memoryLoop.dueTypesCount} due
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        Correct answers in ≤36s promote each question Type from 1d up to 30d.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate('/mocks?tab=chapter')}
                      className="btn-subtle min-h-[40px] w-full rounded-lg text-xs font-semibold"
                    >
                      Open Due Types
                    </button>
                  </div>

                  <div className="flex flex-col justify-between gap-3 p-5">
                    <div>
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--success)' }}>
                          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                          Decay Rescue
                        </span>
                        <span className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {memoryLoop.fadingChapters.length} fading
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        Refresh formulas right before memory drops below ~64%.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate('/vault?subject=Quant')}
                      className="btn-subtle min-h-[40px] w-full rounded-lg text-xs font-semibold"
                    >
                      Formula Recall
                    </button>
                  </div>
                </div>
              </section>

              {/* Live Rivals */}
              <div id="quant-rivals-section" className="scroll-mt-20">
                <RoadmapRivalsCard plan={plan} />
              </div>

              {/* Compact Rank & Milestones */}
              <section className="studio-card p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <Trophy className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} aria-hidden="true" />
                    Rank {plan.rank.level} · {plan.rank.title}
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    <Award className="h-3.5 w-3.5" aria-hidden="true" />
                    {plan.badges.filter((b) => b.unlocked).length}/{plan.badges.length} badges · {streak}d streak
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {plan.badges.map((b) => (
                    <div
                      key={b.id}
                      className="flex min-w-0 items-center gap-2 rounded-lg border px-3 py-2"
                      style={{
                        borderColor: b.unlocked ? 'var(--success)' : 'var(--border)',
                        backgroundColor: b.unlocked ? 'var(--success-bg)' : 'var(--bg)',
                        opacity: b.unlocked ? 1 : 0.65,
                      }}
                      title={b.hint}
                    >
                      {b.unlocked ? (
                        <Sparkles className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--success)' }} aria-hidden="true" />
                      ) : (
                        <Flame className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
                      )}
                      <span className="truncate text-[11.5px] font-semibold">{b.title}</span>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
}
