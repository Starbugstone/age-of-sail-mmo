# Age of Sail MMO (working title)

An original browser-based multiplayer maritime trading and exploration game. Think the economic freedom of a space trading simulator translated to the Age of Sail: start with a small ship, discover profitable routes, build a reputation and eventually cross the Atlantic.

**Play the ocean laboratory in your browser:** <https://starbugstone.github.io/age-of-sail-mmo/>. It is the current sailing prototype: one brig, the sea, weather, wildlife and a chart, with no backend. W, A, S and D or the on-screen buttons sail it; M opens the chart, and Help (?) lists the rest. It needs WebGL 2. On a phone or a slow GPU, add `?quality=low` (or `medium`) to the address; F3 opens the diagnostics panel with the preset and the weather and time controls.

## Vision

- One persistent shared economy: every successful trade changes local stock and therefore the opportunities available to other players.
- A living Mediterranean, with explorable ports, visible human captains and ships, NPC traffic, proximity text chat, production, consumption and world events.
- Sail, trade, gather resources ashore, craft, upgrade a vessel, discover new routes and encounter NPC pirates or sea monsters. PvP is deliberately outside the alpha scope. Solo server-authoritative PvE can follow the core trade/presence prototype; synchronous cooperative combat is not a launch dependency. See the [PvE design](docs/pve.md).
- No installation: a stylised 3D game rendered locally in a browser. Approved art direction: painterly maritime realism at sea, detailed miniature-like walkable ports, authentic ship silhouettes and nautical charts. The ocean, sailing feel, atmosphere and audio come first. See [art direction and sailing](docs/art-and-sailing.md).
- Deploy the first release to ordinary PHP/MariaDB shared hosting (O2switch). No additional paid VPS, dedicated simulation process or runtime LLM dependency. An existing free Oracle VPS is an optional later transport upgrade, not a launch dependency.

The project is a spiritual successor to classic maritime MMOs, not a clone. Use original names, art, code, maps, music and content or assets whose licences permit the intended use. The repository name and proposed numbers are working defaults, not final decisions. Public source visibility is intended; no open-source licence has been selected yet. Do not assume permission to redistribute or reuse the code or assets until the owner selects a licence.

## Proposed stack

| Layer | Technology |
| --- | --- |
| Browser | TypeScript, Vue 3, Vite, UnoCSS, Babylon.js |
| Server | Symfony/PHP, Doctrine DBAL/ORM, REST over HTTPS |
| Persistence | MariaDB/InnoDB |
| Assets | Blender/glTF, original or licensed art |
| Development | Docker Compose locally; GitHub Actions, PHPUnit, Vitest, Playwright |
| Hosting | Static frontend + Symfony API on O2switch, bounded cron jobs |
| Future | Optional push transport on Oracle VPS if justified by benchmarks |

## Documentation

- [Game design](docs/game-design.md)
- [Art direction, ocean rendering and sailing physics](docs/art-and-sailing.md)
- [Ship buoyancy, mass and cargo physics](docs/ship-physics.md) (three- and eight-point measurements, shoals, hull contact and cargo trials)
- [Wind physics, sailing polars and tacking](docs/wind-physics.md) (equations, diagrams, current implementation and validation)
- [Economy and trading](docs/economy.md)
- [Architecture, deployment and performance](docs/architecture.md)
- [Live players and proximity chat](docs/presence.md)
- [API and data model](docs/api.md)
- [PvE and cooperative play](docs/pve.md)
- [Roadmap and acceptance tests](docs/roadmap.md)
- [Ocean laboratory: code layout and ownership](docs/ocean-lab.md)
- [Code quality gates: lint, formatting, CI](docs/quality.md)
- [Maintainer decisions](docs/decisions.md)
- [Local Docker environment](.docker/README.md)
- [Coding agent guidance](AGENTS.md)

## Status

Design-stage only. There is no implemented game, tested deployment or measured concurrency capacity yet. The first client-side ocean laboratory must prove the look, performance and feel of sailing independently of backend development. Parallel early prototypes must prove the economy, presence and chat on the actual shared-hosting account before expanding the world. Cooperative PvE remains a proposal contingent on gameplay and performance tests.
