// Simulates N phones: connects them as players and sends drifting random input
// and random tugs at 20 Hz.
//
//   node scripts/loadtest.js [N=50] [url=ws://localhost:3000] [seconds=0 (forever)]
//   npm run loadtest -- 60 wss://kaipoche.example.com 200
import { WebSocket } from 'ws';

const N = Number(process.argv[2]) || 50;
const base = (process.argv[3] || process.env.URL || 'ws://localhost:3000').replace(/^http/, 'ws').replace(/\/+$/, '');
const seconds = Number(process.argv[4]) || 0;
const HZ = 20;

const NAMES = ['Ravi', 'Neha', 'Amit', 'Priya', 'Kiran', 'Meera', 'Jay', 'Dhruv', 'Isha', 'Parth', 'Riya', 'Harsh',
  'Kavya', 'Yash', 'Nidhi', 'Rohan', 'Tanvi', 'Dev', 'Sneha', 'Manav', 'Pooja', 'Arjun', 'Zeel', 'Hetal', 'Chirag'];

let open = 0;
let sent = 0;
let received = 0;
const events = {};
const phones = [];

function makePhone(i) {
  const name = `${NAMES[i % NAMES.length]}${i >= NAMES.length ? Math.floor(i / NAMES.length) + 1 : ''}`;
  const p = {
    i, name, pid: `loadtest-${String(i).padStart(4, '0')}`,
    x: 0, y: 0, tx: Math.random() * 2 - 1, ty: Math.random() * 2 - 1, next: 0, ws: null, fighting: 0,
  };
  const connect = () => {
    const ws = new WebSocket(`${base}/ws?role=player&name=${encodeURIComponent(name)}&pid=${p.pid}`);
    p.ws = ws;
    ws.on('open', () => { open++; });
    ws.on('message', (d) => {
      received++;
      try {
        const m = JSON.parse(d);
        events[m.t] = (events[m.t] || 0) + 1;
        if (m.t === 'pench') p.fighting = Date.now() + 2500;
      } catch { /* ignore */ }
    });
    ws.on('close', () => { open--; setTimeout(connect, 1000 + Math.random() * 2000); });
    ws.on('error', () => {});
  };
  setTimeout(connect, i * 30); // stagger joins like a real room scanning a QR code
  return p;
}

for (let i = 0; i < N; i++) phones.push(makePhone(i));

setInterval(() => {
  const now = Date.now();
  for (const p of phones) {
    if (!p.ws || p.ws.readyState !== 1) continue;
    if (now > p.next) {
      // pick a new heading every so often; bias slightly upward so kites stay in the sky
      p.tx = Math.random() * 2 - 1;
      p.ty = Math.random() * 1.6 - 0.6;
      p.next = now + 600 + Math.random() * 2600;
    }
    p.x += (p.tx - p.x) * 0.12;
    p.y += (p.ty - p.y) * 0.12;
    const fighting = now < p.fighting;
    const tug = Math.random() < (fighting ? 0.09 : 0.012);
    p.ws.send(`{"t":"i","x":${p.x.toFixed(2)},"y":${p.y.toFixed(2)},"g":${tug ? 1 : 0}}`);
    sent++;
  }
}, 1000 / HZ);

let lastSent = 0;
let lastRecv = 0;
setInterval(async () => {
  let info = '';
  try {
    const r = await fetch(`${base.replace(/^ws/, 'http')}/info`);
    const j = await r.json();
    info = ` · server cpu ${j.cpu}% · ${j.mps} msg/s · host ${j.host ? 'yes' : 'NO'}`;
  } catch { /* server not reachable */ }
  const top = Object.entries(events).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k}:${v}`).join(' ');
  console.log(`[loadtest] ${open}/${N} phones · out ${((sent - lastSent) / 2) | 0}/s in ${((received - lastRecv) / 2) | 0}/s${info} · ${top}`);
  lastSent = sent;
  lastRecv = received;
}, 2000);

if (seconds > 0) setTimeout(() => process.exit(0), seconds * 1000);
