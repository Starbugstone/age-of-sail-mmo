# Commissions and callings

A captain can take a paper from the board on a quay, do what it asks and be paid. Finished commissions teach a calling, and a calling teaches traits. The rules are the same alone and on the shared sea.

- **One at a time.** A paper leads to a real town or place, then asks how it should end, then pays in one named port. It has no deadline. Giving it up costs no silver.
- **The way to do it is the game.** Every step is something the server already sees for itself: a docking, a sale, a haul of fish, a place in sight, a ship hailed. Nothing has to be claimed.
- **Growth belongs to the captain.** [Rank](captains-log.md) opens berths and [officers](ships-company.md) can be changed. Callings say what this captain has done for whom, and up to three traits say what they learnt.

## Offers

Every port of rank 1 to 3 has a board with three papers: a short hop, a crossing and a long voyage, each for another calling. [`rules.json`](../shared/data/captain/callings/rules.json) is the source of these figures.

| Paper | Kilometres to the place | Smallest town it leads to | Steps at most | Experience |
| --- | ---: | ---: | ---: | ---: |
| Short hop | 6 to 62 | rank 4 | 1 | 1 |
| Crossing | 63 to 195 | rank 3 | 2 | 2 |
| Long voyage | 200 to 460 | rank 2 | 2 | 4 |

- **Drawn, not stored.** The papers are a function of a seed, the port and a window of twelve hours. The server's seed is a SHA-256 hash of the private seed of the market events, so whoever works it out from the boards learns nothing about coming events. A reload, a retry or a second tab reads the same three. Solo and guest pages use a public seed. Each port changes its papers at its own hour.
- **Kept when taken.** The paper is copied to the captain. It stays theirs after the board has changed.
- **Done once.** A finished paper cannot be taken again while it hangs there.
- **Reachable.** [`seaways.json`](../shared/data/captain/callings/seaways.json) lists the ports and places round each port with the kilometres the game's own pilot sails. `node tools/economy/commission-seaways.mjs` writes it again after a change of the coast, the atlas, the places of note or the lookout.
- **Never in sight from the quay.** The sharpest lookout, a cartographer with Far Sight, logs a place from 5.5 km. Places within that and the 475 m round a quay where a ship may lie are left out of the port's list, so every paper needs a voyage.
- **Goods** are made in the port of the board and wanted in the other. Luxuries are left out, so a first purse can pay for them. The captain buys the cargo and keeps what it earns. Only the sale is checked. Goods of that kind bought elsewhere count too, even in the port that wants them: telling them apart would take a query at every sale. Such a sale costs the captain the difference between the two prices.
- **Where a coast has nothing at that distance,** a longer passage takes the place, then a shorter one.
- **The first hour.** A short hop is always a single errand. A test reads sixty windows of the board in Venice, where new captains start, and finds one under 30 km in each.

## Writing one

There are fifteen patrons and twenty-one works, all written by hand. [`works.json`](../shared/data/captain/callings/works.json) holds what the rules need and the title. [`tales.json`](../shared/data/captain/callings/tales.json) holds the patrons and the words of each work under its id, which [the page loads later](#when-the-words-load). `{there}`, `{near}`, `{home}` and `{good}` become names.

| Field | Says |
| --- | --- |
| `title` | On the board, the tracker and the chart |
| `ask` | On the board: what to do, in one line |
| `brief` | On the board: why, and who keeps what |
| `before` | On the board, behind **What happened before**, and on the paper in hand: how it came to this. At most 320 characters. |
| `matters` | **What is at stake** for the people in it. At most 140 characters. |
| `legs` | One or two of `sell`, `call`, `near`, `sight`, `catch`, `hail` |
| `turn` | What the captain finds out before the end |
| `ends` | Two ends. In `works.json`: the port (`to`), the pay in percent, a `friend`, someone it `crosses`, and another `calling` if the experience goes there. In `tales.json`, in the same order: the `name`, what is at `stake` and what happened once it is `done` |

As [on a story page](stories.md#what-a-page-says), costs and gains are worked out from the rules and never written into a text. No text names a gain, and neither does the page before the payment: the board says that the patron pays, not how much. Before choosing, a captain reads for each end the port with its distance, what is at stake and who is let down. The page never says that one end pays more than the other. The slip after the hand-over tells [everything it brought](quest-presence.md#the-reward), with the [5 renown](captains-log.md) of a first commission for a patron.

A patron who is a friend pays 10% more next time and one who was crossed 10% less. Neither closes a door: every patron still offers work.

The rules are written twice: [`callingRules.ts`](../frontend/apps/ocean-lab/src/atlas/calling/callingRules.ts) with [`boards.ts`](../frontend/apps/ocean-lab/src/atlas/calling/boards.ts), and [`CallingRules.php`](../backend/src/Calling/CallingRules.php) with [`Boards.php`](../backend/src/Calling/Boards.php). `parity.json` beside the data pins both. After a change run this in `frontend`, then PHPUnit:

```sh
UPDATE_PARITY=1 npx vitest run apps/ocean-lab/src/atlas/calling/callingRules.test.ts
```

## Traits

The five callings are the five paths of the log. Experience of 2, 8 and 24 gives a title each. The first two titles also open a pair of traits, of which a captain carries one. [`callings.json`](../shared/data/captain/callings/callings.json) is the source.

| Calling | Titles | First pair | Second pair |
| --- | --- | --- | --- |
| Trader | Carrier, Factor, Grand Factor | Tight Stowage or Penfriends | Keen Buyer or Fair Measure |
| Explorer | Scout, Surveyor, Master Surveyor | Far Sight or Whale Lore | Wind Reader or Light Canvas |
| Fisher | Net Hand, Shoal Master, Elder of the Shoals | Heavy Nets or Ship's Table | Dry Salt or Tarred Hands |
| Merchants | Courier, Envoy, Envoy of the Exchange | Garrison's Friend or Good Master | Safe Conduct or Harbour Letters |
| Pirate | Runner, Freebooter, Night Captain | Cut and Run or Known Face | False Bulkhead or Night Eyes |

- **Three at most,** of the ten pairs. Two captains of one rank therefore differ.
- **Changed on any quay,** for nothing. A trait is put aside before the captain does business in a port, not after: nobody buys with one of a pair and sells with the other. Business is a trade, a repair or any order about officers, and the last port where it happened counts until there is another. A new trait can be taken up at any time.
- **One effect engine.** A trait has the same `effects` as an officer, and the officers' rules add both. Unpaid officers stop working and traits do not.
- **At sea,** six traits change the hull or the lookout. They travel with the ship as bits 23 to 28 of `refits`, above the [officers' bits](ships-company.md#at-sea).
- **Where a trait does nothing,** the page says so. Tolls and repairs exist only on the shared sea. The server sails a guest's ship and does not know their traits, so those of the hull do nothing there. Those of the lookout work.

Limits held by tests, with officers and traits together:

- Buying and selling back in one port never earns silver.
- The best sailing captain and crew stay within the [3% limit](decisions.md) on attentive helming (`tackPlanner.test.ts`).

## The silver

A commission pays 1.20 silver and 0.17 for each kilometre from the board to the last port, times the percentage of the end, at most 120 silver. The kilometres of the hand-over count, so an end further away pays for its way.

`callingRules.test.ts` prices every paper of every board for a week as the best case: a patron who is a friend, straight lines at 55 km/h and three minutes in each port.

| | Silver an hour |
| --- | ---: |
| A trader's ordinary run ([balance](ships-company.md#balance)) | 40.8 |
| Best commission of the week | 20.0 |
| Average commission | 9.0 |

**On top of a cargo.** A commission takes no room in the hold, and its sale, catch or discovery still earns what it always did. `node tools/economy/commission-cargo.mjs` sails the papers of eight trading ports on four days, with the prices, speeds and tolls of that trader and to both ends of each paper:

| | Silver an hour |
| --- | ---: |
| A port's ordinary run | 40.8 |
| All papers, empty hold, pay included | 5.7 |
| The best paper of each board, empty hold, pay included | 11.8 |
| All papers, the best cargo for their passages, no pay | 4.4 |
| All papers, that cargo and the pay | 15.6 |
| A career of papers: the best of each board, cargo and pay | 44.9 |
| The best of the ordinary run and the papers' passages, no pay | 45.2 |
| The same choice with the pay | 52.1 |

- **Papers alone are no living.** Even the best of every board earns well under half of an ordinary run.
- **On the way, a paper is worth taking.** With the pay, a paper is the better choice in 59% of the visits, and the trader earns 15% more.
- **The last three lines know too much.** That trader compares every price of the day at every call. The career of papers stays just below what the same trader earns without the pay.
- **What is counted.** Every leg, a sight on the way home included, with three minutes in each port and the hauls of the nets. The goods that a sale asks for are bought first and take their room, and the room for a catch is kept free. What the catch sells for is left out.
- **Assumption:** each hail takes two minutes, to come alongside and return to the course. Nobody has measured it.

`commission-cargo.test.mjs` holds the limits: the pay adds at most a third to the best choice, and papers with an empty hold stay under half of the ordinary run.

The silver enters the economy from `patron:<id>`.

## Online

The server draws the papers, moves the commission on and pays. The page sends an order and never a result. [API](api.md#commissions)

- **Orders.** `take`, `finish` and `carry` need the ship moored at a quay. `choose` and `drop` can be given at sea. All five need the helm: a tab that lost it to another is refused.
- **Progress** happens inside the action that caused it, where the [log](captains-log.md#online) already reads the receipt or the lookout. `Logbook` hands each deed to `CallingRules::advance`.
- **Answers** carry `calling` with the part that changed: `record`, `task` or both. The page keeps a part when its `rev` is higher.
- **Reading.** The page reads once when the game opens and again when the commissions page opens. It reads once more after a lost answer or a reconnect. There is no polling.
- **An order names its paper,** and `finish` also its end. Another tab may have given the paper up and taken the next one. The server then refuses and the page shows what is in hand now.

### What an action costs

Queries from Doctrine's debug log and bytes of the answer, on 25 December 2026. `COST=1` before `vendor/bin/phpunit --filter NoQuery` prints them again. "With" means a commission in hand. The test fails when an action that does not move the commission gains a query. One that does, such as a sale that counts, a docking or a look, costs one more: the update of the log row. Putting a trait aside reads the last business receipt, one query more.

| Action | Without | With |
| --- | --- | --- |
| Poll | 13 queries, 1,937 bytes | 13 queries, 1,937 bytes |
| Poll that asks the lookout | 15 queries, 1,937 bytes | 15 queries, 1,937 bytes |
| Docking in the same port | 7 queries, 61 bytes | 7 queries, 61 bytes |
| Sale | 56 queries, 2,152 bytes | 57 queries, 2,420 bytes when it counts |
| Opening the game | | 3 queries, 125 bytes |
| Opening the board | | 3 queries, 667 bytes |
| Taking a paper | | 16 queries, 496 bytes |
| Choosing the end | | 15 queries, 497 bytes |
| Handing it over | | 20 queries, 537 bytes |

A roster entry grows by 16 bytes for a captain with a title.

### Storage and locks

| Column | Holds |
| --- | --- |
| `captain.calling` | JSON or null: experience, traits, the patrons' regard, finished papers still on a board |
| `captain_log.work` | JSON or null: the commission in hand |

Both rows were already read and locked by the actions that move them. Orders lock in the [usual order](../backend/README.md#lock-order). They take the log row before the insert of their own receipt. A sale to a [town in crisis](town-crises.md#storage-and-locks) locks more rows after a log: the fleet's part in the crisis, then the captain's stories. It holds the captain and the ship first, and so does every order here, so the two never wait for each other. A friendly hail with news locks an entry of the market book after it, which no order here touches. The last business receipt is a locking read too: an order without a captain header reads the default captain first, and a plain read after that would miss a trade committed while the order waited.

Every order leaves an `action_receipt` of kind `calling`. A payment has one ledger line. The [ledger audit](../backend/README.md#ledger-invariants) wants exactly one for each `finish` and none for the other orders.

### Failures and rollback

- **A lost answer.** The browser keeps the order of a hand-over until its answer is here, also over a reload. The page sends the same command id again and gets the first receipt, with the callings and the commission as they are now. They are read after the commit: one more query, on a repeat only. The epoch is not part of the command, so this also works after a reconnect. A repeat that fails waits 20 seconds, then twice as long each time, up to five minutes. An ended session (401) or `captain_unknown` keeps the id too, because the server says so before it looks for a receipt. The page asks the captain to sign in and repeat the order. Only a refusal of the order itself ends it, or a change of what it is about: the same order for a paper taken a second time, or for traits changed elsewhere, is a new one. An order from the quay waits while a berth is renewed.
- **A lost answer to anything else,** such as a sale, a docking or a poll, takes its news with it. `onLostAnswer` in [`apiRequest.ts`](../frontend/apps/ocean-lab/src/apiRequest.ts) tells the page of every order without an answer, with one that cannot be read, or with a server error. Five seconds later, when the order is over either way, the page reads the callings, the log with the stories, the officers and the purse again. A read that fails is tried again after twenty seconds. A first read never waits for a doubt: it is due twenty seconds after the last try, and the doubt is answered by the one after it. While the shared sea is out of reach the page asks nothing, and reads each once when it is back. A new epoch does the same. The rule is one function, [`useRereads.ts`](../frontend/apps/ocean-lab/src/atlas/useRereads.ts).
- **Two captains of one account** have a commission each. Every request names the [tab's captain](captains.md#tabs).
- **Two tabs.** Both lock the captain first. One is paid and the other is told that nothing is in hand, or that the commission has changed.
- **Offline.** Nothing runs out. A voyage that arrives while the captain is away counts when they dock.
- **A work that a release does not know** can still be given up. That happens in an old tab, or after a later release removed one. The page says that it cannot read the paper. Papers of such works are left off its board.
- **Solo, one deed is one save.** The pay, the experience, the friend made and the log of a hand-over are saved together or not at all, and so are a sale and the step it finishes ([solo saves](client.md#solo-saves)). A page that closes halfway can neither lose the pay nor get it twice.
- **A damaged solo save** is repaired as the game opens, and the captain is told what was lost. Damage to the paper in hand costs that paper alone. So does something missing that its work needs. The market and the page read the traits with the same reader.
- `Version20261224100000` adds the two nullable columns. The previous release runs on that schema and reads neither. `down()` drops them: experience, traits, regard and the commission in hand are lost, and silver and receipts stay. The previous release's audit reports `calling` receipts until the new code returns.
- **A hold filled with a trait's room** is too full for a release without traits: 122,000 kg in a brig with Tight Stowage. Loading stops there, and the captain empties it with one large sale. The commit "Sail an overloaded ship as a full one" lets her sail to that sale. Keep it when the commissions are reverted: without it the server sends a load above 1000 permille, which every page refuses at each poll.
- **After `down()`, wait twelve hours before `up()`.** Finished papers are forgotten with the columns. One that still hangs on its board could be done and paid a second time, and the audit would report it. After twelve hours every board has new papers.

## Solo and guests

Everything is the key `maestrale.captain.calling.v1` beside the purse, hold and log, in the same store. `noteDeed` hands each deed to the same rules. A guest's callings end with the page.

## On screen

### When the words load

The rules, the titles and everything that the tracker, the chart and the quay say are in the [first download](client.md#loading), about 1 kB. The rest comes in idle time after the helm: the page with the patrons, the words and the backstory of the works, the slips, the solo orders and, with the first board, the sea routes.

- **After a reload** the tracker shows the commission and its next step as soon as it appears. Solo it never shows a goal first. Online it waits for the first answer of the server. A goal the captain follows can stand there for a moment, when the log answers before the callings.
- **A deed in the first seconds** counts like any other, in the same save. Repairing a save needs no words either, so no paper is dropped for want of them.
- **A file that fails** is asked for once more, and again at the next need. Until then a slip stays untold. One that is only late is told when it comes. The commission and the pay do not wait for it. A log that cannot load closes again, [like every window of the helm](client.md#loading).

- **The page** ([`CommissionsPage.vue`](../frontend/apps/ocean-lab/src/atlas/calling/CommissionsPage.vue)) is a tab of the captain's log. It shows the paper in hand, the board of this port, the five callings with their traits, and what the last 30 commissions and Kraken hunts brought. The server keeps no such list, so it belongs to this browser. The log opens here while a commission is on the tracker or a choice waits.
- **On the quay** a slip offers the next useful thing: hand the errand over, decide, choose a trait, or read the board. At the helm the board calls only to a captain who has never finished a commission.
- **The tracker and the chart** show the commission in hand with its next step and a course. Following a goal in the log takes the tracker back, and **Show on the tracker** returns it. There is one goal line and one mark: while the commission stands there, its port wins over the [buyer the cargo was loaded for](captains-log.md#on-screen), which a goal of trade follows. Off the quay of its port, by the market's own 475 m, no course is offered. On a phone held sideways, the news of a town in trouble stands below the tracker at sea and above it ashore.
- **A moment** of a few seconds marks a finished step, with what comes next, and a new title. A payment stays until the captain has [put it away](quest-presence.md#the-reward). No page opens by itself.

### What others see

The title stands on the captain's plate. Others see it on the nameplate, in the list of ships and on the ship's card. The roster entry carries `calling`, such as `"2.1"`: the number of the calling with the most experience, and its level. It is absent before the first title.

### Portraits

The fifteen patrons in [`patronFaces.ts`](../frontend/apps/ocean-lab/src/atlas/calling/patronFaces.ts) are original line drawings in SVG paths, written for this game on 24 December 2026 in the style of the officers' portraits. They use no outside image or trace, and the characters are invented.
