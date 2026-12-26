import { useEffect, useRef, useState } from 'react';

interface CountUpProps {
  value: number;
  duration?: number;
  decimals?: number;
  suffix?: string;
  locale?: boolean;
}

/** GPU-friendly easeOutExpo numeric counter honoring prefers-reduced-motion. */
export function CountUp({
  value,
  duration = 620,
  decimals = 0,
  suffix = '',
  locale = false,
}: CountUpProps) {
  const [display, setDisplay] = useState(value);
  const prevRef = useRef<number>(0);

  useEffect(() => {
    const reduce =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce || !Number.isFinite(value)) {
      prevRef.current = value;
      setDisplay(value);
      return;
    }

    const from = prevRef.current;
    const to = value;
    if (from === to) return;

    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
      const cur = from + (to - from) * eased;
      setDisplay(cur);
      if (t < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        prevRef.current = to;
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);

  const rounded = decimals > 0 ? display.toFixed(decimals) : String(Math.round(display));
  const text = locale && decimals === 0 ? Math.round(display).toLocaleString() : rounded;
  return (
    <>
      {text}
      {suffix}
    </>
  );
}
