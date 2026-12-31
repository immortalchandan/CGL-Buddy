import { useEffect, useState } from 'react';

interface CountUpProps {
  value: number;
  duration?: number;
  decimals?: number;
  suffix?: string;
  locale?: boolean;
}

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

/**
 * GPU-accelerated vertical odometer number roll with `tabular-nums`
 * to prevent horizontal jitter. Falls back cleanly under `prefers-reduced-motion`.
 */
export function CountUp({
  value,
  decimals = 0,
  suffix = '',
  locale = false,
}: CountUpProps) {
  const prefersReduced =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  const [settled, setSettled] = useState(prefersReduced);

  useEffect(() => {
    if (prefersReduced) {
      setSettled(true);
      return;
    }
    const raf = requestAnimationFrame(() => setSettled(true));
    return () => cancelAnimationFrame(raf);
  }, [prefersReduced]);

  const safeVal = Number.isFinite(value) ? value : 0;
  const formatted =
    decimals > 0
      ? safeVal.toFixed(decimals)
      : locale
        ? Math.round(safeVal).toLocaleString()
        : String(Math.round(safeVal));

  if (prefersReduced) {
    return (
      <span className="tabular-nums">
        {formatted}
        {suffix}
      </span>
    );
  }

  return (
    <span className="odometer-wrap tabular-nums" aria-label={`${formatted}${suffix}`}>
      <span className="inline-flex items-baseline" aria-hidden="true">
        {formatted.split('').map((ch, idx) => {
          const digit = ch >= '0' && ch <= '9' ? Number(ch) : -1;
          if (digit < 0) {
            return (
              <span key={`sep-${idx}-${ch}`} className="inline-block">
                {ch}
              </span>
            );
          }
          const shift = settled ? digit * 1.05 : 0;
          return (
            <span key={`d-${idx}`} className="odometer-col">
              <span
                className="odometer-strip"
                style={{
                  transform: `translate3d(0, -${shift}em, 0)`,
                  transitionDelay: `${Math.min(idx * 32, 160)}ms`,
                }}
              >
                {DIGITS.map((d) => (
                  <span key={d}>{d}</span>
                ))}
              </span>
            </span>
          );
        })}
        {suffix && <span className="inline-block">{suffix}</span>}
      </span>
    </span>
  );
}
