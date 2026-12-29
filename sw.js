// Keeps the app working offline. Change the version whenever any file changes.
const V = 'audiotag-2';
const FILES = ['./', 'index.html', 'style.css', 'camo.svg', 'splash.js', 'app.js', 'engine.js', 'store.js', 'lookup.js', 'samples.json', 'manifest.webmanifest', 'taglib.js', 'taglib-wrapper.js', 'taglib-web.wasm', 'inter-latin-wght-normal.woff2', 'inter-latin-ext-wght-normal.woff2', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('audiotag-') && x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => { if (e.request.method === 'GET' && new URL(e.request.url).origin === location.origin) e.respondWith(caches.open(V).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request))); });
