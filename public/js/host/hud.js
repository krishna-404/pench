// Big-screen HUD. Plain DOM over whichever renderer is active, so it is
// identical in 2D and 3D. Reads game state and listens to bus events.
import { CFG } from '../config.js';
import { fmtTime, clamp } from './util.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const POP_POOL = 6;

export class Hud {
  constructor(game) {
    this.g = game;
    /** world → CSS px; main.js points this at the active renderer. */
    this.project = (x, y) => ({ x: x * 100, y: y * 100 });
    this.qrHuge = false;
    this.qrForce = null;          // admin override: true = big, false = small, null = auto
    this.boardAt = 0;
    this.feedSig = '';
    this.lastPop = 0;
    this.lastLapet = 0;
    this.bannerTimer = 0;
    this.cardTimer = 0;
    this.spotText = '';
    this.timerText = '';
    this.actText = '';

    this.pops = [];
    for (let i = 0; i < POP_POOL; i++) {
      const el = document.createElement('div');
      el.className = 'pop';
      el.innerHTML = '<div class="gu"></div><div class="en"></div><div class="who"></div>';
      $('pops').appendChild(el);
      this.pops.push({ el, at: 0 });
    }
    this._bind();
  }

  _bind() {
    const b = this.g.bus;
    b.on('cut', (e) => this._onCut(e));
    b.on('lapet', (e) => {
      // a pigeon flock can cut a dozen strings at once: one shout is enough
      const now = performance.now();
      if (now - this.lastLapet < 700) return;
      this.lastLapet = now;
      this.pop(e.x, e.y, 'લપેટ!', 'LAPET!', `${e.k.name} lost the string`, e.k.color.css, false);
    });
    b.on('act', (e) => this.card(e));
    b.on('count', (e) => this.count(e.n));
    b.on('go', () => this.count('GO!'));
    b.on('sudden', () => this.banner('SUDDEN DEATH', 'Cut now and you stay out!', 'sd', 3));
    b.on('gust', () => {
      $('wind').classList.add('gust');
      setTimeout(() => $('wind').classList.remove('gust'), 3200);
    });
    b.on('sher', (e) => this.note(`🦁 ${e.k.name} is SHER — hunt them for +${CFG.SHER_BOUNTY}!`));
    b.on('underdog', (e) => this.note(`💪 Underdog boost for ${e.k.name}`));
    b.on('rajaCrowned', (e) => this.banner(`👑 ${e.k.name.toUpperCase()} IS RAJA`, 'Cut him down — it takes a gang!', 'gold', 4));
    b.on('rajaHit', (e) => this.note(`💥 The Raja is hit! ${e.hp} left`));
    b.on('rajaFall', (e) => this.banner('👑 THE RAJA FALLS!', e.by ? `${e.by.name} landed the final cut` : '', 'gold', 4.5));
    b.on('eventWarn', (e) => this.banner(e.title, e.sub, 'warn', CFG.events.WARN + 1.2));
    b.on('golden', (e) => this.note(`✨ ${e.k.name} caught the Golden kite! +${CFG.events.golden.reward}`));
    b.on('podium', (e) => this.podium(e));
    b.on('phase', (e) => {
      if (e.phase !== 'podium') $('podium').hidden = true;
      if (e.phase === 'lobby') { this.actText = ''; $('count').hidden = true; }
    });
  }

  // ───────────────────────── pops (kinetic type) ─────────────────────────

  _onCut(e) {
    const big = e.bonus > 0 || e.raja;
    const now = performance.now();
    // a crowded sky cuts constantly; keep ordinary pops from stacking up
    if (!big && now - this.lastPop < 260) return;
    this.lastPop = now;
    const extra = e.bonus ? ` +${e.bonus} bonus` : '';
    this.pop(e.x, e.y, 'કાઈ પો છે!', 'KAI PO CHE!', `${e.winner.name} ✂ ${e.loser.name}${extra}`, e.winner.color.css, big);
  }

  pop(wx, wy, gu, en, who, color, big) {
    let p = this.pops[0];
    for (const q of this.pops) if (q.at < p.at) p = q;
    p.at = performance.now();
    const pt = this.project(wx, wy);
    const x = clamp(pt.x, window.innerWidth * 0.14, window.innerWidth * 0.86);
    const y = clamp(pt.y, window.innerHeight * 0.2, window.innerHeight * 0.8);
    const el = p.el;
    el.className = `pop${big ? ' big' : ''}`;
    el.style.setProperty('--at', `translate(${x.toFixed(0)}px, ${y.toFixed(0)}px) translate(-50%, -60%)`);
    el.style.setProperty('--c', color);
    el.children[0].textContent = gu;
    el.children[1].textContent = en;
    el.children[2].textContent = who;
    void el.offsetWidth; // restart the animation
    el.classList.add('go');
  }

  // ───────────────────────── banners / cards ─────────────────────────

  banner(title, sub = '', kind = '', secs = 3) {
    const el = $('banner');
    el.className = kind;
    el.innerHTML = `${esc(title)}${sub ? `<small>${esc(sub)}</small>` : ''}`;
    el.hidden = true;
    void el.offsetWidth;
    el.hidden = false;
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => { el.hidden = true; }, secs * 1000);
  }

  /** A highlighted line in the kill feed area. */
  note(text) {
    this.g.feed.unshift({ note: text, at: this.g.real });
    if (this.g.feed.length > 5) this.g.feed.length = 5;
  }

  /** Act title card: full-screen diagonal wipe in the new palette. */
  card(e) {
    const act = e.act;
    const pal = CFG.palettes[act.key] || CFG.palettes.LOBBY;
    const el = $('card');
    el.style.setProperty('--c1', pal.sky[2]);
    el.style.setProperty('--c2', pal.sky[0]);
    el.querySelector('.gu').textContent = act.gu;
    el.querySelector('.en').textContent = act.title;
    el.querySelector('.sub').textContent = act.sub;
    el.hidden = false;
    el.classList.remove('go');
    void el.offsetWidth;
    el.classList.add('go');
    clearTimeout(this.cardTimer);
    this.cardTimer = setTimeout(() => this.skipCard(), 1250);
  }

  skipCard() {
    clearTimeout(this.cardTimer);
    const el = $('card');
    const was = !el.hidden;
    el.hidden = true;
    el.classList.remove('go');
    return was;
  }

  count(n) {
    const el = $('count');
    el.hidden = false;
    el.innerHTML = `<span>${esc(n)}</span>`;
    clearTimeout(this.countTimer);
    this.countTimer = setTimeout(() => { el.hidden = true; }, 950);
  }

  /** Director name banner: "🎥 RAVI — 4 cuts, Kaanch". Pass '' to hide. */
  spot(text, color) {
    if (text === this.spotText) return;
    this.spotText = text;
    const el = $('spot');
    if (!text) { el.hidden = true; return; }
    el.textContent = text;
    el.style.setProperty('--c', color || '#fff');
    el.hidden = true;
    void el.offsetWidth;
    el.hidden = false;
  }

  // ───────────────────────── join panel ─────────────────────────

  setJoin(url, warn) {
    $('qrimg').src = `/qr.svg?u=${encodeURIComponent(url)}`;
    $('qurl').textContent = url.replace(/^https?:\/\//, '');
    const w = $('qwarn');
    w.hidden = !warn;
    w.textContent = warn || '';
  }

  toggleQR(on) {
    this.qrHuge = on === undefined ? !this.qrHuge : !!on;
  }

  // ───────────────────────── podium ─────────────────────────

  podium(r) {
    const kite = (c) => `<svg class="kite" viewBox="-50 -60 100 130"><path d="M0-56 46-8 0 62-46-8Z" fill="${c.css}" stroke="#fff" stroke-width="4" stroke-linejoin="round"/><path d="M-46-8 46-8 0 62Z" fill="${c.accent}" opacity=".9"/><path d="M0-56V62M-46-8Q0-44 46-8" fill="none" stroke="rgba(40,20,10,.75)" stroke-width="2.5"/></svg>`;
    const place = ['1ST', '2ND', '3RD'];
    const steps = r.top.slice(0, 3).map((p, i) => `
      <div class="step p${i + 1}">
        ${kite(p.color)}
        <div class="name">${p.raja ? '👑 ' : ''}${esc(p.name)}</div>
        <div class="block">
          <div class="place">${place[i]}</div>
          <div class="score">${p.score}</div>
          <div class="meta">${p.cuts} cuts · ${esc(CFG.grades[p.bestGrade])} manja</div>
        </div>
      </div>`).join('');
    const awards = [];
    if (r.undefeated) awards.push(`<div class="award gold"><b>👑 UNDEFEATED RAJA</b>${esc(r.undefeated.name)} · +${CFG.raja.SURVIVE_REWARD}</div>`);
    if (r.streak && r.streak.n > 1) awards.push(`<div class="award"><b>MOST CUTS IN A ROW</b>${esc(r.streak.name)} · ${r.streak.n} in a row</div>`);
    if (r.flight && r.flight.s > 1) awards.push(`<div class="award"><b>LONGEST FLIGHT</b>${esc(r.flight.name)} · ${Math.round(r.flight.s)} s</div>`);
    if (r.rajaSlayer) awards.push(`<div class="award"><b>RAJA SLAYER</b>${esc(r.rajaSlayer.name)}</div>`);
    const el = $('podium');
    $('banner').hidden = true;
    el.innerHTML = `<h1>${r.top.length ? 'KAI PO CHE!' : 'ROUND OVER'}</h1><div class="steps">${steps}</div><div class="awards">${awards.join('')}</div>`;
    el.hidden = false;
  }

  // ───────────────────────── per-frame ─────────────────────────

  update(now) {
    const g = this.g;

    // act + timer
    let act = 'LOBBY';
    let sub = 'Scan the code · fly free · the round starts soon';
    let timer = '';
    if (g.phase === 'countdown') { act = 'GET READY'; sub = ''; }
    else if (g.phase === 'play') {
      const a = g.actCfg;
      act = g.sudden ? 'SUDDEN DEATH' : a ? a.title : '';
      sub = g.sudden ? 'Cut now and you stay out' : a ? a.rule : '';
      timer = fmtTime(g.left);
    } else if (g.phase === 'podium') { act = 'PODIUM'; sub = ''; }
    if (g.paused) sub = '⏸ PAUSED';
    if (act !== this.actText) { this.actText = act; $('actname').textContent = act; }
    if (sub !== this.subText) { this.subText = sub; $('actsub').textContent = sub; }
    if (timer !== this.timerText) {
      this.timerText = timer;
      $('timer').textContent = timer;
    }
    $('timer').classList.toggle('sd', !!g.sudden);

    // wind arrow
    const wd = g.wind;
    const s = clamp(0.55 + wd.strength * wd.gust * 1.6, 0.5, 1.5);
    $('wind').style.transform = `rotate(${wd.angle.toFixed(2)}rad) scale(${s.toFixed(2)})`;

    // join panel: big in the lobby and SAVAR, a corner card in play, gone on the podium
    const qr = $('qr');
    const auto = g.phase === 'lobby' || g.phase === 'countdown' || (g.phase === 'play' && g.act === 0);
    const big = this.qrForce === null ? auto : this.qrForce;
    qr.classList.toggle('huge', this.qrHuge);
    qr.classList.toggle('big', big && !this.qrHuge);
    qr.classList.toggle('gone', g.phase === 'podium' && !this.qrHuge);
    $('hint').classList.toggle('hide', g.phase !== 'lobby');
    $('topc').hidden = g.phase === 'podium';

    // kill feed
    const feed = g.feed;
    const sig = feed.length ? `${feed.length}|${feed[0].at}` : '';
    if (sig !== this.feedSig) {
      this.feedSig = sig;
      $('feed').innerHTML = feed.map((f) => (f.note
        ? `<li data-at="${f.at}"><em>${esc(f.note)}</em></li>`
        : `<li data-at="${f.at}"><i style="background:${f.wc}"></i>${esc(f.w)}<b>✂</b>${esc(f.l)}<i style="background:${f.lc}"></i>${f.bonus ? `<em>+${f.bonus}</em>` : ''}</li>`)).join('');
    }

    if (now - this.boardAt > 400) {
      this.boardAt = now;
      this._board();
      for (const li of $('feed').children) li.classList.toggle('old', g.real - Number(li.dataset.at) > 7);
      this._raja();
    }
  }

  _board() {
    const g = this.g;
    const ranked = g.ranked ? g.ranked() : g.list;
    const rows = ranked.slice(0, 8).map((k, i) => {
      const gr = k.raja ? 3 : Math.min(3, k.grade + (k.boostT > 0 ? 1 : 0));
      const pips = [0, 1, 2].map((n) => `<i class="${n < gr ? 'on' : ''}"></i>`).join('');
      const cls = k.raja ? 'raja' : k.sher ? 'sher' : '';
      const badge = k.raja ? '👑 ' : k.sher ? '🦁 ' : '';
      return `<li class="${cls}"><span class="rk">${i + 1}</span><span class="dot" style="background:${k.color.css}"></span><span class="nm">${badge}${esc(k.name)}${k.bot ? ' · bot' : ''}</span><span class="gr g${gr}">${pips}</span><span class="sc">${k.score}</span></li>`;
    });
    $('rows').innerHTML = rows.join('');
    const n = g.list.length;
    $('insky').textContent = `${n} in the sky`;
  }

  _raja() {
    const g = this.g;
    const el = $('rajabar');
    const rj = g.raja;
    if (!rj || g.phase === 'podium') { el.hidden = true; return; }
    const k = rj.k;
    const pips = Array.from({ length: k.hpMax }, (_, i) => `<i class="${i < k.hp ? 'on' : ''}"></i>`).join('');
    const n = rj.attackers.length;
    el.innerHTML = `<span>👑 ${esc(k.name.toUpperCase())}</span><span class="hp">${pips}</span>${n ? `<span class="gang">${n} on the Raja!</span>` : '<span class="gang">Cross his string together!</span>'}`;
    el.hidden = false;
  }
}
