# Age of Sail MMO (working title)

An original browser-based multiplayer maritime trading and exploration game. Think the economic freedom of a space trading simulator translated to the Age of Sail: start with a small ship, discover profitable routes, build a reputation and eventually cross the Atlantic.

**[Play the single-player demo](https://starbugstone.github.io/age-of-sail-mmo/)** in a WebGL 2 browser. Sail the brig, plan routes, trade seven goods between Velastra and Torre Grigia, or fish on two charted grounds. The other ships are NPCs. The local build saves your voyage, catch in progress, purse and fleet in this browser. The hosted build can lag behind this checkout.

Use W, A, S and D or the on-screen helm. Press **M** for the chart and **?** for Help. For a first trade, select Velastra’s anchor symbol, slow below 1 kn and dock. Select **Market** to walk to the stalls and buy olive oil. Choose **Board ship**, mark Torre Grigia and undock. Sell at the market there and visit the **Shipyard** to spend the profit. Choose **Free sail** to skip the guide. Help lets you turn it back on or reset the local save.

Select **Mark pirate patrol** to sail toward the pennant southeast of Velastra. The [Red Kestrel](docs/pve.md) attacks when you enter the circle. Stay at the helm to fight or escape. Sink the raider for silver or board for a share of the bounty and a cargo of wine. Damage follows your ship back to port. If you lose, the battle report shows what took your last hull points and which goods were stolen.

Choose **Piracy** to follow an NPC merchant and review the cost of a [raid](docs/piracy.md). Confirming a raid lowers your reputation. Below zero you join the Pirates. Defeating the Red Kestrel restores reputation with the Merchants.

The demo uses Babylon.js and WebGL 2 for GPU rendering. Try [Low quality](https://starbugstone.github.io/age-of-sail-mmo/?quality=low) on slower devices. **F3** opens diagnostics, weather and [renderer information via profile export](docs/ocean-lab.md#gpu-acceleration). A full day takes 36 minutes of sailing time. Turn off **Day and night cycle** there to hold the light, or open the demo with `?hour=18.5` for a fixed sunset.

## Status

The [ocean lab](docs/ocean-lab.md) is playable. The [single-player demo](docs/gameplay-demo.md) tests how the game looks and feels at sea and ashore. Graphics, weather, coastal terrain and solo PvE are still under review. Dock at either port to walk the waterfront and **Customise** your captain. Press **I** aboard to inspect the hold. Walk to the **Entrepôt** in either town to transfer cargo to and from the same private store. The [backend](backend/README.md) has email accounts and an admin panel with a live world view, and [deploys itself](docs/deployment.md) to the hosting account once CI passes; the game does not use it yet. [Backend milestones](docs/roadmap.md) cover the shared economy, balancing, multiplayer and the wider world.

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
| Browser | TypeScript, Vue 3, Vite, Babylon.js and WebGL 2 in the demo |
| Server | Symfony 7.4 LTS on PHP 8.3, Doctrine DBAL/ORM, REST over HTTPS |
| Persistence | MariaDB/InnoDB |
| Assets | Blender/glTF, original or licensed art |
| Development | Docker Compose locally; GitHub Actions, PHPUnit, Vitest, Playwright |
| Hosting | Static frontend + Symfony API on O2switch, pull deployment after CI, bounded cron jobs |
| Future | Optional push transport on Oracle VPS if justified by benchmarks |

## Documentation

- [Game design](docs/game-design.md)
- [Gameplay demo, baseline voyage and playtest plan](docs/gameplay-demo.md)
- [Art direction, ocean rendering and sailing physics](docs/art-and-sailing.md)
- [Ship buoyancy, mass and cargo physics](docs/ship-physics.md) (three- and eight-point measurements, shoals, hull contact and cargo trials)
- [Wind physics, sailing polars and tacking](docs/wind-physics.md) (equations, diagrams, current implementation and validation)
- [Economy and trading](docs/economy.md)
- [Architecture, deployment and performance](docs/architecture.md)
- [Deployment runbook (O2switch)](docs/deployment.md)
- [Backend: accounts, admin panel and presence](backend/README.md)
- [Live players and proximity chat](docs/presence.md)
- [API and data model](docs/api.md)
- [PvE and cooperative play](docs/pve.md)
- [Roadmap and acceptance tests](docs/roadmap.md)
- [Ocean laboratory: code layout and ownership](docs/ocean-lab.md)
- [Code quality gates: lint, formatting, CI](docs/quality.md)
- [Maintainer decisions](docs/decisions.md)
- [Local Docker environment](.docker/README.md)
- [Coding agent guidance](AGENTS.md)
