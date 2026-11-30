# Kai Po Che 🪁

**50 phones. One sky. Cut or get cut.**

A real-time Uttarayan kite-fighting party game. A big screen shows the sky; everyone in the room scans a QR code and
their phone becomes their kite's spool — tilt to steer, flick to tug. Cross strings with another kite to start a
*pench* (string fight); the winner cuts the loser and the screen shouts **કાઈ પો છે! — KAI PO CHE!**

| Page | What it is |
|---|---|
| `/` | The big screen. It runs the whole game — open it on the projector laptop. Nothing happens until it is open. |
| `/play` | The phone controller. The QR code points here. |
| `/admin` | The director console for a phone on stage. Locked behind `ADMIN_KEY`. |

Plain Node 22 + ES modules. No build step, no framework, no CDN (three.js and the fonts are vendored).
Server dependencies: `ws` and `qrcode`.

## Run locally

```bash
npm install
```

```bash
ADMIN_KEY=change-me npm start
```

Open <http://localhost:3000>, click once (that unlocks sound) and press `Space` to start a round.
Add `?kb=1` to fly a test kite with the arrow keys (`Enter` tugs), or simulate a room of phones:

```bash
npm run loadtest -- 50
```

Phones need **HTTPS** for tilt sensors, so for real phones use a tunnel and open the tunnel URL on the laptop:

```bash
cloudflared tunnel --url http://localhost:3000
```

## Environment variables

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `3000` | HTTP + WebSocket port |
| `PUBLIC_URL` | this origin | Base URL encoded in the QR code, e.g. `https://kite.example.com` |
| `ADMIN_KEY` | *(unset)* | Key for `/admin`. **Unset = admin disabled.** Use a long random string |
| `MAX_PLAYERS` | `120` | Player cap |

## Deploy on Dokploy

1. Create **one Application** from this repository, build type **Dockerfile**.
2. Set the container port to **3000**.
3. Attach your domain with **HTTPS on** (Let's Encrypt). WebSockets work through Traefik with no extra config.
4. Set the environment variables: `PUBLIC_URL=https://<your-domain>`, `ADMIN_KEY=<long random string>`,
   and optionally `MAX_PLAYERS=120`.
5. Keep **replicas at 1** — the relay holds the player list in memory.
6. Deploy. The health check hits `/health`.

Then open `https://<your-domain>/` on the projector laptop and `https://<your-domain>/admin#<ADMIN_KEY>` on your phone.
The key rides in the URL fragment, so it never appears in HTTP logs; you can also type it into the lock screen.
A VPS in an India region keeps steering lag low.

## Running the show

**Big-screen keys**

| Key | Action |
|---|---|
| `Space` | Start the round · end it early · skip the podium (also skips an act title card) |
| `V` | Switch 2D ↔ 3D live |
| `A` | Auto-director on/off |
| `[` / `]` | Slow down / speed up all kites (5 % per press) |
| `B` | Bots on/off |
| `Q` | Giant QR code |
| `F` | Fullscreen |
| `D` | Debug overlay (fps, players, messages/s, contests, director, Raja) |

**URL parameters** (big screen): `?round=180` round length in seconds · `?mode=2d` or `?mode=3d` (default: 3D if
the laptop keeps up, otherwise it drops to 2D by itself) · `?bots=0` · `?debug=1` · `?kb=1` · `?q=1..3` pin the
effect level · `?start=0` skip the click-to-start overlay · `?cfg.KEY=value` override any number in
`public/js/config.js`, e.g. `?cfg.PACE=0.5&cfg.bots.SPEED=0.5`.

**Admin console** (`/admin`): round start / pause / end / skip-to-act, kite-speed and bot-speed sliders, 2D/3D,
auto-director, wide shot, big QR, bots, sky events on demand, Ravan, fireworks, sound controls, and a searchable
player list — tap a player to focus the camera, pin them picture-in-picture, crown or remove a Raja, grant a
shield or kick.

**Sound.** Browsers keep audio muted until someone clicks the big screen once. All sound is synthesised in the
browser. For real "KAI PO CHE!" shouts, record your own and list them in `public/audio/voices.json`
(see [`public/audio/CREDITS.md`](public/audio/CREDITS.md)).

## Tuning

Every gameplay number lives in [`public/js/config.js`](public/js/config.js). On the big screen you can also edit
`CFG` live from the browser console. The ones you will most likely touch at the venue:
`PACE` (overall kite speed), `bots.SPEED`, `bots.MIN`, `ROUND_SECONDS`, `raja.MULT` and `raja.K`.

## How it is built

```
Phones ──ws──► server.js (relay) ──ws──► Big screen (runs the game)
```

- `server.js` — static files, QR endpoint, `/info`, `/health`, and a relay for host / player / admin sockets.
- `public/js/host/` — the simulation and show logic: `game`, `physics`, `pench`, `acts`, `raja`, `events`, `bots`,
  `director`, `commands`, `phones`, `hud`, `audio`.
- `public/js/render/` — `render2d.js` (Canvas 2D) and `render3d.js` (Three.js). Both only read game state.
- `public/js/play.js`, `public/js/admin.js` — the phone controller and the admin console.
- `scripts/loadtest.js` — simulates N phones.

## Project notes

- [`docs/BRIEF.md`](docs/BRIEF.md) — the build brief
- [`docs/STATUS.md`](docs/STATUS.md) — what is done, measurements, known issues, tuning changes

Fonts (Anton, Noto Sans Gujarati) are vendored under the SIL Open Font License; three.js is vendored under MIT.
