import { create } from 'zustand';
import {
  type AccentMode,
  type ArchivedMockReport,
  type ChapterResumeState,
  type ConceptsProgressState,
  type CustomRotationState,
  type DailyHours,
  type FavoriteFriend,
  type GsChapterProgress,
  type GsPlanConfig,
  type GsPlanPace,
  type GsV2CardReport,
  type GsV2CardSrs,
  type GsV2EpisodeProgress,
  type GsV2RevengeItem,
  type GsV2State,
  type LegacyCompatibleState,
  type MistakeTag,
  type QuantPlanConfig,
  type QuantQuestionReport,
  type ShadowEntry,
  type StarredSnapshot,
  type ThemeMode,
  type TierMode,
  type TypeSrsEntry,
  getIstDateStr,
} from '@/lib/types';
import { type TypeSrsUpdateInput, evaluateTypeSrsUpdate } from '@/lib/typeSrs';
import { GS_SRS_INTERVALS, addDaysIst } from '@/lib/gsPlan';
import { GS_V2_RECALL_DAYS } from '@/lib/gsV2Data';
import { computeNextCardSrs } from '@/lib/gsStealthSrs';

export const LEGACY_STORAGE_KEY = 'arise_cgl_system_v3_state';
/** Bump to execute a safe, one-time reset of everyone's GS progress (Quant/Mocks/OWS/Friends untouched). */
export const GS_RESET_EPOCH = '2026-12-30-gs-v2-5card';
const HRS_KEY = 'cgl_buddy_daily_hours_v135';
const TIP_KEY = 'cgl_v139_tip_dismissed';
const ACCENT_KEY = 'cgl_accent';
const BALANCED_KEY = 'cgl_plan_balanced';
const SPEED_BESTS_KEY = 'cgl_v2_speed_bests_v1';
const REPORTS_ARCHIVE_KEY = 'cgl_v2_mock_reports_v1';
const LAST_REPORT_KEY = 'cgl_v2_last_mock_report';

function trimMockReports(
  map: Record<string, ArchivedMockReport>,
  maxCount = 20
): Record<string, ArchivedMockReport> {
  const entries = Object.entries(map).filter(([, v]) => v && v.paper && Array.isArray(v.items));
  entries.sort((a, b) => (Number(a[1].savedAt) || 0) - (Number(b[1].savedAt) || 0));
  const kept = entries.slice(-maxCount);
  const out: Record<string, ArchivedMockReport> = {};
  for (const [k, v] of kept) out[k] = v;
  return out;
}

function trimTimestampMap(map: Record<string, number> | undefined, maxCount: number): Record<string, number> {
  if (!map || typeof map !== 'object') return {};
  const entries = Object.entries(map).filter(([k, v]) => Boolean(k) && Number.isFinite(Number(v)) && Number(v) > 0);
  entries.sort((a, b) => Number(a[1]) - Number(b[1]));
  const kept = entries.slice(-maxCount);
  const out: Record<string, number> = {};
  for (const [k, v] of kept) out[k] = Number(v);
  return out;
}

function trimCustomRotation(raw?: Partial<CustomRotationState>): CustomRotationState {
  return {
    qLastSeen: trimTimestampMap(raw?.qLastSeen, 1500),
    typeLastSeen: trimTimestampMap(raw?.typeLastSeen, 500),
  };
}

function sanitizeGsPlan(raw: unknown): GsPlanConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Partial<GsPlanConfig>;
  const startDate =
    typeof r.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.startDate)
      ? r.startDate
      : getIstDateStr();
  const pace: GsPlanPace = r.pace === 'steady' || r.pace === 'sprint' ? r.pace : 'balanced';
  const chapters: Record<string, GsChapterProgress> = {};
  if (r.chapters && typeof r.chapters === 'object') {
    for (const [k, v] of Object.entries(r.chapters)) {
      if (!k || !v || typeof v !== 'object') continue;
      const boxRaw = Number(v.box);
      const box: 1 | 2 | 3 | 4 | 5 | undefined =
        boxRaw >= 1 && boxRaw <= 5 ? (Math.round(boxRaw) as 1 | 2 | 3 | 4 | 5) : undefined;
      chapters[k.slice(0, 48)] = {
        ...(v.done ? { done: true } : { done: false }),
        ...(Number.isFinite(Number(v.pagesRead)) && Number(v.pagesRead) > 0 ? { pagesRead: Math.round(Number(v.pagesRead)) } : {}),
        ...(Number.isFinite(Number(v.doneAt)) && Number(v.doneAt) > 0 ? { doneAt: Number(v.doneAt) } : {}),
        ...(box ? { box } : {}),
        ...(typeof v.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.dueDate) ? { dueDate: v.dueDate } : {}),
        ...(Number.isFinite(Number(v.reviews)) && Number(v.reviews) >= 0 ? { reviews: Math.round(Number(v.reviews)) } : {}),
        ...(typeof v.note === 'string' && v.note.trim() ? { note: v.note.trim().slice(0, 280) } : {}),
        ...(Number.isFinite(Number(v.updatedAt)) && Number(v.updatedAt) > 0 ? { updatedAt: Number(v.updatedAt) } : {}),
      };
    }
  }
  return { startDate, pace, chapters };
}

function mergeGsPlans(local?: GsPlanConfig, rem?: GsPlanConfig, preferRemMeta = false): GsPlanConfig | undefined {
  const l = sanitizeGsPlan(local);
  const r = sanitizeGsPlan(rem);
  if (!l && !r) return undefined;
  if (!l) return r;
  if (!r) return l;
  const chapters: Record<string, GsChapterProgress> = {};
  const keys = new Set([...Object.keys(l.chapters), ...Object.keys(r.chapters)]);
  for (const k of keys) {
    const a = l.chapters[k];
    const b = r.chapters[k];
    if (!a) {
      chapters[k] = b;
      continue;
    }
    if (!b) {
      chapters[k] = a;
      continue;
    }
    const ta = a.updatedAt ?? a.doneAt ?? 0;
    const tb = b.updatedAt ?? b.doneAt ?? 0;
    const winner = tb > ta ? b : a;
    const other = tb > ta ? a : b;
    chapters[k] = {
      ...other,
      ...winner,
      note: winner.note || other.note,
      pagesRead: Math.max(a.pagesRead ?? 0, b.pagesRead ?? 0) || undefined,
      reviews: Math.max(a.reviews ?? 0, b.reviews ?? 0) || undefined,
      updatedAt: Math.max(ta, tb) || undefined,
    };
  }
  const metaSrc = preferRemMeta ? r : l;
  return {
    startDate: metaSrc.startDate,
    pace: metaSrc.pace,
    chapters,
  };
}

function sanitizeGsV2(raw: unknown): GsV2State | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Partial<GsV2State>;
  const episodes: Record<string, GsV2EpisodeProgress> = {};
  if (r.episodes && typeof r.episodes === 'object') {
    for (const [k, v] of Object.entries(r.episodes)) {
      if (!k || !v || typeof v !== 'object') continue;
      const stRaw = Number(v.recallStage);
      const recallStage = (Math.max(0, Math.min(4, Number.isFinite(stRaw) ? Math.round(stRaw) : 0))) as 0 | 1 | 2 | 3 | 4;
      episodes[k.slice(0, 48)] = {
        completed: Boolean(v.completed),
        recallStage,
        ...(Number.isFinite(Number(v.nextReviewAt)) && Number(v.nextReviewAt) > 0
          ? { nextReviewAt: Number(v.nextReviewAt) }
          : {}),
        xpEarned: Math.max(0, Math.round(Number(v.xpEarned) || 0)),
        updatedAt: Math.max(0, Number(v.updatedAt) || 0),
      };
    }
  }
  const revengeQueue: Record<string, GsV2RevengeItem> = {};
  if (r.revengeQueue && typeof r.revengeQueue === 'object') {
    for (const [k, v] of Object.entries(r.revengeQueue)) {
      if (!k || !v || typeof v !== 'object' || !v.episodeId || !v.cardId) continue;
      revengeQueue[k.slice(0, 80)] = {
        episodeId: String(v.episodeId),
        cardId: String(v.cardId),
        streakToClear: Math.max(0, Math.min(2, Math.round(Number(v.streakToClear) || 0))),
        addedAt: Number(v.addedAt) || Date.now(),
      };
    }
  }
  const reports: GsV2CardReport[] = Array.isArray(r.reports)
    ? r.reports
        .filter((x): x is GsV2CardReport => Boolean(x && x.episodeId && x.cardId && x.reason))
        .slice(-50)
    : [];
  const xp = Math.max(0, Math.round(Number(r.xp) || 0));
  const cardSrs: Record<string, GsV2CardSrs> = {};
  if (r.cardSrs && typeof r.cardSrs === 'object') {
    for (const [k, v] of Object.entries(r.cardSrs)) {
      if (!v || typeof v !== 'object') continue;
      const sv = v as Partial<GsV2CardSrs>;
      cardSrs[k] = {
        box: Math.max(0, Math.min(4, Math.round(Number(sv.box) || 0))) as 0 | 1 | 2 | 3 | 4,
        nextAt: Number(sv.nextAt) || 0,
        lastAt: Number(sv.lastAt) || 0,
        lastMs: Number(sv.lastMs) || 4000,
        wrongCount: Math.max(0, Math.round(Number(sv.wrongCount) || 0)),
        ...(sv.trap ? { trap: true } : {}),
      };
    }
  }
  const dailyCardsDate = typeof r.dailyCardsDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.dailyCardsDate) ? r.dailyCardsDate : undefined;
  const dailyCardsCount = Math.max(0, Math.round(Number(r.dailyCardsCount) || 0));
  const trapsClearedToday = Math.max(0, Math.round(Number(r.trapsClearedToday) || 0));
  const revengeClearedAt = trimTimestampMap(r.revengeClearedAt, 400);
  const updatedAt = Math.max(0, Number(r.updatedAt) || 0);
  return {
    lang: r.lang === 'hi' ? 'hi' : 'en',
    xp,
    episodes,
    revengeQueue,
    ...(Object.keys(revengeClearedAt).length > 0 ? { revengeClearedAt } : {}),
    ...(reports.length > 0 ? { reports } : {}),
    ...(Object.keys(cardSrs).length > 0 ? { cardSrs } : {}),
    ...(dailyCardsDate ? { dailyCardsDate, dailyCardsCount, trapsClearedToday } : {}),
    ...(updatedAt > 0 ? { updatedAt } : {}),
  };
}

function mergeGsV2(local?: GsV2State, rem?: GsV2State, preferRemMeta = false): GsV2State | undefined {
  const l = sanitizeGsV2(local);
  const r = sanitizeGsV2(rem);
  if (!l && !r) return undefined;
  if (!l) return r;
  if (!r) return l;
  const episodes: Record<string, GsV2EpisodeProgress> = {};
  const epKeys = new Set([...Object.keys(l.episodes), ...Object.keys(r.episodes)]);
  for (const k of epKeys) {
    const a = l.episodes[k];
    const b = r.episodes[k];
    if (!a) { episodes[k] = b; continue; }
    if (!b) { episodes[k] = a; continue; }
    const win = b.updatedAt > a.updatedAt ? b : a;
    const oth = b.updatedAt > a.updatedAt ? a : b;
    episodes[k] = {
      completed: win.completed || oth.completed,
      recallStage: Math.max(win.recallStage, oth.recallStage) as 0 | 1 | 2 | 3 | 4,
      nextReviewAt: win.nextReviewAt ?? oth.nextReviewAt,
      xpEarned: Math.max(win.xpEarned, oth.xpEarned),
      updatedAt: Math.max(win.updatedAt, oth.updatedAt),
    };
  }
  const mergedClearedAt: Record<string, number> = { ...(r.revengeClearedAt ?? {}) };
  for (const [k, ts] of Object.entries(l.revengeClearedAt ?? {})) {
    mergedClearedAt[k] = Math.max(mergedClearedAt[k] ?? 0, ts);
  }
  const revengeClearedAt = trimTimestampMap(mergedClearedAt, 400);

  const revengeQueue: Record<string, GsV2RevengeItem> = {};
  const revKeys = new Set([...Object.keys(r.revengeQueue), ...Object.keys(l.revengeQueue)]);
  for (const k of revKeys) {
    const a = l.revengeQueue[k];
    const b = r.revengeQueue[k];
    const cand =
      a && b
        ? b.addedAt > a.addedAt
          ? b
          : a.addedAt > b.addedAt
            ? a
            : b.streakToClear >= a.streakToClear
              ? b
              : a
        : (a ?? b);
    if (!cand) continue;
    if ((revengeClearedAt[k] ?? 0) >= (cand.addedAt || 0)) continue;
    revengeQueue[k] = cand;
  }

  const cardSrs: Record<string, GsV2CardSrs> = { ...(r.cardSrs ?? {}) };
  for (const [k, v] of Object.entries(l.cardSrs ?? {})) {
    const prev = cardSrs[k];
    if (!prev || v.lastAt >= prev.lastAt) cardSrs[k] = v;
  }

  const reportMap = new Map<string, GsV2CardReport>();
  for (const rep of [...(r.reports ?? []), ...(l.reports ?? [])]) {
    const key = rep.id || `${rep.episodeId}::${rep.cardId}::${rep.reason}::${rep.createdAt}`;
    reportMap.set(key, rep);
  }
  const reports = Array.from(reportMap.values())
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
    .slice(-50);

  const todayStr = getIstDateStr();
  const lToday = l.dailyCardsDate === todayStr ? l.dailyCardsCount ?? 0 : 0;
  const rToday = r.dailyCardsDate === todayStr ? r.dailyCardsCount ?? 0 : 0;
  const lTraps = l.dailyCardsDate === todayStr ? l.trapsClearedToday ?? 0 : 0;
  const rTraps = r.dailyCardsDate === todayStr ? r.trapsClearedToday ?? 0 : 0;
  const xp = Object.values(episodes).reduce((s, e) => s + (e.xpEarned || 0), 0);
  const pickRemLang =
    (r.updatedAt ?? 0) !== (l.updatedAt ?? 0)
      ? (r.updatedAt ?? 0) > (l.updatedAt ?? 0)
      : preferRemMeta;
  const updatedAt = Math.max(l.updatedAt ?? 0, r.updatedAt ?? 0);
  return {
    lang: pickRemLang ? r.lang : l.lang,
    xp: Math.max(xp, l.xp, r.xp),
    episodes,
    revengeQueue,
    ...(Object.keys(revengeClearedAt).length > 0 ? { revengeClearedAt } : {}),
    ...(reports.length > 0 ? { reports } : {}),
    ...(Object.keys(cardSrs).length > 0 ? { cardSrs } : {}),
    dailyCardsDate: todayStr,
    dailyCardsCount: Math.max(lToday, rToday),
    trapsClearedToday: Math.max(lTraps, rTraps),
    ...(updatedAt > 0 ? { updatedAt } : {}),
  };
}

function trimTypeSrs(raw?: Record<string, TypeSrsEntry>, maxCount = 600): Record<string, TypeSrsEntry> {
  if (!raw || typeof raw !== 'object') return {};
  const entries = Object.entries(raw).filter(
    ([k, v]) => Boolean(k) && v && typeof v.chapter === 'string' && typeof v.pattern === 'string'
  );
  entries.sort((a, b) => (Number(a[1].lastUpdated) || 0) - (Number(b[1].lastUpdated) || 0));
  const kept = entries.slice(-maxCount);
  const out: Record<string, TypeSrsEntry> = {};
  for (const [k, v] of kept) out[k] = v;
  return out;
}

function applyAccentToDom(accent: AccentMode) {
  if (typeof document === 'undefined') return;
  if (accent === 'indigo') document.documentElement.removeAttribute('data-accent');
  else document.documentElement.setAttribute('data-accent', accent);
}

const DEFAULT_STATE: LegacyCompatibleState = {
  theme: 'dark',
  accent: 'indigo',
  tierMode: 'T1',
  dailyHours: 4,
  balancedPlan: false,
  tipDismissed: false,
  hunterName: 'Aspirant',
  streak: 1,
  streakFreezeCount: 1,
  totalSolved: 0,
  totalCorrect: 0,
  totalTimeSec: 0,
  todaySolvedDate: getIstDateStr(),
  todaySolvedCount: 0,
  projectedTier2: 0,
  targetExamDate: '2027-09-15',
  targetTier2Cutoff: 325,
  quantBook: 'pyq2526',
  chapterResume: null,
  conceptsProgress: null,
  dailyActivity: {},
  focusedMinutesByDate: {},
  questionNotes: {},
  flaggedIds: [],
  pinnedFormulas: [],
  speedBests: {},
  mockReports: {},
  customRotation: { qLastSeen: {}, typeLastSeen: {} },
  typeSrs: {},
  _updatedAt: 0,
  shadows: [],
  solvedById: {},
  starredIds: [],
  starredMap: {},
  mockHistory: [],
  patternStats: {},
  owsProgress: {},
  favoriteFriends: [],
  removedFriends: {},
  gymBestQpm: 0,
};

/** Counts how many `solvedById` entries have an IST timestamp matching `dateStr` (YYYY-MM-DD). */
export function countSolvedOnIstDate(
  solvedById: Record<string, { ts?: number }> | undefined,
  dateStr: string
): number {
  if (!solvedById || !dateStr) return 0;
  let count = 0;
  for (const rec of Object.values(solvedById)) {
    const ts = Number(rec?.ts);
    if (!Number.isFinite(ts) || ts <= 0) continue;
    const istIso = new Date(ts + 5.5 * 3600_000).toISOString().slice(0, 10);
    if (istIso === dateStr) count += 1;
  }
  return count;
}

/** Single source of truth for today's unique solved questions across Dashboard, Rivals & Cloud Sync. */
export function computeTrueTodaySolved(
  st: {
    todaySolvedDate?: string;
    todaySolvedCount?: number;
    dailyActivity?: Record<string, number>;
    solvedById?: Record<string, { ts?: number }>;
  },
  todayStr = getIstDateStr()
): number {
  const hasSolvedMap = st.solvedById && Object.keys(st.solvedById).length > 0;
  if (hasSolvedMap) {
    return countSolvedOnIstDate(st.solvedById, todayStr);
  }
  const fromField = st.todaySolvedDate === todayStr ? Math.max(0, Number(st.todaySolvedCount) || 0) : 0;
  const fromActivity = Math.max(0, Number(st.dailyActivity?.[todayStr]) || 0);
  return Math.max(fromField, fromActivity);
}

function sanitizeQuantReports(raw: unknown): QuantQuestionReport[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: QuantQuestionReport[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Partial<QuantQuestionReport>;
    if (!r.questionId || !r.topic || !r.q || !Array.isArray(r.opts)) continue;
    const id = typeof r.id === 'string' && r.id ? r.id : `qrpt_${r.questionId}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      questionId: String(r.questionId),
      book:
        r.book === 'pyq2526' || r.book === 'pinnacle' || r.book === 'aditya' || r.book === 'mock'
          ? r.book
          : undefined,
      subject: typeof r.subject === 'string' && r.subject ? r.subject : 'Quant',
      topic: String(r.topic),
      year: r.year,
      shift: typeof r.shift === 'string' ? r.shift : undefined,
      q: String(r.q),
      img: typeof r.img === 'string' && r.img ? r.img : undefined,
      opts: r.opts.map(String),
      ans: Number(r.ans) || 0,
      sol: typeof r.sol === 'string' ? r.sol : undefined,
      reason:
        r.reason === 'Wrong answer' ||
        r.reason === 'Visual / math glitch' ||
        r.reason === 'Missing data / figure' ||
        r.reason === 'Wrong chapter' ||
        r.reason === 'Duplicate' ||
        r.reason === 'Typo / unclear'
          ? r.reason
          : 'Visual / math glitch',
      notes: typeof r.notes === 'string' && r.notes.trim() ? r.notes.trim().slice(0, 300) : undefined,
      createdAt: Number(r.createdAt) || Date.now(),
      status: r.status === 'fixed' ? 'fixed' : 'open',
    });
  }
  return out.sort((a, b) => b.createdAt - a.createdAt).slice(0, 100);
}

function mergeQuantReports(
  local?: QuantQuestionReport[],
  rem?: QuantQuestionReport[]
): QuantQuestionReport[] | undefined {
  const l = sanitizeQuantReports(local);
  const r = sanitizeQuantReports(rem);
  if (l.length === 0 && r.length === 0) return undefined;
  const byQid = new Map<string, QuantQuestionReport>();
  for (const item of [...r, ...l]) {
    const prev = byQid.get(item.questionId);
    if (!prev || item.createdAt >= prev.createdAt) byQid.set(item.questionId, item);
  }
  return Array.from(byQid.values())
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 100);
}

function sanitizeState(parsed: Partial<LegacyCompatibleState>): LegacyCompatibleState {
  const rawReports =
    parsed.mockReports && typeof parsed.mockReports === 'object' ? parsed.mockReports : {};
  const storedTheme = (() => {
    try {
      const t = localStorage.getItem('cgl_theme');
      return t === 'light' || t === 'sepia' || t === 'dark' ? t : null;
    } catch {
      return null;
    }
  })();
  const merged: LegacyCompatibleState = {
    ...DEFAULT_STATE,
    theme:
      parsed.theme === 'light' || parsed.theme === 'sepia' || parsed.theme === 'dark'
        ? parsed.theme
        : (storedTheme ?? 'dark'),
    accent: parsed.accent === 'emerald' || parsed.accent === 'slate' ? parsed.accent : 'indigo',
    tierMode: parsed.tierMode === 'T2' ? 'T2' : 'T1',
    dailyHours: parsed.dailyHours === 2 || parsed.dailyHours === 4 || parsed.dailyHours === 6 ? parsed.dailyHours : 4,
    balancedPlan: Boolean(parsed.balancedPlan),
    tipDismissed: Boolean(parsed.tipDismissed),
    hunterName:
      typeof parsed.hunterName === 'string' && parsed.hunterName.trim().length >= 2
        ? parsed.hunterName.trim().slice(0, 24)
        : 'Aspirant',
    streak: Math.max(0, Number(parsed.streak) || 1),
    streakFreezeCount: Math.max(0, Math.min(3, parsed.streakFreezeCount ?? 1)),
    totalSolved: Math.max(0, Number(parsed.totalSolved) || 0),
    totalCorrect: Math.max(0, Number(parsed.totalCorrect) || 0),
    totalTimeSec: Math.max(0, Number(parsed.totalTimeSec) || 0),
    todaySolvedDate:
      typeof parsed.todaySolvedDate === 'string' ? parsed.todaySolvedDate : getIstDateStr(),
    todaySolvedCount: Math.max(0, Number(parsed.todaySolvedCount) || 0),
    projectedTier2: Math.max(0, Number(parsed.projectedTier2) || 0),
    targetExamDate:
      typeof parsed.targetExamDate === 'string' && parsed.targetExamDate !== '2027-02-15'
        ? parsed.targetExamDate
        : '2027-09-15',
    targetTier2Cutoff: Math.max(200, Math.min(390, Number(parsed.targetTier2Cutoff) || 325)),
    quantBook: parsed.quantBook === 'aditya' || parsed.quantBook === 'pinnacle' ? parsed.quantBook : 'pyq2526',
    gsPlan: sanitizeGsPlan(parsed.gsPlan),
    gsV2: sanitizeGsV2(parsed.gsV2),
    gsResetEpoch: typeof parsed.gsResetEpoch === 'string' ? parsed.gsResetEpoch : undefined,
    quantReports: sanitizeQuantReports(parsed.quantReports),
    quantPlan:
      parsed.quantPlan &&
      typeof parsed.quantPlan === 'object' &&
      typeof parsed.quantPlan.startDate === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(parsed.quantPlan.startDate) &&
      (parsed.quantPlan.pace === 'sprint' || parsed.quantPlan.pace === 'standard' || parsed.quantPlan.pace === 'steady')
        ? {
            startDate:
              parsed.quantPlan.startDate < '2027-01-01'
                ? '2027-01-01'
                : parsed.quantPlan.startDate,
            pace: parsed.quantPlan.pace,
            chapterDays:
              parsed.quantPlan.chapterDays && typeof parsed.quantPlan.chapterDays === 'object'
                ? parsed.quantPlan.chapterDays
                : undefined,
          }
        : undefined,
    chapterResume:
      parsed.chapterResume && typeof parsed.chapterResume === 'object' && parsed.chapterResume.topic
        ? parsed.chapterResume
        : null,
    conceptsProgress:
      parsed.conceptsProgress && typeof parsed.conceptsProgress === 'object'
        ? parsed.conceptsProgress
        : null,
    dailyActivity:
      parsed.dailyActivity && typeof parsed.dailyActivity === 'object' ? parsed.dailyActivity : {},
    focusedMinutesByDate:
      parsed.focusedMinutesByDate && typeof parsed.focusedMinutesByDate === 'object'
        ? parsed.focusedMinutesByDate
        : {},
    questionNotes:
      parsed.questionNotes && typeof parsed.questionNotes === 'object' ? parsed.questionNotes : {},
    flaggedIds: Array.isArray(parsed.flaggedIds) ? parsed.flaggedIds.map(String) : [],
    pinnedFormulas: Array.isArray(parsed.pinnedFormulas) ? parsed.pinnedFormulas.map(String) : [],
    speedBests:
      parsed.speedBests && typeof parsed.speedBests === 'object' ? parsed.speedBests : {},
    mockReports: trimMockReports(rawReports, 20),
    customRotation: trimCustomRotation(parsed.customRotation),
    typeSrs: trimTypeSrs(parsed.typeSrs),
    _updatedAt: Number(parsed._updatedAt) || 0,
    shadows: Array.isArray(parsed.shadows) ? parsed.shadows : [],
    solvedById:
      parsed.solvedById && typeof parsed.solvedById === 'object' ? parsed.solvedById : {},
    starredIds: Array.isArray(parsed.starredIds) ? parsed.starredIds.map(String) : [],
    starredMap:
      parsed.starredMap && typeof parsed.starredMap === 'object' ? parsed.starredMap : {},
    mockHistory: Array.isArray(parsed.mockHistory) ? parsed.mockHistory : [],
    patternStats:
      parsed.patternStats && typeof parsed.patternStats === 'object' ? parsed.patternStats : {},
    owsProgress:
      parsed.owsProgress && typeof parsed.owsProgress === 'object' ? parsed.owsProgress : {},
    favoriteFriends: Array.isArray(parsed.favoriteFriends)
      ? parsed.favoriteFriends
          .filter((f): f is FavoriteFriend => Boolean(f && typeof f.userId === 'string' && f.userId.trim()))
          .map((f) => ({
            userId: String(f.userId).trim().slice(0, 80),
            name: String(f.name || 'Friend').trim().slice(0, 24) || 'Friend',
            addedAt: Number.isFinite(Number(f.addedAt)) ? Number(f.addedAt) : Date.now(),
          }))
          .slice(0, 50)
      : [],
    removedFriends:
      parsed.removedFriends && typeof parsed.removedFriends === 'object' && !Array.isArray(parsed.removedFriends)
        ? Object.fromEntries(
            Object.entries(parsed.removedFriends)
              .filter(([k, v]) => typeof k === 'string' && k.trim() && Number.isFinite(Number(v)) && Number(v) > 0)
              .sort((a, b) => Number(b[1]) - Number(a[1]))
              .slice(0, 100)
              .map(([k, v]) => [k.slice(0, 80), Number(v)])
          )
        : {},
    gymBestQpm: Math.max(0, Number(parsed.gymBestQpm) || 0),
  };
  // Reconcile todaySolvedCount & dailyActivity[today] strictly to unique solvedById count (self-heals inflated counts)
  const todayStr = getIstDateStr();
  const healedToday = computeTrueTodaySolved(merged, todayStr);
  if (Object.keys(merged.solvedById ?? {}).length > 0 || healedToday > 0) {
    merged.todaySolvedDate = healedToday > 0 ? todayStr : merged.todaySolvedDate;
    merged.todaySolvedCount = healedToday;
    merged.dailyActivity = { ...(merged.dailyActivity ?? {}), [todayStr]: healedToday };
  }
  // One-time global GS progress reset (preserves user's reading pace, card language & ALL Quant/Mocks/OWS/Friends data)
  if (merged.gsResetEpoch !== GS_RESET_EPOCH) {
    const keptPace = merged.gsPlan?.pace ?? 'balanced';
    const keptLang = merged.gsV2?.lang ?? 'en';
    merged.gsPlan = {
      startDate: todayStr,
      pace: keptPace,
      chapters: {},
    };
    merged.gsV2 = {
      lang: keptLang,
      xp: 0,
      episodes: {},
      revengeQueue: {},
    };
    merged.gsResetEpoch = GS_RESET_EPOCH;
  }
  return merged;
}

function readLegacyState(): LegacyCompatibleState {
  let state: LegacyCompatibleState = { ...DEFAULT_STATE };
  let migrated = false;
  try {
    const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (raw) {
      const parsedRaw = JSON.parse(raw) as Partial<LegacyCompatibleState>;
      state = sanitizeState(parsedRaw);
      const todayStr = getIstDateStr();
      const rawToday = Number(parsedRaw.todaySolvedCount) || 0;
      const rawAct = Number(parsedRaw.dailyActivity?.[todayStr]) || 0;
      const healedAct = Number(state.dailyActivity?.[todayStr]) || 0;
      if (state.todaySolvedCount !== rawToday || healedAct !== rawAct) {
        migrated = true;
      }
    } else {
      state = sanitizeState({});
    }
  } catch {
    state = { ...DEFAULT_STATE };
  }

  // One-time safe sweep of any legacy localStorage-only user data into the unified cloud-synced state
  try {
    const h = Number(localStorage.getItem(HRS_KEY));
    if ((h === 2 || h === 4 || h === 6) && state.dailyHours !== h) {
      state.dailyHours = h;
      migrated = true;
    }
    if (localStorage.getItem(TIP_KEY) === '1' && !state.tipDismissed) {
      state.tipDismissed = true;
      migrated = true;
    }
    const acc = localStorage.getItem(ACCENT_KEY);
    if ((acc === 'emerald' || acc === 'slate') && state.accent !== acc) {
      state.accent = acc;
      migrated = true;
    }
    if (localStorage.getItem(BALANCED_KEY) === '1' && !state.balancedPlan) {
      state.balancedPlan = true;
      migrated = true;
    }
    const rawBests = localStorage.getItem(SPEED_BESTS_KEY);
    if (rawBests) {
      const parsed = JSON.parse(rawBests) as Record<string, number>;
      const nextBests = { ...(state.speedBests ?? {}) };
      for (const [k, v] of Object.entries(parsed)) {
        const num = Number(v) || 0;
        if (num > (Number(nextBests[k]) || 0)) {
          nextBests[k] = num;
          migrated = true;
        }
      }
      state.speedBests = nextBests;
    }
    const nextReports: Record<string, ArchivedMockReport> = { ...(state.mockReports ?? {}) };
    const rawArch = localStorage.getItem(REPORTS_ARCHIVE_KEY);
    if (rawArch) {
      const parsed = JSON.parse(rawArch) as Record<string, Omit<ArchivedMockReport, 'savedAt'> & { savedAt?: number }>;
      for (const [k, rep] of Object.entries(parsed)) {
        if (rep?.paper?.id && Array.isArray(rep.items) && !nextReports[k]) {
          nextReports[k] = { ...rep, savedAt: Number(rep.savedAt) || Date.now() };
          migrated = true;
        }
      }
    }
    const rawLast = localStorage.getItem(LAST_REPORT_KEY);
    if (rawLast) {
      const last = JSON.parse(rawLast) as Omit<ArchivedMockReport, 'savedAt'> & { savedAt?: number };
      if (last?.paper?.id && Array.isArray(last.items) && last.items.length > 0 && !nextReports[last.paper.id]) {
        nextReports[last.paper.id] = { ...last, savedAt: Number(last.savedAt) || Date.now() };
        migrated = true;
      }
    }
    if (migrated) {
      state.mockReports = trimMockReports(nextReports, 20);
      state._updatedAt = Date.now();
      localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(state));
    }
  } catch {
    // ignore storage errors
  }
  return state;
}

function applyThemeToDom(theme: ThemeMode) {
  const bg = theme === 'light' ? '#e7ebf2' : theme === 'sepia' ? '#efe9dc' : '#0b0d12';
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.style.removeProperty('background-color');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', bg);
  try {
    localStorage.setItem('cgl_theme', theme);
  } catch {
    // ignore storage errors
  }
}

let cloudPushTimer: number | null = null;
let cloudPushCallback: (() => void) | null = null;

export function registerCloudPushHandler(fn: () => void) {
  cloudPushCallback = fn;
}

function scheduleCloudPush() {
  if (!cloudPushCallback) return;
  if (cloudPushTimer !== null) window.clearTimeout(cloudPushTimer);
  cloudPushTimer = window.setTimeout(() => {
    cloudPushTimer = null;
    cloudPushCallback?.();
  }, 1500);
}

function writeLegacyPatch(patch: Partial<LegacyCompatibleState>, syncCloud = false) {
  try {
    const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
    const cur = raw ? JSON.parse(raw) : {};
    const stamped = syncCloud ? { ...patch, _updatedAt: Date.now() } : patch;
    localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify({ ...cur, ...stamped }));
  } catch {
    // ignore quota errors
  }
  if (syncCloud) scheduleCloudPush();
}

export function mergeStates(
  local: LegacyCompatibleState,
  remote: Partial<LegacyCompatibleState>
): LegacyCompatibleState {
  const rawRemEpoch = remote.gsResetEpoch;
  const rem = sanitizeState(remote);
  const newer = (rem._updatedAt ?? 0) >= (local._updatedAt ?? 0) ? rem : local;

  const solvedById = { ...(local.solvedById ?? {}) };
  for (const [k, v] of Object.entries(rem.solvedById ?? {})) {
    if (!v) continue;
    const prev = solvedById[k];
    if (!prev || (Number(v.ts) || 0) >= (Number(prev.ts) || 0)) {
      solvedById[k] = v;
    }
  }

  const shadowMap = new Map<string, LegacyCompatibleState['shadows'][number]>();
  for (const s of [...local.shadows, ...rem.shadows]) {
    if (!s?.id) continue;
    const prev = shadowMap.get(s.id);
    if (!prev || (Number(s.fixStreak) || 0) >= (Number(prev.fixStreak) || 0)) {
      shadowMap.set(s.id, s);
    }
  }

  const starredSet = new Set([...(local.starredIds ?? []), ...(rem.starredIds ?? [])]);
  const starredMap = { ...(local.starredMap ?? {}), ...(rem.starredMap ?? {}) };
  const flaggedSet = new Set([...(local.flaggedIds ?? []), ...(rem.flaggedIds ?? [])]);
  const pinnedFormulasSet = new Set([...(local.pinnedFormulas ?? []), ...(rem.pinnedFormulas ?? [])]);

  const owsProgress = { ...(local.owsProgress ?? {}) };
  for (const [k, v] of Object.entries(rem.owsProgress ?? {})) {
    const prev = owsProgress[k];
    if (!prev || (Number(v?.reps) || 0) >= (Number(prev.reps) || 0)) {
      owsProgress[k] = v;
    }
  }

  const dailyActivity = { ...(local.dailyActivity ?? {}) };
  for (const [d, c] of Object.entries(rem.dailyActivity ?? {})) {
    dailyActivity[d] = Math.max(Number(dailyActivity[d]) || 0, Number(c) || 0);
  }

  const focusedMinutesByDate = { ...(local.focusedMinutesByDate ?? {}) };
  for (const [d, m] of Object.entries(rem.focusedMinutesByDate ?? {})) {
    focusedMinutesByDate[d] = Math.max(Number(focusedMinutesByDate[d]) || 0, Number(m) || 0);
  }

  const questionNotes = { ...(local.questionNotes ?? {}), ...(rem.questionNotes ?? {}) };

  const speedBests: Record<string, number> = { ...(local.speedBests ?? {}) };
  for (const [k, v] of Object.entries(rem.speedBests ?? {})) {
    speedBests[k] = Math.max(Number(speedBests[k]) || 0, Number(v) || 0);
  }

  const rawReports: Record<string, ArchivedMockReport> = { ...(local.mockReports ?? {}) };
  for (const [k, v] of Object.entries(rem.mockReports ?? {})) {
    if (!v?.paper?.id || !Array.isArray(v.items)) continue;
    const prev = rawReports[k];
    if (!prev || (Number(v.savedAt) || 0) >= (Number(prev.savedAt) || 0)) {
      rawReports[k] = v;
    }
  }
  const mockReports = trimMockReports(rawReports, 20);

  const qLastSeen: Record<string, number> = { ...(local.customRotation?.qLastSeen ?? {}) };
  for (const [k, v] of Object.entries(rem.customRotation?.qLastSeen ?? {})) {
    qLastSeen[k] = Math.max(Number(qLastSeen[k]) || 0, Number(v) || 0);
  }
  const typeLastSeen: Record<string, number> = { ...(local.customRotation?.typeLastSeen ?? {}) };
  for (const [k, v] of Object.entries(rem.customRotation?.typeLastSeen ?? {})) {
    typeLastSeen[k] = Math.max(Number(typeLastSeen[k]) || 0, Number(v) || 0);
  }
  const customRotation = trimCustomRotation({ qLastSeen, typeLastSeen });

  const mergedSrs: Record<string, TypeSrsEntry> = { ...(local.typeSrs ?? {}) };
  for (const [k, v] of Object.entries(rem.typeSrs ?? {})) {
    if (!v) continue;
    const prev = mergedSrs[k];
    if (!prev || (Number(v.lastUpdated) || 0) >= (Number(prev.lastUpdated) || 0)) {
      mergedSrs[k] = v;
    }
  }
  const typeSrs = trimTypeSrs(mergedSrs);

  const mockMap = new Map<string, LegacyCompatibleState['mockHistory'][number]>();
  for (const m of [...local.mockHistory, ...rem.mockHistory]) {
    const key = `${m.id ?? ''}-${m.date ?? ''}-${m.rawScore ?? ''}`;
    mockMap.set(key, m);
  }
  const mockHistory = Array.from(mockMap.values())
    .sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')))
    .slice(0, 60);

  const chapterResume =
    (rem.chapterResume?.updatedAt ?? 0) >= (local.chapterResume?.updatedAt ?? 0)
      ? rem.chapterResume ?? local.chapterResume ?? null
      : local.chapterResume ?? rem.chapterResume ?? null;

  const lc = local.conceptsProgress;
  const rc = rem.conceptsProgress;
  const conceptsProgress: ConceptsProgressState | null =
    lc || rc
      ? {
          revisedSubKeys: Array.from(new Set([...(lc?.revisedSubKeys ?? []), ...(rc?.revisedSubKeys ?? [])])),
          bookmarkedIds: Array.from(new Set([...(lc?.bookmarkedIds ?? []), ...(rc?.bookmarkedIds ?? [])])),
          masteredFcIds: Array.from(new Set([...(lc?.masteredFcIds ?? []), ...(rc?.masteredFcIds ?? [])])),
          lastChapterId:
            (rc?.updatedAt ?? 0) >= (lc?.updatedAt ?? 0)
              ? rc?.lastChapterId ?? lc?.lastChapterId
              : lc?.lastChapterId ?? rc?.lastChapterId,
          updatedAt: Math.max(lc?.updatedAt ?? 0, rc?.updatedAt ?? 0),
        }
      : null;

  const totalSolved = Math.max(
    local.totalSolved,
    rem.totalSolved,
    Object.keys(solvedById).length
  );
  const uniqueSolvedCorrect = Object.values(solvedById).reduce(
    (sum, rec) => sum + (rec && (rec.ok === true || rec.ok === 1) ? 1 : 0),
    0
  );
  const totalCorrect = Math.max(local.totalCorrect, rem.totalCorrect, uniqueSolvedCorrect);

  // Merge today's unique solved count strictly from solvedById union when present
  // (never lets stale settings overwrite it to 0, AND never inflates from repeated re-attempts!).
  const todayStr = getIstDateStr();
  const localToday = local.todaySolvedDate === todayStr ? Math.max(0, Number(local.todaySolvedCount) || 0) : 0;
  const remToday = rem.todaySolvedDate === todayStr ? Math.max(0, Number(rem.todaySolvedCount) || 0) : 0;
  const activityToday = Math.max(0, Number(dailyActivity[todayStr]) || 0);
  const byIdToday = countSolvedOnIstDate(solvedById, todayStr);
  const mergedToday =
    Object.keys(solvedById).length > 0 ? byIdToday : Math.max(localToday, remToday, activityToday);
  if (Object.keys(solvedById).length > 0 || mergedToday > 0) {
    dailyActivity[todayStr] = mergedToday;
  }
  const mergedTodayDate =
    mergedToday > 0
      ? todayStr
      : (local.todaySolvedDate || '') >= (rem.todaySolvedDate || '')
        ? local.todaySolvedDate
        : rem.todaySolvedDate;

  const removedFriends: Record<string, number> = { ...(local.removedFriends ?? {}) };
  for (const [uid, ts] of Object.entries(rem.removedFriends ?? {})) {
    const n = Number(ts) || 0;
    if (n > (removedFriends[uid] ?? 0)) removedFriends[uid] = n;
  }

  const favMap = new Map<string, FavoriteFriend>();
  for (const f of [...(local.favoriteFriends ?? []), ...(rem.favoriteFriends ?? [])]) {
    if (!f?.userId) continue;
    const prev = favMap.get(f.userId);
    const addedAt = Number(f.addedAt) || Date.now();
    if (!prev || addedAt >= (Number(prev.addedAt) || 0)) {
      favMap.set(f.userId, {
        userId: String(f.userId).slice(0, 80),
        name: String(f.name || 'Friend').slice(0, 24),
        addedAt,
      });
    }
  }
  const favoriteFriends = Array.from(favMap.values())
    .filter((f) => f.addedAt > (removedFriends[f.userId] ?? 0))
    .sort((a, b) => b.addedAt - a.addedAt)
    .slice(0, 50);

  return sanitizeState({
    ...newer,
    hunterName:
      newer.hunterName !== 'Aspirant'
        ? newer.hunterName
        : local.hunterName !== 'Aspirant'
          ? local.hunterName
          : rem.hunterName,
    streak: Math.max(local.streak, rem.streak, mergedToday > 0 ? 1 : 0),
    todaySolvedDate: mergedTodayDate,
    todaySolvedCount: mergedToday > 0 ? mergedToday : 0,
    totalSolved,
    totalCorrect,
    totalTimeSec: Math.max(local.totalTimeSec, rem.totalTimeSec),
    projectedTier2: Math.max(local.projectedTier2, rem.projectedTier2),
    gymBestQpm: Math.max(local.gymBestQpm ?? 0, rem.gymBestQpm ?? 0),
    solvedById,
    shadows: Array.from(shadowMap.values()),
    starredIds: Array.from(starredSet),
    starredMap,
    flaggedIds: Array.from(flaggedSet),
    pinnedFormulas: Array.from(pinnedFormulasSet),
    streakFreezeCount: Math.max(local.streakFreezeCount ?? 0, rem.streakFreezeCount ?? 0),
    owsProgress,
    dailyActivity,
    focusedMinutesByDate,
    questionNotes,
    speedBests,
    mockReports,
    customRotation,
    typeSrs,
    favoriteFriends,
    removedFriends,
    quantReports: mergeQuantReports(local.quantReports, rem.quantReports),
    mockHistory,
    chapterResume,
    conceptsProgress,
    quantPlan: (() => {
      const qp = newer.quantPlan ?? local.quantPlan ?? rem.quantPlan;
      if (!qp) return qp;
      return qp.startDate < '2027-01-01' ? { ...qp, startDate: '2027-01-01' } : qp;
    })(),
    gsPlan:
      rawRemEpoch === GS_RESET_EPOCH
        ? (() => {
            const gp = mergeGsPlans(local.gsPlan, rem.gsPlan, (rem._updatedAt ?? 0) > (local._updatedAt ?? 0));
            return gp && gp.startDate < '2027-01-01' ? { ...gp, startDate: '2027-01-01' } : gp;
          })()
        : local.gsPlan && local.gsPlan.startDate < '2027-01-01'
          ? { ...local.gsPlan, startDate: '2027-01-01' }
          : local.gsPlan,
    gsV2:
      rawRemEpoch === GS_RESET_EPOCH
        ? mergeGsV2(local.gsV2, rem.gsV2, (rem._updatedAt ?? 0) > (local._updatedAt ?? 0))
        : local.gsV2,
    gsResetEpoch: GS_RESET_EPOCH,
    balancedPlan: newer.balancedPlan ?? local.balancedPlan ?? rem.balancedPlan ?? false,
    dailyHours: newer.dailyHours ?? local.dailyHours ?? rem.dailyHours ?? 4,
    tipDismissed: Boolean(local.tipDismissed || rem.tipDismissed),
    accent: newer.accent ?? local.accent ?? rem.accent ?? 'indigo',
    _updatedAt: Math.max(local._updatedAt ?? 0, rem._updatedAt ?? 0, Date.now()),
  });
}

export type CloudSyncStatus = 'idle' | 'syncing' | 'synced' | 'error';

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
  authChecked: boolean;
  syncStatus: CloudSyncStatus;
  lastSyncTs: number | null;
  setTheme: (theme: ThemeMode) => void;
  setAccent: (accent: AccentMode) => void;
  cycleTheme: () => void;
  setTierMode: (tier: TierMode) => void;
  setBalancedPlan: (enabled: boolean) => void;
  setDailyHours: (hours: DailyHours) => void;
  saveMockReport: (report: Omit<ArchivedMockReport, 'savedAt'>) => void;
  recordCustomRotation: (items: Array<{ id: string; subject: string; topic: string; bookPattern?: string; subTopic?: string }>) => void;
  recordTypeSrsBatch: (entries: TypeSrsUpdateInput[]) => void;
  addFavoriteFriend: (friend: { userId: string; name: string }) => void;
  removeFavoriteFriend: (userId: string) => void;
  setSpeedModeBest: (mode: string, score: number) => void;
  setQuantBook: (book: 'aditya' | 'pinnacle' | 'pyq2526') => void;
  setChapterResume: (resume: ChapterResumeState | null) => void;
  setConceptsProgress: (progress: ConceptsProgressState | null) => void;
  setUsername: (name: string) => void;
  dismissTip: () => void;
  setAuthOpen: (open: boolean) => void;
  setUsernamePromptOpen: (open: boolean) => void;
  setSession: (session: AuthSessionInfo | null) => void;
  setAuthChecked: (checked: boolean) => void;
  setSyncMeta: (status: CloudSyncStatus, ts?: number | null) => void;
  applyMergedState: (merged: LegacyCompatibleState) => void;
  getSerializableState: () => LegacyCompatibleState;
  exportBackupJson: () => string;
  importBackupJson: (raw: string) => { ok: boolean; message: string };
  recordAnswer: (payload: {
    id: string;
    subject: string;
    topic: string;
    pid?: string;
    q: string;
    opts: string[];
    ans: number;
    sol: string;
    shortcut?: string;
    correct: boolean;
    sec: number;
    mistakeTag?: MistakeTag;
  }) => void;
  tagMistake: (id: string, tag: MistakeTag, fallbackShadow?: Omit<ShadowEntry, 'id' | 'level' | 'mistakeTag'>) => void;
  setQuestionNote: (id: string, note: string) => void;
  addFocusedMinutes: (mins: number) => void;
  toggleStarId: (id: string, snapshot?: StarredSnapshot) => void;
  toggleFlagId: (id: string) => void;
  togglePinnedFormula: (key: string) => void;
  setTargetTier2Cutoff: (score: number) => void;
  setTargetExamDate: (isoDate: string) => void;
  setQuantPlan: (plan: QuantPlanConfig) => void;
  setGsPlanMeta: (patch: { startDate?: string; pace?: GsPlanPace }) => void;
  toggleGsChapterDone: (chapterId: string) => void;
  advanceGsChapterPages: (chapterId: string, nextPagesRead: number, totalPages: number) => void;
  reviewGsChapter: (chapterId: string, remembered: boolean) => void;
  setGsChapterNote: (chapterId: string, note: string) => void;
  setGsV2Lang: (lang: 'en' | 'hi') => void;
  completeGsV2Episode: (payload: {
    episodeId: string;
    planChapterId: string;
    xpGain: number;
    missedCardIds: string[];
    passedCardIds: string[];
    allChapterDone?: boolean;
  }) => void;
  recordGsV2RevengeResult: (episodeId: string, cardId: string, correct: boolean) => void;
  submitGsV2CardReport: (report: Omit<GsV2CardReport, 'id' | 'createdAt'>) => void;
  submitQuantReport: (report: Omit<QuantQuestionReport, 'id' | 'createdAt'>) => QuantQuestionReport;
  removeQuantReport: (id: string) => void;
  clearQuantReports: () => void;
  recordGsStealthCard: (payload: {
    episodeId: string;
    cardId: string;
    correct: boolean;
    ms: number;
    confident?: boolean;
  }) => { trapTriggered: boolean; clearedTrap: boolean };
  toggleChapterMastered: (subject: string, chapter: string) => void;
  togglePatternFlag: (key: string) => void;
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
    topicStats?: Array<{
      subject: string;
      topic: string;
      subTopic?: string;
      right: number;
      wrong: number;
      skipped: number;
      sec: number;
    }>;
    wrongQuestions: Array<{
      id: string;
      subject: string;
      topic: string;
      subTopic?: string;
      targetSec?: number;
      passTag?: string;
      q: string;
      opts: string[];
      ans: number;
      sol: string;
      shortcut?: string;
      timeSpent?: number;
    }>;
  }) => void;
  recordOwsReview: (wordId: string, rating: 'forgot' | 'hard' | 'good') => void;
  reviewShadow: (id: string, correct: boolean, sec?: number) => { cleared: boolean; fixStreak: number };
  promoteShadow: (id: string) => void;
  removeShadow: (id: string) => void;
  setGymBestQpm: (qpm: number) => void;
}

const initial = readLegacyState();
applyThemeToDom(initial.theme);
applyAccentToDom(initial.accent ?? 'indigo');

export const useAppStore = create<AppStore>((set, get) => ({
  ...initial,
  dailyHours: initial.dailyHours ?? 4,
  tipDismissed: Boolean(initial.tipDismissed),
  authOpen: false,
  usernamePromptOpen: false,
  session: null,
  authChecked: false,
  syncStatus: 'idle',
  lastSyncTs: null,

  setTheme: (theme) => {
    applyThemeToDom(theme);
    writeLegacyPatch({ theme }, true);
    set({ theme });
  },

  setAccent: (accent) => {
    applyAccentToDom(accent);
    try {
      if (accent === 'indigo') localStorage.removeItem(ACCENT_KEY);
      else localStorage.setItem(ACCENT_KEY, accent);
    } catch {
      // ignore
    }
    writeLegacyPatch({ accent }, true);
    set({ accent });
  },

  cycleTheme: () => {
    const cur = get().theme;
    const next: ThemeMode = cur === 'dark' ? 'light' : cur === 'light' ? 'sepia' : 'dark';
    const doc = document as Document & { startViewTransition?: (cb: () => void) => void };
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (typeof doc.startViewTransition === 'function' && !reduceMotion) {
      doc.startViewTransition(() => get().setTheme(next));
    } else {
      get().setTheme(next);
    }
  },

  setTierMode: (tierMode) => {
    writeLegacyPatch({ tierMode }, true);
    set({ tierMode });
  },

  setBalancedPlan: (balancedPlan) => {
    try {
      localStorage.setItem(BALANCED_KEY, balancedPlan ? '1' : '0');
    } catch {
      // ignore
    }
    writeLegacyPatch({ balancedPlan }, true);
    set({ balancedPlan });
  },

  setDailyHours: (dailyHours) => {
    try {
      localStorage.setItem(HRS_KEY, String(dailyHours));
    } catch {
      // ignore
    }
    writeLegacyPatch({ dailyHours }, true);
    set({ dailyHours });
  },

  saveMockReport: (rep) => {
    const key = String(rep.paper.id || `${rep.paper.title}|${rep.rawScore}|${rep.maxScore}`);
    const cur = { ...(get().mockReports ?? {}) };
    delete cur[key];
    cur[key] = { ...rep, savedAt: Date.now() };
    const nextReports = trimMockReports(cur, 20);
    // Persist trimmed archive in unified cloud-synced store (+ keep compact local copy)
    writeLegacyPatch({ mockReports: nextReports }, true);
    set({ mockReports: nextReports });
  },

  setSpeedModeBest: (mode, score) => {
    const cur = get().speedBests ?? {};
    if (score <= (Number(cur[mode]) || 0)) return;
    const nextBests = { ...cur, [mode]: score };
    try {
      localStorage.setItem(SPEED_BESTS_KEY, JSON.stringify(nextBests));
    } catch {
      // ignore
    }
    writeLegacyPatch({ speedBests: nextBests }, true);
    set({ speedBests: nextBests });
  },

  setQuantBook: (quantBook) => {
    writeLegacyPatch({ quantBook }, true);
    set({ quantBook });
  },

  setChapterResume: (chapterResume) => {
    writeLegacyPatch({ chapterResume }, true);
    set({ chapterResume });
  },

  setConceptsProgress: (conceptsProgress) => {
    writeLegacyPatch({ conceptsProgress }, true);
    set({ conceptsProgress });
  },

  setUsername: (raw) => {
    const clean = raw.trim().slice(0, 24);
    if (clean.length < 2) return;
    writeLegacyPatch({ hunterName: clean }, true);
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
  setAuthChecked: (authChecked) => set({ authChecked }),
  setSyncMeta: (syncStatus, ts) =>
    set((s) => ({ syncStatus, lastSyncTs: ts !== undefined ? ts : s.lastSyncTs })),

  applyMergedState: (merged) => {
    applyThemeToDom(merged.theme);
    applyAccentToDom(merged.accent ?? 'indigo');
    try {
      const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
      const cur = raw ? JSON.parse(raw) : {};
      localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify({ ...cur, ...merged }));
    } catch {
      // ignore
    }
    set({
      ...merged,
      dailyHours: merged.dailyHours ?? 4,
      tipDismissed: Boolean(merged.tipDismissed),
    });
  },

  getSerializableState: () => {
    const st = get();
    return sanitizeState({
      theme: st.theme,
      accent: st.accent ?? 'indigo',
      tierMode: st.tierMode,
      dailyHours: st.dailyHours,
      balancedPlan: Boolean(st.balancedPlan),
      tipDismissed: Boolean(st.tipDismissed),
      hunterName: st.hunterName,
      streak: st.streak,
      totalSolved: st.totalSolved,
      totalCorrect: st.totalCorrect,
      totalTimeSec: st.totalTimeSec,
      todaySolvedDate: st.todaySolvedDate,
      todaySolvedCount: st.todaySolvedCount,
      projectedTier2: st.projectedTier2,
      targetExamDate: st.targetExamDate,
      quantBook: st.quantBook,
      quantPlan: st.quantPlan,
      gsPlan: st.gsPlan,
      gsV2: st.gsV2,
      gsResetEpoch: st.gsResetEpoch ?? GS_RESET_EPOCH,
      chapterResume: st.chapterResume,
      conceptsProgress: st.conceptsProgress,
      dailyActivity: st.dailyActivity,
      focusedMinutesByDate: st.focusedMinutesByDate,
      questionNotes: st.questionNotes,
      flaggedIds: st.flaggedIds,
      pinnedFormulas: st.pinnedFormulas,
      speedBests: st.speedBests,
      mockReports: st.mockReports,
      customRotation: st.customRotation,
      typeSrs: st.typeSrs,
      favoriteFriends: st.favoriteFriends,
      removedFriends: st.removedFriends,
      quantReports: st.quantReports,
      streakFreezeCount: st.streakFreezeCount,
      targetTier2Cutoff: st.targetTier2Cutoff,
      _updatedAt: st._updatedAt || Date.now(),
      shadows: st.shadows,
      solvedById: st.solvedById,
      starredIds: st.starredIds,
      starredMap: st.starredMap,
      mockHistory: st.mockHistory,
      patternStats: st.patternStats,
      owsProgress: st.owsProgress,
      gymBestQpm: st.gymBestQpm,
    });
  },

  exportBackupJson: () => {
    const payload = {
      app: 'CGL-Buddy',
      version: 2,
      exportedAt: new Date().toISOString(),
      state: get().getSerializableState(),
    };
    return JSON.stringify(payload, null, 2);
  },

  importBackupJson: (raw) => {
    try {
      const parsed = JSON.parse(raw) as { state?: Partial<LegacyCompatibleState> } & Partial<LegacyCompatibleState>;
      const candidate = parsed.state && typeof parsed.state === 'object' ? parsed.state : parsed;
      if (typeof candidate !== 'object' || candidate === null) {
        return { ok: false, message: 'Invalid backup file format.' };
      }
      const merged = mergeStates(get().getSerializableState(), candidate);
      get().applyMergedState(merged);
      scheduleCloudPush();
      return {
        ok: true,
        message: `Imported! Total solved: ${merged.totalSolved}, Mistakes: ${merged.shadows.length}, Mocks: ${merged.mockHistory.length}.`,
      };
    } catch {
      return { ok: false, message: 'Could not parse JSON backup file.' };
    }
  },

  recordAnswer: (p) => {
    const st = get();
    const today = getIstDateStr();
    const now = Date.now();
    const nextSolved = st.totalSolved + 1;
    const nextCorrect = st.totalCorrect + (p.correct ? 1 : 0);
    const nextTime = st.totalTimeSec + Math.max(0.5, Math.min(300, p.sec));
    const prevTodayCount = st.todaySolvedDate === today ? st.todaySolvedCount : 0;
    const prevRec = st.solvedById?.[p.id];
    const prevStreak = prevRec?.fixStreak ?? 0;
    const nextFixStreak = !p.correct ? 0 : prevRec?.needFix || prevRec?.ok === false || prevRec?.ok === 0 ? prevStreak + 1 : 0;
    const nextNeedFix = !p.correct ? true : (prevRec?.needFix ? nextFixStreak < 2 : false);

    // Update streak with automatic 1-day freeze protection + earn freeze at 50 Qs/day
    const yesterday = getIstDateStr(-1);
    const twoDaysAgo = getIstDateStr(-2);
    let nextStreak = st.streak || 1;
    let nextFreeze = st.streakFreezeCount ?? 0;
    if (st.todaySolvedDate !== today) {
      if (st.todaySolvedDate === yesterday) {
        nextStreak += 1;
      } else if (st.todaySolvedDate === twoDaysAgo && nextFreeze > 0) {
        nextFreeze -= 1;
        nextStreak += 1;
      } else {
        nextStreak = 1;
      }
    }
    const nextSolvedById = {
      ...(st.solvedById ?? {}),
      [p.id]: {
        ok: p.correct,
        ts: now,
        sec: Math.round(p.sec * 10) / 10,
        subject: p.subject,
        topic: p.topic,
        pid: p.pid ?? prevRec?.pid,
        needFix: nextNeedFix,
        fixStreak: nextFixStreak,
        mistakeTag: p.mistakeTag ?? prevRec?.mistakeTag,
      },
    };
    const nextTodayCount = countSolvedOnIstDate(nextSolvedById, today);
    if (nextTodayCount === 50 && prevTodayCount !== 50 && nextFreeze < 3) nextFreeze += 1;

    const nextDailyActivity = {
      ...(st.dailyActivity ?? {}),
      [today]: nextTodayCount,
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
          shortcut: p.shortcut,
          subject: p.subject,
          pattern: p.topic,
          level: 0,
          fixStreak: 0,
          mistakeTag: p.mistakeTag,
          createdTs: now,
          lastSec: Math.round(p.sec * 10) / 10,
          nextReviewTs: now + 8 * 3600 * 1000,
        },
        ...st.shadows,
      ];
    }

    const patch: Partial<LegacyCompatibleState> = {
      streak: nextStreak,
      streakFreezeCount: nextFreeze,
      totalSolved: nextSolved,
      totalCorrect: nextCorrect,
      totalTimeSec: nextTime,
      todaySolvedDate: today,
      todaySolvedCount: nextTodayCount,
      dailyActivity: nextDailyActivity,
      solvedById: nextSolvedById,
      shadows: nextShadows,
      _updatedAt: now,
    };
    writeLegacyPatch(patch, true);
    set(patch);
  },

  tagMistake: (id, tag, fallbackShadow) => {
    const st = get();
    const hasShadow = st.shadows.some((s) => s.id === id);
    const nextShadows = hasShadow
      ? st.shadows.map((s) => (s.id === id ? { ...s, mistakeTag: tag } : s))
      : fallbackShadow
        ? [
            {
              ...fallbackShadow,
              id,
              level: 0,
              fixStreak: 0,
              mistakeTag: tag,
              createdTs: Date.now(),
              nextReviewTs: Date.now() + 8 * 3600 * 1000,
            },
            ...st.shadows,
          ]
        : st.shadows;
    const prevRec = st.solvedById?.[id];
    const nextSolvedById = prevRec
      ? { ...(st.solvedById ?? {}), [id]: { ...prevRec, mistakeTag: tag } }
      : st.solvedById;
    const patch: Partial<LegacyCompatibleState> = {
      shadows: nextShadows,
      solvedById: nextSolvedById,
      _updatedAt: Date.now(),
    };
    writeLegacyPatch(patch, true);
    set(patch);
  },

  setQuestionNote: (id, note) => {
    const clean = note.slice(0, 240);
    const next = { ...(get().questionNotes ?? {}) };
    if (clean.trim()) next[id] = clean;
    else delete next[id];
    writeLegacyPatch({ questionNotes: next }, true);
    set({ questionNotes: next });
  },

  addFocusedMinutes: (mins) => {
    const add = Math.max(1, Math.round(mins));
    const today = getIstDateStr();
    const cur = get().focusedMinutesByDate ?? {};
    const next = { ...cur, [today]: (Number(cur[today]) || 0) + add };
    writeLegacyPatch({ focusedMinutesByDate: next }, true);
    set({ focusedMinutesByDate: next });
  },

  toggleStarId: (id, snapshot) => {
    const cur = get().starredIds ?? [];
    const removing = cur.includes(id);
    const next = removing ? cur.filter((x) => x !== id) : [id, ...cur];
    const nextMap = { ...(get().starredMap ?? {}) };
    if (removing) delete nextMap[id];
    else if (snapshot) nextMap[id] = snapshot;
    writeLegacyPatch({ starredIds: next, starredMap: nextMap }, true);
    set({ starredIds: next, starredMap: nextMap });
  },

  toggleFlagId: (id) => {
    const cur = get().flaggedIds ?? [];
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [id, ...cur];
    writeLegacyPatch({ flaggedIds: next }, true);
    set({ flaggedIds: next });
  },

  togglePinnedFormula: (key) => {
    const cur = get().pinnedFormulas ?? [];
    const next = cur.includes(key) ? cur.filter((x) => x !== key) : [key, ...cur];
    writeLegacyPatch({ pinnedFormulas: next }, true);
    set({ pinnedFormulas: next });
  },

  setTargetTier2Cutoff: (score) => {
    const clean = Math.max(200, Math.min(390, Math.round(score)));
    writeLegacyPatch({ targetTier2Cutoff: clean }, true);
    set({ targetTier2Cutoff: clean });
  },

  setTargetExamDate: (isoDate) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return;
    writeLegacyPatch({ targetExamDate: isoDate }, true);
    set({ targetExamDate: isoDate });
  },

  setQuantPlan: (plan) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(plan.startDate)) return;
    const cleanDays: Record<string, number> = {};
    if (plan.chapterDays && typeof plan.chapterDays === 'object') {
      for (const [k, v] of Object.entries(plan.chapterDays)) {
        const n = Math.round(Number(v));
        if (k && Number.isFinite(n) && n >= 1 && n <= 30) cleanDays[k] = n;
      }
    }
    const clean: QuantPlanConfig = {
      startDate: plan.startDate,
      pace: plan.pace === 'sprint' || plan.pace === 'steady' ? plan.pace : 'standard',
      ...(Object.keys(cleanDays).length > 0 ? { chapterDays: cleanDays } : {}),
    };
    writeLegacyPatch({ quantPlan: clean }, true);
    set({ quantPlan: clean });
  },

  setGsPlanMeta: (patch) => {
    const cur = sanitizeGsPlan(get().gsPlan) ?? {
      startDate: getIstDateStr(),
      pace: 'balanced' as GsPlanPace,
      chapters: {},
    };
    const next: GsPlanConfig = {
      ...cur,
      ...(patch.startDate && /^\d{4}-\d{2}-\d{2}$/.test(patch.startDate) ? { startDate: patch.startDate } : {}),
      ...(patch.pace === 'steady' || patch.pace === 'balanced' || patch.pace === 'sprint' ? { pace: patch.pace } : {}),
    };
    writeLegacyPatch({ gsPlan: next }, true);
    set({ gsPlan: next });
  },

  toggleGsChapterDone: (chapterId) => {
    const todayStr = getIstDateStr();
    const now = Date.now();
    const cur = sanitizeGsPlan(get().gsPlan) ?? { startDate: todayStr, pace: 'balanced' as GsPlanPace, chapters: {} };
    const existing = cur.chapters[chapterId];
    const nextDone = !existing?.done;
    const nextEntry: GsChapterProgress = nextDone
      ? {
          ...existing,
          done: true,
          doneAt: existing?.doneAt ?? now,
          box: existing?.box ?? 1,
          dueDate: addDaysIst(todayStr, GS_SRS_INTERVALS[1]),
          reviews: existing?.reviews ?? 0,
          updatedAt: now,
        }
      : {
          ...(existing?.note ? { note: existing.note } : {}),
          done: false,
          updatedAt: now,
        };
    const next: GsPlanConfig = {
      ...cur,
      chapters: { ...cur.chapters, [chapterId]: nextEntry },
    };
    writeLegacyPatch({ gsPlan: next }, true);
    set({ gsPlan: next });
  },

  advanceGsChapterPages: (chapterId, nextPagesRead, totalPages) => {
    const todayStr = getIstDateStr();
    const now = Date.now();
    const cur = sanitizeGsPlan(get().gsPlan) ?? { startDate: todayStr, pace: 'balanced' as GsPlanPace, chapters: {} };
    const existing = cur.chapters[chapterId] ?? {};
    const finished = nextPagesRead >= totalPages;
    const nextEntry: GsChapterProgress = finished
      ? {
          ...existing,
          done: true,
          pagesRead: totalPages,
          doneAt: existing.doneAt ?? now,
          box: existing.box ?? 1,
          dueDate: addDaysIst(todayStr, GS_SRS_INTERVALS[1]),
          reviews: existing.reviews ?? 0,
          updatedAt: now,
        }
      : {
          ...existing,
          done: false,
          pagesRead: Math.max(0, Math.round(nextPagesRead)),
          updatedAt: now,
        };
    const next: GsPlanConfig = {
      ...cur,
      chapters: { ...cur.chapters, [chapterId]: nextEntry },
    };
    writeLegacyPatch({ gsPlan: next }, true);
    set({ gsPlan: next });
  },

  reviewGsChapter: (chapterId, remembered) => {
    const todayStr = getIstDateStr();
    const now = Date.now();
    const cur = sanitizeGsPlan(get().gsPlan) ?? { startDate: todayStr, pace: 'balanced' as GsPlanPace, chapters: {} };
    const existing = cur.chapters[chapterId] ?? { done: true, doneAt: now, box: 1 as const, reviews: 0 };
    const curBox = (existing.box ?? 1) as 1 | 2 | 3 | 4 | 5;
    const nextBox = remembered ? (Math.min(5, curBox + 1) as 1 | 2 | 3 | 4 | 5) : 1;
    const nextEntry: GsChapterProgress = {
      ...existing,
      done: true,
      doneAt: existing.doneAt ?? now,
      box: nextBox,
      dueDate: addDaysIst(todayStr, GS_SRS_INTERVALS[nextBox]),
      reviews: (existing.reviews ?? 0) + 1,
      updatedAt: now,
    };
    const next: GsPlanConfig = {
      ...cur,
      chapters: { ...cur.chapters, [chapterId]: nextEntry },
    };
    writeLegacyPatch({ gsPlan: next }, true);
    set({ gsPlan: next });
  },

  setGsChapterNote: (chapterId, note) => {
    const todayStr = getIstDateStr();
    const now = Date.now();
    const cur = sanitizeGsPlan(get().gsPlan) ?? { startDate: todayStr, pace: 'balanced' as GsPlanPace, chapters: {} };
    const existing = cur.chapters[chapterId] ?? {};
    const cleanNote = note.trim().slice(0, 280);
    const nextEntry: GsChapterProgress = {
      ...existing,
      ...(cleanNote ? { note: cleanNote } : { note: undefined }),
      updatedAt: now,
    };
    const next: GsPlanConfig = {
      ...cur,
      chapters: { ...cur.chapters, [chapterId]: nextEntry },
    };
    writeLegacyPatch({ gsPlan: next }, true);
    set({ gsPlan: next });
  },

  setGsV2Lang: (lang) => {
    const cur = sanitizeGsV2(get().gsV2) ?? { lang: 'en' as const, xp: 0, episodes: {}, revengeQueue: {} };
    const next: GsV2State = { ...cur, lang, updatedAt: Date.now() };
    writeLegacyPatch({ gsV2: next }, true);
    set({ gsV2: next });
  },

  completeGsV2Episode: ({ episodeId, planChapterId, xpGain, missedCardIds, passedCardIds, allChapterDone }) => {
    const now = Date.now();
    const todayStr = getIstDateStr();
    const cur = sanitizeGsV2(get().gsV2) ?? { lang: 'en' as const, xp: 0, episodes: {}, revengeQueue: {} };
    const prevEp = cur.episodes[episodeId];
    const nextStage = prevEp?.completed
      ? (Math.min(4, prevEp.recallStage + 1) as 0 | 1 | 2 | 3 | 4)
      : (0 as const);
    const daysAhead = GS_V2_RECALL_DAYS[nextStage] ?? 1;
    const nextEp: GsV2EpisodeProgress = {
      completed: true,
      recallStage: nextStage,
      nextReviewAt: now + daysAhead * 86_400_000,
      xpEarned: (prevEp?.xpEarned ?? 0) + Math.max(0, Math.round(xpGain)),
      updatedAt: now,
    };
    const nextRevenge: Record<string, GsV2RevengeItem> = { ...cur.revengeQueue };
    const nextCleared: Record<string, number> = { ...(cur.revengeClearedAt ?? {}) };
    for (const cid of missedCardIds) {
      const k = `${episodeId}::${cid}`;
      nextRevenge[k] = { episodeId, cardId: cid, streakToClear: 0, addedAt: now };
    }
    for (const cid of passedCardIds) {
      const k = `${episodeId}::${cid}`;
      const existing = nextRevenge[k];
      if (!existing) continue;
      if (existing.streakToClear + 1 >= 2) {
        delete nextRevenge[k];
        nextCleared[k] = now;
      } else {
        nextRevenge[k] = { ...existing, streakToClear: existing.streakToClear + 1 };
      }
    }
    const trimmedCleared = trimTimestampMap(nextCleared, 400);
    const nextEpisodes = { ...cur.episodes, [episodeId]: nextEp };
    const nextXp = Object.values(nextEpisodes).reduce((s, e) => s + (e.xpEarned || 0), 0);
    const nextGsV2: GsV2State = {
      ...cur,
      xp: Math.max(nextXp, cur.xp + Math.max(0, Math.round(xpGain))),
      episodes: nextEpisodes,
      revengeQueue: nextRevenge,
      ...(Object.keys(trimmedCleared).length > 0 ? { revengeClearedAt: trimmedCleared } : {}),
      updatedAt: now,
    };

    // Auto-mark chapter done in gsPlan once all episodes of that chapter are finished
    let nextGsPlan = get().gsPlan;
    if (allChapterDone && planChapterId) {
      const pCur = sanitizeGsPlan(nextGsPlan) ?? { startDate: todayStr, pace: 'balanced' as GsPlanPace, chapters: {} };
      const existingCh = pCur.chapters[planChapterId] ?? {};
      nextGsPlan = {
        ...pCur,
        chapters: {
          ...pCur.chapters,
          [planChapterId]: {
            ...existingCh,
            done: true,
            doneAt: existingCh.doneAt ?? now,
            box: existingCh.box ?? 1,
            dueDate: addDaysIst(todayStr, GS_SRS_INTERVALS[1]),
            reviews: existingCh.reviews ?? 0,
            updatedAt: now,
          },
        },
      };
      writeLegacyPatch({ gsV2: nextGsV2, gsPlan: nextGsPlan }, true);
      set({ gsV2: nextGsV2, gsPlan: nextGsPlan });
      return;
    }

    writeLegacyPatch({ gsV2: nextGsV2 }, true);
    set({ gsV2: nextGsV2 });
  },

  recordGsV2RevengeResult: (episodeId, cardId, correct) => {
    const now = Date.now();
    const cur = sanitizeGsV2(get().gsV2) ?? { lang: 'en' as const, xp: 0, episodes: {}, revengeQueue: {} };
    const k = `${episodeId}::${cardId}`;
    const existing = cur.revengeQueue[k];
    const nextRevenge = { ...cur.revengeQueue };
    const nextCleared: Record<string, number> = { ...(cur.revengeClearedAt ?? {}) };
    if (correct) {
      if (existing && existing.streakToClear + 1 >= 2) {
        delete nextRevenge[k];
        nextCleared[k] = now;
      } else if (existing) {
        nextRevenge[k] = { ...existing, streakToClear: existing.streakToClear + 1 };
      }
    } else {
      nextRevenge[k] = { episodeId, cardId, streakToClear: 0, addedAt: now };
    }
    const trimmedCleared = trimTimestampMap(nextCleared, 400);
    const nextGsV2: GsV2State = {
      ...cur,
      xp: cur.xp + (correct ? 10 : 0),
      revengeQueue: nextRevenge,
      ...(Object.keys(trimmedCleared).length > 0 ? { revengeClearedAt: trimmedCleared } : {}),
      updatedAt: now,
    };
    writeLegacyPatch({ gsV2: nextGsV2 }, true);
    set({ gsV2: nextGsV2 });
  },

  submitGsV2CardReport: (report) => {
    const now = Date.now();
    const cur = sanitizeGsV2(get().gsV2) ?? { lang: 'en' as const, xp: 0, episodes: {}, revengeQueue: {} };
    const item: GsV2CardReport = {
      ...report,
      id: `rpt_${now}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: now,
    };
    const nextGsV2: GsV2State = {
      ...cur,
      reports: [...(cur.reports ?? []), item].slice(-50),
      updatedAt: now,
    };
    writeLegacyPatch({ gsV2: nextGsV2 }, true);
    set({ gsV2: nextGsV2 });
  },

  submitQuantReport: (report) => {
    const now = Date.now();
    const cur = sanitizeQuantReports(get().quantReports);
    const existing = cur.find((r) => r.questionId === report.questionId && r.status === 'open');
    const item: QuantQuestionReport = {
      ...report,
      id: existing?.id ?? `qrpt_${now}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: now,
    };
    const next = [item, ...cur.filter((r) => r.questionId !== report.questionId)].slice(0, 100);
    writeLegacyPatch({ quantReports: next }, true);
    set({ quantReports: next });
    return item;
  },

  removeQuantReport: (id) => {
    const next = sanitizeQuantReports(get().quantReports).filter((r) => r.id !== id);
    writeLegacyPatch({ quantReports: next }, true);
    set({ quantReports: next });
  },

  clearQuantReports: () => {
    writeLegacyPatch({ quantReports: [] }, true);
    set({ quantReports: [] });
  },

  recordGsStealthCard: ({ episodeId, cardId, correct, ms, confident }) => {
    const now = Date.now();
    const todayStr = getIstDateStr();
    const cur = sanitizeGsV2(get().gsV2) ?? { lang: 'en' as const, xp: 0, episodes: {}, revengeQueue: {} };
    const k = `${episodeId}::${cardId}`;
    const prevSrs = cur.cardSrs?.[k];
    const nextSrs = computeNextCardSrs(prevSrs, { correct, ms, confident, nowMs: now });
    const nextCardSrs = { ...(cur.cardSrs ?? {}), [k]: nextSrs };

    const nextRevenge = { ...cur.revengeQueue };
    const nextCleared: Record<string, number> = { ...(cur.revengeClearedAt ?? {}) };
    const wasInRevenge = Boolean(nextRevenge[k]);
    const wasTrap = Boolean(prevSrs?.trap);
    if (!correct) {
      nextRevenge[k] = { episodeId, cardId, streakToClear: 0, addedAt: now };
    } else if (wasInRevenge) {
      if (nextRevenge[k].streakToClear + 1 >= 2 || (ms < 4000 && !confident)) {
        delete nextRevenge[k];
        nextCleared[k] = now;
      } else {
        nextRevenge[k] = { ...nextRevenge[k], streakToClear: nextRevenge[k].streakToClear + 1 };
      }
    }
    const trimmedCleared = trimTimestampMap(nextCleared, 400);

    const clearedTrap = Boolean(correct && (wasTrap || (wasInRevenge && !nextRevenge[k])));
    const trapTriggered = Boolean(!correct && confident);
    const prevDayCnt = cur.dailyCardsDate === todayStr ? cur.dailyCardsCount ?? 0 : 0;
    const prevTrapsCnt = cur.dailyCardsDate === todayStr ? cur.trapsClearedToday ?? 0 : 0;
    const xpDelta = correct ? (ms < 4000 ? 12 : 8) : 0;

    const nextGsV2: GsV2State = {
      ...cur,
      xp: cur.xp + xpDelta,
      revengeQueue: nextRevenge,
      ...(Object.keys(trimmedCleared).length > 0 ? { revengeClearedAt: trimmedCleared } : {}),
      cardSrs: nextCardSrs,
      dailyCardsDate: todayStr,
      dailyCardsCount: prevDayCnt + 1,
      trapsClearedToday: prevTrapsCnt + (clearedTrap ? 1 : 0),
      updatedAt: now,
    };
    writeLegacyPatch({ gsV2: nextGsV2 }, true);
    set({ gsV2: nextGsV2 });
    return { trapTriggered, clearedTrap };
  },

  toggleChapterMastered: (subject, chapter) => {
    const key = `ch::${subject}::${chapter}`;
    const cur = get().patternStats ?? {};
    const nextVal = !cur[key]?.mastered;
    const nextStats = { ...cur, [key]: { ...(cur[key] ?? {}), mastered: nextVal } };
    writeLegacyPatch({ patternStats: nextStats }, true);
    set({ patternStats: nextStats });
  },

  togglePatternFlag: (key) => {
    const cur = get().patternStats ?? {};
    const nextVal = !cur[key]?.mastered;
    const nextStats = { ...cur, [key]: { ...(cur[key] ?? {}), mastered: nextVal } };
    writeLegacyPatch({ patternStats: nextStats }, true);
    set({ patternStats: nextStats });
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
      topicStats: a.topicStats,
    };
    const nextHistory = [entry, ...st.mockHistory].slice(0, 60);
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
        shortcut: w.shortcut,
        subject: w.subject,
        pattern: w.topic,
        subTopic: w.subTopic,
        targetSec: w.targetSec,
        passTag: w.passTag,
        level: 0,
        fixStreak: 0,
        createdTs: now,
        lastSec: w.timeSpent ? Math.round(w.timeSpent * 10) / 10 : undefined,
        nextReviewTs: now + 8 * 3600 * 1000,
      }));
    const nextShadows = [...addedShadows, ...st.shadows];

    const patch: Partial<LegacyCompatibleState> = {
      mockHistory: nextHistory,
      projectedTier2: nextProj,
      shadows: nextShadows,
      _updatedAt: now,
    };
    writeLegacyPatch(patch, true);
    set(patch);
  },

  recordOwsReview: (wordId, rating) => {
    const cur = get().owsProgress ?? {};
    const prev = cur[wordId] ?? { box: 1, reps: 0 };
    const box =
      rating === 'forgot'
        ? 1
        : rating === 'hard'
          ? Math.max(1, prev.box ?? 1)
          : Math.min(5, (prev.box ?? 1) + 1);
    const days = rating === 'forgot' ? 0 : rating === 'hard' ? 1 : [1, 2, 4, 8, 16][box - 1] ?? 16;
    const nextDue = getIstDateStr(days);
    const nextOws = { ...cur, [wordId]: { box, due: nextDue, reps: (prev.reps ?? 0) + 1, lastDate: getIstDateStr() } };
    writeLegacyPatch({ owsProgress: nextOws }, true);
    set({ owsProgress: nextOws });
  },

  reviewShadow: (id, correct, sec) => {
    const now = Date.now();
    const st = get();
    let cleared = false;
    let nextStreak = 0;
    const roundedSec = sec && sec > 0 ? Math.round(Math.min(300, sec) * 10) / 10 : undefined;

    if (correct) {
      const target = st.shadows.find((s) => s.id === id);
      nextStreak = (target?.fixStreak ?? 0) + 1;
      if (nextStreak >= 2) {
        cleared = true;
        const nextShadows = st.shadows.filter((s) => s.id !== id);
        const prevRec = st.solvedById?.[id];
        const nextSolvedById = prevRec
          ? {
              ...(st.solvedById ?? {}),
              [id]: { ...prevRec, needFix: false, fixStreak: 2, sec: roundedSec ?? prevRec.sec, ts: now },
            }
          : st.solvedById;
        writeLegacyPatch({ shadows: nextShadows, solvedById: nextSolvedById }, true);
        set({ shadows: nextShadows, solvedById: nextSolvedById });
      } else {
        const nextShadows = st.shadows.map((s) =>
          s.id === id
            ? {
                ...s,
                fixStreak: nextStreak,
                level: Math.min(4, (s.level ?? 0) + 1),
                prevSec: roundedSec !== undefined ? s.lastSec : s.prevSec,
                lastSec: roundedSec !== undefined ? roundedSec : s.lastSec,
                nextReviewTs: now + 24 * 3600 * 1000,
              }
            : s
        );
        writeLegacyPatch({ shadows: nextShadows }, true);
        set({ shadows: nextShadows });
      }
    } else {
      const nextShadows = st.shadows.map((s) =>
        s.id === id
          ? {
              ...s,
              fixStreak: 0,
              level: 0,
              prevSec: roundedSec !== undefined ? s.lastSec : s.prevSec,
              lastSec: roundedSec !== undefined ? roundedSec : s.lastSec,
              nextReviewTs: now + 8 * 3600 * 1000,
            }
          : s
      );
      writeLegacyPatch({ shadows: nextShadows }, true);
      set({ shadows: nextShadows });
    }
    return { cleared, fixStreak: nextStreak };
  },

  promoteShadow: (id) => {
    const now = Date.now();
    const next = get().shadows.map((s) =>
      s.id === id
        ? {
            ...s,
            level: Math.min(4, (s.level ?? 0) + 1),
            nextReviewTs: now + 24 * 3600 * 1000 * Math.pow(2, s.level ?? 0),
          }
        : s
    );
    writeLegacyPatch({ shadows: next }, true);
    set({ shadows: next });
  },

  removeShadow: (id) => {
    const next = get().shadows.filter((s) => s.id !== id);
    writeLegacyPatch({ shadows: next }, true);
    set({ shadows: next });
  },

  setGymBestQpm: (qpm) => {
    const cur = get().gymBestQpm ?? 0;
    if (qpm > cur) {
      writeLegacyPatch({ gymBestQpm: qpm }, true);
      set({ gymBestQpm: qpm });
    }
  },

  recordCustomRotation: (items) => {
    if (!items.length) return;
    const now = Date.now();
    const cur = get().customRotation ?? { qLastSeen: {}, typeLastSeen: {} };
    const qLastSeen: Record<string, number> = { ...cur.qLastSeen };
    const typeLastSeen: Record<string, number> = { ...cur.typeLastSeen };
    for (const it of items) {
      if (it.id) qLastSeen[String(it.id)] = now;
      const rawType = (it.bookPattern || it.subTopic || 'General').trim().toLowerCase();
      if (it.subject && it.topic) {
        typeLastSeen[`${it.subject}::${it.topic}::${rawType}`] = now;
      }
    }
    const next = trimCustomRotation({ qLastSeen, typeLastSeen });
    writeLegacyPatch({ customRotation: next }, true);
    set({ customRotation: next });
  },

  recordTypeSrsBatch: (entries) => {
    if (!entries.length) return;
    const today = getIstDateStr();
    const now = Date.now();
    const cur: Record<string, TypeSrsEntry> = { ...(get().typeSrs ?? {}) };
    for (const input of entries) {
      if (!input.chapter) continue;
      const preview = evaluateTypeSrsUpdate(undefined, input, today, now);
      const updated = evaluateTypeSrsUpdate(cur[preview.key], input, today, now);
      cur[updated.key] = updated;
    }
    const next = trimTypeSrs(cur);
    writeLegacyPatch({ typeSrs: next }, true);
    set({ typeSrs: next });
  },

  addFavoriteFriend: (friend) => {
    const uid = String(friend.userId || '').trim().slice(0, 80);
    if (!uid) return;
    const name = String(friend.name || 'Friend').trim().slice(0, 24) || 'Friend';
    const prev = (get().favoriteFriends ?? []).filter((f) => f.userId !== uid);
    const next = [{ userId: uid, name, addedAt: Date.now() }, ...prev].slice(0, 50);
    const nextRemoved = { ...(get().removedFriends ?? {}) };
    delete nextRemoved[uid];
    writeLegacyPatch({ favoriteFriends: next, removedFriends: nextRemoved }, true);
    set({ favoriteFriends: next, removedFriends: nextRemoved });
  },

  removeFavoriteFriend: (userId) => {
    const uid = String(userId || '').trim();
    const next = (get().favoriteFriends ?? []).filter((f) => f.userId !== uid);
    const nextRemoved = { ...(get().removedFriends ?? {}), [uid]: Date.now() };
    writeLegacyPatch({ favoriteFriends: next, removedFriends: nextRemoved }, true);
    set({ favoriteFriends: next, removedFriends: nextRemoved });
  },
}));
