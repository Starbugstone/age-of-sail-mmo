# Living-world integration review

The review covered gameplay from `664c9bab` through `ee8035b0` and the work on multiplayer trials, harbour news and armament. It followed captain selection, standing, banking, sheltered waters and tolls, offline sailing, NPC clocks, food, market knowledge and ship loading across server, guest and solo play.

## Corrections and regression coverage

| Finding | Change and verification |
| --- | --- |
| A second tab could commission at a higher price than displayed. | The [commission form](../backend/templates/captains/index.html.twig) sends the quote with the command. The transaction checks replay first, then the fee under the account lock. [BankTest](../backend/tests/Functional/BankTest.php) submits two forms and retries the first. Only the quoted purchase succeeds. |
| Guest responses exposed shared prices and food bands. A hostile hail could award news. | [MarketBookTest](../backend/tests/Functional/MarketBookTest.php) checks session metadata and an empty goods object. [Faction tests](../frontend/apps/ocean-lab/src/atlas/factions.test.ts) exercise the local allegiance rule. Guest standing and prices are private to the browser. The server never uses guest standing to authorize a persistent trade. |
| A haul or seizure could leave the pilot using the old weight. | [VoyageTest](../backend/tests/Functional/VoyageTest.php) checks both directions of load change, the remaining course and rejoin against the evaluator. The seizure test uses the real settlement path with a deterministic seizure, bypassing the random encounter roll. |
| A slowed merchant could report a departure older than the stock journal. | [MarketBook](../backend/src/Market/MarketBook.php) enforces the same 14-day cutoff for hails and offline arrivals. Tests cover departures 350 and 480 hours old and the inclusive arrival boundary. The [age label](../frontend/apps/ocean-lab/src/atlas/marketBook.ts) flags uncertain fishing weather on older merchant reports. |
| An unattended cast could survive a round trip out of a trolling lane. | An expired lease during an active voyage invalidates the soak on rejoin. The [round-trip test](../backend/tests/Functional/VoyageTest.php) returns to the original ground before checking the cast. This conservative rule also discards a cast if the whole unattended voyage stayed in the lane. |
| A corrupt opening credit or unmatched bank revision could pass the audit. | [LedgerAudit](../backend/src/Economy/LedgerAudit.php) checks the first delta against zero and the latest entry against the bank header. Tests include a zero balance with no entries, a matching but inflated opening balance and a header ahead of its ledger. |
| Each cold port lookup decoded the whole route file. | [Shipping](../backend/src/Movement/Shipping.php) shares a single decoded index across misses in one request. The [workload profile](multiplayer-economy-trial.md#local-database-workload) separates cold and warm cache results from weather and database work. |
| Newly fitted guns could disappear for other players after lease expiry. | The roster reads the current actor's refits. [ShipyardTest](../backend/tests/Functional/ShipyardTest.php) covers purchase, expiry and observation without setting a new course. |
| Calendar dates appeared in gameplay. | The bank statement, market notes and harbour bulletin use elapsed time or time to arrival against a server clock. The [shortage journey](../frontend/e2e/journeys-famine.spec.ts) checks the tavern before plotting a relief run. |

## Balance and operational limits

The [simulation](multiplayer-economy-trial.md) identifies crowded trade routes and village buyouts as separate problems. A useful next experiment is to compare the same villages with a small protected food reserve or a higher marginal price for the final food units. Measure how long residents remain short, what a relief captain earns after sailing there and whether players can still afford provisions. Keep the existing rules as a control.

Shared-host capacity, contention across many simultaneous market requests and the cost of transferring a mature whole book still need measurement. The simulation assumes continuous play, fixed routes and accurate departure information. A test with realistic sessions and delayed observations should precede changes to fishing income.
