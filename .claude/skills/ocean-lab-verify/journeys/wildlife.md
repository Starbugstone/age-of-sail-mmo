# Journey: wildlife schedule (W1–W3) and motion

**Status (develop at 02f24364):** the pure schedule (`@aos/wildlife`), the motion layer
(`createWildlifeMotion`), the renderer (`createWildlife`, with the Blender models loaded on demand)
and the lab hook (`apps/ocean-lab/src/wildlife.ts`) are all merged, and wildlife is on by default.
`inspect().wildlife` reports the live renderer: `animals`, `samplesUsed`, `sampleBudget`
(16/48/96 by preset) and `drawCalls` are real counts (step 1). Journeys B–D below still drive
the motion module directly with a stand-in sea where that isolates the behaviour. Design and
review gates: docs/wildlife.md.

**Run:** `$S/unit.sh wildlife motion schedule notices rates` (Vitest: `apps/ocean-lab/src/wildlife.test.ts`,
`packages/wildlife/src/*.test.ts` and, since the renderer merged, every file under
`packages/wildlife-view/`; the filters also pick up `apps/ocean-lab/src/atlas/medWildlife.test.ts` and
`apps/ocean-lab/src/contactMotion.test.ts`: 21 files, 223 tests passed and 1 skipped on 2026-12-20 @ 02f24364),
`$S/unit.sh --npm test:wildlife-tools` (Node's test runner over `tools/wildlife/*.test.mjs`: habitat
bake, gust parity; part of `npm run check`), then the live checks below with `$S/lab-eval.sh`.
PHP parity (`php tools/wildlife/check-parity.php`, 64-bit PHP) needs a PHP the lab containers do
not have; it is the backend's check, not this skill's.

**URL and state:** `wildlife=off|on|fixture` (default `on` since 2026-12-09; `fixture` bypasses the schedule and
hands the view a fixture), `season=spring|summer|autumn|winter` (default summer), `hour`, `t` (the
lab clock stands in for server UTC), `wildlifeModels=off` (procedural meshes instead of the
Blender models). `control.inspect().wildlife`: `{mode, events, animals, samplesUsed, sampleBudget,
drawCalls, boils, groundFish}` plus the renderer's untyped extras (`bursts`, `posed`, `impostors`,
`culled`, `close`, `assetState`, …); each event `{key, speciesId, layer, startUtcSec, endUtcSec,
count, track}`. The query is centred on the player ship (≤ 3 km, scaled by species sighting radius
and visibility) and refreshed at 2 Hz of lab time or after 25 m of travel.

**Hold the ship still** (`sails=furled`, no speed) when comparing times: with the default reefed
sails a `step(600)` sails the brig hundreds of metres, the query centre moves and the event lists
differ for that reason alone.

Base query `Q='wildlife=on&season=summer&hour=10&x=780&z=-290&sea=breeze&paused=1&sails=furled'`:

| # | Action | Expected (2026-12-08 @ 005eba6; step 1 counts and step 5 re-measured 2026-12-09 @ 6d6e34b) |
| --- | --- | --- |
| 1 | Open `Q&t=39600` (docs/wildlife.md's pod scene), 2 frames, read `inspect().wildlife` | `mode` `on`; one event `lab-region/3/52817/cell/28/65`, `bottlenose-dolphin`, layer `cell`, 39301–39679, `count` 4, lane `coast-east` track; at the default Medium the renderer draws it: `animals` 14, `drawCalls` 6, `samplesUsed` 15 of `sampleBudget` 48 (the ship's own birds are drawn too) |
| 2 | Open `Q&t=39614`; separately open `Q&t=39007`, `step(600)`, `step(7)` (`step` takes ≤ 600 s) | same keys at 39614 both ways (random access equals sequential); ship still at (780, −290) |
| 3 | Open `Q&t=39614`; `setEnvironment({sea:'storm'})`; read at +0, +10, +21 s; back to breeze, +1 s | the pod's `endUtcSec` drops to 39634 (20 s departure), still listed at +10, gone at +21; not back after the breeze returns |
| 4 | Same stepped sail (rudder 0.3, full sail, 3 × `step(40)`) with `wildlife=off`, `on`, `fixture` | identical `pose()` (x, z, heading, speed) in all three: wildlife is cosmetic; `mode` reports each value |
| 5 | Open with `wildlife=maybe` | `mode` `on` (the invalid value is ignored and the default applies); `paramWarnings` and a console warning `wildlife="maybe" ignored: expected off\|on\|fixture` |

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
animation clock origins` checks two tabs whose local clocks started 245 s apart. `inspect()` has no per-animal poses, so
the drawn dolphins are not compared across tabs (a gap, not a check).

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
| 40110 | nothing. Since the honest fishing cues (effd1a3, `fishingCues.ts`) drop tuna outside a ground circle, `$Q&t=40110` lists nothing without the storm either (re-measured 2026-12-13, also with `fishing=fixture`), so a cancelled pending start cannot be seen live here; the unit `replays exclusion, fade, pending starts and recovery…` covers it |

Late join and reload after the change cannot be shown live. The lab keeps weather history only in
the open tab, so a reload starts from the URL's `sea`. Unit `replays exclusion, fade, pending
starts and recovery for a late join and reload with skewed local clocks` covers both, with local
clocks skewed by a day.

**C. Quality sample limits.** `$S/lab-eval.sh "$W" "$(cat $S/evals/sample-budget.js)"`: per preset
it reads the live event keys and `inspect().wildlife`. It then runs the real motion layer on those
events for 90 frames with a counting sampler and throws if `samplesUsed` exceeds `sampleBudget`
or undercounts. Measured 2026-12-09 @ 6d6e34b: the same single key at Low, Medium and High; live
`inspect()` `[samplesUsed, sampleBudget, animals, drawCalls]` = `[14, 16, 13, 4]`, `[15, 48, 14, 5]`,
`[17, 96, 16, 4]`; the stand-alone motion layer at most 9 samples against its own 13/40/80 (the
renderer reserves 3/8/16 of each preset's budget). Unit `shares one <preset> budget
across swimmers, skimmers, look-ahead and resting normals` fills a crowded scene: samples stay
within 16/48/96, the animal caps of 40/120/240 hold, and every sample is counted. Live,
`inspect().wildlife.samplesUsed ≤ sampleBudget` must hold at each preset, with `sampleBudget`
16/48/96.

**D. Bow ride under reduced motion.** `$S/lab-eval.sh 'quality=low&paused=1' "$(cat
$S/evals/bow-ride.js)"`. Measured: the lead dolphin of a 4 kn ship's pod is on the bow at t = 12
(0, 16). A still ship's pod is on its lane at (36, 0) at the same time. At t = 100 both are back on
the lane at (124, 0). The ride follows `options.ship()`, the player's own ship; other tabs and NPCs
see the canonical track. **Under reduced motion the ride never starts** (the
reduced-motion lead stays on the lane), and the highest leap on a flat sea is 0.10 m against
0.58 m normal (2026-12-09 @ 6d6e34b; 0.13 against 1.48 m on 2026-12-08, before the later motion
passes). Unit `lowers leap arcs under reduced motion…` checks the arcs (< 0.3 m against
> 0.5 m). No unit test checks that reduced motion suppresses the ride; only this probe does.
Not yet done live in the drawn scene: the player's ship at 4 kn near the step 1 pod, with and
without `REDUCED_MOTION=1`.

## Renderer checks

Merged since this recipe's "Pending merge: renderer (W4+)" stubs; each stub now has a check.

| Check | Proven by |
| --- | --- |
| Budget: `animals` ≤ 40/120/240, `drawCalls` ≤ 6/12/20, `samplesUsed` ≤ `sampleBudget` 16/48/96 | live at Medium in `journeys-boil` (boil and ground fish, 120/12/48); live at all three presets by journey C; unit `holds the <preset> caps with more fixture animals than any preset draws` (`render/system.test.ts`) |
| A quality change keeps the events | unit `forwards events once and leaves them alone when the quality changes`, `changes what is drawn with quality, not what is posed` |
| Bounds: flying birds clear of the sea, resting birds on it | unit `keep birds on the wing clear of the sea, resting birds on it, and stay inside the sample budget` |
| Reduced motion | unit `lower the leaps and slow the wings under reduced motion`; live in `journeys-boil` (no leaps, plunges or splashes) |
| Soak | unit `soaks without growth and disposes everything it made`; `$S/run.sh soak` runs with wildlife on (the default) |
| Look | by eye: `SHOT=` at the pod scene against the concepts; `$S/media.sh dolphins 90 "$Q&t=39600&quality=high&zoom=0.2"` |

Frame-time cost comes only from the [real-hardware recipe](profile-real-hardware.md) (docs/wildlife.md
§9.2 keeps the full-scene budget open).

For chart places check [label overlap](hud.md) and [waypoint picking](waypoints.md).
The [Mediterranean smoke](boot.md) checks the Venice landmark asset.

## Tuna boil

Use `fishing=fixture` for the fixed-coordinate boil, sound and ground fish recipes below. Ordinary voyages move the schools and casting rings at midnight UTC.

The Banco dei Tonni's feeding bout drawn on the water (docs/wildlife.md §9.8): churned foam through
the ocean's wake mask, tuna leaping and slashing, shearwaters and gulls wheeling and plunging. The
boil, the HUD line and the catch bonus all come from the same scheduled `bluefin-tuna` event; the
app draws a fishing-cue species only on a ground that lists it (`apps/ocean-lab/src/fishingCues.ts`).

**Known times** (summer, `hour=10`, breeze; `trade.test.ts` and `fishingCues.test.ts` pin the first):
bouts on the Banco at 3524–3732 s (40 fish), 10983–11200 s (64) and 13760–14044 s (80). Tuna also
feed at the open-sea anchor (1500, −3500) at 6796–7120 s, where there is no ground: never drawn.

**Run:** `$S/run.sh journeys journeys-boil -g 'tuna boil:'` (the spec's first 2 of 4 tests; the third is [ground fish](#ground-fish), the fourth [tuna boil sound](#tuna-boil-sound)) and
`$S/unit.sh boil fishingCues motion system ocean.test wildlife.test`.

| # | Action | Expected |
| --- | --- | --- |
| 1 | Open `fishing=fixture&season=summer&hour=10&sea=breeze&paused=1&sails=furled&quality=medium&t=3400&x=1500&z=-2560` | `hud-fishing` names the Banco without the cue; `inspect().wildlife.boils` is `[]`; no tuna in `events`; `economy.fishing.bout` false |
| 2 | `step(200)`, then twelve `step(0.5)` + `nextFrames(1)` | cue line "Birds working · tuna breaking" (`tradePresentation.ts`); one boil `{groundId: 'banco-dei-tonni', strength: 1}` within 40 m of (1500, −2500); `birds` ≥ 6; over the steps `fish`, `plunging` and `bursts` each above 0; `drawCalls` 2–12, `animals` ≤ 120, `samplesUsed` ≤ 48 |
| 3 | `setReducedMotion(true)`, six more steps | the boil stays with `plunging: 0` and `bursts: 0` (no leaps, plunges or splashes), at least 3 birds |
| 4 | `setReducedMotion(false)`, `step(140)` (past 3732 s) | no boil, no cue line, no tuna event, `bout` false; the Banco is still named |
| 5 | Open `…&t=6900&x=1500&z=-3440` | no boil, no tuna in `events`, no cue line: nobody can fish there |

**By eye** (not proved by any check): the look of the foam patch, the tuna and the splashes, and
whether the flock reads at range. Stills and a clip:

```sh
Q='fishing=fixture&season=summer&sea=breeze&paused=1&sails=furled&hud=0&zoom=0&x=1500&z=-2600&heading=0&t=13800'
# Place the ship relative to the boil and shoot: (-16,-26) close, (-120,-490) 500 m, (-330,-1410) 1.5 km.
SHOT=boil VIEWPORT=1920x1080 $S/lab-eval.sh "$Q&hour=12&quality=high" 'await c.nextFrames(2);
  const b = c.inspect().wildlife.boils[0]; c.setPose({ x: b.x - 16, z: b.z - 26, headingDeg: 0, speedKn: 0 });
  await c.nextFrames(3); return c.inspect().wildlife.boils;'
VIEWPORT=1280x720 $S/media.sh boil-clip 150 "$Q&hour=12&quality=high" 'await c.nextFrames(2);
  const b = c.inspect().wildlife.boils[0]; c.setPose({ x: b.x - 16, z: b.z - 26, headingDeg: 0, speedKn: 0 });'
```

**Pitfalls.**
- The schedule lists the tuna event only within 1.5 km of the ship (its sighting radius, less in
  poor visibility), measured to the event's own position, not to the wandering patch: at 1.5 km
  exactly the boil can drop out. Use 1.45 km.
- The foam patch lives in the ocean's wake mask, 720 m around the ship. Beyond that the boil is
  birds and the white-water flicker only (which starts at 250 m and stops under reduced motion).
- On Low nothing of wildlife is drawn past 800 m, so the boil reads from 800 m there.
- High's sea has its own foam streaks in a breeze. A white patch with no birds over it is not a boil.
- `fish` is the number breaking this frame and is often 0–2 for a small shoal: sum it over steps.

## Tuna boil sound

The boil's churn, the splashes of its falling fish and the gulls over it (docs/wildlife.md §9.8,
Sound). The sound reads the boil slots motion drew in the last frame, so it is there exactly when
the boil is. `inspect().audio` reports it: `boil.level` (before the bus and master volumes),
`boil.voice`, `boil.audible`, `boil.splashes` (played since the start) and `gullRate`.

**Run:** `$S/run.sh journeys -g 'tuna boil sound'` (35 s on SwiftShader, 2026-12-09; the last test
of `journeys-boil`) and `$S/unit.sh packages/audio boil motion`.

| # | Action | Expected |
| --- | --- | --- |
| 1 | Open the boil journey's query with `diag=1`, `t=3400`; focus `diag-ambient`, press ArrowLeft | `audio.recordings` `ready`; `inspect().audio.running`; `boil` is `{level: 0, audible: false, voice: 'recorded', splashes: 0, splashRecordings: 3}`; `gullRate` 0 |
| 2 | `step(200)`, two frames | the Banco's boil is drawn; `boil.audible`, `level` > 0.3 (0.55 measured), `gullRate` > 0.2 |
| 3 | `setPose` 300, 600 and 1000 m south of the ground's centre | level falls each time: below step 2, above 0 at 600 m, exactly 0 at 1000 m with `audible` false and `gullRate` 0, though the bout goes on |
| 4 | Back to 60 m; `resume()` until `splashes` ≥ 2; `pause()` | 0 splashes while paused; then some, and no more than one per 0.55 s of simulated time |
| 5 | `setReducedMotion(true)`, `resume()`, 20 frames, `pause()` | `splashes` unchanged; still `audible`, `level` below 0.7 of step 2 |
| 6 | `step` to 3740 s | no boil; `level` 0, `audible` false, `gullRate` 0 |

Levels measured on 2026-12-09 at metres from the patch's edge: 0.55 at 0, 0.46 at 100, 0.33 at
200, 0.22 at 300, 0.10 at 450, 0.025 at 600, 0.003 at 700, 0 at 800.

**By ear** (not proved by any check): whether the churn reads as fish, the loop's seam, the
splash and gull levels against the sea, and the 750 m range. A stepped clip cannot record the
browser's output: `media.sh` gives the picture, and a soundtrack has to be laid under it with
ffmpeg from the same files, levels and fall times (`inspect().wildlife.boils[0].entryId` per frame).

**Pitfalls.**
- `inspect()` refreshes the sound conditions itself; `__aosLab.audio` (state) only follows the HUD tick.
- Splashes play only with the clock running: a paused, stepped lab plays none by design.
- Before the first gesture `boil.voice` is `off` and nothing is audible. A synthetic `keydown`
  dispatched on `window` also starts sound in headless Chromium.

## Ground fish

Look for resident tuna on the Banco dei Tonni (1500, −2500, radius 300 m) and reef fish on the
Secca dei Franti (1060, −220, radius 130 m) at any hour. They have no effect on the catch or nets.
Only a [scheduled bout](#tuna-boil) produces the feeding cue and bonus. See docs/wildlife.md §9.9.

Run `$S/run.sh journeys journeys-boil -g 'ground fish:'` and `$S/unit.sh groundFish system wildlife.test`.
For the Medium views in steps 1, 4, 5 and 6, expect one entry in `inspect().wildlife.groundFish`
with at least three schools, at least 60 individual fish and `nearestM` below 90. Total wildlife
must stay within 120 animals, 12 draws and 48 wave samples. Wait two frames after a pose or
environment change and one frame after each step.

| # | Do | Expect |
| --- | --- | --- |
| 1 | Open `fishing=fixture&season=summer&hour=10&sea=breeze&paused=1&sails=furled&quality=medium&t=100&x=1500&z=-2500&heading=0` and take twelve `step(1)` advances | `banco-dei-tonni`, `bluefin-tuna`, `pelagic`. Visibility exceeds 0.5 and glints appear during the sequence. No boil, cue line or active bout. |
| 2 | `setEnvironment({hour: 1})` without advancing time | Same fish count. Visibility stays above zero and below half the daylight value. |
| 3 | `setEnvironment({hour: 10})`, then `setPose({x: 1500, z: -1500, headingDeg: 0, speedKn: 0})` | `groundFish` is empty. |
| 4 | `setPose({x: 1060, z: -220, headingDeg: 0, speedKn: 0})` and take twenty `step(1)` advances | `secca-dei-franti`, `reef-fish`, `school`. Both glints and ripples appear during the sequence. |
| 5 | `setReducedMotion(true)`, then `step(1)` | Schools drift at quarter speed without tail beats. Both `glints` and `ripples` are zero. |
| 6 | Keep reduced motion on and call `setZoom(0)`. Move 5 m inside each southern rim at (1500, −2795) and (1060, −345), heading north at rest. | Nearby schools remain on both grounds. Both effect counts stay at zero. |

**Visual review**

Check each ground at normal chase zoom and close to the deck. Use the fixed ground centres
and the same clock for comparisons.

```sh
Q='fishing=fixture&season=summer&hour=12&sea=breeze&t=100&paused=1&sails=furled&hud=0&heading=0&quality=medium'
for zoom in 0.22 0; do
  SHOT="banco-$zoom" VIEWPORT=1280x720 "$S/lab-eval.sh" "$Q&zoom=$zoom&x=1500&z=-2500" \
    'await c.nextFrames(4); return c.inspect().wildlife.groundFish;'
  SHOT="secca-$zoom" VIEWPORT=1280x720 "$S/lab-eval.sh" "$Q&zoom=$zoom&x=1060&z=-220" \
    'await c.nextFrames(4); return c.inspect().wildlife.groundFish;'
done
```

- Look for distinct bodies, forked tails and silver flanks sweeping through the school as it turns.
  The ship should pass between patches without towing them. Check that the nearest fish fade
  clear of the bow and stern and soften in a low line of sight.
- During the Banco bout at `t=3600`, tuna should gather under the birds. The churn should obscure
  submerged fish. Breaking fish, spray and the wet net should stay in front.
- Low, Medium and High allow up to 36, 114 and 234 resident fish respectively. The nearest patches
  compete for the remaining wildlife budget. Fish fade from about 260 to 420 m from the camera.
  Glints and ripples count individual rolls on both grounds and can be zero in a single frame.

## Ship's company

The ship's own gulls (within 1 km of land) or shearwaters, and the flying fish at her bow
(docs/wildlife.md §9.10). Each bird flies along its own heading; none is carried by the ship.

**Automated:** `$S/unit.sh company motion`. No browser journey for the flight: `inspect()` does not
list single birds. Their calls have one: [sound](sound.md#the-ships-gulls).

**By eye** (not proved by any check): that the gulls look like gulls working a wake. Two stepped clips:

```sh
Q='season=summer&hour=12&sea=breeze&paused=1&x=1060&z=-420&heading=180&hud=0&quality=medium&t=100'
# Running south at about 5.5 kn (12 m/s through the world), chase camera: the gulls on station
# astern and on the quarters, heading with her. The 8 s step sets them out on station.
VIEWPORT=960x540 $S/media.sh gulls-cruise 100 "$Q&sails=full&windFrom=20&windKn=8.5&zoom=0.22&orbit=0" \
  'c.setPose({x:1060,z:-420,headingDeg:180,speedKn:6}); c.step(0.5); await c.nextFrames(1); c.step(8);
   await c.nextFrames(1); for (let i=0;i<16;i++){ c.step(0.5); await c.nextFrames(1); }'
# Hove to: the gulls wheel over a spot in the world.
VIEWPORT=960x540 $S/media.sh gulls-hove-to 100 "$Q&sails=furled&zoom=0.15&orbit=20" \
  'for (let i=0;i<20;i++){ c.step(0.5); await c.nextFrames(1); }'
```

**Pitfalls.**
- A step of more than 5 s, or `setPose`, sets the birds out afresh. Step in half seconds to watch a flight continue.
- At 8 kn the ship does 17.7 m/s through the world and a gull 15 m/s: the birds fall astern at about
  2.7 m/s and are gone at 350 m, some two minutes after she gets under way. Under about 6.8 kn they stay.
- Gulls are the company only within 1 km of land; farther out it is five shearwaters, flying lower.
- The close chase camera looks forward from 38 m astern: birds on station are behind it. Pull back with `zoom=0.22`.
- With `windKn=13` she runs at 8 kn and the wake is empty within seconds: that is the airspeed cap, not a missing flock.


## Mediterranean game wildlife

The game builds its own events (`apps/ocean-lab/src/atlas/medWildlife.ts`,
`mediterraneanWildlifeEvents`): tuna boils on offshore grounds only during a feeding bout, 2.4 km
cells of dolphins, shearwaters, gulls, sharks, sunfish, turtles and gannets, rare whale zones, and
nothing in a storm. `atlas/sailing.ts` hands them to the same `createWildlife` renderer, draws
tuna schools on nearby fishing spots, and plays boil and gull sound. Read it with
`GAME=1 $S/lab-eval.sh 'quality=medium' 'const i=s.inspect(); return {g:i.activeGround, fish:i.groundFish, w:i.wildlife, sightings:i.sightings}'`.
The game has no `step` or `setPose`. A bout needs the clock and position shifted with
`page.addInitScript`, as `journeys-atlas.spec.ts` does (`run.sh journeys journeys-atlas`, tests 3–7),
or the dev-only capture route: open with `shot=1&utc=<ISO time>&pos=<x>,<z>&heading=<deg>&t=<s>` and
`window.__maestrale.capture` (dev server only; `atlas/captureShot.ts`, `capture.ts`) offers `settled(timeoutMs)` and `step(seconds)`.
`journeys-wildlife.spec.ts` uses it for three real July sightings on the Venice–Ancona passage
(striped dolphin, blue shark, sperm whale): each must be in `inspect().sightings`, drawn with its
painted close model (`wildlife.activeMeshes[id].close` > 0, `wildlife.assetErrors` empty), and the
shark's fin must clear the water (`wildlife.finClearanceM` > 0.18); `run.sh journeys journeys-wildlife -g 'blue-shark'`
runs one. The same route works in `GAME=1 $S/lab-eval.sh` (Medium or High: Low draws no close model, so `close` reads 0), for example
`GAME=1 $S/lab-eval.sh 'quality=medium&shot=1&zoom=0&orbit=0&sea=breeze&pos=-198000,767092&heading=90&utc=2026-07-01T12:34:00Z&t=21' 'await s.capture.settled(120000); const w=s.inspect().wildlife; return {ids:s.inspect().sightings.map((x)=>x.speciesId), close:w.activeMeshes["blue-shark"], errors:w.assetErrors, fin:w.finClearanceM}'` (2026-12-20: `blue-shark` sighted, `close` 1, no asset error, fin clearance 0.22 m).
Feeding shoals and surface foam stay on the ground while towed gear sails past
(`journeys-trolling.spec.ts`, second test). Unit: `$S/unit.sh medWildlife atlas/fishing`.
