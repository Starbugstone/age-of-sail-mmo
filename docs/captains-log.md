# The captain's log

A story, a list of goals and a record of what a captain has seen. It opens with **L**, from the toolbar or from the goal on screen. It works alone and on the shared sea with the same rules.

- **Goals.** Seven opening goals teach the game in order: sail, dock, sell at a profit, fish, hail a ship, supply an outpost, spend a night at sea. Five paths then stay open side by side: Trader, Explorer, Fisher, Merchants' Friend and Pirate.
- **Discoveries.** Great ports, their landmarks, 70 places of note and nine sea creatures, each with a drawing, the date and the nearest port. Each coast shows how much of it has been seen.
- **Honours.** Renown from goals and discoveries gives a rank from Deckhand to Admiral. Goals of one path earn its pennant and titles. Four ranks each open a berth for an officer in [the ship's company](ships-company.md).

The log also carries the captain's [stories](stories.md): a page of tales, and one for what the ship wears.

The log pays no silver, cargo or standing, and gates no port, price or order. Two rules read it, both for officers: renown opens berths, and new entries teach the cartographer and the naturalist.

## Rules

[`shared/data/captain/log.json`](../shared/data/captain/log.json) holds the goals, words, ranks, renown and sight distances. Edit it to add or tune a goal. A goal names one **measure** and a target.

One reducer applies **deeds** to a log. It is written twice: [`logRules.ts`](../frontend/apps/ocean-lab/src/atlas/captainLog/logRules.ts) and [`LogRules.php`](../backend/src/Log/LogRules.php). `log-parity.json` and `log-sightings-parity.json` pin both. After a rule change run `UPDATE_PARITY=1 npx vitest run logRules` in `frontend/`, then PHPUnit.

| Deed | Counts when |
| --- | --- |
| Sail | The ship makes 2 knots. |
| Night | It is dark at the ship's place and she is clear of any port. One night counts once, noon to noon. |
| Port, landmark, place | She docks; or she passes within the sight distance. |
| Creature | A scheduled animal surfaces near her. |
| Sale, provisions | Goods are sold. Profit is the price less what the cargo cost. Cargo of unknown cost counts as sold, not as profit. |
| Catch | A haul lands at least one crate. |
| Hail | A crew answers. The same crew counts again after a while. |
| Signal, Kraken | A faction signal is accepted, or a prize is paid. |

An entry is written once and never removed. Renown, rank and honours are worked out from the entries and never stored.

## Solo and guests

The log is a key beside the purse and hold in the same store. Solo market, fishing, outpost and signal rules call `noteDeed` after they save. A guest's log ends with the page, as their hold does.

## Online

The server decides everything from what it already verified. The page never reports progress. A signed-in browser keeps a copy of the last log it read, under one storage key per captain, so an unchanged log is not sent again. A guest stores nothing.

- **Orders.** `MarketService::apply` writes every economy receipt. It hands the new receipt to [`Logbook`](../backend/src/Log/Logbook.php) in the same transaction. A repeated command answers its first receipt before it gets there, so it counts once.
- **Docking and hails** add their entry in the transaction that accepts them.
- **Sights at sea.** The page runs the same lookout on what it draws. When it sees something the log lacks, its next poll carries `look: true`. The server then checks the ship's stored plan, the sun and the wildlife schedule for itself. A false `look` finds nothing. The same sight is offered at most once a minute, and a creature only within three minutes of surfacing. A poll without it does no log work.
- **Answers.** An action that changed the log carries `log` with the new version, new entries and changed counters. The page applies it when the version is the next one. Otherwise a change went missing, and it reads the log again.
- **Reading.** The page reads the whole log once when the game opens, naming the version it kept from last time. An unchanged log answers with its version alone. There is no polling.

### Cost

Queries counted from the MariaDB query log, bytes read from a captain's first voyage online, on 23 December 2026.

| Action | Added queries | Added bytes in the answer |
| --- | --- | --- |
| Poll without `look`, buying, storing, repairing | 0 | 0 |
| Sale, haul, signal, first docking, hail, `look` | 1 locking read, and 1 update when something changed | 0, or about 60 plus 60 for each new entry |
| Opening the game | 2 reads, and 1 update when old receipts were missing | 13 when unchanged |
| A captain's first opening | 1 insert more | |

### Storage and locks

`captain_log` has one row per captain: `version`, `receipt_cursor`, and compact JSON for counters, entries and the last 20 crews hailed. A log with every sight and goal and 100 ports is under 15 KB. It is deleted with its captain.

The log row is the **last** lock of a transaction, after the captain, ship, cargo and stock rows. Only a sale to a town in crisis and a friendly hail with news [lock more after it](../backend/README.md#lock-order). Creating the row locks the captain first, in a statement of its own. A hook that finds no row skips it: the receipts are counted when the log is first opened. Hails and sights before that are not.

`receipt_cursor` is the last receipt counted. Opening the log counts every later one, 200 at a time (`more: true` asks for the next batch). A deed made in play first counts the receipts still waiting before it. With a whole batch waiting it leaves them to the next opening, so none is skipped. Captains from before this release therefore start with the sales, catches and ports their receipts prove.

### Failures and rollback

- An action that rolls back takes its log entry with it.
- After a lost answer or a reconnect the page reads the log once more ([the rule](commissions.md#failures-and-rollback)). A gap in the version numbers says the same. The page remembers the highest version any answer named, and reads again when a read under way comes back older.
- A Kraken prize may be paid during another captain's poll. It is counted at once and shown to its owner at their next change or opening.
- The migration adds one table. The previous release runs on the new schema, and receipts it writes are counted later. `down()` drops the table. That loses sights and hails. A later `up()` writes sales, catches and ports again from the receipts.

## On screen

[`CaptainLog.vue`](../frontend/apps/ocean-lab/src/atlas/captainLog/CaptainLog.vue) is the book and loads when first opened. Its tabs include the [commissions](commissions.md#on-screen) and the [wardroom](ships-company.md#on-screen); `book.css` holds the styles both share. [`QuestTracker.vue`](../frontend/apps/ocean-lab/src/atlas/captainLog/QuestTracker.vue) shows one goal and its next step under the small chart, or as one line on a phone and on the quay. Its button sets a course when the step has a place; ashore it opens the log, and a course set from there boards the ship first. It follows the goal the captain chose, kept in this browser for each captain, else the opening story, else the goal nearest its end. A [commission in hand](commissions.md#on-screen) takes its place until the captain follows a goal again. The first goal reads the wind: with sail up and the bow in it, the step says to turn. The step of a profit names the buyer the captain last loaded for ([`cargoPlan.ts`](../frontend/apps/ocean-lab/src/atlas/cargoPlan.ts), kept with a solo voyage and online until the page is left) while some of that good is in the hold, so one tap sets that course. Any cargo counts, down to one crate: the step reads the captain's hold, not the ship's load, and the goal's mark on the chart follows it. A captain who trades before ever sailing gets that buyer in the first goal's step too. After an online reload it says to look in the market book. In reach of the quay, by the market's own 475 m, it says to sell there. [`LogMoment.vue`](../frontend/apps/ocean-lab/src/atlas/captainLog/LogMoment.vue) announces a goal, a title or a discovery for a few seconds over any window, and [what a mission brought](quest-presence.md#the-reward) until it is put away. News for a few seconds takes no focus; the sheet does and gives it back. Both wait [while something needs the captain at once](quest-presence.md#the-reward).

A goal shows [how far it reaches](quest-presence.md#how-far-it-reaches) while it is open, and its renown only once it is reached.

### Drawings

The 23 pen drawings and six pennants are original SVG paths written for this game on 23 December 2026 ([`sketches.ts`](../frontend/apps/ocean-lab/src/atlas/captainLog/sketches.ts), [`PathPennant.vue`](../frontend/apps/ocean-lab/src/atlas/captainLog/PathPennant.vue)). They use no outside image or trace. A place is drawn by its kind, not as a portrait.
