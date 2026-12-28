# Maintainer decisions

Decisions taken by the maintainer that settle open questions in the other docs. Newest first. Each entry states what was decided and what it changes.

![Maintainer decision map](diagrams/decision-map.svg)

_The diagram summarises early decisions and votes. Dated entries below record subsequent changes._

## 2026-12-28 — Every captain starts with silver

The maintainer started a new captain and could buy nothing.

| Topic | Decision | Consequence |
| --- | --- | --- |
| Starting silver | Every new captain starts with 300 silver, not only the admiral. | A captain can trade from the first quay. One who has not traded yet receives it too. This replaces the rule of 2026-12-17 and 2026-12-27. |
| Captain prices | The first two are free. Every later one costs 500 silver. | The price no longer grows. A third captain costs 200 silver more than they bring. |
| Making money from captains | Not possible today: no captain can be retired, and a paid one costs more than they bring. | Retirement needs its own rule first ([not done yet](captains.md#not-done-yet)). A throwaway account now holds 600 silver instead of 300. The rule below still guards paid notes. |
| Administrators | May set any captain's silver and hold ([how](captains.md#silver-and-hold-set-by-an-administrator)). | Every change has a receipt, ledger lines and an entry in the event log. |

## 2026-12-28 — Only trading fleets pay for notes

A throwaway account could buy market notes from a main account and so hand over its 300 starting silver, up to 1,000 silver a day into one account.

| Topic | Decision | Consequence |
| --- | --- | --- |
| Who can pay for a note | An account with a confirmed email whose captains have brought cargo to three different ports and sold it at a profit. | Sign-in already refuses an unconfirmed email. The three ports are new, and they are checked when the note is accepted. |
| What counts as a trade | A profitable sale of a good the captain had never bought in that port, once per port. | Buying and reselling on one quay does not count, even when a single unit shows a profit. Small cargoes do count, so a throwaway account becomes slow, not impossible. |
| Gifts | Open to everyone, as before. | A new player can still receive news from friends. |

## 2026-12-27 — Two free captains

The maintainer wants a new player to feel what sailing a fleet is like from the start.

| Topic | Decision | Consequence |
| --- | --- | --- |
| Captain prices (until [2026-12-28](#2026-12-28--every-captain-starts-with-silver)) | The admiral and the second captain are free. The third costs 500 silver, then 1,000, 2,000 and 3,500 for every later one. | Each price of 2026-12-17 moves up one captain and 6,000 goes. |
| Starting silver (until [2026-12-28](#2026-12-28--every-captain-starts-with-silver)) | Unchanged: only the admiral receives the starting purse. | A free captain adds a ship and no silver, so commissioning and removing captains cannot make money. When retirement is built, it must pay nothing back. |

## 2026-12-24 — Commissions and callings

The maintainer asked for more depth in the role-playing side: voyages a captain is sent on, and growth that belongs to the captain. The choices below are implementation choices, and every number is a tuning default. [Rules, cost and balance](commissions.md)

| Question | Choice | Consequence |
| --- | --- | --- |
| What a commission is made of | Only things the server already sees: docking, selling, fishing, sighting, hailing. | No claim to check and no new query in a poll. |
| Where offers come from | A function of seed, port and a twelve-hour window. A table of offers was the alternative. | Nothing to reroll, clean up or poll. |
| Time | No deadline, no daily task, no penalty for giving up. | A captain who stays away loses nothing. |
| The decision | Before the last port, between two ends that differ in silver, place and people. | It is made with the ship and the cargo at stake, not in a menu at the start. |
| Pay | On top of a cargo. Papers alone, even the best of every board, earn well under half of an ordinary run. | Commissions give a direction. Trade stays the living. |
| Traits | Pairs, three carried at most, changed free on a quay, through the officers' effect engine. One is put aside before doing business in a port, not after. | Captains of one rank differ, nobody regrets a choice for good, and no visit has both traits of a pair. |
| Commission in hand | In the captain's log row, which every such action already locks. | No new lock and no new table. |
| The first hour | A short hop is one errand, and Venice always has one. | A new captain finishes one early. |

## 2026-12-24 — A first sale within the first hour

A new captain's price book knew Venice, Piran, Pula and Rimini, and the best sale the market offered was more than four hours of real sailing away. The choices below are implementation choices.

| Question | Choice | Consequence |
| --- | --- | --- |
| Which prices a new captain has | The home port, three large ports as before, and the nearest town of rank 3 or better. | From Venice that is Chioggia, about a quarter of an hour off. The rule holds for every home port, online and solo. Existing books are unchanged. |
| How the ledger opens | On **Short hops** until the first profit, then on **Best trip**. | The first suggestion is one a captain can finish. |
| What a lead says | The sailing time beside the miles. | A choice between trips is a choice about time. |
| Order of the first hints | The order of the log's opening goals. | Hint, goal and gold button ask for the same thing. |
| A course the pilot cannot take from the quay (solo) | The crew rows her clear, then the pilot takes up the same course. | Setting the first course from Venice used to drop it at once with "Course blocked". A pilot who is still stuck near the same spot reports it as before. |
| News of a far town in crisis | A ribbon only after the first profit, once for each stage: solo also over a reload, online until the page is left. The chart mark, the town's own quay and its market say it to everybody. | The first view is the ship and Venice. |

## 2026-12-23 — One town crisis for the whole sea

The maintainer had met a "virus outbreak" that was only a story page, and asked for such missions to be server-wide, with an effect on the world. The old page is retired and a shared [town crisis](town-crises.md) takes its place. Captains who already chose something there keep their choice, ornament and log. Astra and Neon reviewed the design before it was built and the result at the end. The choices below are implementation choices, and every number is a tuning default.

| Question | Choice | Consequence |
| --- | --- | --- |
| What helping is | An ordinary sale of the needed goods (Neon). A separate gift button was the alternative. | One known action, one price, one receipt. Nothing new can be farmed. |
| If nobody helps | The town's own goods cost 10% more for a day and it sells no grain or salted fish. | The outcome is real for everybody and mild for each. No captain is punished. |
| Reward | A pennant and a log page for 10 units. No extra silver, no ranking of helpers (Astra). | Small fleets reach it. Nobody is shown up. |
| When things happen | Worked out from UTC time on request, as for the Kraken. | No cron job, no daemon. |
| The goal | Grows with the fleets seen in the last week, and is fixed when the crisis opens (Astra). | Nobody can move it during the crisis. |
| Prices and outcome in one order | Read under one lock, for one half hour (Astra). | A quote and its fill cannot use two outcomes. |
| Being noticed | A mark on the chart, a slip near the town, and flags, smoke or cloth on its quay. Each stage has its own shape (Neon). | A captain who opens no page still sees it. Nothing opens by itself. |
| The standing plate | Always wood, also over a paper page. | The fleet's pennant keeps its contrast for all three sides. |

What the reviews of the finished work changed:

- **Astra read the code.** The board now closes with its crisis; it could hide the helm's controls. A sale's own answer prices on the outcome that sale decided. The count and the fleet's part come from one read. A late poll no longer turns the count back. The clock counts to the relief. An open market reads new prices when the stage turns. The audit stays clean when the tables are made again.
- **Neon read the screens cold.** The warning says to load food and that sales count later, because "Bring some" was read as "sell now". Time is what is left, never "lasts". The board says that all captains share the count, because "2 fleets" was read as computer ships. The warning and the hunger looked like a calm town from the sea and got larger, plainer cloth. The ribbon of a phone held sideways no longer lies behind the notices.
- **Neon also read the stories.** Texts that promised a voyage, a ship, a sailor, wine or a later use that does not exist now say what the choice does. A promise under **Later** is a task and no longer sounds as if it had happened.
- **Not taken:** "yellow flag" for the saffron pennant, because the ship's fittings use that name, and shorter lines that dropped who gains.

## 2026-12-23 — Stories say what they do

The maintainer found the stories "unreadable, no impact and not understandable", and could not tell whether refusing changed anything for the world. The words and pages were rewritten; prices, odds and rewards are unchanged. The proposals came from cold readings by two other models, Astra and Neon. [What a page says](stories.md#what-a-page-says)

| Question | Choice | Consequence |
| --- | --- | --- |
| Where costs, gains and odds come from | Worked out from the rules (Astra). Writing them into each text was the alternative. | A page cannot promise what the game does not do. |
| The longer prose | Kept behind **Read the full account** (Astra). Deleting it was the alternative. | The page is short, and nothing written is lost. |
| Reach | Every page says it touches only this captain. A greeting is called words, with the same prices (Neon). | No reader looks for an effect on a town that is not there. |
| Closing the page | The button says **Decide later**, and the page says how long they wait and what a late promise costs (both). | Refusing and postponing are two different things. |
| Times | Real hours and days, and called real (Neon). | Nobody confuses them with days at sea. |

## 2026-12-23 — Stories and choices

The maintainer asked for story choices with consequences, places worth sailing to, and rewards that can be seen.

| Question | Choice | Consequence |
| --- | --- | --- |
| Reward | Ornaments on the ship, a town's greeting, standing within ±15, and a [small fixed budget](stories.md#the-silver-budget) of silver and goods. | A story is never the best way to earn. Nothing repeats, so nothing can be farmed. |
| Chance | Drawn from a secret seed per captain, fixed before the choice. | A reload or a second tab changes nothing. |
| Interruption | None. An offer waits as a mark or a person. | A captain may ignore every one of them. |
| Requests | Offers ride on docking, `look` and the log. | [No polling](stories.md#what-an-action-costs). |
| Choice and log | The log still pays nothing. Stories are a table and a set of rules of their own. | The log's promise holds. |

## 2026-12-23 — A ship's company

The maintainer asked for progression that changes play: officers found by exploring, each a choice with a price, in berths that rank opens. The choices below are implementation choices. [Rules, cost and balance](ships-company.md)

| Question | Choice | Consequence |
| --- | --- | --- |
| Ranks and play | Four ranks each open a berth. This replaces "no gates" of the [log's decision](captains-log.md) for officers only. | No port, price or order is locked. Renown earned before counts at once. |
| Wages | By straight distance between paydays, up to 600 nautical miles. A wage by the hour was the alternative. | Waiting, fishing or being offline costs nothing. |
| An empty purse | Officers stop working and stop asking. | A debt never grows, and no officer leaves for good. |
| Changing officers | The signing fee each time. Experience is kept. | A swap is a decision and never a trap. |
| Prices | An officer changes the captain's own total, never the posted price. | Other captains see no difference. One port cannot be traded against itself. |
| Movement | Officers' bits travel with the refits through the same course revision. | Helm, pilot and offline voyage use one hull. The 3% limit on attentive helming holds. |
| Storage | One JSON column in the captain row. A table for each officer was the alternative. | No query is added to a poll, a board or a sale, and no lock anywhere. |

## 2026-12-23 — Sound and life at sea

The maintainer asked for a sea that sounds and feels alive. The details below are implementation choices.

| Question | Choice | Consequence |
| --- | --- | --- |
| New recordings | Field recordings from the Mediterranean where one was found: crickets on Mljet, bells in Naples and Palermo. Rain is CC BY, so its [credit](provenance/audio.md#weather-and-the-coast) has to stay. | 0.45 MB more in the build, fetched only when the weather or coast calls for it. |
| Music under way | None added. | The pursuit piece stays the only music. |
| Life to come upon | Rafts of gulls, birds over working nets, wreckage, dawn mist and a lit wake are [scenery only](wildlife.md#912-small-things-to-come-upon). | No reward, no rule and no server call. Birds that point to fish still mean fish. |

## 2026-12-23 — A captain's log

The maintainer asked for progression: a story to begin with, goals to choose from, and discoveries to collect. They also asked for the smallest possible calls and the least possible server work. The choices below follow from that.

| Question | Choice | Consequence |
| --- | --- | --- |
| Reward | Renown, titles and pennants. No silver. | Goals cannot be farmed and mint nothing. Trade stays the only way to grow rich. |
| Gates | None. A title opens no port, price or order. | A captain may ignore the log and miss nothing but the fun. |
| Paths | Five paths run side by side after the opening chapter. | A pirate may also be a cartographer. |
| Proof | The server writes the log inside orders it already checks. The page can only ask it to look. | [No request of its own](captains-log.md#cost) beyond one versioned read when the game opens. |
| Storage | One row per captain with compact JSON. | One read and one write at most for an action. The entries are not queried across captains. |

## 2026-12-23 — Small answers and less server work

The maintainer asked for client-server calls as small as possible, no duplicate code, and the least server work that keeps security and play intact. The choices below follow from that request. [Measurements and estimate](hosting-estimate.md)

| Question | Choice | Consequence |
| --- | --- | --- |
| Movement polls | The tab names what it holds and gets [only the changed parts](movement-sync.md#small-answers). Parts are named by their content. A numbered cursor was the alternative. | The server stores nothing per tab. A lost answer is recovered by asking for everything. Six characters per ship held go up with each poll. |
| Poll rate | [6 s in quiet water](movement-sync.md#quiet-water), 3 s with any ship within 5 km, 1 s in a fight. | Half the calls of a lone ship. Nothing in view is updated less often. |
| Reads that repeat | [ETag and 304](api.md#unchanged-answers), kept in the tab's memory. The browser's disk cache was the alternative. | No private answer stays on a shared computer. The server still computes the answer. |
| Market moves | No longer polled or shown. | The server has kept that list empty since prices became the fleet's own knowledge, so its screen could only say that nothing had happened. The endpoints and stored entries stay. |
| Definitions in `shared/data` | Decoded once per release into [PHP files that OPcache holds](deployment.md#what-the-server-keeps-ready). | No Redis, APCu or extra service. The first request after a release builds them. |
| Sessions | [Written when they change](../backend/README.md#sessions-and-csrf), at most every two minutes in use. | A poll writes nothing. An idle session ends up to two minutes sooner than before. |
| Compression | Apache compresses JSON, scripts, styles and SVG with Brotli, else deflate. | Costs a little CPU per answer and saves most of a market or arrivals answer. |

## 2026-12-22 — Forts take provisions

The maintainer came across a fort with nothing to do there and asked to dock and sell food to such places across the map. They have nothing to sell in return. The details below are implementation choices.

| Question | Choice | Consequence |
| --- | --- | --- |
| Where | [52 inhabited places](economy.md#outpost-provisions): forts, towers, lights, monasteries, salt pans and a tuna works. Mills, temples and ruins do not buy. | Landmarks now have a rule on the server. This replaces the "no prices, berths or rules" of the clear sea view entry below. |
| Docking | The ship lies off and the boat goes in. She stays where she stopped. | No berth had to be drawn, and no ship can be put aground by docking. |
| Reward | A side trip earns 4 to 37 silver and always less than half of the best cargo between ports nearby. | Welcome to a new captain with grain aboard, and no substitute for trading. |
| Needs | Shown only as the fleet last saw them. | A captain has to call to learn what a place lacks. |
| Hostile forts | Left out. The `closed` list in the shared data already refuses a ship with a reason. | Faction control can use the same refusal later. |

## 2026-12-22 — A fleet starts neutral

The maintainer asked that a fleet start at 0, move towards the Pirates below it and towards the Merchants above it, and that the standing belong to the entire fleet. Before, a score of 0 already counted as Merchant. The steps and rules below are implementation choices made to meet that request.

| Question | Choice | Consequence |
| --- | --- | --- |
| Steps | Neutral from −14 to +14 with a leaning label on each side of 0, member at ±15, trusted at ±25. | One bold signal from 0 joins a side, a small favour only leans. No single signal crosses from one side to the other. [Steps](piracy.md#fleet-standing-steps) |
| New players | A neutral fleet keeps what a score of 0 allowed before, including merchant news, and may also sell a convoy route to pirates. Pirates still demand tolls from it. | Starting out is no harder than before, and both directions are open from the first signal. |
| Market notes | Neutral fleets exchange notes with everyone. Only Merchants and Pirates refuse each other. | This widens the rule of 2026-12-17, which allowed notes only within one faction. |
| Existing fleets | Scores stay as stored, without a migration. | A fleet from −14 to −1 is now neutral: merchants talk to it again, escorts leave it alone and pirates demand tolls from it. |

## 2026-12-22 — A sea worth stopping to look at

The maintainer asked for water that impresses a player at first sight, without slowing the weaker graphics presets. These choices follow from that request.

| Question | Choice | Consequence |
| --- | --- | --- |
| Colour | The open sea has [a colour for each region](sea-rendering.md#sea-colour-by-region). | A long voyage looks different from start to end. The colours are data in `shared/data/ocean/sea-tones.json`. |
| Foam | Every kind of foam dissolves against [one baked web](sea-rendering.md#one-foam-web). | Crests, bow wave and wake look like the same water. The texture lookups do not increase. |
| Bow wave | The wave at the stem may rise to 13% of beam and 1.15 m. It was 6% and 0.48 m. | The ship visibly pushes through the sea. The wave is drawn only, so buoyancy, speed and server rules do not feel it. |
| Presets | The larger spray budget is on High only. | Medium and Low must not cost more than before. [Measured times](rendering-measurements.md#sea-colour-foam-and-bow-wave-on-22-december-2026) |

## 2026-12-22 — A clear sea view and prices learned by sailing

The maintainer asked for an uncluttered sea view, options that explain themselves, market news gathered by visiting ports and meeting ships, a pin beside every town named and a better chart. These choices follow from that request.

| Question | Choice | Consequence |
| --- | --- | --- |
| Solo prices | A solo voyage keeps a [market book](economy.md#market-book) in the browser. This replaces the full information that solo play had since 2026-12-17. | A new captain starts with the home port and three regional charts and learns the rest by docking and hailing. Leads and comparisons use known ports only. |
| Hailing | One order, **Hail for news**, brings an allied merchant's greeting, her last port and its prices. The separate **Ask about trade** is gone. | Ships with prices newer than the captain's are marked **News for you**. The server rules for what a hail may reveal are unchanged. |
| The helm | One toolbar, a captioned minimap, one course line and gold buttons for what can be done now. Notices appear only when they have something to say. | Coordinates, sightings and credits moved to **Menu**. Keys I, N, B and M open the four main windows. |
| The chart | A tap describes a place. **Set course** and **Add stop** act on it. | A stray click no longer replaces a voyage. Shift-click still appends a stop at once. |
| Course marks | Only the stops the captain chose are numbered. The pilot's marks are dots, listed on request. | A course read back from the server names only its end, so there only the end is numbered. |
| Overlays | One **Layers** panel. Fishing grounds start off. | The whole-sea view shows towns, prices and the course first. |
| Landmarks | Seventy real lights, forts and ruins stand on the shore, on the chart and over the sea view when near. | They tell a story and give a course an end. They carry no prices, berths or rules, so the server knows nothing of them. |
| Town pins | One small pin button beside a town's name everywhere, using the pin rules below. | A town carries at most one plain pin from this button. |
| Distances | Nautical miles everywhere, metres under one kilometre. | The chart, the market and the helm agree. |

## 2026-12-20 — Practice duels on short polling

Keep the [optional two-captain trial](duels.md) on the existing one-second encounter poll. Both captains must agree at the helm in exposed waters. The server samples both ships' plans at firing time, spends real ammunition and resolves the volley. Each ship's temporary hull score resets after combat. Players can sail clear without opening a menu. Trading and progression never require a fight.

Both helms agreed on all 72 broadsides in the [local timing trial](duel-trial.md). At 400 ms of added delay each way a defender could wait 2.35 seconds to learn of a shot. That is long enough for an entire close broadside to land. Keep decisions about positioning, sail trim, gun selection and reloading ahead of the shot. Leave reflex combat, forced engagements, permanent losses and fleet combat out of this trial. Human fairness and hosted combat capacity remain unmeasured.

## 2026-12-17 — Slow freight and distinct hub prices

[Track M](living-world-plan.md#track-m-living-market-equilibrium) gives compatible main-route cargo a lasting signed effect. Use paired manifests and a bounded three-day projection so local trades need only the local stock lock. Keep coastal traffic mean-neutral. Preserve the stored player balance separately to let heavy deliveries depress bids for hours. Rank-one ports have narrow ordinary curves and stronger producer discounts and buyer premiums. [Tuning and deployment](economy.md#merchant-supply) require no schema change.

Fishing routes and food substitution follow separately. Player fishing already supplies fresh fish. NPC landings need scheduled ground visits and substitution needs consistent multi-row pricing. Keep age out of aggregate cargo until batches can survive storage and transfer.

## 2026-12-17 — Market explanations travel with the observation

Store the text in the existing snapshot so a later event or copy edit cannot change a captain's news. Regional rumours may announce a cause without figures. Port stock reports come from the reader's book. The global events response stays empty alongside the moves feed. No schema change or backfill is needed. Older clients ignore the optional field.

## 2026-12-17 — Market book always on online, with no toggle

Online captains use their fleet’s dated observations for remote prices. Guests use the session book. The standalone lab retained full information until [2026-12-22](#2026-12-22--a-clear-sea-view-and-prices-learned-by-sailing). There is no administrator or player switch. The API omits the redundant mode flag, so deploy the client and API together. Existing setting rows are ignored and old audit entries remain readable.

The scheduled housekeeping job keeps 14 days of stock changes by default. [Late returns](economy.md#transactions-and-recovery) outside that window leave the book unchanged because the arrival price cannot be reconstructed reliably.

## 2026-12-17 — Keep new challenges offshore

Use the captain’s position for [challenges and offline departure](piracy.md#offline-departure). Patrols still sail their routes. The initial `challengeMinPortKm` of 12 gives approaching captains four times the 3 km hostile radius to manoeuvre. The `challengeMinShoreM` of 2,500 also shelters narrow bays and channels up to 5 km wide away from towns. Ignore all proximity refusals there, including unarmed lookouts, so the broader hostile check cannot block a sheltered departure. Preserve existing cooldowns and open offers.

PHP `ChallengeWaters::allows` and TypeScript `allowsChallenge` use the same [settings](../shared/data/economy/factions.json), nine neighbouring cells of a radius-sized grid of approaches and berth midpoints, then the indexed chart edges. The PHP cache builds the grid on first use. Both implementations check the same boundary samples. Any future faction-city exceptions belong in this policy. No port has an exception today.

## 2026-12-17 — Only newer market observations travel

For each port, accept an NPC hail or player note only when its original `observed_at` is strictly newer than the receiver's observation, whatever the source. Keep a captain's own docking intact on ties. A whole-book gift copies just the newer ports. The buyer sees the ports and dates offered for silver. If any advertised entry would be skipped, refuse the sale before transferring silver.

## 2026-12-17 — Mediterranean first; Black Sea and Atlantic are later expansions

The playable sea stays the Mediterranean, cut at the northern Bosphorus and at the chart frame west of Gibraltar. The Black Sea is drawn on the chart but has no towns, lanes or NPC traffic. This is intended, not a bug: for most of the reference period the straits were closed to foreign merchant ships.

The maintainer wants to open the Black Sea and the Atlantic later, each as an expansion that could bring a new faction (possibly as DLC). Until then, work concentrates on balancing and polishing the Mediterranean. When an expansion starts, it needs:

- a rebuilt coast, towns and fairways (`tools/world/mediterranean/build.py`, `navigation.py`)
- new weather points, port goods and NPC routes
- possibly a larger chart frame (the north edge is 47° N)
- a re-check of every test that depends on the atlas

Small in-game touch, when convenient: mark the Bosphorus as closed by the Sultan's order on the chart, so players read the empty basin as the world's rule. Istanbul is where Black Sea goods enter the trade. The note must not show a date.

## 2026-12-17 — Reference period, never shown as a date

The maintainer chose roughly **1720–1790** as the reference period for ships, trades, routes, ports and factions: brigs and three-masted traders, the Levant trade and the French *caravane*, Ragusan carriers, the Ottoman Alexandria–Istanbul convoy, Barbary corsairs and the Knights of Malta.

The game never shows an actual year or date. No player-facing text, ship name, rumour, hail or log line names a year, century or historical date. The reference is for designers and generators only. Seasons and the time of day are fine, because the world runs on real time and real weather. Applies first to [Track F](living-world-plan.md#track-f-npc-fleet-with-long-hauls-and-round-trips).

## 2026-12-17 — Living-world direction, fleet bank and plan order

The maintainer reviewed the game's direction in a brainstorming session. The [living-world plan](living-world-plan.md) sets out the phases, steps and checks. Every number is a tuning default.

| Topic | Decision | Consequence |
| --- | --- | --- |
| Fleet model | The player is an admiral building a fleet. The account's first captain is the admiral and can never be retired. | Faction, reputation, market knowledge and the bank belong to the player. Each ship's captain keeps their own purse, hold and entrepôt. |
| Faction standing | Per player, not per captain. Today's per-captain standing (`SignalService::standing`) is a bug. | [Phase 0](living-world-plan.md#phase-0-decisions-and-baseline): one standing row per account, account rows locked before captain rows, daily rewards per account, standings reset to neutral. |
| Purse, hold, entrepôt | Stay per captain. | Pooling them would open exploits. Goods always travel by sea. |
| Fleet bank | A per-player bank in major ports (the 32 rank-1 settlements). A docked captain in a live session can deposit or withdraw. Withdrawals pay a 1 % fee. No transfers between players and no bank for guests. Every bank town admits both factions, so there is no separate fence for pirates. | [Phase 1](living-world-plan.md#phase-1-fleet-bank-and-paid-commissioning). The fee removes silver from the economy. Major ports gain a role. |
| Starting silver | Only the admiral receives the starting purse. Later captains are paid for from the bank, at a cost that grows with each captain: 500, 1,000, 2,000, 3,500, then 6,000 silver (tuning defaults). Both changed [on 2026-12-28](#2026-12-28--every-captain-starts-with-silver). | Commissioning, depositing and retiring can no longer create silver. |
| Pirate tolls | NPC pirates often demand silver for safe passage from Merchant ships sailing online. With too little silver aboard, they take cargo up to the minimum toll. | [Phase 3](living-world-plan.md#phase-3-pirate-tolls-on-silver-aboard). Silver aboard is at risk and banked silver is not, which gives merchants a reason to bank. |
| Offline voyages | A ship on an offline voyage cannot be attacked. A ship in a fight, pursued, near a hostile ship or just out of combat cannot go offline. | [Phase 2](living-world-plan.md#phase-2-offline-voyages-are-safe) uses [lease expiry and evaluated voyage state](movement-sync.md#offline-safety). |
| Market knowledge | Captains share one [market book](economy.md#market-book) per account. Each home port adds three spaced neighbours. A [stock journal](economy.md#transactions-and-recovery) preserves arrival prices across offline voyages. The book is always active online. | [Phases 4–6](living-world-plan.md#phase-4-market-book-fog-of-markets), with an A/B playtest against full information before the decision to keep it. |
| Selling information | Notes can be given or sold, only between players of the same faction. Sales have a price cap and daily limits on notes sold and bought. | [Phase 5](living-world-plan.md#phase-5-information-spreads). The limits make mule accounts harder. |
| PvP | Limit player combat to a [tactical 1v1 trial](duels.md) after the PvE encounter engine. Fleet battles need the push gateway and a separate decision. | The trial is optional and requires mutual consent. Reflex PvP on shared hosting remains out of scope. See the [Phase 10 measurements](duel-trial.md). |
| Kraken | Two run by the server are always at sea, each in his own waters, and several captains can fight one at once ([2026-12-23](#2026-12-23--two-kraken-are-always-at-sea)). For now the reward is split equally among the captains in the fight when it ends, each share rounded up to a whole coin. Prototyped first in the lab. | [Phases 8–9](living-world-plan.md#phase-8-kraken-prototype-in-the-lab). |
| Towns | Every town is generated from a code. The main ports are the 32 home ports a new captain chooses from. No port is the single main one. Each gets a hand-written override, built in batches. | [Track T](living-world-plan.md#track-t-town-codes-v2). |
| Order | Fleet standing, the bank, offline safety and pirate tolls are built first, then the market book. | [Order](living-world-plan.md#order). [roadmap.md](roadmap.md) is superseded by the plan for these items. |

## 2026-12-17 — Scene light budget and analytic stern lanterns

| Topic | Decision | Consequence |
| --- | --- | --- |
| Scene light budget | Cap `scene.lights.length <= 4` in all 3D scenes; evaluate stern lantern illumination analytically in `CanvasMaterial` and `CrewMaterial` ([`sternLanterns.ts`](../frontend/packages/ships/src/sternLanterns.ts)) for traffic, remote, moored and encounter ships instead of spawning per-ship Babylon `PointLight`s. | Prevents Babylon's `glTFLoader` from raising `maxSimultaneousLights` across the scene on each `.glb` load and prevents `includedOnlyMeshes` from marking existing meshes light-disposed — eliminating the post-reload ship/coastline flicker and redundant full-scene shader recompiles while keeping warm stern-deck lighting on nearby ships at night. Rule and rationale recorded in [client.md#scene-light-budget](client.md#scene-light-budget) and enforced by [`sternLanterns.test.ts`](../frontend/packages/ships/src/sternLanterns.test.ts). |

## 2026-12-16 — Economy tuning after the open-questions review

The maintainer asked for the open questions in this file to be reviewed. They were put to two other models (GPT 6.3 Astra and Gemini 4 Neon) in two rounds, with the measurements of the [economy review](#2026-12-16--balanced-map-average-and-a-cap-on-the-price-step). The two agreed on 21 of the 23 questions. The maintainer decided the calendar and asked for what is needed now to be built. Every number is a tuning default.

Built now ([rules](economy.md#regional-goods-and-listings), [route figures](economy.md#route-profitability-tuning-defaults)):

| Topic | Decision | Consequence |
| --- | --- | --- |
| Distance premium | A wanting town pays +45% at 350 km from the nearest town that makes the good, rising in a straight line to +75% at 1,800 km (`wantFarBias`, `wantFarKm` in `goods.json`). `port-goods.mjs` bakes the extra percent per town as `premium`. It raises the price only, not the room. | 1,883 of the 1,911 wanted lines pay more than before, 351 of them the full +30. No town pays less. A unit carried 1,800 km earns about 1.4 times a unit carried 350 km. The other proposal, +25% rising to +70%, made the long haul worth 1.85 times the short one but cut the pay at the near buyers a new captain can reach; it was not taken. Distances are straight lines until sea distances are baked. |
| Trade leads range | `leads.rangeKm` 900 → 1,500. | 73% of wanted lines are within range of a maker, up from 37%. The median best trip for a regional good from a major or regional port (300 silver purse, at rest, before travel costs) goes from 242 to 307 silver at about 600 to 700 km to 309 to 391 silver at about 1,250 to 1,330 km. The request still prices at most `evaluate + nearby` buyers per good from the cached survey. |
| Scarce goods | `makerReserve` multiplies the reserve where a good is made: Chios mastic 4, Carrara marble 3, currants, Venetian glass and Anatolian carpets 2. The number of wanting towns is unchanged. | Room at the buyers against stock at the makers: mastic 28 → 6.5 times, marble 19 → 5.6, currants 15 → 5.8, glass 12 → 5.7, carpets 10 → 4.3. Every good is now between 1.8 and 6.5; a test fails above 8. |
| Villages | Village tier: reserve 20 → 40, swing 65% → 45%, recovery 1 → 2 a half-hour. | The median best staple hop from a village goes from 3 to 8 silver, and the best trip for a regional good made in a village from 37 to 96 silver (speciality) and 68 to 173 (luxury), within 900 km. A whole village line costs about 22% above its first unit, not 31%. Merchant calls move a village price by a median of 5.8% a day, not 16.9%. The step cap binds on 97 lines, not 689. |
| Market moves | An order is large at a 4% move and 50 silver (was 5% and 20 silver). | The feed was mostly village orders of about 21 silver, while a major-port line needed a median of 454 silver. Now the smallest order that reaches it has a median of 361 silver at a major port and 51 at a village, and every line can still appear. The two models were split here (keep, or 3.5% and 100 silver, which hides half the village lines); this is the middle, to be re-tuned on alpha traffic. |
| Calendar | The game follows the real calendar and the real solar day, because the weather is real: a snowstorm cannot fall in a game summer. No compressed year. | Closes [wildlife open question 1](wildlife.md#12-open-questions-for-the-maintainer). The Mediterranean game already takes the season from the UTC month (`seasonAt`). |

No migration. Stored stock rows keep their units and recover toward the new reserves; price history keeps the prices recorded under the old tuning.

Direction agreed by both models, not built and not yet confirmed by the maintainer line by line:

| Question | Direction |
| --- | --- |
| Staple roles ignore geography | Keep the hashed roles through alpha. Test a mild regional weighting (about 45%) later, only if playtesters notice. |
| Sailing distance in trade leads | Bake a small sea-distance table offline and use it for the range and the ranking, before alpha. It then replaces the straight line in the distance premium too. |
| Merchant calls in trade leads | Do not forecast them. Leads stay a snapshot. |
| Announcing events | A tavern rumour about 12 hours ahead with the region, the good and the kind, not the size or the exact start, for harvests, shipbuilding and fishing seasons. Storms and blockades stay unannounced. |
| Events across several regions | Later. |
| Blockades and faction patrols (#42, #43) | Blockades stay on the deterministic schedule and an active blockade drives the visible patrol pressure, not the reverse, so prices stay a stateless projection. |
| Entrepôt freight crossing the map | Store per captain, port and commodity: seen from anywhere, withdrawn only where stored. Existing stores move to the home port. Before alpha. |
| Stock bands | Keep 25% and 75% until alpha traffic says otherwise. |
| Retiring a captain | Allow it: docked, with the name typed to confirm, soft-retired. Purse, cargo, stores and ship leave through ledger lines with no inheritance; receipts are kept. The name is released after 30 days. One retirement per account per 7 days. |
| Home port | Cosmetic for now. Later a free storage berth there, once storage is per port, and the fallback rescue port, once rescue exists. Never a price effect. |
| Wildlife and fishing ([§12](wildlife.md#12-open-questions-for-the-maintainer)) | The journal is a collection only. Fishing is the timed cast and haul. A ground has one shared stock and a cooldown per captain. NPC fishing boats are cosmetic. No spoilage at first, then a 24-hour freshness trial with port salting. Basic gear on every hull. Nearshore grounds charted from the start, offshore ones found by sailing or tavern clues. Harbour animals belong to the port pipeline. |

Still open: the licence. Both models advise all rights reserved for code, art and data until a business model is chosen, because an open licence cannot be withdrawn from commits already published. This is advice, not a decision. The review also listed questions that have no entry here: the monetisation model, log retention when an account is deleted, the faction roster and port admission, ship damage and rescue, and how solo pirate patrols behave.

## 2026-12-16 — Balanced map average and a cap on the price step

The maintainer reported that a good marked **Wanted here** sold at or below the map average, and asked for a review of the market rules. The review measured every listed line at rest and over 15 simulated days of merchant calls and public-seed events ([figures](economy.md#map-average-and-clues)).

| Topic | Decision | Consequence |
| --- | --- | --- |
| Map average | The towns that sell a good cheap (export or made), the towns that pay dear (import or wanted) and the towns that only trade it are averaged apart, then together (`MapAverage`, `balancedMean`). It replaces the mean over every listing town of 2026-12-14. | A regional good is listed only where it is made or wanted, and buyers outnumber makers by 3 to 29 times, so the old mean was the buyers' price: 66% of wanted speciality lines paid less than "average". Now every wanted or imported line at rest sells above the average and every made or exported line is bought below it. Staple averages move by under 1%. |
| Price history | The map row (`*`) uses the same average. Migration `20261216120000` deletes the recorded map rows. | The chip and the map chart agree, and the chart does not show a 20 to 30% fall that no town's price made. Three days of map-average history are lost; town history is kept. |
| Price step | A line's swing is `min(tier swing, stepCapPercent × reserve)`, with `stepCapPercent` 5. | One unit never moves a price by more than 5%, and the posted buy and sell prices are at most about 15% apart. It binds on 689 village lines of regional goods (2 to 12 units), where one unit moved the price by 5 to 32% and the gap reached 42%. Staples and larger lines are unchanged. |
| Not changed | A cheap line can still read above the average when its stock is short, and a dear line below it when its stalls are full. | A village's 65% swing outweighs an export's 22% discount once a third of the stock is bought. This is supply and demand; the row's stock band and event note explain it. |

Found by the same review. The first three were settled the same day and the fourth deferred ([entry above](#2026-12-16--economy-tuning-after-the-open-questions-review)):

- **Distance does not pay.** Every town that wants a good pays the same +45%, whether its nearest origin is 350 km or 2,500 km away, so the best buyer is the nearest one with room. A premium that rises with the distance to the origin would make long hauls worth more per unit.
- **Some goods are nearly unobtainable.** The room at the towns that want a good against the stock at the towns that make it: Chios mastic 28 times (50 units on the whole map, in one regional port and one village), Carrara marble 19, currants 15, Venetian glass 12, Anatolian carpets 10; the other eleven goods 2 to 5. One purchase can empty the map's stock of mastic.
- **Villages are thin.** A village's best staple hop earns a median of 3 silver, and the best trip for a regional good made in a village 37 to 68 silver, against 240 to 310 from a major or regional port (300 silver purse, before travel costs).
- **Staple roles ignore geography.** A town's export and import staple come from a hash of its id, so the best short hop for an export is a median of 25 to 67 km away whatever the coast produces.

## 2026-12-16 — Chart pins per captain

A captain pins places on the world chart with a mark or a good's icon and a short note ([chart pins](chart-pins.md), [API](api.md#chart-pins)). The design was reviewed with a second model (Gemini 4 Neon) for function and look before it was built.

| Topic | Decision | Consequence |
| --- | --- | --- |
| Ownership | Pins belong to one captain, not the account. A signed-in captain's pins are rows on the server; solo and guest voyages keep them where they keep their purse. | A second captain starts with an empty chart. A guest's pins end with the page. |
| Storage | One row per pin in `captain_chart_pin`, written by idempotent `PUT` and `DELETE` on an id the game chooses, under the captain row lock. Not a JSON column replaced whole. | Two tabs cannot overwrite each other's pins or pass the limit. The migration is additive. |
| Not game state | A pin never changes the captain's `revision`, the ledger or movement, and its position is never read as a ship's. | Pins need no economy audit. |
| Limits | 100 pins per captain and notes of 60 characters, in `shared/data/world/chart-pins.json` with the marks. | Tuning defaults; one file for the game and the server. |
| Marks | Eight named marks (Pin, Alert, Favourite, Bargain, Anchorage, Route, Hazard, Scout) plus the 23 goods' icons. Colour follows the mark; there is no separate colour choice. | A mark is always shown with its name, so colour and shape are never the only cue. |
| One pin per good per town | Pinning a good a second time at a town changes the existing pin. | The market's **Pin** button is a plain toggle and a repeated press or request is harmless. |
| Placing | **Pin town** and **Pin centre** in the details box, a one-shot **Place pin** mode and the **P** key. No right-click or long-press placing. | A stray tap or pan never drops a pin; phones need no gesture that fights panning. |
| On the chart | Buttons over the canvas, not canvas drawing: a town's pins offset from its dot on a leader line, pills and numbered clusters when zoomed out. | Pins are reachable by keyboard and screen reader and use the goods' own artwork. |
| Prices | A pin from the market records no price. | No stale price can pass for a quote; the note is the captain's own. |
| Scope | The world chart only. | The harbour chart and minimap show no pins yet. |
| Market control (same day, after the trade desk) | One small icon button with a tooltip wherever the market names a town for a good: the order slip's buyers, **Other port…**, the port itself and the best known buyer, and **All goods**. The ledger's rows carry only a mark on a pinned lead town, because a button inside a list option is not reachable by keyboard. The reviewer advised keeping the labelled **Pin**/**Pinned** button in **All goods**; one control on both screens was preferred. | The receipt line offers **Show on chart** after a pin and **Undo** after a removal, so an accidental second press never loses a note. Pinned ports for a good come back as quick choices under **Other port…**. |

## 2026-12-15 — Server-ranked trade leads from the cached survey

An online market shows, for each good, the buyers that pay most ([rules](economy.md#trade-leads), [API](api.md#trade-leads)). The browser could not rank them online: remote boards publish bands, not stock, so it cannot price a buyer's curve.

| Topic | Decision | Consequence |
| --- | --- | --- |
| Where it is ranked | On the server, by `MarketLeads`, an exact integer mirror of the browser's `leads.ts`, pinned by `leads-parity.json`. Solo play runs `leads.ts` on its own markets. | One ranking for both modes. Destination stock never leaves the server; only the ranked buyers, their posted price, room band and a proceeds ladder do. |
| Destination prices | Read from the half-hourly survey that already builds the map average, kept per good under its own cache key in the same pass. | No second survey and no per-request read of other towns; destinations are up to one tick old. Orders placed since are not seen, and nothing is reserved. |
| Origin | Live quay, capped like **Max buy**; held stacks priced against the recorded average cost. | The proposed quantity is one the captain can actually load and pay for now. |
| Bounds | 900 km straight-line range, 40 dearest plus 10 nearest buyers priced per good, 3 kept plus the best silver per km (tuning defaults). | A request prices at most 50 buyers per good, with no writes or locks. |
| Cache size | Packed tuples rather than keyed arrays. | 0.78 MB per tick instead of 1.3 MB; half the cold-read time from the filesystem pool. |

Not decided yet: whether to route by sailing distance instead of straight lines, and whether leads should count a buyer's expected merchant calls before arrival. (Reviewed on 2026-12-16: [direction](#2026-12-16--economy-tuning-after-the-open-questions-review); the range is now 1,500 km.)

## 2026-12-15 — Visual changes are reviewed from repeatable before/after pairs

A visual slice ends with `review.sh <base-ref>`: the same fixed shots rendered on the base commit and on the branch, paired only when both read back the same framing, and shown to the maintainer before a push. The Mediterranean game gained a capture hook for this (fixed position, heading, camera, weather and clock). It exists only in the dev server and in solo play, writes no save and has no say over anything the server owns. Captures stay in git-ignored `frontend/lab-captures/review/`; the repository holds the shot list and the harness. [Design and limits](client.md#visual-review)

## 2026-12-15 — Choose the fastest safe way to the waypoint

Compare progress under oars, direct sail and a pair of tacks whenever the pilot evaluates the wind and bearing. The pilot can take a clear tack away from a nearby island. Keep the existing server step and weather history so live and offline voyages use the same decisions. [Voyage pilot and clearance checks](movement-sync.md#offline-voyages)

## 2026-12-15 — Regional market events

Issue #31 asked for deterministic events, seeded from the UTC date, that move prices without players, so the public prices cannot be solved once ([rules](economy.md#regional-market-events)).

| Topic | Decision | Consequence |
| --- | --- | --- |
| Regions | Eleven groups of atlas country codes, with two latitude/longitude cuts for Italy. Not the HUD's sea basins (their boxes put Naples in the Adriatic), not the goods' origin boxes (they cover only towns that make a speciality). | Exact for every town; baked into `market-regions.json` by a checked generator. |
| Schedule | One possible event per region per 5-day window, from the window's first UTC date; each event ends at least a day before its window. | One event at a time per region, and a quiet run that keeps projection bounded. |
| Effect | Target and value only, applied in one place (`MarketRules::lines()`) on top of the line's recovery (which merchant traffic sets, #30), ramped over 6 hours at each end. Recovery speed is unchanged. | No step at midnight; an untouched line keeps up with its target. Merchant lots are sized from the line in force, so they shrink with a harvest failure's target; the stored balance still crosses each boundary exactly because merchant units depend only on the time and the line. |
| Projection | Old line to each boundary, new line after, in closed form between ramp ticks; start from the region's last quiet run when the line has settled there, else at most 30 days back. | Exact and bounded; checked against a tick-by-tick walk. |
| Secrecy | The server's seed is its own private setting, `MARKET_EVENT_SEED`, not derived from `APP_SECRET`; only started events are shown. Solo play, dev and test use the public seed. | Players cannot read coming events from the bundle or the public data. Rotating `APP_SECRET`, a security operation, never redraws the economy; changing the seed does, on purpose. Production will not go live without it. |
| Tests | `MARKET_EVENTS=0` in the test env and calm solo markets under Vitest. | Existing price assertions stay date-independent; event tests turn events on. |

Not decided yet: whether events should be announced ahead (rumours a day early), events that span several regions, and whether a blockade should follow the faction patrol data (#42, #43) rather than the schedule. The price history chart names events as numbered bands with a text list. (Reviewed on 2026-12-16: [direction](#2026-12-16--economy-tuning-after-the-open-questions-review).)

## 2026-12-15 — The sky follows the observed clouds

The sky shows the MET Norway cloud cover and rain at the ship, sent with the wind, instead of a preset per sea state. Sea state keeps the waves. A new reading eases in with a 20 s time constant, and the clouds drift with the wind aloft. The drift reprojects the existing cloud atlas onto its curved, repeating deck, so the art was not re-baked or replaced with a flat scrolling layer. Without a reading (lab forecast, fallback) nothing changes. Details and tuning: [sky on the client](weather-service.md#sky-on-the-client).

## 2026-12-15 — NPC merchant calls as real supply and demand

Settles the "A world that moves without players" row of the [live order pricing decision](#2026-12-15--live-order-pricing-and-public-market-prices) for merchants ([issue #30](https://github.com/Starbugstone/age-of-sail-mmo/issues/30)); regional events are a separate change. Before this, a trading merchant's call added or removed one unit as a "lot" that captains could trade but that stayed out of the price and cleared at :00 and :30, so with no players every line's price sat flat at its default.

| Topic | Decision | Consequence |
| --- | --- | --- |
| Lots and the price | Merchant calls become real stock and price like any other unit. The "lots stay out of the price" rule from live order pricing is retired, with the board's `lots` field. | NPC traffic moves live prices; with no players a served line's price moves 2% a day at a major port and about 17% at a village (medians). Splitting an order still never pays. Timing a village swing is possible but worth under half a silver a day. |
| How calls enter the stock | A pure function of the timetable and the clock: each call carries 0..lot units (lot = 2% of the target, at least 1, sized by a hash), stays for a three-hour window, and the calls' expected value is subtracted so a line averages its target. Projected lazily on read and under the order lock; `merchant_flow` stores the merchant units inside the written stock. | No background writes, no schema change, no reset at the half-hour so no price jump. Stock is clamped to 0..2× target. Deterministic, so PHP and the browser agree (`merchant-parity.json`). |
| Recovery | A line's recovery also scales with its trading calls a day, baked from the timetable into `port-goods.json`: twice as fast at 320 calls a day. | Busy staple lanes refill faster; no runtime cost. Admin fleet changes move stock but not the baked recovery. |
| Regional goods on lanes | Deferred. Lanes join near neighbours and carry staples; regional wants need origins at least 350 km away. | Speciality and luxury prices still move only with players and admin edits until lanes are regenerated by good. |

Window, lot size and the recovery scale are tuning defaults ([merchant supply](economy.md#merchant-supply)). The map survey now projects merchants on every served line and costs about 91 ms once per tick in the development container, up from about 18 ms.

## 2026-12-15 — Live order pricing and public market prices

A review of the quay markets at `b755a6d` found that each half-hour price is flat for any quantity, while its pricing stock trails physical stock by at most 1/20 of the reserve per tick ([economy](economy.md#map-average-and-clues)). Buying out a small-town or village line, waiting about five hours and selling it back at the same quay earned 10–19%; selling and buying back earned up to 33% more units. Luxury lines refill at the tier's staple rate whatever their size, so their prices barely move. Four models (Opus, Fable, Astra and Neon) debated the fixes. The maintainer kept one-click **Max buy** (the old 1, 5 and 10 unit buttons were "not fun and very unrealistic") and chose public live prices over hidden remote boards, because a live chart gives players a reason to check in and lets a large buy or sale move prices in front of everyone.

| Topic | Decision | Consequence |
| --- | --- | --- |
| Order pricing | Each order is priced along the curve from the live stock, in one closed-form integer total. The lagging `priceStock` basis and the flat half-hour price are retired. Splitting an order never costs less than one order. Transient merchant lots are either left out of the price or become real stock, so prices do not jump at :00 and :30. | The drain-wait-resell loop loses the spread. A large order pays more: with current tuning, 100 grain at Venice averages 1.4% above the first unit, 600 grain 8.6% and a whole village line about 31%. The API changes from an exact `total` to `maxTotal` / `minTotal`. |
| Max buy and sell | Any quantity and one-click **Max buy** / **Max sell** stay. The board leads with the order total and average price, shows how far the posted price holds, and adds **Max profitable**, which stops where the next unit no longer pays against the chosen resale estimate. Max is solved exactly from purse, hold and stock. | No per-unit requests. Favourable price changes are accepted. Up to 2% adverse movement is accepted and shown on the receipt; beyond that the board offers a new quote. The quantity is never reduced silently. |
| Recovery | Recovery and the price step scale with each line's size instead of the tier's staple rate. | Luxury lines saturate like staples. Tuning defaults to be re-measured. |
| Public prices | Every town's live price for every good is public and readable from anywhere, with a per-good, per-port history chart. Product search lists live prices nearest first. Stock is public only as bands (*plenty*, *low*, *scarce*); exact stock and trading need the quay. | "Compare resale" uses live public prices. There is no per-captain price knowledge, hailing for prices, paid broker or remote-board snapshot. |
| Market moves | A feed reports large orders and world events, for example "The *Santa Lucia* sold 600 grain at Venice: price −12%". Moves show the captain's name by default; a player can opt out and appear as "a merchant". | What counts as a large order is a tuning default (for example, a move of 5% or more). Notices at sea flag moves in goods the captain carries or watches, and the game opens with a "while you were away" summary. |
| A world that moves without players | NPC merchant calls become real supply and demand instead of lots that expire each half hour, and deterministic regional events (harvests, storms, blockades), seeded from the UTC date, shift targets for a while. | Prerequisites for a useful chart: at low population most lines would otherwise sit flat at their defaults and the map could be solved once. |
| Racing to the same spike | Ports show expected arrivals on their lanes as a coarse hint ("busy lane: 6 ships bound for Ravenna"). | Captains can judge competition before committing to a long passage. |
| Hosting | "Live" means fresh within about a minute. A single board is projected from its stock row per request; a map-wide price list for a good is one read of `port_stock`, cached for 60 s. The existing cron writes one history row per changed line per half hour, with volumes from trade receipts. Movement polls never carry price data; an open chart refreshes every 60 s. | No WebSockets, daemons or per-frame database work. |

Not decided yet: whether entrepôt freight may cross the map without being carried (the storage rework owns this; piracy needs goods to stay where they were stored or take time to move), the large-order threshold and band boundaries. Price history keeps 144 ticks (3 days): the maintainer shortened it from 7 days after merchant supply (#30) raised the estimate to about 150 MB at 7 days. Measurements are in [economy](economy.md#price-history). (Reviewed on 2026-12-16: [direction](#2026-12-16--economy-tuning-after-the-open-questions-review).)

## 2026-12-15 · Account sound, captain property and fishing

Sound preferences follow the account across captains, devices and sessions. The purse, cargo, private store, ship ownership and fitted gear belong to an individual captain. This also applies when further hulls become available. One tab always reads and changes the captain it sails.

Use the same [square inventory](economy.md#cargo-at-sea-and-ashore) for inspection at sea and transfers ashore. Keep one authoritative quantity and acquisition cost per commodity and store. Divide it into stacks for display. A fresh-fish unit is a crate weighing 25 kg. The full four-crate coastal haul weighs 100 kg. A cast belongs to the ground where the captain set the gear.

## 2026-12-14 — Offshore Mediterranean fishing variety and open-sea wildlife

The maintainer noted that nearshore 100 m town fishing marks left open-sea navigation bare and asked for larger, more varied offshore fishing zones and living sea encounters.

| Topic | Decision | Consequence |
| --- | --- | --- |
| Offshore catalogue | Add `shared/data/world/mediterranean/fishing-grounds.json` (75 verified grounds across every sea basin: 26 open-sea `shoal` zones 1.35–1.8 km radius, 19 ETOPO1 ≤ 40 m `bank` shelves 700–1,050 m radius, 16 pelagic `trolling-lane` corridors 8–26 km long, and 14 dusk-to-dawn `lamp` grounds 500–600 m radius), and widen coastal port reefs to 220 m. | Regenerated and coastline/bathymetry-checked by `tools/world/mediterranean/offshore-grounds.mjs`. Chart and minimap render true zone shapes and corridors with text labels. |
| Authoritative fishing rules | `MovementData` and `MarketService` validate ground-specific rules on server pose and time: `bank`/`reef` anchored (extending `canAnchor` to charted ETOPO1 shallow banks), `shoal`/`lamp` hove-to (< 1 kn, furled sails, no anchor needed; `lamp` gated to NOAA solar elevation ≤ 6°), and `trolling-lane` under way (≥ 2 kn, not anchored). Deterministic 15-minute FNV-1a feeding bouts award ×1.5 on `shoal`/`trolling-lane` (up to 9 baskets). | `LedgerAudit` bounds fishing hauls to `2..9` units and `MovementService::intent` fouls stationary nets when making way while preserving active trolling lines. No migration or new daemon needed. |
| Living open sea | Mount `@aos/wildlife-view` in the Mediterranean sailing scene with a procedural deterministic tile-hashed scheduler (`medWildlife.ts`) for dolphins, whales, shearwaters, gulls, basking species and honest tuna boils driving ocean churn foam and boil audio, plus sea-basin HUD names, tavern offshore rumours and a client Sea log. | Open-water passages have readable visual, audio and tactical variety without per-frame network or server cost. |

## 2026-12-14 — Several captains per account

The maintainer asked for players to have 3 captains, so they can switch captain while one is on a long journey, with administrators able to change the number globally or per player. Players get a profile page to choose which captain to sail, with a map of where each captain is, and choose the city a new captain starts in. One player may have several tabs open, each sailing a different captain.

| Topic | Decision | Consequence |
| --- | --- | --- |
| One captain per tab | Each game tab names its captain in an `X-Maestrale-Captain` header on movement and market requests. The server accepts only the signed-in account's own captains (409 `captain_unknown`); the session still decides the account. The game picks the tab's captain from `?captain=`, then the tab's `sessionStorage`, then the default. | Several captains of one account sail at once, in several tabs, and see each other like any players. [Tabs](captains.md#tabs) |
| Default captain | `user_account.active_captain_id` is the captain a request without the header acts on: the bootstrap, the account page and older clients. | **Make default** changes no open tab's captain. A tab without a captain that loses the default stops (`not_joined`, then `superseded` on its automatic re-join) instead of taking over another ship. |
| One ship per captain | `movement_actor` is keyed by `captain_id`, so a captain not being sailed keeps their ship, position and offline voyage. | Each captain has their own epoch, lease and intent rate-limit bucket. The admin world view lists one ship per captain. |
| Limits | Global `game_setting.captain_limit` (default 3; raised to 6 for testing on 2026-12-17) and an optional per-account `user_account.captain_limit`, both on the admin panel and audited. Lowering keeps existing captains. | Commissioning locks the account row, so concurrent requests cannot pass the limit. |
| Names | Each new captain has a name, unique among captains and account display names; a first captain keeps the account's display name. | Rosters show the captain's name. |
| Home port | A new captain starts at one of the 32 rank-1 ports, on its harbour approach facing the quay. A first captain created without a choice starts at the chart spawn (Venice). | The game sends an account without a captain to `/account/captains` to commission one. |
| Rollback | The migration drops the unique account indexes on `captain` and `movement_actor`. | Not additive: run `down()` before rolling back; it refuses while an account has several captains. |

Not decided yet: retiring captains, and whether a captain's home port should matter after the first join. (Reviewed on 2026-12-16: [direction](#2026-12-16--economy-tuning-after-the-open-questions-review).)

## 2026-12-13 — Guests on the shared sea and nameplates

The maintainer decided that anonymous visitors can play the online game as guests without registering, that nothing they do is saved, that an admin switch can close guest play, and that guests are visible to other players like registered players but tagged as guests. Signed-in captains show their account display name over their ship. Take inspiration from other MMOs.

| Topic | Decision | Consequence |
| --- | --- | --- |
| Guest identity | `POST /api/v1/auth/guest` puts a server-generated key and a `Guest NNNN` label in the Symfony session. No account row. Signing in or out ends it. | Identity always comes from the session. The key never leaves the server. [Guests](movement-sync.md#guests) |
| Guests on the sea | The movement API admits guest sessions through one narrow `SHARED_SEA` rule. `movement_actor` gets a surrogate actor id, a nullable unique `user_id`, a unique guest key and the label. | One additive migration with a working `down()`. Roster entries carry `kind: captain \| guest` and the label. |
| Anti-grief limits | Trial-account style, after WoW Starter Edition and Guild Wars 2 free accounts: guest ships cannot interrupt a registered captain’s plan, get lower rate limits (intents 6 then 3/s, sync 8 then 4 per 10 s), carry no cargo or loadout, and are capped (`app.guest.max_concurrent`, default 50; 10 new guest sessions per hour per IP). | Guest ships are deleted on leave, within one sync of closing guest play and, since 2026-12-24, 30 minutes after the lease ends instead of at once, so that a guest can come back after a lost connection. An administrator can remove a guest ship from the world view (audited). |
| Nameplates | MMO-style, after Sea of Thieves, World of Warships, Guild Wars 2 and FFXIV: screen-space and constant size, nearest first, at most 12, a nearer name wins an overlap, fade between 2 and 3 km, none on the own ship. Guests show their label with a GUEST pill in muted italic. A local preference "Names over ships: All / Captains only / Off". | Rules in `multiplayer/nameplates.ts`, unit-tested apart from rendering. [Nameplates](movement-sync.md#nameplates) |
| Online play | The online Mediterranean game sails the shared sea for a signed-in captain and for a guest the server admits ("Sail as a guest" asks `POST /api/v1/auth/guest`; refused, the guest sails solo). Guests get 401 from the quayside market and weather APIs and keep the local solo market. | Wired through `PlayerIdentity` (`gameBoot.ts`). [Online play](movement-sync.md#online-play) |

The rate limits, the cap and the nameplate distances are tuning defaults. Guest play stays on by default ([admin switch](#2026-12-13--server-owned-captain-and-interim-berth)).

## 2026-12-13 — Server-owned captain and interim berth

The maintainer asked for each account to carry the in-game state, with the backend as the source of truth and the game as a cache. The first backend slice owns the captain.

| Topic               | Decision                                                                                                                                                                                                                                                                                                                                                        | Consequence                                                                                                                                                                                                                                                                                      |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Authority split     | Purse, hold, entrepot, owned hulls and outfits, active hull, look and guide are **server-owned and verified**: integer soldi on the `captain` row, cargo and item rows, every silver and cargo change in an append-only ledger in the same transaction. The client sends intents only.                                                                          | [API](api.md#captain), [backend README](../backend/README.md#captain). Lab saves never seed an online captain; the starting purse comes from `lab-trade.json`.                                                                                                                                   |
| Interim berth trust | Until server movement decides docking, the client's dock claim is **trusted within a bound**: a dock at S is accepted only once the straight line from the last departure to S could have been sailed at 42 m/s (`shared/data/economy/online-interim.json`, server clock). Re-docking at the port just left is immediate. The first refusal per leg is audited. | A modified client can dock without sailing, at most once per straight-line minimum passage, and can create neither silver nor goods. Presence reports are never read. Movement replaces the claim behind `App\Captain\CaptainLocation`; the movement transition must lock the captain row first. |
| Not online yet      | Fishing, contracts, PvE and piracy depend on simulation outcomes the server cannot check. They stay offline-demo features until server movement lands.                                                                                                                                                                                                          | `features` in the bootstrap answer says what the online game may offer.                                                                                                                                                                                                                          |
| Transactions        | One lock root per captain (the `captain` row), a fixed lock order, receipts keyed by the client's command id, at most 3 attempts on deadlock then 503 `busy`. Rejected commands are not stored.                                                                                                                                                                 | [Command runner](../backend/README.md#command-runner)                                                                                                                                                                                                                                            |
| Access control      | `security.yaml` denies `/api/v1/` to anonymous requests except `/api/v1/auth/`; controllers also carry `#[IsGranted]`. `GET /api/v1/auth/session` always answers 200 so the game boots without a 401.                                                                                                                                                           | A test sends an anonymous request to every API route.                                                                                                                                                                                                                                            |
| Account deletion    | Cascades through the captain, receipts and ledger.                                                                                                                                                                                                                                                                                                              | Accepted for alpha; evidence of cheating is lost with the account. Retention is decided with IP retention before launch.                                                                                                                                                                         |

The 42 m/s cap, the rate limits and the 5 s lock wait are tuning defaults to measure against real sailed passages.

**Guest play.** Anonymous visitors may play the online game as guests. Guest play is client-only: it uses the demo rules, sends no captain, economy or presence request and saves nothing, so a guest can never create silver, goods or a captain. Administrators can turn it off on `/admin/settings` (for example if guests disrupt the sea once it is shared); the switch is on by default, is stored in `game_setting` and each change writes a `settings.guest_play` audit row with the old and new value. The game reads it as `guestPlay` from `GET /api/v1/auth/session` ([API](api.md#implemented-endpoints)). Turning it off affects the next boot, and guest ships leave the shared sea within one sync ([guests on the shared sea](#2026-12-13--guests-on-the-shared-sea-and-nameplates)).

**Island economy endpoints removed (same day).** The game is the Mediterranean game, and its quay trades go through `/api/v1/markets/{port}` on server-owned position. The island lab's `POST /api/v1/economy/{trades,transfers,shipyard/orders}` (priced from the fixed island book in `lab-trade.json`), `GET /api/v1/economy/receipts` and the client-claimed `POST /api/v1/captain/berth` still debited the same captain purse and hold, so a captain could buy cheaply through the island API and sell in a Mediterranean market, on a berth the client asserted. The maintainer authorised removing them: `MarketController` is the only trade path. The interim berth trust above, the `economy_command` limiter, the PHP copy of the island trade, transfer and shipyard rules and the island lab's online client went with them. The `captain_berth_claim` table stays, unused, so no migration drops data. The captain endpoints (bootstrap, commission, look, guide, still checking `X-Rules-Version`), the ledger and `app:economy:audit` remain; the audit now checks market receipts ([backend README](../backend/README.md#ledger-invariants)). A functional test keeps the removed routes at 404.

## 2026-12-13 — Trade authority seam for the server-backed game

The game will keep the captain's purse, cargo, berth, ships and look on the server. This first step changes no offline behaviour: it gives the client one interface that the offline lab and a later server-backed authority both implement.

| Topic              | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Consequence                                                                                                                                                                   |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Interface          | `TradeAuthority<Look>` in `@aos/trade-lab` lists exactly what the ocean lab uses. Reads (`state`, `snapshot`, `now`, `observe`) stay synchronous for the fixed step and render loop. `dock`, `undock`, `trade`, `transfer`, `outfit`, `showGuide` and `setLook` return `LabCommand<R>`: a result, or a promise that resolves (never rejects) with one                                                                                                                                                                                                      | `LabTradeAuthority` still returns plain values. `startLab` takes the authority from an optional factory, defaulting to the lab one                                            |
| Snapshot           | `buildSnapshot()` is a pure function shared by both authorities. The snapshot gains `authority: 'lab' \| 'server'`, `features` and `pending`                                                                                                                                                                                                                                                                                                                                                                                                               | Offline: `'lab'`, every feature on, never pending. A golden test pins the offline snapshot to its form before the extraction                                                  |
| Callers            | `settle(result, onOk)` runs the continuation at once for a value and on resolution for a promise. Sim changes after dock and undock, hull reloads and snapshot publishing all wait for the result. Dialogs disable their buttons and show "Confirming…" while a command is pending                                                                                                                                                                                                                                                                         | `window.__aosLab.control` still returns results synchronously and throws if it ever gets a promise, so the Playwright recipes are unchanged                                   |
| Features off       | Contracts, the pirate patrol, merchant raids, fishing and repairs read `snapshot.features` and show "Offline demo only — opens when ships sail on server time" when they are off                                                                                                                                                                                                                                                                                                                                                                           | Online: off unless both the server's `features` and the client turn them on (only trade, entrepôt and shipyard today)                                                         |
| Online authority   | `ServerTradeAuthority` (`src/account/serverAuthority.ts`, online build only) mirrors the server's captain into the save shape. Money and cargo are pessimistic: one command in flight, the mirror replaced by the server's answer, refusals included; the pure lab rules only refuse instantly before a request. Look and guide are optimistic and rolled back. A lost answer is retried with the same `commandId` (1, 2, 4 … 30 s, honouring `Retry-After`, 60 s in all), then the captain is refetched and the player told the command was not confirmed | [Online mode](client.md#online-mode). `lab.ts` is unchanged: the online build passes its factory to `startLab`                                                             |
| Online cache       | `aos.online.captain.v1.<userId>` paints the captain at once; it is revalidated (`GET /captain?knownRevision`) before the first command. `aos.online.voyage.v1.<userId>` keeps the position locally. Both are cleared on sign-out and for any other account. `aos.tradeLab.v1` is never read, written or deleted online; a one-time notice says demo progress stays on its device                                                                                                                                                                           | If the server's berth, hull or look no longer match the running scene (another tab or device), the page reloads from the updated cache                                        |
| Commission         | A signed-in account without a captain picks a look, then `POST /api/v1/captain`. The captain's name is the account's display name, as the server decided; there is no separate name field                                                                                                                                                                                                                                                                                                                                                                  | Repeating the commission returns the same captain                                                                                                                             |
| Mediterranean game | (Same day, after the island lab became a test fixture.) The online build plays the Mediterranean game: front door, then a signed-in captain joins the shared sea and trades on `/api/v1/markets/{port}`, which creates the captain row on first use, so there is no commission step and no captain cache. The conditions panel carries the captain's name, Account and Sign out; a market 401 opens the sign-in dialog over the scene                                                                                                                      | The rows above (online authority, online cache, commission) were parked, then removed with the island economy endpoints (see the entry above). [Online mode](client.md#online-mode) |
| Guest voyage       | With `guestPlay` true, **Sail as a guest** starts a voyage on the local quay markets with a page-only store: nothing in `localStorage`, no captain or market call, nothing imported on registration. The ship sails the shared sea with a guest identity ([guests on the shared sea](#2026-12-13--guests-on-the-shared-sea-and-nameplates)). A band above the HUD says "Guest voyage — nothing is saved when you leave. Register to keep your captain and cargo." with Register and Sign in links marked "(ends this voyage)"                                                                                                                                                                          | A reload returns to the front door. A failed session check is Harbour closed, never a guest voyage                                                                            |
| Player identity    | The account layer hands the game `identity`: `{ kind: 'captain', userId, displayName }` or `{ kind: 'guest' }`                                                                                                                                                                                                                                                                                                                                                                                                                                             | The shared sea can join guests later (t3/guest-sea) without reading the session                                                                                               |

## 2026-12-14 — Regional goods, a map-wide price average and the price paid

Trading needed more variety and better information. Towns now trade only part of a larger catalogue. Each good has a few origins where it is cheap and distant towns that pay well for it. Requested by the maintainer.

| Topic | Decision | Consequence |
| --- | --- | --- |
| Goods | 16 regional goods in `goods.json` beside the 7 staples. Origins are latitude and longitude boxes. Luxuries are light, valuable and wanted only in major or regional ports | Long routes pay; a village keeps a short board. The island lab's `commodities.json` is unchanged |
| Listing | Generated `port-goods.json` table; PHP and TypeScript only read it | One place holds the assignment rules; a test fails when the table is stale |
| Average | Mean posted mid price over every town that lists the good, from one unlocked `port_stock` read per half-hour tick, cached, warmed by cron and dropped on admin edits | Exact within the tick, because prices only move on the tick. This is the only whole-table read, bounded by the rows trades have touched |
| Clues | Nearest four live shortages or gluts from the same survey; standing trade links worked out in the browser | Clues need no request of their own. Live clues appear only after trading moves a price basis |
| Price paid | Average-cost total in a nullable `captain_cargo.cost_minor`, written inside the order transaction | Units with no recorded cost count as paid 0 in the displayed average and when merging stacks. The ledger, audit and lock order are unchanged |

## 2026-12-14 — Limit work per request and let voyages run to arrival

The original six-hour cutoff coupled route duration to PHP request cost. A signed-in captain may now set a course of any duration. Each join advances a bounded batch and saves its checkpoint under the existing movement and voyage locks. The client retries partial joins until the server can issue a current plan. This uses the existing rows and requires no background worker or migration. Older code would reapply its cutoff to long routes on rollback. See [checkpoints and cost](movement-sync.md#checkpoints-and-cost).

## 2026-12-13 — Voyages continue while the captain is offline

A captain who sets a waypoint can close the game. On return the ship is where the time away put it: a 3-hour route reopened after 2.5 hours still has about 30 minutes to go, and after 3 hours or more the ship lies at its waypoint. Other captains keep seeing the ship meanwhile. Details: [offline voyages](movement-sync.md#offline-voyages).

| Topic | Decision | Consequence |
| --- | --- | --- |
| Motion | One model online and offline: 30 s planner steps aligned to the voyage start, steering at the current waypoint. The online plan is the voyage's own steps. A helm order cancels the voyage | Returning never moves the ship: the offline pose is the one an online captain would have seen. No daemon or cron moves ships; the server evaluates on request. |
| Weather | Each step reads the wind one step in the past; with no weather, the fallback preset | Re-evaluating a voyage later gives the same pose, from any checkpoint |
| Arrival | Cut at the closest approach within 40 m; the last waypoint stops the ship with furled sails and no mooring | Ships never overshoot or drift past their destination |
| Cost | Checkpoints stored by the owner's requests and cached for observers; 720 steps per owner evaluation and 120 per roster, from measured step times | A 3 h absence costs one evaluation of about 0.2–0.4 s of CPU on the development machine; hosting capacity is unmeasured |
| Visibility | Away ships stay in rosters (`away: true`) until 7 days after they stop, or until their captain returns, through one index | Rosters stay bounded; guests never leave a ship at sea |
| Storage | A new additive `movement_voyage` table; set and cancel are idempotent by `commandId` and lock captain, movement, voyage in that order | Rolling the migration back loses voyages in progress; ships stay at their last stored plan |

## 2026-12-13 — Coastal towns and trading

Use real named coastal settlements for all starting markets. Show well-known inland destinations with the harbour in parentheses, such as Athens (Piraeus). Use the harbour's coordinates, stable id and single market. Smaller places should be more sensitive to shipments. The [first trading model](economy.md) uses lower reserves and a steeper price response in villages. Market size, goods and production rates are gameplay tuning.

## 2026-12-13 — Geographic Mediterranean and local weather

Use the same detailed coastline for the sailing chart, 3D terrain and server movement. Use actual coastlines and principal coastal towns across the [Mediterranean basin](mediterranean.md). Give towns distinct walking layouts, show period monuments from both viewpoints and reserve room to found new settlements. Keep MET Norway. Publish every point every 30 minutes, stagger provider calls and blend forecasts while sailing. Show points and readings on an administrator map. The [weather service](weather-service.md) distinguishes publication from upstream cache renewal.

## 2026-12-13 — MET Norway for live weather

Production reads live Mediterranean weather from **MET Norway Locationforecast 2.0** ([provider](weather-service.md#provider)). Its data is free under CC BY 4.0 and NLOD 2.0, which allow commercial use, so the choice survives the game going commercial later. Open-Meteo's free tier is non-commercial only; it stays implemented as an alternative.

| Topic             | Decision                                                                                                                                                                                                                         | Consequence                                                                                                                                      |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Enabling          | `when@prod` sets `WEATHER_PROVIDER=met-norway`. Dev stays `none` and test stays `fixture`                                                                                                                                        | Production needs nothing else as long as `app:cron:run` runs every 5 minutes. Development machines make no network calls unless someone opts in. |
| Identification    | User-Agent `Maestrale/0.1 https://maestrale.starbugstone.com/`, the game's website, committed as the default of `WEATHER_MET_NO_USER_AGENT`                                                                                      | MET Norway can reach the maintainer through the site. An empty override makes the provider refuse to send anything.                              |
| Request pattern   | One request per point. Answers are cached in `weather_forecast_cache` (a database table, so deploys and `cache:clear` never cause early repeats) and asked again only after `Expires` and 3 to 6 hours, with `If-Modified-Since` | At most 4 requests in flight per worker. A 429 or 403 stops the refresh; a failed point keeps its last snapshot.                                 |
| Time of a reading | The latest hourly forecast step at or before now + 30 minutes. The observation lead went from 15 to 30 minutes so hourly steps resolve to the nearest hour                                                                       | `observedAt` is the step time. The 3-hour age limit is unchanged.                                                                                |
| Attribution       | The weather API serves an `attribution` object: "Data from MET Norway", the CC BY 4.0 link, and a note that gameplay wind and sea state are derived                                                                              | The atlas and admin map display the credit.                                                                                                      |

## 2026-12-13 — Movement sync as closed-form server plans

The first multiplayer slice ships server-approved sailing plans ([movement sync](movement-sync.md)). It does not ship client positions or frame state.

| Topic          | Decision                                                                                                                                                                                                                      | Consequence                                                                                                                                   |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Plan format    | A start pose plus legs with constant yaw rate and an exponential speed approach, evaluated in closed form                                                                                                                     | PHP and TypeScript evaluate the same rounded numbers. A shared fixture holds them to 1e-6 m. Remote ships need no hull data and no tick loop. |
| Authority      | The client sends heading, sails and oars only. The server starts every plan from its own evaluation of the previous one at server time                                                                                        | Spoofed positions, speeds and times have nothing to enter through. The owner's richer local simulator is reconciled to the plan.              |
| Bounds         | A plan ends at 30 s, the lease, the coast or the chart edge, and never extrapolates past its end. It keeps its start wind through weather steps (amended the same day: stopping at each step made ships halt and plans churn) | A sleeping tab's ship stops. Rejoining resumes from the frozen pose. Coastal stops are abrupt until run-out braking lands.                    |
| Control        | Each join starts a new session epoch, and older tabs get `superseded`                                                                                                                                                         | A second tab takes control only by joining explicitly                                                                                         |
| Interest       | One indexed scan of live leases in the scene, filtered by distance at server time                                                                                                                                             | Enough for the trial. The segment-cell index from [presence](presence.md#interest-management) waits for measured need.                        |
| Ship and cargo | Read through `App\Movement\ShipLoadout`; the trial takes the hull from the join request and carries no cargo                                                                                                                  | The player-state work replaces the trial loadout with the captain's fleet.                                                                    |

## 2026-12-13 — Backend on Symfony 7.4 LTS and PHP 8.3

The hosting account runs one PHP version for every site: 8.3, because several other production sites haven't been checked on 8.4 yet. PHP 8.4 and 8.5 are installed, and the maintainer plans to move the account later. Symfony 8 needs PHP 8.4, so the backend is pinned to **Symfony 7.4 LTS** (security fixes until November 2029) with `config.platform.php` set to 8.3.0, so Composer can't lock packages that need 8.4.

| Topic                  | Decision                                                                                                                                                                                                                                                     | Consequence                                                                                                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Versions               | Symfony 7.4, doctrine-bundle 2.x, doctrine-migrations-bundle 3.x, monolog-bundle 3.x, PHPUnit 12; Doctrine ORM 3 and DBAL 4 are unchanged                                                                                                                    | The local Docker image runs PHP 8.3. CI runs the backend and the release build on 8.3. (An 8.5 job was dropped on 2026-12-13: the backend tests on the host's version only.) |
| Behaviour              | Configuration changed, not behaviour. A few Symfony 8 features are replaced by equivalent code: the refresh-time user check moved into `User::isEqualTo()`, the allowed `APP_ENV` values are enforced in `Kernel`, and tests select the mock session storage | [Backend README](../backend/README.md)                                                                                                                                       |
| Returning to Symfony 8 | When the maintainer moves the account to PHP 8.4 or later: raise `config.platform.php`, move to Symfony 8.x and drop the replacements above                                                                                                                  | PHP 8.3 security support ends on 31 December 2027, so the move must happen before then.                                                                                      |

## 2026-12-13 — Accounts, admin panel and deployment

The maintainer asked for the backend to start now, with email sign-in, an admin panel and the O2switch auto-deploy used by the other projects.

| Topic                    | Decision                                                                                                                                                                                                                                   | Consequence                                                                                                                           |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| Accounts                 | Email and password, with email confirmation and password reset. Supersedes "guest access only" in the [start-up choices](#2026-12-07--start-up-choices).                                                                                   | Mailpit starts with `make up`. Production needs a mailbox (`MAILER_DSN`). Guest play stays possible later as a separate design.       |
| Admin panel              | Server-rendered Symfony pages under `/admin`: overview with statistics, players (search, suspend, roles, end sessions, reset, delete), audit log and a live world view polled every 3 s.                                                   | No WebSockets or SSE. Every administrator action is audited. [Backend README](../backend/README.md)                                   |
| Live positions (interim) | Until server-approved movement exists, a signed-in client reports its position with `POST /api/v1/presence/sync`. The server bounds the scene, coordinates, rate and jump distance, and uses the report **only** for the admin world view. | No gameplay rule may read it. The [presence design](presence.md) replaces it with movement plans. The ocean lab does not call it yet. |
| Deployment               | The `symfony-vite` profile of the test-auto-deploy controller, copied unchanged at `9e94f20`. CI gates every deployment.                                                                                                                   | [Deployment runbook](deployment.md). The domains, databases and tokens are still to be set up by the maintainer.                      |
| Preprod                  | `develop` deploys to a preprod target with its own domain and database; `main` deploys to production. Pull requests go into `develop`; a release is a pull request from `develop` into `main`.                                             | CI runs on both branches. GitHub Pages still publishes from `main`. [Release flow](deployment.md#release-flow)                        |
| What `/` serves          | The online build of the ocean lab (`npm run build`): a sign-in front door, then the game, until a game shell exists. Symfony serves `/api`, `/admin` and the account pages.                                                                | The GitHub Pages demo is the separate `npm run build:demo` and never calls a backend. [Online mode](client.md#online-mode)         |
| Backend gates            | PHPUnit with DAMA transactions, PHPStan level 8, PHP-CS-Fixer (`@Symfony`), Symfony lints and migrations up/down/up on MariaDB 10.6 in CI. Deptrac is not added yet.                                                                       | `make backend-check` runs the same gate locally.                                                                                      |

The interim presence report, the audit retention (90 days with IP addresses) and the lab at `/` were implementation choices made with this request. The maintainer may revise any of them; IP retention needs a decision before launch.

## 2026-12-13 — Game name: Maestrale

The game is called **Maestrale**, after the north-westerly Mediterranean wind. The working title "Age of Sail MMO" is already in use elsewhere and is retired. Use Maestrale in every player-facing string, page title, doc heading and skill description. "The age of sail" stays acceptable as the name of the historical period.

The internal code namespace is unchanged for now: the `@aos/*` package scope, `AOS_*` environment variables and shader defines, the `aos`/`aos_test` database schemas, `aos-*` Compose project names and the `aos.tradeLab.v1` save key. Renaming them touches every package and invalidates local saves and database volumes, so it waits for a coordinated pass when no other branches are open. The GitHub repository and Pages URL (`age-of-sail-mmo`) also keep their names until the maintainer renames the repository.

## 2026-12-12 — Rotating demo events

Keep the demo useful for replaying a specific voyage. Many events in the future game will follow a rotating server seed. The [local schedule](gameplay-demo.md#replaying-a-regional-draw) uses the existing real UTC day for now. Each event has an independent named draw. Keep the weather service, settlement ownership and private chance rolls separate. The [API proposal](api.md#regional-events) describes the transition to a server-issued schedule. The three jobs, fees, distances and encounter timings are tuning choices for playtesting.

## 2026-12-12 — Regional fishing and settlement control

The [server issues a daily seed](api.md#daily-fishing-grounds) for all captains in a region and decides who controls each port. A change of fishing grounds does not invalidate a cast already accepted. Personal reputation stays separate from [settlement control](api.md#settlement-control-and-faction-wars). Port ownership can change as a result of faction wars. The offline demo uses a date-based seed and an example control snapshot, with no simulation of a war.

## 2026-12-12 — Live Mediterranean weather and daylight

The [online server](architecture.md#mediterranean-weather-and-daylight) will fetch current weather across the Mediterranean every hour and calculate local time, sunrise and sunset from real-world locations. Each region’s live wind direction and strength will govern sailing there. If a storm hits the Greek coast after dark, captains there should sail through a storm at night while other regions keep their own conditions. The single-player demo keeps its local forecast and 36-minute day.

## 2026-12-12 — Waypoint steering and arrival

Sail and rowing orders keep the pilot on course. Manual steering, Clear and Escape cancel the whole route. Carry sail through intermediate marks. Plan the final approach to stop at the mark, including when sailing to a single waypoint. This supersedes the earlier rule that any manual input overrides the pilot. [Approach model](wind-physics.md#9-tacking-navigation-and-waypoints)

## 2026-12-12 — Factions and port access

Start with Pirates and Merchants. The full game will add more factions and restrict access to certain ports by faction. Keep admission rules with port data so adding a faction does not require rewriting docking logic. The [faction design](game-design.md#factions-and-port-access) leaves the specific restrictions open. Both demo ports currently accept all captains.

## 2026-12-12 — Gameplay demo before the MMO backend

Use the [single-player demo](gameplay-demo.md) to judge the visuals and hands-on gameplay. Review sailing, graphics, weather, land generation and the optional pirate encounter. Build one walkable port at Velastra and test the journey from deck to street and back. Keep the two existing fixed-price markets for gameplay and regression tests. Economy balance, market simulation, the wider world and multiplayer belong to the backend milestones. This supersedes the earlier proposal to test a third market before M0.

Each player has **one private entrepôt across all ports**. A rare item stored in Velastra frees space aboard and can be retrieved in Torre Grigia. Changing ships leaves the store intact. The hold and entrepôt use item icons, counts and stack limits. Explore the harbour in third person with a customisable captain and skeletal animation.

Keep the standalone ocean lab for regression tests. The backend owns movement, inventory, money and progression once online. Local saves carry no rights into the MMO.

### Local implementation notes

Going ashore at either port suspends the helm, sailing simulation, ocean rendering and sea audio. The voyage loads the harbour interface and required WebGL code up front so an open tab can still enter port after a Pages deployment replaces the hashed scripts. The lab builds the scene and loads the [skinned captain](provenance/velastra.md) on arrival. It uses the arrival sky, docked hull, local walking bounds and a third-person camera. Boarding disposes the harbour scene. The voyage record carries the last valid walking position and saved appearance. Restoring a position requires a berth at the same port.

The lab now starts with the optional wind trails off. On a low camera orbit their white strokes could cross the skyline or resemble foam moving with the camera. **Help → Wind lines** restores the assist and remembers the choice. This changes the initial setting described in the [earlier wind decision](#2026-12-08--wind-lines-assist-maintainer-decision). The [wind cues](wind-physics.md) on the sails and sea remain active.

The [inventory prototype](gameplay-demo.md#personal-entrepôt) stores counts per commodity and derives stacks for display. One local transfer updates both stores and delivery progress together. The seven eligible goods, stack sizes and storage capacity are provisional. The online eligibility rules remain open.

The lab keeps the voyage and economy in a single browser record so a cast and its location recover together. A docked ship can change hulls by reloading at its berth after a successful purchase. A local shipyard and optional delivery guide test progression. [Prices and effects](economy.md#local-shipyard) are provisional. Cosmetic hull trim and damped contact motion remain separate from sailing, damage and trading rules. Any future online ownership or combat state would require server authority.

The [demo pirate patrol](pve.md) runs continuously in the existing fixed sailing step. Crossing the marked radius starts a pursuit. The lab authority reads the captain’s course, speed, position, ship and hold, advances the raider and settles consequences. No separate arena, interaction pause or per-frame storage writes are needed. A lightweight helm model lets the pirate lead a moving target, circle, close or withdraw in the open-water patrol. The player ship retains its sailing model, with a brief speed loss after ramming and a reduced speed ceiling on a badly damaged hull. The view renders impacts and tracking independently. Online play would move all simulation and settlement decisions to the server.

Ramming is a consequence of physical contact. The lab authority reuses the sailing model’s waterline capsule test and records a single impact on contact entry. Boarding commits both crews’ odds and a single roll with the encounter revision. The rendered crew, ropes and sound follow simulation time. The [boarding rules](pve.md#boarding) describe the provisional odds and penalties. Local saves are editable and have no authority online.

## 2026-12-10 — One Medium water program through weather and dusk

The water uses a continuous cloud and daylight fade on Medium. Weather and time can change while a voyage is running. Compiling a second program on that path caused stalls and changed the foreground crests abruptly at dusk. Precompiling both versions would still require matching their appearances at the handover. The single program preserves per-pixel spilling crests and near capillary detail. The paired Intel UHD measurements put the paused midday and daytime storm at 13.8 and 15.4 ms p50, respectively. Medium reaches 21.1 ms at storm dusk and 21.1 ms at night, compared with 20.8 and 20.7 ms on the pre-water main branch (13a9b22). On High, the daytime storm and coastal water draw each cost 38% more GPU time at p50. Whole-frame p50 rose by 2.7 ms in the storm and 3.4 ms on the coast. The moving coastal passage reaches 14.4 ms p50 and 16.6 ms p95, including its wake uploads. [Third-pass measurements and moving route](rendering-measurements.md#water-review-third-pass)

Keep the world-space stern lights independent of the wake texture. In the follow-up, Medium costs 17.1 ms at dusk and 17.3 ms at night. The same run measured 21.1 and 21.2 ms on merged main (aa704c8). [Lantern visibility and timings](sea-rendering.md#stern-lantern-visibility)

## 2026-12-09 — Wake pressure and the default water budget

Medium keeps the fitted waterline, the shoreward-moving breaker and depth-dependent absorption. It evaluates sky colour, broad wind packets and haze on the displaced mesh. Under a daylit, heavily overcast sky, a diffuse highlight follows the pressure arm. Low sun, moonlight and lanterns still use a resolved optical slope. The camera can read the smaller spume pores, caustics and rain rings on High. Rain rings fade as the sea begins to break. Medium caps the shared crest spray at 60 quads and the rain at 330. The water still takes one draw and the local wake field uses 576 KiB of GPU texture memory on every preset.

The paused Intel UHD comparison at native 1080p puts Medium at 14.4 ms p50 at midday and 14.2 ms in a 40 kn storm, down from 17.0 and 18.0 ms in the first review. Both p95s round to 16.7 ms. The coastal camera reaches 16.8 ms at p50 on Medium and 22.0 ms on High. The default keeps per-pixel direct highlights and foam detail at the cost of interpolating the broad diffuse lighting.

The straight track and curved track share the shipyard waterline measurements. The near bow slope ends at the stern and the history widens from the same five-percent-of-beam offset. Curvature limits the inner wake to three quarters of its turn radius. Defer hull reflections, geometric bow displacement and airborne storm spindrift until separate captures and hardware profiles justify each of them. [Water audit and measured costs](rendering-measurements.md#water-review-second-pass)

## 2026-12-09 — Water depth, breaking surf and ship wakes

The ocean lab keeps one opaque WebGL 2 water draw. A bounded, timestamped stern history feeds separate surface foam, hull contact, entrained bubbles and pressure-ridge channels. The latter turns reflected light along the widening wake on Medium and High. The same bathymetry used for shoaling sets the optical depth and surf line. High spends additional material work near a visible bed, breaking foam or rain. The hull, wildlife and navigation continue to sample the shared wave surface. No new network messages, persistent state or auxiliary render targets are involved. [Audit, preset costs and verification](rendering-measurements.md#water-review-9-december-2026)

## 2026-12-09 — Scrub, exposed beds and the golden-hour sky

Recover olive-green scrub on the south-facing approaches and keep limestone exposed on steep faces. Retain broad pigment contrast offshore while fine rock relief fades with viewing distance. Keep the golden-hour zenith blue until the sun approaches the horizon. The solar glow and its opposite horizon can warm earlier. Both decisions preserve the established scene lights and the authoritative region. The existing water shader samples `horizon()` for far-sea haze. Accept the measured dusk warmth at sea to keep the horizon continuous. The coordinated sea and sky review will decide full dusk reflection parity through `AOS_SKY_AIR`.

From the ship, spend the 30 detailed olive slots on the nearest qualifying crowns within 305 m on Medium and 340 m on High. The two ports and the back of the beach have authored grove centres within those sightlines.

[Material calibration and measurements](provenance/world.md#third-review--scrub-bedding-and-the-golden-hour-sky)

## 2026-12-09 — Preserve ship lighting on the island approach

Restore the established solar and hemispheric light curves for the whole scene. Tune the limestone, scrub and wet sand in the terrain material. Land, ship and water use the existing scene fog. Direct ridge occlusion follows daylight and the blended clear-sky fraction. Put the available olive triangles into the nearest crowns and derive their ground contact from the visible instances. Medium and High animate foliage when motion is enabled.

A coordinated sea and sky review will decide filmic tone mapping and grading. The scenery revision also defers cliff overhangs and rock kits, real directional shadows, emissive night windows, a new cumulus atlas and ground clutter.

[Revised terrain, assets, lighting and costs](provenance/world.md#review-revision--limestone-grove-selection-and-atmospheric-light)

## 2026-12-09 — Light and vegetation on the island approach

Keep the coast on the shared heightfield. Cliff bedding, wet sand, canopy shade and haze can change the appearance of a face down to the waterline without moving its vertices or the harbour obstructions. Use the existing environment direction and fog colour for ridge shadows and aerial perspective. Keep the sky and sea on their shared celestial directions and cloud density. Medium adds material relief and clustered olives, High adds finer pigment and cloud-edge lighting, and Low skips the additional tree batches and ridge lookups. Defer cascaded shadow maps and displaced cliffs pending a hardware profile and a geometry envelope at the coast.

[Ranked audit, source assets and rendering costs](provenance/world.md#island-material-and-lighting-review-december-2026)

## 2026-12-09 — Sweeps, anchoring room and mooring alongside

The port playtest triggered the earlier decision to revisit sweeps. **Row (O)** puts out the sweeps and the same order ships them. The crew can row with any sail plan. They can pull a hull through the eye of the wind with canvas still set, then let the sails take over on a reach. The faster of the sail and sweep targets drives the hull. Empty-hull sweep defaults are 2.92 kn for the coaster, 2.33 kn for the brig and 1.85 kn for the trader. Load, shallow water, acceleration and voyage scale apply as usual. The crew can help turn from the first stroke. Dropping anchor or taking a berth ships the sweeps.

The sweeps rest fore-and-aft on paired timber chocks along the gangways. Running them out takes 5 seconds and shipping them takes 4.5 seconds. The fixed sailing tick carries the phase and the fraction deployed. A repeated order keeps progress, and a reversed order starts from the same fraction. Sweep thrust and the extra turning authority build from the first catch, at 72% deployment, to full pull. Taking a berth or anchoring suspends sweep propulsion immediately while the deck watch finishes shipping. The PHP replay uses the same voyage settings.

The watch takes the grips, lifts the feathered blades over the gunwale, slides the looms out and lowers the blades to the local water surface. The hands start in succession and settle into a common beat over two strokes. Reduced motion spreads the lift and turn over more of the manoeuvre and slows the strokes. Navigation and order timing use the same fixed clock for every player.

The old Velastra berth had 7.48 m of keel clearance on the empty brig's first eastbound tick. At the old chart mark, the brig at 219° with a 14 kn wind from 247.5° had 8.34 m of clearance and stayed at 0 kn for ten seconds. Full port helm brought it to 205.7° and 0.57 kn in that time. A wind from exactly 260° gave a 41° wind angle and 1.31 kn on the same straight course. The brig's no-go half-angle is 36°.

Docking used to leave a dropped anchor active. Its swing could push the hull against a jetty, whose collision height counted as ground. Thirty seconds after anchoring and docking in the 260° wind, the brig reported aground at both ports with **7.41 m** clearance at Velastra and **7.48 m** at Torre Grigia. An accepted dock now secures the ship at the surveyed berth with furled sails and the anchor aboard. Reload restores that berth. Undock releases the lines at rest. A quay can block a turn or forward motion while the keel remains clear.

The new chart marks lie 100.3 m from the nearest pier face at Velastra and Torre Grigia. A drop uses the bow position and requires room around it for the full cable excursion plus half the hull length (75 m for the brig). At the berth the HUD directs the captain to the charted anchorage. In the two-minute browser replay, the brig dropped at each mark on heading 260°, with a 14 kn wind shifting from 260° to 90° at one minute. The minimum reported keel clearances were 16.73 m at Velastra and 19.98 m at Torre Grigia. After casting off and rowing for nine seconds straight and ten seconds at starboard helm, she made 2.12 and 2.26 kn respectively.

## 2026-12-09 — Lab test of buying, selling and fishing

After a playtest of the public demo the maintainer asked for "2 test settlements that we can buy and sell and also fishing". The lab now has a test of that loop. It is lab-only: the persistent economy comes with the backend, and the [economy design](economy.md) stands unchanged. The lab test has no stock, price impact, projection over time, quotes with expiry, ledger, idempotency keys or PHP parity.

- **Settlements.** Velastra, a fishing village in Cala Velastra, and Torre Grigia, a salt and grain outpost on Sorella Grigia. Positions, quays, anchorages and docking radii are in [`settlements.json`](../shared/data/economy/settlements.json), which the harbour buildings also read.
- **Fixed prices.** Each settlement has an integer buy and sell price per commodity, in [`lab-trade.json`](../shared/data/economy/lab-trade.json). The sell price is below the buy price everywhere, so selling straight back in the same port always loses. Each port's exports sell at a profit in the other port. The seven [commodities](../shared/data/economy/commodities.json) each have a unit mass. A captain starts with 300 silver, held as 30,000 minor units (soldi).
- **Docking.** A ship may dock inside a settlement's radius at under 1 kn, or once its anchor holds there. Trading requires being docked. The captain casts off with Undock. The hold capacity is the hull's cargo capacity, and the cargo's mass sets the sailing load fraction. The default start is therefore an empty hold; `?load=` and `setLoad` remain manual overrides.
- **Fishing.** These lab defaults leave [wildlife §12](wildlife.md#12-open-questions-for-the-maintainer) open for the real game:
  - **Cast and haul.** Casting needs the ship inside a charted ground, under 1 kn or anchored. The nets can be hauled after 60 s of game time, and the catch stops growing at 120 s. Making way or leaving the ground fouls the nets, and the catch is lost.
  - **Catch.** Rate × seconds × 1.5 during a feeding bout × a deterministic variation of 0.8–1.2, hashed from (ground, character, cast). The catch is capped by hold space. A cast is settled once.
  - **Feeding bout.** A bout is a scheduled bluefin-tuna event at the ground in the shared wildlife schedule.
  - **Grounds and gear.** The two grounds, Banco dei Tonni (shoal) and Secca dei Franti (reef), are charted from the start ([`fishing-grounds.json`](../shared/data/economy/fishing-grounds.json)). Every ship carries basic gear.
  - **Limits.** Each ground has a 300 s cooldown per captain after a haul. There is no shared stock, regeneration, abundance band or spoilage.
- **Lab authority.** The rules are pure TypeScript in `@aos/trade-lab`. An in-browser lab authority holds the purse, hold, dock and nets. It reads position, speed, anchor and time from the lab simulation, never from the HUD. It saves to the localStorage key `aos.tradeLab.v1`, rejects a tampered save, and offers **Reset lab save** in Help. The demo has no backend, so nothing here is trusted. The backend replaces the authority.

The net renderer reads cast progress and the settled catch. The authority retains its last cast outcome in memory so the crew can finish hauling or clear fouled nets after the save has settled. The save contains a live cast. The [December 12 review](gameplay-demo.md#reloading-at-sea-or-during-a-cast) found that restoring at spawn immediately fouls it. Replaying a visual never settles a second catch. Gear uses the ship's rail stations, shared wave sampler and simulation clock. [Visual construction](provenance/ships.md#fishing-net)

[Rules, tests and journeys](economy.md#lab-test-fixed-prices-and-fishing)

## 2026-12-09 — The tuna boil is drawn, and only where it is true

The Banco dei Tonni's feeding bout now shows on the water: churned foam, tuna leaping and slashing, shearwaters and gulls wheeling and plunging. It is cosmetic and client-side.

- **One schedule.** The app draws a fishing-cue species only inside a ground that lists it, while the catch's own `feedingBout` query says yes. Scheduled tuna elsewhere are not drawn. The lab has no abundance band.
- **Foam through the wake mask.** `OceanSystem.setChurn` stamps the patch into the texture the water shader already samples for wakes. No new mesh, draw call or shader input; the patch is limited to the mask's 720 m window.
- **Stateless motion.** Fish and birds are pure functions of the event key and the clock. Splashes are derived from the pose, so they spend no wave samples.
- **Procedural tuna first.** A 2 m bluefin built in TypeScript, as the other species were before their Blender models. Splash audio waits for a licensed recording.

[Design](wildlife.md#98-the-tuna-boil)

## 2026-12-09 — The tuna boil is heard, by the same gate as it is seen

The maintainer asked for the splash sound the boil was waiting on. It has a churning loop, splashes for single fish and more frequent gulls.

- **Heard only while drawn.** The sound reads the boil slots motion posed in the last frame, not the schedule. No boil drawn, no sound: the honest-cue rule holds for the ear as for the eye.
- **Splashes follow the fish.** Each is the fall of a drawn fish, reported by motion and played through a gate that limits the rate. A random scheduler was rejected: it would splash with no fish in the air.
- **Stand-in recordings.** No CC0 or CC BY recording of tuna feeding at sea was found. The churn is hand-thrashed water and the splashes are freshwater fish, all CC0, and the provenance says so.
- **Levels are not yet judged by ear.** Range (750 m), curve and trims are tuning defaults chosen from loudness figures.

[Design](wildlife.md#98-the-tuna-boil) · [Provenance](provenance/audio.md#tuna-boil)

## 2026-12-09 — Fishing grounds show their fish at all times

The maintainer asked that fishing spots have visible fish in the water. Both lab grounds now do: tuna shadows cruising under the Banco dei Tonni, reef-fish schools milling over the Secca dei Franti.

- **Scenery, not state.** The fish are pure functions of the ground's id and UTC. They do not read the catch, the nets or the schedule, and nothing reads them. The tuna boil stays the only honest cue of a feeding bout; during one the pods close in under it.
- **Only on the ground.** Nothing is drawn outside the charted circle, so seeing fish means the ship is on the ground.
- **One draw, no texture, no sample of its own.** A pooled mesh of flat quads with the shapes drawn in the shader, inside what the scheduled wildlife leaves of `WILDLIFE_BUDGETS`. A fish drawn into the water shader itself was rejected: the wake mask is 3.75 m a pixel, too coarse for a fish, and a per-fragment loop over fish would cost the whole sea.
- **Flat quads with a depth allowance.** Reusing the ocean's wave function in a second shader would bind the layer to every uniform of the water shader. The quads take the sea's height at their pod and a depth bias instead.

[Design](wildlife.md#99-fish-on-the-fishing-grounds)

## 2026-12-09 — The ship's birds fly; they are not carried

Play-test report: gulls crossing astern seemed to follow the boat sideways. The local flock was placed on a circle round the ship facing the tangent, so under way it moved at the ship's world speed (log speed × the voyage scale of 4.3) with its body across that motion. The flying fish had the same fault.

- **A bird is a small flight model.** Place, heading and airspeed, stepped each frame; position only ever moves along the heading. Heading, bank and pitch cannot disagree with the path. This costs the company its statelessness, which it did not need: it is local, unscheduled and not shared between clients.
- **Airspeed is capped in data** (`shared/data/wildlife/flight.json`): 15 m/s for the gull, 16 m/s for the shearwater. A ship faster than that through the world leaves them astern; they are dropped past 350 m and return from 300 m astern when she slows. With the voyage scale that is any log speed above about 6.8 kn, so at cruise the company is usually absent. That is honest to the scale. The maintainer confirmed it on 2026-12-09: the ship may outrun the gulls, so the cap stays at a realistic airspeed and is not scaled with the voyage scale.
- **Slow ships get a world-anchored wheel**, not an orbit of the hull.
- **Flying fish bursts are anchored where they start** and each fish glides its own straight line.

[Design](wildlife.md#910-the-ships-company-of-birds-and-flying-fish)

## 2026-12-09 — Coastal anchoring

Give the captain one helm action to drop or weigh anchor. A 40 m cable makes anchoring available near the coast. Dropping furls the sails and cancels waypoint steering. The hull takes several seconds to lose way, then rides head to wind within two ship lengths of the drop point. Weighing takes four seconds. The captain can set sail again once the anchor is aboard. [Anchor rules and trials](ship-physics.md#anchoring)

## 2026-12-09 — Voyage time scale after the second public playtest

The maintainer found map exploration too slow. At full sail the opening trip to Cala Velastra took about six minutes. Aim for 60–90 seconds to the near shore, about 20–25 m/s over the chart on a Force 4–5 broad reach and 6–8 seconds for a quarter turn at cruise. Show the hull’s sailing speed in nautical knots. Apply the same 4.3× straight-line voyage scale to player and traffic, easing it back in a hard turn so the ship can still round a headland. Keep the 30 Hz movement clock and allow at least ten seconds of shoal warning on the opening approach. For the shorter passages, bring the clear-water tack dwell to about 14 seconds and the full-helm recovery from irons to 21–31 seconds. [Voyage measurements](ship-physics.md#voyage-time-scale)

## 2026-12-09 — Helm response after the first public playtest

The maintainer found the brig too slow and sluggish. Prioritise a helm that responds within the first few seconds of play. With full sail and half cargo, aim for 9–12 kn on a Force 4–5 broad reach, 80% of cruising speed in 6–10 s, and a 90° turn under full rudder in 8–12 s at cruising speed. Running should be fast, and a close-hauled leg should cost speed. A furled ship should carry enough way to finish a manoeuvre. Preserve low-speed steerage, the slower laden turn, the coaster’s agility and the three-master’s advantage on a reach.

Player and traffic use the same hull definitions and 30 Hz movement step. The first view puts the camera closer to the water so a captain can judge speed from the wake and the sea alongside. These are playtest defaults. [Stepped handling trials](ship-physics.md#public-playtest-handling-trials)

## 2026-12-09 — Public playable demo on GitHub Pages

Publish the ocean laboratory as a playable demo at <https://starbugstone.github.io/age-of-sail-mmo/>. The workflow `.github/workflows/pages.yml` builds it on every push to `main` and deploys it. The lab is static and client-side, with no backend, API, secrets or server-side state, so nothing in it is authoritative. Its URL and console test hooks are fine to expose. Pages is free for this public repository, so this adds no paid service. Since 2026-12-13 Pages publishes `npm run build:demo`; `npm run build` is the online game for the host, and the workflow checks that the published page is the demo and contains no API client.

Everything the demo ships is original, CC0, or CC BY with attribution. That covers the ships, world, wildlife models, atlas and the sounds listed in [audio provenance](provenance/audio.md). The two CC BY anchor sounds are credited in the lab's Sound credits dialog. Licensing of the code is still undecided; the demo grants no reuse rights. The game's own hosting stays the o2switch pull deployment below.

## 2026-12-08 — Close wildlife seen from the deck

Use a distinct close mesh for wildlife within 60 m of the camera on High, and for birds and swimmers within 60 m on Medium. Low uses the existing distance levels. Each species uses one thin-instance draw per retained mesh level and shares the same painted albedo. The draw planner still budgets 6, 12 and 20 calls on Low, Medium and High, including effects.

| Close mesh                                                   | Triangle ceiling per animal |
| ------------------------------------------------------------ | --------------------------: |
| Yellow-legged gull, Mediterranean shag, Scopoli’s shearwater |                       1,500 |
| Grey heron                                                   |                       2,000 |
| Bottlenose dolphin, monk seal, goat                          |                       3,000 |
| Fin whale                                                    |                       8,000 |

The close tier spends triangles on the parts that change the silhouette from deck level, including primary feathers, flukes, hooves and horns. Beyond the near band the procedural full and simplified meshes keep their existing costs. The renderer can also derive its distant cards from the close model. The first eight exports use 1,416–6,368 triangles each. Their actual counts and the High-preset GPU measurement are in the [wildlife asset record](provenance/wildlife.md#close-model-cost).

## 2026-12-08 — Wind-lines assist (maintainer decision)

| Topic             | Decision                                                                                                                                              | Consequence                                                                                                                                                                                                                               |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Wind-lines assist | Replace the chart-hatch arrows with original painterly wind trails above the sea. This supersedes the panel's ban on stylised streaks for the assist. | On during the first voyage until dismissed. Reduced motion uses still strokes. The three-second direction-reading trial runs with the HUD and assist off, then with both on. See the [wind-trail design](art-and-sailing.md#wind-trails). |

## 2026-12-08 — Wildlife and points of interest (delegated to Opus)

The maintainer delegated these to one agent (Opus). Design, rationale and rejected alternatives: [wildlife](wildlife.md). All numbers are tuning defaults. The maintainer may overturn any row; open questions are listed in the design's §12.

| Topic                | Decision                                                                                                                                                                                                                                                                                                        | Consequence                                                                                                                                                          |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Roster               | About twenty plausible Mediterranean species in five habitats: open sea, coast and shallows, reef, harbour, land near the shore. A small night set; no birds in a storm.                                                                                                                                        | Draft data in `shared/data/wildlife/`. Content grows one species at a time after the ocean and ship look is approved.                                                |
| Who sees what        | Occasional and rare groups (dolphins, whales, the monk seal) come from a shared deterministic schedule, so every client sees the same species, place, start and track. Ambient life and ship-relative flourishes (bow-riding, gulls trailing your ship) are client-side.                                        | Captains talking about a pod see the same pod. No server entities, polling or database work for animals.                                                             |
| Schedule key         | Region, wildlife revision, seed, layer, 1 km cell or site or 8 km zone, and UTC window, hashed like gusts. Not the weather revision. Conditions are read from the snapshot in effect at the event's start; a later revision can end an event early but never starts one mid-window.                             | A weather change does not reshuffle the sea. Pure function; replayable; ready for a PHP port.                                                                        |
| Habitat data         | Baked to whole-number JSON from the region tiles (habitat per cell, anchors, lane checks), plus authored sites and lanes.                                                                                                                                                                                       | PHP and TypeScript read the same integers and never classify floating-point terrain.                                                                                 |
| Rarity and cooldowns | Common (always present when conditions allow), occasional (2–4 an hour of sailing), rare (0.3–0.8 an hour, never two within 20 minutes). One event per cell per window; species cooldown of two windows; one zone event per 30 minutes. Notices are rate-limited per client; scheduled groups are never hidden. | Checked by a deterministic rate harness before any art.                                                                                                              |
| Noticing             | Sight, positional sound and an optional log line with the bearing in words and degrees. The camera never moves for wildlife. Live groups never appear on the chart or minimap.                                                                                                                                  | No radar for farming; accessible without sound or colour.                                                                                                            |
| What counts          | Cosmetic in the lab and alpha. Later, a captain's journal of first sightings: claims folded into sync, verified by the server against its own schedule and the accepted trajectory, idempotent per character and event. No gold, XP or items.                                                                   | Server-authoritative when it exists; nothing to farm.                                                                                                                |
| Sharks and harm      | Sharks are ambient points of interest only, never a hazard. Wildlife never creates or alters a PvE encounter, never collides with ships, and cannot be hunted or harmed.                                                                                                                                        | Consistent with [PvE](pve.md); no PvP and no co-op requirement.                                                                                                      |
| Fishing (later)      | Grounds are region data. Their cues come from the same schedule, gated by a server-published abundance band. Stock is a server row advanced by elapsed time; cast and haul are atomic, idempotent commands; fish are ledgered commodities with integer prices.                                                  | Pointers in [economy](economy.md#fish-and-fishing-later), [game design](game-design.md) and [roadmap](roadmap.md). Built after the M3 economy and a separate review. |
| Packages             | `@aos/wildlife` holds the pure schedule (no Babylon or DOM). `@aos/wildlife-view` holds the rendering. The app composes them through `contracts/src/wildlife.ts`, which lint keeps portable.                                                                                                                    | Matches the existing package boundaries.                                                                                                                             |
| Rendering            | Thin instances per species and LOD, procedural vertex animation, impostors at range, and per-preset caps (40/120/240 animals, 6/12/20 draw calls). Swimmers and skimming birds follow `heightAt` per group. Reduced motion removes breaches and close flocks.                                                   | Budgets are to be validated by profiling on the reference machines.                                                                                                  |

## 2026-12-07 — Wind, gusts, recovery and player contact (delegated panel)

The maintainer delegated these to a panel of three agents (Fable, Astra, Opus). Each voted independently and the majority decided. Two earlier independent reviews (Gemini Neon, Opus) had already agreed the baseline: no forward push inside the no-go zone. The maintainer may overturn any row.

| Topic                                | Decision (vote)                                                                                                                                                                                                                                                                                                                            | Consequence                                                                                                                        |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| Player vs player ships | The 7 December pass-through decision (3–0) is superseded for the playable Mediterranean. [Live helm plans](movement-sync.md#ship-contact) can stop at an approaching hull. | Only the approaching ship loses way. No damage, ramming impulse or permanent blocking. Shared berths and departures remain protected. |
| Push into the wind                   | Never. A gust multiplies a zero polar inside the no-go zone (unanimous, both reviews).                                                                                                                                                                                                                                                     | [Wind physics](wind-physics.md) §4 and the first row of §13 stand.                                                                 |
| Recovery from irons                  | Smooth, blended rudder-authority floor peaking at about 0.22 when the true wind angle is inside the no-go sector and speed is low. Target 35–50 s to bear away, empty and laden (3–0). Turning only, never propulsion.                                                                                                                     | Replaces the 3.5–5 minute stall. Tuning default, measured in tests.                                                                |
| Getting into port against a headwind | Neither sweeps nor towing until docking playtests show a need (3–0). Each port must be reachable on tacks within its approach radius, checked as a data test once ports exist.                                                                                                                                                             | No new propulsion path.                                                                                                            |
| Gameplay gusts                       | Built now as a pure, deterministic `effectiveWind(snapshot, serverUtcSec)`, enabled for gameplay only behind a lab flag that is off by default (3–0). Cosmetic layers (cloth, flags, audio, cat's-paws) read the same schedule. The MMO keeps gameplay gusts off until PHP parity fixtures pass.                                           | One gust schedule for visuals and physics.                                                                                         |
| Gust shape                           | Speed only, ×0.85–1.15 (the schedule never exceeds 1.15; 1.2 is only the upper limit of the lab's capture override), 35–70 s plateaus plus ramps, mean 1.0 over every 10-minute block, uniform across the region (coastal shelter is visual only). Direction shifts (±5–8° over 3–6 min) wait until the tack planner is proven.            | From the two reviews; not contested by the panel.                                                                                  |
| Gusts crossing 12 m/s in `rough`     | Allowed, briefly (2–1). The gale/reef HUD cue uses hysteresis: show above 12.5 m/s, clear below 11.5 m/s.                                                                                                                                                                                                                                  | The cue follows mean wind in cosmetic mode and effective wind in gameplay mode, matching the wind used for the §6 efficiency loss. |
| Schedule vs revisions                | Gusts are a schedule inside a weather revision, keyed by region, revision, seed and UTC; never a revision per gust (3–0).                                                                                                                                                                                                                  | No extra polling, writes or segment splits.                                                                                        |
| Attentive helm vs autopilot          | At most 3% faster passage for attentive helming (2–1), enforced by a deterministic fixture that also checks gusts against steady wind.                                                                                                                                                                                                     | Skill is rewarded through routing, docking and hazards rather than babysitting.                                                    |
| Alternating auto-tack                | On by default for traders; any manual input overrides immediately (3–0). Hold each tack for at least about 60 s and until speed recovers to 80% of target, with a maximum dwell. Hazard and clearance checks override the hold: tack early while there is room, or report the waypoint unreachable. Gust ramps never reset its hysteresis. | Implements the [wind physics](wind-physics.md) §9 planner.                                                                         |
| Wind-lines assist                    | Chart-hatch wind lines, on during the first voyage until dismissed, then off; static under reduced motion (3–0).                                                                                                                                                                                                                           | The 3-second wind-direction test runs with the HUD and the assist off.                                                             |
| Cat's-paws under reduced motion      | Near-static and faded (2–1). The gust state is also shown as text or an icon in the HUD.                                                                                                                                                                                                                                                   | The 3-second test must also pass with reduced motion on.                                                                           |
| Wind visuals                         | Cat's-paws and wind-aligned spume texture (Beaufort ≥6) on every preset. Airborne spray, rain slant and port smoke from Medium; windrows and shore foliage sway on High. No dust or leaves at sea, and no stylised camera-following streaks. Airborne spray is cut under reduced motion. Diagnostics show true and apparent wind.          | From the two reviews; not contested by the panel. Status labels ("In irons", "Luffing", gale) must not flicker with gusts.         |

## 2026-12-07 — Start-up choices

| Topic                               | Decision                                                                                                                                                                                                                                                                                                                                                              | Consequence                                                                                                                                                                     |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Priority                            | Build the M0A ocean laboratory first. Backend scaffolding waits until the look, sailing feel and physics are approved.                                                                                                                                                                                                                                                | Superseded on 2026-12-13: `backend/` now holds accounts and the admin panel. The lab still runs without it (`make lab`).                                                        |
| Accounts at M0                      | Guest access only. Real accounts come later.                                                                                                                                                                                                                                                                                                                          | Superseded on 2026-12-13 by [email accounts](#2026-12-13--accounts-admin-panel-and-deployment).                                                                                 |
| Licence                             | Not chosen yet.                                                                                                                                                                                                                                                                                                                                                       | Add no `LICENSE` file. Do not accept outside contributions or import assets whose terms depend on our licence.                                                                  |
| Large assets                        | Plain git for now, no Git LFS.                                                                                                                                                                                                                                                                                                                                        | Keep committed binaries small: compressed textures, optimised GLB, short audio loops. Revisit if the repository grows uncomfortably.                                            |
| Reference hardware                  | The Windows machines available here: this workstation (Windows host of the WSL2 environment) and the Windows PC on the LAN ("ordi-nat"), using the browsers installed on them.                                                                                                                                                                                        | Record CPU, GPU, browser version and resolution with every M0A profile. Exact specifications still to be filled in.                                                             |
| Deployment                          | Reuse the o2switch auto-deploy pattern from [Starbugstone/test-auto-deploy](https://github.com/Starbugstone/test-auto-deploy): GitHub CI validates a commit, the hosting account polls by cron, fetches that commit, builds it and switches the live version, keeping two previous versions for rollback.                                                             | No SSH from GitHub runners. Added on 2026-12-13: [deployment runbook](deployment.md).                                                                                           |
| Local environment                   | Docker Compose in [`.docker/`](../.docker/README.md): Apache/PHP 8.5 (8.3 since 2026-12-13), MariaDB 10.6, Node 24 Vite servers, optional Adminer, Mailpit and Playwright.                                                                                                                                                                                            | `make help` lists the commands.                                                                                                                                                 |
| Lint and quality gates (2026-12-07) | ESLint 10 flat config with typescript-eslint 8.75 type-aware rules (supports TypeScript 6.0) and eslint-plugin-vue; Prettier 3.10.2 pinned; package boundaries and Babylon deep imports enforced as lint rules; GitHub Actions CI runs lint, format check, typecheck, Vitest, build and the Playwright smoke test on pushes and pull requests to `main`. No git hook. | Run `make check` before every push. Rules and commands in [code quality gates](quality.md). PHPStan and PHP-CS-Fixer joined CI with the backend on 2026-12-13; Deptrac has not. |

## 2026-12-13 · One geographic sailing scene

Use [the Mediterranean](mediterranean.md) for all game builds, movement, presence and administration. Keep the two-island prototype as an isolated regression fixture. Never convert its local wallet or position into an online voyage. The browser shifts its rendering origin around the ship while physics and server plans retain absolute metres. A bounded rolling mesh avoids loading a detailed seabed for the whole basin. Local elevation, quays and scenery can change independently of the server land polygons.

## 2026-12-19 · Practice at sea

The [gun deck and Kraken fight](armament.md#gunnery-practice) and [sighting](provenance/kraken.md) share the Mediterranean renderer. A new tab gives each exercise its own brig and clock. The account gate still applies on the online build. Practice uses memory only and needs no movement lease, guest berth, ledger entry, saved score or network tick. It reuses the fitted hardpoints, gun catalogue and sailing model.

A Kraken attack commits to a place in the water. Steering, rowing and trimming sail can carry the brig out of the attack or out of the entire hunting ground. The creature picks a new position only while submerged. A seeded simulation controls damage, timing and outcomes locally. The rig, spray and sound follow it. Camera position and frame rate have no bearing on whether a shot lands. All damage, expenditure and the example prize disappear on restart. A persistent shared fight still requires [server resolution and replay-safe settlement](pve.md#request-driven-encounter-simulation).

## 2026-12-20 · A shared Kraken hunt at sea

The [timed encounter](pve.md#online-kraken-hunt) uses signed-in ships and their accepted movement plans. The server commits each attack and settles every due impact, withdrawal and shot on requests. Only fighting captains poll at one second in the existing loop. The other ships keep their ordinary cadence. The initial eight-seat playtest default is tunable up to twelve, pending approved hosting measurements. The separate practice tab stays local.

The equal, rounded-up split includes sunk crews and excludes withdrawals. The first shot needing fresh ammunition atomically opens real powder and round shot. Unused open charges expire. Resistance increases with the high-water count of firing ships to preserve multiple passes for larger crews. Prize size scales with the final eligible crew count. [Local trials and operating limits](pve.md#load-and-gameplay-gates) guide tuning. A unique settlement per window and actor allows one victory, with fresh attempts by new captains after a defeat, desertion or expired fight.

## 2026-12-22 · Regional towns, one skyline per home port

The maintainer asked for small towns that may look generic, great ports that are unique, and a regional look throughout. A building tradition chosen from country and position now shapes every town, and the 32 home ports list their own monuments, heights, walls and colours as data in their profiles. We chose data and shared generic shapes over 32 hand-made city models: a city costs a few lines, uses the existing batches and stays inside the vertex budget. The cost is accuracy. Buildings are recognisable by their towers, domes and place, not surveyed, and some are later than the period. Hills raised for castles and temples change the drawn terrain only. See [regional towns and city skylines](mediterranean.md#regional-towns-and-city-skylines).

## 2026-12-22 · Surf is drawn, not simulated

The maintainer asked for shores with real waves and a bow that throws a splash. Crests follow the charted depth and one shared clock, with no solver, extra pass or network state. The cost is accuracy: waves always arrive square to the shore, whatever the swell direction, and the drawn breakers do not rock a ship at anchor. Keeping them out of the sampler means [server movement](movement-sync.md) and grounding are untouched. High works the surf out per pixel. Medium and Low take it from the mesh, because each extra term in the water shader costs integrated graphics over the whole view. The maintainer then accepted a few lost frames for a stunning coast, so both also get the torn foam and turquoise water of High, and Low gets the bow splash and the bursts on rock. See [surf](sea-rendering.md#surf).

## 2026-12-23 · The sky is baked while you sail, and the film look lives in each shader

The old sky was one picture of clouds for every hour and place. We wanted volumetric clouds that change with weather, clock and position at no extra frame time. Ray marching per pixel was far over the budget, and a set of finished sky pictures would repeat and cost megabytes. The browser therefore paints its own panorama off screen, one strip a frame, from 222 kB of noise, and the three old cloud images are gone. The cost is that the clouds change shape every twenty seconds or so, not every frame. Position, kind of sky and lightning come from the shared clock and the chart, so captains agree without any network traffic.

Tone mapping is a function at the end of each shader, not a post-processing pass. A pass would treat every material alike with no edits, but a phone GPU then has to store and read back the full picture. The cost is that each new custom shader has to call [`filmGrade()`](sea-rendering.md#film-grade) itself.

## 2026-12-23 · One design language, from one stylesheet

The interface had grown one screen at a time, each with its own panel, gold and button. Every screen except the inside of the chart now takes [one look](navigation-and-hud.md#the-look): lacquered wood, brass and aged paper, as in the concept art. We chose plain CSS tokens and zero-specificity classes over a component library. A screen keeps its markup, accessible names and layout and only changes its class, so the change could cover the whole game at once. The cost is that nothing forces a new screen to use it. Two open fonts and four small pictures are served from our own host. Frames and icons are drawn in CSS and SVG. The plate says what the crew is doing and does not show a number, because no rule in the game counts sailors yet.

## 2026-12-23 · Rig shade is projected, and lamps belong to the ship

The maintainer asked for richer ships at the same frame rate. A shadow map for Medium would redraw the ship's 37,000 triangles every frame. We draw 15 flat sail, mast and shroud outlines along the sun into a small texture instead, and the ship's shaders look it up. A first version tested every outline in the pixel shader and cost 4.5 to 6 ms on the Intel GPU. The cost is accuracy: a sail throws the shade of its outline, not of its folds, and hull, crew and cargo throw none. We also dropped the player's two scene point lights for lamps inside the ship shaders. Every ship now lights her deck the same way, and no other material pays for the lights. Lamps do not light the sea or other ships.

NPC variety comes from two extra rigs on existing hulls and from uniforms. New hulls would need their own sailing and collision data on the server.

## 2026-12-23 · Feel is drawn, orders are carried out

The maintainer asked for fluid play with little latency. Two choices follow. First, the answer to the helm, the sails and a gust is drawn from the captain's order on the same frame, beside the movement model and never inside it, so it is identical alone and online and cannot change where a ship goes. Gusts are therefore a picture and a sound: the wind reading and boat speed stay steady. Second, one-tap orders such as **Stop and dock** run the ordinary commands in turn on the client. We preferred that to looser docking and fishing rules, which would have needed the server and changed the balance. See [orders in one tap](navigation-and-hud.md#orders-in-one-tap) and [how the view answers the hand](navigation-and-hud.md#how-the-view-answers-the-hand).

## 2026-12-23 · Windows are painted, crowds are one draw

The maintainer asked for three times the richness in the towns at the same frame rate. Window geometry could not give it: a town already used its vertex budget. A wall now names a picture in its spare vertex byte and one array texture holds all the fronts, so shutters, balconies, washing and lamplight cost no triangles. Figures, boats and birds share one draw call and move in the vertex shader, as do lamps and smoke. The cost is a 0.76 MB download, up to 22 MB of texture memory on Medium and High and 6 MB on Low, and windows without depth when seen from a few metres. We accepted turning lighthouse beams although they came later than the period. See [painted fronts and living quays](mediterranean.md#painted-fronts-and-living-quays).

## 2026-12-23 · The wild coast is carved and painted, not surveyed

The maintainer asked for coasts worth sailing along at the same frame rate. The terrain worker now carves gullies, rock beds and sea cliffs into the smooth survey and stands crags, woods, hamlets and ruins on it, all from chart metres and a table of regional characters. We chose drawn detail over a finer elevation set because 90 m posts are the best free data for the whole basin and a finer one would cost far more download. A baked relief atlas carries the far hills, so richness costs one lookup a pixel instead of more triangles or noise in the shader. The price is worker time when a tile builds, which is why the atlas follows its tile in a second message. The [waterline, depths and server terrain](mediterranean.md#geography-and-provenance) are untouched: what a ship can hit is still exactly what the chart shows.

## 2026-12-23 · One town, seen from the sea and on foot

The walk used to have its own plainer town. It now draws the same crowd, boats, lights and port scenes as the sea view, from the same functions and shaders, and adds only what needs a close look. Docking shows the last picture of the sea until the quay is ready, in place of a dark veil, because a held picture hides the build as well and gives the eye somewhere to be.

## 2026-12-23 · The helm first, everything else behind it

One script held the whole game, so a player waited for the chart, the market and every town before the first screen. The start is now [split by what it needs first](client.md#loading), and the rest follows in idle time once the helm is ready. We chose a few named files over many small ones: a browser fetches them side by side, a returning player keeps the engine and the charts across releases, and a tab left open across a release already holds what it needs to dock. Models are gzipped in the build instead of by the host, because GitHub Pages and the shared host both send `.glb` files as they are. We left out a service worker. It would save the same downloads as the cache headers and could keep a player on an old release.

When neither a softer picture nor a simpler preset lets a machine keep up, automatic graphics [hold an even 30 frames a second](client.md#frame-pacing). The cost is that a machine able to reach 45 shows 30. The maintainer asked for motion that looks fluid, and an uneven rate shows as judder in every swell. The pace is only held where the display can show it: a 40 to 50 Hz display has no even step near 30, so there the machine keeps its own rate.

## 2026-12-23 · The chart is engraved in code

The maintainer asked for "the actual map", stunning and fluid. A painted picture of the sea would blur on the way in and cost megabytes, so a worker engraves each view from the coast, relief and depths the game already ships: no new download, and the ink stays fine at every scale. We chose whole sheets with a margin over map tiles. Lines at exactly the screen's scale look cut rather than resampled, and a coarse sheet of the whole sea underneath covers the one weakness, a pan faster than the worker.

## 2026-12-23 · Harbours mirror the frame already drawn

The maintainer asked for harbours that calm as you approach and mirror the town, without a slower frame. A second drawing of the coast gave High a dim, coarse reflection and was out of reach for Medium and Low. Copying the frame once and reading it along the reflected ray costs one copy and three texture reads where the water is still. High uses it. It works on Medium and Low too, but the water as a whole was over its frame budget on integrated graphics, so it is switched off there. The cost is accuracy: only what is on screen can be mirrored, and ships between the player and the shore are mirrored too far away. The shelter that calms the water is shared by the drawn waves and the hulls that ride them, and by nothing the server or the sailing model reads.

## 2026-12-23 · One light on everything white

A dozen pieces of the picture were made separately, and each had its own idea of white: gun smoke stayed white in a storm and foam stayed bright on a moonless night. Foam, spray, smoke and splashes now share [one colour](sea-rendering.md#one-light-on-everything-white), worked out once a frame from the sun, the sky, the cloud and the moon. We chose that over a pass that corrects the finished frame, which would cost time on every machine and could not tell foam from a sail. The cost is a rule for new effects: anything white takes this colour and not a brightness of its own.

## 2026-12-23 · Two Kraken are always at sea

The first schedule opened one hunt for one hour in every eight. The maintainer found him too rare to ever meet and asked for one or two at any time. Two Kraken now alternate between two waters each, four hours at a time and two hours out of step. Advance notice is gone: a four-hour stay is longer than the voyage from the nearest port, so the mark itself is the notice.

A victory used to close the hunt for everyone until the next window, which on a busy server would empty the sea. A beaten Kraken now rests ten minutes and rises for captains who have not fought him during this stay. The prize is unchanged and still paid once per captain per stay, so the silver he adds is bounded by captains and not by attempts. The next crew's fight takes over the stored header, so an unpaid share of the earlier crew is settled from its own claim, on that captain's next poll or by cron.

Because a hunt is now always open, the closer polling and the extra membership query that used to come with an open window apply only near a hunting ground and to captains who are really polling fast. Idle ships cost what they did before. See the [hunt rules](pve.md#online-kraken-hunt).

## 2026-12-23 · A solo voyage meets the same two Kraken

The solo game and the public demo had no Kraken outside the practice scene. We gave them the shared schedule and the shared helm, chart and scene, fed by a small authority in the page. The practice fight already held every combat rule in TypeScript, so it now accepts a real ground, the ship's own guns and a time limit. Porting the server's encounter would have made a second engine to keep in step, most of it for crews that a solo voyage does not have.

Online, a captain fights each Kraken once per stay. Alone, that rule would empty the sea for up to four hours after every hunt, so he returns after the ten-minute rest instead. A captain can therefore earn more from him than online, about 120 silver for each rest and fight. That silver stays in the browser and never enters the shared economy.

A closed tab stops a solo hunt, where online it goes on. There is no server to carry it, and a captain who comes back to a sunk ship learns nothing. The fight is saved with the purse and hold in one record, because two records could disagree after a crash: a prize paid twice, or powder spent on a shot never fired. See the [solo rules](pve.md#solo-kraken-hunt).

## 2026-12-24 · Solo deeds are saved through one journal

A solo reward or payment wrote the purse first and the log, the officers or the story after it. A page closed between the two, or a full storage, paid a story twice, let one cast be hauled again and again, and charged a hiring without the officer. We could have moved everything into the trade save, as the Kraken hunt does, but that would have meant moving every existing save and would tie each new feature to one growing record. [One small journal](client.md#solo-saves) commits any set of keys together and leaves the records where they are. Its cost is a second copy of the changed records for a moment, so an action needs that much free storage or is refused.

A damaged save used to be read as far as it went, which lost bought goods or handed out a new starting purse. It is now repaired once as the game opens, with a copy kept and the loss named. When only the purse cannot be read it becomes zero, because any other sum would be a guess that pays.

## 2026-12-28 · Real celestial positions from authoritative observer inputs

The Mediterranean night sky uses a licensed real star catalogue and pinned Astronomy Engine calculations for the Moon and naked-eye planets. Server-synchronised UTC and the accepted captain trajectory supply the observer. The client calculates and renders visual celestial state, as it already does for the Sun. This adds no per-frame network work, persistent service or database mutation. Any future celestial-navigation gameplay requires independent server validation. Deterministic simulated meteors follow seasonal shower activity and shared Earth-centred event geometry; individual real-world meteors are not claimed to be predictable. Data licences, visual limits and verification are recorded in [sky provenance](provenance/sky.md).

## 2026-12-28 · A quest can be seen where it asks for something

A captain sent to a wreck found a label over empty water, and it went out as the ship came near. Somebody waiting in town was a line on a card. Every sea story now has [a scene](quest-presence.md#at-sea), and whoever has business with the captain [stands on the quay](quest-presence.md#in-town) under a **!** or a **?**.

The scenes are client-side scenery built from ships and painters that the game already had, so they add no download of art and nothing for the server to keep. The cost is that a scene belongs to one captain. Two ships side by side do not see each other's wreck, and nobody can run into one. Making it solid would mean the server placing it for everyone, which is a different feature.

The page used to open from 450 m, where a small boat is a few pixels. It now opens from 200 m. The rule on the server stays at 690 m, so no order that was accepted before is refused now.

## 2026-12-28 · A mission says why it matters, and what it brought only afterwards

Missions read like price lists. Each choice stood beside its silver, chance and standing, while the reason somebody asked was one tap away. Now the story comes first, with [what is at stake](stories.md#what-a-page-says) for its people and [how far the outcome reaches](quest-presence.md#how-far-it-reaches). [What it brought](quest-presence.md#the-reward) is told when it is settled, on a sheet that stays until it is put away.

Costs, risks and deadlines remain in sight before the choice, so a captain is never surprised by a bill. So does the direction of a standing move: a captain on the pirates' side loses by a choice that pleases the merchants. That a choice pays is never hinted at, even where two ends pay differently.

The reach is worked out from the effects that the rules allow. Written by hand it would soon flatter: today only a town crisis changes anything for players who took no part, and only the shared Kraken is fought by several crews.

The texts changed their limits on purpose. A story's `brief` of 150 characters became `matters` of the same length, because the account in `text` is now on the page. A commission gained `before` (320) and `matters` (140), which load with the page and not with the game.

The server and its rules are unchanged. It keeps no list of what each commission paid, so that history belongs to one browser. Keeping it for the captain on every device would need a column or a read of the receipts.

## 2026-12-28 · The captain can look out from the wheel

The maintainer asked for a first-person view at sea, to look round the ship and up at the sky, on a button. It is [an optional way to look](navigation-and-hud.md#from-the-captains-eyes): the captain stands at the wheel and does not walk the deck, and no order needs it. It is presentation only, so the server knows nothing of it.

It reuses the one sailing camera instead of adding a second. The near plane comes in from 2 m to 8 cm while it is on, which costs depth precision far away, so look at a distant coast when changing it. The horizon stays level rather than rolling with the deck, because a rolling horizon is what makes people seasick at a screen.

## 2026-12-28 · A still captain asks half as often, and the market index is gone

A captain standing still at a berth was polled every 3 s because scheduled merchants passed nearby, although nothing on screen depended on it. That captain now waits 6 s, unless another captain's ship, a hail or a hunting ground is near. Ships whose captain has left count too, so the saving is for quiet ports. The cost is that a new visitor can appear up to 3 s later. Walking, boarding or making sail brings back the ordinary pace ([rules](movement-sync.md#quiet-water)).

Cron also built the half-hourly market index of the [2026-12-15 decision](#2026-12-15--server-ranked-trade-leads-from-the-cached-survey). Trade leads have since moved to the prices each account has seen, so nothing read it, and it is removed. The market history keeps its own survey. The measurements and their limits are in [the hosting estimate](hosting-estimate.md).
