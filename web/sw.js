// Vesprel service worker: makes the app installable and usable offline.
// Strategy: network first for everything (so updates arrive immediately), cache as fallback.
// API calls are never cached: health data stays out of the browser cache.
const CACHE = 'vesprel-v1';
const SHELL = [
  '/app/', '/app/app.css', '/app/main.js', '/app/api.js', '/app/patch.js', '/app/ui.js', '/app/charts.js',
  '/app/views/today.js', '/app/views/relief.js', '/app/views/cycle.js', '/app/views/insights.js', '/app/views/care.js', '/app/views/settings.js', '/app/views/welcome.js',
  '/shared/service.js', '/shared/dates.js', '/shared/forecast.js', '/shared/relieflearn.js', '/shared/safety-gate.js', '/shared/screening.js', '/shared/protocol.js',
  '/shared/rules.js', '/shared/simulator.js', '/shared/population-data.js', '/shared/evidence.js', '/shared/demo.js', '/shared/report.js', '/shared/ics.js',
  '/assets/base.css', '/assets/fonts.css', '/assets/fonts/bricolage-grotesque.woff2', '/assets/fonts/instrument-sans.woff2',
  '/assets/fonts/jetbrains-mono-400.woff2', '/assets/fonts/jetbrains-mono-600.woff2', '/assets/icon.svg', '/assets/icon-192.png', '/manifest.webmanifest',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/r/')) return;
  e.respondWith((async () => {
    try {
      const res = await fetch(e.request);
      if (res.ok && res.type === 'basic') { const c = await caches.open(CACHE); c.put(e.request, res.clone()); }
      return res;
    } catch {
      const hit = await caches.match(e.request, { ignoreSearch: true });
      if (hit) return hit;
      if (e.request.mode === 'navigate') return caches.match('/app/');
      throw new Error('offline');
    }
  })());
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((cs) => (cs[0] ? cs[0].focus() : self.clients.openWindow('/app/#/today'))));
});
