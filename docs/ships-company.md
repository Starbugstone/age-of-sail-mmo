# The ship's company

Twelve named officers a captain can find, sign on and choose between. Each does one thing well and asks a real price for it. Ranks from [the captain's log](captains-log.md) open the berths. The rules are the same alone and on the shared sea.

- **Berths come from rank.** Able Seaman opens the first, Master's Mate the second, Lieutenant the third and Post-Captain the fourth. Renown already earned counts at once.
- **Officers are found by exploring.** Each waits in the taverns of five towns, one of them their home. Docking in one of those towns finds them. The wardroom gives a hint for everyone still missing, and a clearer one once the captain has done the kind of deed that officer likes.
- **Every officer is a choice.** A signing fee, a wage by distance, and a drawback or a condition. With one to four berths a trader, a fisher and an explorer sail with different people.
- **They grow.** An officer learns only from deeds that suit them. At level 2 the wage falls by a fifth. At level 3 the captain picks one of two specialities, for good.

## The twelve

[`shared/data/captain/officers.json`](../shared/data/captain/officers.json) holds names, towns, wages, effects, experience, specialities and every line they say. Edit it to tune an officer. The file is the source of these figures.

| Officer | Does | Price | Signing | Wage per 100 nmi | Specialities |
| --- | --- | --- | ---: | ---: | --- |
| Yannis Korthios, pilot | 6% faster within 65° of the wind | Asleep if the ship made sail in the dark | 25 | 4.5 | 8%; or stands his watch at night |
| Mahmut Dalyan, boatswain | Gathers way 15% sooner, turns 8% quicker | Nothing above 85% load | 20 | 2.5 | 25% and 12%; or any load |
| Zanetta Briati, supercargo | Two letters with prices at every new port | 2% of each profit | 25 | 1.5 | Three letters; or 1% |
| Tonin Boscolo, fishing master | One more crate for every six | 5 t of hold and 0.06 silver a crate | 15 | 1.5 | One for every five; or 0.02 silver |
| Catalina Ferrer, gunner | Pirate tolls 25% smaller | Needs a pair of guns | 20 | 3 | 40%; or no guns needed |
| Samuel Attias, surgeon | Outposts pay 6% more | Two pairs of guns at most | 20 | 2.5 | 9%; or any guns |
| Jozo Radman, carpenter | 3 t more hold, repairs 40% cheaper | The highest wage | 30 | 5 | 5 t; or repairs 70% cheaper |
| Élise Aubanel, naturalist | Knows creatures from 60% further | Under 6 kn only, 1.5 t of hold | 15 | 2 | 120%; or any speed |
| Concetta Lo Bue, cook | Others ask 30% lower wages | Food in the hold at payday | 15 | 1.5 | 45%; or no food needed |
| Tamsin Pryke, smuggler | Buys 3% cheaper in small towns | 1% of sales at great ports | 25 | 2.5 | 4%; or no customs |
| Nadia Sabbagh, cartographer | Logs places from 50% further | Daylight only | 15 | 2.5 | 100%; or by night |
| Fra Anselm Zerafa, chaplain | Small towns pay 3% more | No guns aboard | 15 | 2 | 4%; or two pairs of guns |

## Rules

The engine is written twice: [`companyRules.ts`](../frontend/apps/ocean-lab/src/atlas/company/companyRules.ts) and [`Officers.php`](../backend/src/Company/Officers.php). `shared/data/captain/company-parity.json` pins both. After a rule or data change run this in `frontend/apps/ocean-lab`, then PHPUnit:

```sh
UPDATE_PARITY=1 npx vitest run src/atlas/company/companyRules.test.ts
```

- **Payday** is a docking in a port other than the last payday's. Wages follow the straight distance between the two, up to 600 nautical miles. A crossing pays the same whatever way the ship sailed, and waiting costs nothing.
- **Shares** (the supercargo's cut, the fishing master's crates, the smuggler's customs) are added up as they arise and paid with the wages.
- **An empty purse** pays what it can. The rest stays owed. Until it is settled the officers do nothing, learn nothing and ask for nothing more, so a debt never grows. They still take their space in the hold. The next docking settles it, or the captain pays in the wardroom.
- **Changing officers.** Anyone may be put ashore at a quay for nothing. Signing on costs the fee each time. An officer who served before keeps what they learnt and also signs on at any great port, so letting someone go is never final.
- **Small deals teach nothing.** A sale or purchase under 10 silver gives no experience, so an order split into single crates is no faster.
- **Posted prices stay the town's own.** The smuggler, chaplain and surgeon change the total of the captain's own order. The order slip shows it. Buying and selling back in one port still loses silver with both aboard.
- **Letters** bring prices from ports of rank 1 and 2 near the new port, not from the one the ship just left. They go in the [market book](economy.md#market-book) with the source `letter`.
- **Fights** take no notice of officers.
- **Guests** on the shared sea keep their officers in the page. The server does not know them, so the pilot and the boatswain change nothing there, and the wardroom says so.

### At sea

The pilot and the boatswain change the hull the ship sails: the polar near the wind, the time to gather way and the turn rate. The cartographer and the naturalist change how far the [lookout](captains-log.md#online) sees. The officers at work under the present load travel with the ship as bits in `movement_actor.refits` and `movement_voyage.refits`, above the refits: three bits each from bit 10, and bit 22 when the pilot is asleep. The client reads them as `sea.hands`. A load change, a payday or an order sets them again through the [same course revision](movement-sync.md#ship-load-changes-at-sea) as a load change.

The pilot, the helm and the server's plans use the same hull, so an officer helps an offline voyage as much as a hand on the wheel. The test in `tackPlanner.test.ts` holds the best pilot and boatswain to the [3% limit](decisions.md) on attentive helming (0.9% measured). Together they make a 3 km beat to windward 8.6% shorter in time and a broad reach 1%.

A captain's own [traits](commissions.md#traits) use the same effects and are added to the officers'. Six of them travel in bits 23 to 28.

### Is this officer aboard?

Other systems ask with one function on each side. It is true when the officer is in the crew and paid.

| Side | Function |
| --- | --- |
| Server | `App\Company\Officers::aboard(CompanyState $company, string $id): bool`, with `CaptainState->company` from the loaded captain |
| Page | `aboard(company, id)` in `atlas/company/companyRules.ts` |

## Online

The server decides who is found, hired, paid and at work. The page sends an order and never a result. [API](api.md#ships-company)

- **Orders** (`hire`, `release`, `fork`, `pay`) need the ship moored at a quay. They carry a command id and the silver the page showed. Another sum answers `price_changed`. A repeated command answers its first receipt.
- **Docking** runs payday in the docking's own transaction. The clause that finds an officer writes only when somebody new is there.
- **Everything else** happens inside the order that caused it. `MarketService::apply` hands each new receipt to `Officers::worked`, which returns the same state when nothing changed.
- **Answers.** An action that changed the company carries it whole as `company`. The page keeps it when its `rev` is higher.
- **Reading.** The page reads it once when the game opens. There is no polling.

### Cost

Queries counted from Doctrine's debug log and bytes from the answers, in one test with the captain's row already loaded, on 23 December 2026. "With" means three officers.

| Action | Without | With | Why |
| --- | --- | --- | --- |
| Poll | 12 queries, 1,614 bytes | 12 queries, 1,615 bytes | |
| Market board | 13 queries, 1,644 bytes | 13 queries, 1,681 bytes | `berthKg` and `haggle` |
| Sale | 46 queries, 1,948 bytes | 46 queries, 2,198 bytes | The company, when it changed |
| Docking in the same port | 12 queries, 62 bytes | 12 queries, 62 bytes | |
| Docking in a new port | 12 queries, 56 bytes | 29 queries, 271 bytes | 9 for payday, its receipt and ledger line, and 4 for each letter |
| An order | | 12 to 14 queries, about 430 bytes | |
| Opening the game | | 3 queries, 135 to 215 bytes | One request |

### Storage and locks

`captain.company` is one nullable JSON column, under 1 KB. It holds who is aboard, who was found, experience, specialities, what is owed and the last payday. The captain row was already read and locked by every action that needs it.

Orders and payday lock in the [usual order](../backend/README.md#lock-order): captain, movement actor, voyage, items, cargo. The log is read without a lock. It only grows, so a stale read can offer one berth too few and never one too many.

Silver goes to `sink:company`, with a permanent receipt of kind `company` or `wages`. The [ledger audit](../backend/README.md#ledger-invariants) knows both. Officers never create silver from nothing: better prices are part of the sale or purchase itself and use its ledger lines.

### Failures and rollback

- A docking or order that rolls back takes the wages, the finding and the experience with it.
- After a lost answer the page repeats the same command. After any other lost answer, such as a docking's, it reads the company once more ([the rule](commissions.md#failures-and-rollback)).
- Two tabs cannot sign on two officers for one berth: both lock the captain first.
- `Version20261223140000` adds the column and widens the two `refits` columns. The previous release runs on that schema. It ignores the column and the new bits, and dropping them costs nobody silver. `down()` strips the bits, restores the column type and drops `company`: officers and their experience are lost, and the silver paid stays in the ledger.

## Solo and guests

The company is the key `maestrale.captain.company.v1` beside the purse, hold and log, in the same store. The solo market, fishing, outpost, toll and docking rules call [`soloCompany.ts`](../frontend/apps/ocean-lab/src/atlas/company/soloCompany.ts) inside [the same save](client.md#solo-saves), so silver never moves without the officers knowing, nor the other way round. A guest's company ends with the page.

## On screen

- **The wardroom** ([`WardroomPage.vue`](../frontend/apps/ocean-lab/src/atlas/company/WardroomPage.vue)) is a tab of the captain's log. **P** or the officers' button opens it. Each card shows a portrait, what the officer does now, or why they do nothing, and what they cost. Below are the berths still closed and everyone found or rumoured.
- **The tavern** ashore lists who waits there ([`TavernTable.vue`](../frontend/apps/ocean-lab/src/atlas/company/TavernTable.vue)). The terms open before the captain signs.
- **The toolbar** marks the officers' button with `!` when wages are owed or a speciality waits.
- **Remarks.** [`speech.ts`](../frontend/apps/ocean-lab/src/atlas/company/speech.ts) lets an officer speak at a few moments, such as their home port, a storm or a fat sale. All lines are written in `officers.json`, and long gaps keep them rare.

No officer is drawn on deck yet.

### Portraits

The twelve portraits in [`faces.ts`](../frontend/apps/ocean-lab/src/atlas/company/faces.ts) are original line drawings in SVG paths, written for this game on 23 December 2026 in the style of the log's sketches. They use no outside image or trace, and the characters are invented.

## Balance

`node tools/economy/company-balance.mjs` plays three styles, and a fourth for small ports, with the rules and prices of the game. It prints silver per hour for each officer alone and for whole crews. It is deterministic and `company-balance.test.mjs` checks its limits.

| Style and crew | Nobody | New crew | First speciality | Second speciality |
| --- | ---: | ---: | ---: | ---: |
| Trader: pilot, boatswain, supercargo, gunner | 40.8 | 39.5 | 41.6 | 40.7 |
| Small-port trader: pilot, smuggler, chaplain, cook | −1.3 | −1.6 | 0.0 | −1.1 |
| Fisher: fishing master, chaplain, cook | 45.8 | 49.1 | 51.3 | 50.5 |
| Explorer: surgeon, cartographer, naturalist, cook | 5.7 | 8.2 | 11.0 | 8.5 |

The cartographer or the naturalist raises an explorer's finds from 0.39 to 0.47 an hour, for about 0.5 silver an hour.

The script assumes one 60-silver toll in ten hours under way, three minutes in each port and five nets of 3 to 9 crates. It leaves out repairs, fights, the boatswain's handling and what the supercargo's letters are worth to a captain who acts on them. The explorer's gain is large only against a small income: it is about 5 silver an hour.
