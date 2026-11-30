// Phone sounds: a tiny Web Audio synth. Quiet and short on purpose — fifty
// phones playing loudly is noise. The exception is `sync()`: a room-wide cue
// every phone schedules for the same server instant.
export class PhoneAudio {
  constructor(volume = 0.5) {
    this.volume = volume;
    this.muted = false;
    this.ctx = null;
    this.out = null;
    this.zzz = null;
    this.noise = null;
  }

  /** Must be called from a user gesture (the Fly tap). */
  unlock() {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC({ latencyHint: 'interactive' });
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.ratio.value = 6;
        this.out = this.ctx.createGain();
        this.out.gain.value = this.muted ? 0 : this.volume;
        this.out.connect(comp).connect(this.ctx.destination);
        // one second of white noise, reused by every noisy sound
        const buf = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        this.noise = buf;
      }
      if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    } catch { /* no audio on this device */ }
  }

  get ready() {
    return !!this.ctx && this.ctx.state === 'running';
  }

  setMuted(m) {
    this.muted = !!m;
    if (this.out) this.out.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    if (this.muted) this.penchEnd();
  }

  // ── building blocks ──

  _tone(type, f0, f1, t, dur, gain, attack = 0.005) {
    const c = this.ctx;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  _noise(t, dur, gain, f0, f1, q = 1.2, type = 'bandpass') {
    const c = this.ctx;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const f = c.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.02, dur / 3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.out);
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.03);
  }

  _now() {
    return this.ctx.currentTime + 0.01;
  }

  // ── personal sounds ──

  tug() {
    if (!this.ready) return;
    const t = this._now();
    this._noise(t, 0.03, 0.25, 2600, 2600, 0.8, 'highpass');       // click
    this._noise(t + 0.01, 0.16, 0.16, 500, 1700, 1.4);             // whoosh
  }

  /** A rising "zzz" while your string is in a fight; `m` is the meter (-1..1). */
  penchStart() {
    if (!this.ready || this.zzz) return;
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 9;
    f.frequency.value = 700;
    const saw = c.createOscillator();
    saw.type = 'sawtooth';
    saw.frequency.value = 180;
    const sg = c.createGain();
    sg.gain.value = 0.12;
    const g = c.createGain();
    g.gain.value = 0.0001;
    g.gain.exponentialRampToValueAtTime(0.11, c.currentTime + 0.15);
    src.connect(f);
    saw.connect(sg).connect(f);
    f.connect(g).connect(this.out);
    src.start();
    saw.start();
    this.zzz = { src, saw, f, g };
  }

  penchMeter(m) {
    if (!this.zzz) return;
    const heat = Math.min(1, Math.abs(m));
    const t = this.ctx.currentTime;
    this.zzz.f.frequency.setTargetAtTime(650 + heat * 1700, t, 0.08);
    this.zzz.saw.frequency.setTargetAtTime(170 + heat * 260, t, 0.08);
    this.zzz.g.gain.setTargetAtTime(0.09 + heat * 0.1, t, 0.08);
  }

  penchEnd() {
    const z = this.zzz;
    if (!z) return;
    this.zzz = null;
    const t = this.ctx.currentTime;
    z.g.gain.cancelScheduledValues(t);
    z.g.gain.setTargetAtTime(0.0001, t, 0.04);
    z.src.stop(t + 0.25);
    z.saw.stop(t + 0.25);
  }

  /** You cut someone: a bright rising chime. */
  got() {
    if (!this.ready) return;
    const t = this._now();
    [1319, 1661, 1976, 2637].forEach((f, i) => this._tone('triangle', f, f, t + i * 0.07, 0.34, 0.2));
  }

  /** You were cut: a thud, then a falling whistle. */
  cut() {
    if (!this.ready) return;
    const t = this._now();
    this._tone('sine', 150, 46, t, 0.22, 0.6, 0.004);
    this._noise(t, 0.06, 0.3, 300, 120, 0.7, 'lowpass');
    this._tone('sine', 1500, 260, t + 0.08, 0.7, 0.14, 0.03);
  }

  gradeUp() {
    if (!this.ready) return;
    const t = this._now() + 0.25;
    [1568, 2093, 2637, 3136, 4186].forEach((f, i) => {
      this._tone('sine', f, f * 1.01, t + i * 0.055, 0.28, 0.13);
      this._tone('triangle', f * 2, f * 2, t + i * 0.055 + 0.02, 0.12, 0.04);
    });
  }

  crown() {
    if (!this.ready) return;
    const t = this._now();
    const notes = [523, 659, 784, 1047];
    notes.forEach((f, i) => {
      const last = i === notes.length - 1;
      this._tone('sawtooth', f, f, t + i * 0.13, last ? 0.7 : 0.16, 0.11, 0.015);
      this._tone('square', f / 2, f / 2, t + i * 0.13, last ? 0.7 : 0.16, 0.05, 0.015);
    });
  }

  roar() {
    if (!this.ready) return;
    const t = this._now();
    this._tone('sawtooth', 110, 48, t, 0.6, 0.3, 0.03);
    this._noise(t, 0.55, 0.25, 500, 120, 0.8, 'lowpass');
  }

  blip() {
    if (!this.ready) return;
    this._tone('triangle', 880, 990, this._now(), 0.09, 0.1);
  }

  // ── synced room sounds ──

  /**
   * Play `name` at the wall-clock instant `localMs` (already converted from
   * server time). Every phone in the room schedules the same instant.
   */
  sync(name, localMs) {
    if (!this.ready) return;
    const c = this.ctx;
    const lat = (c.outputLatency || c.baseLatency || 0);
    const delay = Math.max(0, (localMs - Date.now()) / 1000 - lat);
    if (delay > 3) return; // stale or bogus
    const t = c.currentTime + delay;
    switch (name) {
      case 'beep':
        this._tone('square', 880, 880, t, 0.14, 0.2, 0.004);
        this._tone('sine', 880, 880, t, 0.2, 0.25, 0.004);
        break;
      case 'go':
        this._tone('square', 1320, 1320, t, 0.42, 0.2, 0.004);
        this._tone('sine', 1320, 1320, t, 0.5, 0.28, 0.004);
        this._tone('sine', 1760, 1760, t + 0.04, 0.45, 0.14, 0.004);
        break;
      case 'heart':
        this._tone('sine', 78, 40, t, 0.16, 0.9, 0.004);
        this._tone('sine', 70, 38, t + 0.22, 0.18, 0.7, 0.004);
        break;
      case 'horn':
        for (const f of [220, 277.2, 329.6, 440]) {
          this._tone('sawtooth', f, f * 0.985, t, 1.1, 0.12, 0.04);
        }
        this._noise(t, 0.5, 0.06, 900, 500, 0.6);
        break;
      case 'chime':
        [880, 1320, 1760, 2640].forEach((f, i) => this._tone('sine', f, f, t + i * 0.01, 1.5 - i * 0.2, 0.2 / (i + 1), 0.004));
        [1174.7, 1568].forEach((f, i) => this._tone('sine', f, f, t + 0.28 + i * 0.14, 1.1, 0.16, 0.004));
        break;
      default:
        break;
    }
  }
}
