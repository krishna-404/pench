// Big-screen host: wires the relay, the game simulation, the renderer and the HUD.
import { CFG, applyUrlOverrides } from '../config.js';
import { Net } from './net.js';
import { Game } from './game.js';
import { Hud } from './hud.js';
import { Phones } from './phones.js';
import { Bots } from './bots.js';
import { spaceKey } from './acts.js';
import { Renderer2D } from '../render/render2d.js';

const params = new URLSearchParams(location.search);
applyUrlOverrides(params);

const game = new Game();
const net = new Net();
const hud = new Hud(game);
const phones = new Phones(game, net);
const bots = new Bots(game);
bots.setOn(params.get('bots') !== '0');
const r2d = new Renderer2D(document.getElementById('c2d'));
r2d.attach(game);
hud.project = (x, y) => r2d.project(x, y);
Object.assign(window, { game, hud, bots, r2d }); // handy for live tuning from the console

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  game.setWorld(w / h);
  r2d.resize(w, h, window.devicePixelRatio || 1);
}
window.addEventListener('resize', resize);
resize();

// ───────────────────────── relay ─────────────────────────

net
  .on('roster', (m) => { for (const p of m.players) game.addPlayer(p.id, p.name); })
  .on('join', (m) => game.addPlayer(m.id, m.name))
  .on('leave', (m) => game.dropPlayer(m.id))
  .on('i', (m) => game.input(m.id, m.x, m.y, m.g, m.r))
  .on('open', () => { document.getElementById('offline').hidden = true; })
  .on('close', () => { document.getElementById('offline').hidden = net.replaced; });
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
const kb = params.get('kb') === '1'; // ?kb=1 adds a keyboard-flown test kite (arrows + Enter)
if (kb) game.addPlayer(-1, 'Keyboard');

const debug = document.getElementById('debug');
debug.hidden = params.get('debug') !== '1';
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('keydown', (e) => {
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  keys.add(e.code);
  switch (e.code) {
    case 'Space': if (!hud.skipCard()) spaceKey(game); break;
    case 'KeyB': bots.setOn(!bots.on); break;
    case 'KeyQ': hud.toggleQR(); break;
    case 'KeyD': debug.hidden = !debug.hidden; break;
    case 'KeyF':
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen().catch(() => {});
      break;
    default: return;
  }
  e.preventDefault();
});

// ───────────────────────── loop ─────────────────────────

const view = { cam: { x: game.W / 2, y: 0.5, z: 1 }, dim: 0, focus: null, pip: null, replay: null };
let last = performance.now();
let fps = 60;
let debugAt = 0;

function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  fps += (1 / Math.max(dt, 1e-4) - fps) * 0.05;

  if (kb) {
    const x = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
    const y = (keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0);
    const tug = keys.has('Enter');
    if (tug) keys.delete('Enter');
    game.input(-1, x, y, tug, false);
  }

  bots.update(dt);
  game.update(dt);
  phones.tick(now);

  view.cam.x = game.W / 2;
  r2d.render(game, view, dt);
  hud.update(now);

  if (!debug.hidden && now - debugAt > 250) {
    debugAt = now;
    const lines = [
      `Kai Po Che · ${net.connected ? 'online' : 'OFFLINE'} · ${fps.toFixed(0)} fps · rtt ${Number.isFinite(net.rtt) ? net.rtt : '–'} ms`,
      `players ${game.list.length} (${bots.humans()} human) · msgs in ${net.mpsIn}/s out ${net.mpsOut}/s`,
      `contests ${game.contests.size} · fallers ${game.fallers.length} · particles ${r2d.parts.n} · timeScale ${game.timeScale.toFixed(2)}`,
      `phase ${game.phase} act ${game.act} · wind ${(game.wind.strength * game.wind.gust).toFixed(2)} @ ${((game.wind.angle * 180) / Math.PI).toFixed(0)}°`,
    ];
    debug.textContent = lines.join('\n');
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
