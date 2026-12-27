import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  Lightbulb,
  Sparkles,
  Star,
  XCircle,
} from 'lucide-react';
import type { CbtFinishedPayload } from '@/components/CbtRunner';
import { SolutionCard } from '@/components/SolutionCard';
import { renderMathText } from '@/lib/mathFormat';
import { mapMockSubjectToPractice, mapMockTopicToChapter } from '@/lib/similarQuestions';
import type { MockQuestion } from '@/lib/mockBuilder';
import type { MistakeTag, ShadowEntry, StarredSnapshot } from '@/lib/types';

const OPT_KEYS = ['A', 'B', 'C', 'D', 'E'];
const MISTAKE_TAGS: MistakeTag[] = ['Silly', 'Formula', 'Concept', 'Time'];

type ReviewFilter = 'all' | 'wrong' | 'skipped' | 'slow' | 'correct';

interface MockQuestionReviewerProps {
  report: CbtFinishedPayload;
  starredIds: string[];
  questionNotes: Record<string, string>;
  existingTags: Record<string, MistakeTag>;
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
      tip: 'Tag why you missed it, note the key step below, then revise this exact Type from the book.',
      tone: 'danger',
    };
  }
  if (timeSpent > limit * 1.5) {
    return {
      label: 'Right but slow',
      tip: `Correct, yet took ${timeSpent.toFixed(0)}s (target ${limit}s). Check the shortcut below to shave 15–20 seconds.`,
      tone: 'warning',
    };
  }
  return {
    label: 'Strong execution',
    tip: 'Right answer within target pace — keep this Type sharp through daily cumulative tests.',
    tone: 'success',
  };
}

export function MockQuestionReviewer({
  report,
  starredIds,
  questionNotes,
  existingTags,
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

  // Keyboard navigation in Focus Review mode: ArrowLeft / ArrowRight / S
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
          q: it.question.q,
          opts: it.question.opts,
          ans: it.question.ans,
          sol: it.question.sol,
          shortcut: it.question.shortcut,
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewMode, current, filtered.length, onToggleStar]);

  const renderReviseTarget = (it: CbtFinishedPayload['items'][number]) => {
    const pSubj = mapMockSubjectToPractice(it.subject);
    const pTopic = pSubj === 'Quant' ? mapMockTopicToChapter('Quant', it.question.topic) : it.question.topic;
    const pat = it.question.bookPattern || it.question.subTopic;
    return { pSubj, pTopic, pat };
  };

  return (
    <section className="studio-card overflow-hidden">
      {/* Header + Filter Controls */}
      <div className="space-y-3 border-b border-[var(--border)] px-5 py-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold">
              Detailed Analysis ({filtered.length} of {report.items.length} Qs)
            </h2>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {viewMode === 'focus'
                ? 'One question at a time · use ← / → arrows · click any book Type to revise it directly.'
                : 'Showing full list view.'}
            </p>
          </div>
          <div
            className="inline-flex rounded-lg border p-0.5"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
            role="group"
            aria-label="Analysis layout mode"
          >
            {([
              ['focus', '1 Q Focus'],
              ['list', 'Full List'],
            ] as const).map(([m, lbl]) => (
              <button
                key={m}
                type="button"
                aria-pressed={viewMode === m}
                onClick={() => setViewMode(m)}
                className="rounded-md px-2.5 py-1 text-[11px] font-semibold"
                style={{
                  backgroundColor: viewMode === m ? 'var(--cta-bg)' : 'transparent',
                  color: viewMode === m ? 'var(--cta-ink)' : 'var(--text-secondary)',
                }}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className="inline-flex max-w-full flex-nowrap overflow-x-auto rounded-lg border p-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
          >
            {([
              ['all', `All (${report.items.length})`],
              ['wrong', `Wrong (${report.wrong})`],
              ['skipped', `Skip (${report.skipped})`],
              ['slow', `Slow (${slowCount})`],
              ['correct', `Right (${report.correct})`],
            ] as const).map(([key, lbl]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className="shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-semibold"
                style={{
                  backgroundColor: filter === key ? 'var(--surface)' : 'transparent',
                  color: filter === key ? 'var(--text)' : 'var(--text-secondary)',
                }}
              >
                {lbl}
              </button>
            ))}
          </div>

          {subjects.length > 1 && (
            <select
              aria-label="Filter review by subject"
              value={subjFilter}
              onChange={(e) => setSubjFilter(e.target.value)}
              className="input-studio px-2.5 py-1 text-[11.5px]"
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
          <div className="flex flex-wrap gap-1.5 pt-1" role="navigation" aria-label="Question review palette">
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
                  onClick={() => setCursor(fi)}
                  title={`Q${idx + 1} · ${skipped ? 'Skipped' : ok ? 'Right' : 'Wrong'}${isSlow ? ' · Slow' : ''}`}
                  className="inline-flex h-7 min-w-[28px] items-center justify-center rounded-md border px-1.5 font-mono text-[11px] font-bold tabular-nums transition-transform hover:scale-105"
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
          const isSlow = it.timeSpent > targetSec * 1.5;
          const rx = prescriptionFor(skipped, ok, it.timeSpent, targetSec);
          const { pSubj, pTopic, pat } = renderReviseTarget(it);
          const activeTag = pickedTags[it.question.id] ?? existingTags[it.question.id];
          const passageText = it.question.passage?.text;

          return (
            <div key={`${it.question.id}-${idx}`} className="tab-panel-enter space-y-4 p-5 sm:p-6">
              {/* Top Meta Row */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-xs font-bold tabular-nums">
                    Q{idx + 1} / {report.items.length}
                  </span>
                  <span
                    className="rounded-full px-2 py-0.5 text-[10.5px] font-bold"
                    style={{
                      backgroundColor: skipped ? 'var(--surface-2)' : ok ? 'var(--success-bg)' : 'var(--danger-bg)',
                      color: skipped ? 'var(--text-muted)' : ok ? 'var(--success)' : 'var(--danger)',
                    }}
                  >
                    {skipped ? 'Skipped' : ok ? 'Correct' : 'Wrong'}
                  </span>
                  <span
                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums"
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
                      className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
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

              {/* Book Chapter & Exact Type Strip + 1-Tap Revise This Type CTA */}
              <div
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
              >
                <div className="flex min-w-0 flex-1 items-start gap-2 text-xs">
                  <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
                  <div className="min-w-0">
                    <div className="text-[10px] font-semibold uppercase tracking-[0.05em]" style={{ color: 'var(--text-muted)' }}>
                      Book Chapter &amp; Type
                    </div>
                    <div className="font-semibold leading-snug" style={{ color: 'var(--text)' }}>
                      {pSubj} · {pTopic}
                      {pat ? ` · ${pat}` : ''}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onReviseType(pSubj, pTopic, it.question.bookPattern)}
                  className="btn-cta inline-flex shrink-0 items-center gap-1 rounded-lg px-3 py-1.5 text-[11px] font-semibold"
                >
                  Revise this {it.question.bookPattern ? 'Type' : 'Chapter'}
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>

              {/* Passage (if Cloze / RC) */}
              {passageText && (
                <div
                  className="rounded-xl border p-3.5 text-xs leading-relaxed"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)', color: 'var(--text-secondary)' }}
                >
                  <div className="mb-1 text-[10px] font-bold uppercase tracking-[0.05em]" style={{ color: 'var(--accent)' }}>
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
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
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
                        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border font-mono text-[11px] font-bold"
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

              {/* Learning Prescription Callout */}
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

              {/* Solution & Shortcut */}
              <SolutionCard sol={it.question.sol} shortcut={it.question.shortcut} />

              {/* Root-Cause Tag + Personal Note */}
              <div className="space-y-2.5 pt-1">
                {!ok && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
                    <span style={{ color: 'var(--text-muted)' }}>Tag mistake cause:</span>
                    {MISTAKE_TAGS.map((tag) => {
                      const on = activeTag === tag;
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => {
                            setPickedTags((prev) => ({ ...prev, [it.question.id]: tag }));
                            onTagMistake(it.question.id, tag, {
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
                          }}
                          className="rounded-full border px-2.5 py-0.5 font-semibold transition-colors"
                          style={{
                            borderColor: on ? 'var(--accent)' : 'var(--border)',
                            backgroundColor: on ? 'var(--accent-bg)' : 'var(--surface-2)',
                            color: on ? 'var(--accent)' : 'var(--text-secondary)',
                          }}
                        >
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
                  className="input-studio w-full px-3 py-2 text-xs"
                />
              </div>

              {/* Bottom Prev / Next Bar */}
              <div className="flex items-center justify-between border-t border-[var(--border)] pt-3">
                <button
                  type="button"
                  disabled={safeIdx <= 0}
                  onClick={() => setCursor((c) => Math.max(0, c - 1))}
                  className="btn-subtle inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold disabled:opacity-40"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Previous
                </button>
                <span className="font-mono text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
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
          );
        })()
      ) : (
        <div className="divide-y divide-[var(--border)]">
          {filtered.map(({ it, idx }) => {
            const ok = it.userAns === it.question.ans;
            const skipped = it.userAns === null;
            const isStarred = starredIds.includes(it.question.id);
            const targetSec = it.question.timeSec ?? 36;
            const isSlow = it.timeSpent > targetSec * 1.5;
            const { pSubj, pTopic, pat } = renderReviseTarget(it);
            return (
              <div key={`${it.question.id}-${idx}`} className="space-y-2 px-5 py-4 text-xs sm:px-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-bold">Q{idx + 1} · {pSubj} · {pTopic}</span>
                    {pat && (
                      <span className="rounded-full px-2 py-0.5 text-[10px] font-medium" style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
                        {pat}
                      </span>
                    )}
                    {it.question.year && (
                      <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold" style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}>
                        PYQ {it.question.year}
                      </span>
                    )}
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums"
                      style={{
                        backgroundColor: isSlow ? 'var(--warning-bg)' : 'var(--surface-2)',
                        color: isSlow ? 'var(--warning)' : 'var(--text-muted)',
                      }}
                    >
                      {it.timeSpent.toFixed(0)}s/{targetSec}s
                    </span>
                    <span
                      className="rounded-full px-1.5 py-0.5 text-[10px] font-bold"
                      style={{
                        backgroundColor: skipped ? 'var(--surface-2)' : ok ? 'var(--success-bg)' : 'var(--danger-bg)',
                        color: skipped ? 'var(--text-muted)' : ok ? 'var(--success)' : 'var(--danger)',
                      }}
                    >
                      {skipped ? 'Skipped' : ok ? 'Right' : 'Wrong'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onPracticeSimilar(it.question)}
                      className="btn-subtle inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10.5px] font-semibold"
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
                      className="btn-subtle inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10.5px] font-semibold"
                      style={isStarred ? { color: 'var(--warning)', borderColor: 'var(--warning)' } : undefined}
                      aria-label={isStarred ? 'Unstar question' : 'Star question'}
                    >
                      <Star className="h-3 w-3" fill={isStarred ? 'currentColor' : 'none'} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setViewMode('focus');
                        setCursor(filtered.findIndex((f) => f.idx === idx));
                      }}
                      className="btn-subtle rounded-md px-2 py-1 text-[10.5px] font-semibold"
                    >
                      Focus
                    </button>
                    <button
                      type="button"
                      onClick={() => onReviseType(pSubj, pTopic, it.question.bookPattern)}
                      className="btn-subtle rounded-md px-2 py-1 text-[10.5px] font-semibold"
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
