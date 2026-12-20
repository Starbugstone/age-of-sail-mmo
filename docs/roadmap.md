# Roadmap and acceptance gates

**Superseded order, 17 December 2026.** The [living-world plan](living-world-plan.md) now sets what comes next: fleet standing per player, the fleet bank, safe offline voyages and pirate tolls first, then the market book, then combat ([decision](decisions.md#2026-12-17--living-world-direction-fleet-bank-and-plan-order)). The acceptance criteria below still apply to the ocean lab and the demo. Since 12 December the backend has gone past M0: accounts, several captains, shared markets, movement sync, offline voyages and real weather exist.

**Current priority, 12 December 2026.** Finish the single-player gameplay demo before starting the MMO backend. Keep the ocean lab as a standalone test environment. (The lab has since become the [game client](client.md); its island region is kept as the [test fixture](island-fixture.md).) The existing milestones retain their original numbers. Estimates, playtest durations and capacity targets are tuning assumptions.

| Order | State | Evidence needed to move on |
| --- | --- | --- |
| M0A · Ocean lab | Playable, acceptance still open | Sailing feel, visual approval and sustained device profiles |
| M0B · Gameplay demo | In progress | [Visual and gameplay review at sea and in a walkable port](gameplay-demo.md#6-decide-whether-to-proceed) |
| M0 · Foundations | Frontend, Compose and CI in place | Guest sessions, durable server state and tested recovery |
| M1 · Economy | Local experiments only | Concurrent, atomic trades at three server-owned markets |
| M2 · Living world | Design only | Two captains sailing, docking, trading and chatting under real latency |
| M3 · Closed alpha | Proposed | A persistent, operable game tested with players |
| M4 · Expansion | Deferred | Player demand, content production cost and measured hosting headroom |

## M0A — ocean laboratory

The [lab](client.md) now supports three hulls, assisted navigation, two working harbours, local trade and fishing. The original objective remains an enjoyable ten-minute sail without missions. Use the following criteria to close the remaining acceptance work and guard against regressions. Use the M0B voyage as a manual playtest alongside these checks. Obtain maintainer approval before multiplying ship and port assets.

- Establish a reference look: painterly but grounded ship geometry, layered water to the horizon, foam/wake, sky, sun glitter, atmospheric lighting, a small coastal landmark and a coherent colour/material palette.
- Implement a camera-centred ocean mesh/LOD, Gerstner swells and fine ripples with shared CPU/GPU wave definitions; stable damped multi-point buoyancy (heave, pitch, roll and heel), plausible hull waterline and cargo-dependent handling. No expensive fluid simulator.
- Implement responsive arcade-simulation steering, acceleration, drag, turning inertia, ship-specific wind polar, simple automatic sail trim and a waypoint/heading assist. Test no-go angles, tacking, braking/reefing and wind changes. Record the portable gameplay model separately from visual effects for eventual PHP parity.
- Animated sails and rigging, speed-dependent bow foam and wake, spray and whitecaps; configurable calm, breeze, rough and storm conditions; daytime, sunset and night. Synchronise lighting, sea state, visual and audio cues. Add looping positional wind, water, timber and sail sounds with volume/mute controls.
- Smoothly zoom/rotate between stabilised chase and elevated tactical cameras; independent nautical chart; reduced-motion mode, readable silhouettes and non-colour wind cues. Avoid locked camera roll and excessive bloom/fog.
- Low/medium/high presets with WebGL 2 baseline. Profile a declared representative hardware/browser matrix, at a recorded resolution and scene complexity; target 30+ FPS low and 60 FPS medium/high on appropriate hardware, not guaranteed rates. Track frame-time percentiles, CPU/GPU bottlenecks, memory, draw calls, asset download/load and sustained performance. Optional WebGPU/FFT only after comparing visual benefit and cost.
- Acceptance: visually inspect calm/rough water for hull gaps, clipping, discontinuity, mesh seams and camera nausea; CPU/GPU wave agreement within documented tolerance; finite stable buoyancy and handling at different frame rates, long frames and cargo loads; no instantaneous turns/teleports; wake matches direction/speed; same gameplay handling across presets; context-loss/fallback handling and no leaks over a ten-minute session. Capture representative screenshots/video and frame-time logs; obtain maintainer approval of the feel and visual direction before expanding the fleet or port assets. If the goals fail, tune/simplify and re-test rather than add content.

### M0A follow-up — wind physics and navigation

- Use [wind physics](wind-physics.md) as the current-model reference: true/apparent wind direction, hull-specific polar curves, no-go angles, full/reefed/furled sails, storm response, cargo inertia, and cosmetic heel. Validate numerical and visual fixtures, including port/starboard sign, angle wrapping and unchanged gameplay across presets.
- The three rigs now have distinct polars. Retest automatic tacking, carried momentum, chart and HUD cues, departures under oars and weather boundaries. The [offline replay](../tools/sailing/check-parity.mjs) covers selected PHP and TypeScript movement cases. Live reconciliation and complete coastal path validation remain open.

### M0A follow-up — buoyancy and cargo mass experiment

- Cargo kilograms now drive draft and handling. Check the [three- and eight-point comparison](ship-physics.md#measured-layout-decision) on reference hardware at equal weather, phase, trajectory and load. Include actual trade loads as well as empty and full holds. Independent cargo volume, stowage moments and centre of gravity remain optional experiments.

### M0A follow-up — wildlife

- The [wildlife schedule, habitats and rendering](wildlife.md#10-implementation-slices) run locally. Fishing uses scheduled feeding bouts. Keep navigation and catch rules independent of the number of animals drawn. Shared fishing stock and verified journal entries remain later work.

## M0B — single-player gameplay demo

Keep free sailing, the fixed-price trading circuit, fishing, the shipyard and local saves as repeatable ways to exercise the [demo](gameplay-demo.md). The two existing ports are enough for this milestone.

1. **Playtest Velastra and Torre Grigia on foot.** Dock, disembark, explore the quay and town, use port services, return to the same ship and sail away. Verify reload ashore and repeated scene changes.
2. **Review the two inventory grids.** Deposit part of a stack in Velastra and retrieve it at the entrepôt in Torre Grigia. Check hold space, switching ships and reloads.
3. **Review the sea and coast in motion.** Assess sailing feel, ship and water graphics, weather changes, day and night, generated terrain and harbour approaches. Rework issues found on the existing routes.
4. **Evaluate solo PvE.** Play the [pirate patrol](pve.md) separately. Decide whether to keep, revise or defer it. Players can complete the rest of the demo without combat.
5. **Review with the maintainer.** Observe new players, complete the [device and accessibility checks](quality.md#gameplay-demo-coverage) and agree on the experience at sea and ashore before starting M0.

Leave economy balancing and a third market to M1. Build the wider world and multiplayer with the backend.

## M0 — foundations

- Reuse the frontend packages, local Docker services and CI. Scaffold the game shell after the gameplay review.
- **Done (2026-12-13):** Symfony/PHP + MariaDB API with PHPUnit, PHPStan and coding-style gates in CI; email accounts with confirmation and reset; an admin panel with players, audit log, statistics and a live world view fed by an [interim presence report](api.md#interim-presence-reports); the [O2switch pull deployment](deployment.md). The host itself is not set up yet.
- Next: one controlling session per character, durable ship and character state, a UTC server clock and three seeded ports with commodities. Keep production secrets outside git. Lab saves never seed a real wallet or inventory.
- Connect the ocean lab or game shell to sign-in and presence. Confirm hosting quotas and permitted traffic. Run the first deployment, a rollback and a backup/restore exercise before relying on persistence. Keep the shared-hosting baseline.

## M1 — economy prototype

- Run the [market balance trials](economy.md#backend-balance-trials) with three server-owned markets. Test route choices, cargo use and progression.
- Make the personal entrepôt server-owned. Verify private access, capacity, conservation and safe retries across ports.
- Three ports, stock projection and price impact; buy/sell with authoritative docking and capacity. Include market quotes, trade receipt, basic charts.
- Tests: concurrent purchases cannot oversell; identical retry commits once; quote slippage rejection; funds/cargo conservation; stock bounds; no instant same-port profit; time advancement across rate changes. Simulate low/high demand and NPC trade. Recover after process/database restart.

## M2 — living world spike

Start with the [two-browser sailing trial](presence.md#first-two-browser-trial) before expanding port content. Its first slice, [movement sync](movement-sync.md), defines the plan format, the planner and the client sync library. Compare it with the local voyage, including a rejected course and a reconnect. Add shared trading, port movement and chat once movement is credible. Use the [capacity gates](architecture.md#capacity-and-monitoring) to set the player limit.

- Test [regional weather and daylight](architecture.md#mediterranean-weather-and-daylight) with a fixed UTC clock and recorded observations. Two browsers in different time zones should agree on a storm after sunset in Greece while a western cell still has daylight. Check a cell crossing, a missed hourly refresh and recovery on reconnect.
- Replay an API wind from 240° at 18 kn. Check that PHP and TypeScript use the same bearing and speed (about 9.26 m/s) and both browsers show Beaufort force 5. Test a 359° to 1° shift through north, calm without a bearing, missing speed and a gust above the sustained speed.
- One ocean and one port, two independent browsers/controllers, visible real ships/avatars, click-to-move, interpolation, dock/undock, proximity text chat. Integrate the ocean laboratory when ready, keeping local visual ship physics separate from server-approved movement trajectories. Add a shared weather snapshot, ship/cargo-specific speed and bounded turn/acceleration rules, with PHP/TypeScript parity fixtures. Prove that quality settings do not affect authoritative position, docking or gameplay, and that prediction/reconciliation preserves the feel under 2–3 s polls.
- Tests: players see movement smoothly despite 2–3 s polls; new plan/scene wins over delayed poll; cell crossing works; stale actors disappear after TTL; rejoin resumes last authoritative state; a second tab cannot hijack movement without session transfer; disconnect cannot teleport or exceed lease. Invalid movement, speed, path, docking and spoofed coordinates rejected.
- Chat tests: same-scene nearby recipients get messages; distant/different-scene/non-present users cannot read them; boundary/race tests; late arrivals don't get old messages; cursor never skips concurrent commits; duplicate sends deduplicated; report/mute/block and escaping. Test normal p95 latency <= poll interval + 1 s.
- Load test 2 → 5 → 10 → 25 → 50 simulated concurrent users, hotspot and dispersed, according to host limits and permission; monitor other sites, CPU, entry processes, I/O, DB locks and API latency. If 50 fails, reduce target and fix bottlenecks rather than promise scale.

## M3 — playable closed alpha

Release in small steps. First restore the accepted demo loop after logout with real players in one shared port. Then extend the reusable port kit and market network to the content targets below. Add gathering, crafting and a world event separately, verifying each new source and sink against the ledger. Complete the operational checks before admitting players.

- Three port scenes, five ships, ~20 commodities, gathering and crafting, cargo/crew/provisions, world event, route discovery and onboarding. Price intelligence with freshness, accessibility and performance on typical PCs. Build a reusable port kit and ship/material pipeline using the approved art direction; distinct readable ship classes, coastlines and local culture. Profile full scenes with nearby ships/avatars and chat; maintain the visual quality ladder. Introduce wind/weather-dependent route costs and supply effects with deterministic server-timed rules; keep trade accessible with navigation and sail assistance.
- Prove the travel → trade → upgrade loop, restore consistency after logout and restart, and verify all money and cargo rewards on the server. Real humans trade, walk, sail and chat in the same world. All synchronous combat is optional. Player combat is limited to the [two-captain practice trial](duel-trial.md).
- Optional stretch: solo NPC encounter after stability; cooperative delivery contracts may be added without synchronous combat if core systems are ready.
- Operational checklist: HTTPS, authorization/CSRF, rate limits, privacy policy and moderation, retention, monitoring, database backup/restore, error tracking and safe migrations. Select licence for code and document asset provenance before accepting public contributions.

## M4 — expand after evidence

- More ports and routes, Atlantic, professions, production chains, industrial warehouses and trading companies. Expand regional sea states, ship rigs and port architecture; consider more complex sail management, advanced storms and FFT/WebGPU only if the existing art/physics pipeline and performance measurements justify them.
- Captain's journal of server-verified wildlife sightings (W9) and fishing grounds with server-owned stock (W10, after a separate design review); see [wildlife](wildlife.md).
- Prototype asynchronous group objectives and optional small instanced cooperative PvE with timed commands, not continuous physics. Gate each on correctness, hosting capacity and playability; see [PvE proposal](pve.md). Real-time cooperative naval combat is not a commitment.
- Consider direct player transfers only after anti-duplication, audit and abuse design. Introduce delta snapshots, further zoning or an optional free Oracle push gateway only when profiling justifies it. A full MMORPG is an ongoing project, not an alpha feature.
