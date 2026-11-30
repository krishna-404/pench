// Host → phone messages. Translates game events into the small JSON payloads
// each phone needs. All sends go through the relay (`net.to` / `net.all`).
//
// Payloads (superset of the brief; extra fields are optional for the phone):
//   you      { id, name, color, hue }
//   stat     { score, rank, n, grade, phase, act, left, sher, cuts, next, raja, st, sd, boost }   1 Hz
//   pench    { with, hue, raja }        a string fight started
//   pm       { m }                      fight meter, -1..1 (+ = you are winning), 5 Hz
//   pe       {}                         fight ended without a cut
//   got      { who, score, bonus, pts, grade, up }
//   cut      { by, wait, why, grade }   by = null for LAPET (no winner)
//   out      {}                         cut during sudden death
//   respawn  { shield, boost }
//   act      { key, name, msg }
//   count    { n }
//   hunted   { by }                     you became SHER (by = number of hunters)
//   sher     { name }                   someone else became SHER
//   raja     { name, hp, max, dir, a, n, you }   2 Hz while a Raja exists; name:null = gone
//   youRaja  { hp, cd }
//   garjana  { cd }                     roar fired; cooldown seconds
//   spotlight {}
//   msg      { text, buzz }             generic status line (buzz: 'short' | 'double' | 'long')
//   final    { rank, n, score, cuts, grade, raja }
//   sfx      { name, at }               synced room sound at server time `at`
import { CFG } from '../config.js';
import { effGrade } from './pench.js';

export class Phones {
  constructor(game, net) {
    this.g = game;
    this.net = net;
    this.statAt = 0;
    this.pmAt = 0;
    this.rajaAt = 0;
    this.hadRaja = false;
    this._bind();
  }

  to(k, m) {
    if (k && !k.bot && k.connected && k.id > 0) this.net.to(k.id, m);
  }

  all(m) {
    this.net.all(m);
  }

  /** Synced room sound: every phone plays `name` at the same server time. */
  sfx(name, leadMs = CFG.audio.SYNC_LEAD_MS) {
    this.net.all({ t: 'sfx', name, at: Math.round(this.net.serverNow() + leadMs) });
  }

  _actPayload() {
    const g = this.g;
    if (g.phase === 'play' && g.actCfg) {
      const a = g.actCfg;
      return { t: 'act', key: g.sudden ? 'SUDDEN' : a.key, name: g.sudden ? 'SUDDEN DEATH' : a.title, msg: g.sudden ? 'Cut now and you stay out!' : a.rule };
    }
    if (g.phase === 'podium') return { t: 'act', key: 'PODIUM', name: 'ROUND OVER', msg: 'Look up for the podium!' };
    return { t: 'act', key: 'LOBBY', name: 'LOBBY', msg: 'Fly free — the round starts soon' };
  }

  _bind() {
    const g = this.g;
    const b = g.bus;
    const hello = (k) => {
      this.to(k, { t: 'you', id: k.id, name: k.name, color: k.color.css, hue: Math.round(k.color.hue) });
      this.to(k, this._actPayload());
      this._stat(k);
      if (k.raja) this.to(k, { t: 'youRaja', hp: k.hp, cd: g.raja ? Math.max(0, g.raja.cd) : 0 });
    };
    b.on('join', hello).on('rejoin', hello);

    b.on('penchStart', (c) => {
      this.to(c.a, { t: 'pench', with: c.b.name, hue: Math.round(c.b.color.hue) });
      this.to(c.b, { t: 'pench', with: c.a.name, hue: Math.round(c.a.color.hue) });
    });
    b.on('penchEnd', (c) => {
      this.to(c.a, { t: 'pe' });
      this.to(c.b, { t: 'pe' });
    });
    b.on('cut', (e) => {
      const { winner, loser } = e;
      this.to(winner, {
        t: 'got', who: loser.name, score: winner.score, bonus: e.bonus, pts: e.points,
        grade: effGrade(winner), up: e.gradeUp ? 1 : 0,
      });
      if (e.out) this.to(loser, { t: 'out', by: winner.name });
      else this.to(loser, { t: 'cut', by: winner.name, wait: Math.round(e.wait * 10) / 10, why: e.why, grade: loser.grade });
    });
    b.on('lapet', (e) => {
      if (e.out) this.to(e.k, { t: 'out', by: null });
      else this.to(e.k, { t: 'cut', by: null, wait: Math.round(e.wait * 10) / 10, why: e.why, grade: e.k.grade });
    });
    b.on('respawn', (k) => this.to(k, { t: 'respawn', shield: Math.round(k.shield * 10) / 10, boost: k.boostT > 0 ? 1 : 0 }));

    b.on('act', () => this.all(this._actPayload()));
    b.on('sudden', () => this.all(this._actPayload()));
    b.on('phase', (e) => {
      if (e.phase === 'lobby' || e.phase === 'podium') this.all(this._actPayload());
      if (e.phase === 'countdown') this.all({ t: 'count', n: CFG.COUNTDOWN_SECONDS });
    });

    b.on('sher', (e) => {
      const hunters = Math.max(0, g.list.length - 1);
      for (const k of g.list) {
        if (k === e.k) this.to(k, { t: 'hunted', by: hunters });
        else this.to(k, { t: 'sher', name: e.k.name });
      }
    });

    b.on('rajaCrowned', (e) => {
      this.to(e.k, { t: 'youRaja', hp: e.k.hp, cd: 0 });
      this.rajaAt = 0; // push the Raja panel to everyone right away
    });
    b.on('garjana', (e) => this.to(e.k, { t: 'garjana', cd: CFG.raja.GARJANA_COOLDOWN }));
    // crossing the Raja's string: heavy buzz, and the phone shows the gang meter
    b.on('rajaTouch', (e) => this.to(e.k, { t: 'pench', with: e.raja.name, hue: 46, raja: 1 }));
    b.on('rajaLeave', (e) => this.to(e.k, { t: 'pe' }));
    b.on('rajaHit', (e) => {
      for (const a of e.attackers) this.to(a, { t: 'msg', text: `💥 You hit the Raja! ${e.hp} to go`, buzz: 'long' });
    });
    b.on('rajaFall', (e) => {
      for (const k of g.list) {
        if (k === e.k) this.to(k, { t: 'msg', text: 'Your reign is over!', buzz: 'long' });
        else if (k === e.by) this.to(k, { t: 'msg', text: `👑 You cut the Raja! +${CFG.raja.KILL_REWARD}`, buzz: 'double' });
        else if (e.hitters.has(k)) this.to(k, { t: 'msg', text: `👑 The Raja fell — you helped! +${CFG.raja.HIT_REWARD}`, buzz: 'double' });
      }
    });
    b.on('rajaGone', () => {
      this.all({ t: 'raja', name: null });
      this.hadRaja = false;
    });
    b.on('spotlight', (e) => this.to(e.k, { t: 'spotlight' }));
    b.on('eventWarn', (e) => this.all({ t: 'msg', text: `${e.title} ${e.sub}`, buzz: 'short' }));
    b.on('golden', (e) => this.to(e.k, { t: 'msg', text: `✨ Golden kite! +${CFG.events.golden.reward} and a grade up`, buzz: 'double' }));
    b.on('underdog', (e) => this.to(e.k, { t: 'msg', text: 'Underdog boost! Shield + stronger manja', buzz: 'double' }));
    b.on('shielded', (e) => this.to(e.k, { t: 'msg', text: '🛡 The director gave you a shield', buzz: 'short' }));

    // synced room sounds: every phone plays these together
    b.on('count', () => this.sfx('beep'));
    b.on('go', () => this.sfx('go'));
    b.on('heartbeat', () => this.sfx('heart'));
    b.on('roundEnd', () => this.sfx('horn'));
    b.on('rajaFall', () => this.sfx('chime'));

    b.on('podium', (r) => {
      const n = r.ranked.length;
      r.ranked.forEach((k, i) => {
        this.to(k, {
          t: 'final', rank: i + 1, n, score: k.score, cuts: k.cuts, grade: k.bestGrade,
          raja: k.cutRaja ? 2 : k.hitRaja ? 1 : 0, streak: k.bestStreak,
        });
      });
    });
  }

  _stat(k, rank, n) {
    const g = this.g;
    if (rank === undefined) {
      const r = g.ranked();
      rank = r.indexOf(k) + 1;
      n = r.length;
    }
    const grade = effGrade(k);
    const next = grade >= 3 ? 0 : CFG.CUTS_PER_GRADE - (k.gradePts % CFG.CUTS_PER_GRADE);
    this.to(k, {
      t: 'stat', score: k.score, rank, n, grade,
      phase: g.phase, act: g.phase === 'play' && g.actCfg ? g.actCfg.key : g.phase.toUpperCase(),
      left: Math.max(0, Math.ceil(g.left || 0)), sher: k.sher ? 1 : 0,
      cuts: k.cuts, next, raja: k.raja ? 1 : 0, st: k.state, sd: g.sudden ? 1 : 0, boost: k.boostT > 0 ? 1 : 0,
    });
  }

  /** Call every frame; it throttles itself. */
  tick(now) {
    const g = this.g;
    if (!this.net.connected) return;

    if (now - this.statAt >= 1000 / CFG.STAT_HZ) {
      this.statAt = now;
      const r = g.ranked();
      for (let i = 0; i < r.length; i++) this._stat(r[i], i + 1, r.length);
    }

    if (now - this.pmAt >= 200) {
      this.pmAt = now;
      for (const c of g.contests.values()) {
        const m = Math.round(c.m * 100) / 100;
        this.to(c.a, { t: 'pm', m });
        this.to(c.b, { t: 'pm', m: -m });
      }
      const rj = g.raja;
      if (rj && rj.attackers.length) {
        const m = Math.round(rj.m * 100) / 100;
        for (const a of rj.attackers) this.to(a, { t: 'pm', m, raja: 1 });
        this.to(rj.k, { t: 'pm', m: -m, raja: 1 });
      }
    }

    const rj = g.raja;
    if (rj && now - this.rajaAt >= 500) {
      this.rajaAt = now;
      this.hadRaja = true;
      const R = rj.k;
      const n = rj.attackers.length;
      for (const k of g.list) {
        if (k.bot || !k.connected) continue;
        if (k === R) {
          this.to(k, { t: 'raja', name: R.name, hp: R.hp, max: R.hpMax, n, you: 1, cd: Math.max(0, Math.round(rj.cd * 10) / 10) });
          continue;
        }
        const dx = R.x - k.x;
        const dy = R.y - k.y;
        const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy < 0 ? 'high' : 'low';
        this.to(k, {
          t: 'raja', name: R.name, hp: R.hp, max: R.hpMax, dir, n,
          a: Math.round(Math.atan2(dy, dx) * 100) / 100, on: rj.attackers.includes(k) ? 1 : 0,
        });
      }
    }
  }
}
