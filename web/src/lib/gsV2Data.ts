import type { GsChapterDef } from '@/lib/gsPlan';

// ============================================================================
// GS v3.5 Multi-Episode Activity Types (14-Step Personalized Memory Loop)
// ============================================================================

export type GsV2Icon =
  | 'amber'
  | 'bolt'
  | 'book'
  | 'calendar'
  | 'feather'
  | 'flag'
  | 'flame'
  | 'gavel'
  | 'globe'
  | 'layers'
  | 'leaf'
  | 'mountain'
  | 'passport'
  | 'scale'
  | 'shield'
  | 'spark'
  | 'sun'
  | 'water';
export type GsV2Color = 'sky' | 'amber' | 'emerald' | 'indigo' | 'violet' | 'rose';

export interface GsLearnTile {
  icon: GsV2Icon | string;
  color: GsV2Color | string;
  pyq?: string;
  front: string;
  cue: string;
  back_en: string;
  back_hi: string;
}

interface GsCardBase {
  id: string;
  badge: string;
  pyq?: string;
  step?: number;
  pill?: string;
  factKey?: string;
}

export interface GsLearnCard extends GsCardBase {
  type: 'learn';
  headline_en: string;
  headline_hi: string;
  tiles: GsLearnTile[];
}

export interface GsMnemonicCard extends GsCardBase {
  type: 'mnemonic';
  code: string;
  hook_en: string;
  hook_hi: string;
}

export interface GsTwinRound {
  q: string;
  left: string;
  right: string;
  ans: 0 | 1;
  why: string;
}

export interface GsTwinCard extends GsCardBase {
  type: 'twin';
  title: string;
  confidence_bet?: boolean;
  rounds: GsTwinRound[];
}

export interface GsOrderItem {
  label: string;
  sub?: string;
  sub_en?: string;
  sub_hi?: string;
}

export interface GsOrderCard extends GsCardBase {
  type: 'order';
  prompt: string;
  prompt_en?: string;
  prompt_hi?: string;
  items: GsOrderItem[];
}

export interface GsSwipeSubCard {
  statement_en: string;
  statement_hi: string;
  answer: boolean;
  punch_en: string;
  punch_hi: string;
  factKey?: string;
}

/** Supports both single v2 swipe card and v3.5 3-card swipe deck seamlessly. */
export interface GsSwipeCard extends GsCardBase {
  type: 'swipe';
  statement_en: string;
  statement_hi: string;
  answer: boolean;
  punch_en: string;
  punch_hi: string;
  cards?: GsSwipeSubCard[];
}

export interface GsSpotLieCard extends GsCardBase {
  type: 'spot_lie';
  prompt_en: string;
  prompt_hi: string;
  statements: Array<{ en: string; hi: string }>;
  lie_idx: number;
  why_en: string;
  why_hi: string;
}

export interface GsBucketCard extends GsCardBase {
  type: 'bucket';
  prompt_en: string;
  prompt_hi: string;
  buckets: [string, string] | string[];
  items: Array<{ en: string; hi: string; bucket_idx: number }>;
}

export interface GsMatchPair {
  left: string;
  right: string;
  right_en?: string;
  right_hi?: string;
  factKey?: string;
}

export interface GsMatchCard extends GsCardBase {
  type: 'match';
  prompt: string;
  prompt_en?: string;
  prompt_hi?: string;
  pairs: GsMatchPair[];
}

export type GsClozeSegment = string | { blank: number };

export interface GsClozeMcqItem {
  prompt_en: string;
  prompt_hi: string;
  answer_en: string;
  answer_hi: string;
  options_en: string[];
  options_hi: string[];
  ans_idx: number;
  factKey?: string;
}

export interface GsClozeCardV2 extends GsCardBase {
  type: 'cloze';
  segments: GsClozeSegment[];
  answers: string[];
  distractors?: string[];
  items?: GsClozeMcqItem[];
}

export interface GsBlitzCard extends GsCardBase {
  type: 'blitz';
  seconds: number;
  questions: Array<{ q: string; opts: string[]; ans: number }>;
}

export interface GsOddOneCard extends GsCardBase {
  type: 'odd_one';
  prompt_en: string;
  prompt_hi: string;
  items: Array<{ en: string; hi: string }>;
  odd_idx: number;
  why_en: string;
  why_hi: string;
}

export interface GsFlashPeekCard extends GsCardBase {
  type: 'flash_peek';
  peek_ms: number;
  mask_all_clues?: boolean;
  prompt_en: string;
  prompt_hi: string;
  grid: Array<{ label: string; clue_en: string; clue_hi: string; factKey?: string }>;
  distractors: Array<{ en: string; hi: string }>;
}

export interface GsRecallPingCard extends GsCardBase {
  type: 'recall_ping';
  mode?: string;
  countdown_ms: number;
  use_robotic_tts?: boolean;
  prompts: Array<{ factKey?: string; q_en: string; q_hi: string; a_en: string; a_hi: string }>;
}

export interface GsRevengeCard extends GsCardBase {
  type: 'revenge';
  adaptive?: boolean;
  source?: string;
  prompt_en: string;
  prompt_hi: string;
}

export type GsV2Card =
  | GsLearnCard
  | GsMnemonicCard
  | GsTwinCard
  | GsOrderCard
  | GsSwipeCard
  | GsSpotLieCard
  | GsBucketCard
  | GsMatchCard
  | GsClozeCardV2
  | GsBlitzCard
  | GsOddOneCard
  | GsFlashPeekCard
  | GsRecallPingCard
  | GsRevengeCard;

export interface GsCheatSheetItem {
  ep: number; // 0-indexed episode number
  key: string;
  val: string;
}

export interface GsFactBankEntry {
  label?: string;
  en?: string;
  hi?: string;
  q_en?: string;
  q_hi?: string;
  a_en?: string;
  a_hi?: string;
}

export interface GsV2Episode {
  id: string;
  short_title: string;
  takeaway: string;
  fact_bank?: Record<string, GsFactBankEntry>;
  cards: GsV2Card[];
}

export interface GsV2Chapter {
  id: string; // e.g. 'polity-01'
  subject_slug: string;
  chapter_no: number;
  title: string;
  pages: string;
  page_start: number;
  page_end: number;
  cheat_sheet: GsCheatSheetItem[];
  mnemonic?: string; // 1-line Hinglish memory peg for high-yield memorization chapters
  episodes: GsV2Episode[];
}

interface RawV35Episode {
  id: string;
  short_title: string;
  takeaway: string;
  fact_bank?: Record<string, GsFactBankEntry>;
  cards?: GsV2Card[];
  activities?: Array<Record<string, unknown>>;
}

interface RawV35Chapter extends Omit<GsV2Chapter, 'episodes'> {
  episodes: RawV35Episode[];
}

interface RawV35Batch {
  schema_version: string;
  pedagogy?: string;
  batch: string;
  chapters: RawV35Chapter[];
}

/** Complete 11-subject, 121-chapter GS v3.5 library (single fast bundle, 14 activities/ep). */
const GS_V2_BATCH_FILES: ReadonlyArray<string> = ['./data/gs_v35_complete.json'];

/** Recall stages: Day 0 -> Day 1 -> Day 3 -> Day 7 -> Day 21 */
export const GS_V2_RECALL_DAYS: ReadonlyArray<number> = [1, 3, 7, 21, 30];

export function toV2ChapterId(ch: Pick<GsChapterDef, 'subjectId' | 'chapterNo'>): string {
  return `${ch.subjectId.replace(/_/g, '-')}-${String(ch.chapterNo).padStart(2, '0')}`;
}

export interface GsV2CardRef {
  chapter: GsV2Chapter;
  episode: GsV2Episode;
  card: GsV2Card;
}

export interface GsV2Index {
  chaptersById: Map<string, GsV2Chapter>;
  episodesById: Map<string, { chapter: GsV2Chapter; episode: GsV2Episode; epIndex: number }>;
  cardsByKey: Map<string, GsV2CardRef>; // `${epId}::${cardId}`
  totalChapters: number;
  totalEpisodes: number;
  totalCards: number;
  totalSwipeCards: number;
  totalTwinRounds: number;
  totalSheetFacts: number;
  schemaVersion: string;
  liveSummary: string;
}

function normalizeActivity(raw: Record<string, unknown>): GsV2Card | null {
  const id = String(raw.id ?? '');
  const type = String(raw.type ?? '');
  const badge = String(raw.badge ?? type.toUpperCase());
  const pyq = raw.pyq ? String(raw.pyq) : undefined;
  const step = Number.isFinite(Number(raw.step)) ? Number(raw.step) : undefined;
  const pill = raw.pill ? String(raw.pill) : undefined;
  const factKey = raw.factKey ? String(raw.factKey) : undefined;
  const base = { id, badge, ...(pyq ? { pyq } : {}), ...(step !== undefined ? { step } : {}), ...(pill ? { pill } : {}), ...(factKey ? { factKey } : {}) };

  if (type === 'swipe') {
    const subCards = Array.isArray(raw.cards) ? (raw.cards as GsSwipeSubCard[]) : undefined;
    const first = subCards?.[0];
    return {
      ...base,
      type: 'swipe',
      statement_en: String(raw.statement_en ?? first?.statement_en ?? ''),
      statement_hi: String(raw.statement_hi ?? first?.statement_hi ?? ''),
      answer: Boolean(raw.answer ?? first?.answer ?? false),
      punch_en: String(raw.punch_en ?? first?.punch_en ?? ''),
      punch_hi: String(raw.punch_hi ?? first?.punch_hi ?? ''),
      ...(subCards && subCards.length > 0 ? { cards: subCards } : {}),
    };
  }

  if (type === 'match') {
    const rawPairs = Array.isArray(raw.pairs) ? (raw.pairs as Array<Record<string, unknown>>) : [];
    const pairs: GsMatchPair[] = rawPairs.map((p) => ({
      left: String(p.left ?? ''),
      right: String(p.right ?? p.right_en ?? ''),
      ...(p.right_en ? { right_en: String(p.right_en) } : {}),
      ...(p.right_hi ? { right_hi: String(p.right_hi) } : {}),
      ...(p.factKey ? { factKey: String(p.factKey) } : {}),
    }));
    return {
      ...base,
      type: 'match',
      prompt: String(raw.prompt ?? raw.prompt_en ?? 'Match each item cleanly:'),
      ...(raw.prompt_en ? { prompt_en: String(raw.prompt_en) } : {}),
      ...(raw.prompt_hi ? { prompt_hi: String(raw.prompt_hi) } : {}),
      pairs,
    };
  }

  if (type === 'order') {
    const rawItems = Array.isArray(raw.items) ? (raw.items as Array<Record<string, unknown>>) : [];
    const items: GsOrderItem[] = rawItems.map((it) => ({
      label: String(it.label ?? ''),
      ...(it.sub ? { sub: String(it.sub) } : {}),
      ...(it.sub_en ? { sub_en: String(it.sub_en) } : {}),
      ...(it.sub_hi ? { sub_hi: String(it.sub_hi) } : {}),
    }));
    return {
      ...base,
      type: 'order',
      prompt: String(raw.prompt ?? raw.prompt_en ?? 'Arrange in order:'),
      ...(raw.prompt_en ? { prompt_en: String(raw.prompt_en) } : {}),
      ...(raw.prompt_hi ? { prompt_hi: String(raw.prompt_hi) } : {}),
      items,
    };
  }

  if (type === 'cloze') {
    const segments = Array.isArray(raw.segments) ? (raw.segments as GsClozeSegment[]) : [];
    const answers = Array.isArray(raw.answers) ? (raw.answers as string[]) : [];
    const distractors = Array.isArray(raw.distractors) ? (raw.distractors as string[]) : undefined;
    const items = Array.isArray(raw.items) ? (raw.items as GsClozeMcqItem[]) : undefined;
    return {
      ...base,
      type: 'cloze',
      segments,
      answers,
      ...(distractors ? { distractors } : {}),
      ...(items ? { items } : {}),
    };
  }

  if (
    type === 'learn' ||
    type === 'mnemonic' ||
    type === 'twin' ||
    type === 'blitz' ||
    type === 'spot_lie' ||
    type === 'bucket' ||
    type === 'odd_one' ||
    type === 'flash_peek' ||
    type === 'recall_ping' ||
    type === 'revenge'
  ) {
    return raw as unknown as GsV2Card;
  }

  return null;
}

let cachedIndex: GsV2Index | null = null;
let inflight: Promise<GsV2Index> | null = null;

export async function loadGsV2Index(): Promise<GsV2Index> {
  if (cachedIndex) return cachedIndex;
  if (inflight) return inflight;

  inflight = (async () => {
    const chaptersById = new Map<string, GsV2Chapter>();
    const episodesById = new Map<string, { chapter: GsV2Chapter; episode: GsV2Episode; epIndex: number }>();
    const cardsByKey = new Map<string, GsV2CardRef>();
    let totalSheetFacts = 0;
    let totalSwipeCards = 0;
    let totalTwinRounds = 0;
    let schemaVersion = '3.5';

    for (const fileUrl of GS_V2_BATCH_FILES) {
      try {
        const res = await fetch(fileUrl, { cache: 'no-cache' });
        if (!res.ok) continue;
        const data = (await res.json()) as RawV35Batch;
        if (data.schema_version) schemaVersion = data.schema_version;
        for (const rawCh of data.chapters ?? []) {
          if (!rawCh?.id || !Array.isArray(rawCh.episodes)) continue;
          const episodes: GsV2Episode[] = [];
          for (const rawEp of rawCh.episodes) {
            const rawActs = Array.isArray(rawEp.activities)
              ? rawEp.activities
              : (rawEp.cards as unknown as Array<Record<string, unknown>>) ?? [];
            const cards: GsV2Card[] = [];
            for (const ra of rawActs) {
              const norm = normalizeActivity(ra);
              if (!norm) continue;
              cards.push(norm);
              if (norm.type === 'swipe') {
                totalSwipeCards += norm.cards?.length ? norm.cards.length : 1;
              } else if (norm.type === 'twin') {
                totalTwinRounds += norm.rounds?.length ?? 0;
              }
            }
            episodes.push({
              id: rawEp.id,
              short_title: rawEp.short_title,
              takeaway: rawEp.takeaway,
              ...(rawEp.fact_bank ? { fact_bank: rawEp.fact_bank } : {}),
              cards,
            });
          }
          const ch: GsV2Chapter = {
            id: rawCh.id,
            subject_slug: rawCh.subject_slug,
            chapter_no: rawCh.chapter_no,
            title: rawCh.title,
            pages: rawCh.pages,
            page_start: rawCh.page_start,
            page_end: rawCh.page_end,
            cheat_sheet: rawCh.cheat_sheet ?? [],
            ...(rawCh.mnemonic ? { mnemonic: rawCh.mnemonic } : {}),
            episodes,
          };
          chaptersById.set(ch.id, ch);
          totalSheetFacts += ch.cheat_sheet.length;
          ch.episodes.forEach((ep, epIndex) => {
            if (episodesById.has(ep.id)) return; // runtime duplicate guard
            episodesById.set(ep.id, { chapter: ch, episode: ep, epIndex });
            for (const card of ep.cards) {
              const ck = `${ep.id}::${card.id}`;
              if (!cardsByKey.has(ck)) cardsByKey.set(ck, { chapter: ch, episode: ep, card });
            }
          });
        }
      } catch {
        // gracefully skip when offline before cache warm
      }
    }

    const bySubj = new Map<string, number[]>();
    for (const ch of chaptersById.values()) {
      const arr = bySubj.get(ch.subject_slug) ?? [];
      arr.push(ch.chapter_no);
      bySubj.set(ch.subject_slug, arr);
    }
    let liveSummary = 'No modules yet';
    if (bySubj.size >= 4) {
      liveSummary = `${bySubj.size} subjects · ${chaptersById.size} chapters`;
    } else if (bySubj.size > 0) {
      const parts: string[] = [];
      for (const [slug, nums] of bySubj.entries()) {
        nums.sort((a, b) => a - b);
        const name = slug.replace(/-/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
        const range = nums.length === 1 ? `Ch ${nums[0]}` : `Ch ${nums[0]}–${nums[nums.length - 1]}`;
        parts.push(`${name} ${range}`);
      }
      liveSummary = parts.join(' · ');
    }

    const idx: GsV2Index = {
      chaptersById,
      episodesById,
      cardsByKey,
      totalChapters: chaptersById.size,
      totalEpisodes: episodesById.size,
      totalCards: cardsByKey.size,
      totalSwipeCards,
      totalTwinRounds,
      totalSheetFacts,
      schemaVersion,
      liveSummary,
    };
    cachedIndex = idx;
    inflight = null;
    return idx;
  })();

  return inflight;
}

export function getGsV2Chapter(
  index: GsV2Index | null,
  ch: Pick<GsChapterDef, 'subjectId' | 'chapterNo'>
): GsV2Chapter | null {
  if (!index) return null;
  return index.chaptersById.get(toV2ChapterId(ch)) ?? null;
}

export function deterministicShuffle<T>(items: ReadonlyArray<T>, seedStr: string): T[] {
  const arr = [...items];
  let seed = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    seed ^= seedStr.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }
  for (let i = arr.length - 1; i > 0; i--) {
    seed = Math.imul(seed ^ (seed >>> 15), 2246822507);
    seed = Math.imul(seed ^ (seed >>> 13), 3266489909);
    const r = ((seed ^ (seed >>> 16)) >>> 0) / 4294967296;
    const j = Math.floor(r * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
