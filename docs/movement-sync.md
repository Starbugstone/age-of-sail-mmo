# Movement sync: server-approved sailing plans

First slice of the [two-browser trial](presence.md#first-two-browser-trial). It replaces client-reported positions with server-approved plans that every browser evaluates locally. This follows the [time-based movement decision](presence.md#decision-time-based-movement-not-frame-synchronisation). Movement defaults come from [`shared/data/sailing/movement.json`](../shared/data/sailing/movement.json) and are tunable.

Scope of this slice: one sea scene (`sea:mediterranean`), heading-and-sail intents, nearby roster, leases, session epochs and reconnect, for signed-in captains and [guests](#guests), with [nameplates](#nameplates) over other players' ships. Docked players also share town visits. Chat and the segment-cell index come later.

## Walking ashore

Successful docking starts a visit at the berth under the movement row lock. While ashore the normal sync body includes an optional `town` object with `port`, `path`, `heading` and `look`. The client proposes up to 24 corners from the last confirmed point. The server checks the current epoch, lease and docked port, validates wardrobe choices and sweeps each leg against the [district generated for the docked port](mediterranean.md#waterfronts). It limits travel to 4.8 metres per server second with at most ten seconds of catch-up. A rejected corner leaves the walker at the last accepted point. The next sync routes from the returned point. No walking claims affect trading, the ship or another player.

The live roster includes a visitor’s `town` pose only when both players have entered the same port. Chart previews, sailors at sea, expired leases and away ships do not participate. The first poll after boarding withdraws the visible visit and keeps the berth: the ship stays docked for refits, repairs and [stories](stories.md) until she makes sail. A new epoch starts at sea. Stationary walks add no heartbeat writes. No polling loop runs per visitor. See [market migration and rollback](economy.md#server-and-recovery).

The renderer walks other captains between accepted samples and separates overlapping figures at counters and the berth locally. It reuses up to four, six or ten captain models on low, medium or high quality, nearest first. Missing updates hide figures after 15 seconds. The roster uses public display names and guest tags.

## How it works

1. The browser **joins** a scene. The server claims control for that tab with a new **session epoch** and issues a plan from the ship's last authoritative pose.
2. The helm sends **intents**: a target heading, sail setting, oars and an optional stopping point. It never sends the ship’s position, speed or time. Intents are rate-limited and coalesced on the client (at most one every `intentMinIntervalMs`).
3. For each intent, the server evaluates the current plan at server time *now*. That pose is the start of the new plan. It plans a bounded turn and a cruise from the hull polar, cargo and server wind. The plan is clipped at the coast, the chart edge and the lease. Weather steps do not cut it: a plan keeps the wind it started with, for at most `segmentMaxMs`, and the next plan reads the new wind. The server stores the plan and returns it.
4. Every `pollMs` the browser **syncs**. The server reissues the plan when it ends within `renewWithinMs` (which also renews the lease), renews the lease alone when `leaseHeartbeatMs` has passed without a reissue, and returns the own plan, the nearby roster with their plans, and the server time. It names every part of that answer and [sends only the parts the tab does not hold](#small-answers). While no ship, NPC or hunting ground is within `quietRadiusM`, the next poll is asked for after `quietPollMs` instead.
5. Each browser evaluates every plan at its estimate of server time, every frame. The owner reconciles its local simulator to its own plan. Remote ships blend from where they are drawn to their new plan.

During a [shared Kraken hunt](pve.md#online-kraken-hunt), the movement response includes [combat state](api.md#kraken-orders). Only active fighters get a one-second interval. A fighter first uses up the ordinary sync budget. From then on a separate per-captain bucket, with a burst of 10 and a refill of 3 every 2 seconds, bounds the membership check and carries the fight. Everyone else keeps the ordinary sync limit and costs no extra query. Guests and offline movement never enter.

The encounter keeps a copy of each participant's plan and lease. The old plan resolves every due impact and boundary crossing before a new intent takes effect. A grab pins the ship at the impact pose. While held, the owner receives a stationary plan ending in `grip`. A rescue shot or victory releases the ship early. The next update resumes the captain's latest helm order at the held position, even if the owner missed the entire grab. Reconnection advances the same timeline. A fighting ship withdraws at lease expiry, even between syncs.

The surfaced Kraken blocks passage within 22 m of its centre. A ship touching that boundary can turn in place and sail away. A fixed contact keeps the same plan until the turn finishes or the Kraken dives. New helm orders and the end of the fight can release it sooner. Other ships remain moving obstacles and keep their usual contact checks.

During a [practice duel](duels.md), both captains keep sending ordinary helm intents. Join and sync can carry a private [duel report](api.md#practice-duels). An outstanding invitation, countdown or fight requests another poll in one second. The opponent gets a reserved place in the active roster so both browsers can evaluate range and bearing between updates. The participant sees the opposing ship's sail setting and oars. Private helm instructions and waypoints stay on the server. An order receipt can arrive before or after a sync. Order reports by duel ID, shared cursor and server time, and replay each volley only once.

An [NPC pursuit](npc-combat.md) uses the same polling interval. The opposing ship and any allied escort have negative IDs. Their accepted plans temporarily replace the corresponding timetable samples for the participant. Hails and faction orders to these crews are suspended during the fight. Other captains keep seeing scheduled traffic. No navigation or combat orders are sent per rendered frame.

No request is per-frame. Outside encounters a ship writes about once per reissue (every 18 to 21 s) plus once per accepted intent. A ship stopped at the coast writes once per heartbeat.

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
| `end` | Stop reason. `open` ends a segment. Other values are `lease`, `coast`, `edge`, `arrived`, `contact` and `grip`. |
| `contactUntilMs` | Optional owner-only UTC time for rechecking a `contact` with a fixed obstacle. `endMs` still controls when the ship stops. |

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
- **Turn.** If the target heading differs by more than 1e-4 rad, the yaw rate magnitude is `cruisingYawRate × authority`. Authority is `clamp(0.04 + v / (0.49 · maxSpeedMs), minHelmAuthority, 1)`, taken at the start speed. The duration is rounded up to whole milliseconds and the rate is then recomputed so the turn lands on the target. The turn is split into chunks of at most `turnChunkDeg`. Each chunk takes its target speed from its mid heading, so turning through the no-go sector loses way. At the start of each chunk the planner blends the [turning scale](wind-physics.md) according to speed and yaw. Ships at or above 49% of hull speed carry the straight travel scale throughout the turn.
- **Cruise.** A straight leg (w = 0) at the target heading until the limit time, using the ground scale.
- **Response time** per leg: `accelTimeSec × inertia` when speeding up, and `coastTimeSec × inertia` when slowing (× `furledCoastFactor` when furled).
- **Coast and edge.** Read the [indexed shoreline](mediterranean.md#shared-chart-contract). Bound each sample by `coastSampleMs` and `coastSampleMaxM` using the greatest of the initial and target speeds. A coast or chart edge violation stops the ship at the previous sample. The usual turning allowance is half the hull diagonal plus four times loaded draft. Existing closer poses may pivot or move outward.
- **Close quarters.** Under oars with every speed in the plan at or below the hull’s rowing speed, three overlapping discs cover the hull and its shoal allowance along its current heading. The loaded brig can pass parallel to the Sète breakwater with 24 m of room. Its normal turning allowance is 30 m. Turning the bow toward the bank or making a faster pass still stops it. Within 95 m of shore, a furled ship below 0.8 m/s can work opposing sweeps with at least 0.82 helm authority. On a rowing turn over 18° it turns before pulling ahead.

Not modelled yet: yaw acceleration ramps, turn drag, shoals, gusts and sweep deployment time. The owner's local simulator still has them, and reconciliation absorbs the difference.

**Wind.** The [Mediterranean manifest](mediterranean.md) selects the [regional field](weather-service.md#consuming-it) at the ship's authoritative position. Each plan keeps its starting wind until the next issue. Sync samples the current position. The client also checks direction, speed, sea state, source and staleness because adjacent samples can share a revision. Regional plans and sync replies carry provider and freshness for credit and warnings. Older stored plans may lack these fields. The scripted wind clock is retained for isolated planner tests.

## Ship contact

Live helm orders in the Mediterranean can end at another hull. [ShipTraffic](../backend/src/Movement/ShipTraffic.php) checks the caller’s server path after coast, lease and arrival limits. It takes one non-locking read of at most 200 other live plans near the ship, out of the 1,000 longest leases in the scene. It ignores ships ashore, excludes guests for registered captains and checks up to 16 of the nearest reachable ships until their observed leases expire. The same nine shipping tiles and ten nearest scheduled merchants used for sync supply UTC merchant positions. Stationary orders skip the lookup. There are no frame requests, pair locks or writes to other ships.

[ShipContact](../backend/src/Movement/ShipContact.php) uses the waterline length, radius and heading of each hull. It skips straight passes on separate tracks, advances by a conservative closing bound, samples near contact every 40 ms and refines the first approach to 1 ms. The caller loses way at a 0.15 m fender gap. The other ship keeps its orders. A hit from astern cannot push or arrest the victim. A moving merchant with the caller ahead and at least three seconds to turn gives way. Late crossings, overtakes and unloading ships can still stop the approaching captain. No contact inflicts damage or changes cargo, a trade or any other player’s state.

An ordinary renewal rechecks a forecast in case the other ship turned or left. An earlier contact can shorten the stored plan. Changes of at most 100 ms to an existing contact forecast do not trigger another write. After impact the next helm order can turn clear immediately. Otherwise the first ordinary sync at least 1.5 s later tries the stored order again. Hulls already touching at issue, including shared spawns and stopped bows within 0.5 m of another ship, can leave without another stop against that same hull on this segment. This release prevents a stationary ship from pinning another captain.

The check uses a snapshot. Concurrent orders, expired leases, crowded areas beyond the caps and [offline voyage replay](#offline-voyages) can leave overlaps. Replay stays independent of mutable traffic even when the owner is watching. The browser separates overlapping drawings where the coast permits, and fades a drawing if no safe offset exists. [Merchant pilots](../frontend/apps/ocean-lab/src/atlas/shipContacts.ts) predict nearby crossings up to 14 s ahead, favour starboard head-on, try the other side near shore, slow in narrow water and ease back onto the scheduled lane. These short deviations are local. Only the server timetable enters online movement checks.

Some fairways end at the same point where a player starts. The browser picks a free berth before drawing a merchant there, holds its side through unloading and brings it back onto the outbound lane. Both the approach and the offset must clear land by 30 m. In a narrow cut the merchant can hold short along the channel. The [contact replays](../frontend/apps/ocean-lab/src/atlas/shipContacts.test.ts) exercise the Sète approach at 10:00 UTC on 15 June 2026 and a crossing on the Venice to Campalto fairway with the real shoreline.

Deploy the backend and client parser together. There is no schema change. On rollback retain support for `end: "contact"` in the reader until stored plans with this reason have been replaced.

## API

All JSON, for signed-in captains and for [guest sessions](#guests), with the existing same-origin guard and 8 KiB body cap. The actor always comes from the session (the account, or the guest identity), never from the body. Errors use the usual `{"error": {"code", "message"}}` body.

| Method and path | Body | Answer |
| --- | --- | --- |
| POST `/api/v1/movement/join` | `{sceneId, hullId, joinId?, resumeEpoch?}` | `{serverTimeMs, epoch, leaseUntilMs, nextPollMs, plan, voyage?, duel?}` |
| POST `/api/v1/movement/intent` | `{epoch, seq, headingDeg, sails, rowing, stopAt?}` | `{outcome: "accepted" \| "stale", serverTimeMs, leaseUntilMs, plan}`. Cancels a voyage. |
| POST `/api/v1/movement/sync` | `{epoch, have?, town?}` | With `have`: [the changed parts](#small-answers). Without it, the whole answer: `{serverTimeMs, leaseUntilMs, nextPollMs, plan, wind, roster: [{actorId, kind, name, hullId, plan, gunPairs?, away?, town?}], town?, voyage?, kraken?, duel?}` |
| POST `/api/v1/movement/duel` | `{epoch, commandId, order, targetId?, id?, revision?, side?}` | `{serverTimeMs, commandId, opened, duel}`. [Exact fields per order](duels.md#orders-and-snapshots). |
| POST `/api/v1/movement/leave` | `{epoch}` | `{serverTimeMs}`. A cleared voyage sails on. An unsafe departure returns 409 and keeps the lease. A ship without a voyage stops. A guest's ship is deleted. |
| POST `/api/v1/movement/voyage` | `{epoch, commandId, waypoints: [{x, z}], sails}` or `{epoch, commandId, cancel: true}` | `{serverTimeMs, leaseUntilMs, plan, voyage}`. Registered captains only. See [offline voyages](#offline-voyages). |

| Error code | Status | When |
| --- | --- | --- |
| `not_joined` | 409 | No movement row for this captain or guest |
| `superseded` | 409 | `epoch` is older than the stored epoch: another tab joined later. Also answers an automatic re-join (`resumeEpoch` set) from a tab whose `joinId` no longer holds the ship. |
| `lease_expired` | 409 | The lease ended. Join again. |
| `scene_unknown`, `hull_unknown` | 422 | Not in the world data or ship catalogue |
| `validation_failed` | 422 | Bad body (heading outside 0–360, unknown sail setting, negative seq, a waypoint without finite `x` and `z`, more than `voyageMaxWaypoints` waypoints) |
| `guest_play_closed` | 403 | Guests only: an administrator closed guest play. The guest's ship is deleted first. Final: the client stops and ends the guest voyage. |
| `guest_removed` | 403 | Guests only: an administrator removed this guest ship. Final, as above. |
| `guest_signed_in` | 403 | A guest tab is still open after a sign-in from another tab of that browser ([tabs](captains.md#tabs)). Final, as above. |
| `guest_capacity` | 503 | Guests only, on a first join or one after the lease ended: `app.guest.max_concurrent` guest ships already sail. `Retry-After: 30`. |
| `registered_only` | 403 | A guest sent a voyage command (set or cancel). Not final: the guest keeps sailing with intents. |
| `offline_encounter`, `offline_pursued`, `offline_hostile`, `offline_cooldown` | 409 | [Offline departure refused](piracy.md#offline-departure) on voyage set or leave. |
| `route_blocked` | 422 | A voyage leg crosses land or passes closer than `voyageShoreMarginM` to the shore. The error carries `leg`, the index of the first refused leg (0 runs from the ship to the first waypoint). |
| `idempotency_conflict` | 409 | A voyage `commandId` reused with a different body or epoch |
| `unauthenticated` | 401 | Neither a signed-in account nor a guest session |
| — | 429 | Rate limit: `movement_intent` (8, then 4 per second; voyage commands share it) or `movement_sync` (10, then 5 per 10 s); guests `guest_movement_intent` (6, then 3 per second) and `guest_movement_sync` (8, then 4 per 10 s) |

### Small answers

A poll repeats every few seconds and almost nothing in it changes: a plan lasts up to 30 seconds. The tab therefore says what it holds and the server sends the rest.

- The server cuts the answer into sections: `plan` (without its wind), `wind`, one `ship` for each roster entry, one `merchant` for each NPC, `sea`, `waypoints`, `voyage`, `town`, `duel`, `kraken`, `standing` and `toll`. Each part is `[section, value]`, named by six characters of a digest of its own content.
- Request: `have` is the names of all parts held, joined without a separator, in the order of the last answer. Empty asks for everything. At most 160 names, otherwise 422 `invalid_input`.
- Answer: `{serverTimeMs, leaseUntilMs, nextPollMs, tags?, parts?}`. `tags` lists the names of the current answer in order and is left out when it equals `have`. `parts` maps the names missing from `have` to their content. A poll without news is 77 bytes.
- Another ship's plan travels as `[epoch, rev, t0, end, [x, z, h, v], [[ms, w, vt, tau, s], …]]`. The tab already knows the scene, and `endMs` is `t0` plus the leg durations. The wind that ship was planned with is not sent: nothing read it.

The server remembers nothing between polls, so there is no cursor to lose. A poll that failed, timed out or could not be read makes the tab forget its parts and ask for everything. An answer that names a part the tab does not hold does the same, at once. An answer that arrives late still states its complete list of names, so it can never leave a ship that has gone or mix two states. `syncParts.test.ts` replays 3,000 random changes, losses and late answers against that rule.

`have` only decides what is left out of the caller's own answer. The session, captain, rate limit, epoch and lease are checked first and exactly as before, so an invented or copied list shows nothing that the caller was not about to receive (`SmallAnswersTest`).

**Versions.** A tab from before this change sends no `have` and gets the whole answer as before. A new tab that meets an older server gets a whole answer too and uses it.

[`SyncParts.php`](../backend/src/Movement/SyncParts.php) encodes and [`syncParts.ts`](../frontend/packages/net-sync/src/syncParts.ts) puts the whole answer back together before the parsers check it. The rest of the client sees the documented whole shape.

### Quiet water

`nextPollMs` is `quietPollMs` (6 s) when no captain, away ship or NPC is within `quietRadiusM` (5 km) and no Kraken's hunting ground is that close. Otherwise it is `pollMs` (3 s), and 1 s in a fight. Two ships closing at full speed cannot cross from the quiet radius into the 3 km interest radius between two quiet polls, and `Tuning` refuses values that would allow it or that would miss a plan renewal. At a confirmed berth or lying off an outpost, a still captain ashore or aboard also gets 6 s if only scheduled traffic is nearby. An away ship stays visible for days, so a busy port usually keeps the ordinary pace. A change of visit, walking, boarding, turning, moving, a pending hail, another live or away ship within 5 km or a nearby hunting ground keeps the ordinary pace. Combat and invitations keep their faster intervals. The server still checks clearance and renews the lease on the same rules. A new visitor can appear up to three seconds later. Walking, boarding, an order given at rest or a lost answer (for two polls) returns the next poll to 3 s after the last one, never sooner, so going in and out of a town cannot use up the request limit. Helm orders still go out immediately.

**Join** resumes from the stored plan evaluated at `min(now, endMs, leaseUntil)`, which is the frozen final pose after a disconnect. A captain with no row spawns at the chart `spawn` in `manifest.json` at rest. Join increments the epoch, so the older tab gets `superseded`: this is the explicit session transfer. If the old lease is still live, the stored intent carries over. Otherwise the new plan holds the current heading with furled sails.

**Join identity.** `joinId` (8 to 64 characters of `[A-Za-z0-9_-]`) names the tab. A tab makes one when it opens and sends the same value on every join, retries included. `resumeEpoch` goes only on an automatic re-join, with the epoch the tab last held; a join the player starts omits it. Under the row lock:

1. Same `joinId` and scene, unless the lease is dead and `resumeEpoch` names the stored epoch: the join is a retry or a late duplicate. It answers the stored epoch and plan and writes nothing. A replay can carry a dead lease (`leaseUntilMs` ≤ `serverTimeMs`); the client then re-joins at once with `resumeEpoch`. Starting a new epoch here instead would let a join that lands after the lease supersede the tab that sent it.
2. A different `joinId` with `resumeEpoch` set: another tab joined since. It answers `superseded`, and the client stops and says so.
3. Otherwise (no `joinId`, a fresh tab, a scene change, or the same tab re-joining its dead epoch with `resumeEpoch`): a new epoch as described above.

Without this, a timed-out join that landed late, or an automatic re-join racing a newly opened tab, took the ship from the wrong tab. [`tools/sync-model`](../tools/sync-model) checks both variants (`joinFix`).

**Intent** with `seq` ≤ the stored sequence for this epoch answers `stale` with the current plan and writes nothing. That covers retries and intents that arrive out of order. The sequence restarts at 0 on each join, so the first intent of an epoch uses `seq` 1 or more. An accepted intent also renews the lease.

**Background tabs and local pilots.** A guest or a captain using local steering includes the active fixed waypoint as `stopAt: {x, z}` in world metres. Pausing, cancelling or following a moving ship omits it. Changing or removing the point sends a new order even on the same heading. The server checks its own coast-limited trajectory for closest approach within 40 m in open water and 8 m near a bank. It can only shorten that trajectory. The arrival plan stops at the evaluated pose and remains at rest across polls and lease renewal. An expired session that rejoins with the same stored ship can still read the completed stop. This uses the existing owner-only intent JSON, row lock and sequence checks, with no schema change or extra polls.

The browser applies arrival only once the plan has ended at the matching active mark. A suspended local pilot waits there until rendering resumes, then takes the next leg or furls sails at the destination. If a browser suspends network timers before reaching the mark, the normal plan and lease limits still apply. Guest routes are never scheduled as offline voyages. For a registered server voyage the chart follows the server’s `currentIndex`, including when the same final mark is still ahead.

**Sync** can record [offline safety](#offline-safety) changes. It renews movement when the plan ends within `renewWithinMs` (reissue it from the evaluated pose with the stored intent, renewing the lease) or, when it did not reissue, when `leaseHeartbeatMs` has passed since the last lease renewal. Otherwise it only reads. A plan stopped at the coast or the edge is not reissued until a new intent, and only a new [ship contact](#ship-contact) may shorten a stored plan on renewal, so a grounded ship writes only its heartbeat. The roster lists other ships in the same scene with a live lease, at most 200 near the caller out of the 1,000 longest leases in the `(scene_id, lease_until_ms)` index, then ships left at sea ([offline voyages](#away-ships)) up to the same 200 in all. It keeps those whose plan, evaluated at *now*, lies within `interestRadiusM` of the caller, live ships first, then nearest first, capped at `rosterLimit`. Each entry carries `kind` (`captain` or `guest`) and `name`: a captain's account display name, or a guest's label such as `Guest 4821`. `away: true` marks a registered captain whose ship stays at sea while disconnected, sailing its voyage or at rest where it stopped; live entries carry no `away` key, clients treat a missing field as `false`, and guests never have it. While guest play is closed, guests are left out. It never sends email, IP, account id, guest key or intent fields of other players.

`actorId` is the movement actor's own id (`movement_actor.id`), not an account id. Rows that existed before guests keep `id = user_id`, so plans already sent keep their actorId.

**Ship and cargo.** An uncommissioned player can trial a catalogue hull. The first successful Mediterranean trade commissions the starter brig. On join, the server checks the commissioned hull and loads the weight of the captain’s cargo under the movement lock. A [quayside trade](economy.md) updates the load for subsequent plans in the same transaction. The current short plan keeps its original load. Guests sail any catalogue hull with an empty hold; the server keeps no cargo or loadout for them and refuses them at quayside markets ([guests](#guests)).

### Ship load changes at sea

The owner sees `sea.refits` and `sea.loadPermille`. The latter includes cargo and installed guns. Nearby captains see only the optional `gunPairs` count. Both live and away ships use the actor's current fittings, including purchases since the previous voyage.

A trolling haul or pirate seizure may change the load while the pilot is sailing. The same transaction holds the captain, movement actor and voyage locks before inventory. The pilot evaluates the old course to the instant of the change, then starts a new course revision at that position, heading and speed with the remaining waypoints. Progress now measures the remaining course. The lease and order receipt stay unchanged. Under a live lease the departure check runs again, because the new speed moves the place where a dropped connection would leave the ship. An administrator's [edit of the hold](captains.md#silver-and-hold-set-by-an-administrator) can also change the load after the lease has ended. The ship is then followed as an observer follows her, a ship stopped at the lease stays stopped, and `away_sailed_m` carries over to the new course. Old cached checkpoints belong to the previous revision. Replaying a receipt cannot restart the course again. If a cast spans an unobserved voyage after lease expiry, the returning captain must cast again.

## Storage, locks and failure cases

Table `movement_actor`, one row per captain or guest session: `id` (PK, the `actorId`), `user_id` (the owning account, nullable, FK cascade, not unique since an account may have [several captains](captains.md)) with `captain_id` (unique, FK cascade) or `guest_key` (unique, nullable; exactly one of the two is set, CHECK constraint), `guest_label`, `removed_at_ms` (an administrator removed this guest ship), `scene_id`, `hull_id`, `join_id` (the `joinId` that started the epoch, `''` when none), `load_permille`, `epoch`, `revision`, `intent_seq`, `intent` (JSON), `plan` (JSON, exactly what clients receive), `plan_end_ms`, `lease_until_ms`, `lease_renewed_ms`, `updated_at_ms`, index `(scene_id, lease_until_ms)`. The first migration added this table; its `down()` drops it and loses last positions, not accounts. The guest migration (`Version20261213200000`) adds the surrogate id and the guest columns; its `down()` deletes guest rows and restores `user_id` as the primary key, keeping captains' positions. The several-captains migration (`Version20261214170000`) adds `captain_id` and links each existing ship to its account's captain ([storage](captains.md#storage)).

Join, intent, sync and leave each lock the caller's row through its unique `captain_id` (the captain the tab names in `X-Maestrale-Captain`, else the account's default captain, [tabs](captains.md#tabs)) or `guest_key` (`SELECT … FOR UPDATE`) in one short transaction. A first join inserts an empty placeholder row (lease 0, never listed) under that lock so the plan can carry its actor id; a refused join rolls it back. Concurrent first joins of one actor can deadlock or collide on the unique key; the transaction is retried up to 3 times. Nothing else is locked but the caller's own voyage row ([voyage locks](#voyage-locks)), so ships never wait on each other. The roster read runs after the commit without locks. A slightly stale roster is fine because each plan carries its own times.

**Lock order with the captain.** Movement never locks the `captain` row today. When dock and undock become movement transitions that touch the captain (berth, location), lock the `captain` row first, then the `movement_actor` row, the same order as market trades, so a trade and a dock cannot deadlock. Guests have no captain row; their transitions lock only their movement row.

Every call checks, in this order: the row exists (`not_joined`), the epoch is current (`superseded`), the lease is live (`lease_expired`), then the intent sequence (`stale`). `leave` writes an empty plan stopped at the current pose with `rev + 1` and ends the lease, so later calls of that epoch answer `lease_expired`.

**Outage tolerance.** The lease is renewed by every reissue (every 18 to 24 s) or by the heartbeat (at most `leaseHeartbeatMs` + `quietPollMs` = 26 s apart). With `leaseMs` 50 s a visible tab therefore survives at least 24 s of failed requests before the lease expires, 27 s at the ordinary 3 s interval. A hidden tab polling every `hiddenPollMs` renews at most 30 s apart and survives at least 20 s. Chrome runs *chained* timers in a long-hidden page only once a minute, longer than the lease. The client starts each poll timer from a network reply, which is not chained, so keep it that way: measured in stock Chrome, a ship hidden for 435 s kept its lease while a chained control timer waited 60 s. The client's error backoff must stay under those figures.

| Case | Behaviour |
| --- | --- |
| Lost intent response | The client resends the same `seq`. The server answers `stale` with the plan it already stored. |
| Delayed sync answer after a newer intent | The client orders plans by (epoch, rev) and drops the older one |
| Tab sleeps | Polls stop. Manual sailing stops at the plan's end, at most `segmentMaxMs` later. A cleared offline voyage continues. When the lease expires, nearby rosters mark a registered ship [away](#away-ships) and remove a guest ship. |
| Tab wakes after the lease | Sync answers `lease_expired`. The client joins again with its `joinId` and `resumeEpoch` (new epoch) and resumes from the frozen pose, unless another tab joined meanwhile, in which case it gets `superseded`. Coming back drops any wait left from failed requests and the re-join follows the refusal at once, so the ship answers the helm within about a second instead of standing still for up to a minute. She keeps the sails and oars the captain had set. |
| Session ends (401) | The client stops and keeps the helm order or voyage command that got no good answer. The page asks `auth/session` once: a request that left before a sign-in, here or in another tab, gets a 401 too. If the captain is signed in, the client goes on at once; if not, a dialog asks for the password. Then it joins with its `joinId` and `resumeEpoch`: the same epoch while the lease lives, otherwise a new one, or `superseded` if another tab has the helm. Under the same epoch the orders go out as they were. Under a new one the server has sailed the ship alone, and the join decides: a course that still waited is not sent again, whether she sailed it, it never arrived or it was never sent. If the server has another course, the page says "Your last course did not reach the server.": it takes the marks of the voyage while she sails it, and otherwise keeps the captain's course, paused, without the marks she has passed. An arrival is told also while a helm order waits. If she stopped short before that order, the marks ahead stay on the chart, paused or under the captain's hand as before. An end that the page knew before the captain gave a newer course or order is not told again. A stop is ordered anew if she still sails. A helm order without a stop does not end that voyage. Under a new epoch a moored ship docks again by herself, so the town stays open, and orders from the quay wait for that. No answer, 401, 408, 429, 5xx, `lease_expired` and `not_joined` are tried again for half a minute in all. A 401 waits for the sign-in first, and the half minute starts anew; for a guest it ends the mooring. After that, or at a real refusal, the mooring ends and the waiting order does not go out. An earlier try of it may have filled, so the page asks the captain to check purse and hold. A cleared voyage sails on meanwhile, and a duel or a Kraken hunt goes on as after a lost connection. An order in a fight that waits for a retry is dropped with its old epoch. A 401 to a request sent before the sign-in only joins again. |
| A ship's model does not load | The browser tries again while she is listed, after 2, 4, 8 … up to 30 seconds. Until then she is not drawn. |
| Back or forward restores the page | `pagehide` had left the sea, so `pageshow` joins again. |
| Second tab joins | First tab gets `superseded` and stops sending. The UI must say so. |
| Join answer lost | The client retries with the same `joinId`. The server replays the epoch it already granted. |
| Server clock vs client clock | The client estimates the offset from the minimum round-trip sample and slews it. It never trusts its own wall clock for game time. |
| Database down | Requests fail. The client backs off and shows reconnecting. Plans already received keep playing until their `endMs`, then ships stop. |

## Guests

The maintainer decided on 2026-12-13 that anonymous visitors may play the online game as guests, visible to other players like captains but tagged as guests, with nothing saved ([decision](decisions.md#2026-12-13--guests-on-the-shared-sea-and-nameplates)). An administrator can close guest play on `/admin/settings` (`App\Settings\GameSettings`).

**Identity.** `POST /api/v1/auth/guest` (body `{}`) starts a guest voyage: a 128-bit random key and a label `Guest NNNN` stored in the Symfony session under `aos_guest`, with a new session id. There is no `user_account` row. The key never leaves the server; clients see only the label (`{"guest": {"label": "Guest 4821"}}`, 201, or 200 when the session already holds a guest). `GET /api/v1/auth/session` repeats the label as `guest` while guest play is open. Signing in or out ends the guest identity and deletes its ship (`App\Guest\GuestSessionSubscriber`; `POST /api/v1/auth/logout` also ends a guest without an account).

| Refusal | Status | When |
| --- | --- | --- |
| `rate_limited` | 429 | `guest_session`: 10 new guest sessions per hour per client IP, checked before anything else |
| `signed_in` | 409 | The session is signed in: sail as the captain |
| `guest_play_closed` | 403 | The switch is off |
| `guest_capacity` | 503 | `app.guest.max_concurrent` guest ships (default 50, a tuning number in `backend/config/services.yaml`) already hold a live lease. `Retry-After: 30` |
| `invalid_input` | 422 | A non-empty body: the server chooses the identity |

**Access.** `security.yaml` stays default-deny under `/api/v1/`. One explicit rule admits the movement routes (`POST /api/v1/movement/(join|intent|sync|leave|voyage|dock/{port}|hail/{target})`) through the `SHARED_SEA` voter (the voyage route only to answer a guest 403 `registered_only` rather than a 401 that would sign the client out), which grants a signed-in account or a session holding a guest identity. The same voter admits `GET /api/v1/market-book` for the session. Other game routes still need `ROLE_USER`, so a guest gets 401 from captain, market (`/api/v1/markets/{port}`) and presence endpoints. Guests trade at a local solo market in the browser, with nothing saved.

**Limits** (trial-account style, after WoW's Starter Edition and Guild Wars 2 free accounts: play freely, touch nothing that belongs to others):

- **Guest limits.** A guest cannot interrupt a registered captain’s plan. A guest approaching another vessel can lose way under the same [contact rules](#ship-contact) as a captain.
- **Lower rate limits**, keyed by the guest key: intents 6, then 3 per second (captains 8, then 4); sync, join and leave 8, then 4 per 10 s (captains 10, then 5). A well-behaved client sends at most 2.5 intents a second and one sync every 3 s.
- **Temporary ship and book.** Any catalogue hull, always an empty hold (`load_permille` 0); no captain, cargo, purse or loadout. Guests read the session book and call no persistent economy endpoint. Logout clears the book.
- **Bounded numbers.** The session cap above, plus a soft cap on joins without a live lease (two at once may both pass: there is no global lock).

**Removal.** A guest ship is deleted:

- on `leave`;
- after its lease ends (the existing idle expiry, `leaseMs`): rosters stop listing it and it leaves the guest cap at once. The row stays for at least 30 minutes (`GuestSession::RETURN_MS`), so a guest whose connection dropped comes back where the ship stopped, if the guest cap has room. After that every new guest session and every `app:cron:run` purges up to 500 such rows;
- within one sync once guest play closes: rosters leave guests out from the next sync, and the guest's own next call deletes its row and answers 403 `guest_play_closed`; each cron run then deletes up to 500 of the remaining guest rows;
- when its guest signs in or out.

An administrator can also remove one guest ship from the world view (CSRF-checked form, audited as `admin.remove_guest_ship`). The ship stops, its lease ends and its row stays as a tombstone (`removed_at_ms`) for an hour, so that guest session's next call answers 403 `guest_removed` and an automatic re-join cannot bring it back. It is not a ban: a new guest session can sail again.

**Client.** `SyncClient` stops on 403 `guest_play_closed`, `guest_removed` or `guest_signed_in` from any request. The ocean lab shows "Guest voyage ended" with the server's message and calls the host's `onGuestVoyageEnded`, which sets `state.sharedSea.guestVoyageEnded` for the guest client to end the voyage.

## Nameplates

Other players' ships carry a nameplate, after Sea of Thieves, World of Warships, Guild Wars 2 and FFXIV. The rules live in `apps/ocean-lab/src/multiplayer/nameplates.ts` (pure, unit-tested); `remoteFleet.ts` projects the ships and draws the result. All numbers are tuning defaults.

- **Screen-space, constant pixel size**: an HTML label over the canvas, 13 px × the interface scale, anchored above the masthead.
- **Text**: a captain shows the account display name. A guest shows its label in muted italic plus a `GUEST` pill, so the tag is text and does not depend on colour. A captain flagged `away` gets a small italic "away" after the name (read as "Name (away)"). A dark outline (text shadow) keeps both readable over sky and sea. Names are cleaned of control characters and cut at 32 characters; on narrow screens long names are cut with an ellipsis.
- **Range**: full opacity to 2 km, fading linearly to nothing at 3 km (the existing label range). Ships beyond the drawing range (6 km), not drawn yet or fully departed get no label. Under reduced motion there is no gradual fade: a label shows up to 2.5 km and hides beyond, and labels have no transitions.
- **Priority**: live ships first, then ships whose captains are away (an away ship left at a busy quay never hides a player who is there), each nearest first (actor id breaks ties), at most 12 labels. A label that overlaps an earlier one is dropped; a dropped label blocks nothing.
- **Hidden** off screen or behind the camera, while the HUD is hidden or a modal is open, and never on the own ship.
- **Preference**: "Names over ships: All / Captains only / Off" in the help and settings panel (shown while on the shared sea), kept in `localStorage` as `aos.nameplates`.

The lab hook `window.__aosMultiplayer.inspect().remotes[]` reports each ship's `kind`, its `label` as read aloud ("Guest 4821 (guest)") and `nameplate` (`text`, `tag`, `opacity`), or null when no label is drawn.

## Online play

The online build starts the Mediterranean game (`atlas/MediterraneanGame.vue`) once the front door lets the player through, with a `PlayerIdentity` (`gameBoot.ts`). A signed-in captain always sails the shared sea. "Sail as a guest" first asks for a guest identity (`POST /api/v1/auth/guest`, `account/online.ts`): with it the identity is `{kind: 'guest', label}` and the guest sails the shared sea too; refused (guest play just closed, the guest cap, no answer) the label is null and the voyage sails solo. A guest's purse, hold and market stay in the page (`memoryStore`): the atlas gets the server's markets and weather only for a captain, and a guest's local cargo never changes the load of a ship the server sails. A reload ends a guest voyage; sailing as a guest again resumes the same server identity until sign-in, sign-out or session expiry. In dev, `?mp=1` joins from a non-online build; the test-only fixtures lab keeps its own `?mp=1`.

Docking keeps the vessel in the same sea scene. The server locks the controlling movement row and checks its epoch, lease, voyage and evaluated position. At a valid quay it arrests residual drift. Retrying at rest leaves the ship in place. The browser keeps the berth for this visit only. Rejoining returns to the helm. Every trade and transfer rechecks the server plan independently.

A negative hail target identifies a scheduled NPC. The server evaluates the caller and the nearby timetable at the same instant, applies the 1,500 m limit and checks that the caller’s fleet is not on the Pirate side. The last departure identifies the observation for the entire leg. See [market news and notes](economy.md#market-news-and-notes) for the observation rule and the separate two-ship locks for player notes.

A player hail replaces the sender’s previous signal under its movement lock. A single recipient lookup checks the recipient and range. Ordinary sync carries the flag to the recipient until expiry. Migration `20261214093000` adds nullable `hail_target` and `hail_until_ms` columns to `movement_actor`. Apply before deploying the new backend. Roll the code back first, then optionally run the down migration to drop both columns, losing only pending greetings.

## Shared merchants and anchoring

The server evaluates merchant timetables at UTC milliseconds against the caller's evaluated position. A cached 5 km tile and its neighbours select coast-checked lanes. Each sync includes the nearest ten NPCs within 3.2 km in `sea.merchants`. Merchants and pirates share these plans. Ship numbers determine crews, colours and faction on both ends. See [Mediterranean faction signals](piracy.md#mediterranean-faction-signals) for standing, orders and persistence. Each plan identifies a route and vessel slot. For a weather-adjusted plan, elapsed sailing time at receipt is `sampleMs - startMs`. Advance that by `floor((now - sampleMs) * pace / 100)` between syncs. `sampleMs` is the time of the published weather state behind the pace, not of the request, so a plan reads the same on every poll and to every captain until that state changes. A pace of zero holds the vessel. The optional `departedAt` is the actual UTC departure of the current cargo and stays fixed when wind changes. Older plans use ordinary elapsed time from `startMs`. The two-port polyline includes 25 sailing seconds of dwell at each end. The default renderer id is the negative of the ship number (route × 128 + slot + 1). Edited and new plans add `npc: {id, name, hullId}`. These keep the same ship number across route changes. No ship changes position because a viewer arrived, changed quality or rebased the render origin. Routes continue between requests without a daemon. The offline build selects its own nearby plans from the same timetable. Pedestrians follow fixed promenades at a town-specific phase of server time, slowing overnight. Reduced motion can freeze their visual poses.

In shared Mediterranean waters, the weather publisher samples each ship's sea cell and heading. The ship follows the surveyed lane at its speed made good. A headwind reduces progress to 55% to represent tacking. A close reach gives 85%, a beam reach 110% and a following wind 120%. Calms give 40%. In rough seas merchants make 65% of that wind-dependent speed and patrols make 50%. Storms hold merchants in place and take patrols out of contact until the weather clears. When a publication is stale or missing for two hours, ships keep the distance gained or lost and resume timetable speed. The next publication starts from there. A voyage already underway when the feature is installed begins with its original timetable position.

Merchants can catch one another in different winds, then stay together indefinitely once they pick up the same breeze. At each fresh publication, the server projects their positions one refresh ahead on each round trip, including the wrap at the home quay. It aims to leave 16 sailing seconds between neighbours (about 72 m underway), capped at half the average interval on a crowded route. The ship astern eases off by at most ten percentage points of timetable speed. The lower ship number leads an exact tie. Storm holds, fallback speeds and patrols keep their existing rules.

The weather transaction records the adjusted pace for both the sailing view and cargo deliveries. A change only affects future progress. It preserves current positions, actual departures and earlier calls. No migration or extra sync request is required. Rolling back leaves the last published speeds valid until the next forecast or expiry.

This spacing is a target at publication time. Ships can still pass between forecasts or meet at a quay. When nearby hulls bunch up, the client aims for 5 m of water between them, regardless of how many other ships are in view. Coasters on the same course try to stay in single file as they overtake a captain or meet one head-on. A captain crossing the fairway leaves the group free to split.

The pilots predict where the captain will be at closest approach. If a group first appears alongside the captain and a bank blocks the nearer side, the pilots check the opposite side. They ease into the available space as the channel widens. Each local correction stays within 34 m of the timed position and the pilots check the coast as they return to the fairway.

Ships close together on the same sailing clock can round a bend together. Each bow starts turning before the mark while the centre follows the surveyed segments. On a shuttle, the ship turns back during the 25-second unloading pause.

Nearby Ships, Hail and Follow use each ship's timed position. A merchant remains in the list even when the renderer has to fade its hull for lack of room. Its market clock continues unchanged.

Shared sync also sends `sea.fishing`, an array of nearby active trips with `port`, the nominal return `tick` and the weather-adjusted `legMs`. An empty list means no trips nearby. Fishing uses departure conditions for the whole round trip. See [food deliveries](economy.md#fishing-boats-and-town-food).

The same timetable gives each port its [expected arrivals](economy.md#expected-arrivals), a separate cached board that the sync never carries.

Administrators assign one of the checked round trips in **NPC fleet**. Routes use the published shipping array indices. Preserve route order and slot numbering across data updates or migrate assignments alongside the data. A new ship gets a separate number of at least one million. A route accepts at most 192 ships. The fleet chart counts ships per route with two grouped reads of the assignment table and polls only the selected route. Sea sync reads indexed overrides for nearby lanes only. Neither request advances or saves positions.

A short transaction locks the fleet revision in `game_setting`, verifies the current ship revision and route capacity, closes the previous assignment and inserts the next revision with its audit event. The first edit suppresses the built-in slot. Deletion adds a null route. A repeated create cannot reuse a ship number, even after deletion. Stale edits are refused. Reload the roster after an interrupted response. Normal sync and trade never lock the fleet revision.

`sea` also carries the caller's `anchored`, `castMs` and `readyMs`. Anchor orders lock movement then voyage, validate epoch and lease, and use the authoritative bow and shoreline for depth. Dropping ends an active voyage and installs a stationary plan. While held, thrust and rudder intents return stale, and new voyages and docking are refused. Weighing clears the cast. Repeating the current anchor order is a read. Rejoining a registered ship restores its gear during sync. Guests lose the movement row on leave.

Follow and shore recovery produce ordinary heading, sail and oar orders through the existing intent limits. Neither creates an offline voyage. With sails furled and oars stowed at low speed near shore the planner allows the crew to turn on the spot. Coast checks still apply to every stroke.

The "Names over ships" setting is a select in the game's conditions panel, shown only on the shared sea; it is kept in `localStorage` under `aos.nameplates`. Nameplates are off while the chart is open or the HUD is hidden (H). When guest play closes or an administrator removes the ship, the game shows "Guest voyage ended" with the server's message.

The demo build (`npm run build:demo`) has no API client: the shared-sea module still loads only through the inline `import.meta.env.MODE` test in `mode.ts`, and the guest seam (`account/guestSea.ts`) lives in the online-only chunk.

## Offline voyages

A returning captain records the [market book](economy.md#transactions-and-recovery) observation in the same transaction that materialises arrival. The evaluator supplies the final pose and arrival time. Observer polls and incomplete catch-up batches cannot update the account book.

A captain can set a route and close the tab. The server works out where the ship is from the time that passed, when anyone asks: the captain on return, or another captain whose roster includes the ship. No daemon, cron or per-frame work moves it. Example: a route that takes 3 h, reopened after 2.5 h, still has about 30 minutes to go; reopened after 3 h or later, the ship lies at its waypoint at rest.

Code: `App\Movement\VoyageEvaluator` (model), `VoyageKeeper` (checkpoints, revisions, visibility), `VoyageStore` (table), `StraightRouteLegs` (route check), `MovementService` (endpoints). Tests: `backend/tests/Functional/VoyageTest.php`, `frontend/e2e/journeys-offline.spec.ts`.

### Model

One motion model, online and offline. A voyage is a chain of `voyageStepMs` (30 s) steps aligned to its start `t0`. Step *k* begins at `t0 + k·step`. For each stretch, `VoyagePilot` chooses a heading and propulsion, `VoyageApproach` trims sail for departure and arrival, and `Planner::plan()` evaluates the resulting motion. Its legs are ordinary plan legs, so `Trajectory` evaluates them and a plan carries them. The online plan of a voyage is the legs of the current step and the next one, from the step's own start pose; the poll after a step boundary issues the next. The pose a returning captain finds is the pose an online captain would have watched: `VoyageTest` checks both to 1e-6 m, and from any stored checkpoint to the bit.

- **Wind lag.** Step *k* samples the wind at its start position at `t0 + k·step − step`, one step in the past, through `MovementWind` like every other plan. A past instant's regional weather never changes once read, so evaluating the same step later, after new publications, gives the same legs. With no weather published the fallback preset applies (revision 0). No evaluation reads the future.
- **Propulsion.** At each 30 s step and waypoint, `VoyagePilot` takes the current bearing and the step’s wind speed and direction. It compares loaded rowing speed, direct sailing speed and [progress along the bearing on two tacks](wind-physics.md#9-tacking-navigation-and-waypoints). A direct course wins ties with tacking. Automatic orders allow full sail and use a reef when that is faster. An explicit reefed voyage keeps that limit. The ETA uses the same speeds, assuming a clear passage after the local channel check.
- **Room to tack.** The pilot rows in channels (a bank within 95 m on the next 250 m) and approaches the last 350 m of each leg directly. When a bend is within 250 m, the pilot checks the start of the following leg too. It keeps the sweeps out if the bend leads into a channel so the hull has room to turn. Elsewhere it holds the current tack until 600 m either side of the plotted line. Within 1.6 km of shore or the chart edge, it forecasts the turn and run with the movement planner, checks for room to turn again and probes the return to the plotted line up to 350 m ahead. If the preferred tack fails it tries the other side, unless that leads farther outside the corridor. With neither tack available the pilot takes the faster direct option, or rows back towards the line if a headland blocks the return. In open water it skips the extra forecast. The planner checks every issued movement against the coast and chart edge. The checkpoint position and heading determine the board after a reconnect.
- **Shore avoidance.** A slow ship leaving a bank within 250 m lines up before gathering way on a large turn, then resumes drive as soon as the turn finishes. Each helm order is checked up to its next mark or rig change. The pilot carries the loaded hull’s actual speed into a furled coast-down forecast. A disc around the straight run-out rules out distant hazards cheaply. Within reach of a bank, the pilot checks the coast and the hull’s fit alongside it at rowing speed. If the run is unsafe, the pilot tries rowing towards the planned leg, then offsets of 10°, 20°, 35°, 55° and 75° on either side. Each trial follows the usual waypoint and arrival rules. Inside the final stopping distance the pilot still steers but ships the oars. At rowing speed the same hull clearance applies while it slows. If no turn is safe, the ship furls and coasts up to the last clear sample. After braking to rest in clear water it may try again from rest. The trials use the same local chart and wind sample, with no extra weather reads or checkpoint writes.
- **Arrival.** The ship keeps its speed through intermediate marks. If a turning arc would miss a nearby mark on a direct course, the pilot checks the bearing again at the end of the turn. The server finds closest approach to 1 ms inside `waypointArriveM` (40 m), tightened to `channelArriveM` (8 m) near shore. At the final mark the ship must be within `stopRadiusM` (5 m) and down to `stopSpeedMs` (0.05 m/s) before the plan holds it at rest. The position stays where the hull drifted.
- **Sail changes.** From rest, the pilot limits sail to a reef for the first five seconds. It reefs again when the distance left falls to the loaded hull’s maximum run-out plus five seconds at top speed. On a straight approach it finds the first millisecond when the remaining distance matches `groundScale × τ × max(speed − stopSpeedMs, 0)`. Here τ is the manual helm’s furled response time including cargo inertia. The pilot furls, ships the oars and lets that same curve slow the hull. It checks the bearing again after turns and can row the last few metres. These decisions split the existing step using the same wind sample. Every new order goes through the usual coast and edge checks.
- **Rig orders.** The owner’s first leg of each stretch carries an optional `drive` of `full`, `reefed`, `oars` or `furled`. The last means no sail drive and oars stowed. The browser follows the approved trajectory at server time and changes the rig at those boundaries, even between polls. Older plans fall back to their intent. Rosters omit the field. No additional messages or database columns are required.
- **Other ends.** A voyage can stop short at a coast or chart edge. Elapsed time alone never stops a voyage.
- **Manual control wins.** An accepted intent ends the voyage (`cancelled` while it sailed, cleared once it had ended) and plans from the evaluated pose. A cancel command does the same with a hold.
- **Route change.** A new route starts a new voyage (`rev + 1`) at the current evaluated pose, rounded like any plan start.

### Checkpoints and cost

The voyage row stores a checkpoint: the step, its start time and exact pose, the waypoint index, the distance sailed and the status. Online reissues, joins and syncs store the newest one, so the next evaluation starts there. Observer progress goes to the Symfony app cache under the voyage's identity hash, and the owner's next evaluation starts from the furthest of the two.

Measured 2026-12-13 on the development machine (8 cores at load average 21 from other work, PHP 8.3 CLI with opcache, `backend/var` bench script, median of 5), evaluating 3 h of voyage in open Ionian water:

| Route | From a stale checkpoint (360 steps) | Per step (CPU) | From the previous step's checkpoint (1 step) |
| --- | --- | --- | --- |
| East, open water | 276 ms wall, 213 ms CPU | 0.59 ms | 3.2 ms wall, 1.3 ms CPU |
| South-east, across coast index bands | 421 ms wall, 374 ms CPU | 1.04 ms | 3.1 ms wall, 1.6 ms CPU |

The first version took about 10 ms per step: 2.4 ms in a weather query and 5.5 ms sampling the coast. Two changes brought it down without changing a single pose. `WeatherHistory` reads the published rows once per publication interval for all the past instants of a request. `Planner` skips coast sampling when the start's shore clearance exceeds everything the plan can travel plus the hull clearance, and the start is as far inside the edge margin (`PlannerOpenWaterTest` checks the shortcut never changes a plan).

On 2026-12-19, the loaded brig replayed the same 360 coastal checkpoints with and without the corrected braking forecast. Median CPU time rose from 516 to 643 ms near shore. For 360 offshore checkpoints the medians were 435 and 399 ms. Each figure uses three warm runs of the local PHP evaluator, excluding database access. Other work varied during these runs, so the offshore difference may reflect load. Shared-host capacity remains unmeasured.

The owner can advance up to `voyageMaxStepsPerEval` (720) past steps per evaluation. At 30 seconds per step this is six hours of simulation per batch. A route can take any number of batches. Observers share `voyageRosterStepsPerSync` (120) steps across one roster. A ship that needs more work appears once enough polls have cached its progress. These defaults come from local measurements. Hosting capacity is unmeasured.

On a long absence the server saves each partial checkpoint and the cumulative distance since the old lease ended. It responds to the join with HTTP 202 and `{"catchingUp":true}`. The client shows **Catching up on your voyage…** and repeats the same join after one second. A checkpoint later than the previous lease identifies an unfinished catch-up. Closing the tab again leaves that progress saved. Only the final response grants a new epoch, lease and current plan. A voyage that already reached its destination needs no simulation for the time spent at rest.

### Away ships

The browser gives live helms first choice of space at a shared berth. When several stationary away ships have the same saved position (within half a metre on both axes), it draws a single representative hull there. **Nearby ships** still lists each captain individually, live ships first. Hails, range and follow orders use the roster position, so visual spacing cannot hide a valid target or change the distance to it.

The observer scans the scene and visibility index backwards. The index carries the four box edges, so a distant ship can be skipped before fetching the voyage. The lease, owner, scene, box and self checks all apply before the candidate limit. For equal deadlines the query spells out the existing reverse index order (minimum x, maximum x, minimum z, maximum z, then actor ID, all descending). The final roster still sorts by live status, distance and actor ID.

A ship whose captain left stays in other captains' rosters with `away: true`: sailing its voyage (observers receive a plan derived from the voyage, never the intent), at rest where the voyage ended, or wherever it stopped when the captain left. It stays visible until `awayVisibleMs` (7 days) after the later of the captain leaving and the voyage ending, and in any case until the captain joins again. Guests never get a voyage or away visibility: the voyage endpoints answer them `registered_only`, and only movement rows with an account (`user_id` set, no `guest_key`) can have a voyage row.

The query stays bounded. Each voyage row carries `visible_until_ms` (with 1 h slack, so an online ship rewrites it rarely) and the box `min_x..max_x, min_z..max_z` the ship can still occupy (its checkpoint, the remaining waypoints, 2 km margin). The roster reads `(scene_id, visible_until_ms, min_x, max_x, min_z, max_z)` from one index, joined to `movement_actor` on the actor id for captains whose lease has ended (never guest rows) and to `user_account` for the name, longest visibility first, after the live captains and within the same 200-candidate cap. A sailing voyage has an open-ended visibility deadline. When an observer first sees it end, a conditional update shortens only the visibility deadline to seven days after the later of the lease end and arrival. The actor, voyage revision, plan epoch and sailing status must still match. Observer progress stays in cache.

Observers order plans by (epoch, rev). A derived plan's revision is `rev_base + (step − rev_step)` within the epoch: one more per step, and the step after the end once a voyage ended. The owner's join resets `rev_base` to its new revision.

### Voyage locks

| Request | Locks, in order |
| --- | --- |
| Voyage set or cancel | `captain` by id (the captain whose ship the tab sails), `movement_actor` by captain id, `movement_voyage` by actor id — the [global order](../backend/README.md#lock-order) |
| Join, intent, sync, leave | `movement_actor`, then `movement_voyage` by actor id (captains only) |
| Roster (observers) | Unlocked read after the owner transaction. One conditional update of the voyage row when its visibility deadline shortens. |

Each request is one short transaction; `MovementStore::transactional` retries a deadlock up to three times. Voyage commands are idempotent through `commandId` (16 to 64 of `[A-Za-z0-9_-]`): the row keeps the last command's id, a hash of its body and epoch, and its answer. The same id and body replays the answer and writes nothing; the same id with another body answers `idempotency_conflict`.

### Offline safety

`OfflineSafety::isProtectedOfflineVoyage(leaseUntilMs, now, status)` requires an expired lease and an evaluated `sailing` status. Use UTC milliseconds and evaluate at the target time, including the lease stop below. A stored checkpoint alone may predate arrival. An online pilot has no immunity. A successful rejoin renews the lease and clears protection by the next sync. Observers see `away: true` plus `offlineVoyage: true` while the ship is protected. A stopped or arrived ship only shows Away.

Setting a route and leaving a sailing ship check [local threats](piracy.md#offline-departure) under the locks above. A refused set returns 409 and preserves the old command receipt. A refused leave commits the safety reason and any challenge time before returning 409, keeping the lease live. A safe leave ends the lease immediately. Hails only admit live targets in the same scene at the instant of the recipient read. A rejected hail writes nothing. No safety update changes an inventory, balance or ledger.

For a lost connection, sync checks present danger and records changes to `offline_refusal`. At lease renewal the server also samples the voyage and timetable at expiry. A denial leaves the online pilot running and the voyage report carries `offlineRefusal` for the chart and helm. If polling stops, observers, fleet view and rejoin evaluate the same stop at lease expiry, before replaying any absence. A later clear sync can restore eligibility. Fleet standing and NPC assignments are snapshot reads to avoid reversing lock order. Concurrent changes become visible on the next check. A disconnected ship uses its last committed clearance without querying mutable traffic during replay.

### Storage and rollback

Apply `Version20261217201500` before deploying the safety checks. It adds nullable `last_challenge_ms` and `offline_refusal` to `movement_voyage`. Existing voyages start clear. To roll back, pause movement, restore the previous server and client and run its down migration before removing the voyage table. This discards cooldowns and denials. A pending stop that has yet to be checkpointed can sail on under the old code. Back up the table first if those decisions must be restored.

Migration `Version20261213213000` only adds `movement_voyage`, one row per captain's movement actor (PK `actor_id`, FK to `movement_actor.id` with cascade, so it runs after `Version20261213200000`, which made that id the surrogate key; deleting an account deletes its actor row and its voyage): the route (`waypoints`, `sails`, `hull_id`, `load_permille`, `t0_ms`, `start_pose`), `rev`, `status` (`idle`, `sailing`, `arrived`, `stopped`, `cancelled`), `checkpoint`, `arrived_at_ms`, the derived-revision base (`plan_epoch`, `rev_base`, `rev_step`), `away_sailed_m`, the command fields and the visibility box. `movement_actor` is unchanged. `down()` drops the table (run it before rolling back `Version20261213200000`): voyages in progress are lost, each ship stays at the last plan stored for it (at most two steps past its last write), and away ships leave rosters at once. A code rollback without `down()` leaves the table unread, with the same effect. `VoyageMigrationTest` runs `down()` and `up()` again; `GuestActorMigrationTest` rolls this migration back before the guest migration and forward after it.

### Failure and reconnect cases

| Case | Behaviour |
| --- | --- |
| Voyage answer lost | Within the epoch the client resends the same `commandId` and the server replays the stored answer. Under a new epoch the voyage in the join counts and nothing is sent again, so no stop is sailed twice. If the join has none, the page keeps the course, paused |
| Lease expired before the command arrived | `lease_expired`; the server looks for the command first, so it does not have it. The client joins again and, as above, does not send the route: she may have passed some of its marks. The same holds for a course given during an outage longer than the lease. |
| Tab closes during a voyage | `leave` ends the lease and keeps the voyage. If refused or disconnected, the last safety decision determines whether the voyage continues at lease expiry. |
| Captain returns | Join evaluates the voyage from the stored checkpoint at the moment the captain left and at now, stores the new checkpoint and reports `distanceSailedM` once ("While you were away"). The client takes the plan as the new session's. |
| Helm order given while reconnecting | `SyncClient` keeps the latest one and sends it once the server answers, also after a new join. The keys and the buttons at the helm both work meanwhile. Sails, oars and Stop hand the order over at once, without waiting for a frame. During a voyage the page orders the stop first, so the order also ends a voyage that the new join still reports. Anchoring waits for the connection, and the ship does not turn before it is back: a turn key ends no voyage meanwhile, and one held by a ship at rest leaves a turn order for the return. |
| Route set while a helm order has no answer yet | The route is the newer order: the lost helm order is not sent again, which would end the voyage |
| Re-join while a voyage sails | The client does not resend its last helm order, which would cancel the voyage |
| Two tabs | The newer join supersedes the older as before; the voyage belongs to the captain, not the tab |
| Weather published while away | Steps already past keep the wind they read; later steps read the new one |
| Coast across the route | Refused when set (`route_blocked` with the leg). The planner's coast stop still applies while sailing and ends the voyage as `stopped` |
| Database down | Requests fail and the client backs off. Nothing moves the ship meanwhile, and nothing is lost: the next evaluation catches up from the stored checkpoint. |

### Client

`SyncClient.setVoyage(waypoints, sails)` and `cancelVoyage()` send the command with a fresh `commandId` and retry it with the same id; `onVoyage` reports the voyage on join, command and changed sync unless a newer edit is pending; `voyageActive` tells the game to send no helm orders meanwhile.

A registered captain's automatic pilot submits all the ordered stops together, including turns around headlands. Both chart and helm show **Saving route…** until the server confirms the voyage, then **Sails offline** when cleared. A voyage request already in flight uses fetch keepalive. Closing the tab before confirmation can lose an unsent edit. **Online only** marks a route under manual propulsion or one the server refused.

On join, the client evaluates the plan at the synchronised server time because its start can be up to a step behind. It restores only the stops from `currentIndex` onwards. A stopped voyage retains its remaining stops paused, without an automatic helm order clearing them. The captain can resume, edit or cancel. Editing the course replaces the voyage with the edited stops. The game follows the approved plan without sending helm intents and shows a dismissible "While you were away" note after a return. While the voyage sails to the course's destination, the server's `remainingSeconds` replaces the client's estimate wherever that estimate times the destination: the itinerary total and destination row on the chart, and, once one stop is left, the helm's `waypoint-eta` (`data-source="server"`) and the chart's current-waypoint line. Voyage reports, refusals and a dismissed note republish the HUD reading at once instead of waiting for the frame loop, which stalls on software renderers. A refused edit shows the reason, cancels any older voyage and leaves the online pilot steering the edited route. A guest's courses never become voyages (`sail(…, voyages)` is false for a guest), so its pilot always steers with intents. Away captains' ships get the "away" nameplate mark ([nameplates](#nameplates)).

### Deviations and limits

- Status `stopped` (coast or edge) is added to `sailing` and `arrived`. `currentIndex` equals the waypoint count once arrived.
- Voyage plans start at the checkpoint's exact pose, not a rounded one, so the online and offline evaluations are bit-identical. Clients evaluate them unchanged.
- Cancel is `POST … {cancel: true}`; there is no DELETE.
- The chart and server use 31 m of shore clearance for straight legs, or the hull's minimum if greater. A ship inside that margin may use its initial clearance only to leave it, for at most 95 m before the first waypoint. The server validates every leg independently and checks actual motion against the coast.
- `remainingSeconds` assumes the current wind holds. It accounts for rowing, estimated upwind progress, the first 250 m of a close approach and the extra time to coast to rest. Once arrival is in the published plan, the countdown uses its exact end time. It avoids probing every future bank and omits initial acceleration. The client’s estimate in `atlas/arrival.ts` also allows for acceleration. It times intermediate stops, previews and local courses.
- A voyage can carry the full 160 stops allowed by the chart. The client rounds coordinates to millimetres to keep the request inside 8 KiB.
- The load is fixed when the route is set. A trade during a voyage applies from the next route.
- A publication whose effective time equals a step's sample instant is read by that step.
- Guests are recognised by the guest identity in the session (`Actor::isGuest()`), and stored rows by `movement_actor.guest_key` (`VoyageKeeper::eligible()`).

## Client package (`@aos/net-sync`)

Pure TypeScript, no Babylon, DOM or wall clock. The game provides the transport and timers.

- `trajectory`: `evaluatePlan(plan, tMs)`, the mirror of the PHP evaluator.
- `clock`: `ServerClock`. It keeps the last 8 (sent, server, received) samples and uses the offset of the lowest round trip. The applied offset slews at most 50 ms per second, jumps when the error exceeds 1 s, and never makes server time go backwards.
- `remoteTrack`: `RemoteTrack` for one remote ship. It ignores plans whose (epoch, rev) is not newer. On a new plan, it keeps the gap between the drawn pose and the new plan as an offset that decays over `remoteBlendSec`. It snaps when the gap exceeds `remoteSnapM`, on the first plan or on a scene change.
- `protocol`: parsers for every answer. A roster entry must carry `kind` (`captain` or `guest`) and a `name` of at most 64 characters, or the whole answer is refused.
- `roster`: `Roster.apply(entries, serverNow)` reports spawned, updated (newer plan, or a changed name, kind or hull) and departed actors. A departed actor fades for `departFadeMs` before it is removed. An actor that returns while fading is restored.
- `owner`: `reconcileOwner(local, serverPose, dtSec)`. The local simulator keeps control inside `ownerDeadbandM` and `ownerDeadbandDeg`. Beyond that, the excess error closes with time constant `ownerCorrectionSec`. Past `ownerSnapM` it snaps.
- `syncParts`: `SyncParts` rebuilds the whole answer from its [changed parts](#small-answers). It imports nothing, so `tools/sync` runs the same file.
- `syncClient`: `SyncClient`. One request in flight, intents before polls unless a poll is overdue (then the poll goes first, so intents cannot starve polls on slow links), latest intent wins. It polls at the server's `nextPollMs` (`hiddenPollMs` while hidden) and backs off on errors up to 30 s. It sends one `joinId` per instance, joins again automatically after `lease_expired` or `not_joined` (with `resumeEpoch`, at once the first time and with backoff if that join fails; without a `joinId` always after the backoff), `wake()` clears the backoff when the tab, the network or a frozen page comes back, and it stops on `superseded`. A 401 stops it as `signed_out` until `resume()`, which the page calls after the same account signed in again.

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

**`two`** joins captains A and B and polls both at the server's `nextPollMs`. A sails straight, turns 90° to starboard, goes close-hauled, tacks through the wind and furls. Repeating an intent `seq` must return `stale` and the same `rev`. A second sign-in and join for A must start on the old plan and return `superseded` for the old epoch on sync and intent.

A then stops polling. B must see A live until `leaseUntilMs`, then see the same ship marked [away](#away-ships). Neither captain sets an offline voyage, so the ship stays where the old plan ended at `min(endMs, leaseUntilMs)`. A must rejoin within 0.01 m of that position and appear live to B in the new epoch. After A explicitly leaves, B must again see the away ship at rest, this time at its position when the server accepted the leave. Both expiry and leave must make A's old sync return `409 lease_expired`. The trial exits 1 if any check fails. It measures the following.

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
