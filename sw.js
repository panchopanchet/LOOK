// Service worker de LOOK: permite abrir el juego sin conexión (el modo online sí necesita internet)
// Pide primero la versión nueva al servidor, pero si tarda más de 2,5 s (p. ej. Render "dormido")
// abre la copia guardada al momento; la versión nueva se guarda por detrás y sale la próxima vez.
// Al cambiar archivos del juego, sube el número de CACHE para que se borre la copia vieja.
const CACHE = 'look-v4';
const SHELL = ['./', 'index.html', 'manifest.json', 'icon-192.png', 'icon-512.png'];
const WAIT = 2500;
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;   // la API nunca se cachea
  const net = fetch(r).then(resp => { if (resp.ok) { const copy = resp.clone(); caches.open(CACHE).then(c => c.put(r, copy)); } return resp; });
  e.waitUntil(net.catch(() => {}));   // deja terminar la descarga aunque ya se haya respondido con la copia
  e.respondWith(new Promise(done => {
    let sent = false; const send = x => { if (!sent && x) { sent = true; done(x); } };
    const fromCache = () => caches.match(r).then(m => m || caches.match('index.html'));
    const timer = setTimeout(() => fromCache().then(m => send(m)), WAIT);
    net.then(resp => { clearTimeout(timer); send(resp); })
       .catch(() => { clearTimeout(timer); fromCache().then(m => send(m || Response.error())); });
  }));
});
