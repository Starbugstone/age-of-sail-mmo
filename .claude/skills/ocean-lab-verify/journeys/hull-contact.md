# Journey: hull support, shallow water, footprint grounding and ship contact

**Run:** `$S/run.sh journeys -g 'approach land|shallow water|traffic contact|traffic uses'` (about
2 min), then `$S/captures.sh -g 'ship physics comparison|loaded waterlines'` (sheets
`frontend/lab-captures/sheets/ship-physics.png`, `loaded-waterlines.png`, and
`frontend/lab-captures/load-trials.json`).
**Source:** `packages/sailing-model/src/contact.ts` (`resolveFleet`, footprint grounding, scrape and
refloat), `packages/ocean/src/buoyancy.ts` (tripod and eight-point waterplane, mass-driven draft),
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

Solver comparison without rendering: `node packages/ocean/tests/compareBuoyancy.js` from `frontend/`
(timings and poses behind docs/provenance/buoyancy-comparison.json; CPU time only, never
browser frame-time evidence). Shader and
CPU agreement at finite depth is the [WebGL probe](wave-agreement.md).

Evidence for the repository goes to `docs/provenance/` as compressed WebP or JSON
(`docs/provenance/captures/ship-physics.webp`, `captures/loaded-waterlines.webp`, `load-trials.json`), never
the raw PNGs from `lab-captures/` (see SKILL.md, Evidence).
