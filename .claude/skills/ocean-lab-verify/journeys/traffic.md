# Journey: NPC traffic

**Run:** `$S/run.sh journeys -g traffic` (about 1–2 min; real time).
**Relies on:** `TrafficFleet` (`apps/ocean-lab/src/traffic.ts`): seeded routes (seed 1805) of 4
legs around the spawn, every leg in water deeper than 12 m; 4 vessels at medium/high, 2 at low;
drawn only within 6 km of the camera focus; the same sailing model and autopilot as the player.
**Calibration:** (2026-12-07) with `VISIBLE_RANGE_M` cut from 6000 to 600, step 2 failed ("three-mast-trader-0 drawn only within 6 km"). Passes on the real code.

| # | Action | Expected |
| --- | --- | --- |
| 1 | Open `/?quality=low` | `inspect().traffic` has 2 vessels |
| 2 | Open `/?quality=medium&zoom=1` | 4 vessels, each in water deeper than the player's draft, not grounded; `visible` exactly when within 6 km of the ship; an active LOD when visible; `__aosLab.traffic` lists the same ids (minimap and chart markers) |
| 3 | Poll every 2 s until each vessel has moved > 10 m | elevation under every vessel stays below −draft and none grounds, at every poll; screenshot `traffic-far-zoom.png` |

**Traffic runs on rendered frames, not on `control.step()`.** `TrafficFleet.update` uses the
frame's `dtSec`, so a paused lab freezes it (captures stay reproducible) and `step(600)` moves the
player but not the traffic. Recipes that need traffic to move must run the clock (`resume()`) and
wait in real time; SwiftShader frames are slow and `dtSec` is clamped to 0.1 s, so simulated time
runs slower than wall time.

Not covered: traffic never grounding over a long run (the unit tests in `traffic.test.ts` check
that `planRoute` legs clear land), traffic–player collision (not implemented; see the
`t3/buoyancy-collision-shallows` TODO in SKILL.md), and how the ships look (concept captures).
