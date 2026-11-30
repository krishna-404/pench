// Host <-> relay connection. Auto-reconnects, keeps a server-clock offset
// (for synced room sounds) and counts message rates for the debug overlay.

export class Net {
  constructor() {
    this.ws = null;
    this.handlers = new Map();
    this.connected = false;
    this.replaced = false;
    this.offset = 0;          // serverTime ≈ Date.now() + offset
    this.rtt = Infinity;
    this.inCount = 0;
    this.outCount = 0;
    this.mpsIn = 0;
    this.mpsOut = 0;
    this._backoff = 500;
    this._pings = 0;
    this._meterAt = performance.now();
    setInterval(() => this._meter(), 1000);
  }

  on(type, fn) {
    this.handlers.set(type, fn);
    return this;
  }

  connect() {
    if (this.replaced) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws?role=host`);
    this.ws = ws;
    ws.onopen = () => {
      this.connected = true;
      this._backoff = 500;
      this.rtt = Infinity;
      this._pings = 0;
      this._ping();
      this._emit('open');
    };
    ws.onmessage = (ev) => {
      this.inCount++;
      let m;
      try {
        m = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (m.t === 'pong') {
        this._pong(m);
        return;
      }
      if (m.t === 'replaced') this.replaced = true;
      const fn = this.handlers.get(m.t);
      if (fn) fn(m);
    };
    ws.onclose = () => {
      this.connected = false;
      this._emit('close');
      if (this.replaced) return;
      setTimeout(() => this.connect(), this._backoff);
      this._backoff = Math.min(this._backoff * 1.7, 5000);
    };
    ws.onerror = () => {};
  }

  _emit(type, m) {
    const fn = this.handlers.get(type);
    if (fn) fn(m);
  }

  _send(obj) {
    const ws = this.ws;
    if (!ws || ws.readyState !== 1) return false;
    ws.send(JSON.stringify(obj));
    this.outCount++;
    return true;
  }

  /** Send a payload to one phone. */
  to(id, m) {
    return this._send({ t: 'to', id, m });
  }

  /** Broadcast a payload to every phone. */
  all(m) {
    return this._send({ t: 'all', m });
  }

  /** Live state summary for admin consoles. */
  state(obj) {
    obj.t = 'state';
    return this._send(obj);
  }

  kick(id) {
    return this._send({ t: 'kick', id });
  }

  serverNow() {
    return Date.now() + this.offset;
  }

  _ping() {
    this._send({ t: 'ping', c: Date.now() });
  }

  _pong(m) {
    const now = Date.now();
    const rtt = now - m.c;
    if (rtt < this.rtt) {
      this.rtt = rtt;
      this.offset = m.s + rtt / 2 - now;
    }
    this._pings++;
    // 5 quick samples on connect, then a slow refresh to follow clock drift.
    setTimeout(() => this._ping(), this._pings < 5 ? 120 : 20000);
  }

  _meter() {
    const now = performance.now();
    const dt = (now - this._meterAt) / 1000;
    this._meterAt = now;
    this.mpsIn = Math.round(this.inCount / dt);
    this.mpsOut = Math.round(this.outCount / dt);
    this.inCount = 0;
    this.outCount = 0;
  }
}
