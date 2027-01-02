import { lazy, type ComponentType } from 'react';

const RELOAD_GUARD_KEY = 'cgl_chunk_reload_at';
const AUTO_UPDATE_SHA_KEY = 'cgl_auto_update_target_sha';
const JUST_UPDATED_SHA_KEY = 'cgl_just_updated_sha';

/** Strips temporary cache-busting `?_r=` query param after reload so URLs stay clean. */
export function cleanRefreshParamFromUrl(): void {
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('_r')) return;
    url.searchParams.delete('_r');
    window.history.replaceState(window.history.state, '', url.toString());
  } catch {
    // ignore
  }
}

/** Checks if this fresh cold open was just auto-updated to the current build (consumes flag once). */
export function consumeJustUpdatedLabel(): string | null {
  try {
    const target = sessionStorage.getItem(JUST_UPDATED_SHA_KEY);
    if (!target) return null;
    sessionStorage.removeItem(JUST_UPDATED_SHA_KEY);
    if (target === APP_BUILD_SHA) {
      sessionStorage.removeItem(AUTO_UPDATE_SHA_KEY);
      return formatBuildLabel();
    }
    // Keep AUTO_UPDATE_SHA_KEY intact when reload didn't land on `target` (prevents reload loops on CDN lag!)
    return null;
  } catch {
    return null;
  }
}

/**
 * Returns true if we are safe to perform a silent cold-start auto-update to `remoteSha`
 * (online, not dev, never retried for the same SHA in this session, no active live mock/board).
 */
export function shouldAutoUpdateOnFreshOpen(remoteSha: string): boolean {
  if (!remoteSha || !APP_BUILD_SHA || APP_BUILD_SHA === 'dev') return false;
  if (remoteSha === APP_BUILD_SHA) return false;
  if (!navigator.onLine) return false;
  if (window.location.hash.includes('/board')) return false;
  if (document.querySelector('[data-cbt-active], .zen-backdrop')) return false;
  try {
    if (sessionStorage.getItem(AUTO_UPDATE_SHA_KEY) === remoteSha) return false;
    sessionStorage.setItem(AUTO_UPDATE_SHA_KEY, remoteSha);
    sessionStorage.setItem(JUST_UPDATED_SHA_KEY, remoteSha);
    return true;
  } catch {
    return false;
  }
}

export const APP_BUILD_SHA: string =
  typeof __APP_BUILD_SHA__ !== 'undefined' ? __APP_BUILD_SHA__ : 'dev';
export const APP_BUILD_TIME: string =
  typeof __APP_BUILD_TIME__ !== 'undefined' ? __APP_BUILD_TIME__ : '';

export interface AppVersionInfo {
  sha: string;
  builtAt: string;
}

/** Human-readable build stamp for the Account modal (e.g. `7c6d455 · 28 Dec`). */
export function formatBuildLabel(): string {
  if (!APP_BUILD_TIME) return `Build ${APP_BUILD_SHA}`;
  try {
    const d = new Date(APP_BUILD_TIME);
    const day = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    return `Build ${APP_BUILD_SHA} · ${day}`;
  } catch {
    return `Build ${APP_BUILD_SHA}`;
  }
}

/**
 * Fetches live `./version.json` bypassing HTTP & Service Worker caches.
 * Lets iOS/Android Home Screen shortcuts detect skipped multi-deploy updates deterministically.
 */
export async function fetchLatestVersion(): Promise<AppVersionInfo | null> {
  if (!navigator.onLine) return null;
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch(`./version.json?_=${Date.now()}`, {
      cache: 'no-store',
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<AppVersionInfo>;
    if (!data?.sha || typeof data.sha !== 'string') return null;
    return { sha: data.sha.trim(), builtAt: String(data.builtAt ?? '') };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

/** Checks whether the deployed server build is strictly different from the currently running bundle. */
export async function isUpdateAvailableOnServer(): Promise<boolean> {
  if (!APP_BUILD_SHA || APP_BUILD_SHA === 'dev') return false;
  const remote = await fetchLatestVersion();
  if (!remote) return false;
  return remote.sha !== APP_BUILD_SHA;
}

/** Detects stale hashed JS chunk errors after a new GitHub Pages deploy (common on iOS Home Screen PWAs). */
export function isChunkLoadError(err: unknown): boolean {
  const msg = String((err as { message?: string } | null)?.message ?? err ?? '');
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk [\d]+ failed|Unable to preload CSS/i.test(
    msg
  );
}

/** Copies text reliably across modern browsers, iOS Safari PWAs, and restricted HTTP/WebView contexts. */
export async function copyTextSafe(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy textarea copy
  }
  try {
    if (typeof document === 'undefined') return false;
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/** Lightweight haptic pulse for Android taps (no-op safely on iOS/desktop or before user gesture). */
export function hapticTap(ms = 8): void {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    const ua = (navigator as Navigator & { userActivation?: { hasBeenActive?: boolean } }).userActivation;
    if (ua && !ua.hasBeenActive) return;
    navigator.vibrate(ms);
  } catch {
    // ignore unsupported vibration errors
  }
}

/** Updates `<meta name="theme-color">` and returns a cleanup fn that restores the previous color. */
export function setThemeColorMeta(color: string): () => void {
  try {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!meta) return () => undefined;
    const prev = meta.getAttribute('content') ?? '#0b0d12';
    meta.setAttribute('content', color);
    return () => {
      try {
        meta.setAttribute('content', prev);
      } catch {
        // ignore
      }
    };
  } catch {
    return () => undefined;
  }
}

/** Wait briefly for an installing Service Worker to settle so we never activate an older waiting worker. */
function waitForWorkerInstall(sw: ServiceWorker, timeoutMs = 4000): Promise<void> {
  if (sw.state === 'installed' || sw.state === 'activated' || sw.state === 'redundant') {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const done = () => {
      sw.removeEventListener('statechange', onChange);
      window.clearTimeout(timer);
      resolve();
    };
    const onChange = () => {
      if (sw.state === 'installed' || sw.state === 'activated' || sw.state === 'redundant') done();
    };
    const timer = window.setTimeout(done, timeoutMs);
    sw.addEventListener('statechange', onChange);
  });
}

/**
 * Forces a clean single-tap jump straight to the absolute latest live deploy.
 * Unregisters stale Service Workers (avoiding intermediate waiting builds) and clears
 * precached HTML/JS/CSS assets while NEVER touching localStorage or IndexedDB progress.
 */
export async function forceRefreshApp(): Promise<void> {
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      // Pull newest sw.js and wait briefly if a brand-new worker starts installing.
      await Promise.all(
        regs.map(async (r) => {
          await r.update().catch(() => undefined);
          if (r.installing) {
            await waitForWorkerInstall(r.installing, 4000);
          }
        })
      );
      // Unregister so the very next navigation fetches fresh index.html + latest hashed chunks
      // directly from the server instead of ever promoting a stale queued waiting worker.
      await Promise.all(regs.map((r) => r.unregister().catch(() => false)));
    }
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => /workbox-precache|html|js|css/i.test(k))
          .map((k) => caches.delete(k).catch(() => false))
      );
    }
  } catch {
    // ignore storage/cache errors and still reload cleanly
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
