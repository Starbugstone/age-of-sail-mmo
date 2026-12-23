# Architecture and deployment

## From the demo to the online game

The [single-player demo](gameplay-demo.md) runs as static files on GitHub Pages. The lab owns its simulation, test hooks and local saves. Keep the visual packages, chart, shared definitions and deterministic test cases when introducing the game client. Replace the local trading authority and local motion source at the application boundary. Never promote a lab save to an account.

A small persistent trading world is plausible on the proposed stack because markets can advance on demand and sailing can follow bounded plans. The main uncertainties are responsiveness under correction, concurrent writes to a popular market, crowded scenes, moderation and actual shared-hosting limits. Measure the effort to produce one reusable port and one ship before committing to a larger catalogue. Neither a large MMO nor a particular concurrent population has been demonstrated.

| Milestone | What to prove before expanding |
| --- | --- |
| M0 | Session ownership, UTC clock, durable state, safe migration and a working restore. Email accounts, the admin panel and the deployment pipeline exist ([backend](../backend/README.md)). |
| M1 | Racing purchases, retries and restarts preserve inventory, funds and ledger invariants |
| M2 | [Two browsers](presence.md#first-two-browser-trial) agree on movement, location, trades and chat through delay and reconnect |
| M3 | Repeated port transitions, populated scenes, production operations and recovery work under the measured load |

Keep the browser demo independent during this work. The architecture below describes the planned online service.

## Shared hosting first

```
Browser: Babylon.js + Vue 3 + TS + Vite
  | HTTPS JSON, static assets, adaptive short polling
Symfony/PHP request handlers (stateless between requests)
  | Doctrine DBAL/ORM, InnoDB transactions
MariaDB: canonical world, economy, character, movement, chat
  ^ bounded cron: half-hourly weather publication, event scheduling, retention, rollups, backups
```

Serve the compiled frontend, original/licensed glTF models, compressed textures and audio as cacheable fingerprinted static files. Render at client frame rate. Use a same-origin API where possible. Symfony production mode, OPcache, warmed caches, minimal DBAL projection queries for high-frequency endpoints; avoid hydrating big ORM graphs. Keep PHP requests short. Authentication is established once using secure, HttpOnly, SameSite cookies or scoped access tokens; apply CSRF protection when using cookies, rate limits and authorization. Avoid PHP session locks serialising presence polls and user actions: the backend stores sessions in MariaDB without row locks ([backend README](../backend/README.md#sessions-and-csrf)). Never expose secrets, live database credentials, logs or account details in the public repo.

Local development: Docker Compose with PHP, MariaDB, Mailpit and frontend build tooling. Production uses the hosting account's pull deployment, described in the [deployment runbook](deployment.md): CI validates the commit, the host builds the release with its compiled assets and PHP dependencies, migrates, checks `/api/health` and keeps rollback releases. Back up before migrations. Point the domain at Symfony’s public directory. Use isolated database/user and production secrets outside the web root/repository. Cron jobs bounded in time, non-overlapping and logged. Verify hosting plan, terms, actual quotas, database access and backup recovery before public alpha. Don't put Node or Docker on the critical production path.

## Client rendering and sailing simulation

The standalone Babylon.js/TypeScript lab already uses [WebGL 2 acceleration](client.md#gpu-acceleration) without an API. Optional WebGPU and FFT experiments must preserve a tested WebGL 2 path. Separate the portable, deterministic horizontal sailing model from visual ocean shaders, heave/pitch/roll, rig deformation, wakes, particles, camera and audio. Profile render/GPU frame time, asset load, memory and crowded-port performance; scale reflection resolution, wave detail, shadows and effects before lowering gameplay clarity. Use glTF instancing/LOD, compressed textures and lazy zone loading. See [art direction and sailing](art-and-sailing.md) for presets and acceptance gates.

Use a versioned server-timed weather snapshot (region, effective time, wind vector, sea state and visual wave seed/parameters). The server decides allowed speed, acceleration/turn limits, path, position, cargo effects, docking, damage and encounter outcomes; the client predicts and renders without trusting client-reported velocity or buoyancy. Encode accepted horizontal trajectories as bounded timed segments (with acceleration/curvature where justified) and evaluate the same versioned movement model on both sides. Server integration/trajectory construction happens on commands and state queries, never at render frame rate. Shared deterministic fixtures and tolerances verify PHP/TypeScript parity; stale weather versions and invalid routes must be rejected or reconciled. No per-frame ocean data or physics telemetry is required on the network. A visual quality change must never change gameplay speed, damage, proximity or docking.

![Server and client authority](diagrams/authority-split.svg)

*Authority split: what the server will decide, what each browser draws, and how segments and weather revisions cross the network without per-frame traffic. Code layout: [package map](diagrams/package-map.svg).*

## Mediterranean weather and daylight

The [Mediterranean chart](mediterranean.md) has geographic port and sea stations. The server clock follows real UTC at 1× speed, independent of voyage scaling. The server uses the date and coordinates to calculate local sunrise and sunset as UTC instants. Use the region’s time zone for local clock displays. Daylight advances continuously between weather updates, even during an outage.

Every five minutes a bounded, non-overlapping PHP cron job checks a shuffled sixth of the points for forecast renewal. Every half hour it samples all the forecasts. The provider is MET Norway Locationforecast, chosen on 2026-12-13 for its free commercial-use licence; its forecasts are cached per point and refetched only as its terms allow ([provider](weather-service.md#provider)). Keep credentials server-side. Validate timestamps, units and ranges, then publish each region’s wind, sea state and sky conditions atomically to MariaDB with a revision, observation time and effective UTC time. On timeout or invalid data, keep the last good snapshot, mark it stale and retry on the next scheduled pass. Use a shared fallback preset if the region has no history.

Use the API’s regional wind direction and sustained speed for [true wind](wind-physics.md#3-true-wind-versus-apparent-wind) in route validation and prediction. Convert the bearing the wind blows **from** to radians clockwise from true north (`fromRad` in `[0, 2π)`). Convert speed to m/s (`speedMs`), reject negative or nonfinite values and cap gameplay wind at the model’s configured limit. Keep reported gusts separate from sustained speed and the model’s [gust multiplier](wind-physics.md#10-regional-weather-and-gusts).

Accept zero speed as calm even without a bearing. If speed is missing or a nonzero wind lacks a bearing, use the stale-data fallback.

Serve weather from the cache without calling the provider during player requests. Include the regional snapshot and sunrise and sunset times alongside server UTC in normal sync responses on entry, change or reconnect. Apply new conditions from their effective time without rewriting completed travel. The server validates navigation and the browser predicts and renders from the same revision.

## Transport decision

Short HTTPS requests are the baseline. SSE is server-to-client only and still needs POSTs; long polling and PHP-based SSE may hold shared-hosting entry-process slots. Do not rely on SSE, Mercure, WebSockets, Redis, a persistent Node process or unsupported daemon until O2switch explicitly supports the use and a real load test verifies it. Optional later transport: Oracle VPS WebSocket gateway, with a versioned protocol and authenticated internal API for canonical writes. Keep one authority for movement, inventory, money and chat recipient selection; no second mutable source of truth. If Oracle is unavailable, polling remains functional. No paid VPS planned.

## Capacity and monitoring

One /presence/sync includes player heartbeat, nearby player snapshot and chat inbox. One HTTP request per poll, not per entity. Typical design defaults: 2 s active port, 3 s active sailing, 8 s idle foreground, 20 s background/AFK if still connected. Slow down with jitter/backoff, keep one poll in flight, stop while offline; don't let retries stampede. Movement/chat submissions and markets add traffic. Assume 50 online clients all at 2 s = 25 presence requests/s = 90,000/hour; 100 at 2 s = 50/s. If an illustrative 2 KiB compressed response, 25/s is ~50 KiB/s or ~176 MiB/hour of response bodies (headers, input and assets excluded). Neither is a measured capacity figure. A [local simulation](hosting-estimate.md) gives costs per call and a cautious estimate. The actual bottlenecks are likely PHP/bootstrap, MariaDB query/lock latency, write amplification, I/O and cPanel entry-process limits, not GPU rendering.

Use bounded nearby queries by scene/cell and distance, small public records, full snapshots first, indexes, retained chat inbox, rate limits and capped local density. Only persist meaningful accepted movement actions and throttled heartbeats, not 60 FPS positions. Avoid full-world broadcasts. Snapshot target: p95 payload <= 10 KiB compressed in normal zones; measure rather than assume. Cap returned entities and support stable nearest selection; avoid frequent spawn/despawn flicker with hysteresis.

Benchmark locally and then only within hosting terms and agreed resource limits: start 2, 5, 10, 25, 50 simulated users; test one packed port and dispersed ocean, movement/chat/trades plus existing site activity. Gate proposed alpha at p95 presence handler latency <= 250 ms, p95 end-to-end message delivery <= poll interval + 1 s under normal conditions, <1% errors, zero stock/ledger violations, no sustained throttling or impact on other hosted sites. These are proposed goals, not measured facts. If exceeded, profile, reduce polling, optimise queries, adjust density or stop expansion. Do not assume the account can sustain 50 or more users.

## References

- O2switch Symfony deployment: https://faq.o2switch.fr/guides/php/heberger-application-symfony/
- O2switch resource monitoring: https://faq.o2switch.fr/cpanel/mesures/suivi-usage-ressources/
- MariaDB locking: https://mariadb.com/docs/server/reference/sql-statements/data-manipulation/selecting-data/for-update (see MariaDB documentation if link changes)
- SSE transport: https://developer.mozilla.org/en-US/docs/Web/API/EventSource
- Babylon.js: https://www.babylonjs.com/
