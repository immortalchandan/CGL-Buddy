import type { GsChapterDef } from '@/lib/gsPlan';

export interface GsClozeCard {
  id: string;
  template: string; // contains {{0}}, {{1}}, ...
  answers: string[];
}

export interface GsExamTrap {
  trap: string;
  fix: string;
}

export interface GsStoryModule {
  story_title: string;
  story_narrative: string;
  audio_script: string;
  visual_mnemonic: string;
  cloze_cards: GsClozeCard[];
  exam_traps: GsExamTrap[];
}

export interface GsQuizQuestion {
  id: string;
  question: string;
  options: [string, string, string, string] | string[];
  correct_index: number;
  explanation: string;
  difficulty: 'easy' | 'medium' | 'hard';
  tags?: string[];
}

export interface GsChapterStoryBundle {
  id: string; // schema slug e.g. 'polity-01'
  subject_slug: string;
  chapter_no: number;
  title: string;
  page_start: number;
  page_end: number;
  est_read_mins: number;
  story_module: GsStoryModule;
  quizzes: GsQuizQuestion[];
}

interface RawBatchFile {
  schema_version: string;
  batches: Array<{
    batch: string;
    subject: {
      slug: string;
      subject_no: number;
      title: string;
      tier: string;
      total_chapters: number;
      page_start: number;
      page_end: number;
    };
    chapters: GsChapterStoryBundle[];
  }>;
}

/**
 * Converts CGL-Buddy's internal gsPlan chapter ID (`polity_1`, `modern_history_3`)
 * to the Supabase schema slug (`polity-01`, `modern-history-03`).
 */
export function toSchemaChapterId(ch: Pick<GsChapterDef, 'subjectId' | 'chapterNo'>): string {
  const slug = ch.subjectId.replace(/_/g, '-');
  return `${slug}-${String(ch.chapterNo).padStart(2, '0')}`;
}

export interface GsStoryIndex {
  bySchemaId: Map<string, GsChapterStoryBundle>;
  totalChapters: number;
  totalQuizzes: number;
  totalClozeCards: number;
}

let cachedIndex: GsStoryIndex | null = null;
let inflight: Promise<GsStoryIndex> | null = null;

export async function loadGsStoryIndex(): Promise<GsStoryIndex> {
  if (cachedIndex) return cachedIndex;
  if (inflight) return inflight;

  inflight = (async () => {
    const bySchemaId = new Map<string, GsChapterStoryBundle>();
    let totalQuizzes = 0;
    let totalClozeCards = 0;
    try {
      const res = await fetch('./data/gs_story_modules.json', { cache: 'no-cache' });
      if (res.ok) {
        const data = (await res.json()) as RawBatchFile;
        for (const batch of data.batches ?? []) {
          for (const ch of batch.chapters ?? []) {
            if (!ch?.id || !ch?.story_module) continue;
            bySchemaId.set(ch.id, ch);
            totalQuizzes += ch.quizzes?.length ?? 0;
            totalClozeCards += ch.story_module.cloze_cards?.length ?? 0;
          }
        }
      }
    } catch {
      // gracefully return empty index when offline before first cache
    }
    const idx: GsStoryIndex = {
      bySchemaId,
      totalChapters: bySchemaId.size,
      totalQuizzes,
      totalClozeCards,
    };
    cachedIndex = idx;
    inflight = null;
    return idx;
  })();

  return inflight;
}

export function getGsStoryForChapter(
  index: GsStoryIndex | null,
  ch: Pick<GsChapterDef, 'subjectId' | 'chapterNo'>
): GsChapterStoryBundle | null {
  if (!index) return null;
  return index.bySchemaId.get(toSchemaChapterId(ch)) ?? null;
}
