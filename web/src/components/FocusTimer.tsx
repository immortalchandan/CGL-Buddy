import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Timer } from 'lucide-react';
import { emitToast } from '@/components/ToastHost';
import { useAppStore } from '@/store/useAppStore';

export function FocusTimer() {
  const { addFocusedMinutes } = useAppStore();
  const [open, setOpen] = useState(false);
  const [preset, setPreset] = useState<25 | 50>(25);
  const [secsLeft, setSecsLeft] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setSecsLeft((s) => Math.max(0, s - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [running]);

  useEffect(() => {
    if (!running || secsLeft > 0) return;
    setRunning(false);
    setSecsLeft(preset * 60);
    addFocusedMinutes(preset);
    emitToast(`${preset}m focus session logged`, 'success');
  }, [running, secsLeft, preset, addFocusedMinutes]);

  const mm = String(Math.floor(secsLeft / 60)).padStart(2, '0');
  const ss = String(secsLeft % 60).padStart(2, '0');

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="btn-ghost inline-flex h-9 items-center gap-1.5 px-2 text-xs font-semibold tabular-nums"
        aria-label="Focus timer"
        aria-expanded={open}
        title="Pomodoro focus timer"
        style={running ? { color: 'var(--accent)', backgroundColor: 'var(--accent-bg)' } : undefined}
      >
        {running && (
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: 'var(--accent)', boxShadow: '0 0 0 3px var(--accent-bg)' }}
            aria-hidden="true"
          />
        )}
        <Timer className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className={running ? 'inline' : 'hidden xl:inline'}>
          {running ? `${mm}:${ss}` : `${preset}m`}
        </span>
      </button>

      {open && (
        <div
          className="reveal-pop topbar-glass absolute right-0 top-11 z-40 w-56 space-y-3 rounded-[16px] border p-3.5 text-xs shadow-xl"
          style={{ borderColor: 'var(--border-strong)', boxShadow: 'var(--shadow-hover)' }}
          role="dialog"
          aria-label="Focus timer controls"
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold">Focus timer</span>
            <div className="inline-flex rounded-md border p-0.5" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}>
              {([25, 50] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setRunning(false);
                    setPreset(m);
                    setSecsLeft(m * 60);
                  }}
                  className="rounded px-2 py-0.5 text-[11px] font-semibold"
                  style={{
                    backgroundColor: preset === m ? 'var(--surface)' : 'transparent',
                    color: preset === m ? 'var(--text)' : 'var(--text-secondary)',
                  }}
                >
                  {m}m
                </button>
              ))}
            </div>
          </div>

          <div className="font-display tabular-nums text-center text-2xl font-bold tracking-tight">
            {mm}:{ss}
          </div>

          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setRunning((r) => !r)}
              className="btn-cta inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold"
            >
              {running ? <Pause className="h-3 w-3" aria-hidden="true" /> : <Play className="h-3 w-3" aria-hidden="true" />}
              {running ? 'Pause' : 'Start'}
            </button>
            <button
              type="button"
              onClick={() => {
                setRunning(false);
                setSecsLeft(preset * 60);
              }}
              className="btn-subtle inline-flex h-7 w-7 items-center justify-center rounded-lg"
              aria-label="Reset timer"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <p className="text-center text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
            Completed sessions auto-log to your Dashboard.
          </p>
        </div>
      )}
    </div>
  );
}
