# Journey: wind on the water, the wind-lines assist and reduced motion

**Run:** `$S/run.sh journeys journeys-wind -g 'wind lines'` (about 1 min), `$S/webgl-probe.sh
windAssist` (about 1–2 min; writes `frontend/lab-captures/wind/hud/{animated,off,static,static-off}.png`
and `draws.json`), `$S/unit.sh windVisuals`, then the per-preset check and frames below.
**Source:** `packages/ocean/src/windVisuals.ts` (`windBudget`, `spumeStrength`, `SurfaceWind`),
`windAssist.ts` (hatch strokes, `HATCH_GRID` 12 → 144 instances), `particles.ts` (`rain`, `spray`,
`crest` meshes), `ocean.ts` (`setWindAssist`), `apps/ocean-lab/src/state.ts` (first-voyage default,
`localStorage` key `aos.windLinesDismissed`), `lab.ts` (`setWindAssist`), `LabHud.vue` (Help
button "Wind lines · <mode>"). Spec: docs/wind-physics.md; probe described in
docs/provenance/ocean.md.

**What each preset draws** (`windBudget`; GPU pools, not tuning targets):

| Preset | Rain quads | Bow spray quads per bow | Crest spume quads | Windrows |
| --- | --- | --- | --- | --- |
| low | 0 | 0 | 0 | no |
| medium | 470 | 40 | 90 | no |
| high | 750 | 70 | 160 | yes |

Every preset has cat's-paws (surface patches drifting downwind at 0.42 × wind speed in world
metres on the simulation clock, contrast rising with the gust factor) and spume streaks from
Beaufort 6 (10.8 m/s). Bow spray is shared by at most five full-density bows.

| # | Action | Expected |
| --- | --- | --- |
| 1 | `$S/lab-eval.sh 'paused=1&sea=storm&windKn=30&sails=reefed&reducedMotion=0'` with, for each preset, `c.setQuality(q); c.setPose({x:0,z:-1470,headingDeg:90,speedKn:6}); c.step(2); await c.nextFrames(3); return c.inspect().effects` | low: `rain` false, `spray` 0; medium and high: `rain` true, `spray` 5 (player + four NPCs). Then `c.setReducedMotion(true)`, `step(0.5)`, 3 frames: rain false, spray 0 |
| 2 | `wind: first voyage…` journey: `/?paused=1&quality=low&reducedMotion=0` with no stored dismissal | `__aosLab.windAssist` `animated`; Help → "Wind lines" `aria-pressed=true`; click → `false` |
| 3 | Same journey: reopen with `reducedMotion=1` | dismissal survived the reload (`windAssist` `off`); turning it on gives "Wind lines · static"; `setReducedMotion(false)` → "Wind lines · animated" |
| 4 | `webgl-probe.sh windAssist` | first voyage submits the 144-instance hatch draw; `step(1)` moves its `drift` uniform downwind; dismissal stops the draw and survives a reload; static strokes keep their anchors after `step(1)`; animated and static ink each change > 100 water pixels on the paused frame; no console error |
| 5 | Unit `windVisuals.test.ts` | ink advects downwind for eight directions; cross-swell wind uses the true wind; a gust raises contrast without moving patches; reduced motion freezes patch and hatch translation and lowers contrast (× 0.62); spume gated at Beaufort 6; pools capped as in the table, windrows only on High |

**By eye** (say so in a report): `VIEWPORT=1280x720 SHOT=wind-<q> $S/lab-eval.sh
'paused=1&quality=<q>&t=100&zoom=.28&hour=15&sea=rough&windFrom=90&windKn=22' 'c.showHud(false);
await c.nextFrames(3); return null'` for `low`, `medium`, `high`, then open
`frontend/lab-captures/eval/wind-*.png`: streaks and patches run with the wind (from the east →
strokes flow west), windrows only on High, the wind lines read as chart hatching, not arrows on
the HUD. Motion (patch drift, hatch animation) needs a clip: `$S/media.sh wind-drift 60
'paused=1&quality=medium&zoom=.28&hour=15&sea=rough&windFrom=90&windKn=22'`.

**Calibration (2026-12-08 @ 782bd5c):** step 1 measured as listed. `windAssist.js` passed on an
idle machine (recorded in SKILL.md, 2026-12-08); at load average 30–50 its Medium screenshot
exceeded Playwright's 30 s default twice ("page.screenshot: Timeout 30000ms exceeded" after
"fonts loaded"); a Low screenshot of the same scene passed. Rerun on a quieter machine before
calling it a regression.

**Far zoom (merged 2026-12-08, 22b8551).** The hatch shader scales stroke size, spacing, height
above the water, rim and opacity with camera distance (`farInk` from 135 m to 600 m), so the
lines read against whitecaps at tactical zoom and stay quiet in the chase view.
`$S/captures.sh -g 'far-zoom wind lines'` opens `zoom=1`, 30 kn from 300°, High, HUD hidden,
paused. It expects `windAssist` `animated` and saves `frontend/lab-captures/wind-lines-far.png`.
After dismissing the lines in Help it expects the same paused frame to differ by more than 0.08
(`imageDifference`). Judge legibility against the sea by eye on that still. The calibration
"break it once" was not run here: the old near-only shader is not a lab setting.

## Pending merge: wind trails replace the hatch arrows (Sol)

Expected: flowing wind trails replace the arrow hatches. When it merges, update step 4, the far-zoom
paragraph, the probe description in [reduced motion](reduced-motion.md) and SKILL.md wherever they
name arrows, the 144-instance draw (`HATCH_GRID`) or the `drift` uniform. Rerun
`$S/webgl-probe.sh windAssist`, the `first voyage wind lines` journey and the far-zoom capture.
Details from the coordinator are still to come.
