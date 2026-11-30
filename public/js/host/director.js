// Camera director. Decides WHAT to look at; the renderers decide how.
//
// Every frame `update()` refreshes `director.view`, which both renderers read:
//
//   view.shot    'wide' | 'follow' | 'pench' | 'raja' | 'replay' | 'podium'
//   view.target  the kite being followed (follow / raja), else null
//   view.focus   { x, y }  world point of interest (eased)
//   view.cam     { x, y, z }  eased 2D camera: centre + zoom (1 = whole sky)
//   view.dim     0..1  how strongly to dim everything except the focus
//   view.label   banner text ("🎥 RAVI — 4 cuts, Kaanch") or ''
//   view.color   CSS colour for the banner accent
//   view.pip     null | { x, y, z, name, color, id }   pinned picture-in-picture kite
//   view.replay  null | { p (0..1), tracks:[{ k, ax, ay, pts:Float32Array }] }  slow-mo ghost of the last cut
//   view.manual  true while an admin override is active
//   view.since   seconds the current shot has been on screen
//
// The 3D renderer maps `shot` to its own cameras (follow cam behind the kite,
// pench cam orbiting `focus`, raja cam framing `target` + attackers, podium orbit)
// and ignores `cam`.
import { CFG } from '../config.js';
import { clamp, damp, rand } from './util.js';
import { effGrade } from './pench.js';

const HIST = 34; // ~1.1 s of positions per kite at 30 Hz, for replays

export class Director {
  constructor(game) {
    this.g = game;
    this.auto = true;
    this.shot = 'wide';
    this.target = null;
    this.fight = null;          // contest being watched (pench shot)
    this.until = 0;             // real time when AUTO may pick again
    this.started = 0;
    this.manualUntil = 0;
    this.sinceWide = 0;
    this.pipId = null;
    this.lastReplayAt = -1;
    this.replay = null;
    this.hist = new Map();      // kite id → { p:Float32Array, n, i, t }
    this.view = {
      shot: 'wide', target: null, focus: { x: game.W / 2, y: 0.5 },
      cam: { x: game.W / 2, y: 0.5, z: 1 }, dim: 0, label: '', color: '#fff',
      pip: null, replay: null, manual: false, since: 0,
    };
    const b = game.bus;
    b.on('cut', (e) => this._onCut(e));
    b.on('remove', (k) => {
      this.hist.delete(k.id);
      if (this.target === k) this.wide();
      if (this.pipId === k.id) this.pipId = null;
    });
    b.on('rajaFall', (e) => this._hold('follow', e.k, 4.5));   // stay on the falling Raja
    b.on('rajaCrowned', (e) => this._hold('raja', e.k, 5));
    b.on('phase', (e) => {
      if (e.phase === 'podium') this._set('podium', null, CFG.PODIUM_SECONDS + 1);
      else if (this.shot === 'podium') this.wide();
    });
    b.on('act', () => { if (!this.view.manual) this._set('wide', null, 3); });
  }

  // ───────────────────────── admin / keyboard ─────────────────────────

  setAuto(on) {
    this.auto = !!on;
    if (!this.auto && !this.view.manual) this.wide();
  }

  /** MANUAL: focus a kite until released or for MANUAL_HOLD seconds. */
  focus(id) {
    const k = this.g.kites.get(id);
    if (!k) return false;
    this._set(k.raja ? 'raja' : 'follow', k, CFG.director.MANUAL_HOLD);
    this.manualUntil = this.g.real + CFG.director.MANUAL_HOLD;
    this.g.bus.emit('spotlight', { k });
    return true;
  }

  /** Wide shot now; releases any manual focus. */
  wide() {
    this.manualUntil = 0;
    this._set('wide', null, this.auto ? rand(3, 5) : 1e9);
  }

  pip(id) {
    const k = id == null ? null : this.g.kites.get(id);
    this.pipId = k ? k.id : null;
    if (k) this.g.bus.emit('spotlight', { k });
    return true;
  }

  // ───────────────────────── internals ─────────────────────────

  _set(shot, target, secs) {
    const g = this.g;
    if (shot !== this.shot || target !== this.target) this.started = g.real;
    this.shot = shot;
    this.target = target;
    this.fight = null;
    this.replay = null;
    this.until = g.real + secs;
    if (shot === 'wide') this.sinceWide = 0;
  }

  /** A must-see moment: take the camera (unless an admin is driving). */
  _hold(shot, k, secs) {
    if (this.g.real < this.manualUntil) return;
    this._set(shot, k, secs);
  }

  _onCut(e) {
    // freeze the last second of both kites for a possible replay
    const tracks = [];
    for (const k of [e.winner, e.loser]) {
      const h = this.hist.get(k.id);
      if (!h || h.n < 6) continue;
      const pts = new Float32Array(h.n * 2);
      for (let j = 0; j < h.n; j++) {
        const src = (h.i - h.n + j + HIST * 2) % HIST;
        pts[j * 2] = h.p[src * 2];
        pts[j * 2 + 1] = h.p[src * 2 + 1];
      }
      tracks.push({ k, ax: k.ax, ay: k.ay, pts });
    }
    this.lastCut = { at: this.g.real, x: e.x, y: e.y, winner: e.winner, loser: e.loser, tracks, big: e.bonus > 0 || e.raja };
  }

  _record(dt) {
    for (const k of this.g.list) {
      if (k.state !== 'fly') continue;
      let h = this.hist.get(k.id);
      if (!h) this.hist.set(k.id, (h = { p: new Float32Array(HIST * 2), n: 0, i: 0, t: 0 }));
      h.t -= dt;
      if (h.t > 0) continue;
      h.t = 1 / 30;
      h.p[h.i * 2] = k.x;
      h.p[h.i * 2 + 1] = k.y;
      h.i = (h.i + 1) % HIST;
      if (h.n < HIST) h.n++;
    }
  }

  /** AUTO: pick the most interesting thing happening right now. */
  _pick() {
    const g = this.g;
    const d = CFG.director;
    const secs = rand(d.SHOT_MIN, d.SHOT_MAX);
    this.sinceWide++;

    if (g.phase === 'podium') return this._set('podium', null, 5);
    // a regular breather so the room can find their own kites
    if (this.sinceWide >= d.WIDE_EVERY || g.phase === 'countdown' || g.list.length < 2) return this._set('wide', null, secs);

    // 1. Raja fights, by number of attackers
    const rj = g.raja;
    if (rj && rj.k.state === 'fly' && (rj.attackers.length > 0 || Math.random() < 0.5)) return this._set('raja', rj.k, secs);

    // 2. the biggest active pench (heat × pull)
    let best = null;
    let bestScore = 0.25;
    for (const c of g.contests.values()) {
      if (!c.crossing) continue;
      const s = Math.abs(c.m) + c.age * 0.15 + (c.a.sher || c.b.sher ? 0.4 : 0);
      if (s > bestScore) { bestScore = s; best = c; }
    }
    if (best) {
      this._set('pench', null, Math.min(secs, 5));
      this.fight = best;
      return undefined;
    }

    // 3. a Sher on a streak
    let sher = null;
    for (const k of g.list) if (k.sher && k.state === 'fly' && (!sher || k.streak > sher.streak)) sher = k;
    if (sher && sher !== this.target) return this._set('follow', sher, secs);

    // 4. a fresh KAI PO CHE replay of the last cut
    const lc = this.lastCut;
    if (lc && lc.at !== this.lastReplayAt && g.real - lc.at < 6 && lc.tracks.length === 2) {
      this.lastReplayAt = lc.at;
      this._set('replay', null, d.REPLAY_TIME);
      this.replay = { p: 0, tracks: lc.tracks, x: lc.x, y: lc.y, winner: lc.winner };
      return undefined;
    }

    // 5. wide
    return this._set('wide', null, secs);
  }

  update(dtReal) {
    const g = this.g;
    const v = this.view;
    const d = CFG.director;
    this._record(dtReal * g.timeScale);

    const manual = g.real < this.manualUntil;
    if (!manual && this.manualUntil) { this.manualUntil = 0; this.until = 0; }
    v.manual = manual;

    // a target that got cut or left ends the shot early (but never before it has had a moment)
    if (this.target && (!g.kites.has(this.target.id) || (this.target.state !== 'fly' && g.real - this.started > 1.2))) {
      if (!manual || !g.kites.has(this.target.id)) this.until = 0;
    }
    if (this.fight && !g.contests.has(this.fight.key) && g.real - this.started > 1.5) this.until = Math.min(this.until, g.real + 0.8);

    if (g.real >= this.until) {
      if (this.auto || g.phase === 'podium') this._pick();
      else this._set('wide', null, 1e9);
    }

    // ── resolve the shot into a focus point + 2D camera ──
    let fx = g.W / 2;
    let fy = 0.5;
    let z = 1;
    let dim = 0;
    let label = '';
    let color = '#fff';
    const t = this.target;

    switch (this.shot) {
      case 'follow':
      case 'raja':
        if (t) {
          fx = t.x;
          fy = t.y + 0.04;
          z = this.shot === 'raja' ? d.ZOOM_MIN : (d.ZOOM_MIN + d.ZOOM_MAX) / 2;
          dim = this.shot === 'raja' ? 0.35 : 0.55;
          color = t.raja ? '#ffcf3a' : t.color.css;
          if (this.shot === 'raja' && g.raja) {
            const n = g.raja.attackers.length;
            // widen to keep the gang in frame
            for (const a of g.raja.attackers) { fx += (a.x - t.x) / (n + 1) * 0.5; fy += (a.y - t.y) / (n + 1) * 0.5; }
            label = `👑 RAJA ${t.name.toUpperCase()} — ${t.hp}/${t.hpMax} HP${n ? ` · ${n} attacking` : ''}`;
          } else {
            const bits = [`${t.cuts} cut${t.cuts === 1 ? '' : 's'}`, CFG.grades[effGrade(t)]];
            if (t.sher) bits.unshift(`SHER ×${t.streak}`);
            label = `🎥 ${t.name.toUpperCase()} — ${bits.join(', ')}`;
          }
        }
        break;
      case 'pench': {
        const c = this.fight;
        if (c) {
          fx = c.x;
          fy = c.y;
          z = d.ZOOM_MAX - 0.3;
          dim = 0.45;
          const lead = c.m >= 0 ? c.a : c.b;
          color = lead.color.css;
          label = `⚔️ ${c.a.name.toUpperCase()} vs ${c.b.name.toUpperCase()}`;
        }
        break;
      }
      case 'replay': {
        const r = this.replay;
        if (r) {
          r.p = clamp((g.real - this.started) / d.REPLAY_TIME, 0, 1);
          fx = r.x;
          fy = r.y;
          z = d.ZOOM_MAX;
          dim = 0.5;
          color = r.winner.color.css;
          label = `⏪ REPLAY — ${r.winner.name.toUpperCase()}`;
        }
        break;
      }
      default:
        // wide (and podium): a slow drift so the frame is never dead
        fx = g.W / 2 + Math.sin(g.real * 0.11) * 0.02;
        fy = 0.5;
        break;
    }

    const a = damp(d.EASE, dtReal);
    v.focus.x += (fx - v.focus.x) * a;
    v.focus.y += (fy - v.focus.y) * a;
    v.cam.x = v.focus.x;
    v.cam.y = v.focus.y;
    v.cam.z += (z - v.cam.z) * a;
    v.dim += (dim - v.dim) * a;
    v.shot = this.shot;
    v.target = t;
    v.fight = this.fight;
    v.label = label;
    v.color = color;
    v.replay = this.shot === 'replay' ? this.replay : null;
    v.since = g.real - this.started;

    // picture-in-picture
    const pk = this.pipId != null ? g.kites.get(this.pipId) : null;
    if (pk) {
      if (!v.pip) v.pip = { x: pk.x, y: pk.y, z: 2.6, name: pk.name, color: pk.color.css, id: pk.id };
      v.pip.id = pk.id;
      v.pip.name = pk.name;
      v.pip.color = pk.color.css;
      v.pip.x += (pk.x - v.pip.x) * damp(5, dtReal);
      v.pip.y += (pk.y + 0.03 - v.pip.y) * damp(5, dtReal);
    } else {
      v.pip = null;
      this.pipId = null;
    }
    return v;
  }
}
