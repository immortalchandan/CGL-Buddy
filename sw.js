const CACHE = 'cgl-buddy-v120-auto-cloud-storage-clean';
const ASSETS = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png'];

// Exam-safe install: cache the new version in the background and STAY in 'waiting'
// state so any user currently taking a mock/DEST/drill is NEVER interrupted mid-test.
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      try {
        const res = await fetch(new Request('./index.html', { cache: 'no-cache' }));
        if (res && res.ok) await cache.put('./index.html', res);
      } catch (_) {}
      await Promise.all(
        ['./manifest.json', './icon-192.png', './icon-512.png'].map(u => cache.add(u).catch(() => {}))
      );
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
  if (url.origin !== self.location.origin) return;
  if (url.hostname.endsWith('.supabase.co') || url.pathname.endsWith('/sw.js')) return;

  const isNav = e.request.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('/index.html');
  if (isNav) {
    e.respondWith(
      fetch(new Request('./index.html', { cache: 'no-cache' })).then(res => {
        if (res && res.ok) {
          const clone = res.clone();
          caches.open(CACHE).then(c => c.put('./index.html', clone)).catch(() => {});
        }
        return res;
      }).catch(() => caches.match('./index.html').then(r => r || new Response('Offline', { status: 503 })))
    );
    return;
  }

  e.respondWith(
    caches.match(e.request).then(cached => {
      const networkFetch = fetch(e.request).then(res => {
        if (res && res.ok) {
          const clone = res.clone();
          caches.open(CACHE).then(c => c.put(e.request, clone)).catch(() => {});
        }
        return res;
      }).catch(() => cached || new Response('', { status: 504, statusText: 'Offline' }));
      return cached || networkFetch;
    })
  );
});
