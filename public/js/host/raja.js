// RAJA — one dominant kite becomes a boss and the room gangs up on it.
// A Raja is never cut by a normal pench: attackers whose strings cross the
// Raja's string pool their pull against it and chip away its health.
//
// Bus events: rajaCrowned {k} · rajaTouch {k, raja} · rajaLeave {k} ·
//   rajaHit {k, hp, attackers, by} · garjana {k} ·
//   rajaFall {k, by, hitters} · rajaGone {k, why: fell|survived|removed|left|replaced}
import { CFG } from '../config.js';
import { cutKite, pullOf, stringsCross, canFight } from './pench.js';

const _pt = [0, 0];
export const RAVAN_ID = -999;
const RAVAN_COLOR = {
  hue: 350, css: '#d0122e', dark: '#5a0010', lite: '#ff7a7a', neon: '#ff2a4d', accent: '#ffcf3a', rgb: [0.82, 0.07, 0.18],
};

export function initRaja(g) {
  g.raja = null;
  // surviving to the end of the round pays out and earns a podium card
  g.bus.on('roundEnd', () => {
    const rj = g.raja;
    if (!rj) return;
    const R = rj.k;
    R.score += CFG.raja.SURVIVE_REWARD;
    R.undefeated = true;
    g.undefeatedRaja = { name: R.name };   // kept for the podium even if the boss kite is removed
    uncrown(g, 'survived');
  });
}

export function rajaHp(g, boss) {
  const n = g.list.filter((k) => !k.boss).length;
  return Math.max(CFG.raja.HP_MIN, Math.round(CFG.raja.HP_BASE + n / CFG.raja.HP_PER)) + (boss ? CFG.raja.RAVAN_HP_BONUS : 0);
}

/** Crown `k` as the Raja (auto at a 5-streak, or by the admin). */
export function crown(g, k) {
  if (!k || !g.kites.has(k.id)) return false;
  if (g.raja) {
    if (g.raja.k === k) return false;
    uncrown(g, 'replaced');
  }
  if (k.state !== 'fly') g.spawn(k);
  k.raja = true;
  k.sher = false;
  k.hp = k.hpMax = rajaHp(g, k.boss);
  k.size = k.boss ? CFG.raja.RAVAN_SIZE : CFG.raja.SIZE;
  k.shield = Math.max(k.shield, 1.5);
  // a Raja has no ordinary fights
  for (const c of g.contests.values()) {
    if (c.a === k || c.b === k) {
      g.contests.delete(c.key);
      g.bus.emit('penchEnd', c);
    }
  }
  g.raja = { k, m: 0, attackers: [], hitters: new Set(), immune: 0, cd: 0, x: k.x, y: k.y };
  g.bus.emit('rajaCrowned', { k });
  return true;
}

export function uncrown(g, why = 'removed') {
  const rj = g.raja;
  if (!rj) return false;
  const k = rj.k;
  for (const a of rj.attackers) { a.onRaja = false; g.bus.emit('rajaLeave', { k: a }); }
  k.raja = false;
  k.size = 1;
  k.hp = 0;
  k.hpMax = 0;
  g.raja = null;
  g.bus.emit('rajaGone', { k, why });
  if (k.boss && g.kites.has(k.id)) g.removePlayer(k.id);
  return true;
}

/** Boss fallback: the bot Raja "Ravan". */
export function spawnRavan(g) {
  if (g.raja && g.raja.k.boss) return false;
  if (g.kites.has(RAVAN_ID)) g.removePlayer(RAVAN_ID);
  const k = g.addPlayer(RAVAN_ID, CFG.raja.RAVAN_NAME, { bot: true, boss: true });
  k.color = RAVAN_COLOR;
  k.age = CFG.FIND_PULSE; // no "find my kite" pulse for the boss
  return crown(g, k);
}

function garjana(g) {
  const rj = g.raja;
  const R = rj.k;
  rj.cd = CFG.raja.GARJANA_COOLDOWN;
  const rad = CFG.raja.GARJANA_RADIUS;
  for (const k of g.list) {
    if (k === R || k.state !== 'fly') continue;
    const dx = k.x - R.x;
    const dy = k.y - R.y;
    const d = Math.hypot(dx, dy) || 1e-4;
    const attacking = rj.attackers.includes(k);
    if (d < rad) {
      const f = CFG.raja.GARJANA_IMPULSE * (1 - (d / rad) * 0.5);
      k.vx += (dx / d) * f;
      k.vy += (dy / d) * f;
    }
    // the roar breaks every pench touching the Raja
    if (d < rad || attacking) k.stunT = Math.max(k.stunT, CFG.raja.GARJANA_STUN);
  }
  for (const a of rj.attackers) { a.onRaja = false; g.bus.emit('rajaLeave', { k: a }); }
  rj.attackers.length = 0;
  rj.m = 0;
  g.bus.emit('garjana', { k: R });
}

/** The Raja loses one health point. `by` = whoever pulled hardest (may be null). */
export function hitRaja(g, attackers, by) {
  const rj = g.raja;
  if (!rj) return;
  const R = rj.k;
  R.hp--;
  for (const a of attackers) {
    rj.hitters.add(a);
    a.hitRaja = true;
    // shockwave: every attacker is thrown back and can't re-engage for a moment
    const dx = a.x - R.x;
    const dy = a.y - R.y;
    const d = Math.hypot(dx, dy) || 1e-4;
    a.vx += (dx / d) * CFG.raja.SHOCK_IMPULSE;
    a.vy += (dy / d) * CFG.raja.SHOCK_IMPULSE;
    a.stunT = Math.max(a.stunT, CFG.raja.SHOCK_SHIELD);
    a.onRaja = false;
  }
  rj.m = 0;
  rj.immune = CFG.raja.HIT_IMMUNE;
  g.hitStop = CFG.CUT_HITSTOP_MS * 1.5;
  g.lastHitStop = g.real;
  g.bus.emit('rajaHit', { k: R, hp: R.hp, attackers: attackers.slice(), by });
  rj.attackers.length = 0;
  if (R.hp <= 0) fall(g, by);
}

function fall(g, by) {
  const rj = g.raja;
  const R = rj.k;
  const hitters = new Set([...rj.hitters].filter((k) => g.kites.has(k.id)));
  if (g.scoring) {
    for (const k of hitters) {
      if (k === by) continue;
      k.score += CFG.raja.HIT_REWARD;
    }
    if (by) {
      by.score += CFG.raja.KILL_REWARD;
      by.cutRaja = true;
    }
  }
  // the big slow-motion moment
  g.slowT = CFG.raja.FALL_SLOWMO_TIME;
  g.slowScale = CFG.raja.FALL_SLOWMO;
  g.bus.emit('rajaFall', { k: R, by, hitters, x: R.x, y: R.y });

  // the golden kite itself is cut loose (still at Raja size, so it falls big)
  R.shield = 0;
  cutKite(g, R, by, { why: 'rajaFall', raja: true });
  R.raja = false;
  R.size = 1;
  R.hp = 0;
  R.hpMax = 0;
  g.raja = null;
  g.bus.emit('rajaGone', { k: R, why: 'fell' });
  if (R.boss && g.kites.has(R.id)) g.removePlayer(R.id);
}

export function stepRaja(g, dt) {
  const rj = g.raja;
  if (!rj) return;
  const R = rj.k;
  if (!g.kites.has(R.id)) {
    // the Raja's phone left for good
    g.raja = null;
    g.bus.emit('rajaGone', { k: R, why: 'left' });
    return;
  }
  if (rj.cd > 0) rj.cd -= dt;
  if (rj.immune > 0) rj.immune -= dt;

  if (R.wantRoar) {
    R.wantRoar = false;
    if (rj.cd <= 0 && R.state === 'fly') garjana(g);
  }

  const prev = rj.attackers;
  const now = [];
  let cx = 0;
  let cy = 0;
  if (g.cutting && R.state === 'fly' && rj.immune <= 0 && R.shield <= 0) {
    for (const k of g.list) {
      if (k === R || !canFight(k) || k.stunT > 0) continue;
      if (k.bx1 < R.bx0 || R.bx1 < k.bx0 || k.by1 < R.by0 || R.by1 < k.by0) continue;
      if (!stringsCross(k, R, _pt)) continue;
      now.push(k);
      cx += _pt[0];
      cy += _pt[1];
    }
  }
  for (const k of prev) {
    if (!now.includes(k)) { k.onRaja = false; g.bus.emit('rajaLeave', { k }); }
  }
  for (const k of now) {
    if (!k.onRaja) { k.onRaja = true; g.bus.emit('rajaTouch', { k, raja: R }); }
  }
  rj.attackers = now;

  const n = now.length;
  if (n === 0) {
    rj.m *= Math.exp(-CFG.PENCH_DECAY * dt);
    return;
  }
  rj.x = cx / n;
  rj.y = cy / n;

  // gang pench: pulls add up, with a bonus for every extra attacker
  let sum = 0;
  let weakest = now[0];
  let strongest = now[0];
  let lo = Infinity;
  let hi = -Infinity;
  for (const a of now) {
    const p = pullOf(a);
    sum += p;
    if (p < lo) { lo = p; weakest = a; }
    if (p > hi) { hi = p; strongest = a; }
  }
  const challenge = sum * (1 + CFG.raja.GANG_BONUS * (n - 1));
  const rajaPull = Math.max(pullOf(R), CFG.raja.MIN_PULL) * CFG.raja.MULT;
  rj.m += dt * CFG.raja.K * (challenge - rajaPull);

  if (rj.m >= 1) {
    hitRaja(g, now, strongest);
  } else if (rj.m <= -1) {
    // the Raja farms heroes: only the weakest attacker is cut
    weakest.onRaja = false;
    cutKite(g, weakest, R, { x: rj.x, y: rj.y, why: 'raja' });
    rj.m = n > 1 ? -0.35 : 0;
  }
}
