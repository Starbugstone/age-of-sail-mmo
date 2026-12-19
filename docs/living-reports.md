# The harbour master's log

On arrival, look for a short notice at the quay. Open the **Tavern** for the full log. Signed-in captains can also see it in **Market notes** while ashore. Times are shown relative to the latest report and continue to advance while you read. If a ship is bringing the same cargo you are carrying, compare its expected arrival with your passage time before sailing. The quay will quote the price when you arrive.

## Reading the reports

- **Expected cargo** names up to two different goods due in the next six hours. The harbour master selects the earliest merchant carrying each good on the current inbound leg. Only ships that actually trade and goods listed at this quay qualify. A ship that is hove to has no advertised ETA. A harbour without trading routes has an empty list.
- **Overdue** names the most delayed qualifying merchant at least 15 minutes past its ordinary arrival time. The comparison uses ordinary sailing speed since the latest of departure, the current assignment and six hours ago. It excludes delays on earlier legs. A ship can be overdue and have a revised ETA once it is moving again.
- **Storm warnings** identify up to two nearby storm cells by the closest harbour in each. Check the weather before setting out. Traders can heave to and fishing boats can miss a departure. A regional warning alone cannot establish that a specific ship is overdue.
- **Relief** names the town and food delivered when an accepted sale lifted a famine. The newest two towns in the last 24 hours can appear. A later shortage can follow. An older warning disappears from the chart once you hear of relief, while your original dated market quotes remain available.

The defaults are in [rumours.json](../shared/data/economy/rumours.json). An ETA is the start of the arrival stop. The market applies freight through its usual stock ticks and capacity rules. The log promises neither a quantity nor a price. The trading clock uses the latest recorded progress and rate, returning to ordinary speed after two hours without a fresh sample. A weather change or a new ship assignment can change the next edition.

## Scope and reads

The existing authenticated `GET /api/v1/market-notes` returns a nullable `bulletin`. The captain pinned to the tab, or the account's active captain, must have a current movement lease and be walking ashore. The server chooses the port. The client discards a bulletin for a different town. Opening the tavern requests a fresh edition. A failed refresh leaves any prior edition dated and can be retried by reopening. No polling, background job or additional write is required for a read.

The bulletin contains `port`, `issuedAt`, `arrivals`, a nullable `overdue`, `storms` and `relief`. Times on the wire are UTC milliseconds. No calendar date appears in play. Market notes and the fleet bank use the same relative ages against their own server response times. Traffic uses only routes calling at this port, their active merchant assignments and the last six hours of clock changes. The server selects up to 48 nearby towns within 300 km from the static chart. Weather reads cover at most six distinct cells, excluding stale, fallback and expired observations. Source attribution travels with the warning.

Recovery reads cover three food lines per selected town. Remote relief requires an existing entry for that port in the account's market book. Hearing the news grants no observation, quantity, trade price, player identity or course. Storm warnings describe public weather. A dated recovery suppresses only strictly older famine markers in the scoped food journal. A newer report puts the town back on the chart.

Solo and shared guests use their own private economy's timetable and relief records. Their log shows the current local storm when observed. It makes no claim about merchant delays elsewhere. A town preview never issues a local report. Older saves without recovery records work as before.

## What the crews say

The tavern keeper draws on local goods and daylight when you open the tavern. Each tip in a round uses a different turn of phrase. The harbour master keeps the same wording as a report ages. On the shared sea, [tavern rumours](../shared/data/economy/rumours.json) rotate with the market tick and keep the original cause of an observed shortage or surplus.

A [crew’s greeting](../shared/data/world/mediterranean/merchants.json) follows its displayed role, vessel and departure. Hailing the same ship again on that leg cannot refresh its market observation. Rivals withhold cargo and passage details. The choice of words uses no player identity or private prices.

## Persistence and rollback

Apply `App\Migrations\Version20261219100000` before deploying the publishers. It adds nullable `port_stock.relief_at_ms`. Existing rows begin with no claim about historical relief. On a food sale the server checks the pre-sale Famished quote and the post-sale stock against the configured shortage threshold. The crossing updates the sold line under the existing ordered food-row locks in the same transaction as settlement and its ledger entry. A failed sale rolls back the timestamp. A replay returns the original receipt without a second publication or ledger movement. Concurrent deliveries see the preceding committed stock. Routine restocking and administrative edits do not create a relief story.

For rollback, restore the previous readers and writers first, then run `php bin/console doctrine:migrations:execute 'App\Migrations\Version20261219100000' --down` from the backend. Dropping the column discards recovery dates and leaves stock, market history and balances intact.

## Focused checks

- Backend PHPUnit filter `PortNewsTest|FoodMarketTest|MarketBookTest|BankTest` covers trading clocks, clearing storms and expired leases, unserved ports, book privacy, concurrent relief and replay.
- Frontend Vitest files `portNews.test.ts` and `foodNews.test.ts` cover timetable agreement, private sales, recovery and renewed hunger.
- The famine browser journey checks the dated log alongside the existing shortage and chart flow.
