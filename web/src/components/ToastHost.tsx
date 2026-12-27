import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Info, AlertCircle } from 'lucide-react';

export type ToastTone = 'info' | 'success' | 'warning';

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

const EVENT_NAME = 'cgl_buddy_toast';
let nextId = 1;

/** Dispatches a lightweight non-blocking toast without triggering global store re-renders. */
export function emitToast(message: string, tone: ToastTone = 'info') {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<Omit<ToastItem, 'id'>>(EVENT_NAME, { detail: { message, tone } }));
}

export function ToastHost() {
  const [items, setItems] = useState<ToastItem[]>([]);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    const onToast = (e: Event) => {
      const detail = (e as CustomEvent<{ message: string; tone: ToastTone }>).detail;
      if (!detail?.message) return;
      const id = nextId++;
      setItems((prev) => [...prev.slice(-2), { id, message: detail.message, tone: detail.tone ?? 'info' }]);
      const tid = window.setTimeout(() => {
        setItems((prev) => prev.filter((x) => x.id !== id));
        timersRef.current = timersRef.current.filter((t) => t !== tid);
      }, 2800);
      timersRef.current.push(tid);
    };
    window.addEventListener(EVENT_NAME, onToast);
    return () => {
      window.removeEventListener(EVENT_NAME, onToast);
      timersRef.current.forEach((t) => window.clearTimeout(t));
      timersRef.current = [];
    };
  }, []);

  if (!items.length) return null;

  return (
    <div
      className="pointer-events-none fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 flex-col items-center gap-2 lg:bottom-auto lg:left-auto lg:right-5 lg:top-[4.25rem] lg:translate-x-0 lg:items-end"
      aria-live="polite"
      aria-atomic="false"
    >
      {items.map((t) => {
        const Icon = t.tone === 'success' ? CheckCircle2 : t.tone === 'warning' ? AlertCircle : Info;
        const accent = t.tone === 'success' ? 'var(--success)' : t.tone === 'warning' ? 'var(--warning)' : 'var(--accent)';
        return (
          <div
            key={t.id}
            className="toast-enter pointer-events-auto relative flex items-center gap-2 overflow-hidden rounded-xl border px-3.5 py-2.5 text-xs font-medium shadow-lg"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border-strong)',
              boxShadow: `inset 3px 0 0 ${accent}, var(--shadow)`,
              color: 'var(--text)',
            }}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: accent }} aria-hidden="true" />
            <span>{t.message}</span>
            <span
              className="toast-progress pointer-events-none absolute inset-x-0 bottom-0 h-[2px] origin-left opacity-65"
              style={{ backgroundColor: accent }}
              aria-hidden="true"
            />
          </div>
        );
      })}
    </div>
  );
}
