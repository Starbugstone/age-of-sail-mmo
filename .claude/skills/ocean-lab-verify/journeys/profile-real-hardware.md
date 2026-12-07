# Recipe: real-hardware profile (maintainer, Windows browsers)

Frame-time evidence comes only from real browsers on the reference machines in
docs/decisions.md (this workstation and "ordi-nat"). Agents cannot run this; they can prepare it
and read the resulting JSON.

1. Serve the production build: `make lab-preview` (or with a project/port:
   `COMPOSE_PROJECT_NAME=aos-prof LAB_PORT=5185 make lab-preview`). Stop the dev lab on the same
   port first. Ctrl+C stops it.
2. On this machine, open `http://localhost:<port>/?quality=medium&hour=17.5&sea=rough&zoom=0.4`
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
