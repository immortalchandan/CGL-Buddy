import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Flame,
  Headphones,
  Pause,
  Play,
  ShieldAlert,
  Sparkles,
  Trophy,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { GS_SUBJECTS } from '@/lib/gsPlan';
import {
  type CommuteCue,
  GS_DAILY_MICRO_GOAL,
  type StealthDeckItem,
  buildCommuteQueue,
  findCrossAngleCard,
  isSwipeCard,
  isTwinCard,
} from '@/lib/gsStealthSrs';
import type { GsBlitzCard, GsV2Index } from '@/lib/gsV2Data';
import { speakText, stopSpeech, subscribeTts, getTtsState } from '@/lib/naturalTts';
import { VoicePickerButton } from '@/components/VoicePickerButton';

/* ============================================================================
 * 1) REELS FEED / 2-MIN RESCUE / CONFUSION PAIRS / RED-ONLY SPRINT MODAL
 * ============================================================================ */

interface ReelsFeedModalProps {
  title: string;
  subtitle?: string;
  initialDeck: StealthDeckItem[];
  v2Index: GsV2Index | null;
  lang: 'en' | 'hi';
  onChangeLang: (lang: 'en' | 'hi') => void;
  dailyCards: number;
  subjectFilter?: string;
  showSubjectChips?: boolean;
  onChangeSubjectFilter?: (slug: string) => void;
  onRecordResult: (payload: {
    episodeId: string;
    cardId: string;
    correct: boolean;
    ms: number;
    confident: boolean;
  }) => { trapTriggered: boolean; clearedTrap: boolean };
  onClose: () => void;
}

export function ReelsFeedModal({
  title,
  subtitle,
  initialDeck,
  v2Index,
  lang,
  onChangeLang,
  dailyCards,
  subjectFilter = 'all',
  showSubjectChips = false,
  onChangeSubjectFilter,
  onRecordResult,
  onClose,
}: ReelsFeedModalProps) {
  const [deck, setDeck] = useState<StealthDeckItem[]>(initialDeck);
  const [idx, setIdx] = useState(0);
  const [sure, setSure] = useState(false);
  const [answered, setAnswered] = useState<{
    correct: boolean;
    ms: number;
    trapTriggered: boolean;
    clearedTrap: boolean;
    explain: string;
    pickedLabel?: string;
    correctLabel?: string;
  } | null>(null);
  const [twinRound, setTwinRound] = useState(0);
  const [blitzIdx, setBlitzIdx] = useState(0);
  const [sessionRight, setSessionRight] = useState(0);
  const [sessionSeen, setSessionSeen] = useState(0);
  const [sessionTraps, setSessionTraps] = useState(0);
  const [reangledCount, setReangledCount] = useState(0);
  const [finished, setFinished] = useState(false);
  const [dragX, setDragX] = useState(0);

  const startedAtRef = useRef<number>(performance.now());
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const injectedKeysRef = useRef<Set<string>>(new Set());

  // Reset deck cleanly when subject filter changes
  useEffect(() => {
    setDeck(initialDeck);
    setIdx(0);
    setTwinRound(0);
    setBlitzIdx(0);
    setAnswered(null);
    setSure(false);
    setFinished(false);
    startedAtRef.current = performance.now();
  }, [initialDeck]);

  const item = deck[idx];
  const card = item?.card;
  const subjMeta = useMemo(
    () => GS_SUBJECTS.find((s) => s.id.replace(/_/g, '-') === item?.subjectSlug),
    [item?.subjectSlug]
  );

  const advance = () => {
    if (!item || !card) return;
    // Multi-round twin/blitz progression within same card before moving on
    if (isTwinCard(card) && twinRound + 1 < card.rounds.length && answered) {
      setTwinRound((r) => r + 1);
      setAnswered(null);
      setSure(false);
      startedAtRef.current = performance.now();
      return;
    }
    if (card.type === 'blitz' && blitzIdx + 1 < (card as GsBlitzCard).questions.length && answered) {
      setBlitzIdx((r) => r + 1);
      setAnswered(null);
      setSure(false);
      startedAtRef.current = performance.now();
      return;
    }
    if (idx + 1 >= deck.length) {
      setFinished(true);
      return;
    }
    setIdx((i) => i + 1);
    setTwinRound(0);
    setBlitzIdx(0);
    setAnswered(null);
    setSure(false);
    startedAtRef.current = performance.now();
  };

  const commitAnswer = (correct: boolean, explain: string, pickedLabel?: string, correctLabel?: string) => {
    if (answered || !item || !card) return;
    const ms = Math.max(250, Math.round(performance.now() - startedAtRef.current));
    const { trapTriggered, clearedTrap } = onRecordResult({
      episodeId: item.episodeId,
      cardId: card.id,
      correct,
      ms,
      confident: sure,
    });
    try {
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate(trapTriggered ? [18, 40, 22] : correct ? 10 : 25);
      }
    } catch {
      // ignore unsupported devices
    }
    setSessionSeen((s) => s + 1);
    if (correct) setSessionRight((s) => s + 1);
    if (trapTriggered) setSessionTraps((s) => s + 1);

    // Cross-card re-testing: when missed, silently inject a DIFFERENT card angle from the same episode 5 cards later!
    if (!correct) {
      const alt = findCrossAngleCard(v2Index, item.episodeId, card.id, card.type);
      const altKey = alt ? `${alt.episodeId}::${alt.card.id}` : '';
      if (alt && !injectedKeysRef.current.has(altKey)) {
        injectedKeysRef.current.add(altKey);
        setDeck((prev) => {
          const next = [...prev];
          const insertAt = Math.min(next.length, idx + 5);
          next.splice(insertAt, 0, alt);
          return next;
        });
        setReangledCount((c) => c + 1);
      }
    }

    setAnswered({ correct, ms, trapTriggered, clearedTrap, explain, pickedLabel, correctLabel });
  };

  // Keyboard navigation (Escape close, S toggle Sure, ArrowLeft/Right for Swipe, Enter/Space advance)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea') return;
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (finished || !card) return;
      if (e.key.toLowerCase() === 's' && !answered) {
        setSure((v) => !v);
        return;
      }
      if (answered && (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown' || e.key === 'ArrowRight')) {
        e.preventDefault();
        advance();
        return;
      }
      if (!answered && isSwipeCard(card)) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          commitAnswer(card.answer === false, lang === 'hi' ? card.punch_hi : card.punch_en);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          commitAnswer(card.answer === true, lang === 'hi' ? card.punch_hi : card.punch_en);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answered, card, finished, idx, twinRound, blitzIdx, sure, lang]);

  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    if (t) touchStartRef.current = { x: t.clientX, y: t.clientY };
  };
  const onTouchMove = (e: React.TouchEvent) => {
    if (!touchStartRef.current || !card || answered || !isSwipeCard(card)) return;
    const t = e.touches[0];
    if (!t) return;
    const dx = t.clientX - touchStartRef.current.x;
    const dy = t.clientY - touchStartRef.current.y;
    if (Math.abs(dx) > Math.abs(dy)) {
      setDragX(Math.max(-130, Math.min(130, dx)));
    }
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (!touchStartRef.current || !card) {
      setDragX(0);
      return;
    }
    const t = e.changedTouches[0];
    if (!t) {
      touchStartRef.current = null;
      setDragX(0);
      return;
    }
    const dx = t.clientX - touchStartRef.current.x;
    const dy = t.clientY - touchStartRef.current.y;
    touchStartRef.current = null;
    setDragX(0);
    if (answered && dy < -55 && Math.abs(dy) > Math.abs(dx)) {
      advance();
      return;
    }
    if (!answered && isSwipeCard(card) && Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy)) {
      const pickedFact = dx > 0;
      commitAnswer(card.answer === pickedFact, lang === 'hi' ? card.punch_hi : card.punch_en);
    }
  };
  const onTouchCancel = () => {
    touchStartRef.current = null;
    setDragX(0);
  };

  const goalPct = Math.min(100, Math.round((dailyCards / GS_DAILY_MICRO_GOAL) * 100));
  const goalMet = dailyCards >= GS_DAILY_MICRO_GOAL;

  const speedLabel = answered
    ? !answered.correct
      ? 'Re-angled in 5 cards'
      : answered.ms < 4000
        ? `Fast ${(answered.ms / 1000).toFixed(1)}s · pushed far`
        : answered.ms <= 7000
          ? `${(answered.ms / 1000).toFixed(1)}s · saved`
          : `Slow ${(answered.ms / 1000).toFixed(1)}s · back tomorrow`
    : null;

  return createPortal(
    <div
      className="modal-backdrop fixed inset-0 z-[96] flex items-end justify-center bg-black/80 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="sheet-panel flex h-[100dvh] w-full flex-col overflow-hidden sm:h-auto sm:max-h-[82dvh] sm:max-w-lg sm:rounded-2xl sm:border sm:shadow-2xl lg:min-h-[540px]"
        style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border)', color: 'var(--text)' }}
        onClick={(e) => e.stopPropagation()}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchCancel}
      >
        {/* Top Minimal Chrome */}
        <header
          className="shrink-0 border-b px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))]"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-[14.5px] font-semibold tracking-tight">{title}</h2>
                <span
                  className="shrink-0 rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums"
                  style={{
                    backgroundColor: goalMet ? 'var(--success-bg)' : 'var(--accent-bg)',
                    color: goalMet ? 'var(--success)' : 'var(--accent)',
                  }}
                >
                  {dailyCards}/{GS_DAILY_MICRO_GOAL} {goalMet ? '✓' : 'goal'}
                </span>
              </div>
              {subtitle && (
                <p className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {subtitle}
                </p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <div
                className="inline-flex rounded-lg border p-0.5 text-[11px] font-semibold"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
              >
                <button
                  type="button"
                  onClick={() => onChangeLang('en')}
                  className="rounded px-1.5 py-0.5"
                  style={{
                    backgroundColor: lang === 'en' ? 'var(--cta-bg)' : 'transparent',
                    color: lang === 'en' ? 'var(--cta-ink)' : 'var(--text-muted)',
                  }}
                >
                  EN
                </button>
                <button
                  type="button"
                  onClick={() => onChangeLang('hi')}
                  className="rounded px-1.5 py-0.5 transition-colors"
                  style={{
                    backgroundColor: lang === 'hi' ? 'var(--cta-bg)' : 'transparent',
                    color: lang === 'hi' ? 'var(--cta-ink)' : 'var(--text-muted)',
                  }}
                >
                  HI
                </button>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close feed"
                className="btn-ghost inline-flex h-8 w-8 items-center justify-center rounded-lg border"
                style={{ borderColor: 'var(--border)' }}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="mt-2.5 flex items-center gap-2">
            <div className="h-1 flex-1 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
              <div
                className="h-full rounded-full transition-[width] duration-300"
                style={{
                  width: `${Math.max(goalPct, Math.round(((idx + (answered ? 1 : 0)) / Math.max(1, deck.length)) * 100))}%`,
                  backgroundColor: goalMet ? 'var(--success)' : 'var(--accent)',
                }}
              />
            </div>
            <span className="font-mono text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
              {Math.min(idx + 1, deck.length)}/{deck.length}
            </span>
          </div>

          {showSubjectChips && onChangeSubjectFilter && (
            <div className="chip-scroll-fade mt-2.5 flex gap-1.5 overflow-x-auto pb-0.5 pr-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {[{ slug: 'all', name: 'All' }, ...GS_SUBJECTS.map((s) => ({ slug: s.id.replace(/_/g, '-'), name: s.name }))].map((s) => {
                const on = subjectFilter === s.slug;
                return (
                  <button
                    key={s.slug}
                    type="button"
                    onClick={() => onChangeSubjectFilter(s.slug)}
                    className="min-h-[28px] shrink-0 whitespace-nowrap rounded-full border px-2.5 text-[11px] font-semibold transition-colors"
                    style={{
                      borderColor: on ? 'var(--accent)' : 'var(--border)',
                      backgroundColor: on ? 'var(--accent-bg)' : 'transparent',
                      color: on ? 'var(--accent)' : 'var(--text-secondary)',
                    }}
                  >
                    {s.name}
                  </button>
                );
              })}
            </div>
          )}
        </header>

        {/* Body Stage */}
        <div className="flex flex-1 flex-col justify-center overflow-y-auto px-4 py-6 sm:px-6">
          {finished || !item || !card ? (
            <div className="my-auto space-y-4 py-6 text-center">
              <div
                className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl text-white"
                style={{ backgroundColor: 'var(--success)' }}
              >
                <Trophy className="h-7 w-7" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-xl font-semibold tracking-tight">Session Complete!</h3>
                <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Silent spaced repetition updated every card by your speed &amp; confidence.
                </p>
              </div>
              <div
                className="grid grid-cols-3 gap-2 rounded-xl border p-3.5"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
              >
                <div>
                  <div className="text-lg font-semibold tabular-nums" style={{ color: 'var(--success)' }}>
                    {sessionRight}/{sessionSeen}
                  </div>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Clean</div>
                </div>
                <div className="border-x" style={{ borderColor: 'var(--border)' }}>
                  <div className="text-lg font-semibold tabular-nums" style={{ color: sessionTraps > 0 ? 'var(--warning)' : 'var(--accent)' }}>
                    {sessionTraps}
                  </div>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>New Traps</div>
                </div>
                <div>
                  <div className="text-lg font-semibold tabular-nums">{reangledCount}</div>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Re-angled</div>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="btn-cta w-full rounded-xl py-2.5 text-xs font-semibold"
              >
                Done
              </button>
            </div>
          ) : (
            <div className="my-auto space-y-4">
              {/* Metadata Row + Hypercorrection "Sure" pill */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <span
                    className="rounded-full px-2 py-0.5 text-[11px] font-semibold text-white"
                    style={{ backgroundColor: subjMeta?.accent ?? 'var(--accent)' }}
                  >
                    {subjMeta?.name ?? item.subjectSlug}
                  </span>
                  {item.isReangle && (
                    <span
                      className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                      style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}
                    >
                      Re-angled
                    </span>
                  )}
                  {item.isTrap && (
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold"
                      style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
                    >
                      <Flame className="h-2.5 w-2.5" aria-hidden="true" /> Trap
                    </span>
                  )}
                  <span className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {item.chapterTitle}
                  </span>
                </div>

                {!answered && (
                  <button
                    type="button"
                    aria-pressed={sure}
                    onClick={() => setSure((v) => !v)}
                    title="Tag as Sure before answering — missing a Sure answer marks a Personal Trap"
                    className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border px-2.5 text-[11px] font-semibold transition-colors"
                    style={{
                      borderColor: sure ? 'var(--warning)' : 'var(--border)',
                      backgroundColor: sure ? 'var(--warning-bg)' : 'var(--surface)',
                      color: sure ? 'var(--warning)' : 'var(--text-secondary)',
                    }}
                  >
                    <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                    {sure ? 'Sure!' : 'Sure?'}
                  </button>
                )}
              </div>

              {/* CARD ENGINE: SWIPE (Myth vs Fact) */}
              {isSwipeCard(card) && (
                <div
                  className="space-y-5 rounded-2xl border p-5 text-center transition-colors"
                  style={{
                    borderColor: answered
                      ? answered.correct
                        ? 'var(--success)'
                        : 'var(--danger)'
                      : dragX > 30
                        ? 'var(--success)'
                        : dragX < -30
                          ? 'var(--danger)'
                          : 'var(--border-strong)',
                    backgroundColor: 'var(--surface)',
                    transform: dragX ? `translateX(${dragX}px) rotate(${dragX * 0.04}deg)` : undefined,
                  }}
                >
                  <div className="text-[11px] font-semibold uppercase tracking-widest" style={{ color: 'var(--text-muted)' }}>
                    {answered ? (answered.correct ? 'CORRECT' : 'MYTH BUSTED') : 'SWIPE ← MYTH · FACT →'}
                  </div>
                  <p className="mx-auto max-w-[34ch] text-[18px] font-semibold leading-snug tracking-tight sm:text-[20px]">
                    {lang === 'hi' ? card.statement_hi : card.statement_en}
                  </p>
                  <div className="grid grid-cols-2 gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={Boolean(answered)}
                      onClick={() => commitAnswer(card.answer === false, lang === 'hi' ? card.punch_hi : card.punch_en)}
                      className="flex h-12 items-center justify-center gap-1.5 rounded-xl border text-[13px] font-semibold transition-colors disabled:opacity-65"
                      style={{
                        borderColor: answered && card.answer === false ? 'var(--success)' : 'var(--danger-border)',
                        backgroundColor: answered && card.answer === false ? 'var(--success-bg)' : 'var(--danger-bg)',
                        color: answered && card.answer === false ? 'var(--success)' : 'var(--danger)',
                      }}
                    >
                      <XCircle className="h-4 w-4" aria-hidden="true" />
                      Myth
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(answered)}
                      onClick={() => commitAnswer(card.answer === true, lang === 'hi' ? card.punch_hi : card.punch_en)}
                      className="flex h-12 items-center justify-center gap-1.5 rounded-xl border text-[13px] font-semibold transition-colors disabled:opacity-65"
                      style={{
                        borderColor: answered && card.answer === true ? 'var(--success)' : 'var(--success-border)',
                        backgroundColor: answered && card.answer === true ? 'var(--success-bg)' : 'var(--success-bg)',
                        color: 'var(--success)',
                      }}
                    >
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      Fact
                    </button>
                  </div>
                </div>
              )}

              {/* CARD ENGINE: TWIN KILLER */}
              {isTwinCard(card) && (() => {
                const r = card.rounds[twinRound] ?? card.rounds[0];
                return (
                  <div
                    className="space-y-4 rounded-2xl border p-5 transition-colors"
                    style={{
                      borderColor: answered
                        ? answered.correct
                          ? 'var(--success)'
                          : 'var(--danger)'
                        : 'var(--border-strong)',
                      backgroundColor: 'var(--surface)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                      <span className="uppercase tracking-wider">{card.title}</span>
                      <span className="tabular-nums">{twinRound + 1}/{card.rounds.length}</span>
                    </div>
                    <p className="text-[17px] font-semibold leading-snug tracking-tight">{r.q}</p>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {([0, 1] as const).map((side) => {
                        const lbl = side === 0 ? r.left : r.right;
                        const isRightOpt = side === r.ans;
                        return (
                          <button
                            key={side}
                            type="button"
                            disabled={Boolean(answered)}
                            onClick={() => commitAnswer(side === r.ans, r.why, lbl, r.ans === 0 ? r.left : r.right)}
                            className="flex min-h-[54px] items-center justify-center rounded-xl border px-3 py-3 text-center text-[13.5px] font-semibold transition-colors hover:border-[var(--accent)] disabled:cursor-default"
                            style={{
                              borderColor: answered
                                ? isRightOpt
                                  ? 'var(--success)'
                                  : answered.pickedLabel === lbl
                                    ? 'var(--danger)'
                                    : 'var(--border)'
                                : 'var(--border)',
                              backgroundColor: answered
                                ? isRightOpt
                                  ? 'var(--success-bg)'
                                  : answered.pickedLabel === lbl
                                    ? 'var(--danger-bg)'
                                    : 'var(--surface-2)'
                                : 'var(--surface-2)',
                              color: answered
                                ? isRightOpt
                                  ? 'var(--success)'
                                  : answered.pickedLabel === lbl
                                    ? 'var(--danger)'
                                    : 'var(--text-muted)'
                                : 'var(--text)',
                            }}
                          >
                            {lbl}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* CARD ENGINE: BLITZ MCQ */}
              {card.type === 'blitz' && (() => {
                const bc = card as GsBlitzCard;
                const q = bc.questions[blitzIdx] ?? bc.questions[0];
                return (
                  <div className="space-y-3 rounded-2xl border p-5" style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--surface)' }}>
                    <div className="flex items-center justify-between text-[11px] font-semibold" style={{ color: 'var(--warning)' }}>
                      <span className="inline-flex items-center gap-1 uppercase tracking-wider">
                        <Zap className="h-3 w-3" aria-hidden="true" /> Blitz
                      </span>
                      <span className="tabular-nums">{blitzIdx + 1}/{bc.questions.length}</span>
                    </div>
                    <p className="text-[16px] font-semibold leading-snug">{q.q}</p>
                    <div className="space-y-2">
                      {q.opts.map((opt, oi) => {
                        const isRightOpt = oi === q.ans;
                        return (
                          <button
                            key={oi}
                            type="button"
                            disabled={Boolean(answered)}
                            onClick={() =>
                              commitAnswer(oi === q.ans, `Answer: ${q.opts[q.ans]}`, opt, q.opts[q.ans])
                            }
                            className="w-full rounded-xl border px-3.5 py-2.5 text-left text-[13px] font-semibold transition-colors hover:border-[var(--accent)]"
                            style={{
                              borderColor: answered
                                ? isRightOpt
                                  ? 'var(--success)'
                                  : answered.pickedLabel === opt
                                    ? 'var(--danger)'
                                    : 'var(--border)'
                                : 'var(--border)',
                              backgroundColor: answered
                                ? isRightOpt
                                  ? 'var(--success-bg)'
                                  : answered.pickedLabel === opt
                                    ? 'var(--danger-bg)'
                                    : 'var(--surface-2)'
                                : 'var(--surface-2)',
                            }}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* Instant Punchline + Silent SRS Feedback */}
              {answered && (
                <div
                  className="space-y-2 rounded-xl border p-3.5 text-[12.5px] leading-relaxed"
                  style={{
                    borderColor: answered.trapTriggered
                      ? 'var(--warning)'
                      : answered.correct
                        ? 'var(--success-border)'
                        : 'var(--danger)',
                    backgroundColor: answered.trapTriggered
                      ? 'var(--warning-bg)'
                      : answered.correct
                        ? 'var(--success-bg)'
                        : 'var(--danger-bg)',
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold">
                    <span style={{ color: answered.trapTriggered ? 'var(--warning)' : answered.correct ? 'var(--success)' : 'var(--danger)' }}>
                      {answered.trapTriggered
                        ? '⚡ Hypercorrection: Personal Trap tagged!'
                        : answered.clearedTrap
                          ? 'Trap neutralized!'
                          : answered.correct
                            ? 'Locked in!'
                            : 'Missed — re-testing another angle soon'}
                    </span>
                    <span className="font-mono opacity-80">{speedLabel}</span>
                  </div>
                  <p style={{ color: 'var(--text)' }}>{answered.explain}</p>
                  {!answered.correct && item.mnemonic && (
                    <div
                      className="mt-2 border-t pt-2 text-[11.5px] leading-relaxed"
                      style={{ borderColor: 'var(--warning-border)', color: 'var(--text)' }}
                    >
                      <span className="font-semibold" style={{ color: 'var(--warning)' }}>Memory Peg · </span>
                      {item.mnemonic}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom Action Footer */}
        {!finished && item && card && (
          <footer
            className="flex shrink-0 items-center justify-between gap-2 border-t px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
            style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
          >
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {answered ? 'Swipe up or tap Next' : 'Speed tracked automatically'}
            </span>
            <button
              type="button"
              onClick={
                answered
                  ? advance
                  : () => {
                      if (idx + 1 >= deck.length) {
                        setFinished(true);
                        return;
                      }
                      setIdx((i) => i + 1);
                      setTwinRound(0);
                      setBlitzIdx(0);
                      setAnswered(null);
                      setSure(false);
                      startedAtRef.current = performance.now();
                    }
              }
              className={answered ? 'btn-cta inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold' : 'btn-subtle inline-flex h-9 items-center gap-1 rounded-xl px-3 text-xs font-semibold'}
            >
              {answered ? (
                <>
                  {idx + 1 >= deck.length &&
                  !(isTwinCard(card) && twinRound + 1 < card.rounds.length) &&
                  !(card.type === 'blitz' && blitzIdx + 1 < (card as GsBlitzCard).questions.length)
                    ? 'Finish'
                    : 'Next'}{' '}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </>
              ) : idx + 1 >= deck.length ? (
                'Finish'
              ) : (
                'Skip'
              )}
            </button>
          </footer>
        )}
      </div>
    </div>,
    document.body
  );
}

/* ============================================================================
 * 2) 60-SECOND COMMUTE CALL-AND-RESPONSE AUDIO MODE (320 Cheat Sheet Notes)
 * ============================================================================ */

interface CommuteAudioModalProps {
  v2Index: GsV2Index | null;
  lang: 'en' | 'hi';
  onClose: () => void;
}

type AudioPhase = 'idle' | 'prompt' | 'pause' | 'answer';

export function CommuteAudioModal({ v2Index, lang, onClose }: CommuteAudioModalProps) {
  const [subjectSlug, setSubjectSlug] = useState('all');
  const queue = useMemo<CommuteCue[]>(() => buildCommuteQueue(v2Index, subjectSlug), [v2Index, subjectSlug]);
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [phase, setPhase] = useState<AudioPhase>('idle');
  const [pauseLeftMs, setPauseLeftMs] = useState(2000);
  const [revealed, setRevealed] = useState(false);
  const [ttsSpeaking, setTtsSpeaking] = useState(false);

  useEffect(() => {
    setTtsSpeaking(getTtsState().speaking);
    return subscribeTts(() => setTtsSpeaking(getTtsState().speaking));
  }, []);

  const phaseRef = useRef<AudioPhase>('idle');
  const playingRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const pauseTickRef = useRef<number | null>(null);
  const pollRef = useRef<number | null>(null);
  const pollAnsRef = useRef<number | null>(null);
  const unsubRef = useRef<(() => void) | null>(null);

  const clearTimers = () => {
    if (timerRef.current) { window.clearTimeout(timerRef.current); timerRef.current = null; }
    if (pauseTickRef.current) { window.clearInterval(pauseTickRef.current); pauseTickRef.current = null; }
    if (pollRef.current) { window.clearInterval(pollRef.current); pollRef.current = null; }
    if (pollAnsRef.current) { window.clearInterval(pollAnsRef.current); pollAnsRef.current = null; }
    if (unsubRef.current) { unsubRef.current(); unsubRef.current = null; }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === ' ' && (e.target as HTMLElement | null)?.tagName?.toLowerCase() !== 'button') {
        e.preventDefault();
        togglePlay();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, idx, onClose]);

  useEffect(() => {
    return () => {
      playingRef.current = false;
      clearTimers();
      stopSpeech();
    };
  }, []);

  useEffect(() => {
    setIdx(0);
    setRevealed(false);
    setPhase('idle');
    phaseRef.current = 'idle';
    setPlaying(false);
    playingRef.current = false;
    clearTimers();
    stopSpeech();
  }, [subjectSlug]);

  const cue = queue[idx];

  const startStep = (targetIdx: number) => {
    const c = queue[targetIdx];
    if (!c) return;
    clearTimers();
    setRevealed(false);
    setPauseLeftMs(2000);
    setPhase('prompt');
    phaseRef.current = 'prompt';

    speakText(`${c.prompt}.`, { key: `commute-p-${c.id}`, lang, mode: 'prose' });

    // Watch TTS end to enter the 2.0-second silent active-recall pause!
    let sawSpeaking = false;
    pollRef.current = window.setInterval(() => {
      if (!playingRef.current || phaseRef.current !== 'prompt') {
        if (pollRef.current) { window.clearInterval(pollRef.current); pollRef.current = null; }
        return;
      }
      const st = getTtsState();
      if (st.speaking) sawSpeaking = true;
      if (sawSpeaking && !st.speaking) {
        if (pollRef.current) { window.clearInterval(pollRef.current); pollRef.current = null; }
        // Enter 2.0s silent recall pause!
        setPhase('pause');
        phaseRef.current = 'pause';
        const pauseEnd = Date.now() + 2000;
        pauseTickRef.current = window.setInterval(() => {
          const rem = Math.max(0, pauseEnd - Date.now());
          setPauseLeftMs(rem);
          if (rem <= 0) {
            clearTimers();
            if (!playingRef.current) return;
            setRevealed(true);
            setPhase('answer');
            phaseRef.current = 'answer';
            speakText(c.answer, { key: `commute-a-${c.id}`, lang, mode: 'prose' });

            let sawAns = false;
            pollAnsRef.current = window.setInterval(() => {
              if (!playingRef.current || phaseRef.current !== 'answer') {
                if (pollAnsRef.current) { window.clearInterval(pollAnsRef.current); pollAnsRef.current = null; }
                return;
              }
              const ast = getTtsState();
              if (ast.speaking) sawAns = true;
              if (sawAns && !ast.speaking) {
                if (pollAnsRef.current) { window.clearInterval(pollAnsRef.current); pollAnsRef.current = null; }
                timerRef.current = window.setTimeout(() => {
                  if (!playingRef.current) return;
                  const nextI = (targetIdx + 1) % Math.max(1, queue.length);
                  setIdx(nextI);
                  startStep(nextI);
                }, 700);
              }
            }, 150);
          }
        }, 80);
      }
    }, 140);

    // Also subscribe briefly so if browser TTS never starts (silent fallback), pause still progresses after 2.2s
    unsubRef.current = subscribeTts(() => {
      if (getTtsState().speaking) sawSpeaking = true;
    });
    timerRef.current = window.setTimeout(() => {
      if (unsubRef.current) { unsubRef.current(); unsubRef.current = null; }
      if (!sawSpeaking && playingRef.current && phaseRef.current === 'prompt') {
        sawSpeaking = true;
      }
    }, 2200);
  };

  const togglePlay = () => {
    if (playing) {
      playingRef.current = false;
      setPlaying(false);
      clearTimers();
      stopSpeech();
      setPhase('idle');
      phaseRef.current = 'idle';
      return;
    }
    playingRef.current = true;
    setPlaying(true);
    startStep(idx);
  };

  const jumpTo = (nextI: number) => {
    clearTimers();
    stopSpeech();
    const bounded = (nextI + queue.length) % Math.max(1, queue.length);
    setIdx(bounded);
    setRevealed(false);
    setPauseLeftMs(2000);
    if (playingRef.current) startStep(bounded);
  };

  return createPortal(
    <div
      className="modal-backdrop fixed inset-0 z-[96] flex items-end justify-center bg-black/80 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Commute Audio Mode"
      onClick={onClose}
    >
      <div
        className="sheet-panel flex h-[100dvh] w-full flex-col overflow-hidden sm:h-auto sm:max-h-[86dvh] sm:max-w-lg sm:rounded-2xl sm:border sm:shadow-2xl"
        style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border)', color: 'var(--text)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <header
          className="shrink-0 border-b px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))]"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Headphones className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
              <div className="min-w-0">
                <h2 className="truncate text-[14.5px] font-semibold">Commute Audio</h2>
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Prompt → 2s silent recall → Answer · {queue.length} notes
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <VoicePickerButton lang={lang} compact />
              <button
                type="button"
                onClick={onClose}
                aria-label="Close commute audio"
                className="btn-ghost inline-flex h-8 w-8 items-center justify-center rounded-lg border"
                style={{ borderColor: 'var(--border)' }}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="mt-2.5 flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {[{ slug: 'all', name: 'All' }, ...GS_SUBJECTS.map((s) => ({ slug: s.id.replace(/_/g, '-'), name: s.name }))].map((s) => {
              const on = subjectSlug === s.slug;
              return (
                <button
                  key={s.slug}
                  type="button"
                  onClick={() => setSubjectSlug(s.slug)}
                  className="min-h-[28px] shrink-0 whitespace-nowrap rounded-full border px-2.5 text-[11px] font-semibold transition-colors"
                  style={{
                    borderColor: on ? 'var(--accent)' : 'var(--border)',
                    backgroundColor: on ? 'var(--accent-bg)' : 'transparent',
                    color: on ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  {s.name}
                </button>
              );
            })}
          </div>
        </header>

        <div className="flex flex-1 flex-col items-center justify-center gap-5 px-5 py-8 text-center">
          {cue ? (
            <>
              <div className="text-[11px] font-medium" style={{ color: 'var(--accent)' }}>
                {cue.chapterTitle} · {idx + 1}/{queue.length}
              </div>
              <h3 className="max-w-[28ch] text-[20px] font-semibold leading-snug tracking-tight sm:text-[22px]">
                {cue.prompt}
              </h3>

              {/* 2-second silent recall pause bar */}
              <div className="w-full max-w-xs space-y-1.5">
                <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
                  <div
                    className="h-full rounded-full transition-[width] duration-100"
                    style={{
                      width:
                        phase === 'pause'
                          ? `${Math.round(((2000 - pauseLeftMs) / 2000) * 100)}%`
                          : phase === 'answer' || revealed
                            ? '100%'
                            : '0%',
                      backgroundColor: phase === 'pause' ? 'var(--warning)' : 'var(--success)',
                    }}
                  />
                </div>
                <div className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  {phase === 'pause'
                    ? `Recall silently… ${(pauseLeftMs / 1000).toFixed(1)}s`
                    : phase === 'prompt'
                      ? 'Listening to prompt…'
                      : phase === 'answer'
                        ? 'Speaking answer…'
                        : revealed
                          ? 'Answer shown'
                          : 'Tap Play for hands-free call & response'}
                </div>
              </div>

              {revealed ? (
                <div
                  className="w-full max-w-md rounded-2xl border p-4 text-left text-[13.5px] leading-relaxed"
                  style={{ borderColor: 'var(--success-border)', backgroundColor: 'var(--surface)', color: 'var(--text)' }}
                >
                  {cue.answer}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setRevealed(true)}
                  className="btn-subtle inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  Peek Answer
                </button>
              )}
            </>
          ) : (
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>No cheat sheet notes found.</p>
          )}
        </div>

        <footer
          className="flex shrink-0 items-center justify-center gap-3 border-t px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          <button
            type="button"
            onClick={() => jumpTo(idx - 1)}
            aria-label="Previous note"
            className="btn-subtle inline-flex h-11 w-11 items-center justify-center rounded-full"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={togglePlay}
            aria-label={playing ? 'Pause commute audio' : 'Start commute audio'}
            className="btn-cta relative inline-flex h-14 w-14 items-center justify-center rounded-full shadow-lg"
          >
            {playing && ttsSpeaking && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 animate-ping rounded-full opacity-35"
                style={{ backgroundColor: 'var(--accent)' }}
              />
            )}
            {playing ? <Pause className="relative h-5 w-5 fill-current" aria-hidden="true" /> : <Play className="relative ml-0.5 h-5 w-5 fill-current" aria-hidden="true" />}
          </button>
          <button
            type="button"
            onClick={() => jumpTo(idx + 1)}
            aria-label="Next note"
            className="btn-subtle inline-flex h-11 w-11 items-center justify-center rounded-full"
          >
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </footer>
      </div>
    </div>,
    document.body
  );
}
