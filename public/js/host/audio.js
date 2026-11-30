// Big-screen sound — "the stadium PA". Everything is synthesised in Web Audio:
// an escalating dhol + tasha groove, wind, the pench screech, cuts, crowd
// shouts and every big moment. It listens to the game bus and reads game
// state; it never changes it.
//
// Interface (main.js / commands.js):
//   new HostAudio(game) · unlock() · update(dt) · setMaster(v) · setMusic(on) · setSfx(on)
//   play(name) · state() → { vol, music, sfx, unlocked }
//
// Files: audio/graph.js (mixer + limiter), audio/music.js (sequencer),
//        audio/synth.js (every sound).
import { CFG } from '../config.js';
import { buildGraph } from './audio/graph.js';
import { Sequencer } from './audio/music.js';
import * as S from './audio/synth.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const rnd = (a, b) => a + Math.random() * (b - a);

export class HostAudio {
  constructor(game) {
    this.g = game;
    this.vol = CFG.audio.MASTER;
    this.music = true;
    this.sfx = true;
    this.ctx = null;
    this.A = null;            // mixer graph
    this.seq = null;          // music sequencer
    this.L = null;            // continuous layers (drone, wind, screech…)
    this.samples = {};        // optional recorded shouts by category
    this._last = {};          // rate limiting: last play time per sound
    this._live = {};          // rate limiting: end times of sounding voices
    this._take = {};
    this._cue = null;         // { key, at } — next arrangement lands at this audio time
    this._acc = 0;
    this._warned = false;
    this._bind();

    // Browsers keep audio suspended until a gesture; any later one wakes it.
    const wake = () => {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    };
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
    // The music keeps time even when frames stall (hidden tab, heavy frame).
    setInterval(() => this._tick(), 90);
  }

  get unlocked() {
    return !!this.ctx && this.ctx.state === 'running';
  }

  /** Create / resume the AudioContext. Call from a user gesture. */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC({ latencyHint: 'interactive' });
      } catch {
        try { this.ctx = new AC(); } catch { return; }
      }
      const a = CFG.audio;
      this.A = buildGraph(this.ctx, {
        master: this.vol, music: this.music ? a.MUSIC : 0, sfx: this.sfx ? a.SFX : 0, voice: this.sfx ? a.VOICE : 0,
      });
      this.seq = new Sequencer(this.A);
      this._layers();
      this._loadVoices();
    }
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  }

  // ───────────────────────── mixer controls ─────────────────────────

  setMaster(v) {
    this.vol = clamp(Number(v) || 0, 0, 1);
    if (this.A) this.A.master.gain.setTargetAtTime(this.vol, this.ctx.currentTime, 0.05);
  }

  setMusic(on) {
    this.music = !!on;
    if (this.A) this.A.music.gain.setTargetAtTime(this.music ? CFG.audio.MUSIC : 0, this.ctx.currentTime, 0.08);
  }

  setSfx(on) {
    this.sfx = !!on;
    if (!this.A) return;
    const t = this.ctx.currentTime;
    this.A.sfx.gain.setTargetAtTime(this.sfx ? CFG.audio.SFX : 0, t, 0.08);
    this.A.voice.gain.setTargetAtTime(this.sfx ? CFG.audio.VOICE : 0, t, 0.08);
  }

  state() {
    return { vol: this.vol, music: this.music, sfx: this.sfx, unlocked: this.unlocked };
  }

  /** Current output peak (0..1) at the speakers — used by the debug overlay and tests. */
  peak() {
    const A = this.A;
    if (!A || !A.analyser) return 0;
    A.analyser.getFloatTimeDomainData(A.meter);
    let p = 0;
    for (let i = 0; i < A.meter.length; i++) {
      const v = Math.abs(A.meter[i]);
      if (v > p) p = v;
    }
    return p;
  }

  /** One-shots by name. The admin console uses 'cheer' and 'fill'. */
  play(name) {
    if (!this.unlocked) return false;
    const A = this.A;
    const t = this.ctx.currentTime + 0.03;
    switch (name) {
      case 'cheer': this._cheer(t, 1); break;
      case 'fill': S.drumFill(A, t, 0.8, 1, A.sfx); break;
      case 'kaipoche': this._voice('kaipoche', t, 0, 1); break;
      case 'lapet': this._voice('lapet', t, 0, 1); break;
      case 'fanfare': S.fanfare(A, t); break;
      case 'horn': S.endHorn(A, t); break;
      case 'roar': S.roar(A, t); break;
      case 'thunder': S.thunder(A, t); break;
      case 'firework': S.firework(A, t, { whistle: true }); break;
      case 'heartbeat': S.heartbeat(A, t); break;
      case 'beep': S.beep(A, t); break;
      case 'snap': S.snap(A, t, { pitch: rnd(0.8, 1.3) }); break;
      default: return false;
    }
    return true;
  }

  // ───────────────────────── continuous layers ─────────────────────────

  _layers() {
    const ctx = this.ctx;
    const A = this.A;
    const L = (this.L = {});
    const gain = (v, dest) => {
      const g = ctx.createGain();
      g.gain.value = v;
      if (dest) g.connect(dest);
      return g;
    };
    const filt = (type, f, q) => {
      const b = ctx.createBiquadFilter();
      b.type = type;
      b.frequency.value = f;
      b.Q.value = q;
      return b;
    };
    const loop = (buf) => {
      const s = ctx.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      s.start(0, Math.random() * (buf.duration - 0.1));
      return s;
    };

    // drone: tonic + fifth, slowly breathing
    L.drone = gain(0, A.music);
    const dlp = filt('lowpass', 430, 0.9);
    dlp.connect(L.drone);
    for (const [f, lvl, det] of [[73.42, 0.5, -4], [73.42, 0.5, 5], [110, 0.32, 0], [146.83, 0.24, 3]]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = det;
      o.connect(gain(lvl, dlp));
      o.start();
    }
    const dl = ctx.createOscillator();
    dl.frequency.value = 0.07;
    dl.connect(gain(120, dlp.frequency));
    dl.start();

    // wind: filtered noise that follows the game's wind strength
    L.wind = gain(0, A.sfx);
    L.windF = filt('bandpass', 400, 0.8);
    loop(A.noise).connect(L.windF);
    L.windF.connect(L.wind);
    L.whistle = gain(0, A.sfx);
    L.whistleF = filt('bandpass', 1700, 9);
    loop(A.noise).connect(L.whistleF);
    L.whistleF.connect(L.whistle);

    // storm roar (AANDHI) and morning city air (SAVAR / lobby)
    L.roar = gain(0, A.music);
    const rf = filt('lowpass', 260, 0.7);
    loop(A.pink).connect(rf);
    rf.connect(L.roar);
    L.city = gain(0, A.music);
    const cf = filt('bandpass', 520, 0.35);
    loop(A.pink).connect(cf);
    cf.connect(L.city);

    // pench screech: narrow-band noise with a rasping amplitude wobble — "zzzrr"
    L.screech = gain(0, A.sfx);
    L.scrAM = gain(0.55, L.screech);
    L.scrF1 = filt('bandpass', 1200, 10);
    L.scrF2 = filt('bandpass', 1800, 13);
    const src = loop(A.noise);
    src.connect(L.scrF1);
    src.connect(L.scrF2);
    L.scrF1.connect(L.scrAM);
    L.scrF2.connect(gain(0.6, L.scrAM));
    L.scrLfo = ctx.createOscillator();
    L.scrLfo.type = 'sawtooth';
    L.scrLfo.frequency.value = 40;
    L.scrLfo.connect(gain(0.45, L.scrAM.gain));
    L.scrLfo.start();
  }

  // ───────────────────────── recorded shouts (optional) ─────────────────────────

  /**
   * Recorded "KAI PO CHE!" / "LAPET!" shouts are optional. They are listed in
   * /audio/voices.json so nothing is probed blindly (no 404 noise); until
   * some exist the synthesised crowd is used.
   */
  async _loadVoices() {
    const url = CFG.audio.VOICE_MANIFEST;
    if (!url) return;
    let files = [];
    try {
      const r = await fetch(url, { cache: 'no-cache' });
      if (!r.ok) return;
      const j = await r.json();
      files = Array.isArray(j) ? j : Array.isArray(j.files) ? j.files : [];
    } catch {
      return;
    }
    const cats = CFG.audio.VOICE_FILES || {};
    for (const f of files) {
      if (typeof f !== 'string' || !/^[\w-]+\.(webm|mp3|m4a|ogg|wav)$/i.test(f)) continue;
      const base = f.replace(/\.[^.]+$/, '').toLowerCase();
      const cat = Object.keys(cats).find((k) => cats[k].includes(base))
        || ['kaipoche', 'lapet', 'cheer'].find((k) => base.startsWith(k));
      if (!cat) continue;
      try {
        const r = await fetch(`/audio/${f}`);
        if (!r.ok) continue;
        const buf = await this.ctx.decodeAudioData(await r.arrayBuffer());
        (this.samples[cat] || (this.samples[cat] = [])).push(buf);
      } catch {
        /* unreadable file: keep the synth fallback */
      }
    }
  }

  _sample(cat, t, pan, vel) {
    const list = this.samples[cat];
    if (!list || !list.length) return false;
    let i = (Math.random() * list.length) | 0;
    if (list.length > 1 && i === this._take[cat]) i = (i + 1) % list.length;
    this._take[cat] = i;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = list[i];
    src.playbackRate.value = rnd(0.92, 1.1);          // random pitch shift per shout
    const g = ctx.createGain();
    g.gain.value = 0.9 * vel;
    src.connect(g);
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = clamp(pan, -1, 1);
      g.connect(p);
      p.connect(this.A.voice);
    } else {
      g.connect(this.A.voice);
    }
    src.start(t);
    return true;
  }

  _voice(cat, t, pan, vel = 1) {
    if (this._sample(cat, t, pan, vel)) return;
    const n = cat === 'lapet' ? 3 : 4;
    let take = (Math.random() * n) | 0;
    if (take === this._take[cat]) take = (take + 1) % n;
    this._take[cat] = take;
    if (cat === 'lapet') S.shoutLapet(this.A, t, { pan, vel, take });
    else S.shoutKaiPoChe(this.A, t, { pan, vel, take });
  }

  _cheer(t, vel) {
    if (!this._sample('cheer', t, 0, vel)) S.cheer(this.A, t, 2.6, vel);
  }

  // ───────────────────────── rate limiting ─────────────────────────

  /**
   * True if sound `name` may play now: at least `gap` seconds since its last
   * play and fewer than `max` still sounding (each lasting ~`life` seconds).
   */
  _gate(name, gap, max = 0, life = 0) {
    const now = this.ctx.currentTime;
    if (now - (this._last[name] ?? -100) < gap) return false;
    if (max) {
      const live = this._live[name] || (this._live[name] = []);
      while (live.length && live[0] <= now) live.shift();
      if (live.length >= max) return false;
      live.push(now + life);
    }
    this._last[name] = now;
    return true;
  }

  _pan(x) {
    return clamp(((x ?? this.g.W / 2) / this.g.W) * 2 - 1, -1, 1) * 0.85;
  }

  // ───────────────────────── game events ─────────────────────────

  _bind() {
    const g = this.g;
    const a = CFG.audio;
    const lead = () => (a.HOST_SYNC === false ? 0 : (a.SYNC_LEAD_MS || 0) / 1000); // stay in time with the phones
    const on = (type, fn) => g.bus.on(type, (e) => {
      if (!this.unlocked) return;
      try {
        fn(e || {}, this.ctx.currentTime + 0.02, this.A);
      } catch (err) {
        if (!this._warned) { this._warned = true; console.warn('audio event failed', type, err); }
      }
    });

    // ── cuts ──
    on('cut', (e, t, A) => {
      const pan = this._pan(e.x);
      if (e.raja) return;                               // the Raja's fall has its own moment
      const big = e.bonus > 0;
      if (this._gate('snap', a.SNAP_GAP, a.MAX_SNAPS, 0.25)) S.snap(A, t, { pan, pitch: rnd(0.78, 1.32), big });
      if (this._gate('fall', 0.2, 3, 0.8)) S.fallWhoosh(A, t + 0.07, { pan, pitch: rnd(0.85, 1.2) });
      if (e.why === 'raja') {
        if (this._gate('growl', 1.2)) S.growl(A, t + 0.05, 0.5, 0.8, pan);
        return;
      }
      if (this._gate('shout', big ? 0.3 : a.SHOUT_GAP, a.MAX_SHOUTS, 0.9)) this._voice('kaipoche', t + 0.06, pan * 0.7, big ? 1.15 : 1);
      if (big && this._gate('stab', 0.4)) S.stab(A, t + 0.03, 1, pan);
    });
    on('lapet', (e, t, A) => {
      const pan = this._pan(e.x);
      if (this._gate('snap', a.SNAP_GAP, a.MAX_SNAPS, 0.25)) S.snap(A, t, { pan, pitch: rnd(0.6, 0.9), vel: 0.8 });
      if (this._gate('lapet', a.SHOUT_GAP * 1.4, 1, 0.9)) this._voice('lapet', t + 0.06, pan * 0.7, 0.95);
    });

    // ── round flow ──
    on('count', (e, t, A) => S.beep(A, t + lead(), 880, 0.16, 1));
    on('go', (e, t, A) => S.goHit(A, t + lead()));
    on('act', (e, t, A) => {
      const key = e.act && e.act.key;
      if (!key) return;
      if (e.index === 0) {
        // round start: the GO hit is the stinger; the morning groove begins on it
        this._cue = { key, at: t + lead() };
        return;
      }
      // stinger: a drum fill that lands exactly on the new groove's first downbeat
      const start = Math.max(t, this.seq.started ? this.seq.next : t);
      const land = S.drumFill(A, start, 0.62, 1, A.sfx);
      S.whoosh(A, start, { dur: 0.75, up: true, vel: 1.1 });
      this._cue = { key, at: land };
    });
    on('sudden', (e, t, A) => {
      S.drop(A, t);
      this._cue = { key: 'SUDDEN', at: t + 0.7 };
    });
    on('heartbeat', (e, t, A) => S.heartbeat(A, t + lead()));
    on('roundEnd', (e, t, A) => S.endHorn(A, t + lead()));
    on('podium', (e, t, A) => {
      // drum roll under the rising podium, then everything hits back
      const start = t + lead();
      const land = S.roll(A, start, 1.5, 1, A.sfx);
      S.dholLow(A, land, 1.2, A.sfx);
      S.crash(A, land, 1, A.sfx);
      this._cheer(land + 0.05, 1);
      this._cue = { key: 'PODIUM', at: land };
    });

    // ── raja ──
    on('rajaCrowned', (e, t, A) => { if (this._gate('fanfare', 1.5)) S.fanfare(A, t); });
    on('rajaHit', (e, t, A) => { if (this._gate('impact', 0.25)) S.impact(A, t, this._pan(e.k && e.k.x)); });
    on('garjana', (e, t, A) => { if (this._gate('roar', 1)) S.roar(A, t, this._pan(e.k && e.k.x)); });
    on('rajaFall', (e, t, A) => {
      S.slowFall(A, t, 1.9);                            // slow-motion audio…
      for (let i = 0; i < 6; i++) S.firework(A, t + 0.1 + i * 0.14, { vel: 0.9 }); // …fireworks with the visuals…
      S.chime(A, t + lead(), 0.9);                      // (in time with every phone in the room)
      this._cheer(t + 1.0, 1.1);                        // …and the crowd
    });
    on('sher', (e, t, A) => {
      if (!this._gate('sher', 0.8)) return;
      const pan = this._pan(e.k && e.k.x);
      S.growl(A, t, 0.55, 0.9, pan);
      S.stab(A, t + 0.08, 0.8, pan);
    });
    on('gradeUp', (e, t, A) => { if (this._gate('sparkle', 0.12, 3, 0.3)) S.sparkle(A, t, this._pan(e.k && e.k.x)); });

    // ── sky ──
    on('fireworks', (e, t, A) => {
      const n = clamp((e && e.n) || 5, 1, 12);
      for (let i = 0; i < n; i++) S.firework(A, t + i * 0.14, { whistle: i % 3 === 0 });
    });
    on('lightning', (e, t, A) => { if (this._gate('thunder', 1.5)) S.thunder(A, t + 0.08, { pan: this._pan(e.x) }); });
    on('eventWarn', (e, t, A) => { if (this._gate('alarm', 0.8)) S.alarm(A, t); });
    on('eventStart', (e, t, A) => {
      const dir = (e.ev && e.ev.dir) || 1;
      if (e.kind === 'kabutar') S.flutter(A, t, dir, 3.2);
      else if (e.kind === 'downdraft') S.suck(A, t, 1.7);
      else if (e.kind === 'gust') S.whoosh(A, t, { dur: 3.2, lo: 250, hi: 2400, up: true, vel: 1.4, sweep: dir });
      else if (e.kind === 'golden') S.shimmer(A, t, 1.7, 1);
    });
    on('golden', (e, t, A) => S.chime(A, t, 1));
    on('gust', (e, t, A) => {
      if (this._gate('gust', 2.5)) S.whoosh(A, t, { dur: 1.7, vel: 0.5, up: true, sweep: Math.cos(e.gustAngle || 0) >= 0 ? 1 : -1 });
    });

    // ── small stuff (rate-limited hard: up to 60 kites) ──
    on('tug', (k, t, A) => { if (this._gate('tick', a.TUG_GAP)) S.tick(A, t, this._pan(k.x)); });
    on('join', (k, t, A) => { if (!k.bot && this._gate('pop', 0.09)) S.pop(A, t, this._pan(k.ax)); });
  }

  // ───────────────────────── per-frame ─────────────────────────

  update(dt) {
    if (!this.unlocked) return;
    this._tick();
    this._acc += dt;
    if (this._acc < 0.07) return;          // layers move at ~14 Hz, smoothed by the audio params
    const acc = this._acc;
    this._acc = 0;

    const g = this.g;
    const L = this.L;
    const A = this.A;
    const t = this.ctx.currentTime;
    const ly = this.seq.arr.layers;
    const quiet = g.paused ? 0.25 : 1;

    L.drone.gain.setTargetAtTime(ly.drone * 0.06 * quiet, t, 0.6);
    L.roar.gain.setTargetAtTime(ly.roar * 0.2 * quiet, t, 1.2);
    L.city.gain.setTargetAtTime(ly.city * 0.08 * quiet, t, 1.5);

    // wind follows the sim (downdrafts push it up too)
    const wd = g.wind;
    const w = clamp(wd.strength * wd.gust + Math.abs(wd.fy || 0) * 0.25, 0, 1.2);
    L.wind.gain.setTargetAtTime((0.02 + w * 0.45) * quiet, t, 0.25);
    L.windF.frequency.setTargetAtTime(260 + w * 1100, t, 0.3);
    L.whistle.gain.setTargetAtTime(Math.max(0, w - 0.28) * 0.8 * quiet, t, 0.3);
    L.whistleF.frequency.setTargetAtTime(1300 + w * 900 + Math.sin(t * 1.7) * 160, t, 0.2);

    // pench screech: pitch and level rise with the hottest fight
    let heat = 0;
    let n = 0;
    for (const c of g.contests.values()) {
      if (!c.crossing) continue;
      n++;
      const h = Math.abs(c.m);
      if (h > heat) heat = h;
    }
    const rj = g.raja;
    if (rj && rj.attackers.length) {
      n += rj.attackers.length;
      heat = Math.max(heat, Math.abs(rj.m));
    }
    heat = clamp(heat, 0, 1);
    const live = n > 0 && !g.paused && g.phase !== 'podium';
    const level = live ? (0.07 + 0.93 * heat ** 1.6) * Math.min(1, 0.65 + n * 0.07) : 0;
    L.screech.gain.setTargetAtTime(level * (CFG.audio.SCREECH ?? 0.75), t, 0.08);
    const f = 900 + heat * 2300;
    L.scrF1.frequency.setTargetAtTime(f, t, 0.09);
    L.scrF2.frequency.setTargetAtTime(f * 1.52, t, 0.09);
    L.scrLfo.frequency.setTargetAtTime(32 + heat * 55, t, 0.12);

    // morning life
    if (ly.birds && !g.paused && Math.random() < ly.birds * acc) S.chirp(A, t + 0.02);
    if (ly.city && !g.paused && Math.random() < 0.07 * acc) S.cycleBell(A, t + 0.02);
  }

  /** Keeps the arrangement in step with the game and feeds the sequencer. */
  _tick() {
    if (!this.unlocked) return;
    const g = this.g;
    const seq = this.seq;
    const want = g.phase === 'lobby' ? 'LOBBY'
      : g.phase === 'countdown' ? 'COUNT'
        : g.phase === 'podium' ? 'PODIUM'
          : g.sudden ? 'SUDDEN'
            : g.actCfg ? g.actCfg.key : 'LOBBY';
    if (want !== seq.key) {
      const cue = this._cue && this._cue.key === want ? this._cue : null;
      // stingers decide exactly when the new groove lands; otherwise it changes on the beat
      seq.set(want, cue ? { at: cue.at } : { now: want === 'SUDDEN' || want === 'COUNT' });
      this._cue = null;
    }
    const sd = CFG.SUDDEN_DEATH_SECONDS * ((g.roundLen || 180) / 180);
    seq.intensity = g.sudden ? clamp(1 - (g.left || 0) / sd, 0, 1) : 0;
    if (!g.paused) seq.schedule(document.hidden ? 1.4 : 0.28);
  }
}
