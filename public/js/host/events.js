// Sky events (AANDHI; optionally RAAT). Each event is one small object with
//   start(g) · update(g, dt) · draw(ctx, r, u) [2D] · done
// plus plain data fields the 3D renderer reads (see `kind` below).
//
// Data the renderers can rely on:
//   kabutar   { kind, birds:[{x,y,ph}], dir (+1/-1), radius }
//   downdraft { kind, t, time, power (0..1) }
//   golden    { kind, k:{x,y,ax,ay,cx,cy,pts,color,idx,size,goldKite:true}, taken }
//   gust      { kind, x, dir, width, power (0..1) }
//
// Bus events: eventWarn {kind,title,sub} · eventStart {kind} · eventEnd {kind} · golden {k,x,y}
import { CFG } from '../config.js';
import { rand, clamp, distToSeg2, TAU } from './util.js';
import { STRING_PTS, UPPER_FROM } from './physics.js';
import { stringsCross, canFight } from './pench.js';

const _pt = [0, 0];
const GOLD_COLOR = { hue: 46, css: '#ffcf3a', dark: '#c98a12', lite: '#fff3b0', neon: '#ffd75a', accent: '#ff6a2b', rgb: [1, 0.81, 0.23] };

export const EVENT_INFO = {
  kabutar: { title: 'KABUTAR!', sub: 'Pigeons incoming — they cut any string they touch' },
  downdraft: { title: 'DOWNDRAFT!', sub: 'Tug to stay up!' },
  golden: { title: 'GOLDEN KITE!', sub: `Cross its string first for +${CFG.events.golden.reward}` },
  gust: { title: 'GUST WALL!', sub: 'Hold on — a wall of wind is coming' },
};

// ───────────────────────── Kabutar flock ─────────────────────────
function kabutar() {
  const c = CFG.events.kabutar;
  return {
    kind: 'kabutar', done: false, birds: [], dir: 1, radius: c.radius, t: 0,
    start(g) {
      this.dir = Math.random() < 0.5 ? 1 : -1;
      const y0 = rand(0.16, 0.5 - c.band / 2);
      for (let i = 0; i < c.birds; i++) {
        this.birds.push({
          x: (this.dir > 0 ? -0.08 : g.W + 0.08) - this.dir * rand(0, 0.5),
          y: y0 + rand(0, c.band), ph: rand(0, TAU), sp: rand(0.85, 1.15), vy: rand(-0.02, 0.02),
        });
      }
    },
    update(g, dt) {
      this.t += dt;
      let alive = false;
      for (const b of this.birds) {
        b.x += this.dir * c.speed * b.sp * dt;
        b.y += (b.vy + Math.sin(this.t * 2 + b.ph) * 0.03) * dt;
        if (b.x > -0.6 && b.x < g.W + 0.6) alive = true;
      }
      if (!alive) { this.done = true; return; }
      // any string a pigeon touches is cut, with no winner
      const r2 = c.radius * c.radius;
      for (const k of g.list) {
        if (!canFight(k) || k.raja) continue;
        const p = k.pts;
        let hit = false;
        for (const b of this.birds) {
          if (b.x < k.bx0 - c.radius || b.x > k.bx1 + c.radius || b.y < k.by0 - c.radius || b.y > k.by1 + c.radius) continue;
          for (let i = UPPER_FROM; i < STRING_PTS - 1 && !hit; i++) {
            if (distToSeg2(b.x, b.y, p[i * 2], p[i * 2 + 1], p[i * 2 + 2], p[i * 2 + 3]) < r2) hit = true;
          }
          if (hit) break;
        }
        if (hit) g.cut(k, 'kabutar');
      }
    },
    draw(ctx, r) {
      ctx.fillStyle = 'rgba(18,12,36,0.92)';
      for (const b of this.birds) {
        const flap = Math.sin(this.t * 16 + b.ph);
        const s = 0.026;
        const d = this.dir;
        ctx.beginPath();
        // body
        ctx.ellipse(b.x, b.y, s * 0.6, s * 0.24, 0, 0, TAU);
        ctx.fill();
        // wings
        ctx.beginPath();
        ctx.moveTo(b.x - d * s * 0.2, b.y);
        ctx.quadraticCurveTo(b.x - d * s * 0.3, b.y - s * flap * 1.1, b.x - d * s * 0.9, b.y - s * flap * 1.3);
        ctx.quadraticCurveTo(b.x - d * s * 0.2, b.y - s * flap * 0.3, b.x + d * s * 0.25, b.y);
        ctx.fill();
        // head
        ctx.beginPath();
        ctx.arc(b.x + d * s * 0.6, b.y - s * 0.12, s * 0.18, 0, TAU);
        ctx.fill();
      }
      void r;
    },
  };
}

// ───────────────────────── Downdraft ─────────────────────────
function downdraft() {
  const c = CFG.events.downdraft;
  return {
    kind: 'downdraft', done: false, t: 0, time: c.time, power: 0, streaks: [],
    start(g) {
      for (let i = 0; i < 46; i++) this.streaks.push({ x: rand(0, g.W), y: rand(0, 1), sp: rand(0.6, 1.3), len: rand(0.05, 0.14) });
    },
    update(g, dt) {
      this.t += dt;
      const p = this.t / c.time;
      this.power = p < 0.15 ? p / 0.15 : p > 0.8 ? clamp((1 - p) / 0.2, 0, 1) : 1;
      g.wind.fy = c.force * this.power;       // tugging fights it (tug impulse + speed cap)
      for (const s of this.streaks) {
        s.y += s.sp * 1.5 * dt * (0.3 + this.power);
        if (s.y > 0.9) { s.y = -0.1; s.x = rand(0, g.W); }
      }
      if (this.t >= c.time) { this.done = true; g.wind.fy = 0; }
    },
    end(g) { g.wind.fy = 0; },
    draw(ctx, r, u) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(190,225,255,1)';
      ctx.lineWidth = 3 * u;
      for (const s of this.streaks) {
        ctx.globalAlpha = 0.34 * this.power;
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(s.x, s.y + s.len);
        ctx.stroke();
        // arrow head
        ctx.beginPath();
        ctx.moveTo(s.x - 0.008, s.y + s.len - 0.012);
        ctx.lineTo(s.x, s.y + s.len);
        ctx.lineTo(s.x + 0.008, s.y + s.len - 0.012);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      void r;
    },
  };
}

// ───────────────────────── Golden kite ─────────────────────────
function golden() {
  const c = CFG.events.golden;
  return {
    kind: 'golden', done: false, t: 0, taken: false, k: null, dir: 1,
    start(g) {
      this.dir = Math.random() < 0.5 ? 1 : -1;
      const x = this.dir > 0 ? -0.1 : g.W + 0.1;
      // a neutral kite on a string held from below the rooftops
      this.k = {
        id: 0, idx: 9999, goldKite: true, color: GOLD_COLOR, size: 1.25, name: 'Golden kite',
        x, y: 0.3, ax: x - this.dir * 0.25, ay: 1.02, cx: x, cy: 0.7, vx: this.dir * c.speed, vy: 0,
        pts: new Float32Array(STRING_PTS * 2), bx0: 0, by0: 0, bx1: 0, by1: 0, alpha: 1, state: 'fly',
      };
    },
    update(g, dt) {
      this.t += dt;
      const k = this.k;
      k.x += this.dir * c.speed * dt;
      k.ax += this.dir * c.speed * dt;
      k.y = 0.3 + Math.sin(this.t * 0.9) * 0.1;
      k.cx = (k.ax + k.x) / 2 + Math.sin(this.t * 1.3) * 0.02;
      k.cy = (k.ay + k.y) / 2 + 0.04;
      let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
      for (let i = 0; i < STRING_PTS; i++) {
        const t = i / (STRING_PTS - 1);
        const w = 1 - t;
        const x = w * w * k.ax + 2 * w * t * k.cx + t * t * k.x;
        const y = w * w * k.ay + 2 * w * t * k.cy + t * t * k.y;
        k.pts[i * 2] = x;
        k.pts[i * 2 + 1] = y;
        if (i >= UPPER_FROM) { minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y); }
      }
      k.bx0 = minx; k.bx1 = maxx; k.by0 = miny; k.by1 = maxy;

      // it glows for a moment before it can be caught, so the room sees it arrive
      if (!this.taken && this.t > c.grace) {
        for (const p of g.list) {
          if (!canFight(p)) continue;
          if (p.bx1 < k.bx0 || k.bx1 < p.bx0 || p.by1 < k.by0 || k.by1 < p.by0) continue;
          if (!stringsCross(p, k, _pt)) continue;
          // first to cross wins +3 and an instant grade-up
          this.taken = true;
          if (g.scoring) p.score += c.reward;
          if (p.grade < 3) {
            p.grade++;
            p.gradePts = p.grade * CFG.CUTS_PER_GRADE;
            if (p.grade > p.bestGrade) p.bestGrade = p.grade;
            g.bus.emit('gradeUp', { k: p });
          }
          g.fallers.push({
            idx: 9999, goldKite: true, color: GOLD_COLOR, size: k.size, name: '',
            x: k.x, y: k.y, vx: this.dir * 0.05, vy: 0, rot: 0, vr: rand(-4, 4), t: 0, life: CFG.FALL_TIME, seed: rand(0, 10),
          });
          g.bus.emit('golden', { k: p, x: _pt[0], y: _pt[1] });
          this.done = true;
          return;
        }
      }
      if (this.t > c.time || k.x < -0.3 || k.x > g.W + 0.3) this.done = true;
    },
    draw(ctx, r, u) {
      const k = this.k;
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      for (let i = 0; i < 2; i++) {
        ctx.globalAlpha = i ? 0.95 : 0.3;
        ctx.strokeStyle = i ? '#fff3b0' : '#ffcf3a';
        ctx.lineWidth = (i ? 2 : 8) * u;
        ctx.beginPath();
        ctx.moveTo(k.ax, k.ay);
        ctx.quadraticCurveTo(k.cx, k.cy, k.x, k.y);
        ctx.stroke();
      }
      const st = r._staticSprites();
      const gr = CFG.KITE_SIZE * k.size * 2.2;
      ctx.globalAlpha = (0.6 + 0.2 * Math.sin(this.t * 5)) * (this.t > c.grace ? 1 : 0.5);
      ctx.drawImage(st.gold, k.x - gr, k.y - gr, gr * 2, gr * 2);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      const d = (CFG.KITE_SIZE * k.size) / 0.8;
      ctx.save();
      ctx.translate(k.x, k.y);
      ctx.rotate(Math.sin(this.t * 2) * 0.12 + this.dir * 0.12);
      ctx.drawImage(r._sprite(k), -d / 2, -d / 2, d, d);
      ctx.restore();
    },
  };
}

// ───────────────────────── Gust wall ─────────────────────────
function gust() {
  const c = CFG.events.gust;
  return {
    kind: 'gust', done: false, x: 0, dir: 1, width: c.width, power: 1, t: 0, field: null,
    start(g) {
      this.dir = Math.random() < 0.5 ? 1 : -1;
      this.x = this.dir > 0 ? -c.width : g.W + c.width;
      const self = this;
      this.field = (x, y, w) => {
        const d = Math.abs(x - self.x);
        if (d < c.width / 2) w[0] += self.dir * c.force * (1 - d / (c.width / 2)) * self.power;
      };
      g.fields.push(this.field);
    },
    update(g, dt) {
      this.t += dt;
      this.x += this.dir * c.speed * dt;
      if (this.x < -c.width * 1.5 || this.x > g.W + c.width * 1.5) { this.done = true; this.end(g); }
    },
    end(g) {
      const i = g.fields.indexOf(this.field);
      if (i >= 0) g.fields.splice(i, 1);
    },
    draw(ctx, r, u) {
      const hw = c.width / 2;
      const g1 = ctx.createLinearGradient(this.x - hw, 0, this.x + hw, 0);
      g1.addColorStop(0, 'rgba(200,235,255,0)');
      g1.addColorStop(0.5, 'rgba(200,235,255,0.22)');
      g1.addColorStop(1, 'rgba(200,235,255,0)');
      ctx.fillStyle = g1;
      ctx.fillRect(this.x - hw, 0, c.width, CFG.ROOF_Y);
      // streaks racing through the band
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(225,245,255,0.75)';
      ctx.lineCap = 'round';
      ctx.lineWidth = 2.4 * u;
      for (let i = 0; i < 26; i++) {
        const y = ((i * 0.0377 + this.t * 0.07) % 0.82) + 0.03;
        const ph = (this.t * 2.4 + i * 0.37) % 1;
        const x = this.x + (ph - 0.5) * c.width * this.dir;
        ctx.globalAlpha = Math.sin(ph * Math.PI) * 0.8;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - this.dir * 0.06, y + Math.sin(i + this.t * 3) * 0.004);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      void r;
    },
  };
}

const FACTORY = { kabutar, downdraft, golden, gust };
export const EVENT_KINDS = Object.keys(FACTORY);

export class SkyEvents {
  constructor(game) {
    this.g = game;
    this.active = [];
    this.pending = null;          // { kind, t } — warning banner showing
    this.timer = CFG.events.EVERY * 0.5;
    this.last = '';
    game.events = this;
    game.bus.on('phase', (e) => { if (e.phase !== 'play') this.clear(); });
  }

  /** Queue an event: warning banner first, then it starts. Admin "chaos" uses this too. */
  trigger(kind, warn = CFG.events.WARN) {
    if (!FACTORY[kind]) return false;
    if (this.pending) this._start(this.pending.kind);
    const info = EVENT_INFO[kind];
    this.pending = { kind, t: warn };
    this.g.bus.emit('eventWarn', { kind, title: info.title, sub: info.sub });
    return true;
  }

  _start(kind) {
    // one of each kind at a time
    if (this.active.some((e) => e.kind === kind)) return;
    const ev = FACTORY[kind]();
    ev.start(this.g);
    this.active.push(ev);
    this.g.bus.emit('eventStart', { kind, ev });
  }

  clear() {
    for (const e of this.active) if (e.end) e.end(this.g);
    this.active.length = 0;
    this.pending = null;
    this.g.wind.fy = 0;
    this.timer = CFG.events.EVERY * 0.5;
  }

  update(dt) {
    const g = this.g;
    const act = g.actCfg;
    const auto = g.phase === 'play' && act && (act.events || (act.key === 'RAAT' && CFG.events.IN_RAAT)) && !g.sudden;
    if (auto) {
      this.timer -= dt;
      if (this.timer <= 0 && !this.pending) {
        this.timer = CFG.events.EVERY + rand(-CFG.events.JITTER, CFG.events.JITTER);
        let kind;
        do { kind = EVENT_KINDS[(Math.random() * EVENT_KINDS.length) | 0]; } while (kind === this.last);
        this.last = kind;
        this.trigger(kind);
      }
    }
    if (this.pending) {
      this.pending.t -= dt;
      if (this.pending.t <= 0) {
        const kind = this.pending.kind;
        this.pending = null;
        this._start(kind);
      }
    }
    for (let i = this.active.length - 1; i >= 0; i--) {
      const e = this.active[i];
      e.update(g, dt);
      if (e.done) {
        if (e.end) e.end(g);
        this.active.splice(i, 1);
        g.bus.emit('eventEnd', { kind: e.kind });
      }
    }
  }
}
