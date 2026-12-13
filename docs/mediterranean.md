# The Mediterranean atlas

Press **M → Mediterranean** on the sea chart. Pan, pinch or use the arrow and zoom keys. **Fit** restores the whole basin. Search a town, press Enter, then choose **Inspect landing** for the shore crossing or **Explore in 3D** for the waterfront. **Go ashore** switches the same scene to eye level. Use WASD, arrows or the on-screen controls and drag to turn. **Landmarks** filters the directory. **Shore sites** adds diamonds at close scales.

This is a chart and town preview. The local voyage stays in its own scene and may continue while the chart is open. Previewing a port grants no berth, market access, cargo movement or territorial claim. The movement server still admits the lab sea. Full multiplayer voyages need scene selection, the chart-specific coast index and spawn, interest management, and authoritative dock transitions. Keep the renderer near a local origin when drawing distant regions.

## Shared chart contract

The scene is `sea:mediterranean`. Files live in `shared/data/world/mediterranean/`.

| File | Meaning |
| --- | --- |
| `manifest.json` | Region id, chart filename, projection origin, bounds, spawn, and `weather: regional` for the planner |
| `coast.json` | `coastlines` lists 260 closed land exteriors. Each ring repeats its first `{x,z}` at the end. A point inside any ring is land. Inland lakes are filled. |
| `atlas.json` | `towns` lists 370 gazetteer locations and `sites` lists 1,040 additional candidate shore crossings. Each has a stable id, a land `landing` and a water `approach`. Towns also have a geographic `pos`, rank and `weatherId`. |
| `weather.json` | Extra stations for the [weather service](weather-service.md), merged with the original 99 marine cells and 16 named harbours |

The rectangular frame runs from 7° W to 37° E and 29° N to 47° N. World units are metres. Positive x points east and positive z points north. The equirectangular projection uses `x = (lon - 15) × 111320 × cos(38°)` and `z = (lat - 38) × 111320`. Points are rounded to the nearest metre. Bounds are ±1,929,870 m in x and ±1,001,880 m in z. Distances are approximate away from the standard parallel. The Ionian spawn at 38.6° N, 19.3° E is (377202, 66792), heading 0 radians. Voyage time tuning is separate.

Use opaque settlement ids such as `gn-3164603` across saves, docking and the economy. Display names and historic aliases can change. Use the paired crossing for navigation. A town centre can lie inland or on the water at this resolution. Crossings sample 50, 150 or 350 m on each side of a single boundary with 20 m clearance. The generator restricts them to the connected basin up to the northern Bosphorus. The land data is generalised and unsuitable for real navigation. Small coves, lagoons and narrow passages need local charts.

Candidate sites are spaced at least 12.5 km from other generated landings. Preserve ids across future coastline revisions with an explicit mapping before persisting claims. A later founding command should verify the captain's server pose and shore access, lock the site and captain in a consistent order, enforce one claim per site and atomically record the settlement, cost ledger and idempotency key. A retried command after disconnect must return the original result. No settlement mutation or schema migration ships here.

## Geography and provenance

- [Natural Earth land at 1:10m](https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-land/) and minor islands are [public domain](https://www.naturalearthdata.com/about/terms-of-use/). The generator clips, unites and projects the two layers. It checks both archive digests.
- The edited `tools/world/mediterranean/ports.csv` derives from [GeoNames cities1000](https://download.geonames.org/export/dump/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The source zip SHA-256 was `0e48f9b04c64502dcc145a4e0e4c6230dee310b03b34d28cd600a927011a983c`. We retained ids, coordinates, country and time zones, edited labels and added visibility ranks. Selection favours principal cities, historically important harbours and island ports, then populated places near the coast with spacing to avoid duplicate suburbs. It is a modern geographic reference. Historic names, shoreline changes and the period status of each settlement need editorial review.
- To regenerate, put [land.zip](https://naturalearth.s3.amazonaws.com/10m_physical/ne_10m_land.zip) and [minor.zip](https://naturalearth.s3.amazonaws.com/10m_physical/ne_10m_minor_islands.zip) in a temporary directory. In a virtual environment install `shapely==2.2.0 pyshp==3.1.14 numpy==2.5.5`. Run `python tools/world/mediterranean/build.py /path/to/archives` from the repository root. Commit the CSV and generated JSON together. No map tiles or external geography calls are needed at runtime.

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
