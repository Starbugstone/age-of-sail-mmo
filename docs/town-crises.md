# Town crises

A town in trouble that every captain sees at the same time, helps or ignores, and whose end is the same for everybody. One kind is built, an outbreak of fever. The rules are data ([`crises.json`](../shared/data/economy/crises.json)), so another kind is a new entry with its words and its look. The [decision](decisions.md#2026-12-23--one-town-crisis-for-the-whole-sea) says why it works this way.

## The rules

One crisis comes every five days, in one of 16 regional ports. The town and the hours are worked out from the UTC time and the server's private market seed ([`Schedule`](../backend/src/Crisis/Schedule.php)), as the Kraken's waters are. There is no cron job and no daemon. Odd and even crises draw from different halves of the list, so no town is struck twice running.

| Stage | Lasts | What a player meets |
| --- | --- | --- |
| Fever soon | 12 h | The town stops selling the needed goods. It does not pay more yet, and sales do not count yet. |
| Fever outbreak | 48 h | The town pays 25% more for the needed goods and sells none. Each unit sold counts. |
| Fever cleared, the goal was reached | from the next half hour to the end of the 24 h after the outbreak | The town sells the needed goods again. The goods it makes or exports cost 10% less. |
| Hunger after fever, the goal was missed | 24 h | The town still sells none of the needed goods. The goods it makes or exports cost 10% more. |

Then come 36 quiet hours.

- The needed goods are grain and salted fish. **Help is an ordinary sale** of them in that town during the outbreak. There is no promise to keep and no button that only gives.
- The goal is 180 units for each four fleets seen in the last week, at least 180 and at most 1,260. It is fixed once for each crisis. Every town can take at least 2,150 units in 48 hours, even when ships call only every six hours; [a test](../backend/tests/Unit/Crisis/ScheduleTest.php) keeps the goal well below that.
- Units count for the whole 48 hours, also after the goal is reached, so a late helper can still earn the thanks.
- A fleet that sold 10 units earns the saffron pennant and a page in the log. The captain whose sale passes 10 gets them, once for each captain, ever. The board says so to a captain who has it already, and to another captain of a fleet that has done its part.
- Ignoring a crisis costs a captain no silver, no standing and no welcome. The prices of the aftermath are the same for everyone, helper or not.

## What a captain reads

All words come from [`crisisWords.ts`](../frontend/apps/ocean-lab/src/atlas/crisis/crisisWords.ts) and, for the slip and **Details**, [`crisisStory.ts`](../frontend/apps/ocean-lab/src/atlas/crisis/crisisStory.ts), which loads later. Every number in them comes from the rules, so a page cannot promise something else. The four stages have four signs of different shape: a triangle, a diamond with a cross, a sun with a tick, and a broken ring.

| Where | What |
| --- | --- |
| Anywhere at sea | A ribbon of a few seconds, once for each new stage. A solo voyage remembers that over a reload; online it lasts as long as the page, since nothing of a captain is kept in the browser. Under the chart, a market, another window or a fight, and while the page is in the background, it waits, and counts as told only once it is shown. It is dropped if the crisis ends or moves on meanwhile, or if another tab of the solo voyage has told it. A new captain hears of far towns after a first profit; until then only when they come to the town. |
| Chart | A mark on the town that is always drawn, or a pointer at the edge towards it. It opens the town's card. |
| Within 9 km, on the quay, in the town's market, on its chart card | A paper slip with one line and **Details** |
| **Details** | [How far it reaches](quest-presence.md#how-far-it-reaches), how it came to this and what is at stake, what all captains brought, what is still needed, the time left, the fleet's own part, what happens either way, and what staying away costs. Once the goal is reached the clock counts to the relief. |
| After the sale that passes 10 units | A sheet with the saffron pennant, where to find it, and that sales still count |

Before that sale the page says that the council writes down each fleet that brings 10 units, not what it gives. The prices of the outbreak are trade and stay in sight.

No page opens by itself, and there is no text from one player to another.

## At sea and ashore

[`crisisQuay.ts`](../frontend/apps/ocean-lab/src/atlas/crisis/crisisQuay.ts) dresses the quay for the stage: two tall masts with great plain yellow flags; a row of yellow flags with a black bar and dark smoke; garlands and bright streamers; or long black cloth with white edges, hung straight down. The same cloth hangs over the square for a captain on foot. People, boats and moored ships are fewer in trouble and more in relief. All of it goes into the batches a quay already has, so no draw call is added.

The view from the sea changes with the stage. A town already open on foot keeps the look it had on arrival, while its texts and prices change.

## Solo, guests and the demo

The same rules run in the browser ([`crisisRules.ts`](../frontend/apps/ocean-lab/src/atlas/crisis/crisisRules.ts)) with the public seed and a goal of 120 units, over the captain's own sales. Every slip and board says that it is the player's solo world, and no sentence there speaks of other captains. No request is made. [`crisis-parity.json`](../shared/data/economy/crisis-parity.json) pins the schedule and prices of both implementations.

## What it can pay

A helper is paid the market price and nothing else. The most that all captains together can earn above ordinary prices in one crisis is 1,742 silver. That needs the town's store to be filled to the brim every half hour for 48 hours, in the best of the 16 towns (computed on 23 December 2026 from the order curve). A hundred sacks sold into a full-price store bring 55 silver more than usual.

Buying the town's goods cheaply in the relief and selling them back there later gains at most 0.02 silver, because the spread is 5% each way. The needed goods cannot be bought in the town from the warning on. A captain who happened to buy them before the warning can sell them back dearer, as with a [regional event](economy.md#regional-market-events). The online schedule comes from the private seed, so nobody can plan for it.

The count and the pennant belong to the account. Several captains of one fleet add to one part and cannot earn silver from it. A pennant for each captain is an ornament and pays nothing.

[`app:economy:audit`](../backend/README.md#ledger-invariants) checks that the parts fit the shared count, that the outcome fits the goal, and that no fleet sold more to a crisis than its part says.

## Online

A page that wants news sends the state it holds as `crisis` on a [movement poll](api.md#town-crises) it sends anyway: when it opens, at a new berth, when the board is opened, soon after a stage has run out, and otherwise every three minutes. The answer to a counted sale carries the new state by itself. A slow poll that arrives after it is recognised as older and left aside; the same older state a second time is believed. An open market reads its board again when the town's stage changes.

Queries were counted from the MariaDB query log on 23 December 2026. Bytes are JSON before compression.

| Action | Queries added | Bytes added |
| --- | --- | --- |
| Ordinary poll | 0 | 0 |
| Poll that asks | 1 read | about 150 when something changed, otherwise 0 |
| The first poll of all in a new crisis | 4 more | about 150 |
| Reading the board of the town, during the outbreak or after it | 1 read | 0 |
| An order in the town, during the outbreak or after it | 1 locking read | 0 |
| A counted sale | 5 statements in all, and up to 4 for the pennant | about 170 |
| Any other port | 0 | 0 |

### Storage and locks

`town_crisis` has one row for each crisis: goal, units delivered, fleets, and the half hour in which the goal was reached. `town_crisis_help` has one row for each fleet that helped. The stage is never stored. `after_receipt` is the last receipt before the row was made. The audit expects only later sales in it.

The crisis row comes right after `port_stock` in the [lock order](../backend/README.md#lock-order). From the outbreak on, an order in the town locks it there, reads the outcome from the locked row and prices with it. The fleet's row is locked after the receipt, the ledger and the log. Only a sale that already holds the crisis row touches it, so no two sales can wait for each other over it. The stock, the prices, the outcome and the count all use the same half hour, read once under the lock. The count, the part, the receipt, the ledger lines and the pennant commit together.

### Failures and rollback

- **The same order again** answers its first receipt and counts nothing. The receipt names the crisis it counted for.
- **A deadlock or a second attempt** forgets what the first attempt read and told.
- **Two captains who reach the goal at once** queue on the crisis row. The first to pass it fixes the half hour.
- **Two first requests of a new crisis** both insert. The first goal stands.
- **A lost answer** leaves the page with an older state. It names that state on its next question and gets the new one.
- **A captain who was offline** finds the present stage. Nothing was lost by being away.
- **A deleted account**, or one whose [progress is reset](captains.md#starting-over), takes its part along. The shared count stays, so an outcome never turns back. A fleet's first counted sale checks the account through its foreign key. If the account is being deleted at that moment, the database ends one of the two transactions and nothing of it remains.
- **Deploying:** run the migration first, then the code. The previous release runs on the new schema. It sells at calm prices, counts nothing, and its audit does not know the new check.
- **Rolling back:** put the code back first, then run `down()` if wanted. It drops the counts and the outcome of the present crisis. Silver, cargo, stock, receipts and pennants stay. If `up()` runs again in the same crisis, the count starts at nothing and the audit stays clean, because it leaves the sales from before aside.
- **While two releases run side by side**, a sale through the old one is not counted.
- `MARKET_EVENTS=0` switches the crises off together with the regional events. A new `MARKET_EVENT_SEED` moves the crisis to another town and other hours.
