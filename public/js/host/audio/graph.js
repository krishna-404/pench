// Mixer graph for the big screen ("the stadium PA").
//
//   music ─┐
//   sfx  ──┼─► sum ─► compressor ─► soft clipper ─► master ─► speakers
//   voice ─┘    ▲                                      └─► analyser (meter tap)
//               └── reverb (bus sends)
//
// The soft clipper is a tanh wave-shaper whose curve tops out at 0.96, so the
// signal handed to the speakers can never exceed 0.96 × master volume no
// matter how many sounds pile up.
import { CFG } from '../../config.js';

function noiseBuffer(ctx, seconds, pink) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  if (!pink) {
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }
  // Paul Kellet's economical pink-noise filter
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
  }
  return buf;
}

/** A synthetic hall: exponentially decaying stereo noise. */
function impulse(ctx, seconds, decay) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay) * (i < 400 ? i / 400 : 1);
    }
  }
  return buf;
}

function softClipCurve(n = 2048, drive = 1.5, ceil = 0.96) {
  const c = new Float32Array(n);
  const norm = Math.tanh(drive);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = (Math.tanh(x * drive) / norm) * ceil;
  }
  return c;
}

/**
 * Build the mixer on any BaseAudioContext (live or offline, which is how the
 * one-shots are peak-tested). Returns the handle every synth function takes.
 */
export function buildGraph(ctx, levels = {}) {
  const a = CFG.audio;
  const gain = (v) => {
    const g = ctx.createGain();
    g.gain.value = v;
    return g;
  };
  const A = { ctx };
  A.noise = noiseBuffer(ctx, 2, false);
  A.pink = noiseBuffer(ctx, 3, true);

  A.sum = gain(1);
  A.music = gain(levels.music ?? a.MUSIC);
  A.sfx = gain(levels.sfx ?? a.SFX);
  A.voice = gain(levels.voice ?? a.VOICE);
  A.music.connect(A.sum);
  A.sfx.connect(A.sum);
  A.voice.connect(A.sum);

  // one shared reverb, fed by small sends from each bus
  A.rev = ctx.createConvolver();
  A.rev.buffer = impulse(ctx, 1.7, 2.8);
  const wet = gain(a.REVERB ?? 0.5);
  A.rev.connect(wet);
  wet.connect(A.sum);
  for (const [bus, send] of [[A.music, 0.16], [A.sfx, 0.22], [A.voice, 0.4]]) {
    const s = gain(send);
    bus.connect(s);
    s.connect(A.rev);
  }

  // dynamics: glue + a hard guarantee against clipping
  A.comp = ctx.createDynamicsCompressor();
  A.comp.threshold.value = -16;
  A.comp.knee.value = 10;
  A.comp.ratio.value = 6;
  A.comp.attack.value = 0.004;
  A.comp.release.value = 0.22;
  A.trim = gain(a.TRIM ?? 0.7);              // the compressor adds make-up gain; pull it back
  A.clip = ctx.createWaveShaper();
  A.clip.curve = softClipCurve();
  A.clip.oversample = 'none';                // keeps the 0.96 ceiling exact
  A.master = gain(levels.master ?? a.MASTER);
  A.sum.connect(A.comp);
  A.comp.connect(A.trim);
  A.trim.connect(A.clip);
  A.clip.connect(A.master);
  A.master.connect(ctx.destination);

  if (ctx.createAnalyser) {
    A.analyser = ctx.createAnalyser();
    A.analyser.fftSize = 2048;
    A.master.connect(A.analyser);
    A.meter = new Float32Array(A.analyser.fftSize);
  }
  return A;
}
