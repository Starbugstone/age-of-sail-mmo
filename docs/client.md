# Game client: code layout and ownership

The game client is the Babylon.js and Vue app in [`frontend/apps/ocean-lab`](../frontend/apps/ocean-lab). It began as the standalone ocean laboratory (milestone M0A) and kept the name. The directory, the `@aos/ocean-lab` package, the `make lab*` targets and the [`ocean-lab-verify`](../.claude/skills/ocean-lab-verify/SKILL.md) skill all mean the game client. One code base builds the online game the host serves and the solo demo on GitHub Pages ([build modes](#online-mode)). Both play the game described in [the Mediterranean atlas](mediterranean.md).

The first lab region, Cala Velastra and Torre Grigia, is now the [island test fixture](island-fixture.md). The sailing, rendering and trade journeys use it, and players never see it.

| Topic                                                                         | Doc                                                              |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Wave spectrum, water shader, wakes, spray, cloud shadows and light            | [Sea rendering](sea-rendering.md)                                |
| Compass, charts, waypoints, the pilot, the camera, the phone layout and sound | [Navigation, HUD and sound](navigation-and-hud.md)               |
| Dated water reviews and frame-time windows                                    | [Rendering reviews and measurements](rendering-measurements.md)  |
| Sailing model, polars, buoyancy and cargo                                     | [Wind physics](wind-physics.md), [ship physics](ship-physics.md) |
| Shared-sea movement and the server's plans                                    | [Movement sync](movement-sync.md)                                |

Run the demo build with `make lab` (Docker) or `cd frontend && npm install && npm run dev:lab`, then open http://localhost:5174. Run the online build against the local backend with `make lab-online` ([local development](#local-development)).

## Packages

All frontend code lives in `frontend/`, an npm workspace. The app composes packages only through the interfaces in `@aos/contracts`.

| Package              | Path                              | Owns                                                                                                                                                                                                                                                                                                                                | Must not                                                                                              |
| -------------------- | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `@aos/contracts`     | `frontend/packages/contracts`     | Shared types, unit and angle conventions, small pure helpers                                                                                                                                                                                                                                                                        | Contain runtime Babylon code                                                                          |
| `@aos/sailing-model` | `frontend/packages/sailing-model` | Portable horizontal sailing model, fixed-step simulator, apparent wind and [offline PHP checks](../tools/sailing/check-parity.mjs)                                                                                                                                                                                                  | Import Babylon, the DOM or wave visuals                                                               |
| `@aos/ocean`         | `frontend/packages/ocean`         | Sky, sun/moon, fog, lighting, post-processing look, ocean surface shader, CPU wave sampler, foam, wakes, cosmetic buoyancy                                                                                                                                                                                                          | Change horizontal speed, position or grounding                                                        |
| `@aos/ships`         | `frontend/packages/ships`         | Ship loading (GLB), materials, LOD, sail/rig animation, lanterns, flag                                                                                                                                                                                                                                                              | Simulate movement                                                                                     |
| `@aos/world`         | `frontend/packages/world`         | Region data loading, chunked terrain, coastline, rocks, vegetation, landmarks, `WorldQuery`, chart data, shore elevation texture                                                                                                                                                                                                    | Read the camera every frame for anything heavier than chunk selection                                 |
| `@aos/ui`            | `frontend/packages/ui`            | The [design language](navigation-and-hud.md#the-look) (`theme.css`, icons, action slots, help notes), the compass and the chart canvas                                                                                                                                                                                              | Know about Babylon                                                                                    |
| `@aos/audio`         | `frontend/packages/audio`         | Sailing ambience: recorded loops (sea, wind, bow wash, surf, rain, crickets, town voices) and one-shots (creaks, canvas, gulls, thunder, bells, dogs) driven by [conditions](navigation-and-hud.md#what-the-captain-hears), synthesised fallback, master/ambient/effects volumes and mute; the sound manifest (`sounds.ts`)         | Import Babylon or Vue; hardcode asset URLs (the app passes them); ship audio files without provenance |
| `@aos/wildlife`      | `frontend/packages/wildlife`      | Deterministic encounter schedule and habitat rules                                                                                                                                                                                                                                                                                  | Import Babylon or the DOM                                                                             |
| `@aos/wildlife-view` | `frontend/packages/wildlife-view` | Render local animals and feeding cues                                                                                                                                                                                                                                                                                               | Award catches or change navigation                                                                    |
| `@aos/trade-lab`     | `frontend/packages/trade-lab`     | Lab-only trading and fishing rules: fixed integer prices, purse, hold by mass, docking, cast and haul, shipyard purchases, guide progress, pirate encounters and rewards, the untrusted localStorage save and the in-browser lab authority ([decision 2026-12-09](decisions.md#2026-12-09--lab-test-of-buying-selling-and-fishing)) | Import Babylon or the DOM; stand in for the backend economy (stock, price curve, ledger, idempotency) |
| `@aos/game-api`      | `frontend/packages/game-api`      | Typed same-origin client for the backend's account and captain endpoints (`/api/v1/auth/*`, `/api/v1/me`, `/api/v1/captain`): JSON bodies with `Content-Type: application/json`, the shared error shape, 401 → session-expired event, `Retry-After`, timeouts and runtime validation of every response                              | Import Vue, Babylon, the DOM or another `@aos` package; hold game rules or state                      |
| `@aos/ocean-lab`     | `frontend/apps/ocean-lab`         | Composition root, camera rig, input, autopilot, ambient NPC traffic, diagnostics, HUD layout                                                                                                                                                                                                                                        | Contain package internals                                                                             |

Data lives outside code: `shared/data/ships/*.json` (hull tuning), `shared/data/world/<region>/` (region definition). Blender sources live in `assets/blender/`; exported runtime assets go to `frontend/apps/ocean-lab/public/assets/`.

![Package and ownership map](diagrams/package-map.svg)

_The original package diagram covers the sailing core. The table includes the subsequent wildlife and trading packages._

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
  php["PHP backend (backend/)"]
  sm -. "port and parity fixtures" .-> php
  data -.-> php
```

</details>

## Online mode

One code base builds the online game and the solo demo. Both play the Mediterranean game; the mode is fixed at build time:

| Command                                 | Mode                                | Used by                                                                                               |
| --------------------------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `npm run build`                         | online (`vite build --mode online`) | the hosting controller, which runs exactly this ([deployment](deployment.md#how-a-release-goes-live)) |
| `npm run build:demo`                    | demo                                | GitHub Pages, the CI journeys, `make lab-preview`                                                     |
| `npm run dev:lab`, `make lab-up`        | demo                                | everyday client work, no backend needed                                                               |
| `npm run dev:online`, `make lab-online` | online                              | sign-in work against the local backend                                                                |

A bare `vite build` refuses to run, so the host can never ship the demo by accident. `index.html` carries `<meta name="aos-build-mode">`. `tests/o2switch/site-build.php` requires `online` in the release, and `pages.yml` requires `demo` and fails if the published files mention `/api/v1` or `/api/health`. `src/mode.ts` keeps every online-only `import()` behind an inline `import.meta.env.MODE` test, so the demo bundle contains no account or API code. A test on `ONLINE` imported from another module is not folded before chunks are planned and would ship the online chunk.

**Demo.** Starts the Mediterranean game at once and never calls a backend. A solo voyage (position, purse, hold and local market stock) saves in `localStorage` ([solo saves](#solo-saves)).

**Online.** Before the world loads, the game asks `GET /api/v1/auth/session` (public, always 200). `{"authenticated": true, "user": {...}}` goes straight into the game. `{"authenticated": false}` opens the front door. Anything else (5xx, 404, network error, timeout, malformed JSON) shows **Harbour closed** and retries after 2, 4, 8 ... up to 60 seconds, with a Try again button. The online build never falls back to the demo or its save. The decision is `bootScreen` in `src/account/bootDecision.ts`.

**Guest play.** The session answer also carries `guestPlay`, the administrator's switch (**Admin → Settings**); a missing or non-`true` value keeps it closed, and a failed session check is Harbour closed, never a guest voyage. When open, the front door offers **Sail as a guest** with "Nothing is saved when you leave."; when closed it says "Guest voyages are closed for now. Register or sign in to sail." A guest trades on the local quay markets (`PortMarket`'s solo branch) with a page-only store (`src/atlas/soloStore.ts`): nothing goes to `localStorage`, the only economy request is a read of the session's market book (`GET /api/v1/market-book`), and nothing is imported into an account later. Its ship sails the shared sea with a server guest identity (`POST /api/v1/auth/guest`, [guests](movement-sync.md#guests)); if the server refuses one, the voyage sails solo. A band above the HUD stays visible without covering any control: "Guest voyage — nothing is saved when you leave. Register to keep your captain and cargo.", with **Register** and **Sign in** links marked "(ends this voyage)" that open the front door on that form (`?door=register`, `?door=sign-in`). A reload returns to the front door. The game receives `account.identity` (`{ kind: 'captain', userId, displayName }` or `{ kind: 'guest', label }`, `src/gameBoot.ts`); `label` is null for a guest sailing solo.

The front door (`src/account/FrontDoor.vue`) signs in, creates an account, requests a password reset and resends the confirmation email through `@aos/game-api`. Registration ends at "check your inbox": the backend answers 202 whether or not the address has an account. Backend error codes become plain sentences in `src/account/messages.ts`; `invalid_input` field errors appear under their fields. The email links open the server-rendered account pages.

In the game, the conditions panel shows the captain's name, **Account**, **Admin** for administrators (both open in a new tab so the voyage stays open) and **Sign out**, which logs out and reloads into the front door (`src/account/CaptainMenu.vue`). The session store (`src/account/session.ts`) checks `auth/session` again when the tab becomes visible (at most once a minute) and every five minutes. If a request gets 401 (`apiRequest` and the shared-sea client dispatch `aos:unauthorized`, see `src/sessionEvents.ts`), the page asks `auth/session` once, because the request may have left before a sign-in here or in another tab. Only if nobody is signed in, a dialog asks the captain to sign in again over the running scene. It closes by itself when the captain returns to the tab after signing in elsewhere. After the same account signs in, `aos:signed-in-again` brings the ship back without a reload ([failure cases](movement-sync.md)). Another account reloads the page, and a guest is never asked. An order answered with 401 or `captain_unknown` keeps its `commandId` (`SignInNeeded` in `marketRequest.ts`): the server answers so before it looks for an earlier receipt, so a first try whose reply was lost may have filled. Nothing is sent again by itself. After signing in the player repeats the order, exactly as it was sent, epoch included, and the server answers the first receipt. If the order never arrived and the ship has a new epoch by then, the page says that it was not made (`helm` in `marketRequest.ts`).

**Captain.** A signed-in captain sails the shared sea (`?mp=1` behaviour) and trades on the shared quay markets (`/api/v1/markets/{port}`). An account without a captain [commissions one first](captains.md#the-first-captain), before the game opens. The browser keeps a copy of each captain's last [log](captains-log.md#online), the goal they follow, the commission they took off the tracker, [rewards not yet seen and what the last 30 commissions and hunts brought](quest-presence.md#the-reward), and a choice or hand-over whose answer is still missing. The rest comes from the server: purse and hold come from each market answer, position from the movement service. The buyer a cargo was loaded for and the crisis news already told last as long as the page (`notesStore` in `src/atlas/soloStore.ts`). Signing in or out clears any `aos.online.captain.v1.*` and `aos.online.voyage.v1.*` keys the island lab's retired online client left behind.

**Removed.** The island lab's online client (`ServerTradeAuthority`, `captainBoot.ts`, `captainCache.ts`, `CommissionScreen.vue`, `onlineTrade.ts`, the `X-Rules-Version` header and its build-time hash) was removed with the island economy endpoints it called ([decision](decisions.md#2026-12-13--server-owned-captain-and-interim-berth)). Only `src/account/forgetCaptains.ts` remains, to clear the caches it left in browsers. The lab's offline trade, the `TradeAuthority` seam in `@aos/trade-lab` and the Mediterranean game's account code are unchanged.

### Solo saves

A solo voyage is a few JSON records in the browser: the trade save (`maestrale.solo.trade.v1`: purse, hold, storage, stocks, refits, standing and the Kraken hunt), the log, the officers, the callings with the commission in hand, and the stories. A guest has the same records in page memory.

**One deed, one save.** A rule that changes more than one record runs inside `together(store, act)` in [`soloStore.ts`](../frontend/apps/ocean-lab/src/atlas/soloStore.ts). `act` reads and writes a draft. When it is done, all its changes go into one journal entry (`maestrale.solo.journal.v1`), then to their own keys, and then the journal is emptied. A single changed key is written directly.

| What happens | Result |
| --- | --- |
| `act` throws, or there is no room for the journal | Nothing changed, and the player sees the refusal |
| The page closes, or storage fills up, after the journal is written | Everything changed. `browserStore()` reads through the journal, and the next write finishes it |
| Storage stays too full to finish the journal | Newer values of its records go into the journal, and other records, such as the ship's place, are saved as usual |
| A rule calls another rule that uses `together` | They share the outer save |

Listeners such as the log's news are told with `onceSaved`, after the save and never before it. New solo progress uses the same two functions: write to the draft, never to the outer store.

**Damaged saves.** Each record has one check that both its reader and the repair use: `inspect` ([`soloTrade.ts`](../frontend/apps/ocean-lab/src/atlas/soloTrade.ts)), `inspectLog`, `inspectCompany`, `inspectCalling` and `inspectStory`. It answers with what can be read and names what cannot. Only a key that is absent is a voyage that has not begun: a record that holds the text `null` is damaged. `mendSaves` ([`soloMend.ts`](../frontend/apps/ocean-lab/src/atlas/soloMend.ts)) runs once as the game opens, writes the readable part back, puts the original under the same key with `.damaged-1` (then `-2`) added, and a band above the HUD names what was lost. After that `readTrade` refuses a damaged trade save, so no rule writes over one. Add a new record and its check to the list in `mendSaves`. `soloDamage.test.ts` puts wrong values at every place of a saved hunt, of the stocks, of the callings and of the stories: a new field there needs a check that refuses what its rules cannot use. Saves from earlier releases load unchanged.

A damaged row costs that row alone: one good, one pair of guns, one log entry, one officer, one promise. The pairs behind a lost one move up a station. These go further:

| What cannot be read | What the captain keeps |
| --- | --- |
| The purse alone | 0 silver, and everything else |
| The whole trade save | A new voyage with the starting silver, because no silver and no cargo would leave nothing to do |
| The whole log, company or story record | That record begins again, and the others stay. Finished stories can then be told and paid again |
| The list of finished stories, in a story record that can otherwise be read | None of them stays finished, so they can be told and paid again. The rest of the record stays |
| The name of one finished story | That story can be told and paid again. When only its choice, end, time or port is unreadable it stays finished |
| The wages owed | No debt |
| Any part of the commission in hand, or something its work needs | No commission. The experience, traits and friends stay, and the board has other papers |
| The experience that a carried trait needs | The other traits. This one can be taken up again once it is earned |
| The papers already paid | A paper that still hangs can be taken and paid again |
| The hunt, or any one number of its fight | No hunt. The rests stay, and the Kraken can be hunted again. The fight itself is checked near his ring, when its rules load. A hunt refused only there is cleared without a copy |
| The journal | The last deed that it held, unless its records were already written |

When there is no room for the repair, the voyage goes on in the page alone, the band says that nothing is saved, and the browser's records stay as they were.

**Two tabs.** Every rule reads the save again before it changes it. A [Kraken hunt](pve.md#solo-kraken-hunt) belongs to the last tab that took it up. Before each write that finishes a journal, a tab checks that no other tab has finished it meanwhile. Two tabs that write between one such check and its write can still lose a deed or part a payment from its reward, because browser storage has no lock that a synchronous rule can take.

**Rollback.** The previous release reads the same records and ignores the journal. A journal left by a page that closed halfway would then wait, and would be replayed over newer saves by a later upgrade. That needs a crash within the few writes of one deed just before the rollback. The other way round, a release drops what it does not know from a record that a later release wrote, such as a new good or officer. The copy under `.damaged-1` keeps it, and the band names the loss.

### Local development

`make lab-online` starts the database, Symfony and Mailpit, then recreates the lab with `LAB_MODE=online`. The Vite dev server proxies `/api`, `/ui/` and the account pages (`/login`, `/register`, `/account`, `/admin` and the email-link pages) to `API_PROXY_TARGET` (`http://php:80` in Docker), so the session cookie is same-origin. `changeOrigin` stays false: Symfony sees the dev origin as `Host`, so `ApiRequestGuard`'s same-origin check passes without loosening it. Confirmation emails arrive in Mailpit (`http://127.0.0.1:8602`). `make down` returns the lab to the demo, because `make lab-up` never recreates a running lab.

Without Docker: run the backend somewhere, then `API_PROXY_TARGET=http://127.0.0.1:8600 npm run dev:online` in `frontend/`.

`make journeys-online` runs the Playwright `online` project (`e2e/online.spec.ts`) against that stack after clearing the rate-limiter cache: the front door; registration, the Mailpit confirmation and sign-in into the Mediterranean game, joining the shared sea, buying grain at the Venice quay (purse and hold checked against `GET /api/v1/markets/{port}`), reloading and signing out; Harbour closed and recovery; a guest voyage (warning, the shared sea, a solo purchase, no `aos.*` or `maestrale.*` storage and no API call beyond the guest identity, movement and the session's market book, reload back to the front door, the Register link); the closed-guests front door (`guestPlay` set with `page.route`); and a captain and a guest in two browsers reading each other's nameplates. It is not part of `all`. CI runs the journeys tagged `@ci` ([online.yml](../.github/workflows/online.yml)).

## Conventions

Defined in [`frontend/packages/contracts/src/model.ts`](../frontend/packages/contracts/src/model.ts):

- Metres, seconds, radians. Knots and nautical miles are display-only.
- +x east, +z north, +y up. Headings clockwise from north. Wind direction is where the wind comes from.
- Ship-local axes: +x starboard, +y up, +z bow; design waterline at y = 0.
- glTF exports: metres, +Y up, ship bow along glTF +Z, origin at the waterline amidships.
- Hull support, draft, contact and depth-dependent wave equations are documented in [ship physics](ship-physics.md).
- Rendered pose = logical horizontal motion + cosmetic heave, pitch, roll and a bounded yaw offset. Visual quality never changes speed, grounding or position.
- Keep `scene.lights.length <= 4` in every 3D scene; dynamically loaded ships, visitors and landmarks must not add Babylon `Light` instances (see [Scene light budget](#scene-light-budget)).

## Scene light budget

Every 3D scene must keep `scene.lights.length <= 4` (Babylon's default `maxSimultaneousLights`): the skylight, the sun/moon directional light, and at most two static local lights (the player's stern lanterns at sea, or two quay lamps in a walkable port at night).

- **Do not add Babylon `Light` objects (`PointLight`, `SpotLight`, etc.) for dynamically loaded or repeated entities** such as NPC/remote ships, moored vessels, landmarks, props or visitors.
- **Why:**
  1. At the end of every `LoadAssetContainerAsync`, Babylon's `glTFLoader` raises `mat.maxSimultaneousLights` across every material in `scene.materials` to `scene.lights.length`. Stepping past 4 changes `#define MAXLIGHTCOUNT` on every `StandardMaterial` and `PBRMaterial` in the scene (coastline terrain, foliage, town buildings, wildlife, player ship), missing the effect cache and forcing full WebGL shader recompilations.
  2. Creating a `PointLight` and then scoping it via `includedOnlyMeshes` first attaches it to all existing `scene.meshes` inside the `Light` constructor and then removes it with `_markSubMeshesAsLightDirty(true)` (`defines._areLightsDisposed = true`). Under `KHR_parallel_shader_compile`, Babylon refuses to hot-swap the previous effect when `_areLightsDisposed` is set, so every lit mesh blanks out for one or more frames while the new shaders compile (making the ship and entire coastline vanish and redraw).
- **Pattern to follow:** Evaluate fixed, non-shadow-casting local light pools analytically inside the entity's material plugin uniforms (as [`sternLanterns.ts`](../frontend/packages/ships/src/sternLanterns.ts) does for `traffic`, `captainAshore` and `shaderLanterns` hulls across `CanvasMaterial` and `CrewMaterial`), or use emissive geometry and the water shader's packed lamp positions. Covered by [`sternLanterns.test.ts`](../frontend/packages/ships/src/sternLanterns.test.ts).

## One frame and one fixed step

![One frame and one fixed step](diagrams/frame-and-step.svg)

_Whole 1/30 s physics ticks above the boundary; cosmetic work once per render frame below it; HUD and audio at 10 Hz. The figure follows the island fixture's `lab.ts`; the Mediterranean game advances the same fixed step in `atlas/sailing.ts`._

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

An order from the captain does not wait for the next fixed step or HUD turn. In `atlas/sailing.ts` the drawn rudder and [`HelmFeel`](../frontend/apps/ocean-lab/src/atlas/helmFeel.ts) read the helm every render frame, and an order publishes the readings with the next frame instead of the next 5 Hz turn. The simulator still consumes the same order on its own step. `inspect().felt` returns what the last frame showed of the rudder, sails and view, for measuring response times. See [how the view answers the hand](navigation-and-hud.md#how-the-view-answers-the-hand).

## GPU acceleration

The client renders through WebGL 2. Babylon’s [Engine setup](../frontend/apps/ocean-lab/src/lab.ts) checks the WebGL version. The [ocean material](../frontend/packages/ocean/src/ocean.ts) binds [vertex and fragment shaders](../frontend/packages/ocean/src/waterShader.ts) for wave displacement, water lighting, foam and wakes. A hardware WebGL implementation runs those shaders and draws the scene on the player's GPU. The CPU still advances the 30 Hz sailing model, checks terrain and hull contact, samples waves for buoyancy and prepares scene data. WebGPU and FFT remain optional experiments.

Press **F3**, select **Download profile JSON** and inspect [`gpu.renderer`, `gpu.webglVersion` and `display`](../frontend/apps/ocean-lab/src/profile.ts). An Intel, AMD or NVIDIA device name indicates the adapter used. SwiftShader or llvmpipe indicates software rendering. A masked renderer leaves hardware use unconfirmed. WebGL 2 alone does not establish hardware acceleration. Low reduces render resolution and detail. Changing quality must preserve the same horizontal voyage.

Dated frame-time windows and GPU timer results are in [rendering reviews and measurements](rendering-measurements.md).

## Loading

The page shows a plain loading note from `index.html` itself, then the helm, then the sea. [`vite.config.ts`](../frontend/apps/ocean-lab/vite.config.ts) names one file for each stage and `index.html` asks for all of them at once, with the coastline, the brig and her crew.

| File                               | Holds                                                                                                                                             | Fetched                                                                    |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `index`                            | Vue, the front door or the demo start                                                                                                             | First                                                                      |
| `helm`, `shared`                   | The interface. It never imports the engine, so it appears before the engine has loaded                                                            | With the page                                                              |
| `engine`                           | Babylon and the shader modules of [`shaders.ts`](../frontend/apps/ocean-lab/src/atlas/shaders.ts), which it would otherwise fetch a few at a time | With the page                                                              |
| `voyage`, `charts`                 | The sailing scene, and the ports and lanes it reads                                                                                               | With the page                                                              |
| Chart, town visits, market dialogs | [`later.ts`](../frontend/apps/ocean-lab/src/atlas/later.ts)                                                                                       | One at a time, in idle time after the helm is ready. The chart comes first |

- **Models are gzipped in the build**, because a static host sends `.glb` files as they are. `unpack` in `@aos/contracts` opens them, and leaves a plain file from the dev server alone. The wildlife view reads its own files uncompressed.
- **Images decode off the main thread** where the browser honours the options that keep data in the alpha channel intact ([`assetLoading.ts`](../frontend/apps/ocean-lab/src/assetLoading.ts)). Every ship uses one decoded copy of each ship texture.
- **Other ships are built one after another**, nearest first. A new coast tile is built hidden, a step a frame, and replaces the old one when complete.
- **A worker draws the chart's coast.** The coast around the ship is drawn once in idle time, and the last picture stands in while a new one is drawn ([chart drawing](chart-performance.md)).
- **The start holds only the small chart.** Whatever `chart.ts` imports is in the first download, so code for the opened chart belongs in `chartDraw.ts` or the files it imports. The start imports `towns` from `atlas.json` by name, never the whole file: its 953 empty landings come with the opened chart, as `virtual:shore-sites` from `vite.config.ts`. The [commissions](commissions.md#when-the-words-load) are split the same way: their rules start with the game and their words come later. A chart whose files fail, or take longer than six seconds, leaves a note over the sea, and the same button or key tries again ([`useLateChart.ts`](../frontend/apps/ocean-lab/src/atlas/useLateChart.ts)). The log, a story, the cargo list, the market book, the news of a town in trouble and the provisions of an outpost do the same ([`lateWindow.ts`](../frontend/apps/ocean-lab/src/atlas/lateWindow.ts)): under an open window the helm rests, so one that cannot open closes itself.
- **Docking builds the quay behind its panels.** A worker lays the masonry ([`quay.worker.ts`](../frontend/apps/ocean-lab/src/port/quay.worker.ts)) and the townspeople are tailored in 8 ms slices ([`slices.ts`](../frontend/apps/ocean-lab/src/port/slices.ts)). The scene's shaders are requested the same way before its first picture. When a release has removed the worker's file, the page lays the masonry itself.
- **The sound's noise loops** are made in idle time, because the first key press starts the sound.
- **The host** compresses scripts and styles and lets browsers keep `build/` files and `?v=` addresses for a year ([`.htaccess`](../backend/public/.htaccess)). `index.html` is always checked again.
- **Data for reading comes later.** `light-data` in `vite.config.ts` takes the `note` and `about` of every shared data file out of the bundle, and the sources of the places of note. Their blurbs and the stories of the goals are `virtual:place-blurbs` and `virtual:goal-stories`, which only the chart and the log import.
- **The budget**: CI runs `node tools/repo/check-download.mjs frontend/apps/ocean-lab/dist` after the build and fails when the files named by `index.html` outgrow it. `npm run check` does not build, so run both after adding code or data to the start.

## Frame pacing

The frame loop takes its time from `document.timeline`, the moment the display frame began. `performance.now()` also counts how late the callback ran, which shakes the motion. The ship is interpolated between 30 Hz steps and the camera eases by elapsed time, so a voyage looks the same at every refresh rate ([test](../frontend/apps/ocean-lab/src/smoothMotion.test.ts)).

On automatic graphics [`ResolutionPacer`](../frontend/apps/ocean-lab/src/atlas/resolution.ts) answers a slow graphics card in this order: a softer 3D picture, a simpler preset, then an even 30 frames a second. An even 30 looks smoother than an uneven 40. The pacer first measures how often the display itself shows a picture, by leaving out four single frames, and never paces a machine that already keeps up with it. So a 40, 48 or 50 Hz display runs at its own rate, which cannot be halved without falling far below 30. A simpler preset that does not help is given back before the pace is held. A failed try at a sharper picture or the full rate waits one, then four, then ten minutes before the next, so a warm phone does not change picture every minute. A preset the player chose is never paced. A town is built at the preset the sea was drawn at when the captain went ashore, and is not paced itself.

Medium draws one pixel for each CSS pixel on a computer. A phone's page is small, so there Medium draws up to 1.5 pixels each way and still fills less than a 1280 × 720 window. Low draws two thirds of a pixel each way and High up to two.

## Entering port after an update

GitHub Pages replaces content-hashed files when a new release is published. A crew still at sea on the previous build could request a retired JavaScript or CSS file the first time they docked. The voyage therefore fetches the port UI and its styling soon after the helm is ready ([loading](#loading)). The second scene and captain are still created on demand. Older tabs showing “Couldn’t load the harbour” can choose **Return aboard**, reload the page and go ashore from the saved berth. Keep site data to preserve the voyage.

Going ashore waits at most six seconds in the dark for the town's file and its first picture together, under reduced motion too. Only time in which the page answers counts: a long freeze, as when a slow machine draws the first frames, costs one second. A failed file is asked for once more by itself. After that the ship keeps her berth, the helm says that the town did not load, and the same button tries again ([`useVeil`](../frontend/apps/ocean-lab/src/atlas/useVeil.ts)).

The [client build](../frontend/apps/ocean-lab/vite.config.ts) fingerprints each captain and hull model and each ship texture separately. The [model loader](../frontend/apps/ocean-lab/src/modelAssets.ts) adds the first 16 hexadecimal digits of the file’s SHA-256 digest to its URL, including external textures referenced inside a hull. The paths stay relative to the demo. This keeps older cached meshes from silently dropping the skipper’s saved appearance when a player returns after an update. Unchanged art keeps its cache key. Restart Vite after regenerating art locally so it reads the new digests.

## Verification

The project skill [`.claude/skills/ocean-lab-verify`](../.claude/skills/ocean-lab-verify/SKILL.md) is how a change to the client is proved in the running app: start/doctor/stop scripts that let several git worktrees run their own client side by side, journey recipes (helm, approaching land and hull contact, waypoints and chart, compass and HUD, quality presets, reduced motion, weather and weather transitions, sail cloth, shader/CPU wave agreement, wakes, cargo load, ship LOD, NPC traffic, sound, context loss, soak, profile export) concept-art captures with side-by-side comparison sheets and the [before/after visual review](#visual-review). Read its feature map before changing a package, and run the recipes your change touches.

The [island test fixture](island-fixture.md) exposes a client-only test surface for this: URL start parameters and `window.__aosLab.control` ([`control.ts`](../frontend/apps/ocean-lab/src/control.ts)), validated and bounded, including a pausable clock, `step(seconds)` that advances the simulation in whole fixed steps independent of rendering, and a read-only `inspect()` of render state (blended weather, ship LOD and attitude, cloth, particles, wakes, traffic). The fixture has no backend, so this surface grants nothing. The Mediterranean game does not load it: online, the server owns position, weather and time.

### Visual review

A change to how the game looks is approved by the maintainer from before/after pictures, so the pictures must differ only where the change differs. `review.sh <base-ref>` ([recipe](../.claude/skills/ocean-lab-verify/journeys/visual-review.md)) renders a fixed shot list ([`shots.json`](../frontend/e2e/review/shots.json): sea, ship, shore, town and land, in the island fixture and in the Mediterranean game) on the base commit and on the checkout, and compares a pair only when both sides read back the same framing.

The island fixture is framed through its existing test surface. The Mediterranean game had none, and its picture depended on the wall clock: the sun, the town's lit windows and smoke, the weather fallback and the ship's saved position. It now has a capture hook, with these limits:

| Rule             | How                                                                                                                                                                                                                                                                  |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Development only | [`captureShot.ts`](../frontend/apps/ocean-lab/src/atlas/captureShot.ts) answers only under `import.meta.env.DEV`, and [`capture.ts`](../frontend/apps/ocean-lab/src/atlas/capture.ts) is imported dynamically behind the same constant, so a build contains neither. |
| Solo only        | Refused with `?mp=1` and whenever the game runs online. The server owns position, weather and time there, and the hook is not a way round it.                                                                                                                        |
| No persistence   | A shot uses an in-memory store. It reads no save and writes none, and records no sightings.                                                                                                                                                                          |
| Own clock        | `utc` fixes the instant and `t` the simulation time; the game's clock is `utc + (time − t)`. Nothing in a shot reads `Date.now()`.                                                                                                                                   |
| Bounded input    | Every parameter is validated against a range. An invalid shot, or a position where the brig cannot float, is refused with a message instead of being rendered somewhere else.                                                                                        |

`window.__maestrale.capture` has three calls. `step(seconds)` waits until the coast tile under the ship has loaded, starts the hull's wave response again from that sea, then advances the simulation in whole fixed steps without drawing. `settled()` resolves once the scene has loaded, its mesh and draw counts have stopped changing and two full-resolution frames have been drawn; it then stops drawing, so the screenshot shows exactly that frame. `state()` reads back the pose, the hull's heave, pitch and roll, the camera, clock, environment, preset, render size and scene counters, which the runner stores beside the picture.

Decisions:

- **One harness for both sides.** The base commit is rendered in its own worktree and Compose project, with the checkout's shot list, runner and Playwright configuration mounted over its own. A change to a framing can therefore never look like a change to the game.
- **Pairs are refused, not approximated.** Definitions, viewport and preset must be equal, and the read-back framing must agree to 10⁻⁶. A first trial showed why: stepping the ship before the coast tile had loaded put it on a different wave at Venice, moving the camera 6 cm and one mesh out of view. The check refused the pair and the hook was fixed to wait; the tolerance stayed. What the read-back does not cover (sail cloth phase, wake foam) is caught by rendering one commit twice: `review.sh HEAD` must report no change, and did find a second ordering fault in the runner that way.
- **Captures are kept per commit** under the git-ignored `frontend/lab-captures/review/<sha>/`, so several slices cut from one base share its BEFORE. Uncommitted work is labelled `<sha>-dirty` and never reused.
- **A base older than the hook** can frame only the island fixture. The run says so and pairs what it can.
- **Counters, not timings.** The report shows draw calls, active meshes, meshes, materials and textures on both sides. The run uses software GL, so it records no frame time.

## Related specifications

### Wind and sailing

The [wind physics specification](wind-physics.md) records the current true-wind speed model, apparent-wind and heel equations, hull polars, sail plans, weather multipliers and waypoint steering limits. The current pilot alternates tacks and checks for hazards. Global pathfinding remains a proposal. Use its numerical fixtures and the existing verification journeys when changing sailing behaviour.

### Ship physics and loading

The brig uses eight weighted waterline samples. The other hulls use a three-point tripod on low quality. Cargo mass sets equilibrium draft and the natural periods of heave, pitch and roll. The portable 30 Hz sailing step uses the same draft for shallow-water resistance, footprint grounding and hull contact. [Physics model, tuning and trials](ship-physics.md#9-implemented-lab-model)

## Seams

- `ShipMotionSource`: the island fixture and the solo voyage step the ship with `LocalShipSimulator`; on the shared sea the browser follows server-approved plans instead ([movement sync](movement-sync.md)).
- `WorldQuery`: pure terrain access that the server can mirror for path validation.
- `@aos/ui` components and `ChartData` drive the HUD and the chart screen.
- Regions are loaded by id (`createWorld({ regionId })`), so more regions are data, not code. Adding regions must not change per-frame cost near the player.

## Quality bar

- Visuals are judged against the concept art at the same camera distances (close, medium, far zoom are one continuous camera).
- Use deep Babylon imports (`@babylonjs/core/Meshes/Builders/groundBuilder`), never the `@babylonjs/core` root, to keep the bundle small. Lint enforces this in the packages and the app.
- `make check` (lint, format check, typecheck, unit tests) must pass before every push. `make e2e` runs the browser smoke test (software WebGL: not performance evidence). For visual work, `make journeys` runs two quick browser checks. See [local verification](quality.md#local-verification) for filters, `make journeys-full`, captures and soaks.
- The package boundaries in the table above are lint rules. Commands, rules and CI are described in [code quality gates](quality.md).
- Profile on the reference Windows machines listed in [decisions](decisions.md); record browser, GPU, resolution and preset with every frame-time figure. The diagnostics panel (F3) exports a profile JSON with whole-session p50/p95/p99 and long frames ([recipe](../.claude/skills/ocean-lab-verify/journeys/profile-real-hardware.md)).
- Every imported or generated asset is listed in `docs/provenance/` with author, tool, source and licence.
