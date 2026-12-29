import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Headphones,
  Layers,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Square,
  Trophy,
  X,
  XCircle,
} from 'lucide-react';
import { GS_SUBJECT_BY_ID, type GsChapterDef } from '@/lib/gsPlan';
import type { GsChapterStoryBundle, GsClozeCard } from '@/lib/gsStoryData';

type StudyTab = 'story' | 'cloze' | 'traps' | 'quiz';

const TAB_ORDER: StudyTab[] = ['story', 'cloze', 'traps', 'quiz'];

interface GsStoryModalProps {
  chapter: GsChapterDef;
  bundle: GsChapterStoryBundle;
  isDone: boolean;
  bestQuizScore?: number;
  initialTab?: StudyTab;
  onMarkDone: () => void;
  onRecordQuizScore: (scorePct: number) => void;
  onLaunchPyqs: () => void;
  onClose: () => void;
}

function normAnswer(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function isClozeMatch(input: string, expected: string): boolean {
  const a = normAnswer(input);
  const b = normAnswer(expected);
  if (!a) return false;
  if (a === b) return true;
  // Allow concise surnames / key phrases (e.g., "Ambedkar" for "Dr. B.R. Ambedkar", "Cabinet Mission" for "Cabinet Mission Plan")
  if (a.length >= 4 && b.includes(a)) return true;
  return false;
}

function splitClozeParts(template: string): Array<{ type: 'text'; value: string } | { type: 'blank'; index: number }> {
  const parts: Array<{ type: 'text'; value: string } | { type: 'blank'; index: number }> = [];
  const rx = /\{\{(\d+)\}\}/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(template)) !== null) {
    if (m.index > last) parts.push({ type: 'text', value: template.slice(last, m.index) });
    parts.push({ type: 'blank', index: Number(m[1]) });
    last = m.index + m[0].length;
  }
  if (last < template.length) parts.push({ type: 'text', value: template.slice(last) });
  return parts;
}

function diffStyle(diff: 'easy' | 'medium' | 'hard'): { bg: string; fg: string; label: string } {
  if (diff === 'easy') return { bg: 'var(--success-bg)', fg: 'var(--success)', label: 'Easy' };
  if (diff === 'hard') return { bg: 'var(--danger-bg)', fg: 'var(--danger)', label: 'Hard' };
  return { bg: 'var(--warning-bg)', fg: 'var(--warning)', label: 'Medium' };
}

export function GsStoryModal({
  chapter,
  bundle,
  isDone,
  bestQuizScore,
  initialTab = 'story',
  onMarkDone,
  onRecordQuizScore,
  onLaunchPyqs,
  onClose,
}: GsStoryModalProps) {
  const subj = GS_SUBJECT_BY_ID[chapter.subjectId];
  const mod = bundle.story_module;
  const quizzes = bundle.quizzes ?? [];
  const clozeCards = mod.cloze_cards ?? [];
  const traps = mod.exam_traps ?? [];

  const [tab, setTab] = useState<StudyTab>(initialTab);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  // Audio briefing (Web Speech API)
  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const [speechState, setSpeechState] = useState<'idle' | 'playing' | 'paused'>('idle');
  const [speechRate, setSpeechRate] = useState<number>(1.0);

  // Cloze state
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [typeMode, setTypeMode] = useState<boolean>(false);
  const [typed, setTyped] = useState<Record<string, string>>({});

  // Quiz state
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [quizSaved, setQuizSaved] = useState<boolean>(false);

  const stopSpeech = () => {
    try {
      if (canSpeak) window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
    setSpeechState('idle');
  };

  useEffect(() => {
    return () => stopSpeech();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
  }, [tab]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (e.key === 'Escape') {
        stopSpeech();
        onClose();
      } else if (tag !== 'input' && tag !== 'textarea' && e.key === 'ArrowRight') {
        const idx = TAB_ORDER.indexOf(tab);
        if (idx >= 0 && idx < TAB_ORDER.length - 1) setTab(TAB_ORDER[idx + 1]);
      } else if (tag !== 'input' && tag !== 'textarea' && e.key === 'ArrowLeft') {
        const idx = TAB_ORDER.indexOf(tab);
        if (idx > 0) setTab(TAB_ORDER[idx - 1]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, onClose]);

  const startOrToggleSpeech = () => {
    if (!canSpeak) return;
    if (speechState === 'playing') {
      try {
        window.speechSynthesis.pause();
        setSpeechState('paused');
      } catch {
        stopSpeech();
      }
      return;
    }
    if (speechState === 'paused') {
      try {
        window.speechSynthesis.resume();
        setSpeechState('playing');
      } catch {
        stopSpeech();
      }
      return;
    }
    stopSpeech();
    const utter = new SpeechSynthesisUtterance(mod.audio_script);
    utter.rate = speechRate;
    utter.lang = 'en-IN';
    const voices = window.speechSynthesis.getVoices();
    const pick =
      voices.find((v) => /en[-_]IN/i.test(v.lang)) ??
      voices.find((v) => /en[-_]GB/i.test(v.lang)) ??
      voices.find((v) => /en/i.test(v.lang));
    if (pick) utter.voice = pick;
    utter.onend = () => setSpeechState('idle');
    utter.onerror = () => setSpeechState('idle');
    setSpeechState('playing');
    window.speechSynthesis.speak(utter);
  };

  const totalBlanks = useMemo(
    () => clozeCards.reduce((sum, c) => sum + c.answers.length, 0),
    [clozeCards]
  );
  const revealedCount = useMemo(() => {
    let n = 0;
    for (const c of clozeCards) {
      c.answers.forEach((ans, i) => {
        const k = `${c.id}:${i}`;
        if (revealed[k] || (typeMode && isClozeMatch(typed[k] ?? '', ans))) n++;
      });
    }
    return n;
  }, [clozeCards, revealed, typeMode, typed]);

  const answeredCount = Object.keys(answers).length;
  const correctCount = quizzes.reduce(
    (sum, q) => sum + (answers[q.id] === q.correct_index ? 1 : 0),
    0
  );
  const allAnswered = quizzes.length > 0 && answeredCount >= quizzes.length;
  const scorePct = quizzes.length > 0 ? Math.round((correctCount / quizzes.length) * 100) : 0;

  useEffect(() => {
    if (allAnswered && !quizSaved) {
      setQuizSaved(true);
      onRecordQuizScore(scorePct);
    }
  }, [allAnswered, quizSaved, onRecordQuizScore, scorePct]);

  const toggleAllBlanks = (open: boolean) => {
    if (!open) {
      setRevealed({});
      setTyped({});
      return;
    }
    const next: Record<string, boolean> = {};
    for (const c of clozeCards) {
      c.answers.forEach((_, i) => {
        next[`${c.id}:${i}`] = true;
      });
    }
    setRevealed(next);
  };

  const retryQuiz = () => {
    setAnswers({});
    setQuizSaved(false);
    bodyRef.current?.scrollTo({ top: 0 });
  };

  const curIdx = TAB_ORDER.indexOf(tab);
  const nextTab = curIdx < TAB_ORDER.length - 1 ? TAB_ORDER[curIdx + 1] : null;
  const nextTabLabel: Record<StudyTab, string> = {
    story: 'Story',
    cloze: `Cloze (${clozeCards.length})`,
    traps: `Traps (${traps.length})`,
    quiz: `Quiz (${quizzes.length})`,
  };

  const renderClozeCard = (card: GsClozeCard, idx: number) => {
    const parts = splitClozeParts(card.template);
    return (
      <div
        key={card.id}
        className="rounded-xl border p-3.5 sm:p-4"
        style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <span
            className="rounded-full px-2 py-0.5 text-[10px] font-bold"
            style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}
          >
            Card {idx + 1} / {clozeCards.length}
          </span>
          <button
            type="button"
            onClick={() => {
              const allOpen = card.answers.every((_, i) => revealed[`${card.id}:${i}`]);
              setRevealed((prev) => {
                const next = { ...prev };
                card.answers.forEach((_, i) => {
                  next[`${card.id}:${i}`] = !allOpen;
                });
                return next;
              });
            }}
            className="inline-flex items-center gap-1 text-[11px] font-semibold"
            style={{ color: 'var(--text-muted)' }}
          >
            {card.answers.every((_, i) => revealed[`${card.id}:${i}`]) ? (
              <>
                <EyeOff className="h-3 w-3" aria-hidden="true" /> Hide
              </>
            ) : (
              <>
                <Eye className="h-3 w-3" aria-hidden="true" /> Reveal
              </>
            )}
          </button>
        </div>
        <p className="text-[13.5px] leading-relaxed sm:text-[14px]">
          {parts.map((p, pIdx) => {
            if (p.type === 'text') return <span key={pIdx}>{p.value}</span>;
            const k = `${card.id}:${p.index}`;
            const expected = card.answers[p.index] ?? '';
            const isOpen = Boolean(revealed[k]);
            if (typeMode && !isOpen) {
              const val = typed[k] ?? '';
              const matched = isClozeMatch(val, expected);
              return (
                <span key={pIdx} className="mx-1 inline-flex items-center gap-1 align-middle">
                  <input
                    type="text"
                    value={val}
                    onChange={(e) => setTyped((prev) => ({ ...prev, [k]: e.target.value }))}
                    placeholder="???"
                    aria-label={`Blank ${p.index + 1}`}
                    className="w-28 rounded-md border px-2 py-0.5 text-[12.5px] font-semibold outline-none sm:w-36"
                    style={{
                      borderColor: matched ? 'var(--success)' : val.trim() ? 'var(--warning)' : 'var(--accent)',
                      backgroundColor: matched ? 'var(--success-bg)' : 'var(--surface-2)',
                      color: matched ? 'var(--success)' : 'var(--text)',
                    }}
                  />
                  {!matched && (
                    <button
                      type="button"
                      onClick={() => setRevealed((prev) => ({ ...prev, [k]: true }))}
                      title="Peek answer"
                      aria-label="Peek answer"
                      className="rounded px-1 py-0.5 text-[10px] font-bold"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      ?
                    </button>
                  )}
                </span>
              );
            }
            return (
              <button
                key={pIdx}
                type="button"
                onClick={() => setRevealed((prev) => ({ ...prev, [k]: !prev[k] }))}
                className="mx-0.5 inline-flex items-center rounded-md border px-2 py-0.5 align-baseline text-[13px] font-bold transition-colors"
                style={{
                  borderColor: isOpen ? 'var(--success-border)' : 'var(--accent)',
                  backgroundColor: isOpen ? 'var(--success-bg)' : 'var(--accent-bg)',
                  color: isOpen ? 'var(--success)' : 'var(--accent)',
                }}
              >
                {isOpen ? expected : 'tap to reveal'}
              </button>
            );
          })}
        </p>
      </div>
    );
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[95] flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`${chapter.title} — Story & Quiz`}
      onClick={() => {
        stopSpeech();
        onClose();
      }}
    >
      <div
        className="flex h-[100dvh] w-full flex-col overflow-hidden sm:h-auto sm:max-h-[90vh] sm:max-w-3xl sm:rounded-2xl sm:border sm:shadow-2xl"
        style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border)', color: 'var(--text)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Studio Header */}
        <header
          className="shrink-0 border-b px-3.5 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-5"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          <div className="flex items-start justify-between gap-2.5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                <span
                  className="rounded-full px-2 py-0.5 text-[10px] font-bold text-white"
                  style={{ backgroundColor: subj.accent }}
                >
                  {subj.name}
                </span>
                <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  Ch {String(chapter.chapterNo).padStart(2, '0')} · pp. {bundle.page_start}–{bundle.page_end} · {bundle.est_read_mins} min
                </span>
                {typeof bestQuizScore === 'number' && bestQuizScore > 0 && (
                  <span
                    className="tabular-nums rounded-full px-2 py-0.5 text-[10px] font-bold"
                    style={{
                      backgroundColor: bestQuizScore >= 60 ? 'var(--success-bg)' : 'var(--warning-bg)',
                      color: bestQuizScore >= 60 ? 'var(--success)' : 'var(--warning)',
                    }}
                  >
                    Best {bestQuizScore}%
                  </span>
                )}
              </div>
              <h2 className="mt-1 truncate text-[16px] font-bold tracking-tight sm:text-[18px]">
                {chapter.title}
              </h2>
            </div>

            <button
              type="button"
              onClick={() => {
                stopSpeech();
                onClose();
              }}
              aria-label="Close study module"
              className="btn-ghost inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border"
              style={{ borderColor: 'var(--border)' }}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* 4-Tab Learning Loop */}
          <nav
            className="mt-3 grid grid-cols-4 gap-1 rounded-xl border p-1"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
            aria-label="Study mode"
          >
            {([
              ['story', 'Story', BookOpen],
              ['cloze', `Cloze`, Layers],
              ['traps', `Traps`, AlertTriangle],
              ['quiz', `Quiz`, Trophy],
            ] as const).map(([id, label, Icon]) => {
              const active = tab === id;
              const badge =
                id === 'cloze'
                  ? `${revealedCount}/${totalBlanks}`
                  : id === 'traps'
                    ? String(traps.length)
                    : id === 'quiz'
                      ? allAnswered
                        ? `${scorePct}%`
                        : `${answeredCount}/${quizzes.length}`
                      : null;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setTab(id)}
                  className="inline-flex items-center justify-center gap-1 rounded-lg px-1.5 py-1.5 text-[11.5px] font-semibold transition-colors sm:px-2.5 sm:text-xs"
                  style={{
                    backgroundColor: active ? 'var(--accent)' : 'transparent',
                    color: active ? '#ffffff' : 'var(--text-secondary)',
                  }}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                  {badge && (
                    <span
                      className="hidden rounded px-1 text-[9.5px] font-bold tabular-nums sm:inline"
                      style={{
                        backgroundColor: active ? 'rgba(255,255,255,0.2)' : 'var(--surface)',
                        color: active ? '#fff' : 'var(--text-muted)',
                      }}
                    >
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </header>

        {/* Scrollable Content Body */}
        <div ref={bodyRef} className="flex-1 overflow-y-auto px-3.5 py-4 sm:px-5">
          {tab === 'story' && (
            <div className="space-y-4">
              {/* 45s Audio Briefing Bar */}
              {canSpeak && (
                <div
                  className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <button
                      type="button"
                      onClick={startOrToggleSpeech}
                      aria-label={speechState === 'playing' ? 'Pause audio briefing' : 'Play 45s audio briefing'}
                      className="btn-cta inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                    >
                      {speechState === 'playing' ? (
                        <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Play className="ml-0.5 h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                    {speechState !== 'idle' && (
                      <button
                        type="button"
                        onClick={stopSpeech}
                        aria-label="Stop audio briefing"
                        className="btn-subtle inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                      >
                        <Square className="h-3 w-3" aria-hidden="true" />
                      </button>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-bold">
                        <Headphones className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} aria-hidden="true" />
                        45s Audio Briefing
                      </div>
                      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {speechState === 'playing'
                          ? 'Listening — key dates & traps aloud'
                          : speechState === 'paused'
                            ? 'Paused — tap play to resume'
                            : 'Listen hands-free while revising'}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {[0.9, 1.0, 1.25].map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => {
                          setSpeechRate(r);
                          if (speechState !== 'idle') stopSpeech();
                        }}
                        className="rounded-md border px-2 py-0.5 text-[10.5px] font-bold tabular-nums"
                        style={{
                          borderColor: speechRate === r ? 'var(--accent)' : 'var(--border)',
                          backgroundColor: speechRate === r ? 'var(--accent-bg)' : 'transparent',
                          color: speechRate === r ? 'var(--accent)' : 'var(--text-muted)',
                        }}
                      >
                        {r}×
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Story Card */}
              <article
                className="rounded-xl border p-4 sm:p-5"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
              >
                <div className="mb-1.5 flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  Narrative Hook
                </div>
                <h3 className="text-[17px] font-bold tracking-tight sm:text-[19px]">
                  {mod.story_title}
                </h3>
                <p
                  className="mt-3 text-[14px] leading-[1.78] sm:text-[14.5px]"
                  style={{ color: 'var(--text)' }}
                >
                  {mod.story_narrative}
                </p>
              </article>

              {/* Visual Mnemonic Callout */}
              <div
                className="rounded-xl border p-4"
                style={{
                  borderColor: 'color-mix(in srgb, var(--accent) 42%, var(--border))',
                  backgroundColor: 'var(--accent-bg)',
                }}
              >
                <div className="mb-1 text-[10.5px] font-bold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
                  Visual Mnemonic · Lock It In Memory
                </div>
                <p className="text-[13.5px] leading-relaxed font-medium" style={{ color: 'var(--text)' }}>
                  {mod.visual_mnemonic}
                </p>
              </div>
            </div>
          )}

          {tab === 'cloze' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  {revealedCount} / {totalBlanks} blanks unlocked · tap chips to test recall
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-pressed={typeMode}
                    onClick={() => setTypeMode((v) => !v)}
                    className="rounded-lg border px-2.5 py-1 text-[11px] font-semibold"
                    style={{
                      borderColor: typeMode ? 'var(--accent)' : 'var(--border)',
                      backgroundColor: typeMode ? 'var(--accent-bg)' : 'var(--surface)',
                      color: typeMode ? 'var(--accent)' : 'var(--text-secondary)',
                    }}
                  >
                    {typeMode ? 'Type Mode: On' : 'Type Mode'}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleAllBlanks(revealedCount < totalBlanks)}
                    className="btn-subtle rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                  >
                    {revealedCount < totalBlanks ? 'Reveal All' : 'Hide All'}
                  </button>
                </div>
              </div>
              {clozeCards.map((c, idx) => renderClozeCard(c, idx))}
            </div>
          )}

          {tab === 'traps' && (
            <div className="space-y-3">
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                High-frequency SSC CGL confusions for <strong>{chapter.title}</strong>. Learn the exact trap before taking the quiz.
              </p>
              {traps.map((t, i) => (
                <div
                  key={i}
                  className="overflow-hidden rounded-xl border"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
                >
                  <div
                    className="flex items-start gap-2.5 border-b px-4 py-3"
                    style={{ borderColor: 'var(--border)', backgroundColor: 'var(--warning-bg)' }}
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--warning)' }} aria-hidden="true" />
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--warning)' }}>
                        Exam Trap #{i + 1}
                      </div>
                      <p className="mt-0.5 text-[13.5px] font-semibold">{t.trap}</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5 px-4 py-3">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--success)' }} aria-hidden="true" />
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--success)' }}>
                        Memory Fix
                      </div>
                      <p className="mt-0.5 text-[13.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        {t.fix}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === 'quiz' && (
            <div className="space-y-3.5">
              {allAnswered && (
                <div
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4"
                  style={{
                    borderColor: scorePct >= 60 ? 'var(--success-border)' : 'var(--warning)',
                    backgroundColor: scorePct >= 60 ? 'var(--success-bg)' : 'var(--warning-bg)',
                  }}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-base font-bold text-white tabular-nums"
                      style={{ backgroundColor: scorePct >= 60 ? 'var(--success)' : 'var(--warning)' }}
                    >
                      {scorePct}%
                    </div>
                    <div>
                      <div className="text-sm font-bold">
                        {correctCount} / {quizzes.length} correct{' '}
                        {scorePct >= 60 ? '· Locked into Recall!' : '· Re-read Story & retry'}
                      </div>
                      <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {scorePct >= 60
                          ? 'Chapter marked Read & scheduled for Box 1 spaced recall tomorrow.'
                          : 'Score 60%+ to auto-mark this chapter read and schedule spaced recall.'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={retryQuiz}
                    className="btn-subtle inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Retry Quiz
                  </button>
                </div>
              )}

              {quizzes.map((q, qIdx) => {
                const picked = answers[q.id];
                const isAnswered = typeof picked === 'number';
                const diff = diffStyle(q.difficulty);
                return (
                  <div
                    key={q.id}
                    className="rounded-xl border p-3.5 sm:p-4"
                    style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
                  >
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        Q{qIdx + 1} / {quizzes.length}
                      </span>
                      <span
                        className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                        style={{ backgroundColor: diff.bg, color: diff.fg }}
                      >
                        {diff.label}
                      </span>
                    </div>
                    <p className="text-[13.5px] font-semibold leading-snug sm:text-[14px]">
                      {q.question}
                    </p>
                    <div className="mt-3 grid gap-2">
                      {q.options.map((opt, optIdx) => {
                        const isCorrectOpt = optIdx === q.correct_index;
                        const isPicked = picked === optIdx;
                        let bg = 'var(--surface-2)';
                        let border = 'var(--border)';
                        let fg = 'var(--text)';
                        if (isAnswered) {
                          if (isCorrectOpt) {
                            bg = 'var(--success-bg)';
                            border = 'var(--success)';
                            fg = 'var(--success)';
                          } else if (isPicked && !isCorrectOpt) {
                            bg = 'var(--danger-bg)';
                            border = 'var(--danger)';
                            fg = 'var(--danger)';
                          }
                        }
                        return (
                          <button
                            key={optIdx}
                            type="button"
                            disabled={isAnswered}
                            onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: optIdx }))}
                            className="flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-[13px] font-medium transition-colors disabled:cursor-default"
                            style={{ borderColor: border, backgroundColor: bg, color: fg }}
                          >
                            <span>
                              <span className="mr-2 font-bold opacity-70">
                                {String.fromCharCode(65 + optIdx)}.
                              </span>
                              {opt}
                            </span>
                            {isAnswered && isCorrectOpt && (
                              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                            )}
                            {isAnswered && isPicked && !isCorrectOpt && (
                              <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                    {isAnswered && (
                      <div
                        className="mt-3 rounded-lg border px-3 py-2 text-[12.5px] leading-relaxed"
                        style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
                      >
                        <strong style={{ color: 'var(--text)' }}>Explanation:</strong> {q.explanation}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Single-Row Docked Footer (mobile 393px safe!) */}
        <footer
          className="flex shrink-0 flex-nowrap items-center justify-between gap-1.5 border-t px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:px-5"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          <button
            type="button"
            onClick={() => {
              stopSpeech();
              onClose();
              onLaunchPyqs();
            }}
            className="btn-subtle inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2.5 text-[11.5px] font-semibold sm:text-xs"
          >
            PYQs
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </button>

          <div className="flex shrink-0 items-center gap-1.5">
            {nextTab && (
              <button
                type="button"
                onClick={() => setTab(nextTab)}
                className="btn-subtle inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-[11.5px] font-semibold sm:text-xs"
              >
                Next: {nextTabLabel[nextTab]}
                <ArrowRight className="hidden h-3 w-3 sm:inline" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (!isDone) onMarkDone();
                stopSpeech();
                onClose();
              }}
              className="btn-cta inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg px-3 text-[11.5px] font-bold sm:text-xs"
            >
              <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {isDone ? 'Done' : 'Mark Read'}
            </button>
          </div>
        </footer>
      </div>
    </div>,
    document.body
  );
}
