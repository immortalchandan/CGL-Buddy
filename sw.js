const CACHE = 'cgl-buddy-v140-hooked-minimal';
const MAX_RUNTIME_ENTRIES = 45;
const NAV_TIMEOUT_MS = 4000;
const CORE_ASSETS = ['./manifest.json', './icon-192.png', './icon-512.png'];

async function trimRuntimeCache(cache) {
  try {
    const keys = await cache.keys();
    const removable = keys.filter(req => {
      const p = new URL(req.url).pathname;
      return !p.endsWith('/index.html') && !p.endsWith('/manifest.json') && !p.endsWith('/icon-192.png') && !p.endsWith('/icon-512.png');
    });
    if (removable.length > MAX_RUNTIME_ENTRIES) {
      const excess = removable.length - MAX_RUNTIME_ENTRIES;
      await Promise.all(removable.slice(0, excess).map(req => cache.delete(req)));
    }
  } catch (_) {}
}

// Exam-safe install: cache the new version in the background and STAY in 'waiting'
// state so any user currently taking a mock/DEST/drill is NEVER interrupted mid-test.
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      const res = await fetch(new Request('./index.html', { cache: 'no-cache' }));
      if (!res || !res.ok) throw new Error('Failed to cache index.html: ' + (res ? res.status : 'no response'));
      await cache.put('./index.html', res);
      await Promise.all(CORE_ASSETS.map(u => cache.add(u).catch(() => {})));
    })
  );
});

// Only activate immediately when the client explicitly confirms NO test is running
self.addEventListener('message', (e) => {
  if (e.data && (e.data === 'SKIP_WAITING' || e.data.type === 'SKIP_WAITING')) {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  // Skip cross-origin requests (includes *.supabase.co API traffic) and sw.js itself
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/sw.js')) return;

  const scopePath = new URL(self.registration.scope).pathname;
  const isNav = e.request.mode === 'navigate' || url.pathname === scopePath || url.pathname.endsWith('/index.html');
  if (isNav) {
    e.respondWith((async () => {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), NAV_TIMEOUT_MS) : null;
      try {
        const res = await fetch(new Request('./index.html', {
          cache: 'no-cache',
          signal: ctrl ? ctrl.signal : undefined
        }));
        if (res && res.ok) {
          const clone = res.clone();
          caches.open(CACHE).then(c => c.put('./index.html', clone)).catch(() => {});
          return res;
        }
      } catch (_) {}
      finally {
        if (timer) clearTimeout(timer);
      }
      const cached = await caches.match('./index.html');
      return cached || new Response('Offline — please reconnect and reload.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    })());
    return;
  }

  e.respondWith(
    caches.match(e.request).then(cached => {
      const networkFetch = fetch(e.request).then(res => {
        if (res && res.ok) {
          const clone = res.clone();
          caches.open(CACHE).then(c => c.put(e.request, clone).then(() => trimRuntimeCache(c))).catch(() => {});
        }
        return res;
      }).catch(() => cached || new Response('', { status: 504, statusText: 'Offline' }));
      return cached || networkFetch;
    })
  );
});
