# Journey: hull support, shallow water, footprint grounding and ship contact

**Run:** `$S/run.sh journeys -g 'approach land|shallow water|traffic contact|traffic uses'` (about
2 min), then `$S/captures.sh -g 'ship physics comparison|loaded waterlines'` (sheets
`frontend/lab-captures/sheets/ship-physics.png`, `loaded-waterlines.png`, and
`frontend/lab-captures/load-trials.json`).
**Source:** `packages/sailing-model/src/contact.ts` (`shallowest`, `squatAt`, `terrainContact`,
`resolveFleet`: footprint grounding, squat, scrape and refloat), `packages/ocean/src/buoyancy.ts` (tripod and eight-point waterplane, mass-driven draft),
`packages/ocean/src/dispersion.ts` (finite-depth waves), `packages/contracts/src/footprint.ts`,
`displacement.ts`. Model, tuning and trials: docs/ship-physics.md §9. Journeys are in
`frontend/e2e/journeys.spec.ts`; the [approach-land](approach-land.md) recipe describes the first one.

| Test (`-g`) | Proves |
| --- | --- |
| `approach land` | shoal warning before grounding; centre and bow depth checked each second; aground at 0 kn; hard over until the bow has turned 160°, then afloat at > 0.5 kn |
| `shallow water` | the same wind, heading, sails and initial way lose more speed over a shoal than in deep water (> 0.1 kn after 4 s) |
| `traffic contact` | the brig set bow to bow 45 m ahead of an NPC: `lastContact` = collision with that vessel id, speed < 3 kn, not grounded |
| `traffic uses` | `trafficLoad` 0 vs 1: same positions; draft and rendered heave differ by the hull's draft range (0.6 m coaster, 0.7 m trader); laden NPCs accelerate less |
| capture `ship physics comparison` | tripod vs waterplane on the same storm sea and helm, one labelled sheet (`control.setBuoyancyLayout`) |
| capture `loaded waterlines` | each hull empty vs laden at close zoom; `load-trials.json` with draft, heave, steady speed, quarter-turn time and turning diameter per hull and load |
| [cargo](cargo-load.md) (`journeys-sea`) | the player's own laden brig: deeper draft, lower mean heave, slower, turns less |
| squat (`lab-eval`, below) | clearance under way is smaller than at rest by `squatAt`, large in shallow water, near zero in deep water |

**Footprint grounding.** `shallowest()` samples the hull footprint (`hullFootprint`: bow, stern,
centre, shoulders and sides) at the candidate pose; clearance = shallowest depth − draft − squat.
Below 0.12 m clearance the hull scrapes (drag 0.8/s); a footprint below the bed stops it, keeps the
safe part of the move and slides along the bank when the heading is within ~50° of it. State:
`__aosLab.ship.clearanceM`, `.scraping`, `.grounded`; events in `__aosLab.lastContact`
(`{sequence, timeSec, kind: 'grounding' | 'scrape' | 'refloat' | 'collision', otherId?}`, one per
transition, from the fixed step).

**Shallow-water squat** (no spec asserts it; run by hand): `squatAt(v, h, D) = min(0.18 D,
0.12 v²/g × clamp(2D/h, 0, 1.5))` lowers the effective keel under way and, in `buoyancy.ts`, the
rendered hull.

```sh
$S/lab-eval.sh 'paused=1&quality=low&sea=calm&windKn=0' '
const draft = c.region().draftM, place = c.region().places.find((p) => p.id === "wild-shore").pos, sp = { x: 0, z: -1470 };
let at = null;
for (let f = 0; f <= 1 && !at; f += 0.001) {
  const x = sp.x + (place.x - sp.x) * f, z = sp.z + (place.z - sp.z) * f, e = c.elevationAt(x, z);
  if (e < -(draft + 1.2) && e > -(draft + 2.5)) at = { x, z, e };
}
const heading = (Math.atan2(place.x - sp.x, place.z - sp.z) * 180 / Math.PI + 450) % 360;
const read = (p, kn) => { c.setPose({ x: p.x, z: p.z, headingDeg: heading, speedKn: kn }); c.step(1 / 30); return s.ship.clearanceM; };
const shallow = read(at, 0) - read(at, 6), deep = read(sp, 0) - read(sp, 6);
return { draft, at, shallow, deep };'
```

Expected (2026-12-08 @ 782bd5c, brig draft 3.1 m at load 0.5): about 4.5 m of water under the
footprint, squat at 6 kn 0.171 m (formula: 0.161 m at 4.49 m, the step moves 0.1 m shoreward); deep
water 0.009 m. A squat of 0 in shallow water, or equal in both, is a regression.

Solver comparison without rendering: `node packages/ocean/tests/compareBuoyancy.js` from `frontend/`
(timings and poses behind docs/provenance/buoyancy-comparison.json; CPU time only, never
browser frame-time evidence). Shader and
CPU agreement at finite depth is the [WebGL probe](wave-agreement.md).

Evidence for the repository goes to `docs/provenance/` as compressed WebP or JSON
(`docs/provenance/captures/ship-physics.webp`, `captures/loaded-waterlines.webp`, `load-trials.json`), never
the raw PNGs from `lab-captures/` (see SKILL.md, Evidence).

## Pending merge

- **Grounding hysteresis.** Expected: a hull driven onto a shoal goes from first `scrape` to
  `grounding` quickly (bound and numbers from the merging branch), and while it sits on the bank
  with the helm held there is no aground/afloat flicker. Recipe: the `approach land` start
  (`approachPose(page, 'wild-shore', 700)`, 5 kn, full sail), then `step(1/30)` per tick for 60 s
  of lab time, recording `pose().grounded`, `__aosLab.ship.scraping` and every new
  `lastContact.sequence`/`kind`; then the same with rudder 1 held. Pass: exactly one `grounding`
  before any `refloat`; no `grounding`→`refloat`→`grounding` within the branch's hold time; the
  HUD "Aground — turn away from the shore" text does not toggle between 10 Hz HUD refreshes
  (sample `document.body.innerText` after each `step`). The existing `approach land` journey must
  still pass. Calibrate by removing the hysteresis and seeing the flicker count rise above zero.
