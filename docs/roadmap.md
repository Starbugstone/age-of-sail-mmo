# Roadmap and acceptance gates

Build three early vertical slices: ocean/ship feel, economy, and living-world multiplayer. The approved art direction is painterly maritime realism at sea plus miniature-like detailed ports. Prove the expensive technical and artistic risks before building a huge content catalogue. All figures are initial targets, not verified capacities or deadlines.

## M0 — foundations

- Set up a PHP/Symfony + MariaDB API and Vue/TypeScript/Babylon shell, local Docker Compose, CI, tests and original placeholders.
- Account/session, durable ship/character state, server clock, seed three ports and commodities. Use production configuration without secrets in git.
- Confirm target hosting quotas and permitted traffic; stage deployment and backup/restore test. No paid VPS dependency.

## M0A — ocean laboratory (first client-side prototype; parallel with foundations/economy)

Standalone Babylon.js + TypeScript/Vite sandbox: no login, database, network simulation or completed economy needed. Use a single original/licensed wooden sailing ship and a simple coast/island backdrop. The objective is an enjoyable ten-minute sailing session even without missions or progression. Read [art direction and sailing](art-and-sailing.md) before implementation.

- Establish a reference look: painterly but grounded ship geometry, layered water to the horizon, foam/wake, sky, sun glitter, atmospheric lighting, a small coastal landmark and a coherent colour/material palette.
- Implement a camera-centred ocean mesh/LOD, Gerstner swells and fine ripples with shared CPU/GPU wave definitions; stable damped multi-point buoyancy (heave, pitch, roll and heel), plausible hull waterline and cargo-dependent handling. No expensive fluid simulator.
- Implement responsive arcade-simulation steering, acceleration, drag, turning inertia, ship-specific wind polar, simple automatic sail trim and a waypoint/heading assist. Test no-go angles, tacking, braking/reefing and wind changes. Record the portable gameplay model separately from visual effects for eventual PHP parity.
- Animated sails and rigging, speed-dependent bow foam and wake, spray and whitecaps; configurable calm, breeze, rough and storm conditions; daytime, sunset and night. Synchronise lighting, sea state, visual and audio cues. Add looping positional wind, water, timber and sail sounds with volume/mute controls.
- Smoothly zoom/rotate between stabilised chase and elevated tactical cameras; independent chart mock-up; reduced-motion mode, readable silhouettes and non-colour wind cues. Avoid locked camera roll and excessive bloom/fog.
- Low/medium/high presets with WebGL 2 baseline. Profile a declared representative hardware/browser matrix, at a recorded resolution and scene complexity; target 30+ FPS low and 60 FPS medium/high on appropriate hardware, not guaranteed rates. Track frame-time percentiles, CPU/GPU bottlenecks, memory, draw calls, asset download/load and sustained performance. Optional WebGPU/FFT only after comparing visual benefit and cost.
- Acceptance: visually inspect calm/rough water for hull gaps, clipping, discontinuity, mesh seams and camera nausea; CPU/GPU wave agreement within documented tolerance; finite stable buoyancy and handling at different frame rates, long frames and cargo loads; no instantaneous turns/teleports; wake matches direction/speed; same gameplay handling across presets; context-loss/fallback handling and no leaks over a ten-minute session. Capture representative screenshots/video and frame-time logs; obtain maintainer approval of the feel and visual direction before expanding the fleet or port assets. If the goals fail, tune/simplify and re-test rather than add content.

### M0A follow-up — wind physics and navigation

- Use [wind physics](wind-physics.md) as the current-model reference: true/apparent wind direction, hull-specific polar curves, no-go angles, full/reefed/furled sails, storm response, cargo inertia, and cosmetic heel. Validate numerical and visual fixtures, including port/starboard sign, angle wrapping and unchanged gameplay across presets.
- Compare and tune distinct rig polars instead of retaining the identical placeholder coaster/trader profiles. Validate tacking through the no-go sector with carried momentum; the waypoint assist now alternates tacks on the laylines with hazard and unreachable handling ([wind physics](wind-physics.md) §9). Playtest that planner, readable chart/HUD wind cues and shared deterministic weather boundaries before multiplayer integration. Proposed extensions remain subject to playtesting and do not require a separate VPS or real-time simulation server.

### M0A follow-up — buoyancy and cargo mass experiment

- Playtest the [three- and eight-point lab comparison](ship-physics.md#measured-layout-decision) on reference hardware. The portable replay records waterline error, angular jitter and CPU cost. Evaluate frame times and sailing feel at the same weather, phase, trajectory and load.
- Introduce a deterministic mass/draft contract driven by cargo kilograms rather than a UI slider alone. Evaluate cargo stowage moments and centre of gravity as a separate refinement; prove that empty/full, equal-mass/different-volume and unbalanced load cases behave as intended. Keep ship mass and gameplay-relevant draft independent of visual quality. See [ship physics](ship-physics.md) for the design and acceptance matrix. This is a follow-up proposal, not a claim that cargo distribution is implemented or a new alpha dependency.

### M0A follow-up — wildlife

- Follow the slices in [wildlife](wildlife.md#10-implementation-slices). The pure schedule, habitat bake and rate harness (W1–W3) need no art and can start any time. Animals in the lab (W4–W8) wait for maintainer approval of the ocean and ship look and arrive one species at a time, first gulls and shearwaters, then dolphins. All of it is cosmetic in the lab: no backend, no effect on sailing, and quality presets change only what is drawn.

## M1 — economy prototype

- Three ports, stock projection and price impact; buy/sell with authoritative docking and capacity. Include market quotes, trade receipt, basic charts.
- Tests: concurrent purchases cannot oversell; identical retry commits once; quote slippage rejection; funds/cargo conservation; stock bounds; no instant same-port profit; time advancement across rate changes. Simulate low/high demand and NPC trade. Recover after process/database restart.

## M2 — living world spike (parallel early work)

- One ocean and one port, two independent browsers/controllers, visible real ships/avatars, click-to-move, interpolation, dock/undock, proximity text chat. Integrate the ocean laboratory when ready, keeping local visual ship physics separate from server-approved movement trajectories. Add a shared weather snapshot, ship/cargo-specific speed and bounded turn/acceleration rules, with PHP/TypeScript parity fixtures. Prove that quality settings do not affect authoritative position, docking or gameplay, and that prediction/reconciliation preserves the feel under 2–3 s polls.
- Tests: players see movement smoothly despite 2–3 s polls; new plan/scene wins over delayed poll; cell crossing works; stale actors disappear after TTL; rejoin resumes last authoritative state; a second tab cannot hijack movement without session transfer; disconnect cannot teleport or exceed lease. Invalid movement, speed, path, docking and spoofed coordinates rejected.
- Chat tests: same-scene nearby recipients get messages; distant/different-scene/non-present users cannot read them; boundary/race tests; late arrivals don't get old messages; cursor never skips concurrent commits; duplicate sends deduplicated; report/mute/block and escaping. Test normal p95 latency <= poll interval + 1 s.
- Load test 2 → 5 → 10 → 25 → 50 simulated concurrent users, hotspot and dispersed, according to host limits and permission; monitor other sites, CPU, entry processes, I/O, DB locks and API latency. If 50 fails, reduce target and fix bottlenecks rather than promise scale.

## M3 — playable closed alpha

- Three port scenes, five ships, ~20 commodities, gathering and crafting, cargo/crew/provisions, world event, route discovery and onboarding. Price intelligence with freshness, accessibility and performance on typical PCs. Build a reusable port kit and ship/material pipeline using the approved art direction; distinct readable ship classes, coastlines and local culture. Profile full scenes with nearby ships/avatars and chat; maintain the visual quality ladder. Introduce wind/weather-dependent route costs and supply effects with deterministic server-timed rules; keep trade accessible with navigation and sail assistance.
- Prove travel → trade → upgrade loop and restore consistency after logout/restart; verify all money/cargo rewards on server. Real humans trade, walk, sail, chat in the same world. No PvP. No synchronous multiplayer combat requirement.
- Optional stretch: solo NPC encounter after stability; cooperative delivery contracts may be added without synchronous combat if core systems are ready.
- Operational checklist: HTTPS, authorization/CSRF, rate limits, privacy policy and moderation, retention, monitoring, database backup/restore, error tracking and safe migrations. Select licence for code and document asset provenance before accepting public contributions.

## M4 — expand after evidence

- More ports and routes, Atlantic, professions, production chains, warehouses and trading companies. Expand regional sea states, ship rigs and port architecture; consider more complex sail management, advanced storms and FFT/WebGPU only if the existing art/physics pipeline and performance measurements justify them.
- Captain's journal of server-verified wildlife sightings (W9) and fishing grounds with server-owned stock (W10, after a separate design review); see [wildlife](wildlife.md).
- Prototype asynchronous group objectives and optional small instanced cooperative PvE with timed commands, not continuous physics. Gate each on correctness, hosting capacity and playability; see [PvE proposal](pve.md). Real-time cooperative naval combat is not a commitment.
- Consider direct player transfers only after anti-duplication, audit and abuse design. Introduce delta snapshots, further zoning or an optional free Oracle push gateway only when profiling justifies it. A full MMORPG is an ongoing project, not an alpha feature.
