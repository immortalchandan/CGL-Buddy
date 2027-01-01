export type ThemeMode = 'dark' | 'light' | 'sepia';
export type TierMode = 'T1' | 'T2';
export type DailyMode = 'FULL' | 'QUANT' | 'REASONING';
export type DailyHours = 2 | 4 | 6;
export type MistakeTag = 'Silly' | 'Formula' | 'Concept' | 'Time';

export interface ChapterResumeState {
  subject: 'Quant' | 'Reasoning' | 'English' | 'GS' | 'Computer';
  quantBook?: 'aditya' | 'pinnacle' | 'pyq2526';
  topic: string;
  pattern?: string;
  lastQNum?: number;
  updatedAt: number;
}

export interface ShadowEntry {
  id: string;
  level: number;
  nextReviewTs?: number;
  q?: string;
  opts?: string[];
  ans?: number;
  sol?: string;
  shortcut?: string;
  subject?: string;
  pattern?: string;
  subTopic?: string;
  targetSec?: number;
  passTag?: string;
  createdTs?: number;
  mistakeTag?: MistakeTag;
  fixStreak?: number;
  prevSec?: number;
  lastSec?: number;
}

export interface SolvedRecord {
  ok: boolean | number;
  ts: number;
  sec?: number;
  subject?: string;
  topic?: string;
  pid?: string;
  needFix?: boolean;
  fixStreak?: number;
  mistakeTag?: MistakeTag;
}

export interface StarredSnapshot {
  id: string;
  subject: string;
  topic: string;
  year?: number | string;
  q: string;
  img?: string;
  opts: string[];
  ans: number;
  sol?: string;
  shortcut?: string;
}

export type QuantPlanPace = 'sprint' | 'standard' | 'steady';

export interface QuantPlanConfig {
  startDate: string; // YYYY-MM-DD (IST)
  pace: QuantPlanPace;
  /** Optional user-fixed day count overrides per chapter topic (1..30). */
  chapterDays?: Record<string, number>;
}

export type GsPlanPace = 'steady' | 'balanced' | 'sprint';

export interface GsChapterProgress {
  done?: boolean;
  doneAt?: number; // epoch ms when first marked read
  /** For long Static GK chapters split into 2-3 page daily bites, tracks pages already read (0..pages). */
  pagesRead?: number;
  box?: 1 | 2 | 3 | 4 | 5;
  dueDate?: string; // YYYY-MM-DD (IST)
  reviews?: number;
  note?: string; // 3-line memory hook (max 280 chars)
  updatedAt?: number;
}

export interface GsV2EpisodeProgress {
  completed: boolean;
  recallStage: 0 | 1 | 2 | 3 | 4; // Day 0 -> 1 -> 3 -> 7 -> 21+
  nextReviewAt?: number; // epoch ms
  xpEarned: number;
  updatedAt: number;
}

export interface GsV2RevengeItem {
  episodeId: string;
  cardId: string;
  streakToClear: number; // clears at 2 in a row
  addedAt: number;
}

export interface GsV2CardReport {
  id: string;
  episodeId: string;
  cardId: string;
  reason: string;
  notes?: string;
  createdAt: number;
}

export interface GsV2CardSrs {
  box: 0 | 1 | 2 | 3 | 4; // Silent speed-based mastery box
  nextAt: number; // epoch ms
  lastAt: number; // epoch ms
  lastMs: number; // last response time ms
  wrongCount: number;
  trap?: boolean; // Hypercorrection: answered wrong while marked "Sure"
}

export interface GsV2State {
  lang: 'en' | 'hi';
  xp: number;
  episodes: Record<string, GsV2EpisodeProgress>;
  revengeQueue: Record<string, GsV2RevengeItem>; // key = `${episodeId}::${cardId}`
  /** Tombstones (`episodeId::cardId` -> cleared epoch ms) preventing cleared cards from resurrecting across devices. */
  revengeClearedAt?: Record<string, number>;
  reports?: GsV2CardReport[];
  cardSrs?: Record<string, GsV2CardSrs>; // key = `${episodeId}::${cardId}`
  dailyCardsDate?: string; // IST YYYY-MM-DD
  dailyCardsCount?: number;
  trapsClearedToday?: number;
  updatedAt?: number;
}

export interface GsPlanConfig {
  startDate: string; // YYYY-MM-DD (IST)
  pace: GsPlanPace;
  chapters: Record<string, GsChapterProgress>;
}

export type AccentMode = 'indigo' | 'emerald' | 'slate';

export interface FavoriteFriend {
  userId: string;
  name: string;
  addedAt: number;
}

export interface CustomRotationState {
  /** Question ID -> last shown epoch ms (capped to 1,500 newest). */
  qLastSeen: Record<string, number>;
  /** Normalized `subject::topic::bookPattern` -> last shown epoch ms (capped to 500 newest). */
  typeLastSeen: Record<string, number>;
}

export interface TypeSrsEntry {
  key: string;
  subject: 'Quant' | 'Reasoning' | 'English' | 'GS' | 'Computer';
  chapter: string;
  pattern: string;
  box: 1 | 2 | 3 | 4 | 5;
  dueDate: string; // YYYY-MM-DD (IST)
  reps: number;
  correctCount: number;
  wrongCount: number;
  slowCount: number;
  avgSec: number;
  lastSec: number;
  lastResult: 'fast' | 'ok' | 'slow' | 'wrong' | 'skipped' | 'seed';
  lastUpdated: number;
}

export interface ArchivedMockReport {
  savedAt: number;
  paper: {
    id: string;
    title: string;
    tier: TierMode;
    pos: number;
    neg: number;
    maxScore: number;
    shiftTier?: 'Easy' | 'Moderate' | 'Hard';
    dailyMeta?: { date: string; mode: DailyMode; tier: TierMode; weekId: string };
    sections: Array<{
      name: string;
      subject: string;
      mins: number;
      questions: Array<Record<string, unknown>>;
    }>;
  };
  items: Array<{
    sectionName: string;
    subject: string;
    question: Record<string, unknown>;
    userAns: number | null;
    timeSpent: number;
  }>;
  rawScore: number;
  maxScore: number;
  correct: number;
  wrong: number;
  skipped: number;
  accuracy: number;
  avgSec: number;
  sectionSummaries: Array<{
    name: string;
    subject: string;
    correct: number;
    wrong: number;
    skipped: number;
    total: number;
  }>;
}

export interface ConceptsProgressState {
  revisedSubKeys: string[];
  bookmarkedIds: number[];
  masteredFcIds: string[];
  lastChapterId?: number;
  updatedAt: number;
}

export type QuantReportReason =
  | 'Wrong answer'
  | 'Visual / math glitch'
  | 'Missing data / figure'
  | 'Wrong chapter'
  | 'Duplicate'
  | 'Typo / unclear';

export interface QuantQuestionReport {
  id: string;
  questionId: string;
  book?: 'pyq2526' | 'pinnacle' | 'aditya' | 'mock';
  subject: string;
  topic: string;
  year?: number | string;
  shift?: string;
  q: string;
  img?: string;
  opts: string[];
  ans: number;
  sol?: string;
  reason: QuantReportReason;
  notes?: string;
  createdAt: number;
  status: 'open' | 'fixed';
}

export interface LegacyCompatibleState {
  theme: ThemeMode;
  accent?: AccentMode;
  tierMode: TierMode;
  dailyHours?: DailyHours;
  balancedPlan?: boolean;
  tipDismissed?: boolean;
  hunterName: string;
  streak: number;
  streakFreezeCount?: number;
  totalSolved: number;
  totalCorrect: number;
  totalTimeSec: number;
  todaySolvedDate: string;
  todaySolvedCount: number;
  projectedTier2: number;
  targetExamDate: string;
  targetTier2Cutoff?: number;
  quantBook?: 'aditya' | 'pinnacle' | 'pyq2526';
  quantPlan?: QuantPlanConfig;
  gsPlan?: GsPlanConfig;
  gsV2?: GsV2State;
  gsResetEpoch?: string;
  chapterResume?: ChapterResumeState | null;
  conceptsProgress?: ConceptsProgressState | null;
  dailyActivity?: Record<string, number>;
  focusedMinutesByDate?: Record<string, number>;
  questionNotes?: Record<string, string>;
  flaggedIds?: string[];
  pinnedFormulas?: string[];
  speedBests?: Record<string, number>;
  mockReports?: Record<string, ArchivedMockReport>;
  customRotation?: CustomRotationState;
  typeSrs?: Record<string, TypeSrsEntry>;
  favoriteFriends?: FavoriteFriend[];
  removedFriends?: Record<string, number>;
  quantReports?: QuantQuestionReport[];
  _updatedAt?: number;
  shadows: ShadowEntry[];
  solvedById?: Record<string, SolvedRecord>;
  starredIds?: string[];
  starredMap?: Record<string, StarredSnapshot>;
  mockHistory: Array<{
    id?: string;
    date?: string;
    rawScore?: number;
    maxScore?: number;
    accuracy?: number;
    avgSec?: number;
    correct?: number;
    wrong?: number;
    skipped?: number;
    tier?: TierMode;
    title?: string;
    sections?: Array<{
      name: string;
      subject: string;
      correct: number;
      wrong: number;
      skipped: number;
      total: number;
    }>;
    topicStats?: Array<{
      subject: string;
      topic: string;
      subTopic?: string;
      right: number;
      wrong: number;
      skipped: number;
      sec: number;
    }>;
  }>;
  patternStats: Record<string, { mastered?: boolean }>;
  owsProgress?: Record<string, { due?: string; box?: number; reps?: number; lastDate?: string }>;
  gymBestQpm?: number;
}

export interface LeaderboardRow {
  user_id: string | null;
  display_name: string;
  score: number;
  max_score: number;
  accuracy: number;
  avg_sec: number;
  format: string;
  created_at: string;
}

export interface DailyPaperSpec {
  mode: DailyMode;
  tier: TierMode;
  title: string;
  shortLabel: string;
  totalQs: number;
  mins: number;
  pos: number;
  neg: number;
  maxScore: number;
  subtitle: string;
}

export function getIstDateStr(offsetDays = 0): string {
  const ist = new Date(Date.now() + 19800000 + offsetDays * 86400000);
  return ist.toISOString().slice(0, 10);
}

export function getPaperSpec(mode: DailyMode, tier: TierMode): DailyPaperSpec {
  const isT2 = tier === 'T2';
  if (mode === 'QUANT') {
    return isT2
      ? {
          mode,
          tier,
          title: 'Daily Tier-2 Quant',
          shortLabel: 'Quant',
          totalQs: 30,
          mins: 30,
          pos: 3,
          neg: 1,
          maxScore: 90,
          subtitle: '30 Qs · 30 min · +3 / −1',
        }
      : {
          mode,
          tier,
          title: 'Daily Tier-1 Quant',
          shortLabel: 'Quant',
          totalQs: 25,
          mins: 15,
          pos: 2,
          neg: 0.5,
          maxScore: 50,
          subtitle: '25 Qs · 15 min · +2 / −0.5',
        };
  }
  if (mode === 'REASONING') {
    return isT2
      ? {
          mode,
          tier,
          title: 'Daily Tier-2 Reasoning',
          shortLabel: 'Reasoning',
          totalQs: 30,
          mins: 30,
          pos: 3,
          neg: 1,
          maxScore: 90,
          subtitle: '30 Qs · 30 min · +3 / −1',
        }
      : {
          mode,
          tier,
          title: 'Daily Tier-1 Reasoning',
          shortLabel: 'Reasoning',
          totalQs: 25,
          mins: 15,
          pos: 2,
          neg: 0.5,
          maxScore: 50,
          subtitle: '25 Qs · 15 min · +2 / −0.5',
        };
  }
  return isT2
    ? {
        mode,
        tier,
        title: 'Daily Tier-2 Full Mock',
        shortLabel: 'Full Mock',
        totalQs: 150,
        mins: 135,
        pos: 3,
        neg: 1,
        maxScore: 390,
        subtitle: '130 Merit + 20 Comp Qs · Official Tier-2 timing · +3 / −1',
      }
    : {
        mode,
        tier,
        title: 'Daily Tier-1 Full Mock',
        shortLabel: 'Full Mock',
        totalQs: 100,
        mins: 60,
        pos: 2,
        neg: 0.5,
        maxScore: 200,
        subtitle: '100 Qs · 4×15 min sectional locks · +2 / −0.5',
      };
}
