# Journey: NPC traffic

**Run:** `$S/run.sh journeys -g 'traffic'` (this journey and `reduced motion: NPC traffic sails…` in `journeys-sea.spec.ts`, and `traffic contact` and
`traffic uses` in `journeys.spec.ts`, see [hull contact](hull-contact.md)).
**Relies on:** `TrafficFleet` (`apps/ocean-lab/src/traffic.ts`): seeded routes (`trade.schedule.merchantSeed` from the UTC regional day, 1805 only as fallback: add `events=fixture` for repeatable routes) of 4
legs around the spawn, every leg in water deeper than 12 m; 4 vessels (2 traders, 2 lateen
coasters) at every preset; drawn only within 6 km of the camera focus; the same sailing model,
autopilot and fixed step as the player (`traffic.step` runs inside the lab's simulation step, so
`control.step()` moves traffic too); hull contact through `resolveFleet`; cargo from `trafficLoad`
(default 0.6).
**Calibration (2026-12-07, after the merge):** with `VISIBLE_RANGE_M` set to 600, step 1 failed
("three-mast-trader-0 drawn only within 6 km of the camera focus"). Passes on the real code.

| # | Action | Expected |
| --- | --- | --- |
| 1 | Open `/?paused=1&quality=medium&zoom=1` | `inspect().traffic` has 4 vessels, each deeper than its own draft (`__aosLab.traffic[].draftM`), not grounded; `visible` exactly when within 6 km of the ship; an active LOD when visible; `__aosLab.traffic` (minimap and chart markers) lists the same ids |
| 2 | 18 × `step(10)` | after every step, no vessel over water shallower than its draft and none grounded |
| 3 | After 180 s | every vessel has moved more than 100 m; screenshot `traffic-far-zoom.png` |

Not covered here: how the ships look (concept captures and a real browser), and NPC routes over
long sessions (unit tests in `traffic.test.ts` check that `planRoute` legs clear land).
