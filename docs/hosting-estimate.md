# What a call costs, and an estimate for the host

**All measurements here are local.** A load test on the real account [needs the maintainer's approval](architecture.md#capacity-and-monitoring).

## Server savings measured on 28 December 2026

These local runs compare `1d9148b4` with the changes to polling, away ships, weather, cargo and cron. They do not update the 23 December hosting estimates. One signed-in captain used the same Venice berth, account book and database on both versions. Local Apache containers ran PHP 8.3.38 with warm OPcache, production Symfony settings and optimised class maps. MariaDB 10.6 held one fleet publication and 336 half-hourly copies of a fixture at 743 weather stations. No request went to a weather provider or the host.

| Call | Samples per version | Statements before → after | Rows read before → after | Median PHP CPU ms before → after |
| --- | ---: | ---: | ---: | ---: |
| Still ashore, per sync | 24 / 12 | 16.3 → 16.7 | 68.2 → 70.4 | 22.0 → 29.5 |
| Local board | 6 | 18 → 14 | 356 → 20 | 14.4 → 12.0 |
| Leads | 6 | 17 → 13 | 355 → 19 | 15.7 → 14.4 |
| Grain trade with board | 12 | 54 → 48 | 722 → 49 | 26.3 → 20.9 |
| Wine trade with board | 12 | 48 → 42 | 718 → 45 | 25.4 → 22.9 |
| Replayed trade with board | 2 | 24 → 20 | 361.5 → 25 | 17.6 → 13.3 |

The table shows mean statement counts including sessions and transaction control, and mean changes in MariaDB’s `Rows_read` around isolated calls. PHP CPU is user plus system time from the prepend script to shutdown. The machine was shared. Timings varied, for example 21.9 to 40.5 ms before and 18.3 to 30.2 ms after for grain. Each market block bought and sold one unit of each good, with a board and leads read after selling the grain. Three groups of four blocks ran in old, new, new, old order after warm-up. All food balances were present in the current tick. The board and leads skipped one week of weather and reused the captain transaction. Trades skipped two weather queries and read quantities and costs together under the same locks. All 56 fills including warm-up produced 56 receipts and 112 market ledger lines. Four replays returned the original receipts with no affected rows.

The captain stayed ashore alone with merchants nearby. Eight 18-second blocks ran in old, new, new, old order and then the reverse. All 36 calls returned the expected interval. The old server requested 20 polls per minute and the new one requested 10. Normalising each 72-second sample to a minute gives 327 → 167 statements, 1,363 → 704 rows and 469 → 300 ms of total PHP CPU. The saving comes from fewer polls, so it holds only for a captain with no other captain's ship within 5 km, away ships included. Per-call CPU rose in this run and the short blocks included uneven numbers of renewals. A visitor can take up to three seconds longer to appear. Input interrupts a quiet visit.

### Away ships

A separate test used 10,000 synthetic accounts and voyages in one scene, expired leases and a limit of 160. Each row below compares the original query and the covering index pass with full row lookups. Four runs per version alternated in pairs using `ANALYZE FORMAT=JSON`. The first count measures entries visited on the first table. The second includes the later joins and comes from the median change in `Rows_read`. Time is median database elapsed time including scheduling.

| Visible | Nearby including self | First table entries before → after | Total rows read before → after | Database ms before → after |
| ---: | ---: | ---: | ---: | ---: |
| 100 | 10 | 10,000 → 100 | 10,027 → 137 | 24.31 → 0.91 |
| 1,000 | 10 | 10,000 → 1,000 | 10,027 → 1,037 | 30.80 → 1.23 |
| 10,000 | 10 | 10,000 → 10,000 | 10,027 → 10,036 | 29.11 → 7.29 |
| 10,000 | 10,000 | 160 → 160 | 640 → 800 | 1.89 → 1.89 |
| 10,000, tied deadlines | 200 | 161 → 161 | 641 → 801 | 6.01 → 2.98 |

The rows and their order matched the original in all five cases, including ties at the limit. The limit still applies after all filters. A dense berth can cost more because each match needs an extra primary key lookup. The server uses the existing index without a schema change. It names that index explicitly because MariaDB sometimes started from actor leases on a separate 3,000-ship fixture.

### Cron

With weather already published and the current history sample already recorded, five runs per version alternated with the old index cache cold. Median PHP CLI CPU fell from 1,281 to 407 ms. Each run went from 26 to 22 statements and 23,593 to 1 row examined in the statement history. This isolates work formerly done on a cache miss, normally once per half hour across the whole environment. The five-minute job still holds its lock, publishes weather when due, records market events and history, and cleans up old rows.

## Hosting simulation of 23 December 2026

The estimates and comparisons below predate the server savings above. Treat the captain counts as a guess to plan by.

"Before" is `develop` at `6aa9f6f0`. "After" is the [small answers change](decisions.md). The cause of each saving is in [movement sync](movement-sync.md#small-answers), [unchanged answers](api.md#unchanged-answers) and [what the server keeps ready](deployment.md#what-the-server-keeps-ready).

## Estimated captains online

| Case | Assumed share of the host | Before | After, all in one place | After, spread over the sea | First limit |
| --- | --- | ---: | ---: | ---: | --- |
| Low | 2 vCPU of a Grow plan's 8, 20 entry processes, cores 1.5 times slower than here | about 20 | **about 55** | **about 110** | PHP CPU |
| High | 6 vCPU of a Cloud plan's 12, 40 entry processes, cores as fast as here | about 90 | about 300 | about 600 | PHP CPU, or the shared database |

Plan with the low case. The high case goes beyond the largest size simulated (100 captains), so it is an extrapolation.

- The sum is `vCPU × 60 s × 60 %` divided by the PHP time per captain and minute in the [simulation](#simulated-load). The 40 % left over absorbs bursts. The low case uses the 100-captain runs (836 and 432 ms), the high case the dearer 50-captain runs (700 and 355 ms). "Before" uses 2.3 s in both.
- The rest of the account's CPU stays with its other sites, which share the same limits.
- The host's [public offer](https://www.o2switch.fr/) (read 23 December 2026) lists 8 vCPU and 16 GB for Grow, 12 vCPU and 48 GB for Cloud, 24 vCPU and 64 GB for Pro. Which plan the game runs on is not recorded here.
- The offer does not state an entry-process limit, so 20 and 40 are assumptions. The host's [usage guide](https://faq.o2switch.fr/cpanel/mesures/suivi-usage-ressources/) counts one for each connection being served. Shorter calls need fewer.
- Not known: core speed, PHP handler, OPcache size, database limits, disk latency, and the load of the other sites. MariaDB used 0.15 to 0.3 s of CPU per captain and minute in its own container. Whether the account pays for that on the host is unknown.

## Simulated load

PHP 8.3 and Apache in one container held to 2 CPUs, 2 GB and 20 workers, `APP_ENV=prod`, warm cache, OPcache on, MariaDB 10.6 beside it on an 8-thread laptop processor (i7-10750H). Each captain polled at the pace the server asked for. Four in five turned the ship every 15 to 25 s. One in five lay moored with the market open and traded every 45 s. Each run lasted 30 s after a warm-up. No call failed in any run.

| Captains | Where | Version | Calls/s | PHP ms per captain and minute | Database ms per captain and minute | p50 ms | p95 ms | In flight, mean / p95 |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | together | before | 4.2 | 1,328 | 270 | 59 | 81 | 0.3 / 1 |
| 10 | together | after | 3.9 | 474 | 286 | 24 | 62 | 0.1 / 1 |
| 25 | spread | before | 10.1 | 1,534 | 220 | 60 | 211 | 0.9 / 4 |
| 25 | spread | after | 7.0 | 259 | 129 | 21 | 30 | 0.2 / 1 |
| 50 | together | before | 20.8 | 2,324 and 2,255 | 280 and 270 | 1,244 and 1,435 | 2,419 and 2,426 | 26 / 42 and 29 / 48 |
| 50 | together | after | 19.8 | 700 and 549 | 262 and 214 | 43 and 32 | 196 and 84 | 1.2 / 6 and 0.7 / 2 |
| 50 | spread | before | 20.5 | 2,345 | 255 | 572 | 1,277 | 13 / 26 |
| 50 | spread | after | 13.4 | 355 | 149 | 45 | 221 | 1.0 / 5 |
| 100 | together | before | 19.6, saturated | – | – | 7,183 | 9,636 | 145 / 161 |
| 100 | together | after | 39.8 | 836 | 272 | 270 | 1,656 | 18 / 65 |
| 100 | spread | before | 27.3, saturated | – | – | 4,603 | 5,470 | 126 / 139 |
| 100 | spread | after | 27.0 | 432 | 157 | 68 | 438 | 3.2 / 17 |

Before the change, 50 captains used both CPUs in full. After it, 100 captains in one place used 1.4 of them, with bursts long enough to queue. The runs alternated between versions. The machine also ran other work, with a load average of 2 to 16 including this trial, which raises the cost per call. The two pairs at 50 captains show by how much. The other sizes ran once.

## What one browser exchanges

Per minute, over 80 s, at the same course changes (every 20 s) in both versions. "Down" is the compressed answer body. The headers column counts both directions, uncompressed as over HTTP/1.1; HTTP/2 sends repeated ones as a few bytes.

| Situation | Calls | Down KB | Down KB, uncompressed | Up KB | Headers KB | Queries |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Sailing alone | 23.5 → 13.0 | 13.6 → 3.2 | 27.8 → 6.9 | 0.4 → 0.8 | 28.5 → 15.2 | 437 → 177 |
| 1 captain in view | 23.5 → 22.7 | 17.0 → 4.7 | 47.7 → 7.8 | 0.4 → 1.4 | 28.5 → 26.6 | 437 → 320 |
| 10 captains in view | 24.2 → 22.7 | 32.1 → 10.4 | 182.8 → 21.5 | 0.4 → 2.4 | 29.5 → 26.6 | 452 → 320 |
| 40 captains in view | 24.2 → 23.5 | 80.0 → 22.3 | 622.5 → 65.2 | 0.4 → 6.0 | 29.5 → 27.5 | 452 → 331 |
| Docked, idle | 21.2 → 20.5 | 16.9 → 2.1 | 44.3 → 2.1 | 0.2 → 2.3 | 25.8 → 24.0 | 410 → 296 |
| Market open | 22.7 → 20.5 | 17.6 → 2.9 | 46.5 → 3.1 | 0.2 → 2.2 | 27.6 → 23.9 | 437 → 299 |
| Tab hidden | 6.2 → 6.2 | 3.5 → 1.2 | 6.7 → 1.6 | 0.1 → 0.3 | 7.6 → 7.3 | 121 → 88 |

Queries are the calls seen times the queries counted for each kind of call. The session check is added at its fixed rate.

## What one call costs the server

Before → after, measured one call at a time while the machine was busy with other work. "Lock" is how long the captain's rows stayed locked. A market read is for a moored ship.

| Call | CPU ms | Peak memory MB | Queries | Rows read | Rows written | Lock ms | Answer bytes, uncompressed |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Sync, alone | 95 → 15 | 7.2 → 1.4 | 17.1 → 14.7 | 44 → 14 | 1.1 → 0.1 | – → 4.6 | 1,182 → 122 |
| Sync, 10 captains in view | 110 → 15 | 5.7 → 1.4 | 23.2 → 15.1 | 154 → 73 | 1.8 → 0 | – → 3.9 | 7,904 → 88 |
| Sync, 40 captains in view | 85 → 16 | 5.9 → 1.7 | 20.0 → 15.1 | 200 → 193 | 1 → 0 | 7.7 → 3.8 | 32,282 → 134 |
| Helm order | 92 → 50 | 6.5 → 1.7 | 14 → 12 | 50 → 45 | 2 → 1 | 63 → 36 | 737 → 848 |
| Join | 72 → 18 | 6.5 → 1.6 | 19 → 14 | 51 → 44 | 2 → 1 | 53 → 7 | 601 → 601 |
| Leave | 33 → 10 | 5.1 → 1.1 | 10 → 8 | 7 → 6 | 2 → 1 | – | 30 → 30 |
| Session check | 19 → 9 | 1.0 → 1.0 | 4 → 3 | 3 → 2 | 1 → 0 | – | 274 → 274 |
| Market | 63 → 20 | 7.1 → 3.0 | 17 → 18 | 11 → 17 | 2 → 1 | – | 2,719 → 2,739 |
| Trade leads | 87 → 26 | 10.1 → 4.6 | 17 → 18 | 11 → 17 | 2 → 1 | – | 377 → 387 |
| Trade | 95 → 90 | 7.3 → 3.2 | 55 → 54 | 40 → 40 | 17 → 16 | 83 → 72 | 2,975 → 2,976 |
| Market notes | 40 → 11 | 5.0 → 1.1 | 6 → 5 | 4 → 4 | 1 → 0 | – | 84 → 84 |
| Chart pins | 26 → 11 | 5.0 → 1.0 | 5 → 4 | 4 → 3 | 1 → 0 | – | 23 → 23 |
| Factions | 36 → 13 | 5.0 → 1.0 | 5 → 4 | 4 → 3 | 1 → 0 | – | 94 → 94 |
| Outposts | 28 → 15 | 5.0 → 1.1 | 5 → 4 | 4 → 3 | 1 → 0 | – | 43 → 43 |
| Captains | 27 → 12 | 5.0 → 1.0 | 6 → 5 | 7 → 6 | 1 → 0 | – | 137 → 137 |
| Arrivals | 20 → 19 | 1.6 → 1.5 | 3 → 2 | 3 → 2 | 1 → 0 | – | 44,394, or 5,255 compressed |

The order and trade rows were timed on a busier machine than most of the others. In the quieter simulation at 50 captains, a helm order cost 92 → 22 ms and a trade 111 → 32 ms. A repeated read with an unchanged answer costs the same work and sends no body.

## When the browser calls

| Call | When |
| --- | --- |
| `movement/join`, `leave` | Taking and leaving the helm, and joining again after a lost lease |
| `movement/intent` | A change of helm, sails or oars. Only the latest order waits while one is on its way |
| `movement/sync` | Every 3 s, 6 s in [quiet water or on a quiet visit](movement-sync.md#quiet-water), 1 s in a fight, 10 s in a hidden tab |
| `auth/session` | At start, then every 5 minutes, and on return to the tab at most once a minute |
| `markets/{port}` | On opening the market, then every minute while it is open and visible. A trade returns the updated board |
| `markets/{port}/leads` | With the market, when purse, hold, stock or refits changed |
| `markets/moves` | On opening the game and the moves dialog. Not polled |
| Notes, pins, arrivals, captains, factions, outposts, weather | On opening the screen that shows them, or after an edit. An open outpost refreshes every minute |

## Before relying on this

1. With the maintainer's approval, record PHP CPU, entry processes and faults in cPanel during an ordinary evening on preprod.
2. Divide the PHP CPU by captains and minutes, and compare it with 260 to 840 ms above.
3. Replace the estimate table with the result.
