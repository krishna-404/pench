// Three.js renderer — the same game state as the 2D renderer, drawn cinematically.
// It only READS the game: the sim stays on its flat x/y plane and this file maps
// that plane onto a gently curved, slightly leaning "flight sheet" in 3D.
//
// Interface (see host/main.js): attach(game) · resize(w,h,dpr) · render(game, view, dt)
//   project(x,y) → {x,y,s} · setQuality(q) · quality · active · fireworks(n) · parts.n
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { CFG } from '../config.js';
import { clamp, damp, rand, TAU, mulberry32 } from '../host/util.js';
import { effGrade } from '../host/pench.js';
import { STRING_PTS } from '../host/physics.js';
import { makeLabel, makeCrown, makeCloud } from './art2d.js';
import { City3D } from './r3d-city.js';
import { Parts3D } from './r3d-fx.js';
import * as SH from './r3d-shaders.js';

// ── 3D-only look constants (gameplay numbers stay in config.js) ──
const SC = 10;            // world units per sim unit (sky height = 10)
const SHEET_R = 34;       // radius of the cylinder the flight sheet is cut from
const LEAN = 0.14;        // the sheet leans away from the camera with height
const FOV = 40;
const PITCH = 0.3;        // kites tip back so their faces look down at the crowd
const MAX_KITES = 200;    // players + bots + fallers + replay ghosts + golden kite
const MAX_SEGS = 2600;    // string segments (8 per kite) + tethers, ring, streaks
const MAX_PARTS = 1600;
const N_CLOUDS = 18;
const N_BIRDS = 40;
const GOLD = new THREE.Color('#ffcf3a');
const WHITE = new THREE.Color('#ffffff');

// Lighting per act palette. Sky colours come from CFG.palettes.
const LOOK = {
  LOBBY: { sun: '#ffd2a0', sunI: 1.7, hs: '#cfd0ff', hg: '#8a5a78', hemiI: 1.15, dir: [-0.55, 0.7, 0.65], fog: [34, 125], bloom: 0, thresh: 0.9, lit: 0.3, cloud: 0.9 },
  SAVAR: { sun: '#fff0d8', sunI: 1.8, hs: '#d6ecff', hg: '#b89a90', hemiI: 1.25, dir: [-0.6, 0.75, 0.6], fog: [36, 135], bloom: 0, thresh: 0.9, lit: 0.12, cloud: 0.92 },
  PENCH: { sun: '#ffb054', sunI: 2.2, hs: '#a6e6dc', hg: '#b0603f', hemiI: 0.95, dir: [0.65, 0.5, 0.6], fog: [32, 120], bloom: 0, thresh: 0.9, lit: 0.25, cloud: 0.9 },
  AANDHI: { sun: '#9aa6e0', sunI: 0.6, hs: '#6a5a96', hg: '#245a60', hemiI: 0.62, dir: [0.3, 0.8, 0.5], fog: [14, 72], bloom: 0.28, thresh: 0.86, lit: 0.85, cloud: 0.97 },
  RAAT: { sun: '#8c96ff', sunI: 0.5, hs: '#343a8c', hg: '#1c1244', hemiI: 0.62, dir: [-0.4, 0.8, 0.5], fog: [20, 92], bloom: 0.5, thresh: 0.84, lit: 1, cloud: 0.8 },
};

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v4 = new THREE.Vector4();
const _P = new THREE.Vector3();
const _T = new THREE.Vector3();
const _U = new THREE.Vector3(0, 1, -LEAN).normalize();
const _N = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qs = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _c = new THREE.Color();
const _Y = new THREE.Vector3(0, 1, 0);
const _pts = new Float32Array(STRING_PTS * 3);
const _p2 = { x: 0, y: 0 };
const _cols2 = [null, null];
const FESTIVE = ['#ff5a3c', '#ffcf33', '#2ec4b6', '#ff3d81', '#7b5cff', '#3ddc84', '#ffffff'].map((h) => new THREE.Color(h));

export class Renderer3D {
  constructor(container) {
    this.el = container;
    this.active = false;
    this.quality = CFG.quality;
    this.game = null;
    this.t = 0;
    this.w = 1; this.h = 1; this.pr = 1; this.W = 16 / 9;
    this.parts = { n: 0 };               // debug overlay reads parts.n

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    renderer.setClearColor(0x0b1026, 1);
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.info.autoReset = false;      // we reset once per frame so info covers bloom + PiP passes
    this.renderer = renderer;
    container.appendChild(renderer.domElement);
    this.lc = document.createElement('canvas');   // screen-space labels, crowns, rings
    this.lc.style.pointerEvents = 'none';
    container.appendChild(this.lc);
    this.lx = this.lc.getContext('2d');

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.1, 900);
    this.pipCam = new THREE.PerspectiveCamera(32, 1.6, 0.1, 900);
    this.fitCam = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.1, 900);
    this.vp = new THREE.Matrix4();
    this.camPos = new THREE.Vector3(0, 4.4, 15);
    this.camLook = new THREE.Vector3(0, 5.2, 0);
    this.wantPos = new THREE.Vector3();
    this.wantLook = new THREE.Vector3();
    this.wide = { d: 15, camY: 4.4, lookY: 5.3, lookZ: -LEAN * SC * 0.5 };
    this.camInit = false;
    this.shake = 0;
    this.punch = 0;
    this.moment = null;                  // { t, dur } — Raja fall orbit

    this.vis = new Map();                // per-kite cosmetic state
    this.labels = new Map();             // label sprite cache
    this.lab = [];                       // projected kites this frame
    this.nLab = 0;
    this.fw = [];                        // queued firework bursts
    this.bolt = null;
    this.flash = 0;
    this.lanternAmt = 0;
    this.palKey = '';
    this.look = null;                    // current (blended) look
    this.goal = null;

    this._initSky();
    this._initLights();
    this._initAmbient();
    this._initKites();
    this._initStrings();
    this._initExtras();

    this.fx = new Parts3D(MAX_PARTS, SH.makePointsMaterial());
    this.fx.points.renderOrder = 9;
    this.scene.add(this.fx.points);

    // bloom chain (only used at night / in the storm, and only at quality 3)
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.7, 0.55, 0.6);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    if (typeof window !== 'undefined') window.r3d = this;   // console tuning, like window.r2d
  }

  // ───────────────────────── scene setup ─────────────────────────

  _initSky() {
    this.skyMat = SH.makeSkyMaterial();
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), this.skyMat);
    this.sky.renderOrder = -100;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
    this.scene.fog = new THREE.Fog(0xffffff, 30, 120);
  }

  _initLights() {
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
    this.sun = new THREE.DirectionalLight(0xffffff, 1.5);
    this.scene.add(this.hemi, this.sun);
  }

  _initAmbient() {
    // clouds: instanced planes far behind the flight sheet
    const tex = SH.canvasTexture(makeCloud(512, 215, '#ffffff', 77));
    this.cloudMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, opacity: 0.9, side: THREE.DoubleSide });
    this.clouds = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 0.42), this.cloudMat, N_CLOUDS);
    this.clouds.frustumCulled = false;
    this.clouds.renderOrder = 1;
    this.scene.add(this.clouds);
    const rnd = mulberry32(808);
    this.cloudData = [];
    for (let i = 0; i < N_CLOUDS; i++) {
      this.cloudData.push({
        x: (rnd() - 0.5) * 150, y: 7 + rnd() * 26, z: -42 - rnd() * 40, w: 16 + rnd() * 22, sp: 0.25 + rnd() * 0.5, flip: rnd() < 0.5 ? -1 : 1,
      });
    }

    // tukkal lanterns: one Points cloud animated in the vertex shader
    const n = Math.round(CFG.LANTERNS * 1.5);
    const pos = new Float32Array(n * 3);
    const seed = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (rnd() - 0.5) * 64;
      pos[i * 3 + 1] = rnd() * 17;
      pos[i * 3 + 2] = -30 + rnd() * 28.5;
      seed[i * 3] = 0.25 + rnd() * 0.45;
      seed[i * 3 + 1] = rnd() * TAU;
      seed[i * 3 + 2] = 0.34 + rnd() * 0.3;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
    this.lanternMat = SH.makeLanternMaterial();
    this.lanterns = new THREE.Points(g, this.lanternMat);
    this.lanterns.frustumCulled = false;
    this.lanterns.renderOrder = 2;
    this.lanterns.visible = false;
    this.lanternN = n;
    this.scene.add(this.lanterns);
  }

  _initKites() {
    const g = SH.makeKiteGeometry(4);
    const inst = (size) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX_KITES * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.kColor = inst(3);
    this.kAccent = inst(3);
    this.kParams = inst(4);
    g.setAttribute('aColor', this.kColor);
    g.setAttribute('aAccent', this.kAccent);
    g.setAttribute('aParams', this.kParams);
    this.kiteMat = SH.makeKiteMaterial();
    this.kites = new THREE.InstancedMesh(g, this.kiteMat, MAX_KITES);
    this.kites.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.kites.frustumCulled = false;
    this.kites.renderOrder = 6;
    this.kites.count = 0;
    this.scene.add(this.kites);

    const tg = SH.makeTailGeometry(8);
    this.tTail = inst(4);
    this.tPhase = inst(1);
    tg.setAttribute('aTail', this.tTail);
    tg.setAttribute('aPhase', this.tPhase);
    this.tailMat = SH.makeTailMaterial();
    this.tails = new THREE.InstancedMesh(tg, this.tailMat, MAX_KITES);
    this.tails.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.tails.frustumCulled = false;
    this.tails.renderOrder = 5;
    this.tails.count = 0;
    this.scene.add(this.tails);

    // rooftop figures: a kurta in the player's colour and a dark head
    this.bodies = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.32, 0.5, 1, 6), new THREE.MeshLambertMaterial(), MAX_KITES);
    this.heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.5, 6, 4), new THREE.MeshLambertMaterial({ color: '#2a1f33' }), MAX_KITES);
    for (const m of [this.bodies, this.heads]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.count = 0;
      this.scene.add(m);
    }
  }

  _initStrings() {
    this.lineGeo = SH.makeLineGeometry(MAX_SEGS);
    this.lineMat = SH.makeLineMaterial();
    this.lines = new THREE.Mesh(this.lineGeo, this.lineMat);
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 4;
    this.scene.add(this.lines);
    this.sA = this.lineGeo.getAttribute('aA');
    this.sB = this.lineGeo.getAttribute('aB');
    this.sCol = this.lineGeo.getAttribute('aCol');
    this.sMeta = this.lineGeo.getAttribute('aMeta');
    this.nSeg = 0;
  }

  _initExtras() {
    const glow = SH.canvasTexture(SH.glowCanvas(128, [[0, 'rgba(255,225,140,1)'], [0.25, 'rgba(255,207,58,0.55)'], [0.6, 'rgba(255,190,40,0.12)'], [1, 'rgba(255,180,30,0)']]));
    const sm = () => new THREE.SpriteMaterial({ map: glow, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true });
    this.rajaGlow = new THREE.Sprite(sm());
    this.goldGlow = new THREE.Sprite(sm());
    this.rajaGlow.renderOrder = this.goldGlow.renderOrder = 3;
    this.rajaGlow.visible = this.goldGlow.visible = false;
    // god-ray on the Raja
    this.beam = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
      map: SH.canvasTexture(SH.beamCanvas()), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide,
    }));
    this.beam.renderOrder = 3;
    this.beam.visible = false;
    // gust wall band
    this.band = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
      map: SH.canvasTexture(SH.bandCanvas()), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide,
    }));
    this.band.renderOrder = 3;
    this.band.visible = false;
    this.scene.add(this.rajaGlow, this.goldGlow, this.beam, this.band);

    // pigeons: two wing triangles and a body; flapping = scaling local Y
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.Float32BufferAttribute([
      0.35, 0, 0, -0.35, 0, 0, -0.1, 1, -1.0,
      0.35, 0, 0, -0.35, 0, 0, -0.1, 1, 1.0,
      0.75, 0.08, 0, -0.6, 0.16, 0.14, -0.6, 0.16, -0.14,
      0.75, 0.08, 0, -0.6, -0.12, 0.0, -0.6, 0.16, 0.14,
    ], 3));
    this.birds = new THREE.InstancedMesh(bg, new THREE.MeshBasicMaterial({ color: '#17102e', side: THREE.DoubleSide, fog: false }), N_BIRDS);
    this.birds.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.birds.frustumCulled = false;
    this.birds.count = 0;
    this.birds.renderOrder = 7;
    this.scene.add(this.birds);

    this.streaks = [];
    const rnd = mulberry32(31);
    for (let i = 0; i < 40; i++) this.streaks.push({ x: rnd(), y: rnd(), sp: 0.6 + rnd() * 0.7, len: 0.05 + rnd() * 0.09 });
  }

  attach(game) {
    this.game = game;
    this.city = new City3D(game.skyline, { SC, R: SHEET_R, LEAN });
    this.scene.add(this.city.group);
    this.W = game.W;
    this.city.layout(this.W);
    this._fitWide();
    const b = game.bus;
    const on = (type, fn) => b.on(type, (e) => { if (this.active) fn(e); });
    on('cut', (e) => this._onCut(e));
    on('lapet', (e) => this._burst(e.k.x, e.k.y, [WHITE, this._vis(e.k).col], 22, 4.5, 0.5, 0.16));
    on('spawn', (k) => this._ring(k.x, k.y, 2.4, this._vis(k).lite, 12, 0.25, 0.1));
    on('tug', (k) => { if (this.quality >= 2) this._burst(k.x, k.y, [WHITE, this._vis(k).lite], 5, 2.2, 0.25, 0.1); });
    on('rajaHit', (e) => {
      this._ring(e.k.x, e.k.y, 9, GOLD, 56, 0.7);
      this._burst(e.k.x, e.k.y, [GOLD, WHITE], 60, 9, 0.7, 0.2);
      this.shake = Math.max(this.shake, 0.22);
    });
    on('garjana', (e) => {
      for (let i = 0; i < 3; i++) this._ring(e.k.x, e.k.y, 8 + i * 4, i ? GOLD : WHITE, 64, 0.6 + i * 0.15);
      this.shake = Math.max(this.shake, 0.3);
    });
    on('rajaCrowned', (e) => this._ring(e.k.x, e.k.y, 7, GOLD, 60, 0.9));
    on('rajaFall', (e) => {
      this._burst(e.x, e.y, [GOLD, WHITE, FESTIVE[0]], 110, 11, 1.1, 0.24);
      this.fireworks(6);
      this.shake = Math.max(this.shake, 0.35);
      this.moment = { t: 0, dur: CFG.raja.FALL_SLOWMO_TIME + 1.4, x: e.x, y: e.y };
    });
    on('lightning', (e) => this._onLightning(e));
    on('fireworks', (e) => this.fireworks((e && e.n) || 5));
    on('golden', (e) => this._burst(e.x, e.y, [GOLD, WHITE], 50, 7, 0.8, 0.2));
    b.on('remove', (k) => this.vis.delete(k.id));
  }

  resize(w, h, dpr) {
    this.w = w; this.h = h;
    this.dpr = dpr || 1;
    this.pr = this.quality <= 1 ? 1 : Math.min(this.dpr, CFG.DPR_MAX_3D);
    const r = this.renderer;
    r.setPixelRatio(this.pr);
    r.setSize(w, h);
    this.composer.setPixelRatio(this.pr);
    this.composer.setSize(w, h);
    this.lc.width = Math.round(w * this.pr);
    this.lc.height = Math.round(h * this.pr);
    this.lc.style.width = `${w}px`;
    this.lc.style.height = `${h}px`;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.labels.clear();
    this._crown = null;
    const W = clamp(w / h, CFG.MIN_ASPECT, CFG.MAX_ASPECT);
    if (this.city && Math.abs(W - this.W) > 1e-4) {
      this.W = W;
      this.city.layout(W);
    }
    this._fitWide();
    this._uniformsForViewport(w * this.pr, h * this.pr, this.camera);
  }

  setQuality(q) {
    q = clamp(Math.round(q), 1, 3);
    if (q === this.quality) return;
    const prWas = this.pr;
    this.quality = q;
    this.pr = q <= 1 ? 1 : Math.min(this.dpr || 1, CFG.DPR_MAX_3D);
    if (this.pr !== prWas) this.resize(this.w, this.h, this.dpr);
  }

  _uniformsForViewport(pw, ph, cam) {
    this.lineMat.uniforms.uRes.value.set(pw, ph);
    this.lineMat.uniforms.uPx.value = this.pr;
    const scale = ph / (2 * Math.tan((cam.fov * Math.PI) / 360));
    this.fx.points.material.uniforms.uScale.value = scale;
    this.lanternMat.uniforms.uScale.value = scale;
  }

  // ───────────────────────── mapping ─────────────────────────

  /** Sim (x, y) → world. Returns the sheet angle at x. */
  _s2w(x, y, out, D = 0) {
    const th = ((x - this.W / 2) * SC) / SHEET_R;
    const yy = (1 - y) * SC;
    out.x = (SHEET_R + D) * Math.sin(th);
    out.y = yy;
    out.z = SHEET_R - (SHEET_R + D) * Math.cos(th) - yy * LEAN;
    return th;
  }

  /** Tangent (along +x) and normal (toward the camera) of the sheet at angle th. */
  _frame(th) {
    const c = Math.cos(th);
    const s = Math.sin(th);
    _T.set(c, 0, s);
    _N.set(-s, c * LEAN, c).normalize();
  }

  /** World → CSS px for DOM pop-ups. `s` = CSS px per sim unit at that point. */
  project(x, y) {
    this._s2w(x, y, _v);
    _v4.set(_v.x, _v.y, _v.z, 1).applyMatrix4(this.vp);
    if (_v4.w < 0.05) return { x: -9999, y: -9999, s: 0 };
    return {
      x: (_v4.x / _v4.w * 0.5 + 0.5) * this.w,
      y: (-_v4.y / _v4.w * 0.5 + 0.5) * this.h,
      s: (SC * this.camera.projectionMatrix.elements[5] * this.h * 0.5) / _v4.w,
    };
  }

  /** Allocation-free projection for the overlay: fills out.x / out.y (CSS px); false if behind the camera. */
  _proj(x, y, out) {
    this._s2w(x, y, _v);
    _v4.set(_v.x, _v.y, _v.z, 1).applyMatrix4(this.vp);
    if (_v4.w < 0.05) return false;
    out.x = (_v4.x / _v4.w * 0.5 + 0.5) * this.w;
    out.y = (-_v4.y / _v4.w * 0.5 + 0.5) * this.h;
    return true;
  }

  /** Find the wide shot that frames the whole sky for this aspect. */
  _fitWide() {
    const cam = this.fitCam;
    cam.aspect = this.w / this.h;
    cam.updateProjectionMatrix();
    const W = this.W;
    const wd = this.wide;
    const FX = [0, 0.25, 0.5, 0.75, 1];
    const topMax = () => {
      // highest point of the sky's top edge on screen (the curved-in corners win)
      let m = -9;
      for (const fx of FX) {
        this._s2w(W * fx, 0, _v);
        _v.project(cam);
        if (_v.y > m) m = _v.y;
      }
      return m;
    };
    const fits = (d) => {
      cam.position.set(0, wd.camY, d);
      // aim so the top of the sky sits just under the top edge
      let lo = 0;
      let hi = SC * 2;
      for (let i = 0; i < 18; i++) {
        const mid = (lo + hi) / 2;
        cam.lookAt(0, mid, wd.lookZ);
        cam.updateMatrixWorld();
        if (topMax() > 0.965) lo = mid; else hi = mid;
      }
      wd.lookY = (lo + hi) / 2;
      cam.lookAt(0, wd.lookY, wd.lookZ);
      cam.updateMatrixWorld();
      for (const fx of FX) {
        // sides, plus the rooftops and their figures at the bottom
        for (const fy of [0, 0.5, 0.93]) {
          this._s2w(W * fx, fy, _v);
          _v.project(cam);
          if (Math.abs(_v.x) > 0.985 || _v.y < -0.985) return false;
        }
      }
      return true;
    };
    let lo = 6;
    let hi = 70;
    for (let i = 0; i < 22; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) hi = mid; else lo = mid;
    }
    fits(hi);
    wd.d = hi;
    this.lineMat.uniforms.uRef.value = hi;
  }

  // ───────────────────────── palette / lighting ─────────────────────────

  _palKey(g) {
    if (g.phase === 'lobby') return 'LOBBY';
    if (g.phase === 'podium') return 'RAAT';
    const a = g.actCfg;
    return a ? a.key : 'SAVAR';
  }

  _makeLook(key) {
    const p = CFG.palettes[key];
    const L = LOOK[key];
    const az = (p.sunPos[0] - 0.5) * 1.15;
    const el = (0.62 - p.sunPos[1]) * 0.75 + 0.06;
    return {
      top: new THREE.Color(p.sky[0]), mid: new THREE.Color(p.sky[1]), bot: new THREE.Color(p.sky[2]),
      sunCol: new THREE.Color(p.sun), glow: new THREE.Color(p.sunGlow),
      fog: new THREE.Color(p.sky[2]).lerp(new THREE.Color(p.haze), 0.5),
      sunLight: new THREE.Color(L.sun), hs: new THREE.Color(L.hs), hg: new THREE.Color(L.hg),
      cloud: new THREE.Color(p.cloud),
      win: new THREE.Color('#33264a').lerp(new THREE.Color(p.window).multiplyScalar(1.0 + L.lit * 0.7), L.lit),
      sunDir: new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize(),
      lightDir: new THREE.Vector3(...L.dir).normalize(),
      sunI: L.sunI, hemiI: L.hemiI, fogNear: L.fog[0], fogFar: L.fog[1], bloom: L.bloom, thresh: L.thresh,
      cloudOp: L.cloud, neon: p.neon, night: key === 'RAAT' ? 1 : 0, storm: key === 'AANDHI' ? 1 : 0,
    };
  }

  _palette(game, dt) {
    const key = this._palKey(game);
    if (key !== this.palKey) {
      this.palKey = key;
      this.goal = this._makeLook(key);
      if (!this.look) this.look = this._makeLook(key);
    }
    const L = this.look;
    const G = this.goal;
    const a = damp(1.7, dt);
    for (const k of ['top', 'mid', 'bot', 'sunCol', 'glow', 'fog', 'sunLight', 'hs', 'hg', 'cloud', 'win']) L[k].lerp(G[k], a);
    for (const k of ['sunI', 'hemiI', 'fogNear', 'fogFar', 'bloom', 'thresh', 'cloudOp', 'neon', 'night', 'storm']) L[k] += (G[k] - L[k]) * a;
    L.sunDir.lerp(G.sunDir, a).normalize();
    L.lightDir.lerp(G.lightDir, a).normalize();

    // lightning: a flickering white pulse over everything
    let fl = 0;
    if (this.bolt) {
      const bt = (this.bolt.t += dt);
      fl = bt < 0.06 ? 1 : bt < 0.14 ? 0.3 : bt < 0.2 ? 0.9 : Math.max(0, 1 - (bt - 0.2) / 0.5);
      if (bt > 0.7) this.bolt = null;
    }
    this.flash = fl;

    const u = this.skyMat.uniforms;
    u.uTop.value.copy(L.top);
    u.uMid.value.copy(L.mid);
    u.uBot.value.copy(L.bot);
    u.uSunCol.value.copy(L.sunCol);
    u.uGlowCol.value.copy(L.glow);
    u.uSunDir.value.copy(L.sunDir);
    u.uNight.value = L.night;
    u.uFlash.value = fl;
    u.uTime.value = this.t;
    this.scene.fog.color.copy(L.fog).lerp(WHITE, fl * 0.28);
    this.scene.fog.near = L.fogNear;
    this.scene.fog.far = L.fogFar;
    this.sun.color.copy(L.sunLight);
    this.sun.intensity = L.sunI + fl * 1.6;
    this.sun.position.copy(L.lightDir).multiplyScalar(60);
    this.hemi.color.copy(L.hs);
    this.hemi.groundColor.copy(L.hg);
    this.hemi.intensity = L.hemiI + fl * 1.4;
    this.cloudMat.color.copy(L.cloud).lerp(WHITE, fl * 0.6);
    this.cloudMat.opacity = L.cloudOp;
    this.city.winMat.color.copy(L.win);
    this.kiteMat.uniforms.uNeon.value = L.neon * 0.3;
    this.tailMat.uniforms.uNeon.value = L.neon;
    this.lineMat.uniforms.uNeon.value = L.neon;
    this.kiteMat.uniforms.uTime.value = this.t;
    this.tailMat.uniforms.uTime.value = this.t;
    this.lineMat.uniforms.uTime.value = this.t;
  }

  // ───────────────────────── cameras ─────────────────────────

  _camera(game, view, dt) {
    const t = this.t;
    const wd = this.wide;
    const wp = this.wantPos;
    const wl = this.wantLook;
    let rate = 2.2;
    let shot = view.shot;
    const tgt = view.target;
    if ((shot === 'follow' || shot === 'raja') && !tgt) shot = 'wide';

    // the Raja's fall: orbit the falling golden kite in slow motion
    if (this.moment) {
      const mo = this.moment;
      mo.t += dt;
      let f = null;
      for (const q of game.fallers) if (q.size > 1.4 && (!f || q.t < f.t)) f = q;
      if (f) { mo.x = f.x; mo.y = f.y; }
      if (mo.t > mo.dur) this.moment = null;
      else shot = 'moment';
    }

    switch (shot) {
      case 'moment': {
        const mo = this.moment;
        const th = this._s2w(mo.x, mo.y, _P);
        this._frame(th);
        const a = -1.1 + mo.t * 0.75;
        const r = 4.6;
        wp.copy(_P).addScaledVector(_N, Math.cos(a) * r).addScaledVector(_T, Math.sin(a) * r);
        wp.y = Math.max(2.2, wp.y - 0.4);
        wl.copy(_P);
        rate = 3.2;
        break;
      }
      case 'follow': {
        // behind and slightly below the kite (toward its flyer), looking up past it
        const th = this._s2w(tgt.x, tgt.y, _P);
        this._frame(th);
        this._s2w(tgt.ax, tgt.ay, _v);
        _v.sub(_P).normalize();
        wp.copy(_P).addScaledVector(_N, 5.4).addScaledVector(_v, 2.1).addScaledVector(_T, -clamp(tgt.vx, -0.6, 0.6) * 1.3);
        wp.y = Math.max(2.1, wp.y);
        wl.copy(_P).addScaledVector(_U, 0.9).addScaledVector(_N, -0.6);
        rate = 2.6;
        break;
      }
      case 'raja': {
        const th = this._s2w(tgt.x, tgt.y, _P);
        this._frame(th);
        let spread = 0;
        const at = game.raja ? game.raja.attackers : [];
        if (at.length) {
          _v2.set(0, 0, 0);
          for (const a of at) { this._s2w(a.x, a.y, _v); _v2.add(_v); spread = Math.max(spread, _v.distanceTo(_P)); }
          _v2.multiplyScalar(1 / at.length);
          _P.lerp(_v2, 0.3);
        }
        const r = clamp(6.2 + spread * 0.9, 6.2, 12.5);
        const a = Math.sin(t * 0.33) * 0.42;
        wp.copy(_P).addScaledVector(_N, Math.cos(a) * r).addScaledVector(_T, Math.sin(a) * r);
        wp.y = Math.max(2.2, wp.y - 1.3);
        wl.copy(_P).addScaledVector(_U, 0.3);
        break;
      }
      case 'pench':
      case 'replay': {
        // orbit the crossing point of the fight
        const th = this._s2w(view.focus.x, view.focus.y, _P);
        this._frame(th);
        const rp = shot === 'replay';
        const a = rp && view.replay ? (view.replay.p - 0.5) * 0.9 : Math.sin(t * 0.5) * 0.72;
        const r = rp ? 4.6 : 5.4;
        wp.copy(_P).addScaledVector(_N, Math.cos(a) * r).addScaledVector(_T, Math.sin(a) * r);
        wp.y = Math.max(2.1, wp.y - 0.7);
        wl.copy(_P);
        rate = 2.6;
        break;
      }
      case 'podium': {
        // slow 360° orbit high over the pol
        const a = t * (TAU / 38);
        const r = wd.d * 1.05;
        wl.set(0, 4.2, -1.5);
        wp.set(Math.sin(a) * r, 8.6 + Math.sin(t * 0.21) * 0.6, wl.z + Math.cos(a) * r);
        rate = 1.6;
        break;
      }
      default:
        // wide establishing shot with a slow drift
        wp.set(Math.sin(t * 0.11) * 0.7, wd.camY + Math.sin(t * 0.07) * 0.25, wd.d);
        wl.set(Math.sin(t * 0.11) * 0.2, wd.lookY, wd.lookZ);
        break;
    }

    if (!this.camInit) {
      this.camInit = true;
      this.camPos.copy(wp);
      this.camLook.copy(wl);
    }
    this.camPos.lerp(wp, damp(rate, dt));
    this.camLook.lerp(wl, damp(rate * 1.25, dt));

    const cam = this.camera;
    cam.position.copy(this.camPos);
    if (this.shake > 0.002) {
      cam.position.x += (Math.random() - 0.5) * this.shake;
      cam.position.y += (Math.random() - 0.5) * this.shake;
      this.shake *= Math.exp(-9 * dt);
    }
    if (this.punch > 0.002 || cam.fov !== FOV) {
      this.punch *= Math.exp(-7 * dt);
      cam.fov = this.punch > 0.002 ? FOV - this.punch * 3 : FOV;
      cam.updateProjectionMatrix();
    }
    cam.lookAt(this.camLook);
    cam.updateMatrixWorld();
    this.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.sky.position.copy(cam.position);
  }

  // ───────────────────────── per-kite state ─────────────────────────

  _vis(k) {
    let v = this.vis.get(k.id);
    if (!v) {
      v = { ph: Math.random() * TAU, rot: 0, ref: null, col: new THREE.Color(), acc: new THREE.Color(), lite: new THREE.Color(), str: new THREE.Color() };
      this.vis.set(k.id, v);
    }
    if (v.ref !== k.color) {
      // colours arrive as sRGB; shaders work in linear
      const c = k.color;
      v.ref = c;
      v.col.setRGB(c.rgb[0], c.rgb[1], c.rgb[2], THREE.SRGBColorSpace);
      if (typeof c.accent === 'string' && c.accent[0] === '#') v.acc.set(c.accent);
      else v.acc.setHSL((((c.hue + 150) % 360) + 360) % 360 / 360, 0.95, 0.62, THREE.SRGBColorSpace);
      v.lite.setHSL((((c.hue % 360) + 360) % 360) / 360, 1, 0.72, THREE.SRGBColorSpace);
      v.str.copy(v.lite).lerp(WHITE, 0.35);
    }
    return v;
  }

  _labSlot() {
    let l = this.lab[this.nLab];
    if (!l) this.lab[this.nLab] = l = { k: null, x: 0, y: 0, s: 0 };
    this.nLab++;
    return l;
  }

  /** Write one kite instance. `tumble` (seconds) > 0 makes it a falling, spinning kite. */
  _putKite(i, P, th, rot, size, col, acc, alpha, phase, flash, pattern, tumble = 0, seed = 0) {
    if (tumble > 0) _e.set(tumble * 3.3 + seed, tumble * 2.1 + seed * 2, -rot);
    else _e.set(-PITCH, 0, -rot);
    _q.setFromEuler(_e);
    _qs.setFromAxisAngle(_Y, -th);
    _q.premultiply(_qs);
    _m.compose(P, _q, _s.setScalar(size));
    _m.toArray(this.kites.instanceMatrix.array, i * 16);
    const c = this.kColor.array;
    const a = this.kAccent.array;
    const p = this.kParams.array;
    c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b;
    a[i * 3] = acc.r; a[i * 3 + 1] = acc.g; a[i * 3 + 2] = acc.b;
    p[i * 4] = alpha; p[i * 4 + 1] = phase; p[i * 4 + 2] = flash; p[i * 4 + 3] = pattern;
  }

  _seg(ax, ay, az, bx, by, bz, col, bright, width, t0, t1, phase, alpha) {
    const i = this.nSeg;
    if (i >= MAX_SEGS) return;
    const A = this.sA.array;
    const B = this.sB.array;
    const C = this.sCol.array;
    const M = this.sMeta.array;
    A[i * 3] = ax; A[i * 3 + 1] = ay; A[i * 3 + 2] = az;
    B[i * 3] = bx; B[i * 3 + 1] = by; B[i * 3 + 2] = bz;
    C[i * 4] = col.r * bright; C[i * 4 + 1] = col.g * bright; C[i * 4 + 2] = col.b * bright; C[i * 4 + 3] = width;
    M[i * 4] = t0; M[i * 4 + 1] = t1; M[i * 4 + 2] = phase; M[i * 4 + 3] = alpha;
    this.nSeg = i + 1;
  }

  /** A sim-space polyline of n points (flat [x,y,…]) as string segments. */
  _polyline(pts, n, col, bright, width, phase, alpha, D = 0) {
    for (let j = 0; j < n; j++) {
      this._s2w(pts[j * 2], pts[j * 2 + 1], _v, D);
      _pts[j * 3] = _v.x; _pts[j * 3 + 1] = _v.y; _pts[j * 3 + 2] = _v.z;
    }
    for (let j = 0; j < n - 1; j++) {
      this._seg(_pts[j * 3], _pts[j * 3 + 1], _pts[j * 3 + 2], _pts[j * 3 + 3], _pts[j * 3 + 4], _pts[j * 3 + 5],
        col, bright, width, j / (n - 1), (j + 1) / (n - 1), phase, alpha);
    }
  }

  _kitesAndStrings(game, view, sdt) {
    const list = game.list;
    const figH = CFG.FIGURE_H * SC;
    let n = 0;        // kite instances
    let nt = 0;       // tails
    let nf = 0;       // figures
    this.nLab = 0;
    this.nSeg = 0;
    const bodies = this.bodies.instanceMatrix.array;
    const heads = this.heads.instanceMatrix.array;
    const tailM = this.tails.instanceMatrix.array;
    const tailC = this.tTail.array;
    const tailP = this.tPhase.array;
    const P11 = this.camera.projectionMatrix.elements[5];

    for (let i = 0; i < list.length; i++) {
      const k = list[i];
      const v = this._vis(k);

      // ── rooftop figure ──
      if (nf < MAX_KITES) {
        const th = this._s2w(k.ax, k.ay + CFG.FIGURE_H, _P);
        _qs.setFromAxisAngle(_Y, -th);
        _v.copy(_P); _v.y += figH * 0.36;
        _m.compose(_v, _qs, _s.set(figH * 0.42, figH * 0.72, figH * 0.42));
        _m.toArray(bodies, nf * 16);
        this.bodies.setColorAt(nf, v.col);
        _v.copy(_P); _v.y += figH * 0.86;
        _m.compose(_v, _qs, _s.setScalar(figH * 0.3));
        _m.toArray(heads, nf * 16);
        nf++;
      }
      if (k.state !== 'fly' || n >= MAX_KITES) continue;

      // ── kite ──
      const th = this._s2w(k.x, k.y, _P);
      this._frame(th);
      const flutter = Math.sin(this.t * 9 + v.ph) * 0.035 + Math.sin(this.t * 2.3 + v.ph * 2) * 0.05;
      const want = clamp(k.vx * 0.95, -0.6, 0.6) + flutter + (k.tugT > 0 ? Math.sin(this.t * 40) * 0.05 : 0);
      v.rot += (want - v.rot) * damp(10, sdt || 0.016);
      let size = CFG.KITE_SIZE * k.size * SC;
      if (k.age < CFG.FIND_PULSE) size *= 1 + 0.22 * Math.abs(Math.sin(k.age * 5));
      const flash = k.tugFlash > 0 ? clamp(k.tugFlash / 0.4, 0, 1) * 0.9 : 0;
      this._putKite(n, _P, th, v.rot, size, v.col, v.acc, k.alpha, v.ph, flash, (k.idx % 5) + (k.raja ? 10 : 0));
      n++;

      // tail ribbon: hangs from the tail tip and trails behind the motion
      {
        _v.set(0, -0.62, 0).applyQuaternion(_q).multiplyScalar(size).add(_P);
        _v2.set(0, -1, 0).addScaledVector(_T, -k.vx * 1.1).addScaledVector(_U, k.vy * 0.6).normalize();
        const len = size * 1.25;
        const wdt = size * 0.1;
        // local x = width axis, local -y = along the tail, local z = toward the camera
        const xx = _v2.y * _N.z - _v2.z * _N.y;
        const xy = _v2.z * _N.x - _v2.x * _N.z;
        const xz = _v2.x * _N.y - _v2.y * _N.x;
        const xl = Math.hypot(xx, xy, xz) || 1;
        const o = nt * 16;
        tailM[o] = (xx / xl) * wdt; tailM[o + 1] = (xy / xl) * wdt; tailM[o + 2] = (xz / xl) * wdt; tailM[o + 3] = 0;
        tailM[o + 4] = -_v2.x * len; tailM[o + 5] = -_v2.y * len; tailM[o + 6] = -_v2.z * len; tailM[o + 7] = 0;
        tailM[o + 8] = _N.x * wdt; tailM[o + 9] = _N.y * wdt; tailM[o + 10] = _N.z * wdt; tailM[o + 11] = 0;
        tailM[o + 12] = _v.x; tailM[o + 13] = _v.y; tailM[o + 14] = _v.z; tailM[o + 15] = 1;
        tailC[nt * 4] = v.acc.r; tailC[nt * 4 + 1] = v.acc.g; tailC[nt * 4 + 2] = v.acc.b; tailC[nt * 4 + 3] = k.alpha;
        tailP[nt] = v.ph;
        nt++;
      }

      // label slot
      _v4.set(_P.x, _P.y, _P.z, 1).applyMatrix4(this.vp);
      if (_v4.w > 0.2) {
        const l = this._labSlot();
        l.k = k;
        l.x = (_v4.x / _v4.w * 0.5 + 0.5) * this.w;
        l.y = (-_v4.y / _v4.w * 0.5 + 0.5) * this.h;
        l.s = (SC * P11 * this.h * 0.5) / _v4.w;
      }

      // ── string: 9 points → 8 segments in the shared buffer ──
      const g = effGrade(k);
      const fray = k.outT > 0 ? 0.5 + 0.5 * Math.sin(this.t * 30) : 1;
      const col = g >= 3 ? GOLD : v.str;
      const phase = g >= 3 ? 1 + ((k.idx * 0.37) % 1) : g === 2 ? (k.idx * 0.37) % 1 : -1;
      this._polyline(k.pts, STRING_PTS, col, 0.85 + g * 0.14, 1.25 + g * 0.45, phase, k.alpha * fray);
    }

    // ── cut kites tumbling down ──
    for (const f of game.fallers) {
      if (n >= MAX_KITES) break;
      const th = this._s2w(f.x, f.y, _P);
      const a = clamp((f.life - f.t) / 0.8, 0, 1);
      let col = GOLD;
      let acc = FESTIVE[0];
      if (!f.goldKite) { const fv = this._colorOf(f); col = fv.col; acc = fv.acc; }
      this._putKite(n++, _P, th, f.rot, CFG.KITE_SIZE * f.size * SC, col, acc, a, f.seed, 0, f.goldKite ? 10 : f.idx % 5, f.t + 0.01, f.seed);
    }

    // ── replay ghosts ──
    if (view.replay) {
      const rp = view.replay;
      const p = clamp(rp.p, 0, 1);
      for (const tr of rp.tracks) {
        const cnt = tr.pts.length / 2;
        if (cnt < 2 || n >= MAX_KITES) continue;
        const f = p * (cnt - 1);
        const j = Math.min(cnt - 2, Math.floor(f));
        const u = f - j;
        const x = tr.pts[j * 2] + (tr.pts[j * 2 + 2] - tr.pts[j * 2]) * u;
        const y = tr.pts[j * 2 + 1] + (tr.pts[j * 2 + 3] - tr.pts[j * 2 + 1]) * u;
        const th = this._s2w(x, y, _P, -0.15);
        const tv = this._vis(tr.k);
        this._putKite(n++, _P, th, 0, CFG.KITE_SIZE * 1.15 * SC, tv.col, tv.acc, 0.5, tv.ph, 0.25, tr.k.idx % 5);
        this._s2w(tr.ax, tr.ay, _v);
        this._seg(_v.x, _v.y, _v.z, _P.x, _P.y, _P.z, tv.str, 1, 1.4, 0, 1, -1, 0.5);
      }
    }

    // ── Raja: tethers from every attacker, glow and god-ray ──
    const rj = game.raja;
    const R = rj && rj.k.state === 'fly' ? rj.k : null;
    this.rajaGlow.visible = this.beam.visible = !!R;
    if (R) {
      const th = this._s2w(R.x, R.y, _P);
      const size = CFG.KITE_SIZE * R.size * SC;
      for (const a of rj.attackers) {
        this._s2w(a.x, a.y, _v);
        this._seg(_v.x, _v.y, _v.z, _P.x, _P.y, _P.z, GOLD, 1.3, 2.4, 0, 1, (this.t * 0.7) % 1, 0.8);
      }
      this.rajaGlow.position.copy(_P);
      this.rajaGlow.scale.setScalar(size * (4.6 + 0.4 * Math.sin(this.t * 5)));
      this.rajaGlow.material.opacity = 0.55;
      const top = SC + 7;
      this.beam.position.set(_P.x, (_P.y + top) / 2, _P.z - 0.05);
      this.beam.scale.set(size * 3, top - _P.y + size, 1);
      this.beam.rotation.y = Math.atan2(this.camera.position.x - _P.x, this.camera.position.z - _P.z);
      this.beam.material.opacity = 0.5 + 0.12 * Math.sin(this.t * 2.2);
      void th;
    }

    n = this._events(game, sdt, n);

    // ── RAAT ring ──
    const z = game.zone;
    if (z.on) {
      const pulse = 0.75 + 0.25 * Math.sin(this.t * 4);
      _c.setRGB(1, 0.2, 0.33);
      const y1 = CFG.ROOF_Y - 0.01;
      const zp = this._zonePts || (this._zonePts = new Float32Array(2 * 19));
      zp[0] = z.x0; zp[1] = y1;
      for (let j = 0; j <= 16; j++) { zp[2 + j * 2] = z.x0 + ((z.x1 - z.x0) * j) / 16; zp[3 + j * 2] = z.y0; }
      zp[36] = z.x1; zp[37] = y1;
      for (let j = 0; j < 18; j++) {
        this._s2w(zp[j * 2], zp[j * 2 + 1], _v);
        this._s2w(zp[j * 2 + 2], zp[j * 2 + 3], _v2);
        this._seg(_v.x, _v.y, _v.z, _v2.x, _v2.y, _v2.z, _c, 1.15 * pulse, 3.6, 0, 1, -2, 0.95);
      }
    }

    // ── AANDHI rain: light streaks slanting with the wind ──
    const storm = this.look.storm;
    if (storm > 0.05 && this.quality >= 2) {
      const slant = clamp(game.wind.dx * game.wind.gust * 0.05, -0.08, 0.08);
      _c.setRGB(0.78, 0.88, 1);
      const rain = this.rain || (this.rain = this._makeRain());
      for (let j = 0; j < rain.length; j++) {
        const d = rain[j];
        d.y += d.sp * 2.1 * sdt;
        d.x += slant * d.sp * 2.1 * sdt * 3;
        if (d.y > 0.95) { d.y = -0.1; d.x = Math.random() * 1.2 - 0.1; }
        this._s2w(d.x * this.W, d.y, _v, d.D);
        this._s2w(d.x * this.W - slant, d.y - 0.045 * d.sp, _v2, d.D);
        this._seg(_v.x, _v.y, _v.z, _v2.x, _v2.y, _v2.z, _c, 1, 0.5, 0, 1, -2, 0.3 * storm);
      }
    }

    // ── lightning bolt (well behind the kites) ──
    if (this.bolt && this.bolt.t < 0.3) {
      const b = this.bolt.pts;
      for (let j = 0; j < b.length / 2 - 1; j++) {
        this._s2w(b[j * 2], b[j * 2 + 1], _v, 9);
        this._s2w(b[j * 2 + 2], b[j * 2 + 3], _v2, 9);
        this._seg(_v.x, _v.y, _v.z, _v2.x, _v2.y, _v2.z, WHITE, 3, 4.5, 0, 1, -2, 1);
      }
    }

    this.kites.count = n;
    this.tails.count = nt;
    this.bodies.count = nf;
    this.heads.count = nf;
    this.kites.instanceMatrix.needsUpdate = true;
    this.kColor.needsUpdate = this.kAccent.needsUpdate = this.kParams.needsUpdate = true;
    this.tails.instanceMatrix.needsUpdate = true;
    this.tTail.needsUpdate = this.tPhase.needsUpdate = true;
    this.bodies.instanceMatrix.needsUpdate = true;
    this.heads.instanceMatrix.needsUpdate = true;
    if (this.bodies.instanceColor) this.bodies.instanceColor.needsUpdate = true;
    this.lineGeo.instanceCount = this.nSeg;
    this.sA.needsUpdate = this.sB.needsUpdate = this.sCol.needsUpdate = this.sMeta.needsUpdate = true;
  }

  _makeRain() {
    const out = [];
    for (let i = 0; i < 150; i++) out.push({ x: Math.random() * 1.2 - 0.1, y: Math.random(), sp: 0.7 + Math.random() * 0.7, D: -5 + Math.random() * 8 });
    return out;
  }

  /** Linear colours for something that only carries a colour object (fallers). */
  _colorOf(f) {
    const c = f.color;
    let v = this._fcache || (this._fcache = new Map());
    let e = v.get(c);
    if (!e) {
      e = { col: new THREE.Color().setRGB(c.rgb[0], c.rgb[1], c.rgb[2], THREE.SRGBColorSpace), acc: new THREE.Color() };
      if (typeof c.accent === 'string' && c.accent[0] === '#') e.acc.set(c.accent);
      else e.acc.setHSL((((c.hue + 150) % 360) + 360) % 360 / 360, 0.95, 0.62, THREE.SRGBColorSpace);
      if (v.size > 300) v.clear();
      v.set(c, e);
    }
    return e;
  }

  // ───────────────────────── sky events ─────────────────────────

  _events(game, sdt, n) {
    const evs = game.events && game.events.active ? game.events.active : null;
    let birds = 0;
    let gust = null;
    let gold = null;
    let down = null;
    if (evs) {
      for (const e of evs) {
        if (e.kind === 'kabutar') {
          const bm = this.birds.instanceMatrix.array;
          const sz = 0.3;
          for (const b of e.birds) {
            if (birds >= N_BIRDS) break;
            const th = this._s2w(b.x, b.y, _P, -0.35);
            this._frame(th);
            const flap = Math.sin(this.t * 15 + b.ph);
            const d = e.dir >= 0 ? 1 : -1;
            const o = birds * 16;
            bm[o] = _T.x * d * sz; bm[o + 1] = _T.y * d * sz; bm[o + 2] = _T.z * d * sz; bm[o + 3] = 0;
            bm[o + 4] = _U.x * sz * flap; bm[o + 5] = _U.y * sz * flap; bm[o + 6] = _U.z * sz * flap; bm[o + 7] = 0;
            bm[o + 8] = _N.x * sz * 0.7; bm[o + 9] = _N.y * sz * 0.7; bm[o + 10] = _N.z * sz * 0.7; bm[o + 11] = 0;
            bm[o + 12] = _P.x; bm[o + 13] = _P.y; bm[o + 14] = _P.z; bm[o + 15] = 1;
            birds++;
          }
        } else if (e.kind === 'gust') gust = e;
        else if (e.kind === 'golden') gold = e;
        else if (e.kind === 'downdraft') down = e;
      }
    }
    this.birds.count = birds;
    if (birds) this.birds.instanceMatrix.needsUpdate = true;

    // gust wall: a pale band sweeping across, with racing streaks
    this.band.visible = !!gust;
    if (gust) {
      const th = this._s2w(gust.x, 0.5, _P, -0.2);
      this.band.position.copy(_P);
      this.band.scale.set(gust.width * SC, SC * 1.02, 1);
      this.band.rotation.set(Math.atan(LEAN) * -1, -th, 0, 'YXZ');
      this.band.material.opacity = 0.6 * (gust.power ?? 1);
      _c.setRGB(0.8, 0.92, 1);
      for (let i = 0; i < 18; i++) {
        const y = ((i * 0.0477 + this.t * 0.07) % 0.8) + 0.04;
        const ph = (this.t * 2.2 + i * 0.37) % 1;
        const x = gust.x + (ph - 0.5) * gust.width * gust.dir;
        this._s2w(x, y, _v, -0.2);
        this._s2w(x - gust.dir * 0.07, y, _v2, -0.2);
        this._seg(_v.x, _v.y, _v.z, _v2.x, _v2.y, _v2.z, _c, 1.3, 2.2, 0, 1, -2, Math.sin(ph * Math.PI) * 0.8);
      }
    }

    // downdraft: streaks pouring down the whole sky
    if (down) {
      const pw = down.power ?? 1;
      _c.setRGB(0.75, 0.88, 1);
      for (const s of this.streaks) {
        s.y += s.sp * 1.4 * sdt * (0.3 + pw);
        if (s.y > 0.86) { s.y = -0.08; s.x = Math.random(); }
        this._s2w(s.x * this.W, s.y, _v, -0.1);
        this._s2w(s.x * this.W, s.y + s.len, _v2, -0.1);
        this._seg(_v.x, _v.y, _v.z, _v2.x, _v2.y, _v2.z, _c, 1.2, 2.6, 0, 1, -2, 0.5 * pw);
      }
    }

    // golden kite: a neutral golden patang drifting across on its own string
    this.goldGlow.visible = !!gold;
    if (gold && gold.k && n < MAX_KITES) {
      const k = gold.k;
      const th = this._s2w(k.x, k.y, _P);
      const size = CFG.KITE_SIZE * k.size * SC;
      this._putKite(n++, _P, th, Math.sin(this.t * 2) * 0.12, size, GOLD, FESTIVE[0], 1, 1.7, 0, 10);
      this.goldGlow.position.copy(_P);
      this.goldGlow.scale.setScalar(size * (4.2 + 0.5 * Math.sin(this.t * 5)));
      this.goldGlow.material.opacity = 0.6;
      this._polyline(k.pts, STRING_PTS, GOLD, 1.3, 2.4, 1.2, 1);
    }
    return n;
  }

  // ───────────────────────── effects ─────────────────────────

  _burst(x, y, cols, count, speed, life, size, grav = 2.5, drag = 2.2) {
    if (this.quality < 2) count = Math.ceil(count * 0.5);
    const th = this._s2w(x, y, _P);
    this._frame(th);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU;
      const s = speed * (0.25 + Math.random() * 0.85);
      const nz = (Math.random() - 0.5) * s * 0.7;
      const ca = Math.cos(a) * s;
      const sa = Math.sin(a) * s;
      this.fx.spawn(_P.x, _P.y, _P.z,
        _T.x * ca + _U.x * sa + _N.x * nz, _T.y * ca + _U.y * sa + _N.y * nz, _T.z * ca + _U.z * sa + _N.z * nz,
        life * (0.5 + Math.random() * 0.7), size * (0.6 + Math.random() * 0.8), cols[(Math.random() * cols.length) | 0], grav, drag);
    }
  }

  /** An expanding ring of sparks lying in the flight sheet. */
  _ring(x, y, speed, col, count, life, size = 0.16) {
    const th = this._s2w(x, y, _P);
    this._frame(th);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU;
      const ca = Math.cos(a) * speed;
      const sa = Math.sin(a) * speed;
      this.fx.spawn(_P.x, _P.y, _P.z, _T.x * ca + _U.x * sa, _T.y * ca + _U.y * sa, _T.z * ca + _U.z * sa, life, size, col, 0, 2.4);
    }
  }

  _onCut(e) {
    const lv = this._vis(e.loser);
    const wv = e.winner ? this._vis(e.winner) : lv;
    const big = e.raja ? 1.8 : 1;
    this._burst(e.x, e.y, [lv.col, lv.lite, wv.lite, WHITE], Math.round(40 * big), 5.5 * big, 0.5, 0.15, 2.5, 3);
    this._burst(e.loser.x, e.loser.y, [lv.col, lv.acc], 14, 2.6, 1.0, 0.18, 3.5, 2.2);
    this._ring(e.x, e.y, 4.5 * big, WHITE, 28, 0.35);
    this._ring(e.x, e.y, 6.5 * big, wv.lite, 36, 0.5);
    this.shake = Math.max(this.shake, 0.12 * big);
    this.punch = Math.max(this.punch, 0.6 * big);
  }

  _onLightning(e) {
    const pts = [];
    let x = e.x;
    let y = -0.05;
    pts.push(x, y);
    while (y < 0.66) {
      x += rand(-0.07, 0.07);
      y += rand(0.05, 0.11);
      pts.push(x, y);
    }
    this.bolt = { t: 0, pts };
  }

  /** Firework bursts in the sky behind the kites. */
  fireworks(n = 5) {
    for (let i = 0; i < n; i++) {
      this.fw.push({
        t: i * 0.16, x: rand(0.12, this.W - 0.12), y: rand(0.08, 0.5), D: rand(3, 10),
        col: FESTIVE[(Math.random() * FESTIVE.length) | 0],
      });
    }
  }

  _fireworks(dt) {
    for (let i = this.fw.length - 1; i >= 0; i--) {
      const f = this.fw[i];
      f.t -= dt;
      if (f.t > 0) continue;
      this.fw.splice(i, 1);
      if (!this.active) continue;
      this._s2w(f.x, f.y, _P, f.D);
      const cnt = this.quality >= 2 ? 80 : 36;
      for (let j = 0; j < cnt; j++) {
        // even-ish sphere of stars
        const u = Math.random() * 2 - 1;
        const a = Math.random() * TAU;
        const r = Math.sqrt(1 - u * u);
        const s = 5.5 * (0.75 + Math.random() * 0.35);
        const col = j % 5 === 0 ? WHITE : j % 7 === 0 ? GOLD : f.col;
        this.fx.spawn(_P.x, _P.y, _P.z, r * Math.cos(a) * s, u * s, r * Math.sin(a) * s, 1.1 + Math.random() * 0.7, 0.3, col, 1.6, 1.5);
      }
      this.flash = Math.max(this.flash, 0.12);
    }
  }

  _ambient(game, sdt, dt) {
    const wind = game.wind.dx * game.wind.strength * game.wind.gust;
    const cm = this.clouds.instanceMatrix.array;
    const storm = this.look.storm;
    for (let i = 0; i < N_CLOUDS; i++) {
      const c = this.cloudData[i];
      c.x += (0.25 + wind * 9) * c.sp * sdt;
      if (c.x > 80) c.x = -80;
      if (c.x < -80) c.x = 80;
      const w = c.w * (1 + storm * 0.6);
      const o = i * 16;
      cm[o] = w * c.flip; cm[o + 1] = 0; cm[o + 2] = 0; cm[o + 3] = 0;
      cm[o + 4] = 0; cm[o + 5] = w; cm[o + 6] = 0; cm[o + 7] = 0;
      cm[o + 8] = 0; cm[o + 9] = 0; cm[o + 10] = 1; cm[o + 11] = 0;
      cm[o + 12] = c.x; cm[o + 13] = c.y - storm * 3; cm[o + 14] = c.z; cm[o + 15] = 1;
    }
    this.clouds.instanceMatrix.needsUpdate = true;
    this.clouds.visible = this.quality >= 2;

    const want = this.look.night > 0.4 && this.quality >= 2 ? 1 : 0;
    this.lanternAmt += (want - this.lanternAmt) * damp(0.9, dt);
    this.lanterns.visible = this.lanternAmt > 0.01;
    this.lanternMat.uniforms.uAmt.value = this.lanternAmt;
    this.lanternMat.uniforms.uTime.value = this.t;
    this.lanterns.geometry.setDrawRange(0, this.quality >= 3 ? this.lanternN : this.lanternN >> 1);

    // sparks at every active crossing, growing with the contest meter
    if (game.contests && this.active) {
      for (const c of game.contests.values()) {
        if (!c.crossing) continue;
        const heat = Math.abs(c.m);
        if (Math.random() < (0.25 + heat * 0.9) * (this.quality >= 2 ? 1 : 0.4)) {
          const lead = c.m >= 0 ? c.a : c.b;
          _cols2[0] = WHITE;
          _cols2[1] = this._vis(lead).lite;
          this._burst(c.x, c.y, _cols2, 1, 2.5 + heat * 3, 0.3, 0.1 + heat * 0.08, 4);
        }
      }
    }
    this._fireworks(dt);
    this.fx.update(sdt);
    this.parts.n = this.fx.n;
  }

  // ───────────────────────── frame ─────────────────────────

  render(game, view, dt) {
    if (!(dt > 0)) dt = 0;               // never run cosmetics backwards
    this.t += dt;
    const sdt = dt * (game.paused ? 0 : game.timeScale);
    if (Math.abs(game.W - this.W) > 1e-4) {
      this.W = game.W;
      this.city.layout(this.W);
      this._fitWide();
    }
    this._palette(game, dt);
    this._camera(game, view, dt);
    this._kitesAndStrings(game, view, sdt);
    this._ambient(game, sdt, dt);

    const r = this.renderer;
    if (!this._warmed) {
      // compile every program (including hidden effects and the bloom chain) up front,
      // so the first night / first pigeon flock doesn't hitch mid-round
      this._warmed = true;
      r.compile(this.scene, this.camera);
      this.bloom.strength = 0;
      this.composer.render(dt);
    }
    r.info.reset();
    const L = this.look;
    const useBloom = this.quality >= 3 && L.bloom > 0.04;
    if (useBloom) {
      this.bloom.strength = L.bloom;
      this.bloom.threshold = L.thresh;
      this.composer.render(dt);
    } else {
      r.render(this.scene, this.camera);
    }
    if (view.pip) this._pip(view.pip);
    this._overlay(game, view);
  }

  /** Picture-in-picture: a second camera into a corner viewport. */
  _pip(pip) {
    const r = this.renderer;
    const bw = Math.round(this.w * 0.24);
    const bh = Math.round(bw * 0.62);
    const bx = this.w - bw - 22;
    const by = 22;                               // WebGL viewports count from the bottom
    const cam = this.pipCam;
    const th = this._s2w(pip.x, pip.y, _P);
    this._frame(th);
    cam.aspect = bw / bh;
    cam.updateProjectionMatrix();
    cam.position.copy(_P).addScaledVector(_N, 5.2);
    cam.position.y -= 0.5;
    cam.lookAt(_P);
    cam.updateMatrixWorld();
    this.sky.position.copy(cam.position);
    this._uniformsForViewport(bw * this.pr, bh * this.pr, cam);
    const auto = r.autoClear;
    r.autoClear = false;
    r.setScissorTest(true);
    r.setScissor(bx, by, bw, bh);
    r.setViewport(bx, by, bw, bh);
    r.clear(true, true, false);
    r.render(this.scene, cam);
    r.setScissorTest(false);
    r.setViewport(0, 0, this.w, this.h);
    r.autoClear = auto;
    this.sky.position.copy(this.camera.position);
    this._uniformsForViewport(this.w * this.pr, this.h * this.pr, this.camera);
    this.pipRect = { x: bx, y: this.h - by - bh, w: bw, h: bh };
  }

  // ───────────────────────── 2D overlay: names, crowns, rings ─────────────────────────

  _label(text, kind) {
    const key = `${kind}|${text}`;
    let s = this.labels.get(key);
    if (!s) {
      const px = Math.max(11, Math.round(CFG.NAME_PX * (this.h / 1080))) * this.pr;
      const opts = kind === 'sher' ? { color: '#fff3b0', plate: 'rgba(120,60,0,0.6)' }
        : kind === 'raja' ? { color: '#2a1500', plate: 'rgba(255,207,58,0.95)', stroke: 'rgba(255,240,180,0.9)' }
          : kind === 'bot' ? { color: 'rgba(255,255,255,0.8)' } : {};
      s = makeLabel(text, kind === 'big' ? px * 1.7 : kind === 'raja' ? px * 1.3 : px, opts);
      if (this.labels.size > 400) this.labels.clear();
      this.labels.set(key, s);
    }
    return s;
  }

  _overlay(game, view) {
    const ctx = this.lx;
    const d = this.pr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.lc.width, this.lc.height);
    ctx.setTransform(d, 0, 0, d, 0, 0);
    const pipR = view.pip ? this.pipRect : null;

    // director spotlight: dim everything except the focus
    if (view.dim > 0.02 && view.focus) {
      const p = _p2;
      this._proj(view.focus.x, view.focus.y, p);
      const R = Math.max(this.w, this.h) * 0.75;
      const g = ctx.createRadialGradient(p.x, p.y, R * 0.16, p.x, p.y, R);
      g.addColorStop(0, 'rgba(6,4,26,0)');
      g.addColorStop(1, `rgba(6,4,26,${(view.dim * 0.8).toFixed(3)})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, this.w, this.h);
    }

    // fights: tension ring that fills toward the leader's colour
    if (game.contests) {
      ctx.lineCap = 'round';
      for (const c of game.contests.values()) {
        if (!c.crossing) continue;
        const p = _p2;
        if (!this._proj(c.x, c.y, p)) continue;
        const heat = Math.abs(c.m);
        const lead = c.m >= 0 ? c.a : c.b;
        const r = 15 + heat * 8;
        ctx.globalAlpha = 0.4;
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, TAU);
        ctx.stroke();
        ctx.globalAlpha = 0.95;
        ctx.strokeStyle = lead.color.neon;
        ctx.lineWidth = 4;
        ctx.beginPath();
        const a0 = -Math.PI / 2 + this.t * 2;
        ctx.arc(p.x, p.y, r, a0, a0 + TAU * heat);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    const crown = this._crown || (this._crown = {
      big: makeCrown(Math.round(34 * (this.h / 1080) * d + 12), true),
      sm: makeCrown(Math.round(22 * (this.h / 1080) * d + 8), false),
    });
    const rj = game.raja;

    for (let i = 0; i < this.nLab; i++) {
      const l = this.lab[i];
      const k = l.k;
      if (l.x < -80 || l.x > this.w + 80 || l.y < -80 || l.y > this.h + 80) continue;
      if (pipR && l.x > pipR.x - 30 && l.y > pipR.y - 30) continue;
      const size = CFG.KITE_SIZE * k.size * l.s;
      const fresh = k.age < CFG.FIND_PULSE;

      if (fresh) {
        ctx.strokeStyle = k.color.neon;
        ctx.lineWidth = 3;
        for (let j = 0; j < 2; j++) {
          const p = (k.age * 0.9 + j * 0.5) % 1;
          ctx.globalAlpha = (1 - p) * 0.8 * k.alpha;
          ctx.beginPath();
          ctx.arc(l.x, l.y, size * (0.6 + p * 1.4), 0, TAU);
          ctx.stroke();
        }
      }
      if (k.shield > 0) {
        const blink = k.shield < 0.8 ? 0.5 + 0.5 * Math.sin(this.t * 28) : 1;
        ctx.globalAlpha = 0.55 * blink * k.alpha;
        ctx.strokeStyle = k.boostT > 0 ? '#9dff8a' : '#ffffff';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(l.x, l.y, size * 0.82, 0, TAU);
        ctx.stroke();
        ctx.globalAlpha = 0.09 * blink * k.alpha;
        ctx.fillStyle = '#fff';
        ctx.fill();
      }
      if (k.outT > 0) {
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = '#ff3b3b';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(l.x, l.y, size * 0.9, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(k.outT / CFG.zone.FRAY_TIME, 0, 1));
        ctx.stroke();
      }
      if (k.raja && rj && rj.attackers.length) {
        // gang meter around the Raja
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = rj.m >= 0 ? '#ff5a3c' : '#ffcf3a';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(l.x, l.y, size * 0.95, -Math.PI / 2, -Math.PI / 2 + TAU * Math.abs(rj.m));
        ctx.stroke();
      }

      // name: fixed, legible size whatever the camera does
      const kind = k.raja ? 'raja' : fresh ? 'big' : k.sher ? 'sher' : k.bot ? 'bot' : 'n';
      const lab = this._label(k.bot && !k.raja ? `${k.name} · bot` : k.name, kind);
      const lw = lab.width / d;
      const lh = lab.height / d;
      ctx.globalAlpha = k.alpha;
      ctx.drawImage(lab, l.x - lw / 2, l.y + size * 0.68, lw, lh);

      if (k.raja || k.sher) {
        const cr = k.raja ? crown.big : crown.sm;
        const cw = (cr.width / d) * (k.raja ? 1.25 : 1);
        const cy = l.y - size * 0.62 - cw + Math.sin(this.t * 3 + k.idx) * 2;
        ctx.drawImage(cr, l.x - cw / 2, cy, cw, cw);
        if (k.raja && k.hpMax > 0) {
          const pw = 13 * (this.h / 1080);
          const gap = pw * 0.3;
          const total = k.hpMax * pw + (k.hpMax - 1) * gap;
          const y = cy - pw * 0.9;
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 1.5;
          for (let j = 0; j < k.hpMax; j++) {
            ctx.fillStyle = j < k.hp ? '#ff3b5c' : 'rgba(10,6,30,0.65)';
            ctx.beginPath();
            ctx.roundRect(l.x - total / 2 + j * (pw + gap), y, pw, pw * 0.62, pw * 0.2);
            ctx.fill();
            ctx.stroke();
          }
        }
      }
    }
    ctx.globalAlpha = 1;

    if (pipR) {
      ctx.strokeStyle = view.pip.color || '#fff';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(pipR.x, pipR.y, pipR.w, pipR.h, 6);
      ctx.stroke();
      if (view.pip.name) {
        const lab = this._label(`🎥 ${view.pip.name}`, 'sher');
        ctx.drawImage(lab, pipR.x + 8, pipR.y + 6, lab.width / d, lab.height / d);
      }
    }
  }
}
