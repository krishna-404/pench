// Phone canvas effects: the glowing manja string, the kite's tail ribbon and
// confetti. One canvas, cleared and redrawn each frame (a handful of strokes).
const TAU = Math.PI * 2;
const TAIL_N = 7;
const MAX_CONFETTI = 150;

// Manja look per grade: Cotton → Bareilly → Kaanch → Golden
const MANJA = [
  { core: 2.0, glow: 7, coreCol: 'rgba(255,255,255,.95)', glowCol: 'rgba(255,255,255,.22)', glints: 0 },
  { core: 2.8, glow: 10, coreCol: 'rgba(255,255,255,1)', glowCol: 'rgba(255,255,255,.32)', glints: 0 },
  { core: 3.4, glow: 13, coreCol: 'rgba(225,252,255,1)', glowCol: 'rgba(143,243,255,.5)', glints: 2 },
  { core: 4.2, glow: 17, coreCol: 'rgba(255,243,176,1)', glowCol: 'rgba(255,207,58,.62)', glints: 3 },
];

export class PhoneFx {
  constructor(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.w = 1; this.h = 1; this.dpr = 1;
    this.tail = new Float32Array(TAIL_N * 2);
    this.tailP = new Float32Array(TAIL_N * 2);
    this.tailInit = false;
    this.conf = [];
    this.pts = new Float32Array(17 * 2);
  }

  resize(w, h) {
    this.w = w; this.h = h;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.cv.width = Math.round(w * this.dpr);
    this.cv.height = Math.round(h * this.dpr);
    this.tailInit = false;
  }

  /** Confetti burst at (x, y) in CSS px. */
  burst(x, y, colors, n = 70, power = 1) {
    for (let i = 0; i < n; i++) {
      if (this.conf.length >= MAX_CONFETTI) this.conf.shift();
      const a = Math.random() * TAU;
      const s = (160 + Math.random() * 420) * power;
      this.conf.push({
        x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 260 * power, rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 16,
        life: 1.2 + Math.random() * 1.1, size: 6 + Math.random() * 8, col: colors[(Math.random() * colors.length) | 0],
      });
    }
  }

  /**
   * s: { kx, ky, rot (rad), ks, grade, alive, limp (0..1 after a cut), fight, m, flash (0..1),
   *      time, dt, accent, wind (-1..1) }
   */
  draw(s) {
    const ctx = this.ctx;
    const { w, h } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // ── manja string: bottom of the screen → the kite's bridle ──
    const g = MANJA[Math.max(0, Math.min(3, s.grade | 0))];
    const x0 = w / 2;
    const y0 = h + 12;
    let x1 = s.kx;
    let y1 = s.ky;
    let alpha = 1;
    if (!s.alive) {
      // the cut end drops and the string goes limp
      x1 += s.limp * 70;
      y1 += s.limp * (h - s.ky) * 0.9;
      alpha = Math.max(0, 1 - s.limp * 1.15);
    }
    if (alpha > 0.01) {
      const N = 16;
      const P = this.pts;
      const cx = (x0 + x1) / 2 - (x1 - x0) * 0.35 + s.wind * 14;
      const cy = (y0 + y1) / 2 + 26 + (s.alive ? 0 : s.limp * 90);
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      // a pench makes the string buzz like a plucked wire
      const amp = s.fight && s.alive ? 4 + Math.min(1, Math.abs(s.m)) * 9 : 0;
      for (let i = 0; i <= N; i++) {
        const t = i / N;
        const u = 1 - t;
        let x = u * u * x0 + 2 * u * t * cx + t * t * x1;
        let y = u * u * y0 + 2 * u * t * cy + t * t * y1;
        if (amp) {
          const d = Math.sin(Math.PI * t) * amp * Math.sin(s.time * 70) + Math.sin(TAU * t) * amp * 0.5 * Math.sin(s.time * 113);
          x += nx * d;
          y += ny * d;
        }
        P[i * 2] = x;
        P[i * 2 + 1] = y;
      }
      const path = () => {
        ctx.beginPath();
        ctx.moveTo(P[0], P[1]);
        for (let i = 1; i <= N; i++) ctx.lineTo(P[i * 2], P[i * 2 + 1]);
      };
      const pulse = s.grade >= 3 ? 1 + 0.25 * Math.sin(s.time * 5) : 1;
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = g.glowCol;
      ctx.lineWidth = g.glow * pulse + (amp ? 4 : 0);
      path();
      ctx.stroke();
      ctx.strokeStyle = g.coreCol;
      ctx.lineWidth = g.core;
      path();
      ctx.stroke();
      // grade-up: a white surge runs up the string
      if (s.flash > 0.01) {
        ctx.globalAlpha = alpha * s.flash;
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = g.glow * 1.3;
        path();
        ctx.stroke();
      }
      // glints travel along Kaanch and Golden manja
      for (let i = 0; i < g.glints; i++) {
        const t = (s.time * (0.42 + i * 0.07) + i / g.glints) % 1;
        const f = t * N;
        const j = Math.min(N - 1, f | 0);
        const k = f - j;
        const x = P[j * 2] + (P[j * 2 + 2] - P[j * 2]) * k;
        const y = P[j * 2 + 1] + (P[j * 2 + 3] - P[j * 2 + 1]) * k;
        const r = (s.grade >= 3 ? 7 : 5) * (0.6 + 0.4 * Math.sin(t * Math.PI));
        ctx.globalAlpha = alpha * Math.sin(t * Math.PI);
        ctx.fillStyle = s.grade >= 3 ? '#fff6c8' : '#ffffff';
        ctx.beginPath();
        ctx.moveTo(x, y - r * 1.9);
        ctx.lineTo(x + r * 0.42, y - r * 0.42);
        ctx.lineTo(x + r * 1.9, y);
        ctx.lineTo(x + r * 0.42, y + r * 0.42);
        ctx.lineTo(x, y + r * 1.9);
        ctx.lineTo(x - r * 0.42, y + r * 0.42);
        ctx.lineTo(x - r * 1.9, y);
        ctx.lineTo(x - r * 0.42, y - r * 0.42);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    // ── tail ribbon: a little verlet rope pinned to the kite's tail ──
    if (s.alive) {
      const c = Math.cos(s.rot);
      const sn = Math.sin(s.rot);
      const off = s.ks * 0.7;
      const tx = s.kx - sn * off;
      const ty = s.ky + c * off;
      const T = this.tail;
      const Q = this.tailP;
      const seg = s.ks * 0.11;
      if (!this.tailInit) {
        for (let i = 0; i < TAIL_N; i++) { T[i * 2] = Q[i * 2] = tx; T[i * 2 + 1] = Q[i * 2 + 1] = ty + i * seg; }
        this.tailInit = true;
      }
      const dt = Math.min(s.dt, 0.033);
      T[0] = tx; T[1] = ty;
      for (let i = 1; i < TAIL_N; i++) {
        const x = T[i * 2];
        const y = T[i * 2 + 1];
        const flutter = Math.sin(s.time * 9 + i * 1.1) * 900 * (i / TAIL_N);
        T[i * 2] = x + (x - Q[i * 2]) * 0.9 + (flutter + s.wind * 600) * dt * dt;
        T[i * 2 + 1] = y + (y - Q[i * 2 + 1]) * 0.9 + 1900 * dt * dt;
        Q[i * 2] = x; Q[i * 2 + 1] = y;
      }
      for (let it = 0; it < 3; it++) {
        for (let i = 1; i < TAIL_N; i++) {
          const ddx = T[i * 2] - T[i * 2 - 2];
          const ddy = T[i * 2 + 1] - T[i * 2 - 1];
          const d = Math.hypot(ddx, ddy) || 1e-6;
          T[i * 2] = T[i * 2 - 2] + (ddx / d) * seg;
          T[i * 2 + 1] = T[i * 2 - 1] + (ddy / d) * seg;
        }
      }
      ctx.strokeStyle = s.accent;
      for (let i = 1; i < TAIL_N; i++) {
        ctx.lineWidth = s.ks * 0.06 * (1 - (i - 1) / TAIL_N);
        ctx.beginPath();
        ctx.moveTo(T[i * 2 - 2], T[i * 2 - 1]);
        ctx.lineTo(T[i * 2], T[i * 2 + 1]);
        ctx.stroke();
      }
    } else {
      this.tailInit = false;
    }

    // ── confetti ──
    const conf = this.conf;
    if (conf.length) {
      const dt = Math.min(s.dt, 0.05);
      for (let i = conf.length - 1; i >= 0; i--) {
        const p = conf[i];
        p.life -= dt;
        if (p.life <= 0 || p.y > h + 30) { conf.splice(i, 1); continue; }
        p.vy += 900 * dt;
        p.vx *= 1 - 1.4 * dt;
        p.vy *= 1 - 0.6 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        const cs = Math.cos(p.rot);
        const sn = Math.sin(p.rot);
        const hw = p.size * (0.3 + 0.7 * Math.abs(Math.cos(p.rot * 1.7))) * 0.5;
        const hh = p.size * 0.32;
        ctx.globalAlpha = Math.min(1, p.life * 2.5);
        ctx.fillStyle = p.col;
        ctx.beginPath();
        ctx.moveTo(p.x + cs * hw - sn * hh, p.y + sn * hw + cs * hh);
        ctx.lineTo(p.x - cs * hw - sn * hh, p.y - sn * hw + cs * hh);
        ctx.lineTo(p.x - cs * hw + sn * hh, p.y - sn * hw - cs * hh);
        ctx.lineTo(p.x + cs * hw + sn * hh, p.y + sn * hw - cs * hh);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }
}
