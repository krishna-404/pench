# Kai Po Che — Build Brief

> **Renamed during the build:** the game was briefed as "PENCH!" and is now called **Kai Po Che**. The text below is the
> original brief; read "PENCH!" as the old working title. A *pench* is still the word for a string fight.

> **50 phones. One sky. Cut or get cut.**
> A real-time Uttarayan kite-fighting party game. A big screen (projector) shows the sky. Anyone in the room scans a QR code, and their phone becomes their kite's spool: tilt to steer, flick to tug. Cross strings with another kite to start a *pench* (string fight); the winner cuts the loser's kite and the screen shouts **"KAI PO CHE!"**

Built for a live build-day demo with **50+ simultaneous players**. A round lasts **3 minutes** and gets harder as it goes. **We're going for visual wow:** the game runs in a **2D mode** and a cinematic **3D mode**, switchable live. An **admin** directs the camera from their phone and can turn a dominant player into a **RAJA**, a boss kite the whole room must gang up on.

> **Addendum (owner instruction during the build):** admin login must be blocked with a key from the environment. The relay only accepts admin sockets whose key matches the `ADMIN_KEY` env var; if `ADMIN_KEY` is unset, admin is disabled entirely. The `/admin` page stays on a locked login screen until the server accepts the key.

---

## 0. Ground rules for the build

- **Keep it simple and shippable.** Node 22, plain JavaScript (ES modules), **no frontend build step, no framework.** There are two renderers: **Canvas 2D** and **Three.js** (3D). Vendor Three.js and its addons into `public/vendor/three/` and load them with an import map. No CDN: venue internet can't be trusted.
- **The simulation is 2D and renderer-agnostic.** Kites live on a vertical x/y plane, and all game logic (physics, pench, scoring) works only on that plane. Renderers only *read* the game state, never change it. This keeps string crossings unambiguous in 3D and makes switching modes instant.
- Server dependencies: only `ws` and `qrcode`.
- **One app** that serves everything (big-screen page, phone page, WebSocket) on one port and one domain. It's deployed on **Dokploy** with a Dockerfile.
- Work in the milestones in §11. **Commit after each milestone** with a clear message.
- Keep `docs/STATUS.md` updated: what's done, what's next, known issues, and tuning values changed. This file plus this brief are the project's memory.
- Put every gameplay number in **one tuning object** (`public/js/config.js`) so it can be tweaked live at the venue.

---

## 1. Architecture

```
Phones (50+)  ──ws──►  Node relay (Dokploy)  ──ws──►  Big screen browser (HOST)
   tilt/tug input           dumb relay                  runs ALL game simulation
   ◄── personal events ───  routes host→player   ◄───  sends per-player events
```

- **The host browser is authoritative.** It runs physics, string collisions, scoring, acts and events. Why: no simulation sync is needed, tuning happens in one file, and the server stays tiny and fast.
- **The server is a relay** and does nothing else: it assigns player IDs, forwards input to the host, and forwards host messages to individual phones or to everyone.
- **Admin** (`/admin`, a phone or tablet page) connects with `role=admin&key=<ADMIN_KEY>`. The server rejects a wrong key, relays admin commands to the host, and relays the host's live state summary back to the admin. Several admins at once are fine.
- Only one host connection at a time. A new host connection replaces the old one and receives the current roster so the game can rebuild after a page refresh.
- Players reconnect with a persistent `pid` (from localStorage) and **keep the same ID**. A brief network drop must not create a duplicate kite.

### File layout
```
server.js                 # http + ws relay + QR endpoint + /health + /info
public/index.html         # big screen (host)
public/play.html          # phone controller
public/js/config.js       # ALL tuning numbers
public/admin.html         # admin / director console (phone-friendly)
public/js/host/*.js       # game loop, physics, pench, acts, events, raja, bots, net, director
public/js/render/render2d.js   # Canvas 2D renderer
public/js/render/render3d.js   # Three.js renderer
public/js/play.js         # controller logic
public/js/admin.js        # admin console logic
public/vendor/three/      # vendored three.module.js + addons (OrbitControls not needed; postprocessing yes)
scripts/loadtest.js       # simulates N phones
Dockerfile
docs/BRIEF.md  docs/STATUS.md
README.md
```

### Routes
- `GET /` → big screen. `GET /play` → phone controller. `GET /admin` → admin console (the page itself is public; the WebSocket needs the key).
- `GET /qr.svg?u=<url>` → QR code as SVG (server-side, using the `qrcode` package).
- `GET /info` → `{ publicUrl, lan[], players }`.
- `GET /health` → `200 ok` (for Dokploy).
- `WS /ws?role=host`, `WS /ws?role=player&name=<n>&pid=<pid>` and `WS /ws?role=admin&key=<ADMIN_KEY>`.

### Message protocol (JSON)
Phone → server: `{t:'i', x, y, g}`. x and y are in [-1,1], and `g=1` means a tug happened since the last send. Phones send at **20 Hz**, with values rounded to 2 decimals.
Server → host: `{t:'roster', players:[{id,name}]}`, `{t:'join',id,name}`, `{t:'leave',id}`, `{t:'i',id,x,y,g}`.
Host → server: `{t:'to', id, m:{...}}` (one phone) and `{t:'all', m:{...}}` (broadcast).
Host → phone payloads:
- `you` `{color, name}`
- `stat` `{score, rank, n, grade, phase, act, left, sher}`, sent once per second
- `cut` `{by}`
- `got` `{who, score, bonus}`
- `pench` `{with}`, sent when a string fight starts (the phone buzzes)
- `hunted` `{by}`
- `respawn`
- `act` `{name, msg}`
- `out`, sent when cut during sudden death
- `final` `{rank, n, score}`
- `raja` `{name, hp, dir}`, sent when a Raja exists: every phone gets the Raja's name, health and a rough direction ("left/right/high/low" relative to their own kite)
- `youRaja`, sent to the Raja's own phone, which then shows the GARJANA button (§6b)
- `spotlight`, sent when the director focuses on your kite ("You're on the big screen!")
- `sfx` `{name, at}`, a synced room sound: play at server time `at` (§9c)

**Clock sync:** the phone sends `{t:'ping', c}`, and the **server itself** replies `{t:'pong', c, s: Date.now()}`. Phones do 5 pings on connect, keep the lowest-RTT sample, and use it to convert server time to local time. The host also syncs this way, so it can set `at`.

Admin → server → host: `{t:'cmd', c:'<command>', ...args}`. Host → server → admins: `{t:'state', ...}` at 2 Hz (§9b).
Raja's phone → host: `{t:'i', ..., r:1}`, where `r=1` means GARJANA was pressed.

Server hardening: sanitize names (letters, numbers, spaces, 14 characters max), cap payload size, ping/pong every 10 s to drop dead sockets, and cap players at 120 (`MAX_PLAYERS` env).

---

## 2. The sky (big screen)

- Full-screen canvas, DPR-aware with DPR capped at 2. Everything scales with screen size so it works on any projector.
- **Layers:** sky gradient → sun/moon → slow parallax clouds → Ahmedabad *pol* rooftop silhouette along the bottom (procedural buildings, water tanks, a couple of minarets, lit windows) → strings → kites → particles → HUD.
- **Each player stands on a rooftop.** Anchors are spaced evenly along the skyline. When players join or leave, the anchors re-spread smoothly (lerp). A tiny figure in the player's colour marks each anchor.
- **Colours:** hue = `index × 137.5°` (golden angle) at high saturation, so 50 kites stay distinguishable.
- **The kite** is a diamond *patang* with a spine, a small tail (*fumtu*) and a slight sway, tilted by horizontal velocity. The player's name sits under it in small white text with a shadow.
- **Find-my-kite:** a new kite pulses for its first 4 seconds. A tug makes it flash white, so players can confirm which kite is theirs.

## 2a. 2D mode must be WOW too: art direction

2D is not the "fallback" mode. It should look like a **premium animated poster**: painterly, high-contrast, cinematic, and thrilling to watch from the back of the room.

**Art direction:**
- Bold flat shapes plus soft light, a style in the spirit of modern Indian poster art and motion graphics.
- Every act has its own colour palette in `config.js`:
  - **SAVAR:** peach and sky blue
  - **PENCH KHULLA:** saffron and turquoise
  - **AANDHI:** bruised purple, teal and lightning white
  - **RAAT:** deep indigo with hot neon kite colours
- Display type is a vendored OFL font (e.g. *Anton* or *Bebas Neue*). Big moments also show Gujarati script via *Noto Sans Gujarati* (OFL): **"કાઈ પો છે!"** in Gujarati with **"KAI PO CHE!"** under it.

**Layers and depth:**
- 5+ parallax layers: a far haze city, a mid city, near rooftops with silhouetted people and laundry lines fluttering, foreground bunting (*toran*) swaying at the very top edge.
- Animated light rays from the sun, drifting dust and confetti specks, and 20–40 tiny decorative background kites with no strings and no gameplay, so the sky feels like the whole city is flying.

**Kites:**
- Gradient fills with a highlight edge, plus a subtle paper texture baked once per colour into an offscreen canvas sprite.
- Speed-based **motion trails**, a flutter wobble, and a tail ribbon physically simulated as a 6-point rope.

**Strings that glow:**
- Draw each string twice: a wide low-alpha pass and a thin bright core, using `globalCompositeOperation='lighter'` (not `shadowBlur`, which is too slow for 50 strings).
- Higher manja grades get a travelling sparkle along the string.

**Fake bloom:**
- Each frame, draw the bright layer (strings, sparks, lanterns) into a ¼-resolution offscreen canvas, blur it with `ctx.filter='blur()'`, and composite it back with `'screen'`. Strength goes up per act and peaks at RAAT.

**Thrill moments:**
- **Every cut:**
  - **Hit-stop:** 120 ms near-freeze of the sim, then resume.
  - **Camera punch-zoom:** 1.08× toward the cut, then ease back.
  - A white flash ring shockwave, torn paper fragments plus sparks in both colours, and the loser's string whipping away in a curl.
  - Kinetic typography: "કાઈ પો છે!" slams in with overshoot, a skew and a chromatic-aberration split (offset red and cyan copies for 150 ms).
- **Pench in progress:** sparks grow with the contest meter, a thin tension ring circles the crossing point and fills toward the winner's colour, and the screen subtly vignettes toward the biggest active fight.
- **Act transitions:** a full-screen diagonal wipe in the new palette with a giant act title card, a 1.2 s skippable stinger.
- **AANDHI:** rain streaks, cloud shadows sweeping across, and lightning that flashes the whole frame white and briefly shows the skyline as a silhouette.
- **RAAT:** a darkness overlay lit by 2D lights (radial gradients composited with `'lighter'`) around every kite and lantern, hundreds of tukkal lanterns rising, and firework bursts for Raja falls and sudden death.
- **Raja:** a golden god-ray beam from above on the Raja, heat shimmer, and glowing tethers to every attacker.
- **Podium:** a confetti cannon and spotlight beams sweeping across the top 3.

**Performance rules:**
- Pre-render sprites per colour and grade, and pool all particles (cap 1,500).
- No per-frame `shadowBlur`, no per-frame gradients for static layers (cache them per resize), and DPR capped at 2.
- Must hold 60 fps with 60 kites on a mid-range laptop. Scale effects down automatically if fps drops (`config.quality`).

## 2b. 3D mode (Three.js): the wow renderer

The same simulation state, drawn cinematically. Press `V` or use the admin's mode toggle to switch live (a 0.8 s crossfade, and no game interruption). Default to 3D if the host GPU holds 55+ fps, otherwise fall back to 2D on its own.

- **Mapping:** sim (x, y) maps to world (X, Y) on a vertical "flight sheet" that is gently curved (a slice of a cylinder around the camera), so kites appear at slightly different depths without changing the game. Each anchor sits on a real 3D rooftop.
- **City:** a procedural low-poly Ahmedabad pol skyline: instanced boxes with varied heights and colours, water tanks, a few minarets and a pol gateway. The near rows hold the players' rooftops, and the far rows fade into haze. Small instanced figures stand on the player roofs in kite colours.
- **Kites:** one `InstancedMesh` of a thin diamond kite with per-instance colour, a slight cloth flutter in the vertex shader, and a short tail ribbon. Kites bank with their velocity.
- **Strings:** all strings go in a single `LineSegments` buffer updated each frame (9 points per string). Manja grade sets the brightness, and Kaanch/Golden strings glint.
- **Lighting by act:** morning sun (SAVAR), golden afternoon (PENCH KHULLA), dark storm clouds with occasional lightning flashes (AANDHI), and night (RAAT) with **bloom** (`UnrealBloomPass`), glowing strings, hundreds of instanced tukkal lanterns rising, and a few fireworks bursts.
- **Effects:** cut = spark burst plus the "KAI PO CHE!" text sprite, and the cut kite tumbles in 3D as it falls. The shrinking RAAT zone shows as a glowing boundary ring.
- **Cameras** (driven by the director, §9b):
  - wide establishing shot with a slow drift
  - **follow cam** that sits behind and slightly below a chosen kite, looking up past it
  - **pench cam** that orbits the crossing point of the biggest active fight
  - **Raja cam** framing the Raja with its attackers
  - a slow 360° orbit for the podium

  Cuts between shots are smooth eased moves (no hard cuts), and each shot lasts at least 4 s.
- **Readability matters more than beauty:** names stay as screen-space labels (CSS2D or sprites) that never shrink below a legible size, and the HUD is the same DOM/canvas overlay in both modes.
- **Performance budget:** 60 kites at 55+ fps on a mid-range laptop GPU. Use instancing, one line buffer, cap DPR at 1.5, and turn bloom off automatically if fps drops.

## 3. Flight physics (per kite, per frame)

- Input `(inX, inY)` drives acceleration: `ax = inX·THRUST + wind.x`, `ay = −inY·THRUST + wind.y + GRAVITY`. Apply exponential drag and a max-speed clamp.
- **The string length L** (default `0.95 × screen height`) is a hard constraint. If the kite goes past L, project it back and remove the outward radial velocity.
- **Wind field:** a smooth sum of sines over position and time, with strength and direction set by the current act.
- **Tug** (flick or button): a 0.45 s burst. Add an impulse along the current velocity (straight up if nearly still) and raise the max speed. 0.7 s cooldown.
- **String shape:** a quadratic Bézier from anchor to kite that sags more when slack, sampled into 9 points. Keep each string's bounding box (upper 75 % of the string only) for collision checks.
- If no input arrives for 1.2 s, ease the input to zero. A disconnected player's kite fades to 45 % opacity and is removed after 15 s.

## 4. Pench (the core mechanic)

- Every frame, test every pair of flying, unshielded kites: bounding-box reject first, then segment-vs-segment intersection on the **upper 75 %** of each string. That ignores crossings near the rooftops, which aren't meaningful. With 60 kites that's about 1,800 pairs, which is fine.
- A crossing starts or continues a **contest**, with meter `m` in [-1, 1]:
  `m += dt × (BASE × bias + K × (pullA − pullB))`
  - `pull = speed/maxSpeed + (tugging ? TUG_PULL : 0) + manjaGrade × GRADE_PULL`
  - `bias` is ±1, chosen randomly when the contest starts, so even fights end in about 2 s.
- If the strings stop crossing, `m` decays back toward 0. When `|m| ≥ 1`, the loser's kite is **cut**.
- While a contest runs, sparks fly at the crossing point. When a contest starts, both phones get a `pench` message (buzz plus "You're in a PENCH with Ravi!").
- **When a kite is cut,** it detaches and flutters down, spinning and drifting with the wind, with a short dangling string. Then it respawns after the current act's respawn time, with a 2.5 s shield (a translucent ring; it can't fight while shielded).
- **The winner** gets a big **"KAI PO CHE!"** text pop in their colour, a spark burst, a small screen shake, and a kill-feed line: `Ravi ✂ Neha`.

## 5. The 3-minute round: four acts

Each act change shows a big title card on screen and sends an `act` message to every phone.

| Time | Act | Rules |
|---|---|---|
| 0:00–0:30 | **SAVAR** ("Morning: find your kite") | Calm wind. **Cutting disabled.** Lets latecomers join and learn the controls. |
| 0:30–1:15 | **PENCH KHULLA** ("Strings are open!") | Cutting on. Wind gusts every 8–12 s from a changing direction, shown as an on-screen wind arrow. Respawn 3 s. |
| 1:15–2:15 | **AANDHI** ("Storm!") | Stronger wind. A **sky event** every ~20 s (§7). Respawn 5 s. |
| 2:15–3:00 | **RAAT** ("Night") | The sky fades to night. Kites and strings glow (additive blending), and tukkal lanterns drift up in the background. **The flyable zone shrinks** inward from the edges and top: past the boundary, a kite is pushed back and its string frays (it gets cut after 2 s outside). **Cuts count ×2.** The last 20 s are **SUDDEN DEATH**: a cut kite stays out until the round ends (the phone shows "OUT — cheer from the rooftop!"). |

After the round, a **podium** shows for 15 s: top 3 with big kites and scores, plus "Most cuts in a row" and "Longest flight". Then it returns to the lobby, where people fly freely with no scoring until the next round.

Round length is configurable (`?round=180`). Act boundaries scale proportionally.

## 6. Levelling up

**Manja grades** (the visible power level):
`0 Cotton → 1 Bareilly → 2 Kaanch → 3 Golden`
- **+1 grade for every 2 cuts.** Each grade adds `GRADE_PULL` to pench strength.
- The grade is visible on the big screen: the string gets thicker, then Kaanch adds a glass-like glint and Golden adds a gold glow.
- **Being cut drops you one grade** (never below Cotton). Leaders can fall, and the leaderboard keeps moving.

**Sher (the leader bounty):**
- 3 cuts in a row without being cut makes you the **Sher**: a crown over your kite and a highlighted name. Several players can be Sher at once.
- Cutting a Sher is worth **+3**. All other phones get `hunted`-style hype ("Ravi is SHER — hunt him!"), and the Sher's phone says "You're being hunted!".

**Underdog boost:**
- After 3 cuts with no cuts of your own, your next spawn gets a free 6 s shield and a temporary +1 grade. Show "Underdog boost!" on that phone.

Rank ties are broken by fewer times cut. (Total scoring is at the end of §6b.)

## 6b. RAJA: the room teams up against one kite

When one player dominates, the game turns them into a boss and everyone else into a temporary team.

- **How a Raja is made:**
  - **automatically,** when a Sher reaches 5 cuts in a row, or
  - **by the admin,** who can crown any kite, e.g. invite a judge to be Raja.
  - Only one Raja at a time.
- **The Raja kite:** 1.8× size, a golden crown, a Golden manja, and a **health bar** (default 5 HP, scaled up for big rooms: `3 + players/10`). The screen announces "👑 RAVI IS RAJA — CUT HIM DOWN!", and every phone shows the Raja's name, health and direction.
- **Gang pench:** one person can't beat the Raja.
  - While multiple strings cross the Raja's string, their pulls **add up**: `challenge = Σ pull(attacker) × (1 + 0.25 × (attackers − 1))` against `rajaPull × RAJA_MULT`.
  - When the challengers win, the Raja **loses 1 HP**. The Raja doesn't fall, but sheds attackers with a shockwave, and all attackers are pushed back.
  - When a single attacker loses, only that attacker is cut. The Raja is meant to farm solo heroes.
  - On the big screen, glowing lines link all current attackers to the Raja, with a counter ("4 on the Raja!").
- **GARJANA (the Raja's roar):** the Raja's phone gets a button with a 10 s cooldown that blasts nearby kites outward and breaks every pench touching it. This gives the Raja player real agency and makes the fight dramatic.
- **Raja falls** at 0 HP: a huge slow-motion moment (in 3D, the camera orbits the falling golden kite), fireworks, and **every player who hit the Raja gets +3**. The one who landed the final hit gets +5 and the crown is gone. The fallen Raja keeps their score.
- **Raja survives** to the end of the round: +10 and a "Undefeated Raja" podium card.
- **Phones while a Raja exists:** each phone shows a Raja panel (name, HP pips, a direction arrow relative to your own kite, and "3 players on him — JOIN!"). Phones crossing the Raja's string get a heavy buzz.
- **Boss fallback:** if RAAT starts with no Raja, spawn the **bot Raja "Ravan"**, a giant boss kite. The room fights it together while still fighting each other.

**Score** total therefore = cuts (×2 in RAAT) + Sher bounties + Raja rewards.

## 7. Sky events (AANDHI act; optional in RAAT)

Pick one at random every ~20 s, with a warning banner shown 2 s before it starts:
- **Kabutar flock:** a flock of pigeon silhouettes sweeps across the screen. Any string it touches is cut, with no winner (shout "LAPET!" instead).
- **Downdraft:** for 4 s, a strong downward wind pulls every kite toward the rooftops. Tugging fights it.
- **Golden kite:** a neutral golden kite drifts across. The first player to cross its string with theirs gets +3 and an instant grade-up.
- **Gust wall:** a visible band of wind sweeps across the screen and shoves kites sideways.

Build the event system so each event is one small module: `start`, `update(dt)`, `draw(ctx)`, `done`.

## 8. Phone controller (`/play`)

**Join screen:** "PENCH! 🪁", a name input (remembered in localStorage) and a big **Fly!** button.

**On tapping Fly** (this must happen inside that tap, because iOS requires a user gesture):
- Call `DeviceOrientationEvent.requestPermission()` and `DeviceMotionEvent.requestPermission()` together via `Promise.all` when they exist.
- Request a screen wake lock. Connect the WebSocket.

**Controls:**
- **Calibrate** on the first stable readings, and with a "Re-center" button.
- `x = clamp((gamma − g0) / 28)`: tilt left/right to steer.
- `y = clamp((beta − b0) / 22)`: tilt the top of the phone toward you to climb (like pulling the string), away from you to dive.
- **Tug:** detect a flick from `devicemotion` (`acceleration` magnitude above 13 m/s², 700 ms cooldown). If `acceleration` is null, use the change in `accelerationIncludingGravity`. There's also a **big TUG button** at the bottom.
- **Fallback:** if there are no orientation events within 2 s (desktop, or http without sensors), switch to an on-screen touch joystick, and allow toggling it manually ("Use touch").

**Screen while playing:** the background is the player's kite colour. It shows the name; large score, rank `#4/52` and time left; the current manja grade with progress ("2 cuts to Kaanch"); a kite icon that tilts and rises with their input; and a status line.

**Haptics and status, by event:**
- pench start: buzz, "PENCH with Neha — TUG!"
- got: celebratory pattern, "KAI PO CHE! You cut Neha"
- cut: long buzz plus a red flash, "Cut by Ravi. Respawning…"
- act change: the act's name and rule
- Sher / hunted / underdog: their messages
- final: the round result

(`navigator.vibrate` doesn't exist on iOS, so feature-detect it and use the visual flash everywhere.)

If the connection drops, reconnect automatically with backoff and show a small "reconnecting" dot. Don't make the player rejoin.

### 8b. The phone must be WOW too

The phone isn't a remote control. It's **your own little sky**, and it has to feel premium in the first second. Everything here is CSS, SVG and canvas in `play.html`: no libraries, and it must hold 60 fps on a mid-range Android.

- **Join screen:**
  - An animated sky with drifting clouds and a large, softly swaying kite in a randomly previewed colour.
  - Big type: **PENCH!**
  - The Fly button pulses gently.
  - On tap, the kite launches up off the screen and the play screen fades in from it.
- **Play screen, a "cockpit":**
  - The background is a live mini-sky in the player's kite colour (a gradient that shifts with the current act: morning, golden, storm, night).
  - Your kite sits large in the centre, rendered in SVG. It **tilts and lifts with your actual input** in real time and its tail flutters, so the phone becomes a mirror of the kite on screen.
  - A thin glowing **manja string** runs from the bottom of the screen up to your kite. Its thickness and glint show your manja grade, and it vibrates visibly during a pench.
- **Moments, each with a full-screen animation plus a haptic pattern:**
  - **PENCH:** the edges flash in your opponent's colour, a tug meter appears around the TUG button, and the button pulses fast.
  - **KAI PO CHE (you cut someone):** confetti burst in your colour plus giant text, and the grade-up progress bar fills with a shine.
  - **Cut:** your kite on the phone snaps loose and tumbles off the screen, a red vignette appears, and a respawn countdown ring shows.
  - **Grade up:** the string morphs (Cotton → Bareilly → Kaanch shimmer → Golden glow) with a level-up card.
  - **Sher / Raja:** a crown drops onto your kite. A Raja's phone turns gold, and the GARJANA button charges with a radial fill.
  - **Act changes:** the phone's sky changes with the big screen. Night shows little tukkal lanterns rising behind your kite.
  - **Spotlight:** a camera icon plus "You're on the big screen! 🎥", so people look up.
- **Raja panel:** HP pips and a compass arrow pointing toward the Raja relative to your kite.
- **Final screen:** a shareable result card (rank, cuts, best grade, "Cut the Raja ✔"), with a "Screenshot this" prompt and the event branding.
- **Feel details:**
  - `touch-action: none` and no text selection.
  - Lock to portrait (show a "rotate back" overlay when in landscape).
  - Safe-area insets respected.
  - Big tap targets.
  - A system font stack with heavy weights.
  - Haptics follow a consistent pattern language (short = info, double = good, long = bad).

## 9. Big-screen HUD and controls

- **QR panel:** in the lobby and during SAVAR it's big on the left ("Scan to fly"), with the join URL in text. During play it shrinks to a small corner card so latecomers can still join. It's hidden on the podium.
  - Join URL is `PUBLIC_URL` env if set, otherwise `location.origin`, plus `/play`. If the host is opened on `localhost`, show a red warning that phones need HTTPS.
- **Top centre:** act name and timer (a big 3-2-1 countdown at round start), with the kill feed (last 5 cuts) under it.
- **Top right:** leaderboard of the top 8 with colour dot, crown for a Sher, name, grade pip and score, plus "N in the sky".
- **Keyboard:** `Space` starts the round from the lobby, ends it early during a round, and skips the podium. `B` toggles bots. `Q` toggles a big QR. `F` toggles fullscreen. `D` toggles the debug overlay (FPS, player count, messages per second, contests).
- **Keyboard (continued):** `V` switches between 2D and 3D. `A` toggles the auto-director.
- **URL params:** `?round=180`, `?bots=0`, `?debug=1`, `?mode=2d|3d`.

## 9b. Admin console and camera director (`/admin`)

The admin runs the show from a phone while on stage, without touching the laptop.

**Camera director (host side):**
- **AUTO mode (default):** picks the most interesting shot every 4–8 s, by priority:
  1. Raja fights (by number of attackers)
  2. the biggest active pench (attackers × pull)
  3. a Sher on a streak
  4. a fresh KAI PO CHE replay of the last cut, a 2 s slow-mo ghost
  5. a wide shot
- **MANUAL mode:** the admin's command overrides AUTO until released, or for 20 s.
- **Spotlight in 2D:** smooth zoom and pan (1.6×–2.5×) to the target with a soft vignette dimming everything else. A name banner shows "🎥 RAVI — 4 cuts, Kaanch".
- **Spotlight in 3D:** the follow, pench or Raja cam from §2b.
- **Picture-in-picture:** the admin can pin one kite into a corner "focus cam" box while the main view stays wide (in 3D, a second camera rendered into a viewport).
- The focused player's phone receives `spotlight`.

**Admin console UI:**
- Mobile-first, with big buttons in a dark theme.
- A live list of players sorted by score: colour, name, grade, cuts, streak, a Sher/Raja badge, and an online dot. A search box handles 50+ players.
- **Tapping a player** opens: **Focus**, **Pin to PiP**, **Crown as Raja**, **Remove Raja**, **Grant shield**, **Kick**.
- **Round:** Start, End, Skip to act (SAVAR / PENCH KHULLA / AANDHI / RAAT), Pause/resume.
- **Show:** 2D/3D toggle, Auto-director on/off, Wide shot, Big QR on/off, Bots on/off.
- **Chaos buttons:** trigger any sky event now (Kabutar flock, Downdraft, Golden kite, Gust wall), Spawn Ravan, Fireworks.
- **Live stats strip:** players online, fps on the host, messages/sec, current act and time left.

**Commands** (`{t:'cmd', c, ...}`): `focus{id}`, `pip{id|null}`, `auto{on}`, `wide`, `mode{2d|3d}`, `crown{id}`, `uncrown`, `shield{id}`, `kick{id}`, `round{start|end|pause|resume}`, `act{name}`, `event{name}`, `ravan`, `fireworks`, `qr{on}`, `bots{on}`.

The host validates every command; the server only checks the admin key.

## 9c. Sound design

Sound is half the thrill. There are two systems: **the big screen is the stadium PA**, and **phones are personal**, with a few moments where *all 50 phones fire at once*.

**Tech and licensing:**
- Web Audio API only, through one small `audio.js` with a mixer: music bus, SFX bus, voice bus, and a master compressor so peaks never clip on venue speakers.
- **All audio must be original:** either synthesised in Web Audio, or CC0 samples vendored into `public/audio/` and listed in `public/audio/CREDITS.md`. **No film songs or copyrighted tracks.** (Popular Uttarayan film songs are tempting; don't.)
- Browsers block audio until a user gesture. On the big screen, an "Click to start the sky" overlay (or the admin's first command) unlocks audio. On phones, the **Fly!** tap unlocks it.

**Big screen: music that escalates with the acts.** An original, procedurally generated **dhol + tasha** groove: synthesised drum hits (sine pitch-drops for the dhol bass, filtered noise for the tasha snap), a shehnai-like lead (a saw wave through a band-pass with vibrato) playing a simple pentatonic phrase, and a bass drone. Each act changes the arrangement, and changes happen on the beat:

| Act | Tempo | Arrangement |
|---|---|---|
| SAVAR | 90 BPM | Light rhythm, birds, distant city ambience |
| PENCH KHULLA | 110 BPM | Full dhol groove plus lead |
| AANDHI | 128 BPM | Wind roar layer, thunder hits, tension riser every 8 bars |
| RAAT | 140 BPM | Double-time tasha and a driving bass |
| Sudden death | — | Music drops to a heartbeat pulse plus the high tasha roll, then everything hits back for the podium |

**Big-screen SFX:**
- **Wind:** filtered noise whose volume and pitch follow the wind strength.
- **Pench:** a manja-rub screech (a band-passed noise "zzzrr") that rises in pitch with the contest meter, so you can *hear* a fight heating up.
- **Cut:** a sharp snap, then a whoosh as the kite falls, plus a voice shout.
- **Voices:** "KAI PO CHE!" and "LAPET!", with 3–4 variations each, played with random pitch shift. **Record these yourselves:** get the team, or better, the build-day crowd, to shout them into a phone before the demo. It's free, original and hilarious.
- **Act stingers:** a big drum fill plus a whoosh on each act change.
- **Raja crowned:** a horn fanfare. **GARJANA:** a deep roar with sub-bass boom. **Raja falls:** slow-motion audio (pitch-down sweep), then fireworks and crowd cheer.
- **Sky events:** a pigeon flock of wing flutters, a downdraft sucking whoosh, and thunder.
- **Countdown beeps, round end horn, podium drum roll.**
- **Per-cut variety:** the snap gets a random pitch and pan, matched to the cut's screen position (left/right stereo), so 50-player chaos doesn't sound repetitive.

**Phone sounds** stay quiet and short by default. Fifty phones playing loudly is noise, not wow.
- Soft click and whoosh on tug; a rising "zzz" during your pench.
- A bright chime when you cut someone, a thud plus a falling whistle when you get cut, a sparkly level-up chime on a grade-up, and a crown fanfare when you become Raja.
- **Synchronised room moments (the wow):** the host sends a `sync` sound command, and *every phone in the room plays together*. Use it for the round-start countdown beeps, the Raja-falls chime, the sudden-death heartbeat, and the round-end horn. With 50 phones this sounds like the room itself is cheering. To keep them roughly in time, the host sends `{t:'sfx', name, at}`, where `at` is server-time plus 300 ms. Phones estimate their clock offset to the server on connect with a few ping round-trips, then schedule playback for that moment.
- **A mute toggle on the phone,** always visible.

**Admin console:** master volume, music on/off, SFX on/off, "Play crowd cheer" and "Play dhol fill" buttons.

## 10. Bots

- When fewer than 8 humans are playing (and bots are on), fill the sky up to 8 with bots named after Gujarati snacks: Dhokla, Fafda, Jalebi, Khaman, Undhiyu, Chikki, Thepla, Khandvi. Show "· bot" after the name.
- Bot behaviour: wander toward random points or toward another kite's string, and tug sometimes. Make them slightly weaker than humans (input × 0.7).
- Remove bots one by one as humans join.

## 11. Milestones (commit after each)

1. **Relay + skeleton.** `server.js` with all routes and roles (host, player, admin), all three pages connecting, and a debug overlay showing live input from phones.
2. **Flight (2D).** Sim/renderer split from day one. Sky, skyline, anchors, kites, string physics, tilt and touch controls, tug. One player can fly smoothly.
3. **Pench.** Collision, contests, cut, fall, respawn, shield, KAI PO CHE effects, kill feed, phone events and haptics. **Stop here and test on real phones before going on.**
4. **Round loop.** Lobby → countdown → 4 acts → podium → lobby, with leaderboard and QR panel behaviour.
5. **Progression + Raja.** Manja grades, Sher bounty, underdog boost, RAAT shrinking zone, sudden death, Raja with gang pench, GARJANA and Ravan.
6. **2D wow + sound.** All of §2a (parallax, glow, fake bloom, hit-stop, kinetic type, act palettes, weather, lighting) and all of §9c (audio mixer, escalating dhol music, SFX, recorded voices, synced room sounds).
6b. **Phone wow.** The full §8b cockpit, moments, transitions, result card and phone sounds.
7. **Admin + director.** Admin console, commands, AUTO/MANUAL director, 2D spotlight, PiP.
8. **3D renderer.** §2b city, instanced kites, strings, act lighting, bloom, cameras wired to the director, live 2D↔3D switch.
9. **Sky events.** Kabutar flock, downdraft, golden kite, gust wall (drawn in both renderers).
10. **Bots + load test.** `scripts/loadtest.js` connects N fake phones (default 50) with drifting random input and random tugs. With 60 players the host must hold **55+ fps in both modes**, and the server should stay under 20 % CPU on one core.
11. **Polish + deploy.** Dockerfile, README, Dokploy notes, and a tuning pass.

**If time runs short, cut from the bottom of this order:** sky events, then PiP, then 3D fireworks and lanterns. **Never cut** Raja, 2D wow, sound, phone wow, or the director's AUTO mode: those are the demo. A gorgeous 2D mode with great sound beats a half-finished 3D mode every time.

## 12. Deployment (Dokploy)

- **Dockerfile:** `node:22-alpine`, `npm ci --omit=dev`, `EXPOSE 3000`, `CMD ["node","server.js"]`, with a `HEALTHCHECK` hitting `/health`.
- In Dokploy: create **one Application** from the repo (Dockerfile build), set the container port to 3000, attach the domain with **HTTPS on** (Let's Encrypt via Traefik; WebSockets work without extra config), and set the env vars:
  - `PUBLIC_URL=https://<domain>`
  - `MAX_PLAYERS=120` (optional)
  - `ADMIN_KEY=<long random string>`. Open the admin page as `https://<domain>/admin#<key>`. The key sits in the URL fragment so it's never sent in HTTP logs; the page reads it and passes it on the WebSocket.
- **Replicas must be 1.** The relay holds the player map in memory.
- Prefer a VPS in an India region for low steering lag.
- Local testing: `npm start`, then `cloudflared tunnel --url http://localhost:3000`. Open the `https://…trycloudflare.com` URL on the laptop, and the QR code will point phones to it.

## 13. Acceptance checklist

- [ ] 50 simulated phones plus 2 real phones (iPhone Safari and Android Chrome) play a full 3-minute round with no stutter.
- [ ] Tilt permission works on iOS (the prompt appears on Fly), and touch fallback works on a laptop browser.
- [ ] Refreshing the host page rebuilds the game from the roster, and locking or unlocking a phone rejoins the same kite.
- [ ] All four acts trigger, and the RAAT zone shrink plus sudden death work.
- [ ] Manja grades are visible on strings, Sher crown and bounty work, and the underdog boost works.
- [ ] Each sky event fires and is readable on a projector.
- [ ] 2D↔3D switches live mid-round without losing state, and 3D holds 55+ fps with 60 kites.
- [ ] Admin console on a phone can focus any kite, pin PiP, crown and remove a Raja, skip acts and fire events. A wrong key is rejected.
- [ ] Raja fight works with 5+ attackers: health drops, GARJANA works, the fall moment plays, and rewards are paid.
- [ ] Phone UI feels premium: kite mirrors input with no lag, all moments animate, and it holds 60 fps on a mid-range Android.
- [ ] 2D mode holds 60 fps with 60 kites, and every cut has hit-stop, punch-zoom, kinetic type and particles. Every act looks visibly different.
- [ ] Music escalates through the acts on the beat; pench screech, cuts and voices are audible and varied; nothing clips on loud speakers.
- [ ] Synced room sounds fire on 10+ phones within ~100 ms of each other. The phone mute toggle works.
- [ ] All audio is original or CC0, with credits in `public/audio/CREDITS.md`.
- [ ] Every gameplay number lives in `config.js`.
- [ ] Deployed on Dokploy over HTTPS, and the QR code works from mobile data.

## Non-goals (don't build)

Accounts, a database, persistent leaderboards, copyrighted music or film songs, multiple rooms, any frontend framework or bundler, or 3D-only game logic (3D is a renderer, never a different game).
