// Service worker de LOOK: permite abrir el juego sin conexión (el modo online sí necesita internet)
const CACHE = 'look-v1';
const SHELL = ['./', 'index.html', 'manifest.json', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;   // la API nunca se cachea
  e.respondWith(
    fetch(r).then(resp => { if (resp.ok) { const copy = resp.clone(); caches.open(CACHE).then(c => c.put(r, copy)); } return resp; })
      .catch(() => caches.match(r).then(m => m || caches.match('index.html')))
  );
});
