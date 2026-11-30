// The authoritative game. Everything here works on the 2D flight plane only;
// renderers, HUD, audio and networking read this state and listen to `bus`
// events but never change anything.
//
// Bus events (payloads are live objects — read, don't write):
//   join k · leave k · rejoin k · remove k · spawn k · respawn k · tug k · resize · gust wind
//   penchStart c · penchEnd c        c = { a, b, m (-1..1, + = a winning), x, y, crossing }
//   cut { winner, loser, x, y, why, bonus, points, gradeUp, out, wait }
//   lapet { k, why, x, y, out, wait }           (cut with no winner)
//   sher {k} · underdog {k} · gradeUp {k}       progression
//   see acts.js (round), raja.js (Raja) and events.js (sky events) for theirs
import { CFG } from '../config.js';
import { Emitter, kiteColor, clamp, damp, rand } from './util.js';
import { buildSkyline } from './skyline.js';
import { stepKite, updateString, stepFaller, STRING_PTS } from './physics.js';
import { stepPench, cutKite } from './pench.js';
import { initRound, stepRound } from './acts.js';
import { initRaja, stepRaja, crown, hitRaja } from './raja.js';

export class Game {
  constructor() {
    this.bus = new Emitter();
    this.W = 16 / 9;                // world width (= screen aspect); height is 1
    this.now = performance.now();   // real clock, ms
    this.time = 0;                  // sim seconds (slows during hit-stop / slow-mo)
    this.real = 0;                  // unscaled seconds since boot (UI animation clock)
    this.timeScale = 1;
    this.paused = false;

    /** @type {Map<number, object>} */
    this.kites = new Map();
    this.list = [];                 // kites in rooftop (anchor) order
    this.colorIdx = 0;
    this.skyline = buildSkyline();

    this.wind = {
      angle: 0, dx: 1, dy: 0, strength: 0.1, turb: 0.05, gust: 1,
      fx: 0, fy: 0,                 // global event force (downdraft)
      gustT: rand(4, 8), gustLeft: 0, gustAngle: 0,
    };
    this.fields = [];               // local force fields added by sky events
    this.zone = { on: false, k: 0, x0: 0, x1: this.W, y0: 0 };
    this.fallers = [];              // cut kites fluttering down
    this.ghosts = new Map();        // stats of players who dropped mid-round
    /** @type {Map<number, object>} active string fights */
    this.contests = new Map();
    this.frame = 0;
    this.feed = [];                 // kill feed, newest first (max 5)
    this.lastCut = null;
    this.hitStop = 0;               // ms of near-freeze left
    this.lastHitStop = -10;
    this.slowT = 0;                 // real seconds of slow-mo left
    this.slowScale = 1;
    this.sudden = false;            // sudden death: cut kites stay out
    this.left = 0;                  // seconds left in the round
    this.raja = null;               // { k, m, attackers[], hitters:Set, immune, cd } while a Raja flies
    this.events = null;             // SkyEvents (events.js) attaches itself here

    this.phase = 'lobby';           // lobby | countdown | play | podium
    this.act = -1;                  // index into CFG.acts, -1 outside a round
    initRound(this);
    initRaja(this);
  }

  /** Fresh scores and progression for a new round. */
  resetScores() {
    for (const k of this.list) {
      k.score = 0; k.cuts = 0; k.cutBy = 0; k.streak = 0; k.bestStreak = 0; k.deathStreak = 0;
      k.gradePts = 0; k.grade = 0; k.bestGrade = 0; k.boostT = 0;
      k.sher = false; k.hitRaja = false; k.cutRaja = false; k.undefeated = false;
      k.bestFlight = 0; k.flightT = 0;
    }
  }

  get actCfg() {
    return this.act >= 0 ? CFG.acts[this.act] : null;
  }

  /** May strings cut right now? */
  get cutting() {
    if (this.phase === 'play') return this.actCfg ? this.actCfg.cutting : false;
    return this.phase === 'lobby' && CFG.LOBBY_CUTS;
  }

  /** Do cuts count for score and progression right now? */
  get scoring() {
    return this.phase === 'play';
  }

  get respawnTime() {
    const a = this.actCfg;
    return this.phase === 'play' && a ? a.respawn : CFG.LOBBY_RESPAWN;
  }

  /**
   * Book-keeping for a cut: score, manja grades, Sher bounty, underdog and the
   * automatic Raja. Fills ev.points / ev.bonus / ev.gradeUp.
   */
  scoreCut(ev) {
    const { winner, loser } = ev;
    if (!this.scoring) return;
    const per = CFG.CUTS_PER_GRADE;

    const wasSher = loser.sher;
    loser.cutBy++;
    loser.streak = 0;
    loser.sher = false;
    loser.boostT = 0;
    // being cut drops one grade (never below Cotton)
    loser.grade = Math.max(0, loser.grade - 1);
    loser.gradePts = loser.grade * per;
    // cut again and again without a cut of your own → underdog boost next spawn
    loser.deathStreak++;
    if (loser.deathStreak >= CFG.UNDERDOG_DEATHS) loser.underdog = true;

    if (!winner) return;
    winner.cuts++;
    winner.streak++;
    winner.deathStreak = 0;
    winner.underdog = false;
    if (winner.streak > winner.bestStreak) winner.bestStreak = winner.streak;

    ev.points = this.actCfg ? this.actCfg.cutMult : 1;
    if (wasSher) ev.bonus = CFG.SHER_BOUNTY;
    winner.score += ev.points + ev.bonus;

    // +1 manja grade for every CUTS_PER_GRADE cuts
    if (winner.grade < 3) {
      winner.gradePts++;
      const grade = Math.min(3, Math.floor(winner.gradePts / per));
      if (grade > winner.grade) {
        winner.grade = grade;
        ev.gradeUp = true;
        if (grade > winner.bestGrade) winner.bestGrade = grade;
        this.bus.emit('gradeUp', { k: winner });
      }
    }

    // Sher: a streak puts a bounty on your head; a longer one makes you Raja
    if (!winner.raja) {
      if (!winner.sher && winner.streak >= CFG.SHER_STREAK) {
        winner.sher = true;
        this.bus.emit('sher', { k: winner });
      }
      if (winner.sher && winner.streak >= CFG.raja.AUTO_STREAK && !this.raja && !ev.raja) crown(this, winner);
    }
  }

  /** Leaderboard order: score, then fewer times cut, then more cuts. */
  ranked() {
    return [...this.list].sort((a, b) => b.score - a.score || a.cutBy - b.cutBy || b.cuts - a.cuts || a.idx - b.idx);
  }

  /** Cut a kite with no winner (pigeons, admin…). A Raja shrugs these off. */
  cut(k, why = 'event') {
    if (k.raja) return;
    cutKite(this, k, null, { why });
  }

  /** Give a kite a shield for `secs` seconds (admin, underdog). */
  shield(k, secs = CFG.UNDERDOG_SHIELD) {
    if (k.state !== 'fly') this.spawn(k);
    k.shield = Math.max(k.shield, secs);
    this.bus.emit('shielded', { k });
  }

  // ───────────────────────── players ─────────────────────────

  addPlayer(id, name, opts = {}) {
    let k = this.kites.get(id);
    if (k) {
      // same phone came back: keep the kite
      k.name = name || k.name;
      if (!k.connected) {
        k.connected = true;
        k.discT = 0;
        this.bus.emit('rejoin', k);
      }
      return k;
    }
    const idx = this.colorIdx++;
    k = {
      id, name: name || `Patang ${id}`, bot: !!opts.bot, boss: !!opts.boss, idx,
      color: kiteColor(idx, CFG.HUE_STEP),
      // rooftop anchor
      ax: 0, ay: CFG.ROOF_Y, axT: 0, slot: 0,
      // flight
      x: 0, y: 0, vx: 0, vy: 0, speed: 0, maxSpeed: CFG.MAX_SPEED, speedMul: 1, slack: 0,
      inX: 0, inY: 0, tgtX: 0, tgtY: 0, lastInput: 0,
      wantTug: false, wantRoar: false, tugT: 0, tugCd: 0, tugFlash: 0,
      // string
      pts: new Float32Array(STRING_PTS * 2), cx: 0, cy: 0, cInit: false,
      bx0: 0, by0: 0, bx1: 0, by1: 0,
      // life
      state: 'fly',                 // fly | cut | out
      shield: 0, respawnT: 0, outT: 0,
      age: 0, flightT: 0, bestFlight: 0,
      connected: true, discT: 0, alpha: 1,
      // score & progression (filled in by later milestones)
      score: 0, cuts: 0, cutBy: 0, streak: 0, bestStreak: 0, deathStreak: 0,
      gradePts: 0, grade: 0, bestGrade: 0, boostT: 0,
      sher: false, raja: false, hp: 0, hpMax: 0, size: 1,
      hitRaja: false, cutRaja: false, stunT: 0, onRaja: false, underdog: false, undefeated: false,
      rank: 0,
    };
    const saved = this.ghosts.get(id);
    if (saved) {
      Object.assign(k, saved);
      this.ghosts.delete(id);
    }
    this.kites.set(id, k);
    this.list.push(k);
    this._retarget();
    k.ax = k.axT;
    k.ay = this.skyline.roofY(k.ax) - CFG.FIGURE_H;
    this.spawn(k, true);
    this.bus.emit('join', k);
    return k;
  }

  /** The relay reported a dropped socket: fade the kite, remove it later. */
  dropPlayer(id) {
    const k = this.kites.get(id);
    if (!k || !k.connected) return;
    k.connected = false;
    k.discT = 0;
    this.bus.emit('leave', k);
  }

  removePlayer(id) {
    const k = this.kites.get(id);
    if (!k) return;
    if (!k.bot && this.phase === 'play' && (k.score || k.cuts || k.cutBy)) {
      this.ghosts.set(id, {
        score: k.score, cuts: k.cuts, cutBy: k.cutBy, streak: 0, bestStreak: k.bestStreak,
        gradePts: k.gradePts, grade: k.grade, bestGrade: k.bestGrade, bestFlight: k.bestFlight,
        hitRaja: k.hitRaja, cutRaja: k.cutRaja,
      });
    }
    this.kites.delete(id);
    const i = this.list.indexOf(k);
    if (i >= 0) this.list.splice(i, 1);
    this._retarget();
    this.bus.emit('remove', k);
  }

  input(id, x, y, tug, roar) {
    const k = this.kites.get(id);
    if (!k) return;
    k.tgtX = clamp(+x || 0, -1, 1);
    k.tgtY = clamp(+y || 0, -1, 1);
    k.lastInput = this.now;
    if (tug) k.wantTug = true;
    if (roar) k.wantRoar = true;
  }

  // ───────────────────────── layout ─────────────────────────

  setWorld(aspect) {
    const W = clamp(aspect, CFG.MIN_ASPECT, CFG.MAX_ASPECT);
    if (Math.abs(W - this.W) < 1e-4) return;
    const old = this.W;
    this.W = W;
    for (const k of this.list) {
      k.x *= W / old;
      k.ax *= W / old;
    }
    this._retarget();
    this.bus.emit('resize');
  }

  _retarget() {
    const n = this.list.length;
    const m = CFG.ANCHOR_MARGIN;
    for (let i = 0; i < n; i++) {
      const k = this.list[i];
      k.slot = i;
      k.axT = this.W * (m + ((1 - 2 * m) * (i + 0.5)) / n);
    }
  }

  spawn(k, first = false) {
    k.state = 'fly';
    k.x = k.ax;
    k.y = k.ay - CFG.SPAWN_HEIGHT * 0.4;
    // inside the RAAT ring? launch from the nearest point inside it
    const z = this.zone;
    if (z.on) k.x = clamp(k.x, z.x0 + 0.03, z.x1 - 0.03);
    k.vx = rand(-0.05, 0.05);
    k.vy = -CFG.MAX_SPEED * 0.9;
    k.shield = CFG.SHIELD_TIME;
    k.outT = 0;
    k.flightT = 0;
    k.cInit = false;
    k.cx = (k.ax + k.x) / 2;
    k.cy = (k.ay + k.y) / 2;
    if (first) k.age = 0;
    if (k.underdog && this.scoring) {
      // underdog boost: a long shield and a temporary +1 manja grade
      k.underdog = false;
      k.deathStreak = 0;
      k.shield = CFG.UNDERDOG_SHIELD;
      k.boostT = CFG.UNDERDOG_BOOST_TIME;
      this.bus.emit('underdog', { k });
    }
    updateString(this, k, 0);
    this.bus.emit('spawn', k);
  }

  // ───────────────────────── frame ─────────────────────────

  /** Advance the game by `dtReal` real seconds. */
  update(dtReal) {
    this.now = performance.now();
    dtReal = Math.min(dtReal, 0.05);
    this.real += dtReal;
    if (this.paused) return;

    // hit-stop / slow-mo
    if (this.hitStop > 0) {
      this.hitStop -= dtReal * 1000;
      this.timeScale = CFG.CUT_HITSTOP_SCALE;
    } else if (this.slowT > 0) {
      this.slowT -= dtReal;
      this.timeScale = this.slowScale;
    } else {
      this.timeScale = 1;
    }
    const dt = dtReal * this.timeScale;
    this.time += dt;

    stepRound(this, dtReal);
    this._wind(dt);
    this._anchors(dtReal);

    for (let i = this.list.length - 1; i >= 0; i--) {
      const k = this.list[i];
      k.age += dt;
      if (!k.connected) {
        k.discT += dtReal;
        if (k.discT > CFG.DISCONNECT_REMOVE) {
          this.removePlayer(k.id);
          continue;
        }
      }
      const targetAlpha = k.connected ? 1 : CFG.DISCONNECT_ALPHA;
      k.alpha += (targetAlpha - k.alpha) * damp(4, dtReal);

      if (k.state === 'fly') {
        if (k.shield > 0) k.shield -= dt;
        if (k.boostT > 0) k.boostT -= dt;
        if (k.stunT > 0) k.stunT -= dt;
        k.flightT += dt;
        stepKite(this, k, dt);
        updateString(this, k, dt);
        // outside the RAAT ring for too long: the string frays through
        if (k.outT >= CFG.zone.FRAY_TIME) {
          k.outT = 0;
          if (k.raja) hitRaja(this, [], null);   // the ring costs a Raja one health
          else cutKite(this, k, null, { why: 'zone' });
        }
      } else if (k.state === 'cut') {
        k.respawnT -= dt;
        if (k.respawnT <= 0) {
          this.spawn(k);
          this.bus.emit('respawn', k);
        }
      }
    }

    stepPench(this, dt);
    stepRaja(this, dt);
    if (this.events) this.events.update(dt);

    for (let i = this.fallers.length - 1; i >= 0; i--) {
      if (!stepFaller(this, this.fallers[i], dt)) this.fallers.splice(i, 1);
    }
  }

  _anchors(dt) {
    const a = damp(CFG.ANCHOR_LERP, dt);
    const b = damp(10, dt);
    for (const k of this.list) {
      k.ax += (k.axT - k.ax) * a;
      k.ay += (this.skyline.roofY(k.ax) - CFG.FIGURE_H - k.ay) * b;
    }
  }

  _wind(dt) {
    const wd = this.wind;
    const act = this.actCfg;
    const strength = act ? act.wind : 0.1;
    const turb = act ? act.turb : 0.05;
    const a = damp(0.8, dt);
    wd.strength += (strength - wd.strength) * a;
    wd.turb += (turb - wd.turb) * a;

    // gusts from a changing direction
    if (act && act.gusts) {
      wd.gustT -= dt;
      if (wd.gustT <= 0) {
        wd.gustT = rand(CFG.GUST_EVERY[0], CFG.GUST_EVERY[1]);
        wd.gustLeft = CFG.GUST_TIME;
        const side = Math.random() < 0.5 ? 0 : Math.PI;
        wd.gustAngle = side + rand(-0.5, 0.5);
        this.bus.emit('gust', wd);
      }
    }
    let env = 0;
    if (wd.gustLeft > 0) {
      wd.gustLeft -= dt;
      const p = 1 - wd.gustLeft / CFG.GUST_TIME;
      env = p < 0.2 ? p / 0.2 : p > 0.7 ? (1 - p) / 0.3 : 1;
      // swing toward the gust direction along the shortest arc
      let d = wd.gustAngle - wd.angle;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      wd.angle += d * damp(2.5, dt);
    } else {
      wd.angle += Math.sin(this.time * 0.13) * 0.05 * dt;
    }
    const target = 1 + clamp(env, 0, 1) * (CFG.GUST_BOOST - 1);
    wd.gust += (target - wd.gust) * damp(3, dt);
    wd.dx = Math.cos(wd.angle);
    wd.dy = Math.sin(wd.angle);
  }
}
