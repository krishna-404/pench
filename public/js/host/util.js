// Small shared helpers for the host simulation and renderers.

export const TAU = Math.PI * 2;
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
export const pick = (arr) => arr[(Math.random() * arr.length) | 0];
export const smooth = (t) => t * t * (3 - 2 * t);
export const easeOut = (t) => 1 - (1 - t) * (1 - t) * (1 - t);
/** Frame-rate independent lerp factor for a rate in 1/s. */
export const damp = (rate, dt) => 1 - Math.exp(-rate * dt);

/** Deterministic PRNG so the skyline is identical on every refresh. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360;
  s /= 100;
  l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
}

export function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function mixHex(a, b, t) {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  const c = (i) => Math.round(lerp(A[i], B[i], t) * 255);
  return `rgb(${c(0)},${c(1)},${c(2)})`;
}

/** Player colour from its join index (golden-angle hue walk). */
export function kiteColor(index, hueStep = 137.5) {
  const hue = (index * hueStep) % 360;
  // nudge lightness around the wheel so blues/purples stay readable on dark skies
  const light = hue > 200 && hue < 290 ? 62 : 55;
  const rgb = hslToRgb(hue, 90, light);
  return {
    hue,
    css: `hsl(${hue.toFixed(1)} 90% ${light}%)`,
    dark: `hsl(${hue.toFixed(1)} 85% ${light - 22}%)`,
    lite: `hsl(${hue.toFixed(1)} 100% ${light + 20}%)`,
    neon: `hsl(${hue.toFixed(1)} 100% 62%)`,
    accent: `hsl(${((hue + 150) % 360).toFixed(1)} 95% 62%)`,
    rgb,
  };
}

/**
 * Segment intersection. Returns the parameter t along a→b (0..1) or -1.
 * `out` (optional [x, y]) receives the crossing point.
 */
export function segCross(ax, ay, bx, by, cx, cy, dx, dy, out) {
  const rx = bx - ax;
  const ry = by - ay;
  const sx = dx - cx;
  const sy = dy - cy;
  const den = rx * sy - ry * sx;
  if (den > -1e-12 && den < 1e-12) return -1;
  const qx = cx - ax;
  const qy = cy - ay;
  const t = (qx * sy - qy * sx) / den;
  if (t < 0 || t > 1) return -1;
  const u = (qx * ry - qy * rx) / den;
  if (u < 0 || u > 1) return -1;
  if (out) {
    out[0] = ax + rx * t;
    out[1] = ay + ry * t;
  }
  return t;
}

/** Squared distance from point p to segment a→b. */
export function distToSeg2(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const x = ax + dx * t - px;
  const y = ay + dy * t - py;
  return x * x + y * y;
}

/** Tiny synchronous event bus. Listeners must never mutate game state. */
export class Emitter {
  constructor() {
    this.map = new Map();
    this.any = [];
  }

  on(type, fn) {
    if (type === '*') {
      this.any.push(fn);
      return this;
    }
    let list = this.map.get(type);
    if (!list) this.map.set(type, (list = []));
    list.push(fn);
    return this;
  }

  emit(type, data) {
    const list = this.map.get(type);
    if (list) for (let i = 0; i < list.length; i++) list[i](data, type);
    for (let i = 0; i < this.any.length; i++) this.any[i](data, type);
  }
}

export function fmtTime(s) {
  s = Math.max(0, Math.ceil(s));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
