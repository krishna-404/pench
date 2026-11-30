// Big-screen host. Milestone 1 skeleton: connect to the relay and show live
// phone input in a debug overlay.
import { applyUrlOverrides } from '../config.js';
import { Net } from './net.js';

applyUrlOverrides();

const net = new Net();
const players = new Map(); // id -> { id, name, x, y, tugs, at }
const debug = document.getElementById('debug');

net
  .on('roster', (m) => {
    players.clear();
    for (const p of m.players) players.set(p.id, { ...p, x: 0, y: 0, tugs: 0, at: 0 });
  })
  .on('join', (m) => {
    const old = players.get(m.id);
    players.set(m.id, { id: m.id, name: m.name, x: 0, y: 0, tugs: old ? old.tugs : 0, at: 0 });
    net.to(m.id, { t: 'you', color: `hsl(${(m.id * 137.5) % 360} 85% 55%)`, name: m.name, id: m.id });
  })
  .on('leave', (m) => players.delete(m.id))
  .on('i', (m) => {
    const p = players.get(m.id);
    if (!p) return;
    p.x = m.x;
    p.y = m.y;
    if (m.g) p.tugs++;
    p.at = performance.now();
  })
  .on('cmd', (m) => console.log('admin cmd', m));

net.connect();

setInterval(() => {
  const lines = [
    `PENCH! host · ${net.connected ? 'online' : 'OFFLINE'} · rtt ${Number.isFinite(net.rtt) ? net.rtt : '–'} ms · in ${net.mpsIn}/s out ${net.mpsOut}/s`,
    `${players.size} players`,
  ];
  for (const p of players.values()) {
    lines.push(`${String(p.id).padStart(3)} ${p.name.padEnd(14)} x ${p.x.toFixed(2).padStart(5)} y ${p.y.toFixed(2).padStart(5)} tugs ${p.tugs}`);
  }
  debug.textContent = lines.join('\n');
  net.state({ phase: 'lobby', n: players.size });
}, 250);
