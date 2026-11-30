// Bots keep the sky lively when the room is small. They only ever produce
// input (like a phone would), slightly weaker than a human.
import { CFG } from '../config.js';
import { clamp, rand, pick } from './util.js';

export class Bots {
  constructor(game) {
    this.g = game;
    this.on = true;
    this.brains = new Map();
    this.nextId = -100;
    this.cool = 0;
  }

  setOn(on) {
    this.on = !!on;
  }

  humans() {
    let n = 0;
    for (const k of this.g.list) if (!k.bot) n++;
    return n;
  }

  update(dt) {
    const g = this.g;
    const bots = g.list.filter((k) => k.bot && !k.boss);
    // top small rooms up to FILL_TO, and always keep MIN computer players around
    const want = this.on ? Math.max(CFG.bots.MIN, CFG.bots.FILL_TO - this.humans()) : 0;

    // add / remove one at a time so the sky changes gently
    this.cool -= dt;
    if (this.cool <= 0 && bots.length !== want) {
      this.cool = 0.5;
      if (bots.length < want) {
        const used = new Set(bots.map((b) => b.name));
        const name = CFG.bots.NAMES.find((n) => !used.has(n)) || pick(CFG.bots.NAMES);
        g.addPlayer(this.nextId--, name, { bot: true });
      } else {
        const victim = bots[bots.length - 1];
        this.brains.delete(victim.id);
        g.removePlayer(victim.id);
      }
    }

    for (const k of g.list) {
      if (!k.bot || k.state !== 'fly') continue;
      this._think(k, dt);
    }
  }

  _think(k, dt) {
    const g = this.g;
    let b = this.brains.get(k.id);
    if (!b) this.brains.set(k.id, (b = { tx: k.x, ty: 0.3, until: 0, hunt: null }));

    if (g.time > b.until) {
      b.until = g.time + rand(CFG.bots.RETARGET[0], CFG.bots.RETARGET[1]) * (k.boss ? 1.6 : 1);
      b.hunt = null;
      const others = g.list.filter((o) => o !== k && o.state === 'fly');
      if (!k.boss && others.length && Math.random() < CFG.bots.HUNT_CHANCE) {
        // go and cross someone's string (prefer the Raja: bots join the gang)
        const raja = g.raja && g.raja.k !== k && Math.random() < 0.6 ? g.raja.k : null;
        b.hunt = raja || pick(others);
      } else {
        b.tx = clamp(k.ax + rand(-0.45, 0.45), 0.08, g.W - 0.08);
        b.ty = rand(0.12, 0.6);
        if (k.boss) {
          b.tx = g.W / 2 + rand(-0.3, 0.3);
          b.ty = rand(0.2, 0.42);
        }
      }
    }
    if (b.hunt) {
      const o = b.hunt;
      if (o.state !== 'fly' || !g.kites.has(o.id)) b.hunt = null;
      else {
        // aim past the middle of their string so ours sweeps across it
        const mx = (o.ax + o.x) / 2;
        const my = (o.ay + o.y) / 2;
        b.tx = mx + (mx > k.ax ? 0.12 : -0.12);
        b.ty = my - 0.12;
      }
    }
    // stay inside the RAAT ring
    const z = g.zone;
    if (z.on) {
      b.tx = clamp(b.tx, z.x0 + 0.06, z.x1 - 0.06);
      b.ty = Math.max(b.ty, z.y0 + 0.07);
    }

    const s = CFG.bots.INPUT_SCALE;
    const gain = CFG.bots.GAIN;
    const ix = clamp((b.tx - k.x) * gain, -1, 1) * s;
    const iy = clamp((k.y - b.ty) * gain, -1, 1) * s;

    let fighting = false;
    for (const c of g.contests.values()) if (c.a === k || c.b === k) { fighting = true; break; }
    if (g.raja && (g.raja.k === k ? g.raja.attackers.length > 0 : g.raja.attackers.includes(k))) fighting = true;
    const tug = Math.random() < (fighting ? CFG.bots.TUG_CHANCE : 0.03) * dt * (fighting ? 4 : 1);

    // the boss roars when a gang forms
    const roar = k.boss && k.raja && g.raja && g.raja.cd <= 0 && g.raja.attackers.length >= 3 && Math.random() < dt * 0.8;
    g.input(k.id, ix, iy, tug, roar);
  }
}
