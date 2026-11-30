// Pooled 3D particles (sparks, rings, fireworks) drawn as one additive Points cloud.
import * as THREE from 'three';

export class Parts3D {
  constructor(max, material) {
    this.max = max;
    this.n = 0;
    this.px = new Float32Array(max * 3);
    this.v = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.base = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.size0 = new Float32Array(max);
    this.life = new Float32Array(max);
    this.span = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);

    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.px, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos);
    g.setAttribute('aColor', this.aCol);
    g.setAttribute('aSize', this.aSize);
    g.setDrawRange(0, 0);
    this.points = new THREE.Points(g, material);
    this.points.frustumCulled = false;
  }

  /** c = THREE.Color (linear). */
  spawn(x, y, z, vx, vy, vz, life, size, c, grav = 0, drag = 1.6) {
    let i = this.n;
    if (i >= this.max) i = (Math.random() * this.max) | 0;
    else this.n++;
    const j = i * 3;
    this.px[j] = x; this.px[j + 1] = y; this.px[j + 2] = z;
    this.v[j] = vx; this.v[j + 1] = vy; this.v[j + 2] = vz;
    this.base[j] = c.r; this.base[j + 1] = c.g; this.base[j + 2] = c.b;
    this.size0[i] = size;
    this.life[i] = life;
    this.span[i] = life;
    this.grav[i] = grav;
    this.drag[i] = drag;
  }

  update(dt) {
    let n = this.n;
    const { px, v, col, base, size, size0, life, span, grav, drag } = this;
    for (let i = 0; i < n; i++) {
      const l = life[i] - dt;
      if (l <= 0) {
        n--;
        if (i !== n) {
          const a = i * 3;
          const b = n * 3;
          px[a] = px[b]; px[a + 1] = px[b + 1]; px[a + 2] = px[b + 2];
          v[a] = v[b]; v[a + 1] = v[b + 1]; v[a + 2] = v[b + 2];
          base[a] = base[b]; base[a + 1] = base[b + 1]; base[a + 2] = base[b + 2];
          size0[i] = size0[n]; life[i] = life[n]; span[i] = span[n]; grav[i] = grav[n]; drag[i] = drag[n];
        }
        i--;
        continue;
      }
      life[i] = l;
      const j = i * 3;
      const d = Math.max(0, 1 - drag[i] * dt);
      v[j] *= d; v[j + 1] = v[j + 1] * d - grav[i] * dt; v[j + 2] *= d;
      px[j] += v[j] * dt; px[j + 1] += v[j + 1] * dt; px[j + 2] += v[j + 2] * dt;
      const k = l / span[i];
      const c = i * 4;
      col[c] = base[j]; col[c + 1] = base[j + 1]; col[c + 2] = base[j + 2];
      col[c + 3] = Math.min(1, k * 1.8);
      size[i] = size0[i] * (0.45 + 0.55 * k);
    }
    this.n = n;
    this.points.geometry.setDrawRange(0, n);
    if (n) {
      this.aPos.needsUpdate = true;
      this.aCol.needsUpdate = true;
      this.aSize.needsUpdate = true;
    }
  }
}
