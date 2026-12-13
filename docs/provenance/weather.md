# Data provenance: live weather

The server's regional weather ([weather service](../weather-service.md)) comes from a third-party forecast. No weather data is committed to the repository except the trimmed test fixture described below.

## MET Norway (production)

| Item | Detail |
| --- | --- |
| Source | Locationforecast 2.0, compact variant: `https://api.met.no/weatherapi/locationforecast/2.0/compact` |
| Producer | The Norwegian Meteorological Institute (MET Norway). The game is not made or endorsed by MET Norway, Yr or NRK. |
| Licence | [Creative Commons 4.0 BY International](https://creativecommons.org/licenses/by/4.0/) and the [Norwegian Licence for Open Government Data (NLOD) 2.0](https://data.norge.no/nlod/en/2.0/). Both allow commercial use with attribution. Details: [MET Norway licensing and crediting](https://www.met.no/en/free-meteorological-data/Licensing-and-crediting). |
| Credit shown | "Data from MET Norway", with a link to the CC BY 4.0 licence. The weather API serves it as `attribution` (`backend/src/Weather/WeatherAttribution.php`). |
| Changes | The server takes the forecast step nearest to now, converts wind to the game's units, caps it at the gameplay limit (25 m/s) and derives Beaufort force and sea state. Cloud cover becomes a 0 to 1 fraction. The API states this in `attribution.changes`. |
| Stored | The last answer per point in `weather_forecast_cache`, and the derived hourly snapshots in `weather_snapshot` for 7 days. |
| Terms checked | 2026-12-13, on api.met.no. Summary in [weather-service.md](../weather-service.md#terms-as-verified-on-2026-12-13). |

## Open-Meteo (alternative, not used in production)

Open-Meteo data is CC BY 4.0 ("Weather data by Open-Meteo.com"), but its free API is for non-commercial use only. `WeatherAttribution` carries its credit for deployments that select it.

## Test fixtures

`backend/tests/Unit/Weather/fixtures/met-norway-compact.json` is a hand-written document in the shape of a compact answer: eight forecast steps with invented values, no copied MET Norway output. `observations.json` feeds the fixture provider with invented values as well.
