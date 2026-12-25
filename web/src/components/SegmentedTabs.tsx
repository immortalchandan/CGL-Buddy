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

/** Shared accessible segmented pill bar with unified height, shadow-raised active pill, and coarse-pointer ergonomics. */
export function SegmentedTabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  size = 'md',
}: SegmentedTabsProps<T>) {
  return (
    <div
      className={`inline-flex max-w-full flex-nowrap gap-1 overflow-x-auto rounded-[12px] border ${size === 'sm' ? 'p-0.5' : 'p-1'}`}
      style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      role="tablist"
      aria-label={ariaLabel}
    >
      {items.map((item) => {
        const active = value === item.value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.value)}
            className={`shrink-0 whitespace-nowrap rounded-[8px] font-semibold transition-all ${
              size === 'sm' ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs'
            }`}
            style={{
              backgroundColor: active ? 'var(--cta-bg)' : 'transparent',
              color: active ? 'var(--cta-ink)' : 'var(--text-secondary)',
              boxShadow: active ? '0 1px 3px rgba(0,0,0,0.18)' : 'none',
            }}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
