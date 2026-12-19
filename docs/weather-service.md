# Regional weather and daylight service

The server keeps one weather snapshot per Mediterranean region and calculates sunrise and sunset from each region's real position. It implements the [weather and daylight design](architecture.md#mediterranean-weather-and-daylight) and the [2026-12-12 decision](decisions.md#2026-12-12--live-mediterranean-weather-and-daylight). Code: `backend/src/Weather/`. Production reads **MET Norway** Locationforecast 2.0 ([provider](#provider), chosen 2026-12-13). Development machines default to `WEATHER_PROVIDER=none`, so every region reads the fallback preset and nothing calls the network unless someone opts in. Tests read a fixture file.

| Part | Where |
| --- | --- |
| Regions, scene lookup, shared rules | `shared/data/world/weather-regions.json` |
| Wind normalisation, Beaufort, sea state | `WindObservation`, `Beaufort`, `WeatherRules` |
| Sunrise, sunset, solar elevation (NOAA) | `Solar`, reference `shared/weather/solar.mjs`, fixture `shared/data/ocean/solar-parity.json` |
| Providers | `WeatherProvider`, `MetNorwayProvider` (production), `FixtureProvider`, `OpenMeteoProvider`, chosen by `WeatherProviders` |
| Provider forecast cache | `ForecastCache`, `DbalForecastCache`, table `weather_forecast_cache` |
| Player-facing credit | `WeatherAttribution`, served as `attribution` |
| Half-hour publication | `WeatherRefresher`, run by `app:cron:run` and `app:weather:refresh` |
| Storage | `WeatherStore` (DBAL), tables `weather_refresh` and `weather_snapshot` |
| Read side | `RegionalWeather::snapshotAt()`, `RegionalWeather::regionForScene()`, `GET /api/v1/weather/region` |

## Units and conversions

Conventions follow [wind-physics.md section 2](wind-physics.md#2-units-vectors-and-sign-conventions-binding).

| Quantity | Stored and served as | Rule |
| --- | --- | --- |
| Wind direction | `wind_from_deg` in [0, 360); `fromRad` in [0, 2π) | The bearing the wind blows **from**, clockwise from true north. 360° becomes 0°. Below 0° or above 360° is refused. |
| Sustained wind | `speedMs`, m/s | km/h ÷ 3.6, kn × 1852/3600, mph × 0.44704. Negative or nonfinite is refused. Capped at `gameplayWindCapMs` (25 m/s, Beaufort 10). Stored and served as observed; the sails drive with the lifted [sailing wind](wind-physics.md#sailing-wind-floor). |
| Calm | `speedMs = 0`, `fromRad` may be null | Zero speed is accepted without a bearing. A nonzero speed without a bearing is refused. Missing speed is refused. |
| Gust | `gustMs`, m/s, or null | Kept separate. Dropped when not above the sustained speed. Not capped. No gameplay rule reads it; the [gust multiplier](wind-physics.md#10-regional-weather-and-gusts) stays a client and planner concern. |
| Beaufort | integer 0 to 12 | Same limits as `beaufort()` in `frontend/packages/contracts/src/math.ts`. |
| Sea state | `calm`, `breeze`, `rough`, `storm` | From sustained wind; thresholds below. The ids are the presets of `shared/data/ocean/weather.json`. |
| Cloud cover | 0 to 1, or null | Provider percent ÷ 100 (MET Norway `cloud_area_fraction`, Open-Meteo `cloud_cover`); values outside 0 to 100 % are dropped. |
| Precipitation | mm over the provider interval, or null | MET Norway: `next_1_hours`, or `next_6_hours` when the hourly amount is absent (common outside the Nordics). |
| Times | integer UTC milliseconds | Server clock (`ClockInterface`). Provider times must be UTC: MET Norway `2026-12-13T12:00:00Z`, Open-Meteo `timezone=GMT`, `timeformat=unixtime`. |

Roadmap fixture: a wind from 240° at 18 kn becomes `fromRad` 4.1887902047863905 and 9.26 m/s, Beaufort 5, sea state `breeze`. A shift from 359° to 1° is a 2° clockwise turn through north.

| Sea state | Sustained wind (tuning default) | Beaufort |
| --- | --- | --- |
| calm | below 5.5 m/s | 0 to 3 |
| breeze | 5.5 to 10.8 m/s | 4 to 5 |
| rough | 10.8 to 13.9 m/s | 6 |
| storm | 13.9 m/s and above | 7 and above |

The fallback preset is a north-westerly (the *maestrale*) from 315° at 12 kn (6.17 m/s), sea state `breeze`. These values sit in `rules` in `weather-regions.json` so the browser can read the same numbers.

## Region lookup

The [Mediterranean chart](mediterranean.md) uses 743 points. `weather-regions.json` supplies 99 sea cells and 16 original harbour points. The manifest registers the geographic scene. Its sibling `weather.json` adds 354 town stations and 274 points on a one-degree sea grid and a coarser inland grid, skipping points close to existing stations.

- **Cells** are 2° × 2°. The id names the south-west corner: `med-38n-18e` covers 38–40° N, 18–20° E. Only cells with sea are listed. Each cell's `lat`/`lon` is a point at sea inside the cell; the loader refuses a point outside its cell.
- **Ports** use the 370 original town reference stations, including separate points at Tunis and La Goulette. The 675 additional settlements use the same spatial interpolation as a ship at their coordinates. Adding a village costs no extra upstream calls.
- Every region has an IANA `timeZone` for local clock display. Open-sea cells use the nearest coast's zone.

`RegionalWeather::regionForScene($sceneId, $x, $z)` reads `scenes`:

| Scene kind | Lookup |
| --- | --- |
| `fixed` | One region for the whole scene. The retired lab fixture `sea:lab-region` and its ports `port:velastra` and `port:torre-grigia` map to `med-38n-18e`, the open Ionian Sea between Calabria and the Ionian Islands (38.6° N, 19.3° E). |
| `geo` (`sea:mediterranean`) | The manifest supplies the origin and symmetric bounds. Convert world metres to latitude and longitude using the [chart projection](mediterranean.md#shared-chart-contract). The older cell lookup remains available to callers needing a coarse region id. |

The API and movement planner use `RegionalWeather::atPosition()`. Fixed scenes use one snapshot. Geographic positions use up to six stations with inverse-distance weights tapering to zero at the seventh station's distance. An exact station match has full weight. One indexed query reads at most two revisions for each neighbour. Interpolate wind as east and north components to handle north crossings and opposed winds. Ease between successive publications over five minutes, derive sea state from the result and interpolate available gust, cloud and precipitation values. The nearest point supplies the station id and time zone. Solar times use the actual location. An unknown scene returns 404 and a position outside the chart returns 400.

### Admin map

`/admin/weather`, its coastline and its station feed require `ROLE_ADMIN`. Search by name or id, filter by town or freshness, select a point, or zoom for wind arrows. The page shows published station values before spatial blending. The view refreshes every five minutes while visible. Reloading reads the database and never triggers a provider request.

## Data model

Migration `Version20261213170000`, additive. Entities in `src/Weather/Entity/` exist only for schema validation; reads and writes use DBAL.

`weather_refresh`, one row per refresh:

| Column | Meaning |
| --- | --- |
| `revision` (PK) | 1, 2, 3... One revision per refresh, shared by every region. |
| `started_at_ms` | Refresh start. The cron freshness check reads it. |
| `effective_at_ms` | When the revision takes effect (see [refresh](#refresh)). |
| `next_refresh_due_ms` | `started_at_ms + 1 h`. A hint, not a boundary. |
| `provider` | `met-norway`, `open-meteo`, `fixture`... |
| `regions_fresh`, `regions_stale`, `regions_fallback` | Counts for this revision |
| `error` | First problem and the count, or null |

`weather_snapshot`, one row per region per revision, primary key (`revision`, `region_id`), index (`region_id`, `effective_at_ms`):

| Column | Meaning |
| --- | --- |
| `effective_at_ms` | Copy of the revision's effective time |
| `observed_at_ms`, `fetched_at_ms` | Provider observation time and fetch time; null for the fallback preset |
| `wind_from_deg`, `wind_speed_ms`, `gust_ms` | See [units](#units-and-conversions) |
| `sea_state`, `cloud_cover`, `precipitation_mm` | |
| `source` | Provider name, or `fallback` |
| `stale` | 1 when the row repeats an older observation or is the fallback preset |

`weather_forecast_cache` (migration `Version20261213180000`, additive), one row per provider and coordinate, primary key (`provider`, `coord_key`):

| Column | Meaning |
| --- | --- |
| `coord_key` | The point as sent, latitude and longitude truncated to 4 decimals: `38.6,19.3` |
| `body` | The decoded response (MEDIUMTEXT; a compact forecast is about 30 to 60 kB, so 743 rows would hold roughly 22–45 MB) |
| `expires_at_ms` | The `Expires` header, or null |
| `last_modified` | The `Last-Modified` header exactly as received, sent back as `If-Modified-Since` |
| `fetched_at_ms` | The last 200 or 304 for this point |

Only the refresh writes it, under the refresh lock, with one upsert per answer. Rolling back drops the table; the next refresh then asks again for every region it reaches. Published history is untouched.

**Retention.** The cron deletes refreshes that started more than 7 days ago (`app.weather.retention_days`), in batches of 5,000 snapshot rows, and always keeps the newest revision. At 743 stations per half hour this holds about 250,000 snapshot rows. Rows are never updated, so history is immutable.

**Rollback.** `down()` drops both tables; regions then read the fallback preset until the next refresh publishes revision 1 again. Movement plans store their own wind, so dropping history does not change accepted travel. An older release ignores the tables.

## Refresh

`app:cron:run` (every 5 minutes) finishes its housekeeping, then calls `WeatherRefresher::refresh()`. `bin/console app:weather:refresh [--force]` runs the same refresh by hand.

1. `WEATHER_PROVIDER=none` returns at once: nothing is written.
2. A non-blocking lock (`app-weather-refresh`, flock, 120 s TTL) skips the run if another refresh is active. The cron's own lock already prevents overlapping cron runs.
3. MET Norway checks one of six groups each tick. A hash of each id distributes neighbouring points across groups. Shuffle the group each time and delay each due request randomly by 25–175 ms. Waves have up to four requests, starting at least 500 ms apart. Respect both cache deadlines. A missed cron slot waits for its next turn.
4. The first tick in each UTC half hour publishes all 743 stations from the cache in batches of 50. Other ticks finish after checking the assigned group. `--force` bypasses the publication gate only. Each HTTP request has a 5 s idle timeout and 12 s duration limit. No new request starts after the 40 s refresh budget. A cold start needs six healthy ticks to populate every cache entry, then a publication for the readings to appear. During warm-up, missing readings use the normal fallback.
5. Each observation is checked: observed no earlier than 3 h before the start and no later than 30 min after the fetch, not older than the region's last published observation, and valid under [the wind rules](#units-and-conversions). One bad region does not affect the others.
6. One transaction writes the refresh row and all 743 snapshot rows. The newest `weather_refresh` row is locked (`SELECT ... FOR UPDATE`) to number the revision, and the primary key refuses a second publisher. Readers see every region of a revision or none.

**Effective time.** A revision takes effect at its publish time (the end of the fetch), and always at least 1 ms after the previous revision. The observation time is stored separately (`observed_at_ms`). This differs from "effective time = observation time" on purpose: observation times sit up to an hour either side of the fetch, and backdating would change what `snapshotAt()` answers for an instant that already passed. With this rule, the answer for any past instant never changes, so completed travel is never rewritten.

At the current station count, up to 124 points are checked per tick and 744 rows are inserted per publication. A check of a valid cache entry makes no upstream request. Hosting capacity and live-provider latency still need measurement.

## Failure, stale data and fallback

| Case | Result |
| --- | --- |
| Provider times out, answers an HTTP error, or returns a malformed body | The batch's regions repeat their last good row with `stale = 1`, same values and observation time. `error` records the reason. Retried next hour. MET Norway handles this per point: only the failed point repeats its last row, and its cache is not overwritten. |
| MET Norway answers 429 (throttled) | No new request starts in this refresh; answers already in flight are still used. Regions not fetched repeat their last row, stale. The publication interval makes the next try an hour later. |
| MET Norway answers 403 | Same as 429, and an error is logged: the User-Agent is missing or rejected, or a coordinate has too many decimals. A configuration problem, not an outage. |
| `WEATHER_MET_NO_USER_AGENT` is set to an empty string | The provider refuses before sending anything ("set WEATHER_MET_NO_USER_AGENT to 'Maestrale/<version> <contact URL or email>'"). Every region repeats its last row or the fallback. |
| One location is invalid (missing speed, nonzero wind without bearing, negative or nonfinite value, bad bearing, too old, in the future) | That region repeats its last good row, stale. The others publish normally. |
| A region has no good observation in the last 24 h (`app.weather.last_good_max_age_ms`), or never had one | Fallback preset row: `source = fallback`, `stale = 1`. |
| No refresh has ever run, or `WEATHER_PROVIDER=none` | `snapshotAt()` returns revision 0 with the fallback preset, `stale = true`. Nothing is stored. |
| A refresh is missed (cron stopped, provider disabled later) | `snapshotAt()` keeps serving the newest revision and reports `stale = true` once `now > next_refresh_due_ms + 1 h`. |
| Database error during publish | The transaction rolls back; the previous revision stays current. The cron run fails visibly after its housekeeping. |
| Two refreshes at once (manual run during cron) | The second sees the lock and reports "another refresh is running". |

Daylight never depends on the provider: it is calculated on every read, so it keeps advancing through an outage.

## Daylight

`Solar` implements the NOAA solar calculator: sunrise and sunset when the sun's upper limb crosses the horizon (zenith 90.833°, one refinement), solar noon, and apparent solar elevation with NOAA's refraction correction. `snapshotAt()` takes the region's local calendar day at `$nowMs` (from its `timeZone`) and returns that day's sunrise and sunset as UTC milliseconds. On a polar day or night, which cannot happen in the Mediterranean, both are null.

`shared/weather/solar.mjs` drives the Mediterranean sky and the Node reference fixtures. `node tools/weather/solar-parity.mjs` regenerates `shared/data/ocean/solar-parity.json` (8 points × 6 dates, including solstices, equinoxes, a leap day and two polar cases), and `--check` fails if the file is out of date. PHPUnit replays the fixture within 1 s and 0.0001°. The Node tests also compare Athens on the June solstice with published almanac times (within 3 minutes).

## Configuration

Environment variables (defaults in `config/packages/weather.yaml`):

| Variable | Default | Meaning |
| --- | --- | --- |
| `WEATHER_PROVIDER` | `met-norway` in prod (`when@prod`), `none` in dev, `fixture` in test | `none`, `fixture`, `met-norway` or `open-meteo` |
| `WEATHER_MET_NO_URL` | `https://api.met.no/weatherapi/locationforecast/2.0/compact` | MET Norway Locationforecast 2.0, compact variant |
| `WEATHER_MET_NO_USER_AGENT` | `Maestrale/0.1 https://maestrale.starbugstone.com/` | Identifies the game to MET Norway: name/version and the game's website as the contact. Override it in `.env.local` if the contact changes; an empty value makes the provider refuse to run. |
| `WEATHER_FIXTURE_PATH` | `tests/Unit/Weather/fixtures/observations.json` | File read by `FixtureProvider` |
| `WEATHER_OPEN_METEO_URL` | `https://api.open-meteo.com/v1/forecast` | Alternative provider. The free endpoint is for **non-commercial use only**. A paid plan uses `https://customer-api.open-meteo.com/v1/forecast`. |
| `WEATHER_OPEN_METEO_API_KEY` | empty | Paid plans only. Put it in `.env.local` or the secrets vault, never in git. |

Tuning parameters (`app.weather.*`) set the batch size, timeouts, refresh budget, publication interval, observation window, last-good age, stale grace and retention, and for MET Norway the concurrency, wave interval, minimum refetch interval and spread. All numbers are tuning defaults.

**Production needs nothing else.** `APP_ENV=prod` selects `met-norway` with the committed User-Agent. The only requirement is that `app:cron:run` keeps running every 5 minutes. To turn live weather off in production, set `WEATHER_PROVIDER=none`.

## API

`GET /api/v1/weather/region?scene=sea:mediterranean&x=-232997&z=827240`, signed-in players only (`#[IsGranted('ROLE_USER')]`; 401 otherwise). It reads the database only. Answer:

```json
{
  "serverTimeMs": 1797163200000,
  "weather": {
    "regionId": "med-38n-18e", "revision": 12, "effectiveAtMs": 1797163201000, "nextRefreshDueMs": 1797166800000,
    "seaState": "breeze", "wind": { "fromRad": 4.1887902047863905, "speedMs": 9.26 }, "gustMs": 13.89, "beaufort": 5,
    "stale": false, "source": "met-norway", "observedAtMs": 1797163200000, "cloudCover": 0.4, "precipitationMm": 0,
    "attribution": { "text": "Data from MET Norway", "provider": "The Norwegian Meteorological Institute (MET Norway)",
      "licence": "CC BY 4.0", "licenceUrl": "https://creativecommons.org/licenses/by/4.0/",
      "changes": "Gameplay wind, Beaufort force and sea state are derived from the forecast." },
    "sunriseMs": 1797141106135, "sunsetMs": 1797175322516, "timeZone": "Europe/Athens"
  }
}
```

`wind` matches `RegionalWeatherSnapshot` in `frontend/packages/contracts/src/model.ts`; `waveSeed` is not served yet. `attribution` is the credit any view showing this weather must display ([attribution](#attribution)); it is null for the fallback preset and the fixture, and stays set on a stale row that repeats provider data. The TypeScript contract does not declare it yet. Errors: 400 `invalid_query` (missing scene, non-numeric or nonfinite `x`/`z`), 404 `unknown_scene`. The endpoint has no rate limiter of its own: it costs one indexed query. The architecture's target is to carry the snapshot inside the normal movement sync responses instead.

## Provider

**MET Norway Locationforecast 2.0, chosen on 2026-12-13** ([decision](decisions.md#2026-12-13--met-norway-for-live-weather)). Its data is free under **CC BY 4.0** and **NLOD 2.0**, which allow commercial use, so the choice holds if the game later takes payments or shows ads. Open-Meteo's free tier is non-commercial only; `OpenMeteoProvider` stays as an alternative for non-commercial deployments or with a paid plan.

### Terms as verified on 2026-12-13

These are the points checked on api.met.no that day. Check them again before changing the request pattern.

| Rule | How the provider meets it |
| --- | --- |
| HTTPS GET `/weatherapi/locationforecast/2.0/compact?lat=..&lon=..&altitude=0`. Coordinates with 5 or more decimals get 403. | `MetNorwayProvider::coordinate()` truncates toward zero to 4 decimals and drops trailing zeros (`38.6`, `-5.3567`). `altitude=0`: sea-level reference throughout the chart. |
| An identifying `User-Agent` (app name/version plus a contact URL or email) is required; missing or generic agents get 403. | `WEATHER_MET_NO_USER_AGENT`, default `Maestrale/0.1 https://maestrale.starbugstone.com/`. Empty means no request at all. |
| Never repeat a request for the same coordinates before its `Expires`. | A cached point is asked again only after `Expires`. |
| Revalidate with `If-Modified-Since` set to the exact previous `Last-Modified`; 304 means reuse the cached body. | The stored header string is sent back unchanged; a 304 reuses the body and renews `Expires` and the fetch time. Without a stored `Last-Modified` no `If-Modified-Since` is sent. |
| Support gzip and redirects. | Symfony HttpClient negotiates and decodes gzip; up to 3 redirects are followed. |
| Total traffic well under 20 requests/s; spread requests rather than bursting. | Waves of at most 4 requests in flight, started at least 500 ms apart: at most 8 requests/s, and only while the refresh runs. |
| Outside the Nordics data updates about 4 times a day, so identical requests should not repeat more often than every 3 hours. | A point is also not asked again before 3 h (`min_refetch_ms`) plus a fixed per-point share of another 3 h (`refetch_spread_ms`, from a CRC of the key). Each point is refetched every 3 to 6 hours, subject to expiry and the next assigned slot. |
| Credit "Data from MET Norway" (The Norwegian Meteorological Institute) with a link to the licence, and indicate changes. Do not present the service as made by Yr, NRK or MET. | `WeatherAttribution` and the API's `attribution` field; [provenance entry](provenance/weather.md). |

Fields read, from `properties.timeseries[]` (sorted by UTC `time`): `data.instant.details.wind_speed` (m/s at 10 m, 10-minute mean), `wind_from_direction` (degrees the wind blows **from**, 0 = north, 90 = east), `cloud_area_fraction` (%), `wind_speed_of_gust` (m/s, often absent globally, then null), and `precipitation_amount` (mm) from `next_1_hours`, else `next_6_hours`. The speed unit comes from `properties.meta.units.wind_speed`. A 200 whose body has no timeseries, or whose `geometry` is more than 0.01° from the requested point, is refused and not cached. A 203 (deprecated or beta product) is used and logged.

### Forecast cache

One request returns a forecast for about ten days, so the provider stores each answer in `weather_forecast_cache` and every half-hour publication reads the step for "now" from it. Per point and refresh:

1. A point whose cache has not run out (before `Expires` and before its 3 to 6 h interval) costs no request.
2. Otherwise the point is requested, conditionally when a `Last-Modified` is stored. A 200 replaces the row; a 304 keeps the body and renews `Expires` and `fetched_at_ms`. Any other answer leaves the cache unchanged. After one scheduling round past renewal, publication uses stale or fallback data.
3. The observation is the **latest timeseries step whose time is at or before now + 30 min** (`app.weather.max_observation_lead_ms`). `observedAt` is that step's time.

The store is a database table, not the Symfony filesystem cache. The table survives deploys and `cache:clear`, so a deploy never makes the game repeat a request before its `Expires`. It is visible to SQL and to the existing DBAL code, and the functional tests can check it across kernel boots (the test environment's `cache.app` is an in-memory array). Shared hosting already provides MariaDB; the extra cost is one additive migration and the cache size estimated above.

**Lead and age limits.** MET Norway's global forecast has 1-hour steps over the short range and 6-hour steps further out. With hourly steps, "latest step at or before now + 30 min" is the step nearest to now, so the lead went from 15 to 30 minutes; at 15 minutes a refresh at 12:40 would have picked the 12:00 step over 13:00. Open-Meteo's 15-minute `current` values are never more than a few minutes ahead, so the wider lead changes nothing for it. The 3-hour age limit stays: the cached forecast is never older than about 6 hours, and its hourly steps always include one within the last hour. A step older than 3 hours means the body lacks hourly steps for now, and the region repeats its last row rather than publishing it.

### Attribution

Any view that shows provider weather must show the `attribution` text with a link to the licence and note that wind and sea state are derived. The atlas and admin map show the credit. Credits and licence: [provenance/weather.md](provenance/weather.md).

### Other providers considered

| Provider | Why not the default |
| --- | --- |
| Open-Meteo forecast API (implemented, `open-meteo`) | Free tier is **non-commercial only** (about 10,000 calls a day; each coordinate counts). Commercial use needs a paid plan, the customer endpoint and `WEATHER_OPEN_METEO_API_KEY`. Data CC BY 4.0, credit "Weather data by Open-Meteo.com". |
| OpenWeatherMap | Per-minute and monthly caps on the free tier; One Call 3.0 needs a card on file. Not implemented. |
| Copernicus / ECMWF open data | GRIB files of tens of MB: too heavy for a 5-minute PHP cron on shared hosting. Not implemented. |

## Consuming it

The [movement planner](movement-sync.md#planner-server) takes its wind from `App\Movement\MovementWind`. Geographic charts marked `weather: regional` always sample the local field. For the lab, `MOVEMENT_WIND=forecast` (the default) plays `shared/data/ocean/lab-weather.json` through `WindClock`. With `MOVEMENT_WIND=regional` it follows steps 1 to 4 below: the region of the ship's pose at `t0`, the snapshot in effect then, wind rounded to 0.1° and 0.01 kn, `rev` = the snapshot revision. Steps 5 and 6 are still open: plans do not carry `regionId` yet, and join and sync do not include the full snapshot. The original plan:

1. Inject `App\Weather\RegionalWeather` where `WindClock` is used.
2. For a plan starting at `t0` in scene `$sceneId` at pose `(x, z)`: `$snap = $weather->atPosition($sceneId, $x, $z, $t0)`.
3. Map `$snap` to the planner's wind: `fromRad = $snap->fromRad ?? 0.0`, `speedMs = $snap->speedMs`, `sea = $snap->seaState->value`, `rev = $snap->revision`. Store `regionId` and `rev` in the plan's `wind` field so every browser renders from the same revision.
4. Do not clip plans at `nextRefreshDueMs`. Revisions appear at publish time, which is not known in advance. A plan issued before a publish keeps its revision until it ends (at most `segmentMaxMs`, 30 s), and the next plan or renewal reads the new revision. Completed travel is never re-evaluated.
5. Include `$snap->toArray()` with server UTC in join and sync responses on entry, region change and reconnect, as [architecture.md](architecture.md#mediterranean-weather-and-daylight) asks. A region change is a change of `regionForScene()` between two plans.
6. Keep `WindClock` for the single-player lab, or behind a flag while `WEATHER_PROVIDER=none`: with no provider, every region reads the steady fallback preset, so the lab's scripted storms only come from `WindClock`.

The TypeScript side still needs its share of the roadmap fixtures (240° at 18 kn → 9.26 m/s and Beaufort 5 in the browser). The browser tests replay the solar elevation fixture.

### NPC passage history

Apply migration `Version20261219090000` before updating the application and cron. Each publication uses the existing locked weather revision and the same database transaction. A failure rolls back both the snapshots and the new fleet positions. The publisher reads the active assignments and writes compressed blocks of 16 lanes to `npc_passage`. The live roster stores each ship's sailing time, speed percentage, last departure and assignment revision. Reassigning a ship gives it a new schedule. Each carrier clock is keyed by both ship and revision so an earlier assignment can still explain an older delivery.

Movement sync fetches the latest roster blocks for nearby lanes. The last five publications retain the full roster. For market queries the archive keeps a separate nine-byte entry per trading ship per publication, with 64-bit big-endian sailing milliseconds and a one-byte speed percentage. All ships in an unchanged block share its frame strings in memory. Publication prunes up to 5,000 old blocks per refresh while retaining the 14-day journal horizon plus 72 hours of freight history and one preceding anchor. No ledger, wallet or inventory writes occur here. There is no additional scheduled task.

For rollback stop the new publisher, restore the previous application and run the migration down. Dropping this derived history restores scheduled fleet positions. Current projected quotes can shift. Stored observations, orders and ledger entries survive. A later upgrade starts new clocks from the ordinary timetable.

### Sky on the client

The painted sky follows the observed cloud cover and rain. It is visual only: no movement, economy or wind rule reads these values.

**Wire.** `MovementWind` copies the snapshot's `cloudCover` (0 to 1, rounded to 0.01) and `precipitationMm` (rounded to 0.1 mm) into `Wind`. The sync answer's `wind` and stored plans carry them as `cloud` and `rain` only when the snapshot has a cloud reading. The lab forecast (`MOVEMENT_WIND=forecast`) and the fallback preset send neither, and the browser then keeps the sea-state preset sky. `parseWind` refuses `cloud` outside 0 to 1 or negative `rain`. The town preview reads the same two fields from `GET /api/v1/weather/region`. MET Norway's amount is for the next hour, or for six hours when the global forecast lacks the hourly step. The sky treats both as an hourly amount, so a six-hour amount over-states the rain.

**Mapping** (`observedSky()` in `frontend/packages/ocean/src/weather.ts`, numbers in `shared/data/ocean/sky.json`):

| Value | Rule |
| --- | --- |
| `cloudCover` (the shader's cover) | Interpolated from `coverCurve`, measured so the cloud deck covers the observed fraction of the sky at least 30° up. 0 % shows a clear sky; the deck alone reaches about 84 %. |
| `overcast` (grey deck, dim sun) | 0.6 × smoothstep(0.7, 1, cloud), plus 0.3 × rain weight × cloud, at most 0.96. A dry overcast is grey; rain on a full sky approaches the storm preset. Scattered cloud stays bright. |
| `precipitation` (rain drawn) | 0.9 × smoothstep(0.1 mm, 4 mm, rain). |

Sea state still sets the waves, breaking and visibility. With a reading, a mistral (storm sea under a clear sky) keeps its clear sky.

**Transition.** A new reading only moves the target. The painted values close on it exponentially with a 20 s time constant (`approachSec`), every frame, so readings every poll or every half hour give one continuous change. The first reading after joining applies at once. If readings stop (fallback), the sky eases back to the sea-state preset. Server-side easing between publications (five minutes) and between stations still applies before this.

**In port.** The quay opens with the ship’s current cloud and rain reading. While docked it follows subsequent readings from the sailing session. A walking tour from the chart uses the destination preview’s weather snapshot instead. Both town views calculate the sun from the voyage clock and the town’s coordinates, with its bearing turned into the harbour’s local axes. Reduced motion holds cloud drift and water animation still while daylight and weather continue to change.

**Drifting clouds** (`CloudDrift`, `frontend/packages/ocean/src/cloudDrift.ts`). The atlas is a view from below of a curved deck that repeats every tile (`art/bake.py`). Both shaders project a view ray onto that deck (`deckPoint`), shift the point by the drift and project it back (`deckRay`), so clouds overhead cross the sky fastest and clouds near the horizon slowest. The deck moves downwind, veered 15° with height, at 1.6 × the surface wind over a 1500 m deck: about 0.5° a second overhead in a 13 m/s wind aloft. The atlas is sharp only near its own zenith. The drift is therefore read less a whole number of tiles, which shows the same clouds. When it passes half a tile, a second view on the nearer tile fades in over 24 s. Both views are drawn only during that fade. A step longer than the fade (`control.step()`, a hidden tab) re-anchors at once. Reduced motion holds the clouds. `art/measure_deck.py` fits the deck height (93 voxels: tile period 2.75 deck heights, curvature 0.00837) and the cover curve from the atlas. Rerun it after a re-bake. Shifted views agree with a correlation of 0.62–0.72 across elevation bands. The fade therefore also reads as the clouds changing shape.

The [cloud shadows](sea-rendering.md#cloud-shadows-and-sheltered-whitecaps-17-december-2026) on the sea and the hills subtract the same drift from a flat copy of the deck, so they move with the clouds and hold still under reduced motion.

The lab sets a reading with `control.setEnvironment({ cloud, rainMm })`, and `cloud: null` returns to the preset.

## Open maintainer decisions

| Decision | Current safe default |
| --- | --- |
| Gameplay wind cap (25 m/s) and sea state thresholds | Tuning defaults in `weather-regions.json` |
| Fallback preset (315°, 12 kn) | As stated |
| Whether the lab chart stays the Ionian cell, and how the future Mediterranean chart maps to latitude and longitude (`geo` scene origin) | Lab is `fixed` to `med-38n-18e` |
| Retention of weather history (7 days) | As stated |
| Whether gusts from the provider should feed the gust multiplier or stay display-only | Display-only |

## Tests

| What | Command |
| --- | --- |
| Wind rules, Beaufort, sea state, solar parity, catalogue, Open-Meteo and MET Norway adapters (`MockHttpClient`, no network; MET fixture `tests/Unit/Weather/fixtures/met-norway-compact.json`) | `vendor/bin/phpunit tests/Unit/Weather` |
| Refresh publish and atomicity, stale and fallback, `snapshotAt()` by time, daylight, cron skip and retention, API | `vendor/bin/phpunit --filter Weather` |
| MET Norway through the refresh: one request per region, half-hourly reads from the cache table, throttling, the default User-Agent | `vendor/bin/phpunit tests/Functional/MetNorwayRefreshTest.php` |
| JavaScript solar reference and fixture freshness | `node --test tools/weather/` |
| Observed sky on the wire, mapping, transition and drift | `vendor/bin/phpunit --filter 'MovementWind\|PlanWindSky'`; Vitest `packages/ocean/src/weather.test.ts`, `cloudDrift.test.ts`, `packages/net-sync` |
