import { type PracticeSubject, fetchAllBankCounts, fetchSubjectQuestions, fetchTopicQuestions } from './banks';
import { type DailyMode, type TierMode, getPaperSpec } from './types';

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

export async function buildCustomMockPaper(opts: {
  subjects: string[];
  perSubject: number;
  tier: TierMode;
  minsPerSubject: number;
  quantChapters?: string[];
  questionFilter?: 'all' | 'unsolved' | 'wrong';
  yearRange?: 'all' | 'recent';
  solvedById?: Record<string, { ok?: boolean | number; needFix?: boolean }>;
}): Promise<BuiltMockPaper & { sourceNote?: string }> {
  const pos = opts.tier === 'T2' ? 3 : 2;
  const neg = opts.tier === 'T2' ? 1 : 0.5;
  const seed = `CUSTOM-${Date.now()}`;
  const sections: MockSection[] = [];
  let usedFallback = false;
  let relaxedFilter = false;
  const qFilter = opts.questionFilter ?? 'all';
  const yRange = opts.yearRange ?? 'all';
  const solvedMap = opts.solvedById ?? {};

  const passesFilter = (q: MockQuestion, strict: boolean): boolean => {
    if (!strict) return true;
    if (yRange === 'recent') {
      const yNum = Number(String(q.year ?? '').slice(0, 4));
      if (!Number.isFinite(yNum) || yNum < 2022) return false;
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

  // Fetch topic counts once so PYQs are sampled fairly across diverse chapters
  let allCounts: Awaited<ReturnType<typeof fetchAllBankCounts>> | null = null;
  try {
    allCounts = await fetchAllBankCounts();
  } catch {
    allCounts = null;
  }

  for (const subj of opts.subjects) {
    const pSubj: PracticeSubject =
      subj === 'GA' || subj === 'GS'
        ? 'GS'
        : subj === 'Reasoning' || subj === 'English' || subj === 'Computer'
          ? subj
          : 'Quant';
    let pool: MockQuestion[] = [];
    const seenQ = new Set<string>();

    const pushPyq = (c: {
      id: string;
      subject: PracticeSubject;
      topic: string;
      pattern?: string;
      year?: number | string;
      shift?: string;
      q: string;
      opts: string[];
      ans: number;
      sol: string;
      shortcut?: string;
    }) => {
      const k = c.q.trim().toLowerCase();
      if (!k || seenQ.has(k) || c.opts.length < 2) return;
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
    };

    // 1. Primary source: REAL PYQs from Supabase across diverse chapters/topics
    try {
      const topicMap = allCounts?.[pSubj] ?? {};
      const allTopics = Object.keys(topicMap).filter((t) => (topicMap[t] ?? 0) > 0);
      const selectedTopics =
        pSubj === 'Quant' && opts.quantChapters && opts.quantChapters.length > 0
          ? opts.quantChapters
          : seededShuffle(allTopics, `${seed}|topics|${pSubj}`).slice(0, Math.min(8, Math.max(4, allTopics.length)));

      if (selectedTopics.length > 0) {
        const settled = await Promise.allSettled(
          selectedTopics.map((topic) => fetchTopicQuestions(pSubj, topic, 250))
        );
        // Round-robin across sampled chapters so every chapter gets fair representation
        const buckets: Array<typeof pool> = [];
        for (const res of settled) {
          if (res.status !== 'fulfilled' || !res.value.length) continue;
          const b: typeof pool = [];
          for (const c of seededShuffle(res.value, `${seed}|b|${res.value[0].topic}`)) {
            const k = c.q.trim().toLowerCase();
            if (!k || seenQ.has(k) || c.opts.length < 2) continue;
            seenQ.add(k);
            b.push({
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
          if (b.length > 0) buckets.push(b);
        }
        let r = 0;
        while (pool.length < opts.perSubject * 2) {
          let added = 0;
          for (const b of buckets) {
            if (r < b.length) {
              pool.push(b[r]);
              added += 1;
            }
          }
          if (added === 0) break;
          r += 1;
        }
      }

      if (pool.length < opts.perSubject) {
        const extra = await fetchSubjectQuestions(pSubj, Math.max(40, opts.perSubject * 2));
        for (const c of extra) pushPyq(c);
      }
    } catch {
      // fall through to offline bank
    }

    // 2. Offline fallback ONLY if Supabase returned too few questions
    if (pool.length < Math.min(5, opts.perSubject)) {
      usedFallback = true;
      try {
        const index = await loadMockIndex();
        const key = subj === 'GS' ? 'GA' : subj;
        for (const entry of seededShuffle(index, `${seed}|fb|${subj}`)) {
          const ep = await loadCuratedPaper(entry);
          const sec = ep.sections.find((s) => s.subject === key || s.subject === subj);
          for (const q of sec?.questions ?? []) {
            if (!seenQ.has(q.q.trim().toLowerCase())) {
              seenQ.add(q.q.trim().toLowerCase());
              pool.push(q);
            }
          }
          if (pool.length >= opts.perSubject * 2) break;
        }
      } catch {
        // ignore offline error
      }
    }

    const strictPool = pool.filter((q) => passesFilter(q, true));
    let finalPool = strictPool;
    if (strictPool.length < opts.perSubject && (qFilter !== 'all' || yRange !== 'all')) {
      relaxedFilter = true;
      const strictIds = new Set(strictPool.map((q) => q.id));
      finalPool = [...strictPool, ...pool.filter((q) => !strictIds.has(q.id))];
    }
    const chosen = seededShuffle(finalPool, `${seed}|${subj}`).slice(0, opts.perSubject);
    if (chosen.length > 0) {
      sections.push({
        name: subj === 'GS' ? 'General Awareness' : subj,
        subject: subj,
        mins: opts.minsPerSubject,
        questions: chosen,
      });
    }
  }

  const totalQs = sections.reduce((s, x) => s + x.questions.length, 0);
  const filterTag =
    qFilter === 'unsolved'
      ? ' · Unsolved'
      : qFilter === 'wrong'
        ? ' · Wrong Before'
        : '';
  const yearTag = yRange === 'recent' ? ' · 2022–2025' : '';
  return {
    id: seed,
    title: `Custom PYQ Mock (${opts.subjects.join(', ')}${filterTag}${yearTag})`,
    tier: opts.tier,
    pos,
    neg,
    maxScore: totalQs * pos,
    shiftTier: assignHiddenShift(seed),
    sourceNote: usedFallback
      ? 'Offline fallback used (Supabase unreachable)'
      : relaxedFilter
        ? `Official PYQ Bank (filled extra Qs where filter had fewer than ${opts.perSubject})`
        : `Official PYQ Bank${filterTag}${yearTag}`,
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
