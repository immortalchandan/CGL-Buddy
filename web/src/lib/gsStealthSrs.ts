import { GS_CHAPTERS, type GsChapterDef } from '@/lib/gsPlan';
import {
  type GsSwipeCard,
  type GsTwinCard,
  type GsV2Card,
  type GsV2Chapter,
  type GsV2Episode,
  type GsV2Index,
  deterministicShuffle,
  getGsV2Chapter,
} from '@/lib/gsV2Data';
import type { GsV2CardSrs, GsV2State } from '@/lib/types';

// ============================================================================
// Stealth Memory Mechanics (Speed-based SRS + Hypercorrection + Cross-Card)
// ============================================================================

export const GS_DAILY_MICRO_GOAL = 5;

export interface StealthDeckItem {
  episodeId: string;
  chapterId: string;
  chapterTitle: string;
  subjectSlug: string;
  epShortTitle: string;
  card: GsV2Card;
  mnemonic?: string;
  isReangle?: boolean;
  isTrap?: boolean;
}

export interface HeatmapCell {
  chapter: GsChapterDef;
  v2Chapter: GsV2Chapter | null;
  status: 'fresh' | 'fading' | 'weak' | 'unseen';
  pct: number;
  trapCount: number;
  dueCount: number;
  daysSince: number | null;
}

export interface CommuteCue {
  id: string;
  chapterId: string;
  chapterTitle: string;
  subjectSlug: string;
  prompt: string;
  answer: string;
}

export interface StealthSummary {
  dailyCards: number;
  goalMet: boolean;
  trapsClearedToday: number;
  personalTrapCount: number;
  dueCardCount: number;
  estimatedScoreOutOf50: number;
  freshCount: number;
  fadingCount: number;
  weakCount: number;
  unseenCount: number;
  heatmap: HeatmapCell[];
  redChapterIds: string[];
}

const DAY_MS = 86_400_000;
const FAST_INTERVALS_DAYS = [1, 4, 12, 30, 45] as const;
const NORMAL_INTERVALS_DAYS = [1, 3, 7, 21, 30] as const;

export function cardSrsKey(episodeId: string, cardId: string): string {
  return `${episodeId}::${cardId}`;
}

/**
 * Silent speed-based SRS updater (zero Anki buttons):
 * - Correct < 4s  → push out aggressively (1d → 4d → 12d → 30d)
 * - Correct 4–7s  → standard push (1d → 3d → 7d → 21d)
 * - Correct > 7s  → repeat tomorrow (1d)
 * - Wrong         → reset to 1d; if confident ("Sure"), flag as Personal Trap (Hypercorrection!)
 */
export function computeNextCardSrs(
  prev: GsV2CardSrs | undefined,
  opts: { correct: boolean; ms: number; confident?: boolean; nowMs?: number }
): GsV2CardSrs {
  const now = opts.nowMs ?? Date.now();
  const prevBox = prev?.box ?? 0;
  const ms = Math.max(200, Math.min(120_000, Math.round(opts.ms)));

  if (!opts.correct) {
    return {
      box: 0,
      nextAt: now + DAY_MS,
      lastAt: now,
      lastMs: ms,
      wrongCount: (prev?.wrongCount ?? 0) + 1,
      trap: Boolean(prev?.trap || opts.confident),
    };
  }

  let nextBox = prevBox;
  let days = 1;
  if (ms < 4000) {
    nextBox = Math.min(4, prevBox + 1) as 0 | 1 | 2 | 3 | 4;
    days = FAST_INTERVALS_DAYS[nextBox];
  } else if (ms <= 7000) {
    nextBox = Math.min(4, prevBox + 1) as 0 | 1 | 2 | 3 | 4;
    days = NORMAL_INTERVALS_DAYS[nextBox];
  } else {
    // Slow recall stays in low interval for tomorrow
    nextBox = Math.max(1, Math.min(prevBox, 2)) as 0 | 1 | 2 | 3 | 4;
    days = 1;
  }

  // Clearing a Personal Trap cleanly fast (<7s) neutralizes the trap flag!
  const trap = Boolean(prev?.trap && ms > 7000);
  return {
    box: nextBox,
    nextAt: now + days * DAY_MS,
    lastAt: now,
    lastMs: ms,
    wrongCount: prev?.wrongCount ?? 0,
    trap,
  };
}

/**
 * Picks a DIFFERENT card type from the same episode when a user misses a card
 * (cross-card re-testing: miss cloze/blitz → re-test via swipe/twin 5 cards later).
 */
export function findCrossAngleCard(
  v2Index: GsV2Index | null,
  episodeId: string,
  missedCardId: string,
  missedType: GsV2Card['type']
): StealthDeckItem | null {
  if (!v2Index) return null;
  const entry = v2Index.episodesById.get(episodeId);
  if (!entry) return null;
  const { chapter, episode } = entry;
  const prefOrder: GsV2Card['type'][] =
    missedType === 'swipe'
      ? ['twin', 'blitz', 'cloze', 'match', 'order']
      : missedType === 'twin'
        ? ['swipe', 'blitz', 'cloze', 'match', 'order']
        : ['swipe', 'twin', 'cloze', 'match', 'order'];

  let picked: GsV2Card | undefined;
  for (const t of prefOrder) {
    picked = episode.cards.find((c) => c.id !== missedCardId && c.type === t);
    if (picked) break;
  }
  if (!picked) {
    picked = episode.cards.find((c) => c.id !== missedCardId && c.type !== 'learn');
  }
  if (!picked) return null;
  return {
    episodeId: episode.id,
    chapterId: chapter.id,
    chapterTitle: chapter.title,
    subjectSlug: chapter.subject_slug,
    epShortTitle: episode.short_title,
    card: picked,
    mnemonic: chapter.mnemonic,
    isReangle: true,
  };
}

function toDeckItem(chapter: GsV2Chapter, episode: GsV2Episode, card: GsV2Card, isTrap = false): StealthDeckItem {
  return {
    episodeId: episode.id,
    chapterId: chapter.id,
    chapterTitle: chapter.title,
    subjectSlug: chapter.subject_slug,
    epShortTitle: episode.short_title,
    card,
    mnemonic: chapter.mnemonic,
    isTrap,
  };
}

/**
 * Interleaves cards so consecutive cards rarely belong to the same chapter.
 */
function spreadByChapter(items: StealthDeckItem[]): StealthDeckItem[] {
  const out: StealthDeckItem[] = [];
  const pool = [...items];
  while (pool.length > 0) {
    const lastCh = out[out.length - 1]?.chapterId;
    const pickIdx = pool.findIndex((it) => it.chapterId !== lastCh);
    const [chosen] = pool.splice(pickIdx >= 0 ? pickIdx : 0, 1);
    out.push(chosen);
  }
  return out;
}

/**
 * Reels-style vertical feed combining all 273 swipe + 273 twin cards (546 micro-cards).
 * Prioritizes: Personal Traps → Due → Unseen → Fresh.
 */
export function buildReelsDeck(
  v2Index: GsV2Index | null,
  gsV2: GsV2State | undefined,
  opts: { subjectSlug?: string; seed?: string; onlyTwins?: boolean; limit?: number } = {}
): StealthDeckItem[] {
  if (!v2Index) return [];
  const now = Date.now();
  const srsMap = gsV2?.cardSrs ?? {};
  const revengeMap = gsV2?.revengeQueue ?? {};
  const traps: StealthDeckItem[] = [];
  const due: StealthDeckItem[] = [];
  const unseen: StealthDeckItem[] = [];
  const fresh: StealthDeckItem[] = [];

  for (const ch of v2Index.chaptersById.values()) {
    if (opts.subjectSlug && opts.subjectSlug !== 'all' && ch.subject_slug !== opts.subjectSlug) continue;
    for (const ep of ch.episodes) {
      for (const c of ep.cards) {
        if (opts.onlyTwins ? c.type !== 'twin' : c.type !== 'swipe' && c.type !== 'twin') continue;
        // Expand v3.5 3-card swipe stacks into individual Reels cards (819 real cards!)
        if (c.type === 'swipe' && c.cards && c.cards.length > 1) {
          c.cards.forEach((sc, sIdx) => {
            const subId = `${c.id}#${sIdx}`;
            const k = cardSrsKey(ep.id, subId);
            const srs = srsMap[k];
            const isTrap = Boolean(srs?.trap || revengeMap[k]);
            const subCard: GsSwipeCard = {
              id: subId,
              type: 'swipe',
              badge: c.badge,
              pyq: c.pyq,
              factKey: sc.factKey,
              statement_en: sc.statement_en,
              statement_hi: sc.statement_hi,
              answer: sc.answer,
              punch_en: sc.punch_en,
              punch_hi: sc.punch_hi,
            };
            const item = toDeckItem(ch, ep, subCard, isTrap);
            if (isTrap) traps.push(item);
            else if (srs && srs.nextAt <= now) due.push(item);
            else if (!srs) unseen.push(item);
            else fresh.push(item);
          });
          continue;
        }
        const k = cardSrsKey(ep.id, c.id);
        const srs = srsMap[k];
        const isTrap = Boolean(srs?.trap || revengeMap[k]);
        const item = toDeckItem(ch, ep, c, isTrap);
        if (isTrap) traps.push(item);
        else if (srs && srs.nextAt <= now) due.push(item);
        else if (!srs) unseen.push(item);
        else fresh.push(item);
      }
    }
  }

  const seed = opts.seed ?? new Date().toISOString().slice(0, 10);
  const combined = [
    ...spreadByChapter(deterministicShuffle(traps, seed + ':t')),
    ...spreadByChapter(deterministicShuffle(due, seed + ':d')),
    ...spreadByChapter(deterministicShuffle(unseen, seed + ':u')),
    ...spreadByChapter(deterministicShuffle(fresh, seed + ':f')),
  ];
  return opts.limit ? combined.slice(0, opts.limit) : combined;
}

/**
 * 1-tap "2-Minute Rescue" deck: strictly 10–12 highest-priority cards
 * (Personal Traps → Revenge Queue → Due today → quick unseen swipe/twin mix).
 */
export function buildRescueDeck(
  v2Index: GsV2Index | null,
  gsV2: GsV2State | undefined,
  maxCards = 12
): StealthDeckItem[] {
  if (!v2Index) return [];
  const now = Date.now();
  const srsMap = gsV2?.cardSrs ?? {};
  const revengeMap = gsV2?.revengeQueue ?? {};
  const usedKeys = new Set<string>();
  const out: StealthDeckItem[] = [];

  const pushIfNew = (ch: GsV2Chapter, ep: GsV2Episode, c: GsV2Card, isTrap: boolean) => {
    const k = cardSrsKey(ep.id, c.id);
    if (usedKeys.has(k) || out.length >= maxCards) return;
    usedKeys.add(k);
    out.push(toDeckItem(ch, ep, c, isTrap));
  };

  // 1) Personal Traps & Revenge Queue first (highest mark ROI)
  for (const [k, srs] of Object.entries(srsMap)) {
    if (!srs?.trap) continue;
    const ref = v2Index.cardsByKey.get(k);
    if (ref && ref.card.type !== 'learn') pushIfNew(ref.chapter, ref.episode, ref.card, true);
  }
  for (const item of Object.values(revengeMap)) {
    const ref = v2Index.cardsByKey.get(cardSrsKey(item.episodeId, item.cardId));
    if (ref && ref.card.type !== 'learn') pushIfNew(ref.chapter, ref.episode, ref.card, true);
  }
  // 2) Due cards (oldest overdue first)
  const dueEntries = Object.entries(srsMap)
    .filter(([, s]) => s && s.nextAt <= now)
    .sort((a, b) => a[1].nextAt - b[1].nextAt);
  for (const [k] of dueEntries) {
    const ref = v2Index.cardsByKey.get(k);
    if (ref && ref.card.type !== 'learn') pushIfNew(ref.chapter, ref.episode, ref.card, false);
  }
  // 3) Pad with fast swipe/twin/blitz cards so Rescue is always instant & actionable
  if (out.length < maxCards) {
    const extras = buildReelsDeck(v2Index, gsV2, { seed: `${new Date().toISOString().slice(0, 10)}:rescue` });
    for (const ex of extras) {
      const k = cardSrsKey(ex.episodeId, ex.card.id);
      if (usedKeys.has(k)) continue;
      usedKeys.add(k);
      out.push(ex);
      if (out.length >= maxCards) break;
    }
  }
  return out;
}

/**
 * Builds a fast revision deck restricted to Red (weak/fading/trap) chapters only.
 */
export function buildRedChaptersDeck(
  v2Index: GsV2Index | null,
  gsV2: GsV2State | undefined,
  redChapterIds: ReadonlyArray<string>,
  maxCards = 15
): StealthDeckItem[] {
  if (!v2Index || redChapterIds.length === 0) return [];
  const redSet = new Set(redChapterIds);
  const srsMap = gsV2?.cardSrs ?? {};
  const out: StealthDeckItem[] = [];
  for (const ch of v2Index.chaptersById.values()) {
    if (!redSet.has(ch.id)) continue;
    for (const ep of ch.episodes) {
      for (const c of ep.cards) {
        if (c.type === 'learn') continue;
        const srs = srsMap[cardSrsKey(ep.id, c.id)];
        if (c.type === 'swipe' || c.type === 'twin' || srs?.trap) {
          out.push(toDeckItem(ch, ep, c, Boolean(srs?.trap)));
        }
      }
    }
  }
  return spreadByChapter(deterministicShuffle(out, new Date().toISOString().slice(0, 10) + ':red')).slice(0, maxCards);
}

/**
 * Computes 121-Chapter Decay Heatmap + Estimated GS Tier-1 score (/50) + habit metrics.
 */
export function computeStealthSummary(opts: {
  v2Index: GsV2Index | null;
  gsV2: GsV2State | undefined;
  todayStr: string;
}): StealthSummary {
  const { v2Index, gsV2, todayStr } = opts;
  const now = Date.now();
  const srsMap = gsV2?.cardSrs ?? {};
  const epMap = gsV2?.episodes ?? {};
  const revMap = gsV2?.revengeQueue ?? {};

  const dailyCards = gsV2?.dailyCardsDate === todayStr ? Math.max(0, gsV2.dailyCardsCount ?? 0) : 0;
  const trapsClearedToday = gsV2?.dailyCardsDate === todayStr ? Math.max(0, gsV2.trapsClearedToday ?? 0) : 0;
  const personalTrapCount = Object.values(srsMap).filter((s) => s?.trap).length;
  const dueCardCount = Object.values(srsMap).filter((s) => s && s.nextAt <= now).length;

  let freshCount = 0;
  let fadingCount = 0;
  let weakCount = 0;
  let unseenCount = 0;
  let weightedScoreSum = 0;
  const heatmap: HeatmapCell[] = [];
  const redChapterIds: string[] = [];

  for (const ch of GS_CHAPTERS) {
    const v2 = getGsV2Chapter(v2Index, ch);
    let lastAt = 0;
    let trapCount = 0;
    let dueCount = 0;
    let cardSeen = 0;
    let boxSum = 0;
    let epDone = 0;

    if (v2) {
      for (const ep of v2.episodes) {
        const epSt = epMap[ep.id];
        if (epSt?.completed) {
          epDone += 1;
          if ((epSt.updatedAt ?? 0) > lastAt) lastAt = epSt.updatedAt ?? 0;
        }
        for (const c of ep.cards) {
          const k = cardSrsKey(ep.id, c.id);
          const s = srsMap[k];
          if (revMap[k]) trapCount += 1;
          if (s) {
            cardSeen += 1;
            boxSum += s.box;
            if (s.trap) trapCount += 1;
            if (s.nextAt <= now) dueCount += 1;
            if (s.lastAt > lastAt) lastAt = s.lastAt;
          }
        }
      }
    }

    const totalEps = v2?.episodes.length ?? 1;
    const seen = epDone > 0 || cardSeen > 0;
    if (!seen) {
      unseenCount += 1;
      heatmap.push({ chapter: ch, v2Chapter: v2, status: 'unseen', pct: 0, trapCount, dueCount, daysSince: null });
      continue;
    }

    const daysSince = lastAt > 0 ? Math.max(0, (now - lastAt) / DAY_MS) : 0;
    const boxRatio = cardSeen > 0 ? boxSum / (cardSeen * 4) : epDone / totalEps;
    const decayFactor = Math.exp(-daysSince / (10 + boxRatio * 18));
    const pct = Math.max(8, Math.min(100, Math.round((0.35 + 0.65 * boxRatio) * decayFactor * 100)));

    let status: HeatmapCell['status'];
    if (trapCount > 0 || pct < 48 || daysSince > 14) {
      status = 'weak';
      weakCount += 1;
      if (v2) redChapterIds.push(v2.id);
    } else if (pct < 74 || daysSince > 7 || dueCount > 0) {
      status = 'fading';
      fadingCount += 1;
    } else {
      status = 'fresh';
      freshCount += 1;
    }
    weightedScoreSum += pct / 100;
    heatmap.push({
      chapter: ch,
      v2Chapter: v2,
      status,
      pct,
      trapCount,
      dueCount,
      daysSince: Math.round(daysSince),
    });
  }

  // Honest Tier-1 GS projection out of 50 marks (25 Qs × 2 marks)
  const estimatedScoreOutOf50 = Math.min(50, Math.round((weightedScoreSum / Math.max(1, GS_CHAPTERS.length)) * 50));

  return {
    dailyCards,
    goalMet: dailyCards >= GS_DAILY_MICRO_GOAL,
    trapsClearedToday,
    personalTrapCount,
    dueCardCount,
    estimatedScoreOutOf50,
    freshCount,
    fadingCount,
    weakCount,
    unseenCount,
    heatmap,
    redChapterIds,
  };
}

/**
 * Turns all 320 cheat_sheet notes into call-and-response commute audio cues:
 * Prompt ("{key}…") → 2-second silent recall pause → Answer ("{val}").
 */
export function buildCommuteQueue(
  v2Index: GsV2Index | null,
  subjectSlug = 'all',
  seed = new Date().toISOString().slice(0, 10)
): CommuteCue[] {
  if (!v2Index) return [];
  const cues: CommuteCue[] = [];
  for (const ch of v2Index.chaptersById.values()) {
    if (subjectSlug !== 'all' && ch.subject_slug !== subjectSlug) continue;
    ch.cheat_sheet.forEach((row, idx) => {
      if (!row?.key || !row?.val) return;
      cues.push({
        id: `${ch.id}-cs-${idx}`,
        chapterId: ch.id,
        chapterTitle: ch.title,
        subjectSlug: ch.subject_slug,
        prompt: row.key.trim(),
        answer: row.val.replace(/\s*\|\s*/g, '. ').trim(),
      });
    });
  }
  return deterministicShuffle(cues, `${seed}:commute:${subjectSlug}`);
}

export function isSwipeCard(c: GsV2Card): c is GsSwipeCard {
  return c.type === 'swipe';
}

export function isTwinCard(c: GsV2Card): c is GsTwinCard {
  return c.type === 'twin';
}
