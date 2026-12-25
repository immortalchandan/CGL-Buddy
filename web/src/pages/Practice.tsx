import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Flame,
  Lightbulb,
  RotateCcw,
  Search,
  Star,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  type PracticeQuestion,
  type PracticeSubject,
  fetchSubjectQuestions,
  loadPinnacleBank,
} from '@/lib/banks';
import { useAppStore } from '@/store/useAppStore';

const SUBJECTS: Array<{ id: PracticeSubject; color: string }> = [
  { id: 'Quant', color: '#6366f1' },
  { id: 'Reasoning', color: '#8b5cf6' },
  { id: 'English', color: '#0ea5e9' },
  { id: 'GS', color: '#10b981' },
  { id: 'Computer', color: '#f59e0b' },
];

const OPTION_KEYS = ['A', 'B', 'C', 'D'];

interface SessionResult {
  question: PracticeQuestion;
  picked: number;
  correct: boolean;
  sec: number;
}

export function PracticePage() {
  const { solvedById = {}, starredIds = [], recordAnswer, toggleStarId } = useAppStore();

  const [subject, setSubject] = useState<PracticeSubject>('Quant');
  const [quantBook, setQuantBook] = useState<'pinnacle' | 'online'>('pinnacle');
  const [chapterQuery, setChapterQuery] = useState('');
  const [showAllChapters, setShowAllChapters] = useState(false);
  const [setSize, setSetSize] = useState<10 | 20 | 0>(10);

  // Active session state
  const [active, setActive] = useState(false);
  const [sessionLabel, setSessionLabel] = useState('');
  const [queue, setQueue] = useState<PracticeQuestion[]>([]);
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [results, setResults] = useState<SessionResult[]>([]);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [summaryOpen, setSummaryOpen] = useState(false);

  const qStartRef = useRef<number>(Date.now());

  const { data: pinnacle, isLoading: loadingPin } = useQuery({
    queryKey: ['bank-pinnacle'],
    queryFn: loadPinnacleBank,
    enabled: subject === 'Quant' && quantBook === 'pinnacle',
    staleTime: Infinity,
  });

  const { data: remoteQs = [], isLoading: loadingRemote, isError: remoteError } = useQuery({
    queryKey: ['bank-remote', subject],
    queryFn: () => fetchSubjectQuestions(subject, 120),
    enabled: !(subject === 'Quant' && quantBook === 'pinnacle'),
    staleTime: 5 * 60_000,
  });

  // Live per-question timer
  useEffect(() => {
    if (!active || summaryOpen || picked !== null) return;
    qStartRef.current = Date.now();
    setElapsed(0);
    const id = window.setInterval(() => {
      setElapsed((Date.now() - qStartRef.current) / 1000);
    }, 100);
    return () => window.clearInterval(id);
  }, [active, summaryOpen, idx, picked]);

  const currentQ = active && !summaryOpen ? queue[idx] : undefined;

  // Keyboard shortcuts: 1-4 / A-D select, Enter/N next, H hint, S star
  useEffect(() => {
    if (!active || summaryOpen || !currentQ) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      const k = e.key.toLowerCase();
      if (picked === null) {
        const map: Record<string, number> = { '1': 0, '2': 1, '3': 2, '4': 3, a: 0, b: 1, c: 2, d: 3 };
        if (k in map && map[k] < currentQ.opts.length) {
          e.preventDefault();
          handleAnswer(map[k]);
        }
      } else if (k === 'enter' || k === 'n' || k === 'arrowright') {
        e.preventDefault();
        handleNext();
      }
      if (k === 'h' && currentQ.shortcut) {
        e.preventDefault();
        setShowHint((v) => !v);
      }
      if (k === 's') {
        e.preventDefault();
        toggleStarId(currentQ.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Available chapters for setup grid
  const chapters = useMemo(() => {
    const q = chapterQuery.trim().toLowerCase();
    if (subject === 'Quant' && quantBook === 'pinnacle' && pinnacle) {
      const list = pinnacle.chapters.map((c) => {
        const qs = pinnacle.questions.filter((x) => x.ch === c.ch);
        const solved = qs.filter((x) => Boolean(solvedById[x.id])).length;
        return {
          key: `pin-${c.ch}`,
          topic: c.topic,
          total: c.count,
          solved,
          items: qs.map<PracticeQuestion>((x) => ({
            id: x.id,
            subject: 'Quant',
            topic: x.topic,
            ch: x.ch,
            qNum: x.qNum,
            year: x.year,
            shift: x.shift,
            q: x.q,
            opts: x.opts,
            ans: x.ans,
            sol: x.sol,
            shortcut: x.shortcut,
          })),
        };
      });
      return q ? list.filter((c) => c.topic.toLowerCase().includes(q)) : list;
    }

    const grouped = new Map<string, PracticeQuestion[]>();
    remoteQs.forEach((item) => {
      const k = item.topic || subject;
      const arr = grouped.get(k) ?? [];
      arr.push(item);
      grouped.set(k, arr);
    });
    const list = Array.from(grouped.entries()).map(([topic, items]) => ({
      key: `rem-${topic}`,
      topic,
      total: items.length,
      solved: items.filter((x) => Boolean(solvedById[x.id])).length,
      items,
    }));
    list.sort((a, b) => b.total - a.total);
    return q ? list.filter((c) => c.topic.toLowerCase().includes(q)) : list;
  }, [subject, quantBook, pinnacle, remoteQs, chapterQuery, solvedById]);

  const visibleChapters = showAllChapters || chapterQuery.trim() ? chapters : chapters.slice(0, 8);
  const isLoading = subject === 'Quant' && quantBook === 'pinnacle' ? loadingPin : loadingRemote;

  function startSession(label: string, items: PracticeQuestion[]) {
    if (!items.length) return;
    // Prefer unsolved questions first
    const unsolved = items.filter((x) => !solvedById[x.id]);
    const pool = unsolved.length > 0 ? unsolved : items;
    const chosen = setSize > 0 ? pool.slice(0, setSize) : pool;
    setSessionLabel(label);
    setQueue(chosen);
    setIdx(0);
    setPicked(null);
    setShowHint(false);
    setElapsed(0);
    setResults([]);
    setStreak(0);
    setBestStreak(0);
    setSummaryOpen(false);
    setActive(true);
  }

  function handleAnswer(choice: number) {
    if (!currentQ || picked !== null) return;
    const sec = Math.max(0.5, (Date.now() - qStartRef.current) / 1000);
    const correct = choice === currentQ.ans;
    setPicked(choice);
    setElapsed(sec);
    setResults((r) => [...r, { question: currentQ, picked: choice, correct, sec }]);
    if (correct) {
      setStreak((s) => {
        const next = s + 1;
        setBestStreak((b) => Math.max(b, next));
        return next;
      });
    } else {
      setStreak(0);
    }
    recordAnswer({
      id: currentQ.id,
      subject: currentQ.subject,
      topic: currentQ.topic,
      q: currentQ.q,
      opts: currentQ.opts,
      ans: currentQ.ans,
      sol: currentQ.sol,
      correct,
      sec,
    });
  }

  function handleNext() {
    if (idx + 1 >= queue.length) {
      setSummaryOpen(true);
      return;
    }
    setIdx((i) => i + 1);
    setPicked(null);
    setShowHint(false);
    setElapsed(0);
  }

  function finishEarly() {
    if (results.length > 0) setSummaryOpen(true);
    else setActive(false);
  }

  // ---------------- SUMMARY VIEW ----------------
  if (active && summaryOpen) {
    const total = results.length;
    const right = results.filter((r) => r.correct).length;
    const wrongItems = results.filter((r) => !r.correct).map((r) => r.question);
    const acc = total > 0 ? Math.round((right / total) * 100) : 0;
    const avgSec = total > 0 ? (results.reduce((s, r) => s + r.sec, 0) / total).toFixed(1) : '0.0';
    const fastest = total > 0 ? Math.min(...results.map((r) => r.sec)).toFixed(1) : '0.0';
    const score = (right * 2 - wrongItems.length * 0.5).toFixed(1);

    return (
      <div className="page-enter mx-auto max-w-xl space-y-4">
        <div className="studio-card space-y-5 p-6 text-center">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
              Session Complete · {sessionLabel}
            </div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight tabular-nums">
              {acc >= 80 ? 'Sharp Work!' : acc >= 50 ? 'Solid Progress!' : 'Great Warm-Up!'}
            </h1>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
              You solved {right} of {total} correctly ({acc}% accuracy).
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Score</div>
              <div className="tabular-nums mt-0.5 text-lg font-bold">{score}</div>
            </div>
            <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Avg Pace</div>
              <div className="tabular-nums mt-0.5 text-lg font-bold">{avgSec}s</div>
            </div>
            <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Fastest</div>
              <div className="tabular-nums mt-0.5 text-lg font-bold">{fastest}s</div>
            </div>
            <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Best Streak</div>
              <div className="tabular-nums mt-0.5 text-lg font-bold">{bestStreak}</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {wrongItems.length > 0 && (
              <button
                type="button"
                onClick={() => startSession(`${sessionLabel} · Retry`, wrongItems)}
                className="btn-cta inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-semibold"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Retry {wrongItems.length} Wrong
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setActive(false);
                setSummaryOpen(false);
              }}
              className={`${wrongItems.length > 0 ? 'btn-subtle' : 'btn-cta'} rounded-xl px-4 py-2.5 text-sm font-semibold`}
            >
              Back to Chapters
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ---------------- ACTIVE QUESTION VIEW ----------------
  if (active && currentQ) {
    const progressPct = Math.round(((idx + (picked !== null ? 1 : 0)) / Math.max(1, queue.length)) * 100);
    const isStarred = starredIds.includes(currentQ.id);
    const isCorrect = picked === currentQ.ans;
    const isFast = isCorrect && elapsed <= 25;

    return (
      <div className="page-enter mx-auto max-w-[780px] space-y-3">
        {/* Slim Active Bar */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={finishEarly}
            className="btn-subtle inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            End
          </button>
          <span className="truncate text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
            {sessionLabel} · <span className="tabular-nums">Q {idx + 1} / {queue.length}</span>
          </span>
          <div className="flex items-center gap-1.5">
            {streak >= 2 && (
              <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums"
                style={{ backgroundColor: 'rgba(245,158,11,0.14)', color: 'var(--warning)' }}
              >
                <Flame className="h-3 w-3" aria-hidden="true" />
                {streak}
              </span>
            )}
            <span
              className="studio-card tabular-nums rounded-lg px-2.5 py-1 text-xs font-semibold"
              style={{ color: elapsed > 36 && picked === null ? 'var(--warning)' : 'var(--text)' }}
            >
              {elapsed.toFixed(1)}s
            </span>
          </div>
        </div>

        {/* Sleek Session Progress Bar */}
        <div className="h-1 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
          <div
            className="h-full rounded-full transition-[width] duration-300"
            style={{ width: `${progressPct}%`, background: 'linear-gradient(90deg, var(--accent), var(--success))' }}
          />
        </div>

        {/* Focused Question Card */}
        <section className="studio-card space-y-4 p-4 sm:p-6">
          <div className="flex items-center justify-between gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
            <span className="truncate">
              {currentQ.topic}
              {currentQ.year ? ` · ${currentQ.year}` : ''}
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              {currentQ.shortcut && (
                <button
                  type="button"
                  onClick={() => setShowHint((v) => !v)}
                  className="btn-subtle inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] font-medium"
                  aria-label="Toggle shortcut hint"
                >
                  <Lightbulb className="h-3 w-3" aria-hidden="true" />
                  Hint
                </button>
              )}
              <button
                type="button"
                onClick={() => toggleStarId(currentQ.id)}
                className="btn-subtle inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] font-medium"
                aria-label={isStarred ? 'Remove star' : 'Star question'}
              >
                <Star
                  className="h-3 w-3"
                  fill={isStarred ? 'currentColor' : 'none'}
                  style={{ color: isStarred ? 'var(--warning)' : 'inherit' }}
                  aria-hidden="true"
                />
                {isStarred ? 'Starred' : 'Star'}
              </button>
            </div>
          </div>

          {showHint && currentQ.shortcut && picked === null && (
            <div
              className="rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed"
              style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--accent-bg)', color: 'var(--text)' }}
            >
              <strong style={{ color: 'var(--accent)' }}>Shortcut: </strong>
              {currentQ.shortcut}
            </div>
          )}

          <p className="text-[15.5px] font-semibold leading-relaxed sm:text-[17px]" style={{ textWrap: 'pretty' }}>
            {currentQ.q}
          </p>

          {/* 4 Full-Width Options */}
          <div className="space-y-2.5">
            {currentQ.opts.map((opt, oi) => {
              const isSelected = picked === oi;
              const isRight = oi === currentQ.ans;
              let border = 'var(--border)';
              let bg = 'var(--bg)';
              if (picked !== null) {
                if (isRight) {
                  border = 'var(--success)';
                  bg = 'rgba(16,185,129,0.10)';
                } else if (isSelected && !isRight) {
                  border = 'var(--danger)';
                  bg = 'rgba(244,63,94,0.10)';
                }
              }
              return (
                <button
                  key={oi}
                  type="button"
                  disabled={picked !== null}
                  onClick={() => handleAnswer(oi)}
                  className="flex min-h-[46px] w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-[14.5px] transition-colors"
                  style={{ borderColor: border, backgroundColor: bg, color: 'var(--text)' }}
                >
                  <span
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-xs font-bold"
                    style={{ borderColor: border, color: picked !== null && isRight ? 'var(--success)' : 'var(--text-secondary)' }}
                  >
                    {OPTION_KEYS[oi] ?? oi + 1}
                  </span>
                  <span className="min-w-0 flex-1 leading-snug">{opt}</span>
                  {picked !== null && isRight && <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: 'var(--success)' }} aria-hidden="true" />}
                  {picked !== null && isSelected && !isRight && <XCircle className="h-4 w-4 shrink-0" style={{ color: 'var(--danger)' }} aria-hidden="true" />}
                </button>
              );
            })}
          </div>

          {/* Instant Feedback + Solution */}
          {picked !== null && (
            <div className="space-y-3 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                  <span
                    className="inline-flex items-center gap-1 rounded-full px-2.5 py-1"
                    style={{
                      backgroundColor: isCorrect ? 'rgba(16,185,129,0.14)' : 'rgba(244,63,94,0.14)',
                      color: isCorrect ? 'var(--success)' : 'var(--danger)',
                    }}
                  >
                    {isCorrect ? 'Correct · +2.0' : 'Missed · −0.5 · Added to Mistake Vault'}
                  </span>
                  {isFast && (
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-1"
                      style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}
                    >
                      <Zap className="h-3 w-3" aria-hidden="true" />
                      Fast ({elapsed.toFixed(1)}s)
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleNext}
                  className="btn-cta inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
                >
                  {idx + 1 >= queue.length ? 'View Summary' : 'Next Question'}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              {(currentQ.shortcut || currentQ.sol) && (
                <div
                  className="space-y-2 rounded-xl border p-4 text-[13px] leading-relaxed"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}
                >
                  {currentQ.shortcut && (
                    <div>
                      <span className="font-bold" style={{ color: 'var(--accent)' }}>Shortcut: </span>
                      <span>{currentQ.shortcut}</span>
                    </div>
                  )}
                  {currentQ.sol && (
                    <div className="whitespace-pre-line" style={{ color: 'var(--text-secondary)' }}>
                      {currentQ.sol}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    );
  }

  // ---------------- SETUP VIEW ----------------
  const allSubjectItems = chapters.flatMap((c) => c.items);

  return (
    <div className="page-enter space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Topic Practice</h1>
          <p className="mt-0.5 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            Pick a subject and chapter to start a calm, focused set.
          </p>
        </div>
        <button
          type="button"
          disabled={allSubjectItems.length === 0}
          onClick={() => startSession(`${subject} Mix`, allSubjectItems)}
          className="btn-cta inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-40"
        >
          Start Practice
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <section className="studio-card space-y-4 p-4 sm:p-5">
        {/* Subject Row */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Subject">
            {SUBJECTS.map((s) => {
              const on = subject === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => {
                    setSubject(s.id);
                    setChapterQuery('');
                    setShowAllChapters(false);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors"
                  style={{
                    backgroundColor: on ? 'var(--cta-bg)' : 'var(--bg)',
                    color: on ? 'var(--cta-ink)' : 'var(--text-secondary)',
                    borderColor: on ? 'transparent' : 'var(--border)',
                  }}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: s.color }}
                    aria-hidden="true"
                  />
                  {s.id}
                </button>
              );
            })}
          </div>

          <div
            className="inline-flex rounded-lg border p-0.5"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
            role="group"
            aria-label="Session length"
          >
            {([10, 20, 0] as const).map((n) => {
              const on = setSize === n;
              return (
                <button
                  key={n}
                  type="button"
                  onClick={() => setSetSize(n)}
                  className="rounded-md px-2.5 py-1 text-[11.5px] font-semibold"
                  style={{
                    backgroundColor: on ? 'var(--surface)' : 'transparent',
                    color: on ? 'var(--text)' : 'var(--text-secondary)',
                  }}
                >
                  {n === 0 ? 'All' : `${n} Qs`}
                </button>
              );
            })}
          </div>
        </div>

        {/* Quant Book Selector */}
        {subject === 'Quant' && (
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex rounded-xl border p-1"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
            >
              <button
                type="button"
                onClick={() => setQuantBook('pinnacle')}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold"
                style={{
                  backgroundColor: quantBook === 'pinnacle' ? 'var(--surface)' : 'transparent',
                  color: quantBook === 'pinnacle' ? 'var(--text)' : 'var(--text-secondary)',
                }}
              >
                Pinnacle (1,190)
              </button>
              <button
                type="button"
                onClick={() => setQuantBook('online')}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold"
                style={{
                  backgroundColor: quantBook === 'online' ? 'var(--surface)' : 'transparent',
                  color: quantBook === 'online' ? 'var(--text)' : 'var(--text-secondary)',
                }}
              >
                Online Bank
              </button>
            </div>
          </div>
        )}

        {/* Search Chapters */}
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
            style={{ color: 'var(--text-muted)' }}
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="Filter chapters"
            placeholder="Filter chapters…"
            value={chapterQuery}
            onChange={(e) => setChapterQuery(e.target.value)}
            className="input-studio w-full py-2 pl-9 pr-3 text-xs sm:max-w-xs"
          />
        </div>

        {/* Chapter Grid */}
        {isLoading ? (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-20 animate-pulse rounded-xl" style={{ backgroundColor: 'var(--surface-2)' }} />
            ))}
          </div>
        ) : remoteError ? (
          <p className="py-6 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
            Could not reach online question bank right now. Try Pinnacle (offline-ready) or reload.
          </p>
        ) : visibleChapters.length === 0 ? (
          <p className="py-6 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
            No matching chapters found.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {visibleChapters.map((ch) => {
                const pct = Math.round((ch.solved / Math.max(1, ch.total)) * 100);
                return (
                  <button
                    key={ch.key}
                    type="button"
                    onClick={() => startSession(ch.topic, ch.items)}
                    className="group flex flex-col justify-between rounded-xl border p-3.5 text-left transition-colors"
                    style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border)' }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="line-clamp-2 text-[13px] font-semibold leading-snug">
                        {ch.topic}
                      </span>
                      <span
                        className="tabular-nums shrink-0 text-[11px] font-medium"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {ch.total}
                      </span>
                    </div>
                    <div className="mt-3">
                      <div className="mb-1 flex justify-between text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        <span>{ch.solved} solved</span>
                        <span>{pct}%</span>
                      </div>
                      <div className="h-1 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${pct}%`, backgroundColor: 'var(--accent)' }}
                        />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {chapters.length > 8 && !chapterQuery.trim() && (
              <button
                type="button"
                onClick={() => setShowAllChapters((v) => !v)}
                className="btn-subtle rounded-lg px-3 py-1.5 text-xs font-semibold"
              >
                {showAllChapters ? 'Show fewer chapters' : `Show all ${chapters.length} chapters`}
              </button>
            )}
          </>
        )}
      </section>
    </div>
  );
}
