// Every big-screen sound, synthesised in Web Audio. No samples needed.
// Each function schedules a one-shot at time `t` on the graph handle `A`
// (see graph.js) and cleans up after itself.

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];

function panned(A, dest, pan) {
  if (!pan || !A.ctx.createStereoPanner) return dest;
  const p = A.ctx.createStereoPanner();
  p.pan.value = Math.max(-1, Math.min(1, pan));
  p.connect(dest);
  return p;
}

/** An oscillator with a pitch glide and a percussive (or held) envelope. */
export function tone(A, dest, t, o) {
  const ctx = A.ctx;
  const { type = 'sine', f0, f1 = f0, dur, peak = 0.5, attack = 0.004, pan = 0, hold = 0, detune = 0 } = o;
  const glide = o.glide ?? dur;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(Math.max(1, f0), t);
  if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + glide);
  if (detune) osc.detune.value = detune;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  if (hold) g.gain.setValueAtTime(peak, t + attack + hold);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g);
  g.connect(panned(A, dest, pan));
  osc.start(t);
  osc.stop(t + dur + 0.03);
  return { osc, g };
}

/** Filtered noise with an envelope and an optional filter sweep. */
export function hiss(A, dest, t, o) {
  const ctx = A.ctx;
  const { dur, peak = 0.3, attack = 0.003, type = 'bandpass', f0 = 1000, f1 = f0, q = 1, pan = 0, pink = false, hold = 0 } = o;
  const src = ctx.createBufferSource();
  src.buffer = pink ? A.pink : A.noise;
  src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + (o.sweep ?? dur));
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  if (hold) g.gain.setValueAtTime(peak, t + attack + hold);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f);
  f.connect(g);
  g.connect(panned(A, dest, pan));
  src.start(t, Math.random() * (src.buffer.duration - 0.2));
  src.stop(t + dur + 0.03);
  return { src, f, g };
}

// ───────────────────────── drums ─────────────────────────

/** Dhol bass side (dagga): a sine that drops in pitch, plus a stick click. */
export function dholLow(A, t, vel = 1, dest = A.music) {
  tone(A, dest, t, { f0: 168, f1: 50, glide: 0.11, dur: 0.36, peak: 0.9 * vel, attack: 0.002 });
  tone(A, dest, t, { type: 'triangle', f0: 96, f1: 62, glide: 0.2, dur: 0.22, peak: 0.22 * vel });
  hiss(A, dest, t, { dur: 0.02, peak: 0.22 * vel, type: 'highpass', f0: 1800, q: 0.7, attack: 0.001 });
}

/** Dhol treble side (tilli): a short woody knock. */
export function dholHigh(A, t, vel = 1, dest = A.music) {
  tone(A, dest, t, { type: 'triangle', f0: 470, f1: 330, glide: 0.05, dur: 0.11, peak: 0.4 * vel, attack: 0.001 });
  hiss(A, dest, t, { dur: 0.05, peak: 0.26 * vel, type: 'bandpass', f0: 1900, q: 1.4, attack: 0.001 });
}

/** Tasha: the bright, snappy kettle drum — filtered noise with a tiny ping. */
export function tasha(A, t, vel = 1, dest = A.music) {
  hiss(A, dest, t, { dur: 0.055, peak: 0.3 * vel, type: 'bandpass', f0: 4300, q: 0.9, attack: 0.001 });
  tone(A, dest, t, { type: 'triangle', f0: 640, f1: 540, dur: 0.035, peak: 0.1 * vel, attack: 0.001 });
}

export function shaker(A, t, vel = 1, dest = A.music) {
  hiss(A, dest, t, { dur: 0.045, peak: 0.07 * vel, type: 'highpass', f0: 6500, q: 0.6, attack: 0.004 });
}

export function crash(A, t, vel = 1, dest = A.music) {
  hiss(A, dest, t, { dur: 1.5, peak: 0.22 * vel, type: 'highpass', f0: 3800, q: 0.5, attack: 0.002 });
  hiss(A, dest, t, { dur: 0.5, peak: 0.16 * vel, type: 'bandpass', f0: 8500, q: 1.2, attack: 0.001 });
}

/** Driving bass: a saw closed down by a low-pass. */
export function bassNote(A, t, freq, dur, vel = 1, dest = A.music) {
  const ctx = A.ctx;
  const osc = ctx.createOscillator();
  const sub = ctx.createOscillator();
  const lp = ctx.createBiquadFilter();
  const g = ctx.createGain();
  osc.type = 'sawtooth';
  sub.type = 'sine';
  osc.frequency.value = freq;
  sub.frequency.value = freq;
  lp.type = 'lowpass';
  lp.Q.value = 3;
  lp.frequency.setValueAtTime(700, t);
  lp.frequency.exponentialRampToValueAtTime(180, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.3 * vel, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(lp);
  lp.connect(g);
  sub.connect(g);
  g.connect(dest);
  osc.start(t);
  sub.start(t);
  osc.stop(t + dur + 0.03);
  sub.stop(t + dur + 0.03);
}

/** A rapid dhol fill that lands on a big hit. Returns the time of the landing. */
export function drumFill(A, t, dur = 0.7, vel = 1, dest = A.music) {
  const n = Math.max(6, Math.round(dur / 0.065));
  for (let i = 0; i < n; i++) {
    const k = i / n;
    const tt = t + k * dur;
    const v = (0.35 + 0.6 * k) * vel;
    if (i % 3 === 0) dholLow(A, tt, v * 0.8, dest);
    else dholHigh(A, tt, v, dest);
    if (i % 2 === 0) tasha(A, tt, v * 0.9, dest);
  }
  const end = t + dur;
  dholLow(A, end, 1.1 * vel, dest);
  dholHigh(A, end, 0.9 * vel, dest);
  crash(A, end, 0.9 * vel, dest);
  return end;
}

/** Tasha roll with a crescendo (podium, sudden death). */
export function roll(A, t, dur = 1.4, vel = 1, dest = A.music) {
  const step = 0.055;
  for (let x = 0; x < dur; x += step) {
    const k = x / dur;
    tasha(A, t + x, (0.2 + 0.8 * k * k) * vel, dest);
  }
  return t + dur;
}

// ───────────────────────── melody ─────────────────────────

/**
 * Shehnai-like lead: a saw (plus a touch of square) through two nasal
 * band-passes, with delayed vibrato and a slide (meend) from the last note.
 */
export function shehnai(A, t, freq, dur, vel = 1, o = {}) {
  const ctx = A.ctx;
  const dest = o.dest || A.music;
  const soft = !!o.soft;                       // flute-ish variant for the lobby
  const from = o.from || freq * 0.955;
  const osc = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  osc.type = soft ? 'triangle' : 'sawtooth';
  osc2.type = soft ? 'sine' : 'square';
  for (const os of [osc, osc2]) {
    os.frequency.setValueAtTime(from, t);
    os.frequency.exponentialRampToValueAtTime(freq, t + 0.045);
  }
  osc2.detune.value = 7;

  // vibrato fades in after the attack
  const lfo = ctx.createOscillator();
  const depth = ctx.createGain();
  lfo.frequency.value = 5.4 + Math.random() * 0.6;
  depth.gain.setValueAtTime(0, t);
  depth.gain.linearRampToValueAtTime(freq * (soft ? 0.006 : 0.011), t + Math.min(0.22, dur * 0.6));
  lfo.connect(depth);
  depth.connect(osc.frequency);
  depth.connect(osc2.frequency);

  const pre = ctx.createGain();
  const mix2 = ctx.createGain();
  mix2.gain.value = soft ? 0.5 : 0.28;
  osc.connect(pre);
  osc2.connect(mix2);
  mix2.connect(pre);

  const g = ctx.createGain();
  const peak = (soft ? 0.3 : 0.36) * vel;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + 0.03);
  g.gain.setValueAtTime(peak * 0.9, t + Math.max(0.04, dur - 0.07));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.04);

  if (soft) {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1900;
    pre.connect(lp);
    lp.connect(g);
  } else {
    for (const [f, q, lvl] of [[1500, 3.2, 1], [3050, 4.5, 0.55]]) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = f * (o.bright || 1);
      bp.Q.value = q;
      const lg = ctx.createGain();
      lg.gain.value = lvl;
      pre.connect(bp);
      bp.connect(lg);
      lg.connect(g);
    }
    const body = ctx.createBiquadFilter();
    body.type = 'lowpass';
    body.frequency.value = 900;
    const bg = ctx.createGain();
    bg.gain.value = 0.22;
    pre.connect(body);
    body.connect(bg);
    bg.connect(g);
  }
  g.connect(dest);
  const end = t + dur + 0.08;
  for (const n of [osc, osc2, lfo]) { n.start(t); n.stop(end); }
}

/** A brass-ish horn note (fanfares, the round-end horn). */
export function horn(A, t, freq, dur, vel = 1, o = {}) {
  const ctx = A.ctx;
  const dest = o.dest || A.sfx;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 1.6;
  lp.frequency.setValueAtTime(300, t);
  lp.frequency.linearRampToValueAtTime(o.bright || 2400, t + Math.min(0.12, dur * 0.4));
  lp.frequency.linearRampToValueAtTime(900, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.2 * vel, t + 0.04);
  g.gain.setValueAtTime(0.17 * vel, t + Math.max(0.05, dur - 0.1));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.08);
  for (const [mul, det] of [[1, -6], [1, 6], [0.5, 0], [1.5, 3]]) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.detune.value = det;
    osc.frequency.setValueAtTime(freq * mul * (o.bendFrom || 1), t);
    osc.frequency.exponentialRampToValueAtTime(freq * mul, t + 0.07);
    if (o.fall) osc.frequency.exponentialRampToValueAtTime(freq * mul * o.fall, t + dur + 0.08);
    const og = ctx.createGain();
    og.gain.value = mul === 1 ? 0.5 : 0.28;
    osc.connect(og);
    og.connect(lp);
    osc.start(t);
    osc.stop(t + dur + 0.12);
  }
  lp.connect(g);
  g.connect(panned(A, dest, o.pan || 0));
}

/** A small bell / chime partial stack. */
export function bell(A, t, freq, dur = 0.9, vel = 1, o = {}) {
  const dest = o.dest || A.sfx;
  for (const [mul, lvl] of [[1, 1], [2.76, 0.4], [5.4, 0.18]]) {
    tone(A, dest, t, { f0: freq * mul, dur: dur / Math.sqrt(mul), peak: 0.12 * vel * lvl, attack: 0.002, pan: o.pan || 0 });
  }
}

// ───────────────────────── crowd voices ─────────────────────────

// Rough vowel formants (F1, F2).
const VOW = { a: [800, 1250], i: [320, 2300], o: [470, 860], e: [450, 2000] };
export const KAIPOCHE = [
  { c: 'k', v: [VOW.a, VOW.i], d: 0.21 },
  { c: 'p', v: [VOW.o, VOW.o], d: 0.15 },
  { c: 'ch', v: [VOW.e, [420, 2150]], d: 0.34 },
];
export const LAPET = [
  { c: 'l', v: [[420, 1500], VOW.a], d: 0.2 },
  { c: 'p', v: [VOW.e, [430, 2050]], d: 0.2, end: 't' },
];
const HEY = [{ c: 'h', v: [VOW.e, VOW.a], d: 0.5 }];

const CONS = {
  k: { type: 'bandpass', f0: 2600, q: 2, dur: 0.035, peak: 0.5 },
  p: { type: 'lowpass', f0: 700, q: 0.7, dur: 0.028, peak: 0.6 },
  ch: { type: 'highpass', f0: 2900, q: 0.8, dur: 0.075, peak: 0.42 },
  t: { type: 'highpass', f0: 4200, q: 0.8, dur: 0.03, peak: 0.4 },
  h: { type: 'bandpass', f0: 1500, q: 0.6, dur: 0.08, peak: 0.2 },
};

/**
 * A crowd shouting a short word: a handful of detuned saw "voices" pushed
 * through two moving formant filters, with noise bursts for the consonants.
 * It is a chant, not speech — which is exactly how a rooftop sounds.
 * Returns the duration.
 */
export function shout(A, t, syll, o = {}) {
  const ctx = A.ctx;
  const dest = panned(A, o.dest || A.voice, o.pan || 0);
  const voices = o.voices || 6;
  const pitch = o.pitch || 1;
  const speed = o.speed || 1;
  const vel = o.vel ?? 1;
  const stretch = o.stretch || 1;              // drags out the last syllable

  const f1 = ctx.createBiquadFilter();
  const f2 = ctx.createBiquadFilter();
  const f3 = ctx.createBiquadFilter();
  f1.type = f2.type = f3.type = 'bandpass';
  f1.Q.value = 4.5;
  f2.Q.value = 7;
  f3.Q.value = 6;
  f3.frequency.value = 2950;
  const src = ctx.createGain();
  src.gain.value = 1 / Math.sqrt(voices);
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t);
  const g1 = ctx.createGain();
  const g2 = ctx.createGain();
  const g3 = ctx.createGain();
  g1.gain.value = 1;
  g2.gain.value = 0.8;
  g3.gain.value = 0.22;
  src.connect(f1); f1.connect(g1); g1.connect(env);
  src.connect(f2); f2.connect(g2); g2.connect(env);
  src.connect(f3); f3.connect(g3); g3.connect(env);
  env.connect(dest);

  // schedule the syllables
  let at = t;
  const marks = [];
  syll.forEach((s, i) => {
    const last = i === syll.length - 1;
    const d = (s.d / speed) * (last ? stretch : 1);
    const cons = CONS[s.c];
    let start = at;
    if (cons) {
      hiss(A, dest, at, { ...cons, peak: cons.peak * 0.5 * vel, attack: 0.002 });
      start = at + cons.dur * 0.6;
    }
    const peak = (last ? 0.62 : 0.5) * vel;
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(peak, start + (s.c === 'l' ? 0.05 : 0.02));
    env.gain.setValueAtTime(peak * 0.85, start + d * 0.7);
    env.gain.exponentialRampToValueAtTime(0.0001, start + d);
    f1.frequency.setValueAtTime(s.v[0][0], start);
    f1.frequency.linearRampToValueAtTime(s.v[1][0], start + d * 0.8);
    f2.frequency.setValueAtTime(s.v[0][1], start);
    f2.frequency.linearRampToValueAtTime(s.v[1][1], start + d * 0.8);
    marks.push({ start, d, last });
    at = start + d + 0.012 / speed;
    if (s.end && CONS[s.end]) hiss(A, dest, at - 0.01, { ...CONS[s.end], peak: CONS[s.end].peak * 0.5 * vel, attack: 0.002 });
  });
  const end = at + 0.06;

  // the voices: men, women, kids, each slightly out of tune and out of time
  const bases = [132, 158, 196, 232, 262, 310, 350, 392];
  for (let v = 0; v < voices; v++) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const base = bases[(v * 3 + ((Math.random() * 2) | 0)) % bases.length] * pitch * rnd(0.97, 1.03);
    const lag = rnd(0, 0.03);
    osc.frequency.setValueAtTime(base, t);
    marks.forEach((m, i) => {
      // a shout climbs through the word and falls off the last syllable
      const up = 1 + i * 0.07 + (m.last ? 0.16 : 0);
      osc.frequency.setValueAtTime(base * up * 0.94, m.start + lag);
      osc.frequency.linearRampToValueAtTime(base * up, m.start + lag + m.d * 0.3);
      osc.frequency.linearRampToValueAtTime(base * up * (m.last ? 0.8 : 0.97), m.start + lag + m.d);
    });
    osc.connect(src);
    osc.start(t);
    osc.stop(end);
  }
  // breath through the same formants gives the "many throats" texture
  const br = ctx.createBufferSource();
  br.buffer = A.pink;
  br.loop = true;
  const bg = ctx.createGain();
  bg.gain.value = 1.6;
  br.connect(bg);
  bg.connect(src);
  br.start(t, Math.random() * 2);
  br.stop(end);
  return end - t;
}

/** Four takes on each shout so a busy sky never sounds copy-pasted. */
export function shoutKaiPoChe(A, t, o = {}) {
  const takes = [
    { voices: 6, speed: 1, stretch: 1 },
    { voices: 7, speed: 0.9, stretch: 1.7 },         // "kai po cheeee!"
    { voices: 5, speed: 1.25, stretch: 1 },          // punchy
    { voices: 6, speed: 1.05, stretch: 1.3, pitch: 1.22 }, // the kids
  ];
  const k = o.take ?? ((Math.random() * takes.length) | 0);
  const take = takes[k % takes.length];
  return shout(A, t, KAIPOCHE, { ...take, ...o, pitch: (take.pitch || 1) * (o.pitch || rnd(0.9, 1.12)) });
}

export function shoutLapet(A, t, o = {}) {
  const takes = [
    { voices: 5, speed: 1, stretch: 1 },
    { voices: 6, speed: 0.85, stretch: 1.5 },
    { voices: 5, speed: 1.2, stretch: 1, pitch: 1.18 },
  ];
  const k = o.take ?? ((Math.random() * takes.length) | 0);
  const take = takes[k % takes.length];
  return shout(A, t, LAPET, { ...take, ...o, pitch: (take.pitch || 1) * (o.pitch || rnd(0.9, 1.12)) });
}

/** A crowd cheer: a swelling roar, scattered "heyy!"s and a couple of whistles. */
export function cheer(A, t, dur = 2.4, vel = 1, dest = A.voice) {
  for (const [f, lvl] of [[650, 1], [1250, 0.9], [2500, 0.6]]) {
    hiss(A, dest, t, {
      dur, peak: 0.2 * vel * lvl, attack: 0.3, hold: dur * 0.35, type: 'bandpass', f0: f, f1: f * 1.25, q: 0.9, pink: true,
      pan: rnd(-0.5, 0.5),
    });
  }
  for (let i = 0; i < 6; i++) {
    shout(A, t + rnd(0, dur * 0.4), HEY, {
      dest, voices: 3, pitch: rnd(0.9, 1.5), speed: rnd(0.55, 0.9), vel: 0.45 * vel, pan: rnd(-0.8, 0.8),
    });
  }
  for (let i = 0; i < 2; i++) {
    const tt = t + rnd(0.2, dur * 0.5);
    const f = rnd(1900, 2500);
    tone(A, dest, tt, { f0: f, f1: f * 1.35, glide: 0.18, dur: 0.45, peak: 0.05 * vel, attack: 0.03, pan: rnd(-0.8, 0.8) });
  }
  return dur;
}

// ───────────────────────── moments ─────────────────────────

/** The cut: a sharp snap with a little twang, pitched and panned per cut. */
export function snap(A, t, o = {}) {
  const p = o.pitch || 1;
  const pan = o.pan || 0;
  const v = o.vel ?? 1;
  const d = A.sfx;
  hiss(A, d, t, { dur: 0.035, peak: 0.55 * v, type: 'highpass', f0: 2600 * p, q: 0.7, attack: 0.001, pan });
  tone(A, d, t, { type: 'triangle', f0: 1900 * p, f1: 380 * p, glide: 0.07, dur: 0.1, peak: 0.32 * v, attack: 0.001, pan });
  tone(A, d, t, { f0: 210 * p, f1: 70, glide: 0.08, dur: 0.16, peak: 0.42 * v, attack: 0.002, pan });
  if (o.big) tone(A, d, t, { f0: 95, f1: 38, glide: 0.25, dur: 0.5, peak: 0.6 * v, attack: 0.003, pan });
}

/** The cut kite falling away. */
export function fallWhoosh(A, t, o = {}) {
  const pan = o.pan || 0;
  hiss(A, A.sfx, t, {
    dur: 0.8, peak: 0.26 * (o.vel ?? 1), attack: 0.09, type: 'bandpass', f0: 1500 * (o.pitch || 1), f1: 260, q: 1.6, pan,
  });
  tone(A, A.sfx, t + 0.04, { f0: 880 * (o.pitch || 1), f1: 240, dur: 0.6, peak: 0.035, attack: 0.05, pan });
}

/** A generic air whoosh; `up` sweeps upward, `sweep` pans across the room. */
export function whoosh(A, t, o = {}) {
  const dur = o.dur || 0.9;
  const lo = o.lo || 300;
  const hi = o.hi || 2600;
  const n = hiss(A, o.dest || A.sfx, t, {
    dur, peak: 0.5 * (o.vel ?? 1), attack: dur * 0.45, type: 'bandpass', f0: o.up ? lo : hi, f1: o.up ? hi : lo, q: 1.2,
  });
  if (o.sweep && A.ctx.createStereoPanner) {
    // re-route through a panner that travels with the wind
    const p = A.ctx.createStereoPanner();
    p.pan.setValueAtTime(-0.9 * o.sweep, t);
    p.pan.linearRampToValueAtTime(0.9 * o.sweep, t + dur);
    n.g.disconnect();
    n.g.connect(p);
    p.connect(o.dest || A.sfx);
  }
}

export function beep(A, t, freq = 880, dur = 0.14, vel = 1) {
  tone(A, A.sfx, t, { type: 'square', f0: freq, dur, peak: 0.1 * vel, attack: 0.004, hold: dur * 0.5 });
  tone(A, A.sfx, t, { f0: freq, dur: dur * 1.3, peak: 0.2 * vel, attack: 0.004, hold: dur * 0.5 });
}

/** GO! — a bright two-note hit with a drum underneath. */
export function goHit(A, t) {
  beep(A, t, 1320, 0.5, 1.1);
  beep(A, t, 1760, 0.5, 0.6);
  dholLow(A, t, 1.1, A.sfx);
  crash(A, t, 0.8, A.sfx);
}

/** Raja crowned: ta-ta-taaa on horns, with a rising last note. */
export function fanfare(A, t) {
  const D4 = 293.66;
  horn(A, t, D4, 0.16, 1);
  horn(A, t + 0.2, D4, 0.16, 1);
  horn(A, t + 0.4, D4 * 1.5, 0.3, 1.05);
  horn(A, t + 0.74, D4 * 2, 0.95, 1.2, { bendFrom: 0.9, bright: 3200 });
  dholLow(A, t + 0.74, 1, A.sfx);
  crash(A, t + 0.74, 0.7, A.sfx);
  return 1.8;
}

/** Round over: one long, low horn that sags at the end. */
export function endHorn(A, t) {
  horn(A, t, 146.83, 1.5, 1.4, { bright: 1800, fall: 0.94 });
  horn(A, t, 220, 1.5, 0.9, { bright: 1800, fall: 0.94 });
  dholLow(A, t, 1.1, A.sfx);
  return 1.7;
}

/** A short brass stab (Sher, bounty cuts). */
export function stab(A, t, vel = 1, pan = 0) {
  horn(A, t, 293.66, 0.22, 0.9 * vel, { pan, bright: 3000 });
  horn(A, t, 440, 0.22, 0.7 * vel, { pan, bright: 3000 });
}

/** A lion-ish growl (Sher) — a low saw with a rattling AM. */
export function growl(A, t, dur = 0.6, vel = 1, pan = 0) {
  const ctx = A.ctx;
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(95, t);
  osc.frequency.linearRampToValueAtTime(70, t + dur);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(900, t);
  lp.frequency.linearRampToValueAtTime(350, t + dur);
  lp.Q.value = 4;
  const am = ctx.createGain();
  am.gain.value = 0.6;
  const lfo = ctx.createOscillator();
  lfo.type = 'sawtooth';
  lfo.frequency.value = 27;
  const depth = ctx.createGain();
  depth.gain.value = 0.4;
  lfo.connect(depth);
  depth.connect(am.gain);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.32 * vel, t + 0.06);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(lp); lp.connect(am); am.connect(g);
  g.connect(panned(A, A.sfx, pan));
  hiss(A, A.sfx, t, { dur, peak: 0.12 * vel, attack: 0.05, type: 'bandpass', f0: 500, f1: 260, q: 1.5, pink: true, pan });
  osc.start(t); lfo.start(t);
  osc.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05);
}

/** GARJANA: the Raja's roar with a sub-bass boom. */
export function roar(A, t, pan = 0) {
  growl(A, t, 1.25, 1.5, pan);
  hiss(A, A.sfx, t, { dur: 1.2, peak: 0.34, attack: 0.08, hold: 0.3, type: 'lowpass', f0: 520, f1: 160, q: 3, pink: true, pan });
  tone(A, A.sfx, t, { f0: 62, f1: 27, glide: 0.8, dur: 1.1, peak: 0.95, attack: 0.01 });
  whoosh(A, t + 0.03, { dur: 0.7, lo: 200, hi: 1800, up: true, vel: 0.8 });
  return 1.3;
}

/** The Raja loses a health point: impact + a metallic clang. */
export function impact(A, t, pan = 0) {
  tone(A, A.sfx, t, { f0: 150, f1: 42, glide: 0.2, dur: 0.5, peak: 0.85, attack: 0.002, pan });
  for (const f of [523, 811, 1262, 1873]) {
    tone(A, A.sfx, t, { type: 'triangle', f0: f, dur: 0.55, peak: 0.07, attack: 0.001, pan });
  }
  hiss(A, A.sfx, t, { dur: 0.3, peak: 0.3, type: 'bandpass', f0: 2400, f1: 500, q: 0.8, attack: 0.001, pan });
}

/** The Raja falls: everything pitches down as if time itself slowed. */
export function slowFall(A, t, dur = 1.9) {
  const ctx = A.ctx;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 5;
  lp.frequency.setValueAtTime(3600, t);
  lp.frequency.exponentialRampToValueAtTime(140, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.32, t + 0.05);
  g.gain.setValueAtTime(0.3, t + dur * 0.6);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  for (const f of [587.3, 880, 1174.7]) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(f, t);
    osc.frequency.exponentialRampToValueAtTime(f / 9, t + dur);
    osc.connect(lp);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }
  lp.connect(g);
  g.connect(A.sfx);
  hiss(A, A.sfx, t, { dur, peak: 0.16, attack: 0.05, type: 'bandpass', f0: 3000, f1: 150, q: 2, pink: true });
  tone(A, A.sfx, t + dur - 0.1, { f0: 80, f1: 30, glide: 0.5, dur: 0.9, peak: 0.9, attack: 0.01 });
  return dur;
}

/** One firework: optional whistle, a thump, then crackle. */
export function firework(A, t, o = {}) {
  const pan = o.pan ?? rnd(-0.8, 0.8);
  const v = o.vel ?? 1;
  if (o.whistle) tone(A, A.sfx, t - 0.35, { f0: 900, f1: 2400, glide: 0.33, dur: 0.36, peak: 0.04 * v, attack: 0.05, pan });
  tone(A, A.sfx, t, { f0: rnd(110, 150), f1: 36, glide: 0.22, dur: 0.42, peak: 0.55 * v, attack: 0.002, pan });
  hiss(A, A.sfx, t, { dur: 0.22, peak: 0.34 * v, type: 'lowpass', f0: 1800, f1: 300, q: 0.7, attack: 0.001, pan });
  const n = 9 + ((Math.random() * 7) | 0);
  for (let i = 0; i < n; i++) {
    hiss(A, A.sfx, t + 0.12 + Math.random() * 0.75, {
      dur: 0.03, peak: rnd(0.05, 0.16) * v, type: 'highpass', f0: rnd(3500, 7000), q: 0.6, attack: 0.001, pan: pan + rnd(-0.2, 0.2),
    });
  }
}

/** Thunder: a crack, then a long rolling rumble. */
export function thunder(A, t, o = {}) {
  const pan = o.pan || 0;
  const v = o.vel ?? 1;
  hiss(A, A.sfx, t, { dur: 0.12, peak: 0.42 * v, type: 'highpass', f0: 900, q: 0.6, attack: 0.001, pan });
  const dur = 2.6;
  const r = hiss(A, A.sfx, t + 0.03, { dur, peak: 0.6 * v, attack: 0.04, type: 'lowpass', f0: 240, f1: 60, q: 0.8, pink: true, pan: pan * 0.5 });
  // the rumble rolls: wobble its level
  for (let x = 0.2; x < dur - 0.3; x += 0.23) {
    r.g.gain.linearRampToValueAtTime(Math.max(0.02, 0.6 * v * (1 - x / dur) * rnd(0.45, 1)), t + 0.03 + x);
  }
  tone(A, A.sfx, t + 0.02, { f0: 68, f1: 30, glide: 1.2, dur: 1.8, peak: 0.6 * v, attack: 0.01 });
}

/** A softer boom the storm music throws in on its own. */
export function boom(A, t, vel = 1, dest = A.music) {
  tone(A, dest, t, { f0: 74, f1: 34, glide: 0.6, dur: 1.1, peak: 0.5 * vel, attack: 0.01 });
  hiss(A, dest, t, { dur: 1.0, peak: 0.16 * vel, attack: 0.02, type: 'lowpass', f0: 200, f1: 70, q: 0.8, pink: true });
}

/** Tension riser into a downbeat. */
export function riser(A, t, dur, vel = 1, dest = A.music) {
  hiss(A, dest, t, { dur: dur + 0.02, peak: 0.16 * vel, attack: dur * 0.95, type: 'bandpass', f0: 320, f1: 6500, q: 2.5 });
  const n = tone(A, dest, t, { type: 'sawtooth', f0: 147, f1: 1175, glide: dur, dur: dur + 0.02, peak: 0.05 * vel, attack: dur * 0.9 });
  void n;
}

/** Heartbeat: lub-dub. */
export function heartbeat(A, t, vel = 1) {
  tone(A, A.sfx, t, { f0: 78, f1: 38, glide: 0.1, dur: 0.22, peak: 0.95 * vel, attack: 0.004 });
  tone(A, A.sfx, t + 0.27, { f0: 66, f1: 34, glide: 0.1, dur: 0.2, peak: 0.7 * vel, attack: 0.004 });
  hiss(A, A.sfx, t, { dur: 0.05, peak: 0.08 * vel, type: 'lowpass', f0: 300, q: 0.7, attack: 0.002 });
}

/** Pigeon flock: a flurry of wing flaps crossing the room. */
export function flutter(A, t, dir = 1, dur = 3) {
  const n = 46;
  for (let i = 0; i < n; i++) {
    const k = Math.random();
    hiss(A, A.sfx, t + k * dur, {
      dur: 0.05, peak: rnd(0.2, 0.45) * Math.sin(Math.min(1, k * 1.2) * Math.PI) + 0.06, attack: 0.008, type: 'bandpass',
      f0: rnd(500, 1300), q: 1.1, pan: (k * 2 - 1) * 0.9 * dir + rnd(-0.15, 0.15),
    });
  }
  // a couple of coos
  for (let i = 0; i < 3; i++) {
    const tt = t + rnd(0.2, dur * 0.7);
    tone(A, A.sfx, tt, { f0: 420, f1: 330, glide: 0.2, dur: 0.26, peak: 0.08, attack: 0.05, pan: rnd(-0.6, 0.6) });
  }
}

/** Downdraft: the air is sucked out of the sky. */
export function suck(A, t, dur = 1.6) {
  hiss(A, A.sfx, t, { dur, peak: 0.3, attack: dur * 0.8, type: 'bandpass', f0: 2600, f1: 180, q: 2.2 });
  tone(A, A.sfx, t, { f0: 220, f1: 40, glide: dur, dur: dur + 0.2, peak: 0.4, attack: dur * 0.7 });
}

/** Golden kite: a shimmering cloud of little bells. */
export function shimmer(A, t, dur = 1.6, vel = 1) {
  const notes = [1174.7, 1480, 1760, 2349.3, 2960, 3520];
  for (let x = 0; x < dur; x += 0.085) {
    bell(A, t + x, pick(notes), 0.5, 0.9 * vel * (1 - x / dur * 0.5), { pan: rnd(-0.7, 0.7) });
  }
}

/** Golden kite caught: a bright rising arpeggio. */
export function chime(A, t, vel = 1) {
  [1174.7, 1480, 1760, 2349.3].forEach((f, i) => bell(A, t + i * 0.085, f, 1.2, 0.9 * vel));
}

/** Two-note warning before a sky event. */
export function alarm(A, t) {
  for (let i = 0; i < 2; i++) {
    horn(A, t + i * 0.24, 392, 0.17, 0.75, { bright: 2600 });
    horn(A, t + i * 0.24, 554.4, 0.17, 0.5, { bright: 2600 });
  }
}

/** Grade up: two quick glints. */
export function sparkle(A, t, pan = 0) {
  bell(A, t, 2093, 0.3, 0.3, { pan });
  bell(A, t + 0.07, 3136, 0.35, 0.3, { pan });
}

/** A tug: a tiny flick of air. */
export function tick(A, t, pan = 0) {
  hiss(A, A.sfx, t, { dur: 0.05, peak: 0.035, attack: 0.004, type: 'bandpass', f0: 3200, f1: 1400, q: 1.5, pan });
}

/** Someone joined the sky: a soft pop. */
export function pop(A, t, pan = 0) {
  tone(A, A.sfx, t, { f0: 420, f1: 880, glide: 0.05, dur: 0.1, peak: 0.07, attack: 0.003, pan });
}

/** Morning birds. */
export function chirp(A, t, dest = A.music) {
  const base = rnd(2600, 4400);
  const pan = rnd(-0.9, 0.9);
  const n = 2 + ((Math.random() * 3) | 0);
  for (let i = 0; i < n; i++) {
    const up = Math.random() < 0.6;
    tone(A, dest, t + i * rnd(0.07, 0.11), {
      f0: base * (up ? 0.86 : 1.12), f1: base * (up ? 1.14 : 0.88), glide: 0.05, dur: 0.075, peak: 0.055, attack: 0.008, pan,
    });
  }
}

/** A distant bicycle bell from the pol below. */
export function cycleBell(A, t, dest = A.music) {
  const pan = rnd(-0.8, 0.8);
  for (let i = 0; i < 2; i++) {
    tone(A, dest, t + i * 0.16, { f0: 2150, dur: 0.5, peak: 0.016, attack: 0.002, pan });
    tone(A, dest, t + i * 0.16, { f0: 3230, dur: 0.35, peak: 0.009, attack: 0.002, pan });
  }
}

/** Sudden death begins: the floor drops out. */
export function drop(A, t) {
  hiss(A, A.sfx, t, { dur: 0.7, peak: 0.3, attack: 0.6, type: 'bandpass', f0: 500, f1: 5000, q: 2 });
  tone(A, A.sfx, t + 0.68, { f0: 110, f1: 26, glide: 0.9, dur: 1.6, peak: 1.0, attack: 0.005 });
  crash(A, t + 0.68, 0.8, A.sfx);
}
