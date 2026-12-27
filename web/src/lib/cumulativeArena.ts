import { fetchTopicQuestions } from '@/lib/banks';
import {
  type BuiltMockPaper,
  type MockQuestion,
  loadCuratedPaper,
  loadMockIndex,
} from '@/lib/mockBuilder';
import { mapMockSubjectToPractice, mapMockTopicToChapter } from '@/lib/similarQuestions';
import { SUPABASE_ANON_KEY, SUPABASE_URL, supabase } from '@/lib/supabase';
import type { LeaderboardRow } from '@/lib/types';

const LOCAL_LB_KEY = 'cgl_daily_lb_local_v1';

/** Deterministic FNV-1a 32-bit hash for stable cross-device seeding. */
export function fnv1a32(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Deterministic PRNG (Mulberry32). Identical seed => identical sequence on every browser. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(arr: T[], seed: number): T[] {
  const out = arr.slice();
  const rng = mulberry32(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function dayIndexFromIso(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  return Math.floor(Date.UTC(y || 2026, (m || 1) - 1, d || 1) / 86_400_000);
}

export function canonicalizeChapters(chapters: string[]): string[] {
  const seen = new Map<string, string>();
  for (const raw of chapters) {
    const clean = String(raw || '').trim();
    if (!clean) continue;
    const low = clean.toLowerCase();
    if (!seen.has(low)) seen.set(low, clean);
  }
  return Array.from(seen.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map((x) => x[1]);
}

/**
 * Computes eligible chapters for an aspirant's personal Daily Challenge:
 * - Includes ALL completed Quant chapters (auto >=80% solved or manually marked mastered),
 *   regardless of whether the aspirant follows the roadmap order or studies Algebra/Geometry directly.
 * - Explicitly EXCLUDES the current ongoing chapter (`ongoingTopic`) if it is still incomplete (`solved < total`).
 */
export function getEligibleArenaChapters(
  masteredChapters: Array<{ topic: string; solved: number; total: number }>,
  ongoingTopic?: string | null
): { eligible: string[]; excludedOngoing: string | null } {
  const ongoingLow = String(ongoingTopic || '').trim().toLowerCase();
  let excludedOngoing: string | null = null;
  const rawEligible: string[] = [];

  for (const ch of masteredChapters) {
    const isOngoingIncomplete =
      Boolean(ongoingLow) &&
      ch.topic.trim().toLowerCase() === ongoingLow &&
      ch.solved < ch.total;
    if (isOngoingIncomplete) {
      excludedOngoing = ch.topic;
      continue;
    }
    rawEligible.push(ch.topic);
  }

  return {
    eligible: canonicalizeChapters(rawEligible),
    excludedOngoing,
  };
}

/**
 * Shared Daily Cumulative Arena `week_id` (used as both paper ID prefix and Supabase leaderboard key).
 * Any two students with the exact same mastered chapters on the same IST date share the EXACT same ID,
 * questions, and live leaderboard.
 */
export function getCumulativeCohortWeekId(dateStr: string, chapters: string[]): string {
  const canon = canonicalizeChapters(chapters);
  const hashHex = fnv1a32(`cum|${canon.map((c) => c.toLowerCase()).join('|')}`).toString(16).padStart(8, '0');
  return `DAILY-CUM-${dateStr}-${canon.length}CH-${hashHex}`;
}

export function getCumulativeCohortLabel(chapters: string[]): string {
  const canon = canonicalizeChapters(chapters);
  if (canon.length === 0) return 'No mastered chapters yet';
  if (canon.length <= 2) return canon.join(' + ');
  return `${canon.slice(0, 2).join(' + ')} +${canon.length - 2} more`;
}

export interface DeterministicQuestion extends MockQuestion {
  _chapter: string;
  _typeKey: string;
}

/**
 * Pure, 100% deterministic cumulative question selector:
 * - Interleaves distinct types across ALL mastered chapters so every chapter is fairly represented.
 * - Uses `dayIndex * count` sliding window so Day 1, Day 2, Day 3... cycle through ALL types across
 *   all completed chapters without repeating linearly.
 * - Picks different questions inside each type on subsequent cycles.
 * - Final question order is deterministically shuffled by `(dateStr, cohortHash)`.
 */
export function selectDeterministicCumulativeQuestions(
  rawPool: Array<MockQuestion & { _chapter: string }>,
  chapters: string[],
  dateStr: string,
  count = 25
): { chosen: MockQuestion[]; coveredTypes: number; totalTypes: number; chapterCounts: Record<string, number> } {
  const canonChapters = canonicalizeChapters(chapters);
  const cohortSig = canonChapters.map((c) => c.toLowerCase()).join('|');
  const cohortSeed = fnv1a32(`cohort-order|${cohortSig}`);
  const daySeed = fnv1a32(`day-order|${dateStr}|${cohortSig}`);
  const dayIdx = dayIndexFromIso(dateStr);

  // Deduplicate canonically by lowercase stem, sort by (chapter, typeKey, stemHash) for total determinism
  const dedup = new Map<string, DeterministicQuestion>();
  for (const q of rawPool) {
    const stemKey = q.q.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!stemKey || q.opts.length < 2) continue;
    if (dedup.has(stemKey)) continue;
    const typeKey = (String(q.subTopic ?? '').trim() || String(q.topic ?? '').trim() || q._chapter)
      .toLowerCase()
      .replace(/\s+/g, ' ');
    dedup.set(stemKey, { ...q, _typeKey: typeKey });
  }

  // Group into Map<chapter, Map<typeKey, DeterministicQuestion[]>>
  const byChapter = new Map<string, Map<string, DeterministicQuestion[]>>();
  for (const ch of canonChapters) byChapter.set(ch.toLowerCase(), new Map());

  for (const q of dedup.values()) {
    const ck = q._chapter.toLowerCase();
    let chMap = byChapter.get(ck);
    if (!chMap) {
      chMap = new Map();
      byChapter.set(ck, chMap);
    }
    const list = chMap.get(q._typeKey);
    if (list) list.push(q);
    else chMap.set(q._typeKey, [q]);
  }

  // Sort questions deterministically inside each type bucket, then deterministically permute bucket list per cohort
  const chapterSlots: Array<Array<{ ch: string; typeKey: string; items: DeterministicQuestion[] }>> = [];
  for (const ch of canonChapters) {
    const chMap = byChapter.get(ch.toLowerCase());
    if (!chMap || chMap.size === 0) continue;
    const buckets = Array.from(chMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([typeKey, items]) => ({
        ch,
        typeKey,
        items: seededShuffle(
          items.sort((a, b) => fnv1a32(a.q).toString().localeCompare(fnv1a32(b.q).toString())),
          cohortSeed ^ fnv1a32(`${ch}|${typeKey}`)
        ),
      }));
    chapterSlots.push(seededShuffle(buckets, cohortSeed ^ fnv1a32(ch)));
  }

  // Interleave chapter slots round-robin so every mastered chapter appears evenly in the master type ring
  const interleavedRing: Array<{ ch: string; typeKey: string; items: DeterministicQuestion[] }> = [];
  let r = 0;
  while (true) {
    let added = 0;
    for (const slots of chapterSlots) {
      if (r < slots.length) {
        interleavedRing.push(slots[r]);
        added += 1;
      }
    }
    if (added === 0) break;
    r += 1;
  }

  const totalTypes = interleavedRing.length;
  if (totalTypes === 0) {
    return { chosen: [], coveredTypes: 0, totalTypes: 0, chapterCounts: {} };
  }

  const chosen: MockQuestion[] = [];
  const pickedStems = new Set<string>();
  const pickedTypeIds = new Set<string>();
  const chapterCounts: Record<string, number> = {};
  const startOffset = (Math.abs(dayIdx) * count) % totalTypes;
  const baseCycle = Math.floor((Math.abs(dayIdx) * count) / totalTypes);

  let step = 0;
  const maxSteps = Math.max(count * 6, totalTypes * 8);
  while (chosen.length < count && step < maxSteps) {
    const pass = Math.floor(step / totalTypes);
    const slotIdx = (startOffset + step) % totalTypes;
    const slot = interleavedRing[slotIdx];
    const qIdx = (baseCycle + pass) % slot.items.length;
    const candidate = slot.items[qIdx];
    const stemKey = candidate.q.trim().toLowerCase().replace(/\s+/g, ' ');
    step += 1;
    if (pickedStems.has(stemKey)) continue;
    pickedStems.add(stemKey);
    pickedTypeIds.add(`${slot.ch}::${slot.typeKey}`);
    chapterCounts[slot.ch] = (chapterCounts[slot.ch] ?? 0) + 1;
    const { _chapter, _typeKey, ...cleanQ } = candidate;
    void _chapter;
    void _typeKey;
    chosen.push(cleanQ);
  }

  return {
    chosen: seededShuffle(chosen, daySeed),
    coveredTypes: pickedTypeIds.size,
    totalTypes,
    chapterCounts,
  };
}

/** Builds today's shared Daily Cumulative Quant Arena paper (identical Qs for all aspirants in same cohort). */
export async function buildDailyCumulativeArenaPaper(opts: {
  dateStr: string;
  chapters: string[];
  count?: number;
  mins?: number;
}): Promise<
  BuiltMockPaper & {
    weekId: string;
    coveredTypes: number;
    totalTypes: number;
    chapterCounts: Record<string, number>;
    canonicalChapters: string[];
    offlineFallback: boolean;
  }
> {
  const canonicalChapters = canonicalizeChapters(opts.chapters);
  if (canonicalChapters.length === 0) {
    throw new Error('Master at least 1 Quant chapter first to unlock the Daily Cumulative Arena.');
  }
  const count = opts.count ?? 25;
  const mins = opts.mins ?? 15;
  const weekId = getCumulativeCohortWeekId(opts.dateStr, canonicalChapters);
  const targetSet = new Set(canonicalChapters.map((c) => c.toLowerCase()));
  const rawPool: Array<MockQuestion & { _chapter: string }> = [];

  // 1. Static 2027 mock/daily bank
  try {
    const index = await loadMockIndex();
    for (const entry of index) {
      const paper = await loadCuratedPaper(entry);
      for (const sec of paper.sections) {
        if (mapMockSubjectToPractice(sec.subject) !== 'Quant') continue;
        for (const q of sec.questions) {
          const mapped = mapMockTopicToChapter('Quant', q.topic);
          if (targetSet.has(mapped.toLowerCase())) {
            rawPool.push({
              ...q,
              subTopic: q.subTopic || q.topic || mapped,
              _chapter: mapped,
            });
          }
        }
      }
    }
  } catch {
    // ignore offline error
  }

  // 2. Supabase official Type I..XX questions (canonical shared pool)
  let offlineFallback = false;
  const settled = await Promise.allSettled(canonicalChapters.map((ch) => fetchTopicQuestions('Quant', ch)));
  let anySucceeded = false;
  settled.forEach((res, idx) => {
    if (res.status !== 'fulfilled') return;
    anySucceeded = true;
    const ch = canonicalChapters[idx];
    for (const rq of res.value) {
      rawPool.push({
        id: String(rq.id),
        subject: 'Quant',
        topic: rq.topic || ch,
        subTopic: rq.pattern ?? rq.topic ?? ch,
        q: rq.q,
        opts: rq.opts,
        ans: rq.ans,
        sol: rq.sol || '',
        shortcut: rq.shortcut ?? undefined,
        _chapter: ch,
      });
    }
  });
  if (!anySucceeded) offlineFallback = true;

  if (rawPool.length === 0) {
    throw new Error('Could not load questions for Daily Cumulative Arena.');
  }

  const { chosen, coveredTypes, totalTypes, chapterCounts } = selectDeterministicCumulativeQuestions(
    rawPool,
    canonicalChapters,
    opts.dateStr,
    count
  );

  return {
    id: weekId,
    weekId,
    title: `Daily Cumulative Arena · ${getCumulativeCohortLabel(canonicalChapters)}`,
    tier: 'T1',
    pos: 2,
    neg: 0.5,
    maxScore: chosen.length * 2,
    dailyMeta: {
      date: opts.dateStr,
      mode: 'QUANT',
      tier: 'T1',
      weekId,
    },
    coveredTypes,
    totalTypes,
    chapterCounts,
    canonicalChapters,
    offlineFallback,
    sections: [
      {
        name: `Cumulative · ${canonicalChapters.length} ch · ${coveredTypes} types`,
        subject: 'Quant',
        mins,
        questions: chosen,
      },
    ],
  };
}

/** Fetches live leaderboard rows + cohort stats for a Daily Cumulative Arena `week_id`. */
export async function fetchCumulativeLeaderboard(weekId: string): Promise<{
  rows: LeaderboardRow[];
  avgScore: number;
  avgAcc: number;
  avgSec: number;
  topScore: number;
  topSec: number;
}> {
  let localRows: LeaderboardRow[] = [];
  try {
    const raw = localStorage.getItem(LOCAL_LB_KEY);
    if (raw) {
      const store = JSON.parse(raw) as Record<string, LeaderboardRow[]>;
      if (Array.isArray(store[weekId])) localRows = store[weekId];
    }
  } catch {
    // ignore
  }

  let remoteRows: LeaderboardRow[] = [];
  let bearer = SUPABASE_ANON_KEY;
  try {
    const { data: authData } = await supabase.auth.getSession();
    if (authData.session?.access_token) bearer = authData.session.access_token;
  } catch {
    // stay on anon
  }

  const url = `${SUPABASE_URL}/rest/v1/mock_attempts?week_id=eq.${encodeURIComponent(
    weekId
  )}&select=user_id,display_name,score,max_score,accuracy,avg_sec,format,created_at&order=score.desc,accuracy.desc,avg_sec.asc&limit=100`;
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 10_000);
  try {
    let res = await fetch(url, {
      cache: 'no-store',
      signal: ctrl.signal,
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${bearer}` },
    });
    if (res.status === 401 && bearer !== SUPABASE_ANON_KEY) {
      res = await fetch(url, {
        cache: 'no-store',
        signal: ctrl.signal,
        headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
      });
    }
    if (res.ok) {
      const data = (await res.json()) as LeaderboardRow[];
      if (Array.isArray(data)) remoteRows = data;
    }
  } catch {
    // offline fallback ok
  } finally {
    window.clearTimeout(timer);
  }

  // Deduplicate per aspirant keeping best score, breaking ties by accuracy then faster avg_sec
  const best = new Map<string, LeaderboardRow>();
  for (const r of [...remoteRows, ...localRows]) {
    if (!r) continue;
    const key = r.user_id || `name:${String(r.display_name || 'aspirant').trim().toLowerCase()}`;
    const prev = best.get(key);
    if (
      !prev ||
      Number(r.score) > Number(prev.score) ||
      (Number(r.score) === Number(prev.score) && Number(r.accuracy) > Number(prev.accuracy)) ||
      (Number(r.score) === Number(prev.score) &&
        Number(r.accuracy) === Number(prev.accuracy) &&
        Number(r.avg_sec) < Number(prev.avg_sec))
    ) {
      best.set(key, r);
    }
  }

  const rows = Array.from(best.values()).sort(
    (a, b) =>
      Number(b.score) - Number(a.score) ||
      Number(b.accuracy) - Number(a.accuracy) ||
      Number(a.avg_sec) - Number(b.avg_sec)
  );

  const n = rows.length;
  const avgScore = n > 0 ? Math.round((rows.reduce((s, r) => s + Number(r.score || 0), 0) / n) * 10) / 10 : 0;
  const avgAcc = n > 0 ? Math.round(rows.reduce((s, r) => s + Number(r.accuracy || 0), 0) / n) : 0;
  const avgSec = n > 0 ? Math.round((rows.reduce((s, r) => s + Number(r.avg_sec || 0), 0) / n) * 10) / 10 : 0;
  const topScore = n > 0 ? Number(rows[0].score || 0) : 0;
  const topSec = n > 0 ? Math.min(...rows.map((r) => Number(r.avg_sec || 999))) : 0;

  return { rows, avgScore, avgAcc, avgSec, topScore, topSec };
}
