// Big-screen host: wires the relay, the game simulation and the renderer.
import { CFG, applyUrlOverrides } from '../config.js';
import { Net } from './net.js';
import { Game } from './game.js';
import { Renderer2D } from '../render/render2d.js';

const params = new URLSearchParams(location.search);
applyUrlOverrides(params);

const game = new Game();
const net = new Net();
const r2d = new Renderer2D(document.getElementById('c2d'));
r2d.attach(game);
window.game = game; // handy for live tuning from the console

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  game.setWorld(w / h);
  r2d.resize(w, h, window.devicePixelRatio || 1);
}
window.addEventListener('resize', resize);
resize();

// ───────────────────────── relay ─────────────────────────

const hello = (k) => {
  if (!k.bot) net.to(k.id, { t: 'you', id: k.id, name: k.name, color: k.color.css, hue: k.color.hue });
};
game.bus.on('join', hello).on('rejoin', hello);

net
  .on('roster', (m) => { for (const p of m.players) game.addPlayer(p.id, p.name); })
  .on('join', (m) => game.addPlayer(m.id, m.name))
  .on('leave', (m) => game.dropPlayer(m.id))
  .on('i', (m) => game.input(m.id, m.x, m.y, m.g, m.r));
net.connect();

// ───────────────────────── keyboard test pilot (?kb=1) ─────────────────────────

const keys = new Set();
if (params.get('kb') === '1') {
  game.addPlayer(-1, 'Keyboard');
  window.addEventListener('keydown', (e) => keys.add(e.code));
  window.addEventListener('keyup', (e) => keys.delete(e.code));
}

// ───────────────────────── loop ─────────────────────────

const debug = document.getElementById('debug');
debug.hidden = params.get('debug') !== '1';
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyD') debug.hidden = !debug.hidden;
  if (e.code === 'KeyF') {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(() => {});
  }
});

const view = { cam: { x: game.W / 2, y: 0.5, z: 1 }, dim: 0, focus: null, pip: null, replay: null };
let last = performance.now();
let fps = 60;
let debugAt = 0;

function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  fps += (1 / Math.max(dt, 1e-4) - fps) * 0.05;

  if (keys.size || game.kites.has(-1)) {
    const x = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
    const y = (keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0);
    const tug = keys.has('Enter');
    if (tug) keys.delete('Enter');
    game.input(-1, x, y, tug, false);
  }

  game.update(dt);
  view.cam.x = game.W / 2;
  r2d.render(game, view, dt);

  if (!debug.hidden && now - debugAt > 250) {
    debugAt = now;
    const lines = [
      `PENCH! · ${net.connected ? 'online' : 'OFFLINE'} · ${fps.toFixed(0)} fps · rtt ${Number.isFinite(net.rtt) ? net.rtt : '–'} ms`,
      `players ${game.list.length} · msgs in ${net.mpsIn}/s out ${net.mpsOut}/s · particles ${r2d.parts.n}`,
      `wind ${(game.wind.strength * game.wind.gust).toFixed(2)} @ ${((game.wind.angle * 180) / Math.PI).toFixed(0)}°`,
    ];
    for (const k of game.list.slice(0, 12)) {
      lines.push(`${String(k.id).padStart(3)} ${k.name.padEnd(14)} in ${k.inX.toFixed(2).padStart(5)} ${k.inY.toFixed(2).padStart(5)} v ${k.speed.toFixed(2)}${k.tugT > 0 ? ' TUG' : ''}`);
    }
    debug.textContent = lines.join('\n');
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
