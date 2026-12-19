/* Offline support: serve the app shell from cache, refresh it in the background.
   GitHub API calls (sync) are never cached. Bump VERSION when shipping changes. */
const VERSION = 'leads-v2';
const SHELL = ['./', 'index.html', 'app.css', 'app.js', 'vendor/xlsx.full.min.js', 'manifest.webmanifest',
  'icons/favicon-64.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async (cache) => {
    const cached = await cache.match(e.request, { ignoreSearch: true });
    const fresh = fetch(e.request).then((res) => { if (res.ok) cache.put(e.request, res.clone()); return res; }).catch(() => null);
    return cached || (await fresh) || (e.request.mode === 'navigate' ? cache.match('index.html') : Response.error());
  }));
});
