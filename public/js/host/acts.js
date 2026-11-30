// The round loop: lobby → countdown → four acts → podium → lobby.
// Act boundaries are fractions of the round, so ?round=90 scales everything.
//
// Bus events: phase {phase} · count {n} · go · act {act, index} · sudden ·
//   heartbeat · lightning {x} · roundEnd · podium {top, ranked, streak, flight, undefeated, rajaSlayer}
import { CFG } from '../config.js';
import { rand, smooth, clamp } from './util.js';
import { spawnRavan, uncrown } from './raja.js';

export function initRound(g) {
  g.phase = 'lobby';
  g.act = -1;
  g.roundLen = CFG.ROUND_SECONDS;
  g.roundT = 0;
  g.left = 0;
  g.countT = 0;
  g.countN = 0;
  g.podiumT = 0;
  g.sudden = false;
  g.beatT = 0;
  g.boltT = rand(3, 7);
  g.results = null;
}

export function startRound(g, skipCountdown = false) {
  if (g.phase === 'countdown' || g.phase === 'play') return;
  g.roundLen = CFG.ROUND_SECONDS;
  g.roundT = 0;
  g.left = g.roundLen;
  g.sudden = false;
  g.results = null;
  g.undefeatedRaja = null;
  g.feed.length = 0;
  g.ghosts.clear();
  g.contests.clear();
  g.zone.on = false;
  g.zone.k = 0;
  if (g.raja) uncrown(g, 'removed');
  g.resetScores();
  for (const k of g.list) {
    if (k.state !== 'fly') g.spawn(k);
  }
  if (skipCountdown) {
    beginPlay(g);
    return;
  }
  g.phase = 'countdown';
  g.act = -1;
  g.countT = CFG.COUNTDOWN_SECONDS;
  g.countN = 0;
  g.bus.emit('phase', { phase: 'countdown' });
}

function beginPlay(g) {
  g.phase = 'play';
  g.act = -1;
  g.bus.emit('phase', { phase: 'play' });
  g.bus.emit('go');
  setAct(g, 0);
}

function setAct(g, i) {
  if (g.act === i) return;
  g.act = i;
  const act = CFG.acts[i];
  g.wind.gustT = rand(2, 4);
  if (act.key === 'RAAT') {
    g.zone.on = true;
    g.zone.k = 0;
    // boss fallback: no Raja by nightfall → Ravan rises
    if (!g.raja && g.list.length >= 2) spawnRavan(g);
  } else {
    g.zone.on = false;
  }
  g.bus.emit('act', { act, index: i });
}

/** Admin: jump straight to an act (starting a round if needed). */
export function gotoAct(g, key) {
  const i = CFG.acts.findIndex((a) => a.key === key || a.title === key);
  if (i < 0) return false;
  if (g.phase !== 'play') startRound(g, true);
  g.roundT = CFG.acts[i].from * g.roundLen + 0.01;
  g.sudden = false;
  setAct(g, i);
  return true;
}

export function endRound(g) {
  if (g.phase !== 'play' && g.phase !== 'countdown') return;
  const wasPlay = g.phase === 'play';
  g.undefeatedRaja = null;
  g.phase = 'podium';
  g.podiumT = CFG.PODIUM_SECONDS;
  g.sudden = false;
  g.zone.on = false;
  g.left = 0;
  for (const c of g.contests.values()) g.bus.emit('penchEnd', c);
  g.contests.clear();

  if (wasPlay) g.bus.emit('roundEnd');   // raja.js pays the "undefeated" reward here
  const ranked = g.ranked();
  let streak = null;
  let flight = null;
  for (const k of ranked) {
    const fl = Math.max(k.bestFlight, k.state === 'fly' ? k.flightT : 0);
    k.bestFlight = fl;
    if (!streak || k.bestStreak > streak.n) streak = { name: k.name, n: k.bestStreak };
    if (!flight || fl > flight.s) flight = { name: k.name, s: fl };
  }
  g.results = {
    ranked,
    top: ranked.slice(0, 3).map((k) => ({
      id: k.id, name: k.name, color: k.color, score: k.score, cuts: k.cuts, bestGrade: k.bestGrade, raja: !!k.undefeated,
    })),
    streak,
    flight,
    undefeated: g.undefeatedRaja || null,
    rajaSlayer: ranked.find((k) => k.cutRaja) || null,
  };
  // everyone flies again for the celebration
  for (const k of g.list) if (k.state !== 'fly') g.spawn(k);
  g.bus.emit('phase', { phase: 'podium' });
  g.bus.emit('podium', g.results);
}

export function toLobby(g) {
  if (g.phase === 'lobby') return;
  g.phase = 'lobby';
  g.act = -1;
  g.sudden = false;
  g.zone.on = false;
  g.left = 0;
  g.bus.emit('phase', { phase: 'lobby' });
}

/** Space bar: start from the lobby, end early during a round, skip the podium. */
export function spaceKey(g) {
  if (g.phase === 'lobby') startRound(g);
  else if (g.phase === 'play') endRound(g);
  else if (g.phase === 'podium') toLobby(g);
}

/** `dt` here is real (unscaled) time so the round clock never stretches. */
export function stepRound(g, dt) {
  if (g.phase === 'countdown') {
    const n = Math.ceil(g.countT);
    if (n !== g.countN && n > 0) {
      g.countN = n;
      g.bus.emit('count', { n });
    }
    g.countT -= dt;
    if (g.countT <= 0) beginPlay(g);
    return;
  }

  if (g.phase === 'podium') {
    g.podiumT -= dt;
    if (g.podiumT <= 0) toLobby(g);
    return;
  }

  if (g.phase !== 'play') return;

  g.roundT += dt;
  g.left = Math.max(0, g.roundLen - g.roundT);
  const f = g.roundT / g.roundLen;

  let i = 0;
  for (let a = 0; a < CFG.acts.length; a++) if (f >= CFG.acts[a].from) i = a;
  if (i > g.act) setAct(g, i);
  const act = CFG.acts[g.act];

  // AANDHI: lightning (the renderer flashes, audio thunders)
  if (act.key === 'AANDHI') {
    g.boltT -= dt;
    if (g.boltT <= 0) {
      g.boltT = rand(5, 10);
      g.bus.emit('lightning', { x: rand(0.1, g.W - 0.1) });
    }
  }

  // RAAT: the flyable zone shrinks until sudden death begins
  const sdLen = CFG.SUDDEN_DEATH_SECONDS * (g.roundLen / 180);
  if (g.zone.on) {
    const raatStart = act.from * g.roundLen;
    const span = Math.max(1, g.roundLen - sdLen - raatStart);
    g.zone.k = smooth(clamp((g.roundT - raatStart) / span, 0, 1));
  }
  updateZone(g);

  if (!g.sudden && g.act === CFG.acts.length - 1 && g.left <= sdLen) {
    g.sudden = true;
    g.beatT = 0;
    g.bus.emit('sudden');
  }
  if (g.sudden) {
    g.beatT -= dt;
    if (g.beatT <= 0) {
      g.beatT = 1;
      g.bus.emit('heartbeat');
    }
  }

  if (g.left <= 0) endRound(g);
}

export function updateZone(g) {
  const z = g.zone;
  if (!z.on) {
    z.x0 = 0;
    z.x1 = g.W;
    z.y0 = 0;
    return;
  }
  z.x0 = g.W * CFG.zone.SIDE * z.k;
  z.x1 = g.W - z.x0;
  z.y0 = CFG.zone.TOP * z.k;
}
