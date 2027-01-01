import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpDown, Search, Volume2 } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store/useAppStore';
import { getIstDateStr } from '@/lib/types';
import { SegmentedTabs } from '@/components/SegmentedTabs';
import { ReportQuestionButton, ReportedQuestionsPill } from '@/components/ReportQuestionButton';
import { ScrollTopButton } from '@/components/ScrollTopButton';
import { CountUp } from '@/components/CountUp';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';

type OwsTuple = [number, string, string, string, number, number, number];
interface VocabItem {
  cat: string;
  word: string;
  meaning: string;
  cue?: string;
  ex?: string;
  opts: string[];
}

async function loadOws(): Promise<OwsTuple[]> {
  const r = await fetch('./data/ows.json');
  if (!r.ok) throw new Error('Failed to load Blackbook OWS');
  return (await r.json()) as OwsTuple[];
}

async function loadVocab(): Promise<VocabItem[]> {
  const r = await fetch('./data/vocab.json');
  if (!r.ok) throw new Error('Failed to load Vocab Vault');
  return (await r.json()) as VocabItem[];
}

import { speakText, stopSpeech } from '@/lib/naturalTts';
import { VoicePickerButton } from '@/components/VoicePickerButton';

function speakWord(word: string, rate = 0.92) {
  speakText(word, { key: `ows-${word}`, lang: 'en', mode: 'word', rate });
}

export function OwsPage() {
  const { owsProgress = {}, recordOwsReview } = useAppStore(
    useShallow((s) => ({ owsProgress: s.owsProgress, recordOwsReview: s.recordOwsReview })),
  );
  const [tab, setTab] = useState<'study' | 'vocab' | 'bank'>('study');
  const [cardIdx, setCardIdx] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [mostRepeatedFirst, setMostRepeatedFirst] = useState(() => {
    try {
      const saved = localStorage.getItem('cgl_ows_mrf');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('cgl_ows_mrf', mostRepeatedFirst ? '1' : '0');
    } catch {
      // ignore
    }
  }, [mostRepeatedFirst]);
  const bankSearchRef = useRef<HTMLInputElement>(null);

  // Stop any queued pronunciation immediately when leaving OWS
  useEffect(() => {
    return () => {
      stopSpeech();
    };
  }, []);

  // '/' jumps straight into Word Bank search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || tab !== 'bank') return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (bankSearchRef.current) {
        e.preventDefault();
        bankSearchRef.current.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tab]);
  const [speechRate, setSpeechRate] = useState<0.75 | 0.92>(0.92);
  const [bankQuery, setBankQuery] = useState('');
  const [bankLimit, setBankLimit] = useState(40);
  const [quizActive, setQuizActive] = useState(false);
  const [activeQuizDeck, setActiveQuizDeck] = useState<Array<{ item: OwsTuple; opts: string[]; ans: number }>>([]);
  const [sessionDeck, setSessionDeck] = useState<OwsTuple[]>([]);
  const [deckDone, setDeckDone] = useState(false);
  const [qIdx, setQIdx] = useState(0);
  const [qPick, setQPick] = useState<number | null>(null);
  const [qScore, setQScore] = useState(0);
  const isOnline = useOnlineStatus();
  const touchStartX = useRef<number | null>(null);

  // Vocab quiz state
  const [vocabCat, setVocabCat] = useState('All');
  const [vIdx, setVIdx] = useState(0);
  const [vPicked, setVPicked] = useState<number | null>(null);

  const { data: ows = [], isLoading: loadingOws } = useQuery({
    queryKey: ['bank-ows'],
    queryFn: loadOws,
    staleTime: Infinity,
  });

  const { data: vocab = [], isLoading: loadingVocab } = useQuery({
    queryKey: ['bank-vocab'],
    queryFn: loadVocab,
    enabled: tab === 'vocab',
    staleTime: Infinity,
  });

  const today = getIstDateStr();
  const dueCount = useMemo(
    () => Object.values(owsProgress).filter((r) => r?.due && r.due <= today).length,
    [owsProgress, today]
  );
  const memorizedCount = useMemo(
    () => Object.values(owsProgress).filter((r) => (r?.box ?? 0) >= 5).length,
    [owsProgress]
  );

  // Build study queue: due first, then new (optional Most Repeated First sort)
  const studyQueue = useMemo(() => {
    const due = ows.filter((w) => {
      const p = owsProgress[String(w[0])];
      return p?.due && p.due <= today;
    });
    const freshRaw = ows.filter((w) => !owsProgress[String(w[0])]);
    const fresh = mostRepeatedFirst
      ? [...freshRaw].sort((a, b) => (b[4] || 0) - (a[4] || 0)).slice(0, 25)
      : freshRaw.slice(0, 25);
    return due.length > 0 ? [...due, ...fresh] : fresh.length > 0 ? fresh : ows.slice(0, 25);
  }, [ows, owsProgress, today, mostRepeatedFirst]);

  // Snapshot flashcard deck so rating due cards never shrinks the array mid-session and skips cards
  useEffect(() => {
    if (ows.length === 0) return;
    if (sessionDeck.length === 0 || deckDone) {
      if (sessionDeck.length === 0) setSessionDeck(studyQueue);
    }
  }, [ows.length, studyQueue, sessionDeck.length, deckDone]);

  const activeDeck = sessionDeck.length > 0 ? sessionDeck : studyQueue;

  const buildQuizSnapshot = () => {
    if (ows.length < 4) return [];
    const base = activeDeck.slice(0, 10);
    return base.map((item, i) => {
      const distractors: string[] = [];
      let step = (i * 7 + 3) % ows.length;
      while (distractors.length < 3) {
        const cand = ows[step % ows.length][1];
        if (cand !== item[1] && !distractors.includes(cand)) distractors.push(cand);
        step += 5;
      }
      const rawOpts = [item[1], ...distractors];
      const shift = i % 4;
      const opts = rawOpts.map((_, oi) => rawOpts[(oi + shift) % 4]);
      return { item, opts, ans: opts.indexOf(item[1]) };
    });
  };

  const quizDeck = activeQuizDeck;

  // Keyboard shortcuts on Daily Study flashcards: Space flip, 1/2/3 rate
  useEffect(() => {
    if (tab !== 'study' || quizActive || deckDone || !activeDeck.length) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.code === 'Space') {
        e.preventDefault();
        setRevealed((v) => !v);
      } else if (revealed) {
        if (e.key === '1') rateCard('forgot');
        else if (e.key === '2') rateCard('hard');
        else if (e.key === '3') rateCard('good');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const currentCard = activeDeck[cardIdx];
  const currentBox = currentCard ? owsProgress[String(currentCard[0])]?.box ?? 1 : 1;

  const filteredBank = useMemo(() => {
    const q = bankQuery.trim().toLowerCase();
    if (!q) return ows;
    return ows.filter(
      (w) => w[1].toLowerCase().includes(q) || w[3].toLowerCase().includes(q)
    );
  }, [ows, bankQuery]);

  const filteredVocab = useMemo(() => {
    return vocabCat === 'All' ? vocab : vocab.filter((v) => v.cat === vocabCat);
  }, [vocab, vocabCat]);

  const curVocab = filteredVocab[vIdx % Math.max(1, filteredVocab.length)];
  const vocabOpts = useMemo(() => {
    if (!curVocab) return [];
    // Seeded FNV-1a Fisher-Yates shuffle so answer key isn't a predictable diagonal rotation
    const mapped = curVocab.opts.map((text, origIdx) => ({ text, isCorrect: origIdx === 0 }));
    const key = `${vIdx}:${curVocab.word ?? curVocab.opts[0] ?? ''}`;
    let h = 2166136261;
    for (let i = 0; i < key.length; i++) {
      h ^= key.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    for (let i = mapped.length - 1; i > 0; i--) {
      h = Math.imul(h ^ (h >>> 15), 2246822507);
      const j = (h >>> 0) % (i + 1);
      [mapped[i], mapped[j]] = [mapped[j], mapped[i]];
    }
    return mapped;
  }, [curVocab, vIdx]);

  function rateCard(rating: 'forgot' | 'hard' | 'good') {
    if (!currentCard) return;
    recordOwsReview(String(currentCard[0]), rating);
    setRevealed(false);
    if (cardIdx + 1 >= activeDeck.length) {
      setDeckDone(true);
    } else {
      setCardIdx((i) => i + 1);
    }
  }

  return (
    <div className="page-enter space-y-4 overflow-x-clip">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[24px] font-medium tracking-tight sm:text-[26px]">Blackbook OWS</h1>
            {!isOnline && (
              <span
                className="rounded-full border px-2 py-0.5 text-[11px] font-semibold"
                style={{
                  borderColor: 'var(--warning-border)',
                  backgroundColor: 'var(--warning-bg)',
                  color: 'var(--warning)',
                }}
                title="Reviews save locally and sync automatically when back online"
              >
                Offline · syncs later
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            One focused active-recall deck at a time.
          </p>
        </div>

        <SegmentedTabs
          ariaLabel="Blackbook OWS sections"
          value={tab}
          onChange={setTab}
          items={[
            { value: 'study', label: 'Daily Study' },
            { value: 'vocab', label: 'Vocab Vault' },
            { value: 'bank', label: 'Word Bank' },
          ]}
        />
      </div>

      {/* Unified Hairline 3-KPI Strip */}
      <div className="studio-card grid grid-cols-3 divide-x divide-[var(--border)] overflow-hidden">
        <div className="p-3.5 text-center sm:px-5 sm:text-left">
          <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            {dueCount > 0 ? 'Due today' : 'Today’s queue'}
          </div>
          <div className="font-display tabular-nums mt-1.5 text-[26px] font-medium leading-none">
            <CountUp value={dueCount > 0 ? dueCount : activeDeck.length} />
          </div>
        </div>
        <div className="p-3.5 text-center sm:px-5 sm:text-left">
          <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            Memorized
          </div>
          <div className="font-display tabular-nums mt-1.5 text-[26px] font-medium leading-none">
            <CountUp value={memorizedCount} />
          </div>
        </div>
        <div className="p-3.5 text-center sm:px-5 sm:text-left">
          <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            Word bank
          </div>
          <div className="font-display tabular-nums mt-1.5 text-[26px] font-medium leading-none">
            <CountUp value={ows.length} locale />
          </div>
        </div>
      </div>

      {/* DAILY STUDY FLASHCARD / 10-Q QUIZ */}
      {tab === 'study' && (
        <section
          data-spotlight
          className="tab-panel-enter studio-card studio-spotlight mx-auto max-w-[660px] space-y-5 overflow-hidden p-6 text-center sm:p-8"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setMostRepeatedFirst((v) => !v);
                setSessionDeck([]);
                setDeckDone(false);
                setRevealed(false);
                setCardIdx(0);
              }}
              aria-pressed={mostRepeatedFirst}
              title="Toggle flashcard deck order"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors hover:brightness-110 xl:min-h-[30px] xl:px-2.5"
              style={{
                borderColor: mostRepeatedFirst ? 'var(--accent)' : 'var(--border)',
                backgroundColor: mostRepeatedFirst ? 'var(--accent-bg)' : 'var(--bg)',
                color: mostRepeatedFirst ? 'var(--accent)' : 'var(--text-secondary)',
              }}
            >
              <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
              {mostRepeatedFirst ? 'Most Repeated First' : 'Book Order'}
            </button>
            <button
              type="button"
              onClick={() => {
                if (!quizActive) {
                  setActiveQuizDeck(buildQuizSnapshot());
                  setQuizActive(true);
                } else {
                  setQuizActive(false);
                }
                setQIdx(0);
                setQPick(null);
                setQScore(0);
              }}
              className="btn-subtle min-h-[36px] rounded-lg px-3 py-1 text-[11.5px] font-semibold xl:min-h-[30px]"
            >
              {quizActive ? 'Back to Flashcards' : '10-Q Quiz Mode'}
            </button>
          </div>

          {quizActive && quizDeck.length > 0 ? (
            qIdx >= quizDeck.length ? (
              <div className="space-y-3 py-4">
                <div className="text-2xl font-semibold tabular-nums">
                  {qScore} / {quizDeck.length}
                </div>
                <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                  OWS Quiz complete! Great active recall session.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setActiveQuizDeck(buildQuizSnapshot());
                    setQIdx(0);
                    setQPick(null);
                    setQScore(0);
                  }}
                  className="btn-cta rounded-xl px-5 py-2 text-xs font-semibold"
                >
                  Retry Quiz
                </button>
              </div>
            ) : (
              <div className="space-y-4 text-left">
                <div className="flex justify-between text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  <span>Q {qIdx + 1} / {quizDeck.length}</span>
                  <span>Score: {qScore}</span>
                </div>
                <p className="text-base font-semibold leading-relaxed sm:text-lg">
                  {quizDeck[qIdx].item[3]}
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {quizDeck[qIdx].opts.map((opt, oi) => {
                    const right = oi === quizDeck[qIdx].ans;
                    let border = 'var(--border)';
                    let bg = 'var(--bg)';
                    if (qPick !== null) {
                      if (right) { border = 'var(--success)'; bg = 'var(--success-bg)'; }
                      else if (qPick === oi) { border = 'var(--danger)'; bg = 'var(--danger-bg)'; }
                    }
                    return (
                      <button
                        key={opt}
                        type="button"
                        disabled={qPick !== null}
                        onClick={() => {
                          setQPick(oi);
                          if (right) setQScore((s) => s + 1);
                          recordOwsReview(String(quizDeck[qIdx].item[0]), right ? 'good' : 'forgot');
                        }}
                        className="rounded-xl border px-3.5 py-2.5 text-left text-sm font-medium"
                        style={{ borderColor: border, backgroundColor: bg }}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
                {qPick !== null && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => { setQIdx((i) => i + 1); setQPick(null); }}
                      className="btn-cta rounded-xl px-4 py-2 text-xs font-semibold"
                    >
                      {qIdx + 1 >= quizDeck.length ? 'Finish Quiz' : 'Next →'}
                    </button>
                  </div>
                )}
              </div>
            )
          ) : deckDone ? (
            <div className="space-y-3 py-6">
              <div className="text-xl font-semibold">Deck complete</div>
              <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                Reviewed all {activeDeck.length} words in this session.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSessionDeck(studyQueue);
                  setCardIdx(0);
                  setDeckDone(false);
                  setRevealed(false);
                }}
                className="btn-cta rounded-xl px-5 py-2 text-xs font-semibold"
              >
                Load Next Deck →
              </button>
            </div>
          ) : loadingOws || !currentCard ? (
            <div className="skeleton h-36" />
          ) : (
            <div
              className="space-y-5"
              onTouchStart={(e) => {
                touchStartX.current = e.touches[0]?.clientX ?? null;
              }}
              onTouchEnd={(e) => {
                if (touchStartX.current === null || !revealed) return;
                const dx = (e.changedTouches[0]?.clientX ?? touchStartX.current) - touchStartX.current;
                touchStartX.current = null;
                if (dx > 65) rateCard('good');
                else if (dx < -65) rateCard('forgot');
              }}
            >
              {/* Thin Flashcard Session Progress Bar */}
              <div className="h-1 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
                <div
                  className="h-full rounded-full transition-[width] duration-300"
                  style={{
                    width: `${Math.min(100, Math.round(((cardIdx + 1) / Math.max(1, activeDeck.length)) * 100))}%`,
                    backgroundColor: 'var(--accent)',
                  }}
                />
              </div>

              <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                <span className="tabular-nums">
                  {cardIdx + 1}/{activeDeck.length}
                  {dueCount > 0 ? ` (${dueCount} due)` : ' (new)'} · Repeated {currentCard[4]}× · {currentCard[2]}
                </span>
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1" aria-label={`Leitner Box ${currentBox} of 5`}>
                    {[1, 2, 3, 4, 5].map((b) => (
                      <span
                        key={b}
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: b <= currentBox ? 'var(--accent)' : 'var(--surface-2)' }}
                      />
                    ))}
                  </div>
                  <ReportQuestionButton
                    question={{
                      id: `ows_${currentCard[0]}`,
                      book: 'mock',
                      subject: 'English',
                      topic: 'Blackbook OWS',
                      q: currentCard[3],
                      opts: [currentCard[1]],
                      ans: 0,
                      sol: `${currentCard[1]} (${currentCard[2]})`,
                    }}
                    className="btn-subtle h-7 w-7 rounded-lg border"
                    iconClassName="h-3.5 w-3.5"
                    skipLabel="Next Card"
                    onSkipNext={() => {
                      setRevealed(false);
                      if (cardIdx + 1 >= activeDeck.length) setDeckDone(true);
                      else setCardIdx((i) => i + 1);
                    }}
                  />
                </div>
              </div>

              <div key={currentCard[0]} className="tab-panel-enter space-y-2 py-2">
                <p className="text-lg font-medium leading-relaxed sm:text-xl" style={{ textWrap: 'pretty' }}>
                  {currentCard[3]}
                </p>
              </div>

              {!revealed ? (
                <button
                  type="button"
                  onClick={() => setRevealed(true)}
                  className="btn-cta w-full rounded-xl py-3 text-sm font-semibold sm:w-auto sm:px-8"
                >
                  Reveal One Word
                </button>
              ) : (
                <div className="card-flip-in space-y-4">
                  <div
                    className="flex flex-col items-center gap-2 rounded-[14px] border p-4"
                    style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--accent-bg)' }}
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-2xl font-semibold tracking-tight">{currentCard[1]}</span>
                      <button
                        type="button"
                        onClick={() => speakWord(currentCard[1], speechRate)}
                        className="btn-subtle inline-flex h-8 w-8 items-center justify-center rounded-lg"
                        aria-label={`Pronounce ${currentCard[1]}`}
                      >
                        <Volume2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setSpeechRate((r) => (r === 0.92 ? 0.75 : 0.92))}
                        className="btn-subtle rounded-lg px-2 py-1 font-mono text-[11px] font-semibold"
                        title="Toggle pronunciation speed"
                      >
                        {speechRate === 0.75 ? '0.75×' : '1×'}
                      </button>
                      <VoicePickerButton lang="en" compact />
                    </div>
                    <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                      ({currentCard[2]})
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => rateCard('forgot')}
                      className="btn-subtle rounded-xl py-2.5 text-xs font-semibold"
                      style={{ color: 'var(--danger)' }}
                    >
                      Forgot
                    </button>
                    <button
                      type="button"
                      onClick={() => rateCard('hard')}
                      className="btn-subtle rounded-xl py-2.5 text-xs font-semibold"
                      style={{ color: 'var(--warning)' }}
                    >
                      Hard
                    </button>
                    <button
                      type="button"
                      onClick={() => rateCard('good')}
                      className="btn-cta rounded-xl py-2.5 text-xs font-semibold"
                    >
                      Knew It
                    </button>
                  </div>
                  <div className="text-[11px] lg:hidden" style={{ color: 'var(--text-muted)' }}>
                    Tip: swipe left (Forgot) or right (Knew It) on touch devices
                  </div>
                </div>
              )}
              <div
                className="hidden items-center justify-center gap-4 border-t pt-3 text-xs lg:flex"
                style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
              >
                <span className="inline-flex items-center gap-1.5"><kbd className="kbd-hint">Space</kbd> Reveal</span>
                <span className="inline-flex items-center gap-1.5"><kbd className="kbd-hint">1</kbd> Forgot</span>
                <span className="inline-flex items-center gap-1.5"><kbd className="kbd-hint">2</kbd> Hard</span>
                <span className="inline-flex items-center gap-1.5"><kbd className="kbd-hint">3</kbd> Knew it</span>
              </div>
            </div>
          )}
        </section>
      )}

      {/* VOCAB VAULT QUIZ */}
      {tab === 'vocab' && (
        <section className="tab-panel-enter studio-card mx-auto max-w-[660px] space-y-4 p-5 sm:p-6">
          <div className="flex flex-wrap gap-1.5">
            {['All', 'Idioms', 'Synonyms', 'Antonyms', 'Confusing'].map((c) => {
              const on = vocabCat === c;
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => { setVocabCat(c); setVIdx(0); setVPicked(null); }}
                  className="rounded-lg border px-2.5 py-1 text-xs font-semibold"
                  style={{
                    backgroundColor: on ? 'var(--cta-bg)' : 'var(--bg)',
                    color: on ? 'var(--cta-ink)' : 'var(--text-secondary)',
                    borderColor: on ? 'transparent' : 'var(--border)',
                  }}
                >
                  {c}
                </button>
              );
            })}
          </div>

          {loadingVocab || !curVocab ? (
            <div className="skeleton h-32" />
          ) : (
            <div className="space-y-4">
              <div>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold" style={{ color: 'var(--accent)' }}>{curVocab.cat}</span>
                  <div className="flex items-center gap-2">
                    <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {(vIdx % Math.max(1, filteredVocab.length)) + 1} / {filteredVocab.length}
                    </span>
                    <ReportQuestionButton
                      question={{
                        id: `vocab_${curVocab.cat}_${curVocab.word}`,
                        book: 'mock',
                        subject: 'English',
                        topic: `Vocab · ${curVocab.cat}`,
                        q: `${curVocab.word} — ${curVocab.meaning}`,
                        opts: curVocab.opts,
                        ans: 0,
                        sol: curVocab.ex || curVocab.cue || curVocab.meaning,
                      }}
                      className="btn-subtle h-7 w-7 rounded-lg border"
                      iconClassName="h-3.5 w-3.5"
                      skipLabel="Next Word"
                      onSkipNext={() => {
                        setVPicked(null);
                        setVIdx((i) => i + 1);
                      }}
                    />
                    <ReportedQuestionsPill />
                  </div>
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <h2 className="text-xl font-semibold">{curVocab.word}</h2>
                  <button
                    type="button"
                    onClick={() => speakWord(curVocab.word)}
                    className="btn-subtle inline-flex h-8 w-8 items-center justify-center rounded-lg"
                    aria-label={`Pronounce ${curVocab.word}`}
                  >
                    <Volume2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <VoicePickerButton lang="en" compact />
                </div>
              </div>

              <div className="space-y-2">
                {vocabOpts.map((opt, oi) => {
                  let border = 'var(--border)';
                  let bg = 'var(--bg)';
                  if (vPicked !== null) {
                    if (opt.isCorrect) { border = 'var(--success)'; bg = 'var(--success-bg)'; }
                    else if (vPicked === oi) { border = 'var(--danger)'; bg = 'var(--danger-bg)'; }
                  }
                  return (
                    <button
                      key={oi}
                      type="button"
                      disabled={vPicked !== null}
                      onClick={() => setVPicked(oi)}
                      className="w-full rounded-xl border px-3.5 py-2.5 text-left text-sm"
                      style={{ borderColor: border, backgroundColor: bg }}
                    >
                      {opt.text}
                    </button>
                  );
                })}
              </div>

              {vPicked !== null && (
                <div className="space-y-3 rounded-xl border p-3.5 text-xs leading-relaxed" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
                  <div><strong>Meaning:</strong> {curVocab.meaning}</div>
                  {curVocab.cue && <div><strong>Memory Cue:</strong> {curVocab.cue}</div>}
                  {curVocab.ex && <div style={{ color: 'var(--text-secondary)' }}>“{curVocab.ex}”</div>}
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => { setVPicked(null); setVIdx((i) => i + 1); }}
                      className="btn-cta rounded-lg px-3.5 py-1.5 text-xs font-semibold"
                    >
                      Next Word →
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* WORD BANK */}
      {tab === 'bank' && (
        <section className="tab-panel-enter studio-card overflow-hidden">
          <div className="space-y-2.5 border-b border-[var(--border)] p-4 sm:p-5">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
                style={{ color: 'var(--text-muted)' }}
                aria-hidden="true"
              />
              <input
                ref={bankSearchRef}
                type="search"
                aria-label="Search Blackbook OWS words"
                placeholder="Search word or meaning… (/)"
                value={bankQuery}
                onChange={(e) => { setBankQuery(e.target.value); setBankLimit(40); }}
                className="input-studio w-full py-2 pl-9 pr-3 text-base sm:max-w-sm sm:text-xs"
              />
            </div>
            <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Showing {Math.min(bankLimit, filteredBank.length).toLocaleString('en-IN')} of {filteredBank.length.toLocaleString('en-IN')} words
            </div>
          </div>
          <div className="grid-stagger divide-y divide-[var(--border)]">
            {filteredBank.length === 0 ? (
              <div className="px-4 py-12 text-center">
                <div
                  className="mx-auto mb-3 inline-flex h-11 w-11 items-center justify-center rounded-2xl border"
                  style={{ backgroundColor: 'var(--surface-2)', borderColor: 'var(--border)', color: 'var(--text-muted)' }}
                  aria-hidden="true"
                >
                  <Search className="h-5 w-5" />
                </div>
                <p className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
                  No words match &ldquo;{bankQuery}&rdquo;.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setBankQuery('');
                    setBankLimit(40);
                  }}
                  className="btn-subtle mt-3 rounded-lg px-3 py-1.5 text-xs font-semibold"
                >
                  Reset filters
                </button>
              </div>
            ) : filteredBank.slice(0, bankLimit).map((w) => (
              <div
                key={w[0]}
                className="flex items-start justify-between gap-3 px-4 py-3 text-xs transition-colors hover:bg-[var(--surface-hover)] sm:px-5"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13.5px] font-semibold">{w[1]}</span>
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{w[2]}</span>
                    <span
                      className="rounded px-1.5 py-0.5 text-[11px] font-semibold tabular-nums"
                      style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}
                    >
                      {w[4]}R
                    </span>
                  </div>
                  <div className="mt-0.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {w[3]}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => speakWord(w[1])}
                  className="btn-subtle inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                  aria-label={`Pronounce ${w[1]}`}
                >
                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
          {filteredBank.length > bankLimit && (
            <div className="border-t border-[var(--border)] p-4 sm:px-5">
              <button
                type="button"
                onClick={() => setBankLimit((l) => l + 40)}
                className="btn-subtle rounded-lg px-3.5 py-2 text-xs font-semibold"
              >
                Load 40 More ({(filteredBank.length - bankLimit).toLocaleString('en-IN')} left)
              </button>
            </div>
          )}
        </section>
      )}
      <ScrollTopButton />
    </div>
  );
}
