# Journey: waypoints and routes from the sea, minimap and chart

## The Mediterranean game

**Run:** `$S/run.sh journeys journeys-navigation journeys-camera`
and `$S/unit.sh atlas/course.test courseLight`. Read state with `window.__maestrale.inspect()`
(`atlas/sailing.ts`): ship, active `target`, remaining `legs` and `arrow` (`visible`, `marks`,
`bearingRad`, `ring`, `label`).

| Action | Expected |
| --- | --- |
| Tap water on the minimap, then **Cancel** | The course line (test id `course`) reads "Bound for …" with **Pause** and **Cancel**, then clears. Under SwiftShader at load 16 a HUD change can take 4 s. |
| **M**, **Find ship**, tap water 942 m east and 825 m south of the ship, then **Set course** | A tap only selects the water. **Set course** plots it and leaves the chart open; close it with **M** or **Close**. The target is within 3 chart pixels. `legs` equals `[target]`. A solo voyage waits while the chart is open. |
| Look at the sea | `arrow.visible`, more than five chevrons, bearing within 2° of ship-to-target, the buoy (`ring`) on the target. `arrow.label.text` reads "Waypoint · 0.xx nm". The on-screen label shows the title and distance separately. |
| Look at the minimap, then reopen the chart | A numbered cream stop with a red ring at the target and red dashes at the leg midpoint on both. |
| Wait | The heading error to the target falls by more than 20°. |
| Click the 3D sea, then **H** twice | The target changes and the chevrons follow it. **H** hides the chevrons and the label, and **H** again shows them. |

Plot from the inset. Check **Est.** at the helm and the remaining time on the chart.
From a fresh Venice start, search for **Trieste**, press Enter and choose **Set course**.
Reopen the chart and expand the itinerary. Expect multiple legs out of the lagoon and a
cumulative estimate to each stop in real sailing time. The calculation holds current weather
constant and accounts for tacking. It cannot predict later wind changes.

Bends the pilot added stay folded: open them with **Show the pilot’s N marks**. Focus a **Find
Pilot’s mark on the chart** button and press Enter. Drag that mark, then try **Remove Pilot’s mark**
with the keyboard. The destination must survive. If a change would cut through shore, expect
"That change would cross the shore. Existing course kept." and the previous safe course. The independent movement tests cover server clipping.

During a pilot turn the camera keeps its yaw. Cancel, steer manually at close zoom and verify
it follows the hull again. Zoom out five wheel steps and steer the other way. Camera yaw
should stay within 2° of its previous direction.

## The island fixture lab

**Run:** `$S/run.sh journeys journeys.spec.ts -g 'waypoints:|chart: pan'` (four tests).
**Calibration (2026-12-07):** with x and z swapped in the HUD pick handler, the minimap check failed
(waypoint 1791 m off). Passes on the fixed code.

| # | Action | Expected |
| --- | --- | --- |
| 1 | Open paused; sample minimap centre pixels | player colour `#173E59` present |
| 2 | Real click on the minimap 26% of canvas width west, 15% of canvas height north of centre | waypoint = ship plus the click offset converted at 3200 m across the minimap |
| 3 | Press `M` | dialog "Nautical chart"; player colour and Sorella Grigia land fill at their chart positions at device pixel ratio 2 |
| 4 | Real click on the chart at an open-water point 1000 m away, 50 to 130° off the bow (`openWaterTarget`, found with `elevationAt`) | waypoint within 2 chart pixels; screenshot `chart-waypoint.png` |
| 5 | `M` closes; full sail, `step(45)` | autopilot active, distance down by more than 150 m |
| 6 | Click projected water east of the ship, then the ship and the island with water behind it; Shift-click water, then a plain click | open water picks within 15 m; the ship and island show "Choose open water clear of land and ships." and preserve the waypoint; the notice clears after six seconds; Shift-click appends a route stop and a plain click replaces the route |

The test uses the minimap view in `LabHud.vue` and the full chart view in `ChartPanel.vue`. Run `journeys -g "chart: pan"` for keyboard picks after zoom, Find ship and Fit region, and for pointer release without a click.

Run `$S/captures.sh -g 'navigation HUD'` to check the actual canvas text and halos at 390×844, 1280×720
and 1920×1080. The capture checks spacing between every pair of place names in Fit region and one
step zoomed in, then checks that Fit region restores the same positions. `npm run check` also
projects the real region through eight zoom levels and checks that panning only translates the labels.

**Load-sensitive journeys: rerun on a quiet host before calling a failure a regression.** These
two run in real time and poll pixels or DOM boxes, so heavy parallel SwiftShader load times them out:

- `waypoints: click open water in 3D…` (`journeys.spec.ts`, the camera-orbit check
  that the badge moves more than 40 px): timed out under parallel load; one pixel read took 133 s
  (coordinator, 2026-12-08). Here it failed three times earlier, at `world-waypoint` still
  hidden after the 5 s `toBeVisible`: on 005eba6 at load average 50–62, and on b90f010 at load 35
  when run with only five other tests (44 s). The badge needs two rendered frames: the HUD refresh
  enables it, and the next frame projects it. At the same load the same scene showed it on the
  second frame, 2.8 s after `setWaypoint`, with one frame taking 1.9 s:
  `VIEWPORT=1280x720 $S/lab-eval.sh 'paused=1&quality=medium&zoom=0.72&heading=0&orbit=0&hour=18.5'`
  with `c.setWaypoint({x: p.x + 30, z: p.z + 290})`, then `hidden` after each `nextFrames(1)`.
- `HiDPI chart › waypoints: click the minimap and the chart…` (`journeys.spec.ts`): failed
  "player marker on the chart" (one frame read by `canvasHasColourNear`, no retry) twice in full suites at load 50–62. The same frame read
  with `DPR=2 $S/lab-eval.sh` found `#173E59` exactly at the tested pixel, so the marker is drawn.
  Run with only five other tests on b90f010 at load 35, it passed (3.5 min).

Rerun one at a time when the load average is low: `$S/run.sh journeys -g 'click open water'`.


## Plan and sail a route

Run `$S/unit.sh route.test`. Check the island controls below manually. For the live game use `$S/run.sh journeys journeys-navigation`.

| Action | Expected |
| --- | --- |
| Start furled, set a single waypoint, then step through arrival | Reefed sail appears immediately. Change sail and row while the pilot steers. The pilot furls in advance, ships the oars and stops within 5 m at 0 kn. The mark stays visible until cleared. |
| Shift-click three separate water points in Fit region | Three numbered stops are joined in order. The HUD shows Stop 1 of 3, the distance and bearing, and the total remaining distance. |
| Step through the first stop, reef, row, ship the oars and raise sail | The pilot keeps Stop 2 active through propulsion changes. Both intermediate arrivals keep full sail. At the final stop the ship rests within 5 m and the tracker keeps the mark. |
| Start another route and steer with A/D or a helm button, then repeat with Escape | The entire route clears and propulsion stays as ordered. |
| On a 390×844 touch viewport, start furled, toggle Add stop and tap three times | The first stop sets reefed sail and the rest append with the same sail plan. Tap a stop to select it, drag to move it, remove it, or undo the last stop. Shift+Enter appends. A plain tap replaces the plan with a single waypoint. Clear route removes it and keeps reefed sail. |
| Anchor at Cala Velastra, then weigh and select Resume route | The HUD shows the reason for the pause. A new single waypoint requires weighing anchor first. Resuming the paused route keeps the same stop and sets reefed sail. |
| Try an endpoint on Sorella Grigia | Both chart and strict control reject the stop. The existing plan stays intact. |
| Set a leg across the submerged shallows south of Sorella Grigia | The route is accepted and the chart says “Leg 2 crosses shoal water”. |
| Append to a 12-stop route or sail to a stop inside the pilot's edge clearance | The chart reports the cap. The pilot pauses an unreachable route and furls sail. |

`control.setRoute(stops | null)` replaces or clears the plan. Stops use world metres. Invalid shapes or
non-finite coordinates throw TypeError, while an invalid count, out-of-bounds point or non-navigable
endpoint throws RangeError. `control.route()` and `control.inspect().ship.route` return copied stops,
a zero-based current index, paused state and pause reason. `null` means there is no plan.

To capture four stops at 1280×720 and 390×844, use `lab-eval.sh` with
`paused=1&quality=low&chart=1` and set stops to `(-1700,-1750),(-650,-2450),(1300,-1900),(3250,-1250)`.
The fourth leg crosses shoal water. For a stepped turn, use `media.sh` with full sail, heading 90°,
wind from 210° at 18 kn and stops `(550,-1470),(1050,-1050),(1580,-1300)`. Step 52.2 seconds in
setup, then capture 105 frames at 30 fps as the ship rounds Stop 2.

## Pinch and wheel zoom

Merged 2026-12-09 (79393d5). Run `$S/run.sh journeys journeys-pinch` (seven checks including fish and anchorage picks, High pinch and Medium wheel to 5× deck zoom, and the Low chase limit) and `$S/unit.sh pointerGesture chart.test cameraRig`.

| Test | Expected |
| --- | --- |
| `sea: pinch out and in…` | a pinch does nothing until the fingers move apart; pinching out halves `camera().radiusM` and pinching in restores it; `orbitDeg` and `visualViewport.scale` unchanged (no page zoom), no waypoint picked; a one-finger drag still orbits and keeps the waypoint |
| `chart: pinch scales and pans…`, `minimap: …` | the map scales by the pinch factor about the moving midpoint and pans with it; no waypoint picked |
| `chart: desktop ctrl+wheel zooms about the cursor` | the world point under the cursor stays put while the chart scales |

Gestures live in `packages/ui/src/pointerGesture.ts` (shared by `ChartCanvas.vue`) and
`apps/ocean-lab/src/waterInput.ts` (the sea view, which also owns click and Shift-click picks).
