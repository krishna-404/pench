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
- **Renamed** from "PENCH!" to **Kai Po Che** (owner request). "Pench" remains the word for a string fight.

## Next

- M5 Progression + Raja → M6 2D wow + sound → M6b Phone wow → M7 Admin + director → M8 3D → M9 Sky events →
  M10 Bots + load test → M11 Polish + deploy.

## Known issues

- Not yet tested on real phones (iOS Safari / Android Chrome tilt sensors). Do this over HTTPS before the demo.

## Tuning values changed from the brief

- `CUT_HITSTOP_GAP = 0.35 s`: hit-stop is rate-limited so a 50-kite sky doesn't stutter (the brief asks for a
  hit-stop on every cut; with cuts every second that froze the game too often).
- `LOBBY_CUTS = true`: strings can cut in the lobby (never scored) so waiting players have something to do.
