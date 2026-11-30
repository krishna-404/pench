# Kai Po Che — build status

The brief is in [BRIEF.md](BRIEF.md). This file tracks what exists, what's next and what's known to be off.

## Done

- **M1 — Relay + skeleton.** `server.js` serves `/`, `/play`, `/admin`, `/qr.svg`, `/info`, `/health` and relays
  WebSocket traffic for the three roles. Players keep their id across reconnects via a persistent `pid`.
  A new host replaces the old one and receives the roster.
  - Admin is gated by the `ADMIN_KEY` env var only: wrong/missing key → socket closed with code 4001;
    `ADMIN_KEY` unset → admin disabled. The admin page stays on a lock screen until the relay says `ok`.
- **M2 — Flight (2D).** Sim on the x/y plane (`host/game.js`, `host/physics.js`, `host/skyline.js`); Canvas 2D
  renderer (`render/render2d.js`, `art2d.js`, `fx2d.js`). `?kb=1` adds a keyboard test kite (arrows + Enter).
  - Phone motion permission is two-step: in-app explainer first, then the browser/OS prompt; "Enable tilt" retries.
- **M3 — Pench.** `host/pench.js` contests + cuts, fallers, respawn + shield, hit-stop; DOM HUD (`host/hud.js`);
  per-phone events (`host/phones.js`); bots (`host/bots.js`).
- **M4 — Round loop.** `host/acts.js`: lobby → 3-2-1 → SAVAR → PENCH KHULLA → AANDHI → RAAT (zone shrink, sudden
  death) → podium → lobby. `Space` starts / ends / skips. `?round=N` scales the acts.
- **M5 — Progression + Raja.** Manja grades, Sher bounty, underdog boost, RAAT ring fray, sudden death,
  `host/raja.js` (auto-crown at a 5-streak, gang pench, GARJANA, slow-mo fall + rewards, Ravan fallback).
- **Deployable early cut.** `Dockerfile` + `README.md` (Dokploy steps) landed ahead of M11 so hosting can start.
- **Renamed** from "PENCH!" to **Kai Po Che** (owner request). "Pench" remains the word for a string fight.

## Next

- M6 2D wow polish + sound → M6b Phone wow → M7 Admin console + director → M8 3D → M9 Sky events →
  M10 Load test pass → M11 Polish + tuning.
- Not built yet at this commit: sound, the phone "cockpit" UI, the admin console UI (the page only unlocks and
  shows raw state), the camera director, 3D mode, sky events.

## Known issues

- Not yet tested on real phones (iOS Safari / Android Chrome tilt sensors). Do this over HTTPS before the demo.
- The Docker image has not been built here (no Docker daemon in the build sandbox). A clean `npm ci --omit=dev`
  install of the same files boots and answers `/health`.

## Tuning values changed from the brief

- `CUT_HITSTOP_GAP = 0.35 s`: hit-stop is rate-limited so a 50-kite sky doesn't stutter (the brief asks for a
  hit-stop on every cut; with cuts every second that froze the game too often).
- `raja.MULT = 2.1`, `raja.K = 0.7`: a gang of 3–4 lands a hit roughly every 2 s in testing.
- `LOBBY_CUTS = true`: strings can cut in the lobby (never scored) so waiting players have something to do.
