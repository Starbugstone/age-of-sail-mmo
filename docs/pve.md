# PvE and cooperative play — feasibility proposal

Status: design proposal, not an implemented or benchmarked system.

## Decision for the initial scope

Keep the first playable alpha centred on trading, exploration, visible players, persistent progression and proximity chat. No PvP. Do not block launch on synchronous cooperative combat. Solo NPC encounters are an optional next slice; preserve space for cooperative features without prematurely building a simulation service. O2switch/PHP/MariaDB remains the sole required production host.

## Levels of cooperation

| Mode | Approach | Relative hosting risk |
| --- | --- | --- |
| Social sailing | Voluntary convoys, shared destination, existing presence | Low |
| Group delivery | Server-tracked aggregate deliveries and reward ledger | Low |
| Shared discovery/gathering | Server-authoritative objective contributions | Low |
| Solo encounters | Private persisted encounter, server resolves timed actions | Low to moderate |
| Group boss | Small instance, shared event timeline and tactical decisions | Moderate; prototype after benchmarks |
| Continuous naval combat | High-rate authoritative simulation and collision | High; defer |

Group contracts let players help one another even if they log in at different times. A convoy might eventually have a shared objective and escort rewards; it does not need synchronized collision or combat. Keep individual cargo, rewards and wallet authoritative.

## Example future encounter: Kraken

A server-scheduled attack windup, visible to all participants, gives captains a meaningful time window to choose an action: change position, brace, repair, fire, or retreat. The browser animates tentacles, cannon flashes, waves and damage effects immediately for cosmetic feedback. The server determines actual damage, action eligibility and outcomes. Consider reload intervals around 8–15 seconds and telegraphs around 6–10 seconds as initial tuning experiments, not fixed design. With 2–3 second polling, choose windows generous enough to cover polling delays, network jitter and accessibility needs. Timing must be based on received authoritative state; no action should require sub-second reaction to an unseen event.

Use a separate small PvE scene (provisionally 2–4 human captains), entered via a server-verified nearby encounter invitation. Participant membership, ship state, ammo, cooldowns and position are canonical. Open-world spectators do not need combat snapshots; the world can show an encounter marker. No player damage, boarding or competitive hit detection.

## Request-driven encounter simulation

Maintain encounter state, participants, revision, logical time, bounded event schedule, and recorded action IDs. A command transaction:

1. Authenticate active membership and session; lock encounter and relevant participant state in a documented consistent order. Deduplicate action ID and reject stale/invalid input.
2. Advance authoritative time to the command's server-received/effective time, processing due events in deterministic order. Define tie-breaking and deadline rules so no double action or retroactive attack is possible. Use fixed seeds/server-generated outcomes where appropriate, not client-reported hits.
3. Validate position, range, ammunition, reload and eligibility; enqueue or resolve an accepted action. Atomically persist revisions, participants and scheduled effects. Return current snapshot/event cursor.
4. On terminal resolution, record rewards and costs atomically or via an idempotent settlement keyed by encounter and participant. Retries cannot grant double loot or avoid damage. Define inventory overflow, retreats, disconnect and abandoned encounter outcomes before implementation.

Polling may project due state for display without persisting every read; when an authoritative deadline or terminal settlement needs processing, materialize it with a short transaction. Cron can clean up or settle abandoned encounters, but active gameplay must not depend on minute-level cron. Cap catch-up work and total event counts; no request spins waiting for a future action. Disconnections must not pause a shared battle or allow reward duplication; select fair grace/retreat rules. Rejoin returns an authoritative revision and reconciles visuals. If no one is present, bounded resolution rules expire the instance and prevent farming.

Potential future endpoints: POST /encounters/{id}/join, POST /encounters/{id}/actions, POST /encounters/{id}/leave. Snapshot and event cursor may be folded into /presence/sync while in the instance, rather than adding a second polling loop. Suggested entities: encounter, encounter_participant, encounter_event, encounter_action_receipt, encounter_settlement. This is a proposal, not a final migration.

## Load and gameplay gates

At 2-second sync, 4 captains contribute 2 sync requests/second; 10 simultaneously active four-person encounters contribute 20 sync requests/second if all 40 participants use that cadence. These are part of existing presence traffic, not additive if sync is combined. Actions and processing/locking add load. Full response sizes, PHP bootstrap, shared-state lock contention and unrelated hosted websites matter more than rendering. Test under approved limits alongside normal trading, chat and sailing traffic.

Start with deterministic unit tests and two-browser local solo/coop spikes. Test concurrent final hits, simultaneous commands and event boundaries, server restarts, duplicate receipts, disconnected participants, delayed polls, stale revisions, unauthorized membership and forged damage/loot. Verify funds, ammo, cargo and rewards remain consistent; no PvP or double settlement.

Gate any release on measured p95 request latency, no sustained hosting throttling, and players reliably seeing telegraphs before decisions expire. Start with a low group cap. If tactical timed actions feel too sluggish on short polling, retain noncombat cooperation, defer group combat or evaluate the already-available Oracle VPS for push/simulation. Do not move to a paid VPS just to fulfil this proposal. Continuous combat is a separate architecture decision; a push gateway alone does not provide an authoritative simulation.
