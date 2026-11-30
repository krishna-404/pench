// Kai Po Che relay server.
// Serves the three pages and relays WebSocket messages between phones, the
// big-screen host (which runs the whole game) and admin consoles.
// It holds no game state beyond "who is connected".

import http from 'node:http';
import { stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
const MAX_PLAYERS = Math.max(1, Number(process.env.MAX_PLAYERS) || 120);
// Admin access is only ever granted by this env key. Unset = admin disabled.
const ADMIN_KEY = (process.env.ADMIN_KEY || '').trim();

const HEARTBEAT_MS = 10_000;
const PLAYER_MAX_BYTES = 256;      // phone messages are tiny
const ADMIN_MAX_BYTES = 1024;
const HOST_MAX_BYTES = 256 * 1024; // host state summaries for 120 players
const PLAYER_MSGS_PER_SEC = 60;    // phones send 20 Hz; leave headroom
const PID_TTL_MS = 30 * 60_000;    // remember pid -> id for 30 min after a drop

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.webm': 'audio/webm',
  '.m4a': 'audio/mp4',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

// ───────────────────────── state ─────────────────────────

/** Connected players: id -> { id, name, pid, ws } */
const players = new Map();
/** Persistent identity: pid -> { id, seen } so a reconnect keeps its kite. */
const pids = new Map();
/** @type {import('ws').WebSocket | null} */
let host = null;
const admins = new Set();
let nextId = 1;

const stats = { in: 0, out: 0, mps: 0, cpu: 0 };

// ───────────────────────── helpers ─────────────────────────

function sanitizeName(raw) {
  const s = String(raw || '')
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}\p{N} ]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return [...s].slice(0, 14).join('').trim();
}

function sanitizePid(raw) {
  const s = String(raw || '');
  return /^[A-Za-z0-9_-]{6,40}$/.test(s) ? s : '';
}

function keyMatches(given) {
  if (!ADMIN_KEY) return false;
  const a = crypto.createHash('sha256').update(String(given || '')).digest();
  const b = crypto.createHash('sha256').update(ADMIN_KEY).digest();
  return crypto.timingSafeEqual(a, b);
}

function send(ws, str) {
  if (ws && ws.readyState === 1) {
    ws.send(str);
    stats.out++;
  }
}

function sendJson(ws, obj) {
  send(ws, JSON.stringify(obj));
}

function roster() {
  return [...players.values()].map((p) => ({ id: p.id, name: p.name }));
}

function lanUrls() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const ni of list || []) {
      if (ni.family === 'IPv4' && !ni.internal) out.push(`http://${ni.address}:${PORT}`);
    }
  }
  return out;
}

function num(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return n < lo ? lo : n > hi ? hi : n;
}

// ───────────────────────── http ─────────────────────────

const PAGES = { '/': 'index.html', '/play': 'play.html', '/admin': 'admin.html' };

async function serveStatic(req, res, pathname) {
  let rel = PAGES[pathname] || pathname;
  try {
    rel = decodeURIComponent(rel);
  } catch {
    res.writeHead(400).end('bad request');
    return;
  }
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (file !== PUBLIC_DIR && !file.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403).end('forbidden');
    return;
  }
  let st;
  try {
    st = await stat(file);
  } catch {
    st = null;
  }
  if (!st || !st.isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('not found');
    return;
  }
  const etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
  const longLived = /^\/(vendor|fonts)\//.test(pathname);
  const headers = {
    'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Content-Length': st.size,
    ETag: etag,
    // Game code must always be fresh so tuning tweaks land on a refresh.
    'Cache-Control': longLived ? 'public, max-age=86400' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  };
  if (req.headers['if-none-match'] === etag) {
    delete headers['Content-Length'];
    res.writeHead(304, headers).end();
    return;
  }
  res.writeHead(200, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(file).on('error', () => res.destroy()).pipe(res);
}

const server = http.createServer(async (req, res) => {
  let url;
  try {
    url = new URL(req.url, 'http://x');
  } catch {
    res.writeHead(400).end('bad request');
    return;
  }
  const pathname = url.pathname;

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end('method not allowed');
    return;
  }

  if (pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }).end('ok');
    return;
  }

  if (pathname === '/info') {
    const body = JSON.stringify({
      publicUrl: PUBLIC_URL || null,
      lan: lanUrls(),
      players: players.size,
      maxPlayers: MAX_PLAYERS,
      host: !!host,
      admins: admins.size,
      adminEnabled: !!ADMIN_KEY,
      mps: stats.mps,
      cpu: stats.cpu,
    });
    res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' }).end(body);
    return;
  }

  if (pathname === '/qr.svg') {
    const u = url.searchParams.get('u') || '';
    if (!u || u.length > 512) {
      res.writeHead(400, { 'Content-Type': 'text/plain' }).end('missing or oversized ?u=');
      return;
    }
    try {
      const svg = await QRCode.toString(u, {
        type: 'svg',
        margin: 1,
        errorCorrectionLevel: 'M',
        color: { dark: '#0b1026', light: '#ffffff' },
      });
      res.writeHead(200, { 'Content-Type': MIME['.svg'], 'Cache-Control': 'public, max-age=3600' }).end(svg);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain' }).end('cannot encode');
    }
    return;
  }

  serveStatic(req, res, pathname).catch(() => {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
});

// ───────────────────────── websocket ─────────────────────────

const wss = new WebSocketServer({
  noServer: true,
  perMessageDeflate: false,
  maxPayload: HOST_MAX_BYTES,
});

server.on('upgrade', (req, socket, head) => {
  let url;
  try {
    url = new URL(req.url, 'http://x');
  } catch {
    socket.destroy();
    return;
  }
  if (url.pathname !== '/ws') {
    socket.destroy();
    return;
  }
  const role = url.searchParams.get('role');
  if (role !== 'host' && role !== 'player' && role !== 'admin') {
    socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });
    ws.on('error', () => {});
    if (role === 'host') onHost(ws);
    else if (role === 'admin') onAdmin(ws, url.searchParams.get('key'));
    else onPlayer(ws, url.searchParams.get('name'), url.searchParams.get('pid'));
  });
});

function parse(data, maxBytes) {
  if (data.length > maxBytes) return null;
  try {
    const m = JSON.parse(data);
    return m && typeof m === 'object' ? m : null;
  } catch {
    return null;
  }
}

function pong(ws, m) {
  send(ws, `{"t":"pong","c":${num(m.c, 0, 1e15)},"s":${Date.now()}}`);
}

// ── host ──
function onHost(ws) {
  const old = host;
  host = ws;
  if (old && old !== ws) {
    sendJson(old, { t: 'replaced' });
    old.close(4000, 'replaced by a new host');
  }
  sendJson(ws, { t: 'roster', players: roster(), now: Date.now(), max: MAX_PLAYERS, admin: !!ADMIN_KEY });
  broadcastPlayers('{"t":"host","on":1}');
  broadcastAdmins('{"t":"host","on":1}');
  log(`host connected (${players.size} players)`);

  ws.on('message', (data, isBinary) => {
    if (isBinary) return;
    stats.in++;
    const m = parse(data, HOST_MAX_BYTES);
    if (!m) return;
    switch (m.t) {
      case 'to': {
        const p = players.get(m.id);
        if (p && m.m) sendJson(p.ws, m.m);
        break;
      }
      case 'all':
        if (m.m) broadcastPlayers(JSON.stringify(m.m));
        break;
      case 'state':
        if (admins.size) broadcastAdmins(data.toString());
        break;
      case 'ping':
        pong(ws, m);
        break;
      case 'kick': {
        const p = players.get(m.id);
        if (p) {
          sendJson(p.ws, { t: 'kicked' });
          pids.delete(p.pid);
          p.ws.close(4003, 'kicked');
        }
        break;
      }
      default:
        break;
    }
  });

  ws.on('close', () => {
    if (host === ws) {
      host = null;
      broadcastPlayers('{"t":"host","on":0}');
      broadcastAdmins('{"t":"host","on":0}');
      log('host disconnected');
    }
  });
}

// ── player ──
function onPlayer(ws, rawName, rawPid) {
  const now = Date.now();
  const pid = sanitizePid(rawPid) || crypto.randomBytes(9).toString('base64url');
  const known = pids.get(pid);
  let id = known ? known.id : 0;
  const existing = id ? players.get(id) : null;

  if (!existing && players.size >= MAX_PLAYERS) {
    sendJson(ws, { t: 'full', max: MAX_PLAYERS });
    ws.close(4002, 'sky is full');
    return;
  }
  if (!id) id = nextId++;
  const name = sanitizeName(rawName) || `Patang ${id}`;

  if (existing && existing.ws !== ws) {
    // Same phone came back before the old socket died: swap sockets, keep the kite.
    existing.ws.replaced = true;
    existing.ws.terminate();
  }
  const p = { id, name, pid, ws };
  players.set(id, p);
  pids.set(pid, { id, seen: now });

  ws.tokens = PLAYER_MSGS_PER_SEC;
  ws.tokenAt = now;

  sendJson(ws, { t: 'hi', id, pid, name, host: host ? 1 : 0 });
  if (host) sendJson(host, { t: 'join', id, name });

  ws.on('message', (data, isBinary) => {
    if (isBinary) return;
    stats.in++;
    // token bucket: drop floods without killing the socket
    const t = Date.now();
    ws.tokens = Math.min(PLAYER_MSGS_PER_SEC, ws.tokens + ((t - ws.tokenAt) * PLAYER_MSGS_PER_SEC) / 1000);
    ws.tokenAt = t;
    if (ws.tokens < 1) return;
    ws.tokens -= 1;

    const m = parse(data, PLAYER_MAX_BYTES);
    if (!m) return;
    if (m.t === 'i') {
      if (!host) return;
      const x = Math.round(num(m.x, -1, 1) * 100) / 100;
      const y = Math.round(num(m.y, -1, 1) * 100) / 100;
      send(host, `{"t":"i","id":${id},"x":${x},"y":${y},"g":${m.g ? 1 : 0}${m.r ? ',"r":1' : ''}}`);
    } else if (m.t === 'ping') {
      pong(ws, m);
    }
  });

  ws.on('close', () => {
    if (ws.replaced) return;
    const cur = players.get(id);
    if (cur && cur.ws === ws) {
      players.delete(id);
      const rec = pids.get(pid);
      if (rec) rec.seen = Date.now();
      if (host) sendJson(host, { t: 'leave', id });
    }
  });
}

// ── admin ──
function onAdmin(ws, key) {
  if (!keyMatches(key)) {
    sendJson(ws, { t: 'denied', reason: ADMIN_KEY ? 'bad-key' : 'admin-disabled' });
    ws.close(4001, 'admin key rejected');
    return;
  }
  admins.add(ws);
  sendJson(ws, { t: 'ok', host: host ? 1 : 0, now: Date.now() });

  ws.on('message', (data, isBinary) => {
    if (isBinary) return;
    stats.in++;
    const m = parse(data, ADMIN_MAX_BYTES);
    if (!m) return;
    if (m.t === 'cmd' && typeof m.c === 'string' && m.c.length <= 24) {
      // The host validates the command itself; we only vouch for the key.
      if (host) send(host, data.toString());
    } else if (m.t === 'ping') {
      pong(ws, m);
    }
  });
  ws.on('close', () => admins.delete(ws));
}

function broadcastPlayers(str) {
  for (const p of players.values()) send(p.ws, str);
}

function broadcastAdmins(str) {
  for (const ws of admins) send(ws, str);
}

// ───────────────────────── housekeeping ─────────────────────────

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    try {
      ws.ping();
    } catch {
      /* socket already gone */
    }
  }
  const cutoff = Date.now() - PID_TTL_MS;
  for (const [pid, rec] of pids) {
    if (rec.seen < cutoff && !players.has(rec.id)) pids.delete(pid);
  }
}, HEARTBEAT_MS);

let lastCpu = process.cpuUsage();
let lastAt = process.hrtime.bigint();
let lastIn = 0;
const meter = setInterval(() => {
  const now = process.hrtime.bigint();
  const cpu = process.cpuUsage();
  const elapsedUs = Number(now - lastAt) / 1000;
  const usedUs = cpu.user - lastCpu.user + (cpu.system - lastCpu.system);
  stats.cpu = Math.round((usedUs / elapsedUs) * 1000) / 10; // % of one core
  stats.mps = Math.round(((stats.in - lastIn) * 1e6) / elapsedUs);
  lastCpu = cpu;
  lastAt = now;
  lastIn = stats.in;
}, 2000);

function log(msg) {
  console.log(`[kaipoche] ${msg}`);
}

function shutdown() {
  clearInterval(heartbeat);
  clearInterval(meter);
  for (const ws of wss.clients) ws.close(1001, 'server shutting down');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

server.listen(PORT, () => {
  log(`listening on :${PORT}`);
  log(`big screen  ${PUBLIC_URL || `http://localhost:${PORT}`}/`);
  log(`phones      ${PUBLIC_URL || `http://localhost:${PORT}`}/play`);
  if (ADMIN_KEY) log(`admin       ${PUBLIC_URL || `http://localhost:${PORT}`}/admin  (key from ADMIN_KEY)`);
  else log('admin       DISABLED — set the ADMIN_KEY env var to enable /admin');
  for (const u of lanUrls()) log(`lan         ${u}`);
});
