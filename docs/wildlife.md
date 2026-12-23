# Wildlife and points of interest

The [original design](decisions.md) dates from 8 December 2026. Wildlife now defaults to on. The lab includes a [local fishing test](#86-lab-test-2026-12-09) with scheduled feeding bouts. The rate harness measures simulated encounters. Hardware budgets remain tuning defaults.

Wildlife gives a voyage frequent signs of life and occasional sightings worth a detour. The [M0B plan](gameplay-demo.md) calls for [reliable mid-cast reload](gameplay-demo.md#reloading-at-sea-or-during-a-cast). Rendering choices must never change navigation or catch eligibility. Server-verified sightings and shared fish stocks remain separate W9 and W10 work.

## Review gates (Sol, 2026-12-08)

An independent review (GPT 6.2 Sol, read-only, at `9e6fb61`) approved the split between a pure schedule and a renderer, and found these issues. Each must be resolved in this document and in tests before or in the slice named.

| # | Severity | Issue at review | Resolution |
| --- | --- | --- | --- |
| R1 | Blocker | The hash must be specified for exact PHP parity. Multiply-then-mask overflows `PHP_INT_MAX` into a float (key `lab-region/1/52817/cell/0/0/0`: JS `2193319670`, naive PHP `3364361497`); multiply in 16-bit limbs. `intdiv(-1, 600)` is 0 in PHP; use floor division and a non-negative remainder. Specify canonical ASCII keys, stable candidate order and integer draw thresholds, and publish shared test vectors (overflow case, negative UTC, exact boundaries). | W1 · arithmetic and fixtures in §3 |
| R2 | Blocker | Weather changes can split the shared sea: a late joiner or reloader without the earlier snapshot hides a pod others still see, and the start-time rule conflicts with the weather journey. Define whether a change affects pending starts. Carry the bounded weather history needed for replay in the existing sync, use the presence clock estimate, and give wildlife data revisions a server-timed activation boundary. Test late join, reload and clock skew across transitions. | W1 · bounded sync replay in §3 |
| R3 | Blocker | The nearby query is neither bounded nor complete. Cooldowns that depend on earlier *accepted* events can need unbounded history: base them on raw candidates. A group can swim into view from a home cell outside the 49-cell search: index tracks by every cell their eligible sections can reach. Specify the south-west grid origin and half-open boundaries. Test a pod crossing into range, adjacent zone boundaries and lane endpoints. | W1 · source index and raw cooldowns in §3 |
| R4 | Should-fix | The draft placements need baking per species. `coast-west` reaches 27.4 m and `coast-east` 21.7 m, both shallower than the striped dolphin's 30 m minimum. The seal-cave centre is 6.8 m under water, so the haul-out needs a ledge anchor. Scoglio del Passero (`shore-land`) lists the reef/coast shag. Bake eligible lane sections and anchors with clearance over the whole track. Start with bottlenose dolphins on the shelf; striped dolphins and fin whales want deeper water than the lab shelf. | W2 · terrain bake in §3.1 |
| R5 | Should-fix | Separate encounter rates from notice limits. Storms have no eligible occasional or rare species, and rough seas no rare ones, yet W3 targets positive rates everywhere. Independent site and zone schedules can show a seal and a whale within 20 minutes. Measure rates per eligible route and conditions, and report quiet stretches and clusters. Put hard spacing guarantees on notices unless the schedule enforces them. Route notable sounds through the same notice decision as text. | W3 · measured routes and notice limits in §3.2 |
| R6 | Should-fix | The 6/12/20 draw caps need explicit enforcement: use a shared impostor batch and deterministic draw and sample priorities. `heightAt` currently costs about eight phase-atlas lookups in rough water, and `sample()` allocates. Count look-ahead, normals and individual swimmers against one sample budget. Gate the 40/120/240 animal caps on the p95 CPU and GPU frame-time difference with wildlife on and off, in the full lab scene, including the 2 Hz schedule refresh. | W4/W5 · motion budget in §9.2. Renderer and hardware checks remain open. |
| R7 | Should-fix | Journal claims need historical authority. Presence replaces accepted segments on course changes, so keep bounded, indexed accepted-trajectory history, or accept only claims the server can prove. Enforce `(character, species)` uniqueness, not only `(character, event)`. | W9 |
| R8 | Should-fix | Fishing cues must be described as true at the last sync, expire, and cover the advertised species. At haul, recheck stock under locks. Bind each haul to one server-issued cast, consumed in the same commit as stock, hold, ledger and receipt, so different idempotency keys cannot settle one cast twice. | W10 |

## 1. Principles

- **Same sea where it matters.** What, where and when a notable group appears comes from a shared deterministic schedule, so captains who chat about "dolphins off the cape" see the same pod.
- **Local where it doesn't.** Individual wing beats, leaps and the pod that rides your own bow are drawn by your browser alone.
- **Cosmetic until the server checks it.** Wildlife never affects speed, heading, cargo, damage or docking. Anything that counts later (a journal entry, a catch) is verified by the server from its own data.
- **Honest cues.** A sign in the water (birds working, fish breaking) always means what it seems to mean. When fishing arrives, the cue and the catch come from the same schedule and stock.
- **Prefer life over volume.** A few believable species done well beat a long list. Build order follows the ocean and ship look, not the roster.

## 2. Layers and authority

| Layer | Examples | Decided by | Same for every player? | Counts toward anything? |
| --- | --- | --- | --- | --- |
| Ambient (common) | Gulls, shearwaters, terns, shags, mullet, goats, herons | The client: density rules near shores and islets, plus site chances hashed with the schedule key | Presence at a site, yes. Individual animals and their motion are local, and the quality preset changes how many are drawn | Never |
| Cell events (occasional) | Dolphin pods, sunfish, turtle, blue shark, tuna boil, gannets | Pure schedule keyed by region, wildlife revision, seed, 1 km cell and 10-minute UTC window | Yes: species, place, start, end, group size and track | Journal, later, server-verified |
| Site events (occasional or rare) | Monk seal at its cave, Eleonora's falcons over an islet | The same schedule keyed by an authored site | Yes | Journal, later |
| Zone events (rare) | Fin whale, sperm whale | The same schedule keyed by an 8 km zone and a 30-minute block | Yes | Journal, later |
| Viewer flourishes | A pod riding your bow, gulls trailing your ship near port, birds flushing as you pass, flying fish from your bow | The client, from the viewer's own ship | No. Each client decorates its own ship; other clients keep the pod on its shared track | Never |

Every scheduled group has one shared track. A flourish borrows the group for a short time (30–90 s for bow-riding), then returns it to its track. Claims and log lines always use the shared track, never the flourish.

## 3. The schedule

Modelled on the gust schedule in [`gusts.ts`](../frontend/packages/sailing-model/src/gusts.ts) and [wind physics §10](wind-physics.md#10-regional-weather-and-gusts).

- **Pure function.** `wildlifeEvents(data, weather, calendar, serverUtcSec, centre, radiusM)` returns the scheduled groups near a point. It has no mutable PRNG, never reads the wall clock, makes no network call and writes nothing. Random access by UTC gives the same answer as stepping through time.
- **Keys and arithmetic (R1).** Keys join region, revision, seed, layer, source, UTC window number and draw number with ASCII slashes. Region, site and species identifiers use lowercase ASCII letters, digits and internal hyphens. Numeric fields are ordinary signed decimal integers without leading zeroes. Cell and zone sources are non-negative row-major integer indices. Order candidates by ASCII species id and placements by bake order. Draw 0 picks start offset, 1 chance, 2 weighted species, 3 placement, 4 count, 5 duration, 6 direction. Each hashes the entire key independently. The hash is FNV-1a followed by the MurmurHash3 32-bit finaliser, shared with gusts. For unsigned words split each into low and high 16-bit limbs. The low product plus the low 16 bits of the two cross products shifted left 16, masked to 32 bits, is exact on 64-bit PHP. Windows use mathematical floor division (decrement truncating PHP intdiv for a negative remainder). Local seconds are UTC minus window times width. Chances and weights are quantised once in ten-thousandths. A draw succeeds when unsigned hash modulo 10,000 is strictly below the integer threshold. Inclusive integer choices use hash modulo range size.
- **Transitions and revision activation (R2).** Use the presence estimate of server UTC (lab simulation seconds here). Each source draws its proposal with weather at window opening and calendar at the proposed start. A later change may cancel a pending start or end an active group, never introduce one until the next window. The first intervening sea state excluding that species cancels a pre-start proposal, or ends the active group after a 20 s departure. Re-improving weather cannot resurrect it. Visibility at observation scales encounter range. For reloads and late joins, existing sync must include the last weather record effective at or before UTC minus 7,200 s, plus every change since. Records become effective on integer seconds, at most one final state per second (at most 7,201 records). This covers the previous 1,800 s block and two raw cooldown predecessors. Never infer earlier weather from the latest record. Revision activation is a server-published 1,800 s boundary: query the old revision before it, discard its events there and ignore new-revision windows starting earlier. No wall-clock reads.
- **Cooldown and tracks (R3).** At most one proposal per cell or zone in each window; site rolls use a separate source per site species. Suppress a non-common proposal if either of its last two windows proposed the same species, including proposals themselves suppressed by cooldown. No recursive acceptance or unbounded replay. The region grid starts at its south-west corner. Cells include west and south edges and exclude east and north edges. Each placement indexes its source in every cell its track bounding box touches, including both endpoints. Nearby queries visit at most 7 × 7 cells for a radius of at most 3 km, deduplicate sources, evaluate current and previous windows, then filter by actual track position, distance and current visibility. A track keeps the same owner when it crosses a cell or zone edge.
- **Lab.** The lab clock stands in for server UTC. The lab accepts `?wildlife=on|off|fixture`, `?season=`, `?hour=` and `?t=`. Wildlife defaults to on (maintainer, 2026-12-09); `off` remains for comparisons. Fixture mode bypasses the schedule.

The `WildlifeReplaySync` contract holds the bounded weather records, region and current revision, plus one preannounced successor. `prepareWildlifeReplay` validates this payload once, then selects the revision by the caller’s estimate of server UTC.

Shared [parity vectors](../shared/data/wildlife/parity.json) include gusts from the original implementation, hash overflow, UTC boundaries and the lab pod at `?wildlife=on&season=summer&hour=10&t=39600&x=780&z=-290&sea=breeze&paused=1`. Run `php tools/wildlife/check-parity.php` on 64-bit PHP to check the integer arithmetic. The full server journal replay belongs to W9.

### 3.1 Habitat data is baked, not computed twice

A tool (slice W2) reads the region tiles and writes integer JSON beside the authored wildlife file. It contains one habitat per 1 km cell, candidate anchors in whole metres with their whole-metre depth, and lane checks. PHP and TypeScript then read the same integers and never classify floating-point terrain independently.

| Habitat | Baked rule (tuning default) |
| --- | --- |
| Open sea | Water at least 60 m deep and at least 1 km from the coast |
| Coast and shallows | Other water within 1 km of the coast or shallower than 60 m |
| Reef | Charted shallows and rocks away from the main coast, plus a 150 m halo |
| Harbour | Inside a port's harbour polygon (with ports; none in the lab region) |
| Land near the shore | Land 0–300 m high within 800 m of the coast |

Authored **sites** add named places (a seal cave, a shag rock, an islet colony, a goat headland). Authored **lanes** are clear-water paths for travelling groups; a data test samples each lane every 25 m against the species' minimum depth. Draft data: [`shared/data/wildlife/`](../shared/data/wildlife/). Types: [`contracts/src/wildlife.ts`](../frontend/packages/contracts/src/wildlife.ts).

R4 is resolved for the lab shelf. The bake reads signed decimetre terrain, finds a low ledge by water within the seal cave site and a species-specific perch, grazing or wading position at each other site. Scoglio del Passero hosts shearwaters and falcons. Its shag entry moved out of the land roster; the reef sites retain shags. Bottlenose pods travel on coastal sections up to 500 m long. Each 25 m subsegment and its 12 m formation corridor must clear the species minimum at every enclosing terrain-grid vertex, which bounds both terrain triangles between samples. The region explicitly excludes striped dolphins, fin whales and sperm whales; their definitions remain available for deeper regions. The only rare lab sighting is the monk seal at its cave.

### 3.2 Rates (tuning defaults)

| Parameter | Default | Note |
| --- | --- | --- |
| Cell event chance per window | Open sea 0.24, coast 0.31, reef 0.15 | Before condition factors |
| Condition factors | Night ×0.6, rough ×0.38 | Species rules exclude storms |
| Zone event chance | 0.5 per 30-minute block per 8 km zone | Available to deep-water regions with eligible zone tracks |
| Leave fade | 20 s | When a new weather revision excludes the species |
| Sighting radius | Per species (150 m turtle to 3 km whale blow) × min(1, visibility / 5 km) | Matches "a range the weather hides is not drawn" |

Run `node tools/wildlife/rates.mjs` to reproduce the [48-hour route report](provenance/wildlife-rates.json). Each route sails at 3 m/s, sampling every 20 s through two solar days in each of four seasons and four sea states. The harness counts a group at its first encounter. Eligible hours count only samples where the route can see a placement for a species of that tier in those conditions. The report includes both denominators, quiet intervals including the leading and trailing stretches, consecutive encounters less than 20 minutes apart, and the maximum simultaneous visible groups. A visit shorter than the sample interval can be missed.

R5 sets design targets of 2–4 occasional sightings per sailing hour on productive routes and 0.3–0.8 rare sightings per sailing hour on a route serving a rare site when weather allows. No minimum applies where species are ineligible. In the revision 3 summer breeze replay the coastal passage gives 2.02 occasional sightings per sailing hour. The cave approach gives 0.38 rare sightings per sailing hour (0.61 per rare-eligible hour). The outer shelf gives 2.77 occasional sightings per sailing hour and has no rare placements. Every storm row gives 48 quiet hours. Variation remains large: the autumn calm passage is below the occasional target at 1.50 per sailing hour, and winter breeze gives up to five simultaneous groups on that passage. These are replay measurements for these routes, seed and observation interval.

Hard spacing applies to **notices**. `createWildlifeNotices()` supplies one decision for a future HUD line and its accompanying sound. It requires 90 seconds between notices, 600 seconds between occasional notices of the same species and 1,200 seconds between rare notices. Distinct scheduled groups remain visible even when the notice is suppressed.

## 4. Species roster

Plausible for a Mediterranean coast in the age of sail. Group sizes are the scheduled count; the view may draw fewer on lower presets (§9), but log text and the journal use the scheduled count. Weather columns name the allowed sea states.

### Open sea

| Species | Role · tier · layer | Group | Behaviour | Day · sea · season |
| --- | --- | --- | --- | --- |
| Striped dolphin | Point of interest · occasional · cell | 6–25 | Travels along lanes, porpoising and leaping. Rides the bow of the viewer's ship for 30–90 s when it passes within 150 m at 4 kn or more. At night in summer and autumn it shows as luminous streaks (bioluminescence) | Dawn–dusk, and night at the night factor · calm, breeze, rough · all year |
| Fin whale | Point of interest · rare · zone | 1–2 | Slow travel on deep lanes; a blow every 15–25 s visible to 3 km; shallow dives; a breach in one event in five | Dawn, day · calm, breeze · spring, summer |
| Sperm whale | Point of interest · rare · zone | 1–3 | Lies at the surface like a log; angled blow; fluke-up dive. Needs 200 m of water, so it is absent from the 80 m lab shelf and kept for deeper regions | Day · calm, breeze · all year |
| Blue shark | Point of interest · occasional (low weight) · cell | 1 | Weaves along a shared lane or circles a local mark. A thin wake follows the exposed dorsal fin. Dives as the gap to the hull falls below 8 m. Never a hazard (§7) | Day · calm, breeze · summer, autumn |
| Ocean sunfish | Point of interest · occasional · cell | 1–2 | Basks flat at the surface, fin flopping | Day · calm · spring, summer |
| Loggerhead turtle | Point of interest · occasional · cell | 1 | Basks, lifts its head to breathe every 20–40 s, dives when a ship comes within 60 m | Day · calm, breeze · summer |
| Bluefin tuna | Future fishing cue · occasional · cell | 20–80 | A boil: churned water, fish leaping, shearwaters and gulls diving on it, visible from 1.5 km by the birds. Once fishing exists it appears only at fishing grounds (§8) | Dawn, day, dusk · calm, breeze · spring, summer |
| Flying fish | Ambient · common · flourish | 3–12 | Skitter and glide away from the viewer's bow at 3 kn or more | Day · calm, breeze · summer, autumn |
| Scopoli's shearwater | Ambient · common · ambient | 1–6 in flight; rafts of 20–80 | Skims low along the swells, banking; rafts near the islets at dusk; calls at the colony at night (sound only) | Dawn, day, dusk; night calls · calm, breeze, rough · spring–autumn |
| Northern gannet | Point of interest · occasional · cell | 1–6 | Plunge-dives from 10–30 m, white flashes visible from 1.5 km | Day · breeze, rough · winter |

### Coast and shallows

| Species | Role · tier · layer | Group | Behaviour | Day · sea · season |
| --- | --- | --- | --- | --- |
| Yellow-legged gull | Ambient · common · ambient and sites | 2–30 | Soars along cliffs, rafts on calm water, perches on rocks and roofs. Trails a ship within 1.5 km of a port or behind fishing boats | Dawn, day, dusk · calm, breeze, rough · all year |
| Bottlenose dolphin | Point of interest · occasional · cell | 2–8 | Slow travel along the coast, feeding with tail slaps; bow-rides less readily (within 80 m) | Dawn–dusk, and night at the night factor · calm, breeze · all year |
| Common tern | Ambient · common · ambient | 1–6 | Hovers and plunges over the shallows | Day · calm, breeze · spring, summer |
| Grey mullet | Ambient (fishing cue later) · common · ambient | 10–40 | Dark shapes in clear calm shallows (Medium and High); single fish jump | Day · calm · all year |
| Mediterranean monk seal | Point of interest · rare · site | 1 | Hauls out on the ledge of its sea cave, lifts its head, slides into the water and swims along the cliff | Dawn, day, dusk · calm, breeze · all year |

### Reef

| Species | Role · tier · layer | Group | Behaviour | Day · sea · season |
| --- | --- | --- | --- | --- |
| Mediterranean shag | Ambient · common · sites | 2–12 | Perches on rocks with wings spread to dry; dives nearby; flies low in a line | Dawn, day, dusk · calm, breeze, rough · all year |
| Reef fish (damselfish, bream) | Ambient (fishing cue later) · common · ambient | Shoal | A dark blue shimmer over rock in clear calm water (Medium and High) | Day · calm, breeze · spring–autumn |
| Yellow-legged gull | As above, on the rocks | | | |

### Harbour (with ports; none in the lab region)

Yellow-legged gulls on roofs, bollards and mastheads; rock doves on roofs and quays (ambient, 5–30, never in storms); grey mullet under the quays. Cats, dogs and mules belong to the port scene and character pipeline, not to this system.

### Land near the shore

| Species | Role · tier · layer | Group | Behaviour | Day · sea · season |
| --- | --- | --- | --- | --- |
| Goat | Ambient · common · sites and land anchors | 5–20 | Grazes steep headlands (slope up to 1.2) and drifts at most 100 m an hour. Bells are audible within 150 m. In a storm the herd stands still in the lee | Dawn, day, dusk · all sea states · all year |
| Sheep | Ambient · common · land anchors | 15–40 | Gentler slopes near beaches; slow drift; bells | Day · calm, breeze, rough · all year |
| Grey heron and little egret | Ambient · common · sites | 1–3 | Stands or stalks at the water's edge (0.5 m below to 1.5 m above sea level); flushes and flies off low when a ship comes within 80 m | Dawn, day, dusk · calm, breeze · all year |
| Eleonora's falcon | Point of interest · occasional · site | 3–10 | Hunts high over islet cliffs and stoops | Day, dusk · calm, breeze · summer, autumn |
| Swift | Ambient · common · ambient | 10–40 | Screaming parties racing along cliffs (impostors only) | Day, dusk · calm, breeze · spring, summer |

### Night set and sound-only cues

| Cue | When and where | How it shows |
| --- | --- | --- |
| Shearwater colony calls | Spring–summer nights within 1.5 km of the islets | Sound and one log line per night ("Shearwaters calling from Sorella Grigia") |
| Luminous dolphins | Striped or bottlenose pods at night, summer and autumn | Glowing streaks on Medium and High; a faint particle trail on Low |
| Roosting gulls | Night near shore | Still birds on rocks and calm water; no calls |
| Scops owl | Summer nights within 600 m of land | Sound only |
| Cicadas | Summer days within 600 m of land | Sound only (a loop) |

Later candidates, not in the first roster: common and Risso's dolphins, pilot whales, swordfish leaping, storm petrels, Audouin's gull, mauve stinger jellyfish glowing at night, kestrels, bats at dusk.

## 5. Weather, time and season

- **Storm:** every bird leaves or shelters ashore; no dolphins, whales, turtles, sunfish, sharks or tuna. Land animals stay still in the lee.
- **Rough:** cell events at the rough factor; no basking species; gannets and shearwaters still fly.
- **Calm:** basking species and fish visible in clear shallows. This is the best weather for looking.
- **Visibility** shortens every sighting radius; a group the weather hides is not drawn and not logged.
- **Day phase** from local solar hours (the convention in `EnvironmentState`): dawn 5–7, day 7–18, dusk 18–20, night 20–5.
- **Season** is an input. The game follows the real calendar (decided 2026-12-16): the Mediterranean game takes the season from the UTC month (`seasonAt` in `medWildlife.ts`). The lab uses `?season=` with summer as the default.

## 6. Noticing, rarity and the journal

| Tier | Expected per hour of sailing | Sight | Sound | Log text |
| --- | --- | --- | --- | --- |
| Common | Always present when conditions allow | Yes | Ambient (gulls, bells, cicadas) | No |
| Occasional | 2–4 | Yes | Positional one-shot (splash, plunge) | Yes |
| Rare | 0.3–0.8 on an eligible route | Yes | Positional one-shot (blow) | Yes |

- **Log text** is optional and on by default. It is a short line in the HUD log with the bearing in words and degrees ("Dolphins off the starboard bow, 040°"), announced politely to screen readers. At most one line every 90 s, and the same species at most once in 10 minutes unless rare. The cooldowns limit notices only; they never hide a scheduled group, so clients stay in agreement.
- **The camera never moves for wildlife.** No cut-scene, auto-turn or zoom.
- **Chart.** Live groups never appear on the chart or minimap: the chart is a navigation document, not a radar, and a live map would invite farming. Named sites may become chart places (kind `landmark` or `reef`). Once the journal exists, a captain's own sightings are drawn on their chart afterwards as small ink glyphs with text labels.
- **What counts.** Rendered animals are cosmetic. The lab uses the underlying schedule for the fishing bonus. Later, a **captain's journal** records first sightings per species with date, place and weather: a collection for explorers, with no gold, XP or items. The server verifies each entry:
  1. The client sends a claim with the event key, wildlife revision and observed UTC time, folded into the proposed `/presence/sync` (at most three claims per sync).
  2. The server rejects a different revision, a time in the future or more than 15 minutes old, or a time outside the event.
  3. The server recomputes the event with its own port of the schedule and evaluates the ship's accepted trajectory at the observed time. The ship must be within the sighting radius, scaled by the visibility of that time's snapshot, plus 50 m tolerance.
  4. A unique key on (character, event key) makes retries idempotent. A failed claim changes nothing. There is no whole-world query and no write on reads.

## 7. Sharks, hazards and PvE

Sharks are ambient points of interest only. They never damage a ship, take crew or cargo, or start an encounter. There is no swimming or man-overboard mechanic for them to threaten. This matches [PvE](pve.md): hazards and combat are server-resolved encounters, and sea monsters belong there as supernatural exceptions. Wildlife never creates, modifies or hints at an encounter. No animal collides with or slows a ship: dolphins dodge the hull cosmetically and ships pass through birds on the water. Players can never hunt, harm or capture wildlife; fishing (§8) targets fish only. No PvP is involved. Nothing needs two players at once: two captains near the same pod both see it, and each may log it.

## 8. Fishing grounds (later)

Not built now. Design them after the M3 economy is stable, with a separate review. These decisions keep the room.

### 8.1 Data

A fishing ground is region data beside the wildlife sites: id, kind, habitat, centre and radius (or a lane), catch rules (commodity, seasons, day phases, weight), stock capacity and regeneration in integer units, cue species with the abundance band at which each shows, and whether it is charted from the start. Kinds: `shoal` (open-water nets or lines cued by birds and boils), `reef` (lines and pots over rock), `lamp` (night fishing with a lamp for sardine and anchovy), `trolling-lane` (lines trailed while sailing a lane, the one kind played under way). A historical tuna trap (tonnara) is a port's production facility feeding its market, not a player ground. Draft type: `FishingGroundDefinition` in [`contracts/src/wildlife.ts`](../frontend/packages/contracts/src/wildlife.ts).

### 8.2 Honest cues

- A ground's cue (birds working the water, fish breaking the surface) is a site event keyed by the ground id, so its feeding bouts come from the same schedule for everyone.
- The server publishes a small **abundance band** per ground (0–3: below 10%, 40%, 75% of capacity, or above) for grounds within the interest radius, inside the existing sync. It changes only when catches or regeneration cross a band, so it adds no polling.
- The client shows the cue only when the schedule has a feeding bout and the band reaches the cue's threshold. A depleted ground shows no birds.
- Catches during a feeding bout yield more (×1.5 default), computed by the server from the same schedule. Reading the sea pays.
- Once fishing ships, a fishing-cue species (tuna boils, birds working) never appears where nobody can fish.

### 8.3 Stock and catches

- Each (ground, catch) has a server row like a market row: integer stock, capacity, regeneration, fractional carry, last materialised UTC and version. It is advanced by elapsed time on read or write, with no cron tick ([economy](economy.md#advance-by-elapsed-time)).
- Fishing is a timed pair of commands, `cast` and `haul`, each idempotent (key per actor and action, bound to the request hash). The haul evaluates the accepted trajectory over the interval: inside the ground the whole time, hove-to for nets or on the lane for trolling. A cast left unhauled expires with no catch after the maximum duration plus grace.
- In one short transaction: lock player rows, then ground rows, in the same global order as trades. Materialise the stock to server time and compute an integer catch: the smallest of stock, hold space and gear rate × minutes × bout multiplier × a server-side hash variation keyed by (ground, character, action id). Update stock, hold, ledger and receipt, then commit. A retry returns the same receipt; a failure changes nothing.
- Stock is a shared commons per ground with a per-character cooldown per ground. Regeneration caps what any number of players can take.

### 8.4 Fish in the economy

Fish are ordinary commodities in port markets with integer prices. A catch is a ledgered source (`fishing:<ground>`), bounded by regeneration; selling lowers the port's price along the normal curve, so floods limit themselves. Fresh fish spoil in the hold over hours (a sink). Salted fish need salt and port crafting and keep. Tuna is seasonal and valuable; sardine and anchovy come from lamp grounds and are salted in barrels. Fish may later feed crew and reduce provisions. Fishing suits new captains: it costs time and gear, not capital. Pointer in [economy](economy.md#fish-and-fishing-later).

### 8.5 Open fishing questions

See questions 3–8 in §12.

### 8.6 Lab test (2026-12-09)

The ocean lab now has a lab-only fishing test. It has no server, stock, band or spoilage, so §8.2–8.4 still describe the real design. There are two charted grounds in [`fishing-grounds.json`](../shared/data/economy/fishing-grounds.json): the Banco dei Tonni shoal on the bluefin-tuna open-water anchor, and the Secca dei Franti reef off the cape. A captain hoves to (under 1 kn) or anchors inside a ground, casts the nets, and hauls after 60–120 s of game time. The catch is rate × time × 1.5 when the shared schedule has a `bluefin-tuna` event at the ground, × a hash variation of 0.8–1.2 keyed by (ground, character, cast). The hold caps it, and a 300 s cooldown follows. The cue is drawn: during a scheduled bout the Banco shows the tuna boil (§9.8), and the HUD line reads "birds working, tuna breaking". Both grounds also show their fish in the water at all times (§9.9): tuna shadows on the Banco, reef-fish schools over the Secca. Those fish are scenery; the catch does not read them. Once cast, the ship's net carries corks on the sampled waves. Fish flashes grow more frequent as it fills and during bouts. Hauling lifts a pocket of fish sized to the settled receipt. Making way or leaving the ground trails and clears the fouled gear. [Decision 2026-12-09](decisions.md#2026-12-09--lab-test-of-buying-selling-and-fishing).

**Honest cue in the lab.** A fishing-cue species is drawn only inside a ground that lists it, and only while the question the catch asks (`feedingBout` for that ground at that time) says yes. Tuna that the schedule has feeding at an open-sea anchor with no ground are not drawn. The lab has no stock, so there is no abundance band to gate on. Day phase, season and sea state come through the schedule as for every other species. The rule is `honestCues` in [`fishingCues.ts`](../frontend/apps/ocean-lab/src/fishingCues.ts).

## 9. Rendering, sound and accessibility

### 9.1 Packages

- `@aos/wildlife` (`frontend/packages/wildlife`): pure schedule, data loading and validation, rate harness. No Babylon, DOM or Vue, linted like `@aos/sailing-model`, and the source for the PHP port.
- `@aos/wildlife-view` (`frontend/packages/wildlife-view`): Babylon instancing, LOD, animation, wave sampling. It receives `WildlifeEvent[]` through `@aos/contracts`. Packages may depend only on contracts, so the app composes the two (as it does the sailing model and ships). The renderer seam `WildlifeSystem extends LabSystem` goes into `contracts/src/runtime.ts` in slice W4.
- Data: `shared/data/wildlife/species.json`, `shared/data/wildlife/<region>.json`, and the baked `<region>-habitats.json` from W2.

### 9.2 Budgets per preset (tuning defaults, to validate by profiling)

| | Low | Medium | High |
| --- | --- | --- | --- |
| Animals drawn at once | 40 | 120 | 240 |
| Wildlife draw calls | ≤ 6 | ≤ 12 | ≤ 20 |
| Full mesh (LOD0) to | Birds 40 m, swimmers 120 m | 80 m, 250 m | 120 m, 400 m |
| Simplified mesh (LOD1) to | None (impostors) | 300 m, 600 m | 500 m, 1 km |
| Impostors and particles to | 800 m; whale blow 3 km | 1.5 km; 3 km | 2.5 km; 3 km |
| CPU wave samples per frame | 16 | 48 | 96 |
| Wildlife CPU per frame | ≤ 0.3 ms | ≤ 0.6 ms | ≤ 1.0 ms |
| Blue shark and dolphin just below the surface | Procedural mesh | Painted near mesh | Painted near mesh |
| Land animals (goats) | Impostors only | Simplified through 160 m, then impostors | Full through 80 m, simplified through 320 m, then impostors |

- **Instancing.** One thin-instance batch per species, LOD and material (as the world's vegetation does), so draw calls do not grow with animal count. Shared painterly albedo atlas (1024², PNG until KTX2 can be hosted; §9.7) and an impostor flipbook atlas. Triangle caps per LOD0: bird 300, dolphin 800, goat 600, whale 2 500; LOD1 about a third. Within 60 m on Medium and High a Blender-built close model replaces LOD0 (§9.7): bird 1 500, heron 2 000, dolphin, seal and goat 3 000, whale 8 000.
- **Animation.** Procedural vertex animation in the shader from per-instance phase, rate and amplitude: wing flap blended with glide, body undulation for fish, dolphins and sharks, two-pose blends for walking. No skeletons at sea; WebGL 2 does not instance them cheaply. Baked vertex-animation textures only where review shows procedural motion fails (whale breach, goat walk). Flocks use precomputed formation offsets plus noise, not boids.
- **Dolphins.** Each rider samples its own wave. When the allowance runs out, motion omits the remaining riders. From a depth of 0.62 m the dolphin takes a 1.52 s stroke every 4.4–5.6 s. The centre crests 0.57–0.93 m above its wave (0.10 m under reduced motion). Pitch follows vertical speed. Roll and height change between leaps. Pairs spread along either side of the bow according to the ship’s beam.
- **Sharks.** The blue shark follows the wave slope. Only the exposed fin raises a wake. When the gap between the animal and the hull falls below 8 m, it starts to dive. The renderer shows the moving shark or dolphin through the top 0.65 m of sea with a bounded depth offset, using the existing wave sample. The effect fades with depth, viewing angle and distance. It costs no second water pass and does not provide an underwater camera.
- **Whales.** Body, tail and spray follow the same pitch and arch. The sperm whale sounds head first. As the flukes enter, the renderer traces the animal’s track back to the crossing. The last foam stays there for up to 2.8 s as the animal swims on. Nearby wash uses the existing surface sample allowance. Other swimmers may reuse the group-centre height at a distance.
- **Birds.** Skimming birds clear the local surface and the crest six metres ahead by at least 0.8 m. Nearby floating birds use two extra queries for pitch and roll when the budget permits.
- **Motion budget (R6).** Motion reuses one pose batch per species. On a schedule refresh it orders groups by tier (rare first), then distance, then canonical key. Local flocks and bow fish run last. Daytime shearwaters fly in files of up to six. A follower reuses the preceding bird’s sample exactly six metres ahead. Large groups raft by their islet at dusk. Colony calls are sound-only at night. Group-centre heights, individual swimmers, bird look-ahead and floating-bird normals all debit motion’s 13/40/80 height queries. The combined 16/48/96 budget reserves 3/8/16 queries for renderer surface effects. Once exhausted, other swimmers in an admitted group reuse its centre height and birds requiring a fresh surface sample stop. The bow ride lasts 30–90 s with an eased approach and return. `wildlifePosition` always returns the canonical track, including during a local flourish. Draw-call enforcement belongs to the renderer. The animal limits remain provisional until paired full-scene hardware profiles include the 2 Hz refresh.
- **Ground and water contact.** Motion samples terrain beneath each goat, wading heron, hauled-out seal and perched shag. A floating bird uses the wave height. `PoseBatch.restSurface[slot]` records `floating` or `perched` for that bird and `none` for other poses. Meshes and impostors use this contact height as the reference for each model’s feet or belly. These per-view fields and the dolphin stroke affect display only. The PHP parity fixture still describes the scheduled event and its canonical track. It contains no visual pose fields.
- **Light at dusk and night.** The lab's one key light is the sun by day and the moon by night, and it keeps its strength while below the horizon (at 19:36 it is a moon 21° down). Nothing casts a shadow, so level ground and the sea stay dark only because they face up. An animal's flanks and belly face the horizon, and the fill that lets light wrap under a bird turns them further towards it. The renderer therefore fades the key light on animals as it sets: full above a height of 0.04 of the unit vector towards it, none below −0.08 (`render/lighting.ts`, tuning defaults). One shared uniform and one fragment line; the sky light and the daytime look are unchanged. Slopes and hulls that face a set key light are still lit by it: that belongs to the sky's light setup, not to wildlife.
- **No per-frame allocation.** Pooled instance buffers and particles. Schedule queries run at 2 Hz. Visual quality never changes the schedule, only what is drawn.

**Lab measurements, 2026-12-08.** On Node 24.19.0, 10,000 coastal queries at half-second intervals after 2,000 warm-up queries took 0.228 ms median and 0.329 ms p95. The run started at UTC 39,600 and used summer, breeze and the position in the parity fixture.

These historical motion timings predate the renderer sample reservation and the wave sampler update. The Docker Chromium probe used SwiftShader with other journeys running. It drove the actual lab `heightAt` and `WorldQuery` under rough seas. The timings below are CPU elapsed milliseconds per update, reported as the p95 of 50 batches of 20 updates. The pod case uses four bottlenose dolphins plus six ambient gulls. The saturation case supplies eighteen flocks to exhaust the preset’s sample allowance.

| Probe | Low | Medium | High |
| --- | ---: | ---: | ---: |
| Pod and gulls, 10 samples | 3.58 | 2.76 | 3.20 |
| Saturated samples per frame | 16 | 48 | 96 |
| Animals posed in saturation | 13 | 41 | 82 |
| Saturated CPU cost, ms | 10.50 | 12.67 | 13.01 |

To isolate the sampler, a second Medium run alternated the real rough-water sampler and a constant-height substitute at identical positions. Both produced 41 poses from 48 samples per update. The 70 measured batches per sampler gave median/p95 values of 5.08/14.70 ms with real waves and 0.02/0.51 ms with constant height. Wave sampling dominates this stress case. These measurements exclude the renderer and give no GPU timing. The full-scene hardware budget remains open.

### 9.3 Reduced motion

The camera never moves for wildlife. With reduced motion, a whale breach becomes a blow and a fluke dive, splashes are smaller, dolphin leap arcs are lower, flocks are halved and kept beyond 15 m of the camera, and swift parties are off. Log lines and sounds stay, so nothing is lost.

### 9.4 Sound

Recorded CC0 or licensed one-shots through the `@aos/audio` scheduler and effects bus: dolphin splash and breath, whale blow, gannet plunge, shearwater colony calls, goat and sheep bells, scops owl, and a cicada loop. The existing gulls stay. Wildlife has a pool of four voices, panned by bearing and attenuated by distance; an event is skipped, not cut, when the pool is busy. Every sound that marks an occasional or rare event also has a log line, so no information is sound-only. Every file is recorded in [audio provenance](provenance/audio.md).

Built so far: gull calls (§9.10), the [tuna boil](#98-the-tuna-boil), and the breath of whales and dolphins. The renderer reports each spout as it is first drawn (`WildlifeView.breath`), so the ear and the eye agree. A whale carries 1,100 m and a dolphin 110 m, both quieter with the square of nearness. The same animal is heard once per spout and two breaths stay 0.3 s apart. The breath is filtered noise; no recording is used.

### 9.5 Accessibility

Log lines name the species and bearing in text, with no colour coding. Journal and chart glyphs carry text labels and keyboard focus. Help has a "Wildlife notes" toggle. Night and storm keep animals as dark silhouettes, never as glowing markers (except real bioluminescence).

### 9.6 Art direction

Animals are part of the painting, not its subject. They are true to scale (a gull's wingspan is 1.4 m, a dolphin 2.2 m long, a fin whale 20 m) and never enlarged for readability. Motion, splashes and birds against the sky make them readable. Use muted natural colours, the same fog, light and aerial perspective as the world props, believable silhouettes, period-plausible domestic animals (belled goats, no modern tags), and no cartoon faces or human poses. Models are original Blender work in `assets/blender/wildlife/`. References are the team's own photographs or public-domain natural-history plates, used for reference and never traced. Each asset is recorded in a new `docs/provenance/wildlife.md` with author, tool, references and licence. No copied commercial assets or styles.

### 9.7 Asset contract for Blender wildlife models

The close-up models are scripted Blender work in `assets/blender/wildlife/`, exported as glb with one shared painted atlas, as the ships are. This section is the contract between that build and the renderer in `frontend/packages/wildlife-view/src/render/`. All numbers are tuning defaults.

The renderer draws each species as thin instances and blends poses per instance in the vertex shader. So everything an animal needs is per-vertex data in one mesh. There are no skeletons, no glTF animations and no morph-target playback at run time. The loader reads the file's shape keys once and turns them into vertex attributes.

**Files**

- The build writes one `frontend/apps/ocean-lab/public/assets/wildlife/<species-id>.glb` per species and one shared `wildlife.png` beside them.
- Species ids are the ones in `shared/data/wildlife/species.json`: `yellow-legged-gull`, `scopolis-shearwater`, `mediterranean-shag`, `grey-heron`, `bottlenose-dolphin`, `monk-seal`, `fin-whale`, `goat`, `striped-dolphin`, `blue-shark`, `sperm-whale`.
- Until a file arrives, and if it fails to load or breaks this contract, the renderer keeps its procedural mesh for that species.
- A glb is binary glTF 2.0 with one buffer. No Draco, meshopt or quantization extensions, no skins, no animations, no cameras or lights. Materials and embedded images are ignored, so embed none.

**Units, axes and scale**

- Metres, life size, scale 1, all transforms applied. Every mesh and joint node sits at the scene root with no rotation and no scale.
- In the glb: +Y is up, +Z is forward (bill, beak, muzzle) and +X is the animal's left. In Blender that is Z up, facing −Y, left on +X, exported with "+Y Up".
- The loader mirrors X into the renderer's left-handed frame, so left stays left. A fin whale's pale right lower jaw can be painted on the right.

| Species | Length, nose to tail tip | Other | Bound |
| --- | --- | --- | --- |
| Yellow-legged gull | 0.58 m | wingspan 1.40 m | 0.80 m |
| Scopoli's shearwater | 0.50 m | wingspan 1.18 m | 0.70 m |
| Mediterranean shag | 0.72 m | wingspan 1.00 m | 0.65 m |
| Grey heron | | wingspan 1.85 m, 0.90 m tall standing | 1.05 m |
| Bottlenose dolphin | 2.22 m | | 1.25 m |
| Mediterranean monk seal | 2.42 m | | 1.35 m |
| Fin whale | 20.1 m | | 10.5 m |
| Striped dolphin | 2.2 m | | 1.25 m |
| Blue shark | 3.0 m | | 1.70 m |
| Sperm whale | 15.1 m | | 8.60 m |
| Goat | 1.17 m | 0.70 m at the shoulder | 1.30 m |

Sizes are held within 3%. The bound is a radius: every vertex of every pose lies within that distance of the origin. The renderer culls and sizes impostor cards by it. Each `POSITION` accessor also carries its `min` and `max`, as glTF requires.

The table gives file dimensions. For encounters at sea [pelagic.ts](../frontend/packages/wildlife-view/src/pelagic.ts) sets the nominal lengths of large adults. The striped dolphin is 2.5 m, the blue shark 3.58 m, the sperm whale 19.2 m and the fin whale 23 m. The existing per-animal variation of ±6% applies at every level of detail. Hull clearance uses the largest possible individual. Camera distance never changes body size.

**Origin**

The origin is the point motion places. It depends on the pose, and each pose is modelled around its own:

| Pose | Origin |
| --- | --- |
| Flying (base pose of every bird) | Centre of mass: on the midline, at mid-height of the trunk, between the wing roots |
| Swimming (base pose of dolphins, seals, sharks and whales) | On the midline, on the body's long axis, halfway between the nose and the tail tip |
| Floating (`rest` of the gull, shearwater and shag) | On the water: y = 0 is the waterline, and x = z = 0 is under the middle of the body |
| Standing, walking, perched or hauled out (the goat's base pose, `rest` of the heron and the seal, `perch` of the shag) | On the ground: y = 0 is the ground, and x = z = 0 is midway between the feet, or under the middle of the belly for the seal |

In a pose on the ground nothing is below y = 0, and the feet, the shag's tail tip or the seal's belly touch it.

**Levels of detail**

Each level is one mesh object named `<species-id>.<level>`, with one primitive: `yellow-legged-gull.lod0c`, `yellow-legged-gull.lod0`, `yellow-legged-gull.lod1`, and so on for each species.

| Level | Name | Needed | Used |
| --- | --- | --- | --- |
| Close | `lod0c` | Yes | Swimmers within 90 m on Medium or 120 m on High, birds within 60 m on both, land animals within 60 m on High. Low has no close level |
| Full | `lod0` | Optional | Out to the full-mesh distance in §9.2 |
| Simplified | `lod1` | Optional | Out to the simplified distance in §9.2 |
| Impostor | none | No | The renderer repaints its impostor atlas from `lod0c` |

The near band is a tuning default (`CLOSE_RANGE_M` in `render/budget.ts`); widen it only on measured cost. A close model is one more batch for its species, so it counts against the draw-call cap like any other: when a scene is over the cap, the batches whose nearest animal is farthest become impostors first, and the close models, being nearest, are kept.

Where an optional level is missing, the procedural mesh of that level stays. A full and a simplified level made by the same script keep the shape and colour from changing as an animal crosses a distance band, so they are wanted, but they can follow the close level.

| Triangle cap | `lod0c` | `lod0` | `lod1` |
| --- | --- | --- | --- |
| Gull, shearwater, shag | 1,500 | 300 | 100 |
| Grey heron | 2,000 | 300 | 100 |
| Both dolphins and the blue shark | 3,000 | 800 | 270 |
| Monk seal | 3,000 | 800 | 270 |
| Goat | 3,000 | 600 | 200 |
| Fin and sperm whales | 8,000 | 2,500 | 830 |

A level has no more vertices in the file than triangles, so keep UV seams and hard edges few. Every level of a species has the same poses, weights and joints. The draw-call caps stay at 6, 12 and 20: the renderer's draw plan decides which levels are drawn.

**Vertex data**

| Attribute | Type | Meaning |
| --- | --- | --- |
| `POSITION`, `NORMAL` | float vec3 | The base pose |
| `TEXCOORD_0` | float vec2 | Into `wildlife.png`, in glTF's convention |
| `_WILD_WING` | float, 0 to 1 | Birds: 1 on a wing, 0 on the body. A blend across the shoulder is allowed |
| `_WILD_TIP` | float, 0 to 1 | Birds: 0 inside the wrist, 1 on the hand. Swimmers: 0 on the tail stock, 1 on the flukes or hind flippers |
| `_WILD_LEG` | float, 0 to 1 | Heron and goat: 0 on the body, and on a leg the fraction of the way from the hip down to the sole |
| `_WILD_HEAD` | float, 0 to 1 | Goat: 1 on the head, graded down the neck to 0 at the shoulders |

- The four weights are four separate custom float attributes on the point domain, exported with the exporter's "Attributes" option. One that is missing counts as 0. They are not packed in the file: the loader packs them, with the joints, into the shader's one `wildAnim` vector.
- Indices are 16-bit. There is no `COLOR_0`, tangent, second UV set or skin.

**Poses**

The cycles are procedural and need no shape keys. The shader beats the wings about the shoulder and the wrist, runs a wave down a swimmer's body, pitches the flukes, arches a leap, and swings and fits the legs. It uses the weights and joints for that. A held pose is a shape key:

| Species | Base pose (Basis) | `rest` | `perch` |
| --- | --- | --- | --- |
| Gull, shearwater | Gliding, wings spread | Floating, wings folded | none |
| Mediterranean shag | Flying, neck out | Floating low, wings folded, neck up | Upright on a rock: S-neck, wings half open and hanging, tail on the rock |
| Grey heron | Flying, neck drawn back, legs trailing | Standing, neck raised | none |
| Bottlenose dolphin, fin whale | Swimming, body straight | none | none |
| Monk seal | Swimming, body straight | Hauled out on its belly, head raised, fore flippers spread | none |
| Goat | Standing square | Grazing, muzzle at the ground | none |

- Shape keys are relative to Basis, named exactly `rest` and `perch`, and exported with their normals ("Shape Key Normals" on, tangents off). Sparse accessors are read.
- Order: Basis, then `rest`, then `perch`. In the glb that makes `rest` morph target 0 and `perch` morph target 1, on every level, and the mesh's `extras.targetNames` lists them in that order. The loader finds a pose by name and rejects a file whose order differs.
- Every shape key is exported at value 0.
- Each pose brings its own normals this way, so an animal is lit as it is posed.
- Two keys are the limit for now. WebGL 2 guarantees 16 vertex attributes, and the base pose, the UV, the weights, two poses with normals and the instance data use 13. A third key fits if a species needs one. A fourth does not.
- What the procedural cycles need from the base pose:
  - Birds: wings straight out along X and near level, so that turning them about a fore-and-aft axis through the shoulder is the beat.
  - Swimmers: the spine straight along Z, with an edge loop at least every 6% of the length aft of mid-body.
  - Goat and heron (standing): legs plumb under the hips, with an edge loop at the hip.

**Joints**

A joint is an empty at the scene root named `<species-id>.joint.<name>`, with a translation only. Left and right mirror each other, so give the left one (x > 0) where there is a pair.

| Species | Joints |
| --- | --- |
| Every bird | `shoulder`, `wrist`: the left wing's, in the base pose |
| Dolphin, seal, whale | `fluke`: where the flukes or hind flippers hinge on the tail stock |
| Blue shark | `fluke` marks the tail stock. The upright tail follows the lateral wave with zero fluke pitch. |
| Fin and sperm whales | `blowhole` |
| Goat | `hip.fl`, `hip.fr`, `hip.hl`, `hip.hr`: the top of each leg, fore and hind, left and right |

**Atlas**

- `wildlife.png`: 1024 × 1024, 8-bit sRGB, RGB, shared by every species and level. Paint at 2048 × 2048 and ship the half-size copy. A larger or compressed copy can replace it later without touching a model, because UVs do not change.
- Each species has one rectangle, and every level of it unwraps inside that rectangle. Pixels at 1024 × 1024, origin at the top left, as x, y, width, height:

| Species | Rectangle |
| --- | --- |
| Fin whale | 0, 0, 1024, 160 |
| Bottlenose dolphin | 0, 160, 384, 192 |
| Mediterranean monk seal | 384, 160, 384, 192 |
| Goat | 768, 160, 256, 192 |
| Yellow-legged gull | 0, 352, 256, 192 |
| Scopoli's shearwater | 256, 352, 256, 192 |
| Mediterranean shag | 512, 352, 256, 192 |
| Grey heron | 768, 352, 256, 192 |
| Reserved for bluefin tuna | 0, 544, 384, 192 |
| Striped dolphin | 384, 544, 320, 192 |
| Blue shark | 704, 544, 320, 192 |
| Sperm whale | 0, 736, 1024, 288 |

- How the islands lie inside a rectangle is the modeller's choice. That gives a gull about 5 mm a texel and the whale about 2 cm, against 13 mm a pixel for an animal 15 m from the lab camera.
- Colour is the animal’s albedo. At midday the lab’s sun and sky can light an upward-facing surface to about 2.3 times its painted value. The renderer applies the shared atlas at unit gain and uses the species’ native wet sheen. Keep cast shadows and sunlight out of the paint. Brushwork follows the ships’ atlas; soft occlusion can describe the joins beneath wings and between legs.
- Opaque only: no alpha cut-outs. Leave a 4-pixel gutter of edge colour around every island for the mipmaps.
- KTX2 is not available yet. The repository has no encoder, and Babylon fetches its KTX2 decoder from a CDN by default, which shared hosting rules out until the decoder is hosted with the game. It is a later swap that changes no UV.

**Loading**

- The lab asks for `wildlife.png` and then one glb per species listed in `SHIPPED_SPECIES` (`render/assetLoader.ts`), in the background. Nothing waits for them, and a preset with no near band asks for nothing until the preset changes to one that has.
- A file that arrives only joins a queue. A drawn frame takes one step from it: the atlas texture; then for each species one frame to read and check its file and one to make its material and meshes and repaint its impostor cells; then one upload of the impostor cards for all of them. Eighteen frames for the eight species, however many files arrive at once.
- `?wildlifeModels=off` keeps the procedural meshes, to compare the two in the lab.
- `inspect().wildlife` reports `close` (animals drawn with a close model in the last frame), `assets` (species loaded), `assetErrors` (one reason per refused file) and `assetState` (`none`, `loading` or `ready`) and `adoption` (steps taken, the longest with its name and their sum in milliseconds, and the longest and the sum of the reading steps among them).

**Checks**

The loader validates each file against this section and falls back to the procedural mesh on any failure. A unit test reads every shipped glb in Node and checks sizes, triangle caps, attributes, pose names, joints, that the grounded poses touch y = 0, that UVs are inside the atlas and that normals are unit length. Provenance for each model goes in [docs/provenance/wildlife.md](provenance/wildlife.md), as text.

### 9.8 The tuna boil

Cosmetic and client-side. The boil is a pure function of the scheduled event and the clock ([`boil.ts`](../frontend/packages/wildlife-view/src/boil.ts)), so two tabs draw the same boil and a paused or stepped lab shows the same frame. All numbers are tuning defaults.

- **Where.** The patch is 13–22 m in radius for a shoal of 20–80. Its centre wanders within 35 m of the event's position at under half a metre a second. It gathers over the first 8 s of the bout and breaks up over the last 8 s.
- **Churned water.** Motion reports the patch; the app hands it to `OceanSystem.setChurn`, which stamps a ragged cluster of foam into the wake mask the water shader already reads. The foam follows every crest and costs no draw call and no geometry. The mask covers 720 m around the ship: farther off the boil reads by its birds.
- **Fish.** Only fish that are breaking the surface are posed: a quarter of the shoal at most may break at once, each on its own 2.4–4.8 s period, for 1.3 s. Six breaks in ten are leaps (0.95 m high, 3.2 m long, nose along the path); the rest are slashes along the surface with the fish on its side. The model is a procedural 2 m bluefin (`BLUEFIN` in `swimmers.ts`) with the usual two levels and an impostor cell; a Blender close model can replace it under §9.7.
- **Birds.** Shearwaters and gulls, three to two, 6–23 by shoal size and preset. Each wheels round the patch at its own radius. Rather more than half work low, 3–10 m up; on its own 10–20 s period such a bird closes on the fish, plunges, sits 1.4 s on the water and climbs back out. The rest tower over them up to 32 m and never drop: from a deck they show against the sky, which is what a lookout sees first. While the boil gathers or breaks up the birds stand off higher and wider and do not drop.
- **Splashes.** A leap throws water where the fish leaves and where it re-enters, a slash tears a low sheet, a bird's entry throws a small one. The renderer places them from the pose and the break's own shape, so they take no wave sample. They share the one spray draw. Fish throw spray out to 450 m. From 250 m out to the preset's impostor range the patch also shows three large splashes of white water, never drawn thinner than a pixel, because the foam itself is edge-on from a deck.
- **Budgets.** A boil poses at most a fifth of the preset's animal cap as fish and a quarter as birds. It takes one wave sample for the patch and one for each fish in the air and each bird at the water while motion's allowance lasts; after that the patch's height stands in. Draw calls go through the same `DrawPlan` as every other animal. Measured draws are in the [provenance notes](provenance/wildlife.md#tuna-boil).
- **Range.** The schedule lists the event within 1.5 km of the ship in clear weather. Bird cards are never smaller than 2.2 pixels and are drawn to the preset's impostor range: 2.5 km on High, 1.5 km on Medium, 800 m on Low. So the boil reads from 1.5 km on High, from a little under that on Medium (the camera sits behind the ship) and from 800 m on Low. At 1.5 km the birds are specks two to three pixels across at 1080p: a lookout's cue, not a landmark.
- **Reduced motion.** No leaps, slashes or splashes: a back rolls slowly out and under. Half the birds, wheeling at half speed, none plunging, none within 15 m of the camera. The churned patch and the HUD line stay.
- **Sound.** Heard only while the boil is drawn: the level follows the boil slots motion posed in the last frame, so outside a bout, off the grounds and with wildlife off there is nothing to hear. All tuning defaults, chosen from loudness figures and not yet judged by ear.
  - **Churn.** One seamless loop (`boil.mp3`) on the ambient bus. Its level is the boil's strength times the square of nearness, where nearness runs from 0 at 750 m from the edge of the churned water to 1 at 40 m. Measured in the lab: 0.55 alongside, 0.22 at 300 m, 0.10 at 450 m, 0.025 at 600 m, nothing at 800 m. It gathers and breaks up with the strength over the bout's first and last eight seconds. With several boils the loudest is heard. A synthesised hiss stands in until the recording has decoded.
  - **Splashes.** Motion reports, for each boil, the drawn fish that last fell back into the water (`BoilState.entryAgeSec`, `entryId`, `entrySlash`): a leap or slash passing `BREAK_AIR` in `fishBreak`. The lab offers each fall to a gate that plays it once, only while it is fresh (a stepped clock plays no backlog), and at most one every 0.55–1.45 s. Three recordings (`fish-splash-*.mp3`), never the same twice running, with a little detune, pan and level change; a slash is lighter than a leap. Not played while the lab is paused.
  - **Gulls.** The existing gull calls come more often near a boil (up to 0.45 a second alongside, added to the shore's), quieter in a storm as before. The shearwaters have no recording yet.
  - **Reduced motion.** No fish leaps, so no splash is played; the churn stays at 60 % with the patch that is still drawn. Volume, mute and the ambient and effects buses apply as to every other sound.
  - **Honesty of the recordings.** No recording of tuna feeding at sea was found under CC0 or CC BY. The churn is hand-thrashed water and the splashes are freshwater fish, all CC0 ([audio provenance](provenance/audio.md#tuna-boil)). The HUD line still carries the cue in text, so nothing is sound-only.

### 9.11 Gulls on the water and over the nets

Two flocks that are scenery and carry no log line. Both use the ordinary gull batches and motion budget, and no new draw call.

- **Rafts.** In waters where the yellow-legged gull may fly, six sea cells in ten (700 m, at least 90 m offshore) hold 12–26 gulls resting on the water for half an hour. They lie about 1.2 m apart: spread wider, single birds pass for flecks of foam. The key comes from the cell and the UTC window, so captains in company have the same rafts.
- **Putting them up.** A ship making 0.6 m/s or more that comes within 75 m of the edge of a raft flushes it. The near birds leave first and the rest follow. They run into the air, climb to 12–26 m and fly off on one wide curve, and after 80 s are gone. The flight is a pure function of the seed, the bird and the time since the flush ([`raft.ts`](../frontend/packages/wildlife-view/src/motion/raft.ts)). Which ship flushed them is local to each view.
- **Over the nets.** While a local fishing boat lies to her nets, 7–11 gulls wheel over her, drop to the water beside the net and climb out again, with the boil's own bird flight. They come and go with the haul. A storm keeps them away.
- **Honest cues.** A raft rests; it does not circle or plunge, so it cannot be taken for birds on a shoal. The birds over a boat are over a boat that is really fishing.
- **Reduced motion.** Half the birds, wings level, none within 15 m of the camera.

### 9.12 Small things to come upon

Scenery placed by the clock and the chart ([`seaFinds.ts`](../frontend/apps/ocean-lab/src/atlas/seaFinds.ts)). Nothing here can be taken, sold or struck, and the server knows nothing of it. All numbers are tuning defaults.

- **Wreckage.** A broken yard with a rag of sail, two casks and some planking, riding the drawn sea. About four cells in ten (1.5 km, three hours) hold one, at least 150 m offshore, drawn from 650 m. The pieces are drawn at 1.4 times their true size, or a cask is lost among the waves.
- **Mist at first light.** Low banks on the water from about 04:20 to 08:35 solar time, in light airs and dry weather. Each is three thin cards, 60–110 m tall at the wisps, one behind another. They fade as the ship comes within 480 m and are gone at 170 m, so none hides a shoal, a coast or another ship close by. One draw.
- **A lit wake.** On one night in three from May to November the hull stirs a cold blue-green light out of the water, brightest from July to September. Rain puts it out and moonlight is not considered. One draw, three wave heights a frame.

## 10. Implementation slices

W1–W3 have no art and can start at any time. The maintainer approved building wildlife now. Add one species at a time and judge the art against the concepts. HUD log integration waits until the current lab HUD work has merged.

| Slice | Owner | Delivers | Acceptance |
| --- | --- | --- | --- |
| W1 Schedule core | `frontend/packages/wildlife`, `packages/contracts/src/wildlife.ts` | Hash, windows, layers, conditions, cooldowns, tracks, data validation | Vitest: random-access UTC replay equals sequential; a change of region, revision or seed changes the result; negative UTC works; at most one cell event per cell per window; species cooldown holds; at most one zone event per block; no birds in a storm; night species only at night; season gates; no `Math.random` or `Date` |
| W2 Habitat bake | `tools/wildlife/bake-habitats.mjs`, `shared/data/wildlife/` | Integer habitat cells, anchors and lane checks from the region tiles | Two runs give identical bytes; every anchor and 25 m lane sample meets its species' depth or land rule; sites inside bounds; ids unique and resolved |
| W3 Rate harness | `@aos/wildlife` tests, `docs/provenance/wildlife-rates.json` | Scripted routes over 48 simulated hours per season and sea state | Report eligible and whole-route rates against §3.2 targets, including misses, quiet intervals, clusters and notice spacing |
| W4 View seam and ambient birds | `frontend/packages/wildlife-view`, `contracts/src/runtime.ts`, lab composition in `apps/ocean-lab` | Gulls near the shore and shearwaters offshore; `inspect().wildlife` | Per-preset caps and draw calls hold; flying birds stay 0.3 m or more above `heightAt`; a storm empties the sky within 20 s; a quality change leaves the event list identical; soak shows no growth |
| W5 Dolphin pods | Both packages | Cell events, porpoising, bow-ride flourish, splash sound, log line | Two lab tabs at the same `?t` show the same pod within 1 m; leaps bounded; bow-ride only on the viewer's ship at 4 kn or more within 150 m, then back on track; reduced motion lowers arcs |
| W6 Shore life | `wildlife-view`, data sites | Shags, herons, goats | Land animals on land, herons between 0.5 m below and 1.5 m above sea level, birds flush within 80 m, goats still in a storm |
| W7 Rare events and night | All | Fin whale, monk seal, luminous dolphins, shearwater calls | Blow visible to 3 km in clear weather and hidden at storm visibility; breach replaced under reduced motion; glow only on Medium and High |
| W8 Wildlife sound | `packages/audio` | Manifest entries and provenance | Every file decodes and is listed; four-voice pool; mute silences; a log line for every audible notable event |
| W9 Server journal (after M2) | Backend: PHP port, parity fixtures, sync claims | Journal rows | TypeScript-generated fixtures pass in PHPUnit; idempotent claims; forged, stale, future, expired and out-of-range claims rejected |
| W10 Fishing grounds (after M3) | Design review, then data, backend and view | §8 | To be set by that review |

### 9.9 Fish on the fishing grounds

The [daily ground draw](economy.md#lab-test-fixed-prices-and-fishing) supplies the chart, wildlife and fishing rules together. At UTC midnight the school renderer and feeding cues switch to the new locations. A cast still soaking at yesterday’s mark keeps its original terms. Fixed-coordinate verification recipes use `fishing=fixture`.

Bluefin tuna swim on the Banco dei Tonni and smaller reef fish on the Secca dei Franti at any hour, even with no nets down. A crew can see them from just outside the [charted circle](../shared/data/economy/fishing-grounds.json). The ship's position determines whether it can fish. The schools are client-side scenery and have no effect on navigation, stock, catch or the nets.

- **Where to look.** [School motion](../frontend/packages/wildlife-view/src/groundFish.ts) uses fixed patches from the middle to the rim of each ground. Four lie 19–22 m from the centre, two more at 31–34 m and another three at 43–46 m. The renderer selects the nearest patches to the ship and fades the farthest school as its neighbour comes into range. The gaps between these groups keep all selected patches clear of that fade at the chart waypoint. Fish follow arcs within 14 m of their patch on the Banco and 9 m on the Secca. Ground id, patch, fish index and simulation time determine the motion.
- **What moves.** Tuna are 2.35–3.25 m long and reef fish 1.1–1.75 m. They bank together, beat their tails and roll in succession. A band of light travels down the school as each fish rises and leaves short ripples. At sailing distance, a broad highlight picks out the silvery blue flanks of tuna and the pale gold of reef fish. Reduced motion runs the school clock at quarter speed and suppresses tail beats, flashes and ripples.
- **During a bout.** The Banco's tuna gather towards the boil and swim shallower. Froth obscures them most strongly at the centre. The scheduled bout (§9.8) alone supplies the breaking fish, working birds and catch bonus.
- **Visibility.** Base clarity is 1 in calm water, 0.8 in a breeze, 0.45 in rough water and 0.2 in a storm. Night multiplies it by 0.3. Fish fade between about 260 and 420 m from the camera. The [shader](../frontend/packages/wildlife-view/src/render/groundFishLayer.ts) also softens bodies that fill much of the view or lie at a grazing angle. The [view](../frontend/packages/wildlife-view/src/groundFishView.ts) skips water shallower than 4 m. Fish fade near a hull-aligned ellipse extending 17 m fore and aft and 7 m to either side of the ship's centre.
- **Budgets.** One pooled mesh draws one quad per fish in one draw. Each fish counts towards the preset's animal cap. Scheduled wildlife has first claim on animals, draws and wave samples. The renderer uses one sample per school while available, then falls back to still-water level. The table gives tuning limits for either ground. See the [provenance notes](provenance/wildlife.md#fish-on-the-fishing-grounds) for the earlier renderer's measurements.

| Preset | Nearby schools | Fish per school | Maximum resident fish |
| --- | ---: | ---: | ---: |
| Low | 4 | 9 | 36 |
| Medium | 6 | 19 | 114 |
| High | 9 | 26 | 234 |

`inspect().wildlife.groundFish` lists each ground drawn, the species, schools, individual fish, glints, ripples, base visibility and horizontal camera distance to the nearest drawn school's centre. Glints and ripples count fish in different stages of a roll. The list is empty away from both grounds.

### 9.10 The ship's company of birds, and flying fish

The few gulls (within a kilometre of land) or shearwaters (at sea) that keep the ship company are local and unscheduled. They used to be set out on a circle round the ship, facing along it: under way they were carried along sideways at her speed (maintainer's play-test, 2026-12-09). Now each bird flies ([`company.ts`](../frontend/packages/wildlife-view/src/motion/company.ts)): it has a place, a heading and an airspeed, and each step moves it along its own heading. Its body therefore points where it goes, and its bank and pitch come from the turn and the climb it is making. The numbers are in [`flight.json`](../shared/data/wildlife/flight.json); all are tuning defaults.

- **Ship stopped or slow** (under 1.5 m/s through the world): the birds wheel at 28–62 m round a spot fixed in the world, taken where she lay when she slowed. If she drifts 150 m from it they move over to her.
- **Under way** (over 2.5 m/s): each works a station 18–48 m astern, weaving 6–22 m across the wake on its own 9–17 s period, and every 25–45 s peels off wide on one quarter for 6 s. It flies with the ship's velocity plus half the gap to its station a second. A gull cannot fly slower than 6.5 m/s, so over a slow ship it overshoots and comes round again.
- **Faster than a bird can fly.** A yellow-legged gull's airspeed is capped at 15 m/s and a shearwater's at 16 m/s. The ship's speed through the world includes the voyage scale of 4.3, so she outruns a gull above about 6.8 kn on the log. The birds then drop astern, still flying after her, and are not drawn past 350 m. Once she is back under 85 % of their airspeed they come in again from 300 m astern.
- **Changing company.** When the coast falls more than a kilometre astern the gulls fly off and the shearwaters come in from range, and the reverse inshore. Neither appears or vanishes beside the ship. Out of its hours or weather a company is simply not drawn, as before.
- **Jumps.** The flight keeps state and is stepped from the frame clock in slices of 0.1 s. If the clock jumps more than 5 s, or the ship is put somewhere else (a lab pose, a reload), the birds are set out afresh as if they had been there all along.
- **Flying fish.** A burst is fixed in the world where the ship lay when it began. Each of the five fish leaves the water 18 m or more ahead of the bow and glides a straight line at 9–14 m/s for 2.2–3 s, fanning 14–37° away from her track, nose along its path. It is a pure function of the burst, the fish and the time.
- **Reduced motion.** Half the birds, wings level, none within 15 m of the camera; no flying fish. Unchanged.
- **Calls.** The gulls of the company call while they are drawn (maintainer's play-test, 2026-12-10: gulls followed the ship in silence, because only the shore within 250 m and a tuna boil brought calls). Motion reports how many of them are drawn within 400 m of the camera and where the nearest is (`companyGulls`, the same object every frame). [`levels.ts`](../frontend/packages/audio/src/levels.ts) adds `0.3 × √(count ÷ 6) × (0.5 + 0.5 × nearness)` calls a second to the shore's and the boil's, where nearness is 1 within 60 m of the camera and 0 at 400 m. With the engine's gap of 2 s plus half a call, six gulls close by call about every 6 s, three (reduced motion) about every 7.5 s, at random intervals. The level falls with range, and a call is panned towards the nearest bird. A storm keeps the 80 % cut, and no gull is drawn in one anyway. No gull is drawn at night, beyond a kilometre from land or once outrun, so none calls there. The shearwaters stay silent: Scopoli's shearwater does not call at sea by day, and there is no recording of one.
- **Cost.** One wave sample per bird drawn (the old flight line took one more for a flock). No new draw: they are ordinary bird batches.
- **Fixture mode.** The wheeling gulls, the crossing gulls and the shearing shearwaters of `?wildlife=fixture` are now set out from the stage, not from the moving ship, for the same reason.

### Verification journeys for the ocean-lab-verify skill

These names are the original plan. The checks that exist are in the skill's [wildlife recipe](../.claude/skills/ocean-lab-verify/journeys/wildlife.md).

| Journey | Proves |
| --- | --- |
| `wildlife-schedule` | `?t=…&paused=1&season=summer&hour=10`: `inspect().wildlife.events` equals the W1 fixture; a reload and a second tab give the same keys and positions within 1 m |
| `wildlife-weather` | Storm: birds reach 0 within the leave fade, no swimmers; calm again: groups return only from the next window |
| `wildlife-night` | `hour=23`: only the night set; shearwater calls scheduled near the islets |
| `wildlife-bounds` | `step(300)`: every animal above the seabed; flying birds 0.3 m or more above `heightAt`; resting birds within ±0.25 m; land animals above 0.5 m elevation |
| `wildlife-budget` | Per preset: drawn count and draw calls within §9.2; a quality change keeps the event keys identical |
| `wildlife-reduced-motion` | No breach splash, no birds within 15 m of the camera, log lines still appear |
| `tuna-boil` | At the Banco at a known bout time the boil is in `inspect().wildlife.boils` with its ground, fish break and birds go in, and the HUD cue reads; before and after the bout, and at a tuna event with no ground, neither |
| `ground-fish` | Hove to on the Banco outside any bout: `inspect().wildlife.groundFish` has the Banco's tuna, by day and (fainter) by night, with no boil and no cue line; a kilometre off both grounds it is empty; over the Secca it has reef-fish schools with glints and ripples; under reduced motion no ripples |
| `wildlife-log` | A forced rare event gives one polite live-region line with its bearing; the rate limit holds |
| Soak and profile | The existing soak includes wildlife with no growth in meshes or buffers; the real-hardware profile export reports wildlife CPU time |

## 11. Rejected

- Client-local random wildlife everywhere: captains chatting about a pod must see the same pod, and a reload must not reshuffle the sea.
- Server-spawned animal entities in presence sync: per-entity traffic and rows for cosmetics.
- Keying wildlife on the weather revision: every weather change would reshuffle all animals.
- Live groups on the chart or minimap: a radar that removes discovery and invites farming.
- Gold, XP or items for sightings: rewards idling at hotspots; the journal is a collection.
- Sharks as a hazard: there is no overboard or swimming mechanic, and hazards belong to server-resolved PvE encounters.
- Hunting, whaling or harming animals: off-tone, and not needed for trade or fishing.
- Classifying habitats from floating-point terrain on both PHP and TypeScript: a parity risk; bake integers instead.
- Storm petrels as a storm warning: a cue must never lie, and the server does not publish weather ahead.
- Fishing cues as client-side flavour: a cue must track the server's stock.
- Skeletal animation at sea: does not instance cheaply in WebGL 2; procedural vertex motion is enough at sailing distances.
- Boids for flocks: CPU cost; formations plus noise read the same at range.
- Moving the camera to show an event: takes control from the player and fails reduced motion.
- Per-client hiding of scheduled groups to space them out: would break agreement between clients; only notices are rate-limited.

## 12. Open questions for the maintainer

1. **Game calendar.** Real-time seasons and days, or a compressed year (for example 28 real days per game year) and a shorter day? This decides whether players ever see winter gannets or the spring tuna run. Wildlife only needs a pure `calendarAt(serverUtcSec)`. *Decided 2026-12-16: the real calendar and the real solar day, because the weather is real ([decision](decisions.md#2026-12-16--economy-tuning-after-the-open-questions-review)).*
2. **Journal reward.** Pure collection, or a small explorer reputation? Never gold.
3. **Fishing play.** A timed cast and haul where skill is positioning and reading cues (recommended), or an active minigame? *Provisional, lab only (2026-12-09): Lab test picked the timed cast and haul. Still open for the server design.*
4. **Stock model.** A shared commons per ground with a per-character cooldown (recommended), or per-player stock? *Provisional, lab only (2026-12-09): Lab test has a per-character cooldown per ground and no stock yet. Still open for the server design.*
5. **NPC fishing boats.** Should they deplete grounds and supply ports visibly?
6. **Spoilage and salt.** How long fresh fish last in the hold; whether salting is port crafting. *Provisional, lab only (2026-12-09): Lab test has no spoilage; salted fish is only a traded commodity. Still open for the server design.*
7. **Gear and hulls.** Does fishing need bought gear or a dedicated hull? *Provisional, lab only (2026-12-09): Lab test gives basic gear to every ship. Still open for the server design.*
8. **Discovery.** Are grounds charted from the start, found by first catch, or bought as charts from fishermen in taverns? *Provisional, lab only (2026-12-09): Lab test charts both grounds from the start. Still open for the server design.*
9. **Harbour fauna.** Do cats, dogs and mules in ports belong to this system or to the port and character pipeline (assumed here)?
