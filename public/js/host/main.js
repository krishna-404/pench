// Big-screen host: wires the relay, the game simulation, both renderers, the
// HUD, the camera director, sound and admin commands.
//
// URL params: ?round=180 ?bots=0 ?debug=1 ?mode=2d|3d ?kb=1 ?q=1..3 (lock quality)
//             ?start=0 (skip the click-to-start overlay) ?cfg.KEY=value
import { CFG, applyUrlOverrides } from '../config.js';
import { Net } from './net.js';
import { Game } from './game.js';
import { Hud } from './hud.js';
import { Phones } from './phones.js';
import { Bots } from './bots.js';
import { Director } from './director.js';
import { SkyEvents } from './events.js';
import { HostAudio } from './audio.js';
import { makeCommands } from './commands.js';
import { spaceKey } from './acts.js';
import { Renderer2D } from '../render/render2d.js';

const params = new URLSearchParams(location.search);
applyUrlOverrides(params);
const $ = (id) => document.getElementById(id);

const game = new Game();
const net = new Net();
const hud = new Hud(game);
const phones = new Phones(game, net);
const bots = new Bots(game);
bots.setOn(params.get('bots') !== '0');
const director = new Director(game);
const events = new SkyEvents(game);
const audio = new HostAudio(game);

// ───────────────────────── renderers ─────────────────────────

const c2d = $('c2d');
const s3d = $('s3d');
const r2d = new Renderer2D(c2d);
r2d.attach(game);
let r3d = null;
let r3dFailed = false;
let mode = '2d';
let fadeUntil = 0;
const wantMode = params.get('mode');           // '2d' | '3d' | null (auto: 3D if the GPU keeps up)
let autoFallback = wantMode !== '3d' && wantMode !== '2d';
const lockedQ = Number(params.get('q')) || 0;  // ?q=3 pins quality (no auto scaling)
let q2d = lockedQ || CFG.quality;
r2d.setQuality(q2d);

const size = { w: 1, h: 1, dpr: 1 };
function resize() {
  size.w = window.innerWidth;
  size.h = window.innerHeight;
  size.dpr = window.devicePixelRatio || 1;
  game.setWorld(size.w / size.h);
  r2d.resize(size.w, size.h, size.dpr);
  if (r3d) r3d.resize(size.w, size.h, size.dpr);
}
window.addEventListener('resize', resize);
resize();

async function ensure3d() {
  if (r3d || r3dFailed) return r3d;
  try {
    const mod = await import('../render/render3d.js');
    r3d = new mod.Renderer3D(s3d);
    r3d.attach(game);
    r3d.resize(size.w, size.h, size.dpr);
    if (lockedQ) r3d.setQuality(lockedQ);
  } catch (err) {
    console.warn('3D renderer unavailable, staying in 2D:', err);
    r3dFailed = true;
    r3d = null;
  }
  return r3d;
}

const perf = { frames: 0, t: 0, low: 0, high: 0, warm: 4 };

/** Switch renderers live with a crossfade. The game never notices. */
async function setMode(m, byUser = false) {
  if (byUser) autoFallback = false;
  if (m === '3d' && !(await ensure3d())) m = '2d';
  if (m === mode) return;
  mode = m;
  fadeUntil = performance.now() + CFG.MODE_FADE * 1000 + 80;
  c2d.classList.toggle('off', m !== '2d');
  s3d.classList.toggle('off', m !== '3d');
  perf.low = 0;
  perf.warm = 3;
}
const activeRenderer = () => (mode === '3d' && r3d ? r3d : r2d);
hud.project = (x, y) => activeRenderer().project(x, y);

// ───────────────────────── start overlay (unlocks audio) ─────────────────────────

let started = false;
function start() {
  if (started) return;
  started = true;
  $('start').hidden = true;
  audio.unlock();
}
if (params.get('start') === '0') start();
else {
  $('start').hidden = false;
  $('start').addEventListener('pointerdown', start);
}

// ───────────────────────── relay ─────────────────────────

let fps = 60;
const commands = makeCommands({
  game, net, hud, bots, director, events, audio, setMode,
  getMode: () => mode,
  getFps: () => fps,
  onFirst: () => start(),   // the admin's first command also starts the show
});

net
  .on('roster', (m) => {
    // (re)connected to the relay: sync with who is really there
    const here = new Set(m.players.map((p) => p.id));
    for (const k of game.list) if (!k.bot && k.id > 0 && !here.has(k.id)) game.dropPlayer(k.id);
    for (const p of m.players) game.addPlayer(p.id, p.name);
  })
  .on('join', (m) => game.addPlayer(m.id, m.name))
  .on('leave', (m) => game.dropPlayer(m.id))
  .on('i', (m) => game.input(m.id, m.x, m.y, m.g, m.r))
  .on('cmd', (m) => commands.handle(m))
  .on('open', () => { $('offline').hidden = true; })
  .on('close', () => {
    $('offline').hidden = false;
    if (net.replaced) $('offline').textContent = 'Another big screen took over. Close this tab.';
  });
net.connect();

// Join URL for the QR code: PUBLIC_URL if the server has one, else this origin.
fetch('/info').then((r) => r.json()).catch(() => ({})).then((info) => {
  const base = info.publicUrl || location.origin;
  const local = /^(localhost|127\.|\[::1\])/.test(new URL(base).hostname);
  const insecure = !base.startsWith('https:');
  hud.setJoin(`${base}/play`, local
    ? 'Phones cannot open "localhost". Open this page through an HTTPS URL (your domain or a tunnel).'
    : insecure ? 'This is not HTTPS — phone tilt sensors will be blocked. Touch controls still work.' : '');
});

// ───────────────────────── keyboard ─────────────────────────

const keys = new Set();
const kb = params.get('kb') === '1'; // a keyboard-flown test kite: arrows + Enter (R = roar)
if (kb) game.addPlayer(-1, 'Keyboard');

const debug = $('debug');
debug.hidden = params.get('debug') !== '1';
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('keydown', (e) => {
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  keys.add(e.code);
  if (!started) {
    start();
    if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); return; }
  }
  switch (e.code) {
    case 'Space': if (!hud.skipCard()) spaceKey(game); break;
    case 'KeyB': bots.setOn(!bots.on); break;
    case 'KeyQ': hud.toggleQR(); break;
    case 'KeyV': setMode(mode === '2d' ? '3d' : '2d', true); break;
    case 'KeyA': director.setAuto(!director.auto); break;
    case 'KeyD': debug.hidden = !debug.hidden; break;
    case 'BracketLeft':
    case 'BracketRight':
      // [ slower · ] faster — overall kite speed
      CFG.PACE = Math.max(0.3, Math.min(1.5, Math.round((CFG.PACE + (e.code === 'BracketLeft' ? -0.05 : 0.05)) * 100) / 100));
      hud.note(`Kite speed ${Math.round(CFG.PACE * 100)}%`);
      break;
    case 'KeyF':
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen().catch(() => {});
      break;
    default: return;
  }
  e.preventDefault();
});

// ───────────────────────── loop ─────────────────────────

let last = performance.now();
let debugAt = 0;
let stateAt = 0;

function step(dt, now) {
  if (kb) {
    const x = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
    const y = (keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0);
    const tug = keys.has('Enter');
    if (tug) keys.delete('Enter');
    game.input(-1, x, y, tug, keys.has('KeyR'));
  }
  bots.update(dt);
  game.update(dt);
  phones.tick(now);
  audio.update(dt);
  if (now - stateAt > 1000 / CFG.ADMIN_STATE_HZ) {
    stateAt = now;
    net.state(commands.state());
  }
}

/** Auto quality: shed effects when the frame rate sags, restore them when it recovers. */
function tunePerf(dt) {
  perf.frames++;
  perf.t += dt;
  if (perf.t < 2) return;
  const f = perf.frames / perf.t;
  perf.frames = 0;
  perf.t = 0;
  if (perf.warm > 0) { perf.warm -= 2; return; }
  if (lockedQ || document.hidden || performance.now() < fadeUntil) return;
  if (mode === '3d' && r3d) {
    if (f < CFG.FPS_3D_MIN) {
      if (++perf.low >= 2) {
        perf.low = 0;
        if ((r3d.quality ?? 3) > 2) r3d.setQuality(2);       // first drop bloom…
        else if (autoFallback) setMode('2d');                 // …then fall back to 2D on its own
      }
    } else perf.low = 0;
  } else if (f < CFG.FPS_2D_LOW) {
    perf.high = 0;
    if (++perf.low >= 2 && q2d > 1) { perf.low = 0; r2d.setQuality(--q2d); }
  } else {
    perf.low = 0;
    if (f > 57 && q2d < CFG.quality && ++perf.high >= 6) { perf.high = 0; r2d.setQuality(++q2d); }
  }
}

let frameErrors = 0;
function frame(now) {
  requestAnimationFrame(frame);   // re-arm first: one bad frame must never freeze the show
  // rAF timestamps can lag behind the hidden-tab ticker's clock: never step backwards
  const dt = Math.max(0, Math.min(0.25, (now - last) / 1000));
  if (now > last) last = now;
  if (dt > 0) fps += (1 / dt - fps) * 0.05;

  try {
    drawFrame(dt, now);
  } catch (err) {
    if (frameErrors++ < 5) console.error('frame failed', err);
  }
}

function drawFrame(dt, now) {
  // On a slow frame, run the sim in small steps so the round clock keeps real time.
  let rem = dt;
  do {
    const h = Math.min(rem, 1 / 30);
    step(h, now);
    rem -= h;
  } while (rem > 1e-4);
  const view = director.update(dt);

  const fading = now < fadeUntil;
  r2d.active = mode === '2d' || fading;
  if (r2d.active) r2d.render(game, view, dt);
  if (r3d) {
    r3d.active = mode === '3d' || fading;
    if (r3d.active) r3d.render(game, view, dt);
  }
  hud.update(now);
  hud.spot(view.label, view.color);
  tunePerf(dt);

  if (!debug.hidden && now - debugAt > 250) {
    debugAt = now;
    const rr = activeRenderer();
    debug.textContent = [
      `Kai Po Che · ${net.connected ? 'online' : 'OFFLINE'} · ${fps.toFixed(0)} fps · ${mode.toUpperCase()} q${mode === '3d' && r3d ? r3d.quality ?? '-' : q2d} · rtt ${Number.isFinite(net.rtt) ? net.rtt : '–'} ms`,
      `players ${game.list.length} (${bots.humans()} human) · msgs in ${net.mpsIn}/s out ${net.mpsOut}/s`,
      `pace ${CFG.PACE.toFixed(2)} · bot pace ${CFG.bots.SPEED.toFixed(2)} · contests ${game.contests.size} · fallers ${game.fallers.length} · particles ${rr.parts ? rr.parts.n : '-'} · timeScale ${game.timeScale.toFixed(2)}`,
      `phase ${game.phase} act ${game.actCfg ? game.actCfg.key : '-'} · wind ${(game.wind.strength * game.wind.gust).toFixed(2)} @ ${((game.wind.angle * 180) / Math.PI).toFixed(0)}°`,
      `director ${director.auto ? 'AUTO' : 'MANUAL'} · shot ${view.shot}${view.target ? ` → ${view.target.name}` : ''} · events ${events.active.map((e) => e.kind).join(',') || '-'}`,
      `raja ${game.raja ? `${game.raja.k.name} ${game.raja.k.hp}/${game.raja.k.hpMax} m ${game.raja.m.toFixed(2)} ×${game.raja.attackers.length}` : '-'}`,
    ].join('\n');
  }
}
requestAnimationFrame(frame);

// Keep the round alive if the tab is hidden (rAF stops): tick the sim without drawing.
setInterval(() => {
  const now = performance.now();
  let gap = (now - last) / 1000;
  if (gap < 0.25) return;
  last = now;
  gap = Math.min(gap, 2);
  while (gap > 0) {
    const dt = Math.min(gap, 1 / 30);
    step(dt, now);
    director.update(dt);
    gap -= dt;
  }
}, 200);

// Start in the requested mode; "auto" tries 3D and falls back by itself if it is slow.
if (wantMode !== '2d') setMode('3d');

Object.assign(window, { game, hud, bots, r2d, director, events, audio, net, setMode }); // console tuning
