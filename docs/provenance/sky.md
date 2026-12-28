# Real night sky

The geographic Mediterranean sea and ports use real stars and date-dependent Moon and planet positions. The painterly atmosphere, cloud deck, horizon haze and readable night fill remain part of the art direction. The non-geographic island regression fixture keeps its illustrative sky.

## Data and licences

The 5,041 stars are a magnitude-6.0 subset of David Nash's **HYG Stellar Database 4.1**, at J2000, with Hipparcos identifiers, colour indices and proper motion. The source and this adapted data are **CC BY-SA 4.0**. This does not select a licence for the application. The chart footer links the shipped sky notice and the complete adapted catalogue, including its provenance metadata. Astronomy Engine **2.1.19**, by Don Cross, is pinned in the ocean workspace under the **MIT licence**; the full MIT notice ships with the game.

- Source CSV: https://github.com/astronexus/HYG-Database/blob/c7f7f883fe678cc7680169a50ccd7dcc49b060ce/hyg/CURRENT/hygdata_v41.csv
- Source data licence: https://github.com/astronexus/HYG-Database/blob/c7f7f883fe678cc7680169a50ccd7dcc49b060ce/hyg/CURRENT/LICENSE
- Current HYG project: https://codeberg.org/astronexus/hyg
- Astronomy Engine: https://github.com/cosinekitty/astronomy
- Shipped notices: `frontend/apps/ocean-lab/public/assets/astronomy/NOTICE.txt`

Download the pinned CSV outside the repository, then run `python3 tools/astronomy/catalogue.py /path/to/hygdata_v41.csv`. The generator records the input SHA-256, preserves proper-motion information, converts angular units, rounds numeric fields and sorts by magnitude. The adapted catalogue is 340,572 bytes before compression. No original CSV or downloaded sky images ship.

## Authority and updates

The server owns UTC and accepted captain trajectories. The renderer uses the existing synchronised movement clock and geographic conversion, rather than the browser wall clock once online sync is available. The static solo demo uses its local UTC clock; deterministic review captures use their explicitly supplied UTC and position. Each sea frame supplies the accepted captain position and UTC through `EnvironmentPlace`. Ports supply the same clock, their geographic position and harbour orientation. Reduced motion holds cloud drift and twinkle, while the astronomical clock keeps advancing.

Astronomy Engine calculates visual celestial state locally from those inputs. It does not authorize position, navigation, damage or economy. No celestial endpoint, external runtime API, cron task, database write or Node service is added. A future sextant or other gameplay rule must validate its result on the server independently.

Astronomy calculations and the full catalogue load in deferred chunks after the first geographic observer is supplied. They do not enlarge the initial sailing module graph. While they load, the geographic sky shows no invented replacement stars. A failed chunk produces a nonblocking warning and stays observable on the optics; sailing, docking and walking remain available. Paused capture readiness waits for both chunks or a recorded failure. Two adjacent one-minute geocentric samples bound Moon and planetary orbital work. Observer samples at most one second apart, or after a geographic or orientation change, interpolate those vectors, subtract the sea-level observer's Earth-centred vector for topocentric parallax and rotate into the local scene. This includes precession and nutation. The Moon's angular radius follows distance; its illuminated fraction and terminator orientation use the observer and Sun vectors. Directional moonlight and the water glint fade with illuminated fraction. Artistic ambient fill keeps the ship readable on moonless nights.

The catalogue and Mercury, Venus, Mars, Jupiter and Saturn share the current renderer's single indexed quad batch: 20,184 vertices for 5,041 stars and five planets. The existing pixel footprint, point-spread function, brightness mapping and optional twinkle are preserved. Proper motion updates at the middle of the current UTC year; the equatorial rotation updates with the observer. Planet suffixes update when the sampled state changes. There is no catalogue loop in a full-screen fragment shader and no extra planet draw. Vertex cloud samples read both painted cloud panoramas during a crossfade. Twilight, moon glare and horizon haze also attenuate the lights, and the Moon disc occludes them. All quality presets keep the same positions and constellation patterns. The existing painted Milky Way, lightning, film grade and cloud reflection pipeline remain in place; the Milky Way now uses the same dated rotation as the stars.

The star and planet positions use an airless horizon. Refraction close to the horizon, measured atmospheric transparency, variable stars, lunar libration, lunar eclipses and modern artificial skyglow are not modelled. The illuminated Moon retains the game's original painted surface features. These are visual approximations, not a precision observing instrument.

## Shooting stars

Streaks are **simulated shared events**, not predictions of individual real-world meteors. Background activity is supplemented by seasonal Quadrantids, Lyrids, Eta Aquariids, Perseids, Orionids, Leonids, Geminids and Ursids. Their approximate annual peak dates, radiants and activity weights are tuning data, not a forecast of the year's observed rate. Published shower maxima vary between years, and ideal zenithal hourly rates are not promises of visible meteors.

An event's UTC time, Earth-centred anchor at 100 km altitude and travel direction derive from a deterministic ten-second slot. Events are generated for the Mediterranean region; each observer gets its own horizon and parallax. The stream never depends on camera orientation, frame rate or a captain's cell. At most two overlapping time slots are considered and at most one visible streak is drawn. Moonlight, clouds and daylight reduce visibility. Reduced motion suppresses streaks while astronomical time continues to advance.

Reference for meteor shower prediction limits and annual observing data: https://imo.net/files/meteor-shower/cal2026.pdf

## Verification

`frontend/packages/ocean/src/celestial.test.ts` checks positions against the independent NASA/JPL Horizons fixtures in `shared/data/astronomy/horizons-reference.json` at Venice on 2026-12-28 20:00 UTC. Positions must agree within 0.025 degrees; the Moon's apparent size and topocentric illuminated fraction are also checked. The fixture request uses `CENTER=coord@399`, `SITE_COORD=12.3155,45.4408,0`, `COORD_TYPE=GEODETIC`, `APPARENT=AIRLESS`, and `QUANTITIES=4,9,10,13` from https://ssd.jpl.nasa.gov/api/horizons.api.

Other deterministic checks cover the 2024 new and full Moon, orbital interpolation boundaries, backward capture clocks, harbour rotation, browser-clock independence, Polaris, Orion belt catalogue entries, year-boundary shower activity and meteor replay. `starField.test.ts` verifies the one-batch geometry, dated harbour rotation, planet suffixes and non-geographic fixture compatibility. Browser checks must compile the quad and dome shaders on WebGL 2 and inspect representative night, day and port views. Software-rendered browser tests prove correctness, not a hardware performance improvement.
