// Makes the app work offline and handles updates.
// TO RELEASE AN UPDATE: change VERSION and re-upload. Phones then show "An update is ready".
// Two parts, kept in quotes: '12.9' is followed by '12.10'. The second part goes up with every change.
// The first goes up, and the second restarts at 0, on the first change after an upload to GitHub.
// Never use the same number twice, or phones keep the old files.
// This file only ever touches the app's own code files. Workouts are in IndexedDB, not here.
const VERSION = '12.8';
const PREFIX = 'workout-tracker-v';
const CACHE = PREFIX + VERSION;
const FILES = ['./', 'index.html', 'style.css', 'manifest.webmanifest', 'js/app.js', 'js/db.js', 'js/data.js', 'js/logic.js', 'js/score.js', 'js/weights.js', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => {
  // Either every file downloads or the old version stays in place.
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k)))));
});
self.addEventListener('message', e => { if (e.data === 'update') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(e.request.mode === 'navigate' ? 'index.html' : e.request, { ignoreSearch: true });
    return hit || fetch(e.request);
  })());
});
