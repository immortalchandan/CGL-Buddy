import { useEffect, useRef, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { forceRefreshApp, isUpdateAvailableOnServer } from '@/lib/appRefresh';

export function UpdateBanner() {
  const regRef = useRef<ServiceWorkerRegistration | null>(null);
  const [serverUpdate, setServerUpdate] = useState(false);
  const [updating, setUpdating] = useState(false);

  const {
    needRefresh: [needRefresh, setNeedRefresh],
  } = useRegisterSW({
    onRegisteredSW(_swUrl, reg) {
      regRef.current = reg ?? null;
    },
  });

  // Check both SW update AND no-store version.json whenever Home Screen shortcut wakes up.
  useEffect(() => {
    let alive = true;
    const checkUpdate = () => {
      if (!navigator.onLine) return;
      void regRef.current?.update().catch(() => undefined);
      void isUpdateAvailableOnServer().then((hasNew) => {
        if (alive && hasNew) setServerUpdate(true);
      });
    };
    checkUpdate();
    const onVis = () => {
      if (document.visibilityState === 'visible') checkUpdate();
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', checkUpdate);
    window.addEventListener('online', checkUpdate);
    const id = window.setInterval(checkUpdate, 5 * 60 * 1000);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', checkUpdate);
      window.removeEventListener('online', checkUpdate);
      window.clearInterval(id);
    };
  }, []);

  if (!needRefresh && !serverUpdate) return null;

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
      <span className="font-semibold">
        {updating ? 'Updating to latest…' : 'New update ready'}
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={updating}
          onClick={() => {
            setUpdating(true);
            void forceRefreshApp();
          }}
          className="btn-cta px-2.5 py-1 text-[11.5px] font-semibold disabled:opacity-70"
        >
          {updating ? 'Refreshing…' : 'Refresh'}
        </button>
        <button
          type="button"
          disabled={updating}
          onClick={() => {
            setNeedRefresh(false);
            setServerUpdate(false);
          }}
          className="btn-ghost px-2 py-1 text-[11.5px]"
        >
          Later
        </button>
      </div>
    </div>
  );
}
