# Persistent economy

Open **Market** on the chart or when visiting a town. Read prices from anywhere. To trade, stop within 475 m of the quay with sails furled and oars stowed; the market's header says **Moored · trading open** or **Prices only · trade at the quay** with what is still missing. Each settlement keeps its own stock of the goods it trades. A major port trades all seven staples, a village only four. Regional specialities and luxuries are listed only where they are made or wanted. Imports tend to sell high and exports tend to buy low. Supply changes can reverse that advantage.

The market window has three tabs: **Trade** (the trade desk), **Find ports** (find a market for a product) and **Entrepôt** (cargo transfers, read only away from the quay; the town's entrepôt service opens the same transfers alone, without the tabs). The header shows the free hold in tonnes. The purse stays on the [standing plate](navigation-and-hud.md#fleet-standing-and-purse). **Word on the quay** is one line that expands: nearby shortages and gluts, then standing trade links. The tavern repeats the links and the chart's town card lists what each town makes and wants.

## Market book

A captain knows only the prices they have seen or been told. Online the book belongs to the fleet. A solo voyage keeps the same kind of book in the browser (`maestrale.mediterranean.market-book.v1`), under the same rules: docking, a merchant's hail and the starting charts fill it. Commissioning a captain adds the home port, the three nearest rank 1 or 2 ports at least 50 km apart, measured between town centres, and the nearest town of rank 3 or better. That last one is the first voyage: from Venice it is Chioggia, a quarter of an hour away, where the others are hours off. Seeds fill gaps only. Existing observations survive a new commission or retirement. Captains without a chosen home start recording at their first visit.

Each new dock records one port. The chart says **No prices known** and how to learn them until the captain has an entry. Every remote price shows its age and where it came from. Use the product selector for buy and sell prices in silver. Age uses the server clock at chart opening. Fresh lasts under 6 hours, recent under 48 hours, old under 14 days and stale starts at 14 days. The [data file](../shared/data/economy/market-book.json) sets the boundaries, spacing, sources and stock journal retention.

Remote boards, product searches and buyer rankings use frozen quotes and the original stock and curve behind each observation. The API exposes only bands for remote stock. Local orders still use the locked live market and existing price limits. A book entry never reserves goods, changes balances or writes a ledger line. Guests have a session book and trade in their own temporary browser economy. Their chart and desk use that economy at the session's observed times.

### Transactions and recovery

Commissioning locks the account before inserting its captain and adding seeds in port ID order. A dock or returning voyage takes the existing movement actor and voyage locks. Market reads take no stock locks. One MariaDB upsert locks the account and port key and replaces the snapshot, source and reference only for a later UTC millisecond. Equal timestamps keep the first observation. A failed movement transaction rolls the book back with the ship. A duplicate dock during the same visit is a read. Signing in again or switching captains reads the same account rows.

When a voyage returns, catch-up uses the evaluated arrival instant and the nearest quay within the 475 m docking radius. A stop short or an open-water waypoint gives no knowledge. Under the existing stock lock, trades and admin edits save the prior row once per changed millisecond in `market_stock_change`. For each touched good at this port an indexed lookup finds the first change after arrival. The normal recovery, events and merchant timetable run at the arrival instant on that prior state. Each `app:cron:run` deletes at most 5,000 changes strictly older than `stockChangeRetentionDays` (14 days by default), oldest first via the time index. Later runs drain any backlog. For an older arrival, catch-up skips the observation and preserves existing knowledge. Notes use stored snapshots and moves use their own table. Neither needs this journal. Rolling back `Version20261218000000` drops only the time index. Deleted history requires a backup to restore. No earlier edits can be reconstructed for a voyage that ended before deployment.

To roll back storage, stop writes, back up both tables, deploy the previous code and migrate down from `Version20261217220000`. This drops the journal and book, retaining current stock, balances, receipts and audit history. Reapplying creates empty tables. Account deletion cascades to its own entries.

### Finding a food shortage

A real shore visit can reveal a [Famished](#fishing-boats-and-town-food) town outside the fleet’s observations. The harbour master automatically announces the nearest severe case in the sample within 500 km, where every listed food is below 10% of reserve. Open the tavern or **News & notes** to hear up to two other reports within 300 km. Famished towns come first. Spare slots go to towns where carts are late and every listed food is below half reserve. These early warnings carry no guarantee of a premium. A friendly merchant can describe hunger at departure. A repeat hail cannot refresh that observation.

List **Food shortages** in the chart directory. Each marked town shows the source, age, confidence and direct sailing time to its approach using the current wind, sea, load and ship. The chart flags reports likely to expire en route. Tacking is included in the estimate. Once the plotted destination matches that approach, the report uses the full course and prefers the server’s remaining voyage time when available. Land detours, changing wind and rival deliveries can change the outcome. Use **Set course** to go.

Warnings last six hours, ordinary famine reports twelve and severe reports twenty-four. Confidence falls at half and three quarters of that lifetime. These are ages of information. The actual premium can change after any trade or resupply. Opening the chart compares the reports with fleet observations, including shared notes. Newer or equally recent direct knowledge wins. A town can still have unknown prices while its shortage marker is visible.

**Collection and cost.** The server takes the location from the pinned captain's active shore visit. It ranks the static settlements within range, prioritising recent or ongoing cart delays and then distance. One batch projects at most 48 markets with the same clock, stock, substitution, fishing and merchant rules as the quays. This can miss shortages, especially player-driven ones in dense regions. [Rumour settings](../shared/data/economy/rumours.json) control these limits. The query takes no stock locks, runs on shore news requests only, and writes no market, book, receipt or ledger rows. Prices remain private. Merchant hails retain their normal book update.

**Storage and rollback.** Shore reports belong to this tab's session storage per signed-in account. Solo play uses its local save and guests use page memory. These annotations never authorise a trade or enter a shared note. If storage is unavailable they last for the voyage in memory. Guest and solo news use their own balances. If an order saved in a later tick prevents reconstructing an earlier solo departure, the merchant skips the tip. Removing the client and server change together needs no schema migration. Older clients ignore the extra response fields.

## Trade desk

The **Trade** tab has two panes: a ledger on the left and an order slip on the right (a bottom sheet on a phone held upright).

- **Your cargo** lists each stack aboard: the units, the average price paid (or **Cost unknown** when no purchase was recorded; it is never counted as 0 here), the profit of selling what this quay can take now, and the best other buyer, for example `better: Split +62.86 · 419 km`, including goods this port does not trade.
- **Buy here** lists every good on sale, ranked by its best [trade lead](#trade-leads): the profit, the quantity and the buyer, for example `+276.61 · 44 → Marseille · 656 km`. **Best trip** ranks by profit, **Short hops** by profit per km. The desk opens on **Short hops** until the captain has made a first profit, then on **Best trip**. The buyer comes with the sailing time for this ship in the wind of the moment, on a straight line, for example `Chioggia · 16 min · 14 nm`. Each row also shows the good's role here (Made here, Local export, Wanted here, Local import), any regional event, the stock band, the buy price and how it compares with the map average, for example `▼ 31% below`. A good with no lead says why: dear here (sell it here instead), no room or silver for one unit, or no profitable buyer within 1,500 km.

Select a row (or move with ↑ and ↓ and press Enter) to fill the order slip. Choose **Buy · load** or **Sell · unload**, then a destination: the lead buyers with their distance, posted price, room and profit, or **Other port…** to compare any port by name. Set the quantity with the field, the − and + buttons, the slider (its **Best** tick is the last unit that still pays) or **Best**, **Half** and **Max** (**All** when selling). The slip shows what you pay, the average price per unit and how far the curve moves it, for example `600 sacks · avg 2.02 (+8.6% bulk)`, what the cargo should sell for at the destination, the **profit per trip**, and your purse and hold afterwards. It warns when the destination has no room for that many, when buying past the best quantity, and when selling below cost. Selling shows what you receive, what you paid for those units and the profit, and names a port that would pay more for the whole stack. How many units still trade at the posted price is under **Posted price holds**. Profits are estimates at today's prices, before the voyage: other captains, merchants and events move them.

Away from the quay everything stays readable, and the slip's button shows the quay on the chart instead of trading. When an order is refused because the price moved more than the 2% limit, the slip says by how much and offers **Accept** at the new price (a new order) or **Change amount**. A lost confirmation keeps **Retry order** in the receipt line, which resends the same command. The receipt line also says whether prices are live (at the quay) and, online, how old the survey behind the leads is.

### Village provisions

Rank-four villages set aside 40% of each listed grain, fresh fish and salted fish target, rounded up. The trade desk and the locked order check use only the surplus for purchases. Residents eat from the physical stock, which also determines prices, relief and space for deliveries. Running out of surplus neither creates food nor blocks sales to the village. A competing or split purchase that crosses the reserve fails in full with the remaining tradable quantity. The existing food locks, receipt replay and ledger rules still apply. The reserve and load suggestions are derived from shared tuning and require no schema change. Reverting the tuning and code together leaves existing stock and receipts valid.

### Trade leads

A lead is a buyer elsewhere that pays more than the good costs here: priced along the buyer's own curve, capped by its room below twice its reserve and by your purse, hold and the local stock, using the suggested load. Each good keeps the three most profitable buyers within 1,500 km in a straight line, plus the best silver per km. The rules are shared by the browser (`leads.ts`) and the server (`MarketLeads`) and pinned by [`leads-parity.json`](../shared/data/economy/leads-parity.json); limits are tuning defaults in [coastal-markets.json](../shared/data/economy/coastal-markets.json) (`leads`). A solo voyage computes them from its own save, memoized per half-hour and save. Online the market reads [`GET /api/v1/markets/{port}/leads`](api.md#trade-leads) after each board read: destination prices come from the half-hourly survey, the local side is live. If the leads cannot be read, the ledger shows prices without leads and trading still works.

## Outpost provisions

Forts, towers, lights, monasteries and shore works outside the towns buy food. They sell nothing. A captain stops within 475 m of the place or of its landing water, furls, and presses **Dock at Fort Sant'Andrea** in the same row of buttons as any quay. The ship lies off where she stopped and the boat goes in, so she is never moved onto a shoal or a beach. **Undock** always frees the helm.

Rules and tuning are in [`outposts.json`](../shared/data/economy/outposts.json). The server ([`OutpostRules.php`](../backend/src/Market/OutpostRules.php)) and the browser ([`outposts.ts`](../frontend/apps/ocean-lab/src/atlas/outposts.ts)) read the same file and pin the same [parity fixture](../shared/data/economy/outpost-parity.json).

| Kind | Places | Buys | Room in all its stores |
| --- | ---: | --- | ---: |
| Fortress | 23 | grain, salted fish, wine, olive oil | 28 to 200 units |
| Lighthouse | 11 | grain, wine, olive oil | 18 (the forts of Saint Elmo and Saint Nicholas carry a light and a garrison: 118 and 58) |
| Watchtower | 8 | grain, salted fish, wine, olive oil | 20 |
| Monastery | 6 | grain, salted fish, wine, olive oil | 36 to 102 |
| Salt pans | 4 | grain, wine, olive oil | 28 |
| Tuna works | 1 | grain, wine, olive oil | 28 |

- Ottoman and Maghrebi garrisons and keepers take figs in place of wine.
- Salt pans and the tuna works had crews who lived beside the work, far from a market, so they buy. The tuna works needs no salted fish. Windmills do not buy: their millers lived in the town below. Temples and ruins had nobody to feed.
- A light or fort drawn as part of a port town is supplied through that port's market.
- The Torre del Serpe was already a ruin. It is listed under `closed` with the sentence the captain reads. A fort held by a hostile faction can be refused in the same place, before any order is priced. No faction rule uses it yet, and fortress guns do not fire.

### Stores and prices

- Each good has its own store. The number of people sets its size. A place holds three days of food when full.
- The people eat on the fixed half-hour ticks of the markets, computed from the elapsed server time when somebody looks or sells. Nothing runs in the background and no row is written for the passing of time.
- Boats of their own keep every place at 5 to 40% of its store. The share is fixed per place and good. A place nobody has supplied stands at that level and needs no database row.
- The price follows the [order curve](#order-pricing) of the markets. The balanced value is 25% above the good's base price and the swing is at most 40%. An empty store pays most. A full one buys nothing. Payments are whole soldi.
- A sale carries the least it may earn, as at a quay, with the same 2% tolerance.

### Balance

Tuning defaults, measured by the deterministic test in [`outposts.test.ts`](../frontend/apps/ocean-lab/src/atlas/outposts.test.ts). A captain with 300 silver buys the most profitable mix at the best of the five nearest ports, at rest, and sells it to a place nobody has supplied. The comparison is the best single cargo for the same purse between one of those ports and any port within 500 km.

| Kind | Profit per trip (silver) | Return on the cargo's cost | Share of the best port-to-port cargo |
| --- | ---: | ---: | ---: |
| Fortress | 8 to 37 | 21 to 37% | 2 to 44% |
| Lighthouse | 4 to 12, garrisoned 23 and 29 | 14 to 49% | 4 to 18% |
| Watchtower | 4 to 7 | 19 to 34% | 1 to 6% |
| Monastery | 8 to 14 | 26 to 36% | 12 to 36% |
| Salt pans | 4 to 7 | 12 to 38% | 3 to 6% |
| Tuna works | 10 | 34% | 18% |

Fort Sant'Andrea takes 38 units bought at Venice, 4 km away, for 83 silver and returns 17 silver of profit. The best cargo from those ports to another port earns 381. A second load on the same day earns nothing, because the first leaves the price below the cost at the port. The full profit returns after three days. The test fails if any trip earns under 3 or over 40 silver, returns half its cost or more, or reaches half of the best port-to-port cargo nearby. These figures exclude sailing time and have not been checked against real play.

### What the captain knows

The chart and the name over a place say that it **takes provisions**. How short it is stays unknown until the fleet has visited. After a visit the name, the chart mark and the place card show what was seen and when: short of a good, room for more, or well stocked. That record does not change until the next visit.

Signed-in fleets keep this record on the server (`outpost_sighting`). A solo voyage keeps it in the browser under `maestrale.mediterranean.outposts.v1`, and its stores beside its purse. A guest's stores and record last as long as its page, as with the rest of a guest's economy.

### Transactions

A sale locks the captain, the ship, her voyage, the hold and then one `outpost_stock` row, the place where a market order takes its stall. The purse, the hold, the store, the receipt and two ledger lines (`outpost:<id>`) commit together. The first sale of a good inserts the unsupplied level, so two captains racing to a new store start from the same figure. The same command id returns the stored receipt, also after a reload under a new epoch. Requests and refusals: [API](api.md#outposts). Rollback: [backend migrations](../backend/README.md#migrations-and-rollback).

## Find a market for a product

Open the **Find ports** tab in any market, or **Find ports** on the order slip to open it on that good. Search all 25 goods by name, including cargo this town does not trade. The nearest quays come first by default. Narrow the list by town, country, importer or exporter. Use **Next** to see more. Each row shows buy and sell prices. **Stock** estimates how much you can buy. **Room** estimates how much you can deliver. A scarce market may already be empty or full.

The column heads above the list are sort buttons: **Port** lists the nearest first, **Buy** the lowest buy price, **Sell** the highest sell price and **Gain vs here** the best gain over the local buy price. The pressed head is highlighted and carries an arrow; pressing it again goes back to nearest first. Sorting covers all matching ports before paging. The nearer quay wins a tie. **Gain vs here** shows what you could make per unit by buying at the market you opened and selling elsewhere, even if you already have some aboard. It ranks buyers in the same order as **Sell** because every buyer is compared with the same local price. Its button is disabled when the town does not trade the product or its stall is known to be empty.

The **Stock** and **Room** estimates use the normal reserve for that port and product. The initial thresholds in [coastal-markets.json](../shared/data/economy/coastal-markets.json) show **scarce** below 25%, **low** from 25% to below 75% and **plenty** from 75% up. These are tuning defaults. The product list and the ledger show bands at every distance.

With any other sort selected, the margin per unit compares the destination's sell price with the average you paid for cargo aboard. Cargo aboard without a recorded cost shows **Cost unknown** and no margin. With nothing aboard it uses the local buy price when available. **Compare** returns to the trade desk with that port as the slip's destination, to estimate a whole shipment. At the quay the purchase is priced along the local curve; the resale uses the destination's posted sell price for every unit online, where its stock is not disclosed, and its curve in solo play. Online the estimate assumes the buyer can take it all, so a large cargo will earn less than shown.

Distances are straight lines from the market quay. On the atlas the town directory measures from your ship, or from the centre of the chart without a ship. Choose a product in the directory to find a destination and plot its approach. Islands, wind and narrow passages can make the voyage longer.

In a market opened from the atlas, select a port name in the results, or **Show … on the chart** on the order slip, to see its quay on the chart. **Set course** is a separate action.

The browser filters the shared catalogue before paging. Online, both distance and price sorting use the [offers](api.md#product-offers) known to the account. Guests use their session observations and solo captains their own book. The open market refreshes every minute while visible (not on the Entrepôt tab, which keeps its selection). Searching makes no orders and reserves no stock.

## Planning a cargo

Use the map average to spot a bargain: it sits between what the towns that make a good charge and what the towns that want it pay. Then compare **Buy** at the departure port with **Sell** at the destination. Check the buyer’s **Room** before loading and leave a margin if space looks scarce. A stall fills at twice its normal reserve. Other captains can trade while you sail, and prices can change on the hour and half-hour, so the comparison shows what you could earn at the current quotes.

For this example, assume both ports start at their default reserves with no intervening trades or merchant calls. We know the counts from the game data. In play you see the exact destination stock only at the quay.

1. Lefkáda sells fresh fish for 1.11 silver per crate. Your starting 300 silver buys up to 270 of its 285 crates.
2. Préveza pays 1.78 and already has 172 crates. Its limit is 344, leaving room for **172**. Buying all 270 would leave 98 aboard.
3. Load 172 crates (4,300 kg) for 190.92 silver. Selling them for 306.16 earns **115.24 silver**. Consider the sailing time and possible return cargo when comparing that profit with a longer voyage.

Immediately after that purchase, Lefkáda has 113 crates left. Its posted buy price remains 1.11. At the next UTC half-hour boundary the stall recovers 12 crates to reach 125. The separate quantity used for pricing falls from 285 to 270, raising the buy price to 1.12. This is why a short stall can still look cheap.

## Mediterranean markets

The [shared defaults](../shared/data/economy/coastal-markets.json) and stable settlement id determine each commodity's local target and base value. Five ports have explicit staple specialties. The others have reproducible gameplay assignments. Neither the categories nor the goods are historical population or production estimates.

### Regional goods and listings

[`goods.json`](../shared/data/economy/goods.json) adds 18 goods to the seven staples. The 12 specialities include Venetian glass, Carrara marble and currants. The 6 luxuries include spices, raw silk, saffron and Chios mastic, all light for their value. Each good has origin regions given as latitude and longitude boxes. [`tools/economy/port-goods.mjs`](../tools/economy/port-goods.mjs) bakes [`port-goods.json`](../shared/data/economy/port-goods.json), which lists for every town:

- **Staples:** 7, 6, 5 or 4 by tier. The list always includes the town's export, its import, grain and fresh fish, then follows a stable hash order.
- **Makes:** up to two goods whose origin region contains the town. The tier reserve is scaled by the good's `reservePercent`, and the town's price bias is −35%, so these goods are plentiful and cheap. A good with few makers is stocked deeper where it is made (`makerReserve`: Chios mastic 4 times, Carrara marble 3, currants, Venetian glass and Anatolian carpets 2).
- **Wants:** 6, 4, 2 or 1 goods by tier, with a smaller reserve. Each wanted good comes only from origins at least 350 km away. Only major and regional ports want luxuries.
- **Naval supplies** add separate orders at rank-1 ports at least 350 km from production. A keg of gunpowder weighs 25 kg and a crate of round shot weighs 50 kg. Venice makes shot and buys powder. Barcelona makes powder and buys shot. There are 19 powder producers and 22 buyers, plus 17 shot producers and 25 buyers. Regenerate listings with `node tools/economy/port-goods.mjs`, then `node tools/economy/market-regions.mjs`.
- **Distance premium:** a wanting town pays +45% at 350 km from the nearest town that makes the good, rising in a straight line to +75% at 1,800 km and flat beyond (`wantBias`, `wantDistanceKm`, `wantFarBias`, `wantFarKm`). The generator bakes the extra percent per town as `premium`. It raises the price only: a far buyer has the same room as a near one. Distances are straight lines until sea distances are baked.

The server and the browser only read the table. Run `node tools/economy/port-goods.mjs` after changing a definition or the atlas; `npm run test:trade-tools` fails until the table matches. Staple exports and imports keep their earlier formula, so merchant routes and staple prices did not change. Every good still uses the same price curve. A town that does not list a good refuses to buy or sell it with `not_traded`. The entrepôt accepts any good at any quay.

### Map average and clues

`MarketIndex` surveys the map once per half-hour tick. For each listed line it prices the posted mid unit, halfway between buy and sell, from the live stock at that moment, merchant units included ([merchant supply](#merchant-supply)).

**The average is balanced by what towns do with the good** ([decision](decisions.md#2026-12-16--balanced-map-average-and-a-cap-on-the-price-step)). The towns that sell it cheap (their export, or a good they make), the towns that pay dear for it (their import, or a good they want) and the towns that only trade it are averaged apart. The map average is the mean of those group averages, rounded half up, over the groups that exist ([`MapAverage`](../backend/src/Market/MapAverage.php), mirrored by `balancedMean` in `tradeIndex.ts`; `market-parity.json` pins both). A plain mean over towns does not work for a regional good, which is listed only where it is made or wanted: Chios mastic is made in 2 towns and wanted in 58, so the plain mean was the buyers' price and every **Wanted here** line read as average. Measured on the 2026-12 map at rest:

| Good | Towns that make it · want it | Plain mean (retired) | Balanced average | The median buyer's posted sell price against each |
| --- | --- | ---: | ---: | --- |
| Chios mastic | 2 · 58 | 31.27 | 23.08 | 4% below → 30% above |
| Carrara marble | 6 · 154 | 18.42 | 13.57 | 5% below → 30% above |
| Red coral | 20 · 66 | 32.89 | 27.26 | 9% above → 31% above |
| Grain (staple) | 167 export · 151 import · 687 neither | 1.85 | 1.86 | 16% above → 16% above |

The table was measured before the [distance premium](#regional-goods-and-listings) of 2026-12-16. With it the balanced averages are 25.08 (mastic), 14.60 (marble) and 29.01 (coral), the median buyer posts 34 to 35% above them, and the nearest buyer of each still posts at least 15% above.

Under the plain mean and before the [step cap](#order-pricing), 66% of the wanted speciality lines and 23% of the wanted luxury lines posted a sell price below the "average" (60 samples over 15 days of merchant calls and public-seed events, no player trades). Under the balanced average none do, and no **Made here** line posts a buy price above it. A staple's average barely moves, because most towns only trade it. A cheap line can still read above the average, and a dear line below it, when its stock is far from its reserve: a village swings by up to 45% and an export is only 22% cheaper, so a bought-out village export is dear until it recovers, and a regional event moves a whole region's price. The stock band and the event note on the row say which.

Lines whose pricing stock is 75% of the reserve or less read as short, and 125% or more as glutted. The index keeps the four most extreme towns of each kind per good. A board lists the four of those nearest to its port. The survey is one unlocked read of `port_stock` (one row per traded line that a trade or admin has touched; untouched lines are priced from their defaults). Its result is cached until the next tick, so it is a half-hourly snapshot even though every order and merchant call moves its line's price. Projecting merchant units on every served line makes the survey the costliest read in the market: a median of 91 ms in the development container (PHP 8.3 CLI, 8 cores, load average 1–2, 2026-12-15), of which 35 ms is building the 54,596 trading-call streams and 38 ms projecting them; before #30 it took about 18 ms. It still runs once per tick. Hosting capacity is unmeasured. `app:cron:run` builds it at the start of the tick, and an admin market edit drops it. The standing trade links are worked out in the browser from the table. For each good this town exports or makes, a link names the nearest town that imports or wants it. For each good this town imports or wants, it names the nearest town that sells it cheaply. Distances are straight lines, not sailing courses. Solo play builds the same index from its saved markets.

### Trade leads

A market's **trade leads** answer "where does this sell for the most?" for each good listed at the quay and each good in the hold ([API](api.md#trade-leads), [decision](decisions.md#2026-12-15--server-ranked-trade-leads-from-the-cached-survey)). One algorithm ranks them: `leads.ts` in the browser for solo play and `MarketLeads` on the server, pinned to the same buyers by [`leads-parity.json`](../shared/data/economy/leads-parity.json) (`leads.test.ts` writes it, `MarketLeadsTest` checks it).

**What is ranked.** For a good bought here, the origin is the live quay capped like **Max buy**: what the purse affords within the free hold (the active hull's capacity, as the order's hold check uses) and the stock. For a stack aboard, the origin is its units and recorded [average cost](#average-price-paid); an unrecorded cost ranks by proceeds and reports no cost or profit. Buyers are the other towns that list the good within `rangeKm` (1,500) straight-line km of this town's position. Each buyer is priced along its own curve from its surveyed stock, capped by its room below twice its reserve, starting from the largest quantity whose last unit still earns more than it cost here. For new purchases, when one target is at least three times the other, the lead ranks buyers by the margin on one quarter of those units, rounded up. This leaves room for more than one shipment on routes with a small stall at one end. **Best** still selects the full profitable amount and **Max** the full affordable amount. Held goods keep their full profitable quantity. The suggestion uses observed market sizes and makes no claim about current player traffic. The shortlist prices the `evaluate` (40) dearest first-unit sell prices above the first unit's cost, plus the `nearby` (10) nearest of those, so a short hop is never dropped for a dearer port across the sea. The answer keeps the `keep` (3) most profitable buyers, then the best silver per km if it is not already among them. Each buyer carries a ladder of whole-sale proceeds (1, 2, 5, 10 … units) so the game can show other quantities without asking again. All numbers are tuning defaults in `coastal-markets.json` (`leads`).

**Freshness.** Only the local quay is live. Remote origins and destinations use the stored stock and curve from the observation. Each buyer carries its own source and time. No goods are reserved.

**Survey and caching.** The server still builds the global index for internal use. Online lead ranking builds its destination list from the requesting account’s book.

**Cost bound.** A leads request reads the account book, any live local stock and the captain's purse, hold and costs (plain reads, no locks), and prices at most `evaluate + nearby` buyers per good with binary searches on integer price series. It writes nothing. In the development container a Venice request (14 listed goods, nothing aboard) took a median of 27–47 ms of compute over two runs of 15 requests (about a third building the candidate lists, half ranking), and keeping the destinations added 3–9% to the survey, inside its run-to-run spread (alternating runs of 9; 2026-12-15, PHP 8.3, 8 cores under a load average of 45–110 from other stacks, so these are upper figures). The survey itself took a median of 0.8–1 s under that load, against the 91 ms recorded on a quiet machine above. Hosting capacity is unmeasured.

**Failures.** An unknown port is 404 `port_unknown`; a tab's captain header naming another account's captain is 409 `captain_unknown`; without a captain the leads use the starting purse and an empty hold. A missing survey is built on demand, like the index.

### Price history

The server retains historical samples internally. The [player API](api.md#price-history) returns 403 and the desk offers no history view.

**Recording.** `app:cron:run` takes one sample per half-hour tick ([`MarketHistory`](../backend/src/Market/MarketHistory.php)). It prices every listed line on the map through `PortMarket::publicQuotes`, the same `MarketRules::publicQuote` the remote boards use, so a change to how a line is priced changes the history with it. Merchant calls are stock ([merchant supply](#merchant-supply)), so the history shows the price the board posted, NPC traffic included. A line gets a `market_history` row only when its buy or sell price differs from its last row (or, without one, from its default price) or when captains traded it since the previous sample. `market_history_last` keeps each line's latest row (one row per line that ever moved, at most the 6,923 listed lines plus one per good for the map), so the comparison never reads the whole history. A line's default is its price at rest: at its target with no merchant calls. Lines that neither players nor lanes move have no rows and sit at their defaults; a line a lane serves writes a row whenever merchant calls have moved its price since the last sample. Settlement `*` holds the map average of each good: the buy and sell price averaged like the [map average](#map-average-and-clues) (the towns that sell it cheap, the towns that pay dear and the rest averaged apart, then together), with the summed volume, written under the same rule.

**Volumes** are summed from the `market` receipts in `action_receipt` (`settlementId`, `commodity`, `side`, `units` of the stored response), split into units captains bought and sold. The window runs from the previous sample's cutoff to 15 seconds before this sample, so an order still committing counts in the next one and no receipt counts twice. The secondary index `idx_receipt_command_time (command, created_at)` keeps this a range read.

**Ticks.** A `market_history_tick` row marks each recorded tick. Inserting it first, in the same transaction as the rows, makes the sample idempotent: a second cron run in the tick writes nothing. A skipped tick leaves no rows. The next sample's receipt window starts at the last recorded cutoff, so its volume covers the gap, capped at 48 ticks (one day) after a long outage. The sample is taken at the first cron run of the tick, so it is the closing price of the previous tick plus whatever the boundary's recovery and the first minutes of the tick moved.

**Retention.** `app.market.history_ticks` keeps 144 ticks (3 days). The maintainer shortened it from 7 days on 2026-12-15, once merchant supply made history write rows without players. Each sample deletes rows older than the window except each line's latest row (the one `market_history_last` points to), which stays as the chart's opening price, and marker rows older than the window. The delete is a range on the tick index with a primary-key probe per old row. The marker keeps `lines_written`, `rows_pruned` and `duration_ms` of each sample for tuning.

**Measured** in the dev stack (Docker MariaDB on a developer laptop, not the shared host), with a script that ran `MarketHistory::record()` under a mock clock over 340 consecutive ticks while it changed the stock of a random share of the then-current map's 6,840 listed lines each tick and inserted market receipts:

| Lines touched per tick | Receipts per tick | Rows written per tick (median) | `record()` median / p95 / max | Rows after 336 ticks | Data + index |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 68 (1%) | 50 | 604 | 57 / 73 / 100 ms | 201,672 | 33 MB |
| 342 (5%) | 200 | 2,413 | 96 / 158 / 599 ms | 805,837 | 124 MB |

These runs used live order pricing (#38). Building a chart answer took 13–16 ms for one port and 19–23 ms for the map average, before the 60-second cache. Earlier runs on a busier host, under the retired `priceStock` basis, took 153 / 370 ms medians for about the same rows. An earlier version found each line's latest row by grouping the whole history. It wrote the same rows, but its sample took a median of 2,254 ms and up to 9.2 s at 1% once the table held 220,000 rows. `market_history_last` replaced it.

A touched line writes a row on every tick until its stock, and so its live price, has recovered to the target. Recovery moves about a twentieth of the target per tick ([recovery scales with the line](#pricing-and-replenishment)), so a line emptied or filled to twice its target takes up to 20 ticks. Rows per tick are about the touched lines per tick times their recovery time. Re-measure on the shared host before raising the retention.

**With merchant supply** (issue #30, 2026-12-15). Lanes move about 1,830 lines without any player, so history is no longer quiet at low population. In the same dev stack, 60 consecutive samples with no trades wrote 1,237–1,383 rows each (median about 1,275, including map averages) and `record()` took a median of 145 ms (127–340 ms). At 7 days that was about 430,000 rows, roughly 66 MB by the table above's ratio of size to rows. At the 3-day retention it is about 184,000 rows, roughly 28 MB; real trading adds to it. Re-measure on the shared host before raising the retention. Writing a merchant-only move only past a threshold remains an option if it is still too high.

**Reading.** The internal series uses the retained rows, an opening price and the current quote. These prices cannot be used to fill missing observations.

**Solo play** keeps no price history. Its markets live in one browser save and change only when this player trades, so a chart would show nothing new; the buttons are hidden offline and for guests.

### Average price paid

A captain snapshot reads quantities and costs together in store and commodity order. Boards and leads use their existing transaction for this read. A standalone snapshot opens its own transaction. An order still locks the captain, movement and voyage rows, then ship items and cargo. The locking cargo read supplies both quantities and costs after any wait. A recorded zero remains distinct from an unknown cost. Replaying a receipt still returns before the cargo read.

`captain_cargo.cost_minor` holds what each hold or entrepôt stack cost, using the average-cost method ([`CostBasis`](../backend/src/Market/CostBasis.php)). A purchase adds its total. A sale removes its share of the cost, rounded down. A store or withdrawal moves that share with the units. A catch adds units at no cost. An emptied stack loses its row and its cost. The value is written in the order's transaction, after the cargo row and under the locks the order already holds.

Cargo held before migration `20261214200000` can have a NULL cost. The inventory and captain page show *Paid 0.00* and *no purchase recorded*. The trade desk and **Find ports** show **Cost unknown** and no profit or margin for those units; trade leads rank them by proceeds. Viewing a stack leaves its stored cost unchanged.

For example, start with six unpriced crates of fish and buy two more for 4 silver each. The eight crates cost 8 silver in total, so the new average is **1 silver per crate**. A later purchase adds its full cost to that total before the game calculates the new average.

| Order on a stack with no recorded cost | Result |
| --- | --- |
| Buy, catch, store or withdraw into it | The old units count as paid 0. The stack records the cost of the incoming units |
| Sell, store or withdraw out of it | The units left stay unrecorded |
| Move its units into a store that holds some of that good | The incoming units count as paid 0. The destination keeps its existing total cost |
| Move its units into an empty store | They stay unrecorded |
| Empty it | The game removes the row and its cost |

A catch in an empty hold has a recorded cost of zero. The game displays it as an ordinary average. The board returns total cost in soldi and the client divides by the number of units. Solo saves use the same rule in [`costAfter`](../frontend/apps/ocean-lab/src/atlas/markets.ts). Both implementations run the cases in [`market-parity.json`](../shared/data/economy/market-parity.json). The cost is for display only. It moves no silver, has no ledger lines and plays no part in the audit.

### Pricing and replenishment

This section describes the half-hour recovery rules. Every order is priced along the curve from live stock (see [Order pricing](#order-pricing) and the [live order pricing decision](decisions.md#2026-12-15--live-order-pricing-and-public-market-prices)). Public prices, availability bands and nearest-first product search use the same live curve: a public quote's buy and sell are the price of the next unit.

| Market | Count | Typical reserve | Maximum price swing before spread | Units recovered each half-hour at the typical reserve |
| --- | ---: | ---: | ---: | ---: |
| Major port | 32 | 600 | 9% ordinary, 35% made or wanted | 30 |
| Regional port | 205 | 230 | 30% | 12 |
| Small town | 131 | 80 | 45% | 4 |
| Village | 637 | 40 | 45% | 2 |

At rank one the `hub` settings replace the tier swing. Exports and made goods get 12 extra percentage points of discount, imports and wanted goods 12 extra points of premium. The staple biases become −34% and +37%. Regional goods start at −47% or +57% before distance. This changes value only. Existing reserve calculations, town variation, spread, step cap and administrative overrides still apply.

### Order pricing

Every order is priced along the curve from the **live stock**, in one integer total ([decision 2026-12-15](decisions.md#2026-12-15--live-order-pricing-and-public-market-prices)). Think of the stock as numbered slots: the unit that moves the pricing stock between `b − 1` and `b` has the mid price `value × (1 + swing% × (target − b + ½) / target)`. A buy of `n` units from stock `s` takes slots `s, s − 1, … s − n + 1`; a sale of `n` units into stock `s` fills slots `s + 1 … s + n`. The order total is the sum of those slot prices times `1 ± spread` (5%), rounded once: up for a buy, down for a sale. `MarketRules::quote` sums the arithmetic series in closed form with integers only (doubled, to keep the half slot), and the browser does the same in `BigInt` (`markets.ts`), so both agree for any admin-set line within PHP's 64-bit range; [`market-parity.json`](../shared/data/economy/market-parity.json) pins the vectors.

- **The posted price** is the price of the next unit: slot `s` to buy, slot `s + 1` to sell. Five sacks of grain at Venice's balanced stock (624) cost 9.30 silver; selling them straight back earns 8.41. With current tuning, 100 grain at Venice averages 0.6% above the first unit, 600 grain 4.2%, and a whole village line about 22%.
- **Splitting never pays.** The slots are the same whichever way an order is cut, and each extra order rounds once more against the captain, so several small orders never cost less (or earn more) than one order. A unit bought and sold back crosses the same slot, so a same-port round trip loses the spread on both sides, about 9.5%.
- **No lag to exploit.** The old `priceStock` basis, which followed stock by at most a twentieth of the reserve per tick, is retired. Buying out a line, waiting while it recovers and selling back at the same quay now always loses: recovery only moves the stock back toward the reserve, so the sale fills higher slots, which are cheaper, than the purchase emptied. The same holds for dumping and buying back. Unit tests check both at every tier (`MarketRulesTest`, `markets.test.ts`). Buying into someone else's glut above the reserve and selling after the line recovers can still gain; that is speculation on a move the seller paid for.
- **Merchant calls are real stock** ([issue #30](https://github.com/Starbugstone/age-of-sail-mmo/issues/30), [decision](decisions.md#2026-12-15--npc-merchant-calls-as-real-supply-and-demand)). The separate `lots`, which a captain could trade but which stayed out of the price and cleared at :00 and :30, are retired. Merchant deliveries and departures affect stock for three hours or, for matched freight, three days and price like any other unit, so NPC traffic moves live prices without a jump at the half-hour ([merchant supply](#merchant-supply)). The board no longer reports `lots`.
- **Recovery scales with the line** (issue #26). Each half-hour a line's stock moves toward its target by `max(1, ⌈tier flow × target / tier reserve⌉)` units, so a line at the tier reserve recovers the tier flow (30, 12, 4 or 2) and a small luxury line a share of it. An admin `recovery_units` override still wins. The price step needs no scaling: one unit moves the price by `swing / target`, already relative to the line's size. A wanted line now takes about half its reserve at once and a twentieth of it every half-hour after, under three reserves a day; before, spices wanted at a major port refilled at 30 units a half-hour whatever their 66-unit target.
- **The ordinary curve caps single-unit moves at 5% before food premiums** (`stepCapPercent` in [`coastal-markets.json`](../shared/data/economy/coastal-markets.json), [decision](decisions.md#2026-12-16--balanced-map-average-and-a-cap-on-the-price-step)). A line's swing is the smaller of its tier's swing and 5% × its reserve at rest, so a line of a few units swings less than its tier: a village that wants six blocks of marble swings 30%, not 45%. The posted buy and sell prices are one stock slot apart, so the cap also bounds the gap between them at the spread both ways plus one step (about 15%). In the original survey the cap bound on 97 of the 6,840 lines, all regional goods at villages (reserves of 5 to 8 units); every staple line keeps its tier's swing. When the cap was added a village held half as much at a 65% swing: it bound on 689 lines, and a village wanting three blocks of marble, uncapped, posted buy 16% above and sell 15% below the line's value and paid 44% of the value for the third block. An event or an admin reserve override keeps the line's swing, so the step can exceed 5% while a blockade halves a small reserve.
- **Busy lanes recover faster** (issue #30). A line that trading merchants call at also recovers in proportion to its traffic: `max(1, ⌈tier flow × target × (320 + calls) / (tier reserve × 320)⌉)`, where `calls` is the number of trading calls a day at that port for that good and 320 is `merchants.recoveryCallsPerDay` in [`coastal-markets.json`](../shared/data/economy/coastal-markets.json). A line with 320 calls a day recovers twice as fast as a quiet one of the same size. `tools/economy/port-goods.mjs` bakes the calls into [`port-goods.json`](../shared/data/economy/port-goods.json) as `traffic` from the shipping timetable, so the server and browser do no extra work. Lines no lane serves keep the #26 rate. Venice grain, with 169 calls a day, recovers 48 units a half-hour instead of 32. The baked figure is the built-in timetable's: admin fleet changes move the stock but not the recovery.

**Orders as limits.** The board quotes a total; the game sends it as `maxTotal` for a buy or `minTotal` for a sale, widened by `orderTolerancePercent` (2%). The server prices the order again under the row lock and fills it at its own total whenever that is within the limit, so a favourable move always fills and an adverse move of up to 2% fills and is reported on the receipt ("The price moved 0.12 silver (0.9%) against your quote"). Beyond the limit, or when the quay can no longer fill the whole quantity, the order is refused with `price_changed` and a new quote; the board reloads and the order slip offers to accept the new price or change the amount. The quantity is never reduced. **Max buy** is solved exactly: the largest quantity whose total fits the purse, found by binary search over the closed form, capped by hold space and stock. **Max sell** is the smaller of the hold and the room left below twice the reserve.

#### Route profitability (tuning defaults)

Historical comparison before Track F and Track M. Re-measured on 2026-12-16, after the distance premium, the deeper maker reserves and the deeper villages, with `node tools/economy/route-profit.mjs`, which mirrors the rules from the shared tables and prints both tables below. Numbers are before travel costs and are tuning defaults, not balance targets. The first table takes the best pair of major or regional ports for each good (cheapest maker or exporter, dearest buyer or importer, by posted price) and the starter brig's 120 t hold, and gives the median over the goods of each class. "Before" is the flat half-hour price at the balanced stock with tier-flow recovery; "after" is live order pricing with line-scaled recovery, buying the quantity that maximises the trip's profit.

| Good class | Purse (silver) | Before: units · profit (silver) · margin | After: units · profit (silver) · margin |
| --- | ---: | --- | --- |
| Staple | 300 | 163 · 168 · 61% | 162 · 78 · 29% |
| Staple | 3,000 | 177 · 168 · 61% | 162 · 78 · 28% |
| Speciality | 300 | 69 · 450 · 160% | 69 · 328 · 114% |
| Speciality | 3,000 | 69 · 450 · 160% | 69 · 329 · 113% |
| Luxury | 300 | 18 · 482 · 164% | 18 · 387 · 130% |
| Luxury | 3,000 | 28 · 765 · 164% | 28 · 550 · 115% |

A captain who sells into a wanted line every half-hour for a day, while the next unit still fetches the balanced price less half the swing:

| Wanted line | Tier | Target | Recovery per half-hour, before → after | Units absorbed a day, before → after |
| --- | --- | ---: | --- | --- |
| Carrara marble at Limassol | Major port | 97 | 30 → 5 | 1,459 → 284 |
| Anatolian carpets at Limassol | Major port | 85 | 30 → 5 | 1,453 → 278 |
| Carrara marble at Paphos | Regional port | 38 | 12 → 2 | 583 → 113 |
| Anatolian carpets at Paphos | Regional port | 33 | 12 → 2 | 581 → 111 |
| Raw cotton at Collo | Small town | 24 | 4 → 2 | 200 → 106 |
| Carrara marble at Yalıköy | Village | 6 | 2 → 1 | 97 → 50 |

The two tables above are unchanged by merchant supply: they start from balanced stock and sell into wanted lines, which no lane serves.

**With other captains on the route** (issue #30, re-measured 2026-12-16). The same script then simulates seven days of captains working routes. For each good, every major or regional maker or exporter is linked to its nearest major or regional buyer or importer. Captains arrive evenly through the day, travel at 3 m/s, and each buys the quantity that maximises the trip's profit given the stock at both quays, counting cargo still at sea towards the far market. A captain who cannot profit sails empty. "Before" is #26's recovery with the old half-hour lots; "after" is traffic-scaled recovery with the merchant units of [merchant supply](#merchant-supply). Medians over routes, before travel costs, tuning defaults:

| Good class (routes) | Captains a day per route | Before #30: per laden trip · route a day (silver) · trips laden | After #30: per laden trip · route a day (silver) · trips laden |
| --- | ---: | --- | --- |
| Staple (237) | 1 | 48 · 48 · 100% | 49 · 48 · 100% |
| Staple (237) | 4 | 34 · 126 · 100% | 34 · 127 · 100% |
| Staple (237) | 16 | 13 · 163 · 92% | 14 · 168 · 91% |
| Speciality (52) | 1 | 182 · 104 · 57% | 182 · 104 · 57% |
| Speciality (52) | 4 | 120 · 127 · 25% | 120 · 127 · 25% |
| Speciality (52) | 16 | 52 · 153 · 20% | 52 · 153 · 20% |
| Luxury (38) | 1 | 407 · 228 · 57% | 407 · 228 · 57% |
| Luxury (38) | 4 | 258 · 269 · 29% | 258 · 269 · 29% |
| Luxury (38) | 16 | 129 · 345 · 18% | 129 · 345 · 18% |

A route's daily take saturates as captains are added: sixteen captains a day share about 3.5 times what one earns on staples and 1.5 times on luxuries. Faster recovery on lanes lifts a crowded staple route by about 3%. Speciality and luxury lines have no lanes, so nothing changes for them until [regional lanes](#merchant-supply) exist.

With no players at all, merchant traffic alone now moves each served line's posted price within a day by:

| Market | Lines a lane serves | Day range of the posted price, median (90th percentile) |
| --- | ---: | --- |
| Major port | 74 | 1.9% (2.8%) |
| Regional port | 427 | 3.1% (4.5%) |
| Small town | 243 | 5.8% (9.0%) |
| Village | 1089 | 5.8% (9.5%) |

Before #30 these prices were flat. A village line moved 16.9% (27.6%) a day while a village held 20 units at a 65% swing; at 40 units and 45% (2026-12-16) it moves like a small town's.

### Cargo at sea and ashore

**Inventory** or **I** opens a read-only manifest at sea. The signed-in game reads the [inventory endpoint](api.md) on open and on **Refresh**. One query returns this captain’s purse, hold and acquisition costs together. Solo uses the saved trade record and guest play uses the current page’s memory. A fresh fish unit is a 25 kg crate. Four crates add 100 kg. Existing saves, prices and ledger quantities retain their meaning.

Each square holds one stack of a commodity, with 18 squares per page. A stack is a view of the total quantity, grouped by the commodity’s stack limit. The Mediterranean brig still carries up to 120,000 kg. A new page appears as needed. Selecting a square shows the contents, weight, total units of that good and average cost.

At the **Entrepôt**, choose a stack on either side, enter the amount and choose **Deposit** or **Withdraw**. The quantity starts at one stack or the amount that fits. **Max** includes other stacks of that good, subject to free weight and the command limit of 10,000 units. The server validates the quantity and destination again. Read-only town tours allow inspection only.

### Scheduled merchants and fishing

One merchant slot in four trades at the shared stalls, plus admin-assigned ships whose `trades` flag is set. Each trading ship takes its scheduled cargo at departure and delivers it at the next stop ([merchant supply](#merchant-supply)). This models market supply and demand without individual NPC wallets or background writes.

### Merchant supply

Merchant calls are real stock ([decision](decisions.md#2026-12-15--npc-merchant-calls-as-real-supply-and-demand)). The quay's stock at any moment is

`stock = clamp(recover(balance, ticks) + merchant(now), 0, 2 × target)`

where `balance` is what players and admins left (stored `units` less the `merchant_flow` stored with them), `recover` is the usual [half-hour recovery](#pricing-and-replenishment) toward the target, and `merchant(now)` is a function of the shipping timetable, published passage history and the server clock ([`MerchantSupply`](../backend/src/Market/MerchantSupply.php), mirrored in `atlas/merchantSupply.ts`):

- **Main routes.** Run `node tools/economy/port-goods.mjs` after changing the timetable, roles or freight settings. The generator pairs an outgoing cargo with the next stop's incoming call, including the circuit wrap. Both must list it. Assign roles −1 for producers and exporters, 0 for ordinary stalls and +1 for importers and wanting towns. Only a leg going to a higher role qualifies. The generated `freight` table indexes 48 legs on 33 regional and trunk routes by route and call kind. The two calls use the same units. This is projected supply, without a remote stock read or an NPC inventory. An assignment must be active at each call for that call to count.
- **Slow release.** A regional shipment is 6 units and a trunk shipment 24, doubled for a direct producer-to-buyer match. For each eligible call, multiply the signed units by a weight rising from zero at the call to one after 24 hours, then falling to zero at 72 hours. Round the magnitude half up per call. Sum and cap the result at ±20% of the current target, rounded down. No mean is subtracted here. Repeated departures reduce resting supply while arrivals raise it. A sale adds stock immediately and the player balance recovers by the normal half-hour rule. [Track M](living-world-plan.md#track-m-living-market-equilibrium) records the dump and recovery trial.
- **Other calls.** Coastal and unmatched calls retain the short window. Each adds or removes a hashed lot of 0 through `max(1, round(target × lotPercent / 100))` units for three hours. Subtract the signed expected value over the active interval per route, rounded half away from zero. The stock has no half-hour reset.
- **Bounds.** Each stream visits at most one more call than its sailing-time window divided by its cycle. The assignment lookup covers the longer UTC window. The final clamp still applies after combining both components.

| Setting (`merchants` in [`coastal-markets.json`](../shared/data/economy/coastal-markets.json)) | Default | Effect at the default |
| --- | --- | --- |
| `windowSeconds` | 10,800 (3 hours) | A lot stays about 3 h. A line's price sways by about 0.6% (major port) to 5% (village, measured before the village reserve was doubled on 2026-12-16) standard deviation |
| `lotPercent` | 2 | Venice grain (target 624) moves up to 12 sacks a call; a village line 1 |
| `recoveryCallsPerDay` | 320 | A line with this many calls a day recovers twice as fast ([recovery](#order-pricing)) |

**Orders and boards.** The board, a remote quote, product search and the map survey project the same way; an order projects once under the row lock and prices from that stock. The write stores `units = stock − delta` and `merchant_flow = merchant(now)`, so the next read recovers only the balance and adds the merchant units of its own moment: a call that lands between the board and the order moves the price, and the order fills within its limit or is refused with `price_changed` ([orders as limits](#order-pricing)). Replaying an order returns its receipt and does not move stock again. The ledger and audit are unchanged: merchants have no ledger lines; only players and admins write rows.

**Clamped moments.** If merchants would take a line below zero, the stock reads zero. A player order at that moment stores the merchant units of the moment with the shortfall left in the balance, so the town effectively kept the units merchants could not take. This is rare at the defaults and never makes stock negative.

**Solo play** projects the same function from the built-in timetable and saves `{units, tick, merchant}` per line, so a solo line behaves like an online line with no admin assignments or weather history. [`merchant-parity.json`](../shared/data/economy/merchant-parity.json) pins 272 vectors across nine ports and both implementations (`MerchantStockTest`, `merchantSupply.test.ts`).

**Deploy and rollback.** Ship the generated table, tuning, PHP and client together. No migration or backfill. Existing `port_stock` rows and solo saves subtract the merchant offset saved under the previous release, recover that player balance, then add the new projection. This causes a one-off stock shift on affected legs and immediate repricing of hub curves. Recorded observations, receipts, ledger and history stay frozen. A newly reconstructed historical quote uses the installed rules. Restore the previous code and data together to roll back, with the same one-off recalculation.

### Fishing boats and town food

**Famished** means every listed food is below a quarter of its own reserve. Bring grain, salted fish or fresh fish. The buyer's premium rises linearly to 60% when all are empty. Each sack or crate you unload can lower the bid for all three foods. The slip prices the entire delivery and still adds the fixed catch bonus per offshore crate. A town can charge extra for its last sacks even when it has plenty of fish.

**Food carts are late** warns that inland deliveries have stopped. Residents keep eating. A town can ride out the delay on its reserves, local production, fishing returns, scheduled sea trade and player deliveries. Only stock determines the Famished label and the relief premium. A regional price cause takes precedence over the warning, and Famished takes precedence over both.

Each town gets its own staggered five-day window from the market event seed. The chance of a delay per window is 0% at rank 1, 23% at rank 2 and 40% at ranks 3 and 4. A delay starts in the first day and lasts 20 to 42 hours, with a 24% chance of an extra 16 hours. Every 28 days each region has a shared 103-hour disruption, affecting a seeded 7% of eligible towns. Affected towns skip local draws within 48 hours of this interruption. The [event settings](../shared/data/economy/market-events.json) control these defaults. The shared server uses its own seed. Disabling market events also disables cart delays.

Inland replenishment pauses for food below reserve except the town's main export. Explicit admin recovery rates, surplus decay and all other goods keep their usual rules. When carts return, their deliveries rise to the normal rate over six hours, with at least one unit per recovering line each half-hour. Full stores can take longer. The [sailing trial](living-world-plan.md) measures time under the actual price threshold separately from the disruption.

During a delay, if combined stores fall below a quarter of the combined reserve before a meal, the town eats half its usual ration. Odd units alternate by UTC half-hour. Households cover any part of that meal that would take combined stalls below 9%. This never creates stock or prevents a captain buying the last sack. Rations use town balances before the temporary merchant adjustment. The posted price and Famished check use the actual stock offered at the quay, including merchant deliveries.

**Weather at sea.** Shared merchants use the [sailing progress sent to captains](movement-sync.md#shared-merchants-and-anchoring). Project the observation window into sailing time for each carrier. Each crossed call starts its own stock effect at the first UTC instant the ship reached that mark. Dwelling, heaving to or replaying a request cannot land a second cargo. A following wind advances both arrivals and departures. Freight still builds and decays in real hours. There is no additional weather delay at the quay. Player orders, admin changes, observations and the trade desk use the same projection.

**Fishing departures.** Skippers use the home sea cell at cast-off. They stay home in rough weather and storms. In calm conditions they sail at 65% and reserve two consecutive slots starting on an even slot. In a breeze they sail at 110%. Missing, stale, fallback and two-hour-old readings use the ordinary schedule. The server reads up to seven days of cell history in one query per batch. A live board or order skips this read for non-food goods and for towns where every listed food already has a balance at the target tick. Missing or older balances, mixed ticks and historical observations still use the departure history. A trip keeps its original departure date and route. The revised cast determines lamp access and yield. Stock arrives on the first half-hour bell at or after the return. Older reconstructions can lose fishing weather effects as cell history expires. Saved observations stay frozen. Solo and guest private markets retain their built-in schedules.

[Local boats](../shared/data/world/mediterranean/fishing-boats.json) leave the harbour approach, work one full cast and follow their outbound path home. From `frontend`, run `node ../tools/world/mediterranean/fishing-boats.mjs --check` to resurvey each daily alternative with the fairway planner and 40 m shore clearance. Only towns trading fresh fish qualify. The longest alternative sets the time for each leg at 4 m/s, with at least five minutes ashore between trips. The nominal return falls on a half-hour boundary. The departure date selects the mark even across UTC midnight. A closed lamp ground cancels that trip. The same ground yield, solar calendar and feeding bout at cast time govern a player's full net. There is no separate seasonal abundance model. Boats work reefs, banks, shoals and lamp grounds. Trolling needs a moving tow and has no local service.

The **Fishing** nameplate identifies a local boat. Its schedule supplies ordinary fresh fish only on return, without debiting a player net, crediting a captain or generating commercial calls, hails or merchant freight. The browser draws these trips on the sailing clock. PHP computes the returns independently. No boat positions, jobs or casts need a database row.

**One half-hour.** Start with the town balance of each listed staple after subtracting the stored merchant offset. Use each tick's event-adjusted reserve or its admin override. The town eats 1% of their combined reserves, rounded up to whole units. Each store's weight is its fraction full in basis points. Allocate whole shares, give a remainder to the largest fractional share in commodity order and redistribute unmet demand over stores still holding food. Then apply the usual recovery, land returning fish up to capacity and, at observation time, add the current commercial projection once. A missing line contributes neither need nor supply. Zero admin recovery stops replenishment but residents still eat.

**Price protection.** For a sale into slot b use the higher of the best substitute's fullness and (b − 1) divided by that line's reserve. Scale the ordinary slot price by the remaining shortage premium, in integer basis points. For a purchase use that slot's own fullness alone. This prices removal against the highest possible bid on the way back, even if a second order drains a substitute. The spread and once-per-order rounding still favour the town. Only the sale premium and the Famished label depend on other stores. The relative fullness, cause and curve freeze with an observation. Existing observations without a food curve keep their original prices.

**Writes and rollback.** A food order or admin edit locks the listed rows in order `fresh-fish`, `grain`, `salted-fish`, including first inserts. After the last lock, use one clock reading, journal all prior states, advance each balance and increment each revision. Commit with the order's single receipt and ordinary ledger entries or the admin audit. A refused limit rolls back the group. Retrying a filled order skips projection writes. Reads, landings and meals alone write nothing. Solo writes all affected balances in one save. Guest observations stay in the page.

Untouched stores start at calm reserve 48 ticks before observation. Old independent rows enter the calculation at their own ticks, with a 48-tick warm-up for missing or staggered rows. If a delay overlaps the projection, extend the warm-up back to at least 48 ticks before the first such delay. This keeps the start of a long disruption in view even when nobody visited the quay. A saved balance older than 1,440 ticks enters at the catch-up boundary, so an exceptionally slow override can retain a discrepancy after a long absence. Ship rules, event settings, routes and client together. No schema change or backfill. Restore code and data together to roll back. New projections use the restored rules from the last written balances. Existing observations and receipts stay frozen. Retain the offshore cargo catalogue and receipts. Spoilage awaits server-owned batches, age-preserving transfers, salting and ledger sinks.

### Fishing bonuses

**Hard rule.** For the same town, stock and number of crates, each harder [ground type](mediterranean.md#fishing-and-sea-life-from-the-brig) must pay strictly more. Difficulty rises from reef to bank, shoal, trolling lane and lamp ground. The [catch table](../shared/data/economy/commodities.json) gives each offshore species a fixed bonus in soldi per crate. The server rejects duplicate cargo IDs or bonuses that fail to increase. Feeding bouts affect yield only.

Price the whole lot on the live fresh fish curve, round once as usual, then add `units × bonusMinor` before checking the seller’s minimum. The same calculation applies to held cargo leads. All species share the fresh fish stock lock, capacity, market history and event effects. The stock increases by the actual crates delivered. History counts each offshore sale under fresh fish. For pirate tolls, a crate is worth the catalogue price of fresh fish plus its species bonus. Only ordinary fresh fish can be bought back. Cargo, transfers, receipts and ledger entries keep the species ID. Existing fresh fish and receipts without a species remain ordinary fish. No schema change is needed. Deploy client, server and data together. On rollback retain support for the new cargo IDs while stacks and ledger entries exist.

A registered captain's cast and haul take the same captain, movement and inventory locks as trade. The movement row holds the original ground ID, cast time and next permitted cast. Midnight moves new casts only. Leaving the original ground abandons the catch, and only trolling gear can stay out when making way. If the lease expires on an active voyage, rejoining abandons the cast because the ship may have crossed out of the lane and returned. A successful haul or a cargo seizure that changes load starts a new [course revision](movement-sync.md#ship-load-changes-at-sea) at the current pose. A cast moves no assets. A successful haul writes one positive hold entry against `fishing`, matching the receipt in species and crates. Capacity failure rolls everything back. Replaying a command returns its receipt. After a lost response check gear on sync and cargo in **Inventory**. Guest cargo lives only for the page and has no access to persistent orders.

Apply migration `20261215160000` before updating the game. It adds a nullable ground ID to the movement row. An older cast without a verifiable ground clears on sync and can be set afresh. To roll back, restore the previous release before dropping the new column. No inventory, paid cost or receipt changes during migration or rollback.

### Mediterranean shipyards

A signed-in captain can buy [hull repairs](npc-combat.md#bringing-a-damaged-ship-home) in whole points. The shipwright caps the quote at the lesser of the damage and the points the purse can cover. Each purchase sends one silver debit to `sink:repair`. The fleet bank and other captains’ purses are untouched. A stale quote, excess units or insufficient funds leaves both hull and purse unchanged.

The [starting price](../shared/data/ships/repairs.json) is 100 soldi per point. Compare a 60 silver toll on a 300 silver purse with the [local pursuit trials](npc-combat.md). Starting from a sound hull, three four-pounder hits leave 88 points and cost 12 silver to repair. Five such broadsides leave 40 and cost 60. The emergency patch caps a full repair at 65 silver. Ammunition costs extra. These examples price observed outcomes. The chances of each outcome in public play remain unmeasured.

Dock, go ashore and choose **Shipyard** at any Mediterranean port. The yard shows hold use, current draft, empty-ship ratings, the quote and the purse after fitting. Chart visits and guests sailing on the shared sea can inspect the options. Each registered captain or solo player can fit both upgrades once on the merchant brig and buy [pairs of guns](armament.md) while stations, crew and space remain available. The [shared price book](../shared/data/economy/lab-shipyard.json) sets these tuning defaults.

| Fitting | Price in soldi | Effect |
| --- | ---: | --- |
| Long sweeps | 5,500 | 20% higher rowing speed, from 1.20 to 1.44 m/s |
| Light canvas | 8,500 | 15% shorter acceleration time constant, from 4.40 to 3.74 s empty |

The [captain selected in this tab](captains.md#tabs) owns the ship and its fittings. Each captain has a separate active hull, purchased items, purse and command history, even on a shared account. Sweeps and canvas leave the 120,000 kg hold, speed ceiling and cargo cost unchanged. Guns use part of that capacity. The next sailing plan uses the new ratings. A voyage keeps the fittings it departed with, including when evaluated after a disconnect.

Online, a [refit order](api.md#markets) takes the captain lock and reads the command receipt `FOR UPDATE` so a concurrent retry sees the previous commit. It then locks the movement actor, voyage, owned items and cargo in that order. The server verifies the active lease, epoch and hull, a matching `town_walk.port`, and the usual quay checks including furled sails and stowed oars. It checks the item, ownership, price and purse itself. A captain's first successful order also brings the free brig and the starting 30,000 soldi. A refusal rolls that back too.

One transaction adds the item at its paid price to `captain_ship_item`, debits the purse, records a `refit` receipt and one matching negative silver line against `shipyard:<port>`, and updates the active movement row. No port stock is locked or changed. The [auditor](../backend/README.md#ledger-invariants) reconciles purchases at the historical price. **Retry order** sends the original command unchanged after lost confirmation. The same key and payload replay the receipt even after leaving port. Changing the payload conflicts. A fresh key for installed equipment is refused. Reopening the yard reads the current gear and purse.

Solo uses the same prices and multipliers. The yard rereads the trade save under the market's browser lock where available and commits the purse and fitting receipts in one storage write. Old saves start with no fittings. Failed writes grant nothing. Use one tab where browser locks are unavailable.

### Officers' wages and prices

[Commissions](commissions.md#the-silver) pay silver that enters the economy from `patron:<id>`, at most 120 and under half of what trading earns in the same time.

[Officers](ships-company.md) are paid at docking and signed on at a quay. That silver leaves the economy through `sink:company`. The smuggler and the chaplain change the total of the captain's own order in towns of rank 3 and below by 3 to 4%, and the surgeon adds 6 to 9% at outposts. The change is made on the finished total, after the live stock has priced the order, so posted prices and other captains are not affected. Buying and selling back in one port still loses silver. [Balance by style of play](ships-company.md#balance)

### Expected arrivals

Public prices let many captains chase the same spike. Each port shows a coarse hint of the traffic due on its lanes, for example "Busy lane: 9 traders bound for Venice within the hour", so a captain can judge the race before a long passage. It appears on the chart's town card and on the chosen resale port, and as a tag on busy and crowded towns in the town directory, the market's resale list and the product search's port rows. `atlas/arrivals.ts` (`arrivalHint`, `laneTag`, `loadArrivals`) holds the board and the wording for any other list.

**What is counted.** Only NPC merchants that trade at the stalls (one generated slot in four, plus admin-assigned ships whose `trades` flag is set), excluding local fishing boats ([scheduled merchants](#scheduled-merchants-and-fishing)). For each such ship, [`PortArrivals`](../backend/src/Movement/PortArrivals.php) counts arrivals at every stop in the window. Circuits use each departure less its dwell time, including the home stop. For a shuttle, a ship reaches the far end when its round trip reaches trip − 25 s and its home port at 2·trip − 25 s, the moments the drawn ship stops at the end of its line. An assignment counts only between its start and end. The forecast uses the opening pace until it expires. A later weather change can alter the actual arrival. The window opens at each UTC tick and the count names a level:

| Setting ([`port-arrivals.json`](../shared/data/economy/port-arrivals.json)) | Default | Effect at the default |
| --- | --- | --- |
| `tickMs` | 10 minutes | The board is rebuilt at most once per tick |
| `windowMs` | 1 hour | Arrivals due from the tick to one hour later |
| `levels` | quiet from 0, busy from 8, crowded from 14 | With the built-in timetable at 2026-12-13 12:00 UTC: 668 quiet, 226 busy and 104 crowded ports; Venice 14 (crowded), Genoa 7 (quiet) |

Evenly spaced slots make the count of a lane nearly constant from hour to hour. It describes the lane rather than a moment, and changes when an administrator moves ships. All values are tuning defaults.

**Player ships are not counted (decision, 2026-12-15).** Reasons:

- A player's arrival time is not known cheaply. A voyage is timed only by simulating its steps, and a ship steered by hand has no destination at all, so any count would be partial.
- Counting them would mean reading every sailing voyage on the map each tick, against the rule of no whole-world queries.
- At alpha population a level that moved by one when a player set a route would tell watchers that someone is heading there, especially next to the roster's away ships.

The board therefore reads the shipping timetable, `npc_passage` and `merchant_assignment`, never `movement_voyage`, `movement_actor` or the captain tables. `PortArrivalsApiTest` checks that a voyage to Siderno leaves the answer byte-identical and that the request queries no player table; `ArchitectureTest` keeps those names out of the class and keeps the board off the movement poll. If player traffic is added later, it may only raise the level from a per-port counter written when a route is set, with a minimum number of ships before it counts, and never appears in `npcTraders`.

**Cost and caching.** One board covers every port. It is built once per tick from the cached timetable, one read of `merchant_assignment` and one of the most recent carrier clocks at the opening bell, and kept in the Symfony app cache under the tick and the modification times of the two data files. Before weather was introduced, counting the 13,649 built-in trading slots took a median of 30 ms (25–36 ms over 7 runs; PHP 8.3 CLI in the development container, 8 cores, load average 2, 2026-12-15), plus the assignment read; hosting capacity is unmeasured. An admin fleet change shows at the next tick, up to 10 minutes later. The browser fetches the board once per tick and shares it between views; a failed fetch shows no hint and is retried after a minute. Solo play and guests count the built-in timetable in the browser with the same rule ([`arrivals-parity.json`](../shared/data/economy/arrivals-parity.json) pins both implementations); they do not see admin fleet changes. The demo build makes no request.

### Server and recovery

Migration `20261216120000` deletes the recorded map averages (settlement `*`) from `market_history` and `market_history_last`, because the [map average](#map-average-and-clues) changed definition: kept, every regional good's map chart would show a fall of 20 to 30% at the deploy that no town's price made. The map charts start again from the default average; town rows, stock, receipts and the ledger are untouched. Its `down()` deletes the same rows, so an older release also starts its own average afresh. Deploy the server and the game build together: an older game build still works, but compares prices with whichever average the server sends. The step cap needs no migration. It changes the posted prices of the 689 capped lines at once (their stock rows keep their units), so their town charts record a step at the next sample; ship `coastal-markets.json` with the code. To roll back, deploy the previous release.

Migration `20261215200000` adds `market_history`, `market_history_tick`, `market_history_last` and the index `idx_receipt_command_time` on `action_receipt`. It is additive: an older release ignores the tables. Its `down()` drops the index and the three tables, which loses the recorded history; charts then start again from the live price. Roll back the code first, then run `down()` if the tables should go. Building the index on a large `action_receipt` is an in-place InnoDB operation that does not block writes.

Apply migration `20261215120000` before the server and client. It adds `refits` to `movement_actor` and `movement_voyage` (0 for existing rows, 1 for sweeps, 2 for canvas, 3 for both). Higher bits store paired guns in [station order](armament.md#orders-and-recovery). Preserve the gun-aware reader and audit once pairs have been sold. For rollback revert the code first, keep the columns, preserve owned items, receipts and ledger, and retain the refit-aware audit. Old movement code ignores fittings. If dropping the columns is necessary, finish active voyages and back up first. The down migration loses their departure settings. A later upgrade restores the ship's gear from ownership on join.

Migration `20261214200000` adds a nullable `captain_cargo.cost_minor`. Releases predating that column ignore it and leave the cost of new cargo unrecorded. The down migration drops only the recorded costs. Counting unpriced units as paid zero when a stack grows requires no additional migration. It affects only subsequent orders, and reverting the code preserves the totals already written. Ship `goods.json` and `port-goods.json` with the code that reads them. A port missing from the table fails its board with a server error rather than trading the wrong goods.

Live order pricing (2026-12-15) needs no migration. `port_stock.price_stock` is no longer read; orders and admin edits keep writing the live stock into it, so a release rolled back to the lagging basis resumes from the current price instead of jumping. Deploy the server and the game build together: the old `total` field is refused with `invalid_order`, and an old client's order fails safely without moving anything. To roll back, deploy the previous release; nothing in the schema or the data needs undoing. Drop the column only in a later release, once rollback past this one is no longer wanted. Market receipts written since carry `maxTotal` or `minTotal` and keep `total`, so the ledger audit reads both generations; it also checks that no fill broke its limit.

Merchant supply (issue #30) needs no migration either. `port_stock.merchant_flow` now means the merchant units inside the stored `units` when they were written, instead of the half-hour's lots. On deploy, a row written by the previous release subtracts its old lots (a few units) and adds the new merchant units: a one-off shift of at most a few percent of the target, only on lines a player or admin has touched. Rolling back reverses the same shift; nothing needs undoing in the schema or the data. Ship `port-goods.json` (now with `traffic`) and `coastal-markets.json` (now with `merchants`) with the code, and deploy the server and the game build together. An older game build reads a missing `lots` as zero, so it prices from the stock exactly as the new rule does; its solo saves gain the `merchant` field on the next write.

Migration `20261214160000` adds nullable `port_stock.price_stock` and `movement_actor.town_walk`. Existing stock rows and solo saves use their saved stock as the starting price basis. Deploy the migration before the new client and server. Roll back the code first. The down migration drops only the price basis and temporary town visits. It preserves stock, balances, receipts and ledger history. Old pending totals still require the server’s current price unless replaying a committed receipt.

Apply migration `20261214120000` before updating the game. It adds anchor and net state to `movement_actor` and the projection column to `port_stock`. Roll back code first and keep the columns for forward recovery. The down migration discards anchor state, casts, cooldowns and flow offsets. Existing hauled cargo, receipts and ledger rows remain. Retain the fishing ledger audit rule for those receipts.


Apply migrations `20261213120404` (captain, receipts and ledger) and `20261213193000` (local stock) before enabling the build. Both are additive. Roll back the code with the data intact. The down migrations destroy their respective data. Restore a consistent backup of both sets of tables and movement state if reverting the schema.

These market endpoints are the game's only trade path ([API](api.md#markets)). Authenticated `GET /api/v1/markets/{port}` returns the projected stock, purse, hold and personal entrepôt. `POST` takes exactly `commandId`, `epoch`, `commodity`, `units`, `side` and, for a buy, `maxTotal` or, for a sale, `minTotal` in soldi. The server checks its own active movement plan, lease, hull and position, prices the order from the locked stock row and fills it only within the captain's limit. A price beyond the limit, too little stock or room, an expired lease or an invalid balance rolls back the transaction. The first successful order creates the captain and records the one-time 300 silver grant and starter brig if needed. The order and grant have separate receipts.

The write locks the captain first, checks the receipt, then locks the movement actor, voyage, items, cargo and the stock row or [listed food group](#fishing-boats-and-town-food). Concurrent captains trading the same goods or substitutes serialize on those locks. The second order is priced from the stock the first left, so it fills within its limit or is refused with a new quote, and is never debited a total it did not accept (functional test `testTwoCaptainsOnOneLineFillWithinTheLimitOrRequote`). The lock timeout is two seconds with at most three attempts. A successful order commits stock, purse, hold, load, receipt and ledger together. Each ledger delta must match its purse or cargo change. A repeated command id with matching parameters returns the original receipt and a current board, even if the ship has moved or the price has changed since. Reusing an id with different parameters fails. After a lost response choose **Retry order**. On a reload check the current purse and hold before ordering again.

For a private transfer the same endpoint checks the quay and locks the captain, movement, items and cargo in that order. It skips the stock lock. A `store` order moves a whole quantity from hold to entrepôt and `withdraw` reverses it. Both require a zero total. Two equal and opposite ledger entries move one commodity. The load, balances and receipt commit together with no change to silver or public stock. Insufficient goods or hold capacity rolls back the whole transfer. Use the same retry rules as for a purchase. The existing cargo and receipt tables hold this data. Preserve them on rollback and keep the transfer-aware auditor for historical entries.

Solo mode keeps its own purse, hold, entrepôt and stocks in one browser storage entry. It uses the same price curve. Solo travel shortcuts and data never affect the server. The legacy fixed-price markets below are test fixtures.

## Market moves

The server records large orders and regional events in `market_move`. Online players receive neither the global list nor an away summary, and the game has no screen for them.

**What counts as large.** An order is large when it moves the line's posted mid price by 4% or more (`MarketMoves::THRESHOLD_BP`) and is worth at least 50 silver (`MIN_TOTAL_MINOR`). The value floor keeps village orders of a few units out of the feed. Both numbers are tuning defaults ([decision](decisions.md#2026-12-16--economy-tuning-after-the-open-questions-review)). The move is measured between the live spot mid price at the stock before the order and after it, on the same curve the board posts and orders are priced on ([order pricing](#order-pricing)). `MarketMoves::price()` is the only place that names the pricing function. With the 9% hub band a Venice grain line (reserve about 620 sacks) needs about 280 sacks for 4%. On a small line the 50-silver floor usually binds first. From the balanced stock, the smallest order that reaches the feed has a median of 361 silver at a major port, 83 at a regional port and 51 at a small town or village, and every line on the map can reach it.

**Writing.** The quay market order writes the entry in its own transaction, after the receipt and before the stock update. It is one `INSERT` into `market_move`, and only when the order is large. The row is keyed by `receipt_id` (unique), so:

- a replayed command returns its stored receipt before any write and adds no entry;
- an order that fails after the insert (for example `hold_full`) rolls the entry back with the trade;
- a lost response that is retried with the same command id never duplicates the entry.

The insert takes no new lock. The captain row is already locked, the receipt row was just written in the same transaction, and inserts with different keys do not wait on each other. Transfers and fishing never write an entry. Only captains trade on the server, so a guest never appears in the feed.

**Names.** The feed stores the captain id, not the name. It reads `COALESCE(captain.name, user_account.display_name)` when it is served, so a name change shows at once. An account can choose **As "a merchant"** on `/account` (`user_account.market_name_hidden`, audited as `account.market_name`). The preference belongs to the account, not to each captain: one choice covers every captain of the player, including captains commissioned later, and it also hides entries written before the change. A suspended account also reads as "a merchant". Names are shown by default.

**Reading.** The [moves endpoint](api.md#market-moves) returns only the captain’s own preferences and cargo information alongside an empty list.

- **Watched goods**: up to 8 commodity ids in `captain.watched_goods`, replaced as a whole by one `UPDATE` of the captain row. The list is a feed preference, so it does not change the captain revision.
- **Seen mark**: `captain.market_moves_seen_id`, the newest entry the player was shown. It only moves forward and never past the newest entry.
**Retention.** `app:cron:run` deletes entries older than 7 days (`KEEP_DAYS`) in batches of 5,000.

**Migration and rollback.** Migration `20261215190000` adds the `market_move` table, `captain.watched_goods`, `captain.market_moves_seen_id` and `user_account.market_name_hidden` (default 0: named). It is additive: an older release ignores all four. Roll back the code first. The down migration drops the feed, every watched list and seen mark, and every opt-out. Trades, receipts and ledger rows are untouched. Restore a backup if the opt-outs must survive a schema rollback.

## Town crises

Every five days one regional port has a fever that all captains share. It pays 25% more for grain and salted fish and sells none. Its own goods then cost 10% less or 10% more for a day, depending on what captains brought. This is a change of the posted line in the present half hour, laid over events and food premiums. It never enters the replay of the stock. Rules, the most it can pay, locks and rollback: [town crises](town-crises.md).

## Regional market events

Without players most lines would sit at their defaults, and the public prices could be solved once and copied forever. Regional events move prices on their own: a harvest failure, a bumper harvest, storms closing a coast, a blockade, shipyards buying timber, a rich fishing season ([decision](decisions.md#2026-12-15--regional-market-events)). Rules: [`RegionalEvents`](../backend/src/Market/RegionalEvents.php), mirrored for solo play by [`atlas/regionalEvents.ts`](../frontend/apps/ocean-lab/src/atlas/regionalEvents.ts); tuning: [`market-events.json`](../shared/data/economy/market-events.json).

**Regions.** Eleven regions group the atlas's country codes, with two latitude/longitude cuts that split Italy into the Ligurian and Tyrrhenian coast, the Italian Adriatic and Sicily with Malta: Iberian coast, Barbary coast, Tunisia and Tripolitania, Provence and Corsica, Eastern Adriatic, Greek coasts and islands, Anatolia and the Straits, and the Levant, Cyprus and Egypt (35 to 209 ports each). The country of each town is exact data. The HUD's sea basins were considered and rejected: their boxes put Naples in the Adriatic. `goods.json` origin boxes cover only the towns that make a speciality. [`tools/economy/market-regions.mjs`](../tools/economy/market-regions.mjs) bakes each port's region, the goods each region *makes* (a port's export staple or speciality) and the goods it *trades widely* (listed by at least 20% of its ports) into `market-regions.json`; `npm run test:trade-tools` fails if the table is stale.

**Schedule.** Each region runs on windows of 5 UTC days, offset per region so regions do not all turn over on the same date. A window holds at most one event, drawn only from the seed, the region and the window's first UTC date with the shared `scheduleHash`:

1. with a 70% chance there is an event;
2. its kind is weighted among the kinds that have a candidate good in the region;
3. its good is one of the candidates: what the region makes, or trades widely, filtered by the kind's list;
4. it starts within the window's first day, on a half-hour tick, and lasts 1 to 3 days.

Every event ends at least one day before its window does. Each region therefore has a quiet run at the end of every window, and one event at a time.

**What an event changes.** The shift applies at one place, `MarketRules::lines()`, to the line's target (reserve) and value; flow and swing are kept, so stock recovers at the usual speed towards the new target. A shift ramps linearly over 6 hours (12 ticks) at each end, so no price steps at midnight or at the start tick. Each tick moves a shift by at most 1/12 of its full value; with the defaults the target moves at most 4.2% of the reserve a tick, slower than a default line recovers (about 5%), so an untouched line keeps up with its target. An admin override of reserve or price pins that field: the event moves only the fields left at their defaults.

| Kind (`market-events.json`) | Weight | Goods | Target | Value |
| --- | ---: | --- | ---: | ---: |
| Harvest failure | 3 | made: grain, olive oil, wine, figs, currants, cotton, sugar, dates, saffron | −40% | +30% |
| Bumper harvest | 3 | same | +40% | −20% |
| Storms close the coast | 2 | traded widely: any | −30% | +20% |
| Blockade | 1 | traded widely: any | −50% | +40% |
| Shipyards buying | 1 | traded widely: timber, cork | −25% | +25% |
| Rich fishing season | 1 | made: fresh and salted fish | +40% | −20% |

| Setting | Default | Effect |
| --- | --- | --- |
| `windowDays` | 5 | One possible event per region every 5 days |
| `chancePercent` | 70 | With 11 regions, about 1.5 new events a day and 3 to 4 in force at once |
| `startWithinTicks` | 48 | Start within the window's first day |
| `minDurationTicks` / `maxDurationTicks` | 48 / 144 | 1 to 3 days |
| `rampTicks` | 12 | 6 hours up, 6 hours down |
| `quietTicks` | 48 | Every window ends with a calm day (checked against the other settings by `market-regions.test.mjs`) |
| `tradedPercent` | 20 | A good counts as widely traded in a region when 20% of its ports list it |

All numbers are tuning defaults, not measured.

**Projection across a boundary.** The existing rule holds: advance with the old rate up to the event boundary, then the new one. `MarketRules::advance()` moves a stock row from the tick it was written to now one half hour at a time at the line in force during that half hour; it computes this in closed form between the ticks where the shift changes (only ramp ticks), so it equals the tick-by-tick walk exactly. The work is bounded: when the region's last quiet run (a full day with no event) lies after the row's tick and the line's recovery covers the widest possible gap within it, the stock is known to sit at its calm target at the end of that run, and the walk starts there, at most one window back. A line whose admin recovery rate is too slow for that walks at most 30 days (`MAX_CATCHUP_TICKS`). An untouched line, and a stock row created by an order or an admin edit, starts from `rest()`: its calm target advanced the same way, so creating a row never moves a price. `RegionalEventsTest` checks advance() against the tick-by-tick walk on more than 500 cases and the long-gap shortcut against a 30-day walk.

**With merchant supply.** Events touch only the stored balance's recovery. [Merchant units](#merchant-supply) are added on read from the timetable and the line in force at that moment, so the freight cap and short-window lot size follow the shifted target during an event (a harvest failure's smaller target means smaller lots) and from the calm target after it. A row stores the merchant units of the moment it was written (`merchant_flow`), so `units − merchant_flow` is the balance that `advance()` carries across the boundaries, and the read adds the merchant units of its own moment. `MarketEventsTest` and `regionalEvents.test.ts` buy mid-event and read the line after the event ends, checking both against this rule.

**Caches.** `MarketRules::version(tick)` includes a signature of the shifts in force, and the map index and price history cache keys include it, so a cached answer never outlives a change of shift. The product search and the board are not cached.

**Price history.** The cron's sample prices lines with the shift in force, so an event's ramp is recorded like any other price change. A line's default, the price an untouched line is compared with before it has a row and the chart's unrecorded opening price, is its calm line at its calm target. An untouched line that an event moves therefore gets rows during the event, and returns to none needed once it settles back.

**Server schedule and solo play.** The server seeds its schedule from its own private setting, `MARKET_EVENT_SEED` (a positive integer; [deployment](deployment.md#5-add-the-mail-settings-and-the-database-version)), so nobody can read the coming events from the public data. It is not derived from `APP_SECRET`: rotating the secret after a leak never redraws the economy mid-event, and a leaked secret does not reveal the schedule. Changing the seed redraws every coming event; the feed keeps the wording of entries already written. Unset, dev and test use the public seed; production with events on refuses to run, and its readiness check fails, so such a release never goes live. Solo play draws the public seed of `market-events.json` in the browser, and its boards, offers and map index move with it. Guests play solo and see solo events. `MARKET_EVENTS=0` turns events off; the functional tests run with it so fixed prices stay fixed, and `MarketEventsTest` turns them on. Vitest runs solo play calm for the same reason. `market-events-parity.json` pins the public schedule, the shifted lines and the projections for both implementations.

**Where players see events.**

The port ledger, order slip, product finder and chart show the cause observed with a price. The six kinds in `market-events.json` supply labels and short explanations. The server attaches the explanation to the affected good while its shift is in force. A line with both target and value pinned by an administrator skips it. A quiet line or older snapshot may have no cause. Solo play retains the public schedule and full market information.

`PortMarket::project` is the extension point for a future long-haul arrival. Resolve the arrival from the port, commodity and historical projection time there, and store its explanation in the same quote. Reading a book or accepting a note must never consult today's shipping schedule. Cron continues recording regional events for internal use. The online feed and history expose no global shifts.

**Migration and rollback.** Migration `20261215210000` adds the nullable `market_move.event_key` with a unique index. It is additive: an older release ignores the column and shows event entries with its generic wording. To roll back, deploy the previous release: prices return to the calm lines at once (a step of up to the active shift), and stock rows keep their units. The down migration drops the column; event entries stay and read as generic events.

## Administrative changes

Each **Town markets** save locks one `port_stock` row using the same insert and locking read as a player order. The form must match both its revision and the projected stock. Trades and admin changes increment the revision. A stale or repeated request changes nothing. After an interrupted response, reload the board and check the admin log. Policy values use integer soldi (10–100,000), reserve (1–10,000), recovery (zero to reserve per half-hour) and stock (zero to twice reserve). A save sets the displayed stock as it stands at that moment, merchant units included, and stores the merchant units of the new policy (a lot sized to the new reserve) beside it, so the next read shows exactly the saved stock and merchants carry on moving it from there. A reset clears the three policy overrides and starts from the default reserve plus the current merchant units, like an untouched line. All figures are tuning limits.

The board and locked order read the effective price curve on the stock row. An order quoted before an edit fills only within its limit. Editing a market changes public supply only. It creates no purse, cargo, receipt or captain ledger entries. An exception rolls back both the stock update and its audit event. The online market uses the returned lines for quotes, capacity and resale comparisons. Solo and guest practice inventories retain their local rules.

Fleet assignments use server UTC intervals. A trading merchant contributes calls after its assignment starts through the time it ends. The original slot counts up to its first edit. This preserves earlier calls during the same half hour, including after a reroute or deletion.

Migration `Version20261214150000` adds nullable policies and a revision defaulting to zero, plus the indexed assignment table. Roll back code first and keep the expanded schema. The old release ignores custom schedules and pricing, so pause trading during recovery. The development down migration discards assignments and policies. Restore the pre-migration backup if the data must be recovered.

## Further design

The following market state, production and world event proposals go beyond the current [half-hour recovery rules](#pricing-and-replenishment). The running game computes stock from the saved balance, reserve, recovery rate and merchant visits. It creates a stock row when a player order or administrator first changes that listing.

### Market state

Each port/commodity has an InnoDB row keyed by (port_id, commodity_id): stock, target stock, capacity, base value, production and consumption parameters, fractional carry, last materialised server timestamp, version. Example producers/importers: Alexandria grain and cotton; Athens oil and wine; Genoa ship components and weapons, importing timber/iron. These are illustrative, not historical guarantees. A stock-based NPC port market is the alpha; player order books and direct transfers are a later system.

### Advance by elapsed time

Read projections are pure and do not write each market on every poll. Compute stock at an authoritative UTC time by advancing the stored value over elapsed time. Apply production and consumption, clamp within bounds, retain fractional carry and account for unfulfilled demand if modelled. Production can depend on input stocks in later iterations; keep initial commodity rates independent. To avoid a permanent surplus or shortage, give net flow a bounded tendency toward a port-specific target while allowing meaningful producer/consumer differences. NPC commerce supplies liquidity and counteracts low population; never conjure cargo for a player without recording its source.

When a world event changes a rate, advance using the previous rate until the event boundary, then apply the new rate ([regional market events](#regional-market-events) do this). Use deterministic time-stamped event definitions and deterministic catch-up rules; cap catch-up computational work, not the economy's logical clock. Cron may maintain event schedules, retention and aggregate price history; it is not required for every trade or second of simulation.

### Pricing

Use the [order pricing](#order-pricing) rule above. Every order moves its line's price at once. The fill must stay within the captain's limit, with available inventory and port capacity checked separately. Purchases also require enough silver and free cargo mass. The same-port spread prevents a profit from immediate resale. Historic charts should distinguish observed trades from projected snapshots.

### Fleet bank

A player has one bank. Only silver moves between captains. Each captain keeps a separate purse, hold and entrepôt. Pirates and Merchants can both use all 32 rank-1 home ports. The chart labels them **Bank**. Dock and choose **Bank** ashore or from the berth menu.

[Bank rules](../shared/data/economy/bank.json) set the port rank, withdrawal fee and commission cost. All amounts use integer minor coins. Deposits are free. To receive 101 coins, the captain pays 103 from the bank. The default fee is 100 basis points (1%), rounded up to a whole minor coin. The admiral and the second [captain](captains.md) are free. Every later one costs 500 silver.

**Requests.** A signed-in tab reads its purse, the bank balance, fee rate and last eight ledger lines with `GET /api/v1/bank`. Send `commandId`, `amountMinor` and the current helm `epoch` to `POST /api/v1/bank/deposit` or `POST /api/v1/bank/withdraw`. The usual captain header selects the tab's captain. The session supplies the account. Guests have no bank. There is no recipient field.

**Locks.** Take only the rows needed, in this order. Lock `user_account` for commissioning, then `fleet_standing` for signals, then `fleet_bank` for bank movements. Next lock the owned captain, check the receipt, then lock movement, voyage, items and cargo in [trade order](../backend/README.md#lock-order). Bank transfers check the live lease, epoch, dock record and actual position at the quay under lock. A sailing voyage blocks the transfer. A paid commission locks the bank before inserting the captain. A free one leaves the bank alone. A second withdrawal waits for the bank lock and checks the remaining balance including its fee.

**Ledger and recovery.** The purse line in `ledger_entry` and the opposite line in `fleet_bank_entry` share a receipt. The bank records fees and paid commissions as separate negative sink lines. A free commission has a receipt and no bank line. Each bank line advances the account revision and records the resulting balance. Purses plus bank plus sinks stay constant across transfers and paid commissions. Each captain's starting purse has its own receipt. A refusal rolls back the transaction. If the port menu loses the docking confirmation, retry docking before sending the transfer. Once docking succeeds, retry only the transfer with the same command ID and fields. The game keeps one Bank window for the whole voyage, so a transfer without a confirmation survives closing the window, the town opening and leaving port. Once a transfer has been sent, only an answer from the bank itself ends it. A lost reply, a busy server, an ended session (401) or a refused captain (`captain_unknown`) comes before the receipt lookup, so the window keeps the transfer and repeats it with the same command ID. The window names the side and amount that wait and still reads fresh statements. A transfer that never left goes from the port where the captain retries it, or the captain drops it. A waiting transfer lives in the page's memory only: after a reload, read the statement. A matching receipt replays even after departure. Reusing the key with other fields fails. Read the statement again for current balances and UTC times.

**Deployment.** Apply `Version20261217190000` before deploying the client, server and bank rules together. Existing purses stay unchanged. Banks start at zero. New accounts get a row on first use. Back up before rollback. Stop writes and revert the code first. The down migration drops the bank and its ledger, losing deposits and history. It leaves purse entries and action receipts in place. Restore a consistent backup to recover the balances.

### Authoritative trade

Within a short database transaction:

1. Authenticate character; verify current dock, active ship, session ownership and idempotency key (unique per actor/action, bound to request hash).
2. Lock affected player/economy rows in a globally consistent order; materialise market to the transaction's server time. Validate requested quantity and funds, cargo capacity, available stock or port capacity.
3. Calculate actual execution and check slippage limit. Update market, wallet, inventory, immutable ledger and idempotent result atomically. Record commodity/gold creation and destruction from defined sources/sinks.
4. Commit, then expose new stock/market version. Concurrent players see the new committed state on their next read, with no need for background simulation. Retry transient deadlocks in a bounded way; a failed action changes nothing.

Use InnoDB SELECT ... FOR UPDATE within transactions (not autocommit). Store currency as integers, never browser-controlled floats. Keep simulation/write paths deterministic and auditable. Use unique keys, foreign keys, invariants, server-side bounds and log correlation. Do not lock market rows for normal reads. A database ledger is not a blockchain.

## World events and anti-exploit design

Storms, harvest failures, disruptions and increased shipbuilding demand change rate schedules; keep recovery bounded and introduce NPC trade and economic sinks (maintenance, repairs, crew/provisions). Prevent buy/sell wash profits, duplicated trades, negative stock, teleporting between markets, money laundering through future direct trades, bot spam and runaway inflation. Tests simulate NPC agents at different player populations and concentrated trading; measure route profitability, resource starvation, gold creation vs sinks and price saturation. No runtime LLM is necessary.

## Future regional stock and spoilage

Not part of the M1 prototype. Fishing grounds and their cues are designed in [wildlife §8](wildlife.md#8-fishing-grounds-later). Each ground's stock is a server row advanced by elapsed time, like a market row. A catch is a short atomic, idempotent transaction that moves integer units from the ground into the hold and records a ledger source `fishing:<ground>`; regeneration bounds what all players together can take. Fish enter port markets as ordinary commodities with integer prices: fresh fish spoil in the hold (a sink), and salted fish need salt and port crafting. The visible cue (birds working, fish breaking) shows only while the shared schedule has a feeding bout and the server's abundance band for that ground is high enough, so a cue never advertises a depleted ground.

## Lab test: fixed prices and fishing

The design above is unchanged. Until the backend exists, the ocean lab carries a lab-only test of buying, selling and fishing ([decision 2026-12-09](decisions.md#2026-12-09--lab-test-of-buying-selling-and-fishing)). It has two settlements with fixed integer buy and sell prices, a purse and a hold measured by mass, docking, and timed casts on two charted grounds. It has no stock, price curve, ledger, idempotency or server, and its localStorage save is untrusted. The backend economy replaces it.

- Data: [`shared/data/economy/`](../shared/data/economy/) (`settlements.json`, `commodities.json`, `lab-trade.json`, `fishing-grounds.json`).
- Rules: `@aos/trade-lab` ([`frontend/packages/trade-lab`](../frontend/packages/trade-lab/src/rules.ts)), pure TypeScript with no Babylon or DOM, unit-tested for integer arithmetic, conservation, no profit from a same-port round trip, hold capacity, docking, cast and haul timing, cooldown, caps, and save, load and reset.
- Placement checks: [`tools/economy/placement.test.mjs`](../tools/economy/placement.test.mjs) (`npm run test:trade-tools`).
- [Trade integration tests](../frontend/apps/ocean-lab/src/trade.test.ts) and [manual island checks](../.claude/skills/ocean-lab-verify/journeys/trade-fishing.md).

The [daily draw](../frontend/packages/trade-lab/src/dailyFishing.ts) keeps each ground’s species, identity and casting radius. It uses a shared seed and UTC day to choose and offset an eligible centre from [surveyed water](../shared/data/economy/fishing-areas.json). The two alternating banks prevent consecutive days from reusing the same area. Each candidate allows for the loaded hull and excludes land, shallow water, landings, docks and the pirate patrol. The reef also has to be shallow enough for the anchor at the centre.

The lab simulates the [server packet](api.md#daily-fishing-grounds) using a deterministic local UTC date. The daily change runs on real UTC independently of the 36-minute sailing day, including after a hidden tab wakes. The chart, schools and new casts change together. Keep the centre accepted at cast time until that net is hauled or fouled. A reload retains it, and cooldowns follow the ground ID. Old saves without a centre use the original fixed mark. The `fishing=fixture` URL option selects those fixed coordinates for replay tests. Online settlement and timekeeping remain server work.

The [seine dimensions](provenance/ships.md#fishing-net) vary by hull for visual scale. All three ships use the same catch rules. Each crate of fresh fish weighs 25 kg. The settled crate count determines the size of the lifted bag and how many fish appear in it.

## Contract settlement in the lab

The [notice board](gameplay-demo.md#ships-contracts) uses the [same lab authority](../frontend/packages/trade-lab/src/authority.ts) as trade and fishing. A command names a contract and the next action ID. The authority reads position, calendar, hold and clock from the simulation. The [contract rules](../frontend/packages/trade-lab/src/contracts.ts) credit only a witnessed haul, a completed transfer or the recorded result of a pursuit. The [tuning data](../shared/data/economy/lab-contracts.json) holds fees in integer minor units. A premium adds 800 minor units once per featured job. Reputation stops at the existing faction limit.

Docking, consuming the five crates when due, crediting the fee, advancing reputation and writing the receipt share one local save update. A full purse leaves delivery pending. Spend some silver and choose **Deliver now**. The first qualifying landing fixes the rescue bonus. A second docking cannot pay the same job. Replaying a stale order fails the action ID check. The v1 save accepts the optional log and retains old voyages. An overdue line is checked against the restored ship before recovery. The demo assumes one browser tab. A blocked or failed storage write can lose progress. Online locking, rollback and retry requirements are described in [regional events](api.md#regional-events).

## Local shipyard

Both harbours share the [price and tuning data](../shared/data/economy/lab-shipyard.json). These are playtest defaults in hundredths of a silver piece. The UI displays silver. A purchase debits the purse once and persists ownership. A successful first oil sale at Torre Grigia displays the margin on the units bought at Velastra. There is no separate payout.

| Purchase | Silver | Effect |
| --- | ---: | --- |
| Long sweeps | 55 | 20% higher rowing speed |
| Light canvas | 85 | 15% shorter acceleration time |
| Crew pistols | 65 | Raises crew strength by 15% for boarding across all owned ships. |
| Gilded cannon trim | 40 | Cosmetic only. All demo hulls include bow, side and deck cannons. |
| Lateen coaster | 350 | 17 t hold, 1.3 m empty draft |
| Three-masted trader | 600 | 65 t hold, 2.1 m empty draft |

The starting brig carries 120 t. Outfits apply across owned ships. Switching back is free. The yard checks cargo mass before debiting and keeps the original hull if the local write fails. The future server must validate purchases, retain ownership and publish only visible cosmetics to nearby clients. Discard local progress when moving to online play.

## Personal entrepôt

This section describes the island lab. See [Cargo at sea and ashore](#cargo-at-sea-and-ashore) for Mediterranean captains, whose storage follows the captain across ports and uses pages of 18 squares.

The [personal store](game-design.md#personal-entrepôt) belongs to the player across all ports and ships. The demo uses a disposable local inventory. Both grids pack partial stacks first. [Stack sizes](../shared/data/economy/commodities.json) are 32 for timber and wine and 64 for other goods. The hold grows to display all cargo within the hull’s mass limit. The entrepôt has [18 slots](../shared/data/economy/lab-trade.json). Only cargo aboard affects sailing. Depositing guide oil preserves its origin for a later withdrawal.

In M1, derive the owner, active ship and current berth from the authenticated server state. Port identity determines access, while the same owner inventory supplies the contents at every berth.

Apply the authoritative trade transaction rules to each transfer. Lock the owner, active ship and affected inventory rows in a consistent order, validate eligibility, quantity and available space, then commit both inventory changes, ledger entries and the idempotent receipt together. A transfer conserves item counts across the hold and store and leaves the wallet and market unchanged. Test concurrent withdrawals of the last item, an unauthorised request, an overfull hold and reconnect after a lost response. Retrying the same command must return its original result.

## Island economy endpoints (removed)

The island lab's server endpoints (`/api/v1/economy/{trades,transfers,shipyard/orders,receipts}` and the client-claimed `POST /api/v1/captain/berth`) were removed on 2026-12-13 ([decision](decisions.md#2026-12-13--server-owned-captain-and-interim-berth)). They priced trades from the fixed island price book in `lab-trade.json` and accepted a docking claim from the client, yet debited the same captain purse and hold as the Mediterranean quay markets. A captain could buy cheaply through them and sell in a Mediterranean market. The quay markets above now handle trade, entrepôt transfers and Mediterranean refits.

The offline island lab keeps its fixed-price trade, entrepôt and shipyard in the browser (`@aos/trade-lab`). The vectors in `shared/data/economy/{trade,transfer,shipyard}-parity.json` still pin those browser rules in Vitest; the PHP copy of the rules went with the endpoints. `app:economy:audit` checks seven ledger invariants including purchases and refit receipts ([backend README](../backend/README.md#ledger-invariants)).

## Backend balance trials

At `32420ff`, the [price table](../shared/data/economy/lab-trade.json) and [unit masses](../shared/data/economy/commodities.json) permit the following circuit starting with 300 silver. This is arithmetic on the current definitions, separate from the [sailed oil and grain example](gameplay-demo.md#a-repeatable-trading-voyage).

| Action | Unit price in silver | Purse after action | Cargo aboard |
| --- | ---: | ---: | ---: |
| Buy 214 crates of fresh fish in Velastra | 1.40 | 0.40 | 5.35 t |
| Sell in Torre Grigia | 2.20 | 471.20 | 0 |
| Buy 392 sacks of salt in Torre Grigia | 1.20 | 0.80 | 19.60 t |
| Sell in Velastra | 2.10 | 824.00 | 0 |

That earns 524 silver without casting nets. The largest load uses only 16.3% of the brig’s 120 t hold. The same opportunity repeats indefinitely. Keep the lab fixture stable. Use this example as a comparison when testing M1.

1. Use three server-owned markets with distinct imports and exports. Compare wind, distance, travel time, cargo mass, profit per minute and hold utilisation on competing routes.
2. Experiment with finite supply, bounded production and consumption, price impact and an occasional shortage. Use integer money, the UTC server clock and explicit data definitions. Test empty and full markets, repeated sales, time advancement and same-port reversals.
3. Replace the [two-port comparison](../frontend/apps/ocean-lab/src/tradePresentation.ts) with named destinations and the age of each observed price. Show gross proceeds and net gain separately. A remote estimate can change before arrival.
4. Track time to the first useful purchase, how often a player changes destination and whether fishing or a delivery helps after a loss. Check the effect of rewards and spending on the purse over repeated circuits.

Record useful scenarios and expected outcomes in PHP fixtures. M1 must independently calculate prices, check the authoritative berth, apply stock and ledger changes atomically and return the same receipt on retry. Server fishing stock, regeneration and spoilage retain their separate design review.

## Pirate toll settlement

A signed-in movement sync checks its bounded local roster after the movement transaction commits. A possible challenge starts a separate transaction. The account lock order is fleet standing then bank, skipping the bank entirely for tolls. Next come the owned captain, receipt lookup, movement actor, voyage, captain/patrol row, assignment revision for a new demand, then items and cargo. The server rechecks standing, epoch, lease, docking, offline voyage and scheduled range under lock. A first grant precedes the quote. Concurrent syncs serialize on the captain and share one demand and chance roll until the next challenge. A busy poll can defer to the next sync.

Payment has one negative purse line matching the quote. Seizure has one negative hold line per commodity, with proportional acquisition costs removed and the ship load recalculated. Both use `sink:toll`. An explicit refusal records a receipt without ledger entries. No response costs nothing. The transaction commits receipt, balances, ledger and patrol state together. A lost response can be replayed by command key even after rejoin. A new key cannot settle a closed demand. The latest outcomes also appear in captain history.

Deploy migration `Version20261217210000` before enabling the server. To roll back, drain requests, restore the previous server and client and drop `pirate_toll` with the down migration. This forgets open demands and passage timers. Preserve receipts, ledger and balances, and retain the toll source rule in the auditor when checking historical movements.

## Market news and notes

At sea, open **Ships** (N) and choose **Hail for news** to ask a merchant. A friendly merchant gives the historical market at its last departure. The ship records the UTC instant it crossed its departure mark, including any time lost on the previous leg or at the quay. Every hail of that ship on that leg has the same port and timestamp. The book's strict upsert therefore accepts it at most once per fleet, even across tabs. Rivals, patrols and assignments begun after departure give no entry. A departure older than the 14-day stock journal gives no observation, even if a storm has kept the ship at sea. Beyond seven days the merchant's estimate may lack fishing weather. Guest sessions store the port, time and attribution only. The guest reconstructs prices from local stalls. Rival guest hails stay local and give no observation or food report.

The [harbour master's log](living-reports.md) complements the book with arrival estimates, delayed merchants, storms and recent relief. The [30-day multiplayer trial](multiplayer-economy-trial.md) measures competition and the vulnerability of village food stalls.

Choose **News & notes** ashore or **Market notes** in **Ships**. Both captains must be online at the same port or both at sea within 1,500 m, on different accounts. Two neutral fleets can give and sell notes to each other, and a neutral fleet can do so with either side. Only a Merchant fleet and a Pirate fleet refuse each other ([standing steps](piracy.md#fleet-standing-steps)). Offer one port or the book by captain name. Each fleet can replace its one outgoing offer, which expires after five minutes. Refresh to see incoming offers. The server stores observation times and the agreed price. Acceptance copies the original snapshot and time with the giving captain’s name. An unnamed captain uses the account display name. Free gifts skip changed or already known entries. A paid whole-book offer first omits ports where the recipient already has equally recent or newer information. If any advertised timestamp has changed or any advertised entry fails the strict upsert, the entire sale rolls back before payment.

The price cap defaults to 100 silver (10,000 minor units). Each UTC day allows ten purchases and ten sales per account. A whole book counts once. Gifts use neither allowance. To pay for a note, the buyer's account must first have brought cargo to three different ports (`noteBuyerSalePorts`) and sold it there at a profit, with any of its captains. A port counts when a captain sold a good there at a profit before ever buying that good there. Without that condition a batch bought and one unit sold straight back would count: the batch raises the price above its own average cost. A buyer who has not done so gets `note_trade_first`: no silver moves and the offer stays open. A new account must therefore sail and trade before it can pass silver to another one. This makes throwaway accounts slow rather than impossible: small cargoes count too. Anyone can still receive gifts. The check reads the market receipts, which are never pruned. Fish the captain caught counts, since it cost nothing. Sales at outposts do not count, nor do sales from before 23 December 2026, whose receipts have no profit. The defaults live in `shared/data/economy/market-book.json`. Both offer and acceptance lock the two fleet standing rows by ascending account id, then the captains by ascending captain id, the caller's receipt, both movement rows and both voyages in captain order. They sample both live helms at one server instant. The bank is untouched. The standing locks serialize faction changes and the daily counters, so only one transaction can claim the final slot. Book writes follow port id order. A competing dock can only advance an entry.

A sale commits two opposite purse ledger lines for the same offer, the book writes, receipts, consumed offer, counts and an `account.note_sale` audit event together. The server debits the buyer before crediting the seller and writing the audit event. The ledger audit checks the matching counterparty, offer and amount. Reuse the same command after a lost response. A committed receipt replays even after a helm change. A different command cannot spend a consumed offer. On reconnect refresh the inbox and book. Roll back version 20261217230000 with note traffic stopped. It drops the inbox index, pending offers and counters from fleet standing, preserving reputation, books, receipts, audit and settled silver. Restore the counters before reopening sales that day or wait for UTC midnight.

The docking panel reports new, replaced or unchanged local prices and stock. It also lists new and replaced entries collected at sea in this tab since boarding. Reloading clears that summary and leaves the fleet book intact. The tavern draws up to three lines from `shared/data/economy/rumours.json` within 300 km, starting with regional events active now or starting in the next 24 half-hour ticks, then past shortages or gluts from that fleet’s observed stock bands. The latter carry any explanation stored with the quote. Rumours never write a price to the book.
