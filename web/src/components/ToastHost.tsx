import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Info, AlertCircle } from 'lucide-react';

export type ToastTone = 'info' | 'success' | 'warning';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
  action?: ToastAction;
  durationMs: number;
}

const EVENT_NAME = 'cgl_buddy_toast';
let nextId = 1;

/** Dispatches a lightweight non-blocking toast without triggering global store re-renders. */
export function emitToast(
  message: string,
  tone: ToastTone = 'info',
  opts?: { action?: ToastAction; durationMs?: number }
) {
  if (typeof window === 'undefined') return;
  const durationMs = opts?.durationMs ?? (opts?.action ? 4200 : 2800);
  window.dispatchEvent(
    new CustomEvent<Omit<ToastItem, 'id'>>(EVENT_NAME, {
      detail: { message, tone, action: opts?.action, durationMs },
    })
  );
}

export function ToastHost() {
  const [items, setItems] = useState<ToastItem[]>([]);
  const [pausedIds, setPausedIds] = useState<Set<number>>(() => new Set());
  const timersRef = useRef<Map<number, { timerId: number | null; remaining: number; startedAt: number }>>(new Map());

  const dismiss = (id: number) => {
    const entry = timersRef.current.get(id);
    if (entry?.timerId) window.clearTimeout(entry.timerId);
    timersRef.current.delete(id);
    setPausedIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    setItems((prev) => prev.filter((x) => x.id !== id));
  };

  const pause = (id: number) => {
    const entry = timersRef.current.get(id);
    if (!entry || entry.timerId === null) return;
    window.clearTimeout(entry.timerId);
    entry.timerId = null;
    entry.remaining = Math.max(150, entry.remaining - (Date.now() - entry.startedAt));
    setPausedIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  };

  const resume = (id: number) => {
    const entry = timersRef.current.get(id);
    if (!entry || entry.timerId !== null) return;
    entry.startedAt = Date.now();
    entry.timerId = window.setTimeout(() => {
      timersRef.current.delete(id);
      setPausedIds((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      setItems((prev) => prev.filter((x) => x.id !== id));
    }, entry.remaining);
    setPausedIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  useEffect(() => {
    const onToast = (e: Event) => {
      const detail = (e as CustomEvent<Omit<ToastItem, 'id'>>).detail;
      if (!detail?.message) return;
      const id = nextId++;
      const dur = Math.max(1500, detail.durationMs ?? 2800);
      setItems((prev) => [
        ...prev.slice(-2),
        { id, message: detail.message, tone: detail.tone ?? 'info', action: detail.action, durationMs: dur },
      ]);
      const timerId = window.setTimeout(() => {
        timersRef.current.delete(id);
        setItems((prev) => prev.filter((x) => x.id !== id));
      }, dur);
      timersRef.current.set(id, { timerId, remaining: dur, startedAt: Date.now() });
    };
    window.addEventListener(EVENT_NAME, onToast);
    return () => {
      window.removeEventListener(EVENT_NAME, onToast);
      timersRef.current.forEach((entry) => {
        if (entry.timerId !== null) window.clearTimeout(entry.timerId);
      });
      timersRef.current.clear();
    };
  }, []);

  if (!items.length) return null;

  return (
    <div
      className="pointer-events-none fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-1/2 z-[100] flex w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 flex-col items-center gap-2 lg:bottom-[4.5rem] lg:left-auto lg:right-5 lg:top-auto lg:translate-x-0 lg:items-end"
      aria-live="polite"
      aria-atomic="false"
    >
      {items.map((t) => {
        const Icon = t.tone === 'success' ? CheckCircle2 : t.tone === 'warning' ? AlertCircle : Info;
        const accent = t.tone === 'success' ? 'var(--success)' : t.tone === 'warning' ? 'var(--warning)' : 'var(--accent)';
        const borderTone =
          t.tone === 'success'
            ? 'var(--success-border)'
            : t.tone === 'warning'
              ? 'var(--warning-border)'
              : 'var(--border-strong)';
        const isPaused = pausedIds.has(t.id);
        return (
          <div
            key={t.id}
            onClick={() => dismiss(t.id)}
            onMouseEnter={() => pause(t.id)}
            onMouseLeave={() => resume(t.id)}
            onFocus={() => pause(t.id)}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) resume(t.id);
            }}
            title="Click to dismiss"
            className="toast-enter pointer-events-auto relative flex cursor-pointer items-center gap-2 overflow-hidden rounded-xl border px-3.5 py-2.5 text-xs font-medium"
            style={{
              backgroundColor: 'var(--overlay-glass, var(--surface-solid))',
              backdropFilter: 'blur(20px) saturate(180%)',
              WebkitBackdropFilter: 'blur(20px) saturate(180%)',
              borderColor: borderTone,
              boxShadow: `inset 3px 0 0 ${accent}, var(--ao-contact), var(--ao-diffuse)`,
              color: 'var(--text)',
            }}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: accent }} aria-hidden="true" />
            <span>{t.message}</span>
            {t.action && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  t.action?.onClick();
                  dismiss(t.id);
                }}
                className="ml-1 shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-opacity hover:opacity-85"
                style={{
                  borderColor: accent,
                  backgroundColor: 'var(--surface-2)',
                  color: accent,
                }}
              >
                {t.action.label}
              </button>
            )}
            <span
              className="toast-progress pointer-events-none absolute inset-x-0 bottom-0 h-[2px] origin-left opacity-65"
              style={{
                backgroundColor: accent,
                animationDuration: `${t.durationMs}ms`,
                animationPlayState: isPaused ? 'paused' : 'running',
              }}
              aria-hidden="true"
            />
          </div>
        );
      })}
    </div>
  );
}
