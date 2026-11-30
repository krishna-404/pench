// Pench — string fights. Every frame each pair of flying, unshielded kites is
// tested for a crossing on the upper 75 % of their strings; a crossing runs a
// contest meter and the loser is cut.
import { CFG } from '../config.js';
import { segCross, rand } from './util.js';
import { STRING_PTS, UPPER_FROM } from './physics.js';

const _pt = [0, 0];

/** Manja grade actually in play (underdog boost adds one; a Raja flies Golden). */
export function effGrade(k) {
  if (k.raja) return 3;
  return Math.min(3, k.grade + (k.boostT > 0 ? 1 : 0));
}

/** pull = speed/maxSpeed + (tugging ? TUG_PULL : 0) + grade × GRADE_PULL */
export function pullOf(k) {
  // speed is measured against the paced human top speed, so slower bots pull a little less
  return k.speed / (CFG.MAX_SPEED * CFG.PACE) + (k.tugT > 0 ? CFG.TUG_PULL : 0) + effGrade(k) * CFG.GRADE_PULL;
}

/**
 * Do the fighting parts of two strings cross? Writes the crossing point to
 * `out` and returns true. Bounding boxes are rejected by the caller.
 */
export function stringsCross(a, b, out) {
  const pa = a.pts;
  const pb = b.pts;
  for (let i = UPPER_FROM; i < STRING_PTS - 1; i++) {
    const ax = pa[i * 2];
    const ay = pa[i * 2 + 1];
    const bx = pa[i * 2 + 2];
    const by = pa[i * 2 + 3];
    for (let j = UPPER_FROM; j < STRING_PTS - 1; j++) {
      if (segCross(ax, ay, bx, by, pb[j * 2], pb[j * 2 + 1], pb[j * 2 + 2], pb[j * 2 + 3], out) >= 0) return true;
    }
  }
  return false;
}

export function canFight(k) {
  return k.state === 'fly' && k.shield <= 0;
}

export function stepPench(g, dt) {
  const contests = g.contests;
  if (!g.cutting) {
    if (contests.size) {
      for (const c of contests.values()) g.bus.emit('penchEnd', c);
      contests.clear();
    }
    return;
  }

  const list = g.list;
  const n = list.length;
  g.frame++;
  const frame = g.frame;

  for (let i = 0; i < n; i++) {
    const a = list[i];
    if (!canFight(a) || a.raja) continue;
    for (let j = i + 1; j < n; j++) {
      const b = list[j];
      if (!canFight(b) || b.raja) continue;
      // bounding-box reject (upper 75 % of each string)
      if (a.bx1 < b.bx0 || b.bx1 < a.bx0 || a.by1 < b.by0 || b.by1 < a.by0) continue;
      if (!stringsCross(a, b, _pt)) continue;

      const lo = a.idx < b.idx ? a : b;
      const hi = lo === a ? b : a;
      const key = lo.idx * 65536 + hi.idx;
      let c = contests.get(key);
      if (!c) {
        c = { key, a: lo, b: hi, m: 0, bias: Math.random() < 0.5 ? 1 : -1, x: _pt[0], y: _pt[1], crossing: true, idle: 0, age: 0, seen: frame };
        contests.set(key, c);
        g.bus.emit('penchStart', c);
      }
      c.seen = frame;
      c.x = _pt[0];
      c.y = _pt[1];
    }
  }

  for (const c of contests.values()) {
    const { a, b } = c;
    if (!canFight(a) || !canFight(b) || a.raja || b.raja || !g.kites.has(a.id) || !g.kites.has(b.id)) {
      contests.delete(c.key);
      g.bus.emit('penchEnd', c);
      continue;
    }
    c.crossing = c.seen === frame;
    if (c.crossing) {
      c.idle = 0;
      c.age += dt;
      c.m += dt * (CFG.PENCH_BASE * c.bias + CFG.PENCH_K * (pullOf(a) - pullOf(b)));
      if (c.m >= 1) {
        contests.delete(c.key);
        cutKite(g, b, a, { x: c.x, y: c.y, why: 'pench' });
      } else if (c.m <= -1) {
        contests.delete(c.key);
        cutKite(g, a, b, { x: c.x, y: c.y, why: 'pench' });
      }
    } else {
      // strings drifted apart: the meter relaxes, then the contest is forgotten
      c.idle += dt;
      c.m *= Math.exp(-CFG.PENCH_DECAY * dt);
      if (c.idle > CFG.PENCH_FORGET) {
        contests.delete(c.key);
        g.bus.emit('penchEnd', c);
      }
    }
  }
}

/**
 * Cut `loser`'s kite. `winner` may be null (pigeons, the RAAT ring…).
 * info: { x, y, why: 'pench'|'raja'|'zone'|'kabutar'|'garjana' }
 */
export function cutKite(g, loser, winner, info = {}) {
  if (loser.state !== 'fly') return;
  const x = info.x ?? loser.x;
  const y = info.y ?? loser.y;

  // drop every other contest the loser was in
  for (const c of g.contests.values()) {
    if (c.a === loser || c.b === loser) {
      g.contests.delete(c.key);
      g.bus.emit('penchEnd', c);
    }
  }

  // the kite detaches and flutters down
  g.fallers.push({
    idx: loser.idx, color: loser.color, size: loser.size, name: loser.name,
    x: loser.x, y: loser.y, vx: loser.vx * 0.5 + rand(-0.06, 0.06), vy: Math.min(loser.vy, 0) * 0.3,
    rot: 0, vr: rand(-5, 5), t: 0, life: CFG.FALL_TIME, seed: rand(0, 10),
  });
  if (g.fallers.length > 40) g.fallers.shift();

  loser.bestFlight = Math.max(loser.bestFlight, loser.flightT);
  const ev = { winner, loser, x, y, why: info.why || 'pench', bonus: 0, points: 0, gradeUp: false, raja: !!info.raja };
  g.scoreCut(ev);

  if (g.sudden) {
    loser.state = 'out';
  } else {
    loser.state = 'cut';
    loser.respawnT = g.respawnTime;
  }
  ev.out = loser.state === 'out';
  ev.wait = loser.respawnT;

  if (winner) {
    g.feed.unshift({ w: winner.name, l: loser.name, wc: winner.color.css, lc: loser.color.css, bonus: ev.bonus, at: g.real });
    if (g.feed.length > 5) g.feed.length = 5;
    g.lastCut = { at: g.real, x, y, winner, loser };
    // hit-stop: a near-freeze so the cut lands (rate-limited so a busy sky still flows)
    if (g.real - g.lastHitStop > CFG.CUT_HITSTOP_GAP) {
      g.hitStop = CFG.CUT_HITSTOP_MS;
      g.lastHitStop = g.real;
    }
  }
  g.bus.emit(winner ? 'cut' : 'lapet', winner ? ev : { k: loser, why: ev.why, x, y, out: ev.out, wait: ev.wait });
}
