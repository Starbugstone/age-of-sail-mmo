# M0B — Single-player gameplay demo

**Can a captain enjoy the passage, recognise the harbour from sea, walk into town and find their way back aboard?** Use the demo to judge the look, controls and feel of that journey. Review the optional pirate encounter separately. The [roadmap](roadmap.md) puts economy balance, multiplayer and the wider world with the backend.

## What works today

The lab has three hulls, NPC traffic, an active deck watch, changing winds and weather, wildlife, audio, shoals, rowing, anchoring and assisted routes. Velastra and Torre Grigia have working berths and markets. Seven goods have fixed prices. The chart marks the two [daily fishing grounds](economy.md#lab-test-fixed-prices-and-fishing). Right-click or tap an NPC to open [ship orders](piracy.md). There is a skippable delivery guide, a shipyard, local saving and a [solo pirate hunt](pve.md). Both ports have a walkable waterfront, a captain editor and access to the same personal entrepôt. The visual and gameplay review is still open.

### Ship’s contracts

Go ashore and choose **Tavern → View contracts** at the Copper Gull in Velastra or the Salt Bell in Torre Grigia. Only the taverns offer new work. Each captain can have **one active contract** across both towns. You can read the other notices, but you must finish or release your current job before signing another.

**Accept contract** keeps the route on your chart. **Accept & plot course** is available with a clear helm and no unfinished course. Choose **Board ship**, then **Undock** to follow a course plotted in town.

At the helm, press **J** or choose **Menu → Contracts** on a phone to review your active job. You can release an eligible job aboard without pay. You must return to a tavern for another one. The pilot checks the loaded hull against surveyed water and looks for turns around the patrol. Watch the weather, the traffic and the chart warnings while sailing. You can steer yourself or change the route.

When you dock with the objective met, follow the highlighted **Tavern** button and choose **Claim reward**. You can also review the full terms under **View contracts** and claim from there. The price on the button includes earned bonuses and the daily premium. The job stays active until you claim it. You can leave town and come back later.

On long passages southeast from Velastra, a tack can carry you into pirate waters even when the line on the chart looks clear. In a south-southeasterly forecast the pilot can offer an extra turn east of the patrol. It checks both legs before plotting. If the wind changes while you wait in port, clear the course and mark the destination again to get a fresh recommendation. The pilot leaves existing marks in place until you change them.

| Notice | What earns the fee | Silver | Optional bonus | Reputation |
| --- | --- | ---: | --- | ---: |
| A flag in the swell | Land three survivors and claim at either tavern | 38 | 14 for docking within three sailing minutes of recovery | +6 |
| Supper at the Salt Bell | Haul five baskets after signing and hand them over at the Salt Bell in Torre Grigia | 32 | 12 for landing at least twelve baskets in one haul | +3 |
| The Kestrel warrant | Sink, capture or successfully menace the raider, then claim at the Copper Gull in Velastra | 30 | 20 for capturing her | +5 |

The starred notice includes eight extra silver in its displayed fee. The ledger records completed voyages and the latest receipt. These are repeatable test jobs with provisional rewards. The warrant pays separately from a battle bounty. Buying passage or escaping earns no proof. A later capture before claiming improves the proof. Keep five baskets of fresh fish in the hold until you claim the fishing reward. The tavern takes exactly five at that point.

On a rescue, steer toward the quartered red and ivory flag. **Watch boat** follows the tender and frames the climb on the receiving side. **Release view** restores the sailing camera. Within 35 m of the charted signal, slow to 1.5 kn or less and choose **Throw line**. Hold position for eight seconds. If the line slips you can try again. Once the survivors are aboard, bring them ashore and claim their rescue at a tavern before taking another job. Your first landing stops the return timer. Walking to the tavern or collecting later costs no bonus. Late arrivals can still claim the base fee.

### Replaying a regional draw

Open **F3** and copy the **Event replay** query into the lab URL. For example, `?events=20799-789514418` puts the Cicala rescue on the tavern board. `?events=20800-258205328` reproduces La Perla and `?events=0-0` reproduces Vento Verde. Use a separate browser profile for a new captain. A replay keeps any existing local progress. It pins the public schedule only. Helm input, weather, elapsed time, progression and boarding rolls can still change the result.

The normal demo takes a fresh draw at real UTC midnight. It chooses the fishing banks, distress signal, featured notice, merchant routes and the earliest time for a boarding rush. The same choice can recur. Existing jobs keep their terms. Nets already soaking, a pursuit in progress and a vessel’s current leg keep their original state. A merchant joins the next route at a clear waypoint. The draw never resets your save or silently redirects your course.

Use `?events=fixture` for the fixed training setup with the original fishing marks, merchant routes, rescue order, standard fees and 14-second rush threshold. `?fishing=fixture` holds just the two fishing marks. For example, `?events=0-0&fishing=fixture` places the Vento Verde signal alongside the training banks. F3 preserves both settings. Omit the overrides to return to the rotating demo.

### A repeatable trading voyage

For the historical fixed-weather baseline, start in a fresh **disposable** browser profile with the empty brig, a 13 kn wind from 244°, Breeze and 300 silver. Use `?sea=breeze&windFrom=244&windKn=13` to hold this forecast and select the sail plan manually on each leg. In an ordinary voyage the pilot adjusts sail to the wind and approach. Select each harbour mark **after** undocking in this baseline. Let the pilot furl on approach and dock once below 1 kn. Buy 100 jars of olive oil at Velastra, sell at Torre Grigia, buy 100 sacks of grain there and sell back at Velastra.

| Leg | Reefed | Full sail | Purse after the listed trades | Hold |
| --- | ---: | ---: | ---: | ---: |
| Spawn to Velastra, buy oil | 2 min 01 s | 1 min 20 s | 120 silver | 6 t |
| Torre Grigia, sell oil and buy grain | 3 min 21 s | 2 min 09 s | 245 silver | 5 t |
| Velastra, sell grain | 6 min 50 s | 4 min 15 s | 475 silver | Empty |
| Total sailing time | 12 min 12 s | 7 min 44 s | Net gain 175 silver | |

These are single observations per sail plan in a production build of the lab using Chromium with SwiftShader, Medium, 1280 × 720 and a stepped clock. The run issued waypoint and market commands through the lab controls and sampled arrival each simulated second. The ship sailed every leg from its previous position. The full-sail run raised sail before each leg. Times exclude player decisions and menus. Human playtests will also need to account for learning, planning and time spent in port. Skip the optional pirate bounty during this baseline. Keep these prices fixed so a change in cargo handling or voyage time can be reproduced.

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

## 3. Review the passage

Sail the same approach to Velastra by day and at dusk. Repeat in rough weather with cargo aboard. Check the view from near the deck and from the elevated camera while turning, tacking, slowing and docking.

| Area under review | What to look for |
| --- | --- |
| Sailing and graphics | Can the player judge speed, heel and distance to shore? Look for hull gaps, clipping, distracting camera motion, abrupt changes in detail and a wake that disagrees with the turn. |
| Weather | Move from calm through breeze to storm and back. Do clouds, light, sails, water, sound and helm response tell the same story? Can the player still read the wind and steer with reduced motion or muted audio? |
| Land generation | Follow both coasts from the horizon to the berth. Check for repeated silhouettes, visible tile seams, sudden vegetation changes, floating rocks and mismatches between the visible shoreline, chart, shoals and navigable water. |
| Ship handling | Try the shipyard’s long sweeps in a headwind and light canvas on departure. Can the player feel the change? Compare a loaded brig with a shallow-draft coaster. |

Record the route, camera, weather, hour, hull and quality preset for each issue so the same view can be checked after a change.

## 4. Review the optional pirate patrol

Try the [Red Kestrel encounter](pve.md) separately from the delivery. Let a player decide whether to approach or leave. Can they recognise the danger, keep track of both ships while steering, understand damage and disengage? On another attempt, check whether boarding, the outcome and the return for repairs make sense. Ask which moments were exciting, confusing or repetitive. Decide whether to keep, revise or defer this encounter before adding more enemies.

## 5. Walk through Velastra and Torre Grigia

Dock at either port to step onto the quay. The third-person camera follows your captain. Try **Customise** to preview skin tone, hair, coat and sash colours. Toggle the tricorne, ponytail and beard. Choose **Portrait** to see the face or **Full figure** to check the silhouette. Drag or use the arrow keys to turn. **Save appearance** carries those colours and accessories to your helm on every ship. Reload and check it again. Try a second change and cancel it.

At sea on Medium or High, keep scrolling in or spreading two fingers past the usual chase view to magnify the deck up to 5×. Orbit to a stern quarter for a view of the captain. Masts, rigging and set sails can obscure the helm from the bow. Zoom back out to sail. Low keeps the ordinary chase view and shows sailors during boarding.

Walk with WASD or the arrow keys, hold Shift to run and press E near a service. Drag or use Q and R to turn the camera. Zoom with the wheel or the on-screen buttons. Click or tap the ground to walk there, or select a destination to follow a route and interact on arrival. Visit the market, shipyard, entrepôt and tavern. Services open when the captain reaches the attendant. Select **Board ship** to return to the helm. Plot a route and select **Undock**, or use **Go ashore** to return to town.

Both ports share a quay, three connecting streets and a market square. Velastra has a domed chapel and bell tower. Torre Grigia has a stone signal tower and blue banners. Try the central lane and both side streets. Listen for water and gulls fading on the way inland, creaking timbers near the shipyard and voices around the stalls. After dark the inn is busier. Check **Sound** ashore and aboard.

The [walkable area](../frontend/apps/ocean-lab/src/port/paths.ts) uses a shared clearance map for manual steps, saved positions and click routes. A service checks the captain’s current stop before accepting a player action. The existing lab control API can still prepare fixtures directly. Server-side validation of visits and transfers belongs to the backend milestone.

Check street and character scale, paths, camera obstruction, keyboard focus, touch controls and the transition between helm and foot controls. Reload ashore and verify that the ship stays at its berth. Measure load time, frame times and memory over repeated trips ashore and back.

### Personal entrepôt

Each player has one private inventory accessible at every port. Store cargo at Velastra’s entrepôt and collect it from the attendant in Torre Grigia.

Use **Inventory** or **I** aboard to inspect the hold. At either entrepôt, select a stack in **Ship’s hold** or **Entrepôt**, enter a quantity or choose **Max**, then **Deposit** or **Withdraw**. Check the icon, quantity, free space and mass after each move.

The demo accepts all seven existing goods. Try 100 jars of oil (6 t) split into 64 and 36, then transfer 17 jars. Timber and wine stack to 32. The store has 18 slots. Rare collectibles and online storage restrictions remain open.

1. Deposit 17 jars in Velastra. Reload ashore and confirm 17 jars in storage and 83 aboard (4.98 t).
2. Change ships and sail to Torre Grigia. Open the same store and confirm the 17 jars are still there.
3. Fill the hold and try to withdraw the jars. Explain the refusal and leave both inventories unchanged. Free enough space and withdraw them. Verify the added mass aboard and the empty store after a reload and again in Velastra.
4. Save the hold and store together. Reset clears both. No local items transfer to an online account.

## 6. Decide whether to proceed

Observe new players on a fresh save without coaching. Record the build, controls, device, points of confusion and player comments. Separate voluntary choices from prompted tests. Check whether they can sail, recognise an approach, dock, explore Velastra, store an item, return aboard and resume after closing the game.

Review the passage, port, PvE decision and [hardware and accessibility results](quality.md#gameplay-demo-coverage) with the maintainer. Address problems with the look and feel or the ability to complete the journey. Once accepted, begin guest sessions and durable state in M0. Keep the standalone lab and fixed-price voyage for regression testing.
