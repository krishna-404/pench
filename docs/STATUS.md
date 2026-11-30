# PENCH! — build status

The brief is in [BRIEF.md](BRIEF.md). This file tracks what exists, what's next and what's known to be off.

## Done

- **M1 — Relay + skeleton.** `server.js` serves `/`, `/play`, `/admin`, `/qr.svg`, `/info`, `/health` and relays
  WebSocket traffic for the three roles. Players keep their id across reconnects via a persistent `pid`.
  A new host replaces the old one and receives the roster. Big screen shows a live-input debug overlay.
  - Admin is gated by the `ADMIN_KEY` env var only: wrong/missing key → socket closed with code 4001;
    `ADMIN_KEY` unset → admin disabled. The admin page stays on a lock screen until the relay says `ok`.

## Next

- M2 Flight (2D) → M3 Pench → M4 Round loop → M5 Progression + Raja → M6 2D wow + sound → M6b Phone wow →
  M7 Admin + director → M8 3D → M9 Sky events → M10 Bots + load test → M11 Polish + deploy.

## Known issues

- None yet.

## Tuning values changed from the brief

- None yet.
