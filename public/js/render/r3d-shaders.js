// Shader materials for the 3D renderer. All colours are in three's linear
// working space; every fragment shader ends with <colorspace_fragment> so the
// direct-to-screen path and the bloom composer path look the same.
import * as THREE from 'three';

// ───────────────────────── sky dome ─────────────────────────
export function makeSkyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTop: { value: new THREE.Color() },
      uMid: { value: new THREE.Color() },
      uBot: { value: new THREE.Color() },
      uSunDir: { value: new THREE.Vector3(0, 0.3, -1).normalize() },
      uSunCol: { value: new THREE.Color() },
      uGlowCol: { value: new THREE.Color() },
      uNight: { value: 0 },
      uFlash: { value: 0 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uTop, uMid, uBot, uSunDir, uSunCol, uGlowCol;
      uniform float uNight, uFlash, uTime;
      varying vec3 vDir;
      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = mix(uBot, uMid, smoothstep(-0.03, 0.2, h));
        col = mix(col, uTop, smoothstep(0.17, 0.52, h));
        float sd = max(dot(d, uSunDir), 0.0);
        col += uGlowCol * (pow(sd, 5.0) * 0.28 + pow(sd, 48.0) * 0.45) * (1.0 - 0.6 * uNight);
        // sun / moon disc (the moon gets a crescent bite)
        float disc = smoothstep(0.99915, 0.99945, sd);
        vec3 biteDir = normalize(uSunDir + vec3(0.018, 0.008, 0.0));
        float bite = smoothstep(0.9993, 0.99955, max(dot(d, biteDir), 0.0)) * uNight;
        col = mix(col, uSunCol, disc * (1.0 - bite * 0.92));
        // stars
        if (uNight > 0.02 && h > 0.03) {
          vec3 q = d * 150.0;
          float s = hash(floor(q));
          float dot2 = 1.0 - smoothstep(0.05, 0.34, length(fract(q) - 0.5));
          float tw = 0.65 + 0.35 * sin(uTime * 2.2 + s * 90.0);
          col += vec3(step(0.9955, s) * dot2 * tw * uNight * smoothstep(0.03, 0.3, h)) * 1.4;
        }
        col += vec3(0.85, 0.9, 1.0) * uFlash * 0.45;
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

// ───────────────────────── kites ─────────────────────────
// Local kite space: height 1, origin at the bridle; +y is the nose.
export const KITE3 = { top: 0.46, bottom: -0.54, half: 0.41, bow: 0.08 };

export function makeKiteGeometry(n = 4) {
  // an n×n grid bilinearly mapped onto the diamond so the cloth can flutter
  const { top, bottom, half, bow } = KITE3;
  const pos = [];
  const idx = [];
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const v = j / n;
      // corners: (0,0)=left (1,0)=bottom (1,1)=right (0,1)=top
      const x = (1 - u) * (1 - v) * -half + u * (1 - v) * 0 + u * v * half + (1 - u) * v * 0;
      const y = (1 - u) * (1 - v) * bow + u * (1 - v) * bottom + u * v * bow + (1 - u) * v * top;
      pos.push(x, y, 0);
    }
  }
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i;
      const b = a + 1;
      const c = a + n + 1;
      const d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
  }
  // fumtu: the little tassel under the tail
  const base = pos.length / 3;
  pos.push(-0.055, bottom, 0, 0.055, bottom, 0, 0, bottom - 0.11, 0);
  idx.push(base, base + 2, base + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

export function makeKiteMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: true,
    fog: false,
    uniforms: { uTime: { value: 0 }, uNeon: { value: 0 }, uDim: { value: 1 } },
    vertexShader: /* glsl */`
      attribute vec3 aColor;
      attribute vec3 aAccent;
      attribute vec4 aParams;   // alpha, phase, flash, pattern (+10 = golden rim)
      uniform float uTime;
      varying vec2 vP;
      varying vec3 vColor;
      varying vec3 vAccent;
      varying vec4 vParams;
      void main() {
        vec3 p = position;
        float edge = abs(p.x) / 0.41;
        p.z += sin(uTime * 9.0 + aParams.y + p.y * 7.0) * 0.03 * (0.25 + edge);  // cloth flutter
        p.z -= p.x * p.x * 0.85;                                                 // bowed spar
        vP = position.xy;
        vColor = aColor;
        vAccent = aAccent;
        vParams = aParams;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform float uNeon, uDim;
      varying vec2 vP;
      varying vec3 vColor;
      varying vec3 vAccent;
      varying vec4 vParams;
      void main() {
        vec2 p = vP;
        float pat = mod(vParams.w, 10.0);
        float gold = step(9.5, vParams.w);
        float m;
        if (pat < 0.5) m = step(p.y, 0.08);
        else if (pat < 1.5) m = step(length(p - vec2(0.0, 0.02)), 0.17);
        else if (pat < 2.5) m = step(0.0, p.x);
        else if (pat < 3.5) m = max(step(abs(p.y - 0.145), 0.055), step(abs(p.y + 0.115), 0.055));
        else m = max(step(length(p - vec2(-0.15, 0.08)), 0.075), step(length(p - vec2(0.15, 0.08)), 0.075));
        if (p.y < -0.54) m = 1.0;                                   // tassel
        vec3 col = mix(vColor, vAccent, m * 0.92);
        col *= 0.8 + 0.42 * clamp((p.y + 0.54) * 0.8 - p.x * 0.5, 0.0, 1.0);   // light from the upper left
        col = mix(col, vec3(0.06, 0.03, 0.02), (1.0 - smoothstep(0.007, 0.016, abs(p.x))) * 0.7 * step(-0.54, p.y));
        float e = abs(p.x) / 0.41 + (p.y > 0.08 ? (p.y - 0.08) / 0.38 : (0.08 - p.y) / 0.62);
        float rim = smoothstep(0.88, 0.96, e) * step(-0.54, p.y);
        vec3 rimCol = p.y > 0.08 ? vec3(1.0) : vec3(0.0, 0.0, 0.05);
        col = mix(col, rimCol, rim * (p.y > 0.08 ? 0.85 : 0.4));
        col = mix(col, vec3(1.0, 0.72, 0.1), gold * smoothstep(0.8, 0.9, e) * step(-0.54, p.y));
        col = mix(col, vec3(1.0), clamp(vParams.z, 0.0, 1.0));     // tug flash
        col *= uDim * (1.0 + uNeon * 0.75);
        gl_FragColor = vec4(col, vParams.x);
        #include <colorspace_fragment>
      }`,
  });
}

// ───────────────────────── tail ribbons ─────────────────────────
export function makeTailGeometry(seg = 8) {
  const pos = [];
  const idx = [];
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    pos.push(-0.5, -t, 0, 0.5, -t, 0);
    if (i < seg) {
      const a = i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

export function makeTailMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: { uTime: { value: 0 }, uNeon: { value: 0 } },
    vertexShader: /* glsl */`
      attribute vec4 aTail;     // rgb + alpha
      attribute float aPhase;
      uniform float uTime;
      varying vec4 vCol;
      varying float vT;
      void main() {
        float t = -position.y;
        vec3 p = position;
        p.x *= 1.0 - t * 0.55;
        p.x += sin(uTime * 8.0 + aPhase + t * 6.5) * 1.4 * t;
        p.z += cos(uTime * 6.3 + aPhase + t * 5.0) * 1.1 * t;
        vCol = aTail;
        vT = t;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform float uNeon;
      varying vec4 vCol;
      varying float vT;
      void main() {
        vec3 col = vCol.rgb * (1.0 + uNeon * 0.6);
        gl_FragColor = vec4(col, vCol.a * (1.0 - vT * 0.35));
        #include <colorspace_fragment>
      }`,
  });
}

// ───────────────────────── strings (screen-space fat lines, one buffer) ─────────────────────────
export function makeLineGeometry(maxSegs) {
  const g = new THREE.InstancedBufferGeometry();
  // quad: x = which end (0 = A, 1 = B), y = side (-1 / +1)
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0], 3));
  g.setIndex([0, 1, 2, 2, 1, 3]);
  const mk = (size) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(maxSegs * size), size);
    a.setUsage(THREE.DynamicDrawUsage);
    return a;
  };
  g.setAttribute('aA', mk(3));
  g.setAttribute('aB', mk(3));
  g.setAttribute('aCol', mk(4));    // rgb + width (CSS px)
  g.setAttribute('aMeta', mk(4));   // t at A, t at B, glint phase (-1 none, -2 light-only, 0..1 one glint, 1..2 two), alpha
  g.instanceCount = 0;
  return g;
}

export function makeLineMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    fog: false,
    side: THREE.DoubleSide,
    uniforms: {
      uRes: { value: new THREE.Vector2(1, 1) },
      uPx: { value: 1 },
      uTime: { value: 0 },
      uNeon: { value: 0 },
      uRef: { value: 14 },
    },
    vertexShader: /* glsl */`
      attribute vec3 aA;
      attribute vec3 aB;
      attribute vec4 aCol;
      attribute vec4 aMeta;
      uniform vec2 uRes;
      uniform float uPx, uRef;
      varying float vSide;
      varying float vT;
      varying vec3 vCol;
      varying vec2 vMeta;
      varying float vW;
      void main() {
        vec4 ca = projectionMatrix * viewMatrix * vec4(aA, 1.0);
        vec4 cb = projectionMatrix * viewMatrix * vec4(aB, 1.0);
        vec4 c = mix(ca, cb, position.x);
        if (ca.w < 0.05 || cb.w < 0.05) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);   // behind the camera: drop it
        } else {
          vec2 dir = (cb.xy / cb.w - ca.xy / ca.w) * uRes;
          float len = length(dir);
          dir = len > 1e-4 ? dir / len : vec2(1.0, 0.0);
          vec2 nrm = vec2(-dir.y, dir.x);
          // strings thicken a little when the camera moves in
          float w = (aCol.a * clamp(uRef / c.w, 0.85, 2.6) + 1.6) * uPx;
          c.xy += nrm * position.y * (w / uRes) * c.w;
          gl_Position = c;
          vW = w;
        }
        vSide = position.y;
        vT = mix(aMeta.x, aMeta.y, position.x);
        vCol = aCol.rgb;
        vMeta = aMeta.zw;
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uNeon;
      varying float vSide;
      varying float vT;
      varying vec3 vCol;
      varying vec2 vMeta;
      varying float vW;
      void main() {
        float s = abs(vSide);
        float a = 1.0 - smoothstep(0.6, 1.0, s);
        float core = 1.0 - smoothstep(0.18, 0.62, s);
        vec3 col = vCol * (1.0 + uNeon * 0.4);
        // travelling glint on Kaanch (phase 0..1) / Golden manja (phase 1..2: two glints)
        if (vMeta.x >= 0.0) {
          float tt = fract(uTime * 0.5 + vMeta.x);
          float gl = 1.0 - smoothstep(0.0, 0.05, abs(vT - tt));
          gl += (1.0 - smoothstep(0.0, 0.05, abs(vT - fract(tt + 0.5)))) * step(1.0, vMeta.x);
          col += vec3(1.0, 0.95, 0.8) * gl * 1.8;
        }
        // by day a dark rim keeps the string readable against a bright sky
        // (phase <= -2 marks pure-light lines such as wind streaks: no rim)
        vec3 rim = vec3(0.05, 0.02, 0.12);
        col = mix(rim, col, max(core, max(uNeon, step(vMeta.x, -1.5))));
        gl_FragColor = vec4(col, a * vMeta.y * mix(0.85, 1.0, core));
        #include <colorspace_fragment>
      }`,
  });
}

// ───────────────────────── particles ─────────────────────────
export function makePointsMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    fog: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uScale: { value: 600 } },
    vertexShader: /* glsl */`
      attribute vec4 aColor;    // rgb + alpha
      attribute float aSize;
      uniform float uScale;
      varying vec4 vC;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(aSize * uScale / max(0.1, -mv.z), 1.5, 26.0);
        gl_Position = projectionMatrix * mv;
        vC = aColor;
      }`,
    fragmentShader: /* glsl */`
      varying vec4 vC;
      void main() {
        float r = length(gl_PointCoord - 0.5);
        float a = (1.0 - smoothstep(0.08, 0.5, r)) * vC.a;
        gl_FragColor = vec4(vC.rgb, a);
        #include <colorspace_fragment>
      }`,
  });
}

// ───────────────────────── tukkal lanterns ─────────────────────────
export function makeLanternMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    fog: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uAmt: { value: 0 }, uScale: { value: 600 }, uTop: { value: 17 } },
    vertexShader: /* glsl */`
      attribute vec3 aSeed;     // rise speed, phase, size
      uniform float uTime, uAmt, uScale, uTop;
      varying float vA;
      void main() {
        vec3 p = position;
        p.y = mod(position.y + uTime * aSeed.x, uTop);
        p.x += sin(uTime * 0.4 + aSeed.y) * 0.35;
        p.z += cos(uTime * 0.31 + aSeed.y * 1.7) * 0.35;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = max(2.0, aSeed.z * uScale / max(0.1, -mv.z));
        gl_Position = projectionMatrix * mv;
        float flick = 0.75 + 0.25 * sin(uTime * 6.0 + aSeed.y * 7.0);
        vA = uAmt * flick * smoothstep(0.0, 1.5, p.y) * (1.0 - smoothstep(uTop - 4.0, uTop, p.y));
      }`,
    fragmentShader: /* glsl */`
      varying float vA;
      void main() {
        vec2 q = gl_PointCoord - 0.5;
        float r = length(q);
        float glow = 1.0 - smoothstep(0.0, 0.5, r);
        float core = 1.0 - smoothstep(0.07, 0.17, max(abs(q.x) * 1.25, abs(q.y)));
        vec3 col = mix(vec3(1.0, 0.42, 0.12), vec3(1.0, 0.86, 0.6), core) * (0.6 * glow * glow + core * 1.7);
        gl_FragColor = vec4(col, vA);
        #include <colorspace_fragment>
      }`,
  });
}

// ───────────────────────── canvas textures ─────────────────────────
export function canvasTexture(canvas) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  return t;
}

export function glowCanvas(px, stops) {
  const c = document.createElement('canvas');
  c.width = c.height = px;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(px / 2, px / 2, 0, px / 2, px / 2, px / 2);
  for (const [o, col] of stops) g.addColorStop(o, col);
  x.fillStyle = g;
  x.fillRect(0, 0, px, px);
  return c;
}

export function beamCanvas() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 64, 0);
  g.addColorStop(0, 'rgba(255,215,90,0)');
  g.addColorStop(0.5, 'rgba(255,228,140,0.8)');
  g.addColorStop(1, 'rgba(255,215,90,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 256);
  x.globalCompositeOperation = 'destination-in';
  const v = x.createLinearGradient(0, 0, 0, 256);
  v.addColorStop(0, 'rgba(0,0,0,0.15)');
  v.addColorStop(0.85, 'rgba(0,0,0,1)');
  v.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = v;
  x.fillRect(0, 0, 64, 256);
  return c;
}

export function bandCanvas() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 8;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 128, 0);
  g.addColorStop(0, 'rgba(200,235,255,0)');
  g.addColorStop(0.5, 'rgba(210,240,255,0.55)');
  g.addColorStop(1, 'rgba(200,235,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 8);
  return c;
}
