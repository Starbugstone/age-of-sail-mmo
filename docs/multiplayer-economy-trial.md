# Competing captains in the Mediterranean

## Reproduce the trial

Run from the repository root with PHP 8.3 and the backend Composer dependencies installed. No running service, account, provider key or database is needed.

```sh
php tools/economy/multiplayer-check.php
php tools/economy/multiplayer-trial.php > /tmp/maestrale-trial.json
```

The [runner](../tools/economy/multiplayer-trial.php) emits deterministic JSON in **soldi** on standard output and reports elapsed time and peak PHP allocation on standard error. The [checks](../tools/economy/multiplayer-check.php) exercise cash and capacity boundaries, competing orders for the same stock, food substitution, agreement with direct catch-up, accounting and a repeated two-day run. Every run also verifies cargo conservation by commodity and reconciles each captain's account and the fleet totals.

## What the simulation models

- Thirty UTC days from 15 December 2026, 1,440 half-hour bells. Each run has its own 12 markets. Everyone in the run shares a finite stock at each quay. Transactions at the same bell execute sequentially, ordered by a deterministic hash of captain number and UTC time. Initial departures are staggered over six hours. Captains act around the clock.
- Each ten captains include two Venice–Campalto traders, two Valencia–Oran traders and one trader each on Barcelona–Badalona, Naples–Torre Annunziata, Benicàssim–Oropesa del Mar and Alexandria–Al Burj. One fisher works Venice and one Alexandria. One of the Valencia traders starts with ten times the normal purse. The other nine each receive the usual 30,000 soldi. The 100-captain comparison gives everyone the normal purse while preserving all itineraries and action ordering.
- [Market projection](../tools/economy/multiplayer/Market.php) uses the server's event seed, listing rules, half-hour recovery, food consumption and substitution, local boats, weather-adjusted commercial deliveries and bulk pricing. An order saves the stock less its merchant contribution. A food order advances the entire substitution group. No ship reserves space or a price at its next port.
- The [sea model](../tools/economy/multiplayer/Sea.php) uses the reproducible [six-hour fronts](../tools/economy/weather-trial.php) from the food trial, covering all trading calls at the selected ports. The same weather drives players and NPCs. Player travel follows surveyed paths in an unmodified 120,000 kg capacity brig. The server pilot selects sailing, reefing, rowing or tacking using actual load and wind at every path segment and bell. Trading resumes on the first bell at or after arrival. This approximates a passage without simulating acceleration, collisions, shore manoeuvres or manual steering.
- [Traders](../tools/economy/multiplayer/Fleet.php) know both current boards. They choose the single load with the highest quoted margin among quantities whose last rounded bid beats its ask, constrained by cash, hold weight, available stock and buyer capacity. They sail empty if nothing qualifies. At arrival they sell at the actual price, including losses, keeping any excess aboard and retrying next bell. A sale uses proportional acquisition cost. This is a fixed-route crowding test. Human traders could diversify, rely on stale reports, or decline the voyage.
- Fishers sail to the daily coastal reef, try four full two-minute casts with five minutes between casts and return to sell at home. They check the ground at each cast, including after midnight. A catch enters the books on return and costs zero. Coastal fishing has no offshore bonus. Extra casts, refits, guns, bank fees, tolls, player-to-player payments and other purchases outside the market are excluded.

## Route saturation and coastal fishing

All profits below are realised over 30 days, in soldi. Per departure includes empty legs and voyages still at sea at closing. The mean per merchant includes both starting budgets.

| Captains | Merchant departures | Loaded | Profit per merchant departure | Mean per merchant | Mean per fisher |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 7,198 | 91.8% | 906.8 | 815,897 | 1,605,434 |
| 50 | 33,159 | 61.8% | 150.4 | 124,669 | 1,478,258 |
| 100 | 64,588 | 45.9% | 46.3 | 37,340 | 745,281 |

Without players, 34 of the 17,280 port observations were Famished. With ordinary trading, none of these twelve quays registered Famished after a bell in any of the four runs. These are actively served corridors. This result cannot predict shortages at all 1,005 towns.

The 50-captain fleet earned more total profit than the 100-captain fleet. A trader on Venice–Campalto earned 61,438 on average in the smallest run and **lost 15,770** in the largest. With 100 captains, Barcelona–Badalona still returned 181,016 per merchant and Valencia–Oran returned 81,800. Crowding can reverse the best choice of route even with accurate information at departure. The 100-captain fleet bought 5,684 powder kegs and 1,986 units of shot under the naval supply listings.

Fishers earned 83.3% of fleet profit at 100 captains. Their 7,241 departures came with 13,530 half-hour waits because the stalls could not take the whole catch. Their return per departure held up better than the number of trips. The trial rewards captains who can tend nets around the clock. Test realistic session lengths and merchants who switch routes before changing catch payouts.

## Silver and concentration

| Captains | Opening purse total | Sales credited | Purchases debited | Closing purse total | Unsold cost | Realised profit | Top 10% share at close |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 570,000 | 50,856,305 | 41,335,988 | 10,090,317 | 217,724 | 9,738,041 | 25.15% |
| 50 | 2,850,000 | 95,075,158 | 75,712,478 | 22,212,680 | 406,648 | 19,769,328 | 33.99% |
| 100 | 5,700,000 | 104,064,672 | 86,739,096 | 23,025,576 | 567,264 | 17,892,840 | 34.81% |
| 100 equal purses | 3,000,000 | 102,778,912 | 85,210,405 | 20,568,507 | 306,056 | 17,874,563 | 39.35% |

The 100-captain market added 17,325,576 spendable soldi. Opening cash plus sales minus purchases equals closing cash. Including unsold cargo at acquisition cost reconciles the difference to realised profit. This measures the player side of market payments. The hypothetical starting purses are excluded from net creation, and the trial cannot establish game-wide inflation without other spending.

The top decile is selected by closing cash plus unsold cost. Its members can differ from the initially wealthy group. With extra capital, the ten designated Valencia captains earned 96,477 each versus 69,450 for the same captains in the equal-purse run, up 38.9%. Yet total fleet profit grew by only 0.1%. The starting capital mattered much more to those traders than to aggregate production.

## Can one buyer empty a town?

The [separate buyout trial](../tools/economy/multiplayer/Buyouts.php) puts one captain in each of three villages with a single calling lane and in Venice. On each of the first 48 bells the buyer loads all affordable grain, then fresh fish and then salted fish, subject to availability and remaining hold mass. Each trial starts from the same stocks and weather. Each buyer keeps the cargo aboard without reselling or receiving more money. The control leaves all stalls untouched. Recovery is time from the final scheduled buying bell to the first bell with at least 90% of the control's combined food units. A zero means the town already met that condition.

| Town | Empty bells, 30,000 purse | Empty bells, 300,000 purse | Spent from larger purse | Recovery, larger purse |
| --- | ---: | ---: | ---: | ---: |
| Benicàssim | 6 | 48 | 116,499 | 7.5 h |
| Sant Antoni de Portmany | 8 | 48 | 92,608 | 10.5 h |
| Los Alcázares | 0 | 48 | 192,513 | 8.5 h |
| Venice | 0 | 0 | 299,886 | 0 h |

**One well-funded buyer can keep every listed food empty at the sampled village bells.** The most cargo needed was 26,835 kg. All 48 village shortage readings in each wealthy run were additional to the untouched control. Venice never became Famished. Merchants can still arrive between bells. These observations establish the ability to deny stock at sampled times, without establishing that resale or price manipulation would earn a profit. The villages recovered naturally once purchases stopped.

## Execution cost and scope

Two local PHP 8.3.6 CLI runs with a 512 MiB limit produced byte-identical JSON. The complete comparison took 89.72 and 121.51 seconds, both peaking at 50.0 MiB of PHP allocation on a development machine with other checks running. Both runs included the no-player control, four trading fleets and the buyout cases. They ran in one process with no live accounts or network traffic. HTTP latency, database lock contention and shared-host capacity require separate measurement.

## Local database workload

The [workload script](../tools/economy/market-workload.php) boots the test kernel on a migrated local MariaDB schema. From the repository root with the development services running, use

```sh
docker compose -f .docker/compose.yaml --env-file .docker/.env exec -T -u app -e APP_ENV=test -e APP_DEBUG=0 php php -d memory_limit=512M ../tools/economy/market-workload.php
```

Connection-local temporary tables shadow the market, book, assignment, voyage clock and weather records for this process. Closing the connection removes them. The script publishes 145 synthetic half-hour weather updates, then rotates through Venice, Barcelona, Alexandria, Valencia, Oran and Badalona. Board reads use the real port market. The bulletin reads an empty observation book. The grain operation acquires the stock locks and rolls back before any purchase. It excludes the captain, wallet, receipt and ledger work of a full trade.

One local run with other tests sharing the machine measured these elapsed times in milliseconds. Each cell gives the median and 95th percentile of sequential operations within the batch.

| Batch | Local board | Harbour bulletin | Grain lock and rollback |
| ---: | ---: | ---: | ---: |
| 10 | 15.8 / 21.4 | 6.5 / 11.7 | 14.4 / 24.4 |
| 50 | 19.2 / 41.0 | 6.2 / 8.8 | 22.6 / 32.2 |
| 100 | 17.8 / 27.5 | 5.4 / 7.3 | 15.7 / 22.0 |

The separate regional food report took a median 127.6 ms over six requests. One cold freight lookup across 48 ports took 16.6 ms and the warm lookup took 3.8 ms with an in-memory cache and no weather history. On cache misses, the request now decodes the route catalogue only once. Weather publication took a median 506.8 ms. A single map-wide survey of 6,923 listings in 1,005 towns took 1,077 ms. Peak PHP allocation for the process was 84 MiB.

These are service timings from one PHP process. A batch of 100 means 100 successive calls. Concurrent requests, mature books, lock waits, HTTP overhead, shared-host resources and the full cost of combining the reports in a single request remain unmeasured.
