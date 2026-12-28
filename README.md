# Maestrale

An original browser-based multiplayer maritime trading and exploration game. Think the economic freedom of a space trading simulator translated to the Age of Sail: start with a small ship, discover profitable routes, build a reputation and eventually cross the Atlantic.

**[Play the single-player demo](https://starbugstone.github.io/age-of-sail-mmo/)** in a WebGL 2 browser. The hosted build can lag behind this checkout. The [Mediterranean](docs/mediterranean.md) is the only playable sea. New captains start off Venice. The chart, 3D terrain and server use the same geography. Solo voyages save the last safe position and heading in this browser.

Use **W/S** to raise or reduce sail, **A/D** to steer and **O** for oars. Drag to orbit and zoom with the wheel or pinch. Tap the water to set a waypoint. Press **M** or select the minimap to see the ship on the chart. Choose **Fit** for the whole basin. Find one of 1,005 settlements, then choose **Set course** or, in solo play, **More about this place** and **Start solo here**. The chart stays open until you close it. Choose **Add stop** or Shift-click the chart to extend your course. **W/S** and **O** leave the pilot steering. Choose **Auto sails** to give propulsion back to the pilot, or steer manually to cancel the course. Use intermediate waypoints to sail around headlands. Within 475 m of the quay, furl sails, stow oars, slow below 1 kn and choose **Dock**. Walk in third person or choose a destination. Docked players can see each other walking in town. **Board ship** returns to the berth. Choose **Undock** to sail. Use **Ships** (N) to follow or hail a vessel and **Row clear of shore** when stuck. Press **H** to hide or restore the sailing HUD.

On a phone, tap **Chart** and use **Map** to pan or pinch to zoom. **Ports** searches by name and goods. Tap a town or a patch of water to inspect it in **Route**, then choose **Set course**, or **Add stop** to extend your voyage. **Show course** fits your ship and remaining stops. **Pins** reopens notes and saved markets.

Open **Ships** and filter by **Pirates** to find black flags and red sails. Armed crews can challenge you within 800 m in isolated water, beyond 12 km from ports and 2.5 km from shore. Hail a ship within 1,500 m for trade news from your own faction or an angry reply from its rivals. Demand tribute from merchants to lose standing or report pirates to earn it back. Review the [silver and reputation change](docs/piracy.md#mediterranean-faction-signals) before you confirm. Only NPCs accept these orders.

Signed-in merchants can pay for safe passage or refuse and risk a [pirate chase](docs/npc-combat.md). Set sail or row to break contact, or bring your broadside to bear and fire. A nearby escort may defend you. Demand tribute from a protected merchant and the escort can turn its guns on you.

**Damage from a pirate or escort stays with your ship.** Check the hull at the helm or in your inventory. Dock at any port and choose [**Shipyard**](docs/npc-combat.md#bringing-a-damaged-ship-home) to pay for as many points as you need. You can still sail and trade with a battered ship.

On the shared sea, signed-in captains can leave the tab closed for the whole voyage. There is no time limit. Leave the pilot on auto and wait for **Sails offline** on the chart or helm after your last edit. **Saving route…** means the server has yet to confirm the course. **Online only** means the pilot needs the tab open. After a long absence you may see **Catching up on your voyage…** before the chart shows the stops still ahead. If the ship stopped short, check the course before resuming.

The bar at the top left opens **Menu** (account links, keys and settings), **Cargo** (I), **Ships** (N), your **Market book** (B) your **Log** (L) and your **Officers** (P). The [log](docs/captains-log.md) holds the story, your goals and what you have discovered; the current goal stays under the small chart. A board on the quay of every bigger port offers [commissions](docs/commissions.md): errands that pay, and teach you a calling. [Officers](docs/ships-company.md) wait in taverns, and your rank opens berths for them. On a phone the same orders sit under the helm. Select a stack to see its weight, total aboard and average price paid. Move cargo into or out of your private store at the **Entrepôt** ashore.

Open the chart with **M** and choose **Layers**, then **Nearest ground**. The chart centres on the closest mark and says how to fish it. Choose **Set course**, then follow the instructions for that ground. Reefs and banks require an anchor. Shoals let you fish with sails furled and oars stowed. Trolling lanes require at least 2 kn. Wait a minute before hauling, or two for a full net. A full coastal haul brings aboard **four 25 kg crates of fresh fish**. Every fresh fish market pays a bonus for [offshore catches](docs/mediterranean.md#fishing-and-sea-life-from-the-brig). Trail lines for swordfish or fish a lamp ground from dusk to dawn for **Shrieking Eels**.

Looking for a relief run? Dock and listen for urgent news from the **harbour master**, ask at the **Tavern** for early warnings or hail a friendly merchant. Open the chart with **M** and list **Food shortages**. Check the report age and wind-adjusted sailing time before you set course. A headwind, a detour or an earlier delivery can cost you the premium.

Watch for **Food carts are late** at the market. If every local staple runs low, the town becomes **Famished** and pays extra for fresh fish, salted fish or grain it trades. Check the total before unloading. Every crate or sack delivered can lower the next bid, even for a different food.

While ashore, visit the [harbour master's log](docs/living-reports.md) in the tavern for inbound cargo, delayed ships, storm warnings and recent food deliveries. At the [shipyard](docs/armament.md), compare the crew and hold space a pair of guns would take before fitting it. Powder and round shot are trade goods.

On the shared sea, look for the [**Kraken hunt**](docs/pve.md#online-kraken-hunt) on the chart. Two Kraken are always at sea, on a [solo voyage](docs/pve.md#solo-kraken-hunt) too. Nearby taverns also carry the news. Sail into the marked circle during the hunt to join other signed-in captains. Bring fitted guns, powder and round shot. **Fire** opens a keg and a crate for ten rounds when needed. Unused open rounds expire. A sunk crew shares a victory. Sail or row out to withdraw and forfeit the prize.

Open the sailing **Menu** to try [**Gunnery practice**](docs/armament.md#gunnery-practice) against moored targets or [**Fight the Kraken**](docs/armament.md#fight-the-kraken). Each opens a separate brig in a new tab. Turn to bring your guns to bear, brace for a strike, or raise sail and leave the hunting ground. To watch without fighting, open **?** in the fight and choose [**Watch the Kraken**](docs/provenance/kraken.md). Your captain keeps their cargo, purse and fitted guns.

To [**duel another captain**](docs/duels.md), sign in on separate accounts, fit guns and bring powder and round shot. Take the helm within 500 m of each other in open water. Choose **Ships → captain → Offer duel**. If the other captain accepts, turn your broadside towards them and use **Fire** or **F**. Sail 700 m apart to break contact. Shots spend real ammunition. The damage lasts only for the duel.

The [multiplayer economy trial](docs/multiplayer-economy-trial.md) reproduces 30 days of competition for the same cargo and fishing grounds, including a village buyout test.

## Status

For [multiplayer sailing](docs/movement-sync.md), sign in on the same origin and open the game with `?mp=1`. The online build joins automatically. The server owns position, wind and nearby ships. Administrators can inspect all 743 weather stations under **Admin → Weather**. The static demo uses simulated wind.

The [old island demo](docs/gameplay-demo.md) remains a regression fixture for trading, fishing, contracts and PvE. Its local saves and those activities have no connection to Mediterranean voyages. Choose **Market** on the chart or during a visit, whose [trade desk](docs/economy.md#trade-desk) ranks each good by the buyer that pays most for it, with the profit per trip; **All goods** [finds a market for a product](docs/economy.md#find-a-market-for-a-product) with ports sorted by distance, buy price, sell price or gain over the local buy price. The town directory also lists the nearest ports first. [Pin](docs/chart-pins.md) towns, open water or a good at a listed town to find them again on the chart; each captain keeps their own pins. Furl sails and stow oars within 475 m of the quay to trade below 1 kn. Buy or sell in bulk at the posted unit price. Stock changes with each trade and prices adjust every half-hour. Online captains share [market stock](docs/economy.md) and keep their own purse, hold and cross-port entrepôt. Solo progress stays in this browser. Persistent docking and founding settlements remain future work.

The [backend](backend/README.md) has email accounts, a player dashboard at `/account` and an admin panel with a live world view, and [deploys itself](docs/deployment.md) to the hosting account once CI passes. The hosted game opens on a sign-in front door; signed-in captains sail the shared sea and the server owns their purse and hold. An account can keep [several captains](docs/captains.md) (6 by default) and sail them one per browser tab, at the same time or while another is on a long voyage, from `/account/captains`, which charts where each one is. When an administrator allows it, visitors can also sail as guests: a voyage that is never saved, seen by other players with a GUEST tag ([online mode](docs/client.md#online-mode)). The GitHub Pages demo stays offline ([online mode](docs/client.md#online-mode)).

## Vision

- One persistent shared economy: every successful trade changes local stock and therefore the opportunities available to other players.
- A living Mediterranean, with explorable ports, visible human captains and ships, NPC traffic, proximity text chat, production, consumption and world events.
- Sail, trade, gather resources ashore, craft, upgrade a vessel, discover new routes and encounter NPC pirates or sea monsters. The optional [Kraken hunt](docs/pve.md#online-kraken-hunt) lets captains fight together or take it on alone. Player combat is limited to consensual practice duels.
- No installation: a stylised 3D game rendered locally in a browser. Approved art direction: painterly maritime realism at sea, detailed miniature-like walkable ports, authentic ship silhouettes and nautical charts. The ocean, sailing feel, atmosphere and audio come first. See [art direction and sailing](docs/art-and-sailing.md).
- Deploy the first release to ordinary PHP/MariaDB shared hosting (O2switch). No additional paid VPS, dedicated simulation process or runtime LLM dependency. An existing free Oracle VPS is an optional later transport upgrade, not a launch dependency.

The project is a spiritual successor to classic maritime MMOs, not a clone. Use original names, art, code, maps, music and content or assets whose licences permit the intended use. The repository name and proposed numbers are working defaults, not final decisions. Public source visibility is intended; no open-source licence has been selected yet. Do not assume permission to redistribute or reuse the code or assets until the owner selects a licence.

## Proposed stack

| Layer       | Technology                                                                             |
| ----------- | -------------------------------------------------------------------------------------- |
| Browser     | TypeScript, Vue 3, Vite, Babylon.js and WebGL 2 in the demo                            |
| Server      | Symfony 7.4 LTS on PHP 8.3, Doctrine DBAL/ORM, REST over HTTPS                         |
| Persistence | MariaDB/InnoDB                                                                         |
| Assets      | Blender/glTF, original or licensed art                                                 |
| Development | Docker Compose locally; GitHub Actions, PHPUnit, Vitest, Playwright                    |
| Hosting     | Static frontend + Symfony API on O2switch, pull deployment after CI, bounded cron jobs |
| Future      | Optional push transport on Oracle VPS if justified by benchmarks                       |

## Documentation

- [Game design](docs/game-design.md)
- [Gameplay demo, baseline voyage and playtest plan](docs/gameplay-demo.md)
- [Art direction, ocean rendering and sailing physics](docs/art-and-sailing.md)
- [Ship buoyancy, mass and cargo physics](docs/ship-physics.md) (three- and eight-point measurements, shoals, hull contact and cargo trials)
- [Wind physics, sailing polars and tacking](docs/wind-physics.md) (equations, diagrams, current implementation and validation)
- [Economy and trading](docs/economy.md)
- [Architecture, deployment and performance](docs/architecture.md)
- [Deployment runbook (O2switch)](docs/deployment.md)
- [Cost of each call and hosting estimate](docs/hosting-estimate.md) (local simulation)
- [Backend: accounts, admin panel and presence](backend/README.md)
- [Live players and proximity chat](docs/presence.md)
- [Movement sync: server-approved sailing plans](docs/movement-sync.md)
- [API and data model](docs/api.md)
- [Chart pins](docs/chart-pins.md)
- [The captain's log](docs/captains-log.md)
- [Stories](docs/stories.md)
- [Quest signs](docs/quest-presence.md)
- [Town crises](docs/town-crises.md)
- [Commissions and callings](docs/commissions.md) (errands from the quay, titles, traits)
- [The ship's company](docs/ships-company.md) (officers, wages, balance)
- [PvE and cooperative play](docs/pve.md)
- [Roadmap and acceptance tests](docs/roadmap.md)
- [Game client: code layout and ownership](docs/client.md)
- [Sea rendering](docs/sea-rendering.md)
- [Navigation, HUD and sound](docs/navigation-and-hud.md)
- [Rendering reviews and measurements](docs/rendering-measurements.md)
- [Island test fixture](docs/island-fixture.md)
- [Code quality gates: lint, formatting, CI](docs/quality.md)
- [Maintainer decisions](docs/decisions.md)
- [Local Docker environment](.docker/README.md)
- [Coding agent guidance](AGENTS.md)
