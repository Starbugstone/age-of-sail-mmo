# Game design

## Pillars

1. Trade is gameplay, not just a shop menu. Supply, consumption, transport costs, risk and information create changing routes and opportunities.
2. The ocean is a social space. Players can see ships, names, headings and local chat; ports contain walkable spaces with actual nearby avatars. NPCs are clearly distinguishable from players.
3. Progression unlocks capability: larger cargo holds, range, speed, seaworthiness, crew and equipment permit new routes. No arbitrary level lock is necessary if physical constraints and supplies already explain the challenge.
4. A persistent world does not require continuous simulation. State is advanced using server timestamps as needed.

## Core loop

Check known port prices and stock → plan route and provisions → buy cargo → sail → encounter traffic, weather, NPC pirates or discoveries → dock and sell → gather or craft → improve ship → explore farther. Losing a cargo must be a recoverable setback, not a mandatory real-money purchase. The core loop must work without combat; solo NPC encounters can be added after the economy and presence work.

## Initial geography and scenes

Begin in a compact fictionalised Mediterranean inspired by historical geography. Three walkable ports (provisionally Athens, Alexandria, Genoa), one ocean scene, a resource-gathering area outside one port and eventually one NPC encounter zone. Later add Marseille, Barcelona, Venice, Constantinople, Gibraltar, Atlantic islands, West Africa and Caribbean routes. Exact historical dates, trade goods and port names remain design choices; the alpha economy need not claim historical accuracy. Treat colonial history and cultures thoughtfully when expanding.

World coordinates are separate from rendered scene scale. Ships on the ocean use logical two-dimensional coordinates; port scenes use local coordinates and approved walkable paths. Docks are authoritative transitions between sea and land. Visuals use low-poly stylised models, a readable elevated camera, water shaders and lightweight animations. The browser handles the rendering; the host never renders 3D.

## Alpha content targets (proposed)

- Three ports, five hull types, about twenty commodities, one gathering area. A solo sea-monster or NPC pirate encounter is a stretch goal after the core loop; shared combat is not required.
- Ships differ in hold size, speed, draft/seaworthiness and operating cost. Crew and provisions matter. Use data-driven definitions for content and balance.
- Ports produce, consume and stock different goods. Players see actual shared quotes and the age of last-known remote market intelligence.
- Gold, cargo, ship, progress, location and discovery persist across sessions. Ships disappear from live presence after timeout. Offline autonomous travel is deferred until rules for provisions, risk and recovery are defined.
- One social zone per port and a shared ocean; public proximity text chat, mute/block/report. No player collision, player damage, boarding of other players, griefable physical blocking or real-time PvP.

## Professions and future expansion

Merchant (trade), explorer (charts/discoveries), fisherman (food), shipwright (equipment and ships), privateer (NPC enemies and escorts), industrialist (warehouses and production), pirate (NPC cargo raids). Professions can develop through activities instead of fixed classes. Player markets, direct transfers, guilds, trading companies, NPC fleets, cooperative bosses and larger geography follow after the alpha economy and security are stable. See [PvE](pve.md) for a staged feasibility proposal. PvP is not a committed future feature.

## Open design questions

- World scale, travel time and session length; how much sailing should be active vs waypoint-based?
- Ship damage/loss, insurance and rescue; offline behaviour; discovery rewards and visibility of remote prices.
- Character/ship customisation and art pipeline; economy balancing and accessibility (colour-independent labels, readable contrast, reduced motion).
- Monetisation, business model, title and source/asset licences are undecided. No paid advantage is required for initial design.
