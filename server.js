// LOOK · servidor del modo multijugador (sin dependencias, Node 18 o superior)
// Sirve el juego (carpeta public/) y las rutas que el juego espera:
//   GET   /api/ping                  -> { ok: true }
//   GET   /api/room/:code            -> { exists, data }
//   PUT   /api/room/:code            -> crea/reemplaza la sala (solo su anfitrión)
//   PATCH /api/room/:code            -> actualiza campos de la sala
//   GET   /api/room/:code/stream     -> eventos en tiempo real (SSE)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = +process.env.PORT || 3000;
// Los archivos del juego van en la carpeta public/. Si se subieron sueltos junto a server.js (sin carpeta),
// se sirven desde aquí, pero SOLO los archivos del juego (nunca server.js, package.json, etc.).
const PUB_DIR = path.join(__dirname, 'public');
const FLAT = !fs.existsSync(PUB_DIR);
const PUBLIC = FLAT ? __dirname : PUB_DIR;
const FLAT_OK = /^(index\.html|manifest\.json|sw\.js|icon-[a-z0-9-]+\.png)$/;
const TRUST_PROXY = process.env.TRUST_PROXY === '1';   // pon TRUST_PROXY=1 si estás detrás de Render, Railway, nginx…
const ROOM_TTL = 6 * 3600 * 1000;                       // una sala sin actividad se borra a las 6 h
const MAX_ROOMS = 2000;
const MAX_BODY = 10 * 1024;
const RATE_LIMIT = 900;                                  // peticiones por minuto y por IP
const CODE_RE = /^[A-Z0-9]{5}$/;
const PID_RE = /^[A-Za-z0-9_-]{4,40}$/;

const rooms = new Map();   // code -> { data, last, clients:Set<res> }

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8'
};
const SEC = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'SAMEORIGIN'
};

function send(res, code, body, headers) {
  const isObj = body !== null && typeof body === 'object';
  res.writeHead(code, Object.assign({ 'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }, SEC, headers));
  res.end(isObj ? JSON.stringify(body) : (body || ''));
}

// ---- límite de peticiones por IP ----
const hits = new Map();
function ipOf(req) {
  if (TRUST_PROXY) { const f = req.headers['x-forwarded-for']; if (f) return String(f).split(',')[0].trim(); }
  return req.socket.remoteAddress || '?';
}
function limited(req) {
  const ip = ipOf(req), now = Date.now();
  let h = hits.get(ip);
  if (!h || now - h.t > 60000) { h = { t: now, n: 0 }; hits.set(ip, h); }
  return ++h.n > RATE_LIMIT;
}
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (now - v.t > 60000) hits.delete(k); }, 60000).unref();

// ---- salas ----
function broadcast(room) {
  const msg = 'data: ' + JSON.stringify(room.data) + '\n\n';
  for (const c of room.clients) { try { c.write(msg); } catch (e) { room.clients.delete(c); } }
}
function sweep() {
  const now = Date.now();
  for (const [code, r] of rooms) {
    if (r.clients.size === 0 && now - r.last > ROOM_TTL) rooms.delete(code);
  }
}
setInterval(sweep, 10 * 60 * 1000).unref();
setInterval(() => { for (const r of rooms.values()) for (const c of r.clients) { try { c.write(': ping\n\n'); } catch (e) { r.clients.delete(c); } } }, 20000).unref();

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > MAX_BODY) { reject(new Error('big')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); resolve(o && typeof o === 'object' && !Array.isArray(o) ? o : null); } catch (e) { resolve(null); } });
    req.on('error', reject);
  });
}

const clean = o => { // evita claves peligrosas
  const r = {}; for (const k of Object.keys(o)) { if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue; r[k] = o[k]; } return r;
};

async function api(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean);   // ['api','room',code,'stream']
  if (parts[1] === 'ping' && parts.length === 2) return send(res, 200, { ok: true });
  if (parts[1] !== 'room' || !parts[2] || !CODE_RE.test(parts[2])) return send(res, 404, { error: 'not_found' });
  const code = parts[2], pid = String(req.headers['x-pid'] || '');

  // tiempo real (el navegador no puede enviar cabeceras en EventSource, así que no exige X-Pid)
  if (parts[3] === 'stream' && req.method === 'GET') {
    res.writeHead(200, Object.assign({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' }, SEC));
    let room = rooms.get(code);
    if (!room) { room = { data: null, last: Date.now(), clients: new Set() }; rooms.set(code, room); }
    room.clients.add(res);
    res.write('retry: 2000\n\n');
    res.write('data: ' + JSON.stringify(room.data) + '\n\n');
    req.on('close', () => { room.clients.delete(res); room.last = Date.now(); if (!room.data && room.clients.size === 0) rooms.delete(code); });
    return;
  }
  if (parts.length !== 3) return send(res, 404, { error: 'not_found' });
  if (!PID_RE.test(pid)) return send(res, 401, { error: 'pid' });

  const room = rooms.get(code);
  if (req.method === 'GET') return send(res, 200, { exists: !!(room && room.data), data: room ? room.data : null });

  if (req.method === 'PUT') {
    const body = await readJson(req); if (!body) return send(res, 400, { error: 'json' });
    if (room && room.data && room.data.hostId !== pid) return send(res, 403, { error: 'forbidden' });
    if (body.hostId !== pid) return send(res, 403, { error: 'host' });
    if (!room && rooms.size >= MAX_ROOMS) return send(res, 503, { error: 'full' });
    const r = room || { data: null, last: 0, clients: new Set() };
    r.data = clean(body); r.last = Date.now(); rooms.set(code, r); broadcast(r);
    return send(res, 200, { ok: true });
  }

  if (req.method === 'PATCH') {
    if (!room || !room.data) return send(res, 404, { error: 'no_room' });
    const body = await readJson(req); if (!body) return send(res, 400, { error: 'json' });
    const d = room.data, isHost = d.hostId === pid, isGuest = d.guestId && d.guestId === pid;
    const keys = Object.keys(body);
    if (!isHost && !isGuest) {
      // entrar como invitado: solo si la sala tiene hueco
      const okKeys = keys.every(k => ['guestId', 'guestName', 'guestAv'].includes(k));
      if (!(okKeys && body.guestId === pid && !d.guestId)) return send(res, 403, { error: 'forbidden' });
    } else if (isGuest) {
      // el invitado solo escribe su respuesta y sus reacciones
      if (!keys.every(k => k === 'ans_g' || k === 'react_g' || k === 'guestName' || k === 'guestAv')) return send(res, 403, { error: 'forbidden' });
    } else {
      // el anfitrión controla la partida, pero no puede cambiar quién es quién
      if (keys.some(k => k === 'hostId' || k === 'guestId' || k === 'code')) return send(res, 403, { error: 'forbidden' });
    }
    Object.assign(d, clean(body)); room.last = Date.now(); broadcast(room);
    return send(res, 200, { ok: true });
  }
  return send(res, 405, { error: 'method' });
}

// ---- archivos estáticos ----
function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Método no permitido');
  let p; try { p = decodeURIComponent(url.pathname); } catch (e) { return send(res, 400, 'Ruta no válida'); }
  if (p.includes('\0')) return send(res, 400, 'Ruta no válida');
  if (p.endsWith('/')) p += 'index.html';
  const file = path.normalize(path.join(PUBLIC, p));
  if (file !== PUBLIC && !file.startsWith(PUBLIC + path.sep)) return send(res, 403, 'Prohibido');
  if (FLAT && !FLAT_OK.test(path.relative(PUBLIC, file))) return send(res, 404, 'No encontrado');
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'No encontrado');
    const ext = path.extname(file).toLowerCase();
    const noCache = ext === '.html' || path.basename(file) === 'sw.js' || path.basename(file) === 'manifest.json';
    res.writeHead(200, Object.assign({ 'Content-Type': MIME[ext] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': noCache ? 'no-cache' : 'public, max-age=86400' }, SEC));
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  try {
    if (limited(req)) return send(res, 429, { error: 'rate' });
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/')) return api(req, res, url).catch(() => send(res, 400, { error: 'bad' }));
    return serveStatic(req, res, url);
  } catch (e) { send(res, 500, 'Error'); }
});
server.keepAliveTimeout = 65000;
server.listen(PORT, '0.0.0.0', () => console.log('LOOK en marcha → http://localhost:' + PORT));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
