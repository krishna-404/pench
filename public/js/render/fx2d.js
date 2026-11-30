// Pooled particles and ambient effects for the 2D renderer.
// Positions and sizes are in world units (screen height = 1).
import { CFG } from '../config.js';
import { TAU, rand } from '../host/util.js';

export const P_SPARK = 0;   // additive streak
export const P_PAPER = 1;   // torn paper fragment, tumbling
export const P_STAR = 2;    // additive glowing dot with a short tail (fireworks)
export const P_DUST = 3;    // ambient drifting speck
export const P_RING = 4;    // expanding shockwave ring
export const P_PUFF = 5;    // soft additive puff

export class Particles {
  constructor(max = CFG.MAX_PARTICLES) {
    this.max = max;
    this.n = 0;
    this.type = new Uint8Array(max);
    this.x = new Float32Array(max);
    this.y = new Float32Array(max);
    this.vx = new Float32Array(max);
    this.vy = new Float32Array(max);
    this.life = new Float32Array(max);
    this.span = new Float32Array(max);
    this.size = new Float32Array(max);
    this.rot = new Float32Array(max);
    this.vr = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.col = new Array(max).fill('#fff');
  }

  spawn(type, x, y, vx, vy, life, size, color, grav = 0) {
    let i = this.n;
    if (i >= this.max) {
      // pool full: recycle a random slot so new moments always show something
      i = (Math.random() * this.max) | 0;
    } else {
      this.n++;
    }
    this.type[i] = type;
    this.x[i] = x;
    this.y[i] = y;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.life[i] = life;
    this.span[i] = life;
    this.size[i] = size;
    this.rot[i] = Math.random() * TAU;
    this.vr[i] = rand(-9, 9);
    this.grav[i] = grav;
    this.col[i] = color;
  }

  /** Radial burst helper. */
  burst(type, x, y, count, speed, life, size, colors, grav = 0.5, spread = TAU, dir = 0) {
    for (let i = 0; i < count; i++) {
      const a = dir + (Math.random() - 0.5) * spread;
      const s = speed * (0.25 + Math.random() * 0.85);
      const c = Array.isArray(colors) ? colors[(Math.random() * colors.length) | 0] : colors;
      this.spawn(type, x, y, Math.cos(a) * s, Math.sin(a) * s, life * (0.5 + Math.random() * 0.7), size * (0.6 + Math.random() * 0.8), c, grav);
    }
  }

  update(dt, windX = 0) {
    if (!(dt > 0)) return;
    let n = this.n;
    for (let i = 0; i < n; i++) {
      const life = this.life[i] - dt;
      if (life <= 0) {
        // swap-remove
        n--;
        if (i !== n) {
          this.type[i] = this.type[n]; this.x[i] = this.x[n]; this.y[i] = this.y[n];
          this.vx[i] = this.vx[n]; this.vy[i] = this.vy[n]; this.life[i] = this.life[n];
          this.span[i] = this.span[n]; this.size[i] = this.size[n]; this.rot[i] = this.rot[n];
          this.vr[i] = this.vr[n]; this.grav[i] = this.grav[n]; this.col[i] = this.col[n];
        }
        i--;
        continue;
      }
      this.life[i] = life;
      const t = this.type[i];
      if (t === P_RING) continue;
      this.vy[i] += this.grav[i] * dt;
      if (t === P_PAPER) {
        // paper flutters: drag plus a sideways wobble
        this.vx[i] += (windX * 0.6 - this.vx[i] * 1.6) * dt + Math.sin(this.rot[i] * 1.3) * 0.5 * dt;
        this.vy[i] -= this.vy[i] * 1.8 * dt;
        this.rot[i] += this.vr[i] * dt;
      } else if (t === P_DUST) {
        this.vx[i] += (windX * 0.3 - this.vx[i]) * dt;
      } else {
        const d = 1 - 1.6 * dt;
        this.vx[i] *= d;
        this.vy[i] *= d;
      }
      this.x[i] += this.vx[i] * dt;
      this.y[i] += this.vy[i] * dt;
    }
    this.n = n;
  }

  /**
   * Draw under a world-unit transform. `u` = world units per CSS pixel.
   * `brightOnly` draws just the additive types (for the bloom buffer).
   */
  draw(ctx, u, brightOnly = false) {
    const n = this.n;
    if (!n) return;
    // pass 1: solid paper
    if (!brightOnly) {
      ctx.globalCompositeOperation = 'source-over';
      for (let i = 0; i < n; i++) {
        if (this.type[i] !== P_PAPER) continue;
        const k = this.life[i] / this.span[i];
        const s = this.size[i];
        const c = Math.cos(this.rot[i]);
        const sn = Math.sin(this.rot[i]);
        const w = s * (0.35 + 0.65 * Math.abs(Math.cos(this.rot[i] * 2.3))); // fake 3D tumble
        ctx.globalAlpha = k < 0.25 ? k * 4 : 1;
        ctx.fillStyle = this.col[i];
        ctx.beginPath();
        ctx.moveTo(this.x[i] + c * w, this.y[i] + sn * w);
        ctx.lineTo(this.x[i] - sn * s * 0.6, this.y[i] + c * s * 0.6);
        ctx.lineTo(this.x[i] - c * w, this.y[i] - sn * w);
        ctx.lineTo(this.x[i] + sn * s * 0.5, this.y[i] - c * s * 0.5);
        ctx.fill();
      }
    }
    // pass 2: additive light
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (let i = 0; i < n; i++) {
      const t = this.type[i];
      if (t === P_PAPER) continue;
      const k = Math.min(1, this.life[i] / this.span[i]);
      const x = this.x[i];
      const y = this.y[i];
      if (t === P_SPARK || t === P_STAR) {
        const len = t === P_SPARK ? 0.045 : 0.07;
        ctx.globalAlpha = Math.min(1, k * 1.6);
        ctx.strokeStyle = this.col[i];
        ctx.lineWidth = this.size[i] * (0.4 + k * 0.6);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - this.vx[i] * len, y - this.vy[i] * len);
        ctx.stroke();
      } else if (t === P_RING) {
        const p = 1 - k;
        ctx.globalAlpha = k * 0.9;
        ctx.strokeStyle = this.col[i];
        ctx.lineWidth = Math.max(u, this.size[i] * 0.045 * k + u);
        ctx.beginPath();
        ctx.arc(x, y, this.size[i] * (0.12 + 0.88 * (1 - (1 - p) * (1 - p))), 0, TAU);
        ctx.stroke();
      } else if (t === P_DUST) {
        ctx.globalAlpha = 0.5 * Math.sin(k * Math.PI);
        ctx.fillStyle = this.col[i];
        const s = this.size[i];
        ctx.fillRect(x - s / 2, y - s / 2, s, s);
      } else {
        // puff
        ctx.globalAlpha = k * 0.5;
        ctx.fillStyle = this.col[i];
        ctx.beginPath();
        ctx.arc(x, y, this.size[i] * (1.6 - k), 0, TAU);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }
}

/** Rain streaks for AANDHI — one path, one stroke. */
export class Rain {
  constructor(count = 260) {
    this.n = count;
    this.x = new Float32Array(count);
    this.y = new Float32Array(count);
    this.s = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      this.x[i] = Math.random();
      this.y[i] = Math.random();
      this.s[i] = 0.6 + Math.random() * 0.8;
    }
  }

  /** Screen-space draw: (w, h) in device px. */
  draw(ctx, w, h, dt, windX, amount) {
    if (amount <= 0.01) return;
    const slant = windX * 0.55;
    const n = Math.round(this.n * Math.min(1, amount));
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const sp = this.s[i];
      this.y[i] += dt * 2.3 * sp;
      this.x[i] += dt * slant * sp;
      if (this.y[i] > 1.05) { this.y[i] = -0.05; this.x[i] = Math.random() * 1.4 - 0.2; }
      const x = this.x[i] * w;
      const y = this.y[i] * h;
      const len = h * 0.045 * sp;
      ctx.moveTo(x, y);
      ctx.lineTo(x - slant * len * 0.6, y - len);
    }
    ctx.strokeStyle = `rgba(200,225,255,${(0.28 * amount).toFixed(3)})`;
    ctx.lineWidth = Math.max(1, h / 900);
    ctx.stroke();
  }
}
