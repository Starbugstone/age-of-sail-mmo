# Living-world plan: market knowledge, combat and towns

Status: **draft for maintainer approval**, written 2026-12-17 after a brainstorming session. Once it is approved it replaces the order in [roadmap.md](roadmap.md), which still describes the 12 December priorities. Every number is a tuning default.

## Goals

- A player logs in for 5 to 10 minutes, docks, trades on what their captains have learned and sends them on long voyages again.
- Trading is a judgement on dated, partial information, not a lookup in a complete table. Talking to NPC ships and to other players is worth doing.
- Merchants and pirates come into conflict. Cannon fights and PvE (kraken first) follow once ships can carry cannons.
- Main ports are distinctive, and every other town is generated from a code.

## Order

| Phase | Deliverable                                                                    | Depends on |
| ----- | ------------------------------------------------------------------------------ | ---------- |
| 0     | Decisions recorded, fleet standing per player (bug fix), baseline playtest     | none       |
| 1     | [x] Fleet bank in major ports, paid commissioning of new captains              | 0          |
| 2     | [x] Offline voyages cannot be attacked, rules for going offline                | none       |
| 3     | [x] Pirate tolls on silver aboard (the reason to bank)                         | 1, 2       |
| 4     | [x] Fleet market book, docking snapshots and chart layer always online          | 0          |
| 5     | [x] Information spreads: NPC hails, player notes with sale limits, rumours     | 4          |
| 6     | Prices with causes, market book playtest and tuning                            | 5          |
| 7     | Cannons, powder and shot: equipment with weight and cost                       | none       |
| 8     | Kraken prototype in the lab (local authority)                                  | 7          |
| 9     | Server encounter engine and an announced group kraken                          | 2, 8       |
| 10    | [Practice duels](duels.md) and [two-player latency trial](duel-trial.md)       | 9          |
| T     | Town codes v2 and main-port overrides (parallel track)                         | none       |
| F     | NPC fleet: fix detour routes, add long hauls and round trips (parallel track)  | none       |
| M     | Living market equilibrium, then fishing and food                               | F, 6       |

See the [integration review](living-world-review.md) for confirmed defects, regression tests and open balance questions.

Phases 0–3 come first, in order ([decided](#answers-2026-12-17)). Then phases 4–6 are the trading track. Phase 7 and track T can run alongside them in separate worktrees. Each phase ends with `make check` and `make backend-check` passing, plus the checks listed for that phase.

---

## Phase 0: decisions and baseline

**Steps**

1. Add entries to [decisions.md](decisions.md) (recorded on 2026-12-17, see [living-world direction](decisions.md#2026-12-17--living-world-direction-fleet-bank-and-plan-order)):
   - The [practice duel](duels.md) is the agreed tactical 1v1 trial following the PvE encounter engine. Shared hosting rules out reflex PvP. Fleet battles need the Oracle push gateway and a separate decision.
   - A ship on an offline voyage cannot be attacked (phase 2).
   - The market book is per account, shared by its captains, and stored on the server (phase 4).
   - Towns are generated from a code, and main ports add a hand-written override (track T).
   - **The fleet bank** (phase 1) and **pirate tolls** (phase 3).
   - **The fleet model**: the player is an admiral who builds a fleet. The account's first captain is the admiral, and later captains command the fleet's other ships. Faction and reputation belong to the player (the fleet), not to each captain.
2. [x] **Share faction standing across the fleet.** The [account row](piracy.md#shared-sea-settlement) holds reputation, sequence, rewards and cooldowns. Signals lock it before the captain. All fleets start neutral. The [captain dialog](captains.md#captain-details) and the helm show the same standing.
3. Mark [roadmap.md](roadmap.md) as superseded by this plan and correct its status table: accounts, shared markets, movement sync, offline voyages and weather exist.
4. Run a baseline playtest of today's trading with full information, with at least 3 players and 45 minutes each. Record:
   - time to the first profitable trade
   - profit per hour of play
   - share of trades sold at a loss
   - number of trade-desk and survey requests per trade
   - one sentence from each player on why they picked their route

**Checks for the standing fix**

- PHPUnit: a signal by captain B changes the standing captain A sees, on the same account.
- PHPUnit (integration, two connections): two captains of one account signal at the same moment. One wins, the other gets `standing_changed`, and the sequence has no gap or duplicate.
- PHPUnit: the daily paid limit is reached once per account, not once per captain.
- PHPUnit: the migration's rollback restores the previous schema.
- Online journey `journeys-factions`: two tabs with two captains, one demands tribute, and the other tab shows the new standing after its next sync.

**Verifiable result**: the decision entries are merged to `develop`. Every captain of an account always shows the same faction and reputation. The baseline numbers are recorded as a table in this file, and phase 6 compares against them.

---

## Phase 1: fleet bank and paid commissioning

- [x] [Fleet bank](economy.md#fleet-bank) and [paid commissioning](captains.md). The first two captains are free, then each one costs 500 silver ([changed on 2026-12-28](decisions.md#2026-12-28--every-captain-starts-with-silver)). Retirement has a domain guard and no endpoint.

Purse, hold and entrepôt stay **per captain**: pooling them would open exploits. Silver alone can move between captains, through a bank that belongs to the player ([decided](#answers-2026-12-17)). Goods still have to be carried by sea.

**Steps**

1. **Data definition.** `shared/data/economy/bank.json`: which ports have a bank (default: the 32 rank-1 settlements, the same list as the home ports; every bank town admits **both factions**, so Pirate players need no separate fence), the withdrawal fee (`withdrawFeeBp`, default 100 = 1 %, rounded up to a whole coin) and the cost of commissioning a captain (`commissionCostMinor`).
2. **Storage.** Migration for `fleet_bank (user_id PK, balance_minor, revision)` with rollback. Balances are integers in minor units. Every movement writes ledger lines for both sides, and the fee goes to a sink line. Nothing is released, so existing captains keep their purses and every bank starts at zero.
3. **Deposit and withdraw.** `POST /api/v1/bank/deposit` and `/withdraw` with `commandId` and `amountMinor`. Allowed only when all of these are true:
   - the captain is the active captain of a live session (never a captain on an offline voyage)
   - the captain is docked, checked under the movement row lock
   - the port has a bank
   - the amount is positive and no more than the purse (deposit) or the balance (withdrawal, fee included)
4. **Locks.** Account-level rows first in a fixed order (fleet standing, then the bank), then the captain, then the existing trade order. Document the order in [economy.md](economy.md) next to the trade locks. Two tabs withdrawing at once must not overdraw the bank.
5. **Starting silver and commissioning.** Every captain receives the starting purse, 300 silver. The second captain is free and each later one costs 500 silver (`commissionCostMinor`), debited from the bank when commissioning. With too little in the bank, the commission is refused with the amount missing. Before retirement is built, it needs a rule against a commission, deposit and retire loop ([changed on 2026-12-28](decisions.md#2026-12-28--every-captain-starts-with-silver)).
6. **The admiral.** The account's first captain is the admiral and **can never be retired**. When retirement is built, it refuses the admiral, and the admiral cannot be transferred or replaced. Both factions can dock at every bank town: when port admission rules arrive, a rank-1 port never refuses either faction.
7. **No transfers between players.** The bank has no endpoint that names another account. Guests have no bank.
8. **Client.** A bank counter in major ports (ashore and in the port menu) shows the balance, the fee before confirming and the last movements. The chart marks ports with a bank, with a text label. `/account/captains` shows the bank balance and the cost of the next captain.

**Checks**

- PHPUnit unit: fee rounding at the edges (1 coin, amounts that are not a multiple of 100, the maximum balance).
- PHPUnit integration (two connections): two captains of one account withdraw at the same moment. The bank never goes negative, and the ledger invariant holds (purses + bank + fees equal the total before).
- PHPUnit: the same `commandId` retried returns the stored result and moves silver once.
- PHPUnit functional: refusals when at sea, docked at a port without a bank, on an offline voyage, for a guest, and when the amount is too high.
- PHPUnit: each captain receives the starting purse once, and a paid commission debits the bank exactly once or is refused.
- PHPUnit: a Pirate-faction player and a Merchant-faction player can both deposit and withdraw at every bank town. Every bank port is a rank-1 settlement.
- PHPUnit: the admiral is the account's first captain, and any attempt to retire it is refused.
- Online journey `journeys-bank`: captain A docks in Venice and deposits. Captain B, in another tab and docked in Genoa, withdraws. The balance and both purses match after reloading.

**Verifiable result**: silver moves between one player's captains only through a bank, while docked in a major port, with a fee. Commissioning more captains no longer creates silver.

---

## Phase 2: offline voyages are safe

- [x] [Departure and protection](movement-sync.md#offline-safety) implemented for the current [NPC challenge rules](piracy.md#offline-departure). The online journey checks the marker, disabled hail and direct server refusal in a second browser context. Phase 3 and phase 9 must apply the same protection before creating demands or encounters.

**Steps**

1. A ship whose voyage is in the offline state cannot be targeted by any encounter, hail demand, tribute or attack. Other players see it with an "under way, offline" marker.
2. Going offline is refused when:
   - the ship is in an encounter
   - the ship is pursued
   - a hostile ship is within `offlineHostileKm` (default 3 km)
   - the ship has been in combat within the last `offlineCooldownS` (default 120 s)

   The refusal says why.

3. Coming back online during a voyage clears the protection at the next server sync.

**Checks**

- PHPUnit: each refusal reason, each at its boundary.
- PHPUnit: an encounter command that targets an offline ship is rejected with no state change.
- Online journey: start an offline voyage, then try to target the ship from a second browser, and confirm the action is unavailable.

**Verifiable result**: no server path can damage, board or take cargo from a ship on an offline voyage, and closing the tab never escapes a fight.

---

## Phase 3: pirate tolls on silver aboard

- [x] [Shared sea tolls](piracy.md#pirate-tolls) use Phase 2 offline protection.

The reason to bank: pirates often demand silver for safe passage ([decided](#answers-2026-12-17)). Silver aboard is at risk, and silver in the bank is not.

**Steps**

1. **Data definition.** In [`factions.json`](../shared/data/economy/factions.json): `tollPercent` (default 20 % of the purse aboard), `tollMinMinor`, `tollMaxMinor`, `safePassageMs` (how long a paid patrol leaves the captain alone) and `tollChancePerChallenge`.
2. **Demand.** When an NPC pirate patrol challenges a Merchant player's ship (the existing challenge range, 800 m), the server may attach a toll demand with a deadline. Only ships sailing online can receive one (phase 2). Pirate-faction players are never tolled by NPC pirates.
3. **Answers.**
   - **Pay**: silver moves from the purse aboard to a sink through the ledger, and that patrol gives safe passage for `safePassageMs`.
   - **Refuse or run**. [Refusing a toll](piracy.md) can start the armed pursuit in phase 11. Sailing past without answering leaves the guns silent.
   - **No reply before the deadline** counts as a refusal.
4. **An empty purse.** With less than `tollMinMinor` aboard, the patrol takes cargo up to that value instead, starting with the lightest valuable goods. Decided on 2026-12-17 ([answers](#answers-2026-12-17)).
5. **Client.** A clear demand panel with the amount, the deadline and what refusing means. A line in the voyage log. The bank counter reminds the player how much silver is aboard before sailing.

**Checks**

- PHPUnit: the toll is computed from the purse **at the moment of the demand**, within the minimum and maximum. Paying twice under retry debits once. A payment after the deadline is refused.
- PHPUnit: no demand for a ship on an offline voyage, for a docked ship, or for a Pirate-faction player. Safe passage blocks a new demand from the same patrol until it expires.
- PHPUnit: the cargo fallback never takes more than the minimum value and keeps the hold consistent.
- Online journey: sail past a patrol with silver aboard, get a demand, pay, and see the purse and the voyage log.

**Verifiable result**: a merchant who sails with a full purse can lose part of it to pirates, a merchant who banked first cannot, and every toll is in the ledger.

---

## Phase 4: market book (fog of markets)

- [x] [Market book](economy.md#market-book) implemented and always active online. No toggle.

Each account keeps one book. A captain who docks writes an exact snapshot of that port. Online, the trade desk, leads, product search and survey read the book instead of the live world. The market at the port where you are docked always shows live prices.

**Steps**

1. **Data definition.** `shared/data/economy/market-book.json` holds the stock journal retention period, the age bands for the map (fresh < 6 h, recent < 48 h, old < 14 days, stale beyond) and the source types (`docked`, `hail`, `shared`, `rumour`).
2. **Storage.** Migration for `market_book_entry (account_id, port_id, observed_at, source, source_ref, snapshot JSON)`, unique on `(account_id, port_id)`. The snapshot holds buy, sell and stock band per listed good. Write the rollback.
3. **Write rule.** Use an upsert that keeps the newer `observed_at`. Older information never overwrites newer, whichever captain or request arrives first. Document the lock: a single statement, no read-then-write.
4. **Sources in this phase.**
   - Docking (`/api/v1/movement/dock/{port}`) writes the snapshot inside the docking transaction.
   - Arrival during an offline voyage: when catch-up materialises an arrival, write the snapshot **at the arrival time**, priced from the market state at that time (or the nearest half-hour tick).
5. **Retention.** Cron prunes stock changes after 14 days by default. Older arrivals leave the book unchanged.
6. **API.** `GET /api/v1/market-book` returns the whole book, or `?port=`. `leads`, `product`, `product/survey` and the trade desk rank only from the book, and every row carries `observedAt` and `source`.
7. **Client.**
   - A chart layer colours each port by the age band of its entry, with a text label (not colour alone).
   - Filtering by good shows the price and its age ("timber 42 · 3 d · Bianca").
   - The trade desk shows the age on each line.
   - New-account seeding ([decided](#answers-2026-12-17)): the captain's home port plus 3 nearby ports of rank 1 or 2, marked `seeded`. Pick the nearest ones that are at least `seedSpacingKm` (default 50 km) from the home port and from each other, so the player doesn't get suburbs. With today's atlas this gives Venice → Piran, Pula, Rimini; Barcelona → Tarragona, Roses, Palma; Istanbul → Gemlik, Derince, Bandırma. A later captain's home port is added to the shared book the same way.

**Checks**

- PHPUnit unit: the upsert keeps the newest entry when an older and a newer observation arrive in either order.
- PHPUnit integration: two captains of one account dock at the same port concurrently, leaving one row with the latest time.
- PHPUnit integration: an offline voyage arriving at 14:05 server time while the account is signed out writes an entry with `observed_at` 14:05, and the book shows it at the next sign-in.
- PHPUnit functional:
  - `leads` never returns a port missing from the book, and never a price newer than the entry.
  - Account A cannot read account B's book.
  - Guests get a book that lasts only for the session and is never saved.
- PHPUnit checks private prices, the retention boundary and arrivals outside the retained history.
- PHPUnit: the seeding picks 3 ports that respect the spacing for each of the 32 home ports, and every pick is reachable by sea.
- Vitest: age-band labelling at band edges and with a skewed clock (age uses server time).
- Online journey (`make journeys-online`, new `journeys-market-book`): sign in, dock at port A, see A as fresh on the chart, see a port never visited as unknown, sail to B, dock, see both.

**Verifiable result** — Online remote prices come only from the fleet’s observations and carry an age and source.

---

## Phase 5: information spreads

- [x] [Market news and notes](economy.md#market-news-and-notes). An NPC hail or another player's note writes a port only if its original `observed_at` is strictly newer than the receiver's entry, including a docking. A tie keeps the entire existing entry. Gifts skip unchanged ports. A sale fails before payment if any advertised entry no longer qualifies.

**Steps**

1. **NPC hail.** Hailing an NPC merchant (`/api/v1/movement/hail/{target}`) adds that ship's last port of call to the book as `source: hail`, with `observed_at` set to when the ship left that port. A rival faction gives nothing, or a deliberately vague line. One entry per ship per voyage, so repeated hails give no extra information.
2. **Player notes** ([decided](#answers-2026-12-17)). Two players docked in the same port, or within hail range at sea, can give or sell one port entry or the whole book, **only within the same faction**.
   - Changed on 2026-12-22: neutral fleets deal with both sides, and only Merchants and Pirates refuse each other ([decision](decisions.md#2026-12-22--a-fleet-starts-neutral)).
   - The side is that of each **player** (fleet standing from phase 0). It is checked when the offer is made and again when it is accepted, because standing can change in between.
   - The receiver keeps the original `observed_at` and gets `source: shared` with the giving captain’s name (the account display name for unnamed captains).
   - A sale moves silver between the two captains' purses through the ledger, with an idempotent command key. The seller's own book is unchanged.
   - **Limits against mule accounts** ([decided](#answers-2026-12-17)), in `market-book.json`: a maximum price per note (`noteMaxPriceMinor`), a maximum number of notes **sold** per player per UTC day (`notesSoldPerDay`, default 10) and a maximum number **bought** per player per UTC day (`notesBoughtPerDay`, default 10). Giving a note for free has no silver limit. Every sale writes an audit event so administrators can spot a pattern.
   - Added on 2026-12-28: a buyer must first have brought cargo to three ports and sold it at a profit (`noteBuyerSalePorts`) ([decision](decisions.md#2026-12-28--only-trading-fleets-pay-for-notes)).
3. **Rumours.** The tavern in a port lists up to three rumours that give a direction without numbers ("Ragusa is short of timber"). They come from active [regional events](economy.md#regional-market-events) and stock bands within a radius. The text comes from templates in shared data. No LLM.
4. **Client.** A news panel when docking: what the captain brought back, which entries are new or replaced, and the rumours heard.

**Checks**

- PHPUnit: a hail never writes an `observed_at` later than the NPC's departure from that port. A second hail on the same voyage writes nothing.
- PHPUnit: a shared note never replaces a newer entry the receiver already has. A note bought with silver debits and credits once under retry (ledger invariant test).
- PHPUnit: a sale above `noteMaxPriceMinor` is refused. The 11th sale of the UTC day is refused for the seller, and the 11th purchase for the buyer, even when the two captains belong to different players. Two sales racing at the limit leave the count exactly at the limit.
- PHPUnit: an offer between a Merchant and a Pirate is refused. An offer accepted after the giver's standing flipped faction is refused, and no silver moves.
- PHPUnit: a rumour never names a price, and only names an event that is active or due within 12 h.
- Two-browser online journey: player A docks at C and shares C with player B, who sees C with A's name and A's time.

**Verifiable result**: a player can plan a profitable trip to a port none of their captains has visited, using a hail or a note, and the chart shows where each piece of information came from.

---

## Phase 6: prices with causes and market book tuning

**Steps**

1. [x] Show the cause of each regional price shift in observed quotes and rumours.
2. [x] Check that online surveys and leads reveal only observed destinations.
3. Repeat the 45-minute protocol from phase 0 using the market book.

**Checks**

- Record the phase 0 metrics again.
- Additional metrics: hails and notes per hour, and the share of trades made on information more than 24 h old.

**Timed playtest report**

For each signed-in player, record the UTC start in Unix seconds. After the run, use `bin/console app:market:report ACCOUNT START --minutes=45` and collect one sentence about route choice separately. Use the same timed window for all rates. No human baseline or repeat measurements are available yet.

The report reads one account's `market.activity` audit records in the half-open interval, limited to 1–180 minutes and 5,000 rows. It refuses overflow. Normal audit retention applies. Successful board and lead GETs count as desk requests, targeted product and survey GETs as survey requests. Count successful hails including replies without news, and accepted notes including gifts once for the receiver. Trade and note records commit with their commands, so retries and refusals do not add fills. There are no frame or movement-sync writes.

A trade is one buy or sell fill. Profit is realised sale proceeds less proportional hold cost in minor units. Unknown costs are counted separately and excluded from profit and loss counts. First profit is elapsed seconds to the first positive sale. Losses and observations strictly older than 24 hours are shares of all fills. Age uses the fleet snapshot for the traded port and good when the order executes, even at a live quay. Missing observations are counted separately. Empty denominators and an absent first profit return null.

**Verifiable result** — Record player feedback and tune the availability and age of observations.

---

## Phase 7: cannons as equipment

The [shipyard and cargo slice](armament.md) covers paired guns, regional powder and shot, crew and capacity checks, sailing effects and visible guns for live and away ships. [Gunnery practice](armament.md#gunnery-practice) now exercises two batteries against four moored targets. A persistent encounter still needs server-side orders, ammunition settlement and damage.

**Steps**

1. **Data definition.** `shared/data/ships/guns.json` defines gun types (for example 4-pounder and 6-pounder) with mass, cost, crew needed, range, reload and damage. Each hull gets gun slots per side.
2. **Goods.** Powder and shot become trade goods in `goods.json`, made in specific regions. They have mass and are consumed when firing.
3. **Fitting.** Buying and fitting guns happens at the shipyard on the server, through the ledger with an idempotent command. The loadout is stored per ship.
4. **Physics.** Gun mass counts towards displacement and handling through the existing cargo-mass path, so a heavily armed ship is slower.
5. **Visuals.** Gun ports and guns on the hull models, visible on other players' ships.

**Checks**

- PHPUnit: fitting a gun debits silver once under retry. Fitting beyond the slots or the crew limit is refused.
- Vitest and the PHP parity replay (`tools/sailing/check-parity.mjs`): the same loadout gives the same speed in TypeScript and PHP. A full gun deck measurably reduces top speed against an empty one.
- Journey `journeys-shipyard`: fit guns, reload the page, and the guns are still fitted and visible.

**Verifiable result**: a captain can buy, fit and carry cannons and shot, can see the cost in speed and hold space, and the server owns all of it.

---

## Phase 8: kraken prototype in the lab

**Available now.** From the sailing menu choose [**Fight the Kraken**](armament.md#fight-the-kraken) or open `?practice=kraken`. The fight lasts through multiple passes. To escape, sail or row beyond the hunting ground. The [sighting](provenance/kraken.md) at `?practice=sighting` plays the isolated 28-second action with controls for pausing and camera inspection.

The prototype remains a separate exercise. The [shared hunt](pve.md#online-kraken-hunt) uses the same rig and warnings in Phase 9.

**Steps**

1. **Data definition.** [Kraken rules](../shared/data/pve/kraken.json) set strength, damage and warnings of 6–9 seconds. The practice brig uses [the fitted guns](../shared/data/ships/guns.json) and their independent 22- and 30-second reloads.
2. **Actions.** The player can brace, fire one side, break a grab, steer away or repair. A seeded pass commits to a location before each slam, grab or diving surge. The ship has to turn to bring its guns to bear.
3. **Visuals and sound.** Local waves, spray, falling water, tentacles, gun flashes, recoil and hull damage follow the encounter clock. Reduced motion keeps the same warning times and outcomes.
4. **Results.** The hunting ground stays centred on the first breach. Crossing its edge ends the fight. A lost brig can try again. Victory displays an example prize with no wallet change.

**Checks**

- Vitest: the encounter rules are deterministic from a seed (the same inputs give the same outcome), and no attack resolves before its telegraph ends.
- The [phone journeys](../frontend/e2e/journeys-battle.spec.ts) fire a broadside, brace, repair and escape, then check the ship still makes way behind the result. They also cover reduced-motion defeat, restart and a landscape shot.
- [Medium frame-time measurements](provenance/kraken.md#rendering-and-verification) cover both the encounter and open sea.

A local browser trial using the helm keys, firing when the guns bore and timing braces and repairs, reached victory after 13 passes and 39 hits at 329.63 seconds of simulation time. A captain who turned, fired, braced, repaired and then set full sail reached clear water at 61.3 seconds. These are examples with the practice seed, not a duration imposed on the encounter.

**Verifiable result and gate**: a maintainer playtest decides whether the fight is fun at telegraph and reload times that short polling can carry. The tuned numbers are recorded.

---

## Phase 9: server encounter engine and an online kraken

The [request-driven server encounter](pve.md#request-driven-encounter-simulation) is implemented. Its [local measurements and hosting gates](pve.md#load-and-gameplay-gates) cover the effect of allowing larger crews.

**Steps**

1. **Kraken as a timed event.** Kraken windows follow a deterministic schedule derived from a seed and UTC time, like the [regional market events](economy.md#regional-market-events): a sea area, a start time and a duration. Computing it costs nothing, and cron does not run the event.
   - **Announced in advance**: `announceLeadMs` (default 6 h) before the start, a chart mark covers the area and taverns within a radius tell the rumour. Captains can choose to go, or to sail around.
   - **One Kraken, several captains.** Signed-in captains sailing online inside the circle join up to `maxParticipants`. The initial playtest default is eight. The [setting](../shared/data/pve/kraken-online.json) allows trials up to twelve. Further arrivals wait safely until there is room. Each captain enters once per window. Other captains can start another attempt after a defeat, expiry or abandonment. Victory closes the window.
   - **Equal rewards.** Each participant has one idempotent settlement. The [prize](pve.md#ammunition-strength-and-prize) is split equally among captains still in the encounter when it ends, including sunk ships and excluding withdrawals ([decision](#answers-2026-12-17)). Each share rounds up to a whole coin. Payout can exceed the pool by fewer coins than there are eligible captains.
   - Ships on an offline voyage never join (phase 2).
2. Tables for encounter, participant, event, action receipt and settlement, with migrations and rollback.
3. Actions are timestamped commands that the server resolves against the closed-form movement plans. Hits are never reported by the client.
4. During an encounter, sync runs at `encounterPollMs` (default 1000 ms), folded into the normal sync.
5. Settlement is idempotent per encounter and participant. Abandoned encounters are cleaned up by cron, but active play never depends on cron.

**Checks**

- PHPUnit: concurrent final hits, duplicate action ids, stale revisions, actions after the deadline, a disconnect mid-fight, forged damage. The reward is settled exactly once.
- Load test on approved local conditions, then on the host: p95 request latency at 1 s polling with N simultaneous encounters, recorded as a table. Do not claim hosting capacity without it.
- PHPUnit: an equal split among 3 captains of a reward that does not divide by 3 pays each the same amount rounded up (100 silver among 3 pays 34 each). A captain who retreated gets nothing. A retried settlement pays once.
- PHPUnit: the kraken schedule is the same for every request at the same UTC time, and every window is announced at least `announceLeadMs` before it starts. Two captains entering an active area at once join the same single encounter. The participant cap holds under concurrent joins. An offline voyage crossing the window creates none.
- Online journey: see the announcement on the chart, then two captains in two browsers fight the same kraken from start to settlement. Reloading mid-fight rejoins the same encounter.

**Verifiable result and gate**: an announced kraken that several captains fight together, which cannot be cheated or double-paid, with measured latency. Players must see every telegraph before its deadline.

---

## Phase 10: 1v1 PvP spike (gated)

**Implemented for two consenting captains.** The [shared Kraken trials](pve.md#online-kraken-hunt) gave us enough local headroom to test tactical broadsides on the existing movement loop. The [duel rules](duels.md) keep both helms live. The server evaluates each gun against both courses at firing time and charges real ammunition. The captains can sail clear. There are no prizes or permanent losses.

The [two-browser trial](duel-trial.md) measures the time from firing to visible feedback on each helm under 0, 150 and 400 ms of added delay in each direction. The final gunnery log lets human testers judge individual hits and misses. Automated checks leave those ratings blank. A decision about unrestricted combat would still need human trials and measurements under approved hosting conditions.

---

## Phase 11 · Naval combat with NPC captains

**In the game.** A signed-in merchant who explicitly refuses a toll can draw a pirate into pursuit. A nearby convoy escort can come to the merchant’s aid or turn on a captain demanding tribute. Ordinary traffic keeps its timetable for other players. The [patrol rules](npc-combat.md) cover the separate courses, live lease, ammunition and return to the shipping lane.

The helm shows an escape bearing and the remaining distance. Steer, row or set sail to get clear. Each enemy turns to bring a battery to bear, signals its shot, reloads and retreats at low hull strength. Firing consumes real ammunition. A signed-in captain carries the damage home.

## Phase 12 · Hull damage and repairs

**In the game.** [Pirate and escort hits](npc-combat.md#bringing-a-damaged-ship-home) stay with the hull after escape, victory, defeat or a lost connection. A crew patches a badly hit ship to at least 35 points once the fight ends. You can sail, fish or trade to earn the cost of repairs. Dock at any port to buy a partial or full repair at the shipyard. The initial price is one silver per point.

The rail crew secures damaged timbers. At 45 hull or below a wisp of smoke can trail from the quarterdeck between fights. A passing captain can see the damage. Only the owner sees the exact survey and quote. Practice duels and Kraken fights keep separate hull scores. Captured ships and territorial control remain future work.

---

## Track T: town codes v2

**In the game.** All [32 home ports](major-ports.md) have hand-authored landmarks, paired waterfronts, market displays and keepers. Captains can recognise the same skyline from a ship, in the chart preview and on foot. The new scenery sits outside the walking boundary. District plans and counter positions remain compatible with existing visits. Faction presence and guest selection remain open.

**Steps**

1. **Code schema.** Extend the [district catalogue](mediterranean.md#waterfronts) beyond the street plan and seed:
   - size tier
   - culture and region palette
   - harbour type (beach, mole, lagoon, fortified)
   - slope
   - landmark slots
   - faction presence

   The defaults are derived from the gazetteer, so every town has a valid code without manual work.

2. **More plans.** Add plans beyond the six (`riva`, `crescent`, `courts`, `arsenal`, `bastion`, `steps`), starting with a lagoon plan and a hill-town plan.
3. **Main ports** ([decided](#answers-2026-12-17)). The main ports are the **32 rank-1 settlements in the atlas**. They are already the only home ports a new captain can pick (`CaptainRoster::HOME_PORT_RANK`), so every player starts in one. Each gets a hand-written override file: a fixed landmark, chosen streets and a market character, generated on the same code.
   - **There is no single main port** ([decided](#answers-2026-12-17)). The 32 are equal, because each is a start a player can choose. Overrides come in batches. The first batch proves the pipeline on a few ports with contrasting styles (for example a lagoon city, a hill harbour and a walled port), not on one favoured city. Each port is generated and walkable before its override.
   - Guests choosing a start port: still to build, if wanted. On `develop`, `MovementService::spawnFor` still places every guest at the chart spawn.
4. **Parity.** The client planner (`district.ts`) and the server validator (`TownDistrict.php`) keep the same integer draws for every new field that affects walls or obstacles.

**Checks**

- Check district parity across all 1,005 Mediterranean settlements.
- PHPUnit: a walk that is valid in one plan is checked against the right plan for every new plan.
- Journeys `journeys-port` and `journeys-quay` pass. A visual review (`make review`) of 6 representative towns: one per plan, plus the main ports of the first override batch. The captures stay in `frontend/lab-captures/`.

**Verifiable result**. Each town has a walkable district with the same walls on client and server. Every home port has a distinctive skyline and waterfront.

---

## Answers 2026-12-17

| Question                                  | Answer                                                                                            | Where it changes the plan |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------- |
| What does a new account know?             | Its home port and a few nearby ports                                                              | Phase 4 seeding rule      |
| Can notes be given or sold?               | Both, only between players of the same faction                                                    | Phase 5 player notes      |
| Which main ports?                         | The 32 rank-1 home ports a new captain chooses from. No single main port                          | Track T                   |
| How does the kraken appear?               | A timed event run by the server, announced in advance, fought by several captains at once         | Phases 8 and 9            |
| Is the admiral special?                   | Yes: the admiral can never be retired                                                             | Phase 1                   |
| Pirate toll on an empty purse             | The pirates take cargo up to the minimum toll                                                     | Phase 3                   |
| Kraken rewards                            | Split equally among the captains in the fight when it ends, each share rounded up, balanced later | Phase 9                   |
| Pirates and banks                         | Every bank town is open to both factions. No separate fence                                       | Phase 1                   |
| Whose faction is it?                      | The player's: the first captain is the admiral of a fleet; per-captain standing is a bug          | Phase 0 standing fix      |
| Are purse, hold and entrepôt per captain? | Yes, to avoid exploits. Silver moves between captains only through a per-player bank              | Phase 1                   |
| Starting silver                           | Every captain receives it. From the third, captains are paid for from the bank                    | Phase 1                   |
| Where are banks?                          | Major ports only, with a 1 % withdrawal fee; docked captains only                                 | Phase 1                   |
| Why bank?                                 | Pirates often demand silver for safe passage                                                      | Phase 3                   |
| Note sales                                | Per player, with a price cap and a daily limit on notes sold                                      | Phase 5                   |
| What comes first?                         | Fleet standing, the bank and the related rules, before the market book                            | Order                     |
| Guests choose a start port?               | Wanted; `develop` still puts every guest at the chart spawn                                       | Track T note              |

## Track F: NPC fleet with long hauls and round trips

Added 2026-12-17 after the maintainer found the NPC fleet too generic and too local (admin **NPC fleet** chart).

**Steps 1–5 complete.** The [timetable](mediterranean.md#scheduled-shipping) now has 1,048 coastal, 23 regional and 15 trunk routes, including three circuits. All 32 major ports have regional or trunk service. The fleet grew from 37,140 to 37,288 ships, with 659 corsairs on 80 routes. Tile keys grew from 10,285 to 12,227 (180,409 to 218,779 bytes). Paired local Alexandria median lookup time was 1.73 ms before and 1.97 ms after under concurrent checks. Shared fixtures cover 72 samples across all 36 circuit slots. The admin chart showed the closed Levant caravane and its 12 ships. Convoy formations remain open.

**Before step 1** (`shared/data/world/mediterranean/shipping.json`, built by `tools/world/mediterranean/shipping.mjs`):

- **One route per port, to its nearest neighbour.** The generator breaks out of its 12-neighbour loop after the first route. The 689 routes have a median length of 23 km, and no route joins two rank-1 ports.
- **Half the ships sit on broken routes.** 212 routes are more than 3 times longer than the straight line between their ends: Fiumicino → Ostia is 253 km for 6 km, Marsaxlokk → Vittoriosa 468 km for 6 km. The fairway planner sends them on a long excursion and back, which draws the thick V-shaped spikes on the chart. The ship count grows with route length (`length / 310`, capped at 128), so these routes carry 26,079 of the 53,878 ships.
- **Every route is a shuttle** between two ports, and every ship of a route behaves the same. The cargo is the origin's supply good. Roles, hulls and names come from one shared register.

**Historical reference.** The reference period is roughly 1720–1790 ([decided](decisions.md#2026-12-17--reference-period-never-shown-as-a-date)). The game never shows a year or date: route names, hails and rumours stay free of dates. Mediterranean shipping then had three layers:

- **Cabotage**: short coastal hops by small lateen craft (tartanes, feluccas, trabaccoli in the Adriatic). This was most of the traffic, so short local routes are right, but they should be the small boats.
- **Regional and long-haul trades**:
  - grain from Sicily, Apulia, Egypt and the Black Sea to Istanbul, Genoa, Venice and Marseille
  - salt from Trapani, Ibiza and Cagliari
  - wine and oil from Spain, Provence and the Aegean
  - timber from the Adriatic and Anatolia
  - Levant cotton, silk and spices from Smyrna, Alexandria, Sidon and Alexandretta (the port for Aleppo) to Marseille, Venice and Livorno
- **Round trips and tramping**:
  - The French *caravane* carried freight from port to port inside the Ottoman Levant for months before returning to Marseille.
  - Ragusan carriers hired themselves out the same way.
  - The Ottoman Alexandria–Istanbul convoy ran yearly.
  - Barbary corsairs (Algiers, Tunis, Tripoli) and the Knights of Malta cruised the trunk lanes, which is why long hauls sailed in convoy.

**Steps**

1. **Fix the generator bugs (done).**
   - Drop or reroute any route whose path is more than 2.5 times its straight-line distance, unless the detour is real: Corinth → Isthmía must sail round the Peloponnese, since the canal opened in 1893. Keep a list of the real exceptions.
   - Set the ship count from both port ranks. Tier adjustments wait for step 2.
   - Remove the `break`, so ports get more than one route.
2. **Three tiers (done for A–B services)** in the route data:
   - `coastal`: today's short hops, lateen craft, fewer ships per route.
   - `regional`: rank 1–2 ports within about 150–600 km.
   - `trunk`: hand-listed long hauls between major ports (for example Venice–Alexandria, Marseille–Smyrna, Genoa–Palermo–Tunis, Istanbul–Alexandria, Barcelona–Naples, Livorno–Smyrna), carried by three-masted traders. Future work includes convoys of 3–5 with an armed escort.
3. **Round trips (done).** A route becomes a list of stops with a stay at each (`stops: [{port, dwellMs}]`) that loops, instead of an A–B shuttle. Examples: a Levant caravane (Marseille → Malta → Alexandria → Sidon → Smyrna → Chios → Marseille), a grain circuit (Alexandria → Istanbul → Smyrna → Alexandria) and an Adriatic circuit (Venice → Ancona → Ragusa → Corfu → Venice). Movement stays closed form: a ship's position is still a pure function of time, its slot and the route timetable, so the server, the client and the admin chart agree without saving anything.
4. **Cargo by trade (done).** Each tier or named trade carries what it historically did: grain to the capitals, Levant goods westward, salt, timber. This prepares [phase 6](#phase-6-prices-with-causes-and-market-book-tuning): a long-haul arrival can move a port's price for a reason a player can see.
5. **Corsairs where they belong (done).** Place pirate patrols on the trunk lanes and near the Barbary coast and Malta channel, not evenly along every coast.
6. **Seasons (optional, deferred).** Fewer long-haul departures from November to March, the old closed season. A calendar-aware clock needs matching arrival and supply windows across season boundaries without moving ships already at sea.

**What depends on it**

- Phase 5 hails become more valuable, because a long-haul ship carries news from far away.
- Phase 3 tolls and phase 9 encounters get believable hunting grounds.

**Checks**

- Generator test: no route longer than 2.5 times its straight line, except the listed real ones. Every rank-1 port is on at least one regional or trunk route.
- Parity: `Shipping.php`, `MerchantFleet.php` and the client `atlas/fleet.ts` place every ship of a looping route at the same point for sampled times, including during a stay in port.
- Budget: total ships and tile index size stay within today's (about 54,000 ships) or lower, with timing of `nearbyFleet` measured before and after.
- Visual: the admin NPC fleet chart shows the trunk lines and no V-shaped spikes.

**Verifiable result**: the chart shows short coastal traffic, regional lines and long trunk routes across open sea. Some ships sail multi-port loops that take hours of real time, and no route makes a pointless excursion.

---

## Track M: living market equilibrium

See the [multiplayer simulation](multiplayer-economy-trial.md) for route saturation, food buyouts, recovery and local workload measurements. The [harbour log](living-reports.md) reports expected cargo, overdue ships, storms and relief while ashore.

**First slice.** Use Track F's timetable, including the closing leg of each circuit. Bake a manifest for both ends of a leg when both list its cargo and the local trade runs from a maker to a buyer, maker to ordinary stall or ordinary stall to buyer. Give the direct pairing twice the weight. Coastal craft and unmatched legs keep the three-hour fluctuations. No new listings or changes to expected arrival counts.

For each matched trading call, gradually release the shipment into the buyer's stock or draw it from the seller's. Peak after 24 hours, then fade over 48 hours as the town consumes or replaces it. This triangular weight leaves a persistent signed average under regular service. Limit the net adjustment to a fifth of the current reserve. Project only this bounded history from the timetable at the observation time. Keep player balance recovery separate so repeated sales can fill the stall and depress the next bid for hours. Measure recovery against the moving no-player control.

Rank-one hubs narrow ordinary swings to 9%. Deepen the existing price bias by 12 percentage points on each side of a trade and allow those lines to swing 35% with stock. Keep distance premiums, spread, small-line step limits, smaller towns and admin overrides. Regional events still shift reserve and value. Compare public-seed event ramps and calm periods on both engines.

**Earlier trial without local boats or substitution.** Run `node tools/economy/route-profit.mjs`. Its final table samples 14 days at half-hour intervals from the script's fixed start, with scheduled trading and calm regional conditions. All prices are soldi per unit. Mean freight is the stock difference from disabling matched legs, across all routes at that port. The dump sells three quarters of the reserve, rounded down, at the first sample. Recovery ends at the first tick with the same stock as an untouched twin.

| Port | Good | Median buy / sell | Mean freight units | Sell range | Dump units | Bid before → after | Hours to recover |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Alexandria | grain | 145 / 130 | -142.7 | 128–132 | 553 | 131 → 99 | 7 |
| Istanbul | grain | 247 / 223 | 60.8 | 213–230 | 355 | 223 → 162 | 5 |
| Venice | grain | 186 / 167 | 10.0 | 166–169 | 468 | 167 → 156 | 5 |
| Burano | grain | 153 / 136 | 0.0 | 129–145 | 38 | 136 → 90 | 3.5 |
| Šibenik | fresh-fish | 114 / 101 | 0.0 | 94–108 | 69 | 101 → 67 | 4 |
| Kalamata | fresh-fish | — / 386 | — | 386–386 | 48 | 386 → 185 | 5 |

A single sack bought at Alexandria's median ask and sold at Istanbul's median bid leaves 78 soldi before sailing costs. The Istanbul dump cuts that bid by 61. Venice's ordinary grain varies by 3 soldi against 16 at Burano. These are tuning examples, with no passage time or other player traffic.

In that earlier model Šibenik uses its existing fish export. Kalamata is a **design-only stress test** using `foodTrial` in `coastal-markets.json`. Consumption keeps all stores empty except for the dumped crates, which disappear at the local recovery rate. There is no ask at empty. The trial measures the marginal bid and excludes substitution dynamics and total sale proceeds.

**Fishing and food implemented.** [Town food and local boats](economy.md#fishing-boats-and-town-food) now use the shared fishing calendar, grouped food projection and marginal sale prices. Spoilage remains deferred until server-owned batches preserve age through transfers, with salting and ledger sinks. No convoy delay is inferred from a quiet hour.

**Measured trial.** Run `php tools/economy/food-trial.php` with backend dependencies installed. Add `--write` to update the shared parity vectors. Over 14 UTC days from 15 December 2026 the 162 boats completed 31,814 trips and landed 131,395 crates. Daylight cancelled 463 lamp trips. PHP and TypeScript check the daily totals by ground type and the balances of seven towns starting empty, with the public regional schedule. These are simulated deliveries before stall capacity limits. Saving balances at four starting ticks and advancing another 17 ticks matched a direct projection in all 4,020 town samples.

**Natural shortages.** In the original trial, automatic replenishment outpaced meals at every town. None of the 675,360 observations qualified as Famished. The [local cart delays and rationing rules](economy.md#fishing-boats-and-town-food) give towns time to draw down real stocks while boats and merchants continue trading.

Run `php tools/economy/food-balance.php` for the timetable control. Add `--weather` for the shared fleet trial or pass a numeric event seed first to vary the cart delays. The trial samples 1,005 towns every half hour for 14 days from 15 December 2026. It carries town balances forward from untouched stores and adds merchant traffic at observation time. There are no player orders, custom assignments or admin overrides. Durations exclude episodes already under way at the start or still open at the end.

| Schedule | Towns affected | Famished at once (min / mean / max) | Complete shortages | Median duration | Longest |
| --- | ---: | ---: | ---: | ---: | ---: |
| Public seed, timetable | 274 | 9 / 19.2 / 32 | 467 | 8 h | 87 h |
| Seed 81, timetable | 255 | 5 / 18.2 / 32 | 422 | 9 h 45 min | 88.5 h |
| Public seed, changing NPC weather | 278 | 10 / 19.7 / 33 | 483 | 8.5 h | 83 h |

**Balance under weather.** The [trial](../tools/economy/weather-trial.php) assigns reproducible six-hour fronts to the game's sea cells. The draw gives 4% storms, 12% rough seas, 16% calm and 68% breezes. Every half hour the trial samples food carriers at their actual positions. Local fishing uses the departure cell. These are synthetic conditions for tuning. The first run with the old 7% household threshold had 143 completely empty town observations. Moving the threshold to 9% cut that to 81 and kept 13,248 of 675,360 observations Famished (1.96%). With the same settings, the timetable control had 12,903 Famished observations (1.91%) and no complete stockouts.

With weather, all affected towns traded fresh fish. Rank 4 accounted for 10,671 Famished observations and rank 1 had none. Six hours after a qualifying observation, 9,103 of 12,966 towns were still Famished (70.2%). After twelve hours, 5,896 of 12,620 were (46.7%). Each denominator excludes arrivals beyond the trial. A long shortage contributes more observations than a short one.

**Duration by disruption.** A shortage starts when every listed staple drops below a quarter reserve. It ends as soon as one reaches a quarter. Under changing NPC weather, 331 complete episodes starting during ordinary local interruptions or outside an interruption had a median duration of 6½ hours. The 127 episodes starting during extended town interruptions had a median of 20 hours. The 25 starting during regional interruptions had a median of 22 hours. A town can recover and run short again during a single disruption.

**Relief passages.** Run `php tools/economy/food-balance.php --weather --voyages | node tools/economy/relief-voyages.mjs` with frontend dependencies installed. Replace `--voyages` with `--both` to print the balance summary on standard error in the same run. The trial uses the game's `arrivalTimes` for a half-loaded brig leaving a major port from rest, following shortest-distance paths along surveyed two-port shipping lanes without stopping. It includes ordinary observations within 300 km and severe ones within 500 km, using the straight-line report radius. Each departure starts on a qualifying half-hour and uses the last half-hour sample at arrival. There were 276 distinct origin and destination pairs. The player's wind stays at 6.5 m/s relative to the overall bearing, so the angle changes on individual legs.

| Player wind | Median passage per route | Still Famished on arrival | Still Famished if the passage fits the report lifetime |
| --- | ---: | ---: | ---: |
| Across the beam | 12 h 53 min | 7,135 / 11,593 (61.5%) | 5,962 / 7,273 (82.0%) |
| Headwind | 16 h 52 min | 5,744 / 11,486 (50.0%) | 4,560 / 6,345 (71.9%) |

These figures assume immediate knowledge of each eligible shortage. They exclude tavern sampling limits, loading time, wind changes on the player's own passage and rival players. The chart gives a direct estimate until the captain plots a course. Neither report lifetime nor ETA reserves a price.

A single coastal catch (four crates) would have cleared the Famished label immediately in 4,520 of 13,248 observations (34.1%). Twelve crates would have done so in 12,022 (90.7%). The tool also replays one delivery on the first Famished tick and follows the town through twelve hours after the carts return. Across 280 complete trials the towns spent 10,060 subsequent half-hours Famished without help, 9,269 after four crates and 7,044 after twelve. A shipment can help even if the town later runs short again.

In the timetable control at Beni Saf the fish bid rose from 135 soldi when the carts fell behind to 237 at 19:00 UTC on 17 December. The market had 11 crates of fish and 10 sacks of grain left. Selling 12 ordinary crates then pays 2,435 soldi and cuts the next bid to 178. Alternatively, 16 sacks of grain lift the shortage through the end of the delay. With no player delivery the market recovers on its own.

**Empty-stall stress test.** At Kalamata's empty fresh fish stall, the reserve was 64 crates and both substitutes were empty. The trial varied a single delivery at the opening tick, before commercial stock and with no catch bonus. All prices are soldi.

| Crates delivered | Total paid | Next bid per crate |
| ---: | ---: | ---: |
| 0 | 0 | 386 |
| 1 | 386 | 376 |
| 5 | 1,826 | 333 |
| 10 | 3,389 | 281 |
| 16 | 4,932 | 223 |
| 24 | 6,683 | 213 |
| 48 | 11,486 | 185 |

---

## Later: Black Sea and Atlantic expansions

[Decided](decisions.md#2026-12-17--mediterranean-first-black-sea-and-atlantic-are-later-expansions): not before the Mediterranean is balanced and polished. Each sea opens as an expansion that could bring a new faction (possibly as DLC). Until then the Bosphorus stays closed, and a chart note can say so in the world's terms.

---

## Open questions for the maintainer

1. **Fleet size growing with progress.** The maintainer likes the idea but worries about balance and grind. Proposal, to decide before it is built (not part of phases 0–3):
   - Grow the limit with **renown**, a fleet score that only goes up (voyages completed, distinct ports visited, trades, krakens fought), not with faction standing. Standing goes up and down and changes sign when a player switches faction, so a limit tied to it would take captains away.
   - Base 3, with a 4th and 5th captain at renown levels a regular player reaches in about one and three weeks of short sessions, and a hard cap of 5 or 6 for server load and for fairness. From the third, each captain is still paid for from the bank, so silver slows growth as well.
   - Never remove a captain when a limit would fall. The player just cannot commission another.
   - Validate with a small progression script beside [`tools/economy/route-profit.mjs`](../tools/economy/route-profit.mjs) and a playtest log before choosing the numbers. If it feels grindy, lower the thresholds rather than adding more steps.
