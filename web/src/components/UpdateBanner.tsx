import { useEffect, useRef } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { forceRefreshApp } from '@/lib/appRefresh';

export function UpdateBanner() {
  const regRef = useRef<ServiceWorkerRegistration | null>(null);
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, reg) {
      regRef.current = reg ?? null;
    },
  });

  // Check for newly deployed updates whenever iPhone/Android Home Screen app comes back to foreground
  useEffect(() => {
    const checkUpdate = () => {
      if (navigator.onLine) {
        void regRef.current?.update().catch(() => undefined);
      }
    };
    const onVis = () => {
      if (document.visibilityState === 'visible') checkUpdate();
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', checkUpdate);
    window.addEventListener('online', checkUpdate);
    const id = window.setInterval(checkUpdate, 5 * 60 * 1000);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', checkUpdate);
      window.removeEventListener('online', checkUpdate);
      window.clearInterval(id);
    };
  }, []);

  if (!needRefresh) return null;

  return (
    <div
      className="reveal-pop topbar-glass fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-4 right-4 z-[96] flex items-center justify-between gap-3 rounded-[14px] border px-3.5 py-2.5 text-xs shadow-lg sm:right-auto lg:bottom-5 lg:left-[calc(236px+1.25rem)]"
      style={{
        borderColor: 'var(--border-strong)',
        boxShadow: 'inset 3px 0 0 var(--accent), var(--shadow)',
        color: 'var(--text)',
      }}
      role="status"
      aria-live="polite"
    >
      <span className="font-semibold">New update ready</span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            void updateServiceWorker(true).catch(() => void forceRefreshApp());
            window.setTimeout(() => void forceRefreshApp(), 1500);
          }}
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
    </div>
  );
}
