// Procedural dhol + tasha groove that escalates with the acts.
// A look-ahead scheduler walks a 16-step bar; each arrangement is a handful of
// drum patterns, an optional bass line and a pentatonic lead phrase.
// Everything here is original and generated at run time.
import { CFG } from '../../config.js';
import * as S from './synth.js';

// X = accent, x = normal, o = ghost, . = rest
const P = (s) => Array.from(s, (c) => (c === 'X' ? 1 : c === 'x' ? 0.62 : c === 'o' ? 0.3 : 0));
const PH = (notes) => new Map(notes.map(([step, deg, len]) => [step, [deg, len]]));

const MAJ = [0, 2, 4, 7, 9];     // Sa Re Ga Pa Dha — bright, festive
const MIN = [0, 3, 5, 7, 10];    // the storm's darker five notes
const D2 = 73.42;
const D3 = 146.83;

/** Scale degree → Hz. Degree 5 is the tonic the lead sits on (D4). */
function hz(scale, i) {
  const oct = Math.floor(i / 5);
  return D3 * 2 ** ((scale[((i % 5) + 5) % 5] + 12 * oct) / 12);
}

const actBpm = (key, fallback) => {
  const a = CFG.acts.find((x) => x.key === key);
  return (a && a.bpm) || fallback;
};

// Two-bar lead phrases: [step 0..31, scale degree, length in steps]
const LEAD = {
  lobbyA: PH([[0, 5, 4], [6, 6, 2], [8, 7, 6], [16, 6, 4], [22, 5, 2], [24, 4, 8]]),
  lobbyB: PH([[0, 8, 6], [8, 7, 4], [12, 6, 4], [16, 7, 4], [20, 5, 12]]),
  savarA: PH([[0, 5, 6], [8, 7, 4], [14, 8, 2], [16, 7, 6], [24, 5, 8]]),
  savarB: PH([[0, 8, 6], [8, 7, 4], [12, 6, 4], [16, 5, 12]]),
  penchA: PH([[0, 5, 3], [3, 6, 1], [4, 7, 2], [6, 6, 2], [8, 5, 4], [12, 4, 2], [14, 5, 2],
    [16, 7, 3], [19, 8, 1], [20, 9, 4], [24, 8, 2], [26, 7, 2], [28, 5, 4]]),
  penchB: PH([[0, 7, 2], [2, 8, 2], [4, 9, 4], [8, 8, 2], [10, 7, 2], [12, 6, 2], [14, 5, 2],
    [16, 5, 6], [22, 4, 2], [24, 5, 2], [26, 7, 2], [28, 5, 4]]),
  penchC: PH([[0, 8, 2], [2, 9, 2], [4, 10, 4], [8, 9, 2], [10, 8, 2], [12, 7, 4],
    [16, 8, 2], [18, 7, 2], [20, 6, 2], [22, 7, 2], [24, 5, 8]]),
  aandhiA: PH([[0, 5, 2], [2, 5, 1], [3, 6, 1], [4, 7, 4], [8, 6, 2], [10, 5, 2], [12, 4, 4],
    [16, 7, 2], [18, 8, 2], [20, 9, 2], [22, 8, 2], [24, 7, 4], [28, 5, 4]]),
  aandhiB: PH([[0, 10, 3], [3, 9, 1], [4, 8, 4], [8, 9, 2], [10, 8, 2], [12, 7, 4],
    [16, 8, 2], [18, 7, 2], [20, 6, 2], [22, 5, 2], [24, 4, 2], [26, 5, 6]]),
  raatA: PH([[0, 7, 1], [1, 8, 1], [2, 9, 2], [4, 7, 2], [6, 5, 2], [8, 7, 1], [9, 8, 1], [10, 9, 2], [12, 10, 4],
    [16, 9, 2], [18, 8, 2], [20, 7, 2], [22, 5, 2], [24, 7, 2], [26, 8, 2], [28, 9, 2], [30, 10, 2]]),
  raatB: PH([[0, 10, 2], [2, 10, 1], [3, 11, 1], [4, 12, 4], [8, 11, 2], [10, 10, 2], [12, 9, 2], [14, 8, 2],
    [16, 9, 1], [17, 10, 1], [18, 9, 2], [20, 8, 2], [22, 7, 2], [24, 8, 2], [26, 7, 2], [28, 5, 4]]),
  podiumA: PH([[0, 5, 2], [2, 7, 2], [4, 8, 2], [6, 10, 6], [12, 9, 2], [14, 8, 2],
    [16, 10, 2], [18, 9, 2], [20, 8, 2], [22, 7, 2], [24, 8, 4], [28, 10, 4]]),
  podiumB: PH([[0, 10, 3], [3, 9, 1], [4, 10, 2], [6, 12, 6], [12, 11, 2], [14, 10, 2],
    [16, 9, 2], [18, 10, 2], [20, 9, 2], [22, 8, 2], [24, 10, 8]]),
};

/**
 * Arrangements. `layers` are the continuous beds HostAudio fades in and out:
 * drone, roar (storm), city (morning ambience) and birds (chirps per second).
 */
export const ARR = {
  LOBBY: {
    key: 'LOBBY', bpm: () => CFG.audio.LOBBY_BPM || 84, scale: MAJ, vol: 0.55,
    lo: P('X.......x.X.....'), hi: P('....x.......x.o.'), shaker: P('x.o.x.o.x.o.x.o.'),
    lead: { phrases: [LEAD.lobbyA, LEAD.lobbyB], bars: 4, vel: 0.8, soft: true },
    layers: { drone: 0.7, roar: 0, city: 0.6, birds: 0.25 },
  },
  COUNT: {
    key: 'COUNT', bpm: () => 120, scale: MAJ, vol: 1,
    layers: { drone: 1, roar: 0, city: 0, birds: 0 },
    extra(seq, t, i) {
      // a quiet roll that swells toward GO
      const k = Math.min(1, Math.max(0, (t - seq.arrStart) / CFG.COUNTDOWN_SECONDS));
      S.tasha(seq.A, t, 0.1 + 0.4 * k);
      if (i % 2 === 0) S.tasha(seq.A, t + seq.stepDur / 2, 0.06 + 0.3 * k);
    },
  },
  SAVAR: {
    key: 'SAVAR', bpm: () => actBpm('SAVAR', 90), scale: MAJ, vol: 0.7,
    lo: P('X.....x...X.....'), hi: P('....x.......x.o.'), tasha: P('..o...o...o...o.'), shaker: P('x.o.x.o.x.o.x.o.'),
    lead: { phrases: [LEAD.savarA, LEAD.savarB], bars: 4, vel: 0.75 },
    layers: { drone: 0.8, roar: 0, city: 1, birds: 0.9 },
  },
  PENCH: {
    key: 'PENCH', bpm: () => actBpm('PENCH', 110), scale: MAJ, vol: 0.9,
    lo: P('X..x..X.X..x..x.'), hi: P('..x.x..x..x.x..X'), tasha: P('x.oox.oox.oox.xo'), bass: P('X.......x.......'),
    lead: { phrases: [LEAD.penchA, LEAD.penchB, LEAD.penchA, LEAD.penchC], bars: 2, vel: 1 },
    layers: { drone: 1, roar: 0, city: 0.3, birds: 0 },
  },
  AANDHI: {
    key: 'AANDHI', bpm: () => actBpm('AANDHI', 128), scale: MIN, vol: 1,
    lo: P('X..X..X.X..X..X.'), hi: P('..x.x..x..x.x.xx'), tasha: P('xoxoXoxoxoxoXoxx'), bass: P('X.....x.X.....x.'),
    lead: { phrases: [LEAD.aandhiA, LEAD.aandhiB], bars: 2, vel: 0.9, bright: 1.12 },
    layers: { drone: 1, roar: 1, city: 0, birds: 0 },
    extra(seq, t, i, bar) {
      if (i !== 0) return;
      if (bar % 8 === 7) S.riser(seq.A, t, seq.stepDur * 16, 1);      // tension riser every 8 bars…
      if (bar % 8 === 0 && bar > 0) S.crash(seq.A, t, 0.9);           // …resolving on the downbeat
      if (bar % 4 === 2) S.boom(seq.A, t, 0.8);                       // distant thunder in the groove
    },
  },
  RAAT: {
    key: 'RAAT', bpm: () => actBpm('RAAT', 140), scale: MAJ, vol: 1,
    lo: P('X...X...X...X.x.'), hi: P('..x..x.x..x..x.x'), tasha: P('XxxxXxxxXxxxXxxx'),
    bass: P('x.x.x.x.x.x.x.x.'), bassOct: true, bassLen: 1.6,
    lead: { phrases: [LEAD.raatA, LEAD.raatB], bars: 2, vel: 1, bright: 1.08 },
    layers: { drone: 1, roar: 0.25, city: 0, birds: 0 },
    extra(seq, t, i, bar) {
      if (bar % 4 === 3 && i >= 12) S.tasha(seq.A, t + seq.stepDur / 2, 0.7); // 32nd-note fill
      if (i === 0 && bar % 8 === 0) S.crash(seq.A, t, 0.8);
    },
  },
  SUDDEN: {
    // the groove drops away: only a high tasha roll (the heartbeat is a synced SFX)
    key: 'SUDDEN', bpm: () => 120, scale: MAJ, vol: 1,
    layers: { drone: 0.5, roar: 0.4, city: 0, birds: 0 },
    extra(seq, t, i) {
      const k = seq.intensity;
      S.tasha(seq.A, t, 0.2 + 0.5 * k + (i % 4 === 0 ? 0.14 : 0));
      S.tasha(seq.A, t + seq.stepDur / 2, 0.14 + 0.45 * k);
      if (i === 0) {
        // a thin, rising tension tone
        const f = 587.33 * 2 ** (k * 0.5);
        const d = seq.stepDur * 16;
        S.tone(seq.A, seq.A.music, t, { f0: f, dur: d, peak: 0.03 + 0.03 * k, attack: 0.3, hold: d * 0.6 });
        S.tone(seq.A, seq.A.music, t, { f0: f * 1.012, dur: d, peak: 0.03 + 0.03 * k, attack: 0.3, hold: d * 0.6 });
      }
    },
  },
  PODIUM: {
    key: 'PODIUM', bpm: () => CFG.audio.PODIUM_BPM || 140, scale: MAJ, vol: 1,
    lo: P('X..x..X.X..x..X.'), hi: P('..x.x..x..x.x..x'), tasha: P('XxoxXxoxXxoxXxxx'),
    bass: P('X...x...X...x.x.'), bassOct: true, bassLen: 2.2,
    lead: { phrases: [LEAD.podiumA, LEAD.podiumB], bars: 2, vel: 1.05, bright: 1.05 },
    layers: { drone: 1, roar: 0, city: 0, birds: 0 },
    extra(seq, t, i, bar) {
      if (i === 0 && bar % 4 === 0) S.crash(seq.A, t, 0.9);
    },
  },
};

export class Sequencer {
  constructor(A) {
    this.A = A;
    this.arr = ARR.LOBBY;
    this.pending = null;
    this.pendingNow = false;
    this.pendingAt = 0;
    this.next = 0;            // audio time of the next unscheduled 16th
    this.step = 0;
    this.bar = 0;
    this.started = false;
    this.arrStart = 0;
    this.stepDur = 60 / this.arr.bpm() / 4;
    this.intensity = 0;       // 0..1 through sudden death
    this.lastFreq = 0;
  }

  /** The arrangement we are playing or about to switch to. */
  get key() {
    return (this.pending || this.arr).key;
  }

  /**
   * Switch arrangement. By default the change lands on the next beat.
   * `now` switches at the next 16th; `at` (audio time) delays the new groove's
   * first downbeat, e.g. to the landing of a drum fill.
   */
  set(key, { now = false, at = 0 } = {}) {
    const a = ARR[key] || ARR.LOBBY;
    if (a === this.arr && !this.pending) return;
    this.pending = a;
    this.pendingNow = now || at > 0;
    this.pendingAt = at;
  }

  schedule(horizon = 0.28) {
    const now = this.A.ctx.currentTime;
    if (!this.started || this.next < now - 0.4) {
      // first run, or we stalled (hidden tab, pause): pick the beat back up cleanly
      this.next = now + 0.06;
      this.started = true;
      this.step = 0;
    }
    const until = now + horizon;
    let guard = 0;
    while (this.next < until && guard++ < 96) {
      if (this.pending && (this.pendingNow || this.step % 4 === 0)) {
        this.arr = this.pending;
        this.pending = null;
        this.step = 0;
        this.bar = 0;
        this.lastFreq = 0;
        if (this.pendingAt > this.next) this.next = this.pendingAt;
        this.pendingAt = 0;
        this.arrStart = this.next;
        if (this.next >= until) break;
      }
      this.stepDur = 60 / this.arr.bpm() / 4;
      this._play(this.next, this.step, this.bar);
      this.next += this.stepDur;
      if (++this.step >= 16) {
        this.step = 0;
        this.bar++;
      }
    }
  }

  _play(t, i, bar) {
    const a = this.arr;
    const A = this.A;
    const v = a.vol ?? 1;
    // a touch of swing on the off 16ths keeps it from sounding like a machine
    const tt = t + (i % 2 ? this.stepDur * (CFG.audio.SWING || 0) : 0);
    if (a.lo && a.lo[i]) S.dholLow(A, tt, a.lo[i] * v);
    if (a.hi && a.hi[i]) S.dholHigh(A, tt, a.hi[i] * v);
    if (a.tasha && a.tasha[i]) S.tasha(A, tt, a.tasha[i] * v);
    if (a.shaker && a.shaker[i]) S.shaker(A, tt, a.shaker[i] * v);
    if (a.bass && a.bass[i]) {
      S.bassNote(A, tt, D2 * (a.bassOct && i % 4 === 2 ? 2 : 1), this.stepDur * (a.bassLen || 3), a.bass[i] * v);
    }
    if (a.lead) this._lead(tt, i, bar);
    if (a.extra) a.extra(this, tt, i, bar);
  }

  _lead(t, i, bar) {
    const a = this.arr;
    const L = a.lead;
    const b = bar % L.bars;
    if (b >= 2) return;                       // phrases are two bars; the rest of the cycle breathes
    const phrase = L.phrases[Math.floor(bar / L.bars) % L.phrases.length];
    const pos = b * 16 + i;
    if (pos === 0) this.lastFreq = 0;
    const n = phrase.get(pos);
    if (!n) return;
    const f = hz(a.scale, n[0]);
    const slide = this.lastFreq && Math.abs(Math.log2(f / this.lastFreq)) < 0.45 ? this.lastFreq : 0;
    S.shehnai(A_OF(this), t, f, n[1] * this.stepDur * 0.92, L.vel * (a.vol ?? 1), { from: slide, soft: L.soft, bright: L.bright });
    this.lastFreq = f;
  }
}

const A_OF = (seq) => seq.A;
