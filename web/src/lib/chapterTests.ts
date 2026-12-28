import { ADITYA_CHAPTERS, type BankCountsBySubject, type PracticeSubject, fetchTopicQuestions } from '@/lib/banks';
import {
  type BuiltMockPaper,
  type MockQuestion,
  loadCuratedPaper,
  loadMockIndex,
} from '@/lib/mockBuilder';
import { mapMockSubjectToPractice, mapMockTopicToChapter } from '@/lib/similarQuestions';
import type { LegacyCompatibleState, SolvedRecord } from '@/lib/types';

export const CHAPTER_KEY_PREFIX = 'ch::';

export function chapterMasteryKey(subject: PracticeSubject, chapter: string): string {
  return `${CHAPTER_KEY_PREFIX}${subject}::${chapter}`;
}

export function slugifyChapter(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function chapterTestIdPrefix(subject: PracticeSubject, chapter: string): string {
  return `CHTEST-${subject}-${slugifyChapter(chapter)}`;
}

export interface MasteredChapterInfo {
  subject: PracticeSubject;
  topic: string;
  solved: number;
  total: number;
  pct: number;
  manual: boolean;
  auto: boolean;
  lastTestedDate: string | null;
  bestPct: number | null;
}

export interface SubjectRetentionSummary {
  subject: PracticeSubject;
  totalChapters: number;
  masteredChapters: MasteredChapterInfo[];
  allMastered: boolean;
  /** Oldest-tested (or never-tested) mastered chapter due next for retention. */
  nextDue: MasteredChapterInfo | null;
  /** Chapter actually tested today, if any (prevents misleadingly showing nextDue as Done). */
  doneChapterToday: MasteredChapterInfo | null;
  doneToday: boolean;
}

export function getLastTestedInfo(
  mockHistory: LegacyCompatibleState['mockHistory'],
  subject: PracticeSubject,
  chapter: string
): { lastTestedDate: string | null; bestPct: number | null } {
  const prefix = chapterTestIdPrefix(subject, chapter);
  let lastTestedDate: string | null = null;
  let bestPct: number | null = null;
  for (const h of mockHistory) {
    const id = String(h?.id ?? '');
    if (!id.startsWith(`${prefix}-`) && id !== prefix) continue;
    const d = String(h?.date ?? '').slice(0, 10);
    if (d && (!lastTestedDate || d > lastTestedDate)) lastTestedDate = d;
    const pct = Math.round(((Number(h?.rawScore) || 0) / Math.max(1, Number(h?.maxScore) || 1)) * 100);
    if (bestPct === null || pct > bestPct) bestPct = pct;
  }
  return { lastTestedDate, bestPct };
}

/** Computes mastered chapters and next due chapterwise retention test per subject. */
export function computeChapterRetentionPlan(
  solvedById: Record<string, SolvedRecord>,
  patternStats: LegacyCompatibleState['patternStats'],
  mockHistory: LegacyCompatibleState['mockHistory'],
  todayStr: string,
  bankCounts?: BankCountsBySubject
): {
  bySubject: Record<PracticeSubject, SubjectRetentionSummary>;
  primaryDue: {
    subject: PracticeSubject;
    chapter: MasteredChapterInfo;
    doneChapter: MasteredChapterInfo | null;
    masteredCount: number;
    totalChapters: number;
    doneToday: boolean;
    activeSubjectsCount: number;
  } | null;
} {
  const solvedCountBySubjTopic = new Map<string, number>();
  for (const rec of Object.values(solvedById ?? {})) {
    if (!rec?.subject || !rec?.topic) continue;
    const subj = mapMockSubjectToPractice(rec.subject);
    const ch = subj === 'Quant' ? mapMockTopicToChapter('Quant', rec.topic) : rec.topic;
    const key = `${subj}::${ch}`;
    solvedCountBySubjTopic.set(key, (solvedCountBySubjTopic.get(key) ?? 0) + 1);
  }

  // Known chapters per subject: all 26 Quant chapters + bankCounts / touched / manually mastered topics
  const chaptersBySubj: Record<PracticeSubject, Array<{ topic: string; total: number }>> = {
    Quant: ADITYA_CHAPTERS.map((c) => ({ topic: c.topic, total: c.count })),
    Reasoning: [],
    English: [],
    GS: [],
    Computer: [],
  };

  const ensureSubjTopic = (subj: PracticeSubject, topic: string, fallbackTotal = 40) => {
    if (!topic) return;
    const existing = chaptersBySubj[subj].find((c) => c.topic.toLowerCase() === topic.toLowerCase());
    if (existing) {
      if (fallbackTotal > 0 && existing.total !== fallbackTotal) existing.total = fallbackTotal;
      return;
    }
    chaptersBySubj[subj].push({ topic, total: fallbackTotal });
  };

  if (bankCounts) {
    for (const s of ['Reasoning', 'English', 'GS', 'Computer'] as PracticeSubject[]) {
      for (const [t, cnt] of Object.entries(bankCounts[s] ?? {})) {
        if (cnt > 0) ensureSubjTopic(s, t, cnt);
      }
    }
  }

  for (const key of solvedCountBySubjTopic.keys()) {
    const [s, t] = key.split('::');
    if (s && t && ['Quant', 'Reasoning', 'English', 'GS', 'Computer'].includes(s)) {
      ensureSubjTopic(s as PracticeSubject, t);
    }
  }
  for (const [k, v] of Object.entries(patternStats ?? {})) {
    if (!k.startsWith(CHAPTER_KEY_PREFIX) || !v?.mastered) continue;
    const rest = k.slice(CHAPTER_KEY_PREFIX.length);
    const sep = rest.indexOf('::');
    if (sep > 0) {
      const s = rest.slice(0, sep) as PracticeSubject;
      const t = rest.slice(sep + 2);
      if (['Quant', 'Reasoning', 'English', 'GS', 'Computer'].includes(s)) {
        ensureSubjTopic(s, t);
      }
    }
  }

  const subjects: PracticeSubject[] = ['Quant', 'Reasoning', 'English', 'GS', 'Computer'];
  const bySubject = {} as Record<PracticeSubject, SubjectRetentionSummary>;
  const candidates: Array<{
    subject: PracticeSubject;
    chapter: MasteredChapterInfo;
    doneChapter: MasteredChapterInfo | null;
    masteredCount: number;
    totalChapters: number;
    doneToday: boolean;
  }> = [];

  for (const subj of subjects) {
    const list = chaptersBySubj[subj];
    const masteredChapters: MasteredChapterInfo[] = [];

    for (const ch of list) {
      const solved = solvedCountBySubjTopic.get(`${subj}::${ch.topic}`) ?? 0;
      const pct = ch.total > 0 ? Math.min(100, Math.round((solved / ch.total) * 100)) : 0;
      const auto = ch.total > 0 && solved / ch.total >= 0.8;
      // Mastery is strictly automatic from solved question counts (>=80% solved).
      const manual = false;
      if (auto) {
        const { lastTestedDate, bestPct } = getLastTestedInfo(mockHistory, subj, ch.topic);
        masteredChapters.push({
          subject: subj,
          topic: ch.topic,
          solved,
          total: ch.total,
          pct,
          manual,
          auto,
          lastTestedDate,
          bestPct,
        });
      }
    }

    // Oldest tested (or never tested) first
    masteredChapters.sort((a, b) => {
      if (!a.lastTestedDate && b.lastTestedDate) return -1;
      if (a.lastTestedDate && !b.lastTestedDate) return 1;
      if (a.lastTestedDate && b.lastTestedDate && a.lastTestedDate !== b.lastTestedDate) {
        return a.lastTestedDate.localeCompare(b.lastTestedDate);
      }
      return a.topic.localeCompare(b.topic);
    });

    const hasKnownTotal = subj === 'Quant' || Boolean(bankCounts && Object.keys(bankCounts[subj] ?? {}).length > 0);
    const totalChapters = subj === 'Quant' ? ADITYA_CHAPTERS.length : Math.max(list.length, masteredChapters.length);
    const allMastered = hasKnownTotal && totalChapters > 0 && masteredChapters.length >= totalChapters;
    const doneTodayEntry = mockHistory.find(
      (h) => String(h?.id ?? '').startsWith(`CHTEST-${subj}-`) && String(h?.date ?? '').slice(0, 10) === todayStr
    );
    const doneToday = Boolean(doneTodayEntry);
    const doneChapterToday = doneTodayEntry
      ? masteredChapters.find((m) => {
          const p = chapterTestIdPrefix(subj, m.topic);
          const id = String(doneTodayEntry.id ?? '');
          return id === p || id.startsWith(`${p}-`);
        }) ?? null
      : null;
    const nextDue = !allMastered && masteredChapters.length > 0 ? masteredChapters[0] : null;

    bySubject[subj] = {
      subject: subj,
      totalChapters,
      masteredChapters,
      allMastered,
      nextDue,
      doneChapterToday,
      doneToday,
    };

    if (nextDue) {
      candidates.push({
        subject: subj,
        chapter: nextDue,
        doneChapter: doneChapterToday,
        masteredCount: masteredChapters.length,
        totalChapters,
        doneToday,
      });
    }
  }

  // Prefer not-yet-done-today subject with the oldest-tested mastered chapter
  candidates.sort((a, b) => {
    if (a.doneToday !== b.doneToday) return a.doneToday ? 1 : -1;
    const ad = a.chapter.lastTestedDate ?? '';
    const bd = b.chapter.lastTestedDate ?? '';
    if (ad !== bd) return ad.localeCompare(bd);
    return a.subject === 'Quant' ? -1 : b.subject === 'Quant' ? 1 : 0;
  });

  return {
    bySubject,
    primaryDue: candidates.length > 0 ? { ...candidates[0], activeSubjectsCount: candidates.length } : null,
  };
}

export function getTypeKey(raw: string | undefined, fallbackChapter: string): string {
  const s = String(raw ?? '').trim() || fallbackChapter;
  return s.toLowerCase().replace(/\s+/g, ' ');
}

export interface SeenTypeStat {
  seenCount: number;
  lastSeenOrder: number;
  lastSeenDate: string;
}

/**
 * Extracts per-type (subTopic/pattern) test recency for a chapter from `mockHistory`.
 * `mockHistory` is stored newest-first, so we reverse it so higher `lastSeenOrder` = more recent.
 */
export function getSeenTypeStats(
  mockHistory: LegacyCompatibleState['mockHistory'],
  subject: PracticeSubject,
  chapter: string
): Map<string, SeenTypeStat> {
  const prefix = chapterTestIdPrefix(subject, chapter);
  const stats = new Map<string, SeenTypeStat>();
  const oldestFirst = mockHistory.slice().reverse();
  let order = 0;

  for (const h of oldestFirst) {
    const id = String(h?.id ?? '');
    if (!id.startsWith(`${prefix}-`) && id !== prefix) continue;
    order += 1;
    const d = String(h?.date ?? '').slice(0, 10);
    const seenInAttempt = new Set<string>();
    for (const ts of h?.topicStats ?? []) {
      const tKey = getTypeKey(ts?.subTopic || ts?.topic, chapter);
      if (seenInAttempt.has(tKey)) continue;
      seenInAttempt.add(tKey);
      const prev = stats.get(tKey);
      stats.set(tKey, {
        seenCount: (prev?.seenCount ?? 0) + 1,
        lastSeenOrder: order,
        lastSeenDate: d && (!prev?.lastSeenDate || d > prev.lastSeenDate) ? d : prev?.lastSeenDate ?? '',
      });
    }
  }
  return stats;
}

/**
 * Selects `count` questions balancing ALL distinct types in the pool:
 * 1. Never-tested types first (random order, non-linear).
 * 2. Least-recently tested types next (so overflow types rotate onto next day's test).
 * 3. Fewest times tested as tie-breaker.
 * Round-robins 1 Q per type before taking a 2nd Q from any type, then shuffles final order.
 * Within each type bucket, unsolved questions come before already-solved questions.
 */
export function selectTypeBalancedQuestions(
  pool: MockQuestion[],
  count: number,
  chapter: string,
  seenStats: Map<string, SeenTypeStat>,
  solvedIds?: Set<string>,
  rng: () => number = Math.random
): { chosen: MockQuestion[]; coveredTypes: number; totalTypes: number; newTypesPicked: number } {
  const shuffleWith = <T,>(arr: T[]): T[] => {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };

  const buckets = new Map<string, MockQuestion[]>();
  for (const q of pool) {
    const k = getTypeKey(q.subTopic || q.topic, chapter);
    const list = buckets.get(k);
    if (list) list.push(q);
    else buckets.set(k, [q]);
  }

  // Randomize within each bucket, putting unsolved questions ahead of already-solved ones
  for (const [k, list] of buckets.entries()) {
    if (solvedIds && solvedIds.size > 0) {
      const unsolved = shuffleWith(list.filter((q) => !solvedIds.has(String(q.id))));
      const solved = shuffleWith(list.filter((q) => solvedIds.has(String(q.id))));
      buckets.set(k, [...unsolved, ...solved]);
    } else {
      buckets.set(k, shuffleWith(list));
    }
  }

  // Sort type keys by fairness (unseen -> oldest tested -> fewest seen), with random tie-break
  const orderedKeys = Array.from(buckets.keys())
    .map((key) => {
      const st = seenStats.get(key);
      return {
        key,
        seenCount: st?.seenCount ?? 0,
        lastSeenOrder: st?.lastSeenOrder ?? 0,
        tie: rng(),
      };
    })
    .sort((a, b) => {
      const aUnseen = a.seenCount === 0;
      const bUnseen = b.seenCount === 0;
      if (aUnseen !== bUnseen) return aUnseen ? -1 : 1;
      if (a.lastSeenOrder !== b.lastSeenOrder) return a.lastSeenOrder - b.lastSeenOrder;
      if (a.seenCount !== b.seenCount) return a.seenCount - b.seenCount;
      return a.tie - b.tie;
    })
    .map((x) => x.key);

  const chosen: MockQuestion[] = [];
  const pickedTypes = new Set<string>();
  let newTypesPicked = 0;
  let round = 0;

  while (chosen.length < count) {
    let addedInRound = 0;
    for (const key of orderedKeys) {
      if (chosen.length >= count) break;
      const bucket = buckets.get(key);
      if (!bucket || round >= bucket.length) continue;
      chosen.push(bucket[round]);
      if (!pickedTypes.has(key)) {
        pickedTypes.add(key);
        if ((seenStats.get(key)?.seenCount ?? 0) === 0) newTypesPicked += 1;
      }
      addedInRound += 1;
    }
    if (addedInRound === 0) break;
    round += 1;
  }

  return {
    chosen: shuffleWith(chosen),
    coveredTypes: pickedTypes.size,
    totalTypes: orderedKeys.length,
    newTypesPicked,
  };
}

/**
 * Builds a timed Chapterwise Retention Test from BOTH the uploaded 2027 mock/daily bank
 * (offline-ready, exact micro-patterns) AND Supabase CGL PYQ bank (when online).
 * Uses type-balanced round-robin selection so every test covers distinct types and
 * overflow types rotate automatically into subsequent days' chapter tests.
 */
export async function buildChapterwiseTest(opts: {
  subject: PracticeSubject;
  chapter: string;
  count: number;
  mins: number;
  mockHistory?: LegacyCompatibleState['mockHistory'];
  solvedById?: Record<string, SolvedRecord>;
}): Promise<BuiltMockPaper & { coveredTypes: number; totalTypes: number; newTypesPicked: number }> {
  const { subject, chapter, count, mins, mockHistory = [], solvedById } = opts;
  const mockSubj = subject === 'GS' ? 'GA' : subject;
  const pool: MockQuestion[] = [];
  const seenStems = new Set<string>();

  const pushUnique = (q: MockQuestion) => {
    const key = q.q.trim().toLowerCase();
    if (!key || seenStems.has(key) || q.opts.length < 2) return;
    seenStems.add(key);
    pool.push({
      ...q,
      subTopic: String(q.subTopic ?? '').trim() || String(q.topic ?? '').trim() || chapter,
    });
  };

  // 1. Pull ALL matching questions from uploaded 2027 mock & daily bank (works 100% offline!)
  if (mockSubj !== 'Computer') {
    try {
      const index = await loadMockIndex();
      const targetLow = chapter.trim().toLowerCase();
      for (const entry of index) {
        const paper = await loadCuratedPaper(entry);
        for (const sec of paper.sections) {
          const sKey = sec.subject === 'GS' ? 'GA' : sec.subject;
          if (sKey !== mockSubj) continue;
          for (const q of sec.questions) {
            const mapped = subject === 'Quant' ? mapMockTopicToChapter('Quant', q.topic) : q.topic;
            const qLow = q.topic.toLowerCase();
            if (mapped.toLowerCase() === targetLow || qLow.includes(targetLow) || targetLow.includes(qLow)) {
              pushUnique(q);
            }
          }
        }
      }
    } catch {
      // ignore offline read errors
    }
  }

  // 2. Always enrich with Supabase Topic Practice bank (official Type I..XX patterns) when online
  try {
    const remote = await fetchTopicQuestions(subject, chapter);
    for (const rq of remote) {
      pushUnique({
        id: String(rq.id),
        subject: mockSubj,
        topic: rq.topic || chapter,
        subTopic: rq.pattern ?? rq.topic ?? chapter,
        q: rq.q,
        opts: rq.opts,
        ans: rq.ans,
        sol: rq.sol || '',
        shortcut: rq.shortcut ?? undefined,
      });
    }
  } catch {
    // fallback gracefully to offline mock pool
  }

  if (pool.length === 0) {
    throw new Error(`No questions found yet for ${subject} · ${chapter}`);
  }

  const seenStats = getSeenTypeStats(mockHistory, subject, chapter);
  const solvedIds = solvedById ? new Set(Object.keys(solvedById)) : undefined;
  const { chosen, coveredTypes, totalTypes, newTypesPicked } = selectTypeBalancedQuestions(
    pool,
    count,
    chapter,
    seenStats,
    solvedIds
  );

  return {
    id: `${chapterTestIdPrefix(subject, chapter)}-${Date.now()}`,
    title: `Chapterwise Test · ${chapter}`,
    tier: 'T1',
    pos: 2,
    neg: 0.5,
    maxScore: chosen.length * 2,
    coveredTypes,
    totalTypes,
    newTypesPicked,
    sections: [
      {
        name: `${subject} · ${chapter} · ${coveredTypes} type${coveredTypes === 1 ? '' : 's'}`,
        subject: mockSubj,
        mins,
        questions: chosen,
      },
    ],
  };
}
