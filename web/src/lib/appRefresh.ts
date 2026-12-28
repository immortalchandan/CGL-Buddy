import { lazy, type ComponentType } from 'react';

const RELOAD_GUARD_KEY = 'cgl_chunk_reload_at';

/** Detects stale hashed JS chunk errors after a new GitHub Pages deploy (common on iOS Home Screen PWAs). */
export function isChunkLoadError(err: unknown): boolean {
  const msg = String((err as { message?: string } | null)?.message ?? err ?? '');
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk [\d]+ failed|Unable to preload CSS/i.test(
    msg
  );
}

/**
 * Forces a clean app refresh safe for standalone iPhone/Android Home Screen shortcuts.
 * NEVER touches localStorage progress — only checks Service Worker updates and clears obsolete asset caches.
 */
export async function forceRefreshApp(): Promise<void> {
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.update().catch(() => undefined)));
      // Activate waiting SW immediately if present
      for (const r of regs) {
        if (r.waiting) r.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
    }
    if ('caches' in window) {
      const keys = await caches.keys();
      // Drop JS/HTML workbox precache so browser grabs latest index.html + hashed chunks
      await Promise.all(
        keys
          .filter((k) => /workbox-precache|html|js/i.test(k))
          .map((k) => caches.delete(k).catch(() => false))
      );
    }
  } catch {
    // ignore storage/cache errors and still reload
  }
  const url = new URL(window.location.href);
  url.searchParams.set('_r', String(Date.now()));
  window.location.replace(url.toString());
}

/** Attempts one automatic reload on stale chunk errors (throttled to avoid reload loops when offline). */
export function tryAutoRecoverChunkError(): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_GUARD_KEY) || 0);
    if (Date.now() - last < 20_000) return false;
    sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now()));
  } catch {
    return false;
  }
  void forceRefreshApp();
  return true;
}

/** Wraps React.lazy imports so stale chunks after a deploy auto-recover once instead of crashing. */
export function lazyWithRetry<T extends ComponentType<Record<string, never>>>(
  factory: () => Promise<{ default: T }>
) {
  return lazy(async () => {
    try {
      return await factory();
    } catch (err) {
      if (isChunkLoadError(err) && tryAutoRecoverChunkError()) {
        // Hold promise briefly while browser reloads cleanly
        return await new Promise<{ default: T }>(() => undefined);
      }
      throw err;
    }
  });
}
