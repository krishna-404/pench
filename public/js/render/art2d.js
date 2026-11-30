// Pre-rendered art for the 2D renderer: kite sprites, labels, sky and city
// layer caches. Everything here is baked once (per colour / palette / resize)
// so the frame loop is almost all drawImage calls.
import { mulberry32, TAU } from '../host/util.js';

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

// Kite outline in unit space (height 1, origin at the bridle where the string ties on).
export const KITE = { top: -0.46, bottom: 0.54, half: 0.41, bow: -0.08 };

export function kitePath(ctx, s) {
  ctx.beginPath();
  ctx.moveTo(0, KITE.top * s);
  ctx.lineTo(KITE.half * s, KITE.bow * s);
  ctx.lineTo(0, KITE.bottom * s);
  ctx.lineTo(-KITE.half * s, KITE.bow * s);
  ctx.closePath();
}

/**
 * A patang sprite: gradient paper, a traditional pattern, paper grain, spine,
 * bow and a highlight edge. `px` is the sprite's square size in device pixels;
 * the kite itself is 0.8 × px tall and centred on the bridle point.
 */
export function makeKiteSprite(color, pattern, px, opts = {}) {
  const c = makeCanvas(px, px);
  const ctx = c.getContext('2d');
  const s = px * 0.8;
  const rnd = mulberry32((color.hue * 1000) | 0 || 7);
  ctx.translate(px / 2, px / 2 - 0.04 * s);

  const base = opts.gold ? '#ffcf3a' : color.css;
  const lite = opts.gold ? '#fff3b0' : color.lite;
  const dark = opts.gold ? '#c98a12' : color.dark;
  const accent = opts.gold ? '#ff6a2b' : color.accent;

  // paper
  kitePath(ctx, s);
  const g = ctx.createLinearGradient(-KITE.half * s, KITE.top * s, KITE.half * s, KITE.bottom * s);
  g.addColorStop(0, lite);
  g.addColorStop(0.45, base);
  g.addColorStop(1, dark);
  ctx.fillStyle = g;
  ctx.fill();

  ctx.save();
  kitePath(ctx, s);
  ctx.clip();

  // pattern
  ctx.fillStyle = accent;
  switch (pattern % 5) {
    case 0: // contrasting lower triangle
      ctx.beginPath();
      ctx.moveTo(-KITE.half * s, KITE.bow * s);
      ctx.lineTo(KITE.half * s, KITE.bow * s);
      ctx.lineTo(0, KITE.bottom * s);
      ctx.closePath();
      ctx.globalAlpha = 0.9;
      ctx.fill();
      break;
    case 1: // chand-dar: a moon
      ctx.beginPath();
      ctx.arc(0, -0.02 * s, 0.17 * s, 0, TAU);
      ctx.fill();
      break;
    case 2: // half and half
      ctx.globalAlpha = 0.92;
      ctx.fillRect(0, -s, s, 2 * s);
      break;
    case 3: // patta-dar: stripes
      ctx.globalAlpha = 0.9;
      ctx.fillRect(-s, -0.2 * s, 2 * s, 0.11 * s);
      ctx.fillRect(-s, 0.06 * s, 2 * s, 0.11 * s);
      break;
    default: // aankh-dar: two eyes
      ctx.beginPath();
      ctx.arc(-0.15 * s, -0.08 * s, 0.075 * s, 0, TAU);
      ctx.arc(0.15 * s, -0.08 * s, 0.075 * s, 0, TAU);
      ctx.fill();
      break;
  }
  ctx.globalAlpha = 1;

  // soft light from the upper left
  const hl = ctx.createLinearGradient(-KITE.half * s, KITE.top * s, KITE.half * 0.4 * s, KITE.bottom * 0.5 * s);
  hl.addColorStop(0, 'rgba(255,255,255,0.38)');
  hl.addColorStop(0.5, 'rgba(255,255,255,0)');
  hl.addColorStop(1, 'rgba(0,0,30,0.22)');
  ctx.fillStyle = hl;
  ctx.fillRect(-s, -s, 2 * s, 2 * s);

  // paper grain: speckles and a few fibres
  for (let i = 0; i < 160; i++) {
    ctx.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.06)';
    const r = (0.004 + rnd() * 0.01) * s;
    ctx.fillRect((rnd() - 0.5) * s, (rnd() - 0.5) * 1.1 * s, r, r);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.10)';
  ctx.lineWidth = Math.max(1, s * 0.006);
  for (let i = 0; i < 7; i++) {
    const x = (rnd() - 0.5) * s;
    const y = (rnd() - 0.5) * s;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rnd() - 0.5) * 0.3 * s, y + (rnd() - 0.5) * 0.3 * s);
    ctx.stroke();
  }
  ctx.restore();

  // spine and bow
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(40,20,10,0.75)';
  ctx.lineWidth = Math.max(1, s * 0.018);
  ctx.beginPath();
  ctx.moveTo(0, KITE.top * s);
  ctx.lineTo(0, KITE.bottom * s);
  ctx.stroke();
  ctx.lineWidth = Math.max(1, s * 0.012);
  ctx.beginPath();
  ctx.moveTo(-KITE.half * s, KITE.bow * s);
  ctx.quadraticCurveTo(0, (KITE.top + 0.02) * s, KITE.half * s, KITE.bow * s);
  ctx.stroke();

  // highlight edge (upper left) and shadow edge (lower right)
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = Math.max(1, s * 0.02);
  ctx.beginPath();
  ctx.moveTo(-KITE.half * s, KITE.bow * s);
  ctx.lineTo(0, KITE.top * s);
  ctx.lineTo(KITE.half * s, KITE.bow * s);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,20,0.35)';
  ctx.beginPath();
  ctx.moveTo(-KITE.half * s, KITE.bow * s);
  ctx.lineTo(0, KITE.bottom * s);
  ctx.lineTo(KITE.half * s, KITE.bow * s);
  ctx.stroke();

  // fumtu: the little tassel at the tail
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(-0.055 * s, KITE.bottom * s);
  ctx.lineTo(0.055 * s, KITE.bottom * s);
  ctx.lineTo(0, (KITE.bottom + 0.11) * s);
  ctx.closePath();
  ctx.fill();
  return c;
}

/** White silhouette used for the tug flash and hit flashes. */
export function makeKiteMask(px) {
  const c = makeCanvas(px, px);
  const ctx = c.getContext('2d');
  const s = px * 0.8;
  ctx.translate(px / 2, px / 2 - 0.04 * s);
  kitePath(ctx, s);
  ctx.fillStyle = '#fff';
  ctx.fill();
  return c;
}

/** Soft radial glow sprite (white → transparent), tinted by drawing colour over it. */
export function makeGlow(px, rgb = '255,255,255', inner = 0.0) {
  const c = makeCanvas(px, px);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(px / 2, px / 2, px * inner, px / 2, px / 2, px / 2);
  g.addColorStop(0, `rgba(${rgb},1)`);
  g.addColorStop(0.25, `rgba(${rgb},0.5)`);
  g.addColorStop(0.6, `rgba(${rgb},0.12)`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, px, px);
  return c;
}

/** Sun rays: a starburst of soft wedges, drawn rotating with 'lighter'. */
export function makeRays(px) {
  const c = makeCanvas(px, px);
  const ctx = c.getContext('2d');
  const rnd = mulberry32(99);
  ctx.translate(px / 2, px / 2);
  const n = 16;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rnd() * 0.2;
    const w = 0.05 + rnd() * 0.09;
    const g = ctx.createRadialGradient(0, 0, px * 0.04, 0, 0, px * 0.5);
    g.addColorStop(0, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, px * 0.5, a - w, a + w);
    ctx.closePath();
    ctx.fill();
  }
  return c;
}

/** A flat poster cloud with a lighter top. */
export function makeCloud(w, h, color, seed) {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const rnd = mulberry32(seed);
  ctx.fillStyle = color;
  const n = 5 + ((rnd() * 4) | 0);
  const base = h * 0.72;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const x = w * (0.14 + (0.72 * i) / (n - 1));
    const r = h * (0.2 + rnd() * 0.22) * (1 - Math.abs(i / (n - 1) - 0.5) * 0.8);
    ctx.moveTo(x + r, base - r * 0.7);
    ctx.arc(x, base - r * 0.7, r, 0, TAU);
  }
  ctx.fill();
  // flat underside
  ctx.beginPath();
  ctx.roundRect(w * 0.06, base - h * 0.16, w * 0.88, h * 0.2, h * 0.1);
  ctx.fill();
  // shade the bottom so it reads as volume
  ctx.globalCompositeOperation = 'source-atop';
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(255,255,255,0.35)');
  g.addColorStop(0.55, 'rgba(255,255,255,0)');
  g.addColorStop(1, 'rgba(20,10,60,0.22)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  return c;
}

/** Name label sprite: bold white text with a soft dark outline. */
export function makeLabel(text, px, opts = {}) {
  const font = `${opts.weight || 800} ${px}px ${opts.font || 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans Gujarati", sans-serif'}`;
  const m = makeCanvas(4, 4).getContext('2d');
  m.font = font;
  const tw = Math.ceil(m.measureText(text).width);
  const pad = Math.ceil(px * 0.45);
  const c = makeCanvas(tw + pad * 2, Math.ceil(px * 1.5) + pad);
  const ctx = c.getContext('2d');
  ctx.font = font;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  const x = c.width / 2;
  const y = c.height / 2;
  if (opts.plate) {
    ctx.fillStyle = opts.plate;
    ctx.beginPath();
    ctx.roundRect(pad * 0.3, y - px * 0.72, c.width - pad * 0.6, px * 1.44, px * 0.5);
    ctx.fill();
  }
  ctx.strokeStyle = opts.stroke || 'rgba(8,6,30,0.78)';
  ctx.lineWidth = Math.max(2, px * 0.28);
  ctx.strokeText(text, x, y);
  ctx.fillStyle = opts.color || '#fff';
  ctx.fillText(text, x, y);
  return c;
}

/** Crown sprite (Sher = silver-gold small, Raja = big gold). */
export function makeCrown(px, gold = true) {
  const c = makeCanvas(px, px);
  const ctx = c.getContext('2d');
  const w = px * 0.9;
  const x0 = (px - w) / 2;
  const yb = px * 0.78;
  const g = ctx.createLinearGradient(0, px * 0.15, 0, yb);
  g.addColorStop(0, gold ? '#fff6b0' : '#ffffff');
  g.addColorStop(0.5, gold ? '#ffcf33' : '#ffe27a');
  g.addColorStop(1, gold ? '#e08a00' : '#f2a900');
  ctx.fillStyle = g;
  ctx.strokeStyle = 'rgba(60,30,0,0.8)';
  ctx.lineWidth = Math.max(1.5, px * 0.05);
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x0, yb);
  ctx.lineTo(x0, px * 0.34);
  ctx.lineTo(x0 + w * 0.25, px * 0.55);
  ctx.lineTo(x0 + w * 0.5, px * 0.16);
  ctx.lineTo(x0 + w * 0.75, px * 0.55);
  ctx.lineTo(x0 + w, px * 0.34);
  ctx.lineTo(x0 + w, yb);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ff3b6b';
  ctx.beginPath();
  ctx.arc(px / 2, px * 0.62, px * 0.06, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#fff';
  for (const [x, y] of [[x0, px * 0.34], [x0 + w * 0.5, px * 0.16], [x0 + w, px * 0.34]]) {
    ctx.beginPath();
    ctx.arc(x, y, px * 0.055, 0, TAU);
    ctx.fill();
  }
  return c;
}

/** Tukkal (paper lantern) sprite with a warm core. */
export function makeLantern(px) {
  const c = makeCanvas(px, px);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(px / 2, px / 2, 0, px / 2, px / 2, px / 2);
  g.addColorStop(0, 'rgba(255,240,190,1)');
  g.addColorStop(0.18, 'rgba(255,190,90,0.95)');
  g.addColorStop(0.45, 'rgba(255,120,40,0.28)');
  g.addColorStop(1, 'rgba(255,90,20,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, px, px);
  ctx.fillStyle = 'rgba(255,236,170,0.95)';
  ctx.beginPath();
  ctx.roundRect(px * 0.4, px * 0.36, px * 0.2, px * 0.26, px * 0.05);
  ctx.fill();
  return c;
}

// ───────────────────────── sky & city caches ─────────────────────────

/** Full-screen sky: vertical gradient + horizon haze + soft sun glow. */
export function buildSky(wPx, hPx, pal) {
  const c = makeCanvas(wPx, hPx);
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, hPx);
  g.addColorStop(0, pal.sky[0]);
  g.addColorStop(0.52, pal.sky[1]);
  g.addColorStop(0.92, pal.sky[2]);
  g.addColorStop(1, pal.sky[2]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, wPx, hPx);

  // big soft sun/moon glow
  const sx = pal.sunPos[0] * wPx;
  const sy = pal.sunPos[1] * hPx;
  const rg = ctx.createRadialGradient(sx, sy, 0, sx, sy, hPx * 0.75);
  rg.addColorStop(0, hexA(pal.sunGlow, 0.55));
  rg.addColorStop(0.35, hexA(pal.sunGlow, 0.2));
  rg.addColorStop(1, hexA(pal.sunGlow, 0));
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, wPx, hPx);

  // horizon haze
  const hz = ctx.createLinearGradient(0, hPx * 0.6, 0, hPx);
  hz.addColorStop(0, hexA(pal.haze, 0));
  hz.addColorStop(1, hexA(pal.haze, 0.55));
  ctx.fillStyle = hz;
  ctx.fillRect(0, hPx * 0.6, wPx, hPx * 0.4);

  // stars at night
  if (pal.dark > 0.25) {
    const rnd = mulberry32(5);
    for (let i = 0; i < 260; i++) {
      const a = 0.25 + rnd() * 0.7;
      ctx.fillStyle = `rgba(255,255,255,${a.toFixed(2)})`;
      const r = (0.6 + rnd() * 1.4) * (hPx / 1080);
      ctx.fillRect(rnd() * wPx, rnd() * hPx * 0.75, r, r);
    }
  }
  return c;
}

export function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/**
 * Bake one city layer into a canvas covering world rect [x0..x1] × [y0..y1].
 * `ppu` = device pixels per world unit. `kind` = 'far' | 'mid' | 'near'.
 */
export function buildCity(kind, blocks, rect, ppu, pal) {
  const c = makeCanvas((rect.x1 - rect.x0) * ppu, (rect.y1 - rect.y0) * ppu);
  const ctx = c.getContext('2d');
  ctx.scale(ppu, ppu);
  ctx.translate(-rect.x0, -rect.y0);
  const bottom = rect.y1;
  const body = kind === 'far' ? pal.far : kind === 'mid' ? pal.mid : pal.near;
  ctx.fillStyle = body;

  for (const b of blocks) {
    if (b.x1 < rect.x0 || b.x0 > rect.x1) continue;
    const w = b.x1 - b.x0;
    ctx.fillStyle = body;
    ctx.fillRect(b.x0, b.top, w + 0.001, bottom - b.top);

    if (kind !== 'near') {
      if (b.dome) {
        ctx.beginPath();
        ctx.arc(b.x0 + w / 2, b.top, w * 0.32, Math.PI, 0);
        ctx.fill();
        ctx.fillRect(b.x0 + w / 2 - 0.0015, b.top - w * 0.32 - 0.016, 0.003, 0.018);
      }
      if (b.spire) {
        ctx.fillRect(b.x0 + w * 0.42, b.top - 0.07, w * 0.16, 0.07);
        ctx.beginPath();
        ctx.arc(b.x0 + w * 0.5, b.top - 0.07, w * 0.12, Math.PI, 0);
        ctx.fill();
      }
      if (b.tank) {
        ctx.fillRect(b.x0 + w * 0.2, b.top - 0.016, 0.018, 0.011);
        ctx.fillRect(b.x0 + w * 0.2 + 0.002, b.top - 0.006, 0.002, 0.006);
        ctx.fillRect(b.x0 + w * 0.2 + 0.014, b.top - 0.006, 0.002, 0.006);
      }
      continue;
    }

    // ── near row: the players' rooftops, with real detail ──
    const shade = 0.06 + b.shade * 0.1;
    ctx.fillStyle = `rgba(255,255,255,${shade.toFixed(3)})`;
    ctx.fillRect(b.x0, b.top, w, bottom - b.top);
    ctx.fillStyle = body;
    // parapet lip
    ctx.fillRect(b.x0 - 0.002, b.top - 0.005, w + 0.004, 0.006);
    // crenellation
    for (let x = b.x0; x < b.x1 - 0.004; x += 0.012) ctx.fillRect(x, b.top - 0.009, 0.006, 0.005);

    if (b.stair) {
      const sx = b.x0 + w * b.stair * 0.6;
      ctx.fillRect(sx, b.top - 0.03, 0.022, 0.03);
      ctx.beginPath();
      ctx.moveTo(sx - 0.003, b.top - 0.03);
      ctx.lineTo(sx + 0.025, b.top - 0.036);
      ctx.lineTo(sx + 0.025, b.top - 0.03);
      ctx.closePath();
      ctx.fill();
    }
    if (b.tank) {
      const tx = b.x0 + w * b.tank * 0.7;
      ctx.beginPath();
      ctx.roundRect(tx, b.top - 0.034, 0.02, 0.018, 0.004);
      ctx.fill();
      ctx.fillRect(tx + 0.002, b.top - 0.017, 0.0025, 0.014);
      ctx.fillRect(tx + 0.0155, b.top - 0.017, 0.0025, 0.014);
    }
    if (b.dome) {
      ctx.beginPath();
      ctx.arc(b.x0 + w / 2, b.top - 0.004, 0.02, Math.PI, 0);
      ctx.fill();
      ctx.fillRect(b.x0 + w / 2 - 0.001, b.top - 0.036, 0.002, 0.014);
    }
    if (b.minaret) {
      const mx = b.x0 + w * 0.5;
      ctx.fillRect(mx - 0.007, b.top - 0.15, 0.014, 0.15);
      ctx.fillRect(mx - 0.011, b.top - 0.105, 0.022, 0.006);
      ctx.fillRect(mx - 0.011, b.top - 0.052, 0.022, 0.006);
      ctx.beginPath();
      ctx.arc(mx, b.top - 0.15, 0.011, Math.PI, 0);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(mx - 0.006, b.top - 0.158);
      ctx.quadraticCurveTo(mx, b.top - 0.185, mx + 0.006, b.top - 0.158);
      ctx.fill();
      ctx.fillRect(mx - 0.0008, b.top - 0.196, 0.0016, 0.02);
    }
    if (b.gate) {
      // pol gateway: twin chhatris and an arch
      for (const gx of [b.x0 + w * 0.2, b.x0 + w * 0.8]) {
        ctx.fillRect(gx - 0.008, b.top - 0.03, 0.016, 0.03);
        ctx.beginPath();
        ctx.arc(gx, b.top - 0.03, 0.011, Math.PI, 0);
        ctx.fill();
      }
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath();
      ctx.moveTo(b.x0 + w * 0.3, bottom);
      ctx.lineTo(b.x0 + w * 0.3, b.top + 0.07);
      ctx.quadraticCurveTo(b.x0 + w * 0.5, b.top + 0.02, b.x0 + w * 0.7, b.top + 0.07);
      ctx.lineTo(b.x0 + w * 0.7, bottom);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = hexA(pal.haze, 0.5);
      ctx.fillRect(b.x0 + w * 0.3, b.top + 0.02, w * 0.4, bottom - b.top);
      ctx.fillStyle = body;
    }

    // neighbours watching from the roofs (static silhouettes; the players' own
    // figures are drawn live in their kite colours)
    if (b.shade > 0.52 && !b.minaret) {
      const n = 1 + Math.floor(b.shade * 3) % 3;
      for (let i = 0; i < n; i++) {
        const px = b.x0 + w * (0.22 + 0.56 * ((i + b.shade * 7) % 1));
        const h = 0.017 + ((i * 7 + b.i) % 3) * 0.002;
        ctx.fillRect(px - 0.0028, b.top - 0.006 - h * 0.62, 0.0056, h * 0.62);
        ctx.beginPath();
        ctx.arc(px, b.top - 0.006 - h * 0.78, 0.0032, 0, TAU);
        ctx.fill();
        if ((i + b.i) % 2 === 0) {
          // arms up, cheering
          ctx.fillRect(px - 0.006, b.top - 0.006 - h * 0.98, 0.0016, h * 0.42);
          ctx.fillRect(px + 0.0044, b.top - 0.006 - h * 0.98, 0.0016, h * 0.42);
        }
      }
    }

    // rim light along the roof edge
    ctx.fillStyle = pal.nearEdge;
    ctx.fillRect(b.x0 - 0.002, b.top - 0.0052, w + 0.004, 0.0016);

    // windows
    for (const win of b.win) {
      if (b.gate && win.x > b.x0 + w * 0.25 && win.x < b.x0 + w * 0.75) continue;
      ctx.fillStyle = win.lit ? pal.window : 'rgba(0,0,0,0.28)';
      ctx.globalAlpha = win.lit ? 0.55 + pal.dark * 1.2 : 1;
      if (ctx.globalAlpha > 1) ctx.globalAlpha = 1;
      if (win.arch) {
        ctx.beginPath();
        ctx.arc(win.x, win.y, win.w / 2, Math.PI, 0);
        ctx.fill();
      }
      ctx.fillRect(win.x - win.w / 2, win.y, win.w, win.h);
    }
    ctx.globalAlpha = 1;
  }

  // atmospheric haze: far layers melt into the horizon colour
  if (kind !== 'near') {
    ctx.globalCompositeOperation = 'source-atop';
    const g = ctx.createLinearGradient(0, rect.y0, 0, rect.y1);
    g.addColorStop(0, hexA(pal.haze, kind === 'far' ? 0.2 : 0.05));
    g.addColorStop(1, hexA(pal.haze, kind === 'far' ? 0.7 : 0.35));
    ctx.fillStyle = g;
    ctx.fillRect(rect.x0, rect.y0, rect.x1 - rect.x0, rect.y1 - rect.y0);
    // a few warm windows in the mid city
    if (kind === 'mid') {
      const rnd = mulberry32(31);
      ctx.fillStyle = pal.window;
      for (const b of blocks) {
        for (let i = 0; i < 3; i++) {
          if (rnd() < 0.5) continue;
          ctx.globalAlpha = 0.25 + pal.dark * 1.6;
          if (ctx.globalAlpha > 0.9) ctx.globalAlpha = 0.9;
          ctx.fillRect(b.x0 + rnd() * (b.x1 - b.x0 - 0.008), b.top + 0.015 + rnd() * 0.08, 0.005, 0.008);
        }
      }
      ctx.globalAlpha = 1;
    }
  }
  return c;
}
