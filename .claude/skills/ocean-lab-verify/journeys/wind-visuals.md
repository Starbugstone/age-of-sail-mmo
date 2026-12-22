# Journey: wind on the water, the wind-lines assist and reduced motion

**Run:** `$S/run.sh journeys journeys-wind -g 'wind lines'` (about 1 min), `PROBE_TIMEOUT=1200 $S/webgl-probe.sh
windAssist` (allow extra time on software WebGL, writes `frontend/lab-captures/wind/hud/{animated,off,static,static-off}.png`
and `draws.json`), `$S/unit.sh windVisuals windAssist`, then the per-preset check and frames below.
**Source:** `packages/ocean/src/windVisuals.ts` (`windBudget`, `spumeStrength`, `SurfaceWind`),
`windAssist.ts` (wind trails: 20/30/42 candidate slots on Low/Medium/High,
at most six drawn ribbons of 40 segments), `particles.ts` (`rain`, `spray`,
`crest` meshes), `ocean.ts` (`setWindAssist`), `apps/ocean-lab/src/state.ts` (first-voyage default,
`localStorage` key `aos.windLinesDismissed`), `lab.ts` (`setWindAssist`), `LabHud.vue` (Help
button "Wind lines · <mode>"). Spec: docs/wind-physics.md §11 and docs/art-and-sailing.md
("Wind trails"). Trails are now opt-in by default.

**What each preset draws** (`windBudget`; GPU pools, not tuning targets):

| Preset | Rain quads | Bow spray quads per bow | Crest spume quads | Windrows |
| --- | --- | --- | --- | --- |
| low    | 0          | 80                      | 0                 | no       |
| medium | 330 | 160 | 320 | no |
| high   | 750        | 640                     | 960               | yes      |

Every preset has cat's-paws (surface patches drifting downwind at 0.42 × wind speed in world
metres on the simulation clock, contrast rising with the gust factor) and spume streaks from
Beaufort 6 (10.8 m/s). Bow spray is shared by at most five full-density bows.

| # | Action | Expected |
| --- | --- | --- |
| 1   | `$S/lab-eval.sh 'paused=1&sea=storm&windKn=30&sails=reefed&reducedMotion=0'` with, for each preset, `c.setQuality(q); c.setPose({x:0,z:-1470,headingDeg:90,speedKn:6}); c.step(2); await c.nextFrames(3); return c.inspect().effects` | low: `rain` false, `spray` 5; medium and high: `rain` true, `spray` 5 (player + four NPCs). Then `c.setReducedMotion(true)`, `step(0.5)`, 3 frames: rain false, spray 0                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 2 | Open `/?paused=1&quality=low&reducedMotion=0` with no preference | `windAssist` starts `off`. Help → Wind lines starts with `aria-pressed=false`. Enable it and expect animated trails. |
| 3 | Reopen with `reducedMotion=1` | Opt-in survives reload as static lines. `setReducedMotion(false)` restores animation. Disable the lines in Help and check that reload keeps them off. |
| 4 | `webgl-probe.sh windAssist` reads the submitted WebGL draw and pixels | One blended instanced draw after the water, with depth testing and no depth write. Existing ribbon centres advance at the effective wind speed, including a ×1.15 gust. The same ribbon draws thinner at twice the distance. The brig masks a ribbon behind the sails, a ribbon in front remains visible, and the vessel envelope suppresses ribbons within the rig even with depth testing disabled. Storm fog density rises with the scene, and darkness and overcast dim the ink. Dismissal survives reload. Reduced motion keeps the positions and lifetime phase fixed, including during a gust. Animated and static trails both change a small number of pixels. Writes `lab-captures/wind/hud/draws.json`. |
| 5 | Unit `windVisuals.test.ts` | ink advects downwind for eight directions; cross-swell wind uses the true wind; a gust raises contrast without moving patches; reduced motion freezes patch and assist translation (`hatchOffset`, still the field name) and lowers contrast (× 0.62); spume gated at Beaufort 6; pools capped as in the table, windrows only on High |
| 6 | Unit `windAssist.test.ts` | A yaw orbit and a ship-relative camera translation leave existing trail centres and widths unchanged at the same simulation time. A half orbit frees slots for newborn ribbons. During 105 stepped frames at a cruising ship speed and a preset change, replacements enter at zero phase and on-screen trails finish fading before they leave. Tactical spawns have larger physical dimensions. Stepping advances animated centres at the gusted wind speed and keeps still ribbons fixed. |

For the stills and clips below, enable trails explicitly. In each fresh browser add
`localStorage.setItem("aos.windLinesDismissed","0");` to the setup body and use `RELOAD=1`.
The first load sets the preference and the reloaded page draws the trails. Verify with
`RELOAD=1 $S/lab-eval.sh 'paused=1&quality=low&reducedMotion=0' 'localStorage.setItem("aos.windLinesDismissed","0"); return s.windAssist'`.
Expect `off` then `animated`.

**By eye** (say so in a report): `VIEWPORT=1280x720 RELOAD=1 SHOT=wind-<q> $S/lab-eval.sh
'paused=1&quality=<q>&t=100&zoom=.28&hour=15&sea=rough&windFrom=90&windKn=22' 'localStorage.setItem("aos.windLinesDismissed","0"); c.showHud(false);
await c.nextFrames(3); return null'` for `low`, `medium`, `high`, then open
`frontend/lab-captures/eval/wind-*.png`: streaks and patches run with the wind (from the east →
strokes flow west), windrows only on High, the trails read as painted air above the sea, not
arrows on the HUD. Motion (patch drift, trail heads and curls) needs a clip: `RELOAD=1 $S/media.sh wind-drift 60
'paused=1&quality=medium&zoom=.28&hour=15&sea=rough&windFrom=90&windKn=22' 'localStorage.setItem("aos.windLinesDismissed","0");'`.

**Calibration (2026-12-08 @ 782bd5c, the old hatch assist):** step 1 measured as listed. `windAssist.js` passed on an
idle machine (recorded in SKILL.md, 2026-12-08); at load average 30–50 its Medium screenshot
exceeded Playwright's 30 s default twice ("page.screenshot: Timeout 30000ms exceeded" after
"fonts loaded"); a Low screenshot of the same scene passed. Rerun on a quieter machine before
calling it a regression.

**Trails at three zooms.** `$S/captures.sh -g 'far-zoom wind lines'` samples High, Medium and Low
at zooms 0.75, 0.43 and 0, plus storm, downwind and reduced-motion views. It counts pixels changed by
the trail draw in each frame. Observe the finer marks at longer range and the small share of the
frame they cover. At the farthest zoom in a storm the fog can hide the marks entirely.

For matched golden-hour breeze stills use `VIEWPORT=1920x1080 RELOAD=1 SHOT=<name> $S/lab-eval.sh
'paused=1&quality=medium&t=100&zoom=<0.1|0.4|0.75>&hour=18.5&sea=breeze&windFrom=115&windKn=13&heading=250&hud=0&reducedMotion=0'
'localStorage.setItem("aos.windLinesDismissed","0"); c.setGustOverride(1); await c.nextFrames(2); return c.camera();'`. For the orbit pair reuse
zoom 0.4 and append `c.setOrbit(18); c.step(0); await c.nextFrames(2);` before the return. The
clock stays fixed, so the change in framing shows parallax. In close chase, compare the strokes
against the mainmast and watch for streaks passing through the same screen area as the rigging.

Also take a `zoom=1` frame. For cruising passes use `RELOAD=1 $S/media.sh wind-cruise 120` with the close
and medium queries above, adding
`sails=full` and setup `localStorage.setItem("aos.windLinesDismissed","0"); c.setGustOverride(1); c.setPose({x:0,z:-1470,headingDeg:250,speedKn:10});
await c.nextFrames(12);`. Count changed pixels around the instanced wind draw at RGB deltas of 8
and 24, and check that late frames still carry distinct strokes. For a half orbit, ease the camera
from 0° to 180° over 30 fixed steps, then hold it for 30 more. Recheck coverage within one second
of reaching 180°. A passing stroke can disappear behind a sail or soften at the rig's edge as the
ship closes on it.
