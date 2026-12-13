# The Mediterranean atlas

The sailing game opens on the Mediterranean. Use **M** to see your ship, **Fit** for the whole sea and **Find ship** to return. Pan and pinch or use arrows and zoom keys. Search for a town, then **Inspect landing** to see a crossing. **Plot approach** sends the pilot to the water end. It steers a single leg and can tack. Plan intermediate stops around islands and headlands. Tap open water in the 3D view to steer there. A manual helm order cancels the pilot. **H** hides the HUD.

Within 475 m of a quay and below 1 kn, **Visit** opens that town. **Explore in 3D** also lets you inspect other towns from the directory. **Go ashore** switches the waterfront to eye level. Use WASD, arrows or the on-screen controls and drag to turn. **Market** displays local prices and cargo. Only ships close to the quay can [trade](economy.md). Visits grant no permanent berth or territorial claim. **Villages** highlights the 637 smallest markets. **Landmarks** filters the directory. **Shore sites** adds diamonds at close scales.

## Sailing instruments and settings

The compass stays north-up as the camera turns. The pale needle shows heading and the gold diamond marks the active waypoint. The blue arrow points downwind. Read **Wind from** for the source bearing, speed in knots and Beaufort force. The striped sector marks headings too close to the wind for the sails to drive the ship.

Open **Settings** beside the compass to choose graphics quality or mute sound. **Automatic** uses the renderer reported by the active WebGL context before loading the ship. It recommends High on recognised capable hardware, Medium on unrecognised or masked adapters and Low on software renderers and known low-end hardware. This is a startup estimate. The [measured reference runs](ocean-lab.md#coastal-lighting-and-distance-checks-on-12-december-2026) cover Intel UHD and RTX 2060. Graphics choices stay in browser storage when available. `?quality=low|medium|high|auto` overrides that choice for the current launch. Graphics settings have no effect on navigation or the server.

## Waypoint estimates

Tap open water on the inset or the full chart, or focus the chart and use the arrows and Enter to set its centre as the destination. The helm and chart show the estimated real time remaining to the active waypoint. The chart also estimates sailing time from the ship to the selected approach or chart centre.

The estimate uses the ship’s current speed, heading, load, local sea state and wind. It allows for acceleration, tacking upwind, rowing in a calm and the same ground speed multiplier as the movement model. It assumes conditions hold and the passage is clear. Detours and time spent stopped can extend a voyage. Only one waypoint is active at a time.

## Solar lighting

The ship and town views use the same NOAA solar calculation as the server fixtures. The online ship uses the synchronised movement clock. The solo game and the brief period before synchronisation use the device UTC clock. At sea the game samples the ship’s current coordinates once per second and on repositioning. A visit uses the selected town’s coordinates and rotates the direction into local harbour axes. Weather changes leave the sun in place. The sky, sea, shadows and ship lights respond to the solar elevation. The moon remains an artistic approximation. The ship’s travel speed multiplier does not advance the day.

## Voyages and rendering

The static game uses simulated weather. In solo play the chart pauses the voyage. **Start solo here** or `?port=gn-3164603` begins a new local voyage. A validated position and heading are saved every ten seconds and on leaving the page. A reload starts with sails furled. Existing island saves are left untouched.

In the online build or a signed-in development session with `?mp=1`, the server selects the spawn or resumes the previous Mediterranean plan. The browser ignores solo saves and port parameters. An old island row gets a new epoch at the Venice spawn on joining. A stale island session cannot issue orders. Movement uses the captain tables for load on join. Apply the [economy migrations](economy.md) before deploying. Rolling back to the old build would start a fresh island voyage on the next join. The shared voyage continues while the chart or visit is open. Furl the sails before a visit. [Regional weather](weather-service.md) feeds both the server planner and the visual wave and sky transitions. Each sync can update the local wind within one forecast revision.

Physics and network plans use absolute chart metres. The rendered ship, waves, remote vessels and shore use an origin near the player. It moves after 8,192 m or a server correction that requires a snap. This clears short-lived wakes. A worker samples the coastline and elevation at 8 m intervals around the ship and coarser intervals out to 9.6 km. Overlapping near patches use the same samples. The ocean shader and CPU wave sampler share this local seabed. The server checks land polygons and chart limits. Visual shoals and local hull clearance remain approximate. The island scene can only be built with the dedicated Playwright fixture mode. It is absent from the game build and the movement API.

## Shared chart contract

The scene is `sea:mediterranean`. Files live in `shared/data/world/mediterranean/`.

| File | Meaning |
| --- | --- |
| `manifest.json` | Region id, chart filename, projection origin, bounds, spawn, and `weather: regional` for the planner |
| `shore.bin` | 705,939 vertices in 4,415 disjoint, closed land rings. The helm, close chart, terrain worker and depth queries use this layer. Gzip stream of little-endian 32-bit integers. Each ring starts with its vertex count, then pairs of signed x and z deltas relative to the previous vertex, starting at (0,0) per ring. |
| `bands.bin` | PHP collision index built from those same edges. The first 4,097 little-endian unsigned 32-bit file offsets delimit 4,096 bands. Band number is floor(z / 512) + 2,048. Nonempty bands contain zlib-compressed runs of signed 32-bit little-endian x1,z1,x2,z2. A request caches up to 16 bands. |
| `coast.json` | Overview for admin maps and the basin chart above 280 km on the longer axis. The generator simplifies the same land rings to a 350 m tolerance and omits tiny islands. The helm never uses the overview for collisions or terrain. |
| `atlas.json` | `towns` lists 1,005 gazetteer locations and `sites` lists 953 additional candidate shore crossings. Each has a stable id, a land `landing` and a water `approach`. Towns also have a geographic `pos`, rank and an optional dedicated `weatherId`. |
| `weather.json` | Extra stations for the [weather service](weather-service.md), merged with the original 99 marine cells and 16 named harbours |

The rectangular frame runs from 7° W to 37° E and 29° N to 47° N. World units are metres. Positive x points east and positive z points north. The equirectangular projection uses `x = (lon - 15) × 111320 × cos(38°)` and `z = (lat - 38) × 111320`. Points are rounded to the nearest metre. Bounds are ±1,929,870 m in x and ±1,001,880 m in z. Distances are approximate away from the standard parallel. The spawn in St Mark’s Basin is (−232997, 827240), heading northwest toward the quay. A test samples a route through the Lido inlet to the Adriatic every 15 m or less. Voyage time tuning is separate.

Use opaque settlement ids such as `gn-3164603` across saves, docking and the economy. Display names and historic aliases can change. Use the paired crossing for navigation. A town centre can lie inland or on the water at this resolution. Crossings sample 60, 100, 200 or 350 m on each side of a single boundary with 34 m clearance before rounding. The generator restricts them to the connected basin up to the northern Bosphorus. The land data is generalised and unsuitable for real navigation. Small coves, lagoons and narrow passages need local charts.

On the detailed chart a circle marks the gazetteer town and a navy square marks its in-game quay. A dotted line joins them when selected. For the 1,005 settlements, the median great-circle distance from the gazetteer centre to the game quay is 342 m. 944 lie within 1 km and 997 within 2 km. The largest is 4.53 km at Valencia. Tests require dry land at the centre, a quay midpoint within one chart metre of the generated shoreline and navigable depth at the approach. This checks internal agreement. The game places quays using local clearance and does not claim surveyed berth locations.

The generator compares the original 370 weather references to the pinned GeoNames archive. It keeps 330 close to the shore, including eight named coastal cities with centres more than 2 km behind the waterfront. It adds 675 populated places with land centres within 900 chart metres of the connected shore (2.2 km limit at Livorno). It omits subdivisions and the Suez route. The chart uses the port's own coordinates and id for **Athens (Piraeus)**, **Tunis (La Goulette)**, **Rome (Lido di Ostia)** and **Pisa (Marina di Pisa)**. Search either name. There is only one stock pool per port. An inland station can still inform local weather.

The initial site pass uses 12.5 km spacing. The extra settlements exclude founding sites within 5 km of a sampled quay. Preserve ids across future coastline revisions with an explicit mapping before persisting claims. A later founding command should verify the captain's server pose and shore access, lock the site and captain in a consistent order, enforce one claim per site and atomically record the settlement, cost ledger and idempotency key. A retried command after disconnect must return the original result. The game does not yet support founding.

## Geography and provenance

- The shore database is adapted from [OpenStreetMap land polygons](https://osmdata.openstreetmap.de/data/land-polygons.html) © OpenStreetMap contributors, snapshot 2026-12-12 21:00 UTC. The [Open Database Licence 1.0](https://opendatacommons.org/licenses/odbl/1-0/) applies to the derived coastline, its index, overview and derived crossings. Download the detailed data from the in-game chart footer or use `shore.bin` here. Separate attribution and licences for source material are retained. The licence for these data makes no decision about the game code or artwork.
- After clipping and projection, the generator merges overlapping tiles before simplifying with a 12 m tolerance. It filters rocks below 3,000 square metres and fills enclosed inland water. Actual source precision varies. The Venice lagoon needs a separate water mask because the ocean dataset stops at its inlets. We trace connected permanent water from [ESA WorldCover 2021 v200](https://esa-worldcover.org/en/data-access) © ESA WorldCover project 2021, produced with modified Copernicus Sentinel data (2021), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The generator smooths the 10 m classification, retains the part connected to the Adriatic and simplifies the contour to 11 m. The projected coordinates are rounded to chart metres.
- The edited `tools/world/mediterranean/ports.csv` derives from [GeoNames cities1000](https://download.geonames.org/export/dump/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The source zip SHA-256 was `0e48f9b04c64502dcc145a4e0e4c6230dee310b03b34d28cd600a927011a983c`. We retained ids, coordinates, country and time zones, edited labels and added visibility ranks. Selection favours principal cities, historically important harbours and island ports, then populated places near the coast with spacing to avoid duplicate suburbs. It is a modern geographic reference. Historic names, shoreline changes and the period status of each settlement need editorial review.
- To regenerate, extract [the WGS84 split archive](https://osmdata.openstreetmap.de/download/land-polygons-split-4326.zip) into a temporary directory, retaining its subdirectory. Put the pinned GeoNames archive in that directory as `cities1000.zip`. Save the [WorldCover tile](https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N45E012_Map.tif) there as `lagoon.tif`. The coast archive is a rolling release. Use the pinned snapshot for reproduction, or review the new input and update the SHA-256 in the script when importing a new revision. In a Python 3.12 virtual environment install `shapely==2.2.0 pyogrio==0.13.0 numpy==2.5.5 scipy==1.18.1 rasterio==1.5.2`. Run `python tools/world/mediterranean/build.py /path/to/inputs` from the repository root. Ship the manifest, land, index and atlas together. Runtime needs no external tile server.

The sailing mesh samples [Copernicus GLO-90](https://registry.opendata.aws/copernicus-dem/) near the coast. The 2021 release is a surface model at three arc seconds (about 90 m), so buildings and trees can contribute to a sample. The renderer interpolates between samples, tapers the last 72 m towards the polygon shoreline and flattens quay pads. Dunes, reeds and groves are artistic details. The central 8 m mesh transitions to 32 m spacing out to 3,072 m, then widens to the outer edge. The detailed land heights do not change navigable depth or the server collision boundary.

The terrain worker loads only the one-degree tiles covering the current patch and keeps eight decoded tiles at most. Each tile has 1,200 rows from north to south, including the north and west edges. Each byte gives a row-wise difference modulo 256. After reversing that difference, square one quarter of the sample to get metres. To rebuild with NumPy, rasterio and SciPy, run `python tools/world/mediterranean/coastal_dem.py /path/to/temporary/cache`. It verifies each GeoTIFF against `glo90.json`, masks the interior and writes 323 gzip tiles. Keep the [required notice](../frontend/apps/ocean-lab/public/assets/world/relief/NOTICE.txt) with the distributed data.

The overview and fallback terrain use [NOAA NGDC ETOPO1 ice surface relief](https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180.html) by Amante and Eakins (2009), [doi:10.7289/V5C8276M](https://doi.org/10.7289/V5C8276M). Download the [one arc-minute subset](https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180.dods?altitude%5B%2829%29%3A1%3A%2847%29%5D%5B%28-7%29%3A1%3A%2837%29%5D) as `med.dods`. Run `python tools/world/mediterranean/elevation.py /path/to/med.dods` with NumPy. The script checks the digest, and packs positive heights and sea depths with square-root quantisation. The chart uses both for shading. When a tile is missing the 3D terrain interpolates positive heights from the one arc-minute grid, adds small variations and blends into the detailed coast. Its 8 m near mesh spacing does not increase the resolution of the survey. Flat quay pads, trees, outer districts and underwater slopes are artistic approximations. The elevation data is distributed for illustration without warranty and is unsuitable for navigation.

## Waterfronts

The districts use a deterministic street plan per place id, with variable frontage, gaps, rows, quay, square and jetty. The collision test uses the same building and awning footprints as the renderer. These are compressed, interpretive districts. The walking area ends at the square. They do not reconstruct historical street surveys.

The first skyline set takes approximately 1650 as its visual reference. The original Blender script uses geometry and vertex colour, with no imported imagery or models. Rebuild with Blender 5.2 using `blender --background --factory-startup --python-exit-code 1 --python assets/blender/landmarks/build.py`. The game uses 24 individual GLBs at 24 ports. The Pisa tower stays out of the coastal district because it lies well inland. Each visit loads only its own skyline.

| Port | Landmark |
| --- | --- |
| Athens (Piraeus) | [Parthenon](https://www.ysma.gr/en/monuments/parthenon/) before the 1687 explosion, shared Acropolis skyline |
| Alexandria | [Citadel of Qaitbay](https://egymonuments.gov.eg/monuments/qaitbay-fort/) |
| Istanbul | [Hagia Sophia](https://whc.unesco.org/en/list/356/) |
| Thessaloniki | [White Tower](https://www.visitgreece.gr/en/experiences/culture/fortifications/the-white-tower) |
| Pula | [Arena](https://www.istria-culture.com/en/arena-i1) |
| Venice, Genoa and Naples | St Mark’s Campanile, Lanterna and Castel Nuovo respectively |
| Barcelona, Valencia and Málaga | [Santa Maria del Mar](https://www.santamariadelmar.barcelona/en/artistic-heritage/), [Serranos Towers](https://www.visitvalencia.com/sites/default/files/media/downloadable-file/files/museos-monumentos-en-2020.pdf) and [Alcazaba](https://visitmalaga.eu/location/spain/malaga/) |
| Gibraltar and Marseille | [Tower of Homage](https://www.visitgibraltar.gi/see-and-do/the-moorish-castle) and [Château d’If](https://www.chateau-if.fr/), the latter brought in from its offshore island |
| Split and Dubrovnik | [Diocletian’s Palace](https://whc.unesco.org/en/list/97/) and [Minčeta Tower](https://citywallsdubrovnik.hr/) |
| Syracuse, Valletta and Bari | Castello Maniace, [St John’s Co-Cathedral](https://www.visitmalta.com/en/experience-our-identity/) and [Basilica of Saint Nicholas](https://tour.puglia.it/en/things-to-see/bari/basilicas-and-sanctuaries/pontifical-basilica-of-saint-nicholas) |
| Rhodes and Heraklion | Marine Gate and [Koules Fortress](https://www.visitgreece.gr/inspirations/city-breaks) |
| Monastir and Sousse | The [Monastir](https://www.discovertunisia.com/en/around-monastir) and [Sousse](https://whc.unesco.org/en/list/498/) ribats |
| Alanya and Antalya | [Red Tower](https://www.ktb.gov.tr/EN-36067/where-to-visit.html) and [Yivli Minaret](https://whc.unesco.org/en/tentativelists/6119/) |

For another landmark, add its named mesh to the Blender build and map the town id in `atlas/town.ts`. Check the silhouette from sea and from the quay. Scale and placement are for visibility within the miniature. Many towns still need individual landmark research and modelling.

## Verification

Run the backend PHPUnit tests for `MediterraneanTest`, `AdminWeatherMapTest` and weather. They check the server coast guard at every crossing and the spawn, admin permissions, publication, scheduling and interpolation. In `frontend`, run `npm run check` for the town layouts and station links, then `npm run build` and `E2E_SERVE_BUILD=1 AOS_E2E_SUITES=journeys npx playwright test journeys-atlas` for the chart, alias search and 3D visit.
