// Flight physics: wind field, kite motion, the string constraint and the string
// shape used for pench collision. Pure sim — no drawing here.
import { CFG } from '../config.js';
import { clamp, damp } from './util.js';

export const STRING_PTS = 9;                 // points per string
export const UPPER_FROM = Math.round((1 - CFG.STRING_UPPER) * (STRING_PTS - 1)); // first fighting point (2)

const _w = [0, 0];

/**
 * Wind at a point: act wind (direction + strength, boosted by gusts) plus a
 * smooth sum of sines over position and time, plus any sky-event forces.
 * Returns a shared [x, y] array — copy it if you need to keep it.
 */
export function windAt(g, x, y) {
  const wd = g.wind;
  const t = g.time;
  const s = wd.strength * wd.gust;
  const turb = wd.turb;
  // slow rolling eddies
  const ex = Math.sin(x * 2.1 + t * 0.55) * Math.cos(y * 3.3 - t * 0.4) + 0.5 * Math.sin(x * 5.3 - t * 1.1 + y * 2.0);
  const ey = Math.cos(x * 2.7 - t * 0.6) * Math.sin(y * 2.9 + t * 0.5) + 0.5 * Math.sin(x * 4.1 + t * 0.9);
  _w[0] = wd.dx * s + ex * turb + wd.fx;
  _w[1] = wd.dy * s * 0.35 + ey * turb * 0.7 - CFG.LIFT + wd.fy;
  // sky events can add local forces (gust wall etc.)
  const fields = g.fields;
  for (let i = 0; i < fields.length; i++) fields[i](x, y, _w);
  return _w;
}

/** Advance one flying kite by dt seconds. */
export function stepKite(g, k, dt) {
  // ── input smoothing; ease to zero if the phone went quiet ──
  let tx = k.tgtX;
  let ty = k.tgtY;
  if (g.now - k.lastInput > CFG.INPUT_TIMEOUT * 1000) {
    tx = 0;
    ty = 0;
  }
  const a = damp(CFG.INPUT_SMOOTH, dt);
  k.inX += (tx - k.inX) * a;
  k.inY += (ty - k.inY) * a;

  // ── tug burst ──
  if (k.tugCd > 0) k.tugCd -= dt;
  if (k.tugT > 0) k.tugT -= dt;
  if (k.tugFlash > 0) k.tugFlash -= dt;
  if (k.wantTug) {
    k.wantTug = false;
    if (k.tugCd <= 0) {
      k.tugT = CFG.TUG_TIME;
      k.tugCd = CFG.TUG_COOLDOWN;
      k.tugFlash = 0.4;
      const sp = Math.hypot(k.vx, k.vy);
      const imp = CFG.TUG_IMPULSE * CFG.PACE * k.speedMul;
      if (sp > 0.06) {
        k.vx += (k.vx / sp) * imp;
        k.vy += (k.vy / sp) * imp;
      } else {
        k.vy -= imp; // nearly still: straight up
      }
      g.bus.emit('tug', k);
    }
  }

  // ── forces ── (PACE scales how fast kites move without touching timers)
  k.speedMul = k.bot ? CFG.bots.SPEED : 1;
  const pace = CFG.PACE;
  const thrust = CFG.THRUST * pace * k.speedMul;
  const w = windAt(g, k.x, k.y);
  let ax = k.inX * thrust + w[0] * CFG.WIND_PUSH * pace;
  let ay = -k.inY * thrust + (w[1] * CFG.WIND_PUSH + CFG.GRAVITY) * pace;

  // soft floor just above the rooftops
  const floor = k.ay - CFG.FLOOR_ABOVE_ROOF;
  if (k.y > floor) ay -= (k.y - floor) * 60;

  // RAAT ring: push back in and fray the string while outside
  const z = g.zone;
  if (z.on) {
    let out = false;
    if (k.x < z.x0) { ax += CFG.zone.PUSH; out = true; }
    else if (k.x > z.x1) { ax -= CFG.zone.PUSH; out = true; }
    if (k.y < z.y0) { ay += CFG.zone.PUSH; out = true; }
    if (out && k.shield <= 0) k.outT += dt;
    else k.outT = Math.max(0, k.outT - dt * 2);
  } else {
    k.outT = 0;
  }

  k.vx += ax * dt;
  k.vy += ay * dt;

  const drag = Math.exp(-CFG.DRAG * dt);
  k.vx *= drag;
  k.vy *= drag;

  const maxS = CFG.MAX_SPEED * pace * (k.tugT > 0 ? CFG.TUG_SPEED_MULT : 1) * k.speedMul;
  const sp = Math.hypot(k.vx, k.vy);
  if (sp > maxS) {
    // ease down to the cap so a tug's extra speed bleeds off instead of snapping
    const target = Math.max(maxS, sp * Math.exp(-8 * dt));
    k.vx *= target / sp;
    k.vy *= target / sp;
  }
  k.maxSpeed = maxS;

  k.x += k.vx * dt;
  k.y += k.vy * dt;

  // ── sky bounds ──
  const pad = CFG.WALL_PAD;
  if (k.x < pad) { k.x = pad; if (k.vx < 0) k.vx *= -0.3; }
  else if (k.x > g.W - pad) { k.x = g.W - pad; if (k.vx > 0) k.vx *= -0.3; }
  if (k.y < CFG.SKY_TOP) { k.y = CFG.SKY_TOP; if (k.vy < 0) k.vy *= -0.3; }
  const hard = k.ay - 0.03;
  if (k.y > hard) { k.y = hard; if (k.vy > 0) k.vy = 0; }

  // ── string length is a hard constraint ──
  const L = CFG.STRING_LEN;
  let dx = k.x - k.ax;
  let dy = k.y - k.ay;
  let d = Math.hypot(dx, dy);
  if (d > L) {
    const nx = dx / d;
    const ny = dy / d;
    k.x = k.ax + nx * L;
    k.y = k.ay + ny * L;
    const vr = k.vx * nx + k.vy * ny;
    if (vr > 0) {
      k.vx -= vr * nx;
      k.vy -= vr * ny;
    }
    d = L;
  }
  k.slack = clamp(1 - d / L, 0, 1);
  k.speed = Math.hypot(k.vx, k.vy);
}

/**
 * String shape: quadratic Bézier anchor → kite that sags more when slack,
 * sampled into 9 points. Also refreshes the bounding box of the upper 75 %.
 */
export function updateString(g, k, dt) {
  const mx = (k.ax + k.x) / 2;
  const my = (k.ay + k.y) / 2;
  const w = windAt(g, mx, my);
  const sag = CFG.STRING_SAG * (0.18 + k.slack * 0.9);
  const tx = mx + (w[0] * 0.22 - k.vx * 0.10) * (0.4 + k.slack);
  const ty = my + sag - k.vy * 0.05;
  // the belly of the string lags behind, which gives it a whip
  const a = k.cInit ? damp(7, dt) : 1;
  k.cx += (tx - k.cx) * a;
  k.cy += (ty - k.cy) * a;
  k.cInit = true;

  const p = k.pts;
  const n = STRING_PTS - 1;
  let minx = Infinity;
  let miny = Infinity;
  let maxx = -Infinity;
  let maxy = -Infinity;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    const x = u * u * k.ax + 2 * u * t * k.cx + t * t * k.x;
    const y = u * u * k.ay + 2 * u * t * k.cy + t * t * k.y;
    p[i * 2] = x;
    p[i * 2 + 1] = y;
    if (i >= UPPER_FROM) {
      if (x < minx) minx = x;
      if (x > maxx) maxx = x;
      if (y < miny) miny = y;
      if (y > maxy) maxy = y;
    }
  }
  k.bx0 = minx;
  k.by0 = miny;
  k.bx1 = maxx;
  k.by1 = maxy;
}

/** A cut kite flutters down, spinning and drifting with the wind. */
export function stepFaller(g, f, dt) {
  f.t += dt;
  const w = windAt(g, f.x, f.y);
  f.vx += (w[0] * 0.9 - f.vx * 0.8) * dt;
  f.vy += (0.11 - f.vy * 1.4) * dt + Math.sin(f.t * 5 + f.seed) * 0.25 * dt;
  f.x += (f.vx + Math.sin(f.t * 3.1 + f.seed) * 0.10) * dt;
  f.y += f.vy * dt;
  f.rot += f.vr * dt;
  f.vr += (Math.sin(f.t * 2.3 + f.seed) * 4 - f.vr * 0.6) * dt;
  return f.t < f.life && f.y < 1.1;
}
