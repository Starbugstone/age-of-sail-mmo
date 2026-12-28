# Journey: before/after visual review

The maintainer approves a visual change by looking at it, so every slice that changes how the sea,
the ship, the shore, a town or the land looks ends with this run. It renders the same fixed shots on
the base commit and on your checkout, refuses to compare two pictures that were not framed alike,
and lays the pairs out for the maintainer. Show the result and get approval **before** pushing.

**Run** `$S/review.sh <base-ref>` (`make review BASE=origin/develop`). Narrow it while you work:

| Variable | Effect |
| --- | --- |
| `REVIEW_SUBJECT=ship,sea` | Only shots tagged with one of these: `sea`, `ship`, `shore`, `town`, `land`, `ui`. |
| `REVIEW_SHOTS=venice-approach,quarter` | Only these shot ids. |
| `REVIEW_SCENE=game` | Only the Mediterranean game (`game`) or the island fixture (`lab`). |
| `REVIEW_PRESETS=high` | Presets to render. Default `high,medium`, from the shot list. |
| `REVIEW_FRESH=1` | Render again what an earlier run already rendered. |
| `REVIEW_BEFORE_LABEL=<label>` | Take BEFORE from `lab-captures/review/<label>/` as it is and render nothing for the base. For a baseline copied from another checkout, or rendered at a commit whose SHA has since changed (a merge). The sheets show the commit recorded with those captures; the pairing rule still applies. |
| `REVIEW_BASE_SUBNET=10.246.62.0/26` | Give the base lab this network when Docker answers "all predefined address pools have been fully subnetted". It must differ from your own lab's `LAB_SUBNET`. |
| `REVIEW_KEEP_BASE=1` | Leave the base worktree and its lab up afterwards. |

An unknown shot, subject or preset fails the run instead of rendering nothing.

**What it does**

1. **BEFORE.** Makes a detached worktree of `<base-ref>` beside your checkout
   (`<checkout>-review-base`) and starts its lab in its own Compose project (`<project>-base`, own
   port). The base is rendered by **your** checkout's shot list, runner and `playwright.config.ts`,
   mounted over its own, so both sides are framed by one harness. Only the application differs.
2. **AFTER.** Renders your checkout's lab as it is now.
3. **Pairs.** Compares each pair's definition and read-back framing, then writes the sheets, the
   index and the report.
4. Stops the base lab and removes the base worktree, also when a step fails.

Captures are stored per commit, so a base that was rendered before is not set up again: a second
slice against the same base renders only AFTER. Uncommitted work is labelled `<sha>-dirty` and is
always rendered again. `review.sh HEAD` on a clean tree renders the same commit twice (`<sha>` and
`<sha>-repeat`): the repeatability check, where every pair must come out identical.

**Output (git-ignored), under `frontend/lab-captures/review/`**

| Path | Content |
| --- | --- |
| `<label>/<preset>/<id>.png` | The 1600×900 capture. |
| `<label>/<preset>/<id>.json` | The shot's definition and what the app read back: pose, camera (zoom, orbit, target, eye, field of view), clock, environment, preset, render size, scene counters, renderer, commit, URL and timings. |
| `pairs/<before>__<after>/index.html` | Open in a browser. **Space** flips BEFORE and AFTER in place, **B**/**A** show one side, **D** the difference, arrows or **J**/**K** change shot, **P** the preset, **Z** fit or 1:1. |
| `pairs/<before>__<after>/sheets/<id>-<preset>.png` | BEFORE beside AFTER, labelled with the shot, the preset and both commits, then each crop of the shot at 1:1. |
| `pairs/<before>__<after>/report.md`, `report.json` | Per pair: pixels changed (%), pixels changed by more than 8/255 (%), mean and largest difference, draw calls, active meshes, meshes, materials and textures on both sides. Refused and unpaired shots are listed first. |

**The pairing rule.** A pair is compared only if both captures carry the same shot definition,
viewport, preset and harness version, and their read-back framing agrees: ship position and heading,
how the hull sits on the waves (heave, pitch, roll), camera target and eye, simulation clock, sun
time, wind and sea state. Numbers may differ by
10⁻⁶ (or 10⁻¹² of their size), nothing more. Scene counters may differ; they are what a change is
expected to move, and the report shows both. A refused pair fails the run and names the values that
differ. Do not loosen the tolerance to make a pair pass: a framing that moved is a real difference
in the scene (a ship riding a different wave, a camera that followed it) and the pictures are not
comparable.

**The shots** live in `frontend/e2e/review/shots.json` (checked by `unit.sh e2e/review`). Each has
an id, a scene, subject tags, the URL parameters that frame it, crop rectangles for the 1:1 details
and a line saying what to look at.

| Scene | Shots |
| --- | --- |
| Island fixture (`lab`, 13) | `ship-quarter-evening`, `ship-medium`, `ship-beam`, `ship-shade-side`, `ship-bow`, `ship-bare-rig`, `sea-sunset`, `sea-far`, `sea-night`, `sea-storm`, `shore-wild`, `shore-approach`, `chart`. Nine of them use the [concept-art framings](concept-captures.md) and show the concept beside the pair as a reference. |
| Mediterranean game (`game`, 20) | Open sea: `sea-breeze-chase`, `sea-breeze-far`, `sea-storm-chase`, `tyrrhenian`, `squall`, `quarter`. Shore: `headland`, `jesolo-beach-shore`, `amalfi-approach`. Town: `venice-approach`, `venice-approach-wide`, `venice-quay-near`, `venice`, `venice-dusk`, `venice-overview-far`, `dubrovnik-near`, `dubrovnik-approach`. Land: `hills`, `amalfi-hills`, `kotor-hills`. |

To add a shot, add it to `shots.json`, render it alone (`REVIEW_SHOTS=<id> review.sh HEAD`) and
**look at the picture**: the subject must be in frame and each crop must hold what its label says.
A game shot whose position cannot float the brig is refused with a message. Changing a shot's
definition makes its old captures unusable for pairing, which is intended.

**The game's capture hook.** The Mediterranean game is framed through a development-only hook
([design](../../../../docs/client.md#visual-review)):
`/?shot=1&pos=<x>,<z>&heading=<deg>&utc=<ISO instant>` plus optional `t`, `paused`, `zoom`,
`orbit`, `sea`, `windFrom`, `windKn`, `speedKn`, `sails`, `dress` (ornament codes, e.g.
`2.3.1.3.2.7`), `kraken=1` (the creature alongside), `mark=<x>,<z>` (a course to that place; not with
`hud=0`, which hides it), `hud=0`, and
`window.__maestrale.capture` with `step(seconds)`, `settled()` and `state()`. It exists only in the
dev server, never with `?mp=1`, never writes a save, and runs on its own clock so a town looks the
same on every run. A bad value refuses the shot with a list of what is wrong.
`GAME=1 $S/lab-eval.sh 'shot=1&pos=…&heading=…&utc=…&hud=0' 'await s.capture.step(5); return s.capture.settled()'`
tries a framing without the runner (`SHOT=name` saves the picture).

**A base without the hook.** A base commit older than the harness has no hook, so its Mediterranean
shots cannot be framed. `review.sh` says so at the start and at the end; those shots get AFTER only
and are listed as "no before" in the report, and only the island-fixture shots are paired. A branch
cut from the harness commit or later has a full BEFORE.

**How to judge.** Read `report.md` first: it lists refused and unpaired shots and says how much of
each picture changed. Then open `index.html` and flip each changed shot; use the sheet's 1:1 crops
for detail (rigging, the waterline, quay stones, the tree line). Report what changed where you
meant it to and what changed where you did not. A shot outside your slice's subject that changes is
a finding, not noise: on one commit the pairs are identical.

**Calibration (2026-12-15 and 16, software GL, load average 8 to 30 on 8 CPUs).** Rendering one
commit twice found three real drifts, all in how the shots were driven, and all are fixed:

- At `venice-approach` the camera eye read back 22.186 m on one run and 22.243 m on the next, with
  33 against 32 draw calls: the ship had been stepped before the coast tile under it had loaded, so
  it rode a different wave. The pairing rule refused the pair. `capture.step()` now waits for the
  loaded scene.
- Four fixture shots (`ship-medium`, `ship-bow`, `sea-sunset`, `sea-storm`) came out in one of two
  states, 7 to 24 % of their pixels apart in the sails, pennants and wake, with identical
  read-back: the runner sent the speed and the step as two calls, and a frame was sometimes drawn
  between them. They are now one call; six repeats of the four shots then agreed.
- Two near-shore game shots (`headland`, `jesolo-beach-shore`) were refused: heave 0.2 mm and roll
  0.03° apart. The hull takes its first attitude from the sea of the first frame, which was drawn
  before or after the coast's depths arrived. The hook now takes that attitude again once the
  scene has loaded; six repeats of four game shots then read back bit for bit the same.

A cold base lab failed its first health check on "504 (Outdated Optimize Dep)"; the script now
copies the dev server's dependency cache into the base worktree and checks a second time.
`REVIEW_PRESETS=medium review.sh HEAD` over all 33 shots took 55 minutes at load 8 to 12 (31 for
the base side with its setup, 21 for the checkout, under a minute to pair): 16 to 130 s a shot, the
fixture shots slowest. Two shots at one preset against a base took under 4 minutes.

**Noise floor on one commit.** Most repeats are identical pixel for pixel. In some repeats of
about a third of the shots, 2 to 120 pixels on the horizon row are one count (1/255) apart, with
bit-identical read-back; the cause was not found. Before the hull fix above, one load in 18 of
`sea-breeze-chase` also had the hull 1.3 × 10⁻⁸ m higher, which moved about 550 pixels on rope and
sail edges (74 by more than 1/255). That is probably the same first-frame cause at open-sea depth,
but it was too rare to confirm. So read "Over 8/255 %" for the size of a change, and render a pair
again before reporting a change of a few hundred edge pixels.

**Limits**

- Software GL (SwiftShader). The pictures show what the shaders draw; they say nothing about frame
  time. The counters are scene facts, not performance evidence.
- One software-GL job at a time on the machine if you can: a full run renders 33 shots at two
  presets on each side, and each full-resolution frame costs seconds under load.
- Do not edit `frontend/apps`, `frontend/packages` or `frontend/e2e/review` while it runs: the dev
  server reloads the page under the runner, and the base is rendered with the files as they are at
  that moment.
- The pair check is on what the app reads back. Anything the capture does not read (a texture's
  content, a shader constant) shows up only as changed pixels, which is the point.
