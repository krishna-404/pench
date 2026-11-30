// Kai Po Che admin / director console.
//
// Access is gated by the relay: the console stays on the lock screen until the
// server answers {t:'ok'} for a key matching its ADMIN_KEY env var. The key
// lives only in memory and in the URL fragment (never sent in HTTP requests,
// never written to storage).
//
// Commands and the 2 Hz state message are documented in js/host/commands.js.

const $ = (id) => document.getElementById(id);
const GRADES = ['Cotton', 'Bareilly', 'Kaanch', 'Golden'];
const ACTS = { SAVAR: 'SAVAR', PENCH: 'PENCH KHULLA', AANDHI: 'AANDHI', RAAT: 'RAAT' };
const STALE_MS = 3000;

const A = {
  ws: null, key: '', authed: false, connected: false, backoff: 500, retry: 0,
  state: null, stateAt: 0, hostOn: true,
  sel: null,            // player id shown in the sheet
  rows: new Map(),      // player id → row refs (keyed DOM updates)
  q: '',
};

// ───────────────────────── lock / auth ─────────────────────────

const fromHash = (() => {
  try { return decodeURIComponent(location.hash.replace(/^#/, '')); } catch { return ''; }
})();
if (fromHash) {
  A.key = fromHash;
  $('lockMsg').textContent = '';
  $('unlock').disabled = true;
  $('unlock').textContent = 'Checking…';
  connect();
}

$('unlock').addEventListener('click', tryUnlock);
$('key').addEventListener('keydown', (e) => { if (e.key === 'Enter') tryUnlock(); });
$('lockBtn').addEventListener('click', () => lock('Console locked. Enter the key to unlock it again.'));

function tryUnlock() {
  const k = $('key').value.trim();
  if (!k) { $('lockMsg').textContent = 'Type the admin key first.'; return; }
  A.key = k;
  $('lockMsg').textContent = '';
  $('unlock').disabled = true;
  $('unlock').textContent = 'Checking…';
  connect();
}

function dropSocket() {
  clearTimeout(A.retry);
  const old = A.ws;
  A.ws = null;
  A.connected = false;
  if (old) {
    old.onopen = old.onmessage = old.onclose = old.onerror = null;
    try { old.close(); } catch { /* already closed */ }
  }
}

function connect() {
  dropSocket();
  if (!A.key) return;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/ws?role=admin&key=${encodeURIComponent(A.key)}`);
  A.ws = ws;
  let denied = false;

  ws.onmessage = (ev) => {
    if (A.ws !== ws) return;
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }
    switch (m.t) {
      case 'denied':
        denied = true;
        lock(m.reason === 'admin-disabled'
          ? 'Admin is disabled: the server has no ADMIN_KEY set.'
          : 'Wrong key.');
        break;
      case 'ok':
        A.authed = true;
        A.connected = true;
        A.backoff = 500;
        A.hostOn = !!m.host;
        unlockUi();
        break;
      case 'state':
        if (!A.authed) return;
        A.state = m;
        A.stateAt = Date.now();
        A.hostOn = true;
        render();
        break;
      case 'host':
        A.hostOn = !!m.on;
        if (!A.hostOn) A.stateAt = 0;
        render();
        break;
      default:
        break;
    }
  };
  ws.onclose = () => {
    if (A.ws !== ws) return;
    A.connected = false;
    if (denied) return;
    if (!A.authed) {
      lock('Could not reach the server. Check the connection and try again.');
      return;
    }
    render();
    A.retry = setTimeout(connect, A.backoff);
    A.backoff = Math.min(A.backoff * 1.6, 5000);
  };
  ws.onerror = () => {};
}

function unlockUi() {
  // keep the key in the fragment so a refresh stays unlocked (fragments never reach the server)
  history.replaceState(null, '', `${location.pathname}#${encodeURIComponent(A.key)}`);
  $('key').value = '';
  $('lock').hidden = true;
  $('app').hidden = false;
  measureStrip();
  render();
}

function lock(msg) {
  A.authed = false;
  A.key = '';
  A.state = null;
  A.stateAt = 0;
  A.sel = null;
  dropSocket();
  history.replaceState(null, '', location.pathname);
  $('app').hidden = true;
  $('sheetWrap').hidden = true;
  for (const r of A.rows.values()) r.el.remove();
  A.rows.clear();
  $('lock').hidden = false;
  $('unlock').disabled = false;
  $('unlock').textContent = 'Unlock';
  $('lockMsg').textContent = msg || '';
  $('key').value = '';
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && A.authed && (!A.ws || A.ws.readyState > 1)) {
    A.backoff = 500;
    connect();
  }
});

// ───────────────────────── sending ─────────────────────────

const hostLive = () => A.connected && A.hostOn && Date.now() - A.stateAt < STALE_MS;

function send(c, args = {}, label = '', el = null) {
  if (!A.authed || !A.ws || A.ws.readyState !== 1) {
    toast('Not connected to the server', true);
    return false;
  }
  // The relay told us there is no big screen: it would drop the command.
  if (!A.hostOn || !A.state) {
    toast('Big screen offline — nothing to control', true);
    return false;
  }
  A.ws.send(JSON.stringify({ t: 'cmd', c, ...args }));
  if (el) flash(el);
  // A big screen that is merely slow (no state for a few seconds) still gets the command.
  if (!hostLive()) toast(`Sent · ${label || c} — big screen is slow to answer`, true);
  else if (label) toast(`Sent · ${label}`);
  return true;
}

let toastTimer = 0;
function toast(text, bad = false) {
  const t = $('toast');
  t.textContent = text;
  t.classList.toggle('bad', bad);
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), bad ? 2400 : 1400);
}

function flash(el) {
  el.classList.remove('sent');
  void el.offsetWidth;
  el.classList.add('sent');
}

/** Two-tap confirm for destructive buttons. Returns true on the confirming tap. */
const arms = new WeakMap();
function confirmTap(el, armedHtml) {
  const a = arms.get(el);
  if (a && Date.now() < a.until) {
    disarm(el);
    return true;
  }
  const html = el.innerHTML;
  el.classList.add('armed');
  el.innerHTML = armedHtml;
  const timer = setTimeout(() => disarm(el), 3000);
  arms.set(el, { until: Date.now() + 3000, html, timer });
  return false;
}
function disarm(el) {
  const a = arms.get(el);
  if (!a) return;
  clearTimeout(a.timer);
  el.classList.remove('armed');
  el.innerHTML = a.html;
  arms.delete(el);
}

// Toggles read the live state and send the opposite, then flip locally so the
// button answers instantly (the next state message is the truth).
const TOGGLES = {
  pause: (s) => ['round', { a: s.paused ? 'resume' : 'pause' }, s.paused ? 'Resume' : 'Pause', () => { s.paused = s.paused ? 0 : 1; }],
  auto: (s) => ['auto', { on: !s.auto }, `Auto-director ${s.auto ? 'off' : 'on'}`, () => { s.auto = s.auto ? 0 : 1; }],
  qr: (s) => ['qr', { on: !s.qr }, `Big QR ${s.qr ? 'off' : 'on'}`, () => { s.qr = s.qr ? 0 : 1; }],
  bots: (s) => ['bots', { on: !s.bots }, `Bots ${s.bots ? 'off' : 'on'}`, () => { s.bots = s.bots ? 0 : 1; }],
  music: (s) => ['music', { on: !s.music }, `Music ${s.music ? 'off' : 'on'}`, () => { s.music = s.music ? 0 : 1; }],
  sfx: (s) => ['sfx', { on: !s.sfx }, `SFX ${s.sfx ? 'off' : 'on'}`, () => { s.sfx = s.sfx ? 0 : 1; }],
};

$('app').addEventListener('click', (e) => {
  const el = e.target.closest('button');
  if (!el || el.disabled) return;

  if (el.dataset.tab) {
    for (const b of $('tabs').children) b.classList.toggle('on', b === el);
    $('tab-show').classList.toggle('on', el.dataset.tab === 'show');
    $('tab-players').classList.toggle('on', el.dataset.tab === 'players');
    window.scrollTo(0, 0);
    return;
  }

  if (el.dataset.toggle) {
    const s = A.state;
    if (!s) { toast('Big screen offline — nothing to control', true); return; }
    const [c, args, label, flip] = TOGGLES[el.dataset.toggle](s);
    if (send(c, args, label, el)) { flip(); render(); }
    return;
  }

  if (el.dataset.cmd) {
    const c = el.dataset.cmd;
    let args = {};
    if (el.dataset.args) { try { args = JSON.parse(el.dataset.args); } catch { args = {}; } }
    // ending a live round takes two taps
    if (c === 'round' && args.a === 'end' && A.state && A.state.phase === 'play') {
      if (!confirmTap(el, '■ Tap again to end')) return;
    }
    if (!send(c, args, el.dataset.label || c, el)) return;
    if (c === 'mode' && args.mode === '3d') {
      // the big screen falls back to 2D on its own if 3D cannot run there
      setTimeout(() => {
        if (A.state && A.state.mode !== '3d') toast('3D is not available on the big screen — staying in 2D', true);
      }, 2600);
    }
    return;
  }

  const row = el.closest('.prow');
  if (row) openSheet(Number(row.dataset.id));
});

// header chips
$('chipRajaBtn').addEventListener('click', (e) => send('uncrown', {}, 'Remove Raja', e.currentTarget));
$('chipFocusBtn').addEventListener('click', (e) => send('wide', {}, 'Release → wide shot', e.currentTarget));
$('chipPipBtn').addEventListener('click', (e) => send('pip', { id: null }, 'Unpin PiP', e.currentTarget));

/**
 * A percentage slider bound to one command: sends live while dragging
 * (throttled), sends the final value on release, and follows the live state
 * whenever nobody has touched it for a moment.
 */
function bindSlider(id, cmd, label) {
  const el = $(id);
  const txt = $(`${id}Txt`);
  const st = { touched: 0, timer: 0, sentAt: 0 };
  const push = (final) => {
    st.sentAt = Date.now();
    send(cmd, { v: Number(el.value) / 100 }, final ? `${label} ${el.value}%` : '');
  };
  el.addEventListener('input', () => {
    st.touched = Date.now();
    txt.textContent = `${el.value}%`;
    clearTimeout(st.timer);
    const wait = 140 - (Date.now() - st.sentAt);
    if (wait <= 0) push(false);
    else st.timer = setTimeout(() => push(false), wait);
  });
  el.addEventListener('change', () => {
    st.touched = Date.now();
    clearTimeout(st.timer);
    push(true);
  });
  return {
    el,
    /** Jump to a value (0..1.5) and send it, e.g. from a preset button. */
    set(v, btn) {
      st.touched = Date.now();
      clearTimeout(st.timer);
      el.value = String(Math.round(v * 100));
      txt.textContent = `${el.value}%`;
      st.sentAt = Date.now();
      return send(cmd, { v }, `${label} ${el.value}%`, btn);
    },
    /** Follow the live state unless the slider was touched in the last 1.5 s. */
    reflect(v) {
      if (v == null || Date.now() - st.touched < 1500) return;
      const pct = String(Math.round(v * 100));
      if (el.value !== pct) el.value = pct;
      setText(txt, `${pct}%`);
    },
  };
}
const sliders = {
  vol: bindSlider('vol', 'vol', 'Volume'),
  pace: bindSlider('pace', 'pace', 'Kite speed'),
  botpace: bindSlider('botpace', 'botpace', 'Bot speed'),
};
$('pacePresets').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-pace]');
  if (!b) return;
  e.stopPropagation();
  sliders.pace.set(Number(b.dataset.pace), b);
});

$('search').addEventListener('input', (e) => {
  A.q = e.target.value.trim().toLowerCase();
  applyFilter();
});

// ───────────────────────── render ─────────────────────────

function fmt(s) {
  s = Math.max(0, Math.ceil(s || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
const setText = (el, t) => { if (el.textContent !== t) el.textContent = t; };
const byId = (id) => (A.state && id != null ? A.state.players.find((p) => p.id === id) : null);

function phaseLabel(s) {
  let t;
  if (s.phase === 'play') t = s.sudden ? 'SUDDEN DEATH' : ACTS[s.act] || 'ROUND';
  else if (s.phase === 'countdown') t = 'GET READY';
  else if (s.phase === 'podium') t = 'PODIUM';
  else t = 'LOBBY';
  return s.paused ? `⏸ ${t}` : t;
}

function render() {
  if (!A.authed) return;
  const s = A.state;
  const live = hostLive();

  const dot = $('dot');
  dot.classList.toggle('off', !A.connected);
  dot.classList.toggle('stale', A.connected && !live);
  $('offline').hidden = live || !A.connected;
  if (!A.connected) setText($('sPhase'), 'RECONNECTING…');
  else if (!s || !live) setText($('sPhase'), 'NO BIG SCREEN');
  if (!s) {
    setText($('sLeft'), '');
    $('now').hidden = true;
    return;
  }

  // ── stats strip ──
  if (A.connected && live) setText($('sPhase'), phaseLabel(s));
  $('sPhase').classList.toggle('sd', !!s.sudden && live);
  setText($('sLeft'), s.phase === 'play' && live ? fmt(s.left) : '');
  setText($('sN'), String(s.n));
  setText($('stN').lastElementChild, `${s.humans} human${s.humans === 1 ? '' : 's'}`);
  setText($('sFps'), live ? String(s.fps) : '–');
  $('stFps').classList.toggle('warn', live && s.fps < 45);
  setText($('sMps'), live ? String(s.mps) : '–');
  setText($('sMode'), String(s.mode || '').toUpperCase());
  setText($('sShot'), s.shot || '–');
  setText($('tabN'), `(${s.players.length})`);

  // ── round ──
  const ph = s.phase;
  $('bStart').disabled = !(ph === 'lobby' || ph === 'podium');
  $('bEnd').disabled = !(ph === 'play' || ph === 'countdown');
  $('bLobby').disabled = ph === 'lobby';
  const bp = $('bPause');
  bp.classList.toggle('on', !!s.paused);
  setText(bp, s.paused ? '▶ Resume' : '⏸ Pause');
  setText($('roundInfo'), ph === 'play' ? `${phaseLabel(s)} · ${fmt(s.left)} left` : phaseLabel(s));
  for (const b of $('acts').children) b.classList.toggle('on', ph === 'play' && b.dataset.act === s.act);

  // ── show ──
  for (const b of $('modeSeg').children) b.classList.toggle('on', b.dataset.mode === s.mode);
  const tog = (btn, txt, on) => { $(btn).classList.toggle('on', !!on); setText($(txt), on ? 'ON' : 'off'); };
  tog('bAuto', 'autoTxt', s.auto);
  tog('bQr', 'qrTxt', s.qr);
  tog('bBots', 'botsTxt', s.bots);

  // ── chaos ──
  const evs = s.events || [];
  for (const b of $('chaos').children) if (b.dataset.ev) b.classList.toggle('live', evs.includes(b.dataset.ev));
  const rajaP = byId(s.raja);
  $('bRavan').classList.toggle('live', !!(rajaP && rajaP.bot));

  // ── speed ── (hidden if the big screen runs an older build without pace)
  $('speedCard').hidden = s.pace == null;
  sliders.pace.reflect(s.pace);
  sliders.botpace.reflect(s.botpace);
  const pacePct = Number(sliders.pace.el.value);
  for (const b of $('pacePresets').children) b.classList.toggle('on', Math.round(Number(b.dataset.pace) * 100) === pacePct);

  // ── sound ──
  sliders.vol.reflect(s.vol ?? 0);
  tog('bMusic', 'musicTxt', s.music);
  tog('bSfx', 'sfxTxt', s.sfx);
  $('audioHint').hidden = !!s.audio;

  // ── persistent bar: Raja / focus / PiP ──
  const focusP = byId(s.focus);
  const pipP = byId(s.pip);
  $('chipRaja').hidden = !rajaP;
  if (rajaP) setText($('chipRajaTxt'), `👑 RAJA · ${rajaP.n}`);
  // the camera row is always there (fixed height), so AUTO shot changes never shift the page
  $('chipFocus').classList.toggle('idle', !focusP);
  setText($('chipFocusTxt'), focusP
    ? `🎥 On camera · ${focusP.n}`
    : `🎥 ${s.auto ? 'AUTO' : 'Manual'} camera · ${s.shot || 'wide'} shot`);
  $('chipFocusBtn').disabled = !focusP;
  $('chipPip').hidden = !pipP;
  if (pipP) setText($('chipPipTxt'), `📌 PiP · ${pipP.n}`);
  $('now').hidden = false;

  renderPlayers(s);
  if (A.sel != null) renderSheet();
}

function makeRow(id) {
  const el = document.createElement('button');
  el.className = 'prow';
  el.dataset.id = String(id);
  el.innerHTML = '<span class="rk"></span><span class="sw"></span><span class="mid"><span class="nm"></span><span class="meta"></span></span>'
    + '<span class="pips"><i></i><i></i><i></i></span><span class="sc"></span><span class="live-dot"></span>';
  const [rk, sw, mid, pips, sc, on] = el.children;
  return { el, rk, sw, nm: mid.children[0], meta: mid.children[1], pips, sc, on, sig: '', name: '' };
}

/** Keyed update: rows are reused and only touched when their data changed. */
function renderPlayers(s) {
  const list = $('list');
  const seen = new Set();
  let prev = null;
  s.players.forEach((p, i) => {
    seen.add(p.id);
    let r = A.rows.get(p.id);
    if (!r) { r = makeRow(p.id); A.rows.set(p.id, r); }
    const focus = s.focus === p.id;
    const pip = s.pip === p.id;
    const sig = `${i}|${p.n}|${p.c}|${p.g}|${p.k}|${p.s}|${p.st}|${p.sh}|${p.rj}|${p.on}|${p.bot}|${p.fly}|${focus}|${pip}`;
    if (sig !== r.sig) {
      r.sig = sig;
      r.name = String(p.n).toLowerCase();
      r.rk.textContent = String(i + 1);
      r.sw.style.background = p.c;
      r.nm.textContent = `${p.rj ? '👑 ' : p.sh ? '🦁 ' : ''}${p.n}`;
      const bits = [`✂ ${p.k}`];
      if (p.st >= 2) bits.push(`🔥 ${p.st} in a row`);
      if (p.rj) bits.push('RAJA');
      else if (p.sh) bits.push('SHER');
      if (p.bot) bits.push('bot');
      if (focus) bits.push('🎥 on camera');
      if (pip) bits.push('📌 PiP');
      if (!p.fly) bits.push('cut');
      if (!p.on) bits.push('offline');
      r.meta.textContent = bits.join(' · ');
      r.pips.className = `pips g${p.g}`;
      for (let n = 0; n < 3; n++) r.pips.children[n].className = n < p.g ? 'on' : '';
      r.sc.textContent = String(p.s);
      r.on.className = `live-dot${p.on ? '' : ' off'}`;
      r.el.className = `prow${p.fly ? '' : ' out'}${p.rj ? ' raja' : ''}${focus ? ' focus' : ''}`;
      r.el.hidden = !!A.q && !r.name.includes(A.q);
    }
    // keep DOM order equal to rank order with the fewest moves
    const want = prev ? prev.nextSibling : list.firstChild;
    if (r.el !== want) list.insertBefore(r.el, want);
    prev = r.el;
  });
  for (const [id, r] of A.rows) {
    if (!seen.has(id)) { r.el.remove(); A.rows.delete(id); }
  }
  updateEmpty();
}

function applyFilter() {
  for (const r of A.rows.values()) r.el.hidden = !!A.q && !r.name.includes(A.q);
  updateEmpty();
}

function updateEmpty() {
  const e = $('empty');
  let shown = 0;
  for (const r of A.rows.values()) if (!r.el.hidden) shown++;
  e.hidden = shown > 0;
  if (!shown) e.textContent = A.rows.size ? `No player matches "${A.q}".` : 'No kites yet — get the room to scan the QR code.';
}

// ───────────────────────── player sheet ─────────────────────────

function openSheet(id) {
  A.sel = id;
  disarm($('shKick'));
  renderSheet();
  $('sheetWrap').hidden = false;
}

function closeSheet() {
  A.sel = null;
  disarm($('shKick'));
  $('sheetWrap').hidden = true;
}

function renderSheet() {
  const s = A.state;
  const p = byId(A.sel);
  const btns = ['shFocus', 'shPip', 'shCrown', 'shShield', 'shKick'].map($);
  if (!s || !p) {
    setText($('shMeta'), 'This player has left the sky.');
    $('shTags').replaceChildren();
    for (const b of btns) b.disabled = true;
    return;
  }
  for (const b of btns) b.disabled = false;
  const rank = s.players.indexOf(p) + 1;
  setText($('shName'), p.n);
  $('shSw').style.background = p.c;
  setText($('shMeta'), `#${rank} of ${s.players.length} · score ${p.s} · ${p.k} cut${p.k === 1 ? '' : 's'} · ${p.st} in a row · ${GRADES[p.g] || 'Cotton'} manja`);

  const tags = [];
  if (p.rj) tags.push(['t-raja', '👑 RAJA']);
  if (p.sh) tags.push(['t-sher', '🦁 SHER']);
  if (s.focus === p.id) tags.push(['t-cam', '🎥 on camera']);
  if (s.pip === p.id) tags.push(['t-cam', '📌 PiP']);
  if (p.bot) tags.push(['', '🤖 bot']);
  tags.push(p.fly ? ['', 'flying'] : ['t-off', 'cut — waiting']);
  if (!p.on) tags.push(['t-off', 'offline']);
  const sig = tags.map((t) => t.join(':')).join('|');
  const box = $('shTags');
  if (box.dataset.sig !== sig) {
    box.dataset.sig = sig;
    box.replaceChildren(...tags.map(([cls, text]) => {
      const el = document.createElement('span');
      if (cls) el.className = cls;
      el.textContent = text;
      return el;
    }));
  }

  setText($('shFocus'), s.focus === p.id ? '🌇 Release focus' : '🎥 Focus');
  setText($('shPip'), s.pip === p.id ? '📌 Unpin PiP' : '📌 Pin to PiP');
  setText($('shCrown'), p.rj ? '👑 Remove Raja' : '👑 Crown as Raja');
  $('shCrown').classList.toggle('on', !p.rj);
  $('shCrown').classList.toggle('danger', !!p.rj);
  if (!arms.has($('shKick'))) setText($('shKick'), p.bot ? '🚫 Remove bot' : '🚫 Kick');
}

$('backdrop').addEventListener('click', closeSheet);
$('shClose').addEventListener('click', closeSheet);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && A.sel != null) closeSheet(); });

$('shFocus').addEventListener('click', (e) => {
  const p = byId(A.sel);
  if (!p) return;
  if (A.state.focus === p.id) send('wide', {}, 'Release → wide shot', e.currentTarget);
  else send('focus', { id: p.id }, `Focus → ${p.n}`, e.currentTarget);
});
$('shPip').addEventListener('click', (e) => {
  const p = byId(A.sel);
  if (!p) return;
  if (A.state.pip === p.id) send('pip', { id: null }, 'Unpin PiP', e.currentTarget);
  else send('pip', { id: p.id }, `PiP → ${p.n}`, e.currentTarget);
});
$('shCrown').addEventListener('click', (e) => {
  const p = byId(A.sel);
  if (!p) return;
  if (p.rj) send('uncrown', {}, 'Remove Raja', e.currentTarget);
  else send('crown', { id: p.id }, `Crown → ${p.n}`, e.currentTarget);
});
$('shShield').addEventListener('click', (e) => {
  const p = byId(A.sel);
  if (p) send('shield', { id: p.id }, `Shield → ${p.n}`, e.currentTarget);
});
$('shKick').addEventListener('click', (e) => {
  const p = byId(A.sel);
  if (!p) return;
  if (!confirmTap(e.currentTarget, `Tap again to kick ${escapeHtml(p.n)}`)) return;
  if (send('kick', { id: p.id }, `Kicked ${p.n}`)) closeSheet();
});

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ───────────────────────── housekeeping ─────────────────────────

/** The search box sticks right under the header, whatever its height is. */
function measureStrip() {
  const h = $('strip').offsetHeight;
  if (h) document.documentElement.style.setProperty('--strip-h', `${h}px`);
}
window.addEventListener('resize', measureStrip);
if ('ResizeObserver' in window) new ResizeObserver(measureStrip).observe($('strip'));

// notice a silent big screen (no state for 3 s) even when no message arrives
setInterval(() => { if (A.authed) render(); }, 1000);
