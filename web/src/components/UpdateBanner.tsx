import { useRegisterSW } from 'virtual:pwa-register/react';

export function UpdateBanner() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  if (!needRefresh) return null;

  return (
    <div
      className="reveal-pop topbar-glass fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-4 z-40 flex items-center gap-3 rounded-[14px] border px-3.5 py-2.5 text-xs shadow-lg lg:bottom-5 lg:left-[calc(236px+1.25rem)]"
      style={{
        borderColor: 'var(--border-strong)',
        boxShadow: 'inset 3px 0 0 var(--accent), var(--shadow)',
        color: 'var(--text)',
      }}
      role="status"
      aria-live="polite"
    >
      <span className="font-semibold">Update ready</span>
      <button
        type="button"
        onClick={() => updateServiceWorker(true)}
        className="btn-cta px-2.5 py-1 text-[11.5px] font-semibold"
      >
        Refresh
      </button>
      <button
        type="button"
        onClick={() => setNeedRefresh(false)}
        className="btn-ghost px-2 py-1 text-[11.5px]"
      >
        Later
      </button>
    </div>
  );
}
