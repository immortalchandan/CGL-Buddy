import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Layers, X, XCircle } from 'lucide-react';
import { SolutionCard } from '@/components/SolutionCard';
import { ReportQuestionButton } from '@/components/ReportQuestionButton';
import { renderMathText } from '@/lib/mathFormat';
import type { MockQuestion } from '@/lib/mockBuilder';
import {
  findSimilarQuestions,
  mapMockSubjectToPractice,
  mapMockTopicToChapter,
} from '@/lib/similarQuestions';

interface Props {
  source: MockQuestion;
  onClose: () => void;
}

export function SimilarPracticeModal({ source, onClose }: Props) {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [pool, setPool] = useState<MockQuestion[]>([]);
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [stats, setStats] = useState({ right: 0, wrong: 0 });
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  const practiceSubj = mapMockSubjectToPractice(source.subject);
  const practiceChapter = mapMockTopicToChapter(source.subject, source.topic);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setIdx(0);
    setPicked(null);
    setStats({ right: 0, wrong: 0 });
    findSimilarQuestions(source, 6)
      .then((list) => {
        if (alive) setPool(list);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [source]);

  // Body scroll lock + focus placement & restoration
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    const prevFocus = document.activeElement as HTMLElement | null;
    document.body.style.overflow = 'hidden';
    closeBtnRef.current?.focus();
    return () => {
      document.body.style.overflow = prevOverflow;
      prevFocus?.focus?.();
    };
  }, []);

  const cur = pool[idx];
  const isDone = !loading && pool.length > 0 && idx >= pool.length;

  const choose = useCallback(
    (oi: number) => {
      if (!cur || picked !== null) return;
      setPicked(oi);
      setStats((s) => ({
        right: s.right + (oi === cur.ans ? 1 : 0),
        wrong: s.wrong + (oi !== cur.ans ? 1 : 0),
      }));
    },
    [cur, picked]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || loading || !pool.length || idx >= pool.length) return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      const k = e.key.toLowerCase();
      const curQ = pool[idx];
      if (picked === null) {
        const map: Record<string, number> = { '1': 0, a: 0, '2': 1, b: 1, '3': 2, c: 2, '4': 3, d: 3 };
        if (k in map && map[k] < (curQ?.opts?.length ?? 0)) {
          e.preventDefault();
          choose(map[k]);
        }
      } else if (k === 'enter' || k === 'arrowright' || k === 'n') {
        e.preventDefault();
        setPicked(null);
        setIdx((i) => i + 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, loading, pool, idx, picked, choose]);

  const openFullChapter = () => {
    onClose();
    const params = new URLSearchParams({ subject: practiceSubj, topic: practiceChapter });
    if (source.bookPattern) {
      params.set('pattern', source.bookPattern);
      if (practiceSubj === 'Quant') params.set('book', 'aditya');
    } else if (practiceSubj === 'Quant') {
      params.set('book', 'pyq2526');
    }
    navigate(`/practice?${params.toString()}`);
  };

  const progressPct = pool.length
    ? Math.min(100, Math.round(((idx + (picked !== null ? 1 : 0)) / pool.length) * 100))
    : 0;
  const accuracyPct = pool.length ? Math.round((stats.right / pool.length) * 100) : 0;

  return (
    <div
      className="modal-backdrop-blur fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Practice similar questions"
      onClick={onClose}
    >
      <div
        className="modal-panel studio-card flex max-h-[calc(100dvh-1.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-full max-w-2xl flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top progress bar */}
        {!loading && pool.length > 0 && (
          <div className="h-[3px] w-full" style={{ backgroundColor: 'var(--border)' }}>
            <div
              className="h-full transition-[width] duration-300 ease-out"
              style={{ width: `${progressPct}%`, backgroundColor: 'var(--accent)' }}
            />
          </div>
        )}

        {/* Header */}
        <div
          className="flex items-start justify-between gap-3 border-b px-5 py-3.5"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
              <Layers className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
              <span>Practice Similar</span>
              <span
                className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}
              >
                {source.topic}
              </span>
            </div>
            <p className="mt-0.5 truncate text-xs" style={{ color: 'var(--text-muted)' }}>
              {source.subTopic
                ? `Matching type: ${source.subTopic}`
                : `Matching questions from your ${source.subject} bank`}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {cur && (
              <ReportQuestionButton
                question={{
                  id: cur.id,
                  subject: practiceSubj,
                  topic: practiceChapter || cur.topic,
                  year: cur.year,
                  q: cur.q,
                  opts: cur.opts,
                  ans: cur.ans,
                  sol: cur.sol,
                }}
                className="btn-ghost inline-flex h-10 w-10 items-center justify-center rounded-[10px]"
                onSkipNext={() => {
                  setPicked(null);
                  setIdx((i) => i + 1);
                }}
              />
            )}
            <button
              ref={closeBtnRef}
              type="button"
              onClick={onClose}
              aria-label="Close similar practice"
              className="btn-ghost inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 sm:py-5">
          {loading ? (
            <div className="space-y-3 py-6">
              <div className="skeleton h-6 w-2/3" />
              <div className="skeleton h-12 w-full" />
              <div className="skeleton h-12 w-full" />
              <div className="skeleton h-12 w-full" />
            </div>
          ) : pool.length === 0 ? (
            <div className="space-y-3.5 py-8 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
              <p>No extra similar questions found in the mock bank yet for this exact topic.</p>
              <button
                type="button"
                onClick={openFullChapter}
                className="btn-cta inline-flex min-h-[42px] items-center gap-1.5 rounded-[10px] px-4 py-2 text-xs font-semibold"
              >
                Practice {practiceChapter} chapter
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : isDone ? (
            <div className="space-y-4 py-6 text-center">
              <div className="font-display text-3xl font-semibold tabular-nums" style={{ color: 'var(--text)' }}>
                {accuracyPct}%
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-semibold tabular-nums">
                <span
                  className="rounded-full px-2.5 py-1"
                  style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
                >
                  {stats.right} right
                </span>
                <span
                  className="rounded-full px-2.5 py-1"
                  style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
                >
                  {stats.wrong} wrong
                </span>
              </div>
              <div className="mx-auto h-1.5 max-w-xs overflow-hidden rounded-full" style={{ backgroundColor: 'var(--border)' }}>
                <div
                  className="h-full rounded-full transition-[width] duration-300"
                  style={{ width: `${accuracyPct}%`, backgroundColor: accuracyPct >= 75 ? 'var(--success)' : 'var(--accent)' }}
                />
              </div>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Recovery drill complete on <strong>{source.subTopic || source.topic}</strong>.
              </p>
              <div className="flex flex-wrap justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setIdx(0);
                    setPicked(null);
                    setStats({ right: 0, wrong: 0 });
                  }}
                  className="btn-subtle min-h-[42px] rounded-[10px] px-4 py-2 text-xs font-semibold"
                >
                  Retry Set
                </button>
                <button
                  type="button"
                  onClick={openFullChapter}
                  className="btn-cta inline-flex min-h-[42px] items-center gap-1.5 rounded-[10px] px-4 py-2 text-xs font-semibold"
                >
                  Open {practiceChapter} in Topic Practice
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : cur ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                <span>
                  Question <strong style={{ color: 'var(--text)' }}>{idx + 1}</strong> of {pool.length}
                  {cur.subTopic ? ` — ${cur.subTopic}` : ''}
                </span>
                <span className="flex items-center gap-2">
                  <span className="font-semibold" style={{ color: 'var(--success)' }}>{stats.right} right</span>
                  <span className="font-semibold" style={{ color: 'var(--danger)' }}>{stats.wrong} wrong</span>
                </span>
              </div>

              {cur.passage && (
                <div
                  className="max-h-48 overflow-y-auto rounded-[10px] border px-3.5 py-2.5 text-[13.5px] leading-relaxed"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
                >
                  {cur.passage.text}
                </div>
              )}

              <p className="editorial-measure whitespace-pre-line text-[15.5px] font-semibold leading-[1.68]" style={{ color: 'var(--text)' }}>
                {renderMathText(
                  cur.passage
                    ? cur.q.replace(/\bpassage\s+[A-Z0-9]+_[A-Z0-9_]+\b/g, 'the passage above')
                    : cur.q
                )}
              </p>

              <div className="space-y-2">
                {cur.opts.map((opt, oi) => {
                  const isPicked = picked === oi;
                  const isAns = oi === cur.ans;
                  const reveal = picked !== null;
                  let border = 'var(--border)';
                  let bg = 'var(--surface-2)';
                  let animClass = '';
                  if (reveal && isAns) {
                    border = 'var(--success)';
                    bg = 'var(--success-bg)';
                    animClass = 'answer-pop';
                  } else if (reveal && isPicked && !isAns) {
                    border = 'var(--danger)';
                    bg = 'var(--danger-bg)';
                    animClass = 'answer-shake';
                  }
                  return (
                    <button
                      key={oi}
                      type="button"
                      disabled={reveal}
                      onClick={() => choose(oi)}
                      className={`option-row ${animClass} flex min-h-[48px] w-full items-center justify-between gap-3 rounded-[10px] border px-3.5 py-2.5 text-left text-[14px] transition-[transform,border-color,background-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:cursor-default motion-reduce:transition-none`}
                      style={{ borderColor: border, backgroundColor: bg }}
                    >
                      <span className="flex items-center gap-3">
                        <span
                          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] border font-mono text-[11.5px] font-semibold"
                          style={{
                            borderColor: reveal && isAns ? 'var(--success)' : reveal && isPicked && !isAns ? 'var(--danger)' : 'var(--border)',
                            backgroundColor: 'var(--surface)',
                            color: reveal && isAns ? 'var(--success)' : reveal && isPicked && !isAns ? 'var(--danger)' : 'var(--text-muted)',
                          }}
                        >
                          {String.fromCharCode(65 + oi)}
                        </span>
                        <span style={{ color: 'var(--text)' }}>{renderMathText(opt)}</span>
                      </span>
                      {reveal && isAns && (
                        <CheckCircle2 className="h-[18px] w-[18px] shrink-0" style={{ color: 'var(--success)' }} aria-hidden="true" />
                      )}
                      {reveal && isPicked && !isAns && (
                        <XCircle className="h-[18px] w-[18px] shrink-0" style={{ color: 'var(--danger)' }} aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>

              {picked !== null && <SolutionCard sol={cur.sol} shortcut={cur.shortcut} />}
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-t px-5 py-3"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
        >
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={openFullChapter}
              className="inline-flex min-h-[38px] items-center gap-1 text-xs font-semibold hover:opacity-80"
              style={{ color: 'var(--accent)' }}
            >
              Full {practiceChapter} chapter
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span className="hidden items-center gap-1.5 text-[11px] sm:inline-flex" style={{ color: 'var(--text-muted)' }}>
              <kbd className="kbd-hint">1–4</kbd>
              <kbd className="kbd-hint">Enter</kbd>
              <kbd className="kbd-hint">Esc</kbd>
            </span>
          </div>
          {!loading && cur && !isDone && (
            <button
              type="button"
              disabled={picked === null}
              onClick={() => {
                setPicked(null);
                setIdx((i) => i + 1);
              }}
              className="btn-cta inline-flex min-h-[40px] items-center gap-1.5 rounded-[10px] px-4 py-2 text-xs font-semibold disabled:opacity-40"
            >
              {idx + 1 >= pool.length ? 'Finish' : 'Next'}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
