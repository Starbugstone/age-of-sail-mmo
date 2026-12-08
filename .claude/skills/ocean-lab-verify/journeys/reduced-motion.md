# Journey: reduced motion

**Run:** `$S/run.sh journeys -g 'reduced motion'` (about 1–2 min; three tests in two specs) and
`npm run check` (step 6).
**Calibration (2026-12-07):** with the URL override ignored, "URL overrides the OS preference"
failed. Passes on the fixed code.

| # | Action | Expected |
| --- | --- | --- |
| 1 | Emulate `prefers-reduced-motion: reduce`, open `/` | `control.camera().reducedMotion` true, `.hud` has class `reduced` |
| 2 | Open `/?reducedMotion=0` (still emulated) | false: the URL wins |
| 3 | Diagnostics, tick "Reduced motion" (real click) | camera rig and state true |

**Across ocean, ships and camera** (`journeys-sea.spec.ts`; calibration: with the particles ignoring the flag, step 5 failed ("no rain particles"), 2026-12-07):

| # | Action | Expected |
| --- | --- | --- |
| 4 | Paused storm, 30 kn, reefed, 6 kn under way, reduced motion off | `inspect().effects`: rain on, ≥ 1 spray mesh; the cyclic cloth morphs (LuffSin/Cos, FlagWave/Return) swing > 0.05 across 8 × (`step(0.25)` + frame) |
| 5 | `setReducedMotion(true)` | rain off, 0 spray; cyclic swing < 0.02 (Gather, Pressure, Backwind and FlagDroop may still follow the apparent wind) |
| 6 | Camera heave follow | Vitest `apps/ocean-lab/src/cameraRig.test.ts` (in `npm run check`): the real `CameraRig` on a Babylon `NullEngine`, 3 m swell, 9 s period: normal target range 0.3–1.5 m, reduced < 50 % of normal. Calibration: with the reduced gain equal to the normal one it failed (0.45 vs limit 0.40). Not in Playwright: at SwiftShader's 2–4 fps a real-time window samples too little swell, and the range measured the sea's phase, not the rig |
| 7 | NPC traffic under reduced motion: a visible vessel's cyclic cloth morphs across the same steps | swing < 0.02. Regression for a bug found 2026-12-07 (traffic passed no `reducedMotion` to `updateRig`); main fixed it when `@aos/ships` began reading `ctx.reducedMotion` |

Run `$S/run.sh journeys -g 'first voyage wind lines'` to check that Help re-enables the static wind
lines when reduced motion is on and switches to animated lines when it is off. The
`packages/ocean/tests/windAssist.js` WebGL probe (`$S/webgl-probe.sh windAssist`) reads the 144-instance draw and checks that the
static drift uniform stays fixed across simulation steps. `$S/captures.sh -g 'far-zoom wind lines'`
captures the animated hatches at maximum tactical zoom and checks that dismissing them changes the
same paused water image. Inspect the still to judge the contrast against the sea.

Wind visuals under reduced motion (cat's-paw and wind-line translation frozen, surface contrast × 0.62,
wind lines "static", rain and spray off) are in [wind visuals](wind-visuals.md).
