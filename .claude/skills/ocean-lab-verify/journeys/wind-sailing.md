# Journey: gusts, auto-tack, irons recovery and the gale cue

**Run:** `$S/run.sh journeys journeys-wind -g 'tacks|recovers|gusts'` (about 3–6 min; stepped),
then `$S/unit.sh tackPlanner gusts model.test` for the rules the browser run cannot isolate.
**Source:** `apps/ocean-lab/src/autopilot.ts` (`TackPlanner`, `MIN_TACK_SEC` 60, `MAX_TACK_SEC`
900), `windCues.ts` (gale, irons, luffing thresholds), `lab.ts` (`visualWind`, gust override),
`packages/sailing-model/src/gusts.ts` (UTC gust schedule), `model.ts` (irons recovery floor);
spec: docs/wind-physics.md. Journeys: `frontend/e2e/journeys-wind.spec.ts`; they write
`frontend/lab-captures/wind/{tacks,gust-modes}.json` and `gust-diagnostics.png`.

**State to read:** `__aosLab.gusts` (`cosmetic` | `gameplay`), `__aosLab.windReadings`
(`trueMs`, `gust`, `apparentMs`, `apparentRelRad`), `__aosLab.windCues` (`gale`, `irons`,
`luffing`), `__aosLab.ship.autopilot` (`distanceM`, `mustTack`, `tack`: +1 holds the wind on the
port side, −1 on starboard, 0 not tacking), `__aosLab.lastContact`. HUD test ids `hud-gust`
("Gust" / "Lull" / "Steady wind", from `windReadings.gust` beyond ±2.5 %), `hud-point-of-sail`.

| # | Action | Expected |
| --- | --- | --- |
| 1 | `/?paused=1&windFrom=0&windKn=16&heading=56.3&x=0&z=-2850&sails=full&quality=low&gusts=gameplay`; waypoint (0, −2000), 850 m dead upwind; `step(1)` until the waypoint clears (≤ 1800 s) | at least one change of `ship.autopilot.tack`; no `grounded` pose and no `grounding`/`refloat` contact; ends within 60 m (arrival clears the waypoint). `tacks.json` lists the tack times (2026-12-08 @ 782bd5c: one tack at 322 s, arrival at 643 s, 59.9 m off); with a single tack this run cannot show the 60 s dwell, which the unit test below proves |
| 2 | Waypoint (−400, −2000), press `A` on the canvas | the helm key cancels the autopilot: `ship.waypoint` null |
| 3 | Waypoint (4500, −2000) (inland), `step(1)` | region "Exploration and waypoint" shows "Waypoint unreachable. Sails furled." |
| 4 | `/?paused=1&windFrom=0&heading=0&sails=full&quality=low&load=1` | `hud-point-of-sail` "In irons" |
| 5 | Rudder 1; `step(35)`, `step(15)`, `step(10)` | heading < 36° and speed exactly 0 (no way gained in irons); then 36–37° and still "In irons" (the HUD holds the label 1° past the 36° edge); then > 37° and "Close-hauled" |
| 6 | For `cosmetic` then `gameplay` × `setGustOverride(0.85)` and `(1.15)`, each from a fresh `/?paused=1&windFrom=0&windKn=16&heading=90&sails=full&quality=low`: `step(25)` | default mode is `cosmetic`; `windReadings.gust` = the factor and `hud-gust` "Lull"/"Gust" in both modes. Cosmetic: player and all four NPC speeds identical for both factors. Gameplay: lull slower and gust faster than cosmetic, at least one NPC slower in the lull |
| 7 | `setEnvironment({windKn: 24, sea: 'rough'})`, `step(0)` | "Gale · consider reefing" visible |
| 8 | `setGustOverride(null)`, `step(1)` | the reading returns to the schedule (not 1.15) |

**Unit side** (`$S/unit.sh tackPlanner gusts model.test`), not isolated by the browser run:

| Vitest case | Proves |
| --- | --- |
| `alternates on a long upwind passage without short clear-water tacks` | dwell: no tack before 60 s in clear water |
| `tacks before the dwell when its turning footprint approaches a shoal` | hazard override: the footprint forecast tacks early near a shoal |
| `uses a same-side close-hauled escape when both the direct reach and opposite tack meet shoals` | escape course when both obvious courses are blocked |
| `reports a deep waypoint unreachable when neither turn has room` | unreachable: neither tack clears |
| `waits for recovered speed on a layline but bounds an unrecovered tack` | tack waits for 80 % of target speed, forced after 900 s |
| `keeps gale, irons and luffing cues stable across a gust ramp and small threshold reversals` | Schmitt thresholds: gale on above 12.5 m/s, off below 11.5 m/s; irons 1° hysteresis |
| `gusts.test.ts` (four cases) | UTC-keyed schedule replays at random access, unit block mean, bounded ramps, 35–70 s plateaus, zero drive in the no-go sector |
| `model.test.ts` `makes a tack on existing way, loses speed in irons…` | the irons floor and recovery in the portable model |

**Gale cue under cosmetic gusts (current main, 2026-12-08 @ 782bd5c).** `windCues.gale` reads the
gusted `visualWind()`, so in `cosmetic` mode a gust alone raises it. Measured with
`$S/lab-eval.sh 'paused=1&quality=low&windKn=23&windFrom=0&heading=90&sails=full'`: mean 11.83
m/s → `gale` false; `setGustOverride(1.15)` (13.61 m/s) → `gale` true while the player's speed is
unchanged. Whether the gale cue should follow cosmetic gusts is the open item below.

## Pending merge

Not in `main` yet. Replace each line with real steps (and the spec's test name) in the merge that
brings the code, and run it.

- **Gale cue ignores cosmetic gusts.** Expected: in `cosmetic` mode `windCues.gale` and the
  "Gale · consider reefing" text follow the mean true wind only: the command above gives `gale`
  false at ×1.15 and true at `windKn` ≥ 24.3 (12.5 m/s); in `gameplay` mode a ×1.15 gust over a
  23 kn mean still raises it. Step 7 must still pass. Calibrate: with the old gusted reading the
  cosmetic check must fail.
- **Current-tack HUD.** Expected: a HUD text names the tack the autopilot holds; it matches the
  sign of `__aosLab.ship.autopilot.tack` (+1 port tack, wind on the port side; −1 starboard) and
  flips at the tack time recorded in step 1's `tacks.json` (sample the HUD text after each `step(1)`); nothing (or "No tack") on a reach or
  without a waypoint. Check at 390×844 that it does not push a HUD panel out of the viewport
  (`layout:` journey in [hud](hud.md)).
