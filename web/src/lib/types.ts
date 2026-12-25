export type ThemeMode = 'dark' | 'light' | 'sepia';
export type TierMode = 'T1' | 'T2';
export type DailyMode = 'FULL' | 'QUANT' | 'REASONING';
export type DailyHours = 2 | 4 | 6;

export interface LegacyCompatibleState {
  theme: ThemeMode;
  tierMode: TierMode;
  hunterName: string;
  streak: number;
  totalSolved: number;
  totalCorrect: number;
  totalTimeSec: number;
  todaySolvedDate: string;
  todaySolvedCount: number;
  projectedTier2: number;
  targetExamDate: string;
  shadows: Array<{
    id: string;
    level: number;
    nextReviewTs?: number;
    q?: string;
    opts?: string[];
    ans?: number;
    sol?: string;
    subject?: string;
    pattern?: string;
    createdTs?: number;
  }>;
  solvedById?: Record<string, { ok: boolean | number; ts: number; sec?: number; subject?: string; topic?: string; pid?: string }>;
  starredIds?: string[];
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
  }>;
  patternStats: Record<string, { mastered?: boolean }>;
  owsProgress?: Record<string, { due?: string; box?: number; reps?: number }>;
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
          mode: 'QUANT',
          tier: 'T2',
          title: 'Daily Quant Sectional (Tier-2)',
          shortLabel: 'Daily Quant',
          totalQs: 30,
          mins: 30,
          pos: 3,
          neg: 1,
          maxScore: 90,
          subtitle: '30 Qs · 30m · +3/−1 · Official SSC CGL Tier-2 Pattern',
        }
      : {
          mode: 'QUANT',
          tier: 'T1',
          title: 'Daily Quant Sectional (Tier-1)',
          shortLabel: 'Daily Quant',
          totalQs: 25,
          mins: 15,
          pos: 2,
          neg: 0.5,
          maxScore: 50,
          subtitle: '25 Qs · 15m · +2/−0.50 · Official SSC CGL Tier-1 Section Timing',
        };
  }
  if (mode === 'REASONING') {
    return isT2
      ? {
          mode: 'REASONING',
          tier: 'T2',
          title: 'Daily Reasoning Sectional (Tier-2)',
          shortLabel: 'Daily Reasoning',
          totalQs: 30,
          mins: 30,
          pos: 3,
          neg: 1,
          maxScore: 90,
          subtitle: '30 Qs · 30m · +3/−1 · Official SSC CGL Tier-2 Pattern',
        }
      : {
          mode: 'REASONING',
          tier: 'T1',
          title: 'Daily Reasoning Sectional (Tier-1)',
          shortLabel: 'Daily Reasoning',
          totalQs: 25,
          mins: 15,
          pos: 2,
          neg: 0.5,
          maxScore: 50,
          subtitle: '25 Qs · 15m · +2/−0.50 · Official SSC CGL Tier-1 Section Timing',
        };
  }
  return isT2
    ? {
        mode: 'FULL',
        tier: 'T2',
        title: 'Daily Full Mock (Tier-2)',
        shortLabel: 'Full Mock',
        totalQs: 150,
        mins: 135,
        pos: 3,
        neg: 1,
        maxScore: 450,
        subtitle: '150 Qs · 30+30+40+20+15m · +3/−1 · Official SSC CGL Tier-2 Pattern',
      }
    : {
        mode: 'FULL',
        tier: 'T1',
        title: 'Daily Full Mock (Tier-1)',
        shortLabel: 'Full Mock',
        totalQs: 100,
        mins: 60,
        pos: 2,
        neg: 0.5,
        maxScore: 200,
        subtitle: '100 Qs · 4×15m · +2/−0.50 · Official SSC CGL Tier-1 Pattern',
      };
}
