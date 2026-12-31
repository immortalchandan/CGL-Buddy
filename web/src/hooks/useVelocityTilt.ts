import { useEffect, useRef } from 'react';

interface VelocityTiltOptions {
  /** Max rotation in degrees (kept subtle for reading comfort). */
  maxDeg?: number;
}

/**
 * Lightweight, zero-re-render pointer velocity tilt + spotlight cursor tracker.
 * Automatically disabled on coarse/touch devices and under `prefers-reduced-motion`.
 */
export function useVelocityTilt<T extends HTMLElement>({ maxDeg = 2.6 }: VelocityTiltOptions = {}) {
  const ref = useRef<T | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof window === 'undefined') return;
    const finePointer = window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!finePointer || reduced) return;

    let raf = 0;
    let lastX = 0;
    let lastY = 0;
    let lastT = performance.now();

    const onMove = (e: PointerEvent) => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;
        const nx = (e.clientX - rect.left) / rect.width - 0.5;
        const ny = (e.clientY - rect.top) / rect.height - 0.5;
        const now = performance.now();
        const dt = Math.max(8, now - lastT);
        const speedBoost = Math.min(1.35, 1 + Math.hypot(e.clientX - lastX, e.clientY - lastY) / (dt * 6));
        lastX = e.clientX;
        lastY = e.clientY;
        lastT = now;

        const rx = Math.max(-maxDeg, Math.min(maxDeg, -ny * maxDeg * 2 * speedBoost));
        const ry = Math.max(-maxDeg, Math.min(maxDeg, nx * maxDeg * 2 * speedBoost));
        el.dataset.tilting = '1';
        el.style.setProperty('--tilt-x', `${rx.toFixed(2)}deg`);
        el.style.setProperty('--tilt-y', `${ry.toFixed(2)}deg`);
        el.style.setProperty('--mx', `${(e.clientX - rect.left).toFixed(0)}px`);
        el.style.setProperty('--my', `${(e.clientY - rect.top).toFixed(0)}px`);
      });
    };

    const onLeave = () => {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      el.dataset.tilting = '0';
      el.style.setProperty('--tilt-x', '0deg');
      el.style.setProperty('--tilt-y', '0deg');
    };

    el.addEventListener('pointermove', onMove, { passive: true });
    el.addEventListener('pointerleave', onLeave, { passive: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerleave', onLeave);
    };
  }, [maxDeg]);

  return ref;
}
