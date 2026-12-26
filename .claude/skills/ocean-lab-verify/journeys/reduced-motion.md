# Journey: reduced motion

**Run:** `$S/run.sh journeys -g 'reduced motion'` (five tests in three specs, including the crew at rest and the Kraken in the Mediterranean game) and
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
| 7 | NPC traffic under reduced motion: a visible vessel's cyclic cloth morphs across the same steps | swing < 0.02. The test has no moving control, so compare by `lab-eval` with the command below: `reducedMotion=0` swings 1.2 to 1.8 on all four vessels, `reducedMotion=1` exactly 0 (2026-12-24). Regression for a bug found 2026-12-07 (traffic passed no `reducedMotion` to `updateRig`); main fixed it when `@aos/ships` began reading `ctx.reducedMotion` |

Step 7's control, run once with each value of `reducedMotion`:

```sh
$S/lab-eval.sh 'paused=1&quality=medium&zoom=1&events=fixture&reducedMotion=0' '
const seen = {};
for (let i = 0; i < 8; i++) {
  c.step(0.25); await c.nextFrames(1);
  for (const t of c.inspect().traffic) if (t.visible) (seen[t.id] ??= []).push(t.cloth.FlagWave);
}
const swing = Object.entries(seen).filter(([, v]) => v.length === 8).map(([id, v]) => [id, Math.max(...v) - Math.min(...v)]);
if (!swing.length || swing.some(([, d]) => !Number.isFinite(d))) throw Error("no visible vessel with a moving flag to compare");
return Object.fromEntries(swing);'
```

Run `$S/run.sh journeys -g 'wind lines'` to check that Help re-enables the wind trails
as "Wind lines · static" when reduced motion is on and as "animated" when it is off, and that the
dismissal survives a reload. `$S/webgl-probe.sh windAssist` (`packages/ocean/tests/windAssist.js`)
reads the submitted trail draw: under reduced motion `trailStatic` is 1 with at most 4 instances,
and after `step(1)` with a ×1.15 gust at least two trails are retained with identical anchors and
phase; the still trails change between 60 and 4 000 pixels of the whole frame. `$S/captures.sh -g 'far-zoom wind lines'`
compares trails on and off in eight views. One of them, `reduced-close`, has reduced motion on. Judge the
contrast against the sea by eye on those stills.

Wind visuals under reduced motion (cat's-paw and wind-line translation frozen, surface contrast × 0.62,
wind lines "static", rain and spray off) are in [wind visuals](wind-visuals.md).
