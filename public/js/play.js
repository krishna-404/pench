// Kai Po Che phone controller. Tilt to steer, flick (or the big button) to tug.
import { CFG } from './config.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, lo = -1, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

const S = {
  ws: null, connected: false, joined: false, kicked: false, backoff: 400,
  id: 0, name: '', pid: store.get('kpc.pid') || '',
  x: 0, y: 0, tug: false, roar: false,
  useTouch: false, gotOrientation: false, tilt: 'unknown', // unknown | on | off | denied | blocked | none
  g0: null, b0: null, calib: [],
  lastFlick: 0, lastAig: null,
  offset: 0, rtt: Infinity, pings: 0,
  muted: store.get('kpc.mute') === '1',
  hostOn: true,
};

if (!S.pid) {
  S.pid = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 20);
  store.set('kpc.pid', S.pid);
}

$('name').value = store.get('kpc.name') || '';
// In-app browsers (WhatsApp, Instagram, Facebook…) often hide the motion sensors.
if (/FBAN|FBAV|FB_IAB|Instagram|WhatsApp|Line\/|MicroMessenger|Snapchat|; wv\)/i.test(navigator.userAgent)) {
  $('inapp').style.display = 'block';
}

// ───────────────────────── join ─────────────────────────

// Motion permission is a two-step flow:
//   1. app level  — our own explainer sheet (Allow tilt / Use touch instead)
//   2. browser/OS — only after "Allow tilt"; on iOS this is Safari's prompt,
//      which must be triggered from a tap. Android has no prompt.
// Skipped or refused at either step → touch joystick, plus an "Enable tilt"
// button that restarts the flow.
const SENSOR_EVENTS = [window.DeviceOrientationEvent, window.DeviceMotionEvent];
const needsBrowserAsk = SENSOR_EVENTS.some((E) => E && typeof E.requestPermission === 'function');

$('fly').addEventListener('click', () => {
  requestWakeLock();
  S.name = $('name').value.trim().slice(0, 14);
  store.set('kpc.name', S.name);
  S.joined = true;
  S.kicked = false;
  show('game');
  connect();
  const pref = store.get('kpc.tilt');
  if (pref === 'yes') askBrowser();          // already agreed in-app: still inside this tap
  else if (pref === 'no') useTouchOnly();
  else openPermSheet();
});

function openPermSheet(help = '') {
  $('permHelp').textContent = help;
  $('permHelp').style.display = help ? 'block' : 'none';
  $('perm').classList.add('on');
}

$('permAllow').addEventListener('click', () => {
  store.set('kpc.tilt', 'yes');
  $('perm').classList.remove('on');
  askBrowser();                              // this tap is the user gesture iOS needs
});
$('permSkip').addEventListener('click', () => {
  store.set('kpc.tilt', 'no');
  $('perm').classList.remove('on');
  useTouchOnly();
});

function askBrowser() {
  if (!needsBrowserAsk) {
    startTilt();
    return;
  }
  const asked = performance.now();
  const asks = SENSOR_EVENTS
    .filter((E) => E && typeof E.requestPermission === 'function')
    .map((E) => E.requestPermission().catch(() => 'denied'));
  Promise.all(asks).then((res) => {
    if (res.every((r) => r === 'granted')) {
      startTilt();
      return;
    }
    // An instant refusal means Safari remembered an earlier "Don't Allow" and
    // never showed its prompt: only a reload lets it ask again.
    S.tilt = performance.now() - asked < 350 ? 'blocked' : 'denied';
    useTouchOnly();
    status(S.tilt === 'blocked'
      ? 'Tilt is blocked by the browser. Reload this page, then tap Allow.'
      : 'No tilt — using touch. Tap "Enable tilt" to try again.');
  });
}

function startTilt() {
  S.tilt = 'on';
  S.gotOrientation = false;
  listenSensors();
  setTouch(false);
  // No tilt events within 2 s (desktop, http, no sensor)? Fall back to the joystick.
  setTimeout(() => {
    if (S.gotOrientation) return;
    S.tilt = 'none';
    useTouchOnly();
  }, 2000);
}

function useTouchOnly() {
  if (S.tilt === 'on') S.tilt = 'off';
  setTouch(true);
}

$('name').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('fly').click(); });

function show(id) {
  for (const el of document.querySelectorAll('.screen')) el.classList.toggle('on', el.id === id);
}

let wakeLock = null;
async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
  } catch { /* not allowed */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && S.joined) {
    requestWakeLock();
    if (!S.connected) connect();
  }
});

// ───────────────────────── network ─────────────────────────

function connect() {
  if (S.kicked || !S.joined) return;
  if (S.ws && (S.ws.readyState === 0 || S.ws.readyState === 1)) return;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const q = `role=player&name=${encodeURIComponent(S.name)}&pid=${encodeURIComponent(S.pid)}`;
  const ws = new WebSocket(`${proto}://${location.host}/ws?${q}`);
  S.ws = ws;
  ws.onopen = () => {
    S.connected = true;
    S.backoff = 400;
    S.rtt = Infinity;
    S.pings = 0;
    $('net').classList.remove('off');
    ping();
  };
  ws.onmessage = (ev) => {
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }
    const fn = on[m.t];
    if (fn) fn(m);
  };
  ws.onclose = () => {
    S.connected = false;
    $('net').classList.add('off');
    if (S.kicked || !S.joined) return;
    setTimeout(connect, S.backoff);
    S.backoff = Math.min(S.backoff * 1.6, 4000);
  };
  ws.onerror = () => {};
}

function send(obj) {
  if (S.ws && S.ws.readyState === 1) S.ws.send(JSON.stringify(obj));
}

function ping() { send({ t: 'ping', c: Date.now() }); }
/** Convert a server timestamp to this phone's clock. */
function toLocal(serverMs) { return serverMs - S.offset; }

setInterval(() => {
  if (!S.connected) return;
  const m = { t: 'i', x: Math.round(S.x * 100) / 100, y: Math.round(S.y * 100) / 100, g: S.tug ? 1 : 0 };
  if (S.roar) m.r = 1;
  S.tug = false;
  S.roar = false;
  send(m);
}, 1000 / CFG.PHONE_HZ);

// ───────────────────────── host events ─────────────────────────

const on = {
  pong(m) {
    const now = Date.now();
    const rtt = now - m.c;
    if (rtt < S.rtt) { S.rtt = rtt; S.offset = m.s + rtt / 2 - now; }
    if (++S.pings < 5) setTimeout(ping, 150);
  },
  hi(m) {
    S.id = m.id;
    if (m.pid) { S.pid = m.pid; store.set('kpc.pid', m.pid); }
    $('me').textContent = m.name;
    setHost(!!m.host);
  },
  host(m) { setHost(!!m.on); },
  full() { S.joined = false; show('join'); $('joinMsg').textContent = 'The sky is full — try again in a minute.'; },
  kicked() { S.kicked = true; S.joined = false; show('join'); $('joinMsg').textContent = 'You were removed by the host.'; },
  you(m) {
    setHost(true);
    document.documentElement.style.setProperty('--kite', m.color);
    $('me').textContent = m.name;
  },
  stat(m) {
    setHost(true);
    $('score').textContent = m.score;
    $('rank').textContent = `#${m.rank}/${m.n}`;
    $('left').textContent = m.phase === 'play' ? fmt(m.left) : m.phase === 'lobby' ? 'LOBBY' : '';
    const g = CFG.grades[m.grade] || 'Cotton';
    $('grade').textContent = m.grade < 3 && m.next ? `${g} · ${m.next} cut${m.next > 1 ? 's' : ''} to ${CFG.grades[m.grade + 1]}` : g;
    if (!m.raja) $('garjana').classList.remove('on');
  },
  pench(m) { buzz(60); status(`PENCH with ${m.with} — TUG!`); },
  got(m) { buzz([40, 60, 40]); flash('#fff'); status(`KAI PO CHE! You cut ${m.who}${m.bonus ? ` (+${m.bonus} bonus)` : ''}`); },
  cut(m) { buzz(500); flash('#ff2b2b'); status(m.by ? `Cut by ${m.by}. Respawning…` : 'LAPET! Respawning…'); },
  respawn(m) { status(m.boost ? 'Underdog boost! Shield + stronger manja' : 'Back in the sky!'); },
  act(m) { buzz(30); status(`${m.name} — ${m.msg}`); },
  out() { buzz(600); status('OUT — cheer from the rooftop!'); },
  final(m) { status(`Round over — you finished #${m.rank} of ${m.n} with ${m.score}`); },
  hunted() { buzz([30, 40, 30]); status("You're SHER — you're being hunted!"); },
  sher(m) { status(`${m.name} is SHER — hunt them!`); },
  raja(m) {
    $('rajaPanel').textContent = m.name ? `👑 ${m.name} ${'♥'.repeat(Math.max(0, m.hp))} · ${m.dir || ''}${m.n ? ` · ${m.n} on the Raja — JOIN!` : ''}` : '';
  },
  youRaja() { buzz([60, 40, 60, 40, 120]); status('You are RAJA! Roar with GARJANA'); $('garjana').classList.add('on'); },
  spotlight() { status("You're on the big screen! 🎥"); },
  msg(m) { status(m.text); },
  sfx() { /* synced room sounds arrive with the phone-wow milestone */ },
};

// The game runs on the big screen (the main page). Show a waiting note only
// while it is offline, and clear it by itself once it is back.
const WAITING = 'Waiting for the big screen… (open the main page on a laptop)';
function setHost(on) {
  if (on === S.hostOn && (on || $('status').textContent === WAITING)) return;
  S.hostOn = on;
  if (!on) status(WAITING);
  else if ($('status').textContent === WAITING) status('Look up — find your kite!');
}

function fmt(s) {
  s = Math.max(0, Math.ceil(s));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
function status(text) { $('status').textContent = text; }
function buzz(p) { if (navigator.vibrate) { try { navigator.vibrate(p); } catch { /* ignore */ } } }
function flash(color) {
  const f = $('flash');
  f.style.transition = 'none';
  f.style.background = color;
  f.style.opacity = '0.7';
  requestAnimationFrame(() => { f.style.transition = 'opacity .45s'; f.style.opacity = '0'; });
}

// ───────────────────────── sensors ─────────────────────────

let sensorsOn = false;
function listenSensors() {
  if (sensorsOn) return;
  sensorsOn = true;
  window.addEventListener('deviceorientation', (e) => {
    if (e.gamma == null || e.beta == null) return;
    S.gotOrientation = true;
    if (S.g0 == null) {
      // calibrate on the first stable readings
      S.calib.push([e.gamma, e.beta]);
      if (S.calib.length >= 6) {
        S.g0 = S.calib.reduce((a, c) => a + c[0], 0) / S.calib.length;
        S.b0 = S.calib.reduce((a, c) => a + c[1], 0) / S.calib.length;
      }
      return;
    }
    if (S.useTouch) return;
    S.x = clamp((e.gamma - S.g0) / CFG.TILT_X_DEG);
    S.y = clamp((e.beta - S.b0) / CFG.TILT_Y_DEG);
  });

  window.addEventListener('devicemotion', (e) => {
    let mag = 0;
    const a = e.acceleration;
    if (a && a.x != null) {
      mag = Math.hypot(a.x, a.y, a.z);
    } else if (e.accelerationIncludingGravity && e.accelerationIncludingGravity.x != null) {
      const g = e.accelerationIncludingGravity;
      if (S.lastAig) mag = Math.hypot(g.x - S.lastAig[0], g.y - S.lastAig[1], g.z - S.lastAig[2]) * 1.6;
      S.lastAig = [g.x, g.y, g.z];
    }
    const now = performance.now();
    if (mag > CFG.FLICK_ACCEL && now - S.lastFlick > CFG.FLICK_COOLDOWN_MS) {
      S.lastFlick = now;
      tug();
    }
  });
}

function tug() {
  S.tug = true;
  buzz(15);
}

$('tug').addEventListener('pointerdown', (e) => { e.preventDefault(); tug(); });
$('garjana').addEventListener('pointerdown', (e) => { e.preventDefault(); S.roar = true; buzz(120); });
$('recenter').addEventListener('click', () => { S.g0 = null; S.b0 = null; S.calib = []; status('Re-centred'); });
$('useTouch').addEventListener('click', () => {
  if (!S.useTouch) {
    useTouchOnly();                          // tilt → touch
  } else if (S.tilt === 'blocked') {
    openPermSheet('Your browser is blocking motion access. Reload this page and tap Allow when it asks.');
  } else if (S.tilt === 'none') {
    status('This device has no tilt sensor here (it needs HTTPS and a phone).');
  } else {
    openPermSheet();                         // touch → tilt: app level first, then the browser
  }
});
$('mute').addEventListener('click', () => {
  S.muted = !S.muted;
  store.set('kpc.mute', S.muted ? '1' : '0');
  $('mute').textContent = S.muted ? '🔇' : '🔊';
});
$('mute').textContent = S.muted ? '🔇' : '🔊';

function setTouch(onOff) {
  S.useTouch = onOff;
  $('stick').classList.toggle('on', onOff);
  $('useTouch').textContent = onOff ? 'Enable tilt' : 'Use touch';
  if (!onOff) { S.x = 0; S.y = 0; }
}

// Touch joystick
{
  const stick = $('stick');
  const knob = $('knob');
  let active = null;
  const move = (e) => {
    const r = stick.getBoundingClientRect();
    const dx = (e.clientX - (r.left + r.width / 2)) / (r.width * 0.38);
    const dy = (e.clientY - (r.top + r.height / 2)) / (r.height * 0.38);
    const len = Math.hypot(dx, dy) || 1;
    const k = len > 1 ? 1 / len : 1;
    S.x = clamp(dx * k);
    S.y = clamp(-dy * k); // push up = climb
    knob.style.transform = `translate(${S.x * 100}%, ${-S.y * 100}%)`;
  };
  stick.addEventListener('pointerdown', (e) => { active = e.pointerId; stick.setPointerCapture(active); move(e); });
  stick.addEventListener('pointermove', (e) => { if (e.pointerId === active) move(e); });
  const end = (e) => {
    if (e.pointerId !== active) return;
    active = null;
    S.x = 0; S.y = 0;
    knob.style.transform = '';
  };
  stick.addEventListener('pointerup', end);
  stick.addEventListener('pointercancel', end);
}

document.addEventListener('contextmenu', (e) => e.preventDefault());
export { toLocal };
