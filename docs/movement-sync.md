# Movement sync: server-approved sailing plans

First slice of the [two-browser trial](presence.md#first-two-browser-trial). It replaces client-reported positions with server-approved plans that every browser evaluates locally. This follows the [time-based movement decision](presence.md#decision-time-based-movement-not-frame-synchronisation). All numbers come from [`shared/data/sailing/movement.json`](../shared/data/sailing/movement.json) and are tuning defaults.

Scope of this slice: one sea scene (`sea:mediterranean`), heading-and-sail intents, nearby roster, leases, session epochs and reconnect. Docking, ports, chat and the segment-cell index come later.

## How it works

1. The browser **joins** a scene. The server claims control for that tab with a new **session epoch** and issues a plan from the ship's last authoritative pose.
2. The helm sends **intents**: a target heading, sail setting and oars. It never sends a position, speed or time. Intents are rate-limited and coalesced on the client (at most one every `intentMinIntervalMs`).
3. For each intent, the server evaluates the current plan at server time *now*. That pose is the start of the new plan. It plans a bounded turn and a cruise from the hull polar, cargo and server wind. The plan is clipped at the coast, the chart edge and the lease. Weather steps do not cut it: a plan keeps the wind it started with, for at most `segmentMaxMs`, and the next plan reads the new wind. The server stores the plan and returns it.
4. Every `pollMs` the browser **syncs**. The server reissues the plan when it ends within `renewWithinMs` (which also renews the lease), renews the lease alone when `leaseHeartbeatMs` has passed without a reissue, and returns the own plan, the nearby roster with their plans, and the server time.
5. Each browser evaluates every plan at its estimate of server time, every frame. The owner reconciles its local simulator to its own plan. Remote ships blend from where they are drawn to their new plan.

No request is per-frame. A ship writes about once per reissue (every 18 to 21 s) plus once per accepted intent. A ship stopped at the coast writes once per heartbeat.

## Trajectory

A plan is a start pose and a list of legs. Within a leg the yaw rate is constant and the water speed approaches a target exponentially. That is the same response as the local [sailing model](../frontend/packages/sailing-model/src/model.ts), so the position has a closed form. Evaluating a plan needs no hull data and no tick loop.

```json
{
  "v": 1, "actorId": 12, "sceneId": "sea:mediterranean", "epoch": 3, "rev": 17,
  "t0": 1797163200000,
  "start": { "x": 400.0, "z": -200.0, "h": 0.07516, "v": 4.4 },
  "legs": [
    { "ms": 900, "w": -0.25, "vt": 4.1, "tau": 13, "s": 1.35 },
    { "ms": 28200, "w": 0, "vt": 4.9, "tau": 4.4, "s": 4.3 }
  ],
  "endMs": 1797163229100,
  "end": "open",
  "wind": { "rev": 4471, "fromDeg": 244, "kn": 13, "sea": "breeze", "source": "met-norway", "stale": false },
  "intent": { "seq": 4, "headingDeg": 90, "sails": "full", "rowing": false }
}
```

| Field | Meaning |
| --- | --- |
| `t0`, `endMs` | UTC server milliseconds. `endMs = t0 + Σ legs[].ms` exactly. |
| `start` | World metres (+x east, +z north), heading `h` in radians clockwise from north in [0, 2π), water speed `v` in m/s |
| `ms` | Leg duration, positive integer milliseconds |
| `w` | Yaw rate, rad/s, positive = starboard (clockwise) |
| `vt`, `tau` | Target water speed (m/s) and response time (s, > 0) |
| `s` | Travel scale: world metres per metre of water travel (`voyage.json` ground and hard-turn scales) |
| `end` | Why the plan stops: `open` (segment length), `lease`, `coast` or `edge` |

For a leg starting at pose (x, z, h, v), at local time T seconds:

- h(T) = wrap(h + wT)
- v(T) = vt + (v − vt)·e^(−T/τ)
- dz + i·dx = s · e^(ih) · [vt·I(0, w, T) + (v − vt)·I(1/τ, w, T)]
- I(a, w, T) = (e^(cT) − 1)/c with c = −a + iw. When |c|·T < 1e-6, use I ≈ T + cT²/2.

Evaluate a plan at time t by clamping t − t0 to [0, endMs − t0] and folding legs in order. At or after `endMs` the ship holds the final position and heading with speed 0 and `moving: false`. A plan never extrapolates past its end, so a client whose polls stop sees the ship stop, not run on.

The server rounds a plan when it builds it: start x and z to 0.001 m, h to 1e-6 rad, v to 1e-4 m/s, leg w, vt, tau and s to 1e-6. It stores and sends the same rounded values, so both sides evaluate identical inputs.

**Parity.** [`tools/sailing/trajectory-parity.mjs`](../tools/sailing/trajectory-parity.mjs) checks the closed form against a 0.1 ms numerical integration, then writes [`trajectory-parity.json`](../shared/data/sailing/trajectory-parity.json). PHPUnit and Vitest replay it, and both evaluators must match within 1e-6 m, 1e-9 rad and 1e-9 m/s.

## Planner (server)

Pure PHP. It is ported from the TypeScript sailing model: `polarFactor`, `passageTarget`, `responseTimeSec`, `cruisingYawRate` and `travelScale`. Inputs are the start pose, the intent, the hull, the cargo fraction, the wind and the limit time `min(now + segmentMaxMs, leaseUntil)`.

- **Target speed** at heading h: `max(rowing target, passageTarget(polar(true wind angle)))`. The rowing target is `rowingSpeedMs / massRatio^0.22` when oars are ordered.
- **Turn.** If the target heading differs by more than 1e-4 rad, the yaw rate magnitude is `cruisingYawRate × authority`. Authority is `clamp(0.04 + v / (0.49 · maxSpeedMs), minHelmAuthority, 1)`, taken at the start speed. The duration is rounded up to whole milliseconds and the rate is then recomputed so the turn lands on the target. The turn is split into chunks of at most `turnChunkDeg`. Each chunk takes its target speed from its mid heading, so turning through the no-go sector loses way. Each chunk uses the hard-turn travel scale.
- **Cruise.** A straight leg (w = 0) at the target heading until the limit time, using the ground scale.
- **Response time** per leg: `accelTimeSec × inertia` when speeding up, and `coastTimeSec × inertia` when slowing (× `furledCoastFactor` when furled).
- **Coast and edge.** Read the [indexed shoreline](mediterranean.md#shared-chart-contract) for the ship’s current northing. Sample the plan after `t0` every `coastSampleMs`, shortened so a sample never spans more than `coastSampleMaxM` at the hull's top world speed. Allow half the hull diagonal plus four times loaded draft for turning and shoal clearance. Existing closer poses may pivot or move outward. At the first sample that violates this clearance, is inside a chart coastline ring or within `edgeMarginM` of the chart bounds, cut the plan back to the previous sample. Set `end` to `coast` or `edge`. The ship then stops dead at that point. Run-out braking and depth from `tiles.bin` are follow-ups.

Not modelled yet: yaw acceleration ramps, turn drag, shoals, gusts and sweep deployment time. The owner's local simulator still has them, and reconciliation absorbs the difference.

**Wind.** The [Mediterranean manifest](mediterranean.md) selects the [regional field](weather-service.md#consuming-it) at the ship's authoritative position. Each plan keeps its starting wind until the next issue. Sync samples the current position. The client also checks direction, speed, sea state, source and staleness because adjacent samples can share a revision. Regional plans and sync replies carry provider and freshness for credit and warnings. Older stored plans may lack these fields. The scripted wind clock is retained for isolated planner tests.

## API

All JSON, signed-in players only, with the existing same-origin guard. Errors use the usual `{"error": {"code", "message"}}` body.

| Method and path | Body | Answer |
| --- | --- | --- |
| POST `/api/v1/movement/join` | `{sceneId, hullId, joinId?, resumeEpoch?}` | `{serverTimeMs, epoch, leaseUntilMs, nextPollMs, plan}` |
| POST `/api/v1/movement/intent` | `{epoch, seq, headingDeg, sails, rowing}` | `{outcome: "accepted" \| "stale", serverTimeMs, leaseUntilMs, plan}` |
| POST `/api/v1/movement/sync` | `{epoch}` | `{serverTimeMs, leaseUntilMs, nextPollMs, plan, wind, roster: [{actorId, name, hullId, plan}]}` |
| POST `/api/v1/movement/leave` | `{epoch}` | `{serverTimeMs}`. The ship stops where it is and goes offline. |

| Error code | Status | When |
| --- | --- | --- |
| `not_joined` | 409 | No movement row for this captain |
| `superseded` | 409 | `epoch` is older than the stored epoch: another tab joined later. Also answers an automatic re-join (`resumeEpoch` set) from a tab whose `joinId` no longer holds the ship. |
| `lease_expired` | 409 | The lease ended. Join again. |
| `scene_unknown`, `hull_unknown` | 422 | Not in the world data or ship catalogue |
| `validation_failed` | 422 | Bad body (heading outside 0–360, unknown sail setting, negative seq) |
| — | 429 | Rate limit: `movement_intent` (8, then 4 per second) or `movement_sync` (10, then 5 per 10 s) |

**Join** resumes from the stored plan evaluated at `min(now, endMs, leaseUntil)`, which is the frozen final pose after a disconnect. A captain with no row spawns at the chart `spawn` in `manifest.json` at rest. Join increments the epoch, so the older tab gets `superseded`: this is the explicit session transfer. If the old lease is still live, the stored intent carries over. Otherwise the new plan holds the current heading with furled sails.

**Join identity.** `joinId` (8 to 64 characters of `[A-Za-z0-9_-]`) names the tab. A tab makes one when it opens and sends the same value on every join, retries included. `resumeEpoch` goes only on an automatic re-join, with the epoch the tab last held; a join the player starts omits it. Under the row lock:

1. Same `joinId` and scene, unless the lease is dead and `resumeEpoch` names the stored epoch: the join is a retry or a late duplicate. It answers the stored epoch and plan and writes nothing. A replay can carry a dead lease (`leaseUntilMs` ≤ `serverTimeMs`); the client then re-joins at once with `resumeEpoch`. Starting a new epoch here instead would let a join that lands after the lease supersede the tab that sent it.
2. A different `joinId` with `resumeEpoch` set: another tab joined since. It answers `superseded`, and the client stops and says so.
3. Otherwise (no `joinId`, a fresh tab, a scene change, or the same tab re-joining its dead epoch with `resumeEpoch`): a new epoch as described above.

Without this, a timed-out join that landed late, or an automatic re-join racing a newly opened tab, took the ship from the wrong tab. [`tools/sync-model`](../tools/sync-model) checks both variants (`joinFix`).

**Intent** with `seq` ≤ the stored sequence for this epoch answers `stale` with the current plan and writes nothing. That covers retries and intents that arrive out of order. The sequence restarts at 0 on each join, so the first intent of an epoch uses `seq` 1 or more. An accepted intent also renews the lease.

**Sync** writes only when the plan ends within `renewWithinMs` (reissue it from the evaluated pose with the stored intent, renewing the lease) or, when it did not reissue, when `leaseHeartbeatMs` has passed since the last lease renewal. Otherwise it only reads. A plan stopped at the coast or the edge is not reissued until a new intent, and a reissue whose `endMs` would not pass the stored one is dropped, so a grounded ship writes only its heartbeat. The roster lists other captains in the same scene with a live lease, at most 200 candidates from the `(scene_id, lease_until_ms)` index. It keeps those whose plan, evaluated at *now*, lies within `interestRadiusM` of the caller, nearest first, capped at `rosterLimit`. It never sends email, IP or intent fields of other players.

**Ship and cargo.** An uncommissioned player can trial a catalogue hull. The first successful Mediterranean trade commissions the starter brig. On join, the server checks the commissioned hull and loads the weight of the captain’s cargo under the movement lock. A [quayside trade](economy.md) updates the load for subsequent plans in the same transaction. The current short plan keeps its original load.

## Storage, locks and failure cases

Table `movement_actor`, one row per captain: `user_id` (PK, FK cascade), `scene_id`, `hull_id`, `join_id` (the `joinId` that started the epoch, `''` when none), `load_permille`, `epoch`, `revision`, `intent_seq`, `intent` (JSON), `plan` (JSON, exactly what clients receive), `plan_end_ms`, `lease_until_ms`, `lease_renewed_ms`, `updated_at_ms`, index `(scene_id, lease_until_ms)`. The migration only adds this table. Its `down()` drops it and loses last positions, not accounts.

Join, intent, sync and leave each lock the captain's row (`SELECT … FOR UPDATE`, or the gap lock for a first join) in one short transaction. Nothing else is locked, so captains never wait on each other. The roster read runs after the commit without locks. A slightly stale roster is fine because each plan carries its own times.

Every call checks, in this order: the row exists (`not_joined`), the epoch is current (`superseded`), the lease is live (`lease_expired`), then the intent sequence (`stale`). `leave` writes an empty plan stopped at the current pose with `rev + 1` and ends the lease, so later calls of that epoch answer `lease_expired`.

**Outage tolerance.** The lease is renewed by every reissue (every 18 to 21 s while polling at `pollMs`) or by the heartbeat (at most `leaseHeartbeatMs` + `pollMs` = 23 s apart). With `leaseMs` 50 s a visible tab therefore survives at least 27 s of failed requests before its captain leaves rosters. A hidden tab polling every `hiddenPollMs` renews at most 30 s apart and survives at least 20 s. The client's error backoff must stay under those figures.

| Case | Behaviour |
| --- | --- |
| Lost intent response | The client resends the same `seq`. The server answers `stale` with the plan it already stored. |
| Delayed sync answer after a newer intent | The client orders plans by (epoch, rev) and drops the older one |
| Tab sleeps | Polls stop. The plan ends at most `segmentMaxMs` later and the ship stops there. After `leaseMs` the captain leaves rosters. |
| Tab wakes after the lease | Sync answers `lease_expired`. The client joins again with its `joinId` and `resumeEpoch` (new epoch) and resumes from the frozen pose, unless another tab joined meanwhile, in which case it gets `superseded`. |
| Second tab joins | First tab gets `superseded` and stops sending. The UI must say so. |
| Join answer lost | The client retries with the same `joinId`. The server replays the epoch it already granted. |
| Server clock vs client clock | The client estimates the offset from the minimum round-trip sample and slews it. It never trusts its own wall clock for game time. |
| Database down | Requests fail. The client backs off and shows reconnecting. Plans already received keep playing until their `endMs`, then ships stop. |

## Client package (`@aos/net-sync`)

Pure TypeScript, no Babylon, DOM or wall clock. The game provides the transport and timers.

- `trajectory`: `evaluatePlan(plan, tMs)`, the mirror of the PHP evaluator.
- `clock`: `ServerClock`. It keeps the last 8 (sent, server, received) samples and uses the offset of the lowest round trip. The applied offset slews at most 50 ms per second, jumps when the error exceeds 1 s, and never makes server time go backwards.
- `remoteTrack`: `RemoteTrack` for one remote ship. It ignores plans whose (epoch, rev) is not newer. On a new plan, it keeps the gap between the drawn pose and the new plan as an offset that decays over `remoteBlendSec`. It snaps when the gap exceeds `remoteSnapM`, on the first plan or on a scene change.
- `roster`: `Roster.apply(entries, serverNow)` reports spawned, updated and departed actors. A departed actor fades for `departFadeMs` before it is removed. An actor that returns while fading is restored.
- `owner`: `reconcileOwner(local, serverPose, dtSec)`. The local simulator keeps control inside `ownerDeadbandM` and `ownerDeadbandDeg`. Beyond that, the excess error closes with time constant `ownerCorrectionSec`. Past `ownerSnapM` it snaps.
- `syncClient`: `SyncClient`. One request in flight, intents before polls unless a poll is overdue (then the poll goes first, so intents cannot starve polls on slow links), latest intent wins. It polls at the server's `nextPollMs` (`hiddenPollMs` while hidden) and backs off on errors up to 30 s. It sends one `joinId` per instance, joins again automatically with backoff after `lease_expired` or `not_joined` (with `resumeEpoch`), and stops on `superseded` or 401.

## Follow-ups

- Wire the package into the ocean lab: draw remote ships from rosters, put the owner simulator on the server wind, and add an F3 overlay with correction distance.
- Live two-captain harness against the Docker API, with injected latency. It will measure correction distance, heading jumps and input delay.
- Dock and undock transitions as scene changes, which also serve `CaptainLocation` for the economy.
- Segment-cell coverage index once rosters outgrow one scan.
- Run-out braking before the coast, depth and shoals from `tiles.bin`, and yaw ramps.

## Headless trial harness

[`tools/sync/trial.mjs`](../tools/sync/trial.mjs) drives real captains against a running API with no browser. Each captain has its own cookie jar, signs in through `/api/v1/auth/login`, estimates server time from its lowest round trip, and evaluates plans with a copy of the reference evaluator (replayed against `trajectory-parity.json` in its tests). It needs Node 24 and no extra packages.

```sh
node --test "tools/sync/*.test.mjs"                      # unit tests, no server
node tools/sync/trial.mjs two                            # two captains, scripted helm and faults (about 3.5 min)
node tools/sync/trial.mjs load --captains 10 --seconds 60
node tools/sync/trial.mjs two --latency-ms 80 --jitter-ms 40
```

| Option | Default | Meaning |
| --- | --- | --- |
| `--base` | `http://127.0.0.1:8620` | API origin, also sent as `Origin` |
| `--latency-ms`, `--jitter-ms` | 0 | Artificial one-way delay, applied before sending and again after receiving. A round trip gains about twice the latency. |
| `--seed` | 1 | Seed for the random helm, poll jitter and injected delay |
| `--compose-project` | `aos-sync` | Docker Compose project whose `php` service creates missing accounts |
| `--no-create` | | Fail when an account is missing, and never call Docker |
| `--scene`, `--hull` | `sea:mediterranean`, `hero-merchant` | Join request |

Accounts are `trial-captain-NN@example.test`, named `Trial Captain NN`. The harness signs in first and runs `app:user:create` in the container only when sign-in answers `invalid_credentials`, so later runs reuse them. The password is a fixed local default, or `TRIAL_PASSWORD`. Never create these accounts on a public host.

**`two`** joins captains A and B and polls both at the server's `nextPollMs`. A sails straight, turns 90° to starboard, goes close-hauled, tacks through the wind and furls. Then come the fault steps: the same intent `seq` again (expects `stale` and the same `rev`), a second sign-in and join for A (expects `superseded` for the old epoch on sync and intent, and a takeover pose on the old plan), silence from A until its lease has passed by 5 s (expects B's roster to drop A and never list it after `leaseUntilMs`, then `lease_expired`, then a re-join within 0.01 m of the old plan evaluated at `min(endMs, leaseUntilMs)`), and a leave. It exits 1 when a check fails. It measures:

- **Remote against confirmed.** B evaluates A's roster plan at B's server time, and A evaluates its own confirmed plan at A's server time, for the same instant. The distance is taken at each of B's polls and every 200 ms. It combines plan staleness with the two clock estimates.
- **Correction at a remote plan switch.** When B's roster replaces A's plan, the old and new plans are evaluated at the time B received the new one. That position gap and heading gap are what a viewer has to blend away.
- **Input delay.** Intent request time to `accepted`, and intent sent to the first B poll that carries that revision.
- **Ordering and shape.** Plans that arrive with an older (epoch, rev), plans that change under the same key, `endMs` that is not `t0` plus the legs, a new plan that does not start on the previous one, and private fields in the roster. All should be zero.

**`load`** joins N captains. Each polls at `nextPollMs` ± 20 % and sends a random heading every 5–15 s (85 % full sails, 15 % furled). It reports request latency per endpoint, errors by endpoint, status and code, rate-limit answers with the time of the first, roster sizes, and writes per second. A response whose own plan `rev` changed counts as a plan write. A changed `leaseUntilMs` under the same `rev` counts as a lease write. Poll renewals are counted by the `end` reason of the plan they replaced, which shows what forces rewrites. A captain that gets `lease_expired` or `not_joined` joins again and the report counts it. A join that fails with a server or network error is retried once and counted. Answers with status 429 are reported, never worked around.

Both print a summary and write the full JSON report to `frontend/lab-captures/sync-reports/<scenario>-<timestamp>.json`. That folder is git-ignored. Do not commit reports; copy numbers into docs as text.

Limits: this measures the protocol and the server, not the browser's blending or the owner's local simulator. Numbers from the local Docker stack are not hosting capacity. All captains share one source address, so per-address limits (sign-in throttling) behave differently from real players.

## Open findings from the first trial (2026-12-13)

The headless harness (`tools/sync`) and the protocol model (`tools/sync-model`) found these. Fix them before the browser trial.

| # | Finding | Status |
| --- | --- | --- |
| 1 | Plans clipped at a weather step stopped the ship at the step, and every sync in the last `renewWithinMs` rewrote the plan | Fixed: weather steps no longer cut plans, and a reissue that would not move `endMs` is dropped |
| 2 | Join was not idempotent. A timed-out join that landed late, or an automatic re-join racing a newly opened tab, superseded the wrong tab. | Fixed on the server: `joinId` and `resumeEpoch` (see Join identity). The client side is in progress in `@aos/net-sync`. |
| 3 | Lease heartbeat plus reissue wrote every ~9 s while moving | Fixed: `leaseHeartbeatMs` 20 s (above the reissue interval), `leaseMs` 50 s, heartbeat only when not reissuing |
| 4 | The real outage tolerance was ~25 s, not 35 s | Now stated under Outage tolerance: at least 27 s for a visible tab, 20 s for a hidden one |
| 5 | On a round trip of 400 ms or more, intents starved polls (intent-first priority) | In progress in `@aos/net-sync`: an overdue poll goes first |
| 6 | After `leave`, observers draw the ship moving until their next poll | Inherent to polling; bounded by `pollMs` |
| 7 | Concurrent first joins deadlocked on the gap lock (500) | Fixed: `MovementStore::withLockedRow` retries a deadlock up to 3 times |

After the fixes (local Docker on WSL2, not hosting capacity): `two` passes all 30 checks, and `load --captains 5 --seconds 90` measured 6.4 writes per captain per minute (was about 12), with no lease-only writes, no errors and no rate-limit answers. The other harness numbers above predate the fixes.
