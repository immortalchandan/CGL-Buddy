import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  Droplets,
  Feather,
  FileText,
  Flag,
  Flame,
  Globe,
  Layers,
  Leaf,
  Mountain,
  RotateCcw,
  Scale,
  Shield,
  ShieldAlert,
  Sparkles,
  Square,
  Sun,
  Timer,
  Trophy,
  Volume2,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  type GsBlitzCard,
  type GsClozeCardV2,
  type GsLearnCard,
  type GsMatchCard,
  type GsOrderCard,
  type GsSwipeCard,
  type GsTwinCard,
  type GsV2Card,
  type GsV2Chapter,
  type GsV2Episode,
  deterministicShuffle,
} from '@/lib/gsV2Data';
import { getTtsState, isTtsSupported, speakText, stopSpeech, subscribeTts } from '@/lib/naturalTts';
import { VoicePickerButton } from '@/components/VoicePickerButton';
import { emitToast } from '@/components/ToastHost';
import {
  BucketSortCardView,
  ClozeMcqCardView,
  FlashPeekCardView,
  MnemonicCardView,
  OddOneCardView,
  RecallPingCardView,
  RevengeRoundCardView,
  SpotLieCardView,
  SwipeStackCardView,
} from '@/components/GsV35Activities';

interface CardOutcome {
  done: boolean;
  missed: boolean;
}

interface GsEpisodePlayerProps {
  chapter: GsV2Chapter;
  episode: GsV2Episode;
  episodeIndex: number; // 0-indexed
  subjectName: string;
  subjectAccent: string;
  lang: 'en' | 'hi';
  onChangeLang: (lang: 'en' | 'hi') => void;
  /** Optional subset mode when drilling Revenge Queue or Interleaved Recall cards */
  revengeMode?: {
    cards: Array<{ episodeId: string; card: GsV2Card; title: string }>;
    onCardResult: (episodeId: string, cardId: string, correct: boolean) => void;
    modeLabel?: string;
    modeHeader?: string;
    completeTitle?: string;
    completeHint?: string;
  };
  nextEpisode?: GsV2Episode | null;
  onStartNextEpisode?: () => void;
  onComplete: (result: {
    xpGain: number;
    missedCardIds: string[];
    passedCardIds: string[];
  }) => void;
  onReport: (payload: { episodeId: string; cardId: string; reason: string; notes?: string }) => void;
  onStealthResult?: (payload: {
    episodeId: string;
    cardId: string;
    correct: boolean;
    ms: number;
    confident?: boolean;
  }) => { trapTriggered: boolean; clearedTrap: boolean };
  onClose: () => void;
  initialSheetOpen?: boolean;
}

const TILE_COLORS: Record<string, { border: string; bg: string; fg: string }> = {
  sky: {
    border: 'color-mix(in srgb, #0284c7 36%, transparent)',
    bg: 'color-mix(in srgb, #0284c7 11%, transparent)',
    fg: 'color-mix(in srgb, #0284c7 72%, var(--text))',
  },
  amber: { border: 'var(--warning-border)', bg: 'var(--warning-bg)', fg: 'var(--warning)' },
  emerald: { border: 'var(--success-border)', bg: 'var(--success-bg)', fg: 'var(--success)' },
  indigo: { border: 'var(--border-strong)', bg: 'var(--accent-bg)', fg: 'var(--accent)' },
  violet: {
    border: 'color-mix(in srgb, #7c3aed 36%, transparent)',
    bg: 'color-mix(in srgb, #7c3aed 11%, transparent)',
    fg: 'color-mix(in srgb, #7c3aed 72%, var(--text))',
  },
  rose: { border: 'var(--danger-border)', bg: 'var(--danger-bg)', fg: 'var(--danger)' },
};

function TileIcon({ name, color }: { name: string; color: string }) {
  const cls = 'h-4 w-4 shrink-0';
  const style = { color };
  switch (name) {
    case 'flag': return <Flag className={cls} style={style} aria-hidden="true" />;
    case 'book': return <BookOpen className={cls} style={style} aria-hidden="true" />;
    case 'feather': return <Feather className={cls} style={style} aria-hidden="true" />;
    case 'gavel':
    case 'scale': return <Scale className={cls} style={style} aria-hidden="true" />;
    case 'shield': return <Shield className={cls} style={style} aria-hidden="true" />;
    case 'globe':
    case 'passport': return <Globe className={cls} style={style} aria-hidden="true" />;
    case 'bolt': return <Zap className={cls} style={style} aria-hidden="true" />;
    case 'calendar': return <Calendar className={cls} style={style} aria-hidden="true" />;
    case 'flame': return <Flame className={cls} style={style} aria-hidden="true" />;
    case 'layers': return <Layers className={cls} style={style} aria-hidden="true" />;
    case 'leaf': return <Leaf className={cls} style={style} aria-hidden="true" />;
    case 'mountain': return <Mountain className={cls} style={style} aria-hidden="true" />;
    case 'sun': return <Sun className={cls} style={style} aria-hidden="true" />;
    case 'water': return <Droplets className={cls} style={style} aria-hidden="true" />;
    default: return <Sparkles className={cls} style={style} aria-hidden="true" />;
  }
}

/** Converts raw scientific notation like 10^-15 or 10^15 into clean Unicode superscripts for GS notes. */
function formatGsNote(raw: string): string {
  const SUP: Record<string, string> = {
    '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
    '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
    '-': '⁻', '+': '⁺',
  };
  return raw.replace(/\^(-?\d+)/g, (_, exp: string) =>
    exp.split('').map((ch) => SUP[ch] ?? ch).join('')
  );
}

/** Splits dense GS cheat-sheet values cleanly into scannable bullet points when separated by ` | ` or `(1) ... (2) ...`. */
function splitReadablePoints(raw: string): string[] | null {
  if (raw.includes(' | ')) {
    const parts = raw.split(' | ').map((s) => s.trim()).filter(Boolean);
    if (parts.length > 1) return parts;
  }
  const numMatches = raw.match(/\(\d+\)\s+/g);
  if (numMatches && numMatches.length >= 2) {
    const parts = raw.split(/(?=\(\d+\)\s+)/).map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 2) return parts;
  }
  return null;
}

function SpeakPill({
  speakKey,
  text,
  lang,
  label = 'Listen',
}: {
  speakKey: string;
  text: string;
  lang: 'en' | 'hi';
  label?: string;
}) {
  const [tts, setTts] = useState(getTtsState);
  useEffect(() => subscribeTts(() => setTts(getTtsState())), []);
  if (!isTtsSupported()) return null;
  const active = tts.speaking && tts.activeKey === speakKey;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        speakText(text, { key: speakKey, lang, mode: 'prose' });
      }}
      aria-label={active ? 'Stop narration' : label}
      className="inline-flex min-h-[28px] shrink-0 items-center gap-1 rounded-md border px-2.5 text-[10.5px] font-semibold transition-colors"
      style={{
        borderColor: active ? 'var(--accent)' : 'var(--border)',
        backgroundColor: active ? 'var(--accent-bg)' : 'var(--surface-2)',
        color: active ? 'var(--accent)' : 'var(--text-secondary)',
      }}
    >
      {active ? <Square className="h-2.5 w-2.5 fill-current" aria-hidden="true" /> : <Volume2 className="h-3 w-3" aria-hidden="true" />}
      <span>{active ? 'Stop' : label}</span>
    </button>
  );
}

/* ===========================
 * 1) LEARN (3 flip tiles)
 * =========================== */
function LearnCardView({
  card,
  lang,
  onDone,
}: {
  card: GsLearnCard;
  lang: 'en' | 'hi';
  onDone: (missed: boolean) => void;
}) {
  const [flipped, setFlipped] = useState<Record<number, boolean>>({});
  const flippedCount = card.tiles.filter((_, i) => flipped[i]).length;
  const allFlipped = flippedCount >= card.tiles.length;

  useEffect(() => {
    if (allFlipped) onDone(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allFlipped]);

  const fullStoryText = `${lang === 'hi' ? card.headline_hi : card.headline_en}. ${card.tiles
    .map((t) => `${t.front}. ${lang === 'hi' ? t.back_hi : t.back_en}`)
    .join(' ')}`;

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[16px] font-semibold leading-snug tracking-tight sm:text-[18px]">
            {lang === 'hi' ? card.headline_hi : card.headline_en}
          </h3>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Tap each point to read the story
            </p>
            <SpeakPill speakKey={`learn-${card.id}-all`} text={fullStoryText} lang={lang} label="Listen all" />
          </div>
        </div>
        <span
          className="shrink-0 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums"
          style={{
            borderColor: allFlipped ? 'var(--success-border)' : 'var(--border)',
            backgroundColor: allFlipped ? 'var(--success-bg)' : 'var(--surface)',
            color: allFlipped ? 'var(--success)' : 'var(--text-secondary)',
          }}
        >
          {flippedCount}/{card.tiles.length}
        </span>
      </div>

      <div className="space-y-2.5">
        {card.tiles.map((t, i) => {
          const isOpen = Boolean(flipped[i]);
          const palette = TILE_COLORS[t.color] ?? TILE_COLORS.sky;
          const bodyText = lang === 'hi' ? t.back_hi : t.back_en;
          return (
            <div
              key={i}
              className="relative w-full overflow-hidden rounded-xl border transition-colors"
              style={{
                borderColor: isOpen ? 'var(--border-strong)' : 'var(--border)',
                backgroundColor: 'var(--surface)',
              }}
            >
              {isOpen && (
                <span
                  className="pointer-events-none absolute inset-y-3 left-0 w-[3px] rounded-r-full"
                  style={{ backgroundColor: palette.fg }}
                  aria-hidden="true"
                />
              )}
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setFlipped((p) => ({ ...p, [i]: !p[i] }))}
                className="w-full p-4 text-left"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <span
                      className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
                      style={{ backgroundColor: palette.bg, border: `1px solid ${palette.border}` }}
                    >
                      <TileIcon name={t.icon} color={palette.fg} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-semibold leading-snug tracking-tight" style={{ color: 'var(--text)' }}>
                        {t.front}
                      </div>
                      <div className="mt-0.5 text-[11.5px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                        {formatGsNote(t.cue)}
                      </div>
                      {t.pyq && (
                        <span
                          className="mt-1.5 inline-block rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums"
                          style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
                        >
                          {t.pyq}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 pt-0.5">
                    <ChevronDown
                      className={`h-4 w-4 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                      style={{ color: isOpen ? palette.fg : 'var(--text-muted)' }}
                      aria-hidden="true"
                    />
                  </div>
                </div>
              </button>
              {isOpen && (
                <div
                  className="mx-4 mb-4 ml-14 border-t pt-3"
                  style={{ borderColor: 'var(--border)' }}
                >
                  <p className="max-w-[64ch] text-[13.5px] leading-[1.7]" style={{ color: 'var(--text-secondary)' }}>
                    {formatGsNote(bodyText)}
                  </p>
                  <div className="mt-2.5 flex items-center justify-end">
                    <SpeakPill speakKey={`tile-${card.id}-${i}`} text={`${t.front}. ${bodyText}`} lang={lang} label="Listen" />
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ===========================
 * 2) TWIN KILLER (2-choice)
 * =========================== */
function TwinCardView({
  card,
  onDone,
}: {
  card: GsTwinCard;
  onDone: (missed: boolean) => void;
}) {
  const [roundIdx, setRoundIdx] = useState(0);
  const [picked, setPicked] = useState<Record<number, 0 | 1>>({});
  const missedRef = useRef(false);

  const r = card.rounds[roundIdx];
  const curPick = picked[roundIdx];
  const isRight = curPick !== undefined && curPick === r.ans;
  const finished = roundIdx >= card.rounds.length - 1 && curPick !== undefined;

  const choose = (side: 0 | 1) => {
    if (curPick !== undefined) return;
    if (side !== r.ans) missedRef.current = true;
    const next = { ...picked, [roundIdx]: side };
    setPicked(next);
    if (roundIdx === card.rounds.length - 1) {
      onDone(missedRef.current);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[16px] font-semibold tracking-tight">{card.title}</h3>
        <span className="tabular-nums rounded-full px-2 py-0.5 text-[10.5px] font-semibold" style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
          Round {roundIdx + 1} / {card.rounds.length}
        </span>
      </div>
      <div className="rounded-xl border p-4" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}>
        <p className="text-[14.5px] font-semibold leading-snug">{r.q}</p>
        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {([0, 1] as const).map((side) => {
            const label = side === 0 ? r.left : r.right;
            const selected = curPick === side;
            const correctOpt = side === r.ans;
            let border = 'var(--border)';
            let bg = 'var(--surface-2)';
            let fg = 'var(--text)';
            if (curPick !== undefined) {
              if (correctOpt) { border = 'var(--success)'; bg = 'var(--success-bg)'; fg = 'var(--success)'; }
              else if (selected) { border = 'var(--danger)'; bg = 'var(--danger-bg)'; fg = 'var(--danger)'; }
            }
            return (
              <button
                key={side}
                type="button"
                disabled={curPick !== undefined}
                onClick={() => choose(side)}
                className="flex min-h-[54px] items-center justify-center gap-2 rounded-xl border px-3 py-3 text-center text-[13.5px] font-semibold transition-colors disabled:cursor-default"
                style={{ borderColor: border, backgroundColor: bg, color: fg }}
              >
                {label}
                {curPick !== undefined && correctOpt && <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />}
                {curPick !== undefined && selected && !correctOpt && <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
        {curPick !== undefined && (
          <div className="mt-3.5 space-y-2.5">
            <div
              className="rounded-lg border px-3 py-2 text-[12.5px] leading-relaxed"
              style={{
                borderColor: isRight ? 'var(--success-border)' : 'var(--danger)',
                backgroundColor: isRight ? 'var(--success-bg)' : 'var(--danger-bg)',
                color: 'var(--text)',
              }}
            >
              <strong style={{ color: isRight ? 'var(--success)' : 'var(--danger)' }}>
                {isRight ? 'Nailed it! ' : 'Trap hit! '}
              </strong>
              {r.why}
            </div>
            {!finished && (
              <button
                type="button"
                onClick={() => setRoundIdx((i) => i + 1)}
                className="btn-cta inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold"
              >
                Next Round <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* ===========================
 * 3) CHRONOLOGY ORDER SNAP
 * =========================== */
function OrderCardView({
  card,
  lang,
  onDone,
}: {
  card: GsOrderCard;
  lang: 'en' | 'hi';
  onDone: (missed: boolean) => void;
}) {
  const shuffled = useMemo(
    () => deterministicShuffle(card.items.map((it, origIdx) => ({ ...it, origIdx })), card.id),
    [card]
  );
  const [placed, setPlaced] = useState<number[]>([]);
  const [wrongFlash, setWrongFlash] = useState<number | null>(null);
  const missedRef = useRef(false);

  const tapItem = (origIdx: number) => {
    if (placed.includes(origIdx)) return;
    const expected = placed.length;
    if (origIdx === expected) {
      const next = [...placed, origIdx];
      setPlaced(next);
      setWrongFlash(null);
      if (next.length === card.items.length) {
        onDone(missedRef.current);
      }
    } else {
      missedRef.current = true;
      setWrongFlash(origIdx);
      window.setTimeout(() => setWrongFlash((cur) => (cur === origIdx ? null : cur)), 520);
    }
  };

  const done = placed.length === card.items.length;

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-[15.5px] font-semibold tracking-tight">
          {lang === 'hi' && card.prompt_hi ? card.prompt_hi : card.prompt_en ?? card.prompt}
        </h3>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Placed {placed.length} / {card.items.length} · Tap #1 (earliest) → #{card.items.length}
          </p>
        </div>
        {placed.length > 0 && !done && (
          <button
            type="button"
            onClick={() => setPlaced([])}
            className="btn-subtle rounded-lg px-2 py-1 text-[10.5px] font-semibold"
          >
            Reset
          </button>
        )}
      </div>
      <div className="grid gap-2">
        {shuffled.map((it) => {
          const orderPos = placed.indexOf(it.origIdx);
          const isPlaced = orderPos >= 0;
          const isWrong = wrongFlash === it.origIdx;
          return (
            <button
              key={it.origIdx}
              type="button"
              onClick={() => tapItem(it.origIdx)}
              className="flex w-full items-center justify-between gap-2.5 rounded-xl border px-3.5 py-3 text-left transition-colors"
              style={{
                borderColor: isPlaced ? 'var(--success)' : isWrong ? 'var(--danger)' : 'var(--border)',
                backgroundColor: isPlaced ? 'var(--success-bg)' : isWrong ? 'var(--danger-bg)' : 'var(--surface)',
              }}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums"
                  style={{
                    backgroundColor: isPlaced ? 'var(--success)' : 'var(--surface-2)',
                    color: isPlaced ? '#fff' : 'var(--text-muted)',
                  }}
                >
                  {isPlaced ? orderPos + 1 : '•'}
                </span>
                <div className="min-w-0">
                  <div className="text-[13.5px] font-semibold leading-snug">{it.label}</div>
                  {(() => {
                    const subTxt = lang === 'hi' && it.sub_hi ? it.sub_hi : it.sub_en ?? it.sub;
                    const alwaysShow = Boolean(it.sub_en || it.sub_hi);
                    if (!subTxt || (!alwaysShow && !isPlaced)) return null;
                    return (
                      <div className="text-[11px] font-semibold" style={{ color: isPlaced ? 'var(--success)' : 'var(--text-secondary)' }}>
                        {subTxt}
                      </div>
                    );
                  })()}
                </div>
              </div>
              {isWrong && (
                <span className="shrink-0 text-[10.5px] font-semibold" style={{ color: 'var(--danger)' }}>
                  Try earlier
                </span>
              )}
            </button>
          );
        })}
      </div>
      {done && (
        <div className="rounded-lg border px-3 py-2 text-xs font-semibold" style={{ borderColor: 'var(--success-border)', backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}>
          Sequence locked! {missedRef.current ? 'Marked for Revenge review so it sticks.' : 'Clean first-try chronology.'}
        </div>
      )}
    </div>
  );
}

/* ===========================
 * 4) MYTH OR FACT (SWIPE)
 * =========================== */
function SwipeCardView({
  card,
  lang,
  onDone,
}: {
  card: GsSwipeCard;
  lang: 'en' | 'hi';
  onDone: (missed: boolean) => void;
}) {
  const [picked, setPicked] = useState<boolean | null>(null);
  const [dragX, setDragX] = useState(0);
  const startXRef = useRef<number | null>(null);

  const decide = (val: boolean) => {
    if (picked !== null) return;
    setPicked(val);
    setDragX(0);
    onDone(val !== card.answer);
  };

  const isRight = picked !== null && picked === card.answer;

  return (
    <div className="space-y-4">
      <div
        onPointerDown={(e) => {
          if (picked !== null) return;
          startXRef.current = e.clientX;
        }}
        onPointerMove={(e) => {
          if (startXRef.current === null || picked !== null) return;
          setDragX(Math.max(-140, Math.min(140, e.clientX - startXRef.current)));
        }}
        onPointerUp={() => {
          if (startXRef.current === null) return;
          startXRef.current = null;
          if (dragX > 70) decide(true);
          else if (dragX < -70) decide(false);
          else setDragX(0);
        }}
        onPointerCancel={() => {
          startXRef.current = null;
          setDragX(0);
        }}
        className="touch-pan-y rounded-2xl border p-5 text-center transition-transform sm:p-6"
        style={{
          borderColor:
            picked === null
              ? dragX > 30
                ? 'var(--success)'
                : dragX < -30
                  ? 'var(--danger)'
                  : 'var(--border)'
              : isRight
                ? 'var(--success)'
                : 'var(--danger)',
          backgroundColor: 'var(--surface)',
          transform: dragX ? `translateX(${dragX}px) rotate(${dragX * 0.04}deg)` : undefined,
        }}
      >
        <div className="mb-2 text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
          Swipe left = Myth · Swipe right = Fact
        </div>
        <p className="text-[15.5px] font-semibold leading-relaxed sm:text-[17px]">
          {lang === 'hi' ? card.statement_hi : card.statement_en}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          disabled={picked !== null}
          onClick={() => decide(false)}
          className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border text-sm font-semibold disabled:opacity-70"
          style={{
            borderColor: picked === false ? (card.answer === false ? 'var(--success)' : 'var(--danger)') : 'var(--danger-border)',
            backgroundColor: picked === false ? (card.answer === false ? 'var(--success-bg)' : 'var(--danger-bg)') : 'color-mix(in srgb, var(--danger-bg) 70%, transparent)',
            color: picked === false ? (card.answer === false ? 'var(--success)' : 'var(--danger)') : 'var(--danger)',
          }}
        >
          <XCircle className="h-4 w-4" aria-hidden="true" />
          MYTH (False)
        </button>
        <button
          type="button"
          disabled={picked !== null}
          onClick={() => decide(true)}
          className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border text-sm font-semibold disabled:opacity-70"
          style={{
            borderColor: picked === true ? (card.answer === true ? 'var(--success)' : 'var(--danger)') : 'var(--success-border)',
            backgroundColor: picked === true ? (card.answer === true ? 'var(--success-bg)' : 'var(--danger-bg)') : 'color-mix(in srgb, var(--success-bg) 70%, transparent)',
            color: picked === true ? (card.answer === true ? 'var(--success)' : 'var(--danger)') : 'var(--success)',
          }}
        >
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          FACT (True)
        </button>
      </div>

      {picked !== null && (
        <div
          className="rounded-xl border p-3.5 text-[13px] leading-relaxed"
          style={{
            borderColor: isRight ? 'var(--success-border)' : 'var(--danger)',
            backgroundColor: isRight ? 'var(--success-bg)' : 'var(--danger-bg)',
          }}
        >
          <strong style={{ color: isRight ? 'var(--success)' : 'var(--danger)' }}>
            {isRight ? 'Correct! ' : `Actual: ${card.answer ? 'FACT (True)' : 'MYTH (False)'}. `}
          </strong>
          {lang === 'hi' ? card.punch_hi : card.punch_en}
        </div>
      )}
    </div>
  );
}

/* ===========================
 * 5) SPEED MATCH
 * =========================== */
function MatchCardView({
  card,
  lang,
  onDone,
}: {
  card: GsMatchCard;
  lang: 'en' | 'hi';
  onDone: (missed: boolean) => void;
}) {
  const rightOrder = useMemo(
    () =>
      deterministicShuffle(
        card.pairs.map((p, i) => ({
          label: lang === 'hi' && p.right_hi ? p.right_hi : p.right_en ?? p.right,
          origIdx: i,
        })),
        `${card.id}-r`
      ),
    [card, lang]
  );
  const [selLeft, setSelLeft] = useState<number | null>(null);
  const [matched, setMatched] = useState<number[]>([]);
  const [badRight, setBadRight] = useState<number | null>(null);
  const missedRef = useRef(false);

  const pickRight = (origIdx: number) => {
    if (matched.includes(origIdx) || selLeft === null) return;
    if (selLeft === origIdx) {
      const next = [...matched, origIdx];
      setMatched(next);
      setSelLeft(null);
      if (next.length === card.pairs.length) onDone(missedRef.current);
    } else {
      missedRef.current = true;
      setBadRight(origIdx);
      window.setTimeout(() => setBadRight((cur) => (cur === origIdx ? null : cur)), 450);
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-[15.5px] font-semibold tracking-tight">
          {lang === 'hi' && card.prompt_hi ? card.prompt_hi : card.prompt_en ?? card.prompt}
        </h3>
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Tap left, then matching right · {matched.length} / {card.pairs.length} snapped
        </p>
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <div className="space-y-2">
          {card.pairs.map((p, i) => {
            const isDone = matched.includes(i);
            const active = selLeft === i;
            return (
              <button
                key={i}
                type="button"
                disabled={isDone}
                onClick={() => setSelLeft(i)}
                className="flex min-h-[48px] w-full items-center justify-center rounded-xl border px-2.5 py-2 text-center text-[12.5px] font-semibold transition-colors disabled:opacity-65"
                style={{
                  borderColor: isDone ? 'var(--success)' : active ? 'var(--accent)' : 'var(--border)',
                  backgroundColor: isDone ? 'var(--success-bg)' : active ? 'var(--accent-bg)' : 'var(--surface)',
                  color: isDone ? 'var(--success)' : active ? 'var(--accent)' : 'var(--text)',
                }}
              >
                {p.left}
              </button>
            );
          })}
        </div>
        <div className="space-y-2">
          {rightOrder.map((item) => {
            const isDone = matched.includes(item.origIdx);
            const isBad = badRight === item.origIdx;
            return (
              <button
                key={item.origIdx}
                type="button"
                disabled={isDone}
                onClick={() => pickRight(item.origIdx)}
                className="flex min-h-[48px] w-full items-center justify-center rounded-xl border px-2.5 py-2 text-center text-[12px] font-semibold transition-colors disabled:opacity-65"
                style={{
                  borderColor: isDone ? 'var(--success)' : isBad ? 'var(--danger)' : 'var(--border)',
                  backgroundColor: isDone ? 'var(--success-bg)' : isBad ? 'var(--danger-bg)' : 'var(--surface-2)',
                  color: isDone ? 'var(--success)' : isBad ? 'var(--danger)' : 'var(--text)',
                }}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ===========================
 * 6) FILL & LOCK (CLOZE)
 * =========================== */
function ClozeCardView({
  card,
  onDone,
}: {
  card: GsClozeCardV2;
  onDone: (missed: boolean) => void;
}) {
  const bank = useMemo(
    () => deterministicShuffle([...card.answers, ...(card.distractors ?? [])], `${card.id}-bank`),
    [card]
  );
  const [filled, setFilled] = useState<Array<string | null>>(() => card.answers.map(() => null));
  const [checked, setChecked] = useState(false);

  const pickChip = (word: string) => {
    if (checked) return;
    const slotIdx = filled.findIndex((x) => x === null);
    if (slotIdx < 0) return;
    const next = [...filled];
    next[slotIdx] = word;
    setFilled(next);
  };

  const clearSlot = (slotIdx: number) => {
    if (checked) return;
    const next = [...filled];
    next[slotIdx] = null;
    setFilled(next);
  };

  const allFilled = filled.every((x) => x !== null);
  const allRight = filled.every((x, i) => x === card.answers[i]);

  const checkAnswers = () => {
    setChecked(true);
    onDone(!allRight);
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border p-4 text-[14.5px] leading-[2.1]" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}>
        {card.segments.map((seg, i) => {
          if (typeof seg === 'string') return <span key={i}>{seg}</span>;
          const val = filled[seg.blank];
          const ok = checked && val === card.answers[seg.blank];
          const bad = checked && val !== card.answers[seg.blank];
          return (
            <button
              key={i}
              type="button"
              onClick={() => clearSlot(seg.blank)}
              className="mx-1 inline-flex min-w-[74px] items-center justify-center rounded-md border px-2 py-0.5 text-[13px] font-semibold transition-colors"
              style={{
                borderColor: ok ? 'var(--success)' : bad ? 'var(--danger)' : val ? 'var(--accent)' : 'var(--border-strong)',
                backgroundColor: ok ? 'var(--success-bg)' : bad ? 'var(--danger-bg)' : val ? 'var(--accent-bg)' : 'var(--surface-2)',
                color: ok ? 'var(--success)' : bad ? 'var(--danger)' : val ? 'var(--accent)' : 'var(--text-muted)',
              }}
            >
              {val ?? '_____'}
            </button>
          );
        })}
      </div>

      {/* Shuffled Word Bank */}
      <div className="flex flex-wrap gap-2">
        {bank.map((w, bi) => {
          const used = filled.includes(w);
          return (
            <button
              key={`${w}-${bi}`}
              type="button"
              disabled={used || checked}
              onClick={() => pickChip(w)}
              className="rounded-lg border px-3 py-1.5 text-[12.5px] font-semibold transition-colors disabled:opacity-30"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
            >
              {w}
            </button>
          );
        })}
      </div>

      {!checked ? (
        <button
          type="button"
          disabled={!allFilled}
          onClick={checkAnswers}
          className="btn-cta rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-40"
        >
          Check Answers
        </button>
      ) : (
        <div
          className="space-y-2 rounded-xl border p-3 text-xs"
          style={{
            borderColor: allRight ? 'var(--success-border)' : 'var(--danger)',
            backgroundColor: allRight ? 'var(--success-bg)' : 'var(--danger-bg)',
          }}
        >
          <div className="font-semibold" style={{ color: allRight ? 'var(--success)' : 'var(--danger)' }}>
            {allRight ? 'All blanks locked!' : `Exact answers: ${card.answers.join(' · ')}`}
          </div>
          {!allRight && (
            <button
              type="button"
              onClick={() => {
                setFilled(card.answers.map(() => null));
                setChecked(false);
              }}
              className="btn-subtle rounded-lg px-2.5 py-1 text-[11px] font-semibold"
            >
              Retry Blanks
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/* ===========================
 * 7) 18s BOSS BLITZ
 * =========================== */
function BlitzCardView({
  card,
  onDone,
}: {
  card: GsBlitzCard;
  onDone: (missed: boolean) => void;
}) {
  const [qIdx, setQIdx] = useState(0);
  const [timeLeft, setTimeLeft] = useState(card.seconds || 18);
  const [answers, setAnswers] = useState<number[]>([]);
  const [finished, setFinished] = useState(false);
  const missedRef = useRef(false);
  const doneCalledRef = useRef(false);

  const finishBlitz = (missed: boolean) => {
    if (doneCalledRef.current) return;
    doneCalledRef.current = true;
    setFinished(true);
    onDone(missed);
  };

  useEffect(() => {
    if (finished) return;
    const t = window.setInterval(() => {
      setTimeLeft((cur) => {
        if (cur <= 1) {
          missedRef.current = true;
          window.clearInterval(t);
          finishBlitz(true);
          return 0;
        }
        return cur - 1;
      });
    }, 1000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished]);

  const curQ = card.questions[qIdx];
  const pickOpt = (optIdx: number) => {
    if (finished) return;
    const ok = optIdx === curQ.ans;
    if (!ok) missedRef.current = true;
    const next = [...answers, optIdx];
    setAnswers(next);
    if (qIdx + 1 >= card.questions.length) {
      finishBlitz(missedRef.current);
    } else {
      setQIdx((i) => i + 1);
    }
  };

  const correctCount = answers.reduce((s, a, i) => s + (a === card.questions[i]?.ans ? 1 : 0), 0);
  const pct = Math.max(0, Math.min(100, Math.round((timeLeft / Math.max(1, card.seconds || 18)) * 100)));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: timeLeft <= 5 ? 'var(--danger)' : 'var(--warning)' }}>
          <Timer className="h-4 w-4" aria-hidden="true" />
          <span className="tabular-nums">{timeLeft}s left</span>
        </span>
        <span className="tabular-nums text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
          Q{Math.min(qIdx + 1, card.questions.length)} / {card.questions.length}
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
        <div
          className="h-full rounded-full transition-[width] duration-1000 linear"
          style={{ width: `${pct}%`, backgroundColor: timeLeft <= 5 ? 'var(--danger)' : 'var(--warning)' }}
        />
      </div>

      {!finished ? (
        <div className="rounded-xl border p-4" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}>
          <p className="text-[15px] font-semibold leading-snug">{curQ.q}</p>
          <div className="mt-3.5 grid gap-2">
            {curQ.opts.map((opt, oi) => (
              <button
                key={oi}
                type="button"
                onClick={() => pickOpt(oi)}
                className="flex w-full items-center gap-2 rounded-xl border px-3.5 py-2.5 text-left text-[13.5px] font-semibold transition-colors hover:border-[var(--accent)]"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
              >
                <span className="font-semibold opacity-60">{String.fromCharCode(65 + oi)}.</span>
                {opt}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-2.5 rounded-xl border p-4" style={{ borderColor: correctCount === card.questions.length ? 'var(--success-border)' : 'var(--warning)', backgroundColor: correctCount === card.questions.length ? 'var(--success-bg)' : 'var(--warning-bg)' }}>
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Zap className="h-4 w-4" aria-hidden="true" />
            Blitz Score: {correctCount} / {card.questions.length} ({timeLeft}s spare)
          </div>
          <div className="space-y-1.5 text-xs">
            {card.questions.map((q, i) => {
              const ok = answers[i] === q.ans;
              return (
                <div key={i} className="flex items-start gap-1.5">
                  {ok ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: 'var(--success)' }} /> : <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: 'var(--danger)' }} />}
                  <span>
                    <strong>{q.q}</strong> → <span style={{ color: 'var(--success)' }}>{q.opts[q.ans]}</span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/* ===========================
 * MAIN EPISODE PLAYER MODAL
 * =========================== */
export function GsEpisodePlayer({
  chapter,
  episode,
  episodeIndex,
  subjectName,
  subjectAccent,
  lang,
  onChangeLang,
  revengeMode,
  nextEpisode,
  onStartNextEpisode,
  onComplete,
  onReport,
  onStealthResult,
  onClose,
  initialSheetOpen = false,
}: GsEpisodePlayerProps) {
  const deck = useMemo(
    () =>
      revengeMode
        ? revengeMode.cards.map((c) => ({ episodeId: c.episodeId, card: c.card, label: c.title }))
        : episode.cards.map((c) => ({ episodeId: episode.id, card: c, label: episode.short_title })),
    [revengeMode, episode]
  );

  const [idx, setIdx] = useState(0);
  const [outcomes, setOutcomes] = useState<Record<string, CardOutcome>>({});
  const [missedFactKeys, setMissedFactKeys] = useState<string[]>([]);
  const [shaky, setShaky] = useState<Record<string, boolean>>({});
  const [sureMap, setSureMap] = useState<Record<string, boolean>>({});
  const [trapFlashId, setTrapFlashId] = useState<string | null>(null);
  const stepRailRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const cardStartRef = useRef<number>(performance.now());
  const [finished, setFinished] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(initialSheetOpen);
  const [sheetFilter, setSheetFilter] = useState<'ep' | 'all'>(initialSheetOpen ? 'all' : 'ep');
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Wrong Fact');
  const [reportNote, setReportNote] = useState('');

  const curItem = deck[idx];
  const curCard = curItem?.card;
  const curOutcome = curCard ? outcomes[curCard.id] : undefined;
  const canAdvance = Boolean(curOutcome?.done);

  // Stop any active narration & keep active step pill smoothly centered in rail
  useEffect(() => {
    cardStartRef.current = performance.now();
    stepRailRefs.current[idx]?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    stopSpeech();
    return () => stopSpeech();
  }, [idx, sheetOpen, finished]);

  const markOutcome = (cardId: string, missed: boolean, extraMissedFactKeys?: string[]) => {
    const ms = Math.max(250, Math.round(performance.now() - cardStartRef.current));
    const alreadyDone = Boolean(outcomes[cardId]?.done);
    setOutcomes((prev) => {
      if (prev[cardId]?.done) return prev;
      return { ...prev, [cardId]: { done: true, missed } };
    });
    if (extraMissedFactKeys && extraMissedFactKeys.length > 0) {
      setMissedFactKeys((prev) => {
        const next = new Set(prev);
        for (const k of extraMissedFactKeys) next.add(k);
        return Array.from(next);
      });
    } else if (missed && curCard?.factKey) {
      const fk = curCard.factKey;
      setMissedFactKeys((prev) => (prev.includes(fk) ? prev : [...prev, fk]));
    }
    if (!alreadyDone && curItem && curCard && curCard.type !== 'learn' && curCard.type !== 'mnemonic' && curCard.type !== 'revenge' && onStealthResult) {
      const res = onStealthResult({
        episodeId: curItem.episodeId,
        cardId,
        correct: !missed,
        ms,
        confident: Boolean(sureMap[cardId]),
      });
      if (res.trapTriggered) {
        setTrapFlashId(cardId);
        emitToast('Personal Trap tagged — will resurface in 2-Min Rescue!', 'info');
      }
    }
    if (revengeMode && curItem) {
      revengeMode.onCardResult(curItem.episodeId, cardId, !missed && !shaky[cardId]);
    }
  };

  const handleNext = () => {
    if (idx + 1 < deck.length) {
      setIdx((i) => i + 1);
      setReportOpen(false);
      return;
    }
    const missedIds: string[] = [];
    const passedIds: string[] = [];
    for (const d of deck) {
      const o = outcomes[d.card.id];
      // Do NOT award XP or count skipped cards as clean passes
      if (!o?.done) continue;
      const isMissed = Boolean(o.missed || shaky[d.card.id]);
      if (isMissed) missedIds.push(d.card.id);
      else passedIds.push(d.card.id);
    }
    const attempted = missedIds.length + passedIds.length;
    const xpGain = attempted * 10 + passedIds.length * 5;
    setFinished(true);
    if (!revengeMode) {
      onComplete({ xpGain, missedCardIds: missedIds, passedCardIds: passedIds });
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (e.key === 'Escape') {
        if (reportOpen) setReportOpen(false);
        else if (sheetOpen) setSheetOpen(false);
        else onClose();
        return;
      }
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if ((e.key === 'Enter' || e.key === 'ArrowRight') && !finished && !sheetOpen && !reportOpen && canAdvance) {
        e.preventDefault();
        handleNext();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportOpen, sheetOpen, onClose, finished, canAdvance, idx]);

  const sheetRows = useMemo(
    () =>
      sheetFilter === 'all' || revengeMode
        ? chapter.cheat_sheet
        : chapter.cheat_sheet.filter((row) => row.ep === episodeIndex),
    [chapter.cheat_sheet, sheetFilter, episodeIndex, revengeMode]
  );

  const attemptedTotal = deck.filter((d) => outcomes[d.card.id]?.done).length;
  const missedTotal = deck.filter((d) => outcomes[d.card.id]?.done && (outcomes[d.card.id]?.missed || shaky[d.card.id])).length;
  const passedTotal = Math.max(0, attemptedTotal - missedTotal);
  const xpDisplay = attemptedTotal * 10 + passedTotal * 5;

  return createPortal(
    <div
      className="fixed inset-0 z-[95] flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={revengeMode ? 'Revenge Queue Drill' : `${chapter.title} — ${episode.short_title}`}
      onClick={onClose}
    >
      <div
        className="flex h-[100dvh] w-full flex-col overflow-hidden sm:h-auto sm:max-h-[90vh] sm:max-w-2xl sm:rounded-2xl sm:border sm:shadow-2xl"
        style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border)', color: 'var(--text)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Bar */}
        <header
          className="shrink-0 border-b px-3.5 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-5"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className="hidden shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold sm:inline-flex"
                style={{
                  backgroundColor: revengeMode ? 'var(--danger)' : subjectAccent,
                  color: revengeMode ? 'var(--bg)' : '#ffffff',
                }}
              >
                {revengeMode ? revengeMode.modeLabel || 'Revenge' : subjectName}
              </span>
              <span className="truncate text-[12.5px] font-semibold sm:text-xs">
                {revengeMode ? revengeMode.modeHeader || `${deck.length} Shaky Cards` : curItem?.label || episode.short_title}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {/* Live EN / Hinglish toggle */}
              <div
                className="inline-flex rounded-lg border p-0.5 text-[10px] font-semibold"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
                title="Switch English / Hinglish explanations"
              >
                <button
                  type="button"
                  onClick={() => onChangeLang('en')}
                  className="rounded px-1.5 py-0.5 transition-colors"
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
              <VoicePickerButton lang={lang} compact />
              {!revengeMode && (
                <button
                  type="button"
                  onClick={() => setSheetOpen((v) => !v)}
                  aria-label="Toggle chapter cheat sheet"
                  title="100% Reference Cheat Sheet"
                  className="btn-subtle inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold"
                >
                  <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Sheet</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close episode"
                className="btn-ghost inline-flex h-7 w-7 items-center justify-center rounded-lg border"
                style={{ borderColor: 'var(--border)' }}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {!finished && !sheetOpen && (
            <div className="mt-2.5 space-y-2">
              <div className="flex items-center gap-2">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
                  <div
                    className="h-full rounded-full transition-[width] duration-300"
                    style={{
                      width: `${Math.round(((idx + (canAdvance ? 1 : 0)) / Math.max(1, deck.length)) * 100)}%`,
                      background: `linear-gradient(90deg, ${subjectAccent}, var(--success))`,
                    }}
                  />
                </div>
                <span className="tabular-nums text-[10.5px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  {idx + 1}/{deck.length}
                </span>
              </div>
              {!revengeMode && deck.length > 5 && (
                <div className="chip-scroll-fade no-scrollbar flex items-center gap-1 overflow-x-auto pb-0.5 pr-6">
                  {deck.map((d, i) => {
                    const st = outcomes[d.card.id];
                    const active = i === idx;
                    const label = d.card.pill || `${i + 1}`;
                    return (
                      <button
                        key={d.card.id}
                        ref={(el) => { stepRailRefs.current[i] = el; }}
                        type="button"
                        onClick={() => { setIdx(i); setReportOpen(false); }}
                        className="inline-flex min-h-[28px] shrink-0 items-center gap-1 rounded-full border px-2.5 text-[10.5px] font-semibold whitespace-nowrap transition-[color,background-color,border-color,opacity,transform]"
                        style={{
                          borderColor: active
                            ? subjectAccent
                            : st?.done
                              ? st.missed
                                ? 'var(--danger-border)'
                                : 'var(--success-border)'
                              : 'var(--border)',
                          backgroundColor: active
                            ? 'var(--cta-bg)'
                            : st?.done
                              ? st.missed
                                ? 'var(--danger-bg)'
                                : 'var(--success-bg)'
                              : 'var(--surface-2)',
                          color: active
                            ? 'var(--cta-ink)'
                            : st?.done
                              ? st.missed
                                ? 'var(--danger)'
                                : 'var(--success)'
                              : 'var(--text-muted)',
                        }}
                      >
                        {st?.done && !active && (
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: st.missed ? 'var(--danger)' : 'var(--success)' }}
                            aria-hidden="true"
                          />
                        )}
                        {label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </header>

        {/* Body: Cheat Sheet View OR Active Card OR Complete Summary */}
        <div className="flex-1 overflow-y-auto px-3.5 py-4 sm:px-5">
          {sheetOpen ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-[15px] font-semibold">{chapter.title} · Cheat Sheet</h3>
                  <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {chapter.pages} · {chapter.cheat_sheet.length} high-yield facts (100% syllabus coverage)
                  </p>
                </div>
                <div className="inline-flex rounded-lg border p-0.5 text-[10.5px] font-semibold" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}>
                  <button
                    type="button"
                    onClick={() => setSheetFilter('ep')}
                    className="rounded px-2 py-0.5"
                    style={{ backgroundColor: sheetFilter === 'ep' ? 'var(--surface)' : 'transparent', color: sheetFilter === 'ep' ? 'var(--text)' : 'var(--text-muted)' }}
                  >
                    This Ep
                  </button>
                  <button
                    type="button"
                    onClick={() => setSheetFilter('all')}
                    className="rounded px-2 py-0.5"
                    style={{ backgroundColor: sheetFilter === 'all' ? 'var(--surface)' : 'transparent', color: sheetFilter === 'all' ? 'var(--text)' : 'var(--text-muted)' }}
                  >
                    All ({chapter.cheat_sheet.length})
                  </button>
                </div>
              </div>
              {episode.takeaway && !revengeMode && (
                <div
                  className="rounded-xl border px-3.5 py-2.5 text-[12px] leading-relaxed"
                  style={{
                    borderColor: 'var(--border)',
                    backgroundColor: 'var(--surface-2)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <span className="font-semibold" style={{ color: 'var(--text)' }}>Key takeaway: </span>
                  {episode.takeaway}
                </div>
              )}
              <div className="divide-y divide-[var(--border)] rounded-xl border" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}>
                {sheetRows.map((row, i) => {
                  const parts = splitReadablePoints(row.val);
                  return (
                    <div
                      key={i}
                      className="grid grid-cols-1 gap-2 px-4 py-3.5 sm:grid-cols-[190px_1fr] sm:items-start sm:gap-4"
                    >
                      <div className="flex items-start justify-between gap-2 sm:block">
                        <div className="text-[12px] font-semibold leading-snug" style={{ color: 'var(--accent)' }}>
                          {row.key}
                        </div>
                      </div>
                      <div className="min-w-0 space-y-2">
                        {parts ? (
                          <ul className="space-y-1.5 text-[13px] leading-[1.65]" style={{ color: 'var(--text)' }}>
                            {parts.map((pt, pi) => (
                              <li key={pi} className="flex items-start gap-2">
                                <span
                                  className="mt-[0.58em] h-1 w-1 shrink-0 rounded-full"
                                  style={{ backgroundColor: 'var(--accent)' }}
                                  aria-hidden="true"
                                />
                                <span className="max-w-[66ch]">{formatGsNote(pt)}</span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <div className="max-w-[66ch] text-[13px] leading-[1.68]" style={{ color: 'var(--text)' }}>
                            {formatGsNote(row.val)}
                          </div>
                        )}
                        <div className="flex justify-end">
                          <SpeakPill speakKey={`sheet-${chapter.id}-${i}`} text={`${row.key}. ${row.val}`} lang={lang} label="Listen" />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              {initialSheetOpen && (
                <button
                  type="button"
                  onClick={() => setSheetOpen(false)}
                  className="btn-cta inline-flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold"
                >
                  Start {episode.short_title} <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          ) : finished ? (
            <div className="space-y-4 py-4 text-center">
              <div
                className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl text-white shadow-lg"
                style={{ backgroundColor: 'var(--success)' }}
              >
                <Trophy className="h-7 w-7" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-xl font-semibold tracking-tight">
                  {revengeMode ? revengeMode.completeTitle || 'Revenge Drill Complete!' : `${episode.short_title} Locked!`}
                </h3>
                <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  {revengeMode
                    ? revengeMode.completeHint || 'Cards nailed 2× in a row automatically clear from your Revenge Queue.'
                    : episode.takeaway}
                </p>
              </div>
              <div className="grid grid-cols-3 gap-2 rounded-xl border p-3.5" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}>
                <div>
                  <div className="tabular-nums text-lg font-semibold" style={{ color: 'var(--success)' }}>+{xpDisplay}</div>
                  <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>XP Earned</div>
                </div>
                <div className="border-x" style={{ borderColor: 'var(--border)' }}>
                  <div className="tabular-nums text-lg font-semibold">{passedTotal}/{deck.length}</div>
                  <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>Clean First Try</div>
                </div>
                <div>
                  <div className="tabular-nums text-lg font-semibold" style={{ color: missedTotal > 0 ? 'var(--warning)' : 'var(--success)' }}>{missedTotal}</div>
                  <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>To Revenge</div>
                </div>
              </div>
              <VoicePickerButton lang={lang} compact />
              {!revengeMode && (
                <div className="rounded-xl border px-4 py-2.5 text-xs" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
                  Auto Spaced Recall scheduled: <strong style={{ color: 'var(--text)' }}>Day 0 → 1 → 3 → 7 → 21</strong>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                {nextEpisode && onStartNextEpisode && !revengeMode && (
                  <button
                    type="button"
                    onClick={onStartNextEpisode}
                    className="btn-cta inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold"
                  >
                    Next: {nextEpisode.short_title} <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="btn-subtle rounded-xl px-4 py-2.5 text-xs font-semibold"
                >
                  Back to Roadmap
                </button>
              </div>
            </div>
          ) : curCard ? (
            <div className="space-y-4">
              {/* Badge Row */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className="rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider"
                    style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}
                  >
                    {curCard.badge}
                  </span>
                  {curCard.pyq && (
                    <span
                      className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                      style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
                    >
                      {curCard.pyq}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {(curCard.type === 'twin' || curCard.type === 'blitz') && !outcomes[curCard.id]?.done && (
                    <button
                      type="button"
                      aria-pressed={Boolean(sureMap[curCard.id])}
                      onClick={() => setSureMap((p) => ({ ...p, [curCard.id]: !p[curCard.id] }))}
                      title="Mark Sure before answering — getting it wrong auto-tags a Personal Trap"
                      className="inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10.5px] font-semibold"
                      style={{
                        borderColor: sureMap[curCard.id] ? 'var(--warning)' : 'var(--border)',
                        backgroundColor: sureMap[curCard.id] ? 'var(--warning-bg)' : 'transparent',
                        color: sureMap[curCard.id] ? 'var(--warning)' : 'var(--text-muted)',
                      }}
                    >
                      <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                      {sureMap[curCard.id] ? 'Sure!' : 'Sure?'}
                    </button>
                  )}
                  {trapFlashId === curCard.id && (
                    <span
                      className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold"
                      style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
                    >
                      Trap tagged
                    </span>
                  )}
                  <button
                    type="button"
                    aria-pressed={Boolean(shaky[curCard.id])}
                    onClick={() => setShaky((p) => ({ ...p, [curCard.id]: !p[curCard.id] }))}
                    title="Send card to Revenge Queue for extra recall"
                    className="inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10.5px] font-semibold"
                    style={{
                      borderColor: shaky[curCard.id] ? 'var(--warning)' : 'var(--border)',
                      backgroundColor: shaky[curCard.id] ? 'var(--warning-bg)' : 'transparent',
                      color: shaky[curCard.id] ? 'var(--warning)' : 'var(--text-muted)',
                    }}
                  >
                    <Flame className="h-3 w-3" aria-hidden="true" />
                    {shaky[curCard.id] ? 'Shaky' : 'Felt shaky?'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setReportOpen((v) => !v)}
                    aria-label="Report issue with card"
                    title="Report wrong fact or typo"
                    className="btn-ghost inline-flex min-h-[28px] min-w-[28px] items-center justify-center rounded-md border"
                    style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
                  >
                    <Flag className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {reportOpen && (
                <div className="space-y-2 rounded-xl border p-3" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}>
                  <div className="text-[11px] font-semibold">Report Card Issue</div>
                  <div className="flex flex-wrap gap-1.5">
                    {['Wrong Fact', 'Typo', 'Unclear Option', 'Missing Fact'].map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setReportReason(r)}
                        className="rounded-md border px-2 py-0.5 text-[10.5px] font-semibold"
                        style={{
                          borderColor: reportReason === r ? 'var(--accent)' : 'var(--border)',
                          backgroundColor: reportReason === r ? 'var(--accent-bg)' : 'var(--surface)',
                          color: reportReason === r ? 'var(--accent)' : 'var(--text-secondary)',
                        }}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={reportNote}
                    onChange={(e) => setReportNote(e.target.value)}
                    placeholder="Optional short note…"
                    className="input-studio w-full px-2.5 py-1.5 text-xs"
                  />
                  <div className="flex justify-end gap-1.5">
                    <button type="button" onClick={() => setReportOpen(false)} className="btn-subtle rounded-md px-2.5 py-1 text-[11px] font-semibold">Cancel</button>
                    <button
                      type="button"
                      onClick={() => {
                        onReport({ episodeId: curItem.episodeId, cardId: curCard.id, reason: reportReason, notes: reportNote.trim() || undefined });
                        setReportOpen(false);
                        setReportNote('');
                        emitToast('Issue report saved. Thanks!', 'success');
                      }}
                      className="btn-cta rounded-md px-2.5 py-1 text-[11px] font-semibold"
                    >
                      Submit
                    </button>
                  </div>
                </div>
              )}

              {/* Active Card Engine (key forces fresh state per card!) */}
              {curCard.type === 'learn' && chapter.mnemonic && !revengeMode && (
                <div
                  className="rounded-xl border px-3.5 py-2.5 text-[12px] leading-relaxed"
                  style={{
                    borderColor: 'var(--warning-border)',
                    backgroundColor: 'var(--warning-bg)',
                    color: 'var(--text)',
                  }}
                >
                  <span className="font-semibold" style={{ color: 'var(--warning)' }}>Memory Peg · </span>
                  {chapter.mnemonic}
                </div>
              )}
              {curCard.type === 'learn' && <LearnCardView key={curCard.id} card={curCard} lang={lang} onDone={(m) => markOutcome(curCard.id, m)} />}
              {curCard.type === 'mnemonic' && <MnemonicCardView key={curCard.id} card={curCard} lang={lang} onComplete={(r) => markOutcome(curCard.id, r.missed, r.missedFactKeys)} />}
              {curCard.type === 'twin' && <TwinCardView key={curCard.id} card={curCard} onDone={(m) => markOutcome(curCard.id, m)} />}
              {curCard.type === 'order' && <OrderCardView key={curCard.id} card={curCard} lang={lang} onDone={(m) => markOutcome(curCard.id, m)} />}
              {curCard.type === 'swipe' && (
                curCard.cards && curCard.cards.length > 1
                  ? <SwipeStackCardView key={curCard.id} card={curCard} lang={lang} onComplete={(r) => markOutcome(curCard.id, r.missed, r.missedFactKeys)} />
                  : <SwipeCardView key={curCard.id} card={curCard} lang={lang} onDone={(m) => markOutcome(curCard.id, m)} />
              )}
              {curCard.type === 'spot_lie' && <SpotLieCardView key={curCard.id} card={curCard} lang={lang} onComplete={(r) => markOutcome(curCard.id, r.missed, r.missedFactKeys)} />}
              {curCard.type === 'bucket' && <BucketSortCardView key={curCard.id} card={curCard} lang={lang} onComplete={(r) => markOutcome(curCard.id, r.missed, r.missedFactKeys)} />}
              {curCard.type === 'match' && <MatchCardView key={curCard.id} card={curCard} lang={lang} onDone={(m) => markOutcome(curCard.id, m)} />}
              {curCard.type === 'cloze' && (
                curCard.items && curCard.items.length > 0
                  ? <ClozeMcqCardView key={curCard.id} cardId={curCard.id} items={curCard.items} lang={lang} onComplete={(r) => markOutcome(curCard.id, r.missed, r.missedFactKeys)} />
                  : <ClozeCardView key={curCard.id} card={curCard} onDone={(m) => markOutcome(curCard.id, m)} />
              )}
              {curCard.type === 'blitz' && <BlitzCardView key={curCard.id} card={curCard} onDone={(m) => markOutcome(curCard.id, m)} />}
              {curCard.type === 'odd_one' && <OddOneCardView key={curCard.id} card={curCard} lang={lang} onComplete={(r) => markOutcome(curCard.id, r.missed, r.missedFactKeys)} />}
              {curCard.type === 'flash_peek' && <FlashPeekCardView key={curCard.id} card={curCard} lang={lang} onComplete={(r) => markOutcome(curCard.id, r.missed, r.missedFactKeys)} />}
              {curCard.type === 'recall_ping' && <RecallPingCardView key={curCard.id} card={curCard} lang={lang} onComplete={(r) => markOutcome(curCard.id, r.missed, r.missedFactKeys)} />}
              {curCard.type === 'revenge' && (
                <RevengeRoundCardView
                  key={curCard.id}
                  card={curCard}
                  factBank={episode.fact_bank}
                  missedFactKeys={missedFactKeys}
                  lang={lang}
                  onComplete={(r) => markOutcome(curCard.id, r.missed, r.missedFactKeys)}
                />
              )}
              {curOutcome?.done && curOutcome.missed && chapter.mnemonic && curCard.type !== 'learn' && !revengeMode && (
                <div
                  className="rounded-xl border px-3.5 py-2.5 text-[12px] leading-relaxed"
                  style={{
                    borderColor: 'var(--warning-border)',
                    backgroundColor: 'var(--warning-bg)',
                    color: 'var(--text)',
                  }}
                >
                  <span className="font-semibold" style={{ color: 'var(--warning)' }}>Memory Peg · </span>
                  {chapter.mnemonic}
                </div>
              )}
            </div>
          ) : null}
        </div>

        {/* Footer */}
        {!finished && !sheetOpen && curCard && (
          <footer
            className="flex shrink-0 items-center justify-between gap-2 border-t px-3.5 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:px-5"
            style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
          >
            <button
              type="button"
              disabled={idx === 0}
              onClick={() => setIdx((i) => Math.max(0, i - 1))}
              className="btn-subtle inline-flex h-9 items-center gap-1 rounded-xl px-3 text-xs font-semibold disabled:opacity-35"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Back
            </button>
            <button
              type="button"
              onClick={() => {
                // Skipping never marks the card as cleanly passed or awards XP
                handleNext();
              }}
              className={canAdvance ? 'btn-cta inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold' : 'btn-subtle inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold'}
            >
              {idx + 1 >= deck.length ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" /> Finish Episode
                </>
              ) : (
                <>
                  {canAdvance ? 'Continue' : 'Skip for now'}
                  {canAdvance && <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />}
                </>
              )}
            </button>
          </footer>
        )}
      </div>
    </div>,
    document.body
  );
}
