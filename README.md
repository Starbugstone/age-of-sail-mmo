# Maestrale

An original browser-based multiplayer maritime trading and exploration game. Think the economic freedom of a space trading simulator translated to the Age of Sail: start with a small ship, discover profitable routes, build a reputation and eventually cross the Atlantic.

**[Play the single-player demo](https://starbugstone.github.io/age-of-sail-mmo/)** in a WebGL 2 browser. Sail the brig, plan routes, trade seven goods between Velastra and Torre Grigia, or fish on two charted grounds. The other ships are NPCs. The local build saves your voyage, catch in progress, purse and fleet in this browser. The hosted build can lag behind this checkout.

Use W, A, S and D or the on-screen helm. Press **M** for the chart and **?** for Help. For a first trade, select Velastra’s anchor symbol, slow below 1 kn and dock. Select **Market** to walk to the stalls and buy olive oil. Choose **Board ship**, mark Torre Grigia and undock. Sell at the market there and visit the **Shipyard** to spend the profit. Choose **Free sail** to skip the guide. Help lets you turn it back on or reset the local save.

On a phone, tap **Chart** to plot a course or **Menu** for inventory, contracts, piracy and help. Tap the compass to see the sea state, point of sail and minimap zoom controls. Tap it again to clear the view.

At either port, choose **Customise** and then **Portrait** to turn the captain and try on clothes. Save the outfit to wear it at the helm. On Medium or High, keep scrolling in or spreading two fingers past the usual sailing view to [watch the crew up close](docs/gameplay-demo.md#5-walk-through-velastra-and-torre-grigia).

Press **J** or visit a tavern to see the [ship’s contracts](docs/gameplay-demo.md#ships-contracts). Rescue three survivors, bring a fresh catch to the Salt Bell or take a warrant for the Red Kestrel. A gold star marks the daily premium. Choose **Accept & plot course** to put the pilot on the job.

Select **Mark pirate patrol** to sail toward the pennant southeast of Velastra. The [Red Kestrel](docs/pve.md) attacks when you enter the circle. Stay at the helm to fight or escape. When the lines catch, you have five seconds to cut free with **4** or counter-board with **5**. Damage follows your ship back to port. If you lose, the battle report shows what took your last hull points and which goods were stolen.

Right-click an NPC ship or tap it on a touchscreen. Choose **Attack**, **Trade**, **Menace** or **Bribe**. The **Piracy** panel also lists the merchants by name and lets you follow one. See [orders and reputation](docs/piracy.md) for the costs. During a pursuit, **Parley** lets you negotiate safe passage with the Red Kestrel.

Choose **M → Mediterranean** to open the [world atlas](docs/mediterranean.md). Search 370 towns, inspect landings and preview the waterfront from sea or on foot. The preview leaves the ship on its local voyage. Administrators can inspect all 743 weather stations under **Admin → Weather**.

The demo uses Babylon.js and WebGL 2 for GPU rendering. Try [Low quality](https://starbugstone.github.io/age-of-sail-mmo/?quality=low) on slower devices. **F3** opens diagnostics, weather and [renderer information via profile export](docs/ocean-lab.md#gpu-acceleration). The wind swings and strengthens as an 18-minute forecast plays through twice per 36-minute day. Switch **Weather cycle** off to hold conditions. Turn off **Day and night cycle** there to hold the light, or open the demo with `?hour=18.5` for a fixed sunset.

The pilot raises sail on long clear passages, reefs for strong winds and harbour approaches and furls to stop. Changing sails or rowing gives you control of speed on that leg. Choose **Auto sails** to hand it back. The chart distinguishes the town, landing and safe offshore anchor. The demo rotates [regional events](docs/gameplay-demo.md#replaying-a-regional-draw) at midnight UTC using a local seed. The [server design](docs/api.md#regional-events) covers the shared draw, settlement control and [live regional weather](docs/architecture.md#mediterranean-weather-and-daylight).

## Status

The [ocean lab](docs/ocean-lab.md) is playable. The [single-player demo](docs/gameplay-demo.md) tests how the game looks and feels at sea and ashore. Graphics, weather, coastal terrain and solo PvE are still under review. Dock at either port to walk the waterfront and **Customise** your captain. Press **I** aboard to inspect the hold. Walk to the **Entrepôt** in either town to transfer cargo to and from the same private store. The [backend](backend/README.md) has email accounts and an admin panel with a live world view, and [deploys itself](docs/deployment.md) to the hosting account once CI passes. The hosted game opens on a sign-in front door, commissions each account's captain and keeps the purse, cargo, entrepôt, ships, look and berth on the server: trades, transfers, yard orders and docking are server commands, and the browser only caches them. Fishing, contracts and PvE stay offline-demo features until ships sail on server time. The GitHub Pages demo stays offline ([online mode](docs/ocean-lab.md#online-mode)). [Backend milestones](docs/roadmap.md) cover the shared economy, balancing, multiplayer and the wider world.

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
- [Movement sync: server-approved sailing plans](docs/movement-sync.md)
- [API and data model](docs/api.md)
- [PvE and cooperative play](docs/pve.md)
- [Roadmap and acceptance tests](docs/roadmap.md)
- [Ocean laboratory: code layout and ownership](docs/ocean-lab.md)
- [Code quality gates: lint, formatting, CI](docs/quality.md)
- [Maintainer decisions](docs/decisions.md)
- [Local Docker environment](.docker/README.md)
- [Coding agent guidance](AGENTS.md)
