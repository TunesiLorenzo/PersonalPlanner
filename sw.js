// Service worker: makes the app open instantly and work offline.
// Strategy: serve from cache, refresh the cache in the background
// (a new deploy shows up on the next open after it has been fetched).
const CACHE = 'planner-shell-v11';
const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'icons/icon.svg',
  'icons/icon-192.png',
  'js/vendor/preact-htm.js',
  'js/app.js',
  'js/store.js',
  'js/model.js',
  'js/dates.js',
  'js/ui.js',
  'js/sync.js',
  'js/sync-crypto.js',
  'js/stats.js',
  'js/recurring.js',
  'js/review.js',
  'js/charts.js',
  'js/fx.js',
  'js/views/today.js',
  'js/views/inbox.js',
  'js/views/week.js',
  'js/views/habits.js',
  'js/views/progress.js',
  'js/views/settings.js',
  'js/views/templates.js',
  'js/views/recurring.js',
  'js/views/review.js',
  'js/views/reminders.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return; // sync calls go straight to the network
  const scope = new URL(self.registration.scope).pathname;
  const isApp = url.pathname === scope || url.pathname === scope + 'index.html';
  if (req.mode === 'navigate' && !isApp) return; // only the app page itself is served from cache

  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = isApp ? './' : req;
    const cached = await cache.match(key, { ignoreSearch: true });
    const network = fetch(req).then((res) => {
      if (res.ok) cache.put(key, res.clone());
      return res;
    }).catch(() => cached);
    if (cached) { e.waitUntil(network); return cached; }
    return network;
  })());
});
