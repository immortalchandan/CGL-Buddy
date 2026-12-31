import { useEffect, useRef, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import {
  APP_BUILD_SHA,
  cleanRefreshParamFromUrl,
  consumeJustUpdatedLabel,
  fetchLatestVersion,
  forceRefreshApp,
  shouldAutoUpdateOnFreshOpen,
} from '@/lib/appRefresh';
import { emitToast } from '@/components/ToastHost';

export function UpdateBanner() {
  const regRef = useRef<ServiceWorkerRegistration | null>(null);
  const coldCheckDoneRef = useRef(false);
  const [serverUpdate, setServerUpdate] = useState(false);
  const [updating, setUpdating] = useState(false);

  const {
    needRefresh: [needRefresh, setNeedRefresh],
  } = useRegisterSW({
    onRegisteredSW(_swUrl, reg) {
      regRef.current = reg ?? null;
    },
  });

  // 1) On fresh cold launch: strip any leftover `?_r=`, celebrate completed auto-update,
  //    and auto-load the latest deployed version immediately (loop-guarded by sessionStorage).
  useEffect(() => {
    cleanRefreshParamFromUrl();
    const updatedLabel = consumeJustUpdatedLabel();
    if (updatedLabel) {
      emitToast(`Updated to latest · ${updatedLabel}`, 'success');
    }

    let alive = true;
    const checkUpdate = () => {
      if (!navigator.onLine) return;
      void regRef.current?.update().catch(() => undefined);
      void fetchLatestVersion().then((remote) => {
        if (!alive || !remote || !APP_BUILD_SHA || APP_BUILD_SHA === 'dev') return;
        if (remote.sha === APP_BUILD_SHA) return;

        // Auto hard-refresh immediately whenever a new build is fetched
        // (loop-guarded by sessionStorage; deferred only inside active Practice/CBT/Board).
        if (shouldAutoUpdateOnFreshOpen(remote.sha)) {
          setUpdating(true);
          setServerUpdate(true);
          void forceRefreshApp();
          return;
        }
        setServerUpdate(true);
      });
    };

    if (!coldCheckDoneRef.current) {
      coldCheckDoneRef.current = true;
      checkUpdate();
    }

    const onVis = () => {
      if (document.visibilityState === 'visible') checkUpdate();
    };
    const onResume = () => checkUpdate();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onResume);
    window.addEventListener('online', onResume);
    const id = window.setInterval(onResume, 5 * 60 * 1000);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', onResume);
      window.removeEventListener('online', onResume);
      window.clearInterval(id);
    };
  }, []);

  // Also auto hard-refresh when Workbox detects a waiting SW update (outside active tests/boards).
  useEffect(() => {
    if (!needRefresh || updating) return;
    if (window.location.hash.includes('/board')) return;
    if (document.querySelector('[data-cbt-active], .zen-backdrop')) return;
    try {
      const k = 'cgl_sw_auto_reload_at';
      const last = Number(sessionStorage.getItem(k) || 0);
      if (Date.now() - last < 30_000) return;
      sessionStorage.setItem(k, String(Date.now()));
    } catch {
      return;
    }
    setUpdating(true);
    void forceRefreshApp();
  }, [needRefresh, updating]);

  if (!needRefresh && !serverUpdate) return null;

  return (
    <div
      className="reveal-pop topbar-glass fixed left-1/2 top-[calc(3.85rem+env(safe-area-inset-top))] z-[96] flex w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs lg:bottom-5 lg:left-[calc(var(--sidebar-w,216px)+1.25rem)] lg:top-auto lg:w-auto lg:max-w-none lg:translate-x-0"
      style={{
        borderColor: 'var(--border-strong)',
        boxShadow: 'inset 3px 0 0 var(--accent), var(--shadow)',
        color: 'var(--text)',
      }}
      role="status"
      aria-live="polite"
    >
      <span className="font-semibold">
        {updating ? 'Loading latest version…' : 'New update ready'}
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
          {updating ? 'Updating…' : 'Refresh'}
        </button>
        {!updating && (
          <button
            type="button"
            onClick={() => {
              setNeedRefresh(false);
              setServerUpdate(false);
            }}
            className="btn-ghost px-2 py-1 text-[11.5px]"
          >
            Later
          </button>
        )}
      </div>
    </div>
  );
}
