# The island test fixture

The island test fixture is the first lab region: Cala Velastra, Torre Grigia and the sea around them, with the lab's own trading, fishing, contracts and pirate encounters. It was the public demo until the online build moved to the Mediterranean game ([decision](decisions.md#2026-12-13--trade-authority-seam-for-the-server-backed-game)). It now serves the tests only. The sailing, rendering and trade journeys, the browser probes and the [visual review](client.md#visual-review) frame it through `window.__aosLab.control`. The demo and online builds open the Mediterranean game, so players never see it.

Open it through the test harness (`openLab` in `frontend/e2e/support/lab.ts`, or `lab-eval.sh` in the [verification skill](../.claude/skills/ocean-lab-verify/SKILL.md)), or build the [fixture preview](../.claude/skills/ocean-lab-verify/journeys/profile-real-hardware.md) for manual checks and F3 profiles. `?quality=low|medium|high` selects a preset. The other start parameters (zoom, hour, sea state, wind, ship pose, paused clock...) are listed in the verification skill. They apply only to the fixture.

## The region

- A small piece of the Mediterranean: open water, a stretch of wild limestone coast with a beach and pines (preferred reference: `concept-art/wild-shore-refined.webp`), a few islets and rocks. Only charted land appears on the horizon.
- Sail freely, approach the shore without sailing onto land, and see your ship on a minimap and a full chart.
- Trade at Velastra and Torre Grigia, fish on two charted grounds or take the [pirate bounty](pve.md). Right-click or tap an NPC for [ship orders](piracy.md). The [local rules](economy.md#lab-test-fixed-prices-and-fishing) read the simulated ship and clock.
- Open [contracts](gameplay-demo.md#ships-contracts) with **J** or in a tavern. The [event draw](gameplay-demo.md#replaying-a-regional-draw) rotates at midnight UTC. The diagnostics panel gives the replay parameter. Use `?events=fixture` for a fixed rehearsal or `?fishing=fixture` to hold just the fishing marks.

## Clock, forecast and gusts

A normal session advances one hour every 90 simulation seconds. A full day takes 36 minutes. Pause freezes the sky, and stepping the lab advances the same clock. Set `?hour=18.5` for fixed lighting or switch **Day and night cycle** in diagnostics. The time slider places the sun immediately. The [online design](architecture.md#mediterranean-weather-and-daylight) uses geographic time and daylight.

The [18-minute local forecast](../shared/data/ocean/lab-weather.json) runs independently of the light. On a fresh voyage the wind starts from 244° at 13 kn, veers to 275° by one minute and backs to 214° at 29 kn as a storm peaks at 2 min 45 s. The sea settles by six minutes. Direction follows the shorter arc. The sailing tick uses interpolated mean wind and the nearer sea preset. Clouds, visibility, rain and waves blend across the front. Saving the voyage clock preserves forecast progress. Switch **Weather cycle** in F3 to hold or rejoin the forecast. Manual wind or sea changes and the URL parameters `sea`, `windFrom` or `windKn` hold weather for repeatable tests. Setting `hour` alone holds only the light.

Use `?gusts=cosmetic` (default) to keep short gusts out of passage speed, with gusted cloth, heel, audio and frame wind. Use `?gusts=gameplay` to apply the same wind to the player and traffic. The lab clock stands in for server UTC, so `?t=25&paused=1` freezes a reproducible gust. `control.setGustMode('cosmetic' | 'gameplay')` switches at runtime. `control.setGustOverride(factor)` holds a factor in [0.85, 1.2] for captures. Pass `null` to resume the schedule at the current clock time.

## Voyage save and recovery

The `hull` test parameter previews the same vessel at sea and alongside. For example, `?hull=lateen-coaster` shows the coaster and uses its sailing characteristics. The shipyard still controls ownership. Trade, fishing and other hold checks use the equipped ship’s capacity, including immediately after a purchase. Sailing applies the cargo mass to the preview vessel for its waterline and handling. An explicit `load` fraction overrides that display and handling until cleared. When the preview differs from the equipped ship, the save keeps the captain’s appearance but drops the sailing position and course. Remove `hull` to sail the equipped ship again from open water or the saved berth. The [quay journey](../frontend/e2e/journeys-quay.spec.ts) checks ownership, capacity and appearance across reloads.

The lab writes a single `aos.tradeLab.v1` record after economic actions, on page hide, on visibility loss and about every ten simulation seconds. A crash can lose the last interval of motion. The lab clock stays still while closed. Ordinary reloads restore the saved hull, cargo, propulsion, anchor, route and current leg. Explicit pose, sail, hull or time parameters override voyage recovery for test setups. A valid dock always places the ship at its berth. Weather controls, traffic and camera settings are session tools.

Earlier saves without captain data use the brig. If only the course is invalid, the lab clears it and furls sails at the saved position. If the position or motion is unsafe, the lab returns to spawn with the valid economy intact. Invalid economy data starts a fresh save. The HUD explains recovery and storage failures. Changing hulls requires a successful local write and reloads the scene. **Help → Reset lab save** clears progress, guide state, net activity and navigation.

## Market and fishing

Docking takes the captain ashore. Select **Market** to walk to the stalls or press **E** beside the merchant. It uses the public fixed-price table for the price comparison and per-unit resale margin. Mixed price comparisons read Neutral. Max quantities use the lab snapshot’s purse, hold space and units aboard. The market previews the order total and resulting hold mass, and the receipt stays visible while the commodity cards scroll. The lab authority rechecks every trade.

Fishing uses the lab’s simulation clock. The HUD shows a countdown on the disabled Haul button until 60 seconds have passed and marks the nets full at 120 seconds. The chart hatches the actual boundaries of both grounds. Their names use the nearest line that clears the geographic labels and harbour symbols by six CSS pixels.
