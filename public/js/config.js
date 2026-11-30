// Kai Po Che — every gameplay / look / sound number lives here.
// World units: the sky is `W` wide (= screen aspect) and 1.0 tall, y points DOWN
// (0 = top of the sky, 1 = bottom of the screen). Speeds are units per second.
//
// Live tuning at the venue:
//   • open the big screen console and edit `CFG.<key>` — it applies next frame
//   • or pass URL overrides:  /?cfg.THRUST=2.6&cfg.raja.MULT=2.8

export const CFG = {
  // ── round ──────────────────────────────────────────────────────────────
  ROUND_SECONDS: 180,          // ?round=180 overrides
  COUNTDOWN_SECONDS: 3,
  PODIUM_SECONDS: 15,
  SUDDEN_DEATH_SECONDS: 20,    // at a 180 s round; scales with round length
  LOBBY_CUTS: true,            // friendly cutting in the lobby (never scored)
  LOBBY_RESPAWN: 2,

  // Acts. `from` is the fraction of the round where the act begins.
  acts: [
    {
      key: 'SAVAR', title: 'SAVAR', gu: 'સવાર', sub: 'Morning — find your kite',
      rule: 'No cutting yet. Tilt to steer, flick to tug!',
      from: 0, cutting: false, respawn: 2, cutMult: 1,
      wind: 0.10, turb: 0.05, gusts: false, events: false, bpm: 90,
    },
    {
      key: 'PENCH', title: 'PENCH KHULLA', gu: 'પેચ ખુલ્લા', sub: 'Strings are open!',
      rule: 'Cross strings and TUG to cut!',
      from: 30 / 180, cutting: true, respawn: 3, cutMult: 1,
      wind: 0.16, turb: 0.08, gusts: true, events: false, bpm: 110,
    },
    {
      key: 'AANDHI', title: 'AANDHI', gu: 'આંધી', sub: 'Storm!',
      rule: 'Storm winds. Watch the sky!',
      from: 75 / 180, cutting: true, respawn: 5, cutMult: 1,
      wind: 0.30, turb: 0.16, gusts: true, events: true, bpm: 128,
    },
    {
      key: 'RAAT', title: 'RAAT', gu: 'રાત', sub: 'Night — cuts count double',
      rule: 'Cuts count x2. Stay inside the ring!',
      from: 135 / 180, cutting: true, respawn: 5, cutMult: 2,
      wind: 0.14, turb: 0.08, gusts: true, events: false, bpm: 140,
    },
  ],

  // ── sky layout ─────────────────────────────────────────────────────────
  ROOF_Y: 0.865,               // average rooftop line (anchors stand on it)
  ROOF_VARIATION: 0.045,       // building height jitter
  FIGURE_H: 0.026,             // rooftop figure height; the string starts at its hands
  ANCHOR_MARGIN: 0.045,        // fraction of width kept free at each side
  ANCHOR_LERP: 2.2,            // how fast rooftops re-spread (1/s)
  WALL_PAD: 0.025,             // kites bounce softly inside this margin
  SKY_TOP: 0.045,              // highest a kite may fly
  FLOOR_ABOVE_ROOF: 0.09,      // kites are pushed up when this close to the roofs
  HUE_STEP: 137.5,             // golden angle between player colours
  MIN_ASPECT: 1.25,
  MAX_ASPECT: 2.4,

  // ── flight physics ─────────────────────────────────────────────────────
  PACE: 0.75,                  // overall kite speed (1 = original). Admin slider / [ and ] keys change it live
  THRUST: 2.3,
  GRAVITY: 0.22,
  LIFT: 0.22,                  // steady updraft that cancels gravity in calm air
  DRAG: 1.9,                   // exponential drag (1/s)
  MAX_SPEED: 0.62,
  WIND_PUSH: 1.0,              // how hard wind shoves kites
  INPUT_SMOOTH: 16,            // input lerp rate (1/s)
  INPUT_TIMEOUT: 1.2,          // s without input before easing to zero
  STRING_LEN: 0.95,            // × screen height
  STRING_SAG: 0.20,            // sag depth of a fully slack string
  STRING_UPPER: 0.75,          // only the upper 75 % of a string can fight
  SPAWN_HEIGHT: 0.30,          // kites launch this far above their rooftop
  DISCONNECT_ALPHA: 0.45,
  DISCONNECT_REMOVE: 15,       // s before a dropped player's kite is removed

  // Tug (flick / button)
  TUG_TIME: 0.45,
  TUG_COOLDOWN: 0.7,
  TUG_IMPULSE: 0.34,
  TUG_SPEED_MULT: 1.5,

  // ── pench (string fights) ──────────────────────────────────────────────
  PENCH_BASE: 0.5,             // even fights end in ~2 s
  PENCH_K: 0.85,               // weight of the pull difference
  TUG_PULL: 0.6,
  GRADE_PULL: 0.18,
  PENCH_DECAY: 1.6,            // meter decay when strings stop crossing (1/s)
  PENCH_FORGET: 0.6,           // s uncrossed before a contest is dropped
  SHIELD_TIME: 2.5,
  CUT_HITSTOP_MS: 120,
  CUT_HITSTOP_SCALE: 0.06,     // sim speed during hit-stop
  CUT_HITSTOP_GAP: 0.35,       // s between hit-stops, so a 50-kite sky keeps flowing
  CUT_PUNCH_ZOOM: 1.08,
  FALL_TIME: 4.5,              // s a cut kite flutters down

  // ── levelling ──────────────────────────────────────────────────────────
  grades: ['Cotton', 'Bareilly', 'Kaanch', 'Golden'],
  CUTS_PER_GRADE: 2,
  SHER_STREAK: 3,
  SHER_BOUNTY: 3,
  UNDERDOG_DEATHS: 3,          // cut this many times with no cut of your own
  UNDERDOG_SHIELD: 6,
  UNDERDOG_BOOST_TIME: 25,     // s the temporary +1 grade lasts

  // ── raja ───────────────────────────────────────────────────────────────
  raja: {
    AUTO_STREAK: 5,            // a Sher with this streak is crowned
    SIZE: 1.8,
    HP_BASE: 3,                // hp = max(HP_MIN, round(HP_BASE + players / HP_PER))
    HP_PER: 10,
    HP_MIN: 5,
    MULT: 2.1,                 // rajaPull × MULT vs the gang's summed pull
    MIN_PULL: 0.75,            // an idle Raja still pulls this hard
    GANG_BONUS: 0.25,          // +25 % per extra attacker
    K: 0.7,                    // gang meter speed
    HIT_IMMUNE: 1.2,           // s the Raja can't be hit again after losing HP
    SHOCK_IMPULSE: 0.85,       // attackers thrown back on a hit
    SHOCK_SHIELD: 1.0,         // s attackers can't re-engage after a hit
    GARJANA_COOLDOWN: 10,
    GARJANA_RADIUS: 0.42,
    GARJANA_IMPULSE: 1.15,
    GARJANA_STUN: 1.3,         // s blasted kites can't fight the Raja
    HIT_REWARD: 3,             // everyone who hit a fallen Raja
    KILL_REWARD: 5,            // the one who landed the final hit
    SURVIVE_REWARD: 10,
    FALL_SLOWMO: 0.22,         // sim speed during the fall moment
    FALL_SLOWMO_TIME: 2.4,     // real seconds
    RAVAN_NAME: 'Ravan',
    RAVAN_SIZE: 2.3,
    RAVAN_HP_BONUS: 2,
  },

  // ── RAAT shrinking zone ────────────────────────────────────────────────
  zone: {
    SIDE: 0.26,                // final inset from each side (fraction of width)
    TOP: 0.24,                 // final inset from the top (fraction of height)
    PUSH: 3.2,                 // push-back acceleration outside the ring
    FRAY_TIME: 2.0,            // s outside before the string snaps
  },

  // ── sky events ─────────────────────────────────────────────────────────
  events: {
    EVERY: 20,                 // s between events in AANDHI
    JITTER: 4,
    WARN: 2,                   // s of warning banner
    IN_RAAT: false,
    kabutar: { birds: 30, speed: 0.5, radius: 0.03, band: 0.28 },
    downdraft: { time: 4, force: 1.5 },
    golden: { speed: 0.16, reward: 3, time: 14, grace: 2.5 },
    gust: { speed: 0.5, width: 0.22, force: 2.6 },
  },

  // Wind gusts (PENCH KHULLA onwards)
  GUST_EVERY: [8, 12],
  GUST_TIME: 3.5,
  GUST_BOOST: 2.4,

  // ── bots ───────────────────────────────────────────────────────────────
  bots: {
    FILL_TO: 8,                // small rooms are topped up to this many kites
    MIN: 3,                    // computer players that always stay, so newcomers have someone to cut
    NAMES: ['Dhokla', 'Fafda', 'Jalebi', 'Khaman', 'Undhiyu', 'Chikki', 'Thepla', 'Khandvi'],
    INPUT_SCALE: 0.7,
    SPEED: 0.65,               // bot top speed relative to humans (admin slider)
    GAIN: 2.0,                 // how sharply bots steer toward their target (lower = lazier arcs)
    TUG_CHANCE: 0.15,          // tugs per second while fighting
    RETARGET: [3, 7],          // s between new wander targets
    HUNT_CHANCE: 0.45,         // chance a new target is someone's string
  },

  // ── camera director ────────────────────────────────────────────────────
  director: {
    SHOT_MIN: 4,
    SHOT_MAX: 8,
    MANUAL_HOLD: 20,           // s a manual focus lasts
    ZOOM_MIN: 1.6,
    ZOOM_MAX: 2.5,
    WIDE_EVERY: 3,             // at least every Nth shot is wide
    REPLAY_TIME: 2,
    EASE: 2.4,                 // camera ease rate (1/s)
  },

  // ── rendering ──────────────────────────────────────────────────────────
  KITE_SIZE: 0.056,            // kite height in world units
  NAME_PX: 15,                 // label size at 1080p (scales with screen)
  FIND_PULSE: 4,               // s a new kite pulses
  MAX_PARTICLES: 1500,
  DECOR_KITES: 30,
  LANTERNS: 220,
  DPR_MAX_2D: 2,
  DPR_MAX_3D: 1.5,
  MODE_FADE: 0.8,
  FPS_3D_MIN: 55,              // below this 3D drops bloom, then falls back to 2D
  FPS_2D_LOW: 48,              // below this 2D sheds effects
  quality: 3,                  // 3 = everything, 2 = no bloom, 1 = minimal (auto-scaled)
  bloom: { SAVAR: 0.22, PENCH: 0.3, AANDHI: 0.42, RAAT: 0.85, LOBBY: 0.28 },

  // Act palettes — bold flat poster colours.
  palettes: {
    LOBBY: {
      sky: ['#3b5bd9', '#e984a8', '#ffd27a'], sun: '#fff1c9', sunGlow: '#ffb86b', rays: 0.16,
      cloud: '#ffe9f0', far: '#d79ab2', mid: '#a05f8f', near: '#3a2251', nearEdge: '#5b3a78',
      window: '#ffd98a', haze: '#ffc9a6', string: '#ffffff', dark: 0, neon: 0, sunPos: [0.78, 0.30],
    },
    SAVAR: {
      sky: ['#5fb4f0', '#bfe3f5', '#ffc9a0'], sun: '#fff7dd', sunGlow: '#ffd3a1', rays: 0.2,
      cloud: '#ffffff', far: '#d9b8b3', mid: '#a9839a', near: '#40305a', nearEdge: '#64507f',
      window: '#ffe2a3', haze: '#ffe0cc', string: '#ffffff', dark: 0, neon: 0, sunPos: [0.2, 0.42],
    },
    PENCH: {
      sky: ['#04a6ac', '#74d9c6', '#ff9a2e'], sun: '#fff0b8', sunGlow: '#ffb347', rays: 0.26,
      cloud: '#fff3d6', far: '#f0a56a', mid: '#b0553f', near: '#3a1a2e', nearEdge: '#6a2f44',
      window: '#ffd27a', haze: '#ffc27a', string: '#fffbe8', dark: 0, neon: 0.1, sunPos: [0.5, 0.2],
    },
    AANDHI: {
      sky: ['#1d1430', '#473563', '#1c6d73'], sun: '#cfd6e8', sunGlow: '#6f6a9a', rays: 0.05,
      cloud: '#3d3357', far: '#3c4a6b', mid: '#2a2c4c', near: '#120f22', nearEdge: '#2a2440',
      window: '#f6e7a1', haze: '#2f6f78', string: '#e9f7ff', dark: 0.18, neon: 0.35, sunPos: [0.7, 0.24],
    },
    RAAT: {
      sky: ['#050720', '#131850', '#2c1a5c'], sun: '#f4f1ff', sunGlow: '#7f7bff', rays: 0,
      cloud: '#1c2160', far: '#1d2258', mid: '#141740', near: '#06061a', nearEdge: '#1d1a45',
      window: '#ffc861', haze: '#3a2a7a', string: '#fff6c9', dark: 0.34, neon: 1, sunPos: [0.8, 0.2],
    },
  },

  // ── sound ──────────────────────────────────────────────────────────────
  audio: {
    MASTER: 0.85,
    MUSIC: 0.55,
    SFX: 0.9,
    VOICE: 1.0,
    PHONE: 0.5,                // phone speaker volume (kept modest on purpose)
    SYNC_LEAD_MS: 300,         // synced room sounds are scheduled this far ahead
    SWING: 0.08,
    // big-screen mix (host/audio.js)
    TRIM: 0.7,                 // gain after the compressor, before the soft clipper
    REVERB: 0.5,               // wet level of the shared hall
    SCREECH: 0.75,             // level of the pench manja-rub screech
    HOST_SYNC: true,           // delay host beeps/heartbeat/horn by SYNC_LEAD_MS to match the phones
    SNAP_GAP: 0.045,           // min seconds between cut snaps
    MAX_SNAPS: 4,              // snaps sounding at once
    SHOUT_GAP: 0.9,            // min seconds between ordinary "KAI PO CHE!" shouts
    MAX_SHOUTS: 2,
    TUG_GAP: 0.07,             // min seconds between tug ticks (60 kites tug a lot)
    LOBBY_BPM: 84,
    PODIUM_BPM: 140,
    VOICE_MANIFEST: '/audio/voices.json', // lists recorded shouts; empty = synthesised crowd
    // Optional recorded shouts dropped into /audio (see public/audio/CREDITS.md).
    VOICE_FILES: {
      kaipoche: ['kaipoche1', 'kaipoche2', 'kaipoche3', 'kaipoche4'],
      lapet: ['lapet1', 'lapet2', 'lapet3'],
    },
  },

  // Phones
  PHONE_HZ: 20,
  TILT_X_DEG: 28,
  TILT_Y_DEG: 22,
  FLICK_ACCEL: 13,             // m/s²
  FLICK_COOLDOWN_MS: 700,
  STAT_HZ: 1,
  ADMIN_STATE_HZ: 2,
};

/** Apply `?round=`, `?cfg.KEY=value` and nested `?cfg.raja.MULT=` overrides. */
export function applyUrlOverrides(params = new URLSearchParams(location.search)) {
  const round = Number(params.get('round'));
  if (round >= 20 && round <= 3600) CFG.ROUND_SECONDS = round;
  for (const [k, v] of params) {
    if (!k.startsWith('cfg.')) continue;
    const pathParts = k.slice(4).split('.');
    let o = CFG;
    for (let i = 0; i < pathParts.length - 1 && o; i++) o = o[pathParts[i]];
    const leaf = pathParts[pathParts.length - 1];
    if (!o || typeof o !== 'object' || !(leaf in o)) continue;
    const cur = o[leaf];
    if (typeof cur === 'number' && Number.isFinite(Number(v))) o[leaf] = Number(v);
    else if (typeof cur === 'boolean') o[leaf] = v === '1' || v === 'true';
    else if (typeof cur === 'string') o[leaf] = v;
  }
  return CFG;
}

if (typeof window !== 'undefined') window.CFG = CFG;
