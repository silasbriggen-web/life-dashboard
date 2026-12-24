/* Service worker: makes the app open offline.
   Bump VERSION whenever you change any app file, so phones and desktops pick up the update. */
const VERSION = 'ld-2026-12-24-34c';
const CORE = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'css/os.css',
  'js/config.js',
  'js/workout.js',
  'js/plan.js',
  'js/ampel.js',
  'js/watch.js',
  'js/endure.js',
  'js/review.js',
  'js/lift.js',
  'js/app.js',
  'js/sync.js',
  'js/garmin.js',
  'js/brief.js',
  'js/os.js',
  'js/belt.js',
  'js/push.js',
  'js/wko.js',
  'js/exam.js',
  'img/bg.jpg',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png'
];
const CDN = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js';

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    // cache: 'reload' skips the browser's HTTP cache (GitHub Pages sends max-age=600), so an update never stores old files
    await c.addAll(CORE.map(u => new Request(u, { cache: 'reload' })));
    // the sync lib URL is versioned: take the copy of the old cache over, so a shaky network during an update never loses it (50 agents #32)
    const old = await caches.match(CDN);
    // an opaque copy (stored without CORS) would fail the integrity check for good: fetch it anew
    if (old && old.type !== 'opaque') await c.put(CDN, old);
    else try { await c.add(new Request(CDN, { mode: 'cors' })); } catch (err) { /* offline install: sync lib loads later */ }
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    // only this app's old caches: on GitHub Pages other project sites share the same origin
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('ld-') && k !== VERSION).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', e => { if (e.data === 'skip') self.skipWaiting(); });

/* Push reminders sent by the Supabase function push-reminders */
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Life dashboard', {
    body: d.body || '',
    tag: d.tag || 'ld',
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    data: { url: d.url || './?tab=today' }
  }));
});
// A tap opens the app on Today: an open window is focused and told to switch, otherwise the app is started with ?tab=today
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || './?tab=today';
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if ('focus' in w) { try { w.postMessage({ go: 'today' }); } catch (err) { /* ignore */ } return w.focus(); }
    }
    return self.clients.openWindow(url);
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const same = url.origin === self.location.origin;
  if (!same && req.url !== CDN) return; // Supabase API calls always go to the network
  if (same && url.pathname.includes('/data/')) {
    // Morning brief: always the newest file from the network, the cached one only offline.
    // Stored without the ?t=… query, so there is one entry per file instead of one per fetch.
    const key = url.origin + url.pathname;
    e.respondWith(fetch(req).then(res => { if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(key, copy)); } return res; }).catch(() => caches.match(key, { ignoreSearch: true })));
    return;
  }
  if (req.url === CDN) {
    // Sync library: if the first install was offline, fetch it (CORS, so it can be stored) as soon as there is a connection
    e.respondWith(caches.match(CDN).then(r => r || fetch(new Request(CDN, { mode: 'cors' })).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(CDN, copy)); }
      return res;
    })));
    return;
  }
  if (req.mode === 'navigate') {
    // App shell: cached copy, so it opens instantly and offline.
    e.respondWith(caches.match('index.html', { ignoreSearch: true }).then(r => r || fetch(req)));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(r => r || fetch(req).then(res => {
    if (res.ok && same) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
    return res;
  })));
});
