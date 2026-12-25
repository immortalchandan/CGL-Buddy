import { create } from 'zustand';
import {
  type DailyHours,
  type LegacyCompatibleState,
  type ThemeMode,
  type TierMode,
  getIstDateStr,
} from '@/lib/types';

const LEGACY_STORAGE_KEY = 'arise_cgl_system_v3_state';
const HRS_KEY = 'cgl_buddy_daily_hours_v135';
const TIP_KEY = 'cgl_v139_tip_dismissed';

const DEFAULT_STATE: LegacyCompatibleState = {
  theme: 'dark',
  tierMode: 'T1',
  hunterName: 'Aspirant',
  streak: 1,
  totalSolved: 0,
  totalCorrect: 0,
  totalTimeSec: 0,
  todaySolvedDate: getIstDateStr(),
  todaySolvedCount: 0,
  projectedTier2: 0,
  targetExamDate: '2027-09-15',
  shadows: [],
  solvedById: {},
  starredIds: [],
  mockHistory: [],
  patternStats: {},
  owsProgress: {},
  gymBestQpm: 0,
};

function readLegacyState(): LegacyCompatibleState {
  try {
    const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STATE };
    const parsed = JSON.parse(raw) as Partial<LegacyCompatibleState>;
    const merged: LegacyCompatibleState = {
      ...DEFAULT_STATE,
      ...parsed,
      shadows: Array.isArray(parsed.shadows) ? parsed.shadows : [],
      solvedById: parsed.solvedById && typeof parsed.solvedById === 'object' ? parsed.solvedById : {},
      starredIds: Array.isArray(parsed.starredIds) ? parsed.starredIds : [],
      mockHistory: Array.isArray(parsed.mockHistory) ? parsed.mockHistory : [],
      patternStats: parsed.patternStats && typeof parsed.patternStats === 'object' ? parsed.patternStats : {},
      owsProgress: parsed.owsProgress && typeof parsed.owsProgress === 'object' ? parsed.owsProgress : {},
      gymBestQpm: Number(parsed.gymBestQpm || 0),
    };
    if (merged.targetExamDate === '2027-02-15') merged.targetExamDate = '2027-09-15';
    return merged;
  } catch {
    return { ...DEFAULT_STATE };
  }
}

function readDailyHours(): DailyHours {
  try {
    const h = Number(localStorage.getItem(HRS_KEY) || 4);
    if (h === 2 || h === 4 || h === 6) return h;
  } catch {
    // ignore
  }
  return 4;
}

function applyThemeToDom(theme: ThemeMode) {
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.style.backgroundColor =
    theme === 'light' ? '#f5f6f8' : theme === 'sepia' ? '#f4efe4' : '#0d1117';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', theme === 'light' ? '#f5f6f8' : theme === 'sepia' ? '#f4efe4' : '#0d1117');
  }
}

function writeLegacyPatch(patch: Partial<LegacyCompatibleState>) {
  try {
    const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
    const cur = raw ? JSON.parse(raw) : {};
    localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify({ ...cur, ...patch }));
  } catch {
    // ignore quota errors
  }
}

interface AuthSessionInfo {
  userId: string;
  email: string;
}

interface AppStore extends LegacyCompatibleState {
  dailyHours: DailyHours;
  tipDismissed: boolean;
  authOpen: boolean;
  usernamePromptOpen: boolean;
  session: AuthSessionInfo | null;
  setTheme: (theme: ThemeMode) => void;
  cycleTheme: () => void;
  setTierMode: (tier: TierMode) => void;
  setDailyHours: (hours: DailyHours) => void;
  setUsername: (name: string) => void;
  dismissTip: () => void;
  setAuthOpen: (open: boolean) => void;
  setUsernamePromptOpen: (open: boolean) => void;
  setSession: (session: AuthSessionInfo | null) => void;
  recordAnswer: (payload: {
    id: string;
    subject: string;
    topic: string;
    q: string;
    opts: string[];
    ans: number;
    sol: string;
    correct: boolean;
    sec: number;
  }) => void;
  toggleStarId: (id: string) => void;
  saveMockAttempt: (attempt: {
    id: string;
    title: string;
    tier: TierMode;
    rawScore: number;
    maxScore: number;
    accuracy: number;
    avgSec: number;
    correct: number;
    wrong: number;
    skipped: number;
    sections: Array<{
      name: string;
      subject: string;
      correct: number;
      wrong: number;
      skipped: number;
      total: number;
    }>;
    wrongQuestions: Array<{
      id: string;
      subject: string;
      topic: string;
      q: string;
      opts: string[];
      ans: number;
      sol: string;
    }>;
  }) => void;
  recordOwsReview: (wordId: string, rating: 'forgot' | 'hard' | 'good') => void;
  promoteShadow: (id: string) => void;
  removeShadow: (id: string) => void;
  setGymBestQpm: (qpm: number) => void;
}

const initial = readLegacyState();
applyThemeToDom(initial.theme);

export const useAppStore = create<AppStore>((set, get) => ({
  ...initial,
  dailyHours: readDailyHours(),
  tipDismissed: (() => {
    try {
      return localStorage.getItem(TIP_KEY) === '1';
    } catch {
      return false;
    }
  })(),
  authOpen: false,
  usernamePromptOpen: false,
  session: null,

  setTheme: (theme) => {
    applyThemeToDom(theme);
    try {
      localStorage.setItem('cgl_theme', theme);
    } catch {
      // ignore
    }
    writeLegacyPatch({ theme });
    set({ theme });
  },

  cycleTheme: () => {
    const cur = get().theme;
    const next: ThemeMode = cur === 'dark' ? 'light' : cur === 'light' ? 'sepia' : 'dark';
    get().setTheme(next);
  },

  setTierMode: (tierMode) => {
    writeLegacyPatch({ tierMode });
    set({ tierMode });
  },

  setDailyHours: (dailyHours) => {
    try {
      localStorage.setItem(HRS_KEY, String(dailyHours));
    } catch {
      // ignore
    }
    set({ dailyHours });
  },

  setUsername: (raw) => {
    const clean = raw.trim().slice(0, 24);
    if (clean.length < 2) return;
    writeLegacyPatch({ hunterName: clean });
    set({ hunterName: clean });
  },

  dismissTip: () => {
    try {
      localStorage.setItem(TIP_KEY, '1');
    } catch {
      // ignore
    }
    set({ tipDismissed: true });
  },

  setAuthOpen: (authOpen) => set({ authOpen }),
  setUsernamePromptOpen: (usernamePromptOpen) => set({ usernamePromptOpen }),
  setSession: (session) => set({ session }),

  recordAnswer: (p) => {
    const st = get();
    const today = getIstDateStr();
    const now = Date.now();
    const nextSolved = st.totalSolved + 1;
    const nextCorrect = st.totalCorrect + (p.correct ? 1 : 0);
    const nextTime = st.totalTimeSec + Math.max(0.5, Math.min(300, p.sec));
    const nextTodayCount = st.todaySolvedDate === today ? st.todaySolvedCount + 1 : 1;
    const nextSolvedById = {
      ...(st.solvedById ?? {}),
      [p.id]: { ok: p.correct, ts: now, sec: Math.round(p.sec * 10) / 10, subject: p.subject, topic: p.topic },
    };

    let nextShadows = st.shadows;
    if (!p.correct && !st.shadows.some((s) => s.id === p.id)) {
      nextShadows = [
        {
          id: p.id,
          q: p.q,
          opts: p.opts,
          ans: p.ans,
          sol: p.sol,
          subject: p.subject,
          pattern: p.topic,
          level: 0,
          createdTs: now,
          nextReviewTs: now + 8 * 3600 * 1000,
        },
        ...st.shadows,
      ];
    }

    const patch: Partial<LegacyCompatibleState> = {
      totalSolved: nextSolved,
      totalCorrect: nextCorrect,
      totalTimeSec: nextTime,
      todaySolvedDate: today,
      todaySolvedCount: nextTodayCount,
      solvedById: nextSolvedById,
      shadows: nextShadows,
    };
    writeLegacyPatch(patch);
    set(patch);
  },

  toggleStarId: (id) => {
    const cur = get().starredIds ?? [];
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [id, ...cur];
    writeLegacyPatch({ starredIds: next });
    set({ starredIds: next });
  },

  saveMockAttempt: (a) => {
    const st = get();
    const today = getIstDateStr();
    const now = Date.now();
    const entry = {
      id: a.id,
      date: today,
      title: a.title,
      tier: a.tier,
      rawScore: Math.round(a.rawScore * 100) / 100,
      maxScore: a.maxScore,
      accuracy: a.accuracy,
      avgSec: a.avgSec,
      correct: a.correct,
      wrong: a.wrong,
      skipped: a.skipped,
      sections: a.sections,
    };
    const nextHistory = [entry, ...st.mockHistory].slice(0, 50);
    const estTier2 = Math.round((Math.max(0, a.rawScore) / Math.max(1, a.maxScore)) * 390);
    const nextProj = Math.max(st.projectedTier2 || 0, estTier2);

    const existingIds = new Set(st.shadows.map((s) => s.id));
    const addedShadows = a.wrongQuestions
      .filter((w) => w.id && !existingIds.has(w.id))
      .map((w) => ({
        id: w.id,
        q: w.q,
        opts: w.opts,
        ans: w.ans,
        sol: w.sol,
        subject: w.subject,
        pattern: w.topic,
        level: 0,
        createdTs: now,
        nextReviewTs: now + 8 * 3600 * 1000,
      }));
    const nextShadows = [...addedShadows, ...st.shadows];

    const patch: Partial<LegacyCompatibleState> = {
      mockHistory: nextHistory,
      projectedTier2: nextProj,
      shadows: nextShadows,
    };
    writeLegacyPatch(patch);
    set(patch);
  },

  recordOwsReview: (wordId, rating) => {
    const cur = get().owsProgress ?? {};
    const prev = cur[wordId] ?? { box: 1, reps: 0 };
    const box = rating === 'forgot' ? 1 : rating === 'hard' ? Math.max(1, prev.box ?? 1) : Math.min(5, (prev.box ?? 1) + 1);
    const days = rating === 'forgot' ? 0 : rating === 'hard' ? 1 : [1, 2, 4, 8, 16][box - 1] ?? 16;
    const nextDue = getIstDateStr(days);
    const nextOws = { ...cur, [wordId]: { box, due: nextDue, reps: (prev.reps ?? 0) + 1 } };
    writeLegacyPatch({ owsProgress: nextOws });
    set({ owsProgress: nextOws });
  },

  promoteShadow: (id) => {
    const now = Date.now();
    const next = get().shadows.map((s) =>
      s.id === id ? { ...s, level: Math.min(4, (s.level ?? 0) + 1), nextReviewTs: now + 24 * 3600 * 1000 * Math.pow(2, s.level ?? 0) } : s
    );
    writeLegacyPatch({ shadows: next });
    set({ shadows: next });
  },

  removeShadow: (id) => {
    const next = get().shadows.filter((s) => s.id !== id);
    writeLegacyPatch({ shadows: next });
    set({ shadows: next });
  },

  setGymBestQpm: (qpm) => {
    const cur = get().gymBestQpm ?? 0;
    if (qpm > cur) {
      writeLegacyPatch({ gymBestQpm: qpm });
      set({ gymBestQpm: qpm });
    }
  },
}));
