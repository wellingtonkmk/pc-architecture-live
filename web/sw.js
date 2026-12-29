// Service Worker: caches the static app shell for fast mobile/offline loading.
// Never caches localhost telemetry (/api/* or 127.0.0.1:8765).
const CACHE_NAME = 'pc-arch-live-v2';
const APP_SHELL = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/styles/app.css',
  '/styles/offline.css',
  '/vendor/tailwindcss.min.js',
  '/icons/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/src/main.js',
  '/src/config.js',
  '/src/dom.js',
  '/src/state.js',
  '/src/theme.js',
  '/src/helpers.js',
  '/src/deviceInfo.js',
  '/src/engine.js',
  '/src/sparks.js',
  '/src/live.js',
  '/src/views/diagram.js',
  '/src/views/mobo.js',
  '/src/views/deep.js',
  '/src/ui/inspector.js',
  '/src/ui/walkthrough.js',
  '/src/ui/replay.js',
  '/src/ui/connect.js',
  '/src/ui/render.js',
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Never intercept live agent traffic or cross-origin requests
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  event.respondWith(
    fetch(req)
      .then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(c => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then(hit => hit || caches.match('/index.html')))
  );
});
