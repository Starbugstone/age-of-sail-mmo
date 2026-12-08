# Journey: wildlife schedule (W1–W3) and motion

**Status (merged 2026-12-08, 2de9231):** the pure schedule (`@aos/wildlife`), the motion layer
(`@aos/wildlife-view` `createWildlifeMotion`) and the lab hook (`apps/ocean-lab/src/wildlife.ts`)
are in `main`. The renderer (W4 onwards) is not: `@aos/wildlife-view` exports no `createWildlife`
yet, so in the live lab `inspect().wildlife` has real `events` but `animals`, `samplesUsed`,
`sampleBudget` and `drawCalls` are 0. Design and review gates: docs/wildlife.md (its "Verification
journeys" table lists the full set this recipe grows into).

**Run:** `$S/unit.sh wildlife motion schedule notices rates` (Vitest: `apps/ocean-lab/src/wildlife.test.ts`,
`packages/wildlife/src/*.test.ts`, `packages/wildlife-view/src/motion/motion.test.ts`),
`$S/unit.sh --npm test:wildlife-tools` (Node's test runner over `tools/wildlife/*.test.mjs`: habitat
bake, gust parity; part of `npm run check`), then the live checks below with `$S/lab-eval.sh`.
PHP parity (`php tools/wildlife/check-parity.php`, 64-bit PHP) needs a PHP the lab containers do
not have; it is the backend's check, not this skill's.

**URL and state:** `wildlife=off|on|fixture` (default `off`; `fixture` bypasses the schedule and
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
