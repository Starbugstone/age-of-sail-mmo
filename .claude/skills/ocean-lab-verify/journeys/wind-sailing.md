# Journey: gusts, auto-tack, irons recovery and the gale cue

**Run:** `$S/run.sh journeys journeys-wind -g 'tacks|recovers|gusts'` (about 3–6 min; stepped),
then `$S/unit.sh tackPlanner windCues gusts model.test` for the rules the browser run cannot isolate.
**Source:** `apps/ocean-lab/src/autopilot.ts` (`TackPlanner`, `MIN_TACK_SEC` ≈ 14, `MAX_TACK_SEC`
≈ 209), `windCues.ts` (gale, irons, luffing thresholds), `navigationPresentation.ts` (`currentTack`),
`LabHud.vue` (`hud-tack`), `lab.ts` (`visualWind`, gust override),
`packages/sailing-model/src/gusts.ts` (UTC gust schedule), `model.ts` (irons recovery floor);
spec: docs/wind-physics.md. Journeys: `frontend/e2e/journeys-wind.spec.ts`; they write
`frontend/lab-captures/wind/{tacks,gust-modes}.json` and `gust-diagnostics.png`.

**State to read:** `__aosLab.gusts` (`cosmetic` | `gameplay`), `__aosLab.windReadings`
(`trueMs`, `gust`, `sailingMs`, `apparentMs`, `apparentRelRad`; since 07c9a12 the sails sail on a lifted
wind, `sailingMs` = 4 + 0.84 × the real speed below 25 m/s (`packages/contracts/src/sailingWind.ts`), shown as `diag-sailing-wind`, and the apparent wind is computed
from it, while `trueMs` and the gale cue keep the real wind: 1.89 against 5.59 m/s at `windKn=4` on 2026-12-15), `__aosLab.windCues` (`gale`, `irons`,
`luffing`, `galeMode`), `__aosLab.ship.tack` (`port` | `starboard` | null), `__aosLab.ship.autopilot` (`distanceM`, `mustTack`, `tack`: +1 holds the wind on the
port side, −1 on starboard, 0 not tacking), `__aosLab.lastContact`. HUD test ids `hud-gust`
("Gust" / "Lull" / "Steady" (was "Steady wind" before 32f0827), from `windReadings.gust` beyond ±2.5 %), `hud-point-of-sail`,
`hud-tack` ("Port tack" / "Starboard tack", then " · Autopilot" or " · Auto-tacking" while the
helm assist steers).

| # | Action | Expected |
| --- | --- | --- |
| 1 | `/?paused=1&windFrom=0&windKn=16&heading=56.3&x=0&z=-2850&sails=full&quality=low&gusts=gameplay`; waypoint (0, −2000), 850 m dead upwind, `step(1)`: `hud-tack` "Port tack · Auto-tacking"; then `step(1)` until the pilot disengages (≤ 1800 s) | at least one change of `ship.tack` through irons under sail (the pilot can set `ship.autopilot.tack` to 0 for a direct approach before the bow crosses the wind); no `grounded` pose and no `grounding`/`refloat` contact; ends within 5 m at 0 kn with the mark retained. `tacks.json` lists the tack times (2026-12-08 @ 782bd5c, before the voyage scale (342307b) shortened tack dwell to ~14 s: one tack at 322 s, arrival at 643 s, 59.9 m off; not asserted); with a single tack this run cannot show the 14 s dwell, which the unit test below proves |
| 2 | Waypoint (−400, −2000), press `A` on the canvas | the helm key cancels the autopilot: `ship.waypoint` null; `hud-tack` no longer contains "Auto" |
| 3 | Waypoint (4500, −2000) (inland), `step(1)` | region "Exploration and waypoint" shows "Route paused · Waypoint unreachable" |
| 4 | `/?paused=1&windFrom=0&heading=0&sails=full&quality=low&load=1` | `hud-point-of-sail` "In irons" |
| 5 | Rudder 1; `step(21)`, then half-second steps up to 36 s until the heading passes 36°, then `step(10)` | heading < 36° and speed exactly 0 (no way gained in irons); then 36–37° and still "In irons" (the HUD holds the label 1° past the 36° edge); then > 37° and "Close-hauled" |
| 6 | For `cosmetic` then `gameplay` × `setGustOverride(0.85)` and `(1.15)`, each from a fresh `/?paused=1&windFrom=0&windKn=10&heading=90&sails=full&quality=low` (10 kn since 387c077 keeps the beam reach below hull speed through the gust, so the factor shows in speed): `step(25)` | default mode is `cosmetic`; `windReadings.gust` = the factor and `hud-gust` "Lull"/"Gust" in both modes. Cosmetic: player and all four NPC speeds identical for both factors. Gameplay: lull slower and gust faster than cosmetic, at least one NPC slower in the lull |
| 7 | `setGustMode('cosmetic')`, `setEnvironment({windKn: 24, sea: 'rough'})`, `step(0)` (gust override still 1.15) | `windReadings.trueMs` > 12.5 but "Gale · consider reefing" hidden: in cosmetic mode the cue reads the mean (12.35 m/s) |
| 8 | `setGustMode('gameplay')`, `step(0)`; then `setGustOverride(0.96)`, then `(0.9)`, each `step(0)` | gale visible; still visible at ×0.96 (11.85 m/s, inside the 11.5–12.5 band); hidden at ×0.9 (11.1 m/s) |
| 9 | `setGustMode('cosmetic')`, `setGustOverride(0.85)`, `setEnvironment({windKn: 26})`, `step(0)` | `trueMs` < 11.5 but gale visible: a gale in the mean shows through a cosmetic lull |
| 10 | `setGustOverride(null)`, `step(1)` | the reading returns to the schedule (not 0.85) |

**Unit side** (`$S/unit.sh tackPlanner windCues gusts model.test`), not isolated by the browser run:

| Vitest case | Proves |
| --- | --- |
| `alternates on a long upwind passage without short clear-water tacks` | dwell: no tack before the minimum dwell in clear water |
| `tacks before the dwell when its turning footprint approaches a shoal` | hazard override: the footprint forecast tacks early near a shoal |
| `uses a same-side close-hauled escape when both the direct reach and opposite tack meet shoals` | escape course when both obvious courses are blocked |
| `reports a deep waypoint unreachable when neither turn has room` | unreachable: neither tack clears |
| `waits for recovered speed on a layline but bounds an unrecovered tack` | tack waits for 80 % of target speed, forced at the maximum dwell |
| `windCues.test.ts` `gale cue` (two cases) | cosmetic mode reads the mean even when the gust or lull crosses both thresholds; gameplay reads the gusted speed with on above 12.5 m/s, off below 11.5 m/s; switching mode re-tests the entry threshold |
| `windCues.test.ts` `holds the luffing cue through small reversals in sail fill` | luffing on below 0.16 fill, off at 0.28 |
| `windCues.test.ts` `current tack` (two cases) | the tack holds through the irons sector (1° hysteresis) and within 3° of dead downwind; no tack before the first reading |
| `gusts.test.ts` (three schedule cases plus three per hull) | UTC-keyed schedule replays at random access, unit block mean, bounded ramps, 35–70 s plateaus, zero drive in the no-go sector and recovery at both loads |
| `model.test.ts` `makes a tack on existing way, loses speed in irons…` | the irons floor and recovery in the portable model |
| `model.test.ts` `sailing wind` (three cases) | light air lifted to the 4 m/s floor and faded out by 25 m/s; direction and gust kept; a brig in a flat calm gets steerage way on a reach but nothing in the no-go sector |

**Gale cue and tack, live (2026-12-08 @ b90f010, merge of main 5558233).** Calibration: the same
command on 005eba6, before the change, gave `gale` true for a cosmetic ×1.15 gust:

```sh
$S/lab-eval.sh 'paused=1&quality=low&windKn=23&windFrom=0&heading=90&sails=full' '
const out = [], turn = (h) => { const p = c.pose(); c.setPose({ x: p.x, z: p.z, headingDeg: h, speedKn: 0 }); };
const at = async (l) => { c.step(0); await c.nextFrames(1);
  out.push([l, +s.windReadings.trueMs.toFixed(2), s.windCues.gale, s.ship.tack]); };
await at("mean 23 kn"); c.setGustOverride(1.15); await at("cosmetic x1.15");
c.setGustMode("gameplay"); await at("gameplay x1.15");
c.setGustMode("cosmetic"); c.setEnvironment({ windKn: 24.4 }); c.setGustOverride(0.85); await at("lull");
turn(270); await at("270"); turn(180); await at("dead run"); turn(0); await at("head to wind");
return out;'
```

| Row | trueMs | gale | tack |
| --- | --- | --- | --- |
| mean 23 kn | 11.83 | false | port |
| cosmetic ×1.15 | 13.61 | **false** (was true before the change) | port |
| gameplay ×1.15 | 13.61 | true | port |
| cosmetic 24.4 kn ×0.85 | 10.67 | true | port |
| heading 270 | 10.67 | true | starboard |
| heading 180 (dead run), then 0 (head to wind) | 10.67 | true | starboard held in both |

The tack label is shown on any point of sail, not only under the autopilot. The tracker shows no
tack until the first reading off the dead run or out of irons (`ship.tack` null).
