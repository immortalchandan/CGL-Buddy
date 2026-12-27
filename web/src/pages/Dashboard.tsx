import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Check, Play } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { type DailyHours, getIstDateStr } from '@/lib/types';
import { ACTIVE_CBT_SAVE_KEY, type SavedCbtSnapshot } from '@/components/CbtRunner';
import { computeChapterRetentionPlan } from '@/lib/chapterTests';
import { computeQuantPlan, formatShortDate } from '@/lib/quantPlan';
import { CountUp } from '@/components/CountUp';
import { emitToast } from '@/components/ToastHost';

function greetingForNow(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export function Dashboard() {
  const navigate = useNavigate();
  const {
    hunterName,
    streak,
    streakFreezeCount = 0,
    tierMode,
    targetExamDate,
    setTargetExamDate,
    targetTier2Cutoff = 325,
    setTargetTier2Cutoff,
    totalSolved,
    totalCorrect,
    totalTimeSec,
    todaySolvedDate,
    todaySolvedCount,
    projectedTier2,
    mockHistory,
    patternStats,
    shadows,
    owsProgress,
    solvedById = {},
    dailyActivity = {},
    focusedMinutesByDate = {},
    chapterResume,
    quantPlan,
    dailyHours,
    setDailyHours,
    tipDismissed,
    dismissTip,
  } = useAppStore();

  const [editingGoal, setEditingGoal] = useState(false);
  const [editingDate, setEditingDate] = useState(false);
  const [goalDraft, setGoalDraft] = useState(String(targetTier2Cutoff));
  const [hoverHeatDay, setHoverHeatDay] = useState<{ date: string; count: number } | null>(null);
  const [selectedHeatDate, setSelectedHeatDate] = useState<string | null>(null);
  const [savedMock, setSavedMock] = useState<SavedCbtSnapshot | null>(() => {
    try {
      const raw = localStorage.getItem(ACTIVE_CBT_SAVE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as SavedCbtSnapshot;
      return parsed?.paper?.title ? parsed : null;
    } catch {
      return null;
    }
  });
  const todayStr = getIstDateStr();
  const daysLeft = Math.max(
    0,
    Math.ceil((new Date(`${targetExamDate}T09:00:00`).getTime() - Date.now()) / 86400000)
  );
  const solvedToday = todaySolvedDate === todayStr ? todaySolvedCount : 0;
  const accuracy = totalSolved > 0 ? Math.round((totalCorrect / totalSolved) * 100) : 0;
  const avgSec = totalSolved > 0 ? (totalTimeSec / totalSolved).toFixed(1) : '0.0';
  const mastered = Object.values(patternStats).filter((p) => p?.mastered).length;
  const totalPats = Math.max(28, Object.keys(patternStats).length);
  const dueShadows = shadows.filter((s) => s.level < 4 && Date.now() >= (s.nextReviewTs ?? 0)).length;
  const dueOws = Object.values(owsProgress ?? {}).filter((r) => r?.due && r.due <= todayStr).length;
  const hasMock = mockHistory.length > 0 || projectedTier2 > 0;

  const qTarget = dailyHours === 2 ? 25 : dailyHours === 4 ? 50 : 80;
  const targetPct = Math.min(100, Math.round((solvedToday / Math.max(1, qTarget)) * 100));
  const srsMin = dailyHours === 2 ? 25 : dailyHours === 4 ? 45 : 60;
  const mockMin = dailyHours === 2 ? 30 : dailyHours === 4 ? 60 : 90;
  const qualMin = dailyHours === 2 ? 15 : dailyHours === 4 ? 25 : 35;
  const drillMin = Math.max(30, dailyHours * 60 - srsMin - mockMin - qualMin);

  // Live Weak-Topic Radar from real solved history
  const weakTopics = useMemo(() => {
    const map = new Map<string, { subject: string; topic: string; total: number; wrong: number; secSum: number }>();
    for (const rec of Object.values(solvedById)) {
      if (!rec?.topic || !rec?.subject) continue;
      const key = `${rec.subject}::${rec.topic}`;
      const cur = map.get(key) ?? { subject: rec.subject, topic: rec.topic, total: 0, wrong: 0, secSum: 0 };
      cur.total += 1;
      if (rec.ok === false || rec.ok === 0) cur.wrong += 1;
      cur.secSum += Number(rec.sec) || 0;
      map.set(key, cur);
    }
    return Array.from(map.values())
      .filter((x) => x.total >= 2)
      .map((x) => ({
        ...x,
        acc: Math.round(((x.total - x.wrong) / x.total) * 100),
        avgSec: Math.round(x.secSum / x.total),
      }))
      .sort((a, b) => a.acc - b.acc || b.avgSec - a.avgSec)
      .slice(0, 3);
  }, [solvedById]);

  // 14-day calm activity heatmap
  const heatmapDays = useMemo(() => {
    const days: Array<{ date: string; count: number }> = [];
    for (let i = 13; i >= 0; i--) {
      const d = getIstDateStr(-i);
      const count =
        d === todayStr
          ? Math.max(Number(dailyActivity[d]) || 0, solvedToday)
          : Number(dailyActivity[d]) || 0;
      days.push({ date: d, count });
    }
    return days;
  }, [dailyActivity, todayStr, solvedToday]);

  const maxDayCount = Math.max(10, ...heatmapDays.map((d) => d.count));

  // Smart Daily Revision Plan: auto-prioritizes due 0/2 Mistakes, weakest Quant topic, next unattempted Sprint
  const revisionItems = useMemo(() => {
    const zeroStreakMistakes = shadows.filter((s) => (s.fixStreak ?? 0) === 0).length;
    const weakestQuant = weakTopics.find((w) => w.subject === 'Quant') ?? weakTopics[0] ?? null;
    const attemptedIds = new Set(mockHistory.map((m) => m.id).filter(Boolean));
    let nextSprintLabel = 'SSC CGL 2027 Tier\u2011I · Full Mock 01';
    for (let i = 1; i <= 4; i++) {
      const id = `cgl2027_t1_${String(i).padStart(2, '0')}`;
      if (!attemptedIds.has(id)) {
        nextSprintLabel = `SSC CGL 2027 Tier\u2011I · Full Mock ${String(i).padStart(2, '0')}`;
        break;
      }
    }
    const items: Array<{ label: string; meta: string; cta: string; to: string; tone: 'warn' | 'accent' | 'ok' }> = [];
    if (zeroStreakMistakes > 0) {
      items.push({
        label: `Clear ${zeroStreakMistakes} unstarted mistake${zeroStreakMistakes > 1 ? 's' : ''}`,
        meta:
          dueShadows < shadows.length
            ? `${dueShadows} due now · ${shadows.length} saved total (0/2 streak)`
            : '0/2 streak — highest retention priority',
        cta: 'Fix now',
        to: '/mistakes',
        tone: 'warn',
      });
    } else if (dueShadows > 0) {
      items.push({
        label: `Finish ${dueShadows} due revision${dueShadows > 1 ? 's' : ''}`,
        meta: 'One right answer clears them',
        cta: 'Revise',
        to: '/mistakes',
        tone: 'ok',
      });
    }
    if (weakestQuant) {
      items.push({
        label: `Drill ${weakestQuant.topic}`,
        meta: `${weakestQuant.subject} · ${weakestQuant.acc}% acc · ${weakestQuant.avgSec}s/Q`,
        cta: '10 Qs',
        to: `/practice?subject=${encodeURIComponent(weakestQuant.subject)}&topic=${encodeURIComponent(weakestQuant.topic)}`,
        tone: 'accent',
      });
    }
    items.push({
      label: nextSprintLabel,
      meta: '100 Qs · 60 min · 4 locked sections',
      cta: 'Open Mocks',
      to: '/mocks',
      tone: 'accent',
    });
    if (items.length < 3) {
      items.push({
        label: '10-Q Quant Warmup',
        meta: 'Calm untimed accuracy set',
        cta: 'Practice',
        to: '/practice?subject=Quant',
        tone: 'accent',
      });
    }
    if (items.length < 3) {
      items.push({
        label: dueOws > 0 ? `Review ${dueOws} Blackbook OWS` : 'Blackbook OWS Warmup',
        meta: dueOws > 0 ? 'Due spaced-recall cards' : 'Quick 5-min vocab recall',
        cta: 'Open OWS',
        to: '/ows',
        tone: 'ok',
      });
    }
    return items.slice(0, 3);
  }, [shadows, dueShadows, dueOws, weakTopics, mockHistory]);

  const activeHeatDay = hoverHeatDay ?? heatmapDays.find((x) => x.date === selectedHeatDate) ?? null;

  // Mock score delta vs previous attempt + personal best indicator
  const mockTrendBadge = useMemo(() => {
    if (mockHistory.length < 2) return null;
    const latest = mockHistory[0];
    const prev = mockHistory[1];
    const lPct = ((Number(latest?.rawScore) || 0) / Math.max(1, Number(latest?.maxScore) || 200)) * 100;
    const pPct = ((Number(prev?.rawScore) || 0) / Math.max(1, Number(prev?.maxScore) || 200)) * 100;
    const maxPct = Math.max(
      ...mockHistory.map((m) => ((Number(m?.rawScore) || 0) / Math.max(1, Number(m?.maxScore) || 200)) * 100)
    );
    const diff = Math.round(lPct - pPct);
    const isPb = lPct >= maxPct - 0.1;
    return { diff, isPb };
  }, [mockHistory]);

  // Weekly performance summary (last 7 IST days)
  const weeklySummary = useMemo(() => {
    const weekSet = new Set(Array.from({ length: 7 }, (_, i) => getIstDateStr(-i)));
    const qCount = heatmapDays.slice(-7).reduce((s, d) => s + d.count, 0);
    const focusMins = Array.from(weekSet).reduce((s, d) => s + (Number(focusedMinutesByDate[d]) || 0), 0);
    const mockCount = mockHistory.filter((m) => weekSet.has(String(m.date ?? '').slice(0, 10))).length;
    const cutoffTs = Date.now() - 7 * 86400000;
    let wkTot = 0;
    let wkOk = 0;
    for (const rec of Object.values(solvedById)) {
      if ((Number(rec?.ts) || 0) >= cutoffTs) {
        wkTot += 1;
        if (rec.ok === true || rec.ok === 1) wkOk += 1;
      }
    }
    const acc = wkTot > 0 ? Math.round((wkOk / wkTot) * 100) : 0;
    return { qCount, focusMins, mockCount, acc };
  }, [heatmapDays, focusedMinutesByDate, mockHistory, solvedById]);

  const retention = useMemo(
    () => computeChapterRetentionPlan(solvedById, patternStats, mockHistory, todayStr),
    [solvedById, patternStats, mockHistory, todayStr]
  );

  const qPlan = useMemo(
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

  const dueRetention = retention.primaryDue;

  const steps = [
    {
      title: 'Revise Due Mistakes & Blackbook OWS',
      mins: srsMin,
      meta:
        dueShadows === 0 && dueOws === 0
          ? 'No overdue revisions — quick vocab warmup ready'
          : `${dueShadows} due${shadows.length > dueShadows ? ` (${shadows.length} saved)` : ''} · ${dueOws} OWS due`,
      done: totalSolved > 0 && dueShadows === 0 && dueOws === 0,
      cta: 'Revise',
      to: dueShadows > 0 ? '/mistakes' : '/ows',
    },
    ...(dueRetention
      ? (() => {
          const shownChapter = dueRetention.doneToday && dueRetention.doneChapter
            ? dueRetention.doneChapter
            : dueRetention.chapter;
          const metaText = dueRetention.doneToday
            ? `Tested today (${dueRetention.subject} ${dueRetention.masteredCount}/${dueRetention.totalChapters}) · Next: ${dueRetention.chapter.topic}`
            : `Mastered ${dueRetention.subject} (${dueRetention.masteredCount}/${dueRetention.totalChapters}) · ${
                dueRetention.chapter.lastTestedDate
                  ? `Last ${dueRetention.chapter.lastTestedDate}`
                  : 'Never tested'
              } · rotating oldest first`;
          return [
            {
              title: `Chapterwise Test · ${shownChapter.topic}`,
              mins: 10,
              meta: metaText,
              done: dueRetention.doneToday,
              cta: dueRetention.doneToday ? 'Retake' : 'Start Test',
              to: `/mocks?tab=chapter&subject=${encodeURIComponent(dueRetention.subject)}&topic=${encodeURIComponent(shownChapter.topic)}&autostart=1`,
            },
          ];
        })()
      : []),
    {
      title: 'Topic Practice Drill',
      mins: drillMin,
      meta: `${solvedToday} / ${qTarget} Qs solved today`,
      done: solvedToday >= qTarget,
      cta: solvedToday >= qTarget ? 'More Qs' : 'Practice',
      to: '/practice',
    },
    {
      title: `Daily Ranked Paper (${tierMode === 'T2' ? 'Tier-2' : 'Tier-1'})`,
      mins: mockMin,
      meta: tierMode === 'T2' ? '150 Qs · Official Tier-2 timing' : '100 Qs · 4×15m Tier-1 timing',
      done: mockHistory.some(
        (m) =>
          String(m.date ?? '').slice(0, 10) === todayStr &&
          !String(m.id ?? '').startsWith('CHTEST-') &&
          !String(m.id ?? '').startsWith('RECOVERY-') &&
          !String(m.id ?? '').startsWith('WKTST-') &&
          !String(m.id ?? '').startsWith('PHTST-')
      ),
      cta: 'Start Mock',
      to: '/mocks',
    },
    ...(qPlan.currentWeeklyDue?.isDue
      ? [
          {
            title: `Weekly Quant Test · Week ${qPlan.currentWeeklyDue.week}`,
            mins: 18,
            meta: `${qPlan.currentWeeklyDue.chapters.join(', ')} · 25 type-balanced Qs`,
            done: Boolean(qPlan.currentWeeklyDue.doneDate),
            cta: 'Start Test',
            to: `/mocks?tab=chapter&weekly=1&prefix=${encodeURIComponent(qPlan.currentWeeklyDue.testIdPrefix)}&title=${encodeURIComponent(`Weekly Quant Test · Week ${qPlan.currentWeeklyDue.week}`)}&chapters=${encodeURIComponent(qPlan.currentWeeklyDue.chapters.join('||'))}&autostart=1`,
          },
        ]
      : []),
    {
      title: 'Speed Math & Qualifying Touch',
      mins: qualMin,
      meta: 'Calc blitz, DEST typing, or Computer drill',
      done: false,
      cta: 'Open Speed',
      to: '/speed',
    },
  ];

  const doneCount = steps.filter((s) => s.done).length;
  const firstTodoIdx = steps.findIndex((s) => !s.done);
  const progressPct = Math.round((doneCount / steps.length) * 100);

  // SVG daily ring math
  const r = 17;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ * (1 - targetPct / 100);

  return (
    <div className="page-enter space-y-6">
      {/* Calm Editorial Greeting Header (single readiness line, zero pill clutter) */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[23px] font-bold sm:text-[26px]">
            {greetingForNow()}, {hunterName}
          </h1>
          <p className="tabular-nums mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            <span>
              {editingDate ? (
                <input
                  type="date"
                  autoFocus
                  defaultValue={targetExamDate}
                  aria-label="Target SSC CGL exam date"
                  onBlur={(e) => {
                    if (e.target.value && e.target.value !== targetExamDate) {
                      setTargetExamDate(e.target.value);
                      emitToast(`Exam date updated to ${e.target.value}`, 'success');
                    }
                    setEditingDate(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setEditingDate(false);
                    else if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  }}
                  className="input-studio mr-1.5 px-2 py-0.5 text-xs tabular-nums"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setEditingDate(true)}
                  className="rounded px-0.5 font-semibold underline decoration-dotted underline-offset-4 transition-colors hover:text-[var(--accent)]"
                  style={{ color: 'var(--text)' }}
                  title={`Target date: ${targetExamDate} (click to edit)`}
                >
                  <CountUp value={daysLeft} /> days
                </button>
              )}
              <span className="ml-1">to SSC CGL</span>
            </span>
            <span className="hidden opacity-40 sm:inline">·</span>
            <span>{tierMode === 'T2' ? 'Tier-2 mode' : 'Tier-1 mode'}</span>
            <span className="hidden opacity-40 sm:inline">·</span>
            <span
              title={streakFreezeCount > 0 ? `${streakFreezeCount} streak freeze(s) ready` : 'Reach 50 Qs/day to earn a freeze'}
            >
              <strong className="font-semibold" style={{ color: 'var(--text)' }}>{streak}d</strong> streak
              {streakFreezeCount > 0 ? ` · ${streakFreezeCount} freeze` : ''}
            </span>
          </p>
        </div>
        <div
          className="hidden items-center gap-1.5 rounded-full border px-3 py-1.5 sm:inline-flex"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
          title="Last 7 days practice rhythm"
          aria-label={`Last 7 days activity: ${heatmapDays.slice(-7).filter((d) => d.count > 0).length} active days`}
        >
          <span className="mr-1 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>7d</span>
          {heatmapDays.slice(-7).map((d) => (
            <span
              key={d.date}
              className="h-2 w-2 rounded-full transition-opacity"
              style={{
                backgroundColor: d.count > 0 ? 'var(--accent)' : 'var(--border-strong)',
                opacity: d.count > 0 ? 1 : 0.35,
              }}
            />
          ))}
        </div>
      </div>

      {/* Dismissible First-Run Orientation Banner (only when truly zero activity) */}
      {totalSolved === 0 && !hasMock && !tipDismissed && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-[13px]"
          style={{ backgroundColor: 'var(--accent-bg)', borderColor: 'var(--border-strong)' }}
        >
          <span>
            <strong>New here?</strong> Start with the highlighted step below — scores and analytics fill in automatically.
          </span>
          <button
            type="button"
            onClick={dismissTip}
            className="btn-subtle rounded-lg px-3 py-1 text-xs font-semibold"
          >
            Got it
          </button>
        </div>
      )}

      {/* 2-Column Bento Workspace (balanced on OnePlus Pad portrait 7:5 & desktop) */}
      <div className="grid gap-4 md:grid-cols-[minmax(0,1.45fr)_minmax(240px,1fr)] lg:grid-cols-[minmax(0,1.6fr)_minmax(270px,1fr)] lg:gap-5">
        {/* Left Primary Column */}
        <div className="motion-stagger space-y-4">
          {/* Active In-Progress Mock Banner */}
          {savedMock && (
            <section
              className="studio-card flex flex-wrap items-center justify-between gap-3 border px-4 py-3 text-xs"
              style={{ borderColor: 'var(--warning-border)', backgroundColor: 'var(--warning-bg)' }}
            >
              <div className="min-w-0 flex-1">
                <div className="font-semibold" style={{ color: 'var(--warning)' }}>
                  Unfinished Mock Saved
                </div>
                <div className="mt-0.5 truncate text-[13px] font-bold">
                  {savedMock.paper.title}
                </div>
                <div className="tabular-nums mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Section {(savedMock.secIdx ?? 0) + 1}/{savedMock.paper.sections.length} ·{' '}
                  {Math.floor(Math.max(0, savedMock.timeLeft) / 60)}m {Math.floor(Math.max(0, savedMock.timeLeft) % 60)}s left
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    try {
                      localStorage.removeItem(ACTIVE_CBT_SAVE_KEY);
                    } catch {
                      // ignore
                    }
                    setSavedMock(null);
                    emitToast('Saved mock discarded', 'info');
                  }}
                  className="btn-subtle rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                >
                  Discard
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/mocks')}
                  className="btn-cta inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold"
                >
                  <Play className="h-3 w-3" aria-hidden="true" />
                  Resume
                </button>
              </div>
            </section>
          )}

          {/* Recommended Next Step / Continue Focus Card */}
          <section
            data-spotlight
            className="studio-card hero-surface hero-sheen studio-spotlight relative overflow-hidden p-5 pl-6 sm:p-6 sm:pl-7"
          >
            <span
              className="pointer-events-none absolute bottom-4 left-0 top-4 w-[3.5px] rounded-r-full"
              style={{ backgroundColor: 'var(--accent)' }}
              aria-hidden="true"
            />
            <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center sm:gap-4">
              <div className="min-w-0 w-full flex-1">
                <div
                  className="mb-1 text-xs font-semibold"
                  style={{ color: 'var(--accent)' }}
                >
                  {chapterResume ? 'Continue where you left off' : 'Recommended next step'}
                </div>
                <h2 className="text-lg font-bold sm:text-[19px]">
                  {chapterResume ? (
                    chapterResume.subject === 'Quant' ? (
                      chapterResume.quantBook === 'pinnacle' ? (
                        `Pinnacle · ${chapterResume.topic}`
                      ) : (
                        <>
                          <span className="cgl-pyq">CGL PYQ</span> · {chapterResume.topic}
                        </>
                      )
                    ) : (
                      `${chapterResume.subject} · ${chapterResume.topic}`
                    )
                  ) : totalSolved === 0 ? (
                    'Start With a Calm 10-Question Practice'
                  ) : dueShadows >= 5 ? (
                    `Clear ${dueShadows} Due Mistakes`
                  ) : (
                    `Take Today's ${tierMode === 'T2' ? 'Tier-2' : 'Tier-1'} Daily Mock`
                  )}
                </h2>
                <p className="mt-1 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
                  <CountUp value={daysLeft} /> days to exam · {dueShadows} due{shadows.length > dueShadows ? ` (${shadows.length} saved)` : ''} · {solvedToday} / {qTarget} Qs today
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (chapterResume) {
                    const params = new URLSearchParams({
                      subject: chapterResume.subject,
                      topic: chapterResume.topic,
                    });
                    if (chapterResume.quantBook) params.set('book', chapterResume.quantBook);
                    navigate(`/practice?${params.toString()}`);
                  } else {
                    navigate(totalSolved === 0 ? '/practice' : dueShadows >= 5 ? '/mistakes' : '/mocks');
                  }
                }}
                className="btn-cta group inline-flex shrink-0 items-center justify-center gap-1.5 self-start rounded-xl px-4 py-2.5 text-sm font-semibold sm:self-center"
              >
                {chapterResume ? <Play className="h-4 w-4" aria-hidden="true" /> : null}
                {chapterResume
                  ? 'Resume Chapter'
                  : totalSolved === 0
                    ? 'Start Practice'
                    : dueShadows >= 5
                      ? 'Review Mistakes'
                      : 'Open Mocks'}
                {!chapterResume && <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />}
              </button>
            </div>
            <div
              className="absolute inset-x-0 bottom-0 h-[3px]"
              style={{ backgroundColor: 'var(--surface-2)' }}
              aria-hidden="true"
            >
              <div
                className="h-full transition-[width] duration-300"
                style={{
                  width: `${targetPct}%`,
                  background: 'linear-gradient(90deg, var(--accent), var(--success))',
                }}
              />
            </div>
          </section>

          {/* Unified Today's Study Plan */}
          <section className="studio-card overflow-hidden">
            <div className="px-5 pt-5 pb-4 sm:px-6 sm:pt-6">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[15.5px] font-bold tracking-tight">Today&apos;s Study Plan</h2>
                  <p className="tabular-nums text-xs" style={{ color: 'var(--text-muted)' }}>
                    {doneCount} of {steps.length} done · {dailyHours}h daily plan
                  </p>
                </div>
                <div
                  className="inline-flex rounded-lg border p-0.5"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
                  role="group"
                  aria-label="Daily study hours"
                >
                  {([2, 4, 6] as DailyHours[]).map((h) => {
                    const active = dailyHours === h;
                    return (
                      <button
                        key={h}
                        type="button"
                        onClick={() => setDailyHours(h)}
                        className="rounded-md px-2.5 py-1 text-[11.5px] font-semibold transition-colors"
                        style={{
                          backgroundColor: active ? 'var(--accent)' : 'transparent',
                          color: active ? 'var(--cta-ink)' : 'var(--text-secondary)',
                        }}
                      >
                        {h}h
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="h-1 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
                <div
                  className="bar-grow-x h-full rounded-full transition-[width] duration-500"
                  style={{ width: `${progressPct}%`, backgroundColor: 'var(--accent)' }}
                />
              </div>
            </div>

            <div className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
              {steps.map((s, idx) => {
                const isNext = idx === firstTodoIdx;
                return (
                  <div
                    key={s.title}
                    onClick={() => navigate(s.to)}
                    className="flex cursor-pointer items-center justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-[var(--surface-hover)] sm:px-6"
                    style={{
                      backgroundColor: s.done ? 'var(--success-bg)' : undefined,
                    }}
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <span
                        className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px]"
                        style={{
                          borderColor: s.done ? 'var(--success)' : 'var(--border-strong)',
                          backgroundColor: s.done ? 'var(--success)' : 'transparent',
                          color: '#fff',
                        }}
                        aria-hidden="true"
                      >
                        {s.done && <Check className="h-3 w-3" />}
                      </span>
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-semibold leading-snug">
                          {s.title}
                          <span className="tabular-nums ml-1.5 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                            · {s.mins}m
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                          {s.meta}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate(s.to);
                      }}
                      className={`${isNext ? 'btn-cta' : 'btn-subtle'} shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold`}
                    >
                      {s.cta}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Quant Mastery Roadmap Snapshot Card */}
          <section className="studio-card overflow-hidden p-5 sm:px-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-[14.5px] font-bold tracking-tight">Quant Mastery Roadmap</h2>
                  <span
                    className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                    style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}
                  >
                    Rank {qPlan.rank.level} · {qPlan.rank.title}
                  </span>
                </div>
                <p className="mt-1 tabular-nums text-xs" style={{ color: 'var(--text-secondary)' }}>
                  {qPlan.activeChapter ? (
                    <>
                      Active: <strong style={{ color: 'var(--text)' }}>{qPlan.activeChapter.topic}</strong>
                      {' · '}Due <strong style={{ color: 'var(--text)' }}>{formatShortDate(qPlan.activeChapter.deadlineDate)}</strong>
                      {' · '}Today&apos;s target {qPlan.dailyMissionQs} Qs
                    </>
                  ) : (
                    'All 26 Quant chapters mastered — maintain via full mocks!'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/quant-plan')}
                className="btn-subtle inline-flex shrink-0 items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold"
              >
                Open Plan
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
            <div className="mt-3 flex items-center gap-3">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
                <div
                  className="h-full rounded-full transition-[width] duration-500"
                  style={{
                    width: `${Math.round((qPlan.masteredCount / Math.max(1, qPlan.totalChapters)) * 100)}%`,
                    background: 'linear-gradient(90deg, var(--accent), var(--success))',
                  }}
                />
              </div>
              <span className="shrink-0 tabular-nums text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                {qPlan.masteredCount}/26 ch · Done {formatShortDate(qPlan.projectedFinishDate)} ({qPlan.totalDays}d) · {qPlan.examMarginDays}d for mocks
              </span>
            </div>
          </section>

          {/* Compact Smart Revision Plan */}
          {revisionItems.length > 0 && (
            <section className="studio-card overflow-hidden">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-5 py-3">
                <h2 className="text-[13.5px] font-bold tracking-tight">Smart Revision Plan</h2>
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Auto-prioritized
                </span>
              </div>
              <div className="grid grid-cols-1 divide-y divide-[var(--border)] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                {revisionItems.map((it) => (
                  <button
                    key={it.label}
                    type="button"
                    onClick={() => navigate(it.to)}
                    className="group flex flex-col justify-between gap-2.5 p-4 text-left transition-colors hover:bg-[var(--surface-hover)]"
                  >
                    <div className="space-y-1">
                      <div className="text-[13px] font-semibold leading-snug">{it.label}</div>
                      <div className="text-xs leading-snug" style={{ color: 'var(--text-muted)' }}>
                        {it.meta}
                      </div>
                    </div>
                    <span
                      className="inline-flex items-center gap-1 text-xs font-semibold"
                      style={{
                        color:
                          it.tone === 'warn'
                            ? 'var(--warning)'
                            : it.tone === 'ok'
                              ? 'var(--success)'
                              : 'var(--accent)',
                      }}
                    >
                      {it.cta}
                      <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Live Weak-Topic Radar */}
          {weakTopics.length > 0 && (
            <section className="studio-card overflow-hidden">
              <h2 className="border-b border-[var(--border)] px-5 py-3 text-[13.5px] font-bold tracking-tight">
                Weak-Topic Radar
              </h2>
              <div className="divide-y divide-[var(--border)]">
                {weakTopics.map((wt) => (
                  <div
                    key={`${wt.subject}-${wt.topic}`}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs transition-colors hover:bg-[var(--surface-hover)]"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="truncate text-[13px] font-semibold">{wt.topic}</div>
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-20 shrink-0 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
                          <div
                            className="bar-grow-x h-full rounded-full"
                            style={{
                              width: `${wt.acc}%`,
                              backgroundColor: wt.acc >= 75 ? 'var(--success)' : wt.acc >= 50 ? 'var(--warning)' : 'var(--danger)',
                            }}
                          />
                        </div>
                        <span className="tabular-nums truncate" style={{ color: 'var(--text-muted)' }}>
                          {wt.subject} · {wt.acc}% · {wt.avgSec}s/Q
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        navigate(
                          `/practice?subject=${encodeURIComponent(wt.subject)}&topic=${encodeURIComponent(wt.topic)}`
                        )
                      }
                      className="btn-subtle shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                    >
                      Drill 10 Qs →
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Right Glanceable Column */}
        <div className="motion-stagger space-y-4">
          {/* Daily Target Ring + 14-Day Heatmap */}
          <section
            className={`studio-card space-y-3 p-4 ${targetPct >= 100 ? 'milestone-glow' : ''}`}
            style={targetPct >= 100 ? { borderColor: 'var(--success-border)' } : undefined}
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                  <span>Today&apos;s target</span>
                  {targetPct >= 100 && (
                    <span
                      className="rounded-full px-1.5 py-0.5 text-[11px] font-bold"
                      style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
                    >
                      Goal complete
                    </span>
                  )}
                </div>
                <div className="tabular-nums mt-0.5 text-lg font-bold tracking-tight">
                  {solvedToday} / {qTarget} Qs
                </div>
                <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                  {targetPct >= 100 ? 'Goal hit — keep going!' : `${qTarget - solvedToday} left for streak boost`}
                </div>
              </div>
              <svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true" className="shrink-0">
                <circle cx="22" cy="22" r={r} fill="none" stroke="var(--surface-2)" strokeWidth="4" />
                <circle
                  cx="22"
                  cy="22"
                  r={r}
                  fill="none"
                  stroke={targetPct >= 100 ? 'var(--success)' : 'var(--accent)'}
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeDasharray={circ}
                  strokeDashoffset={dashOffset}
                  transform="rotate(-90 22 22)"
                  className="transition-[stroke-dashoffset] duration-700 ease-out"
                />
                <text x="22" y="25.5" textAnchor="middle" fontSize="10" fontWeight="700" fill="var(--text)">
                  <CountUp value={targetPct} suffix="%" />
                </text>
              </svg>
            </div>
            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                <span>{activeHeatDay ? `${activeHeatDay.date}: ${activeHeatDay.count} Qs` : 'Last 14 days'}</span>
                <span>{heatmapDays.reduce((s, d) => s + d.count, 0)} Qs</span>
              </div>
              <div className="grid grid-cols-14 gap-1" role="group" aria-label="14-day practice activity heatmap">
                {heatmapDays.map((d) => {
                  const ratio = d.count === 0 ? 0 : Math.max(0.24, Math.min(1, d.count / maxDayCount));
                  const selected = selectedHeatDate === d.date;
                  return (
                    <button
                      key={d.date}
                      type="button"
                      title={`${d.date}: ${d.count} Qs`}
                      aria-label={`${d.date}: ${d.count} questions solved`}
                      aria-pressed={selected}
                      onMouseEnter={() => setHoverHeatDay(d)}
                      onMouseLeave={() => setHoverHeatDay(null)}
                      onFocus={() => setHoverHeatDay(d)}
                      onBlur={() => setHoverHeatDay(null)}
                      onClick={() => setSelectedHeatDate((prev) => (prev === d.date ? null : d.date))}
                      className="h-4 rounded-[5px] transition-transform hover:scale-110"
                      style={{
                        backgroundColor: d.count === 0 ? 'var(--surface-2)' : 'var(--accent)',
                        opacity: d.count === 0 ? 1 : ratio,
                        boxShadow: selected ? '0 0 0 2px var(--text)' : 'none',
                      }}
                    />
                  );
                })}
              </div>
              <div className="mt-1 flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                <span>14d ago</span>
                <span>Today</span>
              </div>
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1 border-t pt-2 text-[11px] tabular-nums" style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}>
                <span>
                  This week: <strong style={{ color: 'var(--text)' }}>{weeklySummary.qCount} Qs</strong>
                  {weeklySummary.acc > 0 ? ` · ${weeklySummary.acc}% acc` : ''}
                  {weeklySummary.mockCount > 0 ? ` · ${weeklySummary.mockCount} mock${weeklySummary.mockCount > 1 ? 's' : ''}` : ''}
                </span>
                {weeklySummary.focusMins > 0 && (
                  <span style={{ color: 'var(--accent)' }}>{weeklySummary.focusMins}m focused</span>
                )}
              </div>
            </div>
          </section>

          {/* Unified Architectural 2x2 KPI Matrix (razor hairline cross-grid) */}
          <section className="studio-card grid grid-cols-2 overflow-hidden">
            <div className="border-b border-r p-4" style={{ borderColor: 'var(--border)' }}>
              <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                Questions solved
              </div>
              <div className="font-display tabular-nums mt-1.5 text-[22px] font-bold leading-none">
                <CountUp value={totalSolved} />
              </div>
              <div className="mt-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                {accuracy}% accuracy
              </div>
            </div>
            <div className="border-b p-4" style={{ borderColor: 'var(--border)' }}>
              <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                Avg solve speed
              </div>
              <div className="font-display tabular-nums mt-1.5 text-[22px] font-bold leading-none">{avgSec}s</div>
              <div className="mt-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                Target ≤36s / Q
              </div>
            </div>
            <div className="border-r p-4" style={{ borderColor: 'var(--border)' }}>
              <div className="flex items-center justify-between gap-1">
                <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                  Projected Tier-2
                </div>
                {editingGoal ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const val = Number(goalDraft);
                      if (!Number.isNaN(val)) {
                        const clamped = Math.max(200, Math.min(390, Math.round(val)));
                        setTargetTier2Cutoff(clamped);
                        emitToast(`Tier-2 cutoff goal set to ${clamped}`, 'success');
                      }
                      setEditingGoal(false);
                    }}
                    className="flex items-center gap-1"
                  >
                    <input
                      type="number"
                      min={200}
                      max={390}
                      autoFocus
                      value={goalDraft}
                      onChange={(e) => setGoalDraft(e.target.value)}
                      onBlur={() => setEditingGoal(false)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') setEditingGoal(false);
                      }}
                      aria-label="Target Tier-2 cutoff"
                      className="input-studio w-14 px-1.5 py-0.5 text-xs tabular-nums"
                    />
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setGoalDraft(String(targetTier2Cutoff));
                      setEditingGoal(true);
                    }}
                    className="text-xs font-semibold hover:underline"
                    style={{ color: 'var(--accent)' }}
                  >
                    Goal {targetTier2Cutoff}
                  </button>
                )}
              </div>
              <div className="font-display tabular-nums mt-1.5 flex flex-wrap items-center gap-1.5 text-[22px] font-bold leading-none">
                <span>{hasMock ? <CountUp value={projectedTier2} /> : '—'}</span>
                <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>/ 390</span>
                {mockTrendBadge && (
                  <span
                    className="rounded-full px-1.5 py-0.5 font-sans text-[11px] font-bold tabular-nums"
                    style={{
                      backgroundColor: mockTrendBadge.diff >= 0 ? 'var(--success-bg)' : 'var(--danger-bg)',
                      color: mockTrendBadge.diff >= 0 ? 'var(--success)' : 'var(--danger)',
                    }}
                  >
                    {mockTrendBadge.isPb
                      ? 'PB'
                      : `${mockTrendBadge.diff >= 0 ? '+' : ''}${mockTrendBadge.diff}%`}
                  </span>
                )}
              </div>
              <div className="mt-2 h-1 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
                <div
                  className="h-full rounded-full transition-[width]"
                  style={{
                    width: `${hasMock ? Math.min(100, Math.round((projectedTier2 / Math.max(1, targetTier2Cutoff)) * 100)) : 0}%`,
                    backgroundColor: projectedTier2 >= targetTier2Cutoff ? 'var(--success)' : 'var(--accent)',
                  }}
                />
              </div>
              <div className="mt-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                {hasMock
                  ? projectedTier2 >= targetTier2Cutoff
                    ? `+${projectedTier2 - targetTier2Cutoff} above cutoff`
                    : `${targetTier2Cutoff - projectedTier2} below goal`
                  : 'Take 1 mock to estimate'}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                Topics mastered
              </div>
              <div className="font-display tabular-nums mt-1.5 text-[22px] font-bold leading-none">
                <CountUp value={mastered} /> <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>/ {totalPats}</span>
              </div>
              <div className="mt-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                {dueShadows} due mistakes
              </div>
            </div>
          </section>

          {/* Clean Hairline-Divided Quick Jump List */}
          <section className="studio-card overflow-hidden">
            <h3
              className="border-b px-4 py-2.5 text-xs font-semibold"
              style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
            >
              Quick jump
            </h3>
            <div className="divide-y divide-[var(--border)]">
              {[
                { label: 'Topic Practice', meta: <>
                    <span className="cgl-pyq">CGL PYQ</span> + Pinnacle + All Subjects
                  </>, to: '/practice' },
                { label: 'Daily Ranked Mock', meta: `${tierMode === 'T2' ? 'Tier-2' : 'Tier-1 · 15m/section'} timed test`, to: '/mocks' },
                { label: 'Blackbook OWS', meta: 'Daily vocab active recall', to: '/ows' },
              ].map((q) => (
                <button
                  key={q.to}
                  type="button"
                  onClick={() => navigate(q.to)}
                  className="group flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition-colors hover:bg-[var(--surface-hover)]"
                >
                  <div>
                    <div className="text-[13px] font-semibold">{q.label}</div>
                    <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                      {q.meta}
                    </div>
                  </div>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 transition-transform group-hover:translate-x-0.5" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
