import { useShallow } from 'zustand/react/shallow';
import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Check, Play, RefreshCw, Zap } from 'lucide-react';
import { forceRefreshApp, hapticTap } from '@/lib/appRefresh';
import { runViewTransition } from '@/lib/viewTransition';
import { loadPinnacleBank, loadPyq202526Bank, prefetchQuantChapter } from '@/lib/banks';
import { loadGsV2Index, type GsV2Index } from '@/lib/gsV2Data';
import { GS_DAILY_MICRO_GOAL } from '@/lib/gsStealthSrs';
import { computeTrueTodaySolved, useAppStore } from '@/store/useAppStore';
import { getIstDateStr } from '@/lib/types';
import { ACTIVE_CBT_SAVE_KEY, type SavedCbtSnapshot } from '@/lib/cbtSnapshot';
import { computeChapterRetentionPlan } from '@/lib/chapterTests';
import { getCumulativeCohortLabel, getCumulativeCohortWeekId, getEligibleArenaChapters } from '@/lib/cumulativeArena';
import { usePyq202526TopicMap } from '@/hooks/usePyq202526TopicMap';
import { computeQuantPlan, formatShortDate } from '@/lib/quantPlan';
import { GS_SUBJECT_BY_ID, computeGsPlan } from '@/lib/gsPlan';
import { summarizeTypeSrs } from '@/lib/typeSrs';
import { CountUp } from '@/components/CountUp';
const RoadmapRivalsCard = lazy(() => import('@/components/RoadmapRivalsCard').then((m) => ({ default: m.RoadmapRivalsCard })));
import { emitToast } from '@/components/ToastHost';

const DAILY_QUOTES: ReadonlyArray<string> = [
  'Small daily sets beat one exhausting weekend marathon.',
  'Accuracy first. Speed follows familiarity.',
  'Every wrong question you revise is a mark saved on exam day.',
  'Consistency compounds faster than talent.',
  'Master the easy and medium questions—they carry the cutoff.',
  'One calm chapter a day builds an unshakeable foundation.',
  'Don’t chase 100 new tricks; drill the 20 that repeat every shift.',
  'Reviewing mistakes takes five minutes and pays back for months.',
  'Discipline shows up on the days motivation stays home.',
  'Slow is smooth, and smooth becomes fast under a timer.',
  'Protect the streak—even ten sharp questions count today.',
  'Clarity beats cramming. Understand the concept once, keep it forever.',
  'Mocks show the gap; calm practice closes it.',
  'Your future rank is built in quiet, unglamorous study hours.',
  'Read the question twice, solve once.',
  'Show up, lock in, stop scrolling, finish the set.',
  'The cutoff rewards steady performers, not lucky streaks.',
  'Write fewer steps; think one step sharper.',
  'Trust the process—progress hides until it jumps.',
  'A solved backlog weighs nothing; an ignored one compounds.',
  'Keep the rough sheet clean and your thinking stays clean.',
  'Stop guessing options—earn every mark with logic.',
  'Win the first thirty minutes of your study day.',
  'One percent sharper today than yesterday is plenty.',
  'Hard chapters feel heavy only until the first fifty questions.',
  'Focus on what you can control: today’s target and sleep.',
  'Shortcuts save seconds; concepts save the paper.',
  'You don’t need a perfect mood to solve twenty PYQs.',
  'Energy follows action—start with just one question.',
  'Finish today’s plan, then rest guilt-free.',
];

function getIstGreeting(name: string): string {
  const ist = new Date(Date.now() + 5.5 * 3600_000);
  const hour = ist.getUTCHours();
  const salutation = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const clean = name.trim();
  return clean ? `${salutation}, ${clean}` : salutation;
}

function getDailyQuote(istDateStr: string): string {
  const days = Math.floor(Date.parse(`${istDateStr}T00:00:00Z`) / 86400_000);
  const idx = Number.isFinite(days) ? Math.abs(days) % DAILY_QUOTES.length : 0;
  return DAILY_QUOTES[idx];
}

export function Dashboard() {
  const navigate = useNavigate();
  // Silently warm offline question banks during idle time so Practice & Vault open instantly.
  useEffect(() => {
    const warm = () => {
      void loadPyq202526Bank().catch(() => undefined);
      void loadPinnacleBank().catch(() => undefined);
    };
    const w = window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(warm, { timeout: 2500 });
      return () => w.cancelIdleCallback?.(id);
    }
    const tid = window.setTimeout(warm, 1500);
    return () => window.clearTimeout(tid);
  }, []);
  const go = (to: string) => {
    hapticTap(6);
    runViewTransition(() => navigate(to));
  };
  const {
    hunterName,
    session,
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
    gsPlan,
    gsV2,
    typeSrs,
    tipDismissed,
    dismissTip,
    balancedPlan = false,
    setBalancedPlan,
  } = useAppStore(
    useShallow((s) => ({ hunterName: s.hunterName, session: s.session, streak: s.streak, streakFreezeCount: s.streakFreezeCount, tierMode: s.tierMode, targetExamDate: s.targetExamDate, setTargetExamDate: s.setTargetExamDate, targetTier2Cutoff: s.targetTier2Cutoff, setTargetTier2Cutoff: s.setTargetTier2Cutoff, totalSolved: s.totalSolved, totalCorrect: s.totalCorrect, totalTimeSec: s.totalTimeSec, todaySolvedDate: s.todaySolvedDate, todaySolvedCount: s.todaySolvedCount, projectedTier2: s.projectedTier2, mockHistory: s.mockHistory, patternStats: s.patternStats, shadows: s.shadows, owsProgress: s.owsProgress, solvedById: s.solvedById, dailyActivity: s.dailyActivity, focusedMinutesByDate: s.focusedMinutesByDate, chapterResume: s.chapterResume, quantPlan: s.quantPlan, gsPlan: s.gsPlan, gsV2: s.gsV2, typeSrs: s.typeSrs, tipDismissed: s.tipDismissed, dismissTip: s.dismissTip, balancedPlan: s.balancedPlan, setBalancedPlan: s.setBalancedPlan })),
  );

  const [editingGoal, setEditingGoal] = useState(false);
  const [editingDate, setEditingDate] = useState(false);
  const [goalDraft, setGoalDraft] = useState(String(targetTier2Cutoff));
  const toggleBalancedPlan = () => {
    hapticTap(8);
    setBalancedPlan(!balancedPlan);
  };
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
  const gsSummary = useMemo(() => computeGsPlan(gsPlan, todayStr), [gsPlan, todayStr]);
  const [gsV2Idx, setGsV2Idx] = useState<GsV2Index | null>(null);
  const gsDailyCards = gsV2?.dailyCardsDate === todayStr ? Math.max(0, gsV2.dailyCardsCount ?? 0) : 0;
  const gsSeenChCount = useMemo(() => {
    const doneEps = gsV2?.episodes ?? {};
    if (gsV2Idx) {
      const seen = new Set<string>();
      for (const [epId, meta] of Object.entries(doneEps)) {
        if (!meta?.completed) continue;
        const hit = gsV2Idx.episodesById.get(epId);
        if (hit?.chapter?.id) seen.add(hit.chapter.id);
      }
      return Math.max(seen.size, gsSummary.doneCount);
    }
    return gsSummary.doneCount;
  }, [gsV2?.episodes, gsV2Idx, gsSummary.doneCount]);
  const gsEstScore = Math.min(50, Math.round((gsSeenChCount / 121) * 50));

  // Idle-prefetch 25-26 PYQ & GS v2 JSONs so opening either opens instantaneously on mobile 4G
  useEffect(() => {
    let alive = true;
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const run = () => {
      void loadPyq202526Bank().catch(() => {});
      void loadGsV2Index()
        .then((idx) => {
          if (alive) setGsV2Idx(idx);
        })
        .catch(() => {});
    };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(run, { timeout: 2500 });
      return () => {
        alive = false;
        w.cancelIdleCallback?.(id);
      };
    }
    const t = window.setTimeout(run, 1400);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, []);
  const rawDaysDiff = Date.parse(`${targetExamDate}T00:00:00Z`) - Date.parse(`${todayStr}T00:00:00Z`);
  const daysLeft = Number.isFinite(rawDaysDiff) ? Math.max(0, Math.round(rawDaysDiff / 86400000)) : 0;
  const solvedToday = useMemo(
    () => computeTrueTodaySolved({ todaySolvedDate, todaySolvedCount, dailyActivity, solvedById }, todayStr),
    [todaySolvedDate, todaySolvedCount, dailyActivity, solvedById, todayStr]
  );
  const accuracy = totalSolved > 0 ? Math.round((totalCorrect / totalSolved) * 100) : 0;
  const avgSec = totalSolved > 0 ? (totalTimeSec / totalSolved).toFixed(1) : '0.0';
  const dueShadows = shadows.filter((s) => s.level < 4 && Date.now() >= (s.nextReviewTs ?? 0)).length;
  const dueOws = Object.values(owsProgress ?? {}).filter((r) => r?.due && r.due <= todayStr).length;
  const srsDueCount = useMemo(() => summarizeTypeSrs(typeSrs, todayStr).due.length, [typeSrs, todayStr]);
  const hasMock = mockHistory.length > 0 || projectedTier2 > 0;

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
    const cutoffTs = Date.parse(`${getIstDateStr(-6)}T00:00:00+05:30`);
    const prevCutoffTs = Date.parse(`${getIstDateStr(-13)}T00:00:00+05:30`);
    let wkTot = 0;
    let wkOk = 0;
    let prevTot = 0;
    let prevOk = 0;
    const topicAcc = new Map<string, { tot: number; ok: number }>();
    for (const rec of Object.values(solvedById)) {
      const ts = Number(rec?.ts) || 0;
      const isOk = rec.ok === true || rec.ok === 1;
      if (ts >= cutoffTs) {
        wkTot += 1;
        if (isOk) wkOk += 1;
        if (rec.subject === 'Quant' && rec.topic) {
          const cur = topicAcc.get(rec.topic) ?? { tot: 0, ok: 0 };
          cur.tot += 1;
          if (isOk) cur.ok += 1;
          topicAcc.set(rec.topic, cur);
        }
      } else if (ts >= prevCutoffTs) {
        prevTot += 1;
        if (isOk) prevOk += 1;
      }
    }
    const acc = wkTot > 0 ? Math.round((wkOk / wkTot) * 100) : 0;
    const prevAcc = prevTot >= 5 ? Math.round((prevOk / prevTot) * 100) : null;
    const accDelta = wkTot >= 5 && prevAcc !== null ? acc - prevAcc : null;
    let weakestTopic: { topic: string; acc: number } | null = null;
    for (const [topic, st] of topicAcc.entries()) {
      if (st.tot < 5) continue;
      const tAcc = Math.round((st.ok / st.tot) * 100);
      if (!weakestTopic || tAcc < weakestTopic.acc) weakestTopic = { topic, acc: tAcc };
    }
    return { qCount, focusMins, mockCount, acc, accDelta, weakestTopic };
  }, [heatmapDays, focusedMinutesByDate, mockHistory, solvedById]);

  const retention = useMemo(
    () => computeChapterRetentionPlan(solvedById, patternStats, mockHistory, todayStr),
    [solvedById, patternStats, mockHistory, todayStr]
  );

  const pyqTopicMap = usePyq202526TopicMap();
  const qPlan = useMemo(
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

  // Keep per-book Quant solved counts strictly separate (never mix 25-26 PYQ with CGL PYQ book or Pinnacle).
  const bookCounts = useMemo(() => {
    let pyq2526 = 0;
    let pyqBook = 0;
    let pinnacle = 0;
    for (const [id, rec] of Object.entries(solvedById ?? {})) {
      if (!rec?.subject) continue;
      if (rec.subject !== 'Quant') continue;
      if (id.startsWith('PYQ2526-')) {
        if (pyqTopicMap && !pyqTopicMap.has(id)) continue;
        pyq2526 += 1;
      } else if (id.startsWith('pin_')) pinnacle += 1;
      else pyqBook += 1;
    }
    return { pyq2526, pyqBook, pinnacle };
  }, [solvedById, pyqTopicMap]);

  const dueRetention = retention.primaryDue;
  const ongoingQuant = chapterResume?.subject === 'Quant' ? chapterResume.topic : null;
  const { eligible: quantMasteredList } = getEligibleArenaChapters(
    retention.bySubject.Quant.masteredChapters,
    ongoingQuant
  );
  const arenaWeekId = quantMasteredList.length > 0 ? getCumulativeCohortWeekId(todayStr, quantMasteredList) : '';
  const arenaDoneToday = arenaWeekId ? mockHistory.some((m) => String(m.id ?? '') === arenaWeekId) : false;
  const qTarget = qPlan.spec.qsPerDay;
  const roadmapToday = qPlan.todaySolvedQs;
  const targetPct = Math.min(100, Math.round((roadmapToday / Math.max(1, qTarget)) * 100));
  const mocksUnlocked = qPlan.masteredCount >= Math.ceil(qPlan.totalChapters * 0.5);

  // Quietly prefetch active + next Quant chapter + static OWS/formulas in background (skips Data Saver).
  useEffect(() => {
    const activeTopic = qPlan.activeChapter?.topic;
    if (activeTopic) prefetchQuantChapter(activeTopic);
    const activeIdx = qPlan.allChapters.findIndex((c) => c.topic === activeTopic);
    if (activeIdx >= 0) {
      const next = qPlan.allChapters.slice(activeIdx + 1).find((c) => !c.isMastered);
      if (next?.topic) prefetchQuantChapter(next.topic);
    }
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (!navigator.onLine || conn?.saveData) return;
    const warmStatic = () => {
      void fetch('./data/ows.json').catch(() => undefined);
      void fetch('./data/quant_tricks.json').catch(() => undefined);
    };
    const win = window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number };
    if (typeof win.requestIdleCallback === 'function') {
      win.requestIdleCallback(warmStatic, { timeout: 6000 });
    } else {
      window.setTimeout(warmStatic, 3000);
    }
  }, [qPlan.activeChapter?.topic, qPlan.allChapters]);

  const todayStartTs = new Date(`${todayStr}T00:00:00+05:30`).getTime();
  const reasoningToday = Object.values(solvedById).filter(
    (r) => String(r?.subject ?? '').trim().toLowerCase() === 'reasoning' && Number(r?.ts) >= todayStartTs
  ).length;
  const gsPyqToday = Object.values(solvedById).filter((r) => {
    const subj = String(r?.subject ?? '').trim().toLowerCase();
    return (subj === 'gs' || subj === 'ga' || subj === 'general awareness') && Number(r?.ts) >= todayStartTs;
  }).length;
  const owsDoneToday = Object.values(owsProgress ?? {}).filter((r) => r?.lastDate === todayStr).length;

  const steps = [
    ...(qPlan.activeChapter
      ? [
          {
            title: `Quant · ${qPlan.activeChapter.topic}`,
            meta: `Due ${formatShortDate(qPlan.activeChapter.deadlineDate)} · ${qPlan.activeChapter.solvedQs}/${qPlan.activeChapter.totalQs} Qs · target ${qPlan.dailyMissionQs} Qs today`,
            progressPct: Math.min(100, Math.round((qPlan.activeChapter.solvedQs / Math.max(1, qPlan.activeChapter.totalQs)) * 100)),
            done: qPlan.activeChapter.isMastered || roadmapToday >= qPlan.dailyMissionQs,
            cta: roadmapToday >= qPlan.dailyMissionQs ? 'More Qs' : 'Practice',
            to: `/practice?subject=Quant&topic=${encodeURIComponent(qPlan.activeChapter.topic)}&book=pyq2526`,
          },
        ]
      : []),
    ...(quantMasteredList.length > 0
      ? [
          {
            title: `Daily Cumulative Arena (${quantMasteredList.length} ch)`,
            meta: arenaDoneToday
              ? `Done today · ${getCumulativeCohortLabel(quantMasteredList)} · live leaderboard`
              : `${getCumulativeCohortLabel(quantMasteredList)} · 25 shared Qs · leaderboard`,
            done: arenaDoneToday,
            cta: arenaDoneToday ? 'Leaderboard' : 'Compete',
            to: arenaDoneToday
              ? '/mocks?tab=chapter&focus=arena'
              : `/mocks?tab=chapter&arena=1&chapters=${encodeURIComponent(quantMasteredList.join('||'))}&autostart=1`,
          },
        ]
      : dueRetention
        ? (() => {
            const shownChapter = dueRetention.doneToday && dueRetention.doneChapter
              ? dueRetention.doneChapter
              : dueRetention.chapter;
            const metaText = dueRetention.doneToday
              ? `Tested today (${dueRetention.subject} ${dueRetention.masteredCount}/${dueRetention.totalChapters}) · Next: ${dueRetention.chapter.topic}`
              : `Mastered ${dueRetention.subject} (${dueRetention.masteredCount}/${dueRetention.totalChapters}) · rotating oldest first`;
            return [
              {
                title: `Chapterwise Test · ${shownChapter.topic}`,
                meta: metaText,
                done: dueRetention.doneToday,
                cta: dueRetention.doneToday ? 'Retake' : 'Start Test',
                to: `/mocks?tab=chapter&subject=${encodeURIComponent(dueRetention.subject)}&topic=${encodeURIComponent(shownChapter.topic)}&autostart=1`,
              },
            ];
          })()
        : []),
    ...(qPlan.currentWeeklyDue?.isDue
      ? [
          {
            title: `Weekly Quant Test · Week ${qPlan.currentWeeklyDue.week}`,
            meta: `${qPlan.currentWeeklyDue.chapters.join(', ')} · 25 type-balanced Qs`,
            done: Boolean(qPlan.currentWeeklyDue.doneDate),
            cta: qPlan.currentWeeklyDue.doneDate ? 'Retake' : 'Start Test',
            to: `/mocks?tab=chapter&weekly=1&prefix=${encodeURIComponent(qPlan.currentWeeklyDue.testIdPrefix)}&title=${encodeURIComponent(`Weekly Quant Test · Week ${qPlan.currentWeeklyDue.week}`)}&chapters=${encodeURIComponent(qPlan.currentWeeklyDue.chapters.join('||'))}&autostart=1`,
          },
        ]
      : []),
    ...(mocksUnlocked
      ? (() => {
          const todayMockDone = mockHistory.some(
            (m) =>
              String(m.date ?? '').slice(0, 10) === todayStr &&
              !String(m.id ?? '').startsWith('CHTEST-') &&
              !String(m.id ?? '').startsWith('RECOVERY-') &&
              !String(m.id ?? '').startsWith('WKTST-') &&
              !String(m.id ?? '').startsWith('PHTST-') &&
              !String(m.id ?? '').startsWith('DAILY-CUM-')
          );
          return [
            {
              title: `Daily Ranked Paper (${tierMode === 'T2' ? 'Tier-2' : 'Tier-1'})`,
              meta: tierMode === 'T2' ? '150 Qs · Official Tier-2 timing' : '100 Qs · 4×15m Tier-1 timing',
              done: todayMockDone,
              cta: todayMockDone ? 'Retake' : 'Start Mock',
              to: '/mocks?tab=daily',
            },
          ];
        })()
      : []),
    ...(srsDueCount >= 3
      ? [
          {
      title: `Type Memory SRS (${srsDueCount} due)`,
      meta: 'Timed Quant pattern recall',
            done: false,
            cta: 'Drill',
            to: '/mocks?tab=chapter&focus=srs',
          },
        ]
      : []),
    {
      title: 'GS · 2-Min Rescue',
      meta: `${gsDailyCards}/${GS_DAILY_MICRO_GOAL} cards today · Fatman 2026 SRS`,
      progressPct: Math.min(100, Math.round((gsDailyCards / GS_DAILY_MICRO_GOAL) * 100)),
      done: gsDailyCards >= GS_DAILY_MICRO_GOAL,
      cta: gsDailyCards >= GS_DAILY_MICRO_GOAL ? 'More' : 'Rescue',
      to: '/gs-plan?mode=rescue',
    },
    ...(dueShadows > 0
      ? [
          {
            title: 'Revise Due Mistakes',
            meta: `${dueShadows} mistake${dueShadows === 1 ? '' : 's'} due · spaced repetition vault`,
            done: false,
            cta: 'Revise',
            to: '/mistakes',
          },
        ]
      : []),
    ...(dueOws > 0 || balancedPlan
      ? [
          {
            title: 'English · Vocab & OWS',
            meta:
              dueOws > 0
                ? balancedPlan
                  ? `${dueOws} due · ${owsDoneToday}/20 recall cards today`
                  : `${dueOws} OWS due · Blackbook recall`
                : `${owsDoneToday}/20 OWS recall cards today`,
            done: balancedPlan ? owsDoneToday >= 20 : false,
            cta: 'Open OWS',
            to: '/ows',
          },
        ]
      : []),
    ...(balancedPlan
      ? [
          {
            title: 'Reasoning · Light Touch',
            meta: `${reasoningToday}/25 Qs to keep pattern speed sharp`,
            done: reasoningToday >= 25,
            cta: 'Practice',
            to: '/practice?subject=Reasoning',
          },
          {
            title: 'GS · Light Touch',
            meta: `${gsPyqToday}/20 PYQs static & current revision`,
            done: gsPyqToday >= 20,
            cta: 'Practice',
            to: '/practice?subject=GS',
          },
        ]
      : []),
  ];

  const doneCount = steps.filter((s) => s.done).length;
  const progressPct = Math.round((doneCount / Math.max(1, steps.length)) * 100);

  // SVG daily ring math
  const r = 17;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ * (1 - targetPct / 100);

  return (
    <div className="page-enter space-y-3.5 sm:space-y-5">
      {/* Calm Editorial Greeting Header (single readiness line, zero pill clutter) */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-medium tracking-tight sm:text-[28px]">
            {getIstGreeting(
              hunterName && hunterName !== 'Aspirant'
                ? hunterName
                : session?.email?.split('@')[0] || 'Aspirant'
            )}
          </h1>
          <p className="mt-1 text-[13px] italic leading-snug" style={{ color: 'var(--text-muted)' }}>
            “{getDailyQuote(todayStr)}”
          </p>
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
                  className="input-studio mr-1.5 px-2 py-0.5 text-base sm:text-xs tabular-nums"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setEditingDate(true)}
                  className="inline-flex min-h-[40px] items-center gap-1 rounded px-0.5 font-semibold underline decoration-dotted underline-offset-4 transition-colors hover:text-[var(--accent)] xl:min-h-0"
                  style={{ color: 'var(--text)' }}
                  title={`Target date: ${targetExamDate} (click to edit)`}
                >
                  <span className="tabular-nums">{daysLeft}</span>
                  <span>days</span>
                </button>
              )}
              <span className="ml-1">to SSC CGL</span>
            </span>
            <span className="hidden opacity-40 sm:inline">·</span>
            <span
              title={streakFreezeCount > 0 ? `${streakFreezeCount} streak freeze(s) ready` : 'Reach 50 Qs/day to earn a freeze'}
            >
              <strong className="font-semibold" style={{ color: 'var(--text)' }}>{streak}d</strong> streak
              {streakFreezeCount > 0 ? ` · ${streakFreezeCount} freeze` : ''}
            </span>
            {streak >= 3 && solvedToday === 0 && new Date(Date.now() + 5.5 * 3600_000).getUTCHours() >= 20 && (
              <>
                <span className="hidden opacity-40 sm:inline">·</span>
                <span
                  className="rounded-full border px-2 py-0.5 text-[11px] font-semibold"
                  style={{
                    borderColor: 'var(--warning-border)',
                    backgroundColor: 'var(--warning-bg)',
                    color: 'var(--warning)',
                  }}
                >
                  Save {streak}d streak tonight
                </span>
              </>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void forceRefreshApp()}
            title="Refresh app & pull latest updates"
            aria-label="Refresh app"
            className="btn-subtle inline-flex h-10 w-10 items-center justify-center rounded-full lg:h-8 lg:w-8"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <div
            role="img"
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
      </div>

      {/* Dismissible First-Run Orientation Banner (auto-hides once user solves 5 Quant Qs or 5 GS cards) */}
      {totalSolved < 5 && gsDailyCards < 5 && !hasMock && !tipDismissed && !savedMock && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-[13px]"
          style={{ backgroundColor: 'var(--accent-bg)', borderColor: 'var(--border-strong)' }}
        >
          <span>
            <strong>New here?</strong> Start below. Scores update automatically.
          </span>
          <button
            type="button"
            onClick={dismissTip}
            className="btn-subtle min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-semibold lg:min-h-[32px] lg:py-1"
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
              aria-label="Unfinished mock saved"
              className="studio-card flex flex-wrap items-center justify-between gap-3 border px-4 py-3 text-xs"
              style={{ borderColor: 'var(--warning-border)', backgroundColor: 'var(--warning-bg)' }}
            >
              <div className="min-w-0 flex-1">
                <h2 className="text-xs font-semibold" style={{ color: 'var(--warning)' }}>
                  Unfinished Mock Saved
                </h2>
                <div className="mt-0.5 truncate text-[13px] font-semibold leading-snug">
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
                  className="btn-subtle inline-flex min-h-[40px] lg:min-h-[34px] items-center rounded-lg px-3 text-xs font-semibold"
                >
                  Discard
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/mocks')}
                  className="btn-cta inline-flex min-h-[40px] lg:min-h-[34px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold"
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
            aria-label="Recommended next study step"
            className="studio-card hero-surface relative overflow-hidden p-5 pl-6 sm:p-6 sm:pl-7"
          >
            <span
              className="pointer-events-none absolute bottom-5 left-0 top-5 w-[3px] rounded-r-full"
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
                <h2 className="text-[19px] font-medium tracking-tight sm:text-[21px]">
                  {chapterResume ? (
                    chapterResume.subject === 'Quant' ? (
                      chapterResume.quantBook === 'pinnacle' ? (
                        `Pinnacle · ${chapterResume.topic}`
                      ) : chapterResume.quantBook === 'pyq2526' ? (
                        `25-26 PYQ · ${chapterResume.topic}`
                      ) : (
                        <>
                          <span className="cgl-pyq">CGL PYQ</span> · {chapterResume.topic}
                        </>
                      )
                    ) : (
                      `${chapterResume.subject} · ${chapterResume.topic}`
                    )
                  ) : totalSolved === 0 ? (
                    'Start With a Calm 10\u2011Question Practice'
                  ) : dueShadows >= 5 ? (
                    `Clear ${dueShadows} Due Mistakes`
                  ) : !mocksUnlocked && qPlan.activeChapter ? (
                    `25-26 PYQ · ${qPlan.activeChapter.topic}`
                  ) : (
                    `Take Today's ${tierMode === 'T2' ? 'Tier-2' : 'Tier-1'} Daily Mock`
                  )}
                </h2>
                <p className="mt-1 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
                  {qPlan.activeChapter ? `Due ${formatShortDate(qPlan.activeChapter.deadlineDate)}` : `${daysLeft} days to exam`} · {dueShadows} due{shadows.length > dueShadows ? ` (${shadows.length} saved)` : ''} · {roadmapToday} / {qTarget} Qs today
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
                  } else if (totalSolved === 0) {
                    navigate('/practice');
                  } else if (dueShadows >= 5) {
                    navigate('/mistakes');
                  } else if (!mocksUnlocked && qPlan.activeChapter) {
                    navigate(`/practice?subject=Quant&topic=${encodeURIComponent(qPlan.activeChapter.topic)}&book=pyq2526`);
                  } else {
                    navigate('/mocks');
                  }
                }}
                className={`${savedMock ? 'btn-subtle' : 'btn-cta'} group inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 self-start rounded-xl px-4 py-2.5 text-sm font-semibold sm:self-center`}
                style={savedMock ? { backgroundColor: 'var(--accent-bg)', color: 'var(--accent)', borderColor: 'color-mix(in srgb, var(--accent) 32%, var(--border))' } : undefined}
              >
                {chapterResume ? <Play className="h-4 w-4" aria-hidden="true" /> : null}
                {chapterResume
                  ? 'Resume Chapter'
                  : totalSolved === 0
                    ? 'Start Practice'
                    : dueShadows >= 5
                      ? 'Review Mistakes'
                      : !mocksUnlocked && qPlan.activeChapter
                        ? 'Continue Chapter'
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
                  backgroundColor: 'var(--accent)',
                }}
              />
            </div>
          </section>

          {/* Unified Today's Study Plan (synced directly to Quant Mastery Roadmap) */}
          <section className="studio-card overflow-hidden">
            <div className="px-4 pt-4 pb-3.5 sm:px-6 sm:pt-6 sm:pb-4">
              <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <h2 className="text-[15.5px] font-medium tracking-tight">Today&apos;s Study Plan</h2>
                  <p className="tabular-nums text-xs" style={{ color: 'var(--text-muted)' }}>
                    {doneCount} of {steps.length} done · {qPlan.spec.shortLabel} track ({qPlan.spec.qsPerDay} Qs/day)
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    aria-pressed={balancedPlan}
                    onClick={toggleBalancedPlan}
                    className="btn-subtle inline-flex min-h-[40px] lg:min-h-[34px] items-center rounded-lg px-2.5 text-xs font-semibold"
                    style={
                      balancedPlan
                        ? { borderColor: 'var(--accent)', backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }
                        : undefined
                    }
                    title="Toggle light daily Reasoning, English, and GS targets"
                  >
                    {balancedPlan ? 'Balanced ✓' : '+ Balanced'}
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/quant-plan')}
                    className="btn-subtle inline-flex min-h-[40px] lg:min-h-[34px] shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold"
                  >
                    Roadmap
                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div
                role="progressbar"
                aria-valuenow={progressPct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Daily study plan completion"
                className="h-1 w-full overflow-hidden rounded-full"
                style={{ backgroundColor: 'var(--surface-2)' }}
              >
                <div
                  className="bar-grow-x h-full rounded-full transition-[width] duration-500"
                  style={{ width: `${progressPct}%`, backgroundColor: 'var(--accent)' }}
                />
              </div>
            </div>

            <div className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
              {steps.map((s) => {
                return (
                  <button
                    key={s.title}
                    type="button"
                    onClick={() => go(s.to)}
                    className={`detent-press flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[var(--surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)] sm:px-6 ${s.done ? 'bg-[var(--success-bg)]' : ''}`}
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <span
                        className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px]"
                        style={{
                          borderColor: s.done ? 'var(--success)' : 'var(--border-strong)',
                          backgroundColor: s.done ? 'var(--success)' : 'transparent',
                          color: 'var(--success-ink)',
                        }}
                        aria-hidden="true"
                      >
                        {s.done && <Check className="h-3 w-3" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-[13.5px] font-semibold leading-snug">
                          {s.title}
                        </div>
                        <div className="mt-0.5 text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                          {s.meta}
                        </div>
                        {'progressPct' in s && typeof s.progressPct === 'number' && (
                          <div
                            role="progressbar"
                            aria-valuenow={Math.round(s.progressPct)}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-label={`${s.title} progress`}
                            className="mt-1.5 h-[3px] w-full max-w-[220px] overflow-hidden rounded-full"
                            style={{ backgroundColor: 'var(--surface-2)' }}
                          >
                            <div
                              className="h-full rounded-full transition-[width] duration-500"
                              style={{ width: `${s.progressPct}%`, backgroundColor: s.done ? 'var(--success)' : 'var(--accent)' }}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                    <span className="btn-subtle inline-flex min-h-[40px] lg:min-h-[34px] shrink-0 items-center rounded-lg px-3 text-xs font-semibold">
                      {s.cta}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Quiet Quant Roadmap Footer Bar */}
            <button
              type="button"
              onClick={() => navigate('/quant-plan')}
              className="flex min-h-[40px] w-full flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] bg-[var(--surface-2)] px-4 py-3 text-left text-[11.5px] transition-colors hover:bg-[var(--surface-hover)] sm:px-6"
              style={{ color: 'var(--text-secondary)' }}
            >
              <span className="tabular-nums">
                <strong style={{ color: 'var(--text)' }}>Rank {qPlan.rank.level} · {qPlan.rank.title}</strong>
                {' · '}
                {qPlan.masteredCount}/26 Quant ch
              </span>
              <span className="tabular-nums font-semibold" style={{ color: 'var(--success)' }}>
                {mocksUnlocked
                  ? `Done ${formatShortDate(qPlan.projectedFinishDate)} (${qPlan.totalDays}d) · ${qPlan.examMarginDays}d for mocks →`
                  : `Mocks unlock at ${Math.ceil(qPlan.totalChapters * 0.5)}/${qPlan.totalChapters} ch →`}
              </span>
            </button>
          </section>

          {/* Balanced Architectural 4-Up KPI Strip (eliminates empty left-column void on desktop) */}
          <section className="studio-card grid grid-cols-2 overflow-hidden xl:grid-cols-4">
            <div className="border-b border-r p-3.5 sm:p-4 xl:border-b-0" style={{ borderColor: 'var(--border)' }}>
              <div className="text-[11.5px] font-medium" style={{ color: 'var(--text-muted)' }}>
                Questions solved
              </div>
              <div className="font-display tabular-nums mt-2 text-[26px] font-medium leading-none">
                <CountUp value={totalSolved} />
              </div>
              <div className="mt-1.5 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                {accuracy}% accuracy
              </div>
              {(bookCounts.pyq2526 > 0 || bookCounts.pyqBook > 0 || bookCounts.pinnacle > 0) && (
                <div className="mt-0.5 truncate text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  25–26: {bookCounts.pyq2526}
                  {bookCounts.pyqBook > 0 ? ` · PYQ: ${bookCounts.pyqBook}` : ''}
                  {bookCounts.pinnacle > 0 ? ` · Pin: ${bookCounts.pinnacle}` : ''}
                </div>
              )}
            </div>
            <div className="border-b p-3.5 sm:p-4 xl:border-b-0 xl:border-r" style={{ borderColor: 'var(--border)' }}>
              <div className="text-[11.5px] font-medium" style={{ color: 'var(--text-muted)' }}>
                Avg solve speed
              </div>
              <div className="font-display tabular-nums mt-2 text-[26px] font-medium leading-none">{avgSec}s</div>
              <div className="mt-1.5 whitespace-nowrap text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                Target ≤36s / Q
              </div>
            </div>
            <div className="border-r p-3.5 sm:p-4" style={{ borderColor: 'var(--border)' }}>
              <div className="flex h-[18px] items-center justify-between gap-x-2">
                <div className="whitespace-nowrap text-[11.5px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  Tier-2 est.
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
                      inputMode="numeric"
                      min={200}
                      max={390}
                      autoFocus
                      value={goalDraft}
                      onChange={(e) => setGoalDraft(e.target.value)}
                      onBlur={() => {
                        const val = Number(goalDraft);
                        if (goalDraft.trim() !== '' && !Number.isNaN(val)) {
                          const clamped = Math.max(200, Math.min(390, Math.round(val)));
                          if (clamped !== targetTier2Cutoff) {
                            setTargetTier2Cutoff(clamped);
                            emitToast(`Tier-2 cutoff goal set to ${clamped}`, 'success');
                          }
                        }
                        setEditingGoal(false);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setGoalDraft(String(targetTier2Cutoff));
                          setEditingGoal(false);
                        }
                      }}
                      aria-label="Target Tier-2 cutoff"
                      className="input-studio w-16 sm:w-14 px-1.5 py-0.5 text-base sm:text-xs tabular-nums"
                    />
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setGoalDraft(String(targetTier2Cutoff));
                      setEditingGoal(true);
                    }}
                    className="-my-1.5 inline-flex min-h-[40px] items-center whitespace-nowrap py-1 text-[11px] font-semibold leading-none hover:underline lg:min-h-[28px]"
                    style={{ color: 'var(--accent)' }}
                  >
                    Goal {targetTier2Cutoff}
                  </button>
                )}
              </div>
              <div className="font-display tabular-nums mt-2 flex flex-wrap items-center gap-1 text-[26px] font-medium leading-none">
                <span>{hasMock ? <CountUp value={projectedTier2} /> : '—'}</span>
                <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>/ 390</span>
                {mockTrendBadge && (
                  <span
                    className="rounded-full px-1.5 py-0.5 font-sans text-[11px] font-semibold tabular-nums"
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
              <div
                role="progressbar"
                aria-valuenow={hasMock ? Math.min(100, Math.round((projectedTier2 / Math.max(1, targetTier2Cutoff)) * 100)) : 0}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Tier-2 score progress toward goal"
                className="mt-2 h-1 w-full overflow-hidden rounded-full"
                style={{ backgroundColor: 'var(--surface-2)' }}
              >
                <div
                  className="h-full rounded-full transition-[width]"
                  style={{
                    width: `${hasMock ? Math.min(100, Math.round((projectedTier2 / Math.max(1, targetTier2Cutoff)) * 100)) : 0}%`,
                    backgroundColor: projectedTier2 >= targetTier2Cutoff ? 'var(--success)' : 'var(--accent)',
                  }}
                />
              </div>
              <div className="mt-1.5 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                {hasMock
                  ? projectedTier2 >= targetTier2Cutoff
                    ? `+${projectedTier2 - targetTier2Cutoff} above cutoff`
                    : `${targetTier2Cutoff - projectedTier2} below goal`
                  : mocksUnlocked
                    ? 'Take 1 mock to estimate'
                    : `Unlocks at ${Math.ceil(qPlan.totalChapters * 0.5)}/${qPlan.totalChapters} ch`}
              </div>
            </div>
            <div className="p-3.5 sm:p-4">
              <div className="text-[11.5px] font-medium" style={{ color: 'var(--text-muted)' }}>
                Quant chapters
              </div>
              <div className="font-display tabular-nums mt-2 text-[26px] font-medium leading-none">
                <CountUp value={qPlan.masteredCount} /> <span className="text-[11px] font-normal" style={{ color: 'var(--text-muted)' }}>/ 26</span>
              </div>
              <div className="mt-1.5 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                {dueShadows} due mistakes
              </div>
            </div>
          </section>
        </div>

        {/* Right Glanceable Column */}
        <div className="motion-stagger space-y-4">
          {/* Prominent Live Roadmap Rivals Card (always visible right on Dashboard!) */}
          <Suspense fallback={<div className="studio-card p-4"><div className="skeleton h-20 w-full" /></div>}>
            <RoadmapRivalsCard plan={qPlan} compact />
          </Suspense>

          {/* Compact Today's GS Fatman 2026 + 2-Min Rescue Card */}
          <div className="studio-card flex w-full flex-col gap-2.5 p-4">
            <button
              type="button"
              onClick={() => navigate('/gs-plan')}
              className="group flex w-full flex-col gap-1.5 text-left"
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                  GS · Fatman 2026
                </span>
                <span className="tabular-nums text-[11px] font-semibold" style={{ color: gsDailyCards >= GS_DAILY_MICRO_GOAL ? 'var(--success)' : 'var(--accent)' }}>
                  {gsDailyCards}/{GS_DAILY_MICRO_GOAL} {gsDailyCards >= GS_DAILY_MICRO_GOAL ? 'goal ✓' : 'today'} · ~{gsEstScore}/50
                </span>
              </div>
              <div className="truncate text-[13.5px] font-semibold tracking-tight group-hover:text-[var(--accent)]">
                {gsSummary.todayCoreBites[0]
                  ? `${GS_SUBJECT_BY_ID[gsSummary.todayCoreBites[0].subjectId].name}: ${gsSummary.todayCoreBites[0].title}`
                  : gsSummary.todayStaticBite
                    ? `Static GK: ${gsSummary.todayStaticBite.chapter.title}`
                    : 'All 509 pages complete'}
              </div>
            </button>
            <div
              role="progressbar"
              aria-valuenow={Math.min(100, Math.round((gsDailyCards / GS_DAILY_MICRO_GOAL) * 100))}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="GS daily cards progress"
              className="h-1 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: 'var(--surface-2)' }}
            >
              <div
                className="h-full rounded-full transition-[width] duration-300"
                style={{ width: `${Math.min(100, Math.round((gsDailyCards / GS_DAILY_MICRO_GOAL) * 100))}%`, backgroundColor: 'var(--accent)' }}
              />
            </div>
            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => navigate('/gs-plan?mode=rescue')}
                className="btn-subtle inline-flex min-h-[40px] flex-1 items-center justify-center gap-1 rounded-lg text-xs font-semibold lg:h-8 lg:min-h-0"
              >
                <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                2-Min Rescue
              </button>
              <button
                type="button"
                onClick={() => navigate('/gs-plan?mode=reels')}
                className="btn-subtle min-h-[40px] rounded-lg px-3 text-xs font-semibold lg:h-8 lg:min-h-0"
              >
                Reels
              </button>
            </div>
          </div>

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
                      className="rounded-full px-1.5 py-0.5 text-[11px] font-semibold"
                      style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
                    >
                      Goal complete
                    </span>
                  )}
                </div>
                <div className="tabular-nums mt-1 text-[22px] font-medium leading-none tracking-tight">
                  {roadmapToday} / {qTarget} Qs
                </div>
                <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                  {targetPct >= 100
                    ? 'Daily 25-26 PYQ goal reached'
                    : `${qTarget - roadmapToday} left (25-26 PYQ)${solvedToday > roadmapToday ? ` · +${solvedToday - roadmapToday} other` : ''}`}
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
                  className="transition-[stroke-dashoffset] duration-700 ease-out motion-reduce:transition-none"
                />
                <text x="22" y="25.5" textAnchor="middle" fontSize="10" fontWeight="700" fill="var(--text)" className="font-display tabular-nums">
                  {targetPct}%
                </text>
              </svg>
              <span className="sr-only">{targetPct}% of daily goal complete</span>
            </div>
            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                <span>{activeHeatDay ? `${activeHeatDay.date}: ${activeHeatDay.count} Qs` : 'Last 14 days'}</span>
                <span>{heatmapDays.reduce((s, d) => s + d.count, 0)} Qs</span>
              </div>
              <div className="grid grid-cols-7 gap-1.5 sm:grid-cols-14 sm:gap-1" role="group" aria-label="14-day practice activity heatmap">
                {heatmapDays.map((d) => {
                  const ratio = d.count === 0 ? 0 : Math.max(0.32, Math.min(1, d.count / maxDayCount));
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
                      className="h-9 rounded-[5px] transition-opacity hover:opacity-100 sm:h-6 lg:h-4"
                      style={{
                        backgroundColor: d.count === 0 ? 'var(--surface-2)' : 'var(--accent)',
                        border: d.count === 0 ? '1px solid var(--border-strong)' : 'none',
                        opacity: d.count === 0 ? 0.55 : ratio,
                        boxShadow: selected ? '0 0 0 1px var(--surface), 0 0 0 2.5px var(--accent)' : 'none',
                      }}
                    />
                  );
                })}
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[11px]" style={{ color: 'var(--text-muted)' }}>
                <span>14d ago</span>
                <span>Today</span>
              </div>
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 border-t pt-2 text-[11px] tabular-nums" style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}>
                <span>
                  This week: <strong style={{ color: 'var(--text)' }}>{weeklySummary.qCount} Qs</strong>
                  {weeklySummary.acc > 0 ? ` · ${weeklySummary.acc}% acc` : ''}
                  {weeklySummary.accDelta !== null && weeklySummary.accDelta !== 0 && (
                    <span
                      className="ml-1 font-semibold"
                      style={{ color: weeklySummary.accDelta > 0 ? 'var(--success)' : 'var(--danger)' }}
                    >
                      ({weeklySummary.accDelta > 0 ? `+${weeklySummary.accDelta}` : weeklySummary.accDelta}%)
                    </span>
                  )}
                  {weeklySummary.mockCount > 0 ? ` · ${weeklySummary.mockCount} mock${weeklySummary.mockCount > 1 ? 's' : ''}` : ''}
                </span>
                <span className="flex items-center gap-2">
                  {weeklySummary.weakestTopic && weeklySummary.weakestTopic.acc < 80 && (
                    <button
                      type="button"
                      onClick={() =>
                        go(`/practice?subject=Quant&topic=${encodeURIComponent(weeklySummary.weakestTopic!.topic)}&book=pyq2526`)
                      }
                      className="font-medium underline-offset-2 hover:underline"
                      style={{ color: 'var(--warning)' }}
                      title={`Drill weakest chapter from the last 7 days (${weeklySummary.weakestTopic.acc}% accuracy)`}
                    >
                      Weak: {weeklySummary.weakestTopic.topic} ({weeklySummary.weakestTopic.acc}%)
                    </button>
                  )}
                  {weeklySummary.focusMins > 0 && (
                    <span style={{ color: 'var(--accent)' }}>{weeklySummary.focusMins}m focused</span>
                  )}
                </span>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
