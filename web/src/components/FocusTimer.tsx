import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Timer } from 'lucide-react';
import { emitToast } from '@/components/ToastHost';
import { useAppStore } from '@/store/useAppStore';

function playFocusChime() {
  try {
    const AudioCtx = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.6);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.62);
    window.setTimeout(() => void ctx.close().catch(() => undefined), 900);
  } catch {
    // ignore autoplay/audio restrictions
  }
}

export function FocusTimer() {
  const addFocusedMinutes = useAppStore((s) => s.addFocusedMinutes);
  const [open, setOpen] = useState(false);
  const [preset, setPreset] = useState<15 | 25 | 50>(25);
  const [secsLeft, setSecsLeft] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const endAtRef = useRef<number | null>(null);
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // Wall-clock deadline keeps timer accurate when iOS Safari suspends background tabs
  useEffect(() => {
    if (!running) {
      endAtRef.current = null;
      return;
    }
    if (endAtRef.current === null) {
      endAtRef.current = Date.now() + secsLeft * 1000;
    }
    const tick = () => {
      if (endAtRef.current === null) return;
      const rem = Math.max(0, Math.ceil((endAtRef.current - Date.now()) / 1000));
      setSecsLeft(rem);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    const onVis = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  useEffect(() => {
    if (!running || secsLeft > 0) return;
    endAtRef.current = null;
    setRunning(false);
    setSecsLeft(preset * 60);
    addFocusedMinutes(preset);
    playFocusChime();
    setAnnouncement(`${preset} minute focus session completed and logged.`);
    emitToast(`${preset}m focus session logged`, 'success');
  }, [running, secsLeft, preset, addFocusedMinutes]);

  const mm = String(Math.floor(secsLeft / 60)).padStart(2, '0');
  const ss = String(secsLeft % 60).padStart(2, '0');

  const savedTitleRef = useRef<string | null>(null);
  useEffect(() => {
    if (running) {
      if (savedTitleRef.current === null) savedTitleRef.current = document.title;
      document.title = `${mm}:${ss} · Focus — CGL-Buddy`;
    } else if (savedTitleRef.current !== null) {
      document.title = savedTitleRef.current;
      savedTitleRef.current = null;
    }
  }, [running, mm, ss]);
  useEffect(() => {
    return () => {
      if (savedTitleRef.current !== null) {
        document.title = savedTitleRef.current;
        savedTitleRef.current = null;
      }
    };
  }, []);

  const ringR = 46;
  const ringCirc = 2 * Math.PI * ringR;
  const progress = Math.max(0, Math.min(1, secsLeft / Math.max(1, preset * 60)));
  const ringOffset = ringCirc * (1 - progress);

  return (
    <div ref={wrapRef} className="relative shrink-0">
      <span className="sr-only" aria-live="polite" aria-atomic="true">{announcement}</span>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`btn-subtle inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg text-xs font-semibold tabular-nums xl:h-8 xl:min-h-0 ${running ? 'w-auto min-w-[76px] px-2.5' : 'w-10 xl:w-auto xl:min-w-[68px] xl:px-2.5'}`}
        aria-label={running ? `Focus timer: ${mm}:${ss} remaining` : 'Focus timer'}
        aria-expanded={open}
        aria-controls="focus-timer-popover"
        title="Pomodoro focus timer"
        style={running ? { color: 'var(--accent)', backgroundColor: 'var(--accent-bg)', borderColor: 'var(--border-strong)' } : undefined}
      >
        {running && (
          <span
            className="timer-beacon h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: 'var(--accent)' }}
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
          id="focus-timer-popover"
          className="popover-enter origin-top-right topbar-glass absolute right-0 top-full mt-2 z-40 w-56 space-y-3 rounded-[16px] border p-3.5 text-xs shadow-xl"
          style={{ borderColor: 'var(--border-strong)', boxShadow: 'var(--shadow-hover)' }}
          role="dialog"
          aria-label="Focus timer controls"
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold">Focus timer</span>
            <div
              role="group"
              aria-label="Timer duration"
              className="inline-flex rounded-md border p-0.5"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
            >
              {([15, 25, 50] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={preset === m}
                  onClick={() => {
                    endAtRef.current = null;
                    setRunning(false);
                    setPreset(m);
                    setSecsLeft(m * 60);
                    setAnnouncement(`Timer set to ${m} minutes.`);
                  }}
                  className="min-h-[40px] rounded px-2.5 py-1 text-[11px] font-semibold xl:min-h-[28px] xl:px-2 xl:py-0.5"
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

          <div className="relative mx-auto flex h-[112px] w-[112px] items-center justify-center">
            <svg width="112" height="112" viewBox="0 0 112 112" aria-hidden="true" className="absolute inset-0">
              <circle cx="56" cy="56" r={ringR} fill="none" stroke="var(--surface-2)" strokeWidth="4.5" />
              <circle
                cx="56"
                cy="56"
                r={ringR}
                fill="none"
                stroke={running ? 'var(--accent)' : 'var(--border-strong)'}
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeDasharray={ringCirc}
                strokeDashoffset={ringOffset}
                transform="rotate(-90 56 56)"
                className="transition-[stroke-dashoffset] duration-700 ease-linear motion-reduce:transition-none"
              />
            </svg>
            <div role="timer" aria-live="off" className="font-display tabular-nums text-[22px] font-semibold tracking-tight">
              {mm}:{ss}
            </div>
          </div>

          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() =>
                setRunning((r) => {
                  const next = !r;
                  setAnnouncement(next ? `Focus timer started for ${mm} minutes ${ss} seconds.` : 'Focus timer paused.');
                  return next;
                })
              }
              className="btn-cta inline-flex min-h-[40px] items-center gap-1 rounded-lg px-3.5 py-1.5 text-xs font-semibold xl:min-h-[32px]"
            >
              {running ? <Pause className="h-3 w-3" aria-hidden="true" /> : <Play className="h-3 w-3" aria-hidden="true" />}
              {running ? 'Pause' : 'Start'}
            </button>
            <button
              type="button"
              onClick={() => {
                endAtRef.current = null;
                setRunning(false);
                setSecsLeft(preset * 60);
                setAnnouncement(`Focus timer reset to ${preset} minutes.`);
              }}
              className="btn-subtle inline-flex h-10 w-10 items-center justify-center rounded-lg xl:h-8 xl:w-8"
              aria-label="Reset timer"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <p className="text-center text-[11px]" style={{ color: 'var(--text-muted)' }}>
            Completed sessions auto-log to your Dashboard.
          </p>
        </div>
      )}
    </div>
  );
}
