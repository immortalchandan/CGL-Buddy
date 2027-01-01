import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { hapticTap } from '@/lib/appRefresh';

export interface SegmentedTabItem<T extends string> {
  value: T;
  label: string;
}

interface SegmentedTabsProps<T extends string> {
  items: ReadonlyArray<SegmentedTabItem<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  size?: 'sm' | 'md';
}

/** Shared accessible segmented pill bar with spring-gliding active pill, keyboard nav, and haptic detents. */
export function SegmentedTabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  size = 'md',
}: SegmentedTabsProps<T>) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [indicator, setIndicator] = useState<{ x: number; w: number; ready: boolean }>({ x: 0, w: 0, ready: false });
  const mountedRef = useRef(false);

  const measure = useCallback(() => {
    const idx = items.findIndex((it) => it.value === value);
    const el = btnRefs.current[idx];
    if (!el) return;
    setIndicator({ x: el.offsetLeft, w: el.offsetWidth, ready: mountedRef.current });
  }, [items, value]);

  useLayoutEffect(() => {
    measure();
    const raf = requestAnimationFrame(() => {
      mountedRef.current = true;
    });
    return () => cancelAnimationFrame(raf);
  }, [measure]);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [measure]);

  const handleKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const delta = e.key === 'ArrowRight' ? 1 : -1;
    const nextIdx = (idx + delta + items.length) % items.length;
    const nextItem = items[nextIdx];
    if (!nextItem) return;
    hapticTap(6);
    onChange(nextItem.value);
    btnRefs.current[nextIdx]?.focus();
  };

  return (
    <div
      ref={wrapRef}
      className={`relative inline-flex max-w-full flex-nowrap gap-0.5 sm:gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden rounded-[12px] border ${size === 'sm' ? 'p-0.5' : 'p-1'}`}
      style={{ backgroundColor: 'var(--seg-track-bg, var(--surface-2))', borderColor: 'var(--border)' }}
      role="tablist"
      aria-label={ariaLabel}
    >
      {indicator.w > 0 && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute left-0 rounded-[8px] ${size === 'sm' ? 'bottom-0.5 top-0.5' : 'bottom-1 top-1'}`}
          style={{
            backgroundColor: 'var(--seg-active-bg, var(--surface))',
            boxShadow: 'var(--seg-active-shadow, var(--shadow-sm))',
            transform: `translate3d(${indicator.x}px, 0, 0)`,
            width: `${indicator.w}px`,
            willChange: 'transform, width',
            transition: indicator.ready
              ? 'transform 280ms var(--ease-spring-bouncy, cubic-bezier(0.34, 1.32, 0.64, 1)), width 240ms var(--ease-spring, cubic-bezier(0.22, 1, 0.36, 1))'
              : 'none',
          }}
        />
      )}
      {items.map((item, i) => {
        const active = value === item.value;
        return (
          <button
            key={item.value}
            ref={(el) => {
              btnRefs.current[i] = el;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onKeyDown={(e) => handleKeyDown(e, i)}
            onClick={() => {
              if (!active) hapticTap(6);
              onChange(item.value);
            }}
            className={`detent-press relative z-10 shrink-0 whitespace-nowrap rounded-[8px] font-semibold transition-colors duration-150 ${
              size === 'sm' ? 'min-h-[36px] px-2.5 py-1 text-[11px] xl:min-h-0' : 'min-h-[36px] px-2.5 py-1.5 text-[11.5px] sm:px-3 sm:text-xs xl:min-h-0'
            }`}
            style={{
              backgroundColor: 'transparent',
              color: active ? 'var(--seg-active-ink, var(--text))' : 'var(--text-secondary)',
            }}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
