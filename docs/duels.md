# Practice duels at sea

The [Phase 10 trial](living-world-plan.md#phase-10-1v1-pvp-spike-gated) tests consenting captains on the ordinary shared sea. A challenge comes from Nearby ships. The sender offers, the other captain must accept, and both keep the helm. Any captain can ignore an offer. The game never spends ammunition on an invitation or an acceptance.

**Firing consumes real cargo.** A new bundle costs one powder keg and one crate of round shot. It supplies ten rounds in the current duel. Misses cost rounds too. Leftover rounds from an opened bundle expire with the duel. Unopened stock stays on board. Each side starts with 100 practice hull points. There is no prize, wager, standing change, permanent hull damage or loss of cargo on defeat. A ship keeps sailing when the duel ends.

## Entry and exit

These are the rules for two human captains. [Pirates and convoy escorts](npc-combat.md) use the same guns and movement plans with a separate start, escape and withdrawal policy. A pursuit can interrupt an invitation. It never accepts one on either captain’s behalf.

- Both ships need live leases, crews that can serve their fitted guns and at least one unopened ammunition bundle. Each must belong to a different signed-in account. Guests, offline passages, anchored ships, crews with fishing gear out and captains ashore are ineligible.
- The server checks both positions at invitation and acceptance. The separation must be at most 500 m. The existing [shelter policy](piracy.md) protects ports, bays and coastal waters. The same check applies throughout the duel.
- The sender can cancel and the recipient can decline during the 30-second offer. Neither can start a second duel while one is outstanding. A 60-second pause follows resolution. It applies to both ships after acceptance, and only the sender when an offer ends without acceptance. A captain on cooldown cannot send or receive a new challenge, even from a third ship. A pending invite cannot stop someone fishing, anchoring, leaving or starting a voyage. These actions interrupt the offer.
- An outstanding pirate demand takes priority. A captain can answer it and accept afterwards if the offer is still open. Kraken admission interrupts a pending offer. A captain already fighting the Kraken cannot duel. Once accepted, combat takes priority over new tolls and Kraken admission. Ordinary merchant hails remain available.
- Acceptance sets one six-second countdown. After this, crews have up to eight minutes to fight. Manual steering, sail changes and oars keep using the [normal sailing plans](movement-sync.md). During a duel, leaving, anchoring, fishing and starting an offline passage are unavailable.
- Closing or reloading a tab during the countdown or fight stops its local updates. The ship keeps its orders and remains exposed. Rejoining before the 50-second lease expires restores the fight, including ammunition spent, reloads and hull damage. The server still rejects attempts to leave an active duel.
- Sail or row to open the range to 700 m. Both ships then go free. At the crossing, the server compares each ship’s speed away from the other along their line of separation. It uses up to one second of the current plan immediately before the crossing. The ship opening the range faster gets `escaped`. The other sees `withdrew`. Entering shelter also ends the fight. A lost lease ends it with `disconnected`.
- A crew that reaches zero practice hull points loses. Simultaneous fatal impacts, expiry of the battle clock, or both ships exhausting their ammunition after the last shot lands give a draw. Safety, lease and time boundaries take precedence over a simultaneous impact. No shot damages a player after resolution.

The numbers are defaults in [duel.json](../shared/data/pve/duel.json), [gunnery.json](../shared/data/pve/gunnery.json) and [guns.json](../shared/data/ships/guns.json).

## Orders and snapshots

Send JSON to `POST /api/v1/movement/duel` with the same session and [captain pin](captains.md#tabs) as sailing. Send exactly the fields for one order. The server rejects unknown fields, including client timestamps, prices, aim points, cargo counts or damage. The caller chooses a fresh 16–64 character command key using letters, digits, hyphens and underscores.

| Order | Required fields beside `epoch`, `commandId` and `order` |
| --- | --- |
| `invite` | `targetId`, the peer's public movement actor ID |
| `accept`, `decline`, `cancel` | `id`, `revision` |
| `fire` | `id`, `revision`, `side` equal to `port` or `starboard` |

A successful receipt contains `serverTimeMs`, `commandId`, `opened` (0 or 1) and `duel`. The same private snapshot arrives as an optional `duel` on both movement join and sync. An open invitation, countdown or fight requests another poll after 1,000 ms, including immediately on rejoin. Idle sailing retains its usual cadence. Sailing receives the opponent's public movement plan in the roster. A full roster reserves one place for the opponent during an accepted duel.

| Snapshot fields | Meaning |
| --- | --- |
| `id`, `cursor`, `revision` | Shared duel ID, shared progression counter and the caller's own next command revision. Only that last number is an order precondition. Sort reports by ID, cursor and server time. |
| `phase`, `outgoing`, `opponentId`, `opponentName` | Phase is `invited`, `countdown`, `fighting` or `finished`. Outgoing identifies the challenger. |
| `opponentSails`, `opponentRowing` | Visible canvas setting (`full`, `reefed` or `furled`) and oars from the accepted plan. The opponent's destination, helm command and private cargo stay private. |
| `invitedMs`, `expiresMs`, `startMs`, `endMs`, `resolvedMs` | Absolute UTC milliseconds. Expiry is for the offer, start and end are the battle clock. A time not set yet is zero. |
| `result` | Empty during play. Final values are `victory`, `defeat`, `draw`, `escaped`, `withdrew`, `sheltered`, `disconnected`, `expired`, `declined`, `cancelled` or `interrupted`. |
| `hull`, `opponentHull`, `fired`, `hits`, `reserve`, `pairs` | Both practice hulls, then the caller's fired rounds, landed hits, open rounds and available unopened pairs. |
| `side`, `rangeM`, `maxRangeM`, `errorDeg` | Near broadside, current distance, longest fitted gun range and signed turn to bring the target abeam. Positive means turn starboard. |
| `bears`, `ready`, `reloadMs`, `canFire` | Predicted alignment, loaded guns in range with ammunition, relative wait for the next in-range gun (−1 if none in range), and whether the crew can fire now. A legal shot may miss. |
| `volleys` | Latest four volleys. Deduplicate by duel ID and volley `seq`. Each gives `actorId`, `side`, `atMs`, `from`, `target` and `rounds`. Poses at firing use world metres, clockwise radians from north and metres per second (`x`, `z`, `h`, `v`). Each round gives `station`, `dueMs`, world contact or splash `x` and `z`, and `damage` (zero for a miss). Hits also give `hitX` and `hitZ` in the defender’s local frame. Misses omit them. Older volleys may omit them on hits too. |

On a lost reply retry the exact command, including its original key. A successful replay returns the original receipt. Another order with that key is a conflict. An account suspension blocks the caller’s commands and replays with `account_suspended` (403). A captain challenging an unavailable peer receives `duel_peer` (409), with no account details. A superseded tab cannot use an old epoch. Rejoin and sync the current ship to recover the latest state. A live rejoin preserves progress and reloads. A lease gap cannot revive a fight. Results remain available for 120 seconds after resolution or until another duel supersedes them. The viewer can dismiss the report locally.

## Gunnery

At the server's firing time both ships are sampled from their accepted trajectories. The selected side must still face the target within 20 degrees of the beam. A wrong side, an empty hold and reserve, a fully reloading broadside or a target outside every gun's range costs nothing. Firing uses loaded stations in order, within each gun's range, up to available ammunition. Each station and side reloads independently. The 4-pounder reaches 450 m and reloads in 22 seconds. The 6-pounder reaches 550 m and reloads in 30 seconds.

For station index `i` among those firing, starting at zero, the predicted arrival is `atMs + ceil(1000 × (rangeM / 115 + i × 0.13))`. The sight leads the defender to its position at that time along the accepted plan. Each gun can traverse six degrees either way from the beam. The server tests the resulting ray against the defender's rotated waterline capsule, including its rounded ends, and the gun's maximum range. A glancing shot can catch the bow or stern. A miss splashes along the constrained ray.

Each hit uses the defender’s predicted centre and heading at that round’s own `dueMs`. `hitX` measures metres to starboard and `hitZ` metres towards the bow from the centre. Apply both offsets to the rendered ship’s current pose so a late impact stays on the struck plank as the ship moves or turns. Keep splashes at the world coordinates. Older hits still have those world coordinates as a fallback.

The sight and firing use the same calculation. The sight can still change in transit as ships steer. `bears` predicts contact for all firing stations, or all in-range guns while loading. An accepted volley fixes its contact points and potential damage immediately. A later turn cannot rewind it. Due rounds reduce practice hull points together by millisecond as long as the duel remains active. A separate bounded queue keeps all in-flight rounds even if the display history rolls forward. Replaying a sync cannot hit twice.

## Transactions and operations

1. A command looks up the two participants, then takes captain locks in ascending captain ID, both movement rows in that order, then their voyage rows. It rechecks ownership, account state, membership, epoch and the command receipt. Ship items and cargo are read under the captain locks. Any previous duel headers are locked in ascending ID before creating a new one. The final clock sample follows those waits and can never precede either ship’s current plan or the last committed duel event.
2. Movement takes the owner’s actor and voyage locks, followed by the shared duel header before any Kraken lock. It never waits on the peer’s actor. The server checks the previous trajectory and lease before replacing either and clamps planning and response times to the latest committed duel event. When a Kraken release overlaps an invitation, the helm takes the latest of both event times and the server clock before issuing the course and lease. It records that same course in the invitation. Docking, anchoring, fishing and voyage changes recheck the lease after any duel wait. Fishing, tolls and departure use the updated time for both movement and receipts. Finished reports are immutable. An active poll that needs no impact, boundary, plan or lease update can read the duel without locking it. A poll that predicts any state change re-reads the latest row under lock before applying that change.
3. A fired bundle, reload clocks, in-flight rounds, cargo cost basis, ship load and replay receipt commit together. Ledger entries debit exactly one `powder` and one `shot` from the firing captain's hold to `sink:duel` under one `duel_ammo` economy receipt. No purse or standing entry is permitted. A late inventory failure rolls back the shot. Lock contention returns a retryable busy response. A rejected stale order may still commit a previously due impact.
4. The normal intent limiter bounds orders. Active participants can use the existing encounter poll budget after the regular sync budget runs low. Membership and expiry come from the server. General sailing keeps its existing limit.
5. The existing cron job removes at most 25 duel records per run once their scheduled expiry is over a day old. Command replay rows cascade away. Deleting either actor also erases the shared record. An old movement pointer is cleared on next use. Permanent economy receipts and ledger entries survive normal duel pruning.

Migration `Version20261220110940` creates `duel`, `duel_action_receipt` and a nullable `movement_actor.duel_id`. Apply it before enabling this build. MariaDB DDL commits implicitly. For rollback, stop new duel orders, allow live fights to end, restore the previous application, then run this migration down. The down migration removes the movement pointer, command replays and temporary combat state. It preserves the permanent ammunition audit trail. Keep the updated ledger auditor available to recognise any recorded `duel_ammo` receipts.

## Poll cost and safety

On a new plan the server calculates a conservative bound on how far that ship can travel. It sums the duration of each leg times a speed bound and the leg’s distance scale. If the entire reachable disc lies outside port and shoreline protection and within the chart, every pose on the plan is exposed. Otherwise it records the first protected sample at one-second intervals, including the end of the plan. A replacement course discards that forecast. Exact checks at orders, events and polls protect the boundary between samples. Separation is evaluated on both trajectories at those instants and at most one second apart over moving intervals. A stable poll makes no duel write. The feature requires no new process, per-frame network request or whole-world scan.

## Local verification

From the backend test container run `vendor/bin/phpunit tests/Unit/Duel tests/Functional/DuelTest.php tests/Integration/DuelLockTest.php`. The suite covers turning targets, hull-relative impacts, range and arcs, independent reloads, rowing escape, simultaneous impacts, delayed requests crossing lease expiry, Kraken releases, invitations, crew limits, sail visibility, cargo rollback, account suspension, privacy and competing workers in the local test database. The [two-captain sea trial](duel-trial.md) gives browser commands, timing results and limitations.
