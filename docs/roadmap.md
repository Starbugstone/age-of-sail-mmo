# Roadmap and acceptance gates

Build two early vertical slices, not a huge content catalogue. All figures are initial targets, not verified capacities or deadlines.

## M0 — foundations

- Set up a PHP/Symfony + MariaDB API and Vue/TypeScript/Babylon shell, local Docker Compose, CI, tests and original placeholders.
- Account/session, durable ship/character state, server clock, seed three ports and commodities. Use production configuration without secrets in git.
- Confirm target hosting quotas and permitted traffic; stage deployment and backup/restore test. No paid VPS dependency.

## M1 — economy prototype

- Three ports, stock projection and price impact; buy/sell with authoritative docking and capacity. Include market quotes, trade receipt, basic charts.
- Tests: concurrent purchases cannot oversell; identical retry commits once; quote slippage rejection; funds/cargo conservation; stock bounds; no instant same-port profit; time advancement across rate changes. Simulate low/high demand and NPC trade. Recover after process/database restart.

## M2 — living world spike (parallel early work)

- One ocean and one port, two independent browsers/controllers, visible real ships/avatars, click-to-move, interpolation, dock/undock, proximity text chat.
- Tests: players see movement smoothly despite 2–3 s polls; new plan/scene wins over delayed poll; cell crossing works; stale actors disappear after TTL; rejoin resumes last authoritative state; a second tab cannot hijack movement without session transfer; disconnect cannot teleport or exceed lease. Invalid movement, speed, path, docking and spoofed coordinates rejected.
- Chat tests: same-scene nearby recipients get messages; distant/different-scene/non-present users cannot read them; boundary/race tests; late arrivals don't get old messages; cursor never skips concurrent commits; duplicate sends deduplicated; report/mute/block and escaping. Test normal p95 latency <= poll interval + 1 s.
- Load test 2 → 5 → 10 → 25 → 50 simulated concurrent users, hotspot and dispersed, according to host limits and permission; monitor other sites, CPU, entry processes, I/O, DB locks and API latency. If 50 fails, reduce target and fix bottlenecks rather than promise scale.

## M3 — playable closed alpha

- Three port scenes, five ships, ~20 commodities, gathering and crafting, cargo/crew/provisions, world event, route discovery and onboarding. Price intelligence with freshness, accessibility and performance on typical PCs.
- Prove travel → trade → upgrade loop and restore consistency after logout/restart; verify all money/cargo rewards on server. Real humans trade, walk, sail, chat in the same world. No PvP. No synchronous multiplayer combat requirement.
- Optional stretch: solo NPC encounter after stability; cooperative delivery contracts may be added without synchronous combat if core systems are ready.
- Operational checklist: HTTPS, authorization/CSRF, rate limits, privacy policy and moderation, retention, monitoring, database backup/restore, error tracking and safe migrations. Select licence for code and document asset provenance before accepting public contributions.

## M4 — expand after evidence

- More ports and routes, Atlantic, professions, production chains, warehouses and trading companies.
- Prototype asynchronous group objectives and optional small instanced cooperative PvE with timed commands, not continuous physics. Gate each on correctness, hosting capacity and playability; see [PvE proposal](pve.md). Real-time cooperative naval combat is not a commitment.
- Consider direct player transfers only after anti-duplication, audit and abuse design. Introduce delta snapshots, further zoning or an optional free Oracle push gateway only when profiling justifies it. A full MMORPG is an ongoing project, not an alpha feature.
