# Journey: hull support, shallow water, footprint grounding and ship contact

**Run:** `$S/run.sh journeys -g 'approach land|shallow water|traffic contact|traffic uses'` (five
tests, a few minutes under load), then `$S/captures.sh -g 'ship physics comparison|loaded waterlines'` (sheets
`frontend/lab-captures/sheets/ship-physics.png`, `loaded-waterlines.png`, and
`frontend/lab-captures/load-trials.json`).
**Source:** `packages/sailing-model/src/contact.ts` (`shallowest`, `squatAt`, `terrainContact`,
`resolveFleet`: footprint grounding, squat, scrape and refloat), `packages/ocean/src/buoyancy.ts` (tripod and eight-point waterplane, mass-driven draft),
`packages/ocean/src/dispersion.ts` (finite-depth waves), `packages/contracts/src/footprint.ts` (`bedAt`: terrain or a harbour obstruction, whichever is higher), `packages/world/src/harbourLayout.ts` (`harbourObstruction`),
`packages/contracts/src/displacement.ts`. Model, tuning and trials: docs/ship-physics.md §9. Journeys are in
`frontend/e2e/journeys.spec.ts`; the [approach-land](approach-land.md) recipe describes the first one.

| Test (`-g`) | Proves |
| --- | --- |
| `approach land: an opening` | the default start reaches Cala Velastra in 60–90 s; the jetty stops the hull within 30 m of the berth, not grounded |
| `approach land: shoal` | shoal warning before grounding; centre and bow depth checked each second; aground at 0 kn; hard over until the bow has turned 160°, then afloat at > 0.5 kn |
| `shallow water` | the same wind, heading, sails and initial way lose more speed over a shoal than in deep water (> 0.1 kn after 4 s) |
| `traffic contact` | the brig set bow to bow 45 m ahead of an NPC: `lastContact` = collision with that vessel id, speed < 3 kn, not grounded |
| `traffic uses` | `trafficLoad` 0 vs 1: same positions; draft and rendered heave differ by the hull's draft range (0.6 m coaster, 0.7 m trader); laden NPCs accelerate less |
| capture `ship physics comparison` | tripod vs waterplane on the same storm sea and helm, one labelled sheet (`control.setBuoyancyLayout`) |
| capture `loaded waterlines` | each hull empty vs laden at close zoom; `load-trials.json` with draft, heave, steady speed, quarter-turn time and turning diameter per hull and load |
| [cargo](cargo-load.md) (`journeys-sea`) | the player's own laden brig: deeper draft, lower mean heave, slower, turns less |
| squat (`lab-eval`, below) | clearance under way is smaller than at rest by `squatAt`, large in shallow water, near zero in deep water |

**Footprint grounding and refloat hysteresis** (merged 2026-12-08, 24a95d7). `shallowest()` samples
the hull footprint (`hullFootprint`: bow, stern, centre, shoulders and sides) at the candidate pose;
clearance = shallowest depth − draft − squat. Below 0.12 m the hull scrapes, and squat pressing a
moving keel into the bed removes up to `bottomDrag = clamp(−4 × clearance, 0, 2)` m/s of speed per
second, so a scrape becomes a stop in seconds, not a slow slide. A footprint below static draft
stops the hull; a glancing contact may slide along the bank with the same friction. Once grounded,
the hull stays grounded until every probe has ≥ 0.25 m of clearance after squat **and** a
footprint half a beam ahead on the new heading clears static draft (4 m for the brig), so a pivot
beside a rock face cannot flicker between aground and afloat. State:
`__aosLab.ship.clearanceM`, `.scraping`, `.grounded`; events in `__aosLab.lastContact`
(`{sequence, timeSec, kind: 'grounding' | 'scrape' | 'refloat' | 'collision', otherId?, side?, pierContact?}`, one per
transition, from the fixed step). The `approach land` journey asserts first scrape to grounding
< 10 s of simulation, a `grounding` contact, and exactly one change of the "Aground" warning
through the turn and departure (the HUD and the model agree every second); details in
[approach-land](approach-land.md). Unit side: `$S/unit.sh model.test` (`hull contact`, including `grounds within ten seconds of the first scrape on a shelving beach`).

**Piers and quays** (merged 2026-12-09). The footprint is probed against `bedAt`, the higher of
the terrain and a harbour obstruction (a landing rectangle near a quay, `harbourObstruction`). When
the shallowest probe is a pier, the hull tries to go straight on, then to pivot, else stops at 0 kn:
it reports `scraping` but is grounded only if the terrain alone leaves no clearance, and it never
slides along a pier. `setPose` on a pier throws `RangeError`; a moored hull is never moved by a
collision. Unit: `$S/unit.sh model.test -t 'pier'`; the harbour journeys are in
[helm](helm.md#sweeps-and-port-departures).

**Shallow-water squat** (no spec asserts it; run by hand): `squatAt(v, h, D) = min(0.18 D,
0.12 v²/g × clamp(2D/h, 0, 1.5))` lowers the effective keel under way and, in `buoyancy.ts`, the
rendered hull.

```sh
$S/lab-eval.sh 'paused=1&quality=low&sea=calm&windKn=0&load=0.5' '
const draft = c.region().draftM, place = c.region().places.find((p) => p.id === "wild-shore").pos, sp = { x: 0, z: -1470 };
let at = null; // the nearest navigable point to wild-shore with 1.2-2.5 m of water under the keel
for (let dx = -600; dx <= 600; dx += 10) for (let dz = -600; dz <= 600; dz += 10) {
  const x = place.x + dx, z = place.z + dz, e = c.elevationAt(x, z), d = Math.hypot(dx, dz);
  if (!(e < -(draft + 1.2) && e > -(draft + 2.5)) || (at && at.d <= d)) continue;
  try { c.setPose({ x, z, headingDeg: 0 }); at = { x, z, e, d }; } catch (err) { if (!(err instanceof RangeError)) throw err; } // a pier
}
const heading = (Math.atan2(place.x - at.x, place.z - at.z) * 180 / Math.PI + 450) % 360;
const read = (p, kn) => { c.setPose({ x: p.x, z: p.z, headingDeg: heading, speedKn: kn }); c.step(1 / 30); return s.ship.clearanceM; };
const shallow = read(at, 0) - read(at, 6), deep = read(sp, 0) - read(sp, 6);
return { draft, at, shallow, deep };'
```

Since the harbours (2026-12-09) the old search, along the line from the spawn to wild-shore, found
only Velastra's pier (`setPose` throws `RangeError` there); this one searches around wild-shore and
skips piers, as the `shallow water` journey does since 569c29b. `load=0.5` keeps the brig's draft
at 3.1 m: without it the load follows the empty hold (draft 2.6 m).
Expected (2026-12-09 @ 6d6e34b, unchanged on 2026-12-15 @ 0d66b20 with the 4 m/s sailing-wind floor; brig draft 3.1 m at load 0.5): the point (65, 160), 4.61 m of water
under the footprint, squat at 6 kn 0.182 m (formula: 0.157 m at 4.61 m; the step moves the hull
shoreward); deep water 0.009 m. (On 2026-12-08, from the old line search: 0.171 m at about 4.5 m.)
A squat of 0 in shallow water, or equal in both, is a regression.

Solver comparison without rendering: `node packages/ocean/tests/compareBuoyancy.js` from `frontend/`
(timings and poses behind docs/provenance/buoyancy-comparison.json; CPU time only, never
browser frame-time evidence). Shader and
CPU agreement at finite depth is the [WebGL probe](wave-agreement.md).

Evidence for the repository is text only, such as `docs/provenance/load-trials.json`. Images stay in
git-ignored `lab-captures/` (see SKILL.md, Evidence).
