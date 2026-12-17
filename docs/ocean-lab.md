# Ocean laboratory (M0A): code layout and ownership

The ocean laboratory is the standalone Babylon.js scene behind the public demo. It combines three sailing hulls, ambient traffic, the Cala Velastra coast, chart navigation, local trading and fishing. Preserve the lab for regression tests when the online client arrives. The [gameplay demo plan](gameplay-demo.md) records the departure and reload regressions and how to repeat the trading test.

Run it with `make lab` (Docker) or `cd frontend && npm install && npm run dev:lab`, then open http://localhost:5174. `?quality=low|medium|high` selects a preset; the other start parameters (zoom, hour, sea state, wind, ship pose, paused clock...) are listed in the verification skill.

A normal session advances one hour every 90 simulation seconds. A full day takes 36 minutes. Pause freezes the sky, and stepping the lab advances the same clock. Set `?hour=18.5` for fixed lighting or switch **Day and night cycle** in diagnostics. The time slider places the sun immediately. The [online design](architecture.md#mediterranean-weather-and-daylight) uses geographic time and daylight.

The [18-minute local forecast](../shared/data/ocean/lab-weather.json) runs independently of the light. On a fresh voyage the wind starts from 244° at 13 kn, veers to 275° by one minute and backs to 214° at 29 kn as a storm peaks at 2 min 45 s. The sea settles by six minutes. Direction follows the shorter arc. The sailing tick uses interpolated mean wind and the nearer sea preset. Clouds, visibility, rain and waves blend across the front. Saving the voyage clock preserves forecast progress. Switch **Weather cycle** in F3 to hold or rejoin the forecast. Manual wind or sea changes and the URL parameters `sea`, `windFrom` or `windKn` hold weather for repeatable tests. Setting `hour` alone holds only the light.

Use `?gusts=cosmetic` (default) to keep short gusts out of passage speed, with gusted cloth, heel, audio and frame wind. Use `?gusts=gameplay` to apply the same wind to the player and traffic. The lab clock stands in for server UTC, so `?t=25&paused=1` freezes a reproducible gust. `control.setGustMode('cosmetic' | 'gameplay')` switches at runtime. `control.setGustOverride(factor)` holds a factor in [0.85, 1.2] for captures. Pass `null` to resume the schedule at the current clock time.

## GPU acceleration

The lab already renders through WebGL 2. Babylon’s [Engine setup](../frontend/apps/ocean-lab/src/lab.ts) checks the WebGL version. The [ocean material](../frontend/packages/ocean/src/ocean.ts) binds [vertex and fragment shaders](../frontend/packages/ocean/src/waterShader.ts) for wave displacement, water lighting, foam and wakes. A hardware WebGL implementation runs those shaders and draws the scene on the player's GPU. The CPU still advances the 30 Hz sailing model, checks terrain and hull contact, samples waves for buoyancy and prepares scene data. WebGPU and FFT remain optional experiments.

Press **F3**, select **Download profile JSON** and inspect [`gpu.renderer`, `gpu.webglVersion` and `display`](../frontend/apps/ocean-lab/src/profile.ts). An Intel, AMD or NVIDIA device name indicates the adapter used. SwiftShader or llvmpipe indicates software rendering. A masked renderer leaves hardware use unconfirmed. WebGL 2 alone does not establish hardware acceleration. Low reduces render resolution and detail. Changing quality must preserve the same horizontal voyage.

### Water and hull motion on 13 December 2026

The [surface and scene timings](provenance/ocean.md#gpu-cost-near-the-ship-and-the-coast) compare all three presets in open water, a storm, a 5× deck close-up and three views around Velastra. The [reflection test](provenance/ocean.md#reflections-near-the-horizon) measures the darkest flecks while orbiting. See the [wave response replay](ship-physics.md#wave-response-replay-13-december-2026) for how closely the three hulls follow the surface.

### Velastra approach on 12 December 2026

Revision `32420ff`, production build, Windows build 26300, headless Edge 159.0.4402.55, i7-10750H, Intel UHD Graphics 0x9BC4 via ANGLE Direct3D 11. Software rasterisation was disabled. Medium, 1920 × 1080 at DPR 1, zoom 0.22, empty brig, reefed, Breeze, 13 kn from 244°, 17:30, default wildlife, traffic and HUD. The final profiles reported 27 draw calls in each run.

Start each trial from the default spawn with `?paused=1`, set a waypoint at Velastra (125, −52), advance 87 simulated seconds and wait 90 rendered frames. Resume and collect 500 consecutive foreground `requestAnimationFrame` intervals. FPS is the interval count divided by elapsed time. Percentiles use nearest ranks on those intervals. The lab's separate render-loop statistics use another clock and bins.

| Run | FPS | p50 ms | p95 ms | p99 ms | Maximum ms |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 57.32 | 20.6 | 27.7 | 27.8 | 34.8 |
| 2 | 54.22 | 20.7 | 27.8 | 34.6 | 34.8 |
| 3 | 57.14 | 20.7 | 27.6 | 27.9 | 34.8 |
| 4 | 57.24 | 20.7 | 21.3 | 27.9 | 34.8 |
| 5 | 56.21 | 20.7 | 27.6 | 27.8 | 28.0 |

The median run p95 was 27.6 ms. None of the 2,500 intervals exceeded 50 ms and no browser errors were recorded. All five windows fell short of the 60 FPS target. Machine load varied. These short frame intervals cannot isolate GPU cost or establish sustained performance. Repeat the [reference device checks](quality.md#gameplay-demo-coverage) with current assets before budgeting for populated ports.

### Coastal lighting and distance checks on 12 December 2026

On the revised production build, headless Edge 159 on Intel UHD 0x9BC4 via ANGLE Direct3D 11 rendered a 1280 × 720 viewport at DPR 1. The brig coasted off Velastra with sails furled, starting at (89, 3) on heading 025° with 2 kn of way. The camera used 0.19 zoom and 15° orbit, the HUD was hidden, and the Breeze preset had 17 kn of wind from 315° at 16:30. Each window recorded 300 consecutive animation-frame intervals after warm-up.

| Preset | FPS | p50 ms | p95 ms | p99 ms |
| --- | ---: | ---: | ---: | ---: |
| Medium | 80.7 | 13.9 | 14.0 | 20.8 |
| High | 50.2 | 20.8 | 27.6 | 27.8 |

High exceeded the 16.7 ms frame budget here. These are short, single-machine observations. The viewport, camera and route differ from the earlier 1080p trials.

After the spray and beakhead changes, the same route and browser settings gave the following single-window results. Windows Edge used Intel UHD by default. Launching the isolated browser with `--force-high-performance-gpu` selected the GeForce RTX 2060 (0x1F15, driver 591.44). Every window checked the active WebGL renderer and render width. The coaster's last jib clearance adjustment came after these measurements.

| Adapter | Viewport | Setting | FPS | p95 ms |
| --- | --- | --- | ---: | ---: |
| Intel UHD | 1280 × 720 | Medium | 77.4 | 14.0 |
| Intel UHD | 1280 × 720 | High | 48.4 | 27.7 |
| RTX 2060 | 1280 × 720 | High | 144.0 | 7.1 |
| RTX 2060 | 1920 × 1080 | High | 144.0 | 7.1 |

A separate High run on the RTX at 1920 × 1080 followed the reefed brig from open water on heading 250° under a 39 kn storm, wind from 315°, at 17:39. The camera used zoom 0.12 and orbit 62°. Over 1,800 animation-frame intervals the browser delivered 143.9 FPS, p95 7.0 ms, with no interval over 50 ms. The apparent 144 Hz limit prevents estimating the GPU's remaining capacity. These brief render-loop observations do not measure uncapped GPU time or sustained play.

A separate paused probe moved north at x = 125 m across 32 selection boundaries from z = −2000 to −62.5 m. The camera faced north at zoom 0.1 on High, with the clock at 100 s and 15:30. Each pair straddled one boundary by ±1 mm. In the top 417 rows at 1280 × 720, the median count of pixels with summed absolute RGB difference above 75 fell from 346 before the distance changes to 38 in the final build. Maximum counts were 4562 and 237. These counts include the moving viewpoint, reflections and rasterisation effects. This route does not cover every dense stand or orbit angle.

The same hardware tested 600 GPU wave samples against the inverse CPU sampler. Maximum analytic height error was 0.104 mm. This comparison excludes mesh interpolation, the local bow wave and the inertia of the hull. The paused storm also recovered after WebGL context loss.

### Sailing past the new terrain and fishing grounds on 12 December 2026

The comparison used a local production build of Pages revision `09a74ba` and the revised production build on the same i7-10750H, Intel UHD 0x9BC4 and headless Edge 159.0.4402.55 via ANGLE Direct3D 11. Both ran at 1440 × 900, DPR 1, Medium, with the HUD visible. Each fresh session started at 118 simulation seconds, summer, 14:15, Breeze, 15 kn from 250°, with the fixture fishing grounds. The two sailing views started at (−1210, −2760) heading north at 8 kn with full sails. The two stationary views used furled sails.

After one warm-up per build, five pairs alternated which build ran first. Each view settled for 60 frames before measuring 210 consecutive animation frame intervals with the clock running. The table gives the median of the five per-run statistics in milliseconds, with the run range in parentheses. All 8,400 measured intervals were retained. None exceeded 50 ms.

| View, zoom and orbit | Pages p50 | Revised p50 | Pages p95 | Revised p95 |
| --- | ---: | ---: | ---: | ---: |
| Close chase, 0 and 52° | 15.8 (15.8–15.9) | 16.1 (16.0–16.3) | 20.5 (20.0–20.5) | 20.6 (20.4–21.2) |
| Banco at (1500, −2500), 0.22 and 20° | 13.4 (13.3–13.5) | 15.9 (15.9–16.0) | 18.1 (17.7–18.6) | 21.2 (20.4–21.8) |
| Serra at (2104, 3906), heading 268°, 0.09 and 72° | 18.2 (18.1–18.2) | 18.7 (18.5–19.0) | 23.8 (23.2–24.2) | 24.8 (24.3–25.0) |
| Ship detail transition, 0.63 and 112° | 12.0 (12.0–12.1) | 13.7 (13.7–13.8) | 13.6 (13.2–14.1) | 15.4 (15.0–16.4) |

Only the Banco crossed the preselected thresholds of 2 ms at p50 and 3 ms at p95 beyond the larger run range. That view now holds the close ship model and showed 108–109 fish at the sampled endpoints, up from 18. In a separate WebGL timer run of 38 frames, the median cost of drawing the fish was 0.15 ms and the sea took 9.11 ms. The frame measurements include all changes to the game. A fixed number of frames also allows small differences in distance travelled and visible traffic. Serra still exceeds the 16.7 ms median budget on this GPU.

### Contracts and the opening pursuit, 12 December 2026

The local build with the earlier terrain, fishing and sail changes (`index-DJdJK6BZ.js`) and the contract build (`index-ByDwFK7E.js`) ran in headless Edge 159.0.4402.55 on the same i7-10750H and Intel UHD 0x9BC4 via ANGLE D3D11. Both used WebGL 2, Medium, 1440 × 900 at DPR 1, the HUD, a summer breeze from 250° at 15 kn and the fixed training grounds. Each build warmed once. Five pairs alternated order. Each scene settled for 60 frames before sampling 180 consecutive animation frame intervals with the game clock running. The table gives the median of each run's percentile in milliseconds, with the full five-run range in parentheses.

| Brig view | Earlier p50 | Contracts p50 | Earlier p95 | Contracts p95 |
| --- | ---: | ---: | ---: | ---: |
| Full sail at 8 kn, zoom 0 and orbit 52° | 17.4 (16.3–18.6) | 17.5 (16.3–18.9) | 21.9 (21.5–26.6) | 23.2 (21.8–26.9) |
| La Perla at (−185, −835), zoom 0 and orbit 90° | 16.4 (15.9–20.5) | 17.3 (16.3–18.9) | 23.9 (23.1–28.6) | 27.6 (22.8–29.0) |
| Track pirate at (380, −1130), zoom 0.24 | 18.2 (17.5–20.7) | 18.8 (17.9–19.7) | 26.0 (24.0–31.1) | 26.4 (25.6–28.4) |

La Perla compares open water with an active rescue at the same position. Its p95 rose 3.7 ms, within the 6.2 ms range of the new runs. All ranges overlapped. The pursuit samples end before the boarding rush. These measurements cover one desktop GPU. A separate accelerated sail cycled through the four sea states and three quality settings over 606 simulated seconds. The 159 meshes, 80 materials, 58 textures and 14 lights returned to their starting counts. Retained JavaScript heap rose 5.8 MB after collection.

## Verification

The project skill [`.claude/skills/ocean-lab-verify`](../.claude/skills/ocean-lab-verify/SKILL.md) is how a change to the lab is proved in the running app: start/doctor/stop scripts that let several git worktrees run their own lab side by side, journey recipes (helm, approaching land and hull contact, waypoints and chart, compass and HUD, quality presets, reduced motion, weather and weather transitions, sail cloth, shader/CPU wave agreement, wakes, cargo load, ship LOD, NPC traffic, sound, context loss, soak, profile export) concept-art captures with side-by-side comparison sheets and the [before/after visual review](#visual-review). Read its feature map before changing a package, and run the recipes your change touches.

The lab exposes a client-only test surface for this: URL start parameters and `window.__aosLab.control` ([`control.ts`](../frontend/apps/ocean-lab/src/control.ts)), validated and bounded, including a pausable clock, `step(seconds)` that advances the simulation in whole fixed steps independent of rendering, and a read-only `inspect()` of render state (blended weather, ship LOD and attitude, cloth, particles, wakes, traffic). The lab has no backend, so this surface grants nothing; the game app must not reuse it, because the server will own position, weather and time there.

### Visual review

A change to how the game looks is approved by the maintainer from before/after pictures, so the pictures must differ only where the change differs. `review.sh <base-ref>` ([recipe](../.claude/skills/ocean-lab-verify/journeys/visual-review.md)) renders a fixed shot list ([`shots.json`](../frontend/e2e/review/shots.json): sea, ship, shore, town and land, in the island fixture and in the Mediterranean game) on the base commit and on the checkout, and compares a pair only when both sides read back the same framing.

The island fixture is framed through its existing test surface. The Mediterranean game had none, and its picture depended on the wall clock: the sun, the town's lit windows and smoke, the weather fallback and the ship's saved position. It now has a capture hook, with these limits:

| Rule | How |
| --- | --- |
| Development only | [`captureShot.ts`](../frontend/apps/ocean-lab/src/atlas/captureShot.ts) answers only under `import.meta.env.DEV`, and [`capture.ts`](../frontend/apps/ocean-lab/src/atlas/capture.ts) is imported dynamically behind the same constant, so a build contains neither. |
| Solo only | Refused with `?mp=1` and whenever the game runs online. The server owns position, weather and time there, and the hook is not a way round it. |
| No persistence | A shot uses an in-memory store. It reads no save and writes none, and records no sightings. |
| Own clock | `utc` fixes the instant and `t` the simulation time; the game's clock is `utc + (time − t)`. Nothing in a shot reads `Date.now()`. |
| Bounded input | Every parameter is validated against a range. An invalid shot, or a position where the brig cannot float, is refused with a message instead of being rendered somewhere else. |

`window.__maestrale.capture` has three calls. `step(seconds)` waits until the coast tile under the ship has loaded, starts the hull's wave response again from that sea, then advances the simulation in whole fixed steps without drawing. `settled()` resolves once the scene has loaded, its mesh and draw counts have stopped changing and two full-resolution frames have been drawn; it then stops drawing, so the screenshot shows exactly that frame. `state()` reads back the pose, the hull's heave, pitch and roll, the camera, clock, environment, preset, render size and scene counters, which the runner stores beside the picture.

Decisions:

- **One harness for both sides.** The base commit is rendered in its own worktree and Compose project, with the checkout's shot list, runner and Playwright configuration mounted over its own. A change to a framing can therefore never look like a change to the game.
- **Pairs are refused, not approximated.** Definitions, viewport and preset must be equal, and the read-back framing must agree to 10⁻⁶. A first trial showed why: stepping the ship before the coast tile had loaded put it on a different wave at Venice, moving the camera 6 cm and one mesh out of view. The check refused the pair and the hook was fixed to wait; the tolerance stayed. What the read-back does not cover (sail cloth phase, wake foam) is caught by rendering one commit twice: `review.sh HEAD` must report no change, and did find a second ordering fault in the runner that way.
- **Captures are kept per commit** under the git-ignored `frontend/lab-captures/review/<sha>/`, so several slices cut from one base share its BEFORE. Uncommitted work is labelled `<sha>-dirty` and never reused.
- **A base older than the hook** can frame only the island fixture. The run says so and pairs what it can.
- **Counters, not timings.** The report shows draw calls, active meshes, meshes, materials and textures on both sides. The run uses software GL, so it records no frame time.

## Scope of the first lab region

- A small piece of the Mediterranean: open water, a stretch of wild limestone coast with a beach and pines (preferred reference: `concept-art/wild-shore-refined.webp`), a few islets and rocks. Only charted land appears on the horizon.
- Sail freely, approach the shore without sailing onto land, and see your ship on a minimap and a full chart.
- Trade at Velastra and Torre Grigia, fish on two charted grounds or take the [pirate bounty](pve.md). Right-click or tap an NPC for [ship orders](piracy.md). The [local rules](economy.md#lab-test-fixed-prices-and-fishing) read the simulated ship and clock.
- Open [contracts](gameplay-demo.md#ships-contracts) with **J** or in a tavern. The [event draw](gameplay-demo.md#replaying-a-regional-draw) rotates at midnight UTC. The diagnostics panel gives the replay parameter. Use `?events=fixture` for a fixed rehearsal or `?fishing=fixture` to hold just the fishing marks.
- Small compared with the final world, but built so the world can grow: data-driven regions, chunked terrain and streamed assets. Adding regions must not change per-frame cost near the player.

## Packages

All frontend code lives in `frontend/`, an npm workspace. The app composes packages only through the interfaces in `@aos/contracts`.

| Package | Path | Owns | Must not |
| --- | --- | --- | --- |
| `@aos/contracts` | `frontend/packages/contracts` | Shared types, unit and angle conventions, small pure helpers | Contain runtime Babylon code |
| `@aos/sailing-model` | `frontend/packages/sailing-model` | Portable horizontal sailing model, fixed-step simulator, apparent wind and [offline PHP checks](../tools/sailing/check-parity.mjs) | Import Babylon, the DOM or wave visuals |
| `@aos/ocean` | `frontend/packages/ocean` | Sky, sun/moon, fog, lighting, post-processing look, ocean surface shader, CPU wave sampler, foam, wakes, cosmetic buoyancy | Change horizontal speed, position or grounding |
| `@aos/ships` | `frontend/packages/ships` | Ship loading (GLB), materials, LOD, sail/rig animation, lanterns, flag | Simulate movement |
| `@aos/world` | `frontend/packages/world` | Region data loading, chunked terrain, coastline, rocks, vegetation, landmarks, `WorldQuery`, chart data, shore elevation texture | Read the camera every frame for anything heavier than chunk selection |
| `@aos/ui` | `frontend/packages/ui` | Vue HUD components shared with the future game: compass, chart canvas | Know about Babylon |
| `@aos/audio` | `frontend/packages/audio` | Sailing ambience: recorded CC0 loops (sea, wind, bow wash, surf) and one-shots (creaks, canvas, gulls, thunder) driven by conditions, synthesised fallback, master/ambient/effects volumes and mute; the sound manifest (`sounds.ts`) | Import Babylon or Vue; hardcode asset URLs (the app passes them); ship audio files without provenance |
| `@aos/wildlife` | `frontend/packages/wildlife` | Deterministic encounter schedule and habitat rules | Import Babylon or the DOM |
| `@aos/wildlife-view` | `frontend/packages/wildlife-view` | Render local animals and feeding cues | Award catches or change navigation |
| `@aos/trade-lab` | `frontend/packages/trade-lab` | Lab-only trading and fishing rules: fixed integer prices, purse, hold by mass, docking, cast and haul, shipyard purchases, guide progress, pirate encounters and rewards, the untrusted localStorage save and the in-browser lab authority ([decision 2026-12-09](decisions.md#2026-12-09--lab-test-of-buying-selling-and-fishing)) | Import Babylon or the DOM; stand in for the backend economy (stock, price curve, ledger, idempotency) |
| `@aos/game-api` | `frontend/packages/game-api` | Typed same-origin client for the backend's account and captain endpoints (`/api/v1/auth/*`, `/api/v1/me`, `/api/v1/captain`): JSON bodies with `Content-Type: application/json`, the shared error shape, 401 → session-expired event, `Retry-After`, timeouts and runtime validation of every response | Import Vue, Babylon, the DOM or another `@aos` package; hold game rules or state |
| `@aos/ocean-lab` | `frontend/apps/ocean-lab` | Composition root, camera rig, input, autopilot, ambient NPC traffic, diagnostics, HUD layout | Contain package internals |

Data lives outside code: `shared/data/ships/*.json` (hull tuning), `shared/data/world/<region>/` (region definition). Blender sources live in `assets/blender/`; exported runtime assets go to `frontend/apps/ocean-lab/public/assets/`.

![Package and ownership map](diagrams/package-map.svg)

*The original package diagram covers the sailing core. The table includes the subsequent wildlife and trading packages.*

<details><summary>Mermaid source</summary>

```mermaid
flowchart TD
  app["@aos/ocean-lab (app)"]
  subgraph packages
    ui["@aos/ui"]
    audio["@aos/audio"]
    ships["@aos/ships"]
    world["@aos/world"]
    ocean["@aos/ocean"]
    sm["@aos/sailing-model"]
  end
  contracts["@aos/contracts"]
  app --> ui & audio & ships & world & ocean & sm & contracts
  ui & audio & ships & world & ocean & sm --> contracts
  data[("shared/data")] -.-> sm & ocean & world
  blender[("assets/blender")] -. "build.py: GLB, ship specs" .-> ships
  php["Future PHP backend (not scaffolded)"]
  sm -. "port and parity fixtures" .-> php
  data -.-> php
```

</details>

## Online mode

One code base builds two games. The mode is fixed at build time:

| Command | Mode | Used by |
| --- | --- | --- |
| `npm run build` | online (`vite build --mode online`) | the hosting controller, which runs exactly this ([deployment](deployment.md#how-a-release-goes-live)) |
| `npm run build:demo` | demo | GitHub Pages, the CI journeys, `make lab-preview` |
| `npm run dev:lab`, `make lab-up` | demo | everyday lab work, no backend needed |
| `npm run dev:online`, `make lab-online` | online | sign-in work against the local backend |

A bare `vite build` refuses to run, so the host can never ship the demo by accident. `index.html` carries `<meta name="aos-build-mode">`. `tests/o2switch/site-build.php` requires `online` in the release, and `pages.yml` requires `demo` and fails if the published files mention `/api/v1` or `/api/health`. `src/mode.ts` keeps every online-only `import()` behind an inline `import.meta.env.MODE` test, so the demo bundle contains no account or API code. A test on `ONLINE` imported from another module is not folded before chunks are planned and would ship the online chunk.

**Demo.** Starts the Mediterranean game at once and never calls a backend. A solo voyage (position, purse, hold and local market stock) saves in `localStorage`.

**Online.** Before the world loads, the game asks `GET /api/v1/auth/session` (public, always 200). `{"authenticated": true, "user": {...}}` goes straight into the game. `{"authenticated": false}` opens the front door. Anything else (5xx, 404, network error, timeout, malformed JSON) shows **Harbour closed** and retries after 2, 4, 8 ... up to 60 seconds, with a Try again button. The online build never falls back to the demo or its save. The decision is `bootScreen` in `src/account/bootDecision.ts`.

**Guest play.** The session answer also carries `guestPlay`, the administrator's switch (**Admin → Settings**); a missing or non-`true` value keeps it closed, and a failed session check is Harbour closed, never a guest voyage. When open, the front door offers **Sail as a guest** with "Nothing is saved when you leave."; when closed it says "Guest voyages are closed for now. Register or sign in to sail." A guest trades on the local quay markets (`PortMarket`'s solo branch) with a page-only store (`src/atlas/soloStore.ts`): nothing goes to `localStorage`, no market or captain request is made, and nothing is imported into an account later. Its ship sails the shared sea with a server guest identity (`POST /api/v1/auth/guest`, [guests](movement-sync.md#guests)); if the server refuses one, the voyage sails solo. A band above the HUD stays visible without covering any control: "Guest voyage — nothing is saved when you leave. Register to keep your captain and cargo.", with **Register** and **Sign in** links marked "(ends this voyage)" that open the front door on that form (`?door=register`, `?door=sign-in`). A reload returns to the front door. The game receives `account.identity` (`{ kind: 'captain', userId, displayName }` or `{ kind: 'guest', label }`, `src/gameBoot.ts`); `label` is null for a guest sailing solo.

The front door (`src/account/FrontDoor.vue`) signs in, creates an account, requests a password reset and resends the confirmation email through `@aos/game-api`. Registration ends at "check your inbox": the backend answers 202 whether or not the address has an account. Backend error codes become plain sentences in `src/account/messages.ts`; `invalid_input` field errors appear under their fields. The email links open the server-rendered account pages.

In the game, the conditions panel shows the captain's name, **Account**, **Admin** for administrators (both open in a new tab so the voyage stays open) and **Sign out**, which logs out and reloads into the front door (`src/account/CaptainMenu.vue`). The session store (`src/account/session.ts`) checks `auth/session` again when the tab becomes visible (at most once a minute) and every five minutes. If the session has ended, or a quay-market request gets 401 (`PortMarket` dispatches `aos:unauthorized`), a dialog asks the captain to sign in again over the running scene. Signing in as a different captain reloads the page.

**Captain.** A signed-in captain sails the shared sea (`?mp=1` behaviour) and trades on the shared quay markets (`/api/v1/markets/{port}`). The server creates the captain row on the first market call with a default look, so the Mediterranean game has no commission step. Nothing of the captain is cached in the browser: purse and hold come from each market answer, position from the movement service. Signing in or out clears any `aos.online.captain.v1.*` and `aos.online.voyage.v1.*` keys the island lab's retired online client left behind.

**Removed.** The island lab's online client (`ServerTradeAuthority`, `captainBoot.ts`, `captainCache.ts`, `CommissionScreen.vue`, `onlineTrade.ts`, the `X-Rules-Version` header and its build-time hash) was removed with the island economy endpoints it called ([decision](decisions.md#2026-12-13--server-owned-captain-and-interim-berth)). Only `src/account/forgetCaptains.ts` remains, to clear the caches it left in browsers. The lab's offline trade, the `TradeAuthority` seam in `@aos/trade-lab` and the Mediterranean game's account code are unchanged.


### Local development

`make lab-online` starts the database, Symfony and Mailpit, then recreates the lab with `LAB_MODE=online`. The Vite dev server proxies `/api`, `/ui/` and the account pages (`/login`, `/register`, `/account`, `/admin` and the email-link pages) to `API_PROXY_TARGET` (`http://php:80` in Docker), so the session cookie is same-origin. `changeOrigin` stays false: Symfony sees the dev origin as `Host`, so `ApiRequestGuard`'s same-origin check passes without loosening it. Confirmation emails arrive in Mailpit (`http://127.0.0.1:8602`). `make down` returns the lab to the demo, because `make lab-up` never recreates a running lab.

Without Docker: run the backend somewhere, then `API_PROXY_TARGET=http://127.0.0.1:8600 npm run dev:online` in `frontend/`.

`make journeys-online` runs the Playwright `online` project (`e2e/online.spec.ts`) against that stack after clearing the rate-limiter cache: the front door; registration, the Mailpit confirmation and sign-in into the Mediterranean game, joining the shared sea, buying grain at the Venice quay (purse and hold checked against `GET /api/v1/markets/{port}`), reloading and signing out; Harbour closed and recovery; a guest voyage (warning, the shared sea, a solo purchase, no `aos.*` or `maestrale.*` storage and no API call beyond the guest identity and movement, reload back to the front door, the Register link); the closed-guests front door (`guestPlay` set with `page.route`); and a captain and a guest in two browsers reading each other's nameplates. It is not part of `all` or CI yet.

## Conventions

Defined in [`frontend/packages/contracts/src/model.ts`](../frontend/packages/contracts/src/model.ts):

- Metres, seconds, radians. Knots and nautical miles are display-only.
- +x east, +z north, +y up. Headings clockwise from north. Wind direction is where the wind comes from.
- Ship-local axes: +x starboard, +y up, +z bow; design waterline at y = 0.
- glTF exports: metres, +Y up, ship bow along glTF +Z, origin at the waterline amidships.
- Hull support, draft, contact and depth-dependent wave equations are documented in [ship physics](ship-physics.md).
- Rendered pose = logical horizontal motion + cosmetic heave, pitch, roll and a bounded yaw offset. Visual quality never changes speed, grounding or position.
- Keep `scene.lights.length <= 4` in every 3D scene; dynamically loaded ships, visitors and landmarks must not add Babylon `Light` instances (see [Scene light budget](#scene-light-budget)).

## One frame and one fixed step

![One frame and one fixed step](diagrams/frame-and-step.svg)

*Whole 1/30 s physics ticks above the boundary; cosmetic work once per render frame below it; HUD and audio at 10 Hz.*

<details><summary>Mermaid source</summary>

```mermaid
flowchart TD
  F["Render frame: dt clamped to 0–0.1 s"] --> A["advanceTicks: accumulator capped at 10 ticks"]
  subgraph fixed["Fixed step, 1/30 s"]
    A --> H["Helm or TackPlanner"] --> W["Wind: effectiveWind in gameplay mode, else steady"]
    W --> S["stepShip: polar, sail fill, mass, shoal, irons floor"] --> T["terrainContact"]
    T --> N["traffic.step and resolveFleet"]
    N -- "accumulator ≥ 1/30 s" --> H
  end
  N -- "prev, curr, alpha" --> I["sim.current(alpha)"]
  subgraph frame["Per render frame"]
    I --> B["buoyancy.step"] --> P["applyPose and camera"] --> R["updateRig: cloth"]
    R --> U["traffic, environment, ocean, world update"] --> SR["scene.render"]
  end
  SR -- "every 100 ms" --> HUD["refreshHud and audio.update"]
```

</details>

## Water under the hull and at the horizon

The twelve incident bands use the directions and wavelengths in `shared/data/ocean/spectrum.json`. Wind-sea and swell each get a period envelope. The eight wind waves span 6.4–43 m and steer with the wind across a 76-degree spread. Their second harmonic steepens the forward face. Two broader moving groups curve the four crossing swells.

The [wave table](../shared/data/ocean/weather.json) sets open-water significant height, peak period, wind-wave fraction and breaking at the lower boundary of each Beaufort force from 0 to 12. Interpolate linearly in the [sustained sailing wind](wind-physics.md#sailing-wind-floor) and hold the final row above Force 12. Sky, visibility, prevailing swell direction and passage penalties still follow the forecast preset. A change of force redistributes energy among the fixed wavelengths. The long waves carry more energy as the period grows, and the wind train rolls off below 5 m plus 1.65 times significant height. Short gusts move surface detail, cloth and spray without restarting the waves.

The compass reports weather wind. The sails and sea share a 4 m/s floor, so even a zero reading gives a Force 3 sailing breeze and 0.79 m of background sea. At 8, 18 and 35 kn observed, the open-water targets are 1.96, 3.70 and 6.11 m. The 25 m/s live wind cap reaches Force 10. The numerical ocean tests also exercise Force 11 and 12. The curve is tuned for gameplay. Shelter, depth and the shared compression limit still apply to the surface under each hull.

The grid follows the hull in fixed square rings. Previously a second dense patch followed the camera. Orbiting stretched the cells between the two patches and changed the wave bands contributing to a crest, so white lines could move even on a paused sea. The grid now rebuilds only on a quality change. The dense centre covers the hull, fishing floats and nearby chase view. Intermediate cells preserve long swell through 440 m. The camera still determines how many metres a pixel covers.

Startup compiles only the selected water preset. During a quality change, the current sea keeps drawing while Babylon prepares the requested program on a material with no textures or mesh. Only the latest request can replace the grid, wake settings and lighting. The High mirror and shadow map live only while High is active. The [WebGL probe](../frontend/packages/ocean/tests/webgl.js) checks for one water draw per frame during the switch and verifies the new grid spacing.

The CPU inverse and the vertex shader fade each fundamental between 0.65 and 1.55 radians per local edge or projected pixel, whichever footprint is larger. The wind waves’ second harmonic fades independently between 0.55 and 1.35 radians at twice the fundamental frequency. Each frame folds the grid origin and the clock epoch into the spectrum before the GPU upload. Triangle interpolation and texture-only capillaries are cosmetic. The CPU caches the quadratic spline coefficients for 32 recently visited phase-atlas cells (9 KiB for four swells). It uses the horizontal Jacobian to solve for each probe's undisplaced position, then reads height and normal in that same pass. Every inverse iteration uses the filtered spectrum. Shoaling and refraction share a horizontal compression limit of 0.85 even if every local gradient aligns. The optional normal comes in a borrowed result, valid until the sampler's next full `sample()` call. A 3.3 m capillary tile and a cross-drifting 19.7 m chop tile supply the smaller optical facets. Mipmaps filter them by projected footprint.

The horizontal Jacobian marks a crest that is squeezing water into a small area. The front sheds a narrow broken rim above a broader band of aerated water. In rough weather, only steep, locally folding sections get extra foam. Overcast light mutes the green on wave backs while thin nearby tips still transmit light. Spent foam follows a past crest passage at 1.65 seconds on Medium and two passages at 1.65 and 3.9 seconds on High. The two High foam samples use a 3.23 m tile and a rotated 6.46 m tile. The drift wraps every two fine tiles to keep both scales continuous. Overlapping wash and breakers approach white gradually so bubble walls stay visible. A second band trails each spilling shore breaker. Unresolved slope variance feeds whitecaps around the ship. As the view becomes more oblique, the detailed foam, surf and bubble shading blend into the coarse result before the shader skips the texture lookup.

At full zoom the 650 m camera can see past the grid’s 440 m band of intermediate cells. Using only interpolated swell height to colour the water exposed the rectangular boundary where the grid stops resolving that swell. From 82 to 380 m of eye distance the fragment shader gradually transfers deep-water colour and reflected light to two crossing samples of the same wind texture. The whitecap blend runs from 65 to 270 m to cover the loss of small geometric crests. The 154 m and 391 m tiles travel at separate speeds proportional to the square root of their wavelengths. Each wraps independently and stops drifting under reduced motion. The broad wind field bends both patterns at fixed world coordinates. Shallows keep their depth tint. The mesh, wave sampling and hull support use the same spectrum at every zoom.

The far-zoom sea journey compares one second of motion in two open-water strips on opposite sides of the former boundary. For a visual check, set Medium, Breeze, 13 kn from 244°, heading 250°, orbit 78°, zoom 1, time 100 s and hour 15. Repeat at hour 22 and zoom 0.82. Look for uninterrupted surface detail between the ship and the haze, with scattered whitecaps in place of straight bands.

Medium and High launch droplets at fixed sites in world space. Each samples the same wave spectrum at its release time, including local depth, slope and crest compression. Small splashes begin in a breeze. Stronger wind carries spray farther downwind. Airborne drops follow a gravity arc and the next wave can hide them. Reduced motion holds wind-driven texture drift and disables airborne spray. Sea state and visibility continue to blend on lab time. The lab waits for the water material to bind before showing the canvas and starting the simulation clock. [Measured water-draw costs by preset](provenance/ocean.md#production-timings-for-this-round)

### Close sailing view and wave response, 13 December 2026

The chase camera starts about 7.3 m above mean water and smoothly rejoins the navigation camera at zoom 0.32. A lower eye reveals the slope between a trough and the next crest. High keeps more wind waves beside the ship by growing the grid interval at 8.5% of distance beyond the 34 m core until it reaches 7.75 m. The fixed grid has 16,569 vertices on Low, 18,273 on Medium and 27,733 on High. The earlier frame timings below predate this change.

On Medium and High, wheel and pinch gestures continue from close chase into a 1–5× optical deck view. The camera keeps its 38 m radius, aims towards the helm, lowers towards the beam and narrows its field of view. Returning to chase restores the sailing lens. The sea grid follows the hull and the terrain selection cache keeps at least the 0.8-radian sailing view, so zooming out in the same position retains the coast. Low and tracked encounters keep their regular framing. The control API still uses zoom 0–1 and reports the extra magnification in `camera().deckMagnification`.

### When the camera turns with the ship, 13 December 2026

In the Mediterranean game the camera turns with the ship only under the manual helm at sailing distance: keys, touch helm or rudder, with no waypoint or autopilot course, and the camera closer than `OVERVIEW_DISTANCE_M`. While the pilot sails to a waypoint, or once the view is zoomed out, the camera keeps its yaw. It still follows the ship's position, and the captain can still drag to orbit. `cameraFollowsHeading` in [the camera rig](../frontend/apps/ocean-lab/src/cameraRig.ts) makes the decision, and `atlas/sailing.ts` applies it each frame.

`OVERVIEW_DISTANCE_M` is about 94 m, the camera distance at zoom 0.32 where the low chase band ends. This is a tuning default. The game opens at zoom 0.19, about 65 m. Taking the helm back resumes heading follow with the existing smoothing: a 0.75 s time constant, or 2.5 s under reduced motion. Handing the helm to the pilot, or zooming out, holds the yaw the camera has at that moment, so the view never jumps. The island lab (`lab.ts`) leaves `followHeading` on, so its camera works as before. [The camera journey](../frontend/e2e/journeys-camera.spec.ts) drives a waypoint turn, a close manual turn and a zoomed-out manual turn in the game.

To check the grid, pause at x −1210 m, z −2760 m, heading 0°, zoom 0.5, hour 15 and time 120 s. Use Medium, Breeze and 13 kn from 244°, with the sails furled and wind lines off. Sweep the orbit from 107° to 130°, watching the foam on the right of the ship. Sun glints change with the view. Each breaking crest should stay attached to the same wave.

The [19.7 m chop tile](../frontend/packages/ocean/src/windVisuals.ts) travels at about 2.21 m/s, the deep-water phase speed of its middle wavelength (19.7 m divided by 6.3 cycles). This lets the long swells overtake the ripples even in a storm. The longer packets gently bend the chop and shelter the lee of each wave. A broad gleam and finer points of light share a soft highlight limit. Light passing through a compressed shoulder colours short sections of the crest. The foam follows groups of different lengths, with gaps where the smaller waves cross.

The [shore shader](../frontend/packages/ocean/src/shoreWater.ts) uses the chart depth to reveal pale sand and darker rock shelves. High adds mottled light on the bed and uses wind direction against the local bed slope to vary exposure. Inside 3 m depth, the open-water breakers hand over to a spilling front and a later patch of draining wash. In Calm, gaps in that wash leave most of the waterline visible. At Velastra, compare Calm and Breeze from (82, 131) looking back at the beach, heading 100°, orbit 86°, zoom 0.235 at 14:15.

The main opaque draw order is player, other opaque geometry, sky, then sea. The terrain colour pass drops rock deeper than the existing 4 m terrain cutoff. Depth from the ships, town and islands keeps covered pixels out of the expensive water pass. The sky has depth writes off and precedes the water because the outer grid reaches beyond the dome. The depth chart, navigation and buoyancy still use the full bed.

### Breeze sea structure and the soft horizon, 16 December 2026

A sailing breeze used to read as one even texture to a hard horizon line. The water shader now takes two weights in the `seaLook` uniform. [`seaLook()`](../frontend/packages/ocean/src/seaLook.ts) computes them on the CPU once a frame from the blended weather, and the thresholds live in `shared/data/ocean/sea-look.json`. Every new shader term multiplies one of the two weights. Where a weight is zero the shader computes what it did before.

| Weight | Value | Zero when |
| --- | --- | --- |
| `seaLook.x`, breeze | daylight × rise over breaking 0.05–0.14 × fall over breaking 0.36–0.52 | night, a flat calm, rough sea and storm |
| `seaLook.y`, clear air | daylight × (1 − rise over overcast 0.30–0.62) | night and a closed sky |

Breeze at 13 kn has a breaking factor of 0.22 and gets the full weight. Calm at 9 kn (0.04), Rough at 24 kn (0.60) and Storm get none. All numbers below are tuning defaults.

The breeze weight changes these existing terms:

- **Broad faces.** Beyond the dense grid the 391 m swell sample gains slope (0.39 to 0.69) and the unresolved chop loses a quarter of its weight. The same sample's crest channel adds 0.60 to the facet that drives the distant light and dark, and the fixed air patches lose weight there (0.67 to 0.27). The gust shade already darkens those patches, so the light now travels with the swell.
- **Calm and riffle.** Ripple strength outside a gust falls by 30%. Inside a gust it gains 0.55 and the gust shade deepens from 26% to 32%. The patches move downwind with the existing gust field.
- **Sun path.** The glint brightens on the lit side of a swell facet and dims on its back, between 0.56 and 1.27 times, so the path breaks into bands without losing light overall. Aerated wake water dims the glint by up to 80%, which keeps a wake readable inside the path.
- **Whitecap families.** The distant whitecaps and the resolved breakers gain up to ten times where the existing family field exceeds 0.62–0.74, the top fifth of the sea. A texture replay at breaking 0.22 puts foam stronger than 0.25 on 1.4% of open water, up from 0.02%. Foam stronger than 0.1 covers 2.8%, up from 1.2%. The rest stays unbroken.
- **Low sun.** The existing light through compressed crests gains up to four times with the low-sun signal while the sun is visible. A steep sea already had this light. A breeze swell now shows it too.

The clear-air weight scales a copy of the land's aerial veil: the same four distance bands as the terrain shader, times 0.85. It replaces 18% of the water colour with horizon air at 1,650 m, 31% at 3,000 m and 62% at 9,000 m. The veil multiplies the transmission that the weather haze already uses. Under Breeze visibility the combined haze at 5,100 m rises from 0.32 to 0.68. The bands and the scale are data in the same JSON file. The shader function and the CPU function `seaVeil()` are generated from them, and a test compares the two.

**Cost.** Medium evaluates the veil per vertex and folds it into the haze it already interpolated. High and Low carry one more varying. No preset gains a texture lookup, a draw or a pass. The fragment terms reuse samples the shader already took. The set of pixels with any foam signal, which decides Medium's early return, does not change: 20.8% of open water in the same texture replay. The stricter set that reads the foam detail texture grows from 10.8% to 11.7%. Frame time on a real GPU has not been measured for this change. [Review numbers and whitecap coverage](provenance/ocean.md#breeze-sea-structure-and-the-soft-horizon-16-december-2026)

**To check.** Run the [visual review](#visual-review) for `sea-breeze-far`, `tyrrhenian`, `sea-far`, `sea-sunset`, `sea-storm` and `sea-night` on Medium and High. In the first two, look for light and dark faces out to the haze, whitecaps in groups and a horizon that pales into the sky. In the two sunset shots the path should break into bands and the wake should cross it. The storm and night pairs should not differ from the previous commit. By hand, use the far-zoom pose above (Medium, Breeze, 13 kn from 244°, heading 250°, orbit 78°, zoom 1, hour 15). `seaLook.test.ts` covers the weights for each preset, their bounds, the veil's range and the agreement between the shader and CPU veil.

### Cloud shadows and sheltered whitecaps, 17 December 2026

Two changes to the daytime sea and coast. All numbers are tuning defaults in `shared/data/ocean/cloud-shadow.json` and `shared/data/ocean/sea-look.json`.

**Cloud shadows.** The clouds of the painted deck now shade the sea and the hills below them, and the shadows drift with the clouds.

- **Source.** The sky atlas is a view of the deck from below. Read as a shadow, it stretches every distant cloud into a ray that points away from the ship. `art/bake_cloud_shadow.py` therefore lays the same deck out flat: `cloud-shadow.webp` holds the atlas opacity over one repeating tile, 128 texels for 4,129 m, softened by 70 m. [How well the tile matches the dome](provenance/ocean.md#cloud-shadows-and-sheltered-whitecaps-17-december-2026)
- **Geometry.** [`cloudShadow.ts`](../frontend/packages/ocean/src/cloudShadow.ts) holds the lookup as GLSL and as plain functions. A point on the ground is shaded by the deck point that lies toward the sun from it, by the sun's slope times the height of the deck above that ground. A hillside 600 m up is therefore shaded nearer its cloud than the sea below. The lookup then subtracts the dome's drift (`CloudDrift`), so a shadow moves at the speed and heading of the cloud that throws it. The dome's two views of the drift differ by whole tiles, which the repeating texture reads alike, so one lookup is enough even while the dome cross-fades.
- **Strength.** Daylight × the sun's height (the sine of its elevation rising from 0.12 to 0.32) × the open sky (overcast falling from 0.6 to 0.2). Breeze and Calm get full strength, Rough about a third, Storm none. At night, at a low sun and under a closed deck the strength is exactly zero and the shaders skip the lookup.
- **Edges.** Shade begins and is complete at the two densities between which the dome draws a cloud's edge for the current cover, with a small offset. More cover shades more sea.
- **What a full shadow removes.** On the sea: 70% of the sun's glitter and of the light through the crests, about a quarter of the water's own colour (× 0.70, 0.75, 0.82), 12% of the reflected sky and 20% of the foam light. The reflected clouds stay. On land: the ground keeps × 0.66, 0.72, 0.82 where a ridge has not shaded it already, and tree crowns lose 30%.
- **Range.** No shadow falls within 300 m of the ship, and the shadows reach full strength 750 m off. They fade out again between 6 and 12 km from the ship, before the deck's own horizon and before the repeat of the tile shows.

| Preset | Sea | Hill ground | Trees |
| --- | --- | --- | --- |
| Low | none | none | none |
| Medium | one lookup a vertex | one lookup a vertex | one lookup a vertex |
| High | one lookup a pixel | one lookup a pixel | one lookup a vertex |

The cost is one more texture (128 × 128, 5.5 kB on disk) and the lookups in the table. No preset gains a draw call or a pass. Frame time on a real GPU has not been measured for this change.

Limits, by design or for later:

- Ships, towns and the island fixture's land (`packages/world`) are not shaded. A ship on shaded water would stay sunlit and the close views would lose their sun glitter, so the water within 300 m of the ship stays in the sun with it: a shadow that drifts over the ship opens round it. Set `range.clearFromDeck` and `range.clearToDeck` to zero once ships take the shade. A town or a quay further off can still stand sunlit on a shaded hill.
- The shadows are anchored on the ship like the painted sky. They cross the sea with the wind aloft, but the ship does not sail through them by its own speed.
- A session starts with the deck undrifted and the ship under the clear zenith of the atlas, so at a high sun the nearest shadows then lie about a kilometre off. They close in as the deck drifts.
- One cloud pattern repeats every 4.1 km, as it does in the sky.

**Sheltered whitecaps.** The breeze look raised whitecap families everywhere, including lagoons and harbour bays. The gain of the families now scales with the sea room, `seaRoomAt()` in [`seaLook.ts`](../frontend/packages/ocean/src/seaLook.ts): the coastal shelter value rising from 0.55 to 0.95 times the charted depth rising from 25 to 60 m. Both are values the vertex shader already has (the shelter from the phase texture, the depth from the shore tile), so no lookup is added. The Venice lagoon is charted 19–46 m deep and the bay of Dubrovnik 14–37 m, and both lose the grouped caps. Water outside the shore tile reads 80 m and keeps them, as does deep water off a steep coast. The plain crests of the breeze remain everywhere.

In a breeze a whitecap is also torn by the foam detail the shader already samples: pockets and filaments open holes in it, so it reads as broken foam and not as a chalk stroke. The foam detail texture is still read twice.

**To check.** Run the [visual review](#visual-review) for `venice-overview-far`, `dubrovnik-approach`, `hills`, `headland`, `amalfi-hills`, `sea-breeze-far`, `tyrrhenian`, `sea-storm` and `sea-night` on Medium and High. The lagoon and the bay should be free of white dashes, the open-sea caps should be lacy, and soft shade should lie on parts of the hills and of the distant sea. The storm and night pairs should not differ from the previous commit. The close ship views should keep their sun glitter beside the hull. The review stills let the deck drift for only 5–10 s. To see a shadow drift up to the ship and open round it, open the lab at `paused=1&t=100&sea=breeze&windFrom=315&windKn=13&sails=full&zoom=0.72&orbit=10&hour=14&heading=250&quality=high&hud=0` and compare stills after `control.step(10)` and `control.step(150)`. `cloudShadow.test.ts` covers the geometry against `cloudDrift.ts`, the strength for each preset, the clear water round the ship and the far range, and the number of lookups on each preset. `seaLook.test.ts` covers the sea room.

### Wake, light and spray

The live waterline and stern spray use a smooth speed response. The stern history adds a narrow trail at rowing speeds. The extra strength fades out at 3.37 m/s. Each blade leaves thin patches of foam aligned with its last 0.1 s of travel. Their axes stay fixed in world space while the foam spreads and fades. The surface and airborne drops share the same day and night tint. The first 0.12 m/s produces no trail. The response saturates at 5.12 m/s. A narrow hull leaves less aerated water. Two bands of stern foam spread with distance travelled, outlasting the initial froth behind the rudder. Entrained bubbles linger underwater after the white foam dissipates. The stored heading and curvature keep the old wake in place during a turn.

The [waterline fit](../frontend/packages/ocean/src/wakeGeometry.ts) follows the shipyard sections from the bilge to the flare of the bow and stern. The shader transforms each nearby water point into the pitched and rolled frame of the hull. A lifting bow sheds its foam and a buried shoulder throws a wider fan. Behind the rudder, two ridges converge around a darker channel. The turn rate strengthens wash on opposite sides at bow and stern. Wake spacing follows the distance the centre of the ship actually travelled, including the demo's slower passage through a tight turn.

When ships pass close, each shared mask cell retains the two nearest hulls in one byte. Each water pixel compares their distances in the live ship frames and shades the closer one. Merchants supply the same interpolated position to the wake recorder and the ship renderer. Horizontal contact rules still use the simulation tick. The hull casts a short soft shade away from the light. Wet oak retains a sheen as it rises out of the sea.

On Medium and High, water rises at the player's bow and along the first stretch of each diverging arm. The vertex pass applies this displacement after sampling the incident sea. The height is a fraction of the velocity head, capped at 6% of beam and 0.48 m. Local depth, direction of the incoming slope and grid spacing limit the effect. This keeps the hull from lifting itself on its own wake. Pressure and foam continue along the saved track. The player bow samples vertical water rise over 0.12 s at a fixed point. Add through-water speed times forward surface slope and subtract the stem’s vertical velocity to estimate the closing speed. Immersion gates the result. Fast entries spread the sheets along the shoulders. A deeply buried stem sustains spray only while the water is rising relative to the bow. At the waterline, the hull cross-section and local immersion guide a broken collar of foam aft on each side. This keeps the map travel multiplier out of the impact and lets a steep front strike a stopped hull. Each vessel retains one second of bow and stern elevations, impact and speed at 16 Hz in the boat frame. Short sheets connect the jet to the stem as mist and fine drops separate. Launch history resets after a relocation, rewind, long frame gap or reduced motion. Bow and stern share one draw per active boat.

| Current spray budget in quads | Low | Medium | High |
| --- | ---: | ---: | ---: |
| Shared breaking crests | 0 | 320 | 960 |
| Bow and stern per boat | 0 | 160 | 384 |
| Bow and stern across the fleet | 0 | 800 | 1,920 |

Bow spray follows the live shoulders. Each jet stretches and tilts the foam pattern differently. Threads of water separate into windblown drops, and spray from a breaking crest fades to mist near the eye. A rising wave can strike a stopped bow without also throwing water off the stern. Changing pose while paused clears both the wake and the airborne drops. The GPU reuses fixed buffers and the spray draws share the existing foam texture.

The [rain shader](../frontend/packages/ocean/src/particles.ts) shortens and softens drops in drizzle. It bounds their projected length under both the normal and magnified deck lens. This keeps a drop near the camera from cutting a long bright stroke across the horizon.

On Medium and High, the same sampled wave slope and rise can lift the existing bow-wash sound by up to 18%. The effect fades when the stem lifts clear, with the same immersion limits as the foam. The audio gain follows a 0.2 s time constant. The bow wash is silent at rest. Low, reduced motion and a paused lab retain the ordinary speed-based mix. Hiding the tab mutes the master output.

The CPU grid follows the player before each buoyancy calculation, including long manual advances that run between draws. Repositioning the ship clears the old camera heave, cloth trim and wet-timber marks. Replacing the sea while paused refits all floating hulls and resets airborne spray. Continuous forecast changes and ordinary camera moves retain the motion history.

High uses two offscreen passes. A 1024 × 1024 directional shadow map follows the player and fades from 48 to 85 m from the ship. A 512 × 288 planar reflection includes the player, terrain, town, lamps and quay cloth, with all terrain and building levels eligible to keep the shore reflected during a change of detail. Local facets distort that image and it fades from 230 to 430 m from the eye. Traffic and vegetation use the cheaper lighting path. Leaving High disposes both targets. The earlier hardware timings below predate these changes.

The water shader limits long-wave colour variation in gentle seas and reserves strong transmitted light for breaking crests. Fixed patches of sediment soften shallow-water contours. The optical tint and the lapping fringe leave chart depths intact. High filters the reflected waterfront and softens hull shadows. Medium uses local water colour to darken the sky reflection at banks and hulls. Low retains more contrast from the existing fine ripple samples. Sun glitter compresses in intensity before tinting to preserve the colour of the highlight.

### Light, weather and the coastline

At sunrise and sunset, each disc and its path of reflected light follow its own altitude. Twilight and overcast drive the intensity of windows, deck lights and harbour beacons. The dome samples the existing cloud atlas towards the sun for shaded banks and bright edges. High adds finer billows and shafts of light. Medium turns the reflected sky gradient with individual water facets while retaining the broad cloud reflection from the vertices.

While sailing, the rig, wake spray and small waves follow the interpolated visual wind. Wind textures turn about the ship to keep the water under the hull continuous even several kilometres from chart zero. The existing 14-second forecast blend can be interrupted. Paused weather edits still apply immediately for controlled comparisons. Navigation continues to use the selected weather revision and its existing gust policy.

The sail shape follows changes in fill over a 0.42 s time constant. Reefing eases the topgallants and outer jib into their authored furled positions over a 0.85 s time constant while the remaining sails gather halfway. This uses the existing rig joints and leaves reefed drive at 60%. Fold shading follows the cloth motion. The watch scans the horizon and braces against pitch and roll, with less movement at the hands on the rig. The ports use wind-driven striped awnings, pennants, evening lights and, on Medium and High, smoke from the chimney caps. See [scenery construction and distance transitions](provenance/world.md#distance-transitions).

### Scene light budget

Every 3D scene must keep `scene.lights.length <= 4` (Babylon's default `maxSimultaneousLights`): the skylight, the sun/moon directional light, and at most two static local lights (the player's stern lanterns at sea, or two quay lamps in a walkable port at night).

- **Do not add Babylon `Light` objects (`PointLight`, `SpotLight`, etc.) for dynamically loaded or repeated entities** such as NPC/remote ships, moored vessels, landmarks, props or visitors.
- **Why:**
  1. At the end of every `LoadAssetContainerAsync`, Babylon's `glTFLoader` raises `mat.maxSimultaneousLights` across every material in `scene.materials` to `scene.lights.length`. Stepping past 4 changes `#define MAXLIGHTCOUNT` on every `StandardMaterial` and `PBRMaterial` in the scene (coastline terrain, foliage, town buildings, wildlife, player ship), missing the effect cache and forcing full WebGL shader recompilations.
  2. Creating a `PointLight` and then scoping it via `includedOnlyMeshes` first attaches it to all existing `scene.meshes` inside the `Light` constructor and then removes it with `_markSubMeshesAsLightDirty(true)` (`defines._areLightsDisposed = true`). Under `KHR_parallel_shader_compile`, Babylon refuses to hot-swap the previous effect when `_areLightsDisposed` is set, so every lit mesh blanks out for one or more frames while the new shaders compile (making the ship and entire coastline vanish and redraw).
- **Pattern to follow:** Evaluate fixed, non-shadow-casting local light pools analytically inside the entity's material plugin uniforms (as [`sternLanterns.ts`](../frontend/packages/ships/src/sternLanterns.ts) does for `traffic`, `captainAshore` and `shaderLanterns` hulls across `CanvasMaterial` and `CrewMaterial`), or use emissive geometry and the water shader's packed lamp positions. Covered by [`sternLanterns.test.ts`](../frontend/packages/ships/src/sternLanterns.test.ts).

### Earlier moving-frame measurements

On 12 December 2026 a production build ran in headless Windows Edge 159 on Intel UHD 0x9BC4 via ANGLE D3D11 at 1280 × 720, DPR 1. Each preset started on the same breeze course at full sail, with 17 kn wind, hour 17.6, zoom 0.15 and wind lines off. After warm-up, the lab recorded 1,200 moving frame intervals per preset.

| Preset | Duration | Median | p95 | p99 | Maximum |
|---|---:|---:|---:|---:|---:|
| Medium | 11.11 s | 9.5 ms | 11.5 ms | 12 ms | 12.5 ms |
| High | 15.35 s | 12.5 ms | 17 ms | 18.5 ms | 40.5 ms |

These short windows measure the whole render loop. They cannot isolate the cost of the new passes or predict sustained performance. An earlier 360-frame sample on High included a 167.9 ms frame while other checks were running.

The subsequent [sailcloth](provenance/ships.md#canvas-under-sail) and [offshore terrain](provenance/world.md) pass used the same route and settings. On High, a 1,200-frame window during checks had a 14 ms median and 19.5 ms p95 with two frames above 50 ms. A second window after the checks finished had a 14 ms median, 18.5 ms p95 and 29.5 ms maximum. The production build used the same 1280 × 720 Intel UHD setup.

### Water review, third pass

Medium uses one water program at every weather state and hour. The reflected cloud gradient takes over between 0.72 and 0.93 overcast. The pressure slope fades under diffuse daylight and returns as the sky darkens. Direct glints still use the per-pixel normal. The foreground keeps its capillary sample in a storm. The texture footprint sets its weight and the cloud cover narrows its visible range. The spilling front uses per-pixel crest compression and swirl at every hour. In rough and breaking seas, the foam texture brightens individual bubble walls on the near lip, fading them out as their projected footprint grows. Changing a quality preset still selects its own material configuration.

The outer edge of each pressure stamp feathers from alpha 0.004 to 0.08. Dense High whitecaps retain a layer of aerated water beneath softer pore walls. Crest and bow spray share the foam illumination. At night the lantern warms a little more of the stern wash. The foam texture takes its screen footprint from camera-relative position and local warp derivatives.

A Kelvin pressure stamp covers at least 2.7 texels in radius. The CPU skips alternate records when their centres are close, keeping the newest stamp, turns, and isolated records. Old, broad bubble plumes use the same test after their surface foam has disappeared. During the five-ship CPU fixture, median paint times on Low, Medium and High were 0.96, 1.32 and 1.09 ms. The corresponding p95s were 1.63, 2.01 and 1.38 ms. Each of three alternating runs measured 225 paints with texture submission disabled. The moving-route frame windows include the actual 576 KiB uploads.

The full transition probe advances calm to storm at 30 Hz, changes the storm hour through dusk and night, and returns to noon. On Windows Edge with parallel shader compilation enabled and on Chromium SwiftShader, the water drew exactly once in all 455 observed frames. Both runs used one water program and recorded zero new water links. The earlier implementation linked a second water program in the same weather change. [Run the transition probe](../.claude/skills/ocean-lab-verify/journeys/weather-transition.md)

A separate paused Intel capture straddled the former dusk switch at 18.895167 hours by ±0.0001 hours. In a 600 × 200 foreground sea crop, round two changed at least one 8-bit channel by eight levels in 29,706 of 120,000 pixels. The single-program surface changed zero pixels by eight levels. Its maximum change was one level. Repeating the same hour reproduced every pixel on both builds.

In the matched 1440 × 810 daytime storm, a 536 × 244 water-only foreground crop measured the Medium crest edges. For pixels where the pixel or its right or lower neighbour reached luminance 85/255, the 90th percentile of the larger one-pixel difference was 35 levels on main, 19 in round two and 50 here. Pixels at or above 150/255 covered 3.3%, 0.3% and 3.1% respectively. The same crop on High reduced the area below 25/255 from 21.9% in round two to 19.2% with the merged land and sky.

#### Paused and sailing costs

Windows Edge 158 used Intel UHD Graphics 0x9BC4 through ANGLE D3D11. Three paired rounds alternated main 13a9b22 and this revision, both with the approved land and sky. Both production builds used a 1920 × 1080 viewport at DPR 1. Low rendered 1280 × 720, Medium and High 1920 × 1080. Each pose received 76 warm-up frames, then 160 measured frames while paused or 400 under sail. Values are the median of the three run-level percentiles. The indexed water draw yielded 3,156 valid GPU queries with zero disjoints. The clock hours for the three 40 kn storm rows were 15.0, 19.15 and 23.0. [All 72 timing windows](provenance/water-round-three-timings.csv)

| Pose | Preset | Main frame p50 / p95, ms | Revised frame p50 / p95, ms | Main water GPU p50 / p95, ms | Revised water GPU p50 / p95, ms |
| --- | --- | ---: | ---: | ---: | ---: |
| Midday | Low | 7.0 / 7.2 | 7.0 / 7.1 | 4.19 / 4.29 | 4.25 / 4.32 |
| Midday | Medium | 14.1 / 16.7 | 13.8 / 15.6 | 8.27 / 8.61 | 7.70 / 8.03 |
| Midday | High | 14.6 / 16.3 | 16.1 / 17.7 | 9.05 / 9.29 | 10.56 / 11.00 |
| Cala coast | Low | 8.0 / 9.1 | 8.3 / 9.2 | 3.89 / 3.95 | 3.88 / 3.98 |
| Cala coast | Medium | 18.4 / 20.0 | 17.2 / 19.0 | 7.80 / 8.21 | 7.02 / 7.33 |
| Cala coast | High | 19.4 / 22.8 | 22.8 / 26.1 | 8.54 / 9.17 | 11.79 / 12.48 |
| Storm, daylight | Low | 7.4 / 8.3 | 7.0 / 8.6 | 3.09 / 3.15 | 2.95 / 3.02 |
| Storm, daylight | Medium | 15.1 / 16.6 | 15.4 / 18.0 | 6.22 / 6.46 | 6.43 / 6.87 |
| Storm, daylight | High | 16.1 / 19.3 | 18.8 / 21.5 | 6.99 / 7.23 | 9.64 / 10.62 |
| Storm, dusk | Medium | 20.8 / 24.1 | 21.1 / 24.4 | 11.41 / 13.85 | 11.68 / 14.26 |
| Storm, night | Medium | 20.7 / 23.6 | 21.1 / 24.4 | 11.15 / 13.69 | 11.77 / 13.04 |
| Coastal passage under sail | Medium | 15.6 / 17.4 | 14.4 / 16.6 | 8.09 / 8.29 | 7.43 / 7.75 |

For the moving coastal passage the brig sailed east off Cala at full sail, under a 12 kn northwesterly. Each revised window covered 104–111 m, ending at about 8.2 kn, and submitted 54–58 wake textures. The complete frame measured 14.4 ms at p50 and 16.6 ms at p95. The median and p95 meet the 16.7 ms budget on this route. The median of its three p99s was 18.0 ms. The paused Medium daytime storm meets the median budget at 15.4 ms. Its p95 was 18.0 ms. The dusk and night storm medians both exceed the budget.

### Stern lantern visibility

Stern lamps have a world-space reach of 31.6 m. The wake texture covers a 1,440 m square around the player. A night render of the same three-mast trader at 600 m and 900 m showed that the old water shader lost the distant reflection when the trader left that square. The revised shader matches the reference with the wake bounds removed to within one 8-bit channel level at both distances. The 900 m view recovers 407 pixels that differed by at least eight levels in the old render.

Each frame the CPU packs up to eight active stern positions whose reflection can reach visible water, keeping the nearest eight when more qualify. Empty lanes in the last group sit beyond the visible range. Wake contact IDs keep their original slots. The fragment shader rejects pixels outside the lamp bounds, then tests four squared distances together. Only active lamps within reach contribute to the reflection and stern foam. This adds no draw, texture fetch or render target. The shallow waterline collar and offshore breakers fade from 350 to 450 m. At 450 m, both have reached zero as per-pixel seabed sampling gives way to depth interpolated across the coarser offshore triangles. Extending the collar to 560 m left it 88% visible at that changeover.

Three alternating paired runs on Intel UHD compared aa704c8 with this follow-up, using the same two paused 40 kn storm cameras, native resolution, warm-up, sample windows and GPU timer as the third-pass table. Values are the median of three run-level percentiles. All 468 water-draw queries were valid, with zero disjoints. [Twelve timing windows](provenance/water-lantern-timings.csv)

| Medium at 1920 × 1080 | Main frame p50 / p95, ms | Follow-up frame p50 / p95, ms | Main water GPU p50 / p95, ms | Follow-up water GPU p50 / p95, ms |
| --- | ---: | ---: | ---: | ---: |
| Dusk, 19.15 h | 21.1 / 23.8 | 17.1 / 19.1 | 11.69 / 12.64 | 7.56 / 7.94 |
| Night, 23 h | 21.2 / 23.2 | 17.3 / 19.7 | 11.73 / 12.71 | 7.55 / 8.04 |

The follow-up lowers the frame median in both scenes. Both storm medians remain above the 16.7 ms frame budget.

### Water review, second pass

The second audit ranked the visible defects against the sailing, storm and wild-shore concepts.

| Priority | What the camera showed | Change |
| --- | --- | --- |
| 1 | Sharp diamonds and straight bars cut through the sunset and moonlit wake. Kelvin foam formed beads and crowded the inside of a turn. | Resolve the pressure train over several world texels, use a smooth bow slope, and limit the inner arm by the recorded turn. |
| 2 | A milky cyan stern obscured the lantern and sunset. Foam on the brig and the rough sea lost its pores. | Put entrained air beneath the reflection, light the spume from the sky and stern, and cut holes at the scale of the foreground foam. |
| 3 | Hard green edges beside dark rock contrasted with missing wash at the sandy beach. Directional bands showed through the bottom. | Read the bed slope, give dark limestone and pale sand separate optical colours, and resolve the waterline wash and narrow spilling crests. |
| 4 | Grey chop stripes dominated the storm. Small rain rings cost GPU time even under breaking crests. | Broaden the baked wave directions, soften grazing chop, simplify the Medium storm sky and fade out rain rings in breaking water. |
| 5 | Shaped swell and bow spray were weak away from the solar path. | Add a view-independent crest-light term, shade foam with height and normal, and give the spray two feathered droplet sizes. |

The first pass exposed a crease on the Kelvin arms, diamonds in low-sun reflections and an abrupt stripe beside the bow. At 3.75 m per texel the old pressure stamp covered barely one texel. The wake now writes a squared radial falloff with a minimum radius of 2.7 texels. Four bilinear samples measure the height change one texel to either side. The normalized slope has a 0.4 upper bound. Only pixels with a pressure value above 0.004 take the four samples. The field tracks its occupied rectangle to skip empty water. A Gaussian slope along the hull fades out at the stern. A recorded turn limits the inner offset to three quarters of its local radius of curvature. Each arm spreads from the same five-percent-of-beam bow offset. The steady train has a continuous pressure envelope.

The contact skirt uses the fore and aft anchors and taper ratios shared by the CPU and shader. Tests check all three exported hulls at every buoyancy station, accounting for the shipyard's 92% inset. Separate tests check the pressure peaks on either side of a straight track, the inner arc through a turn across north and the shoreward motion of a surf crest. The track is emitted at −0.48 hull lengths and the bow lies at +0.439225, giving a 0.919225-length handover. Entrained bubbles tint the body colour before Fresnel reflection. Dusk warms the crest transmission, the bubbles darken at night and the stern lantern colours nearby foam.

Medium and High use a 3.23 m lace tile. High uses its pore walls to cut gaps in crest lips, residue, churn and surf. Light direction and crest height shade the foam. Broader crossing chop bands and a warp from the long-wave packets interrupt the directional tile. The High rain-ring centres use a PCG hash and stay within the middle 12% of each cell. The rings fade out as breaking reaches 0.72. Reduced motion holds the swash clock and suppresses airborne spray and rain rings. The spray plume mixes two droplet sizes, starting at 0.12–0.28 m radius, with soft edges in the same daylight, dusk and overcast colours as spume.

Near shore the water reads the same triangulated bed as the terrain. Its optical slope distinguishes wet limestone and kelp from pale sand. High takes bottom variation from an isotropic density channel and concentrates caustics over sunny sand under five metres of water. The shallow collar spans approximately −0.18 to +0.45 m. The outer spilling crest peaks inside 2.5 m, and in this pass the collar faded between 350 and 450 m. At this stage full scene hull reflections, a raised bow wave and new storm spindrift remained deferred.

#### Second-pass cost

Medium evaluates the reflected cloud deck, long wind packets and distance haze at swell vertices. The direct sun, moon and lantern highlights still follow the fine surface normal. Round two selected a separate shader above 0.93 overcast during daylight. Round three replaced that switch with a continuous fade in one program. The near capillaries and the spilling front now retain per-pixel detail through the storm, and the pressure ridge takes diffuse light as direct glint fades. High keeps per-fragment sky and bed detail, softens the heavy cloud reflection by two mip levels, and reduces chop contrast at grazing angles. The Medium grid uses 1.4 m near the hull and holds its outer spacing to 8.5 m through the 400 m neighbouring-ship test.

| Resource | Low | Medium | High |
| --- | ---: | ---: | ---: |
| Water draws per frame | 1 | 1 | 1 |
| Maximum fragment texture lookups on the triangulated chart | 6 | 12 | 15 |
| Maximum with a legacy bilinear depth grid | 6 | 13 | 16 |
| GPU wake texture / CPU staging buffer | 576 / 576 KiB | 576 / 576 KiB | 576 / 576 KiB |
| Auxiliary render targets | 0 bytes | 0 bytes | 0 bytes |
| Rain / shared crest / bow quads per ship (fleet bow cap) | 0 / 0 / 0 | 330 / 60 / 40 (200) | 750 / 160 / 70 (350) |

Texture counts are static worst-case source calls in one fragment, before hardware filtering. Regional chart triangles need three elevation posts. The legacy grid needs four. The four pressure taps run only on a live arm. The second-pass Medium daytime storm shader omitted both the pressure taps and the capillary lookup. The current Medium shader fades the pressure slope with cloud cover and daylight, skipping the taps at zero weight. Nearby capillaries remain visible in overcast weather and fade as their pixel footprint grows. The foam lookup requires coverage above 0.01 and visible pores. The source counts exclude vertex work. The CPU still paints the fixed RGBA8 window at up to 10 Hz during steady sailing. Five 30 m hulls sampled at 30 Hz produced median CPU repaint times of 1.84, 2.48 and 2.68 ms on Low, Medium and High, with p95s of 2.54, 3.35 and 3.91 ms. The same three alternating runs on baseline returned 1.10, 1.08 and 1.18 ms at p50. Each window had 225 measured paints with texture submission disabled.

Windows Edge 158 ran the main 6d6e34b and revised production builds on Intel UHD Graphics (0x9BC4, ANGLE D3D11). The 1920 × 1080 viewport used DPR 1. Low rendered 1280 × 720, Medium and High 1920 × 1080. Each pose received 76 warm-up frames and 160 measured frames. Three runs alternated the build order. The table gives the median of the three run-level percentiles. GPU p95 uses the nearest rank among completed timers. All 2,099 water queries were valid, with zero disjoints. The scene and indexed water draw cover different portions of the frame. [All 54 windows](provenance/water-round-two-timings.csv)

| Paused pose | Preset | Before frame p50 / p95, ms | After frame p50 / p95, ms | Before water GPU p50 / p95, ms | After water GPU p50 / p95, ms | Scene draws/frame |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Midday | Low | 7.2 / 8.4 | 7.7 / 8.9 | 4.17 / 4.25 | 4.60 / 4.70 | 11 → 11 |
| Midday | Medium | 15.5 / 17.4 | 14.4 / 16.7 | 8.61 / 9.05 | 7.87 / 8.29 | 18 → 18 |
| Midday | High | 15.8 / 18.0 | 17.2 / 19.5 | 9.42 / 9.89 | 11.05 / 11.59 | 20 → 20 |
| Coast | Low | 8.6 / 10.9 | 8.9 / 10.1 | 3.89 / 3.93 | 4.18 / 4.29 | 15 → 15 |
| Coast | Medium | 18.1 / 20.0 | 16.8 / 19.0 | 7.82 / 7.97 | 6.86 / 7.31 | 23 → 23 |
| Coast | High | 18.8 / 20.4 | 22.0 / 24.8 | 8.48 / 8.58 | 11.57 / 12.59 | 24 → 24 |
| Storm | Low | 7.5 / 8.3 | 7.5 / 9.4 | 3.09 / 3.13 | 3.09 / 3.23 | 10 → 10 |
| Storm | Medium | 15.7 / 17.5 | 14.2 / 16.7 | 6.24 / 6.42 | 4.99 / 5.09 | 19 → 19 |
| Storm | High | 16.5 / 19.0 | 18.9 / 21.1 | 7.03 / 7.18 | 9.41 / 9.88 | 21 → 21 |


At native 1080p on Intel UHD, Medium's paused frame median was 14.4 ms at midday and 14.2 ms in the 40 kn storm. Both medians are below the 16.7 ms target. Both p95s round to 16.7 ms, leaving no measurable p95 margin at this precision. Main measured 15.5 / 15.7 ms at p50 on the same poses. The coastal Medium median was 16.8 ms. High spent its largest increment on the close, charted bed at Cala Velastra.

The live probe compared 600 GPU samples with the inverse CPU surface. The maximum height error was 0.152 mm on Intel UHD and 0.318 mm on Chromium SwiftShader. Each driver reproduced the paused storm pixels after context loss and restoration, and exercised the three quality presets, rain gating and a frozen swash clock under reduced motion. A separate Intel run compiled and exercised the three presets with the shared sky gradient from the land branch at 0f1ad03. SwiftShader provided correctness evidence only. In a separate paused High view early in the transition from calm to storm, disabling only the rain-ring uniform changed at least one colour channel by two or more 8-bit levels in 17,945 of 201,280 foreground pixels. Re-enabling it reproduced every one of those pixels.

The visual comparison holds time, weather, ship and camera constant across 16 views. The nine audit views are joined by six close-ups and a Medium storm. The comparison includes 44 decoded stills and 76 H.264 clips, with 30 frames in each short clip and 150 in each five-second clip. The full Docker journeys suite passed all 59 cases on SwiftShader with zero retries and zero skips. The production build also passed all 59 on Intel UHD, including wake persistence, reduced motion and pinch zoom.

### Water review, 9 December 2026

The first review compared the brig under way at midday, golden hour, night and in rough weather with the sailing, storm and wild-shore concepts. The table and profiles in this section record that earlier revision. Two views inside Cala Velastra distinguish the bay colour from individual breaking waves. The following priorities came from the matched views.

| Rank | Visible gap | Implementation and limits |
| --- | --- | --- |
| 1 | At close chase the white line floated outside the brig. Astern, the central plume and the two widening arms all had the same milky finish. | Fit the foam skirt to the shipyard loft’s design waterline. Medium and High turn the reflected light at the bow and along the two arms. Surface froth dies first and blue-green entrained bubbles spread through the older wake. Bow droplets spread outward and downwind. |
| 2 | The coast changed from blue to a uniform turquoise band. A broad pale collar pulsed beside the rock. | Medium and High attenuate the red, green and blue components of the bottom light separately along a refracted path through the water. High resolves mottled sand and rock colour and shifting highlights. The bathymetry comes from the region. The material represents the bed colour procedurally. Breakers advance towards decreasing depth, spill into a broken wash and fade across the submerged bar. |
| 3 | Individual bubbles dissolved too early at chase distance, while the whitecaps still covered broad, soft patches. | An eight-metre lace tile breaks up crest, contact and surf coverage on Medium and High. High resolves a second scale of bubble walls close to the camera. The hull's shadowed side and the clear water between breakers stay visible. |
| 4 | Sunlit shoulders on the open sea read weakly between the highlights. A storm flattened the reflection of the overhead cloud shelf. | Daylight scatters through oblique, elevated wave faces. Medium and High read the filtered cloud hemisphere under heavy overcast. The water material can use the dome's shared base sky gradient. High adds footprint-filtered raindrop rings near the observer. Reduced motion suppresses the rings and airborne spray. |
| 5 | Wave shape, distant chop, sun glitter and the lunar path already read across the audit distances. | Retain the shared displacement spectrum and inverse sampler, the three filtered optical scales, distance haze and the broadening specular lobe. At this stage full scene refraction and reflected harbour geometry remained open. No additional evidence here justified an FFT, WebGPU renderer or full-resolution scene capture. |

The ring buffer holds up to 183 stern positions per source. Its 384 × 384 RGBA8 window covers 1,440 m, anchored to world texels. R contains the short-lived surface foam, G the candidate hull index, B the longer-lived bubbles and A the pressure ridge. The hull's heading at emission determines each arm as the stern turns. The deep-water envelope opens at about 19.5° per side. The ridge changes optical normals only. Foam and bubbles last up to 24 and 58 voyage-scaled seconds respectively, about 5.6 and 13.5 seconds of lab time at the current voyage scale. A fishing boil writes only R. Changing quality repaints at the paused simulation time without clearing track history.

| Water cost | Low | Medium (default) | High |
| --- | ---: | ---: | ---: |
| Main surface draws per rendered frame | 1 | 1 | 1 |
| Fragment texture lookups, upper bound at one covered pixel | 6 | 7 | 9 |
| Wake texture, GPU bytes | 589,824 | 589,824 | 589,824 |
| Auxiliary render-target bytes | 0 | 0 | 0 |
| Maximum rain / shared crest / bow quads per ship (fleet bow cap) | 0 / 0 / 0 | 470 / 90 / 40 (200) | 750 / 160 / 70 (350) |

The lookup count is a shader-source proxy. It counts calls before hardware filtering and excludes vertex fetches. Two wind-scale samples are common. Capillaries, the sky reflection, the wake window and its exact hull lookup are conditional. Medium adds lace. High can also read fine bubble walls and a bottom sample. The rain rings use arithmetic. The wake texture was previously 294,912 bytes. Its CPU staging buffer matches the GPU allocation, and each repaint uploads the whole window. The usual cadence is 10 Hz with additional repaints after a large window move, a quality change or a new fishing boil. The bounded history already follows turns, fades after stopping and can repaint exactly when paused. A ping-pong target would duplicate that state.

Windows Edge 158 ran the baseline (6d6e34b) and water pass (f53b8da) production builds on Intel UHD Graphics (ANGLE D3D11, device 0x9BC4). The viewport was 1920 × 1080 at DPR 1. Low rendered 1280 × 720, Medium and High 1920 × 1080. The open-sea brig came to the same pose after nine seconds at sail. The coastal camera faced Cala Velastra. A separate set of paired windows used the same brig in a 40 kn storm with rain, airborne spray and a low chase camera. Each paused pose had 76 warm-up frames after positioning and three alternating baseline/candidate pairs of 160 measured frames. The table gives medians of the three run-level statistics. Every window submitted exactly one water draw per measured frame. All 2095 completed GPU timer queries were valid, with zero disjoints. [All 54 measured windows](provenance/water-wake-timings.csv)

| Pose | Preset | Before frame p50 / p95, ms | After frame p50 / p95, ms | Water GPU p50, ms | Scene draws/frame |
| --- | --- | ---: | ---: | ---: | ---: |
| Midday | Low | 7.1 / 8.2 | 7.1 / 8.6 | 4.18 → 4.18 | 11 → 11 |
| Midday | Medium | 15.4 / 17.2 | 17.0 / 19.8 | 8.55 → 10.19 | 18 → 18 |
| Midday | High | 15.8 / 18.6 | 16.9 / 19.3 | 9.05 → 10.55 | 20 → 20 |
| Coast | Low | 8.7 / 10.0 | 8.7 / 10.2 | 3.89 → 3.91 | 15 → 15 |
| Coast | Medium | 18.1 / 20.3 | 20.1 / 21.9 | 7.82 → 9.28 | 23 → 23 |
| Coast | High | 19.1 / 21.2 | 20.7 / 21.7 | 8.50 → 10.34 | 24 → 24 |
| Storm | Low | 7.5 / 8.5 | 7.4 / 8.7 | 3.07 → 2.99 | 10 → 10 |
| Storm | Medium | 16.0 / 18.5 | 18.0 / 20.6 | 6.24 → 8.42 | 19 → 19 |
| Storm | High | 16.5 / 18.7 | 19.7 / 22.4 | 7.02 → 10.12 | 21 → 21 |

The full-frame intervals include the rest of the scene on this shared workstation. The isolated GPU timer covers the indexed water draw. At the coast the Medium frame median rose by 2.0 ms and High by 1.6 ms. High had its largest water-draw increase in the storm, from 7.02 to 10.12 ms. These three paused poses do not establish a moving-route or second-machine frame budget.

A separate Node 24.19.0 run on the i7-10750H timed just the CPU rasterizer. Five 30 m hulls made different straight tracks at 3.0–4.6 m/s with the lab voyage scale. The fixture sampled the ship positions at 30 Hz, warmed for 600 ticks and timed 225 full repaints per window. It alternated the two builds in three rounds with texture submission disabled. Median repaint times on Low, Medium and High moved from 1.22 / 1.32 / 1.25 ms to 1.70 / 1.81 / 1.63 ms respectively. The workstation was shared with browser tests and the candidate p95s ranged from 5.44 to 10.62 ms. Texture upload time was outside this fixture.

The live WebGL probe compared 600 GPU samples with the inverse CPU surface. The largest analytic height difference was 0.32 mm under Chromium SwiftShader and 0.16 mm on Intel UHD. Both drivers reproduced the paused storm pixels after context loss and restoration, with all scene materials ready on each side of the comparison. The probe also exercised quality changes and reduced-motion rain. A separate Intel run exercised the shared gradient from the sky branch (1f5caaf) in the water shader on all three presets.

All 55 production journeys passed on Intel. The full Docker SwiftShader journey suite completed with 52 first-attempt passes. The ambient bus level, waypoint marker visibility and weather image comparison passed on retry. The frontend check passed 546 unit tests and the build succeeded. The PHP sailing replay matched all 675 checkpoints.

## Wind and sailing

The [wind physics specification](wind-physics.md) records the current true-wind speed model, apparent-wind and heel equations, hull polars, sail plans, weather multipliers and waypoint steering limits. The current pilot alternates tacks and checks for hazards. Global pathfinding remains a proposal. Use its numerical fixtures and the existing verification journeys when changing sailing behaviour.

## Ship physics and loading

The brig uses eight weighted waterline samples. The other hulls use a three-point tripod on low quality. Cargo mass sets equilibrium draft and the natural periods of heave, pitch and roll. The portable 30 Hz sailing step uses the same draft for shallow-water resistance, footprint grounding and hull contact. [Physics model, tuning and trials](ship-physics.md#9-implemented-lab-model)

## Navigation display

A waypoint or active route planned at the berth takes effect on **Undock**. Without an order the ship stays furled. See the [departure test](gameplay-demo.md#planning-before-undocking).

### Entering port after an update

GitHub Pages replaces content-hashed files when a new release is published. A crew still at sea on the previous build could request a retired JavaScript or CSS file the first time they docked. The voyage now loads the port UI, styling and the WebGL shader modules it needs at startup. The second scene and captain are still created on demand. Older tabs showing “Couldn’t load the harbour” can choose **Return aboard**, reload the page and go ashore from the saved berth. Keep site data to preserve the voyage.

The [lab build](../frontend/apps/ocean-lab/vite.config.ts) fingerprints each captain and hull model and each ship texture separately. The [model loader](../frontend/apps/ocean-lab/src/modelAssets.ts) adds the first 16 hexadecimal digits of the file’s SHA-256 digest to its URL, including external textures referenced inside a hull. The paths stay relative to the demo. This keeps older cached meshes from silently dropping the skipper’s saved appearance when a player returns after an update. Unchanged art keeps its cache key. Restart Vite after regenerating art locally so it reads the new digests.

### Voyage recovery and local feedback

The `hull` test parameter previews the same vessel at sea and alongside. For example, `?hull=lateen-coaster` shows the coaster and uses its sailing characteristics. The shipyard still controls ownership. Trade, fishing and other hold checks use the equipped ship’s capacity, including immediately after a purchase. Sailing applies the cargo mass to the preview vessel for its waterline and handling. An explicit `load` fraction overrides that display and handling until cleared. When the preview differs from the equipped ship, the save keeps the captain’s appearance but drops the sailing position and course. Remove `hull` to sail the equipped ship again from open water or the saved berth. The [quay journey](../frontend/e2e/journeys-quay.spec.ts) checks ownership, capacity and appearance across reloads.

The lab writes a single `aos.tradeLab.v1` record after economic actions, on page hide, on visibility loss and about every ten simulation seconds. A crash can lose the last interval of motion. The lab clock stays still while closed. Ordinary reloads restore the saved hull, cargo, propulsion, anchor, route and current leg. Explicit pose, sail, hull or time parameters override voyage recovery for test setups. A valid dock always places the ship at its berth. Weather controls, traffic and camera settings are session tools.

Earlier saves without captain data use the brig. If only the course is invalid, the lab clears it and furls sails at the saved position. If the position or motion is unsafe, the lab returns to spawn with the valid economy intact. Invalid economy data starts a fresh save. The HUD explains recovery and storage failures. Changing hulls requires a successful local write and reloads the scene. **Help → Reset lab save** clears progress, guide state, net activity and navigation.

Local traffic and shoal contacts supply short HUD notices. The [visual response](../frontend/apps/ocean-lab/src/contactMotion.ts) adds damped motion to the render pose only. Reduced motion leaves the notice visible. The client never infers damage, rewards or server outcomes from this effect.

On phones, **Chart** and **Menu** sit beside the current objective. A pennant marks the destination on the water. Use **Menu** for the ship’s ledger, contracts, piracy and help. Tap the compass to expand the sailing details and minimap controls. Closing the menu leaves the course intact.

On arrival the HUD puts docking, fishing or rescue actions first. The mark and its clear button remain in **Menu**. During a pursuit on a short portrait screen, swipe the hull readings to see the rest of the report. The countdown and orders stay in place as you scroll.

The [safe area](../frontend/apps/ocean-lab/src/safeArea.css) applies to controls and dialogs while the sea fills the screen. Some Android custom tabs report zero bottom inset when the system navigation buttons overlap the page. Android reserves the larger of 56 CSS pixels and the reported bottom inset. Browsers that already exclude the bar can show extra sea below the helm. The [compact layout](../frontend/apps/ocean-lab/src/mobileHud.css) starts at widths up to 720 CSS pixels and also covers landscape windows up to 1000 × 500.

The [sailing camera](../frontend/apps/ocean-lab/src/cameraRig.ts) uses the space reserved for the closed instruments and helm. A resize observer measures that space on layout changes. The default opening view pulls back enough to see the coast above the sails. An explicit zoom takes precedence, and opening the instruments or rotating the phone preserves the chosen zoom. [Mediterranean phone journeys](../frontend/e2e/journeys-instruments.spec.ts) exercise touch input, viewport changes and menu focus.

The compass, minimap and chart all stay north-up. Camera orbit changes the view of the sea while the compass retains the same geographic reference as both maps. The pale needle is the ship's heading. The cyan arrow starts on the wind's **FROM** side and points inward along the flow. Text names the source and Beaufort force of the true wind. A gold diamond marks the waypoint bearing.

| Quantity | Convention | Regression coverage |
| --- | --- | --- |
| World heading and compass needle | North is 0°, east 90°. The rose stays at 0° rotation and the needle turns clockwise. Display degrees round and wrap to `000°` at north. | [Compass journey](../frontend/e2e/journeys.spec.ts) |
| SVG and canvas angles | Both draw in a right/down screen plane. North is negative screen y. SVG takes clockwise degrees and Canvas takes clockwise radians. A chart marker rotates by its bearing relative to the chart's up bearing. | [Compass journey](../frontend/e2e/journeys.spec.ts), [projection and marker alignment](../frontend/packages/ui/src/chart.test.ts) |
| Wind FROM and flow TO | The flow bearing is FROM + 180°, wrapped once around the dial. Wind from 315° NW flows toward 135° SE. The striped sector stays centred on FROM. | [Compass journey](../frontend/e2e/journeys.spec.ts) |
| Relative bearing | The shortest clockwise difference is positive to starboard. From 359° to 001° it is +2°, and the reverse is −2°. | [Compass geometry](../frontend/packages/ui/src/navigation.test.ts) |
| No-go and points of sail | The last zero-speed angle of the active hull's polar is the inclusive edge of the striped sector. The current brig's half-angle is 36°. Outside it, the geometric true-wind bands start at 75° for beam reach, 105° for broad reach and 150° for running. The band between the no-go sector and beam reach is close-hauled. | [Both tacks at the boundaries](../frontend/packages/ui/src/navigation.test.ts), [hull sector and steering](../frontend/apps/ocean-lab/src/autopilot.test.ts) |

Click the scene to mark a waypoint on mean sea level at y = 0, or pick a point on either chart. On a scene click the lab checks the terrain height field and the active ship meshes along the ray before the water intersection. The waypoint must be inside the region, deep enough for the current draft and beyond the current arrival radius for a new single waypoint. The chart and wave-following chevrons show the direct bearing. Check the charted coast and shoals when choosing a waypoint.

The helm assist samples each hull's polar at 0.1° intervals and chooses the angle that maximises upwind velocity made good, `polarFactor(θ) × cos θ`. For the merchant brig this is 56.3° off the true wind. A waypoint closer to the wind than that course prompts the tracker to show both tack headings. The assist alternates tacks on the layline and checks the turning footprint for shoals. Sail and rowing orders keep the pilot steering. A/D, the left and right arrow keys or the helm buttons clear the entire route, as do the tracker’s × button and Escape at sea. Anchoring or docking pauses navigation. An unreachable stop pauses the route with its reason, furls the sails and ships the oars. [Planner and recovery](wind-physics.md#9-tacking-navigation-and-waypoints)

Shift-click or Shift+Enter appends a stop. The chart has an **Add stop** toggle for touch and a 12-stop limit. Numbered stops appear on both maps. Select a stop on the chart to drag or remove it. Select a stop in the toolbar and choose **Move stop** to place it at the chart's keyboard target. The chart joins the planned coordinates with straight lines and samples the hull footprint for the current draft at intervals of at most half a beam. A dashed leg and numbered warning indicate a direct line over land or shoal water. The pilot still checks its own course against terrain, and grounding physics still apply.

On departure the pilot starts with a reef if the sails are down. It makes full sail after five seconds of clear conditions, reefs near landings, in a gale or on final approach, and can furl and row when the wind fails. It raises sail again in stages when wind returns. The crew can row straight out of a berth if the first turn under sail would cross the jetty. A manual sail or rowing order leaves steering active and overrides automatic trim for that leg. **Auto sails** hands trim back before the next leg. At anchor, weigh first to activate a single destination. A new route there starts paused.

The tracker shows the current stop, its bearing and the sum of the remaining straight-line legs. The compass and 3D marker follow the current stop. At an intermediate stop the pilot starts a fresh TackPlanner for the next leg and keeps the sail plan. For a single waypoint or the last stop, the pilot furls early and ships the oars so the ship can coast to a stop. The tracker shows “Arrived” at rest and keeps the mark until cleared or replaced. Appending a stop then starts the new leg. Clearing a destination by hand preserves the current propulsion orders.

The tracker shows the ship's current tack alongside “Autopilot” or “Auto-tacking” when the helm assist is active. The tracker exposes `money`, `cargo` and `crew` slots for game data.

The ship and traffic readings refresh at 10 Hz. Chart canvases repaint on the next animation frame after the view, size or data changes. Picks use the current view in CSS pixels. The backing buffer scales with pixel density. The full chart draws the rhumb lines and windrose beneath the coast and relief. A town dot sits on land, the landing uses its world footprint and the offshore anchor keeps a navigable target. Chart labels include the controlling faction when the canvas is at least 480 CSS pixels wide. The accessible chart description always includes it. Each hatched fishing ring retains its true radius. If the fish glyph needs to sit outside, selecting it still marks the centre. It measures the painted text and halo in CSS pixels, leaves six pixels between place names and eases them back to their anchors as zoom opens up space. Including names outside the viewport keeps their offsets stable while panning. A waypoint name that would collide with a place name stays in the tracker, and its diamond stays on the chart. Drag or use arrow keys to pan the full chart. On the minimap, the arrow keys move the target. Enter places a waypoint on either chart.

**Help** offers an interface scale and the wind-lines toggle. Wind lines start off. The toggle remembers an explicit choice and uses static marks under reduced motion. Chart, Help, Sound credits and Market are modal. Escape closes the active dialog from its controls or the chart canvas. Outside dialogs, Escape clears the waypoint when focus is outside form controls. Waypoint notices update a mounted status region and clear after six seconds or when the chart closes.

Docking takes the captain ashore. Select **Market** to walk to the stalls or press **E** beside the merchant. It uses the public fixed-price table for the price comparison and per-unit resale margin. Mixed price comparisons read Neutral. Max quantities use the lab snapshot’s purse, hold space and units aboard. The market previews the order total and resulting hold mass, and the receipt stays visible while the commodity cards scroll. The lab authority rechecks every trade.

Fishing uses the lab’s simulation clock. The HUD shows a countdown on the disabled Haul button until 60 seconds have passed and marks the nets full at 120 seconds. The chart hatches the actual boundaries of both grounds. Their names use the nearest line that clears the geographic labels and harbour symbols by six CSS pixels.

## Sound

In the Mediterranean, **Settings** has **Mute sound**, **Master volume**, **Ambience** and **Effects**. **Town sound** toggles the same mute. Signed-in players keep the [mix on their account](api.md#account-sound) across captains, tabs and devices. The solo demo keeps the mix in this browser under `maestrale.mediterranean.solo.sound.v1`. With storage blocked, solo changes last for this page. Guest changes always last for this page only. Neither guests nor signed-in players read or write the solo mix.

The game sets the mix before the first gesture starts Web Audio. A slider previews locally while you drag. Finishing the adjustment or toggling mute saves the change. One save runs at a time and the next carries the latest edits. The usual session checks pick up newer settings from other devices. If a save fails, the mix still works in this tab. **Retry save** in Settings lets you confirm the levels after a conflict. A fresh sign-in restores the server mix and discards pending edits from the previous session.

- Decision (2026-12-07): recorded CC0 field recordings replace the synthesised layers where recordings sound better; the synthesised voices stay as the fallback before decoding finishes or when a file fails, so the lab never goes silent or throws.
- One data file, `frontend/packages/audio/src/sounds.ts`, drives the prepare script (`tools/audio/prepare-sailing-audio.mjs`), the engine and the in-lab **Sound credits** dialog in **Help**; [`docs/provenance/audio.md`](provenance/audio.md) lists every file and is checked against it by `apps/ocean-lab/src/audioAssets.test.ts`.
- MP3 (44.1 kHz; 96 kbps stereo loops, 64 kbps mono wind and windlass loops and one-shots): every browser decodes it with `decodeAudioData`. Loops are seam-cross-faded offline; the engine also skips any MP3 priming a decoder leaves in (`loopBounds`). 32 files, 2.80 MiB in plain Git.
- Loading is lazy: `start()` runs on the first pointer or key gesture, creates the `AudioContext` and fetches the files from the URL the app passes (`${BASE_URL}assets/audio/`).
- Mix: `levels.ts` maps `SoundConditions` (apparent wind, speed, sea state, sail fill, shore proximity, camera closeness, optional storm intensity) to layer gains and one-shot rates; equal-power cross-fades calm↔rough sea and light↔strong wind. Pure and unit-tested; `writeLayerLevels` fills a preallocated object.
- One-shots: a 4 Hz Poisson scheduler (rates adapt immediately), a minimum gap per kind, never the same variant twice running, random pitch ±6–10 %, gain and stereo position; a fixed pool of voices per kind is the voice budget (an event is skipped, not cut, when the pool is busy). Gulls scale with shore proximity; distant thunder only in a storm (its visual equivalent is still to do).
- The effects bus also carries the commanded anchor sounds. The chain starts on release, the splash follows the water impact and the hand winch loops during weighing. Pausing the simulation silences these cues. Each resumes at its simulation-time offset.
- The ambient and effects buses feed the master volume and compressor. Diagnostics shows both bus sliders and the recording load status.

## Seams for the rest of the game

- `ShipMotionSource`: the lab drives the ship from `LocalShipSimulator`; the game will follow server-approved path segments instead.
- `WorldQuery`: pure terrain access that the server can mirror for path validation.
- `@aos/ui` components and `ChartData` are reused by the game's HUD and chart screen.
- Regions are loaded by id (`createWorld({ regionId })`), so more regions are data, not code.

## Quality bar

- Visuals are judged against the concept art at the same camera distances (close, medium, far zoom are one continuous camera).
- Use deep Babylon imports (`@babylonjs/core/Meshes/Builders/groundBuilder`), never the `@babylonjs/core` root, to keep the bundle small. Lint enforces this in the packages and the app.
- `make check` (lint, format check, typecheck, unit tests) must pass before every push. `make e2e` runs the browser smoke test (software WebGL: not performance evidence). For visual work, `make journeys` runs two quick browser checks. See [local verification](quality.md#local-verification) for filters, `make journeys-full`, captures and soaks.
- The package boundaries in the table above are lint rules. Commands, rules and CI are described in [code quality gates](quality.md).
- Profile on the reference Windows machines listed in [decisions](decisions.md); record browser, GPU, resolution and preset with every frame-time figure. The diagnostics panel (F3) exports a profile JSON with whole-session p50/p95/p99 and long frames ([recipe](../.claude/skills/ocean-lab-verify/journeys/profile-real-hardware.md)).
- Every imported or generated asset is listed in `docs/provenance/` with author, tool, source and licence.
