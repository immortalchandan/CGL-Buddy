import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Flame,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trophy,
  XCircle,
} from 'lucide-react';
import {
  type GsBucketCard,
  type GsClozeMcqItem,
  type GsFactBankEntry,
  type GsFlashPeekCard,
  type GsMnemonicCard,
  type GsOddOneCard,
  type GsRecallPingCard,
  type GsRevengeCard,
  type GsSpotLieCard,
  type GsSwipeCard,
  type GsSwipeSubCard,
  deterministicShuffle,
} from '@/lib/gsV2Data';
import { emitToast } from '@/components/ToastHost';

interface ActivityCompleteProps {
  missed: boolean;
  missedFactKeys?: string[];
}

/* ============================================================================
 * 1) STEP 2 · MEMORY HOOK (Gilded Code Badge + Hinglish/EN Peg)
 * ============================================================================ */
export function MnemonicCardView({
  card,
  lang,
  onComplete,
}: {
  card: GsMnemonicCard;
  lang: 'en' | 'hi';
  onComplete: (res: ActivityCompleteProps) => void;
}) {
  const hook = lang === 'hi' ? card.hook_hi : card.hook_en;
  const firedRef = useRef(false);

  useEffect(() => {
    if (!firedRef.current) {
      firedRef.current = true;
      onComplete({ missed: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card.id]);

  return (
    <div
      className="relative overflow-hidden rounded-2xl border p-5 sm:p-7"
      style={{
        borderColor: 'var(--warning-border)',
        backgroundColor: 'var(--surface-2)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium"
          style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
        >
          <Sparkles className="h-3 w-3" aria-hidden="true" />
          Permanent memory anchor
        </span>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard?.writeText(`${card.code}: ${hook}`).catch(() => {});
            emitToast('Memory hook copied', 'success');
          }}
          className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)', color: 'var(--text-secondary)' }}
        >
          <Copy className="h-3 w-3" aria-hidden="true" />
          Copy
        </button>
      </div>

      <div className="mt-5 text-center">
        <div
          className="mx-auto inline-flex items-center justify-center rounded-xl border px-5 py-2.5 font-mono text-2xl font-semibold tracking-[0.12em] sm:text-3xl"
          style={{
            borderColor: 'var(--warning-border)',
            backgroundColor: 'var(--surface)',
            color: 'var(--warning)',
          }}
        >
          {card.code}
        </div>
        <p className="mx-auto mt-4 max-w-lg text-[15px] font-semibold leading-relaxed sm:text-[16.5px]">
          {hook}
        </p>
        <p className="mt-2 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
          Picture the letters before tapping Next — locks into recall 2× faster.
        </p>
      </div>
    </div>
  );
}

/* ============================================================================
 * 2) STEP 3 · MYTH OR FACT STACK (3 Cards per Episode)
 * ============================================================================ */
export function SwipeStackCardView({
  card,
  lang,
  onComplete,
}: {
  card: GsSwipeCard;
  lang: 'en' | 'hi';
  onComplete: (res: ActivityCompleteProps) => void;
}) {
  const stack: GsSwipeSubCard[] = useMemo(() => {
    if (card.cards && card.cards.length > 0) return card.cards;
    return [
      {
        statement_en: card.statement_en,
        statement_hi: card.statement_hi,
        answer: card.answer,
        punch_en: card.punch_en,
        punch_hi: card.punch_hi,
        factKey: card.factKey,
      },
    ];
  }, [card]);

  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState<boolean | null>(null);
  const [results, setResults] = useState<Array<'ok' | 'miss'>>([]);
  const [missedKeys, setMissedKeys] = useState<string[]>([]);

  useEffect(() => {
    setIdx(0);
    setPicked(null);
    setResults([]);
    setMissedKeys([]);
  }, [card.id]);

  const cur = stack[idx];
  const isLast = idx + 1 >= stack.length;
  const doneAll = results.length >= stack.length;

  const choose = (val: boolean) => {
    if (!cur || picked !== null) return;
    setPicked(val);
    const ok = val === cur.answer;
    const nextRes: Array<'ok' | 'miss'> = [...results, ok ? 'ok' : 'miss'];
    const nextMiss = !ok && cur.factKey ? [...missedKeys, cur.factKey] : missedKeys;
    setResults(nextRes);
    setMissedKeys(nextMiss);
    if (nextRes.length >= stack.length) {
      onComplete({
        missed: nextRes.includes('miss'),
        missedFactKeys: nextMiss,
      });
    }
  };

  if (!cur) return null;
  const isRight = picked !== null && picked === cur.answer;
  const statement = lang === 'hi' ? cur.statement_hi : cur.statement_en;
  const punch = lang === 'hi' ? cur.punch_hi : cur.punch_en;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11.5px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
          Card {Math.min(idx + 1, stack.length)} of {stack.length} · Myth or Fact?
        </span>
        <div className="flex items-center gap-1.5">
          {stack.map((_, i) => (
            <span
              key={i}
              className="h-2 rounded-full transition-[color,background-color,border-color,opacity,transform]"
              style={{
                width: i === idx ? 18 : 8,
                backgroundColor:
                  results[i] === 'ok'
                    ? 'var(--success)'
                    : results[i] === 'miss'
                      ? 'var(--danger)'
                      : i === idx
                        ? 'var(--accent)'
                        : 'var(--surface-2)',
              }}
            />
          ))}
        </div>
      </div>

      <div
        className="rounded-2xl border p-5 text-center sm:p-7"
        style={{
          borderColor:
            picked === null
              ? 'var(--border)'
              : isRight
                ? 'var(--success-border)'
                : 'var(--danger-border)',
          backgroundColor:
            picked === null
              ? 'var(--surface-2)'
              : isRight
                ? 'var(--success-bg)'
                : 'var(--danger-bg)',
        }}
      >
        <p className="mx-auto max-w-xl text-[16px] font-semibold leading-relaxed sm:text-[18px]">
          &ldquo;{statement}&rdquo;
        </p>

        <div className="mt-5 grid grid-cols-2 gap-3">
          {([
            [false, 'Myth', XCircle],
            [true, 'Fact', CheckCircle2],
          ] as const).map(([val, lbl, Icon]) => {
            const selected = picked === val;
            const correctOpt = val === cur.answer;
            let border = 'var(--border)';
            let bg = 'var(--surface)';
            let color = val ? 'var(--success)' : 'var(--danger)';
            if (picked !== null) {
              if (correctOpt) {
                border = 'var(--success)';
                bg = 'var(--success-bg)';
                color = 'var(--success)';
              } else if (selected) {
                border = 'var(--danger)';
                bg = 'var(--danger-bg)';
                color = 'var(--danger)';
              } else {
                color = 'var(--text-muted)';
              }
            }
            return (
              <button
                key={lbl}
                type="button"
                disabled={picked !== null}
                onClick={() => choose(val)}
                className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border text-sm font-semibold transition-transform active:scale-[0.98]"
                style={{ borderColor: border, backgroundColor: bg, color }}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {lbl}
              </button>
            );
          })}
        </div>

        {picked !== null && (
          <div className="mt-4 space-y-2.5 text-left">
            <div
              className="rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
            >
              <strong style={{ color: isRight ? 'var(--success)' : 'var(--danger)' }}>
                {isRight ? 'Right! ' : `Trap! It's a ${cur.answer ? 'FACT' : 'MYTH'}. `}
              </strong>
              <span style={{ color: 'var(--text-secondary)' }}>{punch}</span>
            </div>
            {!isLast && (
              <button
                type="button"
                onClick={() => {
                  setIdx((i) => i + 1);
                  setPicked(null);
                }}
                className="btn-cta w-full rounded-xl py-2.5 text-xs font-semibold"
              >
                Next Swipe Card ({idx + 2}/{stack.length}) →
              </button>
            )}
            {doneAll && (
              <div className="text-center text-[11.5px] font-semibold" style={{ color: 'var(--success)' }}>
                All {stack.length} swipe cards cleared · {results.filter((x) => x === 'ok').length}/{stack.length} right!
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================================================================
 * 3) STEP 4 · SPOT THE EXAM TRAP (2 True · 1 Lie)
 * ============================================================================ */
export function SpotLieCardView({
  card,
  lang,
  onComplete,
}: {
  card: GsSpotLieCard;
  lang: 'en' | 'hi';
  onComplete: (res: ActivityCompleteProps) => void;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => setPicked(null), [card.id]);

  const order = useMemo(
    () => deterministicShuffle(card.statements.map((st, origIdx) => ({ st, origIdx })), card.id),
    [card]
  );

  const pick = (origIdx: number) => {
    if (picked !== null) return;
    setPicked(origIdx);
    const ok = origIdx === card.lie_idx;
    onComplete({
      missed: !ok,
      missedFactKeys: !ok && card.factKey ? [card.factKey] : [],
    });
  };

  return (
    <div className="space-y-3.5">
      <p className="text-[14.5px] font-semibold leading-snug">
        {lang === 'hi' ? card.prompt_hi : card.prompt_en}
      </p>
      <div className="space-y-2.5">
        {order.map(({ st, origIdx }, visualIdx) => {
          const isLie = origIdx === card.lie_idx;
          const isSel = picked === origIdx;
          let border = 'var(--border)';
          let bg = 'var(--surface-2)';
          if (picked !== null) {
            if (isLie) {
              border = 'var(--danger)';
              bg = 'var(--danger-bg)';
            } else if (isSel) {
              border = 'var(--warning)';
              bg = 'var(--warning-bg)';
            } else {
              border = 'var(--success-border)';
              bg = 'color-mix(in srgb, var(--success-bg) 60%, transparent)';
            }
          }
          return (
            <button
              key={origIdx}
              type="button"
              disabled={picked !== null}
              onClick={() => pick(origIdx)}
              className="flex w-full items-start gap-3 rounded-xl border p-3.5 text-left text-[13.5px] leading-relaxed transition-[color,background-color,border-color,opacity,transform] hover:border-[var(--border-strong)]"
              style={{ borderColor: border, backgroundColor: bg }}
            >
              <span
                className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg font-mono text-[11px] font-semibold"
                style={{ backgroundColor: 'var(--surface)', color: 'var(--text-secondary)' }}
              >
                {visualIdx + 1}
              </span>
              <span className="min-w-0 flex-1 font-medium">{lang === 'hi' ? st.hi : st.en}</span>
              {picked !== null && (
                <span
                  className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase"
                  style={{
                    backgroundColor: isLie ? 'var(--danger-bg)' : 'var(--success-bg)',
                    color: isLie ? 'var(--danger)' : 'var(--success)',
                  }}
                >
                  {isLie ? <XCircle className="h-3 w-3" aria-hidden="true" /> : <CheckCircle2 className="h-3 w-3" aria-hidden="true" />}
                  {isLie ? 'Lie / Trap' : 'True'}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {picked !== null && (
        <div
          className="rounded-xl border px-4 py-3 text-xs leading-relaxed"
          style={{
            borderColor: picked === card.lie_idx ? 'var(--success-border)' : 'var(--danger-border)',
            backgroundColor: picked === card.lie_idx ? 'var(--success-bg)' : 'var(--danger-bg)',
          }}
        >
          <strong style={{ color: picked === card.lie_idx ? 'var(--success)' : 'var(--danger)' }}>
            {picked === card.lie_idx ? 'Sharp eye! Trap spotted. ' : 'Missed the trap! '}
          </strong>
          {lang === 'hi' ? card.why_hi : card.why_en}
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 4) STEP 5 · RAPID BUCKET SORT (2 Buckets · 4 Items)
 * ============================================================================ */
export function BucketSortCardView({
  card,
  lang,
  onComplete,
}: {
  card: GsBucketCard;
  lang: 'en' | 'hi';
  onComplete: (res: ActivityCompleteProps) => void;
}) {
  const items = useMemo(
    () => deterministicShuffle(card.items.map((it, origIdx) => ({ it, origIdx })), card.id),
    [card]
  );
  const [idx, setIdx] = useState(0);
  const [sorted, setSorted] = useState<Array<{ label: string; b: number; ok: boolean }>>([]);
  const [flash, setFlash] = useState<{ b: number; ok: boolean } | null>(null);

  useEffect(() => {
    setIdx(0);
    setSorted([]);
    setFlash(null);
  }, [card.id]);

  const cur = items[idx];
  const done = sorted.length >= items.length;

  const choose = (bIdx: number) => {
    if (!cur || done || flash) return;
    const ok = bIdx === cur.it.bucket_idx;
    const label = lang === 'hi' ? cur.it.hi : cur.it.en;
    setFlash({ b: bIdx, ok });
    const nextSorted = [...sorted, { label, b: cur.it.bucket_idx, ok }];
    window.setTimeout(() => {
      setSorted(nextSorted);
      setFlash(null);
      setIdx((i) => i + 1);
      if (nextSorted.length >= items.length) {
        onComplete({ missed: nextSorted.some((s) => !s.ok) });
      }
    }, 320);
  };

  return (
    <div className="space-y-4">
      <p className="text-[14px] font-semibold">{lang === 'hi' ? card.prompt_hi : card.prompt_en}</p>

      {!done && cur ? (
        <div
          className="rounded-2xl border p-5 text-center"
          style={{
            borderColor: 'var(--border-strong)',
            backgroundColor: 'var(--surface-2)',
          }}
        >
          <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
            Item {idx + 1} of {items.length} · Tap right bucket
          </div>
          <div className="mt-2 text-lg font-medium tracking-tight">
            {lang === 'hi' ? cur.it.hi : cur.it.en}
          </div>
        </div>
      ) : (
        <div
          className="rounded-xl border px-4 py-3 text-center text-xs font-semibold"
          style={{
            borderColor: sorted.every((x) => x.ok) ? 'var(--success-border)' : 'var(--warning-border)',
            backgroundColor: sorted.every((x) => x.ok) ? 'var(--success-bg)' : 'var(--warning-bg)',
            color: sorted.every((x) => x.ok) ? 'var(--success)' : 'var(--warning)',
          }}
        >
          Sorted {sorted.filter((x) => x.ok).length}/{items.length} correctly!
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        {card.buckets.map((bName, bIdx) => {
          const placed = sorted.filter((s) => s.b === bIdx);
          const flashOk = flash?.b === bIdx && flash.ok;
          const flashMiss = flash?.b === bIdx && !flash.ok;
          return (
            <button
              key={bName}
              type="button"
              disabled={done}
              onClick={() => choose(bIdx)}
              className="flex min-h-[120px] flex-col rounded-xl border p-3 text-left transition-[color,background-color,border-color,opacity,transform] active:scale-[0.98]"
              style={{
                borderColor: flashOk ? 'var(--success)' : flashMiss ? 'var(--danger)' : 'var(--border)',
                backgroundColor: flashOk
                  ? 'var(--success-bg)'
                  : flashMiss
                    ? 'var(--danger-bg)'
                    : 'var(--surface-2)',
              }}
            >
              <div className="mb-2 text-xs font-medium" style={{ color: 'var(--accent)' }}>
                {bName}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {placed.map((p, pi) => (
                  <span
                    key={pi}
                    className="rounded-md px-2 py-0.5 text-[11px] font-semibold"
                    style={{
                      backgroundColor: p.ok ? 'var(--success-bg)' : 'var(--danger-bg)',
                      color: p.ok ? 'var(--success)' : 'var(--danger)',
                    }}
                  >
                    {p.ok ? '✓ ' : '✗ '}{p.label}
                  </span>
                ))}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ============================================================================
 * 5) STEP 7 (VARIANT) · SHUFFLED BILINGUAL CLOZE MCQ (113 Episodes)
 * ============================================================================ */
export function ClozeMcqCardView({
  cardId,
  items,
  lang,
  onComplete,
}: {
  cardId: string;
  items: GsClozeMcqItem[];
  lang: 'en' | 'hi';
  onComplete: (res: ActivityCompleteProps) => void;
}) {
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [misses, setMisses] = useState<string[]>([]);
  const [okCount, setOkCount] = useState(0);

  useEffect(() => {
    setIdx(0);
    setPicked(null);
    setMisses([]);
    setOkCount(0);
  }, [cardId]);

  const cur = items[idx];
  const opts = useMemo(() => {
    if (!cur) return [];
    const list = lang === 'hi' ? cur.options_hi : cur.options_en;
    return deterministicShuffle(
      list.map((txt, origIdx) => ({ txt, origIdx })),
      `${cardId}-${idx}`
    );
  }, [cardId, cur, idx, lang]);

  if (!cur) return null;
  const pick = (origIdx: number) => {
    if (picked !== null) return;
    setPicked(origIdx);
    const ok = origIdx === cur.ans_idx;
    const nextMiss = !ok && cur.factKey ? [...misses, cur.factKey] : misses;
    const nextOk = okCount + (ok ? 1 : 0);
    setMisses(nextMiss);
    setOkCount(nextOk);
    if (idx + 1 >= items.length) {
      onComplete({ missed: nextMiss.length > 0 || nextOk < items.length, missedFactKeys: nextMiss });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-secondary)' }}>
        <span className="font-semibold">Recall {idx + 1} of {items.length}</span>
        <span className="font-mono font-semibold tabular-nums" style={{ color: 'var(--success)' }}>
          {okCount}/{items.length} locked
        </span>
      </div>
      <p className="text-[15.5px] font-semibold leading-relaxed">
        {lang === 'hi' ? cur.prompt_hi : cur.prompt_en}
      </p>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {opts.map(({ txt, origIdx }) => {
          const isAns = origIdx === cur.ans_idx;
          const isSel = picked === origIdx;
          let border = 'var(--border)';
          let bg = 'var(--surface-2)';
          if (picked !== null) {
            if (isAns) { border = 'var(--success)'; bg = 'var(--success-bg)'; }
            else if (isSel) { border = 'var(--danger)'; bg = 'var(--danger-bg)'; }
          }
          return (
            <button
              key={origIdx}
              type="button"
              disabled={picked !== null}
              onClick={() => pick(origIdx)}
              className="flex items-center justify-between gap-2 rounded-xl border px-3.5 py-3 text-left text-[13px] font-semibold transition-[color,background-color,border-color,opacity,transform] hover:border-[var(--border-strong)]"
              style={{ borderColor: border, backgroundColor: bg }}
            >
              <span>{txt}</span>
              {picked !== null && isAns && <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: 'var(--success)' }} aria-hidden="true" />}
              {picked !== null && isSel && !isAns && <XCircle className="h-4 w-4 shrink-0" style={{ color: 'var(--danger)' }} aria-hidden="true" />}
            </button>
          );
        })}
      </div>
      {picked !== null && idx + 1 < items.length && (
        <button
          type="button"
          onClick={() => { setIdx((i) => i + 1); setPicked(null); }}
          className="btn-cta w-full rounded-xl py-2.5 text-xs font-semibold"
        >
          Next Recall Prompt →
        </button>
      )}
    </div>
  );
}

/* ============================================================================
 * 6) STEP 11 · ODD ONE OUT (2×2 Tactile Grid)
 * ============================================================================ */
export function OddOneCardView({
  card,
  lang,
  onComplete,
}: {
  card: GsOddOneCard;
  lang: 'en' | 'hi';
  onComplete: (res: ActivityCompleteProps) => void;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => setPicked(null), [card.id]);
  const shuffled = useMemo(
    () => deterministicShuffle(card.items.map((it, origIdx) => ({ it, origIdx })), card.id),
    [card]
  );

  const pick = (origIdx: number) => {
    if (picked !== null) return;
    setPicked(origIdx);
    const ok = origIdx === card.odd_idx;
    onComplete({
      missed: !ok,
      missedFactKeys: !ok && card.factKey ? [card.factKey] : [],
    });
  };

  return (
    <div className="space-y-4">
      <p className="text-[14.5px] font-semibold leading-snug">
        {lang === 'hi' ? card.prompt_hi : card.prompt_en}
      </p>
      <div className="grid grid-cols-2 gap-2.5">
        {shuffled.map(({ it, origIdx }) => {
          const isOdd = origIdx === card.odd_idx;
          const isSel = picked === origIdx;
          let border = 'var(--border)';
          let bg = 'var(--surface-2)';
          if (picked !== null) {
            if (isOdd) { border = 'var(--danger)'; bg = 'var(--danger-bg)'; }
            else if (isSel) { border = 'var(--warning)'; bg = 'var(--warning-bg)'; }
            else { border = 'var(--success-border)'; bg = 'color-mix(in srgb, var(--success-bg) 60%, transparent)'; }
          }
          return (
            <button
              key={origIdx}
              type="button"
              disabled={picked !== null}
              onClick={() => pick(origIdx)}
              className="flex min-h-[72px] flex-col items-center justify-center rounded-xl border p-3.5 text-center text-[13.5px] font-semibold transition-[color,background-color,border-color,opacity,transform] hover:border-[var(--border-strong)]"
              style={{ borderColor: border, backgroundColor: bg }}
            >
              <span>{lang === 'hi' ? it.hi : it.en}</span>
              {picked !== null && (
                <span className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold uppercase" style={{ color: isOdd ? 'var(--danger)' : 'var(--success)' }}>
                  {isOdd ? <XCircle className="h-3 w-3" aria-hidden="true" /> : <CheckCircle2 className="h-3 w-3" aria-hidden="true" />}
                  {isOdd ? 'Odd One' : 'Group'}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {picked !== null && (
        <div
          className="rounded-xl border px-4 py-3 text-xs leading-relaxed"
          style={{
            borderColor: picked === card.odd_idx ? 'var(--success-border)' : 'var(--danger-border)',
            backgroundColor: picked === card.odd_idx ? 'var(--success-bg)' : 'var(--danger-bg)',
          }}
        >
          <strong style={{ color: picked === card.odd_idx ? 'var(--success)' : 'var(--danger)' }}>
            {picked === card.odd_idx ? 'Spot on! ' : 'Not that one. '}
          </strong>
          {lang === 'hi' ? card.why_hi : card.why_en}
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 7) STEP 12 · 3-SEC PHOTOGRAPHIC FLASH (ALL 4 MASKED + 2 EXTRA DISTRACTORS)
 * ============================================================================ */
export function FlashPeekCardView({
  card,
  lang,
  onComplete,
}: {
  card: GsFlashPeekCard;
  lang: 'en' | 'hi';
  onComplete: (res: ActivityCompleteProps) => void;
}) {
  const peekMs = Math.max(1800, card.peek_ms || 3000);
  const [phase, setPhase] = useState<'peek' | 'quiz' | 'done'>('peek');
  const [peekCycle, setPeekCycle] = useState(0);
  const [leftMs, setLeftMs] = useState(peekMs);
  const [targetIdx, setTargetIdx] = useState(0);
  const [solved, setSolved] = useState<Record<number, boolean>>({});
  const [missedKeys, setMissedKeys] = useState<string[]>([]);
  const [flashWrong, setFlashWrong] = useState<string | null>(null);

  useEffect(() => {
    setPhase('peek');
    setLeftMs(peekMs);
    setTargetIdx(0);
    setSolved({});
    setMissedKeys([]);
    setFlashWrong(null);
  }, [card.id, peekMs]);

  useEffect(() => {
    if (phase !== 'peek') return;
    const end = Date.now() + peekMs;
    const t = window.setInterval(() => {
      const rem = Math.max(0, end - Date.now());
      setLeftMs(rem);
      if (rem <= 0) {
        window.clearInterval(t);
        setPhase('quiz');
      }
    }, 60);
    return () => window.clearInterval(t);
  }, [card.id, peekMs, peekCycle, phase]);

  // Build 6-choice shuffled grid (4 real clues + 2 extra distractors — zero elimination leak!)
  const choices = useMemo(() => {
    const real = card.grid.map((g, i) => ({
      key: `r-${i}`,
      text: lang === 'hi' ? g.clue_hi : g.clue_en,
      isRealIdx: i,
    }));
    const dist = (card.distractors ?? []).map((d, i) => ({
      key: `d-${i}`,
      text: lang === 'hi' ? d.hi : d.en,
      isRealIdx: -1,
    }));
    return deterministicShuffle([...real, ...dist], `${card.id}-${lang}`);
  }, [card, lang]);

  const activeItem = card.grid[targetIdx];
  const pct = Math.max(0, Math.min(100, (leftMs / peekMs) * 100));

  const chooseClue = (choice: (typeof choices)[number]) => {
    if (phase !== 'quiz' || !activeItem) return;
    if (choice.isRealIdx === targetIdx) {
      const nextSolved = { ...solved, [targetIdx]: true };
      setSolved(nextSolved);
      setFlashWrong(null);
      const nextIdx = card.grid.findIndex((_, i) => !nextSolved[i]);
      if (nextIdx === -1) {
        setPhase('done');
        onComplete({ missed: missedKeys.length > 0, missedFactKeys: missedKeys });
      } else {
        setTargetIdx(nextIdx);
      }
    } else {
      setFlashWrong(choice.key);
      if (activeItem.factKey && !missedKeys.includes(activeItem.factKey)) {
        setMissedKeys((prev) => [...prev, activeItem.factKey!]);
      }
      window.setTimeout(() => setFlashWrong(null), 420);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13.5px] font-semibold">
          {phase === 'peek'
            ? (lang === 'hi' ? card.prompt_hi : card.prompt_en)
            : phase === 'done'
              ? 'Photographic flash locked!'
              : `Match the hidden clue for "${activeItem?.label}"`}
        </p>
        {phase === 'peek' ? (
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums" style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}>
              <Eye className="h-3 w-3" aria-hidden="true" />
              {(leftMs / 1000).toFixed(1)}s
            </span>
            <button
              type="button"
              onClick={() => setPhase('quiz')}
              className="btn-subtle min-h-[28px] rounded-lg px-2.5 text-[11px] font-semibold"
            >
              Ready — show now
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setLeftMs(peekMs);
              setTargetIdx(0);
              setSolved({});
              setMissedKeys([]);
              setPhase('peek');
              setPeekCycle((c) => c + 1);
            }}
            className="btn-subtle inline-flex min-h-[28px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Re-flash
          </button>
        )}
      </div>

      {phase === 'peek' && (
        <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
          <div className="h-full rounded-full transition-[width] duration-75" style={{ width: `${pct}%`, background: 'linear-gradient(90deg, var(--warning), var(--danger))' }} />
        </div>
      )}

      {/* 4 Anchor Tiles — ALL clues masked in quiz phase */}
      <div className="grid grid-cols-2 gap-2.5">
        {card.grid.map((g, i) => {
          const isRevealed = phase === 'peek' || phase === 'done' || solved[i];
          const isTarget = phase === 'quiz' && i === targetIdx;
          return (
            <div
              key={g.label}
              className="rounded-xl border p-3 transition-[color,background-color,border-color,opacity,transform]"
              style={{
                borderColor: solved[i] ? 'var(--success)' : isTarget ? 'var(--accent)' : 'var(--border)',
                backgroundColor: solved[i]
                  ? 'var(--success-bg)'
                  : isTarget
                    ? 'var(--accent-bg)'
                    : 'var(--surface-2)',
              }}
            >
              <div className="font-mono text-xs font-extrabold" style={{ color: isTarget ? 'var(--accent)' : 'var(--text)' }}>
                {g.label}
              </div>
              <div className="mt-1 flex items-center gap-1 text-[12px]" style={{ color: isRevealed ? 'var(--text-secondary)' : 'var(--text-muted)' }}>
                {isRevealed ? (
                  lang === 'hi' ? g.clue_hi : g.clue_en
                ) : (
                  <>
                    <EyeOff className="h-3 w-3 opacity-60" aria-hidden="true" />
                    <span className="tracking-widest opacity-70">••••••</span>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* 6 Shuffled Choices (4 Real + 2 Extra Traps) */}
      {phase === 'quiz' && (
        <div className="space-y-2">
          <div className="text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            6 Choices (includes 2 extra traps)
          </div>
          <div className="grid grid-cols-2 gap-2">
            {choices.map((c) => (
              <button
                key={c.key}
                type="button"
                onClick={() => chooseClue(c)}
                className="rounded-xl border px-3 py-2.5 text-left text-[12px] font-semibold transition-[color,background-color,border-color,opacity,transform] hover:border-[var(--border-strong)] active:scale-[0.98]"
                style={{
                  borderColor: flashWrong === c.key ? 'var(--danger)' : 'var(--border)',
                  backgroundColor: flashWrong === c.key ? 'var(--danger-bg)' : 'var(--surface)',
                }}
              >
                {c.text}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 8) STEP 13 · 2.5s SILENT VISUAL RECALL PULSE (ZERO ROBOTIC TTS!)
 * ============================================================================ */
export function RecallPingCardView({
  card,
  lang,
  onComplete,
}: {
  card: GsRecallPingCard;
  lang: 'en' | 'hi';
  onComplete: (res: ActivityCompleteProps) => void;
}) {
  const waitMs = Math.max(1500, card.countdown_ms || 2500);
  const [idx, setIdx] = useState(0);
  const [leftMs, setLeftMs] = useState(waitMs);
  const [phase, setPhase] = useState<'pulse' | 'ready' | 'revealed'>('pulse');
  const [missedKeys, setMissedKeys] = useState<string[]>([]);
  const [gotCount, setGotCount] = useState(0);

  useEffect(() => {
    setIdx(0);
    setMissedKeys([]);
    setGotCount(0);
  }, [card.id]);

  useEffect(() => {
    setPhase('pulse');
    setLeftMs(waitMs);
    const end = Date.now() + waitMs;
    const t = window.setInterval(() => {
      const rem = Math.max(0, end - Date.now());
      setLeftMs(rem);
      if (rem <= 0) {
        window.clearInterval(t);
        setPhase('ready');
      }
    }, 60);
    return () => window.clearInterval(t);
  }, [card.id, idx, waitMs]);

  const cur = card.prompts[idx];
  if (!cur) return null;
  const r = 24;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - leftMs / waitMs);

  const grade = (ok: boolean) => {
    const nextMiss = !ok && cur.factKey ? [...missedKeys, cur.factKey] : missedKeys;
    const nextOk = gotCount + (ok ? 1 : 0);
    setMissedKeys(nextMiss);
    setGotCount(nextOk);
    if (idx + 1 >= card.prompts.length) {
      onComplete({ missed: nextMiss.length > 0 || nextOk < card.prompts.length, missedFactKeys: nextMiss });
    } else {
      setIdx((i) => i + 1);
    }
  };

  return (
    <div
      className="rounded-2xl border p-5 text-center sm:p-7"
      style={{
        borderColor: 'var(--border-strong)',
        backgroundColor: 'var(--surface-2)',
      }}
    >
      <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--text-muted)' }}>
        <span className="font-medium">Silent recall pulse</span>
        <span className="font-mono tabular-nums">{idx + 1}/{card.prompts.length}</span>
      </div>

      <p className="mx-auto mt-4 max-w-md text-[16px] font-semibold leading-relaxed sm:text-[18px]">
        {lang === 'hi' ? cur.q_hi : cur.q_en}
      </p>

      {phase === 'pulse' && (
        <div className="mt-5 flex flex-col items-center gap-2">
          <div className="relative flex h-16 w-16 items-center justify-center">
            <svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true">
              <circle cx="32" cy="32" r={r} fill="none" stroke="var(--surface)" strokeWidth="4" />
              <circle
                cx="32" cy="32" r={r} fill="none"
                stroke="var(--accent)" strokeWidth="4" strokeLinecap="round"
                strokeDasharray={circ} strokeDashoffset={offset}
                transform="rotate(-90 32 32)"
              />
            </svg>
            <span className="absolute font-mono text-sm font-semibold tabular-nums" style={{ color: 'var(--accent)' }}>
              {(leftMs / 1000).toFixed(1)}
            </span>
          </div>
          <span className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
            Think silently — or reveal whenever ready
          </span>
          <button
            type="button"
            onClick={() => setPhase('revealed')}
            className="btn-subtle mt-1 inline-flex min-h-[32px] items-center gap-1.5 rounded-lg px-3 text-[11.5px] font-semibold"
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            Ready — show now
          </button>
        </div>
      )}

      {phase === 'ready' && (
        <button
          type="button"
          onClick={() => setPhase('revealed')}
          className="btn-cta mt-5 inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-semibold"
        >
          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          Reveal Answer
        </button>
      )}

      {phase === 'revealed' && (
        <div className="mt-5 space-y-4">
          <div
            className="mx-auto max-w-md rounded-xl border px-4 py-3 text-[15px] font-extrabold"
            style={{ borderColor: 'var(--success-border)', backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
          >
            {lang === 'hi' ? cur.a_hi : cur.a_en}
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => grade(false)}
              className="btn-subtle inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold"
              style={{ borderColor: 'var(--danger-border)', color: 'var(--danger)' }}
            >
              <XCircle className="h-4 w-4" aria-hidden="true" />
              Missed It
            </button>
            <button
              type="button"
              onClick={() => grade(true)}
              className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl text-xs font-semibold"
              style={{ backgroundColor: 'var(--success)', color: 'var(--bg)' }}
            >
              <Check className="h-4 w-4" aria-hidden="true" />
              Got It!
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 9) STEP 14 · ADAPTIVE PERSONAL REVENGE ROUND (Powered by fact_bank)
 * ============================================================================ */
export function RevengeRoundCardView({
  card,
  factBank,
  missedFactKeys,
  lang,
  onComplete,
}: {
  card: GsRevengeCard;
  factBank?: Record<string, GsFactBankEntry>;
  missedFactKeys: string[];
  lang: 'en' | 'hi';
  onComplete: (res: ActivityCompleteProps) => void;
}) {
  const drills = useMemo(() => {
    if (!factBank) return [];
    const seen = new Set<string>();
    const out: Array<{ key: string; q: string; a: string; distractors: string[] }> = [];
    for (const fk of missedFactKeys) {
      if (seen.has(fk)) continue;
      seen.add(fk);
      const entry = factBank[fk];
      if (!entry) continue;
      const q = entry.q_en
        ? (lang === 'hi' ? entry.q_hi || entry.q_en : entry.q_en)
        : entry.label
          ? `What matches "${entry.label}"?`
          : '';
      const a = entry.a_en
        ? (lang === 'hi' ? entry.a_hi || entry.a_en : entry.a_en)
        : (lang === 'hi' ? entry.hi || entry.en || '' : entry.en || '');
      if (!q || !a) continue;
      const pool = Object.entries(factBank)
        .filter(([k]) => k !== fk)
        .map(([, v]) => (v.a_en ? (lang === 'hi' ? v.a_hi || v.a_en : v.a_en) : (lang === 'hi' ? v.hi || v.en : v.en)))
        .filter((s): s is string => Boolean(s && s !== a));
      const distractors = deterministicShuffle(Array.from(new Set(pool)), `${card.id}-${fk}`).slice(0, 3);
      out.push({ key: fk, q, a, distractors });
    }
    return out;
  }, [card.id, factBank, lang, missedFactKeys]);

  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [fixed, setFixed] = useState(0);
  const doneRef = useRef(false);

  // Stabilize option order per card & drill key (never reshuffle on re-render!)
  const optsByKey = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const d of drills) {
      map[d.key] = deterministicShuffle([d.a, ...d.distractors], `${card.id}-${d.key}-opts`);
    }
    return map;
  }, [card.id, drills]);

  useEffect(() => {
    if (drills.length === 0 && !doneRef.current) {
      doneRef.current = true;
      onComplete({ missed: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drills.length, card.id]);

  if (drills.length === 0) {
    return (
      <div
        className="rounded-2xl border p-6 text-center sm:p-8"
        style={{
          borderColor: 'var(--success-border)',
          backgroundColor: 'var(--surface-2)',
        }}
      >
        <div
          className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-xl"
          style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
        >
          <Trophy className="h-5 w-5" aria-hidden="true" />
        </div>
        <h3 className="mt-3 text-lg font-medium tracking-tight">Flawless episode clear</h3>
        <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          Zero personal traps triggered in this episode. Select Complete to record your XP.
        </p>
      </div>
    );
  }

  const cur = drills[idx];
  const opts = optsByKey[cur.key] ?? [cur.a, ...cur.distractors];

  const choose = (val: string) => {
    if (picked !== null) return;
    setPicked(val);
    const ok = val === cur.a;
    if (ok) setFixed((f) => f + 1);
    if (idx + 1 >= drills.length) {
      onComplete({ missed: !ok });
    }
  };

  return (
    <div className="space-y-4">
      <div
        className="flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs"
        style={{ borderColor: 'var(--danger-border)', backgroundColor: 'var(--danger-bg)' }}
      >
        <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: 'var(--danger)' }}>
          <Flame className="h-3.5 w-3.5" aria-hidden="true" />
          Personal Revenge · {idx + 1}/{drills.length}
        </span>
        <span className="font-mono font-semibold tabular-nums" style={{ color: 'var(--success)' }}>
          {fixed} neutralized
        </span>
      </div>
      <p className="text-[15px] font-semibold leading-snug">{cur.q}</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {opts.map((opt) => {
          const isAns = opt === cur.a;
          const isSel = picked === opt;
          let border = 'var(--border)';
          let bg = 'var(--surface-2)';
          if (picked !== null) {
            if (isAns) { border = 'var(--success)'; bg = 'var(--success-bg)'; }
            else if (isSel) { border = 'var(--danger)'; bg = 'var(--danger-bg)'; }
          }
          return (
            <button
              key={opt}
              type="button"
              disabled={picked !== null}
              onClick={() => choose(opt)}
              className="flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-[13px] font-semibold transition-[color,background-color,border-color,opacity,transform] hover:border-[var(--border-strong)]"
              style={{ borderColor: border, backgroundColor: bg }}
            >
              <span>{opt}</span>
              {picked !== null && isAns && <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: 'var(--success)' }} aria-hidden="true" />}
              {picked !== null && isSel && !isAns && <XCircle className="h-4 w-4 shrink-0" style={{ color: 'var(--danger)' }} aria-hidden="true" />}
            </button>
          );
        })}
      </div>
      {picked !== null && picked !== cur.a && (
        <div
          className="rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed"
          style={{ borderColor: 'var(--danger-border)', backgroundColor: 'var(--danger-bg)' }}
        >
          <strong style={{ color: 'var(--danger)' }}>Correct match: </strong>
          <span style={{ color: 'var(--text)' }}>{cur.a}</span>
        </div>
      )}
      {picked !== null && idx + 1 < drills.length && (
        <button
          type="button"
          onClick={() => { setIdx((i) => i + 1); setPicked(null); }}
          className="btn-cta w-full rounded-xl py-2.5 text-xs font-semibold"
        >
          Next Trap →
        </button>
      )}
      {picked === null && (
        <p className="inline-flex items-center gap-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
          <ShieldAlert className="h-3 w-3" aria-hidden="true" />
          Pulled automatically from facts you missed earlier in this episode.
        </p>
      )}
    </div>
  );
}
