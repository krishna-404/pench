// Admin commands (relayed from /admin) and the live state summary sent back.
// The relay only checks the admin key — every command is validated here.
//
// Commands  { t:'cmd', c, ... }:
//   focus {id} · pip {id|null} · auto {on} · wide · mode {mode:'2d'|'3d'}
//   crown {id} · uncrown · shield {id} · kick {id}
//   round {a:'start'|'end'|'pause'|'resume'|'lobby'} · act {name:'SAVAR'|'PENCH'|'AANDHI'|'RAAT'}
//   event {name:'kabutar'|'downdraft'|'golden'|'gust'} · ravan · fireworks
//   qr {on} · bots {on}
//   vol {v:0..1} · music {on} · sfx {on} · cheer · fill
//   pace {v:0.3..1.5}  overall kite speed · botpace {v:0.3..1.2}  bot speed relative to humans
//
// State  { t:'state', ... } at 2 Hz:
//   phase, act, left, sudden, paused, n, humans, fps, mps, mode, auto, shot, focus, pip,
//   bots, qr, raja, events[], vol, music, sfx, audio (unlocked?), pace, botpace,
//   players: [{ id, n, c, h, g, k, s, st, sh, rj, on, bot, fly }]   sorted by score
//     n name · c css colour · h hue · g grade · k cuts · s score · st streak
//     sh sher · rj raja · on connected · bot · fly (1 = in the sky)
import { CFG } from '../config.js';
import { startRound, endRound, toLobby, gotoAct } from './acts.js';
import { crown, uncrown, spawnRavan } from './raja.js';
import { effGrade } from './pench.js';
import { EVENT_KINDS } from './events.js';

export function makeCommands({ game, net, hud, bots, director, events, audio, setMode, getMode, getFps, onFirst }) {
  let first = true;
  const kite = (m) => (Number.isFinite(m.id) ? game.kites.get(m.id) : null);
  const bool = (v) => v === true || v === 1 || v === '1' || v === 'true';

  const handlers = {
    focus: (m) => director.focus(m.id),
    pip: (m) => director.pip(m.id == null ? null : m.id),
    auto: (m) => director.setAuto(bool(m.on)),
    wide: () => director.wide(),
    mode: (m) => (m.mode === '2d' || m.mode === '3d') && setMode(m.mode, true),
    crown: (m) => { const k = kite(m); if (k) crown(game, k); },
    uncrown: () => uncrown(game, 'removed'),
    shield: (m) => { const k = kite(m); if (k) game.shield(k); },
    kick: (m) => {
      const k = kite(m);
      if (!k) return;
      if (k.raja) uncrown(game, 'removed');
      if (!k.bot) net.kick(k.id);
      if (game.kites.has(k.id)) game.removePlayer(k.id);
    },
    round: (m) => {
      if (m.a === 'start') startRound(game);
      else if (m.a === 'end') endRound(game);
      else if (m.a === 'lobby') toLobby(game);
      else if (m.a === 'pause') game.paused = true;
      else if (m.a === 'resume') game.paused = false;
    },
    act: (m) => typeof m.name === 'string' && gotoAct(game, m.name),
    event: (m) => EVENT_KINDS.includes(m.name) && events.trigger(m.name),
    ravan: () => spawnRavan(game),
    fireworks: () => game.bus.emit('fireworks', { n: 7 }),
    qr: (m) => hud.toggleQR(bool(m.on)),
    bots: (m) => bots.setOn(bool(m.on)),
    vol: (m) => Number.isFinite(m.v) && audio.setMaster(Math.max(0, Math.min(1, m.v))),
    music: (m) => audio.setMusic(bool(m.on)),
    sfx: (m) => audio.setSfx(bool(m.on)),
    pace: (m) => { if (Number.isFinite(m.v)) CFG.PACE = Math.max(0.3, Math.min(1.5, m.v)); },
    botpace: (m) => { if (Number.isFinite(m.v)) CFG.bots.SPEED = Math.max(0.3, Math.min(1.2, m.v)); },
    cheer: () => audio.play('cheer'),
    fill: () => audio.play('fill'),
  };

  function handle(m) {
    if (!m || typeof m.c !== 'string') return false;
    const fn = handlers[m.c];
    if (!fn) return false;
    if (first) { first = false; if (onFirst) onFirst(); }
    try {
      fn(m);
    } catch (err) {
      console.warn('admin command failed', m, err);
      return false;
    }
    return true;
  }

  function state() {
    const a = audio.state();
    const v = director.view;
    return {
      phase: game.phase,
      act: game.phase === 'play' && game.actCfg ? game.actCfg.key : '',
      left: Math.ceil(game.left || 0),
      sudden: game.sudden ? 1 : 0,
      paused: game.paused ? 1 : 0,
      n: game.list.length,
      humans: bots.humans(),
      fps: Math.round(getFps()),
      mps: net.mpsIn,
      mode: getMode(),
      auto: director.auto ? 1 : 0,
      shot: v.shot,
      focus: v.target ? v.target.id : null,
      pip: v.pip ? v.pip.id : null,
      bots: bots.on ? 1 : 0,
      qr: hud.qrHuge ? 1 : 0,
      raja: game.raja ? game.raja.k.id : null,
      events: events.active.map((e) => e.kind),
      vol: a.vol, music: a.music ? 1 : 0, sfx: a.sfx ? 1 : 0, audio: a.unlocked ? 1 : 0,
      pace: Math.round(CFG.PACE * 100) / 100, botpace: Math.round(CFG.bots.SPEED * 100) / 100,
      players: game.ranked().map((k) => ({
        id: k.id, n: k.name, c: k.color.css, h: Math.round(k.color.hue), g: effGrade(k), k: k.cuts, s: k.score,
        st: k.streak, sh: k.sher ? 1 : 0, rj: k.raja ? 1 : 0, on: k.connected ? 1 : 0, bot: k.bot ? 1 : 0,
        fly: k.state === 'fly' ? 1 : 0,
      })),
    };
  }

  return { handle, state };
}
