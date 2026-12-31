import { useEffect } from 'react';
import { Keyboard, X } from 'lucide-react';

const GROUPS: ReadonlyArray<{ title: string; rows: ReadonlyArray<[string, string]> }> = [
  {
    title: 'Global',
    rows: [
      ['Ctrl + K', 'Quick search & jump'],
      ['/', 'Focus search (Vault & OWS)'],
      ['Esc', 'Close Rough Sheet / modal'],
      ['?', 'Open this shortcuts sheet'],
    ],
  },
  {
    title: 'Topic Practice',
    rows: [
      ['A / B / C / D', 'Pick option (or 1–4)'],
      ['H / S / R', 'Hint / star Q / toggle Rough Sheet'],
      ['Right-click / Hold', 'Strike out option'],
      ['Enter / →', 'Next question'],
    ],
  },
  {
    title: 'Mock CBT Exam',
    rows: [
      ['1–4 / A–D', 'Pick option'],
      ['C / M', 'Clear / Mark & Next'],
      ['← / → (P / N)', 'Prev / Save & Next'],
    ],
  },
  {
    title: 'Blackbook OWS Flashcards',
    rows: [
      ['Space', 'Reveal / hide answer'],
      ['1 / 2 / 3', 'Rate Forgot / Hard / Knew It'],
      ['Swipe ← / →', 'Tablet Forgot / Knew It'],
    ],
  },
  {
    title: 'Command Palette',
    rows: [
      ['↑ / ↓', 'Move active selection'],
      ['Enter', 'Open highlighted item'],
      ['Esc', 'Dismiss palette'],
    ],
  },
];

export function ShortcutModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts"
      onClick={onClose}
    >
      <div
        className="modal-panel studio-card hero-surface max-h-[calc(100dvh-2rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-full max-w-lg space-y-4 overflow-y-auto overscroll-contain p-5 outline-none sm:p-6"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          }
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4" style={{ color: 'var(--accent)' }} aria-hidden="true" />
            <h2 className="text-base font-semibold tracking-tight">Keyboard shortcuts</h2>
          </div>
          <button
            type="button"
            autoFocus
            onClick={onClose}
            className="btn-subtle inline-flex h-8 w-8 items-center justify-center rounded-lg"
            aria-label="Close shortcuts dialog"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="grid-stagger grid grid-cols-1 gap-3 sm:grid-cols-2">
          {GROUPS.map((g) => (
            <div
              key={g.title}
              className={`studio-subcard space-y-2 p-3 ${g.title === 'Global' ? 'sm:col-span-2' : ''}`}
            >
              <div className="text-xs font-semibold" style={{ color: 'var(--accent)' }}>
                {g.title}
              </div>
              <div className={g.title === 'Global' ? 'grid grid-cols-1 gap-1.5 sm:grid-cols-2 sm:gap-x-5 sm:gap-y-1.5' : 'space-y-1.5'}>
                {g.rows.map(([keys, desc]) => (
                  <div key={keys} className="flex items-center justify-between gap-2 text-xs">
                    <span style={{ color: 'var(--text-secondary)' }}>{desc}</span>
                    <kbd
                      className="shrink-0 rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold"
                      style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
                    >
                      {keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
