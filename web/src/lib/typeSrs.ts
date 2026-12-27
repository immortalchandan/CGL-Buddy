import { ADITYA_CHAPTERS, type PracticeSubject, fetchTopicQuestions } from '@/lib/banks';
import type { BuiltMockPaper, MockQuestion } from '@/lib/mockBuilder';
import { mapMockSubjectToPractice, mapMockTopicToChapter } from '@/lib/similarQuestions';
import { type CustomRotationState, type TypeSrsEntry, getIstDateStr } from '@/lib/types';

export const SRS_INTERVALS_DAYS: ReadonlyArray<number> = [1, 3, 7, 14, 30];
export const FAST_GATE_SEC = 36;
export const SLOW_GATE_SEC = 45;

const SYNTHETIC_SHIFT_RE = /predict|auto\s+\d{4}|batch\s+\d+|target tier|new-pattern tier|mock\s+\d+/i;
const CORRUPT_OCR_OPT_RE = /([^\d\s.])\1{6,}/;

function isCleanPyqQuantRow(year?: number | string, shift?: string, opts?: string[]): boolean {
  if (SYNTHETIC_SHIFT_RE.test(String(shift ?? ''))) return false;
  const yNum = Number(String(year ?? '').slice(0, 4));
  if (!Number.isFinite(yNum) || yNum < 2015 || yNum > 2026) return false;
  if (!Array.isArray(opts) || opts.length < 2) return false;
  return !opts.some((o) => CORRUPT_OCR_OPT_RE.test(String(o ?? '')));
}

function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + days));
  return dt.toISOString().slice(0, 10);
}

function diffDaysIso(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  return Math.round(
    (Date.UTC(ty || 2026, (tm || 1) - 1, td || 1) - Date.UTC(fy || 2026, (fm || 1) - 1, fd || 1)) / 86_400_000
  );
}

export function makeTypeSrsKey(subject: string, chapter: string, pattern?: string): string {
  const subj = mapMockSubjectToPractice(subject);
  const ch = subj === 'Quant' ? mapMockTopicToChapter('Quant', chapter) : chapter.trim();
  const pat = (pattern || 'General').trim().toLowerCase().replace(/\s+/g, ' ');
  return `${subj}::${ch}::${pat}`;
}

export type SpeedGateResult = 'fast' | 'ok' | 'slow' | 'wrong' | 'skipped';

/** Classifies a timed question attempt against SSC CGL 36s/45s speed gates. */
export function classifySpeedGate(skipped: boolean, ok: boolean, timeSpentSec: number): SpeedGateResult {
  if (skipped) return 'skipped';
  if (!ok) return 'wrong';
  if (timeSpentSec > SLOW_GATE_SEC) return 'slow';
  if (timeSpentSec <= FAST_GATE_SEC) return 'fast';
  return 'ok';
}

export interface TypeSrsUpdateInput {
  subject: string;
  chapter: string;
  pattern: string;
  outcome: 'correct' | 'wrong' | 'skipped';
  sec: number;
  timed: boolean;
}

/** Pure 5-box Leitner SRS transition for a book Type with SSC CGL 36s/45s speed gating. */
export function evaluateTypeSrsUpdate(
  prev: TypeSrsEntry | undefined,
  input: TypeSrsUpdateInput,
  todayStr = getIstDateStr(),
  nowMs = Date.now()
): TypeSrsEntry {
  const subj = mapMockSubjectToPractice(input.subject) as PracticeSubject;
  const chapter = subj === 'Quant' ? mapMockTopicToChapter('Quant', input.chapter) : input.chapter.trim();
  const cleanPattern = (input.pattern || 'General').trim();
  const key = makeTypeSrsKey(subj, chapter, cleanPattern);
  const sec = Math.max(0, Math.min(600, Math.round((Number(input.sec) || 0) * 10) / 10));

  const base: TypeSrsEntry = prev ?? {
    key,
    subject: subj,
    chapter,
    pattern: cleanPattern,
    box: 1,
    dueDate: addDaysIso(todayStr, 1),
    reps: 0,
    correctCount: 0,
    wrongCount: 0,
    slowCount: 0,
    avgSec: 0,
    lastSec: 0,
    lastResult: 'seed',
    lastUpdated: nowMs,
  };

  if (!input.timed) {
    // Untimed first-pass practice seeds the Type into Box 1 without speed penalty
    return {
      ...base,
      pattern: cleanPattern || base.pattern,
      reps: base.reps + 1,
      correctCount: base.correctCount + (input.outcome === 'correct' ? 1 : 0),
      wrongCount: base.wrongCount + (input.outcome === 'wrong' ? 1 : 0),
      lastSec: sec > 0 ? sec : base.lastSec,
      lastResult: prev ? base.lastResult : 'seed',
      lastUpdated: nowMs,
    };
  }

  const gate = classifySpeedGate(input.outcome === 'skipped', input.outcome === 'correct', sec);
  let nextBox: 1 | 2 | 3 | 4 | 5 = base.box;
  let nextDays = 1;
  let slowBump = 0;

  if (gate === 'wrong' || gate === 'skipped') {
    nextBox = 1;
    nextDays = 1;
  } else if (gate === 'slow') {
    // Right answer but >45s — hold box and re-queue in 2-3 days
    nextBox = base.box;
    nextDays = base.box <= 2 ? 2 : 3;
    slowBump = 1;
  } else if (gate === 'ok') {
    // Right in 37-45s — hold box and revisit in 3 days to push under 36s
    nextBox = base.box;
    nextDays = 3;
  } else {
    // Fast correct <=36s — promote box (1d -> 3d -> 7d -> 14d -> 30d)
    nextBox = Math.min(5, base.box + 1) as 1 | 2 | 3 | 4 | 5;
    nextDays = SRS_INTERVALS_DAYS[nextBox - 1] ?? 30;
  }

  const nextAvg =
    sec > 0
      ? base.avgSec > 0
        ? Math.round((base.avgSec * 0.65 + sec * 0.35) * 10) / 10
        : sec
      : base.avgSec;

  return {
    ...base,
    pattern: cleanPattern || base.pattern,
    box: nextBox,
    dueDate: addDaysIso(todayStr, nextDays),
    reps: base.reps + 1,
    correctCount: base.correctCount + (input.outcome === 'correct' ? 1 : 0),
    wrongCount: base.wrongCount + (input.outcome === 'wrong' ? 1 : 0),
    slowCount: base.slowCount + slowBump,
    avgSec: nextAvg,
    lastSec: sec,
    lastResult: gate,
    lastUpdated: nowMs,
  };
}

export function summarizeTypeSrs(
  typeSrs: Record<string, TypeSrsEntry> | undefined,
  todayStr = getIstDateStr()
): {
  total: number;
  due: TypeSrsEntry[];
  slow: TypeSrsEntry[];
  weakBox: TypeSrsEntry[];
  mastered: TypeSrsEntry[];
  allSorted: TypeSrsEntry[];
} {
  const entries = Object.values(typeSrs ?? {}).filter((e) => e && e.subject === 'Quant' && e.chapter && e.pattern);
  const priorityScore = (e: TypeSrsEntry) => {
    const overdue = Math.max(0, diffDaysIso(e.dueDate, todayStr));
    return (
      overdue * 4 +
      (e.dueDate <= todayStr ? 20 : 0) +
      (e.box === 1 ? 10 : 0) +
      (e.lastResult === 'slow' ? 8 : 0) +
      (e.avgSec > SLOW_GATE_SEC ? 5 : 0) +
      (e.lastResult === 'wrong' ? 6 : 0)
    );
  };
  const allSorted = [...entries].sort(
    (a, b) => priorityScore(b) - priorityScore(a) || a.dueDate.localeCompare(b.dueDate)
  );
  const due = allSorted.filter((e) => e.dueDate <= todayStr);
  const slow = allSorted.filter((e) => e.lastResult === 'slow' || e.avgSec > SLOW_GATE_SEC);
  const weakBox = allSorted.filter((e) => e.box <= 2);
  const mastered = allSorted.filter((e) => e.box >= 4 && e.avgSec <= SLOW_GATE_SEC);
  return { total: entries.length, due, slow, weakBox, mastered, allSorted };
}

/** Builds a timed Daily "Due Types" sprint (1 fresh PYQ book Q per overdue/slow Type first). */
export async function buildDueTypesDailyPaper(opts: {
  typeSrs: Record<string, TypeSrsEntry> | undefined;
  count: 15 | 25;
  rotation?: CustomRotationState;
  fallbackChapters?: string[];
  todayStr?: string;
}): Promise<BuiltMockPaper & { sourceNote: string; dueUsed: number; slowUsed: number }> {
  const todayStr = opts.todayStr ?? getIstDateStr();
  const sum = summarizeTypeSrs(opts.typeSrs, todayStr);
  const validQuant = new Set(ADITYA_CHAPTERS.map((c) => c.topic));
  const qSeen = opts.rotation?.qLastSeen ?? {};
  const cooldownCutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;

  // Pick target Types: overdue/slow first, then oldest remaining tracked Types
  const targetEntries: TypeSrsEntry[] = [...sum.allSorted]
    .filter((e) => validQuant.has(e.chapter))
    .slice(0, opts.count);

  const dueUsed = targetEntries.filter((e) => e.dueDate <= todayStr).length;
  const slowUsed = targetEntries.filter((e) => e.lastResult === 'slow' || e.avgSec > SLOW_GATE_SEC).length;

  const chaptersToFetch = new Set<string>(targetEntries.map((e) => e.chapter));
  if (chaptersToFetch.size < 4) {
    const extras =
      opts.fallbackChapters && opts.fallbackChapters.length > 0
        ? opts.fallbackChapters.filter((c) => validQuant.has(c))
        : ['Geometry', 'Mensuration 2D & 3D', 'Trigonometry', 'Algebra'];
    for (const ch of extras.slice(0, 5)) chaptersToFetch.add(ch);
  }

  const chList = Array.from(chaptersToFetch);
  const settled = await Promise.allSettled(chList.map((ch) => fetchTopicQuestions('Quant', ch, 1000)));
  const byChapter = new Map<string, MockQuestion[]>();
  const byKey = new Map<string, MockQuestion[]>();

  for (let i = 0; i < chList.length; i++) {
    const res = settled[i];
    const ch = chList[i];
    if (res.status !== 'fulfilled') continue;
    const clean: MockQuestion[] = [];
    for (const r of res.value) {
      if (!isCleanPyqQuantRow(r.year, r.shift, r.opts)) continue;
      const mq: MockQuestion = {
        id: String(r.id),
        subject: 'Quant',
        topic: r.topic || ch,
        subTopic: r.pattern || r.topic || undefined,
        bookPattern: r.pattern || undefined,
        year: r.year || undefined,
        shift: r.shift || undefined,
        isPyq: true,
        q: r.q,
        opts: r.opts,
        ans: r.ans,
        sol: r.sol || '',
        shortcut: r.shortcut || undefined,
      };
      clean.push(mq);
      const tk = makeTypeSrsKey('Quant', ch, r.pattern || r.topic);
      const arr = byKey.get(tk);
      if (arr) arr.push(mq);
      else byKey.set(tk, [mq]);
    }
    byChapter.set(ch, clean);
  }

  const chosen: MockQuestion[] = [];
  const usedIds = new Set<string>();
  const usedTypes = new Set<string>();

  const pickBestFromList = (list: MockQuestion[]): MockQuestion | null => {
    const pool = list.filter((q) => !usedIds.has(q.id));
    if (pool.length === 0) return null;
    const fresh = pool.filter((q) => (qSeen[q.id] ?? 0) < cooldownCutoff);
    const active = fresh.length > 0 ? fresh : pool;
    // Prefer oldest-seen Q
    active.sort((a, b) => (qSeen[a.id] ?? 0) - (qSeen[b.id] ?? 0));
    return active[0];
  };

  for (const entry of targetEntries) {
    if (chosen.length >= opts.count) break;
    const exactList = byKey.get(entry.key) ?? [];
    let picked = pickBestFromList(exactList);
    if (!picked && exactList.length === 0) {
      // Fallback: match substring of pattern inside same chapter
      const patLow = entry.pattern.toLowerCase();
      const chListQs = (byChapter.get(entry.chapter) ?? []).filter((q) =>
        (q.bookPattern || '').toLowerCase().includes(patLow.slice(0, 12))
      );
      picked = pickBestFromList(chListQs);
    }
    if (picked) {
      usedIds.add(picked.id);
      usedTypes.add(entry.key);
      chosen.push(picked);
    }
  }

  // Top up to requested count with distinct book Types from fetched chapters if needed
  if (chosen.length < opts.count) {
    const leftoverByType = new Map<string, MockQuestion[]>();
    for (const [ch, qs] of byChapter.entries()) {
      for (const q of qs) {
        if (usedIds.has(q.id)) continue;
        const tk = makeTypeSrsKey('Quant', ch, q.bookPattern || q.subTopic);
        if (usedTypes.has(tk)) continue;
        const arr = leftoverByType.get(tk);
        if (arr) arr.push(q);
        else leftoverByType.set(tk, [q]);
      }
    }
    for (const [tk, list] of leftoverByType.entries()) {
      if (chosen.length >= opts.count) break;
      const picked = pickBestFromList(list);
      if (picked) {
        usedIds.add(picked.id);
        usedTypes.add(tk);
        chosen.push(picked);
      }
    }
  }

  if (chosen.length === 0) {
    throw new Error('Could not load Due Types PYQ book questions from Supabase.');
  }

  const mins = Math.max(1, Math.ceil(chosen.length * 0.6));
  const seed = `DUETYPES-${todayStr}-${Date.now()}`;
  return {
    id: seed,
    title: `Due Types SRS Sprint (${chosen.length} Qs · ${mins}m)`,
    tier: 'T1',
    pos: 2,
    neg: 0.5,
    maxScore: chosen.length * 2,
    sourceNote: `Due Types SRS · ${dueUsed} due · ${slowUsed} slow (>45s) · PYQ Book Only`,
    dueUsed,
    slowUsed,
    sections: [
      {
        name: 'Quant · Due Types SRS',
        subject: 'Quant',
        mins,
        questions: chosen,
      },
    ],
  };
}
