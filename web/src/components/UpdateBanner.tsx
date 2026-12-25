import { useRegisterSW } from 'virtual:pwa-register/react';

export function UpdateBanner() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  if (!needRefresh) return null;

  return (
    <div
      className="fixed bottom-20 right-4 z-40 flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-xs shadow-lg lg:bottom-5"
      style={{
        backgroundColor: 'var(--surface)',
        borderColor: 'var(--border-strong)',
        color: 'var(--text)',
      }}
      role="status"
      aria-live="polite"
    >
      <span className="font-medium">Update ready</span>
      <button
        type="button"
        onClick={() => updateServiceWorker(true)}
        className="btn-cta rounded-lg px-2.5 py-1 text-[11.5px] font-semibold"
      >
        Refresh
      </button>
      <button
        type="button"
        onClick={() => setNeedRefresh(false)}
        className="btn-subtle rounded-lg px-2 py-1 text-[11.5px]"
      >
        Later
      </button>
    </div>
  );
}
