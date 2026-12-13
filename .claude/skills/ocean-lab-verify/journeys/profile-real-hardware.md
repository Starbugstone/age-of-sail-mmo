# Recipe: real-hardware profile (maintainer, Windows browsers)

Frame-time evidence comes only from real browsers on the reference machines in
docs/decisions.md (this workstation and "ordi-nat"). Use a browser with an identified hardware renderer. The export journey
checks the file format only. Never infer GPU performance from the Docker renderer.

1. For the F3 diagnostics use the fixture build. `make lab-preview` opens the Mediterranean game.
   From `frontend/` run the same commands as `playwright.config.ts` on a free loopback port.
   Stop the preview with Ctrl+C after profiling.

   ```sh
   npm run build -w apps/ocean-lab -- --mode fixtures --outDir ../../lab-captures/fixture-build --emptyOutDir
   npm run preview -w apps/ocean-lab -- --outDir ../../lab-captures/fixture-build --host 127.0.0.1 --port 4174 --strictPort --bypass-lock
   ```

2. On this machine, open `http://127.0.0.1:4174/?quality=medium&hour=17.5&sea=rough&zoom=0.4`
   in each installed browser, full screen. Close other heavy tabs; laptop on mains power.
   The other PC on the LAN cannot reach it while the lab binds 127.0.0.1 (see SKILL.md).
3. F3 (diagnostics) → "Reset frame stats". Sail for ten minutes (W for full sail, set a waypoint on
   the chart, include tacking, a zoom sweep, a storm and night via the diagnostics controls).
4. "Download profile JSON" (or "Copy profile JSON" on localhost). Fill `manual.cpu`, `manual.gpu`
   (if the renderer string is masked), `manual.os`, `manual.browserVersion` and notes.
5. Repeat per preset (low, medium, high) and per browser. Record per run: browser + version, GPU,
   CPU, resolution and device pixel ratio, preset, `frames.session` p50/p95/p99, long frames
   (> 50 ms), max frame, duration, draw calls, heap.

The JSON (`schema: aos-lab-profile/1`) holds session percentiles over the whole run (0.5 ms bins),
the last ~600 frames, GPU strings from WebGL, render size, settings and scene resource counts.
Frame times are render-loop intervals (CPU side), not GPU time. The export itself is tested by
`$S/run.sh journeys -g profile` (calibrated: with the download handler removed it failed).

## Recorded runs

**2026-12-08, Intel UHD in Edge, first real-GPU frame times** (ocean pass, main 69458d7;
written up in docs/provenance/ocean.md, "Ten-minute moving sail" and "Wave pass GPU
measurements"). This was a scripted run, not the manual sail above. It was produced as follows:

- Build and server: the production build (`npm run build`, `frontend/apps/ocean-lab/dist`) served
  by a small Python static server on `127.0.0.1:5287` (`serve-merged.py`) on the Windows host.
- Driver: Windows Node with Playwright, `chromium.launch({channel: 'msedge', args:
  ['--enable-gpu', '--use-angle=d3d11', '--disable-software-rasterizer']})`. Headless Edge 158,
  1920 × 1080, DPR 1. The script throws unless `profile().gpu.renderer` contains "Intel" (ANGLE
  Intel UHD Graphics 0x9BC4, D3D11), so a silent fallback to software rendering cannot pass.
- Start: `/?quality=high&sea=rough&windFrom=315&windKn=24&zoom=0.42&hour=17.5&sails=full&t=100&paused=1`,
  90 warm-up frames, `setPose`, a waypoint, `setHelm` full sail and rudder, `resume()`,
  `resetFrameStats()`. Wildlife off (since 2026-12-09 it is on by default: add `&wildlife=off` to repeat this run, or leave it on and say so).
- Wall-clock schedule over 600 s: tack at 60 s; 40 kn storm at close zoom, reefed, at 120 s; far
  zoom and 55° orbit at 240 s; night at 300 s; Wild Shore approach in daylight at 395 s; rough sea
  at 480 s. The script logs pose, camera and `frameStats()` at each mark, then saves
  `profile()` with `manual` CPU (i7-10750H), OS (Windows build 26300) and notes.
- Result, `frames.session`: 31,198 frame intervals in 600.05 s, p50 **19.5 ms**, p95 **22.5 ms**,
  p99 26.0 ms, 12 frames over 50 ms, max 144.1 ms. These are render-loop intervals, not GPU time;
  the water draw's GPU time came from a separate timer-query benchmark (docs/provenance/ocean.md).
- Caveats: one run, on a workstation shared with Docker correctness jobs. The earlier build on
  the same route gave 19.5 / 23.5 / 25.0 ms. One run per build cannot isolate a change between
  builds.
  It was not the second reference machine, not the medium/low presets, and not a full-screen
  browser window.

Raw files (git-ignored, local to the waves worktree `t3-f88b06fd…`, never linked from docs):
`frontend/lab-captures/waves-2026-12-08/` `sailing-merged.cjs` (the driver), `start-sail-merged.ps1`
(starts it detached), `serve-merged.py`, `ten-minute-merged.json` (profile and marks), and the
evidence index `README.md`. To repeat it, copy the driver, change the URL's port to your
fixture preview port, and run it with Windows Node. Record the result here and in
docs/provenance/ocean.md, not as a link into `lab-captures/`.

