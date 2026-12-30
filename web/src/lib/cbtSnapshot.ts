import type { BuiltMockPaper } from '@/lib/mockBuilder';

export const ACTIVE_CBT_SAVE_KEY = 'cgl_v2_active_cbt';

export interface SavedCbtSnapshot {
  paper: BuiltMockPaper;
  secIdx: number;
  qIdx: number;
  timeLeft: number;
  answers: Array<Array<number | null>>;
  visited: Array<boolean[]>;
  marked: Array<boolean[]>;
  timeSpent: number[][];
  savedAt: number;
}
