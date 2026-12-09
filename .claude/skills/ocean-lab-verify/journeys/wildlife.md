# Journey: wildlife schedule (W1–W3) and motion

**Status (all of Astra's schedule and motion work is in main by 5558233):** the pure schedule
(`@aos/wildlife`), the motion layer (`@aos/wildlife-view` `createWildlifeMotion`) and the lab hook
(`apps/ocean-lab/src/wildlife.ts`) are merged. The renderer (W4 onwards, Fable) is not:
`@aos/wildlife-view` exports no `createWildlife` yet, so the lab never composes the motion layer.
In the live lab, `inspect().wildlife` has real `events`, but `animals`, `samplesUsed`,
`sampleBudget` and `drawCalls` are 0. Until the renderer lands, the four journeys below drive the
real motion module in the lab's browser (imported from the Vite server) with a stand-in sea and
seabed. Design and review gates: docs/wildlife.md (its "Verification journeys" table lists the
full set this recipe grows into).

**Run:** `$S/unit.sh wildlife motion schedule notices rates` (21 tests, all passing on 2026-12-08) (Vitest: `apps/ocean-lab/src/wildlife.test.ts`,
`packages/wildlife/src/*.test.ts`, `packages/wildlife-view/src/motion/motion.test.ts`),
`$S/unit.sh --npm test:wildlife-tools` (Node's test runner over `tools/wildlife/*.test.mjs`: habitat
bake, gust parity; part of `npm run check`), then the live checks below with `$S/lab-eval.sh`.
PHP parity (`php tools/wildlife/check-parity.php`, 64-bit PHP) needs a PHP the lab containers do
not have; it is the backend's check, not this skill's.

**URL and state:** `wildlife=off|on|fixture` (default `on` since 2026-12-09; `fixture` bypasses the schedule and
hands the view a fixture), `season=spring|summer|autumn|winter` (default summer), `hour`, `t` (the
lab clock stands in for server UTC). `control.inspect().wildlife`: `{mode, events, animals,
samplesUsed, sampleBudget, drawCalls}`; each event `{key, speciesId, layer, startUtcSec, endUtcSec,
count, track}`. The query is centred on the player ship (≤ 3 km, scaled by species sighting radius
and visibility) and refreshed at 2 Hz of lab time or after 25 m of travel.

**Hold the ship still** (`sails=furled`, no speed) when comparing times: with the default reefed
sails a `step(600)` sails the brig hundreds of metres, the query centre moves and the event lists
differ for that reason alone.

Base query `Q='wildlife=on&season=summer&hour=10&x=780&z=-290&sea=breeze&paused=1&sails=furled'`:

| # | Action | Expected (2026-12-08 @ 005eba6) |
| --- | --- | --- |
| 1 | Open `Q&t=39600` (docs/wildlife.md's pod scene), 2 frames, read `inspect().wildlife` | `mode` `on`; one event `lab-region/3/52817/cell/28/65`, `bottlenose-dolphin`, layer `cell`, 39301–39679, `count` 4, lane `coast-east` track; `animals`/`drawCalls` 0 (renderer pending) |
| 2 | Open `Q&t=39614`; separately open `Q&t=39007`, `step(600)`, `step(7)` (`step` takes ≤ 600 s) | same keys at 39614 both ways (random access equals sequential); ship still at (780, −290) |
| 3 | Open `Q&t=39614`; `setEnvironment({sea:'storm'})`; read at +0, +10, +21 s; back to breeze, +1 s | the pod's `endUtcSec` drops to 39634 (20 s departure), still listed at +10, gone at +21; not back after the breeze returns |
| 4 | Same stepped sail (rudder 0.3, full sail, 3 × `step(40)`) with `wildlife=off`, `on`, `fixture` | identical `pose()` (x, z, heading, speed) in all three: wildlife is cosmetic; `mode` reports each value |
| 5 | Open with `wildlife=maybe` | `mode` `off`; `paramWarnings` and a console warning `wildlife="maybe" ignored: expected off\|on\|fixture` |

Step 2 command (run for both opens and compare the printed keys):

```sh
$S/lab-eval.sh "$Q&t=39007" 'await c.nextFrames(2); c.step(600); c.step(7); await c.nextFrames(2);
  return [c.pose().simTimeSec, c.inspect().wildlife.events.map((e) => e.key).sort()]'
```

Window edges: 18 000 fixed steps of 1/30 s land at 39599.99999…, not 39600, so a stepped run sits
just inside the previous 600 s window (an event ending at 39600 is still listed). Compare a few
seconds away from `windowSec` multiples.

**Unit side covers** (W1–W3 and motion): hash and window arithmetic with PHP-parity vectors
(overflow, negative UTC, exact boundaries), weather replay and revision activation, cooldowns, at
most one cell event per cell per window, night and season gates, no `Math.random`/`Date`; the rate
harness (`docs/provenance/wildlife-rates.json`); motion poses on the shared wave sampler within the
16/48/96 sample budget.

## Four journeys for the merged schedule and motion (2026-12-08, wildlife code as on 5558233)

Scene: `W='wildlife=on&season=summer&hour=10&t=39600&x=780&z=-290&sea=breeze&paused=1&quality=low'`.
Use Low here: two SwiftShader tabs at Medium did not finish loading within 180 s at load
average 40.

**A. Two tabs and a reload show the same pod track.** Both tabs open before either evaluates; then
each reloads. About 14 min at load average 30–40 (two SwiftShader tabs are very slow):

```sh
TABS=2 RELOAD=1 $S/lab-eval.sh "$W" '
const { wildlifePosition } = await import("/@fs/app/frontend/packages/contracts/src/schedule.ts");
await c.nextFrames(2);
const w = c.inspect().wildlife, t = c.pose().simTimeSec, out = { x: 0, z: 0, headingRad: 0 };
return { t, events: w.events.map((e) => { wildlifePosition(e, t, out);
  return [e.key, e.count, +out.x.toFixed(3), +out.z.toFixed(3)]; }) };'
```

Expected (measured): `tab1`, `tab2`, `tab1Reloaded` and `tab2Reloaded` all give t 39600 and one
event `lab-region/3/52817/cell/28/65` with count 4 at (847.751, −284.325): 0 m apart (limit
1 m). Motion poses are computed from the event and UTC only (journey D shows the one local
exception, the bow ride). Unit `keeps
canonical tracks identical across tabs and returns a local bow ride to the pod` checks lead
dolphins within 1 m at three presets. Unit `replays the same UTC lane from different local
animation clock origins` checks two tabs whose local clocks started 245 s apart. When the renderer
lands, add the drawn dolphin positions (per-animal poses in `inspect()`) to this command.

**B. Weather interruption.** Hold the ship still (`sails=furled`):

```sh
Q='wildlife=on&season=summer&hour=10&x=780&z=-290&sea=breeze&paused=1&sails=furled&quality=low'
$S/lab-eval.sh "$Q&t=39614" '
const row = (l) => [l, c.pose().simTimeSec, c.inspect().wildlife.events.map((e) =>
  [e.speciesId, e.startUtcSec, e.endUtcSec, e.leavesAtUtcSec ?? null])];
const go = async (sec) => { c.step(sec); await c.nextFrames(1); };
await c.nextFrames(2); const out = [row("open")];
c.setEnvironment({ sea: "storm" }); await c.nextFrames(1); out.push(row("storm"));
await go(10); out.push(row("+10")); await go(11); out.push(row("+21"));
c.setEnvironment({ sea: "breeze" }); await go(1); out.push(row("breeze +1"));
await go(474); out.push(row("tuna start +7")); return out;'
```

| Reading | Expected (measured) |
| --- | --- |
| open, 39614 | dolphin 39301–39679, no `leavesAtUtcSec` |
| storm +0 | `leavesAtUtcSec` 39614, `endUtcSec` 39634: a 20 s departure |
| +10 (39624) | still listed |
| +21 (39635), breeze +1 | gone, and not back after the breeze returns |
| 40110 | nothing. Without the storm (`$Q&t=40110`), the same spot lists bluefin tuna `cell/20/66` starting at 40103: the storm cancelled that pending start |

Late join and reload after the change cannot be shown live. The lab keeps weather history only in
the open tab, so a reload starts from the URL's `sea`. Unit `replays exclusion, fade, pending
starts and recovery for a late join and reload with skewed local clocks` covers both, with local
clocks skewed by a day.

**C. Quality sample limits.** `$S/lab-eval.sh "$W" "$(cat $S/evals/sample-budget.js)"`: per preset
it reads the live event keys and `inspect().wildlife`. It then runs the real motion layer on those
events for 90 frames with a counting sampler and throws if `samplesUsed` exceeds `sampleBudget`
or undercounts. Measured: the same single key at Low, Medium and High; `inspect()` 0/0/0/0
(renderer pending); motion at most 10 samples (4 dolphins and 5 ambient shearwaters) against
budgets 16, 48 and 96. This scene never reaches even Low's cap. Unit `shares one <preset> budget
across swimmers, skimmers, look-ahead and resting normals` fills a crowded scene: samples stay
within 16/48/96, the animal caps of 40/120/240 hold, and every sample is counted. When the renderer
lands, `inspect().wildlife.samplesUsed ≤ sampleBudget` must hold live at each preset, with
`sampleBudget` 16/48/96.

**D. Bow ride under reduced motion.** `$S/lab-eval.sh 'quality=low&paused=1' "$(cat
$S/evals/bow-ride.js)"`. Measured: the lead dolphin of a 4 kn ship's pod is on the bow at t = 12
(0, 16). A still ship's pod is on its lane at (36, 0) at the same time. At t = 100 both are back on
the lane at (124, 0). The ride follows `options.ship()`, the player's own ship; other tabs and NPCs
see the canonical track. **Under reduced motion the ride never starts** (the
reduced-motion lead stays on the lane), and the highest leap on a flat sea is 0.13 m against
1.48 m normal. Unit `lowers leap arcs under reduced motion…` checks the arcs (< 0.3 m against
> 1.3 m). No unit test checks that reduced motion suppresses the ride; only this probe does.
When the renderer lands, repeat with the player's ship at 4 kn near the step 1 pod and
`REDUCED_MOTION=1`.

## Pending merge: renderer (W4+)

When `createWildlife` lands, extend this recipe with docs/wildlife.md's journeys and calibrate
each by breaking it once:

- **Budget:** per preset, `animals` ≤ 40/120/240 and `drawCalls` ≤ 6/12/20; `samplesUsed` ≤
  `sampleBudget` (16/48/96); a `setQuality` change keeps the event keys identical (step 1 scene).
- **Bounds:** after `step(300)`, every swimmer above the seabed, flying birds ≥ 0.3 m above
  `heightAt`, resting birds within ±0.25 m (needs per-animal poses in `inspect()`).
- **Weather and night:** storm empties the sky within the 20 s departure; `hour=23` gives only the
  night set.
- **Reduced motion:** lower leap arcs, no birds within 15 m of the camera, flocks halved.
- **Look:** by eye with `SHOT=` at the pod scene against the concepts; a deterministic clip with
  `$S/media.sh dolphins 90 "$Q&t=39600&quality=high&zoom=0.2"`.
- **Soak:** `$S/run.sh soak` with wildlife on shows no growth in meshes or buffers.
  Frame-time cost only from the [real-hardware recipe](profile-real-hardware.md) (docs/wildlife.md
  §9.2 keeps the full-scene budget open).

Points of interest beyond the wildlife sites (chart places, landmarks) have no code yet: chart
labels follow the [hud](hud.md) overlap rule; waypoints on them use [waypoints](waypoints.md).
