import { ADITYA_CHAPTERS, type PracticeSubject, fetchAllBankCounts, fetchSubjectQuestions, fetchTopicQuestions } from './banks';
import { type ArchivedMockReport, type CustomRotationState, type DailyMode, type ShadowEntry, type SolvedRecord, type TierMode, getPaperSpec } from './types';

export interface MockPassage {
  id: string;
  type?: string;
  theme?: string;
  text: string;
}

export interface MockQuestion {
  id: string;
  subject: string;
  topic: string;
  subTopic?: string;
  /** Exact official book Type/pattern string (e.g. "Type II: Train Passes a Bridge...") for targeted revision. */
  bookPattern?: string;
  year?: string | number;
  shift?: string;
  isPyq?: boolean;
  passTag?: string;
  timeSec?: number;
  passage?: MockPassage;
  q: string;
  opts: string[];
  ans: number;
  sol: string;
  shortcut?: string;
}

export interface MockSection {
  name: string;
  subject: string;
  mins: number;
  questions: MockQuestion[];
}

export type ShiftTier = 'Easy' | 'Moderate' | 'Hard';

export interface BuiltMockPaper {
  id: string;
  title: string;
  tier: TierMode;
  pos: number;
  neg: number;
  maxScore: number;
  /** Secret shift difficulty used ONLY after submit for realistic SSC normalization simulation (never shown before/during CBT). */
  shiftTier?: ShiftTier;
  dailyMeta?: { date: string; mode: DailyMode; tier: TierMode; weekId: string };
  sections: MockSection[];
}

function assignHiddenShift(seedStr: string): ShiftTier {
  const bucket = hashSeed(`shift|${seedStr}`) % 10;
  if (bucket < 3) return 'Easy';
  if (bucket < 7) return 'Moderate';
  return 'Hard';
}

/** Computes realistic SSC-style normalized score estimate (revealed ONLY on Post-Mock Report & PDF). */
export function computeNormalizedScore(rawScore: number, maxScore: number, shift?: ShiftTier): {
  shift: ShiftTier;
  delta: number;
  normalized: number;
} {
  const tier: ShiftTier = shift ?? 'Moderate';
  const scale = maxScore >= 300 ? 1.85 : maxScore >= 180 ? 1.0 : maxScore / 200;
  const rawDelta = tier === 'Hard' ? 11.5 * scale : tier === 'Easy' ? -4.5 * scale : 2.0 * scale;
  const delta = Math.round(rawDelta * 10) / 10;
  const normalized = Math.max(0, Math.min(maxScore, Math.round((rawScore + delta) * 100) / 100));
  return { shift: tier, delta, normalized };
}

export interface MockIndexEntry {
  id: string;
  title: string;
  subtitle?: string;
  tier?: TierMode;
  yearTag?: string;
  patternGroup?: string;
  pairId?: string;
  file: string;
  curatedCount?: number;
}

export type DailyScheduleMap = Record<string, Partial<Record<DailyMode, string>>>;

interface MockIndexPayload {
  version?: string;
  scheduleAnchorDate?: string;
  dailySchedule?: DailyScheduleMap;
  papers?: MockIndexEntry[];
}

let cachedIndex: MockIndexEntry[] | null = null;
let cachedSchedule: DailyScheduleMap = {};
let cachedAnchorDate = '2026-12-26';

const MOCK_DATA_VERSION = 'v167';

async function loadMockIndexPayload(): Promise<{ papers: MockIndexEntry[]; dailySchedule: DailyScheduleMap; anchorDate: string }> {
  if (cachedIndex) {
    return { papers: cachedIndex, dailySchedule: cachedSchedule, anchorDate: cachedAnchorDate };
  }
  const res = await fetch(`./mocks/index.json?v=${MOCK_DATA_VERSION}`);
  if (!res.ok) throw new Error(`Could not load mock index (${res.status})`);
  const data = (await res.json()) as MockIndexPayload;
  cachedIndex = Array.isArray(data.papers) ? data.papers : [];
  cachedSchedule = data.dailySchedule && typeof data.dailySchedule === 'object' ? data.dailySchedule : {};
  cachedAnchorDate = typeof data.scheduleAnchorDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.scheduleAnchorDate)
    ? data.scheduleAnchorDate
    : '2026-12-26';
  return { papers: cachedIndex, dailySchedule: cachedSchedule, anchorDate: cachedAnchorDate };
}

export async function loadMockIndex(): Promise<MockIndexEntry[]> {
  const { papers } = await loadMockIndexPayload();
  return papers;
}

export async function loadDailySchedulePayload(): Promise<{
  papers: MockIndexEntry[];
  dailySchedule: DailyScheduleMap;
  anchorDate: string;
}> {
  return loadMockIndexPayload();
}

function dayOffsetFromAnchor(dateStr: string, anchorStr: string): number {
  const d = Date.parse(`${dateStr}T00:00:00Z`);
  const a = Date.parse(`${anchorStr}T00:00:00Z`);
  if (Number.isNaN(d) || Number.isNaN(a)) return 0;
  return Math.max(0, Math.floor((d - a) / 86_400_000));
}

function normQuestion(raw: Record<string, unknown>, fallbackSubj: string, idx: number): MockQuestion | null {
  const q = String(raw.q ?? '').trim();
  const opts = Array.isArray(raw.opts) ? raw.opts.map(String) : [];
  if (!q || opts.length < 2) return null;
  const rawPassage = raw.passage as Record<string, unknown> | undefined;
  const passage: MockPassage | undefined =
    rawPassage && typeof rawPassage.text === 'string' && rawPassage.text.trim()
      ? {
          id: String(rawPassage.id ?? ''),
          type: rawPassage.type ? String(rawPassage.type) : undefined,
          theme: rawPassage.theme ? String(rawPassage.theme) : undefined,
          text: rawPassage.text.trim(),
        }
      : undefined;
  return {
    id: String(raw._dbId ?? raw.id ?? `${fallbackSubj}_${idx}`),
    subject: String(raw.subject ?? fallbackSubj),
    topic: String(raw.topic ?? raw.pattern ?? fallbackSubj),
    subTopic: raw.subTopic ? String(raw.subTopic) : undefined,
    passTag: raw.passTag ? String(raw.passTag) : undefined,
    timeSec: typeof raw.timeSec === 'number' ? raw.timeSec : undefined,
    passage,
    q,
    opts,
    ans: Number(raw.ans) || 0,
    sol: String(raw.sol ?? ''),
    shortcut: raw.shortcut ? String(raw.shortcut) : undefined,
  };
}

function parseShiftTier(raw: unknown, seed: string): ShiftTier {
  if (raw === 'Easy' || raw === 'Moderate' || raw === 'Hard') return raw;
  return assignHiddenShift(seed);
}

export async function loadCuratedPaper(entry: MockIndexEntry): Promise<BuiltMockPaper> {
  const res = await fetch(`./${entry.file}?v=${MOCK_DATA_VERSION}`);
  if (!res.ok) throw new Error(`Failed to load paper (${res.status})`);
  const json = (await res.json()) as {
    id: string;
    title: string;
    tier?: TierMode;
    shiftTier?: ShiftTier;
    sections?: Array<{ name: string; subject: string; mins?: number; questions?: Array<Record<string, unknown>> }>;
  };
  const tier: TierMode = json.tier === 'T2' ? 'T2' : 'T1';
  const pos = tier === 'T2' ? 3 : 2;
  const neg = tier === 'T2' ? 1 : 0.5;
  const sections: MockSection[] = (json.sections ?? []).map((sec) => {
    const questions = (sec.questions ?? [])
      .map((q, i) => normQuestion(q, sec.subject, i))
      .filter((x): x is MockQuestion => x !== null);
    const defaultT2Mins =
      sec.subject === 'English' ? 40 : sec.subject === 'GA' || sec.subject === 'GS' ? 20 : sec.subject === 'Computer' ? 15 : 30;
    return {
      name: sec.name,
      subject: sec.subject,
      mins: Number(sec.mins) > 0 ? Number(sec.mins) : tier === 'T1' ? 15 : defaultT2Mins,
      questions,
    };
  });
  const totalQs = sections.reduce((s, x) => s + x.questions.length, 0);
  const paperId = json.id || entry.id;
  return {
    id: paperId,
    title: json.title || entry.title,
    tier,
    pos,
    neg,
    maxScore: totalQs * pos,
    shiftTier: parseShiftTier(json.shiftTier, paperId),
    sections,
  };
}

export async function loadSectionalFromPaper(entry: MockIndexEntry, subject: string): Promise<BuiltMockPaper> {
  const full = await loadCuratedPaper(entry);
  const norm = subject === 'GS' ? 'GA' : subject;
  const sec = full.sections.find((s) => s.subject === subject || s.subject === norm);
  if (!sec) throw new Error(`Section ${subject} not found in ${entry.title}`);
  return {
    id: `${full.id}_sec_${norm.toLowerCase()}`,
    title: `${full.title} · ${sec.name}`,
    tier: full.tier,
    pos: full.pos,
    neg: full.neg,
    maxScore: sec.questions.length * full.pos,
    shiftTier: assignHiddenShift(`${full.id}_sec_${norm.toLowerCase()}`),
    sections: [sec],
  };
}

/** Loads matching Reasoning + Quant standalone files together as a combined 50-Q · 30m locked-section paper. */
export async function loadCombinedPair(pairId: string, label?: string): Promise<BuiltMockPaper> {
  const index = await loadMockIndex();
  const members = index.filter((p) => p.pairId === pairId);
  if (members.length < 2) throw new Error(`Pair ${pairId} is incomplete`);
  // Reasoning first, Quant second (authentic CGL section order)
  const ordered = [...members].sort((a, b) =>
    a.patternGroup === 'REA-SPRINT' ? -1 : b.patternGroup === 'REA-SPRINT' ? 1 : 0
  );
  const loaded = await Promise.all(ordered.map((m) => loadCuratedPaper(m)));
  const sections = loaded.flatMap((p) => p.sections);
  const totalQs = sections.reduce((s, x) => s + x.questions.length, 0);
  const suffix = label ?? pairId.replace(/^qr_2027_/, 'Set ');
  return {
    id: pairId,
    title: `Daily Quant & Reasoning · ${suffix}`,
    tier: 'T1',
    pos: 2,
    neg: 0.5,
    maxScore: totalQs * 2,
    shiftTier: loaded[0]?.shiftTier ?? assignHiddenShift(pairId),
    sections,
  };
}

/** Deterministic seeded PRNG so every user on the same date gets the exact same paper */
function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededShuffle<T>(arr: T[], seedStr: string): T[] {
  const copy = arr.slice();
  let s = hashSeed(seedStr) || 1;
  for (let i = copy.length - 1; i > 0; i--) {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export async function buildDailyRankedPaper(
  dateStr: string,
  mode: DailyMode,
  tier: TierMode
): Promise<BuiltMockPaper> {
  const spec = getPaperSpec(mode, tier);
  const weekId = `DAILY-${dateStr}-${tier}-${mode}`;
  const { papers: index, dailySchedule, anchorDate } = await loadMockIndexPayload();
  if (!index.length) {
    throw new Error('No mock papers uploaded yet.');
  }
  const fullPapers = index.filter((p) => (p.curatedCount ?? 0) >= 100 && (p.tier ?? 'T1') === 'T1');
  const dailyPool = fullPapers.length ? fullPapers : index;
  const quantSprintPool = index.filter((p) => p.patternGroup === 'QUANT-SPRINT');
  const reaSprintPool = index.filter((p) => p.patternGroup === 'REA-SPRINT');
  const t2Papers = index.filter((p) => (p.tier ?? 'T1') === 'T2');

  // 1. Honor immutable pinned date->paper mapping first (never shifts when new papers are added!)
  const pinnedId = tier === 'T1' ? dailySchedule[dateStr]?.[mode] : undefined;
  const pinnedEntry = pinnedId ? index.find((p) => p.id === pinnedId) : undefined;
  const dayOffset = dayOffsetFromAnchor(dateStr, anchorDate);

  let chosenEntry: MockIndexEntry;
  if (pinnedEntry) {
    chosenEntry = pinnedEntry;
  } else if (tier === 'T2' && t2Papers.length) {
    chosenEntry = t2Papers[dayOffset % t2Papers.length];
  } else if (mode === 'QUANT' && quantSprintPool.length) {
    chosenEntry = quantSprintPool[dayOffset % quantSprintPool.length];
  } else if (mode === 'REASONING' && reaSprintPool.length) {
    chosenEntry = reaSprintPool[dayOffset % reaSprintPool.length];
  } else {
    chosenEntry = dailyPool[dayOffset % dailyPool.length] ?? index[0];
  }
  const basePaper = await loadCuratedPaper(chosenEntry);

  const bySubj: Record<string, MockQuestion[]> = { Quant: [], Reasoning: [], English: [], GA: [], Computer: [] };
  basePaper.sections.forEach((sec) => {
    const key = sec.subject === 'GS' ? 'GA' : sec.subject;
    if (bySubj[key]) bySubj[key].push(...sec.questions);
  });

  // Top up ONLY if selected paper has fewer questions than spec requires (e.g., Tier-2 needing 30 Qs)
  if ((mode === 'QUANT' || tier === 'T2') && bySubj.Quant.length < spec.totalQs) {
    const seen = new Set(bySubj.Quant.map((q) => q.q));
    const extras = fullPapers.filter((p) => p.id !== chosenEntry.id);
    for (const extraEntry of extras) {
      if (bySubj.Quant.length >= spec.totalQs) break;
      try {
        const ep = await loadCuratedPaper(extraEntry);
        const qSec = ep.sections.find((s) => s.subject === 'Quant');
        for (const q of seededShuffle(qSec?.questions ?? [], `${weekId}|${extraEntry.id}`)) {
          if (!seen.has(q.q)) {
            seen.add(q.q);
            bySubj.Quant.push(q);
          }
        }
      } catch {
        // ignore if offline
      }
    }
  }

  let sections: MockSection[];
  if (mode === 'QUANT') {
    sections = [
      {
        name: tier === 'T2' ? 'Mathematical Abilities' : 'Quantitative Aptitude',
        subject: 'Quant',
        mins: spec.mins,
        questions: seededShuffle(bySubj.Quant, `${weekId}|Q`).slice(0, spec.totalQs),
      },
    ];
  } else if (mode === 'REASONING') {
    sections = [
      {
        name: tier === 'T2' ? 'Reasoning & General Intelligence' : 'General Intelligence & Reasoning',
        subject: 'Reasoning',
        mins: spec.mins,
        questions: seededShuffle(bySubj.Reasoning, `${weekId}|R`).slice(0, spec.totalQs),
      },
    ];
  } else if (tier === 'T2') {
    // Attempt to pull Computer Qs from Supabase if online
    try {
      const compQs = await fetchSubjectQuestions('Computer', 25);
      bySubj.Computer = compQs.map((q) => ({
        id: q.id,
        subject: 'Computer',
        topic: q.topic,
        q: q.q,
        opts: q.opts,
        ans: q.ans,
        sol: q.sol,
      }));
    } catch {
      // fallback gracefully
    }
    sections = [
      { name: 'Sec I · Quant', subject: 'Quant', mins: 30, questions: seededShuffle(bySubj.Quant, `${weekId}|Q`).slice(0, 30) },
      { name: 'Sec I · Reasoning', subject: 'Reasoning', mins: 30, questions: seededShuffle(bySubj.Reasoning, `${weekId}|R`).slice(0, 30) },
      { name: 'Sec II · English', subject: 'English', mins: 40, questions: seededShuffle(bySubj.English, `${weekId}|E`).slice(0, 45) },
      { name: 'Sec II · General Awareness', subject: 'GA', mins: 20, questions: seededShuffle(bySubj.GA, `${weekId}|G`).slice(0, 25) },
      ...(bySubj.Computer.length
        ? [{ name: 'Sec III · Computer', subject: 'Computer', mins: 15, questions: bySubj.Computer.slice(0, 20) }]
        : []),
    ];
  } else {
    sections = [
      { name: 'Quantitative Aptitude', subject: 'Quant', mins: 15, questions: seededShuffle(bySubj.Quant, `${weekId}|Q`).slice(0, 25) },
      { name: 'General Intelligence & Reasoning', subject: 'Reasoning', mins: 15, questions: seededShuffle(bySubj.Reasoning, `${weekId}|R`).slice(0, 25) },
      { name: 'English Comprehension', subject: 'English', mins: 15, questions: seededShuffle(bySubj.English, `${weekId}|E`).slice(0, 25) },
      { name: 'General Awareness', subject: 'GA', mins: 15, questions: seededShuffle(bySubj.GA, `${weekId}|G`).slice(0, 25) },
    ];
  }

  const totalQs = sections.reduce((s, x) => s + x.questions.length, 0);
  return {
    id: weekId,
    title: `${spec.title} · ${dateStr}`,
    tier,
    pos: spec.pos,
    neg: spec.neg,
    maxScore: totalQs * spec.pos,
    shiftTier: basePaper.shiftTier ?? assignHiddenShift(weekId),
    dailyMeta: { date: dateStr, mode, tier, weekId },
    sections,
  };
}

const SYNTHETIC_SHIFT_RE = /predict|auto\s+\d{4}|batch\s+\d+|target tier|new-pattern tier|mock\s+\d+/i;
const CORRUPT_OCR_OPT_RE = /([^\d\s.])\1{6,}/;

function hasCleanOptions(opts: string[]): boolean {
  if (opts.length < 2) return false;
  return !opts.some((o) => CORRUPT_OCR_OPT_RE.test(String(o ?? '')));
}

/** Strict guard: accepts authentic PYQ book rows only (excludes 2027 Predicted/Auto/Batch/Mock packs). */
function isAuthenticPyqBookRow(subj: PracticeSubject, year?: number | string, shift?: string): boolean {
  const sh = String(shift ?? '');
  if (SYNTHETIC_SHIFT_RE.test(sh)) return false;
  if (subj === 'Quant') {
    const yNum = Number(String(year ?? '').slice(0, 4));
    if (!Number.isFinite(yNum) || yNum < 2015 || yNum > 2026) return false;
  }
  return true;
}

/**
 * Exact chapter weightage measured from 33 SSC CGL 2027 mock papers (4 full Tier-1 + 29 daily Quant = 825 Qs;
 * 766 Qs map to the 26 official PYQ book chapters, corroborated by real 2026 CGL PYQs).
 * Non-book synthetic topics (DI, Statistics, Probability = 59 Qs / 1.79 per 25) are excluded so
 * Custom Mock Builder serves 100% authentic PYQ book questions scaled to full paper size.
 */
export const QUANT_2027_WEIGHTAGE: Readonly<Record<string, number>> = {
  Geometry: 125,
  'Mensuration 2D & 3D': 100,
  'Compound Interest': 51.5,
  Algebra: 48,
  'Co-ordinate Geometry': 43,
  Discount: 41,
  Percentage: 41,
  'Mixture & Alligation': 39,
  'Profit & Loss': 35,
  'Time & Work': 34,
  'Height & Distance': 33,
  Trigonometry: 32,
  'Number System': 31.5,
  Average: 19,
  Ratio: 17,
  'Simple Interest': 16.5,
  Partnership: 15,
  'Boat & Stream': 7,
  'Race & Circular Motion': 7,
  Proportion: 6.5,
  Simplification: 6.5,
  Train: 6,
  'Time & Distance': 6,
  Age: 3.5,
  'Pipe & Cistern': 1,
  'LCM & HCF': 1,
};

function normalizeQuantChapterLocal(topic: string): string | null {
  const t = String(topic || '').trim().toLowerCase();
  if (!t) return null;
  if (t.includes('percent')) return 'Percentage';
  if (t.includes('discount')) return 'Discount';
  if (t.includes('profit') || t.includes('loss')) return 'Profit & Loss';
  if (t.includes('compound')) return 'Compound Interest';
  if (t.includes('simple interest') || t === 'si') return 'Simple Interest';
  if (t.includes('proportion')) return 'Proportion';
  if (t.includes('age')) return 'Age';
  if (t.includes('partner')) return 'Partnership';
  if (t.includes('mixture') || t.includes('alligation') || t.includes('replacement')) return 'Mixture & Alligation';
  if (t.includes('average')) return 'Average';
  if (t.includes('pipe') || t.includes('cistern')) return 'Pipe & Cistern';
  if (t.includes('time and work') || t.includes('time & work')) return 'Time & Work';
  if (t.includes('boat') || t.includes('stream')) return 'Boat & Stream';
  if (t.includes('train')) return 'Train';
  if (t.includes('race') || t.includes('circular')) return 'Race & Circular Motion';
  if (t.includes('speed') || t.includes('distance')) return 'Time & Distance';
  if (t.includes('lcm') || t.includes('hcf')) return 'LCM & HCF';
  if (t.includes('simplif') || t.includes('surd') || t.includes('indic')) return 'Simplification';
  if (t.includes('number system')) return 'Number System';
  if (t.includes('algebra')) return 'Algebra';
  if (t.includes('height')) return 'Height & Distance';
  if (t.includes('trig')) return 'Trigonometry';
  if (t.includes('coord')) return 'Co-ordinate Geometry';
  if (t.includes('geom')) return 'Geometry';
  if (t.includes('mensur')) return 'Mensuration 2D & 3D';
  if (t.includes('ratio')) return 'Ratio';
  return null;
}

/** Computes per-chapter weakness multipliers (0.85× strong .. 2.25× high-error) from solved, shadow, and mock history. */
export function computeQuantWeakWeights(opts: {
  solvedById?: Record<string, SolvedRecord>;
  shadows?: ShadowEntry[];
  mockReports?: Record<string, ArchivedMockReport>;
}): {
  multipliers: Record<string, number>;
  stats: Record<string, { right: number; wrong: number; errRate: number; factor: number }>;
  boostedCount: number;
} {
  const counts = new Map<string, { right: number; wrong: number }>();
  const bump = (topic: string | undefined, isWrong: boolean, weight = 1) => {
    const ch = topic ? normalizeQuantChapterLocal(topic) : null;
    if (!ch) return;
    const cur = counts.get(ch) ?? { right: 0, wrong: 0 };
    if (isWrong) cur.wrong += weight;
    else cur.right += weight;
    counts.set(ch, cur);
  };

  for (const rec of Object.values(opts.solvedById ?? {})) {
    if (!rec) continue;
    const subj = String(rec.subject ?? '').toLowerCase();
    if (subj && subj !== 'quant' && !subj.includes('math')) continue;
    const wrong = rec.ok === false || rec.ok === 0 || Boolean(rec.needFix);
    bump(rec.topic, wrong, 1);
  }
  for (const sh of opts.shadows ?? []) {
    const subj = String(sh.subject ?? '').toLowerCase();
    if (subj && subj !== 'quant' && !subj.includes('math')) continue;
    bump(sh.pattern, true, 1.2);
  }
  for (const rep of Object.values(opts.mockReports ?? {})) {
    for (const it of rep?.items ?? []) {
      const subj = String(it.subject ?? '').toLowerCase();
      if (subj !== 'quant' && !subj.includes('math')) continue;
      const q = it.question as { topic?: string; ans?: number };
      const skipped = it.userAns === null || it.userAns === undefined;
      if (skipped) continue;
      bump(q.topic, it.userAns !== q.ans, 1.4);
    }
  }

  const multipliers: Record<string, number> = {};
  const stats: Record<string, { right: number; wrong: number; errRate: number; factor: number }> = {};
  let boostedCount = 0;

  for (const ch of ADITYA_CHAPTERS) {
    const c = counts.get(ch.topic) ?? { right: 0, wrong: 0 };
    const total = c.right + c.wrong;
    const errRate = total > 0 ? c.wrong / total : 0;
    // Smoothed Bayesian prior so 1 single mistake does not over-inflate a chapter
    const smoothedErr = (c.wrong + 0.5) / (total + 2.5);
    let factor = 1.0;
    if (total >= 4 && errRate <= 0.15) {
      factor = 0.85;
    } else if (c.wrong > 0) {
      factor = Math.round(Math.min(2.25, 1.0 + smoothedErr * 1.4) * 100) / 100;
      if (factor >= 1.25) boostedCount += 1;
    }
    multipliers[ch.topic] = factor;
    stats[ch.topic] = {
      right: Math.round(c.right * 10) / 10,
      wrong: Math.round(c.wrong * 10) / 10,
      errRate: Math.round(errRate * 100),
      factor,
    };
  }

  return { multipliers, stats, boostedCount };
}

function getTypeRotationKey(subj: string, topic: string, bookPattern?: string, subTopic?: string): string {
  const t = (bookPattern || subTopic || 'General').trim().toLowerCase();
  return `${subj}::${topic}::${t}`;
}

/**
 * Picks up to `count` questions with maximum book-Type diversity AND cross-mock rotation:
 * 1. Prioritizes cooled-down questions (not seen within `cooldownMs`).
 * 2. Groups by exact `bookPattern` Type and orders Types least-recently-seen first.
 * 3. Round-robins 1 question per distinct Type before drawing a 2nd from any Type.
 */
function pickDiverseRotatedQuestions(
  candidates: MockQuestion[],
  count: number,
  rotation: CustomRotationState | undefined,
  cooldownMs: number,
  seed: string,
  nowMs: number,
  applyCooldown: boolean
): { chosen: MockQuestion[]; leftovers: MockQuestion[]; distinctTypes: number } {
  if (count <= 0 || candidates.length === 0) return { chosen: [], leftovers: [], distinctTypes: 0 };
  const qSeen = rotation?.qLastSeen ?? {};
  const tSeen = rotation?.typeLastSeen ?? {};
  const cutoff = nowMs - cooldownMs;

  const drawFromTier = (tier: MockQuestion[], need: number, tierSeed: string): MockQuestion[] => {
    if (need <= 0 || tier.length === 0) return [];
    const byType = new Map<string, MockQuestion[]>();
    for (const q of seededShuffle(tier, tierSeed)) {
      const tk = getTypeRotationKey(q.subject, q.topic, q.bookPattern, q.subTopic);
      const arr = byType.get(tk);
      if (arr) arr.push(q);
      else byType.set(tk, [q]);
    }
    // Sort within each Type oldest-seen first
    for (const [tk, arr] of byType.entries()) {
      arr.sort((a, b) => (qSeen[String(a.id)] ?? 0) - (qSeen[String(b.id)] ?? 0));
      byType.set(tk, arr);
    }
    // Order Types least-recently-seen first, tie-broken deterministically via seededShuffle
    const shuffledKeys = seededShuffle(Array.from(byType.keys()), `${tierSeed}|tkeys`);
    shuffledKeys.sort((a, b) => (tSeen[a] ?? 0) - (tSeen[b] ?? 0));

    const out: MockQuestion[] = [];
    let round = 0;
    while (out.length < need) {
      let added = 0;
      for (const tk of shuffledKeys) {
        const arr = byType.get(tk)!;
        if (round < arr.length) {
          out.push(arr[round]);
          added += 1;
          if (out.length >= need) break;
        }
      }
      if (added === 0) break;
      round += 1;
    }
    return out;
  };

  const primary = applyCooldown
    ? candidates.filter((q) => (qSeen[String(q.id)] ?? 0) < cutoff)
    : candidates;
  const cooling = applyCooldown
    ? candidates.filter((q) => (qSeen[String(q.id)] ?? 0) >= cutoff)
    : [];

  const chosen = drawFromTier(primary, count, `${seed}|fresh`);
  if (chosen.length < count && cooling.length > 0) {
    chosen.push(...drawFromTier(cooling, count - chosen.length, `${seed}|cool`));
  }

  const chosenIds = new Set(chosen.map((q) => String(q.id)));
  const leftovers = candidates.filter((q) => !chosenIds.has(String(q.id)));
  const distinctTypes = new Set(
    chosen.map((q) => getTypeRotationKey(q.subject, q.topic, q.bookPattern, q.subTopic))
  ).size;
  return { chosen, leftovers, distinctTypes };
}

/**
 * Allocates exact per-chapter question counts matching the 2026/27 exam pattern.
 * - Without `seed`: deterministic Largest Remainder preview for UI.
 * - With `seed`: locks integer floor quotas, then samples fractional remainders via weighted draw
 *   so low-weight chapters (Boat, Train, Race, Age, Pipe, LCM/HCF) rotate at exact exam frequency.
 * - Optional `weightMultipliers` boosts high-error chapters in Weak-Weighted mode.
 */
export function allocateQuantBlueprint(
  totalQs: number,
  selectedTopics?: string[],
  seed?: string,
  weightMultipliers?: Record<string, number>
): Array<{ topic: string; count: number; pct: number; factor: number }> {
  const validSet = new Set(ADITYA_CHAPTERS.map((c) => c.topic));
  const poolTopics =
    selectedTopics && selectedTopics.length > 0
      ? selectedTopics.filter((t) => validSet.has(t))
      : ADITYA_CHAPTERS.map((c) => c.topic);
  if (poolTopics.length === 0 || totalQs <= 0) return [];

  const effectiveWeight = (t: string) => (QUANT_2027_WEIGHTAGE[t] ?? 1) * (weightMultipliers?.[t] ?? 1);
  const totalWeight = poolTopics.reduce((s, t) => s + effectiveWeight(t), 0);
  const quotas = new Map<string, number>();
  const remainders: Array<{ topic: string; rem: number; weight: number }> = [];

  // When user picks specific chapters and paper fits all of them, guarantee >= 1 Q per chosen chapter
  const guaranteeOne = Boolean(selectedTopics && selectedTopics.length > 0 && totalQs >= poolTopics.length);
  let remaining = totalQs;

  if (guaranteeOne) {
    for (const t of poolTopics) quotas.set(t, 1);
    remaining -= poolTopics.length;
  }

  const distributeTarget = guaranteeOne ? remaining : totalQs;
  for (const t of poolTopics) {
    const w = effectiveWeight(t);
    const raw = (w / totalWeight) * distributeTarget;
    const fl = Math.floor(raw);
    quotas.set(t, (quotas.get(t) ?? 0) + fl);
    remaining -= fl;
    remainders.push({ topic: t, rem: raw - fl, weight: w });
  }

  if (remaining > 0) {
    if (seed) {
      let rng = hashSeed(`${seed}|quant-bp`);
      const nextRand = () => {
        rng = (rng + 0x6d2b79f5) | 0;
        let t = Math.imul(rng ^ (rng >>> 15), 1 | rng);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      const candidates = remainders.filter((r) => r.rem > 0);
      while (remaining > 0 && candidates.length > 0) {
        const sumRem = candidates.reduce((s, c) => s + c.rem, 0);
        let pick = nextRand() * sumRem;
        let idx = 0;
        for (let i = 0; i < candidates.length; i++) {
          pick -= candidates[i].rem;
          if (pick <= 0) {
            idx = i;
            break;
          }
        }
        const chosen = candidates.splice(idx, 1)[0];
        quotas.set(chosen.topic, (quotas.get(chosen.topic) ?? 0) + 1);
        remaining -= 1;
      }
    } else {
      remainders.sort((a, b) => b.rem - a.rem || b.weight - a.weight);
      for (let i = 0; i < remaining && i < remainders.length; i++) {
        const t = remainders[i].topic;
        quotas.set(t, (quotas.get(t) ?? 0) + 1);
      }
    }
  }

  return poolTopics
    .map((topic) => ({
      topic,
      count: quotas.get(topic) ?? 0,
      pct: Math.round((effectiveWeight(topic) / totalWeight) * 1000) / 10,
      factor: Math.round((weightMultipliers?.[topic] ?? 1) * 100) / 100,
    }))
    .filter((x) => x.count > 0)
    .sort((a, b) => b.count - a.count || b.pct - a.pct);
}

export async function buildCustomMockPaper(opts: {
  subjects: string[];
  perSubject: number;
  tier: TierMode;
  minsPerSubject: number;
  quantChapters?: string[];
  questionFilter?: 'all' | 'unsolved' | 'wrong';
  yearRange?: 'all' | 'recent';
  solvedById?: Record<string, { ok?: boolean | number; needFix?: boolean }>;
  weakWeighted?: boolean;
  weakMultipliers?: Record<string, number>;
  rotation?: CustomRotationState;
  mockReports?: Record<string, ArchivedMockReport>;
  cooldownMs?: number;
}): Promise<BuiltMockPaper & { sourceNote?: string }> {
  const pos = opts.tier === 'T2' ? 3 : 2;
  const neg = opts.tier === 'T2' ? 1 : 0.5;
  const nowMs = Date.now();
  const seed = `CUSTOM-${nowMs}`;
  const sections: MockSection[] = [];
  let relaxedFilter = false;
  const qFilter = opts.questionFilter ?? 'all';
  const yRange = opts.yearRange ?? 'all';
  const solvedMap = opts.solvedById ?? {};
  const cooldownMs = opts.cooldownMs ?? 7 * 24 * 60 * 60 * 1000;
  const applyCooldown = qFilter === 'all';
  const pyqBookQuantTopics = new Set(ADITYA_CHAPTERS.map((c) => c.topic));

  // Merge mockReports timestamps into effective rotation so recent mocks also cool down automatically
  const effectiveRotation: CustomRotationState = {
    qLastSeen: { ...(opts.rotation?.qLastSeen ?? {}) },
    typeLastSeen: { ...(opts.rotation?.typeLastSeen ?? {}) },
  };
  for (const rep of Object.values(opts.mockReports ?? {})) {
    const ts = Number(rep?.savedAt) || 0;
    if (!ts) continue;
    for (const it of rep.items ?? []) {
      const q = it.question as { id?: string | number; topic?: string; bookPattern?: string; subTopic?: string };
      if (q.id !== undefined) {
        const key = String(q.id);
        effectiveRotation.qLastSeen[key] = Math.max(effectiveRotation.qLastSeen[key] ?? 0, ts);
      }
      if (it.subject && q.topic) {
        const tk = getTypeRotationKey(it.subject, q.topic, q.bookPattern, q.subTopic);
        effectiveRotation.typeLastSeen[tk] = Math.max(effectiveRotation.typeLastSeen[tk] ?? 0, ts);
      }
    }
  }

  let totalDistinctTypes = 0;

  const passesFilter = (q: MockQuestion, strict: boolean): boolean => {
    if (!strict) return true;
    if (yRange === 'recent') {
      const yNum = Number(String(q.year ?? '').slice(0, 4));
      if (!Number.isFinite(yNum) || yNum < 2022 || yNum > 2026) return false;
    }
    if (qFilter === 'unsolved') {
      return !solvedMap[String(q.id)];
    }
    if (qFilter === 'wrong') {
      const rec = solvedMap[String(q.id)];
      return Boolean(rec && (rec.ok === false || rec.ok === 0 || rec.needFix));
    }
    return true;
  };

  // Fetch topic counts once so non-Quant subjects sample across available chapters
  let allCounts: Awaited<ReturnType<typeof fetchAllBankCounts>> | null = null;
  if (opts.subjects.some((s) => s !== 'Quant')) {
    try {
      allCounts = await fetchAllBankCounts();
    } catch {
      allCounts = null;
    }
  }

  let usedQuantBlueprint = false;

  for (const subj of opts.subjects) {
    const pSubj: PracticeSubject =
      subj === 'GA' || subj === 'GS'
        ? 'GS'
        : subj === 'Reasoning' || subj === 'English' || subj === 'Computer'
          ? subj
          : 'Quant';

    if (pSubj === 'Quant') {
      const hasCustomSelection = Boolean(opts.quantChapters && opts.quantChapters.length > 0);
      const validSelection = hasCustomSelection
        ? opts.quantChapters!.filter((t) => pyqBookQuantTopics.has(t))
        : undefined;
      const activeMults = opts.weakWeighted ? opts.weakMultipliers : undefined;
      const blueprint = allocateQuantBlueprint(opts.perSubject, validSelection, seed, activeMults);
      if (blueprint.length > 0 && !hasCustomSelection) usedQuantBlueprint = true;

      const seenQ = new Set<string>();
      const chosen: MockQuestion[] = [];
      const strictOverflow: MockQuestion[] = [];
      const relaxedOverflow: MockQuestion[] = [];

      const fetchAndFilter = async (topics: string[]) => {
        const settled = await Promise.allSettled(
          topics.map((topic) => fetchTopicQuestions('Quant', topic, 1000))
        );
        const byTopic = new Map<string, MockQuestion[]>();
        for (let i = 0; i < topics.length; i++) {
          const res = settled[i];
          const topic = topics[i];
          if (res.status !== 'fulfilled' || !res.value.length) continue;
          const b: MockQuestion[] = [];
          for (const c of seededShuffle(res.value, `${seed}|b|${topic}`)) {
            if (!isAuthenticPyqBookRow('Quant', c.year, c.shift)) continue;
            const k = c.q.trim().toLowerCase();
            if (!k || seenQ.has(k) || !hasCleanOptions(c.opts)) continue;
            seenQ.add(k);
            b.push({
              id: String(c.id),
              subject: 'Quant',
              topic: c.topic || topic,
              subTopic: c.pattern || c.topic || undefined,
              bookPattern: c.pattern || undefined,
              year: c.year || undefined,
              shift: c.shift || undefined,
              isPyq: true,
              q: c.q,
              opts: c.opts,
              ans: c.ans,
              sol: c.sol || '',
              shortcut: c.shortcut || undefined,
            });
          }
          if (b.length > 0) byTopic.set(topic, b);
        }
        return byTopic;
      };

      const bpTopics = blueprint.map((b) => b.topic);
      const byTopic = await fetchAndFilter(bpTopics);

      for (const slot of blueprint) {
        const list = byTopic.get(slot.topic) ?? [];
        const strict = list.filter((q) => passesFilter(q, true));
        const relaxed = list.filter((q) => !passesFilter(q, true));
        const picked = pickDiverseRotatedQuestions(
          strict,
          slot.count,
          effectiveRotation,
          cooldownMs,
          `${seed}|${slot.topic}`,
          nowMs,
          applyCooldown
        );
        chosen.push(...picked.chosen);
        strictOverflow.push(...picked.leftovers);
        relaxedOverflow.push(...relaxed);
      }

      // Fill any shortfall with diverse, rotated Qs weighted by exam + weak priority
      if (chosen.length < opts.perSubject) {
        const need = opts.perSubject - chosen.length;
        const picked = pickDiverseRotatedQuestions(
          strictOverflow,
          need,
          effectiveRotation,
          cooldownMs,
          `${seed}|q-overflow`,
          nowMs,
          applyCooldown
        );
        chosen.push(...picked.chosen);
      }

      // If still short and user restricted year/pool filter, pull extra high-weight book chapters before relaxing
      if (chosen.length < opts.perSubject && !hasCustomSelection) {
        const fetchedSet = new Set(bpTopics);
        const extraTopics = Object.keys(QUANT_2027_WEIGHTAGE)
          .filter((t) => pyqBookQuantTopics.has(t) && !fetchedSet.has(t))
          .sort(
            (a, b) =>
              (QUANT_2027_WEIGHTAGE[b] ?? 0) * (activeMults?.[b] ?? 1) -
              (QUANT_2027_WEIGHTAGE[a] ?? 0) * (activeMults?.[a] ?? 1)
          )
          .slice(0, 6);
        if (extraTopics.length > 0) {
          const extraMap = await fetchAndFilter(extraTopics);
          for (const topic of extraTopics) {
            if (chosen.length >= opts.perSubject) break;
            const list = extraMap.get(topic) ?? [];
            const strict = list.filter((q) => passesFilter(q, true));
            const relaxed = list.filter((q) => !passesFilter(q, true));
            const picked = pickDiverseRotatedQuestions(
              strict,
              opts.perSubject - chosen.length,
              effectiveRotation,
              cooldownMs,
              `${seed}|extra|${topic}`,
              nowMs,
              applyCooldown
            );
            chosen.push(...picked.chosen);
            relaxedOverflow.push(...relaxed);
          }
        }
      }

      if (chosen.length < opts.perSubject && (qFilter !== 'all' || yRange !== 'all') && relaxedOverflow.length > 0) {
        relaxedFilter = true;
        const picked = pickDiverseRotatedQuestions(
          relaxedOverflow,
          opts.perSubject - chosen.length,
          effectiveRotation,
          cooldownMs,
          `${seed}|q-relaxed`,
          nowMs,
          false
        );
        chosen.push(...picked.chosen);
      }

      totalDistinctTypes += new Set(
        chosen.map((q) => getTypeRotationKey('Quant', q.topic, q.bookPattern, q.subTopic))
      ).size;

      if (chosen.length > 0) {
        sections.push({
          name: hasCustomSelection
            ? 'Quant'
            : opts.weakWeighted
              ? 'Quant · 2026/27 Weak-Weighted'
              : 'Quant · 2026/27 Pattern',
          subject: subj,
          mins: opts.minsPerSubject,
          questions: seededShuffle(chosen, `${seed}|Quant`),
        });
      }
      continue;
    }

    let pool: MockQuestion[] = [];
    const seenQ = new Set<string>();
    const selectedTopics = seededShuffle(
      Object.keys(allCounts?.[pSubj] ?? {}).filter((t) => (allCounts?.[pSubj]?.[t] ?? 0) > 0),
      `${seed}|topics|${pSubj}`
    ).slice(0, 10);

    if (selectedTopics.length > 0) {
      const settled = await Promise.allSettled(
        selectedTopics.map((topic) => fetchTopicQuestions(pSubj, topic, 600))
      );
      for (const res of settled) {
        if (res.status !== 'fulfilled' || !res.value.length) continue;
        for (const c of res.value) {
          if (!isAuthenticPyqBookRow(pSubj, c.year, c.shift)) continue;
          const k = c.q.trim().toLowerCase();
          if (!k || seenQ.has(k) || !hasCleanOptions(c.opts)) continue;
          seenQ.add(k);
          pool.push({
            id: String(c.id),
            subject: pSubj,
            topic: c.topic || pSubj,
            subTopic: c.pattern || c.topic || undefined,
            bookPattern: c.pattern || undefined,
            year: c.year || undefined,
            shift: c.shift || undefined,
            isPyq: true,
            q: c.q,
            opts: c.opts,
            ans: c.ans,
            sol: c.sol || '',
            shortcut: c.shortcut || undefined,
          });
        }
      }
    }

    const strictPool = pool.filter((q) => passesFilter(q, true));
    const relaxedPool = pool.filter((q) => !passesFilter(q, true));
    const picked = pickDiverseRotatedQuestions(
      strictPool,
      opts.perSubject,
      effectiveRotation,
      cooldownMs,
      `${seed}|${subj}`,
      nowMs,
      applyCooldown
    );
    const chosen = [...picked.chosen];
    if (chosen.length < opts.perSubject && (qFilter !== 'all' || yRange !== 'all') && relaxedPool.length > 0) {
      relaxedFilter = true;
      const extra = pickDiverseRotatedQuestions(
        relaxedPool,
        opts.perSubject - chosen.length,
        effectiveRotation,
        cooldownMs,
        `${seed}|${subj}|rel`,
        nowMs,
        false
      );
      chosen.push(...extra.chosen);
    }
    totalDistinctTypes += new Set(
      chosen.map((q) => getTypeRotationKey(pSubj, q.topic, q.bookPattern, q.subTopic))
    ).size;

    if (chosen.length > 0) {
      sections.push({
        name: subj === 'GS' ? 'General Awareness' : subj,
        subject: subj,
        mins: opts.minsPerSubject,
        questions: seededShuffle(chosen, `${seed}|${subj}|mix`),
      });
    }
  }

  const totalQs = sections.reduce((s, x) => s + x.questions.length, 0);
  if (totalQs === 0) {
    throw new Error('Could not load authentic PYQ book questions from Supabase. Please check your internet connection and try again.');
  }
  const filterTag =
    qFilter === 'unsolved'
      ? ' · Unsolved'
      : qFilter === 'wrong'
        ? ' · Wrong Before'
        : '';
  const yearTag = yRange === 'recent' ? ' · 2022–2026' : '';
  const patternTag = usedQuantBlueprint
    ? opts.weakWeighted
      ? ' · 2026/27 Weak-Weighted'
      : ' · 2026/27 Pattern'
    : '';
  const varietyTag = totalDistinctTypes > 0 ? ` · ${totalDistinctTypes} Types` : '';
  return {
    id: seed,
    title: `Custom PYQ Mock (${opts.subjects.join(', ')}${filterTag}${yearTag})`,
    tier: opts.tier,
    pos,
    neg,
    maxScore: totalQs * pos,
    shiftTier: assignHiddenShift(seed),
    sourceNote: relaxedFilter
      ? `PYQ Book Only${patternTag}${varietyTag} (filled extra PYQs where filter had fewer than ${opts.perSubject})`
      : `PYQ Book Only${patternTag}${varietyTag}${filterTag}${yearTag}`,
    sections,
  };
}

const ADVANCE_TOPIC_RE = /algebra|trig|height|geometry|coord|mensur|number system|lcm|hcf|simplif|surd|stat|probab|polyg|circle|triangle/i;

/** Builds a balanced Quant Mini-Mock (60% Arithmetic + 40% Advance Maths) strictly from original mock papers (0 Pinnacle reuse). */
export async function buildBalancedQuantDrill(tier: TierMode): Promise<BuiltMockPaper> {
  const index = await loadMockIndex();
  const totalQs = tier === 'T2' ? 30 : 25;
  const advTarget = Math.round(totalQs * 0.4);
  const arithTarget = totalQs - advTarget;
  const mins = tier === 'T2' ? 30 : 15;
  const pos = tier === 'T2' ? 3 : 2;
  const neg = tier === 'T2' ? 1 : 0.5;
  const seed = `QDRILL-${Date.now()}-${tier}`;

  const arithPool: MockQuestion[] = [];
  const advPool: MockQuestion[] = [];
  const seen = new Set<string>();

  for (const entry of seededShuffle(index, `${seed}|papers`).slice(0, 10)) {
    try {
      const ep = await loadCuratedPaper(entry);
      const qSec = ep.sections.find((s) => s.subject === 'Quant');
      for (const q of qSec?.questions ?? []) {
        if (seen.has(q.q)) continue;
        seen.add(q.q);
        if (ADVANCE_TOPIC_RE.test(q.topic)) advPool.push(q);
        else arithPool.push(q);
      }
    } catch {
      // ignore offline paper
    }
    if (arithPool.length >= arithTarget * 2 && advPool.length >= advTarget * 2) break;
  }

  const chosen = seededShuffle(
    [
      ...seededShuffle(arithPool, `${seed}|arith`).slice(0, arithTarget),
      ...seededShuffle(advPool, `${seed}|adv`).slice(0, advTarget),
    ],
    `${seed}|mix`
  ).slice(0, totalQs);

  return {
    id: seed,
    title: tier === 'T2' ? 'Balanced Quant Drill (Tier-2 · 30 Qs)' : 'Balanced Quant Drill (Tier-1 · 25 Qs)',
    tier,
    pos,
    neg,
    maxScore: chosen.length * pos,
    shiftTier: assignHiddenShift(seed),
    sections: [
      {
        name: 'Quantitative Aptitude (60% Arith · 40% Adv)',
        subject: 'Quant',
        mins,
        questions: chosen,
      },
    ],
  };
}
