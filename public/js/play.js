// Kai Po Che phone controller — "your own little sky".
// Tilt to steer, flick (or the big button) to tug. The kite on this screen
// mirrors your input in real time; the game itself runs on the big screen.
import { CFG } from './config.js';
import { PhoneAudio } from './phone/audio.js';
import { PhoneFx } from './phone/fx.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, lo = -1, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};
const root = document.documentElement;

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
  // what the big screen says about us
  hue: 28, act: 'LOBBY', phase: 'lobby', score: 0, grade: 0, next: CFG.CUTS_PER_GRADE,
  state: 'fly',            // fly | cut | out
  sher: false, amRaja: false, fight: null, countN: 0,
  garjanaReadyAt: 0, garjanaTotal: CFG.raja.GARJANA_COOLDOWN,
  // display
  dx: 0, dy: 0, tugPulse: 0, stringFlash: 0, limp: 0, shieldUntil: 0, respawnAt: 0, respawnTotal: 0,
};

if (!S.pid) {
  S.pid = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 20);
  store.set('kpc.pid', S.pid);
}

const audio = new PhoneAudio(CFG.audio.PHONE);
audio.setMuted(S.muted);
const fx = new PhoneFx($('fx'));

// ───────────────────────── art ─────────────────────────

const KITE_SVG = `<svg viewBox="-50 -62 100 124" xmlns="http://www.w3.org/2000/svg">
  <path class="kfill" d="M0-56 44-10 0 60-44-10Z"/>
  <path class="kacc" d="M-44-10H44L0 60Z" opacity=".94"/>
  <path class="klite" d="M0-56-44-10H0Z" opacity=".55"/>
  <path d="M0-56 44-10 0 60Z" fill="rgba(0,0,40,.13)"/>
  <path d="M0-56V60M-44-10Q0-46 44-10" fill="none" stroke="rgba(40,20,10,.78)" stroke-width="2.2" stroke-linecap="round"/>
  <path d="M-44-10 0-56 44-10" fill="none" stroke="rgba(255,255,255,.9)" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>
  <path class="kacc" d="M-6 60H6L0 73Z"/>
</svg>`;

function setColor(hue, css) {
  S.hue = hue;
  const light = hue > 200 && hue < 290 ? 62 : 55;
  root.style.setProperty('--hue', hue);
  root.style.setProperty('--kite', css || `hsl(${hue} 90% ${light}%)`);
  root.style.setProperty('--kite-dark', `hsl(${hue} 85% ${light - 25}%)`);
  root.style.setProperty('--kite-lite', `hsl(${hue} 100% ${light + 21}%)`);
  root.style.setProperty('--accent', `hsl(${(hue + 150) % 360} 95% 62%)`);
  S.accent = `hsl(${(hue + 150) % 360} 95% 62%)`;
  S.confetti = [`hsl(${hue} 90% ${light}%)`, `hsl(${hue} 100% ${light + 21}%)`, S.accent, '#ffffff', '#ffcf3a'];
}

// a random preview colour until the big screen assigns the real one
setColor(Math.round(Math.random() * 12) * 30);
$('jkite').innerHTML = `${KITE_SVG}<svg class="jtail" viewBox="0 0 40 120" style="display:block;width:26%;margin:-6% auto 0;overflow:visible">
  <path d="M20 0Q4 28 20 54T20 110" fill="none" stroke="var(--accent)" stroke-width="7" stroke-linecap="round"/></svg>`;
$('kitein').innerHTML = KITE_SVG.replace('<svg ', '<svg id="kite" ');
$('fkiteWrap').innerHTML = KITE_SVG.replace('<svg ', '<svg id="fkite" ');
{
  const box = $('lanterns');
  for (let i = 0; i < 9; i++) {
    const l = document.createElement('i');
    l.className = 'lantern';
    l.style.left = `${4 + ((i * 37) % 90)}%`;
    l.style.animationDuration = `${12 + (i % 4) * 3.5}s`;
    l.style.animationDelay = `${-i * 1.9}s`;
    box.appendChild(l);
  }
}

$('name').value = store.get('kpc.name') || '';
$('waitHint').textContent = `Open ${location.origin}/ on a laptop to start the sky.`;
// In-app browsers (WhatsApp, Instagram, Facebook…) often hide the motion sensors.
if (/FBAN|FBAV|FB_IAB|Instagram|WhatsApp|Line\/|MicroMessenger|Snapchat|; wv\)/i.test(navigator.userAgent)) {
  $('inapp').style.display = 'block';
}

// ───────────────────────── small UI helpers ─────────────────────────

/** Haptic language: short = info, double = good, long = bad. Always paired with something visual. */
const BUZZ = { short: 30, double: [40, 60, 40], long: 400, heavy: [140], raja: [60, 40, 60, 40, 160], tick: 12 };
function buzz(kind) {
  if (!navigator.vibrate) return;
  try { navigator.vibrate(BUZZ[kind] || kind); } catch { /* ignore */ }
}

function replay(el, cls = 'on') {
  el.classList.remove(cls);
  void el.offsetWidth; // restart the CSS animation
  el.classList.add(cls);
}

function flash(color = '#fff') {
  $('flash').style.background = color;
  replay($('flash'));
}

function status(text) {
  const el = $('status');
  el.textContent = text;
  replay(el, 'pop');
}

let toastTimer = 0;
function toast(icon, title, sub = '', kind = '') {
  const el = $('toast');
  el.className = kind;
  $('ticon').textContent = icon;
  $('ttitle').textContent = title;
  $('tsub').textContent = sub;
  replay(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 3000);
}

function big(gu, en, sub) {
  const el = $('big');
  el.children[0].textContent = gu;
  el.children[1].textContent = en;
  el.children[2].textContent = sub;
  el.children[2].style.display = sub ? '' : 'none';
  replay(el);
  // the overlay carries the message; keep the status line from showing through it
  const st = $('status');
  st.style.opacity = '0';
  clearTimeout(big.timer);
  big.timer = setTimeout(() => { st.style.opacity = ''; }, 1500);
}

function fmt(s) {
  s = Math.max(0, Math.ceil(s));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function show(id) {
  for (const el of document.querySelectorAll('.screen')) el.classList.toggle('on', el.id === id);
  if (id === 'game') requestAnimationFrame(layout);
}

/** "Waiting for the big screen" is a state, shown only while the host is off. */
function setWaiting(on) {
  S.hostOn = !on;
  $('wait').classList.toggle('on', on && S.joined);
}

// ───────────────────────── sky / act ─────────────────────────

const SKY = {
  LOBBY: ['#3b5bd9', '#e984a8', 'day'],
  COUNTDOWN: ['#5fb4f0', '#cfeaf7', 'day'],
  SAVAR: ['#5fb4f0', '#cfeaf7', 'day'],
  PENCH: ['#04a6ac', '#ffb347', 'day'],
  AANDHI: ['#1d1430', '#473563', 'storm'],
  RAAT: ['#050720', '#1a2170', 'night'],
  SUDDEN: ['#1c0312', '#5a0b22', 'night'],
  PODIUM: ['#050720', '#3a2180', 'night'],
};
let skyFront = 'skyA';
function setAct(key, label) {
  if (!SKY[key]) key = 'LOBBY';
  const LABEL = { PENCH: 'PENCH KHULLA', SUDDEN: 'SUDDEN DEATH', COUNTDOWN: 'GET READY', PODIUM: 'ROUND OVER' };
  $('actname').textContent = label || LABEL[key] || key;
  if (key === S.act && $(skyFront).style.background) return;
  S.act = key;
  const [a0, a1, mood] = SKY[key];
  const back = skyFront === 'skyA' ? 'skyB' : 'skyA';
  $(back).style.background = mood === 'day'
    ? `linear-gradient(180deg, ${a0} 0%, ${a1} 44%, var(--kite) 100%)`
    : `linear-gradient(180deg, ${a0} 0%, ${a1} 52%, var(--kite-dark) 100%)`;
  $(back).classList.add('on');
  $(skyFront).classList.remove('on');
  skyFront = back;
  const g = $('game');
  g.classList.toggle('night', mood === 'night');
  g.classList.toggle('storm', mood === 'storm');
  $('tint').style.opacity = mood === 'day' ? '.5' : '.28';
  $('left').classList.toggle('sd', key === 'SUDDEN');
}
setAct('LOBBY');

// distant lightning during the storm act
setInterval(() => {
  if (S.act === 'AANDHI' && S.joined && document.visibilityState === 'visible' && Math.random() < 0.3) replay($('stormfx'), 'zap');
}, 2200);

// ───────────────────────── manja grade ─────────────────────────

function setGrade(grade, next, celebrate = false) {
  grade = clamp(grade | 0, 0, 3);
  const per = CFG.CUTS_PER_GRADE;
  const name = CFG.grades[grade] || 'Cotton';
  S.grade = grade;
  S.next = next;
  $('gname').textContent = `${name.toUpperCase()} MANJA`;
  $('gname').className = `g${grade}`;
  $('gbar').className = `g${grade}${celebrate ? ' shine' : ''}`;
  if (celebrate) replay($('gbar'), 'shine');
  const fill = grade >= 3 ? 1 : clamp((per - (next || per)) / per, 0, 1);
  $('gfill').style.transform = `scaleX(${fill})`;
  $('gnext').textContent = grade >= 3 ? 'Top grade — unstoppable!' : `${next} cut${next === 1 ? '' : 's'} to ${CFG.grades[grade + 1]}`;
}
setGrade(0, CFG.CUTS_PER_GRADE);

// ───────────────────────── kite state ─────────────────────────

function kiteCut() {
  if (S.state !== 'fly') return;
  S.state = 'cut';
  S.limp = 0.001;
  const k = $('kitein');
  k.classList.remove('rise', 'gone');
  replay(k, 'snap');
  $('shield').classList.remove('on');
}

function kiteRise(shield = 0, boost = false) {
  S.state = 'fly';
  S.limp = 0;
  const k = $('kitein');
  k.classList.remove('snap', 'gone');
  replay(k, 'rise');
  $('respawn').hidden = true;
  S.respawnAt = 0;
  $('out').classList.remove('on');
  if (shield > 0) {
    S.shieldUntil = performance.now() + shield * 1000;
    $('shield').classList.add('on');
    $('shield').classList.toggle('boost', boost);
  }
}

function respawnRing(wait) {
  if (!(wait > 0)) return;
  S.respawnTotal = wait * 1000;
  S.respawnAt = performance.now() + S.respawnTotal;
  $('respawn').hidden = false;
}

function startFight(m) {
  S.fight = { with: m.with, hue: m.hue, m: 0, raja: !!m.raja, last: performance.now() };
  const col = m.raja ? '#ffcf3a' : `hsl(${m.hue} 95% 58%)`;
  root.style.setProperty('--opp', col);
  $('edge').classList.add('on');
  $('tugwrap').classList.add('fight');
  setMeter(0);
  audio.penchStart();
  if (m.mine) {
    buzz('short');
    status("They're on your string — TUG or ROAR!");
  } else if (m.raja) {
    buzz('heavy');
    status("You're on the RAJA's string — TUG together!");
  } else {
    buzz('short');
    status(`PENCH with ${m.with} — TUG!`);
  }
}

function endFight() {
  if (!S.fight) return;
  S.fight = null;
  $('edge').classList.remove('on');
  $('tugwrap').classList.remove('fight');
  audio.penchEnd();
}

const RING_C = 2 * Math.PI * 54;
function setMeter(m) {
  if (S.fight) S.fight.m = m;
  const p = clamp((m + 1) / 2, 0.02, 0.98);
  $('ringYou').style.strokeDasharray = `${(RING_C * p).toFixed(1)} ${RING_C.toFixed(1)}`;
  audio.penchMeter(m);
}

function setCrown(kind) {
  const c = $('crown');
  if (!kind) { c.classList.remove('on', 'sher'); return; }
  if (c.classList.contains('on') && c.classList.contains('sher') === (kind === 'sher')) return;
  c.classList.toggle('sher', kind === 'sher');
  replay(c);
}

function becomeRaja(announce) {
  if (S.amRaja) return;
  S.amRaja = true;
  S.sher = false;
  $('game').classList.add('raja');
  $('garjana').hidden = false;
  setCrown('raja');
  if (announce) {
    buzz('raja');
    flash('#ffcf3a');
    audio.crown();
    fx.burst(fx.w / 2, fx.h * 0.4, ['#ffcf3a', '#fff3b0', '#ffffff', '#ff7a1a'], 90, 1.1);
    toast('👑', 'YOU ARE RAJA!', 'The whole room is coming. Roar with GARJANA.', 'gold');
    status('You are RAJA! Roar with GARJANA 🦁');
  }
  requestAnimationFrame(layout);
}

function endRaja() {
  if (!S.amRaja) return;
  S.amRaja = false;
  $('game').classList.remove('raja');
  $('garjana').hidden = true;
  setCrown(S.sher ? 'sher' : null);
  $('rajaPanel').hidden = true;
  requestAnimationFrame(layout);
}

/** Radial charge on the GARJANA button: `cd` seconds until it is ready. */
function setGarjana(cd) {
  const now = performance.now();
  const fill = $('garjanaFill');
  const btn = $('garjana');
  if (!(cd > 0.05)) {
    if (S.garjanaReadyAt > now + 400 || !btn.classList.contains('ready')) {
      S.garjanaReadyAt = 0;
      fill.style.transition = 'transform .2s';
      fill.style.transform = 'scale(1)';
      btn.classList.add('ready');
    }
    return;
  }
  // already animating toward (roughly) the same moment? leave it alone
  if (Math.abs(S.garjanaReadyAt - (now + cd * 1000)) < 700) return;
  S.garjanaReadyAt = now + cd * 1000;
  btn.classList.remove('ready');
  fill.style.transition = 'none';
  fill.style.transform = `scale(${clamp(1 - cd / S.garjanaTotal, 0, 1)})`;
  void fill.offsetWidth;
  fill.style.transition = `transform ${cd}s linear`;
  fill.style.transform = 'scale(1)';
  clearTimeout(setGarjana.t);
  setGarjana.t = setTimeout(() => { if (S.amRaja) { btn.classList.add('ready'); buzz('tick'); } }, cd * 1000);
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
  // Everything that needs a user gesture starts inside this tap.
  audio.unlock();
  requestWakeLock();
  S.name = $('name').value.trim().slice(0, 14);
  store.set('kpc.name', S.name);
  S.joined = true;
  S.kicked = false;
  $('name').blur();
  $('joinMsg').textContent = '';
  // the kite launches off the top, and the cockpit fades in from it
  $('jkite').classList.add('launch');
  setTimeout(() => { if (S.joined) show('game'); }, 330);
  audio.tug();
  connect();
  const pref = store.get('kpc.tilt');
  if (pref === 'yes') askBrowser();          // already agreed in-app: still inside this tap
  else if (pref === 'no') useTouchOnly();
  else setTimeout(openPermSheet, 450);
});

function backToJoin(msg) {
  S.joined = false;
  $('jkite').classList.remove('launch');
  $('wait').classList.remove('on');
  $('final').classList.remove('on');
  $('perm').classList.remove('on');
  endFight();
  show('join');
  $('joinMsg').textContent = msg;
}

function openPermSheet(help = '') {
  $('permHelp').textContent = help;
  $('permHelp').style.display = help ? 'block' : 'none';
  $('perm').classList.add('on');
}

$('permAllow').addEventListener('click', () => {
  store.set('kpc.tilt', 'yes');
  $('perm').classList.remove('on');
  audio.unlock();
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
      ? 'Tilt is blocked by the browser — using touch. Reload the page to be asked again.'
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
    lastFrame = performance.now();
  } else {
    audio.penchEnd();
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
    if (S.ws !== ws) return;
    S.connected = false;
    $('net').classList.add('off');
    endFight();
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

const WHY = {
  kabutar: 'LAPET! A pigeon cut your string',
  zone: 'Your string frayed outside the ring!',
  rajaFall: 'Your reign is over!',
};

const on = {
  pong(m) {
    const now = Date.now();
    const rtt = now - m.c;
    if (rtt < S.rtt) { S.rtt = rtt; S.offset = m.s + rtt / 2 - now; }
    if (++S.pings < 5) setTimeout(ping, 150);
    else setTimeout(ping, 30000); // follow slow clock drift
  },
  hi(m) {
    S.id = m.id;
    if (m.pid) { S.pid = m.pid; store.set('kpc.pid', m.pid); }
    $('me').textContent = m.name;
    setWaiting(!m.host);
  },
  host(m) {
    const was = S.hostOn;
    setWaiting(!m.on);
    if (m.on && !was) status('The big screen is on — look up!');
  },
  full() { backToJoin('The sky is full — try again in a minute.'); },
  kicked() { S.kicked = true; backToJoin('You were removed by the host.'); },
  you(m) {
    setWaiting(false);
    setColor(m.hue ?? S.hue, m.color);
    $('me').textContent = m.name;
    $('fname').textContent = m.name;
  },
  stat(m) {
    setWaiting(false);
    if (m.score > S.score) replay($('score'), 'bump');
    S.score = m.score;
    S.phase = m.phase;
    $('score').textContent = m.score;
    $('rank').textContent = `#${m.rank} / ${m.n}`;
    $('left').textContent = m.phase === 'play' ? fmt(m.left) : '';
    const key = m.sd ? 'SUDDEN' : m.act;
    if (key !== S.act) setAct(key);
    if (m.grade !== S.grade || m.next !== S.next) setGrade(m.grade, m.next);
    // reconcile anything we may have missed while the socket blinked
    if (m.st === 'fly' && S.state !== 'fly') kiteRise();
    else if (m.st === 'cut' && S.state === 'fly') kiteCut();
    else if (m.st === 'out' && S.state !== 'out') { kiteCut(); S.state = 'out'; $('out').classList.add('on'); }
    if (m.raja && !S.amRaja) becomeRaja(false);
    else if (!m.raja && S.amRaja) endRaja();
    S.sher = !!m.sher;
    if (!S.amRaja) setCrown(S.sher ? 'sher' : null);
  },
  pench(m) { startFight(m); },
  pm(m) {
    // a Raja gets no `pench` when the gang latches on — the meter itself starts the fight
    if (!S.fight && m.raja && S.amRaja) startFight({ with: 'the gang', hue: 0, raja: 1, mine: 1 });
    if (!S.fight) return;
    S.fight.last = performance.now();
    setMeter(m.m);
  },
  pe() { endFight(); },
  got(m) {
    endFight();
    buzz('double');
    flash('#ffffff');
    audio.got();
    fx.burst(S.kx || fx.w / 2, S.ky || fx.h * 0.4, S.confetti, m.bonus ? 110 : 70, m.bonus ? 1.25 : 1);
    const pts = (m.pts || 1) + (m.bonus || 0);
    big('કાઈ પો છે!', 'KAI PO CHE!', `You cut ${m.who} · +${pts}${m.bonus ? ' (bounty!)' : ''}`);
    status(`KAI PO CHE! You cut ${m.who}`);
    S.score = m.score;
    $('score').textContent = m.score;
    replay($('score'), 'bump');
    const per = CFG.CUTS_PER_GRADE;
    if (m.up) {
      // level up: the bar fills with a shine, then the string morphs
      $('gfill').style.transform = 'scaleX(1)';
      replay($('gbar'), 'shine');
      setTimeout(() => {
        setGrade(m.grade, per, true);
        S.stringFlash = 1;
        audio.gradeUp();
        buzz('double');
        toast(m.grade >= 3 ? '✨' : '⬆️', `${CFG.grades[m.grade].toUpperCase()} MANJA!`,
          m.grade >= 3 ? 'Golden string — the strongest there is' : 'Your string just got stronger', m.grade >= 3 ? 'gold' : '');
      }, 520);
    } else if (m.grade < 3) {
      setGrade(m.grade, S.next > 1 ? S.next - 1 : per, true);
    }
  },
  cut(m) {
    endFight();
    kiteCut();
    replay($('vig'));
    flash('#ff2b2b');
    buzz('long');
    audio.cut();
    respawnRing(m.wait);
    if (m.grade !== undefined && m.grade !== S.grade) setGrade(m.grade, CFG.CUTS_PER_GRADE);
    status(m.by ? (m.why === 'raja' ? `The Raja ${m.by} cut you!` : `Cut by ${m.by}. Respawning…`) : (WHY[m.why] || 'LAPET! Your string snapped'));
  },
  out(m) {
    endFight();
    kiteCut();
    S.state = 'out';
    replay($('vig'));
    flash('#ff2b2b');
    buzz('long');
    audio.cut();
    $('outBy').textContent = m.by ? `Cut by ${m.by} in sudden death` : 'Your string snapped in sudden death';
    $('out').classList.add('on');
    status('OUT — cheer from the rooftop!');
  },
  respawn(m) {
    kiteRise(m.shield || 0, !!m.boost);
    audio.blip();
    if (m.boost) {
      buzz('double');
      toast('💪', 'UNDERDOG BOOST!', 'Long shield + stronger manja', 'dark');
      status('Underdog boost! Shield + stronger manja');
    } else {
      status('Back in the sky!');
    }
  },
  act(m) {
    setAct(m.key, m.name);
    if (m.key === 'LOBBY' || m.key === 'PODIUM') {
      $('out').classList.remove('on');
      endFight();
    }
    buzz('short');
    const icon = { SAVAR: '🌅', PENCH: '✂️', AANDHI: '⛈️', RAAT: '🌙', SUDDEN: '💀', PODIUM: '🏆', LOBBY: '🪁' }[m.key] || '🪁';
    if (S.joined && m.key !== 'LOBBY') toast(icon, m.name, m.msg, m.key === 'SUDDEN' ? 'red' : m.key === 'RAAT' || m.key === 'AANDHI' ? 'dark' : '');
    status(`${m.name} — ${m.msg}`);
  },
  count(m) {
    S.countN = m.n || 3;
    $('final').classList.remove('on');
    status('Get ready…');
  },
  hunted(m) {
    S.sher = true;
    if (!S.amRaja) setCrown('sher');
    buzz('double');
    flash('#ffcf3a');
    toast('🦁', "YOU'RE SHER!", `${m.by || 'Everyone'} hunting you — +${CFG.SHER_BOUNTY} on your head`, 'gold');
    status("You're SHER — you're being hunted!");
  },
  sher(m) {
    toast('🦁', `${m.name} is SHER`, `Cut them for +${CFG.SHER_BOUNTY}`, 'dark');
    status(`${m.name} is SHER — hunt them!`);
  },
  raja(m) {
    const panel = $('rajaPanel');
    if (!m.name) {
      if (!panel.hidden) { panel.hidden = true; layout(); }
      if (S.amRaja) endRaja();
      return;
    }
    const max = Math.max(1, m.max || m.hp || 1);
    const pips = $('rajaHp');
    if (pips.children.length !== max) pips.innerHTML = '<i></i>'.repeat(max);
    for (let i = 0; i < max; i++) pips.children[i].className = i < m.hp ? 'on' : '';
    if (m.you) {
      becomeRaja(false);
      $('compass').style.display = 'none';
      $('rajaName').textContent = '👑 YOU ARE RAJA';
      $('rajaMsg').textContent = m.n ? `${m.n} on your string — ROAR!` : 'Solo attackers are easy prey';
      setGarjana(m.cd || 0);
    } else {
      $('compass').style.display = '';
      $('compass').firstElementChild.style.transform = `rotate(${Number(m.a) || 0}rad)`;
      $('rajaName').textContent = `👑 ${m.name}`;
      $('rajaMsg').textContent = m.on ? "You're on his string — TUG!" : m.n ? `${m.n} on the Raja — JOIN!` : `Cross his string — he's ${m.dir || 'near'}`;
    }
    if (panel.hidden) { panel.hidden = false; layout(); }
  },
  youRaja(m) {
    becomeRaja(true);
    setGarjana(m.cd || 0);
  },
  garjana(m) {
    S.garjanaTotal = m.cd || CFG.raja.GARJANA_COOLDOWN;
    S.garjanaReadyAt = 0;
    setGarjana(S.garjanaTotal);
    buzz('heavy');
    flash('#ffcf3a');
    audio.roar();
    status('GARJANA! 🦁');
  },
  spotlight() {
    replay($('spot'));
    buzz('short');
    status("You're on the big screen! 🎥");
  },
  msg(m) {
    if (m.buzz) buzz(m.buzz);
    if (m.buzz === 'double') flash('#ffffff');
    status(m.text);
  },
  final(m) {
    endFight();
    $('out').classList.remove('on');
    $('fname').textContent = $('me').textContent;
    $('frank').innerHTML = `#${Number(m.rank) || 0}<small>OF ${Number(m.n) || 0} KITE${m.n === 1 ? '' : 'S'}</small>`;
    $('fscore').textContent = m.score;
    $('fcuts').textContent = m.cuts ?? 0;
    $('fgrade').textContent = CFG.grades[m.grade] || 'Cotton';
    $('fstreak').textContent = m.streak ?? 0;
    const badge = $('fbadge');
    badge.hidden = !m.raja && m.rank > 3;
    badge.textContent = m.raja === 2 ? '👑 Cut the Raja ✔' : m.raja === 1 ? '👑 Hit the Raja ✔' : m.rank === 1 ? '🏆 Champion of the sky' : '🏅 On the podium';
    fitFinal();
    $('final').classList.add('on');
    buzz(m.rank <= 3 ? 'double' : 'short');
    if (m.rank <= 3) fx.burst(fx.w / 2, fx.h * 0.3, S.confetti, 120, 1.3);
    status(`Round over — you finished #${m.rank} of ${m.n}`);
  },
  sfx(m) {
    const at = toLocal(m.at);
    audio.sync(m.name, at);
    const delay = Math.max(0, at - Date.now());
    if (delay > 3000) return;
    // the visuals land on the same beat as the sound
    setTimeout(() => {
      if (m.name === 'beep' && S.countN > 0) {
        $('count').textContent = S.countN--;
        replay($('count'));
        buzz('short');
      } else if (m.name === 'go') {
        S.countN = 0;
        $('count').textContent = 'GO!';
        replay($('count'));
        buzz('double');
      } else if (m.name === 'heart') {
        replay($('vig'));
        buzz('tick');
      } else if (m.name === 'horn') {
        flash('#ffffff');
        buzz('long');
      } else if (m.name === 'chime') {
        flash('#ffcf3a');
        fx.burst(fx.w / 2, fx.h * 0.35, ['#ffcf3a', '#fff3b0', '#ffffff'], 60);
      }
    }, delay);
  },
};

$('again').addEventListener('click', () => $('final').classList.remove('on'));

/** Keep the whole result card on screen on short phones (it must screenshot in one piece). */
function fitFinal() {
  const card = $('fcard');
  card.style.zoom = '';
  const room = window.innerHeight - $('again').offsetHeight - 64;
  const h = card.offsetHeight;
  if (h > room && room > 100) card.style.zoom = String(Math.max(0.6, room / h));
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
  S.tugPulse = 1;
  buzz('tick');
  audio.tug();
}

{
  const b = $('tug');
  const up = () => b.classList.remove('down');
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); audio.unlock(); b.classList.add('down'); tug(); });
  b.addEventListener('pointerup', up);
  b.addEventListener('pointercancel', up);
  b.addEventListener('pointerleave', up);
}
$('garjana').addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (performance.now() < S.garjanaReadyAt - 150) {
    status('The roar is still charging…');
    buzz('tick');
    return;
  }
  S.roar = true;
  buzz('heavy');
});
$('recenter').addEventListener('click', () => {
  S.g0 = null; S.b0 = null; S.calib = [];
  status(S.useTouch ? 'Touch mode — drag the stick to steer' : 'Re-centred — hold the phone how you like');
  buzz('tick');
});
$('useTouch').addEventListener('click', () => {
  if (!S.useTouch) {
    useTouchOnly();                          // tilt → touch
  } else if (S.tilt === 'blocked') {
    openPermSheet('Your browser is blocking motion access. Reload this page and tap Allow when it asks (on Android, also check Site settings → Motion sensors).');
  } else if (S.tilt === 'none') {
    status('This device has no tilt sensor here (it needs HTTPS and a phone).');
  } else {
    openPermSheet();                         // touch → tilt: app level first, then the browser
  }
});
function paintMute() { $('mute').textContent = S.muted ? '🔇' : '🔊'; }
$('mute').addEventListener('click', () => {
  S.muted = !S.muted;
  store.set('kpc.mute', S.muted ? '1' : '0');
  audio.unlock();
  audio.setMuted(S.muted);
  paintMute();
  if (!S.muted) audio.blip();
});
paintMute();

function setTouch(onOff) {
  S.useTouch = onOff;
  $('controls').className = onOff ? 'touch' : 'tilt';
  $('useTouch').textContent = onOff ? 'Enable tilt' : 'Use touch';
  $('recenter').style.display = onOff ? 'none' : '';
  if (!onOff) { S.x = 0; S.y = 0; }
  requestAnimationFrame(layout);
}

// Touch joystick
{
  const stick = $('stick');
  const knob = $('knob');
  let active = null;
  let rect = null;
  const move = (e) => {
    const r = rect;
    const dx = (e.clientX - (r.left + r.width / 2)) / (r.width * 0.34);
    const dy = (e.clientY - (r.top + r.height / 2)) / (r.height * 0.34);
    const len = Math.hypot(dx, dy) || 1;
    const k = len > 1 ? 1 / len : 1;
    S.x = clamp(dx * k);
    S.y = clamp(-dy * k); // push up = climb
    knob.style.transform = `translate3d(${(S.x * r.width * 0.3).toFixed(1)}px, ${(-S.y * r.height * 0.3).toFixed(1)}px, 0)`;
  };
  stick.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    active = e.pointerId;
    rect = stick.getBoundingClientRect();
    try { stick.setPointerCapture(active); } catch { /* ignore */ }
    move(e);
  });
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

// ───────────────────────── the cockpit loop ─────────────────────────

const G = { w: 1, h: 1, sw: 1, sh: 1, bx: 0, by: 0, ks: 150 };
function layout() {
  const game = $('game').getBoundingClientRect();
  const st = $('stage').getBoundingClientRect();
  if (!game.width || !st.height) return;
  G.w = game.width; G.h = game.height;
  // the Raja panel takes the top of the stage; the kite (crown above, tail below) gets the rest
  const top = $('rajaPanel').hidden ? 0 : 62;
  const avail = Math.max(80, st.height - top);
  G.sw = st.width; G.sh = avail;
  G.ks = Math.round(Math.min(avail * 0.4, st.width * 0.42, 190));
  const restY = top + avail * 0.5 - G.ks * 0.12;
  $('kitewrap').style.top = `${restY.toFixed(1)}px`;
  $('respawn').style.top = `${restY.toFixed(1)}px`;
  G.bx = st.left - game.left + st.width / 2;
  G.by = st.top - game.top + restY;
  root.style.setProperty('--ks', `${G.ks}px`);
  if (fx.w !== G.w || fx.h !== G.h) fx.resize(G.w, G.h);
}
window.addEventListener('resize', () => requestAnimationFrame(layout));
window.addEventListener('orientationchange', () => setTimeout(layout, 250));

const wrap = $('kitewrap');
let lastFrame = performance.now();
let time = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (!S.joined || document.visibilityState !== 'visible') { lastFrame = now; return; }
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  time += dt;

  // the kite mirrors your input right away (a light filter only hides sensor jitter)
  const k = 1 - Math.exp(-dt * 26);
  S.dx += (S.x - S.dx) * k;
  S.dy += (S.y - S.dy) * k;
  if (S.tugPulse > 0) S.tugPulse = Math.max(0, S.tugPulse - dt * 4);
  if (S.stringFlash > 0) S.stringFlash = Math.max(0, S.stringFlash - dt * 1.3);
  if (S.state !== 'fly' && S.limp < 1) S.limp = Math.min(1, S.limp + dt * 1.6);

  // the meter arrives 5×/s while a fight lasts; silence means it is over
  if (S.fight && now - S.fight.last > 1100) endFight();
  const fighting = !!S.fight;
  const kx = G.bx + S.dx * G.sw * 0.25;
  const ky = G.by - S.dy * G.sh * 0.17 + Math.sin(time * 1.7) * 4 - S.tugPulse * 14;
  const rot = S.dx * 0.44 + Math.sin(time * 2.3) * 0.045 + (fighting ? Math.sin(time * 46) * 0.035 : 0);
  S.kx = kx; S.ky = ky;
  const sc = 1 + S.tugPulse * 0.12;
  wrap.style.transform = `translate3d(${(kx - G.bx).toFixed(1)}px, ${(ky - G.by).toFixed(1)}px, 0) rotate(${rot.toFixed(4)}rad) scale(${sc.toFixed(3)})`;

  fx.draw({
    kx, ky, rot, ks: G.ks, grade: S.amRaja ? 3 : S.grade, alive: S.state === 'fly', limp: S.limp,
    fight: fighting, m: fighting ? S.fight.m : 0, flash: S.stringFlash, time, dt,
    accent: S.amRaja ? '#ff7a1a' : S.accent, wind: S.dx,
  });

  if (S.shieldUntil && now > S.shieldUntil) { S.shieldUntil = 0; $('shield').classList.remove('on'); }
  if (S.respawnAt) {
    const left = S.respawnAt - now;
    if (left <= 0) { S.respawnAt = 0; $('respawnN').textContent = ''; }
    else {
      $('respawnArc').style.strokeDashoffset = (327 * (1 - left / S.respawnTotal)).toFixed(1);
      const n = Math.ceil(left / 1000);
      if ($('respawnN').textContent !== String(n)) $('respawnN').textContent = n;
    }
  }
}
requestAnimationFrame(frame);

// iOS: stop pinch / double-tap zoom and the long-press menu
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());
