# The Mediterranean atlas

The sailing game opens on the Mediterranean. Use **M** to see your ship, **Fit** for the whole sea and **Find ship** to return. Pan and pinch or use arrows and zoom keys. Search for a town, then **Inspect landing** to see a crossing. **Plot approach** sends the pilot to the water end. It steers a single leg and can tack. Plan intermediate stops around islands and headlands. Tap open water in the 3D view to steer there. A manual helm order cancels the pilot. **H** hides the HUD.

Within 475 m of a quay and below 1 kn, **Visit** opens that town. **Explore in 3D** also lets you inspect other towns from the directory. **Go ashore** switches the waterfront to eye level. Use WASD, arrows or the on-screen controls and drag to turn. Visits grant no berth, market access, cargo movement or territorial claim. **Landmarks** filters the directory. **Shore sites** adds diamonds at close scales.

## Voyages and rendering

The static game uses simulated weather. In solo play the chart pauses the voyage. **Start solo here** or `?port=gn-3164603` begins a new local voyage. A validated position and heading are saved every ten seconds and on leaving the page. A reload starts with sails furled. Existing island saves are left untouched.

In the online build or a signed-in development session with `?mp=1`, the server selects the spawn or resumes the previous Mediterranean plan. The browser ignores solo saves and port parameters. An old island row gets a new epoch at the Venice spawn on joining. A stale island session cannot issue orders. No schema migration is required. Rolling back to the old build would start a fresh island voyage on the next join. The shared voyage continues while the chart or visit is open. Furl the sails before a visit. [Regional weather](weather-service.md) feeds both the server planner and the visual wave and sky transitions. Each sync can update the local wind within one forecast revision.

Physics and network plans use absolute chart metres. The rendered ship, waves, remote vessels and shore use an origin near the player. It moves after 8,192 m or a server correction that requires a snap. This clears short-lived wakes. A worker samples the coastline and elevation at 8 m intervals around the ship and coarser intervals out to about 9 km. Overlapping near patches use the same samples. The ocean shader and CPU wave sampler share this local seabed. The server checks land polygons and chart limits. Visual shoals and local hull clearance remain approximate. The island scene can only be built with the dedicated Playwright fixture mode. It is absent from the game build and the movement API.

## Shared chart contract

The scene is `sea:mediterranean`. Files live in `shared/data/world/mediterranean/`.

| File | Meaning |
| --- | --- |
| `manifest.json` | Region id, chart filename, projection origin, bounds, spawn, and `weather: regional` for the planner |
| `coast.json` | `coastlines` lists 260 closed land exteriors. Each ring repeats its first `{x,z}` at the end. A point inside any ring is land. Inland lakes are filled. |
| `atlas.json` | `towns` lists 370 gazetteer locations and `sites` lists 1,041 additional candidate shore crossings. Each has a stable id, a land `landing` and a water `approach`. Towns also have a geographic `pos`, rank and `weatherId`. |
| `weather.json` | Extra stations for the [weather service](weather-service.md), merged with the original 99 marine cells and 16 named harbours |

The rectangular frame runs from 7° W to 37° E and 29° N to 47° N. World units are metres. Positive x points east and positive z points north. The equirectangular projection uses `x = (lon - 15) × 111320 × cos(38°)` and `z = (lat - 38) × 111320`. Points are rounded to the nearest metre. Bounds are ±1,929,870 m in x and ±1,001,880 m in z. Distances are approximate away from the standard parallel. The spawn off Venice is (−234165, 826577), heading 0 radians toward the quay. Voyage time tuning is separate.

Use opaque settlement ids such as `gn-3164603` across saves, docking and the economy. Display names and historic aliases can change. Use the paired crossing for navigation. A town centre can lie inland or on the water at this resolution. Crossings sample 50, 150 or 350 m on each side of a single boundary with 20 m clearance. The generator restricts them to the connected basin up to the northern Bosphorus. The land data is generalised and unsuitable for real navigation. Small coves, lagoons and narrow passages need local charts.

On the detailed chart a circle marks the gazetteer town and a navy square marks its in-game quay. A dotted line joins them when selected. The median great-circle separation for the 370 towns is 929 m, with 195 within 1 km. The largest is approximately 10.2 km at Tétouan. These are town-centre to quay distances, not measurements of coastline error. All quay midpoints are within 0.61 chart metres of the generated Natural Earth lines. That tests internal alignment only.

Candidate sites are spaced at least 12.5 km from other generated landings. Preserve ids across future coastline revisions with an explicit mapping before persisting claims. A later founding command should verify the captain's server pose and shore access, lock the site and captain in a consistent order, enforce one claim per site and atomically record the settlement, cost ledger and idempotency key. A retried command after disconnect must return the original result. No settlement mutation or schema migration ships here.

## Geography and provenance

- [Natural Earth land at 1:10m](https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-land/) and minor islands are [public domain](https://www.naturalearthdata.com/about/terms-of-use/). The generator clips, unites and projects the two layers. It checks both archive digests.
- The edited `tools/world/mediterranean/ports.csv` derives from [GeoNames cities1000](https://download.geonames.org/export/dump/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The source zip SHA-256 was `0e48f9b04c64502dcc145a4e0e4c6230dee310b03b34d28cd600a927011a983c`. We retained ids, coordinates, country and time zones, edited labels and added visibility ranks. Selection favours principal cities, historically important harbours and island ports, then populated places near the coast with spacing to avoid duplicate suburbs. It is a modern geographic reference. Historic names, shoreline changes and the period status of each settlement need editorial review.
- To regenerate, put [land.zip](https://naturalearth.s3.amazonaws.com/10m_physical/ne_10m_land.zip) and [minor.zip](https://naturalearth.s3.amazonaws.com/10m_physical/ne_10m_minor_islands.zip) in a temporary directory. In a virtual environment install `shapely==2.2.0 pyshp==3.1.14 numpy==2.5.5`. Run `python tools/world/mediterranean/build.py /path/to/archives` from the repository root. Commit the CSV and generated JSON together. No map tiles or external geography calls are needed at runtime.

The sailing mesh uses [NOAA NGDC ETOPO1 ice surface relief](https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180.html) by Amante and Eakins (2009), [doi:10.7289/V5C8276M](https://doi.org/10.7289/V5C8276M). Download the [one arc-minute subset](https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180.dods?altitude%5B%2829%29%3A1%3A%2847%29%5D%5B%28-7%29%3A1%3A%2837%29%5D) as `med.dods`. Run `python tools/world/mediterranean/elevation.py /path/to/med.dods` with NumPy. The script checks the digest, masks the interior and sea, and packs positive heights with square-root quantisation. The renderer interpolates, adds small variations and blends into the Natural Earth coast. Flat quay pads, trees, outer districts and underwater slopes are artistic approximations. The elevation data is distributed for illustration without warranty and is unsuitable for navigation.

## Waterfronts

The districts use a deterministic street plan per place id, with variable frontage, gaps, rows, quay, square and jetty. The collision test uses the same building and awning footprints as the renderer. These are compressed, interpretive districts. The walking area ends at the square. They do not reconstruct historical street surveys.

The first skyline set takes approximately 1650 as its visual reference. The original Blender script uses geometry and vertex colour, with no imported imagery or models. Rebuild with Blender 5.2 using `blender --background --factory-startup --python-exit-code 1 --python assets/blender/landmarks/build.py`. The 25 individual GLBs cover 26 towns. Each visit loads only its own skyline.

| Port | Landmark |
| --- | --- |
| Athens and Piraeus | [Parthenon](https://www.ysma.gr/en/monuments/parthenon/) before the 1687 explosion, shared Acropolis skyline |
| Alexandria | [Citadel of Qaitbay](https://egymonuments.gov.eg/monuments/qaitbay-fort/) |
| Istanbul | [Hagia Sophia](https://whc.unesco.org/en/list/356/) |
| Thessaloniki | [White Tower](https://www.visitgreece.gr/en/experiences/culture/fortifications/the-white-tower) |
| Pula | [Arena](https://www.istria-culture.com/en/arena-i1) |
| Venice, Pisa, Genoa and Naples | St Mark’s Campanile, [Leaning Tower](https://www.turismo.pisa.it/en/culture/detail/Piazza-del-Duomo-La-torre-pendente), Lanterna and Castel Nuovo respectively |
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
