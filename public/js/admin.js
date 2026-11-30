// Kai Po Che admin console. The console stays locked until the relay accepts the
// key (which only ever comes from the server's ADMIN_KEY env var).
const $ = (id) => document.getElementById(id);

const A = { ws: null, key: '', authed: false, backoff: 500 };

// The key travels in the URL fragment (never sent in HTTP requests or logs).
const fromHash = decodeURIComponent(location.hash.replace(/^#/, ''));
if (fromHash) {
  A.key = fromHash;
  connect();
}

$('unlock').addEventListener('click', tryUnlock);
$('key').addEventListener('keydown', (e) => { if (e.key === 'Enter') tryUnlock(); });

function tryUnlock() {
  A.key = $('key').value.trim();
  if (!A.key) return;
  $('lockMsg').textContent = '';
  connect();
}

function connect() {
  if (A.ws && A.ws.readyState <= 1) A.ws.close();
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/ws?role=admin&key=${encodeURIComponent(A.key)}`);
  A.ws = ws;
  let denied = false;
  ws.onmessage = (ev) => {
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }
    if (m.t === 'denied') {
      denied = true;
      lock(m.reason === 'admin-disabled'
        ? 'Admin is disabled: the server has no ADMIN_KEY set.'
        : 'Wrong key.');
    } else if (m.t === 'ok') {
      A.authed = true;
      A.backoff = 500;
      $('lock').style.display = 'none';
      $('app').classList.add('on');
      history.replaceState(null, '', `#${encodeURIComponent(A.key)}`);
    } else if (m.t === 'state') {
      $('state').textContent = JSON.stringify(m, null, 1);
    } else if (m.t === 'host' && !m.on) {
      $('state').textContent = 'waiting for the big screen…';
    }
  };
  ws.onclose = () => {
    if (denied || !A.authed) {
      if (!denied) lock('Could not reach the server.');
      return;
    }
    setTimeout(connect, A.backoff);
    A.backoff = Math.min(A.backoff * 1.6, 5000);
  };
  ws.onerror = () => {};
}

function lock(msg) {
  A.authed = false;
  A.key = '';
  history.replaceState(null, '', location.pathname);
  $('app').classList.remove('on');
  $('lock').style.display = '';
  $('lockMsg').textContent = msg;
}

export function cmd(c, args = {}) {
  if (A.ws && A.ws.readyState === 1) A.ws.send(JSON.stringify({ t: 'cmd', c, ...args }));
}
