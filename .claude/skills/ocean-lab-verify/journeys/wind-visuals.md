# Journey: wind on the water, the wind-lines assist and reduced motion

**Run:** `$S/run.sh journeys journeys-wind -g 'wind lines'` (about 1 min), `$S/webgl-probe.sh
windAssist` (about 1–2 min; writes `frontend/lab-captures/wind/hud/{animated,off,static,static-off}.png`
and `draws.json`), `$S/unit.sh windVisuals`, then the per-preset check and frames below.
**Source:** `packages/ocean/src/windVisuals.ts` (`windBudget`, `spumeStrength`, `SurfaceWind`),
`windAssist.ts` (wind trails: `TRAIL_BUDGET` 20/30/42 ribbons on Low/Medium/High, up to ×1.3 in a
gust, so at most 55 instances of 28 segments), `particles.ts` (`rain`, `spray`,
`crest` meshes), `ocean.ts` (`setWindAssist`), `apps/ocean-lab/src/state.ts` (first-voyage default,
`localStorage` key `aos.windLinesDismissed`), `lab.ts` (`setWindAssist`), `LabHud.vue` (Help
button "Wind lines · <mode>"). Spec: docs/wind-physics.md §11 and docs/art-and-sailing.md
("Wind trails"); maintainer decision of 2026-12-08 in docs/decisions.md.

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
| 3 | Same journey: reopen with `reducedMotion=1` | dismissal survived the reload (`windAssist` `off`); turning it on gives "Wind lines · static" with `aria-pressed=true`; `setReducedMotion(false)` → "Wind lines · animated", `true` → static again; a page reload keeps `windAssist` `off` (the dismissal was stored before) |
| 4 | `webgl-probe.sh windAssist` (reads the submitted WebGL draw, so a Help toggle with a disconnected renderer hook still fails) | first voyage: exactly one instanced trail draw per frame, after the water, blended, depth-tested, no depth write. `step(1)` moves the trail field downwind and ages the phase on the simulation clock. A ×1.15 gust moves it 1.15 times as far, raises `trailSpeed` 1.15× and adds trails, which fade back at ×1. Per preset: Low < Medium < High instances; a ×1.2 gust ≤ 55 instances and ≤ 3100 triangles. Storm at night: `trailDark` 1, rain > 0.8; storm by day: dark 0, fog density > 4× the breeze. Dismissal: no draw, and still none after a reload. Reduced motion: `trailStatic` 1, fewer trails, the draw identical after `step(1)` with a gust. Animated and still trails each change 100–15 000 water pixels of the paused frame. Writes `lab-captures/wind/hud/draws.json` |
| 5 | Unit `windVisuals.test.ts` | ink advects downwind for eight directions; cross-swell wind uses the true wind; a gust raises contrast without moving patches; reduced motion freezes patch and assist translation (`hatchOffset`, still the field name) and lowers contrast (× 0.62); spume gated at Beaufort 6; pools capped as in the table, windrows only on High |

**By eye** (say so in a report): `VIEWPORT=1280x720 SHOT=wind-<q> $S/lab-eval.sh
'paused=1&quality=<q>&t=100&zoom=.28&hour=15&sea=rough&windFrom=90&windKn=22' 'c.showHud(false);
await c.nextFrames(3); return null'` for `low`, `medium`, `high`, then open
`frontend/lab-captures/eval/wind-*.png`: streaks and patches run with the wind (from the east →
strokes flow west), windrows only on High, the trails read as painted air above the sea, not
arrows on the HUD. Motion (patch drift, trail heads and curls) needs a clip: `$S/media.sh wind-drift 60
'paused=1&quality=medium&zoom=.28&hour=15&sea=rough&windFrom=90&windKn=22'`.

**Calibration (2026-12-08 @ 782bd5c, the old hatch assist):** step 1 measured as listed. `windAssist.js` passed on an
idle machine (recorded in SKILL.md, 2026-12-08); at load average 30–50 its Medium screenshot
exceeded Playwright's 30 s default twice ("page.screenshot: Timeout 30000ms exceeded" after
"fonts loaded"); a Low screenshot of the same scene passed. Rerun on a quieter machine before
calling it a regression.

**Trails at three zooms (wind trails merged 2026-12-08, main 4823315).** Ribbons run about
4–25 m above mean sea level and turn towards the camera around their path.
`$S/captures.sh -g 'far-zoom wind lines'` opens 1280 × 720, High, HUD hidden, paused, gust
override ×1, and waits until the water has drawn. Far zoom (`zoom` 1, 30 kn from 300°) must
differ from the trails-off frame by more than 0.08, and medium (0.43) and close (0) zoom
(13 kn from 115°) by more than 0.16, all by less than 3. It saves
`frontend/lab-captures/wind-lines-{far,medium,close}.png`. Judge legibility against the sea and the
sky by eye on those stills and on docs/provenance/captures/wind-trails-*.webp.
