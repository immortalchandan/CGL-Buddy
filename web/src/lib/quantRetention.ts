import { addDaysIso, type PlannedChapter } from '@/lib/quantPlan';
import { mapMockTopicToChapter } from '@/lib/similarQuestions';
import { SLOW_GATE_SEC, summarizeTypeSrs } from '@/lib/typeSrs';
import { type SolvedRecord, type TypeSrsEntry, getIstDateStr } from '@/lib/types';

export type RetentionState = 'unseen' | 'fresh' | 'fading' | 'at_risk';

export interface ChapterRetention {
  topic: string;
  state: RetentionState;
  retentionPct: number; // 0..100 Ebbinghaus R(t) = 100 * exp(-t / S)
  stabilityDays: number; // memory half-life scaling factor S
  daysSinceLast: number;
  lastTs: number;
  lastDate: string | null;
  nextRecallDate: string | null;
  daysUntilRecall: number | null; // <=0 means recall due now
  trackedTypes: number;
  dueTypes: number;
  slowTypes: number;
  attempts: number;
  accuracyPct: number;
}

export interface QuantMemoryLoop {
  byTopic: Map<string, ChapterRetention>;
  studiedCount: number;
  avgRetentionPct: number | null;
  dueChapters: ChapterRetention[];
  fadingChapters: ChapterRetention[];
  interleaveChapters: string[];
  topDueTypes: TypeSrsEntry[];
  dueTypesCount: number;
  slowTypesCount: number;
  masteredTypesCount: number;
}

// Memory stability (days) per Leitner box (1..5)
const BOX_STABILITY_DAYS: ReadonlyArray<number> = [0, 3, 7, 15, 30, 60];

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
 * Computes Ebbinghaus exponential forgetting-curve retention per Quant chapter.
 * Recall is scheduled right around R(t) ~= 64% (t = 0.45 * S) — Bjork's desirable-difficulty window.
 */
export function computeQuantMemoryLoop(opts: {
  chapters: ReadonlyArray<PlannedChapter>;
  solvedById: Record<string, SolvedRecord>;
  typeSrs?: Record<string, TypeSrsEntry>;
  activeTopic?: string | null;
  todayStr?: string;
  nowMs?: number;
}): QuantMemoryLoop {
  const todayStr = opts.todayStr ?? getIstDateStr();
  const nowMs = opts.nowMs ?? Date.now();
  const srsSum = summarizeTypeSrs(opts.typeSrs, todayStr);

  // Aggregate solvedById stats per normalized Quant chapter
  const solvedAgg = new Map<string, { n: number; ok: number; lastTs: number }>();
  for (const rec of Object.values(opts.solvedById ?? {})) {
    if (!rec || rec.subject !== 'Quant' || !rec.topic) continue;
    const ch = mapMockTopicToChapter('Quant', rec.topic);
    const cur = solvedAgg.get(ch) ?? { n: 0, ok: 0, lastTs: 0 };
    cur.n += 1;
    if (rec.ok === true || rec.ok === 1) cur.ok += 1;
    if ((rec.ts ?? 0) > cur.lastTs) cur.lastTs = rec.ts ?? 0;
    solvedAgg.set(ch, cur);
  }

  // Group Type SRS entries per normalized Quant chapter
  const srsByTopic = new Map<string, TypeSrsEntry[]>();
  for (const entry of srsSum.allSorted) {
    const ch = mapMockTopicToChapter('Quant', entry.chapter);
    const list = srsByTopic.get(ch);
    if (list) list.push(entry);
    else srsByTopic.set(ch, [entry]);
  }

  const byTopic = new Map<string, ChapterRetention>();
  const studied: ChapterRetention[] = [];

  for (const ch of opts.chapters) {
    const topic = ch.topic;
    const sAgg = solvedAgg.get(topic);
    const tList = srsByTopic.get(topic) ?? [];
    const attempts = sAgg?.n ?? 0;
    const accuracyPct = attempts > 0 ? Math.round(((sAgg?.ok ?? 0) / attempts) * 100) : 0;

    let lastTs = sAgg?.lastTs ?? 0;
    for (const e of tList) {
      if ((e.lastUpdated ?? 0) > lastTs) lastTs = e.lastUpdated ?? 0;
    }

    if (attempts === 0 && tList.length === 0) {
      byTopic.set(topic, {
        topic,
        state: 'unseen',
        retentionPct: 0,
        stabilityDays: 0,
        daysSinceLast: 0,
        lastTs: 0,
        lastDate: null,
        nextRecallDate: null,
        daysUntilRecall: null,
        trackedTypes: 0,
        dueTypes: 0,
        slowTypes: 0,
        attempts: 0,
        accuracyPct: 0,
      });
      continue;
    }

    const dueTypes = tList.filter((e) => e.dueDate <= todayStr).length;
    const slowTypes = tList.filter((e) => e.lastResult === 'slow' || e.avgSec > SLOW_GATE_SEC).length;

    // Stability S in days: blend Leitner box stability with accuracy & speed signal
    const accStability = accuracyPct >= 80 ? 7.5 : accuracyPct >= 60 ? 4.5 : 2.5;
    let stabilityDays = accStability;
    if (tList.length > 0) {
      const boxSum = tList.reduce((sum, e) => sum + (BOX_STABILITY_DAYS[e.box] ?? 3), 0);
      const boxAvg = boxSum / tList.length;
      const slowRatio = slowTypes / tList.length;
      const typeStab = boxAvg * (1 - Math.min(0.25, slowRatio * 0.25));
      stabilityDays = attempts >= 10 ? typeStab * 0.65 + accStability * 0.35 : typeStab;
    }
    if (attempts >= 20 && accuracyPct >= 85) stabilityDays *= 1.18;
    else if (attempts >= 5 && accuracyPct < 55) stabilityDays *= 0.72;
    stabilityDays = clamp(Math.round(stabilityDays * 10) / 10, 1.5, 60);

    const daysSinceLast = lastTs > 0 ? Math.max(0, (nowMs - lastTs) / 86_400_000) : 0;
    const retentionPct = clamp(Math.round(100 * Math.exp(-daysSinceLast / stabilityDays)), 5, 100);
    const lastDate = lastTs > 0 ? new Date(lastTs + 5.5 * 3600_000).toISOString().slice(0, 10) : todayStr;
    const recallGap = Math.max(1, Math.round(stabilityDays * 0.45));
    const nextRecallDate = addDaysIso(lastDate, recallGap);
    const daysUntilRecall = diffDaysUtc(todayStr, nextRecallDate);

    const state: RetentionState =
      retentionPct >= 75 && dueTypes === 0
        ? 'fresh'
        : retentionPct < 45 || (dueTypes >= 2 && retentionPct < 60)
          ? 'at_risk'
          : 'fading';

    const info: ChapterRetention = {
      topic,
      state,
      retentionPct,
      stabilityDays,
      daysSinceLast: Math.round(daysSinceLast * 10) / 10,
      lastTs,
      lastDate,
      nextRecallDate,
      daysUntilRecall,
      trackedTypes: tList.length,
      dueTypes,
      slowTypes,
      attempts,
      accuracyPct,
    };
    byTopic.set(topic, info);
    studied.push(info);
  }

  const avgRetentionPct =
    studied.length > 0
      ? Math.round(studied.reduce((s, r) => s + r.retentionPct, 0) / studied.length)
      : null;

  const fadingChapters = [...studied]
    .filter((r) => r.state === 'at_risk' || r.state === 'fading' || (r.daysUntilRecall ?? 99) <= 0)
    .sort((a, b) => a.retentionPct - b.retentionPct || b.dueTypes - a.dueTypes);

  const dueChapters = studied
    .filter((r) => (r.daysUntilRecall ?? 99) <= 0 || r.dueTypes > 0)
    .sort((a, b) => a.retentionPct - b.retentionPct);

  // Interleaved Recall Mix: active chapter + up to 2 lowest-retention older chapters
  const interleave: string[] = [];
  if (opts.activeTopic) interleave.push(opts.activeTopic);
  const olderSorted = [...studied]
    .filter((r) => r.topic !== opts.activeTopic)
    .sort((a, b) => a.retentionPct - b.retentionPct || b.dueTypes - a.dueTypes);
  for (const r of olderSorted) {
    if (interleave.length >= 3) break;
    interleave.push(r.topic);
  }
  // If user has only studied 0-1 chapters, top up with Tier 1 foundations for true interleaving
  if (interleave.length < 3) {
    const seedFoundations = ['Algebra', 'Trigonometry', 'Geometry', 'Percentage', 'Ratio'];
    for (const f of seedFoundations) {
      if (interleave.length >= 3) break;
      if (!interleave.includes(f)) interleave.push(f);
    }
  }

  return {
    byTopic,
    studiedCount: studied.length,
    avgRetentionPct,
    dueChapters,
    fadingChapters,
    interleaveChapters: interleave,
    topDueTypes: srsSum.due.slice(0, 4),
    dueTypesCount: srsSum.due.length,
    slowTypesCount: srsSum.slow.length,
    masteredTypesCount: srsSum.mastered.length,
  };
}
