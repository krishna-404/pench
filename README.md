# Kai Po Che 🪁

**50 phones. One sky. Cut or get cut.**

A real-time Uttarayan kite-fighting party game. A big screen shows the sky; everyone in the room scans a QR code and
their phone becomes their kite's spool — tilt to steer, flick to tug. Cross strings with another kite to start a
*pench* (string fight); the winner cuts the loser and the screen shouts **કાઈ પો છે! — KAI PO CHE!**

- `/` — the big screen (runs the whole game; open it on the projector laptop)
- `/play` — the phone controller (the QR code points here)
- `/admin` — the director console (locked behind `ADMIN_KEY`)

Plain Node 22 + ES modules. No build step, no framework, no CDN. Server dependencies: `ws` and `qrcode`.

## Run locally

```bash
npm install
```

```bash
ADMIN_KEY=change-me npm start
```

Open <http://localhost:3000>. Press `Space` to start a round. Add `?kb=1` to fly a test kite with the arrow keys
(`Enter` tugs), or simulate a room of phones:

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
4. Set the environment variables:
   - `PUBLIC_URL=https://<your-domain>`
   - `ADMIN_KEY=<long random string>`
   - `MAX_PLAYERS=120` (optional)
5. Keep **replicas at 1** — the relay holds the player list in memory.
6. Deploy. The health check hits `/health`.

Then open `https://<your-domain>/` on the projector laptop and `https://<your-domain>/admin#<ADMIN_KEY>` on your phone.
The key rides in the URL fragment, so it never appears in HTTP logs; you can also type it into the lock screen.

A VPS in an India region keeps steering lag low.

## Big-screen keys

| Key | Action |
|---|---|
| `Space` | Start the round · end it early · skip the podium |
| `B` | Bots on/off |
| `Q` | Giant QR code |
| `F` | Fullscreen |
| `D` | Debug overlay (fps, players, messages/s, contests) |

URL parameters: `?round=180` (round length in seconds), `?bots=0`, `?debug=1`, `?kb=1`, and `?cfg.KEY=value` to
override any number in `public/js/config.js` (for example `?cfg.THRUST=2.6&cfg.raja.MULT=2.4`).

## Tuning

Every gameplay number lives in [`public/js/config.js`](public/js/config.js). On the big screen you can also edit `CFG`
live from the browser console.

## Project notes

- [`docs/BRIEF.md`](docs/BRIEF.md) — the build brief
- [`docs/STATUS.md`](docs/STATUS.md) — what is done, what is next, known issues

Fonts (Anton, Noto Sans Gujarati) are vendored under the SIL Open Font License; three.js is vendored under MIT.
