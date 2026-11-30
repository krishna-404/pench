# Kai Po Che — build status

The brief is in [BRIEF.md](BRIEF.md). This file tracks what exists, what's next and what's known to be off.
`main` only ever receives batches that passed the headless tests below; work in progress lives on the dev branch.

## Done

- **M1 — Relay + skeleton.** `server.js` serves `/`, `/play`, `/admin`, `/qr.svg`, `/info`, `/health` and relays
  WebSocket traffic for the three roles. Players keep their id across reconnects via a persistent `pid`.
  A new host replaces the old one and receives the roster.
  - Admin is gated by the `ADMIN_KEY` env var only: wrong/missing key → socket closed with code 4001;
    `ADMIN_KEY` unset → admin disabled. The admin page stays on a lock screen until the relay says `ok`.
- **M2 — Flight (2D).** Sim on the x/y plane (`host/game.js`, `host/physics.js`, `host/skyline.js`); Canvas 2D
  renderer (`render/render2d.js`, `art2d.js`, `fx2d.js`). `?kb=1` adds a keyboard test kite (arrows, Enter, R).
- **M3 — Pench.** `host/pench.js` contests + cuts, fallers, respawn + shield, hit-stop; DOM HUD (`host/hud.js`);
  per-phone events (`host/phones.js`); bots (`host/bots.js`).
- **M4 — Round loop.** `host/acts.js`: lobby → 3-2-1 → SAVAR → PENCH KHULLA → AANDHI → RAAT (zone shrink, sudden
  death) → podium → lobby. `Space` starts / ends / skips. `?round=N` scales the acts.
- **M5 — Progression + Raja.** Manja grades, Sher bounty, underdog boost, RAAT ring fray, sudden death,
  `host/raja.js` (auto-crown at a 5-streak, gang pench, GARJANA, slow-mo fall + rewards, Ravan fallback).
- **M6 — 2D wow + sound.** Act palettes, 5+ parallax layers, glow strings with grade sparkle, fake bloom, hit-stop,
  punch-zoom, kinetic type, rain / cloud shadows / lightning, night lights + lanterns, fireworks, Raja god-ray and
  tethers, podium beams + confetti, auto quality scaling. Sound: `host/audio.js` + `host/audio/*` (mixer with
  limiter, dhol/tasha music per act, event SFX, synced phone cues).
- **M6b — Phone wow.** `play.html`, `css/play.css`, `js/play.js`, `js/phone/*`: join screen, cockpit, moments,
  Raja panel, result card, phone sounds, two-step motion permission, waiting-for-big-screen state.
- **M7 (host side) — Director.** `host/director.js` AUTO/MANUAL shots, 2D spotlight + banner, PiP, replay ghost;
  `host/commands.js` validates admin commands and builds the 2 Hz state.
- **M9 — Sky events (2D).** `host/events.js`: Kabutar flock, Downdraft, Golden kite, Gust wall.
- **M10 — Bots + load test.** `scripts/loadtest.js`; bots fill to 8 and a floor of `bots.MIN` (3) always stays.
- **Deploy.** `Dockerfile`, `README.md` with Dokploy steps.
- **Renamed** from "PENCH!" to **Kai Po Che** (owner request). "Pench" remains the word for a string fight.

- **M7 — Admin console.** `admin.html`, `css/admin.css`, `js/admin.js`: lock screen, live strip, round / speed /
  show / chaos / sound controls, searchable player list with a per-player sheet.
- **M8 — 3D renderer.** `render/render3d.js` + `r3d-*.js`: curved flight sheet, low-poly pol skyline, instanced
  kites and string ribbons, act lighting, night bloom, lanterns, fireworks, director cameras, PiP, sky events.
  `V` switches live; auto mode starts in 3D and falls back to 2D by itself when the frame rate cannot hold.

All milestones in the brief are implemented. What remains is hands-on verification (see below).

## Measurements (headless Chromium with software rendering — not a real GPU)

With 60 simulated phones at 1080p:

| | Sim per frame | Renderer JS per frame | GPU work |
|---|---|---|---|
| 2D | 0.5–0.7 ms | 4.2–5.0 ms | canvas raster, not measurable here |
| 3D | (same sim) | 1.7–2.2 ms | 17 draw calls by day, 31–32 with bloom at night, ~18 k triangles |

- Relay with 60 phones: 2–3 % of one core, about 1.8–2 k messages/s.
- Sound over a full round: audible in every act, output peak 0.66 (limiter ceiling 0.96).
- **Real frame rate has not been measured on hardware.** The 55+/60 fps targets in the brief are unverified; the
  numbers above only show the JavaScript cost leaves headroom.

## Known issues / not verified

- **Not tested on real phones.** iOS Safari / Android Chrome tilt, flick threshold, haptics, phone audio and
  synced-sound tightness were only exercised in emulation.
- **Nobody has listened to the mix.** Levels were balanced by meter. The "KAI PO CHE!" shout is a synthesised
  crowd roar; drop real recordings into `public/audio/` and list them in `voices.json` (see `CREDITS.md` there).
- The Docker image was not built in the build sandbox (no Docker daemon); the first Dokploy build is the real check.
- Host frame rate on a projector laptop is unmeasured (see above). `?q=1..3` pins the effect level and
  `?mode=2d` forces 2D if needed.
- 3D: the replay ghost and the Kaanch/Golden string glint were not checked visually.
- Slow frames: the sim sub-steps so the round clock keeps real time, but below ~4 fps it will still lag.
- Refreshing the big screen mid-round restarts in the lobby (scores are not persisted — by design, no database).

## Tuning values changed from the brief

- `PACE = 0.75` (new): overall kite speed. The owner found the original pace hard to follow. `[` / `]` on the
  big screen and the admin slider change it live. `bots.SPEED = 0.65`, lazier bot steering, `TUG_SPEED_MULT = 1.5`.
- `bots.MIN = 3` (new): computer players that always stay, even in a full room (owner request).
- `CUT_HITSTOP_GAP = 0.35 s`: hit-stop is rate-limited so a 50-kite sky doesn't stutter.
- `raja.MULT = 2.1`, `raja.K = 0.7`: a gang of 3–4 lands a hit roughly every 2 s in testing.
- `events.golden.grace = 2.5 s`: the golden kite can't be caught the instant it appears.
- `LOBBY_CUTS = true`: strings can cut in the lobby (never scored) so waiting players have something to do.
