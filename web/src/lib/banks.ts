import { SUPABASE_ANON_KEY, SUPABASE_URL } from './supabase';

export type PracticeSubject = 'Quant' | 'Reasoning' | 'English' | 'GS' | 'Computer';
export type QuantBook = 'aditya' | 'pinnacle' | 'pyq2526';

export interface PracticeQuestion {
  id: string;
  subject: PracticeSubject;
  topic: string;
  ch?: number;
  qNum?: number;
  year?: number | string;
  tier?: string;
  shift?: string;
  pattern?: string;
  patternId?: string;
  difficulty?: string;
  q: string;
  img?: string;
  opts: string[];
  ans: number;
  sol: string;
  shortcut?: string;
}

export interface ChapterMeta {
  ch?: number;
  topic: string;
  count: number;
}

export interface PinnacleBank {
  chapters: ChapterMeta[];
  questions: Array<{
    id: string;
    ch: number;
    topic: string;
    qNum: number;
    year: number;
    shift: string;
    q: string;
    opts: string[];
    ans: number;
    sol: string;
    shortcut?: string;
  }>;
}

export type BankCountsBySubject = Record<PracticeSubject, Record<string, number>>;

/** Official 26 chapters of Aditya Ranjan Quant (in book order, exact live Supabase CGL PYQ totals = 6,680 Qs). */
export const ADITYA_CHAPTERS: ReadonlyArray<ChapterMeta> = [
  { ch: 1, topic: 'Percentage', count: 415 },
  { ch: 2, topic: 'Profit & Loss', count: 253 },
  { ch: 3, topic: 'Discount', count: 234 },
  { ch: 4, topic: 'Simple Interest', count: 266 },
  { ch: 5, topic: 'Compound Interest', count: 160 },
  { ch: 6, topic: 'Ratio', count: 162 },
  { ch: 7, topic: 'Proportion', count: 90 },
  { ch: 8, topic: 'Age', count: 50 },
  { ch: 9, topic: 'Partnership', count: 47 },
  { ch: 10, topic: 'Mixture & Alligation', count: 136 },
  { ch: 11, topic: 'Average', count: 226 },
  { ch: 12, topic: 'Time & Work', count: 278 },
  { ch: 13, topic: 'Pipe & Cistern', count: 89 },
  { ch: 14, topic: 'Time & Distance', count: 253 },
  { ch: 15, topic: 'Race & Circular Motion', count: 78 },
  { ch: 16, topic: 'Train', count: 57 },
  { ch: 17, topic: 'Boat & Stream', count: 78 },
  { ch: 18, topic: 'Number System', count: 1053 },
  { ch: 19, topic: 'LCM & HCF', count: 84 },
  { ch: 20, topic: 'Simplification', count: 282 },
  { ch: 21, topic: 'Algebra', count: 402 },
  { ch: 22, topic: 'Trigonometry', count: 532 },
  { ch: 23, topic: 'Height & Distance', count: 50 },
  { ch: 24, topic: 'Geometry', count: 628 },
  { ch: 25, topic: 'Co-ordinate Geometry', count: 115 },
  { ch: 26, topic: 'Mensuration 2D & 3D', count: 662 },
];

/** Exact 26 Quant chapters in SSC CGL 2025-26 pack (`./data/pyq_2025_26.json`, total = 2,479 unique Qs: 1,158 official SSC CGL 2025 Tier-I & II + 1,321 verified 2026 — deduped, English-only). */
export const PYQ_2025_26_CHAPTERS: ReadonlyArray<ChapterMeta> = [
  { ch: 1, topic: 'Percentage', count: 73 },
  { ch: 2, topic: 'Profit & Loss', count: 59 },
  { ch: 3, topic: 'Discount', count: 82 },
  { ch: 4, topic: 'Simple Interest', count: 62 },
  { ch: 5, topic: 'Compound Interest', count: 68 },
  { ch: 6, topic: 'Ratio', count: 67 },
  { ch: 7, topic: 'Proportion', count: 7 },
  { ch: 8, topic: 'Age', count: 2 },
  { ch: 9, topic: 'Partnership', count: 73 },
  { ch: 10, topic: 'Mixture & Alligation', count: 83 },
  { ch: 11, topic: 'Average', count: 80 },
  { ch: 12, topic: 'Time & Work', count: 84 },
  { ch: 13, topic: 'Pipe & Cistern', count: 18 },
  { ch: 14, topic: 'Time & Distance', count: 63 },
  { ch: 15, topic: 'Race & Circular Motion', count: 6 },
  { ch: 16, topic: 'Train', count: 9 },
  { ch: 18, topic: 'Number System', count: 94 },
  { ch: 19, topic: 'LCM & HCF', count: 6 },
  { ch: 20, topic: 'Simplification', count: 166 },
  { ch: 21, topic: 'Algebra', count: 139 },
  { ch: 22, topic: 'Trigonometry', count: 223 },
  { ch: 23, topic: 'Height & Distance', count: 67 },
  { ch: 24, topic: 'Geometry', count: 328 },
  { ch: 25, topic: 'Co-ordinate Geometry', count: 64 },
  { ch: 26, topic: 'Mensuration 2D & 3D', count: 453 },
  { ch: 27, topic: 'Data Interpretation', count: 103 },
];

export const PYQ_2025_26_TOTAL = PYQ_2025_26_CHAPTERS.reduce((s, c) => s + c.count, 0);
export const PYQ_2025_26_COUNT_MAP = new Map<string, number>(
  PYQ_2025_26_CHAPTERS.map((c) => [c.topic, c.count])
);

const ROMAN_STAGE_MAP: Record<string, number> = {
  I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10,
  XI: 11, XII: 12, XIII: 13, XIV: 14, XV: 15, XVI: 16, XVII: 17, XVIII: 18, XIX: 19, XX: 20,
};

/** Parses book-order Type stage (e.g. "Type IV(B): ..." or "3D Type II: ...") for strict serial ordering. */
export function getPatternStageIndex(patternName?: string): number | null {
  const s = String(patternName || '');
  const m = s.match(/\bType\s+(XX|XIX|XVIII|XVII|XVI|XV|XIV|XIII|XII|XI|IX|VIII|VII|VI|IV|V|III|II|I|X)(?:\(([A-Z])\))?/i);
  if (!m) return null;
  const base = ROMAN_STAGE_MAP[m[1].toUpperCase()] ?? null;
  if (base === null) return null;
  const sub = m[2] ? (m[2].toUpperCase().charCodeAt(0) - 64) * 0.01 : 0;
  if (/^\s*3D\b/i.test(s) || /^\s*Alligation\b/i.test(s)) return base + 20 + sub;
  return base + sub;
}

const SB_HEADERS = {
  apikey: SUPABASE_ANON_KEY,
  Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
};

async function fetchWithTimeout(url: string, init?: RequestInit, timeoutMs = 12_000): Promise<Response> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

let cachedPinnacle: PinnacleBank | null = null;

interface Pyq202526Row {
  id: string;
  topic: string;
  year: number;
  shift: string;
  q: string;
  img?: string;
  opts: string[];
  ans: number;
  sol?: string;
  shortcut?: string;
}

export interface Pyq202526Bank {
  chapters: ChapterMeta[];
  questions: Array<{
    id: string;
    ch: number;
    topic: string;
    qNum: number;
    year: number;
    shift: string;
    q: string;
    img?: string;
    opts: string[];
    ans: number;
    sol: string;
    shortcut?: string;
  }>;
}

let cachedPyq202526Bank: Pyq202526Bank | null = null;
let cachedPyq202526TopicMap: Map<string, string> | null = null;
let pyq202526InFlight: Promise<Pyq202526Bank> | null = null;
const pyq202526ReadyListeners = new Set<() => void>();

/** Returns the canonical `questionId -> topic` map once `pyq_2025_26.json` is loaded. */
export function getCachedPyq202526TopicMap(): Map<string, string> | null {
  return cachedPyq202526TopicMap;
}

/** Subscribes to `pyq_2025_26.json` finishing load so roadmap counts re-sync immediately. */
export function subscribePyq202526Ready(fn: () => void): () => void {
  pyq202526ReadyListeners.add(fn);
  return () => pyq202526ReadyListeners.delete(fn);
}

/** Lazily loads the standalone offline-ready SSC CGL 2025-26 Tier-1 Quant PYQ bank. */
export async function loadPyq202526Bank(): Promise<Pyq202526Bank> {
  if (cachedPyq202526Bank) return cachedPyq202526Bank;
  if (pyq202526InFlight) return pyq202526InFlight;
  pyq202526InFlight = (async () => {
    try {
      const res = await fetchWithTimeout('./data/pyq_2025_26.json', undefined, 25_000);
      if (!res.ok) throw new Error(`Failed to load 25-26 PYQ bank (${res.status})`);
      const rows = (await res.json()) as Pyq202526Row[];
      const chOrder = new Map<string, number>(ADITYA_CHAPTERS.map((c, idx) => [c.topic, c.ch ?? idx + 1]));
      const grouped = new Map<string, Pyq202526Bank['questions']>();
      const topicMap = new Map<string, string>();
      for (const r of Array.isArray(rows) ? rows : []) {
        if (!r?.topic || !r.q || !Array.isArray(r.opts) || r.opts.length < 2) continue;
        const ch = chOrder.get(r.topic) ?? 99;
        const list = grouped.get(r.topic) ?? [];
        list.push({
          id: r.id,
          ch,
          topic: r.topic,
          qNum: list.length + 1,
          year: Number(r.year) || 2025,
          shift: String(r.shift || ''),
          q: String(r.q),
          img: r.img ? String(r.img) : undefined,
          opts: r.opts.map(String),
          ans: Number(r.ans) || 0,
          sol: String(r.sol || ''),
          shortcut: r.shortcut ? String(r.shortcut) : undefined,
        });
        grouped.set(r.topic, list);
        topicMap.set(r.id, r.topic);
      }
      const chapters: ChapterMeta[] = Array.from(grouped.entries())
        .map(([topic, qs]) => ({ ch: chOrder.get(topic) ?? 99, topic, count: qs.length }))
        .sort((a, b) => (a.ch ?? 99) - (b.ch ?? 99));
      const questions = chapters.flatMap((c) => grouped.get(c.topic) ?? []);
      cachedPyq202526Bank = { chapters, questions };
      cachedPyq202526TopicMap = topicMap;
      pyq202526ReadyListeners.forEach((fn) => fn());
      return cachedPyq202526Bank;
    } finally {
      pyq202526InFlight = null;
    }
  })();
  return pyq202526InFlight;
}

export async function loadPinnacleBank(): Promise<PinnacleBank> {
  if (cachedPinnacle) return cachedPinnacle;
  const res = await fetchWithTimeout('./data/pinnacle.json', undefined, 25_000);
  if (!res.ok) throw new Error(`Failed to load Pinnacle bank (${res.status})`);
  cachedPinnacle = (await res.json()) as PinnacleBank;
  return cachedPinnacle;
}

export interface RemoteQuestionRow {
  id: string | number;
  subject: string;
  topic: string;
  pattern?: string | null;
  pattern_id?: string | null;
  difficulty?: string | null;
  tier?: string | null;
  q: string;
  opts: string[];
  ans: number;
  sol?: string | null;
  shortcut?: string | null;
  shift?: string | null;
  year?: number | string | null;
}

function normalizeSubject(s?: string): PracticeSubject {
  const low = String(s || '').trim().toLowerCase();
  if (low === 'reasoning') return 'Reasoning';
  if (low === 'english') return 'English';
  if (low === 'gs') return 'GS';
  if (low === 'computer') return 'Computer';
  return 'Quant';
}

function mapRemoteRow(r: RemoteQuestionRow, fallbackSubject: PracticeSubject): PracticeQuestion {
  return {
    id: String(r.id),
    subject: r.subject ? normalizeSubject(r.subject) : fallbackSubject,
    topic: String(r.topic || r.pattern || fallbackSubject),
    pattern: r.pattern ? String(r.pattern) : undefined,
    patternId: r.pattern_id ? String(r.pattern_id) : undefined,
    difficulty: r.difficulty ? String(r.difficulty) : undefined,
    tier: r.tier ? String(r.tier) : undefined,
    year: r.year ?? '',
    shift: r.shift ? String(r.shift) : '',
    q: String(r.q),
    opts: r.opts.map(String),
    ans: Number(r.ans) || 0,
    sol: String(r.sol || ''),
    shortcut: r.shortcut ? String(r.shortcut) : undefined,
  };
}

function isValidRow(r: RemoteQuestionRow): boolean {
  return Boolean(r && r.q && Array.isArray(r.opts) && r.opts.length >= 2);
}

/** Fetches live exact question counts across ALL 5 subjects via paginated Supabase RPC (no 1,000-row cap). */
export async function fetchAllBankCounts(): Promise<BankCountsBySubject> {
  const out: BankCountsBySubject = {
    Quant: {},
    Reasoning: {},
    English: {},
    GS: {},
    Computer: {},
  };
  const pageSize = 1000;
  for (let page = 0; page < 20; page++) {
    const offset = page * pageSize;
    const res = await fetchWithTimeout(
      `${SUPABASE_URL}/rest/v1/rpc/get_question_bank_counts?limit=${pageSize}&offset=${offset}`,
      {
        method: 'POST',
        headers: { ...SB_HEADERS, 'Content-Type': 'application/json' },
        body: '{}',
      }
    );
    if (!res.ok) throw new Error(`Count RPC failed (${res.status})`);
    const rows = (await res.json()) as Array<{ subject?: string; topic?: string; cnt?: number | string }>;
    if (!Array.isArray(rows) || rows.length === 0) break;
    for (const r of rows) {
      const subj = normalizeSubject(r.subject);
      const t = String(r.topic || '').trim();
      if (!t) continue;
      out[subj][t] = (out[subj][t] ?? 0) + (Number(r.cnt) || 0);
    }
    if (rows.length < pageSize) break;
  }
  return out;
}

/** Backwards-compatible Quant lowercase map helper. */
export async function fetchAdityaChapterCounts(): Promise<Record<string, number>> {
  const all = await fetchAllBankCounts();
  const map: Record<string, number> = {};
  for (const [k, v] of Object.entries(all.Quant)) {
    map[k.toLowerCase()] = v;
  }
  return map;
}

/** Fetches ALL real questions for any subject+topic from Supabase in strict book order. */
export async function fetchTopicQuestions(
  subject: PracticeSubject,
  topic: string,
  maxRows = 2500
): Promise<PracticeQuestion[]> {
  const pageSize = 1000;
  const maxPages = Math.max(1, Math.ceil(maxRows / pageSize));
  const collected: RemoteQuestionRow[] = [];

  for (let page = 0; page < maxPages; page++) {
    const offset = page * pageSize;
    const url = `${SUPABASE_URL}/rest/v1/questions?select=id,subject,topic,pattern,pattern_id,difficulty,tier,q,opts,ans,sol,shortcut,shift,year&subject=eq.${encodeURIComponent(
      subject
    )}&topic=eq.${encodeURIComponent(topic)}&order=id.asc&limit=${pageSize}&offset=${offset}`;
    const res = await fetchWithTimeout(url, { headers: SB_HEADERS });
    if (!res.ok) throw new Error(`Could not fetch ${topic} (${res.status})`);
    const rows = (await res.json()) as RemoteQuestionRow[];
    if (!Array.isArray(rows) || rows.length === 0) break;
    collected.push(...rows);
    if (rows.length < pageSize) break;
  }

  const valid = collected.filter(isValidRow);
  valid.sort((a, b) => {
    const sa = getPatternStageIndex(a.pattern ?? undefined) ?? 999;
    const sb = getPatternStageIndex(b.pattern ?? undefined) ?? 999;
    if (sa !== sb) return sa - sb;
    return (Number(a.id) || 0) - (Number(b.id) || 0);
  });

  return valid.map((r, i) => ({ ...mapRemoteRow(r, subject), qNum: i + 1 }));
}

export async function fetchAdityaChapterQuestions(topic: string, maxRows = 2500): Promise<PracticeQuestion[]> {
  return fetchTopicQuestions('Quant', topic, maxRows);
}

const prefetchedTopics = new Set<string>();
const prefetchedQuestionCache = new Map<string, PracticeQuestion[]>();

/**
 * Quietly warms active + next Quant chapter data when online & not in Data Saver mode.
 * Zero UI impact — simply eliminates mid-session spinner latency on weak mobile networks.
 */
export function prefetchQuantChapter(topic: string): void {
  const key = topic.trim();
  if (!key || prefetchedTopics.has(key)) return;
  if (typeof navigator === 'undefined' || !navigator.onLine) return;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (conn?.saveData) return;
  prefetchedTopics.add(key);
  const run = () => {
    void fetchTopicQuestions('Quant', key)
      .then((rows) => {
        if (rows.length > 0) prefetchedQuestionCache.set(key, rows);
      })
      .catch(() => {
        prefetchedTopics.delete(key);
      });
  };
  const win = window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number };
  if (typeof win.requestIdleCallback === 'function') {
    win.requestIdleCallback(run, { timeout: 4000 });
  } else {
    window.setTimeout(run, 1500);
  }
}

export function getPrefetchedQuantChapter(topic: string): PracticeQuestion[] | undefined {
  return prefetchedQuestionCache.get(topic.trim());
}

/** Keyword search across live Supabase question bank (used by Vault Aditya Ranjan / Global Search). */
export async function searchRemoteQuestions(opts: {
  query: string;
  subject?: PracticeSubject | '';
  topic?: string;
  limit?: number;
}): Promise<PracticeQuestion[]> {
  const params = new URLSearchParams({
    select: 'id,subject,topic,pattern,pattern_id,difficulty,tier,q,opts,ans,sol,shortcut,shift,year',
    order: 'id.asc',
    limit: String(opts.limit ?? 40),
  });
  if (opts.subject) params.set('subject', `eq.${opts.subject}`);
  if (opts.topic) params.set('topic', `eq.${opts.topic}`);
  const needle = opts.query.trim();
  if (needle) params.set('q', `ilike.*${needle.replace(/[*,()\\]/g, ' ')}*`);

  const res = await fetchWithTimeout(`${SUPABASE_URL}/rest/v1/questions?${params.toString()}`, { headers: SB_HEADERS });
  if (!res.ok) throw new Error(`Search failed (${res.status})`);
  const rows = (await res.json()) as RemoteQuestionRow[];
  return (Array.isArray(rows) ? rows : []).filter(isValidRow).map((r) => mapRemoteRow(r, opts.subject || 'Quant'));
}

export async function fetchSubjectQuestions(
  subject: PracticeSubject,
  limit = 60,
  offset = 0
): Promise<PracticeQuestion[]> {
  const url = `${SUPABASE_URL}/rest/v1/questions?select=id,subject,topic,pattern,pattern_id,difficulty,tier,q,opts,ans,sol,shortcut,shift,year&subject=eq.${encodeURIComponent(
    subject
  )}&order=id.asc&limit=${limit}&offset=${Math.max(0, offset)}`;
  const res = await fetchWithTimeout(url, { headers: SB_HEADERS });
  if (!res.ok) throw new Error(`Could not fetch ${subject} questions (${res.status})`);
  const rows = (await res.json()) as RemoteQuestionRow[];
  return (Array.isArray(rows) ? rows : []).filter(isValidRow).map((r) => mapRemoteRow(r, subject));
}
