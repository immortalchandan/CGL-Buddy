import { ADITYA_CHAPTERS, fetchTopicQuestions } from '@/lib/banks';
import {
  type BuiltMockPaper,
  type MockQuestion,
  loadCuratedPaper,
  loadMockIndex,
} from '@/lib/mockBuilder';
import { mapMockSubjectToPractice, mapMockTopicToChapter } from '@/lib/similarQuestions';
import {
  chapterMasteryKey,
  getLastTestedInfo,
  getSeenTypeStats,
  getTypeKey,
  selectTypeBalancedQuestions,
  type SeenTypeStat,
} from '@/lib/chapterTests';
import type { LegacyCompatibleState, QuantPlanConfig, QuantPlanPace, SolvedRecord } from '@/lib/types';

export interface PaceSpec {
  id: QuantPlanPace;
  label: string;
  shortLabel: string;
  qsPerDay: number;
  bufferDaysPerPhase: number;
  tagline: string;
}

export const PACE_SPECS: Record<QuantPlanPace, PaceSpec> = {
  sprint: {
    id: 'sprint',
    label: 'All-In Track',
    shortLabel: 'All-In',
    qsPerDay: 140,
    bufferDaysPerPhase: 0,
    tagline: 'Zero slack · 140 Qs/day · intense exam sprint',
  },
  standard: {
    id: 'standard',
    label: 'Serious Track',
    shortLabel: 'Serious',
    qsPerDay: 100,
    bufferDaysPerPhase: 0,
    tagline: 'Recommended · 100 Qs/day · zero buffer days',
  },
  steady: {
    id: 'steady',
    label: 'Firm Track',
    shortLabel: 'Firm',
    qsPerDay: 80,
    bufferDaysPerPhase: 1,
    tagline: 'Tight daily minimum · 80 Qs/day · 1 buffer day/phase',
  },
};

export interface PhaseBlueprint {
  phase: number;
  title: string;
  shortTitle: string;
  badgeName: string;
  rationale: string;
  chapters: string[];
}

/** Pedagogical 26-chapter order grouped into 6 progressive SSC CGL phases (Train first). */
export const QUANT_PHASES: ReadonlyArray<PhaseBlueprint> = [
  {
    phase: 1,
    title: 'Phase 1 · Train & Percentage Core',
    shortTitle: 'Train & % Core',
    badgeName: 'Foundation Unlocked',
    rationale: 'Kick off with Train (active now), then lock Percentage, Profit & Loss, and Discount.',
    chapters: ['Train', 'Percentage', 'Profit & Loss', 'Discount'],
  },
  {
    phase: 2,
    title: 'Phase 2 · Interest & Ratios',
    shortTitle: 'Interest & Ratios',
    badgeName: 'Commercial Ace',
    rationale: 'SI & CI extend % directly; Ratio unlocks Age, Partnership, and Alligation.',
    chapters: [
      'Simple Interest',
      'Compound Interest',
      'Ratio',
      'Proportion',
      'Age',
      'Partnership',
      'Mixture & Alligation',
    ],
  },
  {
    phase: 3,
    title: 'Phase 3 · Rates, Work & Motion',
    shortTitle: 'Work & Motion',
    badgeName: 'Motion Master',
    rationale: 'Stack Average, Time & Work, Pipes, Distance, Boat, and Race back-to-back.',
    chapters: [
      'Average',
      'Time & Work',
      'Pipe & Cistern',
      'Time & Distance',
      'Boat & Stream',
      'Race & Circular Motion',
    ],
  },
  {
    phase: 4,
    title: 'Phase 4 · Number Core',
    shortTitle: 'Number Core',
    badgeName: 'Number Ninja',
    rationale: 'Warm up calculation speed with Simplification & LCM before deep Number System.',
    chapters: ['Simplification', 'LCM & HCF', 'Number System'],
  },
  {
    phase: 5,
    title: 'Phase 5 · Algebra & Trigonometry',
    shortTitle: 'Algebra & Trig',
    badgeName: 'Advance Specialist',
    rationale: 'High-scoring Advance Maths; Height & Distance gives a fast win right after Trig.',
    chapters: ['Algebra', 'Trigonometry', 'Height & Distance'],
  },
  {
    phase: 6,
    title: 'Phase 6 · Geometry & Mensuration',
    shortTitle: 'Geo & Mensuration',
    badgeName: 'Quant Finisher',
    rationale: 'Co-ordinate Geometry acts as a light reset between heavy Geometry and 3D Mensuration.',
    chapters: ['Geometry', 'Co-ordinate Geometry', 'Mensuration 2D & 3D'],
  },
];

const CHAPTER_SUB_SPRINTS: Record<string, string[]> = {
  'Number System': ['Divisibility & Remainders', 'Unit Digit, Factors & Surds', 'AP / GP & Special Series'],
  Trigonometry: ['Identities & Max/Min', 'Value Putting & Quadrants', 'Inverse & Angle Formulas'],
  Geometry: ['Lines, Triangles & Centers', 'Circles, Chords & Tangents', 'Quadrilaterals & Polygons'],
  'Mensuration 2D & 3D': ['2D Areas & Perimeters', 'Prism, Pyramid & Cylinders', 'Cones, Spheres & Frustum'],
};

const CHAPTER_COUNT_MAP = new Map<string, number>(ADITYA_CHAPTERS.map((c) => [c.topic, c.count]));

export function subSprintKey(topic: string, label: string): string {
  return `sub::Quant::${topic}::${label}`;
}

export function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days));
  return dt.toISOString().slice(0, 10);
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  return Math.round(
    (Date.UTC(ty, (tm || 1) - 1, td || 1) - Date.UTC(fy, (fm || 1) - 1, fd || 1)) / 86_400_000
  );
}

export function formatShortDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' });
}

export type ChapterStatus = 'mastered' | 'overdue' | 'due_today' | 'active' | 'upcoming';

export interface PlannedChapter {
  order: number;
  phase: number;
  topic: string;
  totalQs: number;
  solvedQs: number;
  pct: number;
  autoMastered: boolean;
  manualMastered: boolean;
  isMastered: boolean;
  recommendedDays: number;
  daysAllocated: number;
  isCustomDays: boolean;
  qsPerDayForChapter: number;
  startDate: string;
  deadlineDate: string;
  daysRemaining: number;
  status: ChapterStatus;
  subSprints?: string[];
  lastTestedDate: string | null;
  bestTestPct: number | null;
  seenTypeCount: number;
}

export interface PlannedPhase {
  phase: number;
  title: string;
  shortTitle: string;
  badgeName: string;
  rationale: string;
  totalQs: number;
  solvedQs: number;
  masteredCount: number;
  startDate: string;
  endDate: string;
  bufferDays: number;
  bossTestIdPrefix: string;
  bossTestedDate: string | null;
  bossBestPct: number | null;
  chapters: PlannedChapter[];
}

export interface WeeklyCheckpoint {
  week: number;
  startDate: string;
  endDate: string;
  chapters: string[];
  testIdPrefix: string;
  doneDate: string | null;
  bestPct: number | null;
  isCurrent: boolean;
  isDue: boolean;
}

export interface RankTier {
  level: number;
  title: string;
  minMastered: number;
  nextMin: number | null;
}

const RANK_TIERS: ReadonlyArray<RankTier> = [
  { level: 1, title: 'Recruit', minMastered: 0, nextMin: 1 },
  { level: 2, title: 'Foundation Builder', minMastered: 1, nextMin: 4 },
  { level: 3, title: 'Commercial Ace', minMastered: 4, nextMin: 11 },
  { level: 4, title: 'Motion Master', minMastered: 11, nextMin: 17 },
  { level: 5, title: 'Number Tactician', minMastered: 17, nextMin: 20 },
  { level: 6, title: 'Advance Specialist', minMastered: 20, nextMin: 26 },
  { level: 7, title: 'Quant Master', minMastered: 26, nextMin: null },
];

export interface MilestoneBadge {
  id: string;
  title: string;
  hint: string;
  unlocked: boolean;
}

export interface ComputedQuantPlan {
  config: QuantPlanConfig;
  spec: PaceSpec;
  totalQs: number;
  totalSolvedQs: number;
  totalChapters: number;
  masteredCount: number;
  projectedFinishDate: string;
  totalDays: number;
  totalWeeks: number;
  examMarginDays: number;
  phases: PlannedPhase[];
  allChapters: PlannedChapter[];
  weeklyCheckpoints: WeeklyCheckpoint[];
  activeChapter: PlannedChapter | null;
  currentWeeklyDue: WeeklyCheckpoint | null;
  completedWeeklyCount: number;
  completedBossCount: number;
  customDaysCount: number;
  dailyMissionQs: number;
  paceDeltaDays: number; // >0 ahead, <0 behind, 0 on track
  /** When >= 2d behind, extra Qs/day for next 3 days to erase backlog without shifting deadlines. */
  catchUpBonusQs: number;
  rank: RankTier;
  badges: MilestoneBadge[];
}

function getBestAttemptForPrefix(
  mockHistory: LegacyCompatibleState['mockHistory'],
  prefix: string
): { lastDate: string | null; bestPct: number | null } {
  let lastDate: string | null = null;
  let bestPct: number | null = null;
  for (const h of mockHistory) {
    const id = String(h?.id ?? '');
    if (id !== prefix && !id.startsWith(`${prefix}-`)) continue;
    const d = String(h?.date ?? '').slice(0, 10);
    if (d && (!lastDate || d > lastDate)) lastDate = d;
    const pct = Math.round(((Number(h?.rawScore) || 0) / Math.max(1, Number(h?.maxScore) || 1)) * 100);
    if (bestPct === null || pct > bestPct) bestPct = pct;
  }
  return { lastDate, bestPct };
}

export function buildDefaultQuantPlan(todayStr: string): QuantPlanConfig {
  return { startDate: todayStr, pace: 'standard' };
}

/** Computes fixed calendar deadlines, weekly checkpoints, boss tests, rank, and pace telemetry. */
export function computeQuantPlan(opts: {
  config?: QuantPlanConfig | null;
  todayStr: string;
  targetExamDate: string;
  streak: number;
  solvedById: Record<string, SolvedRecord>;
  patternStats: LegacyCompatibleState['patternStats'];
  mockHistory: LegacyCompatibleState['mockHistory'];
}): ComputedQuantPlan {
  const config: QuantPlanConfig = {
    startDate: opts.config?.startDate && /^\d{4}-\d{2}-\d{2}$/.test(opts.config.startDate)
      ? opts.config.startDate
      : opts.todayStr,
    pace: opts.config?.pace && PACE_SPECS[opts.config.pace] ? opts.config.pace : 'standard',
    chapterDays: opts.config?.chapterDays && typeof opts.config.chapterDays === 'object'
      ? opts.config.chapterDays
      : undefined,
  };
  const spec = PACE_SPECS[config.pace];

  // Count solved Quant Qs mapped to official 26 chapters
  const solvedMap = new Map<string, number>();
  for (const rec of Object.values(opts.solvedById ?? {})) {
    if (!rec?.subject || !rec?.topic) continue;
    if (mapMockSubjectToPractice(rec.subject) !== 'Quant') continue;
    const ch = mapMockTopicToChapter('Quant', rec.topic);
    solvedMap.set(ch, (solvedMap.get(ch) ?? 0) + 1);
  }

  let cursor = config.startDate;
  let order = 0;
  let totalQs = 0;
  let totalSolvedQs = 0;
  const phases: PlannedPhase[] = [];
  const allChapters: PlannedChapter[] = [];

  for (const bp of QUANT_PHASES) {
    const phaseStart = cursor;
    const chapters: PlannedChapter[] = [];
    let phaseQs = 0;
    let phaseSolved = 0;
    let phaseMastered = 0;

    for (const topic of bp.chapters) {
      order += 1;
      const count = CHAPTER_COUNT_MAP.get(topic) ?? 80;
      const solved = solvedMap.get(topic) ?? 0;
      const pct = Math.min(100, Math.round((solved / Math.max(1, count)) * 100));
      const autoMastered = count > 0 && solved / count >= 0.8;
      const manualMastered = Boolean(opts.patternStats?.[chapterMasteryKey('Quant', topic)]?.mastered);
      const isMastered = autoMastered || manualMastered;
      const recommendedDays = Math.max(1, Math.ceil(count / spec.qsPerDay));
      const rawCustom = Number(config.chapterDays?.[topic]);
      const isCustomDays = Number.isFinite(rawCustom) && rawCustom >= 1 && rawCustom <= 30;
      const daysAllocated = isCustomDays ? Math.round(rawCustom) : recommendedDays;
      const qsPerDayForChapter = Math.max(1, Math.ceil(count / Math.max(1, daysAllocated)));
      const startDate = cursor;
      const deadlineDate = addDaysIso(cursor, daysAllocated - 1);
      cursor = addDaysIso(deadlineDate, 1);

      const daysRemaining = diffDaysIso(opts.todayStr, deadlineDate);
      const status: ChapterStatus = isMastered
        ? 'mastered'
        : daysRemaining < 0
          ? 'overdue'
          : daysRemaining === 0
            ? 'due_today'
            : opts.todayStr >= startDate
              ? 'active'
              : 'upcoming';

      const { lastTestedDate, bestPct } = getLastTestedInfo(opts.mockHistory, 'Quant', topic);
      const seenTypeCount = getSeenTypeStats(opts.mockHistory, 'Quant', topic).size;

      const chObj: PlannedChapter = {
        order,
        phase: bp.phase,
        topic,
        totalQs: count,
        solvedQs: solved,
        pct,
        autoMastered,
        manualMastered,
        isMastered,
        recommendedDays,
        daysAllocated,
        isCustomDays,
        qsPerDayForChapter,
        startDate,
        deadlineDate,
        daysRemaining,
        status,
        subSprints: CHAPTER_SUB_SPRINTS[topic],
        lastTestedDate,
        bestTestPct: bestPct,
        seenTypeCount,
      };
      chapters.push(chObj);
      allChapters.push(chObj);
      phaseQs += count;
      phaseSolved += solved;
      if (isMastered) phaseMastered += 1;
    }

    // Add optional revision/buffer days at end of phase (0 on All-In & Serious tracks)
    const phaseEnd = spec.bufferDaysPerPhase > 0 ? addDaysIso(cursor, spec.bufferDaysPerPhase - 1) : addDaysIso(cursor, -1);
    cursor = addDaysIso(phaseEnd, 1);

    const bossTestIdPrefix = `PHTST-QUANT-P${bp.phase}`;
    const boss = getBestAttemptForPrefix(opts.mockHistory, bossTestIdPrefix);

    phases.push({
      phase: bp.phase,
      title: bp.title,
      shortTitle: bp.shortTitle,
      badgeName: bp.badgeName,
      rationale: bp.rationale,
      totalQs: phaseQs,
      solvedQs: phaseSolved,
      masteredCount: phaseMastered,
      startDate: phaseStart,
      endDate: phaseEnd,
      bufferDays: spec.bufferDaysPerPhase,
      bossTestIdPrefix,
      bossTestedDate: boss.lastDate,
      bossBestPct: boss.bestPct,
      chapters,
    });

    totalQs += phaseQs;
    totalSolvedQs += phaseSolved;
  }

  const projectedFinishDate = phases[phases.length - 1]?.endDate ?? config.startDate;
  const totalDays = Math.max(1, diffDaysIso(config.startDate, projectedFinishDate) + 1);
  const totalWeeks = Math.max(1, Math.ceil(totalDays / 7));
  const examMarginDays = diffDaysIso(projectedFinishDate, opts.targetExamDate);

  // Build weekly revision checkpoints (every 7-day block covering scheduled chapters)
  const weeklyCheckpoints: WeeklyCheckpoint[] = [];
  for (let w = 1; w <= totalWeeks; w++) {
    const wStart = addDaysIso(config.startDate, (w - 1) * 7);
    const wEnd = addDaysIso(wStart, 6);
    const touched = allChapters
      .filter((c) => c.startDate <= wEnd && c.deadlineDate >= wStart)
      .map((c) => c.topic);
    const chapters = touched.length > 0 ? touched : [allChapters[Math.min(allChapters.length - 1, w - 1)].topic];
    const testIdPrefix = `WKTST-QUANT-W${w}`;
    const info = getBestAttemptForPrefix(opts.mockHistory, testIdPrefix);
    const isCurrent = opts.todayStr >= wStart && opts.todayStr <= wEnd;
    const isDue = !info.lastDate && opts.todayStr >= wEnd;
    weeklyCheckpoints.push({
      week: w,
      startDate: wStart,
      endDate: wEnd,
      chapters,
      testIdPrefix,
      doneDate: info.lastDate,
      bestPct: info.bestPct,
      isCurrent,
      isDue: isDue || (isCurrent && !info.lastDate && diffDaysIso(opts.todayStr, wEnd) <= 1),
    });
  }

  const masteredCount = allChapters.filter((c) => c.isMastered).length;
  const activeChapter = allChapters.find((c) => !c.isMastered) ?? null;

  // Pick the most urgent weekly test (overdue first, else current week's if not done)
  const currentWeeklyDue =
    weeklyCheckpoints.find((w) => !w.doneDate && opts.todayStr >= w.endDate) ??
    weeklyCheckpoints.find((w) => w.isCurrent && !w.doneDate) ??
    null;

  const completedWeeklyCount = weeklyCheckpoints.filter((w) => Boolean(w.doneDate)).length;
  const completedBossCount = phases.filter((p) => Boolean(p.bossTestedDate)).length;
  const customDaysCount = allChapters.filter((c) => c.isCustomDays).length;

  // Pace delta: how many days ahead/behind schedule based on chapters completed vs expected by today
  const expectedByToday = allChapters.filter((c) => c.deadlineDate < opts.todayStr).length;
  let paceDeltaDays = 0;
  if (masteredCount > expectedByToday && allChapters[masteredCount]) {
    paceDeltaDays = Math.max(0, diffDaysIso(opts.todayStr, allChapters[masteredCount].startDate));
  } else if (activeChapter && activeChapter.daysRemaining < 0) {
    paceDeltaDays = activeChapter.daysRemaining;
  }

  const overdueDays = paceDeltaDays < 0 ? Math.abs(paceDeltaDays) : 0;
  const catchUpBonusQs =
    overdueDays >= 2 && activeChapter
      ? Math.max(15, Math.ceil((overdueDays * spec.qsPerDay * 0.65) / 3))
      : 0;

  const dailyMissionQs = activeChapter
    ? Math.max(
        15,
        Math.min(
          spec.qsPerDay + 35,
          Math.ceil(
            Math.max(0, activeChapter.totalQs - activeChapter.solvedQs) /
              Math.max(1, activeChapter.daysRemaining + 1)
          )
        )
      )
    : 0;

  let rank: RankTier = RANK_TIERS[0];
  for (const r of RANK_TIERS) {
    if (masteredCount >= r.minMastered) rank = r;
  }

  const p12Done = phases[0].masteredCount === phases[0].chapters.length && phases[1].masteredCount === phases[1].chapters.length;
  const badges: MilestoneBadge[] = [
    { id: 'first', title: 'First Chapter', hint: 'Master 1 chapter', unlocked: masteredCount >= 1 },
    { id: 'wk1', title: 'Week 1 Survivor', hint: 'Complete 1 weekly test', unlocked: completedWeeklyCount >= 1 },
    { id: 'comm', title: 'Commercial Core', hint: 'Complete Phases 1 & 2', unlocked: p12Done },
    { id: 'motion', title: 'Motion Master', hint: 'Complete Phase 3', unlocked: phases[2].masteredCount === phases[2].chapters.length },
    { id: 'num', title: 'Number Ninja', hint: 'Complete Phase 4', unlocked: phases[3].masteredCount === phases[3].chapters.length },
    { id: 'adv', title: 'Advance Unlocked', hint: 'Complete Phase 5', unlocked: phases[4].masteredCount === phases[4].chapters.length },
    { id: 'streak7', title: '7-Day Rhythm', hint: 'Hit a 7-day streak', unlocked: opts.streak >= 7 },
    { id: 'finish', title: 'Quant Finisher', hint: 'Master all 26 chapters', unlocked: masteredCount >= allChapters.length },
  ];

  return {
    config,
    spec,
    totalQs,
    totalSolvedQs,
    totalChapters: allChapters.length,
    masteredCount,
    projectedFinishDate,
    totalDays,
    totalWeeks,
    examMarginDays,
    phases,
    allChapters,
    weeklyCheckpoints,
    activeChapter,
    currentWeeklyDue,
    completedWeeklyCount,
    completedBossCount,
    customDaysCount,
    dailyMissionQs,
    paceDeltaDays,
    catchUpBonusQs,
    rank,
    badges,
  };
}

/**
 * Re-plans remaining unmastered chapters starting from `todayStr` while preserving
 * `startDate` history implicitly — keeps a clean projected baseline aligned to today.
 */
export function computeReplanStartDate(
  allChapters: PlannedChapter[],
  pace: QuantPlanPace,
  todayStr: string
): string {
  const spec = PACE_SPECS[pace];
  let daysBeforeActive = 0;
  for (const ch of allChapters) {
    if (ch.isMastered) daysBeforeActive += ch.daysAllocated;
    else break;
  }
  // Account for buffer days of fully completed phases
  for (const bp of QUANT_PHASES) {
    const chs = allChapters.filter((c) => c.phase === bp.phase);
    if (chs.every((c) => c.isMastered)) daysBeforeActive += spec.bufferDaysPerPhase;
    else break;
  }
  return addDaysIso(todayStr, -daysBeforeActive);
}

/**
 * Builds a multi-chapter timed Quant CBT (Weekly Checkpoint or Phase Boss Test)
 * pulling from BOTH the offline 2027 mock/daily bank AND Supabase Topic Practice bank,
 * balanced across chapters & distinct question types via `selectTypeBalancedQuestions`.
 */
export async function buildMultiChapterQuantTest(opts: {
  idPrefix: string; // e.g. WKTST-QUANT-W1 or PHTST-QUANT-P1
  title: string;
  chapters: string[];
  count?: number;
  mins?: number;
  mockHistory?: LegacyCompatibleState['mockHistory'];
  solvedById?: Record<string, SolvedRecord>;
}): Promise<BuiltMockPaper & { coveredTypes: number; totalTypes: number; newTypesPicked: number }> {
  const count = opts.count ?? 25;
  const mins = opts.mins ?? 18;
  const targetSet = new Set(opts.chapters.map((c) => c.trim().toLowerCase()));
  const pool: MockQuestion[] = [];
  const seenStems = new Set<string>();

  const pushUnique = (q: MockQuestion, fallbackTopic: string) => {
    const key = q.q.trim().toLowerCase();
    if (!key || seenStems.has(key) || q.opts.length < 2) return;
    seenStems.add(key);
    pool.push({
      ...q,
      subTopic: `${fallbackTopic} · ${String(q.subTopic ?? '').trim() || String(q.topic ?? '').trim() || fallbackTopic}`,
    });
  };

  // 1. Offline 2027 mock/daily bank
  try {
    const index = await loadMockIndex();
    for (const entry of index) {
      const paper = await loadCuratedPaper(entry);
      for (const sec of paper.sections) {
        if (mapMockSubjectToPractice(sec.subject) !== 'Quant') continue;
        for (const q of sec.questions) {
          const mapped = mapMockTopicToChapter('Quant', q.topic);
          if (targetSet.has(mapped.toLowerCase())) {
            pushUnique(q, mapped);
          }
        }
      }
    }
  } catch {
    // offline fallback ok
  }

  // 2. Supabase official Type I..XX patterns (parallel across chapters)
  const settled = await Promise.allSettled(opts.chapters.map((ch) => fetchTopicQuestions('Quant', ch)));
  settled.forEach((res, idx) => {
    if (res.status !== 'fulfilled') return;
    const ch = opts.chapters[idx];
    for (const rq of res.value) {
      pushUnique(
        {
          id: String(rq.id),
          subject: 'Quant',
          topic: rq.topic || ch,
          subTopic: rq.pattern ?? rq.topic ?? ch,
          q: rq.q,
          opts: rq.opts,
          ans: rq.ans,
          sol: rq.sol || '',
          shortcut: rq.shortcut ?? undefined,
        },
        ch
      );
    }
  });

  if (pool.length === 0) {
    throw new Error(`No questions available for ${opts.title}`);
  }

  // Aggregate prior seen types across matching weekly/phase attempts
  const seenStats = new Map<string, SeenTypeStat>();
  const oldestFirst = (opts.mockHistory ?? []).slice().reverse();
  let order = 0;
  for (const h of oldestFirst) {
    const id = String(h?.id ?? '');
    if (id !== opts.idPrefix && !id.startsWith(`${opts.idPrefix}-`)) continue;
    order += 1;
    const d = String(h?.date ?? '').slice(0, 10);
    for (const ts of h?.topicStats ?? []) {
      const k = getTypeKey(ts?.subTopic || ts?.topic, opts.chapters[0] ?? 'Quant');
      const prev = seenStats.get(k);
      seenStats.set(k, {
        seenCount: (prev?.seenCount ?? 0) + 1,
        lastSeenOrder: order,
        lastSeenDate: d && (!prev?.lastSeenDate || d > prev.lastSeenDate) ? d : prev?.lastSeenDate ?? '',
      });
    }
  }
  // Also absorb seen stats from individual chapterwise tests so Weekly tests prefer fresh angles
  for (const ch of opts.chapters) {
    for (const [k, v] of getSeenTypeStats(opts.mockHistory ?? [], 'Quant', ch).entries()) {
      const scoped = getTypeKey(`${ch} · ${k}`, ch);
      if (!seenStats.has(scoped)) {
        seenStats.set(scoped, { ...v, lastSeenOrder: 0 });
      }
    }
  }

  const solvedIds = opts.solvedById ? new Set(Object.keys(opts.solvedById)) : undefined;
  const { chosen, coveredTypes, totalTypes, newTypesPicked } = selectTypeBalancedQuestions(
    pool,
    count,
    opts.chapters[0] ?? 'Quant',
    seenStats,
    solvedIds
  );

  return {
    id: `${opts.idPrefix}-${Date.now()}`,
    title: opts.title,
    tier: 'T1',
    pos: 2,
    neg: 0.5,
    maxScore: chosen.length * 2,
    coveredTypes,
    totalTypes,
    newTypesPicked,
    sections: [
      {
        name: `Quant · ${opts.chapters.length} ch · ${coveredTypes} types`,
        subject: 'Quant',
        mins,
        questions: chosen,
      },
    ],
  };
}
