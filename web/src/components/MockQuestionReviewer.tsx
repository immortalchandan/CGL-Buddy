import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Clock,
  Lightbulb,
  Sparkles,
  Star,
  XCircle,
} from 'lucide-react';
import type { CbtFinishedPayload } from '@/components/CbtRunner';
import { SegmentedTabs } from '@/components/SegmentedTabs';
import { SolutionCard } from '@/components/SolutionCard';
import { ReportQuestionButton } from '@/components/ReportQuestionButton';
import { renderMathText } from '@/lib/mathFormat';
import { mapMockSubjectToPractice, mapMockTopicToChapter } from '@/lib/similarQuestions';
import { classifySpeedGate, makeTypeSrsKey } from '@/lib/typeSrs';
import type { MockQuestion } from '@/lib/mockBuilder';
import type { MistakeTag, ShadowEntry, SolvedRecord, StarredSnapshot, TypeSrsEntry } from '@/lib/types';

const OPT_KEYS = ['A', 'B', 'C', 'D', 'E'];
const MISTAKE_TAGS: MistakeTag[] = ['Silly', 'Formula', 'Concept', 'Time'];

type ReviewFilter = 'all' | 'wrong' | 'skipped' | 'slow' | 'correct';

interface MockQuestionReviewerProps {
  report: CbtFinishedPayload;
  starredIds: string[];
  questionNotes: Record<string, string>;
  existingTags: Record<string, MistakeTag>;
  solvedById?: Record<string, SolvedRecord>;
  typeSrs?: Record<string, TypeSrsEntry>;
  onToggleStar: (id: string, snap: StarredSnapshot) => void;
  onTagMistake: (id: string, tag: MistakeTag, fallbackShadow?: Omit<ShadowEntry, 'id' | 'level' | 'mistakeTag'>) => void;
  onSetNote: (id: string, note: string) => void;
  onPracticeSimilar: (q: MockQuestion) => void;
  onReviseType: (subject: string, topic: string, pattern?: string) => void;
}

function prescriptionFor(
  skipped: boolean,
  ok: boolean,
  timeSpent: number,
  targetSec?: number
): { label: string; tip: string; tone: 'danger' | 'warning' | 'success' } {
  const limit = targetSec ?? 36;
  if (skipped) {
    return {
      label: 'Skipped opportunity',
      tip: 'Open this Type below and solve 5 Qs to build instant trigger recognition so you do not freeze next time.',
      tone: 'warning',
    };
  }
  if (!ok && timeSpent > Math.max(45, limit * 1.4)) {
    return {
      label: 'Time trap + wrong',
      tip: `Spent ${timeSpent.toFixed(0)}s (vs ${limit}s target) and missed it — drill the shortcut method for this Type and learn to skip at 40s.`,
      tone: 'danger',
    };
  }
  if (!ok && timeSpent < 15) {
    return {
      label: 'Rushed mistake',
      tip: 'Answered very fast (<15s) — pause 3 seconds to re-read units, sign, or "find X vs Y" before locking.',
      tone: 'danger',
    };
  }
  if (!ok) {
    return {
      label: 'Concept / accuracy gap',
      tip: 'Tag why you missed it (keys 1–4), note the key step below, then revise this exact Type from the book.',
      tone: 'danger',
    };
  }
  const gate = classifySpeedGate(skipped, ok, timeSpent);
  if (gate === 'slow') {
    return {
      label: 'Slow correct (>45s) · Re-queued',
      tip: `Correct, yet took ${timeSpent.toFixed(0)}s (vs 36s CGL target). Held in the same SRS box for 2–3 days until you solve under 36s.`,
      tone: 'warning',
    };
  }
  if (gate === 'ok') {
    return {
      label: 'Right (37–45s) · Push faster',
      tip: `Took ${timeSpent.toFixed(0)}s — shave ~5–10s using the shortcut below to promote this Type to the next SRS box.`,
      tone: 'warning',
    };
  }
  return {
    label: 'Fast & accurate (≤36s) · Box ↑',
    tip: 'Solved within SSC CGL 36s pace — promoted to a longer spaced-repetition interval.',
    tone: 'success',
  };
}

export function MockQuestionReviewer({
  report,
  starredIds,
  questionNotes,
  existingTags,
  solvedById = {},
  typeSrs,
  onToggleStar,
  onTagMistake,
  onSetNote,
  onPracticeSimilar,
  onReviseType,
}: MockQuestionReviewerProps) {
  const [filter, setFilter] = useState<ReviewFilter>('all');
  const [subjFilter, setSubjFilter] = useState('');
  const [viewMode, setViewMode] = useState<'focus' | 'list'>('focus');
  const [cursor, setCursor] = useState(0);
  const [pickedTags, setPickedTags] = useState<Record<string, MistakeTag>>({});
  const [insightsOpen, setInsightsOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const paletteRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const bar = paletteRef.current;
    if (!bar) return;
    const activeEl = bar.querySelector<HTMLButtonElement>('[data-rev-pal-active="true"]');
    if (!activeEl) return;
    const targetLeft = activeEl.offsetLeft - bar.clientWidth / 2 + activeEl.offsetWidth / 2;
    bar.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
  }, [cursor, viewMode, filter, subjFilter]);

  const subjects = useMemo(
    () => Array.from(new Set(report.items.map((it) => it.subject))),
    [report.items]
  );

  const slowCount = useMemo(
    () =>
      report.items.filter((it) => {
        const limit = it.question.timeSec ?? 36;
        return it.timeSpent > limit * 1.5;
      }).length,
    [report.items]
  );

  // Per-type mastery lookup from historical solvedById (for mastery dot in Book Type strip)
  const typeMastery = useMemo(() => {
    const map = new Map<string, { total: number; right: number }>();
    for (const rec of Object.values(solvedById)) {
      if (!rec?.topic) continue;
      const k = `${(rec.subject || 'Quant').toLowerCase()}::${rec.topic.toLowerCase()}::${(rec.pid || '').toLowerCase()}`;
      const cur = map.get(k) ?? { total: 0, right: 0 };
      cur.total += 1;
      if (rec.ok === true || rec.ok === 1) cur.right += 1;
      map.set(k, cur);
    }
    return map;
  }, [solvedById]);

  const getMasteryDot = (pSubj: string, pTopic: string, pat?: string) => {
    const key = `${pSubj.toLowerCase()}::${pTopic.toLowerCase()}::${(pat || '').toLowerCase()}`;
    const stat = typeMastery.get(key);
    if (!stat || stat.total === 0) return { color: 'var(--text-muted)', label: 'New Type' };
    const acc = Math.round((stat.right / stat.total) * 100);
    if (acc >= 80) return { color: 'var(--success)', label: `Mastered (${acc}% · ${stat.total} Qs)` };
    if (acc >= 60) return { color: 'var(--warning)', label: `In progress (${acc}% · ${stat.total} Qs)` };
    return { color: 'var(--danger)', label: `Weak Type (${acc}% · ${stat.total} Qs)` };
  };

  // Error-cause breakdown across wrong + skipped items in THIS mock
  const causeBreakdown = useMemo(() => {
    const counts: Record<MistakeTag | 'Untagged', { count: number; lost: number; firstIdx: number; firstItem?: CbtFinishedPayload['items'][number] }> = {
      Silly: { count: 0, lost: 0, firstIdx: -1 },
      Formula: { count: 0, lost: 0, firstIdx: -1 },
      Concept: { count: 0, lost: 0, firstIdx: -1 },
      Time: { count: 0, lost: 0, firstIdx: -1 },
      Untagged: { count: 0, lost: 0, firstIdx: -1 },
    };
    const missPenalty = report.paper.pos + report.paper.neg;
    const skipLoss = report.paper.pos;
    report.items.forEach((it, idx) => {
      const ok = it.userAns === it.question.ans;
      if (ok) return;
      const skipped = it.userAns === null;
      const tag = pickedTags[it.question.id] ?? existingTags[it.question.id] ?? 'Untagged';
      counts[tag].count += 1;
      counts[tag].lost += skipped ? skipLoss : missPenalty;
      if (counts[tag].firstIdx === -1) {
        counts[tag].firstIdx = idx;
        counts[tag].firstItem = it;
      }
    });
    return counts;
  }, [report.items, report.paper.pos, report.paper.neg, pickedTags, existingTags]);

  // Top "Time Bleed" questions (wrong/skipped Qs burning >=60s — post-submit analysis ONLY, never during CBT)
  const timeBleedItems = useMemo(() => {
    const missPenalty = report.paper.pos + report.paper.neg;
    const skipLoss = report.paper.pos;
    return report.items
      .map((it, idx) => {
        const ok = it.userAns === it.question.ans;
        const skipped = it.userAns === null;
        return { it, idx, ok, skipped, lost: skipped ? skipLoss : missPenalty };
      })
      .filter((x) => !x.ok && x.it.timeSpent >= 60)
      .sort((a, b) => b.it.timeSpent - a.it.timeSpent)
      .slice(0, 3);
  }, [report.items, report.paper.pos, report.paper.neg]);

  // Weakest 3 book Types (lowest accuracy / most missed in this mock — post-submit analysis ONLY)
  const weakestTypes = useMemo(() => {
    const map = new Map<string, { subject: string; topic: string; pattern: string; total: number; wrongOrSkip: number }>();
    for (const it of report.items) {
      const pSubj = mapMockSubjectToPractice(it.subject);
      const pTopic = pSubj === 'Quant' ? mapMockTopicToChapter('Quant', it.question.topic) : it.question.topic;
      const pattern = it.question.bookPattern || it.question.subTopic || pTopic;
      const key = `${pSubj}::${pTopic}::${pattern}`;
      const cur = map.get(key) ?? { subject: pSubj, topic: pTopic, pattern, total: 0, wrongOrSkip: 0 };
      cur.total += 1;
      if (it.userAns !== it.question.ans) cur.wrongOrSkip += 1;
      map.set(key, cur);
    }
    return Array.from(map.values())
      .filter((x) => x.wrongOrSkip > 0)
      .sort((a, b) => b.wrongOrSkip / b.total - a.wrongOrSkip / a.total || b.wrongOrSkip - a.wrongOrSkip)
      .slice(0, 3);
  }, [report.items]);

  const filtered = useMemo(() => {
    return report.items
      .map((it, idx) => ({ it, idx }))
      .filter(({ it }) => {
        if (subjFilter && it.subject !== subjFilter) return false;
        const skipped = it.userAns === null;
        const ok = it.userAns === it.question.ans;
        const isSlow = it.timeSpent > (it.question.timeSec ?? 36) * 1.5;
        if (filter === 'wrong') return !skipped && !ok;
        if (filter === 'skipped') return skipped;
        if (filter === 'slow') return isSlow;
        if (filter === 'correct') return ok;
        return true;
      });
  }, [report.items, filter, subjFilter]);

  const safeIdx = Math.min(cursor, Math.max(0, filtered.length - 1));
  const current = filtered[safeIdx];

  useEffect(() => {
    setCursor(0);
  }, [filter, subjFilter]);

  const buildShadowFallback = (it: CbtFinishedPayload['items'][number]) => ({
    q: it.question.q,
    opts: it.question.opts,
    ans: it.question.ans,
    sol: it.question.sol,
    shortcut: it.question.shortcut,
    subject: it.subject,
    pattern: it.question.topic,
    subTopic: it.question.bookPattern || it.question.subTopic,
    targetSec: it.question.timeSec,
    passTag: it.question.passTag,
    lastSec: it.timeSpent > 0 ? Math.round(it.timeSpent * 10) / 10 : undefined,
  });

  // Keyboard navigation in Focus Review mode: ArrowLeft / ArrowRight / S / 1-4 tags
  useEffect(() => {
    if (viewMode !== 'focus' || !current) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key === 'ArrowRight' || e.key === 'n') {
        e.preventDefault();
        setCursor((c) => Math.min(filtered.length - 1, c + 1));
      } else if (e.key === 'ArrowLeft' || e.key === 'p') {
        e.preventDefault();
        setCursor((c) => Math.max(0, c - 1));
      } else if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        const { it } = current;
        onToggleStar(it.question.id, {
          id: it.question.id,
          subject: it.subject,
          topic: it.question.topic,
          year: it.question.year,
          q: it.question.q,
          opts: it.question.opts,
          ans: it.question.ans,
          sol: it.question.sol,
          shortcut: it.question.shortcut,
        });
      } else if (['1', '2', '3', '4'].includes(e.key)) {
        const { it } = current;
        if (it.userAns === it.question.ans) return;
        e.preventDefault();
        const chosenTag = MISTAKE_TAGS[Number(e.key) - 1];
        setPickedTags((prev) => ({ ...prev, [it.question.id]: chosenTag }));
        onTagMistake(it.question.id, chosenTag, buildShadowFallback(it));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewMode, current, filtered.length, onToggleStar, onTagMistake]);

  const renderReviseTarget = (it: CbtFinishedPayload['items'][number]) => {
    const pSubj = mapMockSubjectToPractice(it.subject);
    const pTopic = pSubj === 'Quant' ? mapMockTopicToChapter('Quant', it.question.topic) : it.question.topic;
    const pat = it.question.bookPattern || it.question.subTopic;
    return { pSubj, pTopic, pat };
  };

  const jumpToGlobalIdx = (globalIdx: number) => {
    const inFiltered = filtered.findIndex((f) => f.idx === globalIdx);
    if (inFiltered >= 0) {
      setViewMode('focus');
      setCursor(inFiltered);
      return;
    }
    setFilter('all');
    setSubjFilter('');
    setViewMode('focus');
    window.setTimeout(() => setCursor(globalIdx), 0);
  };

  const maxPlotSec = useMemo(
    () => Math.max(60, ...report.items.map((it) => Math.ceil(it.timeSpent / 10) * 10)),
    [report.items]
  );

  const missedCount = report.wrong + report.skipped;

  return (
    <section className="studio-card overflow-hidden">
      {/* Header + Filter Controls */}
      <div className="space-y-3 border-b border-[var(--border)] px-5 py-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">
              Detailed Analysis ({filtered.length} of {report.items.length} Qs)
            </h2>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {viewMode === 'focus'
                ? 'Split focus view · click any dot or number to jump · click any book Type to revise directly.'
                : 'Showing full list view.'}
            </p>
          </div>
          <SegmentedTabs
            ariaLabel="Analysis layout mode"
            size="sm"
            value={viewMode}
            onChange={setViewMode}
            items={[
              { value: 'focus', label: '1 Q Focus' },
              { value: 'list', label: 'Full List' },
            ]}
          />
        </div>

        {(missedCount > 0 || timeBleedItems.length > 0 || weakestTypes.length > 0 || report.items.length >= 2) && (
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => setInsightsOpen((v) => !v)}
              aria-expanded={insightsOpen}
              className="btn-subtle flex w-full items-center justify-between gap-2 rounded-xl px-3.5 py-2 text-left text-xs font-semibold"
            >
              <span className="truncate">
                Insights
                <span className="ml-2 font-normal tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  {missedCount > 0 ? `${missedCount} missed` : '0 missed'}
                  {slowCount > 0 ? ` · ${slowCount} slow` : ''}
                  {timeBleedItems.length > 0 ? ` · ${timeBleedItems.length} time bleed` : ''}
                </span>
              </span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 transition-transform duration-200 ${insightsOpen ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>

            {insightsOpen && (
              <div className="space-y-2.5">
                {/* Error-Cause Breakdown Bar (only when there are missed or skipped Qs) */}
                {missedCount > 0 && (
                  <div
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2"
                    style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}
                  >
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="mr-1 font-semibold" style={{ color: 'var(--text-muted)' }}>
                        Marks lost by cause:
                      </span>
                      {(['Silly', 'Formula', 'Concept', 'Time', 'Untagged'] as const).map((k) => {
                        const entry = causeBreakdown[k];
                        const isTag = k !== 'Untagged';
                        return (
                          <button
                            key={k}
                            type="button"
                            disabled={entry.count === 0}
                            onClick={() => {
                              if (entry.firstIdx >= 0) jumpToGlobalIdx(entry.firstIdx);
                            }}
                            className="tabular-nums rounded-full border px-2 py-0.5 font-semibold transition-opacity disabled:opacity-45 hover:opacity-85"
                            style={{
                              borderColor: entry.count > 0 && isTag ? 'var(--accent)' : 'var(--border)',
                              backgroundColor: entry.count > 0 && isTag ? 'var(--accent-bg)' : 'var(--surface)',
                              color: entry.count > 0 && isTag ? 'var(--accent)' : 'var(--text-secondary)',
                            }}
                            title={entry.count > 0 ? `Jump to first ${k} question` : `No ${k} questions`}
                          >
                            {k} {entry.count}
                            {entry.lost > 0 ? ` (−${entry.lost.toFixed(1)})` : ''}
                          </button>
                        );
                      })}
                    </div>
                    {(() => {
                      const priorityItem =
                        causeBreakdown.Concept.firstItem ??
                        causeBreakdown.Formula.firstItem ??
                        causeBreakdown.Time.firstItem ??
                        causeBreakdown.Untagged.firstItem;
                      if (!priorityItem) return null;
                      const target = renderReviseTarget(priorityItem);
                      return (
                        <button
                          type="button"
                          onClick={() => onReviseType(target.pSubj, target.pTopic, priorityItem.question.bookPattern)}
                          className="text-[11px] font-semibold transition-opacity hover:opacity-80"
                          style={{ color: 'var(--accent)' }}
                        >
                          Fix top weak Type →
                        </button>
                      );
                    })()}
                  </div>
                )}

                {/* Post-Test Time Bleed Spotlight (top 3 wrong/skipped Qs >= 60s; never shown during CBT) */}
                {timeBleedItems.length > 0 && (
                  <div
                    className="flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-[11px]"
                    style={{
                      borderColor: 'var(--danger-border, var(--border))',
                      backgroundColor: 'var(--danger-bg)',
                    }}
                  >
                    <span className="inline-flex items-center gap-1 font-semibold" style={{ color: 'var(--danger)' }}>
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      Time bleed:
                    </span>
                    {timeBleedItems.map(({ it, idx, skipped, lost }) => (
                      <button
                        key={it.question.id}
                        type="button"
                        onClick={() => jumpToGlobalIdx(idx)}
                        className="tabular-nums rounded-full border px-2.5 py-0.5 font-semibold transition-opacity hover:opacity-85"
                        style={{
                          borderColor: it.timeSpent >= 90 ? 'var(--danger)' : 'var(--warning)',
                          backgroundColor: 'var(--surface)',
                          color: 'var(--text)',
                        }}
                        title={`${it.question.topic} · ${skipped ? 'Skipped' : 'Wrong'} after ${it.timeSpent.toFixed(0)}s`}
                      >
                        Q{idx + 1} · {it.timeSpent.toFixed(0)}s {skipped ? 'skip' : 'wrong'} (−{lost.toFixed(1)})
                      </button>
                    ))}
                  </div>
                )}

                {/* Post-Test Weakest 3 Types Strip (1-tap revise into Topic Practice) */}
                {weakestTypes.length > 0 && (
                  <div
                    className="flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-[11px]"
                    style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
                  >
                    <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                      Weakest types:
                    </span>
                    {weakestTypes.map((wt) => (
                      <button
                        key={`${wt.subject}-${wt.topic}-${wt.pattern}`}
                        type="button"
                        onClick={() => onReviseType(wt.subject, wt.topic, wt.pattern !== wt.topic ? wt.pattern : undefined)}
                        className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-semibold transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                        style={{
                          borderColor: 'var(--border-strong)',
                          backgroundColor: 'var(--surface)',
                          color: 'var(--text)',
                        }}
                        title={`Revise ${wt.topic} · ${wt.pattern}`}
                      >
                        <span className="max-w-[160px] truncate">{wt.pattern}</span>
                        <span className="tabular-nums opacity-70">({wt.wrongOrSkip}/{wt.total} missed)</span>
                        <span aria-hidden="true">→</span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Interactive Time-vs-Accuracy Scatter Strip */}
                {report.items.length >= 2 && (
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      <span>Time vs outcome map (tap any dot to jump)</span>
                      <span className="tabular-nums">0s → {maxPlotSec}s · dashed = 36s</span>
                    </div>
                    <div
                      className="rounded-xl border px-2.5 py-2"
                      style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}
                    >
                      <div className="flex items-center gap-2">
                        <div className="flex shrink-0 flex-col justify-between gap-2 text-[11px] font-semibold leading-none sm:hidden" aria-hidden="true">
                          <span style={{ color: 'var(--success)' }}>✓</span>
                          <span style={{ color: 'var(--danger)' }}>✕</span>
                          <span style={{ color: 'var(--text-muted)' }}>–</span>
                        </div>
                        <svg
                          viewBox="0 0 600 54"
                          preserveAspectRatio="xMidYMid meet"
                          className="h-[68px] w-full overflow-visible sm:h-[58px]"
                          role="img"
                          aria-label="Scatter strip of question response time versus accuracy"
                        >
                          <line x1="22" y1="12" x2="588" y2="12" stroke="var(--border)" strokeWidth="1" strokeDasharray="2 3" />
                          <line x1="22" y1="27" x2="588" y2="27" stroke="var(--border)" strokeWidth="1" strokeDasharray="2 3" />
                          <line x1="22" y1="42" x2="588" y2="42" stroke="var(--border)" strokeWidth="1" strokeDasharray="2 3" />
                          {(() => {
                            const tx = 22 + (Math.min(36, maxPlotSec) / maxPlotSec) * 566;
                            return (
                              <g>
                                <line x1={tx} y1="2" x2={tx} y2="52" stroke="var(--accent)" strokeWidth="1.2" strokeDasharray="3 3" opacity="0.7" />
                                <text x={tx + 4} y="9" fontSize="11" fill="var(--accent)" fontFamily="monospace" className="hidden sm:block">36s</text>
                              </g>
                            );
                          })()}
                          <text x="4" y="16" fontSize="11" fill="var(--success)" fontWeight="600" className="hidden sm:block">✓</text>
                          <text x="4" y="31" fontSize="11" fill="var(--danger)" fontWeight="600" className="hidden sm:block">✕</text>
                          <text x="4" y="46" fontSize="11" fill="var(--text-muted)" fontWeight="600" className="hidden sm:block">–</text>
                          {report.items.map((it, idx) => {
                            const skipped = it.userAns === null;
                            const ok = it.userAns === it.question.ans;
                            const baseX = 22 + (Math.min(maxPlotSec, Math.max(0.5, it.timeSpent)) / maxPlotSec) * 566;
                            const spreadX = it.timeSpent < 2 ? (idx % 5) * 3.2 : 0;
                            const jitterY = ((idx % 3) - 1) * 1.6;
                            const cx = Math.min(586, baseX + spreadX);
                            const cy = (ok ? 12 : skipped ? 42 : 27) + jitterY;
                            const isActive = viewMode === 'focus' && current?.idx === idx;
                            const fill = ok ? 'var(--success)' : skipped ? 'var(--text-muted)' : 'var(--danger)';
                            return (
                              <circle
                                key={`dot-${it.question.id}-${idx}`}
                                cx={cx}
                                cy={cy}
                                r={isActive ? 6.4 : 4.5}
                                fill={fill}
                                stroke={isActive ? 'var(--text)' : 'var(--surface)'}
                                strokeWidth={isActive ? 2 : 1.1}
                                opacity={isActive ? 1 : 0.85}
                                className="cursor-pointer transition-[color,background-color,border-color,opacity,transform] hover:opacity-100"
                                onClick={() => jumpToGlobalIdx(idx)}
                              >
                                <title>{`Q${idx + 1}: ${it.timeSpent.toFixed(1)}s · ${skipped ? 'Skipped' : ok ? 'Right' : 'Wrong'}`}</title>
                              </circle>
                            );
                          })}
                        </svg>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums sm:hidden" style={{ color: 'var(--text-secondary)' }}>
                        <span>
                          <span style={{ color: 'var(--success)' }}>✓ {report.correct}</span>
                          {' · '}
                          <span style={{ color: 'var(--danger)' }}>✕ {report.wrong}</span>
                          {' · '}
                          <span style={{ color: 'var(--text-muted)' }}>– {report.skipped}</span>
                        </span>
                        <span style={{ color: 'var(--accent)' }}>Dashed = 36s target</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <SegmentedTabs
            ariaLabel="Filter questions by status"
            size="sm"
            value={filter}
            onChange={setFilter}
            items={[
              { value: 'all', label: `All (${report.items.length})` },
              { value: 'wrong', label: `Wrong (${report.wrong})` },
              { value: 'skipped', label: `Skip (${report.skipped})` },
              { value: 'slow', label: `Slow (${slowCount})` },
              { value: 'correct', label: `Right (${report.correct})` },
            ]}
          />

          {subjects.length > 1 && (
            <select
              aria-label="Filter review by subject"
              value={subjFilter}
              onChange={(e) => setSubjFilter(e.target.value)}
              className="input-studio px-2.5 py-1 text-base sm:text-xs"
            >
              <option value="">All Subjects</option>
              {subjects.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          )}
        </div>

        {/* Question Jump Palette (Focus Mode) */}
        {viewMode === 'focus' && filtered.length > 0 && (
          <div
            ref={paletteRef}
            className="chip-scroll-fade no-scrollbar relative flex flex-nowrap gap-1.5 overflow-x-auto pb-1 pt-1 md:flex-wrap md:overflow-visible md:pb-0 md:[mask-image:none]"
            role="navigation"
            aria-label="Question review palette"
          >
            {filtered.map(({ it, idx }, fi) => {
              const skipped = it.userAns === null;
              const ok = it.userAns === it.question.ans;
              const isSlow = it.timeSpent > (it.question.timeSec ?? 36) * 1.5;
              const active = fi === safeIdx;
              const bg = skipped
                ? 'var(--surface-2)'
                : ok
                  ? 'var(--success-bg)'
                  : 'var(--danger-bg)';
              const fg = skipped
                ? 'var(--text-muted)'
                : ok
                  ? 'var(--success)'
                  : 'var(--danger)';
              return (
                <button
                  key={`${it.question.id}-${idx}`}
                  type="button"
                  data-rev-pal-active={active ? 'true' : undefined}
                  onClick={() => setCursor(fi)}
                  title={`Q${idx + 1} · ${skipped ? 'Skipped' : ok ? 'Right' : 'Wrong'}${isSlow ? ' · Slow' : ''}`}
                  className="inline-flex h-8 min-w-[32px] shrink-0 items-center justify-center rounded-md border px-1.5 font-mono text-[11px] font-semibold tabular-nums transition-transform hover:scale-105 md:h-7 md:min-w-[28px]"
                  style={{
                    backgroundColor: bg,
                    color: fg,
                    borderColor: active ? 'var(--accent)' : isSlow ? 'var(--warning)' : 'transparent',
                    boxShadow: active ? '0 0 0 1.5px var(--accent)' : undefined,
                  }}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {filtered.length === 0 ? (
        <p className="py-10 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
          No questions match this filter.
        </p>
      ) : viewMode === 'focus' && current ? (
        (() => {
          const { it, idx } = current;
          const ok = it.userAns === it.question.ans;
          const skipped = it.userAns === null;
          const isStarred = starredIds.includes(it.question.id);
          const targetSec = it.question.timeSec ?? 36;
          const gate = classifySpeedGate(skipped, ok, it.timeSpent);
          const isSlow = gate === 'slow' || it.timeSpent > targetSec * 1.5;
          const rx = prescriptionFor(skipped, ok, it.timeSpent, targetSec);
          const { pSubj, pTopic, pat } = renderReviseTarget(it);
          const srsEntry = typeSrs?.[makeTypeSrsKey(pSubj, pTopic, it.question.bookPattern || it.question.subTopic || pTopic)];
          const mDot = getMasteryDot(pSubj, pTopic, it.question.bookPattern);
          const activeTag = pickedTags[it.question.id] ?? existingTags[it.question.id];
          const passageText = it.question.passage?.text;

          return (
            <div key={`${it.question.id}-${idx}`} className="tab-panel-enter space-y-4 p-5 sm:p-6">
              {/* Two-column split layout on tablet-landscape & laptop (lg+) */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] lg:items-start">
                {/* LEFT PANE: Meta + Book Type + Passage + Stem + Options */}
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs font-semibold tabular-nums">
                        Q{idx + 1} / {report.items.length}
                      </span>
                      <span
                        className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                        style={{
                          backgroundColor: skipped
                            ? 'var(--surface-2)'
                            : ok
                              ? gate === 'slow'
                                ? 'var(--warning-bg)'
                                : 'var(--success-bg)'
                              : 'var(--danger-bg)',
                          color: skipped
                            ? 'var(--text-muted)'
                            : ok
                              ? gate === 'slow'
                                ? 'var(--warning)'
                                : 'var(--success)'
                              : 'var(--danger)',
                        }}
                      >
                        {skipped
                          ? 'Skipped'
                          : ok
                            ? gate === 'slow'
                              ? 'Slow (>45s)'
                              : gate === 'fast'
                                ? 'Fast · Box ↑'
                                : 'Correct'
                            : 'Wrong'}
                      </span>
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums"
                        style={{
                          backgroundColor: isSlow ? 'var(--warning-bg)' : 'var(--surface-2)',
                          color: isSlow ? 'var(--warning)' : 'var(--text-muted)',
                        }}
                      >
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        {it.timeSpent.toFixed(1)}s / {targetSec}s
                      </span>
                      {it.question.year && (
                        <span
                          className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                          style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}
                        >
                          PYQ {it.question.year}
                          {it.question.shift ? ` · ${it.question.shift}` : ''}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onPracticeSimilar(it.question)}
                        className="btn-subtle inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                      >
                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                        Similar
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onToggleStar(it.question.id, {
                            id: it.question.id,
                            subject: it.subject,
                            topic: it.question.topic,
                            year: it.question.year,
                            q: it.question.q,
                            opts: it.question.opts,
                            ans: it.question.ans,
                            sol: it.question.sol,
                            shortcut: it.question.shortcut,
                          })
                        }
                        className="btn-subtle inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold"
                        style={isStarred ? { color: 'var(--warning)', borderColor: 'var(--warning)' } : undefined}
                      >
                        <Star className="h-3 w-3" fill={isStarred ? 'currentColor' : 'none'} aria-hidden="true" />
                        {isStarred ? 'Starred' : 'Star'}
                      </button>
                    </div>
                  </div>

                  {/* Book Chapter & Exact Type Strip with Mastery Dot + 1-Tap Revise CTA */}
                  <div
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5"
                    style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-2 text-xs">
                      <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.05em]" style={{ color: 'var(--text-muted)' }}>
                          <span>Book Chapter &amp; Type</span>
                          <span
                            className="inline-flex items-center gap-1 normal-case tracking-normal font-medium"
                            title={mDot.label}
                          >
                            <span
                              className="inline-block h-2 w-2 rounded-full"
                              style={{ backgroundColor: mDot.color }}
                              aria-hidden="true"
                            />
                            {mDot.label}
                          </span>
                          {srsEntry && (
                            <span
                              className="rounded px-1.5 py-0.25 normal-case tracking-normal font-mono text-[11px] font-semibold"
                              style={{
                                backgroundColor:
                                  srsEntry.box >= 4 ? 'var(--success-bg)' : srsEntry.box === 1 ? 'var(--danger-bg)' : 'var(--warning-bg)',
                                color:
                                  srsEntry.box >= 4 ? 'var(--success)' : srsEntry.box === 1 ? 'var(--danger)' : 'var(--warning)',
                              }}
                            >
                              Box {srsEntry.box} · Due {srsEntry.dueDate}
                            </span>
                          )}
                        </div>
                        <div className="font-semibold leading-snug" style={{ color: 'var(--text)' }}>
                          {pSubj} · {pTopic}
                          {pat ? ` · ${pat}` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {pSubj === 'Quant' && (
                        <ReportQuestionButton
                          question={{
                            id: it.question.id,
                            book: 'mock',
                            subject: 'Quant',
                            topic: pTopic,
                            year: it.question.year,
                            q: it.question.q,
                            opts: it.question.opts,
                            ans: it.question.ans,
                            sol: it.question.sol,
                          }}
                          className="btn-subtle h-8 w-8 rounded-lg border"
                          iconClassName="h-3.5 w-3.5"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => onReviseType(pSubj, pTopic, it.question.bookPattern)}
                        className="btn-cta inline-flex shrink-0 items-center gap-1 rounded-lg px-3 py-1.5 text-[11px] font-semibold"
                      >
                        Revise this {it.question.bookPattern ? 'Type' : 'Chapter'}
                        <ArrowRight className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* Passage (if Cloze / RC) */}
                  {passageText && (
                    <div
                      className="rounded-xl border p-3.5 text-xs leading-relaxed"
                      style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)', color: 'var(--text-secondary)' }}
                    >
                      <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.05em]" style={{ color: 'var(--accent)' }}>
                        Passage
                      </div>
                      {renderMathText(passageText)}
                    </div>
                  )}

                  {/* Question Stem */}
                  <p className="text-[15.5px] font-semibold leading-relaxed sm:text-[17px]" style={{ color: 'var(--text)' }}>
                    {renderMathText(it.question.q)}
                  </p>

                  {/* Options */}
                  <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                    {it.question.opts.map((opt, oi) => {
                      const isRight = oi === it.question.ans;
                      const isUserPick = oi === it.userAns;
                      const border = isRight
                        ? 'var(--success)'
                        : isUserPick && !isRight
                          ? 'var(--danger)'
                          : 'var(--border)';
                      const bg = isRight
                        ? 'var(--success-bg)'
                        : isUserPick && !isRight
                          ? 'var(--danger-bg)'
                          : 'var(--bg)';
                      return (
                        <div
                          key={oi}
                          className="flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-[13.5px]"
                          style={{ borderColor: border, backgroundColor: bg }}
                        >
                          <span
                            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border font-mono text-[11px] font-semibold"
                            style={{
                              borderColor: isRight ? 'var(--success)' : isUserPick ? 'var(--danger)' : 'var(--border)',
                              color: isRight ? 'var(--success)' : isUserPick ? 'var(--danger)' : 'var(--text-secondary)',
                            }}
                          >
                            {OPT_KEYS[oi] ?? oi + 1}
                          </span>
                          <span className="min-w-0 flex-1 leading-snug">{renderMathText(opt)}</span>
                          {isRight && <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: 'var(--success)' }} aria-hidden="true" />}
                          {isUserPick && !isRight && <XCircle className="h-4 w-4 shrink-0" style={{ color: 'var(--danger)' }} aria-hidden="true" />}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* RIGHT PANE (sticky on lg+): Prescription + Solution + Tag + Note */}
                <div className="space-y-3 lg:sticky lg:top-16">
                  <div
                    className="flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs"
                    style={{
                      borderColor:
                        rx.tone === 'danger' ? 'var(--danger)' : rx.tone === 'warning' ? 'var(--warning)' : 'var(--success)',
                      backgroundColor:
                        rx.tone === 'danger'
                          ? 'var(--danger-bg)'
                          : rx.tone === 'warning'
                            ? 'var(--warning-bg)'
                            : 'var(--success-bg)',
                    }}
                  >
                    <Lightbulb
                      className="mt-0.5 h-3.5 w-3.5 shrink-0"
                      style={{
                        color:
                          rx.tone === 'danger' ? 'var(--danger)' : rx.tone === 'warning' ? 'var(--warning)' : 'var(--success)',
                      }}
                      aria-hidden="true"
                    />
                    <div>
                      <strong
                        style={{
                          color:
                            rx.tone === 'danger' ? 'var(--danger)' : rx.tone === 'warning' ? 'var(--warning)' : 'var(--success)',
                        }}
                      >
                        {rx.label}:{' '}
                      </strong>
                      <span style={{ color: 'var(--text)' }}>{rx.tip}</span>
                    </div>
                  </div>

                  <SolutionCard sol={it.question.sol} shortcut={it.question.shortcut} />

                  <div className="space-y-2.5 pt-0.5">
                    {!ok && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
                        <span style={{ color: 'var(--text-muted)' }}>Tag mistake cause:</span>
                        {MISTAKE_TAGS.map((tag, ti) => {
                          const on = activeTag === tag;
                          return (
                            <button
                              key={tag}
                              type="button"
                              onClick={() => {
                                setPickedTags((prev) => ({ ...prev, [it.question.id]: tag }));
                                onTagMistake(it.question.id, tag, buildShadowFallback(it));
                              }}
                              className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-semibold transition-colors"
                              style={{
                                borderColor: on ? 'var(--accent)' : 'var(--border)',
                                backgroundColor: on ? 'var(--accent-bg)' : 'var(--surface-2)',
                                color: on ? 'var(--accent)' : 'var(--text-secondary)',
                              }}
                            >
                              <span className="font-mono text-[11px] opacity-65">{ti + 1}</span>
                              {tag}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    <input
                      type="text"
                      maxLength={240}
                      aria-label="Personal note for this question"
                      placeholder="Write what tripped you up or the shortcut trick (autosaves)…"
                      value={questionNotes[it.question.id] ?? ''}
                      onChange={(e) => onSetNote(it.question.id, e.target.value)}
                      className="input-studio w-full px-3 py-2 text-base sm:text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* Bottom Prev / Next Bar + Subtle Keycap Hint Rail */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
                <button
                  type="button"
                  disabled={safeIdx <= 0}
                  onClick={() => setCursor((c) => Math.max(0, c - 1))}
                  className="btn-subtle inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold disabled:opacity-40"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Previous
                </button>
                <div className="hidden items-center gap-3 text-[11px] sm:flex" style={{ color: 'var(--text-muted)' }}>
                  <span><kbd className="rounded border px-1 py-0.5 font-mono text-[11px]" style={{ borderColor: 'var(--border)' }}>←</kbd> Prev</span>
                  <span><kbd className="rounded border px-1 py-0.5 font-mono text-[11px]" style={{ borderColor: 'var(--border)' }}>→</kbd> Next</span>
                  <span><kbd className="rounded border px-1 py-0.5 font-mono text-[11px]" style={{ borderColor: 'var(--border)' }}>S</kbd> Star</span>
                  {!ok && (
                    <span><kbd className="rounded border px-1 py-0.5 font-mono text-[11px]" style={{ borderColor: 'var(--border)' }}>1–4</kbd> Tag cause</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs tabular-nums sm:hidden" style={{ color: 'var(--text-muted)' }}>
                    {safeIdx + 1} / {filtered.length}
                  </span>
                  <button
                    type="button"
                    disabled={safeIdx >= filtered.length - 1}
                    onClick={() => setCursor((c) => Math.min(filtered.length - 1, c + 1))}
                    className="btn-cta inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold disabled:opacity-40"
                  >
                    Next
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          );
        })()
      ) : (
        <div className="divide-y divide-[var(--border)]">
          {filtered.map(({ it, idx }) => {
            const ok = it.userAns === it.question.ans;
            const skipped = it.userAns === null;
            const isStarred = starredIds.includes(it.question.id);
            const targetSec = it.question.timeSec ?? 36;
            const gate = classifySpeedGate(skipped, ok, it.timeSpent);
            const isSlow = gate === 'slow' || it.timeSpent > targetSec * 1.5;
            const { pSubj, pTopic, pat } = renderReviseTarget(it);
            return (
              <div key={`${it.question.id}-${idx}`} className="space-y-2 px-5 py-4 text-xs sm:px-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold">Q{idx + 1} · {pSubj} · {pTopic}</span>
                    {pat && (
                      <span className="rounded-full px-2 py-0.5 text-[11px] font-medium" style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
                        {pat}
                      </span>
                    )}
                    {it.question.year && (
                      <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}>
                        PYQ {it.question.year}
                      </span>
                    )}
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums"
                      style={{
                        backgroundColor: isSlow ? 'var(--warning-bg)' : 'var(--surface-2)',
                        color: isSlow ? 'var(--warning)' : 'var(--text-muted)',
                      }}
                    >
                      {it.timeSpent.toFixed(0)}s/{targetSec}s
                    </span>
                    <span
                      className="rounded-full px-1.5 py-0.5 text-[11px] font-semibold"
                      style={{
                        backgroundColor: skipped
                          ? 'var(--surface-2)'
                          : ok
                            ? gate === 'slow'
                              ? 'var(--warning-bg)'
                              : 'var(--success-bg)'
                            : 'var(--danger-bg)',
                        color: skipped
                          ? 'var(--text-muted)'
                          : ok
                            ? gate === 'slow'
                              ? 'var(--warning)'
                              : 'var(--success)'
                            : 'var(--danger)',
                      }}
                    >
                      {skipped ? 'Skipped' : ok ? (gate === 'slow' ? 'Slow >45s' : 'Right') : 'Wrong'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onPracticeSimilar(it.question)}
                      className="btn-subtle inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold"
                    >
                      <Sparkles className="h-3 w-3" aria-hidden="true" />
                      Similar
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onToggleStar(it.question.id, {
                          id: it.question.id,
                          subject: it.subject,
                          topic: it.question.topic,
                          year: it.question.year,
                          q: it.question.q,
                          opts: it.question.opts,
                          ans: it.question.ans,
                          sol: it.question.sol,
                          shortcut: it.question.shortcut,
                        })
                      }
                      className="btn-subtle inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold"
                      style={isStarred ? { color: 'var(--warning)', borderColor: 'var(--warning)' } : undefined}
                      aria-label={isStarred ? 'Unstar question' : 'Star question'}
                    >
                      <Star className="h-3 w-3" fill={isStarred ? 'currentColor' : 'none'} aria-hidden="true" />
                    </button>
                    {pSubj === 'Quant' && (
                      <ReportQuestionButton
                        question={{
                          id: it.question.id,
                          book: 'mock',
                          subject: 'Quant',
                          topic: pTopic,
                          year: it.question.year,
                          q: it.question.q,
                          opts: it.question.opts,
                          ans: it.question.ans,
                          sol: it.question.sol,
                        }}
                        className="btn-subtle inline-flex items-center justify-center rounded-md px-2 py-1 text-[11px] font-semibold"
                        iconClassName="h-3 w-3"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setViewMode('focus');
                        setCursor(filtered.findIndex((f) => f.idx === idx));
                      }}
                      className="btn-subtle rounded-md px-2 py-1 text-[11px] font-semibold"
                    >
                      Focus
                    </button>
                    <button
                      type="button"
                      onClick={() => onReviseType(pSubj, pTopic, it.question.bookPattern)}
                      className="btn-subtle rounded-md px-2 py-1 text-[11px] font-semibold"
                      style={{ color: 'var(--accent)' }}
                    >
                      Revise →
                    </button>
                  </div>
                </div>
                <p className="text-[13px] font-medium leading-relaxed">{renderMathText(it.question.q)}</p>
                <SolutionCard sol={it.question.sol} shortcut={it.question.shortcut} />
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
