# M0B — Single-player gameplay demo

**Ready for a first uncoached playtest in the local build.** Can a new captain deliver olive oil, understand the profit, choose a shipyard purchase and decide where to go next?

The purpose of this milestone is to find out why a player chooses a second voyage after the first profitable sale. Keep the [ocean lab](ocean-lab.md) playable without a backend and preserve free sailing for handling and graphics tests. The first three sections distinguish implemented work from open playtest questions. The [roadmap](roadmap.md) covers the later multiplayer game.

## What works today

On 12 December 2026 the public demo and the reviewed production build both identified revision `32420ff`. The lab has a default merchant brig, two other hulls originally available through test settings, NPC traffic, crew, weather, wildlife, audio, shoals, rowing, anchoring and assisted routes. Velastra and Torre Grigia have working berths and markets. Seven goods have fixed prices. Banco dei Tonni and Secca dei Franti support timed fishing. The working tree adds local progression and an optional [solo pirate hunt](pve.md). Walkable towns, shared markets and other human players remain future work.

### A repeatable trading voyage

Start a fresh **disposable** browser profile with the empty brig, a 13 kn wind from 244°, Breeze and 300 silver. Select each harbour mark **after** undocking in this baseline. Let the pilot furl at the destination and coast below 1 kn, then dock. Buy 100 jars of olive oil at Velastra, sell at Torre Grigia, buy 100 sacks of grain there and sell back at Velastra.

| Leg | Reefed | Full sail | Purse after the listed trades | Hold |
| --- | ---: | ---: | ---: | ---: |
| Spawn to Velastra, buy oil | 2 min 01 s | 1 min 20 s | 120 silver | 6 t |
| Torre Grigia, sell oil and buy grain | 3 min 21 s | 2 min 09 s | 245 silver | 5 t |
| Velastra, sell grain | 6 min 50 s | 4 min 15 s | 475 silver | Empty |
| Total sailing time | 12 min 12 s | 7 min 44 s | Net gain 175 silver | |

These are single observations per sail plan in a production build of the lab using Chromium with SwiftShader, Medium, 1280 × 720 and a stepped clock. The run issued waypoint and market commands through the lab controls and sampled arrival each simulated second. The ship sailed every leg from its previous position. The full-sail run raised sail before each leg. Times exclude player decisions and menus. Human playtests will also need to account for learning, planning and time spent in port. Skip the optional pirate bounty during this baseline. Keep this fixed-price scenario available when experimenting with [market balance](economy.md#demo-balance-experiment).

## 1. Fix departures and interrupted voyages

### Planning before undocking

**Regression at `32420ff`, fixed locally.** Dock at Velastra, open the chart, select the Torre Grigia harbour mark, close the chart and press **Undock**. On the first simulated second the lab reported “Waypoint unreachable. Sails furled.” After 45 seconds the ship was still at the berth at 0 kn. Choosing the same mark after undocking reached about 5.7 kn in 45 seconds.

[Destination activation](../frontend/apps/ocean-lab/src/route.ts) keeps sails furled at the berth. [Undock](../frontend/apps/ocean-lab/src/lab.ts) now applies that same rule after releasing the lines when an unpaused destination is waiting. The original chart test failed before the change and passed afterwards. Retain the following checks.

- Exercise both orderings at both settlements with a single waypoint and a multi-stop route. Confirm the same first stop, propulsion and progress under equivalent conditions.
- With no destination, leave the ship at rest. Respect paused routes, rowing, anchor restrictions, manual helm override and failed undock attempts.
- Preserve real hazard checks. A dangerous leg must still pause or report why it cannot be sailed. Do not mask the refusal or move the ship to open water.

### Reloading at sea or during a cast

**Regression at `32420ff`, fixed locally.** Stop at Banco dei Tonni in daylight, furl, cast, wait 32 simulated seconds and reload at the default start. The old build restored the cast at spawn and lost the catch on the next tick. A separate reload 90 seconds into an oil delivery kept the 120 silver and 6 t of cargo but discarded the route and position. Docked reload already restores the berth.

The [local save](../frontend/packages/trade-lab/src/save.ts) now includes the captain and a [versioned voyage](../frontend/apps/ocean-lab/src/voyageSave.ts). The [lab](../frontend/apps/ocean-lab/src/lab.ts) restores a berth or valid sea position before checking the cast. Keep the following recovery cases in scope.

- Define a versioned local checkpoint for ship, safe position, heading, propulsion and anchor state, route and current leg, simulation clock, cast, cooldowns, purse and cargo. Save a consistent snapshot at meaningful changes and bounded intervals. Avoid per-frame writes.
- Restore before the first movement or fishing observation. A valid berth wins while docked. Validate hull, region, navigability, draft, route bounds and cast location. Freeze offline progress. Preserve valid earlier purse, cargo and dock data where possible. Explain any recovery or unavailable storage.
- Test reload under way, at anchor, docked, mid-cast and after hauling. A valid cast can finish once. A real departure still fouls nets. Test corrupt data, old saves, blocked storage and reset. Reset must clear related voyage state without reviving an old reward.
- Keep this data local and disposable. The future server supplies its own state on login and reconnect. Never import lab money, positions, discoveries or rewards into an account.

The [continuous voyage test](../frontend/e2e/journeys-voyage.spec.ts) now runs alongside the smoke test in CI. See [coverage and remaining device checks](quality.md#gameplay-demo-coverage).

## 2. Teach the first voyage

The first-delivery tracker suggests buying 100 jars of olive oil at Velastra, marks the buyer on request and shows the realised profit on the first matched sale at Torre Grigia. Choose **Free sail** to hide it and **Help → First delivery guide** to restore it. The guide never pays a bonus or overrides an existing course. Watch for missed approaches, grounding and manual takeover during the playtest.

Keep the objective visible without covering the compass or market. Use text alongside symbols, keyboard and touch controls, reduced motion and readable layouts at desktop and phone widths. Test whether a new player can complete the delivery without opening diagnostics or receiving instructions from a developer.

## 3. Give profit a purpose

Both ports offer the [shipyard](economy.md#local-shipyard). Try the long sweeps in a headwind or the light canvas after leaving a berth. Compare the coaster’s shallow draft with the starting brig’s hold. Ask players to explain the trade-off before buying. Observe whether spending their profits leaves them enough for the next cargo.

Try a few optional delivery contracts, local reputation and a captain’s log of voyages, new anchorages and sightings. Explain completion, cancellation and rewards. Record each discovery once. Prefer recognition or information for sightings. Keep server-verified wildlife rewards and shared fishing stock in their [later milestones](wildlife.md#10-implementation-slices).

## 4. Make routes worth comparing

Add one trading settlement using the existing harbour kit. Create a triangle where cargo weight, wind, distance and current demand can change the best destination. Run the [local market experiment](economy.md#demo-balance-experiment) with a fixed seed and compare actual journeys. Let a player recover from a poor trade through fishing or an affordable job. A third market does not require a third walkable town.

## 5. Walk through one port

Prototype Velastra first. Dock, leave the ship, walk from the quay to a market, outfitter and tavern, then return to the same ship and cast off. Reuse the market, upgrades and contract interactions. Check camera scale, paths, keyboard focus, loading transitions and recovery after a reload ashore. Keep essential trading accessible during the experiment. Measure asset load, frame times and memory across repeated transitions before multiplying scenes.

## 6. Decide whether to proceed

Invite new players to try a fresh save without coaching. Aim for a satisfying **20–30 minute** session. This is a proposed playtest window, not a completion deadline. Record the build, controls, device, elapsed time to each step, help needed, abandoned actions and player comments. Separate voluntary play from prompted tasks.

- Can they steer, read the chart, dock, identify a margin and complete a delivery?
- Can they explain the profit, buy an improvement and notice what changed?
- Which route or activity do they choose next, and why? Would they return?
- Can they close and resume the voyage without losing cargo, progress or a catch?
- Do the [hardware and accessibility checks](quality.md#gameplay-demo-coverage) support the experience?

Review the results with the maintainer. Address failed steps before expanding the world. Once sailing feel and the repeatable loop are accepted, begin guest sessions and durable state in M0. Keep the lab available as a regression environment.
