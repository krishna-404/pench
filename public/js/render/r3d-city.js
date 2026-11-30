// Low-poly Ahmedabad pol skyline for the 3D renderer: a handful of instanced
// meshes (boxes, cylinders, spheres, window quads). The near row is built from
// the game's skyline so every anchor stands on a real rooftop.
import * as THREE from 'three';
import { CFG } from '../config.js';
import { mulberry32 } from '../host/util.js';

const HOUSE = ['#ecd0ac', '#dba87d', '#cf947b', '#e6bcb4', '#bccbdc', '#dcd3a4', '#cbb5d6', '#aac8b6', '#ead8b8', '#d49d6c', '#e8a9a0', '#9fc0d0'];
const MAX_BOX = 760;
const MAX_CYL = 160;
const MAX_SPH = 120;
const MAX_WIN = 2600;

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _yAxis = new THREE.Vector3(0, 1, 0);

export class City3D {
  /**
   * @param skyline  game.skyline
   * @param geo      { SC, R, LEAN }  flight-sheet constants shared with the renderer
   */
  constructor(skyline, geo) {
    this.skyline = skyline;
    this.geo = geo;
    this.group = new THREE.Group();

    const lam = (opts = {}) => new THREE.MeshLambertMaterial({ ...opts });
    this.boxes = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), lam(), MAX_BOX);
    this.cyls = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.5, 0.5, 1, 8), lam(), MAX_CYL);
    this.sphs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.5, 8, 5), lam(), MAX_SPH);
    this.winMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: true });
    this.wins = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), this.winMat, MAX_WIN);
    for (const m of [this.boxes, this.cyls, this.sphs, this.wins]) {
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      this.group.add(m);
    }
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), lam({ color: '#6a5670' }));
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = -0.01;
    this.group.add(this.ground);
    this.W = 0;
  }

  /** Place a point on the cylinder `D` units behind (+) / in front of (-) the flight sheet. */
  _arc(xSim, D, out) {
    const { SC, R } = this.geo;
    const th = ((xSim - this.W / 2) * SC) / R;
    out.x = (R + D) * Math.sin(th);
    out.z = R - (R + D) * Math.cos(th);
    return th;
  }

  _box(n, xSim, D, yBase, w, h, d, color, zLean = 0) {
    if (n.b >= MAX_BOX) return;
    const th = this._arc(xSim, D, _p);
    _p.y = yBase + h / 2;
    _p.z -= zLean;
    _q.setFromAxisAngle(_yAxis, -th);
    _s.set(w, h, d);
    _m.compose(_p, _q, _s);
    this.boxes.setMatrixAt(n.b, _m);
    this.boxes.setColorAt(n.b, color);
    n.b++;
  }

  _cyl(n, xSim, D, yBase, r, h, color, zLean = 0) {
    if (n.c >= MAX_CYL) return;
    const th = this._arc(xSim, D, _p);
    _p.y = yBase + h / 2;
    _p.z -= zLean;
    _q.setFromAxisAngle(_yAxis, -th);
    _s.set(r * 2, h, r * 2);
    _m.compose(_p, _q, _s);
    this.cyls.setMatrixAt(n.c, _m);
    this.cyls.setColorAt(n.c, color);
    n.c++;
  }

  _sph(n, xSim, D, y, rx, ry, color, zLean = 0) {
    if (n.s >= MAX_SPH) return;
    const th = this._arc(xSim, D, _p);
    _p.y = y;
    _p.z -= zLean;
    _q.setFromAxisAngle(_yAxis, -th);
    _s.set(rx * 2, ry * 2, rx * 2);
    _m.compose(_p, _q, _s);
    this.sphs.setMatrixAt(n.s, _m);
    this.sphs.setColorAt(n.s, color);
    n.s++;
  }

  _win(n, xSim, D, y, w, h, lit, zLean = 0) {
    if (n.w >= MAX_WIN) return;
    const th = this._arc(xSim, D, _p);
    _p.y = y;
    _p.z -= zLean;
    _q.setFromAxisAngle(_yAxis, -th);
    _s.set(w, h, 1);
    _m.compose(_p, _q, _s);
    this.wins.setMatrixAt(n.w, _m);
    // instance colour scales the shared window colour: lit windows full, dark ones dim
    _c.setScalar(lit ? 1 : 0.16);
    this.wins.setColorAt(n.w, _c);
    n.w++;
  }

  /** (Re)build every instance for a sky of width W. Cheap: a few hundred matrices. */
  layout(W) {
    this.W = W;
    const { SC, LEAN } = this.geo;
    const n = { b: 0, c: 0, s: 0, w: 0 };
    const rnd = mulberry32(2026);
    const col = new THREE.Color();
    const trim = new THREE.Color();
    const dark = new THREE.Color('#3c2f48');
    const tankCol = new THREE.Color('#2e2a3a');
    const stone = new THREE.Color('#e9dcc4');
    const pick = () => col.set(HOUSE[(rnd() * HOUSE.length) | 0]).multiplyScalar(0.82 + rnd() * 0.3);

    // ── near row: the players' rooftops ──
    const DEPTH = 1.9;
    for (const b of this.skyline.buildings) {
      if (b.x1 < -0.32 || b.x0 > W + 0.32) continue;
      const xc = (b.x0 + b.x1) / 2;
      const w = (b.x1 - b.x0) * SC;
      const top = (1 - b.top) * SC;
      const lean = top * LEAN;           // roofs meet the leaning flight sheet at roof height
      col.set(HOUSE[b.i % HOUSE.length]).multiplyScalar(0.84 + b.shade * 0.3);
      trim.copy(col).lerp(stone, 0.55);
      if (b.gate) {
        // pol gateway: two piers, a lintel and twin chhatris
        const pw = w * 0.26;
        this._box(n, b.x0 + (b.x1 - b.x0) * 0.13, 0.25, 0, pw, top - 0.28, DEPTH * 0.7, col, lean);
        this._box(n, b.x0 + (b.x1 - b.x0) * 0.87, 0.25, 0, pw, top - 0.28, DEPTH * 0.7, col, lean);
        this._box(n, xc, 0.25, top - 0.3, w, 0.3, DEPTH * 0.7, trim, lean);
        for (const f of [0.16, 0.84]) {
          const gx = b.x0 + (b.x1 - b.x0) * f;
          this._cyl(n, gx, 0.25, top, 0.1, 0.22, stone, lean);
          this._sph(n, gx, 0.25, top + 0.22, 0.14, 0.12, stone, lean);
        }
      } else {
        this._box(n, xc, 0.25, 0, w - 0.02, top, DEPTH, col, lean);
        // parapet lip
        this._box(n, xc, 0.25, top - 0.02, w + 0.03, 0.07, DEPTH + 0.06, trim, lean);
      }
      if (b.stair && !b.gate) this._box(n, b.x0 + (b.x1 - b.x0) * (0.2 + b.stair * 0.5), 0.75, top, 0.26, 0.32, 0.4, trim, lean);
      if (b.tank && !b.gate) {
        const tx = b.x0 + (b.x1 - b.x0) * (0.2 + b.tank * 0.6);
        this._box(n, tx, 0.8, top, 0.2, 0.12, 0.2, dark, lean);
        this._cyl(n, tx, 0.8, top + 0.12, 0.12, 0.2, tankCol, lean);
      }
      if (b.dome && !b.gate) this._sph(n, xc, 0.6, top + 0.02, 0.24, 0.22, stone, lean);
      if (b.minaret) {
        this._cyl(n, xc, 0.7, top, 0.085, 1.5, stone, lean);
        this._cyl(n, xc, 0.7, top + 0.95, 0.14, 0.06, trim, lean);
        this._cyl(n, xc, 0.7, top + 0.45, 0.14, 0.06, trim, lean);
        this._sph(n, xc, 0.7, top + 1.56, 0.12, 0.16, stone, lean);
        this._cyl(n, xc, 0.7, top + 1.68, 0.012, 0.22, dark, lean);
      }
      // windows on the camera-facing wall
      const frontD = 0.25 - DEPTH / 2 - 0.012;
      for (const win of b.win) {
        const y = (1 - (win.y + win.h / 2)) * SC;
        if (y < 0.12) continue;
        if (b.gate && win.x > b.x0 + (b.x1 - b.x0) * 0.26 && win.x < b.x0 + (b.x1 - b.x0) * 0.74) continue;
        this._win(n, win.x, frontD, y, win.w * SC * 1.5, win.h * SC * 1.25, win.lit, lean);
      }
    }

    // ── a low front row for foreground depth (kept below the players' roofs) ──
    {
      let x = -0.5;
      while (x < W + 0.5) {
        const w = 0.07 + rnd() * 0.09;
        const h = 0.35 + rnd() * 0.5;
        pick();
        this._box(n, x + w / 2, -2.6 - rnd() * 0.4, 0, w * SC * 0.92, h, 1.8, col);
        if (rnd() < 0.3) this._cyl(n, x + w * 0.5, -2.7, h, 0.11, 0.18, tankCol);
        x += w + (rnd() < 0.15 ? 0.03 : 0.004);
      }
    }

    // ── back rows fading into the haze ──
    const rows = [
      { D: 2.5, h: [1.1, 2.3], w: [0.07, 0.13], dep: 2.0, win: 0.55 },
      { D: 5.2, h: [1.4, 3.1], w: [0.08, 0.15], dep: 2.4, win: 0.45 },
      { D: 8.6, h: [1.6, 3.9], w: [0.09, 0.17], dep: 3.0, win: 0.35 },
      { D: 13, h: [1.8, 4.6], w: [0.1, 0.2], dep: 3.6, win: 0.25 },
      { D: 19, h: [2, 5.6], w: [0.12, 0.24], dep: 5, win: 0 },
      { D: 28, h: [2.4, 6.6], w: [0.15, 0.3], dep: 7, win: 0 },
    ];
    for (const r of rows) {
      let x = -0.75 - r.D * 0.03;
      const xEnd = W + 0.75 + r.D * 0.03;
      while (x < xEnd) {
        const w = r.w[0] + rnd() * (r.w[1] - r.w[0]);
        const h = r.h[0] + rnd() * (r.h[1] - r.h[0]);
        const xc = x + w / 2;
        const wW = w * SC * (1 + r.D / this.geo.R) * 0.94;
        pick();
        this._box(n, xc, r.D, 0, wW, h, r.dep, col);
        const roll = rnd();
        if (roll < 0.1) {
          this._sph(n, xc, r.D, h, wW * 0.3, wW * 0.26, stone);
        } else if (roll < 0.17) {
          this._cyl(n, xc, r.D, h, 0.1, 1.3 + rnd(), stone);
          this._sph(n, xc, r.D, h + 1.35 + rnd() * 0.6, 0.15, 0.2, stone);
        } else if (roll < 0.4) {
          this._cyl(n, x + w * (0.25 + rnd() * 0.5), r.D, h, 0.13, 0.22, tankCol);
        } else if (roll < 0.55) {
          trim.copy(col).lerp(stone, 0.5);
          this._box(n, x + w * (0.3 + rnd() * 0.4), r.D, h, 0.3, 0.36, 0.5, trim);
        }
        if (r.win > 0) {
          const cols = Math.max(1, Math.floor(wW / 0.34));
          const rws = Math.max(1, Math.floor(h / 0.42));
          for (let j = 0; j < rws; j++) {
            for (let i = 0; i < cols; i++) {
              if (rnd() > r.win) continue;
              const wx = x + ((i + 0.5) / cols) * w;
              this._win(n, wx, r.D - r.dep / 2 - 0.015, h - 0.3 - j * 0.42, 0.13, 0.19, rnd() < 0.5);
            }
          }
        }
        x += w + (rnd() < 0.12 ? 0.02 : 0.003);
      }
    }

    this.boxes.count = n.b;
    this.cyls.count = n.c;
    this.sphs.count = n.s;
    this.wins.count = n.w;
    for (const m of [this.boxes, this.cyls, this.sphs, this.wins]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    this.counts = n;
    void CFG;
  }
}
