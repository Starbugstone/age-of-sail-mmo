# Journey: waypoints from the minimap and the chart

**Run:** `$S/run.sh journeys -g waypoints` (about 15 s).
**Calibration (2026-12-07):** with x and z swapped in the HUD pick handler, the minimap check failed
(waypoint 1791 m off). Passes on the fixed code.

| # | Action | Expected |
| --- | --- | --- |
| 1 | Open paused; sample minimap centre pixels | player colour `#173E59` present |
| 2 | Real click on the minimap 50 px east, 30 px north of centre | waypoint = ship + (50, 30) px × 3200 m / minimap width |
| 3 | Press `M` | dialog "Nautical chart"; player colour at the ship's chart position |
| 4 | Real click on the chart at an open-water point 1000 m off the bow (found with `elevationAt`) | waypoint within 2 chart pixels; screenshot `chart-waypoint.png` |
| 5 | `M` closes; full sail, `step(180)` | autopilot active, distance down by more than 150 m |

UI owners: the expected world point uses the chart views in `LabHud.vue`
(`minimapView`, `chartView`); change the test if those change.
