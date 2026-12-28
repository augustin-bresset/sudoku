// Mise en cache pour jouer hors ligne. Changer VERSION à chaque mise à jour des fichiers.
const VERSION = 'sudoku-v8';
const ASSETS = [
  './',
  'index.html',
  'css/style.css',
  'js/engine.js',
  'js/i18n.js',
  'js/app.js',
  'js/worker.js',
  'js/photos.js',
  'js/scan-worker.js',
  'js/vision.js',
  'js/digits.js',
  'fonts/atkinson-next.woff2',
  'fonts/patrick-hand.woff2',
  'fonts/young-serif.woff2',
  'manifest.webmanifest',
  'icons/favicon-48.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(VERSION).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Cache d'abord, puis mise à jour en arrière-plan.
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  const key = req.mode === 'navigate' ? 'index.html' : req;
  event.respondWith(
    caches.open(VERSION).then(async cache => {
      const cached = await cache.match(key, { ignoreSearch: true });
      const network = fetch(req)
        .then(res => { if (res.ok) cache.put(key, res.clone()); return res; })
        .catch(() => cached);
      return cached || network;
    })
  );
});
