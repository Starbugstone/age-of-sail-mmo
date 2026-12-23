# Game design

## Pillars

1. Trade is gameplay, not just a shop menu. Supply, consumption, transport costs, risk and information create changing routes and opportunities.
2. The ocean is a social space. Players can see ships, names, headings and local chat; ports contain walkable spaces with actual nearby avatars. NPCs are clearly distinguishable from players.
3. Progression unlocks capability: larger cargo holds, range, speed, seaworthiness, crew and equipment permit new routes. No arbitrary level lock is necessary if physical constraints and supplies already explain the challenge.
4. A persistent world does not require continuous simulation. State is advanced using server timestamps as needed.
5. The sea must be enjoyable in its own right: sailing should feel weighty, beautiful and responsive, with weather, wind, rigging, cargo and ship characteristics influencing route decisions. Prefer accessible arcade-simulation over hardcore sail management.

## Core loop

Check known port prices and stock → plan route and provisions → buy cargo → sail → encounter traffic, weather, wildlife, NPC pirates or discoveries → dock and sell → gather or craft → improve ship → explore farther. Losing a cargo must be a recoverable setback, not a mandatory real-money purchase. The core loop must work without combat; solo NPC encounters can be added after the economy and presence work.

## Single-player demo before alpha

The [M0B playtest](gameplay-demo.md) covers the experience of sailing, reading the weather and coastline, encountering a pirate and exploring Velastra on foot. Keep the skippable oil run and shipyard to test controls and the effects of cargo and equipment. Use the existing two ports and fixed prices. Economy balance, multiplayer and the wider world follow with the backend.

## Factions and port access

There are two factions, **Merchants** and **Pirates**. A new fleet belongs to neither. Its standing starts neutral at 0, moves towards the Pirates below 0 and towards the Merchants above, and is shared by every captain of the fleet. [Fleet standing steps](piracy.md#fleet-standing-steps) lists the thresholds and what each side may do. In the demo, a captain can raid an NPC merchant and lose reputation with merchants, or defeat the Red Kestrel to regain it. [Piracy and reputation](piracy.md) describes the demo rules. Velastra and Torre Grigia currently admit both factions.

The full game will add more factions. Some ports will deny entry to members of specified factions. Show access on the chart before a captain commits to a voyage, and check eligibility on the server when docking. The faction roster and each port’s admission rules are still open.

## Personal entrepôt

Every player has a private store accessible from every port where they can dock. Put a rare find ashore in Velastra, change ships, sail to Torre Grigia and collect it there. Only items aboard count toward the active ship’s load. Other players cannot see or use the store.

The [demo prototype](gameplay-demo.md#personal-entrepôt) accepts all seven goods so players can try transfers immediately. Online eligibility and capacity remain open. Allowing unrestricted trade cargo would let a captain move freight between markets in an empty ship.

## Initial geography and scenes

Use the [full Mediterranean atlas](mediterranean.md) for the MMO. The lab remains a compact sailing and economy test. Towns have distinct walkable waterfront previews, with a first set of period landmarks visible from sea and ashore. Keep active trade and docking scoped to the ports supported by the server. Reserve open shore for future player settlements. Exact historical dates, trade goods and port names remain design choices; the alpha economy need not claim historical accuracy. Treat colonial history and cultures thoughtfully when expanding.

World coordinates are separate from rendered scene scale. Ships on the ocean use logical two-dimensional coordinates; port scenes use local coordinates and approved walkable paths. Docks are authoritative transitions between sea and land. The approved art direction is painterly maritime realism: immersive sea views, authentic-looking ship silhouettes and rigging, richly lit stylised water, and compact miniature-like walkable port scenes with readable landmarks. Use simplified, carefully shaped geometry and authored materials rather than photorealistic assets or a generic flat-shaded look. A smoothly zoomable, stabilised chase/orbit camera connects immersive sailing to tactical views, with a separate illustrated nautical chart for navigation and trade. The browser handles rendering and cosmetic buoyancy; the host never renders 3D. See [art direction and sailing](art-and-sailing.md) for the visual language, ocean laboratory and detailed technical design.

Ship handling uses ship-specific wind polar curves, acceleration, drag, turning inertia and cargo effects. Wind and weather should influence journey duration and route profitability without making trading inaccessible to casual players. Reefing/automatic sail trim and waypoint assistance can simplify control; precise manual rigging is not an alpha dependency. Sea-state visuals, pitch, roll, heave, wake and audio communicate conditions, while movement and any gameplay-relevant consequences are server-validated.

## Wildlife and points of interest

Gulls, shearwaters, dolphins, a rare whale, shags on the rocks and goats on the headlands make each voyage a little different. Notable groups follow a shared deterministic schedule, so nearby captains see the same pod at the same time; everything else is client-side decoration. Wildlife never affects sailing, cargo or damage, sharks are never a hazard, and live sightings never appear on the chart. A server-verified captain's journal and fishing grounds come later. See [wildlife and points of interest](wildlife.md).

## Stories and choices

A captain meets people: survivors, smugglers, a keeper's daughter with a page missing from her ledger. They ask for a decision, and it stays made. Choices cost hours, cargo, silver or standing. None is plainly right, and some come back days later. Nothing interrupts the sailing. The reward is what others can see on the ship, never an income. See [stories](stories.md).

## Alpha content targets (proposed)

- Three ports, five hull types, about twenty commodities, one gathering area. A solo sea-monster or NPC pirate encounter is a stretch goal after the core loop; shared combat is not required.
- Ships differ in hold size, speed, draft/seaworthiness and operating cost. Crew and provisions matter. Use data-driven definitions for content and balance.
- Ports produce, consume and stock different goods. Players see actual shared quotes and the age of last-known remote market intelligence.
- Gold, cargo, ship, progress, location and discovery persist across sessions. Ships disappear from live presence after timeout. Offline autonomous travel is deferred until rules for provisions, risk and recovery are defined.
- One social zone per port and a shared ocean with public proximity text chat, mute, block and report. [Hull contact](movement-sync.md#ship-contact) can slow the approaching ship. Only two consenting captains can exchange fire in an optional [practice duel](duels.md). Shots cost ammunition. Hull damage ends with the duel. Boarding other players and deliberately trapping a ship remain outside the design.

## Professions and future expansion

Merchant (trade), explorer (charts/discoveries, and later a server-verified wildlife journal), fisherman (food, from fishing grounds designed in [wildlife §8](wildlife.md#8-fishing-grounds-later)), shipwright (equipment and ships), privateer (NPC enemies and escorts), industrialist (warehouses and production), pirate (NPC cargo raids). Professions can develop through activities instead of fixed classes. Player markets, direct transfers, guilds, trading companies, NPC fleets, cooperative bosses and larger geography follow after the alpha economy and security are stable. See [PvE](pve.md) for a staged feasibility proposal. PvP is not a committed future feature.

## Open design questions

- World scale, travel time and session length; how much sailing should be active vs waypoint-based?
- Ship damage/loss, insurance and rescue; offline behaviour; discovery rewards and visibility of remote prices.
- Character/ship customisation and art pipeline; economy balancing and accessibility (colour-independent labels, readable contrast, reduced motion).
- Monetisation, business model and source/asset licences are undecided. No paid advantage is required for initial design.
