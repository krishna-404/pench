// Canvas 2D renderer — the "animated poster" look.
// It only READS game state; all its own motion (tails, trails, particles,
// camera punch) is cosmetic and lives here.
import { CFG } from '../config.js';
import { TAU, clamp, lerp, damp, rand, mixHex, mulberry32, easeOut } from '../host/util.js';
import { buildBackdrop } from '../host/skyline.js';
import * as Art from './art2d.js';
import { Particles, Rain, P_SPARK, P_PAPER, P_STAR, P_DUST, P_RING, P_PUFF } from './fx2d.js';

const PX = { sun: 0.04, cloudFar: 0.1, far: 0.22, decor: 0.32, cloudNear: 0.38, mid: 0.5 };
const GOLD = '#ffcf3a';
const STRING_CORE = [1.1, 1.5, 1.9, 2.4];
const STRING_GLOW = [3.2, 4.4, 5.8, 7.5];
const TAIL_N = 6;
const TRAIL_N = 7;
const FESTIVE = ['#ff5a3c', '#ffcf33', '#2ec4b6', '#ff3d81', '#7b5cff', '#3ddc84', '#ffffff'];

export class Renderer2D {
  constructor(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    this.w = 1; this.h = 1; this.dpr = 1; this.S = 1; this.W = 16 / 9;
    this.active = true;
    this.quality = CFG.quality;
    this.game = null;
    this.t = 0;

    this.cam = { x: this.W / 2, y: 0.5, z: 1 };       // effective camera this frame
    this.shake = 0; this.shx = 0; this.shy = 0;
    this.punch = null;                                // { x, y, t }
    this.flash = 0;                                   // white frame flash (cuts)
    this.bolt = null;                                 // lightning { t, pts }
    this.fight = { x: 0, y: 0, a: 0 };                // vignette toward the biggest fight

    this.pal = null; this.prevPal = null; this.palT = 1;
    this.mix = { string: '#fff', neon: 0, dark: 0, rays: 0.2, bloom: 0.3 };

    this.sprites = new Map();                         // kite sprites by key
    this.labels = new Map();
    this.glows = new Map();
    this.vis = new Map();                             // per-kite cosmetic state
    this.whips = [];                                  // cut strings curling away
    this.parts = new Particles();
    this.rain = new Rain();
    this.rainAmt = 0;
    this.lanternAmt = 0;
    this.podT = 0;

    this.far = buildBackdrop(11, 0.80, 0.16, 0.035, 0.08);
    this.mid = buildBackdrop(23, 0.86, 0.13, 0.04, 0.09);
    this._initAmbient();

    this.bright = Art.makeCanvas(4, 4);               // ¼-res bloom source
    this.bctx = this.bright.getContext('2d');
    this.blurred = Art.makeCanvas(4, 4);
    this.blctx = this.blurred.getContext('2d');
    this.hasFilter = typeof this.blctx.filter === 'string';
  }

  // ───────────────────────── setup ─────────────────────────

  attach(game) {
    this.game = game;
    const b = game.bus;
    b.on('cut', (e) => this.active && this._onCut(e));
    b.on('lapet', (e) => this.active && this._onLapet(e));
    b.on('spawn', (k) => this.active && this._onSpawn(k));
    b.on('tug', (k) => this.active && this._onTug(k));
    b.on('remove', (k) => { this.vis.delete(k.id); });
    b.on('rajaHit', (e) => this.active && this._onRajaHit(e));
    b.on('rajaFall', (e) => this.active && this._onRajaFall(e));
    b.on('rajaCrowned', (e) => this.active && this._ring(e.k.x, e.k.y, 0.5, GOLD, 1.0));
    b.on('garjana', (e) => this.active && this._onGarjana(e));
    b.on('lightning', (e) => this.active && this._onLightning(e));
    b.on('fireworks', (e) => this.active && this.fireworks(e && e.n));
    b.on('golden', (e) => this.active && this._burst(e.x, e.y, [GOLD, '#fff'], 1.4));
    b.on('sudden', () => this.active && this.fireworks(5));
    b.on('podium', () => { this.podT = 0; if (this.active) this.fireworks(7); });
    b.on('gradeUp', (e) => this.active && this._ring(e.k.x, e.k.y, 0.09, e.k.grade >= 3 ? GOLD : '#bff6ff', 0.6));
    b.on('sher', (e) => this.active && this._ring(e.k.x, e.k.y, 0.14, GOLD, 0.8));
  }

  resize(w, h, dpr) {
    this.w = w; this.h = h;
    this.dpr = Math.min(dpr || 1, CFG.DPR_MAX_2D);
    this.cv.width = Math.round(w * this.dpr);
    this.cv.height = Math.round(h * this.dpr);
    this.W = clamp(w / h, CFG.MIN_ASPECT, CFG.MAX_ASPECT);
    this.S = Math.min(w / this.W, h);
    this.bright.width = this.blurred.width = Math.max(2, Math.round(this.cv.width / 4));
    this.bright.height = this.blurred.height = Math.max(2, Math.round(this.cv.height / 4));
    // everything baked at the old size is stale
    this.sprites.clear();
    this.labels.clear();
    this.glows.clear();
    this.pal = null;
    this.prevPal = null;
    this._static = null;
  }

  setQuality(q) {
    this.quality = q;
  }

  /** World → CSS pixels (for DOM pop-ups). */
  project(wx, wy) {
    const s = this.S * this.cam.z;
    return { x: this.w / 2 + (wx - this.cam.x) * s, y: this.h / 2 + (wy - this.cam.y) * s, s };
  }

  _initAmbient() {
    const rnd = mulberry32(404);
    this.clouds = [];
    for (let i = 0; i < 9; i++) {
      const near = i >= 5;
      this.clouds.push({
        near, seed: i + 1,
        x: rnd() * (CFG.MAX_ASPECT + 1) - 0.5,
        y: near ? 0.12 + rnd() * 0.3 : 0.2 + rnd() * 0.34,
        w: near ? 0.32 + rnd() * 0.3 : 0.18 + rnd() * 0.16,
        sp: (near ? 0.016 : 0.008) * (0.6 + rnd()),
        a: near ? 0.82 : 0.6,
      });
    }
    this.decor = [];
    for (let i = 0; i < CFG.DECOR_KITES; i++) {
      this.decor.push({
        x: rnd() * (CFG.MAX_ASPECT + 0.4) - 0.2, y: 0.1 + rnd() * 0.5, s: 0.0045 + rnd() * 0.007,
        hue: (rnd() * 360) | 0, ph: rnd() * TAU, sp: 0.4 + rnd() * 0.8, dr: (rnd() - 0.5) * 0.012,
      });
    }
    this.lanterns = [];
    for (let i = 0; i < CFG.LANTERNS; i++) {
      this.lanterns.push({
        x: rnd() * (CFG.MAX_ASPECT + 0.4) - 0.2, y: rnd() * 1.1, s: 0.007 + rnd() * 0.012,
        sp: 0.012 + rnd() * 0.022, ph: rnd() * TAU, p: 0.3 + rnd() * 0.5,
      });
    }
    this.shadows = [];
    for (let i = 0; i < 3; i++) this.shadows.push({ x: rnd() * 3 - 0.5, y: 0.25 + rnd() * 0.4, r: 0.45 + rnd() * 0.3, sp: 0.1 + rnd() * 0.08 });
    this.flags = [];
    for (let i = 0; i < 46; i++) this.flags.push({ c: FESTIVE[i % 6], ph: rnd() * TAU });
  }

  _staticSprites() {
    if (this._static) return this._static;
    const d = this.dpr;
    const kpx = Math.round((CFG.KITE_SIZE * this.S * d) / 0.8);
    this._static = {
      mask: Art.makeKiteMask(Math.round(kpx * 1.2)),
      rays: Art.makeRays(Math.round(Math.min(1400, this.h * d * 0.9))),
      glow: Art.makeGlow(128),
      warm: Art.makeGlow(128, '255,190,90'),
      gold: Art.makeGlow(128, '255,207,58'),
      lantern: Art.makeLantern(64),
      crown: Art.makeCrown(Math.round(34 * (this.h / 1080) * d + 12), true),
      crownSm: Art.makeCrown(Math.round(22 * (this.h / 1080) * d + 8), false),
      vignette: this._makeVignette(),
      shadow: Art.makeGlow(256, '8,6,30'),
      beam: this._makeBeam(),
    };
    return this._static;
  }

  _makeVignette() {
    const c = Art.makeCanvas(256, 256);
    const x = c.getContext('2d');
    const g = x.createRadialGradient(128, 128, 20, 128, 128, 128);
    g.addColorStop(0, 'rgba(6,4,26,0)');
    g.addColorStop(0.55, 'rgba(6,4,26,0.35)');
    g.addColorStop(1, 'rgba(6,4,26,1)');
    x.fillStyle = g;
    x.fillRect(0, 0, 256, 256);
    return c;
  }

  _makeBeam() {
    const c = Art.makeCanvas(96, 256);
    const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 96, 0);
    g.addColorStop(0, 'rgba(255,215,90,0)');
    g.addColorStop(0.5, 'rgba(255,225,130,0.75)');
    g.addColorStop(1, 'rgba(255,215,90,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 96, 256);
    x.globalCompositeOperation = 'destination-in';
    const v = x.createLinearGradient(0, 0, 0, 256);
    v.addColorStop(0, 'rgba(0,0,0,0.25)');
    v.addColorStop(1, 'rgba(0,0,0,1)');
    x.fillStyle = v;
    x.fillRect(0, 0, 96, 256);
    return c;
  }

  // ───────────────────────── palette / layers ─────────────────────────

  _palKey(g) {
    if (g.phase === 'lobby') return 'LOBBY';
    if (g.phase === 'podium') return 'RAAT';
    const a = g.actCfg;
    return a ? a.key : 'SAVAR';
  }

  _bake(key) {
    const p = CFG.palettes[key];
    const d = this.dpr;
    const ppu = this.S * d;
    const W = this.W;
    const rectFar = { x0: -0.3, x1: W + 0.3, y0: 0.5, y1: 1.02 };
    return {
      key, p,
      sky: Art.buildSky(this.cv.width, this.cv.height, p),
      far: Art.buildCity('far', this.far, rectFar, ppu * 0.5, p), farRect: rectFar,
      mid: Art.buildCity('mid', this.mid, rectFar, ppu * 0.6, p),
      near: Art.buildCity('near', this.game.skyline.buildings, { x0: -0.3, x1: W + 0.3, y0: 0.62, y1: 1.02 }, ppu, p),
      nearRect: { x0: -0.3, x1: W + 0.3, y0: 0.62, y1: 1.02 },
      clouds: new Map(),
    };
  }

  _palette(g, dt) {
    const key = this._palKey(g);
    if (!this.pal) {
      this.pal = this._bake(key);
      this.palT = 1;
    } else if (this.pal.key !== key) {
      this.prevPal = this.pal;
      this.pal = this._bake(key);
      this.palT = 0;
    }
    if (this.palT < 1) {
      this.palT = Math.min(1, this.palT + dt / 1.6);
      if (this.palT >= 1) this.prevPal = null;
    }
    const a = this.prevPal ? this.prevPal.p : this.pal.p;
    const b = this.pal.p;
    const t = this.palT;
    const m = this.mix;
    m.string = t >= 1 ? b.string : mixHex(a.string, b.string, t);
    m.cloudKeyA = this.prevPal ? this.prevPal : null;
    m.neon = lerp(a.neon, b.neon, t);
    m.dark = lerp(a.dark, b.dark, t);
    m.rays = lerp(a.rays, b.rays, t);
    const bl = CFG.bloom;
    m.bloom = lerp(bl[this.prevPal ? this.prevPal.key : key] ?? 0.3, bl[key] ?? 0.3, t);
    m.sunX = lerp(a.sunPos[0], b.sunPos[0], t);
    m.sunY = lerp(a.sunPos[1], b.sunPos[1], t);
    m.sun = t >= 1 ? b.sun : mixHex(a.sun, b.sun, t);
    m.storm = this.pal.key === 'AANDHI' ? t : this.prevPal && this.prevPal.key === 'AANDHI' ? 1 - t : 0;
    m.night = this.pal.key === 'RAAT' ? t : this.prevPal && this.prevPal.key === 'RAAT' ? 1 - t : 0;
  }

  /** Set a world-unit transform on `ctx` for parallax depth p (1 = flight plane). */
  _cam(ctx, p = 1, mul = 1) {
    const c = this.cam;
    const z = 1 + (c.z - 1) * p;
    const cx = this.W / 2 + (c.x - this.W / 2 + this.shx) * p;
    const cy = 0.5 + (c.y - 0.5 + this.shy) * p;
    const s = this.S * z * this.dpr * mul;
    ctx.setTransform(s, 0, 0, s, (this.w * this.dpr * mul) / 2 - cx * s, (this.h * this.dpr * mul) / 2 - cy * s);
    return 1 / (this.S * z); // world units per CSS px
  }

  // ───────────────────────── frame ─────────────────────────

  /**
   * @param game  the Game (read-only)
   * @param view  { cam:{x,y,z}, dim, focus:{x,y}|null, pip:{x,y,z}|null, replay, podium }
   * @param dt    real seconds since last frame
   */
  render(game, view, dt) {
    const ctx = this.ctx;
    const d = this.dpr;
    const st = this._staticSprites();
    this.t += dt;
    this.W = game.W;
    const sdt = dt * (game.paused ? 0 : game.timeScale);
    this._palette(game, dt);
    const m = this.mix;
    const q = this.quality;

    // ── camera: director + punch-zoom + shake ──
    const vc = view.cam;
    let z = vc.z;
    let cx = vc.x;
    let cy = vc.y;
    if (this.punch) {
      this.punch.t += dt;
      const p = this.punch.t / 0.42;
      if (p >= 1) this.punch = null;
      else {
        const k = (1 - easeOut(p)) * (CFG.CUT_PUNCH_ZOOM - 1) * this.punch.amt;
        const pz = 1 + k;
        cx += (this.punch.x - cx) * (1 - 1 / pz);
        cy += (this.punch.y - cy) * (1 - 1 / pz);
        z *= pz;
      }
    }
    // keep the view inside the sky
    const halfW = this.W / 2 / z;
    const halfH = 0.5 / z;
    cx = clamp(cx, halfW, Math.max(halfW, this.W - halfW));
    cy = clamp(cy, halfH, Math.max(halfH, 1 - halfH));
    this.cam.x = cx; this.cam.y = cy; this.cam.z = z;
    if (this.shake > 0.0002) {
      this.shx = (Math.random() - 0.5) * this.shake;
      this.shy = (Math.random() - 0.5) * this.shake;
      this.shake *= Math.exp(-9 * dt);
    } else {
      this.shx = this.shy = 0;
    }
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 5);

    this._updateVis(game, sdt);
    this.parts.update(sdt, game.wind.dx * game.wind.strength * game.wind.gust);
    this._ambient(game, sdt, dt);

    // ── 1. sky ──
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    if (this.prevPal) {
      ctx.drawImage(this.prevPal.sky, 0, 0);
      ctx.globalAlpha = this.palT;
    }
    ctx.drawImage(this.pal.sky, 0, 0);
    ctx.globalAlpha = 1;

    // ── 2. sun + rays ──
    this._sun(ctx, st, m);

    // ── 3-8. parallax ──
    this._clouds(ctx, false);
    this._city(ctx, 'far', PX.far);
    this._decor(ctx, game);
    if (this.lanternAmt > 0.01) this._lanterns(ctx, st, 1);
    this._clouds(ctx, true);
    this._city(ctx, 'mid', PX.mid);

    // ── 9. lightning: flash BEFORE the near city so the roofs read as a silhouette ──
    if (this.bolt) this._lightning(ctx, dt);

    // ── 10. near city + rooftop life ──
    this._city(ctx, 'near', 1);
    const u = this._cam(ctx, 1);
    this._laundry(ctx, game, u);

    // darkness settles on the background only; kites stay hot
    if (m.dark > 0.01) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = `rgba(5,4,28,${(m.dark * 0.8).toFixed(3)})`;
      ctx.fillRect(0, 0, this.cv.width, this.cv.height);
      this._cam(ctx, 1);
    }
    if (m.storm > 0.01 && q >= 2) this._cloudShadows(ctx, st, m.storm, sdt);

    this._figures(ctx, game, u);
    if (game.zone.on) this._zone(ctx, game, u);
    if (game.raja) this._rajaBack(ctx, game, st, u);
    this._events(ctx, game, u);

    // ── 15-18. strings, kites, particles ──
    this._strings(ctx, game, u, false);
    this._whips(ctx, u, sdt);
    this._kites(ctx, game, st, u);
    this._fallers(ctx, game, st, u);
    this._contests(ctx, game, st, u);
    if (view.replay) this._replay(ctx, view.replay, st, u);
    this.parts.draw(ctx, u, false);

    // ── 19. rain ──
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.rainAmt += ((m.storm > 0.5 ? 1 : 0) - this.rainAmt) * damp(0.8, dt);
    if (q >= 2) this.rain.draw(ctx, this.cv.width, this.cv.height, sdt, game.wind.dx * game.wind.gust * 1.4, this.rainAmt);

    // ── 21. fake bloom ──
    if (q >= 3 && m.bloom > 0.02) this._bloom(ctx, game, st, m.bloom);

    // ── 22. labels (screen space, always legible) ──
    this._labels(ctx, game, st);

    // ── 23. vignettes ──
    this._vignettes(ctx, game, view, st, dt);

    if (game.phase === 'podium') this._podium(ctx, game, st, dt);

    // ── 24. toran bunting along the top edge ──
    this._toran(ctx, game);

    if (view.pip) this._pip(ctx, game, view.pip, st);

    if (this.flash > 0.01) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255,255,255,${(this.flash * 0.22).toFixed(3)})`;
      ctx.fillRect(0, 0, this.cv.width, this.cv.height);
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  // ───────────────────────── background ─────────────────────────

  _sun(ctx, st, m) {
    const d = this.dpr;
    const sx = (m.sunX + (this.W / 2 - this.cam.x) * PX.sun * 0.3) * this.cv.width;
    const sy = m.sunY * this.cv.height;
    const r = this.h * d * 0.045;
    if (m.rays > 0.01 && this.quality >= 2) {
      const R = this.h * d * 1.5;
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 2; i++) {
        ctx.setTransform(1, 0, 0, 1, sx, sy);
        ctx.rotate(this.t * (i ? -0.021 : 0.03) + i * 0.4);
        ctx.globalAlpha = m.rays * (i ? 0.6 : 1) * (0.85 + 0.15 * Math.sin(this.t * 0.7 + i));
        ctx.drawImage(st.rays, -R / 2, -R / 2, R, R);
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 0.9;
    ctx.drawImage(st.glow, sx - r * 3.2, sy - r * 3.2, r * 6.4, r * 6.4);
    ctx.globalAlpha = 1;
    ctx.fillStyle = m.sun;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, TAU);
    ctx.fill();
    if (m.night > 0.3) {
      // crescent bite for the moon
      ctx.fillStyle = `rgba(10,12,48,${(m.night * 0.85).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sx + r * 0.42, sy - r * 0.18, r * 0.86, 0, TAU);
      ctx.fill();
    }
  }

  _cloudSprite(pal, c) {
    let s = pal.clouds.get(c.seed);
    if (!s) {
      const w = Math.round(c.w * this.S * this.dpr * 0.75);
      s = Art.makeCloud(w, Math.round(w * 0.42), pal.p.cloud, c.seed * 13 + 5);
      pal.clouds.set(c.seed, s);
    }
    return s;
  }

  _clouds(ctx, near) {
    const p = near ? PX.cloudNear : PX.cloudFar;
    this._cam(ctx, p);
    const span = this.W + 1.0;
    for (const c of this.clouds) {
      if (c.near !== near) continue;
      const x = ((((c.x % span) + span) % span) - 0.5);
      const h = c.w * 0.42;
      if (this.prevPal) {
        ctx.globalAlpha = c.a * (1 - this.palT);
        ctx.drawImage(this._cloudSprite(this.prevPal, c), x, c.y, c.w, h);
      }
      ctx.globalAlpha = c.a * (this.prevPal ? this.palT : 1);
      ctx.drawImage(this._cloudSprite(this.pal, c), x, c.y, c.w, h);
    }
    ctx.globalAlpha = 1;
  }

  _city(ctx, kind, p) {
    this._cam(ctx, p);
    const draw = (pal, a) => {
      const r = kind === 'near' ? pal.nearRect : pal.farRect;
      ctx.globalAlpha = a;
      ctx.drawImage(pal[kind], r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
    };
    if (this.prevPal) {
      draw(this.prevPal, 1);
      draw(this.pal, this.palT);
    } else {
      draw(this.pal, 1);
    }
    ctx.globalAlpha = 1;
  }

  _decor(ctx, game) {
    if (this.quality < 2) return;
    this._cam(ctx, PX.decor);
    const neon = this.mix.neon;
    for (const k of this.decor) {
      const bob = Math.sin(this.t * k.sp + k.ph);
      const x = k.x + Math.sin(this.t * 0.31 * k.sp + k.ph) * 0.02;
      const y = k.y + bob * 0.012;
      const s = k.s;
      const rot = bob * 0.25;
      const c = Math.cos(rot);
      const sn = Math.sin(rot);
      ctx.globalAlpha = 0.6;
      ctx.fillStyle = `hsl(${k.hue} ${70 + neon * 30}% ${58 + neon * 6}%)`;
      ctx.beginPath();
      ctx.moveTo(x + sn * s, y - c * s);
      ctx.lineTo(x + c * s * 0.8, y + sn * s * 0.8);
      ctx.lineTo(x - sn * s * 1.1, y + c * s * 1.1);
      ctx.lineTo(x - c * s * 0.8, y - sn * s * 0.8);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.beginPath();
      ctx.moveTo(x + sn * s, y - c * s);
      ctx.lineTo(x - sn * s * 1.1, y + c * s * 1.1);
      ctx.lineTo(x - c * s * 0.8, y - sn * s * 0.8);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  _lanterns(ctx, st, mul) {
    // tukkal lanterns rise behind the action at several depths
    ctx.globalCompositeOperation = 'lighter';
    const n = this.quality >= 3 ? this.lanterns.length : this.lanterns.length >> 1;
    let lastP = -1;
    for (let i = 0; i < n; i++) {
      const l = this.lanterns[i];
      if (l.p !== lastP) { this._cam(ctx, l.p, mul); lastP = l.p; }
      const y = 1.05 - (((l.y % 1.15) + 1.15) % 1.15);
      const x = l.x + Math.sin(this.t * 0.4 + l.ph) * 0.012;
      const flick = 0.75 + 0.25 * Math.sin(this.t * 6 + l.ph * 7);
      ctx.globalAlpha = this.lanternAmt * flick * clamp((1.0 - y) * 6, 0, 1) * clamp(y * 8, 0, 1);
      const s = l.s * 3.2;
      ctx.drawImage(st.lantern, x - s / 2, y - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  _lightning(ctx, dt) {
    const b = this.bolt;
    b.t += dt;
    const k = b.t < 0.06 ? 1 : b.t < 0.14 ? 0.35 : b.t < 0.2 ? 0.9 : Math.max(0, 1 - (b.t - 0.2) / 0.5);
    if (b.t > 0.7) { this.bolt = null; return; }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = `rgba(235,240,255,${(k * 0.85).toFixed(3)})`;
    ctx.fillRect(0, 0, this.cv.width, this.cv.height);
    if (b.t < 0.3) {
      const u = this._cam(ctx, 0.6);
      ctx.strokeStyle = '#fff';
      ctx.lineJoin = 'miter';
      ctx.lineWidth = 3.5 * u;
      ctx.beginPath();
      ctx.moveTo(b.pts[0], b.pts[1]);
      for (let i = 2; i < b.pts.length; i += 2) ctx.lineTo(b.pts[i], b.pts[i + 1]);
      ctx.stroke();
    }
  }

  _cloudShadows(ctx, st, amt, sdt) {
    ctx.globalAlpha = 0.34 * amt;
    for (const s of this.shadows) {
      s.x += s.sp * sdt * (this.game.wind.dx >= 0 ? 1 : -1);
      const span = this.W + 2;
      const x = ((((s.x + 1) % span) + span) % span) - 1;
      ctx.drawImage(st.shadow, x - s.r, s.y - s.r * 0.5, s.r * 2, s.r);
    }
    ctx.globalAlpha = 1;
  }

  _laundry(ctx, game, u) {
    if (this.quality < 2) return;
    const bl = game.skyline.buildings;
    const wind = game.wind.dx * game.wind.strength * game.wind.gust;
    ctx.lineWidth = 1.2 * u;
    for (let i = 0; i < bl.length - 1; i++) {
      const a = bl[i];
      const b = bl[i + 1];
      if (a.shade > 0.34 || a.x1 < -0.1 || a.x0 > this.W + 0.1) continue;
      const x0 = a.x0 + 0.008;
      const x1 = a.x1 - 0.008;
      const y0 = a.top - 0.02;
      const sagY = y0 + 0.006;
      ctx.strokeStyle = 'rgba(20,12,40,0.55)';
      ctx.beginPath();
      ctx.moveTo(x0, y0 + 0.012);
      ctx.lineTo(x0, y0);
      ctx.quadraticCurveTo((x0 + x1) / 2, sagY + 0.004, x1, y0);
      ctx.lineTo(x1, y0 + 0.012);
      ctx.stroke();
      const n = Math.max(2, Math.floor((x1 - x0) / 0.017));
      for (let j = 0; j < n; j++) {
        const t = (j + 0.5) / n;
        const x = lerp(x0, x1, t);
        const y = y0 + Math.sin(t * Math.PI) * 0.005;
        const sway = Math.sin(this.t * 2.2 + j * 1.7 + i) * 0.004 + wind * 0.02;
        ctx.fillStyle = FESTIVE[(i + j) % FESTIVE.length];
        ctx.globalAlpha = 0.9 - this.mix.dark;
        ctx.beginPath();
        ctx.moveTo(x - 0.005, y);
        ctx.lineTo(x + 0.005, y);
        ctx.lineTo(x + 0.005 + sway, y + 0.013);
        ctx.lineTo(x - 0.005 + sway, y + 0.012);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      void b;
    }
  }

  _figures(ctx, game, u) {
    const H = CFG.FIGURE_H;
    ctx.lineCap = 'round';
    for (const k of game.list) {
      const x = k.ax;
      const feet = k.ay + H;
      const out = k.state !== 'fly';
      ctx.globalAlpha = k.alpha * (out ? 0.7 : 1);
      // legs
      ctx.strokeStyle = 'rgba(15,10,35,0.9)';
      ctx.lineWidth = H * 0.13;
      ctx.beginPath();
      ctx.moveTo(x - H * 0.1, feet);
      ctx.lineTo(x - H * 0.04, feet - H * 0.36);
      ctx.moveTo(x + H * 0.12, feet);
      ctx.lineTo(x + H * 0.04, feet - H * 0.36);
      ctx.stroke();
      // kurta in the player's colour
      ctx.fillStyle = k.color.css;
      ctx.beginPath();
      ctx.roundRect(x - H * 0.14, feet - H * 0.72, H * 0.28, H * 0.42, H * 0.08);
      ctx.fill();
      // arms reaching up to the string (or dropped when the kite is cut)
      ctx.strokeStyle = k.color.css;
      ctx.lineWidth = H * 0.1;
      ctx.beginPath();
      if (out) {
        ctx.moveTo(x - H * 0.13, feet - H * 0.66);
        ctx.lineTo(x - H * 0.24, feet - H * 0.4);
        ctx.moveTo(x + H * 0.13, feet - H * 0.66);
        ctx.lineTo(x + H * 0.24, feet - H * 0.4);
      } else {
        const pull = k.tugT > 0 ? H * 0.12 : 0;
        ctx.moveTo(x - H * 0.12, feet - H * 0.66);
        ctx.lineTo(x - H * 0.03, k.ay + pull + H * 0.06);
        ctx.moveTo(x + H * 0.12, feet - H * 0.66);
        ctx.lineTo(x + H * 0.03, k.ay + pull);
      }
      ctx.stroke();
      // head
      ctx.fillStyle = 'rgba(15,10,35,0.95)';
      ctx.beginPath();
      ctx.arc(x, feet - H * 0.83, H * 0.12, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  _toran(ctx, game) {
    // foreground bunting: slightly ahead of the flight plane, so it parallaxes more
    const d = this.dpr;
    const w = this.cv.width;
    const sway = game.wind.dx * game.wind.strength * game.wind.gust;
    const off = (this.W / 2 - this.cam.x) * this.S * d * 0.18;
    const n = this.flags.length;
    const fh = this.h * d * 0.034;
    ctx.setTransform(1, 0, 0, 1, off, 0);
    ctx.globalAlpha = 0.96;
    const yAt = (t) => {
      const seg = (t * 3) % 1;
      return this.h * d * (0.004 + 0.02 * Math.sin(seg * Math.PI));
    };
    ctx.strokeStyle = 'rgba(30,15,50,0.7)';
    ctx.lineWidth = Math.max(1, d * 1.2);
    ctx.beginPath();
    for (let i = 0; i <= 60; i++) {
      const t = i / 60;
      const x = (t * 1.1 - 0.05) * w;
      if (i === 0) ctx.moveTo(x, yAt(t));
      else ctx.lineTo(x, yAt(t));
    }
    ctx.stroke();
    for (let i = 0; i < n; i++) {
      const f = this.flags[i];
      const t = (i + 0.5) / n;
      const x = (t * 1.1 - 0.05) * w;
      const y = yAt(t);
      const a = Math.sin(this.t * 2.4 + f.ph) * 0.18 + sway * 0.9;
      const tx = x + Math.sin(a) * fh;
      const ty = y + Math.cos(a) * fh;
      ctx.fillStyle = f.c;
      ctx.beginPath();
      ctx.moveTo(x - fh * 0.36, y);
      ctx.lineTo(x + fh * 0.36, y);
      ctx.lineTo(tx, ty);
      ctx.fill();
    }
    if (this.mix.dark > 0.01) {
      ctx.fillStyle = `rgba(5,4,28,${(this.mix.dark * 0.9).toFixed(3)})`;
      ctx.fillRect(-w, 0, w * 3, fh * 2.2);
    }
    ctx.globalAlpha = 1;
  }

  // ───────────────────────── ambient motion ─────────────────────────

  _ambient(game, sdt, dt) {
    const w = game.wind.dx * game.wind.strength * game.wind.gust;
    for (const c of this.clouds) c.x += (c.sp * 0.4 + w * c.sp * 6) * sdt;
    for (const k of this.decor) {
      k.x += (k.dr + w * 0.02) * sdt;
      if (k.x > this.W + 0.25) k.x = -0.2;
      if (k.x < -0.25) k.x = this.W + 0.2;
    }
    const wantLanterns = this.mix.night > 0.4 ? 1 : 0;
    this.lanternAmt += (wantLanterns - this.lanternAmt) * damp(0.5, dt);
    if (this.lanternAmt > 0.01) for (const l of this.lanterns) l.y += l.sp * sdt;

    // drifting dust and confetti specks
    if (this.quality >= 2 && this.parts.n < 900 && Math.random() < dt * 14) {
      const festive = Math.random() < 0.35;
      this.parts.spawn(
        P_DUST, rand(-0.05, this.W + 0.05), rand(0.05, 0.85), rand(-0.01, 0.01) + w * 0.05, rand(-0.012, 0.004),
        rand(4, 8), festive ? 0.0045 : 0.0028, festive ? FESTIVE[(Math.random() * 6) | 0] : '#fff3d0', 0,
      );
    }
  }

  _vis(k) {
    let v = this.vis.get(k.id);
    if (!v) {
      v = {
        ph: Math.random() * TAU, rot: 0,
        tail: new Float32Array(TAIL_N * 2), tailP: new Float32Array(TAIL_N * 2), tailInit: false,
        trail: new Float32Array(TRAIL_N * 2), trailT: 0, trailN: 0,
      };
      this.vis.set(k.id, v);
    }
    return v;
  }

  _updateVis(game, sdt) {
    const wind = game.wind;
    const wx = wind.dx * wind.strength * wind.gust;
    for (const k of game.list) {
      const v = this._vis(k);
      if (k.state !== 'fly') { v.tailInit = false; v.trailN = 0; continue; }
      // bank with horizontal speed + flutter wobble
      const flutter = Math.sin(this.t * 9 + v.ph) * 0.035 + Math.sin(this.t * 2.3 + v.ph * 2) * 0.05;
      const target = clamp((k.vx * 0.95) / CFG.PACE, -0.6, 0.6) + flutter + (k.tugT > 0 ? Math.sin(this.t * 40) * 0.05 : 0);
      v.rot += (target - v.rot) * damp(10, sdt || 0.016);

      const size = CFG.KITE_SIZE * k.size;
      // tail ribbon: a 6-point verlet rope pinned to the kite's tail
      const c = Math.cos(v.rot);
      const s = Math.sin(v.rot);
      const tipX = k.x - s * size * 0.62;
      const tipY = k.y + c * size * 0.62;
      const T = v.tail;
      const P = v.tailP;
      const seg = size * 0.2;
      if (!v.tailInit) {
        for (let i = 0; i < TAIL_N; i++) {
          T[i * 2] = P[i * 2] = tipX;
          T[i * 2 + 1] = P[i * 2 + 1] = tipY + i * seg;
        }
        v.tailInit = true;
      }
      if (sdt > 0) {
        T[0] = tipX; T[1] = tipY;
        for (let i = 1; i < TAIL_N; i++) {
          const x = T[i * 2];
          const y = T[i * 2 + 1];
          const nx = x + (x - P[i * 2]) * 0.9 + (wx * 0.9 + Math.sin(this.t * 7 + i + v.ph) * 0.25) * sdt * sdt * 4;
          const ny = y + (y - P[i * 2 + 1]) * 0.9 + 1.6 * sdt * sdt * 4;
          P[i * 2] = x; P[i * 2 + 1] = y;
          T[i * 2] = nx; T[i * 2 + 1] = ny;
        }
        for (let it = 0; it < 2; it++) {
          for (let i = 1; i < TAIL_N; i++) {
            const dx = T[i * 2] - T[i * 2 - 2];
            const dy = T[i * 2 + 1] - T[i * 2 - 1];
            const dd = Math.hypot(dx, dy) || 1e-6;
            const k2 = seg / dd;
            T[i * 2] = T[i * 2 - 2] + dx * k2;
            T[i * 2 + 1] = T[i * 2 - 1] + dy * k2;
          }
        }
        // motion trail samples
        v.trailT -= sdt;
        if (v.trailT <= 0) {
          v.trailT = 0.03;
          const R = v.trail;
          for (let i = TRAIL_N - 1; i > 0; i--) { R[i * 2] = R[i * 2 - 2]; R[i * 2 + 1] = R[i * 2 - 1]; }
          R[0] = k.x; R[1] = k.y;
          if (v.trailN < TRAIL_N) v.trailN++;
        }
      }
    }
  }

  // ───────────────────────── strings ─────────────────────────

  _strings(ctx, game, u, brightOnly) {
    const m = this.mix;
    const list = game.list;
    ctx.lineCap = 'round';
    const day = 1 - m.neon;

    // pass 0: a dark under-stroke keeps strings readable on bright daytime skies
    if (!brightOnly && day > 0.15) {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = 'rgba(24,12,48,1)';
      for (const k of list) {
        if (k.state !== 'fly') continue;
        const g = k.raja ? 3 : k.grade;
        ctx.globalAlpha = 0.42 * day * k.alpha;
        ctx.lineWidth = (STRING_CORE[g] + 1.6) * u;
        ctx.beginPath();
        ctx.moveTo(k.ax, k.ay);
        ctx.quadraticCurveTo(k.cx, k.cy, k.x, k.y);
        ctx.stroke();
      }
    }

    // pass 1: wide low-alpha glow in the kite's colour
    ctx.globalCompositeOperation = 'lighter';
    for (const k of list) {
      if (k.state !== 'fly') continue;
      const g = k.raja ? 3 : k.grade;
      ctx.globalAlpha = (0.16 + m.neon * 0.22 + g * 0.05) * k.alpha;
      ctx.strokeStyle = g >= 3 ? GOLD : k.color.neon;
      ctx.lineWidth = STRING_GLOW[g] * u * (1 + m.neon * 0.5);
      ctx.beginPath();
      ctx.moveTo(k.ax, k.ay);
      ctx.quadraticCurveTo(k.cx, k.cy, k.x, k.y);
      ctx.stroke();
    }

    // pass 2: thin bright core
    for (const k of list) {
      if (k.state !== 'fly') continue;
      const g = k.raja ? 3 : k.grade;
      const fray = k.outT > 0 ? 0.5 + 0.5 * Math.sin(this.t * 30) : 1;
      ctx.globalAlpha = (0.55 + m.neon * 0.35 + g * 0.05) * k.alpha * fray;
      ctx.strokeStyle = g >= 3 ? '#ffe9a0' : m.string;
      ctx.lineWidth = STRING_CORE[g] * u;
      ctx.beginPath();
      ctx.moveTo(k.ax, k.ay);
      ctx.quadraticCurveTo(k.cx, k.cy, k.x, k.y);
      ctx.stroke();
    }

    // pass 3: travelling sparkle on Kaanch / Golden manja
    const st = this._static;
    for (const k of list) {
      if (k.state !== 'fly') continue;
      const g = k.raja ? 3 : k.grade;
      if (g < 2) continue;
      const n = g >= 3 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const t = (this.t * (0.45 + g * 0.1) + k.idx * 0.37 + i * 0.5) % 1;
        const w = 1 - t;
        const x = w * w * k.ax + 2 * w * t * k.cx + t * t * k.x;
        const y = w * w * k.ay + 2 * w * t * k.cy + t * t * k.y;
        const r = (g >= 3 ? 11 : 8) * u;
        ctx.globalAlpha = 0.9 * Math.sin(t * Math.PI) * k.alpha;
        ctx.drawImage(g >= 3 ? st.gold : st.glow, x - r, y - r, r * 2, r * 2);
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  _whips(ctx, u, sdt) {
    if (!this.whips.length) return;
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (let w = this.whips.length - 1; w >= 0; w--) {
      const wp = this.whips[w];
      wp.t += sdt;
      if (wp.t > wp.life) { this.whips.splice(w, 1); continue; }
      const P = wp.p;
      const O = wp.o;
      const n = P.length / 2;
      if (sdt > 0) {
        for (let i = 1; i < n; i++) {
          const x = P[i * 2];
          const y = P[i * 2 + 1];
          // the free end recoils and curls
          const curl = Math.sin(wp.t * 14 + i * 0.9) * 0.6 * (i / n);
          P[i * 2] = x + (x - O[i * 2]) * 0.965 + (wp.wx + curl) * sdt * sdt;
          P[i * 2 + 1] = y + (y - O[i * 2 + 1]) * 0.965 + 1.5 * sdt * sdt;
          O[i * 2] = x; O[i * 2 + 1] = y;
        }
        for (let it = 0; it < 2; it++) {
          for (let i = 1; i < n; i++) {
            const dx = P[i * 2] - P[i * 2 - 2];
            const dy = P[i * 2 + 1] - P[i * 2 - 1];
            const dd = Math.hypot(dx, dy) || 1e-6;
            const k = Math.min(1, wp.seg / dd);
            P[i * 2] = P[i * 2 - 2] + dx * k;
            P[i * 2 + 1] = P[i * 2 - 1] + dy * k;
          }
        }
      }
      ctx.globalAlpha = 0.8 * (1 - wp.t / wp.life);
      ctx.strokeStyle = wp.color;
      ctx.lineWidth = 2 * u;
      ctx.beginPath();
      ctx.moveTo(P[0], P[1]);
      for (let i = 1; i < n; i++) ctx.lineTo(P[i * 2], P[i * 2 + 1]);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  // ───────────────────────── kites ─────────────────────────

  _sprite(k) {
    const gold = k.goldKite === true;
    const key = gold ? 'gold' : `${k.idx}`;
    let s = this.sprites.get(key);
    if (!s) {
      const px = Math.round(((CFG.KITE_SIZE * this.S * this.dpr) / 0.8) * 1.5);
      s = Art.makeKiteSprite(k.color, k.idx, clamp(px, 48, 320), { gold });
      this.sprites.set(key, s);
    }
    return s;
  }

  _glow(k) {
    let s = this.glows.get(k.idx);
    if (!s) {
      const [r, g, b] = k.color.rgb;
      s = Art.makeGlow(96, `${(r * 255) | 0},${(g * 255) | 0},${(b * 255) | 0}`);
      this.glows.set(k.idx, s);
    }
    return s;
  }

  _kites(ctx, game, st, u) {
    const m = this.mix;
    const list = game.list;

    // glow halos first (night / storm) so kites sit on top of their own light
    if (m.neon > 0.05) {
      ctx.globalCompositeOperation = 'lighter';
      for (const k of list) {
        if (k.state !== 'fly') continue;
        const r = CFG.KITE_SIZE * k.size * (1.7 + 0.15 * Math.sin(this.t * 3 + k.idx));
        ctx.globalAlpha = 0.55 * m.neon * k.alpha;
        ctx.drawImage(this._glow(k), k.x - r, k.y - r, r * 2, r * 2);
      }
      ctx.globalCompositeOperation = 'source-over';
    }

    // speed trails
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (const k of list) {
      if (k.state !== 'fly') continue;
      const sp = k.speed / (CFG.MAX_SPEED * CFG.PACE);
      if (sp < 0.7) continue;
      const v = this.vis.get(k.id);
      if (!v || v.trailN < 3) continue;
      const R = v.trail;
      const size = CFG.KITE_SIZE * k.size;
      ctx.strokeStyle = k.color.neon;
      for (let i = 0; i < v.trailN - 1; i++) {
        ctx.globalAlpha = clamp(sp - 0.5, 0, 0.8) * 0.5 * (1 - i / v.trailN) * k.alpha;
        ctx.lineWidth = size * 0.5 * (1 - i / v.trailN);
        ctx.beginPath();
        ctx.moveTo(i === 0 ? k.x : R[i * 2 - 2], i === 0 ? k.y : R[i * 2 - 1]);
        ctx.lineTo(R[i * 2], R[i * 2 + 1]);
        ctx.stroke();
      }
    }
    ctx.globalCompositeOperation = 'source-over';

    // tails
    for (const k of list) {
      if (k.state !== 'fly') continue;
      const v = this.vis.get(k.id);
      if (!v || !v.tailInit) continue;
      const T = v.tail;
      ctx.globalAlpha = k.alpha;
      ctx.strokeStyle = k.color.accent;
      ctx.lineWidth = CFG.KITE_SIZE * k.size * 0.075;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(T[0], T[1]);
      for (let i = 1; i < TAIL_N; i++) ctx.lineTo(T[i * 2], T[i * 2 + 1]);
      ctx.stroke();
    }

    // kites
    for (const k of list) {
      if (k.state !== 'fly') continue;
      const v = this.vis.get(k.id);
      let size = CFG.KITE_SIZE * k.size;
      // find-my-kite: a new kite pulses for its first seconds
      const fresh = k.age < CFG.FIND_PULSE;
      if (fresh) {
        size *= 1 + 0.22 * Math.abs(Math.sin(k.age * 5));
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = k.color.neon;
        for (let i = 0; i < 2; i++) {
          const p = (k.age * 0.9 + i * 0.5) % 1;
          ctx.globalAlpha = (1 - p) * 0.8 * k.alpha;
          ctx.lineWidth = 3 * u;
          ctx.beginPath();
          ctx.arc(k.x, k.y, size * (0.6 + p * 1.4), 0, TAU);
          ctx.stroke();
        }
        ctx.globalCompositeOperation = 'source-over';
      }
      const sp = this._sprite(k);
      const d = size / 0.8;
      ctx.save();
      ctx.translate(k.x, k.y);
      ctx.rotate(v ? v.rot : 0);
      ctx.globalAlpha = k.alpha;
      if (k.raja) {
        // golden rim for the Raja
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.5 + 0.2 * Math.sin(this.t * 5);
        const gd = d * 1.5;
        ctx.drawImage(st.gold, -gd / 2, -gd / 2, gd, gd);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = k.alpha;
      }
      ctx.drawImage(sp, -d / 2, -d / 2, d, d);
      if (k.tugFlash > 0) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = clamp(k.tugFlash / 0.4, 0, 1) * 0.9;
        ctx.drawImage(st.mask, -d / 2, -d / 2, d, d);
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.restore();

      // shield: a translucent ring; blinks as it runs out
      if (k.shield > 0) {
        const blink = k.shield < 0.8 ? 0.5 + 0.5 * Math.sin(this.t * 28) : 1;
        ctx.globalAlpha = 0.5 * blink * k.alpha;
        ctx.strokeStyle = k.boostT > 0 ? '#9dff8a' : '#ffffff';
        ctx.lineWidth = 2.2 * u;
        ctx.beginPath();
        ctx.arc(k.x, k.y, size * 0.82, 0, TAU);
        ctx.stroke();
        ctx.globalAlpha = 0.09 * blink * k.alpha;
        ctx.fillStyle = '#fff';
        ctx.fill();
      }
      // fraying outside the RAAT ring
      if (k.outT > 0) {
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = '#ff3b3b';
        ctx.lineWidth = 3 * u;
        ctx.beginPath();
        ctx.arc(k.x, k.y, size * 0.9, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(k.outT / CFG.zone.FRAY_TIME, 0, 1));
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  _fallers(ctx, game, st, u) {
    for (const f of game.fallers) {
      const size = CFG.KITE_SIZE * f.size;
      const d = size / 0.8;
      const a = clamp((f.life - f.t) / 0.8, 0, 1);
      // short dangling string
      ctx.globalAlpha = 0.7 * a;
      ctx.strokeStyle = this.mix.string;
      ctx.lineWidth = 1.3 * u;
      ctx.beginPath();
      ctx.moveTo(f.x, f.y);
      for (let i = 1; i <= 5; i++) {
        ctx.lineTo(f.x - f.vx * 0.05 * i + Math.sin(f.t * 6 + i) * 0.006 * i, f.y + size * 0.3 * i);
      }
      ctx.stroke();
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.rotate(f.rot);
      ctx.scale(Math.cos(f.t * 4.2 + f.seed) * 0.6 + 0.4, 1); // paper tumbling edge-on
      ctx.globalAlpha = a;
      ctx.drawImage(this._sprite(f), -d / 2, -d / 2, d, d);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  // ───────────────────────── fights ─────────────────────────

  _contests(ctx, game, st, u) {
    if (!game.contests) return;
    let best = null;
    let bestHeat = 0;
    for (const c of game.contests.values()) {
      if (!c.crossing) continue;
      const heat = Math.abs(c.m);
      const lead = c.m >= 0 ? c.a : c.b;
      // sparks grow with the meter
      if (Math.random() < (0.25 + heat * 0.9) * (this.quality >= 2 ? 1 : 0.4)) {
        this.parts.spawn(
          P_SPARK, c.x, c.y, rand(-0.5, 0.5) * (0.4 + heat), rand(-0.6, 0.2) * (0.4 + heat),
          rand(0.15, 0.4), (1.6 + heat * 2) * u, Math.random() < 0.5 ? '#fff6c8' : lead.color.neon, 0.9,
        );
      }
      // tension ring fills toward the leader's colour
      const r = (16 + heat * 8) * u;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.35;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5 * u;
      ctx.beginPath();
      ctx.arc(c.x, c.y, r, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = 0.95;
      ctx.strokeStyle = lead.color.neon;
      ctx.lineWidth = 4 * u;
      ctx.beginPath();
      const a0 = -Math.PI / 2 + this.t * 2;
      ctx.arc(c.x, c.y, r, a0, a0 + TAU * heat);
      ctx.stroke();
      ctx.globalAlpha = 0.5 + heat * 0.4;
      const gr = r * (1.2 + heat * 0.8);
      ctx.drawImage(st.glow, c.x - gr, c.y - gr, gr * 2, gr * 2);
      ctx.globalCompositeOperation = 'source-over';
      if (heat > bestHeat) { bestHeat = heat; best = c; }
    }
    ctx.globalAlpha = 1;
    this._bestFight = best;
    this._bestHeat = bestHeat;

    // Raja: glowing tethers from every attacker
    const rj = game.raja;
    if (rj && rj.attackers && rj.attackers.length) {
      const R = rj.k;
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.setLineDash([10 * u, 8 * u]);
      ctx.lineDashOffset = -this.t * 60 * u;
      for (const a of rj.attackers) {
        ctx.globalAlpha = 0.75;
        ctx.strokeStyle = GOLD;
        ctx.lineWidth = 2.6 * u;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(R.x, R.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      // gang meter arc around the Raja
      const rr = CFG.KITE_SIZE * R.size * 0.95;
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = rj.m >= 0 ? '#ff5a3c' : GOLD;
      ctx.lineWidth = 5 * u;
      ctx.beginPath();
      ctx.arc(R.x, R.y, rr, -Math.PI / 2, -Math.PI / 2 + TAU * Math.abs(rj.m));
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  _rajaBack(ctx, game, st, u) {
    const R = game.raja.k;
    if (!R || R.state !== 'fly') return;
    const size = CFG.KITE_SIZE * R.size;
    // golden god-ray from above
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.5 + 0.12 * Math.sin(this.t * 2.2);
    const bw = size * 3.2;
    ctx.drawImage(st.beam, R.x - bw / 2, -0.1, bw, R.y + 0.1 + size * 0.4);
    ctx.globalAlpha = 0.45;
    const gr = size * 2.6;
    ctx.drawImage(st.gold, R.x - gr, R.y - gr, gr * 2, gr * 2);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    // heat shimmer: wavering motes rising around the Raja
    if (this.quality >= 2 && Math.random() < 0.5) {
      this.parts.spawn(P_PUFF, R.x + rand(-size, size), R.y + rand(-size * 0.4, size), rand(-0.02, 0.02), rand(-0.16, -0.06), rand(0.5, 1.1), size * 0.09, 'rgba(255,200,80,0.5)', 0);
    }
  }

  _zone(ctx, game, u) {
    const z = game.zone;
    const y1 = CFG.ROOF_Y - 0.01;
    // dim the forbidden sky
    ctx.fillStyle = 'rgba(255,40,60,0.10)';
    ctx.fillRect(-1, -1, z.x0 + 1, 2);
    ctx.fillRect(z.x1, -1, 4, 2);
    ctx.fillRect(z.x0, -1, z.x1 - z.x0, z.y0 + 1);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineJoin = 'round';
    const pulse = 0.65 + 0.35 * Math.sin(this.t * 4);
    for (let i = 0; i < 2; i++) {
      ctx.globalAlpha = (i ? 0.95 : 0.3) * pulse;
      ctx.strokeStyle = i ? '#ffd0d8' : '#ff3355';
      ctx.lineWidth = (i ? 2 : 9) * u;
      ctx.beginPath();
      ctx.moveTo(z.x0, y1);
      ctx.lineTo(z.x0, z.y0 + 0.03);
      ctx.quadraticCurveTo(z.x0, z.y0, z.x0 + 0.03, z.y0);
      ctx.lineTo(z.x1 - 0.03, z.y0);
      ctx.quadraticCurveTo(z.x1, z.y0, z.x1, z.y0 + 0.03);
      ctx.lineTo(z.x1, y1);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  _events(ctx, game, u) {
    const ev = game.events;
    if (!ev || !ev.active) return;
    for (const e of ev.active) if (e.draw) e.draw(ctx, this, u);
  }

  _replay(ctx, rp, st, u) {
    // slow-mo ghost of the last cut: two translucent kites retracing their paths
    const p = clamp(rp.p, 0, 1);
    for (const tr of rp.tracks) {
      const n = tr.pts.length / 2;
      if (n < 2) continue;
      const f = p * (n - 1);
      const i = Math.min(n - 2, Math.floor(f));
      const t = f - i;
      const x = lerp(tr.pts[i * 2], tr.pts[i * 2 + 2], t);
      const y = lerp(tr.pts[i * 2 + 1], tr.pts[i * 2 + 3], t);
      const size = CFG.KITE_SIZE * 1.15;
      const d = size / 0.8;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = tr.k.color.neon;
      ctx.lineWidth = 1.6 * u;
      ctx.beginPath();
      ctx.moveTo(tr.ax, tr.ay);
      ctx.quadraticCurveTo((tr.ax + x) / 2, (tr.ay + y) / 2 + 0.04, x, y);
      ctx.stroke();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 0.6;
      ctx.drawImage(this._sprite(tr.k), x - d / 2, y - d / 2, d, d);
    }
    ctx.globalAlpha = 1;
  }

  // ───────────────────────── post ─────────────────────────

  _bloom(ctx, game, st, strength) {
    const b = this.bctx;
    b.setTransform(1, 0, 0, 1, 0, 0);
    b.globalCompositeOperation = 'source-over';
    b.globalAlpha = 1;
    b.clearRect(0, 0, this.bright.width, this.bright.height);
    // bright layer: strings, sparks, lanterns
    if (this.lanternAmt > 0.01) this._lanterns(b, st, 0.25);
    const u = this._cam(b, 1, 0.25);
    this._strings(b, game, u, true);
    this.parts.draw(b, u, true);

    const bl = this.blctx;
    bl.setTransform(1, 0, 0, 1, 0, 0);
    bl.clearRect(0, 0, this.blurred.width, this.blurred.height);
    if (this.hasFilter) {
      bl.filter = `blur(${Math.max(2, Math.round(this.blurred.height / 110))}px)`;
      bl.drawImage(this.bright, 0, 0);
      bl.filter = 'none';
    } else {
      // no ctx.filter (Safari): cheap blur by down- and up-sampling
      const w = this.blurred.width;
      const h = this.blurred.height;
      bl.imageSmoothingEnabled = true;
      bl.drawImage(this.bright, 0, 0, w / 4, h / 4);
      bl.drawImage(this.blurred, 0, 0, w / 4, h / 4, 0, 0, w, h);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = Math.min(1, strength * 1.25);
    ctx.drawImage(this.blurred, 0, 0, this.cv.width, this.cv.height);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  _label(text, kind) {
    const key = `${kind}|${text}`;
    let s = this.labels.get(key);
    if (!s) {
      const px = Math.max(11, Math.round(CFG.NAME_PX * (this.h / 1080))) * this.dpr;
      const opts = kind === 'sher' ? { color: '#fff3b0', plate: 'rgba(120,60,0,0.6)' }
        : kind === 'raja' ? { color: '#2a1500', plate: 'rgba(255,207,58,0.95)', stroke: 'rgba(255,240,180,0.9)' }
          : kind === 'bot' ? { color: 'rgba(255,255,255,0.78)' }
            : kind === 'big' ? { color: '#fff' } : {};
      s = Art.makeLabel(text, kind === 'big' ? px * 1.7 : kind === 'raja' ? px * 1.3 : px, opts);
      if (this.labels.size > 400) this.labels.clear();
      this.labels.set(key, s);
    }
    return s;
  }

  _labels(ctx, game, st) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const d = this.dpr;
    const zs = Math.sqrt(this.cam.z);
    for (const k of game.list) {
      if (k.state !== 'fly') continue;
      const pr = this.project(k.x, k.y);
      const size = CFG.KITE_SIZE * k.size * pr.s;
      const fresh = k.age < CFG.FIND_PULSE;
      const kind = k.raja ? 'raja' : fresh ? 'big' : k.sher ? 'sher' : k.bot ? 'bot' : 'n';
      const name = k.bot && !k.raja ? `${k.name} · bot` : k.name;
      const lab = this._label(name, kind);
      const lw = (lab.width / d) * zs;
      const lh = (lab.height / d) * zs;
      ctx.globalAlpha = k.alpha;
      ctx.drawImage(lab, (pr.x - lw / 2) * d, (pr.y + size * 0.72) * d, lw * d, lh * d);
      if (k.raja || k.sher) {
        const cr = k.raja ? st.crown : st.crownSm;
        const cw = (cr.width / d) * zs * (k.raja ? 1.25 : 1);
        const bob = Math.sin(this.t * 3 + k.idx) * 2;
        const cy = pr.y - size * 0.62 - cw + bob;
        ctx.drawImage(cr, (pr.x - cw / 2) * d, cy * d, cw * d, cw * d);
        if (k.raja && k.hpMax > 0) {
          // health pips above the crown
          const pw = 13 * (this.h / 1080) * zs;
          const gap = pw * 0.3;
          const total = k.hpMax * pw + (k.hpMax - 1) * gap;
          const y = cy - pw * 0.9;
          for (let i = 0; i < k.hpMax; i++) {
            const x = pr.x - total / 2 + i * (pw + gap);
            ctx.fillStyle = i < k.hp ? '#ff3b5c' : 'rgba(10,6,30,0.65)';
            ctx.strokeStyle = '#fff';
            ctx.lineWidth = d * 1.5;
            ctx.beginPath();
            ctx.roundRect(x * d, y * d, pw * d, pw * 0.62 * d, pw * 0.2 * d);
            ctx.fill();
            ctx.stroke();
          }
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  _vignettes(ctx, game, view, st, dt) {
    const d = this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const f = this.fight;
    // subtle pull toward the biggest active fight
    const best = this._bestFight;
    const want = best && !view.dim ? clamp(this._bestHeat * 0.5 + 0.12, 0, 0.5) : 0;
    if (best) {
      f.x += (best.x - f.x) * damp(3, dt);
      f.y += (best.y - f.y) * damp(3, dt);
    }
    f.a += (want - f.a) * damp(2.5, dt);
    const drawV = (wx, wy, alpha, scale) => {
      const p = this.project(wx, wy);
      const r = Math.max(this.w, this.h) * scale;
      ctx.globalAlpha = alpha;
      ctx.drawImage(st.vignette, (p.x - r) * d, (p.y - r) * d, r * 2 * d, r * 2 * d);
      // cover anything beyond the sprite
      ctx.fillStyle = 'rgb(6,4,26)';
      const x0 = (p.x - r) * d;
      const y0 = (p.y - r) * d;
      const x1 = (p.x + r) * d;
      const y1 = (p.y + r) * d;
      if (x0 > 0) ctx.fillRect(0, 0, x0, this.cv.height);
      if (x1 < this.cv.width) ctx.fillRect(x1, 0, this.cv.width - x1, this.cv.height);
      if (y0 > 0) ctx.fillRect(0, 0, this.cv.width, y0);
      if (y1 < this.cv.height) ctx.fillRect(0, y1, this.cv.width, this.cv.height - y1);
    };
    if (f.a > 0.01 && this.quality >= 2) drawV(f.x, f.y, f.a, 1.25);
    // director spotlight: dim everything except the target
    if (view.dim > 0.01 && view.focus) drawV(view.focus.x, view.focus.y, view.dim, 0.62);
    // a constant soft frame so the poster holds together
    ctx.globalAlpha = 0.28 + this.mix.dark * 0.4;
    ctx.drawImage(st.vignette, -this.cv.width * 0.12, -this.cv.height * 0.12, this.cv.width * 1.24, this.cv.height * 1.24);
    ctx.globalAlpha = 1;
  }

  /** Podium: spotlight beams sweep the stage and confetti cannons fire from both corners. */
  _podium(ctx, game, st, dt) {
    const d = this.dpr;
    const W = this.cv.width;
    const H = this.cv.height;
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 3; i++) {
      const ox = W * (0.25 + 0.25 * i);
      const a = Math.sin(this.t * 0.9 + i * 2.1) * 0.42;
      ctx.setTransform(1, 0, 0, 1, ox, -H * 0.06);
      ctx.rotate(a);
      ctx.globalAlpha = 0.3 + 0.08 * Math.sin(this.t * 3 + i);
      const bw = H * 0.34;
      ctx.drawImage(st.beam, -bw / 2, 0, bw, H * 1.15);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const before = Math.floor(this.podT / 0.9);
    this.podT += dt;
    if (Math.floor(this.podT / 0.9) !== before && this.quality >= 2) {
      this.confetti(0.04, 0.96, -Math.PI * 0.3, 46);
      this.confetti(this.W - 0.04, 0.96, -Math.PI * 0.7, 46);
    }
    void d;
  }

  /** Picture-in-picture focus cam in the lower-right corner. */
  _pip(ctx, game, pip, st) {
    const d = this.dpr;
    const bw = Math.round(this.w * 0.24);
    const bh = Math.round(bw * 0.62);
    const bx = this.w - bw - 22;
    const by = this.h - bh - 22;
    const saveCam = { ...this.cam };
    const saveW = this.w;
    const saveH = this.h;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    ctx.roundRect(bx * d, by * d, bw * d, bh * d, 14 * d);
    ctx.clip();
    ctx.globalAlpha = 1;
    ctx.drawImage(this.pal.sky, bx * d, by * d, bw * d, bh * d);
    // re-aim the camera at the pinned kite; project into the box
    const z = pip.z * (bh / this.h);
    const s = this.S * z * d;
    const tx = (bx + bw / 2) * d - pip.x * s;
    const ty = (by + bh / 2) * d - pip.y * s;
    const camOverride = (c) => { c.setTransform(s, 0, 0, s, tx, ty); return 1 / (this.S * z); };
    const orig = this._cam;
    this._cam = (c) => camOverride(c);
    const u = camOverride(ctx);
    const r = this.pal.nearRect;
    ctx.drawImage(this.pal.near, r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
    this._figures(ctx, game, u);
    this._strings(ctx, game, u, false);
    this._kites(ctx, game, st, u);
    this._fallers(ctx, game, st, u);
    this.parts.draw(ctx, u, false);
    this._cam = orig;
    ctx.restore();
    this.cam = saveCam; this.w = saveW; this.h = saveH;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.strokeStyle = pip.color || '#fff';
    ctx.lineWidth = 4 * d;
    ctx.beginPath();
    ctx.roundRect(bx * d, by * d, bw * d, bh * d, 14 * d);
    ctx.stroke();
    if (pip.name) {
      const lab = this._label(`🎥 ${pip.name}`, 'sher');
      ctx.drawImage(lab, (bx + 8) * d, (by + 6) * d);
    }
  }

  // ───────────────────────── event reactions ─────────────────────────

  _ring(x, y, size, color, life = 0.5) {
    this.parts.spawn(P_RING, x, y, 0, 0, life, size, color, 0);
  }

  _burst(x, y, colors, power = 1) {
    const u = 1 / this.S;
    const q = this.quality >= 2 ? 1 : 0.5;
    this.parts.burst(P_SPARK, x, y, Math.round(34 * power * q), 1.1 * power, 0.55, 2.4 * u, colors, 0.9);
    this.parts.burst(P_PUFF, x, y, Math.round(6 * q), 0.12, 0.5, 0.02, '#ffffff', 0);
    this._ring(x, y, 0.07 * power, '#ffffff', 0.35);
  }

  _onCut(e) {
    const { winner, loser, x, y } = e;
    const cols = [loser.color.css, loser.color.lite, winner ? winner.color.neon : '#fff', '#ffffff'];
    this._burst(x, y, cols, e.raja ? 1.8 : 1);
    // torn paper in both colours
    const q = this.quality >= 2 ? 1 : 0.4;
    this.parts.burst(P_PAPER, loser.x, loser.y, Math.round(16 * q), 0.55, 1.9, 0.016, [loser.color.css, loser.color.dark, loser.color.accent], 0.55);
    if (winner) this.parts.burst(P_PAPER, x, y, Math.round(6 * q), 0.4, 1.4, 0.011, [winner.color.css, '#fff'], 0.5);
    this._ring(x, y, 0.11, '#ffffff', 0.4);
    this._ring(x, y, 0.19, winner ? winner.color.neon : '#fff', 0.6);
    this._whip(loser);
    this.shake = Math.max(this.shake, 0.012);
    this.flash = Math.max(this.flash, 0.9);
    this.punch = { x, y, t: 0, amt: e.raja ? 1.8 : 1 };
  }

  _onLapet(e) {
    this._burst(e.k.x, e.k.y, ['#ffffff', e.k.color.css], 0.7);
    this._whip(e.k);
  }

  /** The loser's string whips away in a curl. */
  _whip(k) {
    const n = 9;
    const p = new Float32Array(n * 2);
    const o = new Float32Array(n * 2);
    let len = 0;
    for (let i = 0; i < n; i++) {
      p[i * 2] = k.pts[i * 2];
      p[i * 2 + 1] = k.pts[i * 2 + 1];
      // kick the free end back toward the roof
      const kick = (i / (n - 1)) ** 2;
      o[i * 2] = p[i * 2] + (k.vx * 0.012 + rand(-0.004, 0.004)) * kick;
      o[i * 2 + 1] = p[i * 2 + 1] - 0.016 * kick;
      if (i) len += Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]);
    }
    this.whips.push({ p, o, seg: (len / (n - 1)) * 1.02, t: 0, life: 1.3, color: k.color.neon, wx: this.game.wind.dx * 2 });
    if (this.whips.length > 24) this.whips.shift();
  }

  _onSpawn(k) {
    this._ring(k.x, k.y, 0.09, k.color.neon, 0.5);
  }

  _onTug(k) {
    if (this.quality < 2) return;
    const u = 1 / this.S;
    this.parts.burst(P_SPARK, k.x, k.y, 5, 0.35, 0.25, 1.8 * u, ['#fff', k.color.lite], 0.2);
  }

  _onRajaHit(e) {
    const R = e.k;
    this._ring(R.x, R.y, 0.5, GOLD, 0.7);
    this._ring(R.x, R.y, 0.32, '#fff', 0.5);
    this._burst(R.x, R.y, [GOLD, '#fff', '#ff5a3c'], 1.6);
    this.shake = Math.max(this.shake, 0.02);
    this.flash = 1;
  }

  _onGarjana(e) {
    const R = e.k;
    for (let i = 0; i < 3; i++) this.parts.spawn(P_RING, R.x, R.y, 0, 0, 0.55 + i * 0.18, CFG.raja.GARJANA_RADIUS * (0.8 + i * 0.35), i ? GOLD : '#fff', 0);
    this.parts.burst(P_SPARK, R.x, R.y, 50, 1.6, 0.5, 2.6 / this.S, [GOLD, '#fff'], 0.2);
    this.shake = Math.max(this.shake, 0.03);
  }

  _onRajaFall(e) {
    const R = e.k;
    this._burst(R.x, R.y, [GOLD, '#fff', '#ff5a3c'], 2.4);
    this.parts.burst(P_PAPER, R.x, R.y, 40, 0.8, 2.6, 0.022, [GOLD, '#ffe9a0', R.color.css], 0.5);
    this.fireworks(6);
    this.shake = Math.max(this.shake, 0.035);
    this.flash = 1;
  }

  _onLightning(e) {
    const pts = [];
    let x = e.x;
    let y = -0.02;
    pts.push(x, y);
    while (y < 0.62) {
      x += rand(-0.07, 0.07);
      y += rand(0.05, 0.11);
      pts.push(x, y);
    }
    this.bolt = { t: 0, pts };
  }

  /** Firework bursts across the upper sky. */
  fireworks(n = 5) {
    for (let i = 0; i < n; i++) {
      const x = rand(0.12, this.W - 0.12);
      const y = rand(0.12, 0.5);
      const c = FESTIVE[(Math.random() * FESTIVE.length) | 0];
      const delay = i * 0.14;
      setTimeout(() => {
        if (!this.active) return;
        const u = 1 / this.S;
        this.parts.burst(P_STAR, x, y, this.quality >= 2 ? 70 : 30, 0.62, 1.5, 3 * u, [c, '#ffffff', GOLD], 0.22);
        this._ring(x, y, 0.2, c, 0.6);
        this.flash = Math.max(this.flash, 0.5);
      }, delay * 1000);
    }
  }

  /** Confetti cannon for the podium. */
  confetti(x, y, dir, n = 90) {
    this.parts.burst(P_PAPER, x, y, n, 1.5, 3.2, 0.014, FESTIVE, 0.6, 0.9, dir);
  }
}
