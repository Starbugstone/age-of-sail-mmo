# Journey: waypoints from the sea, minimap and chart

**Run:** `$S/run.sh journeys -g waypoints` (about 15 s).
**Calibration (2026-12-07):** with x and z swapped in the HUD pick handler, the minimap check failed
(waypoint 1791 m off). Passes on the fixed code.

| # | Action | Expected |
| --- | --- | --- |
| 1 | Open paused; sample minimap centre pixels | player colour `#173E59` present |
| 2 | Real click on the minimap 26% of canvas width west, 15% of canvas height north of centre | waypoint = ship plus the click offset converted at 3200 m across the minimap |
| 3 | Press `M` | dialog "Nautical chart"; player colour and Sorella Grigia land fill at their chart positions at device pixel ratio 2 |
| 4 | Real click on the chart at an open-water point 1000 m off the bow (found with `elevationAt`) | waypoint within 2 chart pixels; screenshot `chart-waypoint.png` |
| 5 | `M` closes; full sail, `step(180)` | autopilot active, distance down by more than 150 m |
| 6 | Click projected water east of the ship, then the ship and the island with water behind it | open water picks within 15 m; the ship and island show a notice and preserve the waypoint; the notice clears after six seconds |

The test uses the minimap view in `LabHud.vue` and the full chart view in `ChartPanel.vue`. Run `journeys -g "chart: pan"` for keyboard picks after zoom, Find ship and Fit region, and for pointer release without a click.

Run `$S/captures.sh -g 'navigation HUD'` to check the actual canvas text and halos at 390×844, 1280×720
and 1920×1080. The capture checks spacing between every pair of place names in Fit region and one
step zoomed in, then checks that Fit region restores the same positions. `npm run check` also
projects the real region through eight zoom levels and checks that panning only translates the labels.
