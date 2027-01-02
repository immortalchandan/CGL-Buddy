import { ADITYA_CHAPTERS, PYQ_2025_26_COUNT_MAP, fetchTopicQuestions, getCachedPyq202526TopicMap, loadPyq202526Bank } from '@/lib/banks';
import {
  type BuiltMockPaper,
  type MockQuestion,
  loadCuratedPaper,
  loadMockIndex,
} from '@/lib/mockBuilder';
import { mapMockSubjectToPractice, mapMockTopicToChapter } from '@/lib/similarQuestions';
import {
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

/** User's 3-Tier priority order covering all 26 SSC CGL 2025-26 PYQ chapters (2,479 unique Qs; Tier 1 starts with Algebra). */
export const DEFAULT_PLAN_START_DATE = '2027-01-01';

export const QUANT_PHASES: ReadonlyArray<PhaseBlueprint> = [
  {
    phase: 1,
    title: 'Tier 1 · Do First & Revise Most',
    shortTitle: 'Tier 1',
    badgeName: 'Core Advance Unlocked',
    rationale:
      'Highest 2025-26 CGL weightage: Algebra, Trigonometry, Height & Distance, Plane Geometry, and Mensuration 2D & 3D (1,210 Qs).',
    chapters: [
      'Algebra',
      'Trigonometry',
      'Height & Distance',
      'Geometry',
      'Mensuration 2D & 3D',
    ],
  },
  {
    phase: 2,
    title: 'Tier 2 · High-ROI Arithmetic & Numbers',
    shortTitle: 'Tier 2',
    badgeName: 'Arithmetic Ace',
    rationale:
      'Core scoring arithmetic & numbers from 2025-26 shifts: Simplification, Number System, Profit/Loss/Discount, Time & Work, Ratio & Proportion, Mixture & Alligation, and CI/SI (772 Qs).',
    chapters: [
      'Simplification',
      'Number System',
      'Profit & Loss',
      'Discount',
      'Time & Work',
      'Ratio',
      'Proportion',
      'Mixture & Alligation',
      'Compound Interest',
      'Simple Interest',
    ],
  },
  {
    phase: 3,
    title: 'Tier 3 · Quick Finishers & DI',
    shortTitle: 'Tier 3',
    badgeName: 'Quant Finisher',
    rationale:
      'Fast scoring finishers & charts from 2025-26 shifts: Partnership, Average, Percentage, Data Interpretation, TSD, Coordinate Geometry, Pipe & Cistern, LCM/HCF, Trains, Race, and Age (497 Qs).',
    chapters: [
      'Partnership',
      'Average',
      'Percentage',
      'Data Interpretation',
      'Time & Distance',
      'Co-ordinate Geometry',
      'Pipe & Cistern',
      'LCM & HCF',
      'Train',
      'Race & Circular Motion',
      'Age',
    ],
  },
];

const CHAPTER_SUB_SPRINTS: Record<string, string[]> = {
  'Number System': ['Divisibility & Remainders', 'Unit Digit, Factors & Surds', 'AP / GP / HP & Special Series'],
  Trigonometry: ['Identities & Max/Min', 'Value Putting & Quadrants', 'Inverse & Angle Formulas'],
  Geometry: ['Lines, Triangles & Centers', 'Circles, Chords & Tangents', 'Quadrilaterals & Polygons'],
  'Mensuration 2D & 3D': ['3D: Prism, Pyramid & Cylinders', '3D: Cones, Spheres & Frustum', '2D: Areas & Perimeters'],
};

const CHAPTER_COUNT_MAP = new Map<string, number>(PYQ_2025_26_COUNT_MAP);
const CGL_PYQ_COUNT_MAP = new Map<string, number>(ADITYA_CHAPTERS.map((c) => [c.topic, c.count]));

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

export function formatShortDate(isoDate: string, includeYear = false): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    ...(includeYear ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  });
}

export type ChapterStatus = 'mastered' | 'overdue' | 'due_today' | 'active' | 'upcoming';

export interface PlannedChapter {
  order: number;
  phase: number;
  topic: string;
  totalQs: number;
  solvedQs: number;
  remainingQs: number;
  pct: number;
  /** Secondary chip: separate older CGL PYQ book count (never mixed into 25-26 PYQ roadmap). */
  cglPyqTotal: number;
  cglPyqSolved: number;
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
  /** True strictly on the specified test date (`todayStr === endDate`). */
  isTestDay: boolean;
  /** True once the scheduled test date has passed (`todayStr > endDate`). */
  isPastDate: boolean;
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
  /** Separate older CGL PYQ book totals (never mixed into 25-26 PYQ roadmap). */
  totalCglPyqQs: number;
  totalCglPyqSolvedQs: number;
  totalChapters: number;
  masteredCount: number;
  projectedFinishDate: string;
  baselineFinishDate: string;
  daysSavedByProgress: number;
  autoShiftedDays: number;
  /** >0 when today is before `config.startDate` (1 = starts tomorrow). */
  startsInDays: number;
  /** Exact 25-26 PYQ questions solved today (IST). */
  todaySolvedQs: number;
  /** Positive when today's solved Qs exceeded `spec.qsPerDay`. */
  todaySurplusQs: number;
  /** Remaining Qs left to hit today's `spec.qsPerDay` target (0 if before start or already hit). */
  todayRemainingQs: number;
  totalDays: number;
  totalWeeks: number;
  examMarginDays: number;
  phases: PlannedPhase[];
  allChapters: PlannedChapter[];
  weeklyCheckpoints: WeeklyCheckpoint[];
  activeChapter: PlannedChapter | null;
  /** Populated ONLY on the exact scheduled test date when not yet completed. */
  currentWeeklyDue: WeeklyCheckpoint | null;
  /** Next scheduled weekly test date (for display only — not startable early). */
  nextUpcomingWeekly: WeeklyCheckpoint | null;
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

export function buildDefaultQuantPlan(): QuantPlanConfig {
  return { startDate: DEFAULT_PLAN_START_DATE, pace: 'standard' };
}

/** Computes fixed calendar deadlines, weekly checkpoints, boss tests, rank, and pace telemetry. */
export function computeQuantPlan(opts: {
  config?: QuantPlanConfig | null;
  todayStr: string;
  targetExamDate: string;
  streak: number;
  solvedById: Record<string, SolvedRecord>;
  /** Canonical `id -> topic` map from live `pyq_2025_26.json` (ignores orphaned/deleted IDs). */
  validPyqTopicById?: Map<string, string> | null;
  patternStats: LegacyCompatibleState['patternStats'];
  mockHistory: LegacyCompatibleState['mockHistory'];
}): ComputedQuantPlan {
  const config: QuantPlanConfig = {
    startDate: opts.config?.startDate && /^\d{4}-\d{2}-\d{2}$/.test(opts.config.startDate)
      ? opts.config.startDate
      : DEFAULT_PLAN_START_DATE,
    pace: opts.config?.pace && PACE_SPECS[opts.config.pace] ? opts.config.pace : 'standard',
    chapterDays: opts.config?.chapterDays && typeof opts.config.chapterDays === 'object'
      ? opts.config.chapterDays
      : undefined,
  };
  const spec = PACE_SPECS[config.pace];

  // Active roadmap tracks standalone 25-26 PYQ pack (2,479 unique Qs across 26 chapters).
  // Also track CGL PYQ book (6,680 Qs) separately per chapter as a secondary chip.
  const solvedMap = new Map<string, number>();
  const cglPyqSolvedMap = new Map<string, number>();
  let todaySolvedQs = 0;
  const validTopicById = opts.validPyqTopicById ?? getCachedPyq202526TopicMap();
  for (const [id, rec] of Object.entries(opts.solvedById ?? {})) {
    if (!rec?.subject || !rec?.topic) continue;
    if (mapMockSubjectToPractice(rec.subject) !== 'Quant') continue;
    const ch = mapMockTopicToChapter('Quant', rec.topic);
    if (id.startsWith('pin_')) continue;
    if (id.startsWith('PYQ2526-')) {
      // Only count IDs that currently exist in `pyq_2025_26.json` under their canonical chapter.
      // Prevents orphaned/replaced old IDs from inflating Algebra past 120/139 into Trigonometry.
      if (validTopicById) {
        const canonicalTopic = validTopicById.get(id);
        if (!canonicalTopic) continue;
        solvedMap.set(canonicalTopic, (solvedMap.get(canonicalTopic) ?? 0) + 1);
      } else {
        solvedMap.set(ch, (solvedMap.get(ch) ?? 0) + 1);
      }
      const ts = Number(rec.ts);
      if (Number.isFinite(ts) && ts > 0) {
        const istDate = new Date(ts + 5.5 * 3600_000).toISOString().slice(0, 10);
        if (istDate === opts.todayStr) todaySolvedQs += 1;
      }
      continue;
    }
    cglPyqSolvedMap.set(ch, (cglPyqSolvedMap.get(ch) ?? 0) + 1);
  }

  // Starts-in countdown when user hasn't reached `config.startDate` yet (early Qs pull deadlines forward!).
  const startsInDays = Math.max(0, diffDaysIso(opts.todayStr, config.startDate));
  // Live anchor: waits on `config.startDate` before start, or shifts to `todayStr` once active.
  // If user already hit/exceeded today's daily quota, start remaining Q budget cleanly from tomorrow so extra work shrinks deadlines immediately!
  const todayHitQuota = opts.todayStr >= config.startDate && todaySolvedQs >= spec.qsPerDay;
  const anchor =
    opts.todayStr < config.startDate
      ? config.startDate
      : todayHitQuota
        ? addDaysIso(opts.todayStr, 1)
        : opts.todayStr;

  // Continuous Q-budget baseline (packs small chapters onto shared days — zero wasted half-empty days!).
  let baseDayCursor = 0;
  let baseQsInDay = 0;
  for (const bp of QUANT_PHASES) {
    for (const topic of bp.chapters) {
      const count = CHAPTER_COUNT_MAP.get(topic) ?? 20;
      const rawCustom = Number(config.chapterDays?.[topic]);
      const isCustom = Number.isFinite(rawCustom) && rawCustom >= 1 && rawCustom <= 30;
      if (isCustom) {
        if (baseQsInDay > 0) { baseDayCursor += 1; baseQsInDay = 0; }
        baseDayCursor += Math.round(rawCustom);
      } else {
        baseQsInDay += count;
        while (baseQsInDay >= spec.qsPerDay) {
          baseDayCursor += 1;
          baseQsInDay -= spec.qsPerDay;
        }
      }
    }
    if (baseQsInDay > 0) { baseDayCursor += 1; baseQsInDay = 0; }
    baseDayCursor += spec.bufferDaysPerPhase;
  }
  const baselineDays = Math.max(1, baseDayCursor);
  const baselineFinishDate = addDaysIso(config.startDate, Math.max(0, baselineDays - 1));

  // If user is mid-day on an active day with partial progress, today's remaining budget shrinks by `todaySolvedQs`.
  const isPartialActiveToday = opts.todayStr >= config.startDate && todaySolvedQs > 0 && todaySolvedQs < spec.qsPerDay;
  let liveDayCursor = 0;
  let liveQsUsedInDay = isPartialActiveToday ? todaySolvedQs : 0;
  let order = 0;
  let totalQs = 0;
  let totalSolvedQs = 0;
  let lastActiveDayIdx = -1;
  let foundActiveChapter = false;
  const phases: PlannedPhase[] = [];
  const allChapters: PlannedChapter[] = [];

  for (const bp of QUANT_PHASES) {
    const phaseStartIdx = liveDayCursor;
    const chapters: PlannedChapter[] = [];
    let phaseQs = 0;
    let phaseSolved = 0;
    let phaseMastered = 0;
    let phaseHasRemaining = false;

    for (const topic of bp.chapters) {
      order += 1;
      const count = CHAPTER_COUNT_MAP.get(topic) ?? 20;
      const solved = Math.min(solvedMap.get(topic) ?? 0, count);
      const cglPyqTotal = CGL_PYQ_COUNT_MAP.get(topic) ?? 0;
      const cglPyqSolved = Math.min(cglPyqSolvedMap.get(topic) ?? 0, cglPyqTotal);
      const pct = Math.min(100, Math.round((solved / Math.max(1, count)) * 100));
      const autoMastered = count > 0 && solved >= count;
      // Chapters are strictly auto-marked mastered from solved question count (never manually ticked).
      const manualMastered = false;
      const isMastered = autoMastered;
      const remainingQs = isMastered ? 0 : Math.max(0, count - solved);
      const rawCustom = Number(config.chapterDays?.[topic]);
      const isCustomDays = Number.isFinite(rawCustom) && rawCustom >= 1 && rawCustom <= 30;

      const recommendedDays = isMastered ? 0 : Math.max(1, Math.ceil(remainingQs / spec.qsPerDay));
      let chStartIdx = liveDayCursor;
      let chEndIdx = liveDayCursor;
      let daysAllocated = 0;

      if (!isMastered) {
        phaseHasRemaining = true;
        if (isCustomDays) {
          if (liveQsUsedInDay > 0) { liveDayCursor += 1; liveQsUsedInDay = 0; }
          const span = Math.round(rawCustom);
          chStartIdx = liveDayCursor;
          chEndIdx = liveDayCursor + span - 1;
          liveDayCursor = chEndIdx + 1;
          daysAllocated = span;
        } else {
          // Continuous packing: shares day cleanly with preceding tiny chapter (e.g. Algebra 56 + Trig 44 = Day 1!).
          chStartIdx = liveDayCursor;
          let rem = remainingQs;
          while (rem > 0) {
            const avail = Math.max(1, spec.qsPerDay - liveQsUsedInDay);
            if (rem <= avail) {
              liveQsUsedInDay += rem;
              chEndIdx = liveDayCursor;
              rem = 0;
              if (liveQsUsedInDay >= spec.qsPerDay) {
                liveDayCursor += 1;
                liveQsUsedInDay = 0;
              }
            } else {
              rem -= avail;
              liveDayCursor += 1;
              liveQsUsedInDay = 0;
            }
          }
          daysAllocated = Math.max(1, chEndIdx - chStartIdx + 1);
        }
        lastActiveDayIdx = Math.max(lastActiveDayIdx, chEndIdx);
      }

      const startDate = addDaysIso(anchor, chStartIdx);
      const deadlineDate = addDaysIso(anchor, chEndIdx);
      const qsPerDayForChapter = isMastered
        ? 0
        : isCustomDays
          ? Math.max(1, Math.ceil(remainingQs / Math.max(1, daysAllocated)))
          : Math.min(remainingQs, spec.qsPerDay);

      const isActiveSlot = !isMastered && !foundActiveChapter;
      if (isActiveSlot) foundActiveChapter = true;
      const daysRemaining = isMastered ? 0 : diffDaysIso(opts.todayStr, deadlineDate);
      const status: ChapterStatus = isMastered
        ? 'mastered'
        : !isActiveSlot
          ? 'upcoming'
          : daysRemaining < 0
            ? 'overdue'
            : daysRemaining === 0
              ? 'due_today'
              : 'active';

      const { lastTestedDate, bestPct } = getLastTestedInfo(opts.mockHistory, 'Quant', topic);
      const seenTypeCount = getSeenTypeStats(opts.mockHistory, 'Quant', topic).size;

      const chObj: PlannedChapter = {
        order,
        phase: bp.phase,
        topic,
        totalQs: count,
        solvedQs: solved,
        remainingQs,
        pct,
        cglPyqTotal,
        cglPyqSolved,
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

    // Flush partial day cleanly at tier boundary so each Tier Boss sits on its own clean end date.
    const phaseBuffer = phaseHasRemaining ? spec.bufferDaysPerPhase : 0;
    let phaseEndIdx = phaseStartIdx;
    if (phaseHasRemaining) {
      if (liveQsUsedInDay > 0) { liveDayCursor += 1; liveQsUsedInDay = 0; }
      phaseEndIdx = Math.max(phaseStartIdx, liveDayCursor - 1) + phaseBuffer;
      liveDayCursor = phaseEndIdx + 1;
      lastActiveDayIdx = Math.max(lastActiveDayIdx, phaseEndIdx);
    }
    const phaseStart = addDaysIso(anchor, phaseStartIdx);
    const phaseEnd = addDaysIso(anchor, phaseEndIdx);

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
      bufferDays: phaseBuffer,
      bossTestIdPrefix,
      bossTestedDate: boss.lastDate,
      bossBestPct: boss.bestPct,
      chapters,
    });

    totalQs += phaseQs;
    totalSolvedQs += phaseSolved;
  }

  const allMasteredNow = allChapters.every((c) => c.isMastered);
  const liveUnmasteredDays = allMasteredNow ? 0 : Math.max(1, lastActiveDayIdx + 1);
  const projectedFinishDate = allMasteredNow ? anchor : addDaysIso(anchor, Math.max(0, lastActiveDayIdx));
  const totalDays = liveUnmasteredDays;
  const totalWeeks = Math.max(1, Math.ceil(Math.max(1, totalDays) / 7));
  const examMarginDays = diffDaysIso(projectedFinishDate, opts.targetExamDate);
  const daysSavedByProgress = Math.max(0, baselineDays - liveUnmasteredDays);
  const autoShiftedDays = allMasteredNow || startsInDays > 0 ? 0 : Math.max(0, diffDaysIso(config.startDate, opts.todayStr));
  const todaySurplusQs = Math.max(0, todaySolvedQs - spec.qsPerDay);
  const todayRemainingQs = startsInDays > 0 ? 0 : Math.max(0, spec.qsPerDay - todaySolvedQs);

  // Weekly checkpoint test dates stay FIXED to `config.startDate` so tests unlock strictly on their specified date
  const weeklyCount = Math.max(1, Math.ceil(Math.max(1, diffDaysIso(config.startDate, projectedFinishDate) + 1) / 7));
  const weeklyCheckpoints: WeeklyCheckpoint[] = [];
  for (let w = 1; w <= weeklyCount; w++) {
    const wStart = addDaysIso(config.startDate, (w - 1) * 7);
    const wEnd = addDaysIso(wStart, 6);
    const touched = allChapters
      .filter((c) => !c.isMastered && c.startDate <= wEnd && c.deadlineDate >= wStart)
      .map((c) => c.topic);
    const fallbackPool = allChapters.filter((c) => !c.isMastered);
    const chapters =
      touched.length > 0
        ? touched
        : fallbackPool.length > 0
          ? [fallbackPool[Math.min(fallbackPool.length - 1, w - 1)].topic]
          : [allChapters[0].topic];
    const testIdPrefix = `WKTST-QUANT-W${w}`;
    const info = getBestAttemptForPrefix(opts.mockHistory, testIdPrefix);
    const isCurrent = opts.todayStr >= wStart && opts.todayStr <= wEnd;
    const isTestDay = opts.todayStr === wEnd;
    const isPastDate = opts.todayStr > wEnd;
    const isDue = !info.lastDate && isTestDay;
    weeklyCheckpoints.push({
      week: w,
      startDate: wStart,
      endDate: wEnd,
      chapters,
      testIdPrefix,
      doneDate: info.lastDate,
      bestPct: info.bestPct,
      isCurrent,
      isTestDay,
      isPastDate,
      isDue,
    });
  }

  const masteredCount = allChapters.filter((c) => c.isMastered).length;
  const activeChapter = allChapters.find((c) => !c.isMastered) ?? null;

  // Weekly test unlocks STRICTLY on its specified date (`todayStr === w.endDate`)
  const currentWeeklyDue =
    weeklyCheckpoints.find((w) => !w.doneDate && w.isTestDay) ?? null;
  const nextUpcomingWeekly =
    weeklyCheckpoints.find((w) => !w.doneDate && w.endDate >= opts.todayStr) ?? null;

  const completedWeeklyCount = weeklyCheckpoints.filter((w) => Boolean(w.doneDate)).length;
  const completedBossCount = phases.filter((p) => Boolean(p.bossTestedDate)).length;
  const customDaysCount = allChapters.filter((c) => c.isCustomDays).length;

  // Pace delta compares live projected finish vs static baseline (+ ahead / - auto-shifted forward)
  const paceDeltaDays = allMasteredNow ? baselineDays : diffDaysIso(projectedFinishDate, baselineFinishDate);

  const overdueDays = autoShiftedDays;
  const catchUpBonusQs =
    overdueDays >= 2 && activeChapter
      ? Math.max(15, Math.ceil((overdueDays * spec.qsPerDay * 0.45) / 3))
      : 0;

  const totalRemainingAllQs = allChapters.reduce((sum, c) => sum + c.remainingQs, 0);
  const dailyMissionQs = allMasteredNow
    ? 0
    : startsInDays > 0
      ? Math.min(totalRemainingAllQs, spec.qsPerDay)
      : Math.min(totalRemainingAllQs, todayRemainingQs > 0 ? todayRemainingQs : spec.qsPerDay);

  let rank: RankTier = RANK_TIERS[0];
  for (const r of RANK_TIERS) {
    if (masteredCount >= r.minMastered) rank = r;
  }

  const t1Done = Boolean(phases[0] && phases[0].masteredCount === phases[0].chapters.length);
  const t2Done = Boolean(phases[1] && phases[1].masteredCount === phases[1].chapters.length);
  const t3Done = Boolean(phases[2] && phases[2].masteredCount === phases[2].chapters.length);
  const badges: MilestoneBadge[] = [
    { id: 'first', title: 'First Chapter', hint: 'Master 1 chapter', unlocked: masteredCount >= 1 },
    { id: 'wk1', title: 'Week 1 Survivor', hint: 'Complete 1 weekly test', unlocked: completedWeeklyCount >= 1 },
    { id: 'tier1', title: 'Tier 1 Core', hint: 'Complete Tier 1 (Geo, Mens, Trig, Algebra)', unlocked: t1Done },
    { id: 'tier2', title: 'Tier 2 Arithmetic', hint: 'Complete Tier 2 (High-ROI Arithmetic & NS)', unlocked: t2Done },
    { id: 'tier3', title: 'Tier 3 Finishers', hint: 'Complete Tier 3 (Quick Finishers)', unlocked: t3Done },
    { id: 'boss1', title: 'Tier Boss Cleared', hint: 'Pass 1 Tier Boss test', unlocked: completedBossCount >= 1 },
    { id: 'streak7', title: '7-Day Rhythm', hint: 'Hit a 7-day streak', unlocked: opts.streak >= 7 },
    { id: 'finish', title: 'Quant Finisher', hint: 'Master all 26 chapters', unlocked: masteredCount >= allChapters.length },
  ];

  const totalCglPyqQs = allChapters.reduce((sum, c) => sum + c.cglPyqTotal, 0);
  const totalCglPyqSolvedQs = allChapters.reduce((sum, c) => sum + c.cglPyqSolved, 0);

  return {
    config,
    spec,
    totalQs,
    totalSolvedQs,
    totalCglPyqQs,
    totalCglPyqSolvedQs,
    totalChapters: allChapters.length,
    masteredCount,
    projectedFinishDate,
    baselineFinishDate,
    daysSavedByProgress,
    autoShiftedDays,
    startsInDays,
    todaySolvedQs,
    todaySurplusQs,
    todayRemainingQs,
    totalDays,
    totalWeeks,
    examMarginDays,
    phases,
    allChapters,
    weeklyCheckpoints,
    activeChapter,
    currentWeeklyDue,
    nextUpcomingWeekly,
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
  const mins = opts.mins ?? 15;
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

  // 1b. Standalone 25-26 PYQ pack (primary active roadmap bank)
  try {
    const p2526 = await loadPyq202526Bank();
    for (const rq of p2526.questions) {
      if (!targetSet.has(rq.topic.toLowerCase())) continue;
      pushUnique(
        {
          id: rq.id,
          subject: 'Quant',
          topic: rq.topic,
          subTopic: rq.shift || `${rq.year}`,
          q: rq.q,
          opts: rq.opts,
          ans: rq.ans,
          sol: rq.sol || '',
        },
        rq.topic
      );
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
