import type { GsChapterDef } from '@/lib/gsPlan';

// ============================================================================
// GS v2 Multi-Episode Card Types (all 7 interactive engines)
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

export interface GsLearnCard {
  id: string;
  type: 'learn';
  badge: string;
  pyq?: string;
  headline_en: string;
  headline_hi: string;
  tiles: GsLearnTile[];
}

export interface GsTwinRound {
  q: string;
  left: string;
  right: string;
  ans: 0 | 1;
  why: string;
}

export interface GsTwinCard {
  id: string;
  type: 'twin';
  badge: string;
  pyq?: string;
  title: string;
  rounds: GsTwinRound[];
}

export interface GsOrderCard {
  id: string;
  type: 'order';
  badge: string;
  pyq?: string;
  prompt: string;
  items: Array<{ label: string; sub?: string }>;
}

export interface GsSwipeCard {
  id: string;
  type: 'swipe';
  badge: string;
  pyq?: string;
  statement_en: string;
  statement_hi: string;
  answer: boolean;
  punch_en: string;
  punch_hi: string;
}

export interface GsMatchCard {
  id: string;
  type: 'match';
  badge: string;
  pyq?: string;
  prompt: string;
  pairs: Array<{ left: string; right: string }>;
}

export type GsClozeSegment = string | { blank: number };

export interface GsClozeCardV2 {
  id: string;
  type: 'cloze';
  badge: string;
  pyq?: string;
  segments: GsClozeSegment[];
  answers: string[];
  distractors?: string[];
}

export interface GsBlitzCard {
  id: string;
  type: 'blitz';
  badge: string;
  pyq?: string;
  seconds: number;
  questions: Array<{ q: string; opts: string[]; ans: number }>;
}

export type GsV2Card =
  | GsLearnCard
  | GsTwinCard
  | GsOrderCard
  | GsSwipeCard
  | GsMatchCard
  | GsClozeCardV2
  | GsBlitzCard;

export interface GsCheatSheetItem {
  ep: number; // 0-indexed episode number
  key: string;
  val: string;
}

export interface GsV2Episode {
  id: string;
  short_title: string;
  takeaway: string;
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

interface RawV2Batch {
  schema_version: string;
  pedagogy?: string;
  batch: string;
  chapters: GsV2Chapter[];
}

/** Complete 11-subject, 121-chapter beginner-first GS v2 library (single fast bundle). */
const GS_V2_BATCH_FILES: ReadonlyArray<string> = ['./data/gs_v2_complete.json'];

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
  totalSheetFacts: number;
  liveSummary: string;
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

    for (const fileUrl of GS_V2_BATCH_FILES) {
      try {
        const res = await fetch(fileUrl, { cache: 'no-cache' });
        if (!res.ok) continue;
        const data = (await res.json()) as RawV2Batch;
        for (const ch of data.chapters ?? []) {
          if (!ch?.id || !Array.isArray(ch.episodes)) continue;
          chaptersById.set(ch.id, ch);
          totalSheetFacts += ch.cheat_sheet?.length ?? 0;
          ch.episodes.forEach((ep, epIndex) => {
            if (episodesById.has(ep.id)) return; // runtime duplicate guard
            episodesById.set(ep.id, { chapter: ch, episode: ep, epIndex });
            for (const card of ep.cards ?? []) {
              const ck = `${ep.id}::${card.id}`;
              if (!cardsByKey.has(ck)) cardsByKey.set(ck, { chapter: ch, episode: ep, card });
            }
          });
        }
      } catch {
        // gracefully skip when offline before cache warm
      }
    }

    // Clean human-readable summary of live library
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
      totalSheetFacts,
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
