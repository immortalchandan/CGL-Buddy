import { useCallback, useEffect, useRef, useState } from 'react';
import { Grid3X3, Maximize2, Minimize2, PenTool, X } from 'lucide-react';
import { RoughSheet } from '@/components/RoughSheet';
import { ReportQuestionButton } from '@/components/ReportQuestionButton';
import { useWakeLock } from '@/hooks/useWakeLock';
import { hapticTap } from '@/lib/appRefresh';
import type { BuiltMockPaper } from '@/lib/mockBuilder';
import { renderMathText } from '@/lib/mathFormat';

export interface CbtResultItem {
  sectionName: string;
  subject: string;
  question: BuiltMockPaper['sections'][number]['questions'][number];
  userAns: number | null;
  timeSpent: number;
}

export interface CbtFinishedPayload {
  paper: BuiltMockPaper;
  items: CbtResultItem[];
  rawScore: number;
  maxScore: number;
  correct: number;
  wrong: number;
  skipped: number;
  accuracy: number;
  avgSec: number;
  sectionSummaries: Array<{
    name: string;
    subject: string;
    correct: number;
    wrong: number;
    skipped: number;
    total: number;
  }>;
}

type PalState = 'not_visited' | 'not_answered' | 'answered' | 'marked' | 'answered_marked';

export const ACTIVE_CBT_SAVE_KEY = 'cgl_v2_active_cbt';

export interface SavedCbtSnapshot {
  paper: BuiltMockPaper;
  secIdx: number;
  qIdx: number;
  timeLeft: number;
  answers: Array<Array<number | null>>;
  visited: Array<boolean[]>;
  marked: Array<boolean[]>;
  timeSpent: number[][];
  savedAt: number;
}

interface Props {
  paper: BuiltMockPaper;
  candidateName: string;
  initialState?: SavedCbtSnapshot | null;
  onFinish: (result: CbtFinishedPayload) => void;
  onExit: () => void;
}

function fmtClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export function CbtRunner({ paper, candidateName, initialState, onFinish, onExit }: Props) {
  const isTcs = paper.tier === 'T2';
  const resume = initialState && initialState.paper.id === paper.id ? initialState : null;
  const [secIdx, setSecIdx] = useState(() => resume?.secIdx ?? 0);
  const [qIdx, setQIdx] = useState(() => resume?.qIdx ?? 0);
  const [timeLeft, setTimeLeft] = useState(() => resume?.timeLeft ?? (paper.sections[0]?.mins ?? 15) * 60);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [mobPaletteOpen, setMobPaletteOpen] = useState(false);
  const [fontScale, setFontScale] = useState<'sm' | 'md' | 'lg'>('md');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [roughOpen, setRoughOpen] = useState(false);
  const [elimMap, setElimMap] = useState<Record<string, number[]>>({});
  const longPressTimerRef = useRef<number | null>(null);
  const longPressFiredRef = useRef(false);

  // Keep screen awake during active CBT mock
  useWakeLock(true);

  const toggleFullscreen = useCallback(() => {
    try {
      if (!document.fullscreenElement) {
        void document.documentElement.requestFullscreen?.();
      } else {
        void document.exitFullscreen?.();
      }
    } catch {
      // ignore unsupported fullscreen
    }
  }, []);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // Per-section state maps
  const [answers, setAnswers] = useState<Array<Array<number | null>>>(() =>
    resume?.answers ?? paper.sections.map((s) => s.questions.map(() => null))
  );
  const [visited, setVisited] = useState<Array<boolean[]>>(() =>
    resume?.visited ?? paper.sections.map((s, si) => s.questions.map((_, qi) => si === 0 && qi === 0))
  );
  const [marked, setMarked] = useState<Array<boolean[]>>(() =>
    resume?.marked ?? paper.sections.map((s) => s.questions.map(() => false))
  );
  const timeSpentRef = useRef<number[][]>(resume?.timeSpent ?? paper.sections.map((s) => s.questions.map(() => 0)));
  const qEnterRef = useRef<number>(Date.now());
  const finishedRef = useRef(false);
  const questionScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    questionScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [qIdx, secIdx]);

  const curSec = paper.sections[secIdx];
  const curQ = curSec?.questions[qIdx];
  const isLastSec = secIdx >= paper.sections.length - 1;

  const commitElapsed = useCallback(() => {
    const dt = (Date.now() - qEnterRef.current) / 1000;
    if (dt > 0 && timeSpentRef.current[secIdx] && timeSpentRef.current[secIdx][qIdx] !== undefined) {
      timeSpentRef.current[secIdx][qIdx] += Math.min(300, dt);
    }
    qEnterRef.current = Date.now();
  }, [secIdx, qIdx]);

  const finishExam = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    commitElapsed();
    try {
      localStorage.removeItem(ACTIVE_CBT_SAVE_KEY);
    } catch {
      // ignore
    }

    const items: CbtResultItem[] = [];
    let correct = 0;
    let wrong = 0;
    let skipped = 0;
    let totalTime = 0;

    const sectionSummaries = paper.sections.map((sec, si) => {
      let sc = 0;
      let sw = 0;
      let sk = 0;
      sec.questions.forEach((q, qi) => {
        const ua = answers[si]?.[qi] ?? null;
        const ts = timeSpentRef.current[si]?.[qi] ?? 0;
        totalTime += ts;
        if (ua === null) {
          sk++;
          skipped++;
        } else if (ua === q.ans) {
          sc++;
          correct++;
        } else {
          sw++;
          wrong++;
        }
        items.push({ sectionName: sec.name, subject: sec.subject, question: q, userAns: ua, timeSpent: ts });
      });
      return { name: sec.name, subject: sec.subject, correct: sc, wrong: sw, skipped: sk, total: sec.questions.length };
    });

    const attempted = correct + wrong;
    const rawScore = correct * paper.pos - wrong * paper.neg;
    const accuracy = attempted > 0 ? Math.round((correct / attempted) * 100) : 0;
    const avgSec = attempted > 0 ? Math.round((totalTime / attempted) * 10) / 10 : 0;

    onFinish({
      paper,
      items,
      rawScore,
      maxScore: paper.maxScore,
      correct,
      wrong,
      skipped,
      accuracy,
      avgSec,
      sectionSummaries,
    });
  }, [answers, commitElapsed, onFinish, paper]);

  const advanceSectionOrSubmit = useCallback(() => {
    setConfirmOpen(false);
    if (secIdx >= paper.sections.length - 1) {
      finishExam();
      return;
    }
    commitElapsed();
    const nextSec = secIdx + 1;
    setSecIdx(nextSec);
    setQIdx(0);
    setTimeLeft((paper.sections[nextSec]?.mins ?? 15) * 60);
    setVisited((prev) =>
      prev.map((row, si) => (si === nextSec ? row.map((v, qi) => (qi === 0 ? true : v)) : row))
    );
    qEnterRef.current = Date.now();
  }, [commitElapsed, finishExam, paper.sections, secIdx]);

  // Auto-save active CBT progress so reload/tab close never loses answers
  useEffect(() => {
    if (finishedRef.current) return;
    const id = window.setTimeout(() => {
      try {
        const snap: SavedCbtSnapshot = {
          paper,
          secIdx,
          qIdx,
          timeLeft,
          answers,
          visited,
          marked,
          timeSpent: timeSpentRef.current,
          savedAt: Date.now(),
        };
        localStorage.setItem(ACTIVE_CBT_SAVE_KEY, JSON.stringify(snap));
      } catch {
        // ignore quota
      }
    }, 800);
    return () => window.clearTimeout(id);
  }, [paper, secIdx, qIdx, timeLeft, answers, visited, marked]);

  // Countdown timer (strict hard sectional lock)
  useEffect(() => {
    const id = window.setInterval(() => {
      setTimeLeft((t) => {
        if (t <= 1) {
          window.setTimeout(advanceSectionOrSubmit, 0);
          return 0;
        }
        return t - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [advanceSectionOrSubmit]);

  useEffect(() => {
    if (!confirmOpen && !mobPaletteOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (confirmOpen) setConfirmOpen(false);
        else if (mobPaletteOpen) setMobPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmOpen, mobPaletteOpen]);

  const goToQuestion = useCallback(
    (nextIdx: number) => {
      if (!curSec || nextIdx < 0 || nextIdx >= curSec.questions.length) return;
      commitElapsed();
      setQIdx(nextIdx);
      setVisited((prev) =>
        prev.map((row, si) => (si === secIdx ? row.map((v, qi) => (qi === nextIdx ? true : v)) : row))
      );
      setMobPaletteOpen(false);
    },
    [commitElapsed, curSec, secIdx]
  );

  const selectOption = useCallback(
    (oi: number) => {
      setAnswers((prev) =>
        prev.map((row, si) => (si === secIdx ? row.map((a, qi) => (qi === qIdx ? oi : a)) : row))
      );
    },
    [secIdx, qIdx]
  );

  const clearResponse = useCallback(() => {
    setAnswers((prev) =>
      prev.map((row, si) => (si === secIdx ? row.map((a, qi) => (qi === qIdx ? null : a)) : row))
    );
  }, [secIdx, qIdx]);

  const markAndNext = useCallback(() => {
    hapticTap(8);
    setMarked((prev) =>
      prev.map((row, si) => (si === secIdx ? row.map((m, qi) => (qi === qIdx ? true : m)) : row))
    );
    if (curSec && qIdx + 1 < curSec.questions.length) goToQuestion(qIdx + 1);
  }, [curSec, goToQuestion, qIdx, secIdx]);

  const saveAndNext = useCallback(() => {
    hapticTap(6);
    setMarked((prev) =>
      prev.map((row, si) => (si === secIdx ? row.map((m, qi) => (qi === qIdx ? false : m)) : row))
    );
    if (curSec && qIdx + 1 < curSec.questions.length) goToQuestion(qIdx + 1);
  }, [curSec, goToQuestion, qIdx, secIdx]);

  // Clean up any pending long-press strike-out timer on unmount.
  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
    };
  }, []);

  // Authentic CBT Keyboard Shortcuts (paused while Rough Sheet or any modal dialog is open)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (roughOpen || confirmOpen || mobPaletteOpen) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || el?.isContentEditable) return;
      const k = e.key.toLowerCase();
      if (k === '1' || k === 'a') selectOption(0);
      else if (k === '2' || k === 'b') selectOption(1);
      else if (k === '3' || k === 'c') selectOption(2);
      else if (k === '4' || k === 'd') selectOption(3);
      else if (k === 'x' || e.key === 'Backspace') {
        e.preventDefault();
        clearResponse();
      }
      else if (k === 'm') markAndNext();
      else if (e.key === 'ArrowRight' || k === 'n') saveAndNext();
      else if (e.key === 'ArrowLeft' || k === 'p') goToQuestion(qIdx - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [clearResponse, confirmOpen, goToQuestion, markAndNext, mobPaletteOpen, qIdx, roughOpen, saveAndNext, selectOption]);

  const getPalState = (si: number, qi: number): PalState => {
    const ans = answers[si]?.[qi] !== null && answers[si]?.[qi] !== undefined;
    const mk = marked[si]?.[qi];
    const vis = visited[si]?.[qi];
    if (ans && mk) return 'answered_marked';
    if (mk) return 'marked';
    if (ans) return 'answered';
    if (vis) return 'not_answered';
    return 'not_visited';
  };

  // Auto-scroll active question button into view when opening the mobile palette drawer
  useEffect(() => {
    if (!mobPaletteOpen) return;
    const t = window.setTimeout(() => {
      document.querySelector('[data-cbt-pal-active="true"]')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 60);
    return () => window.clearTimeout(t);
  }, [mobPaletteOpen, qIdx, secIdx]);

  const secCounts = { answered: 0, not_answered: 0, marked: 0, answered_marked: 0, not_visited: 0 };
  curSec?.questions.forEach((_, qi) => {
    secCounts[getPalState(secIdx, qi)]++;
  });

  const palStyle = (st: PalState): React.CSSProperties => {
    if (st === 'answered') return { backgroundColor: '#15803d', color: '#fff', borderColor: '#166534' };
    if (st === 'not_answered') return { backgroundColor: '#dc2626', color: '#fff', borderColor: '#b91c1c' };
    if (st === 'marked') return { backgroundColor: '#7e22ce', color: '#fff', borderColor: '#6b21a8', borderRadius: '999px' };
    if (st === 'answered_marked')
      return { backgroundColor: '#7e22ce', color: '#fff', borderColor: '#15803d', borderWidth: '2px', borderRadius: '999px' };
    return { backgroundColor: '#f1f5f9', color: '#0f172a', borderColor: '#cbd5e1' };
  };

  const paletteContent = (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-700">
        <div className="flex items-center gap-1.5">
          <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-green-700 text-[11px] font-semibold text-white">
            {secCounts.answered}
          </span>
          Answered
        </div>
        <div className="flex items-center gap-1.5">
          <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-red-600 text-[11px] font-semibold text-white">
            {secCounts.not_answered}
          </span>
          Not Answered
        </div>
        <div className="flex items-center gap-1.5">
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-purple-700 text-[11px] font-semibold text-white">
            {secCounts.marked}
          </span>
          Marked
        </div>
        <div className="flex items-center gap-1.5">
          <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-slate-300 bg-slate-100 text-[11px] font-semibold text-slate-900">
            {secCounts.not_visited}
          </span>
          Not Visited
        </div>
      </div>

      <div>
        <div className="mb-2 text-xs font-semibold text-slate-800">Question Palette</div>
        <div className="grid grid-cols-5 gap-1.5">
          {curSec?.questions.map((_, qi) => {
            const st = getPalState(secIdx, qi);
            const active = qi === qIdx;
            return (
              <button
                key={qi}
                type="button"
                data-cbt-pal-active={active ? 'true' : undefined}
                onClick={() => goToQuestion(qi)}
                className="flex h-9 w-full items-center justify-center rounded border text-xs font-semibold tabular-nums"
                style={{
                  ...palStyle(st),
                  boxShadow: active ? '0 0 0 2px #0f172a' : 'none',
                }}
              >
                {qi + 1}
              </button>
            );
          })}
        </div>
      </div>

      <button
        type="button"
        onClick={() => setConfirmOpen(true)}
        className="w-full rounded bg-green-700 py-2.5 text-xs font-semibold text-white hover:bg-green-800"
      >
        {isLastSec ? 'Submit Test' : 'Submit Section & Next'}
      </button>
    </div>
  );

  return (
    <div
      data-cbt-active="true"
      className={`fixed left-0 top-0 z-50 flex flex-col overflow-hidden text-slate-900 transition-[right,height] duration-200 ${
        roughOpen ? 'h-[52dvh] right-0 md:h-[100dvh] md:right-[35vw]' : 'h-[100dvh] right-0'
      }`}
      style={{ backgroundColor: isTcs ? '#e5edf5' : '#f3f5f8', colorScheme: 'light' }}
    >
      {/* Authentic Vendor Header Bar (safe-area aware for iPhone PWA & landscape) */}
      <div
        className="flex items-center justify-between gap-2 pb-2 pl-[max(0.875rem,env(safe-area-inset-left))] pr-[max(0.875rem,env(safe-area-inset-right))] pt-[max(0.625rem,env(safe-area-inset-top))] text-white sm:pb-2.5 sm:pl-[max(1rem,env(safe-area-inset-left))] sm:pr-[max(1rem,env(safe-area-inset-right))] sm:pt-[max(0.625rem,env(safe-area-inset-top))]"
        style={{
          background: isTcs ? 'linear-gradient(90deg,#2b579a,#1e4e8c)' : '#0f294a',
          borderBottom: isTcs ? '3px solid #153a6b' : '3px solid #1d4ed8',
        }}
      >
        <div className="min-w-0">
          <div className="truncate text-xs font-semibold sm:text-sm">
            {isTcs ? 'TCS iON CBT · SSC CGL Tier-2' : 'Eduquity CBT · SSC CGL Tier-1'}
          </div>
          <div className="truncate text-[11px] opacity-90">{paper.title}</div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
          <div className="inline-flex items-center gap-0.5 rounded border border-white/25 p-0.5" aria-label="Question text size">
            {([['sm', 'A−'], ['md', 'A'], ['lg', 'A+']] as const).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFontScale(k)}
                className="inline-flex min-h-[34px] min-w-[34px] items-center justify-center rounded px-1.5 py-0.5 text-[11px] font-semibold sm:min-h-0 sm:min-w-0"
                style={{
                  backgroundColor: fontScale === k ? 'rgba(255,255,255,0.22)' : 'transparent',
                  color: '#fff',
                }}
              >
                {lbl}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setRoughOpen((v) => !v)}
            aria-label="Toggle rough sheet"
            aria-pressed={roughOpen}
            title="Toggle Rough Sheet scratchpad"
            className="inline-flex min-h-[34px] min-w-[34px] items-center justify-center gap-1 rounded border border-white/30 px-2 text-xs font-semibold text-white hover:bg-white/10 sm:h-7 sm:min-h-0 sm:min-w-0"
            style={roughOpen ? { backgroundColor: 'rgba(255,255,255,0.22)' } : undefined}
          >
            <PenTool className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Rough</span>
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            className="hidden h-7 w-7 items-center justify-center rounded border border-white/30 text-white hover:bg-white/10 sm:inline-flex"
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            title="Toggle fullscreen"
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" /> : <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />}
          </button>
          <span className="hidden text-xs opacity-90 md:inline">Candidate: {candidateName}</span>
          <button
            type="button"
            onClick={onExit}
            className="inline-flex min-h-[34px] min-w-[34px] items-center justify-center rounded border border-white/30 px-2.5 py-1 text-xs font-semibold text-white hover:bg-white/10 sm:min-h-0 sm:min-w-0"
          >
            Exit
          </button>
        </div>
      </div>

      {/* Section & Timer Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300 bg-white px-4 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-slate-900">
            Section {secIdx + 1}/{paper.sections.length}: {curSec?.name}
          </span>
          <span className="rounded border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-900">
            +{paper.pos} / −{paper.neg}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {(() => {
            const secTotal = curSec?.questions.length ?? 0;
            const secDone = secCounts.answered + secCounts.answered_marked;
            const pct = secTotal > 0 ? secDone / secTotal : 0;
            const ringR = 8;
            const ringC = 2 * Math.PI * ringR;
            const isLow = timeLeft <= 60;
            const isWarn = !isLow && timeLeft <= 300;
            return (
              <>
                <span
                  className="hidden items-center gap-1.5 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold tabular-nums text-slate-700 sm:inline-flex"
                  title={`${secDone} of ${secTotal} answered in this section`}
                >
                  <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
                    <circle cx="10" cy="10" r={ringR} fill="none" stroke="#e2e8f0" strokeWidth="2.5" />
                    <circle
                      cx="10"
                      cy="10"
                      r={ringR}
                      fill="none"
                      stroke="#15803d"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeDasharray={ringC}
                      strokeDashoffset={ringC * (1 - pct)}
                      transform="rotate(-90 10 10)"
                    />
                  </svg>
                  {secDone}/{secTotal}
                </span>
                <span
                  className="relative rounded border px-3 py-1 font-mono text-sm font-semibold tabular-nums transition-colors"
                  style={
                    isLow
                      ? { backgroundColor: '#fef2f2', color: '#b91c1c', borderColor: '#f87171' }
                      : isWarn
                        ? { backgroundColor: '#fffbeb', color: '#b45309', borderColor: '#fbbf24' }
                        : {
                            backgroundColor: isTcs ? '#1e4e8c' : '#0f172a',
                            color: '#ffffff',
                            borderColor: 'transparent',
                          }
                  }
                >
                  {isLow && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute -inset-px rounded border-2 border-red-500 motion-safe:animate-pulse"
                    />
                  )}
                  Time Left: {fmtClock(timeLeft)}
                </span>
              </>
            );
          })()}
          <button
            type="button"
            onClick={() => setConfirmOpen(true)}
            className="inline-flex min-h-[36px] items-center rounded border border-rose-300 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-800 md:hidden"
          >
            Submit
          </button>
          <button
            type="button"
            onClick={() => setMobPaletteOpen(true)}
            className="inline-flex min-h-[36px] items-center gap-1 rounded border border-slate-300 bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-900 md:hidden"
          >
            <Grid3X3 className="h-3.5 w-3.5" aria-hidden="true" />
            Palette
          </button>
        </div>
      </div>

      {/* Main 2-Column Exam Surface (side-by-side palette on OnePlus Pad portrait & landscape!) */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-hidden p-3 md:grid-cols-[minmax(0,1fr)_236px] lg:grid-cols-[minmax(0,1fr)_284px]">
        {/* Question Pane */}
        <div className="flex min-h-0 flex-col rounded border border-slate-300 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-700">
            <span>Question No. {qIdx + 1}</span>
            <div className="flex items-center gap-3">
              {curQ && (
                <ReportQuestionButton
                  question={{
                    id: curQ.id,
                    book: 'mock',
                    subject: curSec?.subject || 'General',
                    topic: curQ.topic || curSec?.name || 'Mock',
                    year: curQ.year,
                    q: curQ.q,
                    opts: curQ.opts,
                    ans: curQ.ans,
                    sol: curQ.sol,
                  }}
                  className="h-7 w-7 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100"
                  iconClassName="h-3.5 w-3.5"
                  title="Report issue with this question"
                  onSkipNext={curSec && qIdx + 1 < curSec.questions.length ? () => goToQuestion(qIdx + 1) : undefined}
                />
              )}
              <span>Marks: +{paper.pos}, −{paper.neg}</span>
            </div>
          </div>

          <div ref={questionScrollRef} className="flex-1 overflow-y-auto px-4 py-4 sm:px-6">
            <div key={`${secIdx}-${qIdx}`} className="tab-panel-enter">
            {curQ?.passage && (
              <div className="mb-4 max-h-56 overflow-y-auto rounded-lg border border-blue-200 bg-slate-50 p-3.5 text-slate-800 sm:max-h-64 sm:p-4">
                <div className="mb-1.5 flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-blue-900">
                  <span>{curQ.passage.type === 'CLOZE_TEST' ? 'Cloze Test Passage' : 'Reading Comprehension'}</span>
                  {curQ.passage.theme && (
                    <span className="font-medium normal-case tracking-normal text-slate-600">
                      · {curQ.passage.theme}
                    </span>
                  )}
                </div>
                <p
                  className={`whitespace-pre-line leading-relaxed ${
                    fontScale === 'sm' ? 'text-[12.5px]' : fontScale === 'lg' ? 'text-[16px]' : 'text-[13.5px] sm:text-[14px]'
                  }`}
                >
                  {curQ.passage.text}
                </p>
              </div>
            )}
            <p
              className={`mb-5 font-medium leading-relaxed text-slate-900 ${
                fontScale === 'sm' ? 'text-[13.5px]' : fontScale === 'lg' ? 'text-[17.5px]' : 'text-[15px] sm:text-base'
              }`}
            >
              {renderMathText(curQ?.passage ? curQ.q.replace(/\bpassage\s+[A-Z0-9]+_[A-Z0-9_]+\b/g, 'the passage above') : curQ?.q)}
            </p>
            <div className="space-y-2.5">
              {curQ?.opts.map((opt, oi) => {
                const selected = answers[secIdx]?.[qIdx] === oi;
                const ek = `${secIdx}-${qIdx}`;
                const isElim = !selected && Boolean(elimMap[ek]?.includes(oi));
                return (
                  <label
                    key={oi}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setElimMap((prev) => {
                        const list = prev[ek] ?? [];
                        return {
                          ...prev,
                          [ek]: list.includes(oi) ? list.filter((x) => x !== oi) : [...list, oi],
                        };
                      });
                    }}
                    onTouchStart={() => {
                      longPressFiredRef.current = false;
                      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
                      longPressTimerRef.current = window.setTimeout(() => {
                        longPressFiredRef.current = true;
                        hapticTap(10);
                        setElimMap((prev) => {
                          const list = prev[ek] ?? [];
                          return {
                            ...prev,
                            [ek]: list.includes(oi) ? list.filter((x) => x !== oi) : [...list, oi],
                          };
                        });
                      }, 420);
                    }}
                    onTouchEnd={() => {
                      if (longPressTimerRef.current) {
                        window.clearTimeout(longPressTimerRef.current);
                        longPressTimerRef.current = null;
                      }
                    }}
                    onTouchMove={() => {
                      if (longPressTimerRef.current) {
                        window.clearTimeout(longPressTimerRef.current);
                        longPressTimerRef.current = null;
                      }
                    }}
                    onClick={(e) => {
                      if (longPressFiredRef.current) {
                        e.preventDefault();
                        longPressFiredRef.current = false;
                      }
                    }}
                    title={isElim ? 'Right-click / long-press to restore' : 'Right-click / long-press to strike out'}
                    className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border px-3.5 py-2.5 transition-[color,background-color,border-color,opacity,transform] ${
                      fontScale === 'sm' ? 'text-[12.5px]' : fontScale === 'lg' ? 'text-[16px]' : 'text-sm'
                    }`}
                    style={{
                      borderColor: selected ? (isTcs ? '#1e4e8c' : '#1d4ed8') : '#cbd5e1',
                      borderStyle: isElim ? 'dashed' : undefined,
                      backgroundColor: selected ? '#eff6ff' : '#ffffff',
                      opacity: isElim ? 0.45 : 1,
                    }}
                  >
                    <input
                      type="radio"
                      name={`cbt_q_${secIdx}_${qIdx}`}
                      checked={selected}
                      onChange={() => {
                        hapticTap(5);
                        selectOption(oi);
                      }}
                      className="h-4 w-4 accent-blue-700"
                    />
                    <span className={`font-medium text-slate-900 ${isElim ? 'line-through decoration-2 decoration-rose-500/70' : ''}`}>
                      {renderMathText(opt)}
                    </span>
                  </label>
                );
              })}
            </div>
            </div>
          </div>

          {/* Standard Authentic Bottom Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] md:pb-2.5">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={markAndNext}
                className="min-h-[38px] rounded border border-purple-300 bg-purple-50 px-3 py-1.5 text-xs font-semibold text-purple-900 hover:bg-purple-100 md:min-h-0"
              >
                Mark for Review &amp; Next
              </button>
              <button
                type="button"
                onClick={clearResponse}
                title="Clear Response (X or Backspace)"
                className="min-h-[38px] rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 md:min-h-0"
              >
                Clear Response
              </button>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={qIdx === 0}
                onClick={() => goToQuestion(qIdx - 1)}
                className="min-h-[38px] rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 disabled:opacity-40 md:min-h-0"
              >
                Previous
              </button>
              <button
                type="button"
                onClick={saveAndNext}
                className="min-h-[38px] rounded bg-blue-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 md:min-h-0"
              >
                {qIdx + 1 >= (curSec?.questions.length ?? 0) ? 'Save' : 'Save & Next'}
              </button>
            </div>
          </div>
        </div>

        {/* Tablet & Desktop Right Palette */}
        <aside className="hidden overflow-y-auto rounded border border-slate-300 bg-white p-3.5 md:block lg:p-4">
          {paletteContent}
        </aside>
      </div>

      {/* Mobile Palette Drawer */}
      {mobPaletteOpen && (
        <div
          className="modal-backdrop fixed inset-0 z-50 flex items-end bg-black/50 md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Section palette"
          onClick={() => setMobPaletteOpen(false)}
        >
          <div
            className="sheet-panel max-h-[80dvh] w-full overflow-y-auto overscroll-contain rounded-t-xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900">Section Palette</span>
              <button type="button" onClick={() => setMobPaletteOpen(false)} aria-label="Close palette">
                <X className="h-5 w-5 text-slate-700" />
              </button>
            </div>
            {paletteContent}
          </div>
        </div>
      )}

      {/* Submit Confirmation Modal */}
      {confirmOpen && (
        <div
          className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={isLastSec ? 'Submit Test' : 'Submit Section'}
          onClick={() => setConfirmOpen(false)}
        >
          <div
            className="modal-panel w-full max-w-sm space-y-4 rounded-lg border border-slate-300 bg-white p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-base font-semibold text-slate-900">
              {isLastSec ? 'Submit Test?' : 'Submit Section & Move Next?'}
            </h2>
            <p className="text-xs text-slate-600">
              {isLastSec
                ? 'Once submitted, your score and rank will be calculated immediately.'
                : 'You cannot return to this section once submitted.'}
            </p>
            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              <div className="rounded border border-slate-200 bg-slate-50 p-2">
                <div className="font-semibold text-green-700">{secCounts.answered + secCounts.answered_marked}</div>
                <div className="text-slate-600">Answered</div>
              </div>
              <div className="rounded border border-slate-200 bg-slate-50 p-2">
                <div className="font-semibold text-red-600">{secCounts.not_answered + secCounts.not_visited}</div>
                <div className="text-slate-600">Unanswered</div>
              </div>
              <div className="rounded border border-slate-200 bg-slate-50 p-2">
                <div className="font-semibold text-purple-700">{secCounts.marked}</div>
                <div className="text-slate-600">Marked</div>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="rounded border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={advanceSectionOrSubmit}
                className="rounded bg-green-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-green-800"
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}
      <RoughSheet
        open={roughOpen}
        onClose={() => setRoughOpen(false)}
        forceLight
        contextLabel={curSec?.name ?? 'Exam'}
        questionSnapshot={
          curQ
            ? {
                subject: curSec?.name,
                questionNo: qIdx + 1,
                prompt: curQ.passage ? `${curQ.passage.text}\n\n${curQ.q}` : curQ.q,
                opts: curQ.opts,
              }
            : null
        }
      />
    </div>
  );
}
