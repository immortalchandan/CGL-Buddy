import {
  GS_CHAPTERS,
  GS_SUBJECT_BY_ID,
  addDaysIst,
  type GsChapterDef,
} from '@/lib/gsPlan';
import {
  type GsV2Card,
  type GsV2Chapter,
  type GsV2Episode,
  type GsV2Index,
  deterministicShuffle,
  getGsV2Chapter,
} from '@/lib/gsV2Data';
import {
  type GsPlanConfig,
  type GsV2EpisodeProgress,
  type GsV2State,
  getIstDateStr,
} from '@/lib/types';

export type GsRetentionState = 'unseen' | 'fresh' | 'fading' | 'at_risk';

export interface GsChapterRetention {
  chapter: GsChapterDef;
  v2Chapter: GsV2Chapter | null;
  state: GsRetentionState;
  retentionPct: number; // 0..100 Ebbinghaus R(t) = 100 * exp(-t / S)
  stabilityDays: number;
  daysSinceLast: number;
  lastTs: number;
  nextRecallDate: string | null;
  daysUntilRecall: number | null; // <=0 means recall due now
  epDone: number;
  epTotal: number;
  dueEpisodes: number;
  bookDue: boolean;
  boxLabel: string;
  shakyCount: number;
}

export interface GsDueEpisodeEntry {
  planChapter: GsChapterDef;
  chapter: GsV2Chapter;
  episode: GsV2Episode;
  epIndex: number;
  stage: number;
  nextReviewAt: number;
  retentionPct: number;
}

export interface GsMixedDeckCard {
  episodeId: string;
  card: GsV2Card;
  title: string;
}

export interface GsMemoryLoop {
  byChapterId: Map<string, GsChapterRetention>;
  studiedChapters: GsChapterRetention[];
  studiedCount: number;
  avgRetentionPct: number | null;
  dueChapters: GsChapterRetention[];
  fadingChapters: GsChapterRetention[];
  dueEpisodes: GsDueEpisodeEntry[];
  revengeCount: number;
  interleaveChapters: GsChapterRetention[];
  mixedDeck: GsMixedDeckCard[];
  decayRescueChapter: GsChapterRetention | null;
}

// Memory stability (days) calibrated so Bjork recall (t ≈ 0.45 * S, R ≈ 64%) lands on 1 -> 3 -> 7 -> 21 -> 30d
const EP_STAGE_STABILITY_DAYS: ReadonlyArray<number> = [2.2, 6.5, 15.5, 46, 67];
const BOOK_BOX_STABILITY_DAYS: ReadonlyArray<number> = [0, 2.2, 6.5, 15.5, 46, 95];

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function diffDaysUtc(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  return Math.round(
    (Date.UTC(ty || 2026, (tm || 1) - 1, td || 1) - Date.UTC(fy || 2026, (fm || 1) - 1, fd || 1)) / 86_400_000
  );
}

/**
 * Computes Ebbinghaus exponential forgetting-curve retention across GS chapters
 * (combining interactive GS v2 episode stages + Fatman 2026 5-box Leitner recall + Revenge queue).
 */
export function computeGsMemoryLoop(opts: {
  gsPlan?: GsPlanConfig;
  gsV2?: GsV2State;
  v2Index: GsV2Index | null;
  todayStr?: string;
  nowMs?: number;
}): GsMemoryLoop {
  const todayStr = opts.todayStr ?? getIstDateStr();
  const nowMs = opts.nowMs ?? Date.now();
  const planChMap = opts.gsPlan?.chapters ?? {};
  const epProgress: Record<string, GsV2EpisodeProgress> = opts.gsV2?.episodes ?? {};
  const revengeMap = opts.gsV2?.revengeQueue ?? {};

  // Index revenge card counts per episodeId
  const revengeByEp = new Map<string, number>();
  for (const item of Object.values(revengeMap)) {
    if (!item?.episodeId) continue;
    revengeByEp.set(item.episodeId, (revengeByEp.get(item.episodeId) ?? 0) + 1);
  }

  const byChapterId = new Map<string, GsChapterRetention>();
  const studied: GsChapterRetention[] = [];
  const dueEpisodes: GsDueEpisodeEntry[] = [];

  for (const ch of GS_CHAPTERS) {
    const p = planChMap[ch.id];
    const v2Ch = getGsV2Chapter(opts.v2Index, ch);
    const epTotal = v2Ch?.episodes.length ?? 0;

    let epDone = 0;
    let epDueCount = 0;
    let shakyCount = 0;
    let epStabSum = 0;
    let epLastTs = 0;
    let epEarliestReviewAt = Infinity;
    let maxStage = 0;

    if (v2Ch) {
      v2Ch.episodes.forEach((ep, ei) => {
        shakyCount += revengeByEp.get(ep.id) ?? 0;
        const st = epProgress[ep.id];
        if (!st?.completed) return;
        epDone += 1;
        const stage = clamp(Math.round(st.recallStage ?? 0), 0, 4);
        maxStage = Math.max(maxStage, stage);
        epStabSum += EP_STAGE_STABILITY_DAYS[stage] ?? 2.2;
        if ((st.updatedAt ?? 0) > epLastTs) epLastTs = st.updatedAt ?? 0;
        if (st.nextReviewAt && st.nextReviewAt < epEarliestReviewAt) {
          epEarliestReviewAt = st.nextReviewAt;
        }
        if (st.nextReviewAt && st.nextReviewAt <= nowMs) {
          epDueCount += 1;
          dueEpisodes.push({
            planChapter: ch,
            chapter: v2Ch,
            episode: ep,
            epIndex: ei,
            stage,
            nextReviewAt: st.nextReviewAt,
            retentionPct: 0, // filled right after chapter retention is computed
          });
        }
      });
    }

    const bookDone = Boolean(p?.done);
    const bookDue = bookDone && Boolean(p?.dueDate && p.dueDate <= todayStr);
    const bookBox = clamp(Math.round(p?.box ?? 1), 1, 5);
    const bookLastTs = Number(p?.updatedAt || p?.doneAt || 0);

    if (!bookDone && epDone === 0) {
      byChapterId.set(ch.id, {
        chapter: ch,
        v2Chapter: v2Ch,
        state: 'unseen',
        retentionPct: 0,
        stabilityDays: 0,
        daysSinceLast: 0,
        lastTs: 0,
        nextRecallDate: null,
        daysUntilRecall: null,
        epDone: 0,
        epTotal,
        dueEpisodes: 0,
        bookDue: false,
        boxLabel: '',
        shakyCount,
      });
      continue;
    }

    let stabilityDays = BOOK_BOX_STABILITY_DAYS[bookBox] ?? 2.2;
    if (epDone > 0) {
      const epAvgStab = epStabSum / epDone;
      stabilityDays = bookDone ? epAvgStab * 0.65 + stabilityDays * 0.35 : epAvgStab;
    }
    if (shakyCount > 0) {
      // Shaky facts weaken overall chapter stability so it resurfaces sooner
      stabilityDays *= Math.max(0.55, 1 - Math.min(0.45, shakyCount * 0.14));
    }
    stabilityDays = clamp(Math.round(stabilityDays * 10) / 10, 1.5, 95);

    const lastTs = Math.max(epLastTs, bookLastTs);
    const daysSinceLast = lastTs > 0 ? Math.max(0, (nowMs - lastTs) / 86_400_000) : 0;
    const retentionPct = clamp(Math.round(100 * Math.exp(-daysSinceLast / stabilityDays)), 5, 100);

    let nextRecallDate: string | null = null;
    if (epEarliestReviewAt < Infinity) {
      nextRecallDate = new Date(epEarliestReviewAt + 5.5 * 3600_000).toISOString().slice(0, 10);
    } else if (p?.dueDate) {
      nextRecallDate = p.dueDate;
    } else {
      const lastIso = lastTs > 0 ? new Date(lastTs + 5.5 * 3600_000).toISOString().slice(0, 10) : todayStr;
      nextRecallDate = addDaysIst(lastIso, Math.max(1, Math.round(stabilityDays * 0.45)));
    }
    const daysUntilRecall = nextRecallDate ? diffDaysUtc(todayStr, nextRecallDate) : null;

    const isDueNow = epDueCount > 0 || bookDue || (daysUntilRecall !== null && daysUntilRecall <= 0);
    const state: GsRetentionState =
      retentionPct >= 75 && !isDueNow && shakyCount === 0
        ? 'fresh'
        : retentionPct < 45 || (shakyCount >= 2 && retentionPct < 65)
          ? 'at_risk'
          : 'fading';

    const boxLabel = epDone > 0 ? `Stage ${maxStage + 1}/5` : `Box ${bookBox}/5`;

    const info: GsChapterRetention = {
      chapter: ch,
      v2Chapter: v2Ch,
      state,
      retentionPct,
      stabilityDays,
      daysSinceLast: Math.round(daysSinceLast * 10) / 10,
      lastTs,
      nextRecallDate,
      daysUntilRecall,
      epDone,
      epTotal,
      dueEpisodes: epDueCount,
      bookDue,
      boxLabel,
      shakyCount,
    };
    byChapterId.set(ch.id, info);
    studied.push(info);
  }

  // Fill retentionPct on dueEpisodes & sort most urgent first
  for (const d of dueEpisodes) {
    d.retentionPct = byChapterId.get(d.planChapter.id)?.retentionPct ?? 50;
  }
  dueEpisodes.sort((a, b) => a.retentionPct - b.retentionPct || a.nextReviewAt - b.nextReviewAt);

  const avgRetentionPct =
    studied.length > 0
      ? Math.round(studied.reduce((s, r) => s + r.retentionPct, 0) / studied.length)
      : null;

  const studiedSorted = [...studied].sort(
    (a, b) => a.retentionPct - b.retentionPct || (a.daysUntilRecall ?? 99) - (b.daysUntilRecall ?? 99)
  );
  const fadingChapters = studiedSorted.filter(
    (r) => r.state === 'at_risk' || r.state === 'fading' || (r.daysUntilRecall ?? 99) <= 0
  );
  const dueChapters = studiedSorted.filter(
    (r) => r.dueEpisodes > 0 || r.bookDue || (r.daysUntilRecall ?? 99) <= 0
  );

  // Interleaved chapters: up to 3 lowest-retention live interactive chapters
  const liveStudied = studiedSorted.filter((r) => r.v2Chapter && r.epDone > 0);
  const interleaveChapters = (liveStudied.length > 0 ? liveStudied : fadingChapters).slice(0, 3);

  // Build mixed recall deck (up to 6 active-recall cards from lowest-retention episodes + shaky cards)
  const mixedDeck: GsMixedDeckCard[] = [];
  const seenKeys = new Set<string>();
  const pushCard = (epId: string, card: GsV2Card, title: string) => {
    const k = `${epId}::${card.id}`;
    if (seenKeys.has(k) || mixedDeck.length >= 6) return;
    seenKeys.add(k);
    mixedDeck.push({ episodeId: epId, card, title });
  };

  if (opts.v2Index) {
    // 1. Prioritize shaky cards from revengeQueue
    for (const item of Object.values(revengeMap)) {
      const ref = opts.v2Index.cardsByKey.get(`${item.episodeId}::${item.cardId}`);
      if (ref) {
        pushCard(
          item.episodeId,
          ref.card,
          `${ref.chapter.title} · ${ref.episode.short_title}`
        );
      }
    }
    // 2. Interleave quiz cards (non-learn first, fallback learn) across oldest/lowest-retention studied episodes
    const studiedLiveEps = liveStudied
      .flatMap((r) =>
        (r.v2Chapter?.episodes ?? [])
          .filter((ep) => Boolean(epProgress[ep.id]?.completed))
          .map((ep) => ({
            chapter: r.v2Chapter!,
            episode: ep,
            retentionPct: r.retentionPct,
            subject: GS_SUBJECT_BY_ID[r.chapter.subjectId].name,
          }))
      )
      .sort((a, b) => a.retentionPct - b.retentionPct);

    const orderedCandidates = deterministicShuffle(studiedLiveEps.slice(0, 8), `mix-${todayStr}`);
    for (const entry of orderedCandidates) {
      const quizCards = entry.episode.cards.filter((c) => c.type !== 'learn');
      const pick = quizCards[0] ?? entry.episode.cards[0];
      if (pick) {
        pushCard(
          entry.episode.id,
          pick,
          `${entry.chapter.title} · ${entry.episode.short_title}`
        );
      }
    }
  }

  // Decay rescue chapter: lowest-retention live chapter that has a Cheat Sheet
  const decayRescueChapter =
    studiedSorted.find((r) => Boolean(r.v2Chapter && r.v2Chapter.cheat_sheet.length > 0)) ??
    (opts.v2Index
      ? GS_CHAPTERS.map((ch) => byChapterId.get(ch.id))
          .find((r): r is GsChapterRetention => Boolean(r?.v2Chapter && r.v2Chapter.cheat_sheet.length > 0)) ?? null
      : null);

  return {
    byChapterId,
    studiedChapters: studiedSorted,
    studiedCount: studied.length,
    avgRetentionPct,
    dueChapters,
    fadingChapters,
    dueEpisodes,
    revengeCount: Object.keys(revengeMap).length,
    interleaveChapters,
    mixedDeck,
    decayRescueChapter,
  };
}
