# Pirates and reputation

## Mediterranean faction signals

Open **Ships** at the helm, or press **N**. Filter by **Pirates** to find black flags and red sails, or **Merchants** to find traders, escorts and pilots. The same orders open when you tap or right-click a visible NPC. Follow to get within 1,500 m. Merchants share news with Merchant and neutral fleets, pirates only with Pirate fleets. Everyone else answers angrily and withhold routes and cargo tips. Public market prices remain visible. Review the projected standing and silver before you confirm. Cancelling a faction signal costs nothing. An armed pirate can separately demand a toll. Captains and guests can exchange greetings but cannot be targeted by faction orders.

Convoy escorts, raiders and prize runners are armed. Escorts treat Pirate fleets as rivals. Raiders and prize runners treat Merchant and neutral fleets as rivals. Each challenges the closest rival in sight within 800 m, including your ship only in isolated water. Your position must be more than 12 km from every port approach and berth and more than 2.5 km from shore. Both boundaries are sheltered. Docked captains and visitors ashore are always safe. You can still hail and report pirates in sheltered water. NPC crews can still challenge one another. The helm warns you when you are challenged. **Nearby ships** shows whom each crew challenges. Only an explicit refusal or demand for tribute can start a firefight with an NPC. Other players never become targets.

| Target | Signal | Reputation | Silver |
| --- | --- | ---: | ---: |
| Pirate | Report pirate | +15 | 3.00 |
| Pirate | Sell convoy route (Pirate and neutral fleets) | −10 | 1.50 |
| Merchant | Signal safe passage (Merchant and neutral fleets) | +10 | 1.50 |
| Merchant | Demand tribute | −15 | 3.00 |

All captains on your account share one faction, reputation, daily reward limit and both cooldowns. Only the captain who sends the signal receives the silver. Every fleet starts [neutral at 0](#fleet-standing-steps). Demand tribute to move towards the Pirates. Report pirates to move towards the Merchants. Both orders work from any side. At +25, **Guide the convoy** replaces Signal safe passage and pays 5 silver. At −25, **Broker a prize** replaces Sell convoy route and pays 5 silver. The premium applies from your next signal and lasts while you keep the faction's trust. Reputation stops at ±100. Your first six signals per UTC day pay silver, then only reputation can change. Wait 30 seconds between orders and three minutes before signalling the same ship again. No signal changes another ship, port ownership, prices or cargo.

The [roster](../shared/data/world/mediterranean/merchants.json) combines original ship names, home ports, twelve crew roles and sail dyes with the game's three existing rigs and painted pirate flag. Each vessel keeps its role and faction when an administrator moves or renames it. Three in every twelve scheduled crews fly pirate colours. Pirates draw names from a separate register. They circle offshore without docking or carrying market deliveries, even after reassignment. The public market carriers keep their existing slots. Solo and shared play use the same [terms](../shared/data/economy/factions.json) and timetables. The solo save keeps standing and the latest receipt with the purse in `maestrale.solo.trade.v1`. Guest play uses page memory only. Neither can transfer earnings to an account.

### Fleet standing steps

Standing belongs to the account, never to one captain. It is one scale from −100 to +100. Below 0 the fleet moves towards the Pirates, above 0 towards the Merchants.

| Reputation | Label | Side |
| --- | --- | --- |
| −100 to −25 | Pirates · Trusted | Pirates |
| −24 to −15 | Pirates | Pirates |
| −14 to −1 | Neutral · Leaning Pirate | Neutral |
| 0 | Neutral | Neutral |
| +1 to +14 | Neutral · Leaning Merchant | Neutral |
| +15 to +24 | Merchants | Merchants |
| +25 to +100 | Merchants · Trusted | Merchants |

`member` (15) and `trust` (25) in the [shared terms](../shared/data/economy/factions.json) set the steps. From 0, one report or one demand for tribute joins a side. Signal safe passage and Sell convoy route only make the fleet lean. The two member steps are 30 points apart and the strongest signal moves 15, so a single signal can leave a side but never reach the other one. The server rejects terms that break this rule.

A rule asks for the side, not for the sign of the score:

| Situation | Pirate fleet | Neutral fleet | Merchant fleet |
| --- | --- | --- | --- |
| Report pirate, Demand tribute | Yes | Yes | Yes |
| Signal safe passage | No | Yes | Yes |
| Sell convoy route | Yes | Yes | No |
| Merchant crews share news and passages | No | Yes | Yes |
| Pirate crews share tips | Yes | No | No |
| Pirate patrols challenge and demand tolls | No | Yes | Yes |
| Convoy escorts challenge | Yes | No | No |
| Market notes with other fleets | Pirate, neutral | All | Merchant, neutral |

`hostile` in the shared terms lists the sides each NPC faction treats as rivals. It drives challenges, tolls, refused hails and [offline departure](#offline-departure). [Shared samples](../shared/data/economy/standing-parity.json) check the steps, signals and rivals in PHP and TypeScript. Stored scores keep their value, and no migration is needed.

### Pirate tolls

A signed-in Merchant or neutral fleet's ship at sea has 45 seconds to answer an armed patrol that demands silver. The server checks the same ten nearby ships and the closest rival within 800 m. A live captain can receive a demand while following a plotted course, at anchor or fishing in exposed water. Refusing while still in one of those activities closes the offer without starting a fight. Docking, sailing an offline voyage or joining the Pirates excludes the ship. Guests and solo captains keep the warning alone.

**Pay toll** buys five minutes of safe passage for this captain with that patrol. **Refuse toll** can start an [armed pursuit](npc-combat.md) in open water. If you sail on without answering, the offer expires quietly. A patrol waits three minutes before another attempt after an unanswered or skipped challenge. A patrol that gives chase waits at least a minute beyond the scheduled end of the fight. A merchant sailing closer cannot cancel an existing offer while the patrol remains in sight and in range. Entering shelter prevents new demands. An open demand remains valid until its original deadline while the other eligibility checks still hold. Rejoining in range can restore an open demand with its original deadline.

You have a 15-second head start. Use the escape bearing and distance under the hull gauges to steer clear. Sailing 900 m from where the pursuit began or putting 1,100 m between the ships ends it. A nearby escort can aid a merchant. **Demand tribute** on a merchant ship and its escort can turn on you instead. An exchange costs real powder and round shot. Your next chase starts with the hull you bring home. [Repairs](npc-combat.md#bringing-a-damaged-ship-home) cost one silver per point at any shipyard.

The [tuning defaults](../shared/data/economy/factions.json) currently offer a toll on every eligible challenge. The price is 20% of the purse at demand time, rounded down to whole soldi and bounded between 5 and 100 silver. Below 5 silver the patrol instead takes whole units from the hold worth at most 5 silver at catalogue prices. It takes the lightest units first, then the more valuable among equal weights, then commodity ID. Goods too dear for the remaining allowance stay aboard. A seizure grants the same passage. An empty or unsuitable hold loses nothing. The fleet bank and entrepôt are always safe. See [settlement](economy.md#pirate-toll-settlement).

### Patrols and access

The [generator](../tools/world/mediterranean/patrols.mjs) places a patrol circle for each pirate off the fairway it watches. Every circuit stays over 100 m from merchant tracks and over 31 m from shore. A route number identifies the water being watched. The original vessel number selects the station on that route. PHP and TypeScript use the same centre, radius, period (1,500 ms per metre of radius) and start time. The server uses this position for visibility, contact and signal range. Deploy the timetable, server and client together. No new database migration is needed.

Both the server and solo game check the access list for each signal against the current reputation before payment. The same policies can be assigned to future zones. `open` admits every side, `merchantsOnly` and `piratesOnly` admit members of one side, and `notPirates` and `notMerchants` also admit neutral fleets. Unknown policies deny access. No current Mediterranean port or sea area is restricted. Future chart previews and server admission checks must use the same policy.

### Offline departure

**Ships** marks protected ships **under way, offline**. You can follow their course. Hails require a live recipient, and faction orders including tribute require a negative NPC id matched to the server timetable. No shared-sea command boards, damages or loots another player. The island demo's combat and chase are local only.

The helm must be clear of active combat before an offline voyage can begin. For [offline safety](movement-sync.md#offline-safety), the server checks all scheduled ships in the local search before the ten-ship display limit. It uses the fleet's current rivals: Merchant crews for a Pirate fleet, pirates for a Merchant or neutral fleet. The [shared terms](../shared/data/economy/factions.json) set these defaults in priority order.

| Refusal | Server observation |
| --- | --- |
| `offline_encounter` | **Isolated water only.** Armed rival within challenge range (800 m inclusive). This conservative check applies even if another ship draws the visible warning. |
| `offline_pursued` | **Isolated water only.** Armed rival still within hail range (1,500 m inclusive). |
| `offline_hostile` | **Isolated water only.** Any rival within `offlineHostileKm` (3 km inclusive), including unarmed lookouts. |
| `offline_cooldown` | Less than `offlineCooldownS` (120 s) since this ship's last observed armed challenge. Entering shelter does not erase this cooldown. At exactly 120 s it ends. |

An observed challenge in isolated water starts the cooldown. An NPC fight renews it through resolution, including a retreat into shelter. The server checks the ship’s position again for predicted lease expiry and explicit departure. Once a safe departure succeeds, passing patrols cannot start a challenge or restart the clock.

### Shared sea settlement

Signed-in captains read `GET /api/v1/movement/factions` and send `POST` to the same path with only `commandId`, `epoch`, `sequence`, negative NPC `targetId` and `action` (`report`, `inform`, `warn` or `menace`). Use the tab's `X-Maestrale-Captain` pin. The response has the current standing and, for a successful order, the original receipt. After a lost reply retry the same order, even after rejoining. A reused key with changed fields or a new order with an old sequence fails. Signed-in movement sync replies include the fleet standing. An open dialog updates on the next sync. A new signal from another tab cancels an unconfirmed offer.

One transaction locks the account’s `fleet_standing` row first, then the owned captain. It checks the account and any existing receipt, then locks the movement actor and voyage. The server verifies the live epoch and lease, evaluates position and nearby scheduled NPCs at server UTC, and checks the target's latest assignment revision under lock. It derives faction, range, cooldowns and reward before loading locked inventory. The captain lock serializes signals with the market. The normal starter grant, if needed, precedes the signal in that transaction. Each paid receipt has one positive silver line with counterparty `signal:<action>`. Unpaid receipts have no ledger entries. A refusal, full purse or database failure rolls back the entire order.

The first signal creates the account row. Until then the fleet is neutral. The row holds reputation, sequence, the paid count for the last signal’s UTC day, its time and the six most recent targets and times. Two orders at the same sequence compete for one slot. The loser gets `standing_changed`. A retry with the original key returns the captain’s receipt and current fleet standing.

Back up the database and pause signals. Run migration `20261217114110` before deploying the server and client. All fleets start neutral. Old receipts remain for retries and ledger checks. To roll back, pause signals, restore the previous code and run `down()`. It drops only the fleet table. The older server reads each captain’s last signal receipt again. Restore the backup for the exact pre-deploy state.

## Island laboratory fixture

The following raid and combat orders belong to the separate island test scene.

### Play the pirate

Right-click the visible hull or rig of an NPC merchant, or tap the ship on a touchscreen. The menu names the ship and shows its bearing and range. Choosing **Piracy** and selecting a merchant by name opens the same orders. Press Escape to close the menu and keep your course. A tap on open sea still plots a waypoint.

Beyond 110 m, choose **Follow at full sail** to replace the course and steer toward the moving ship. Stop following to keep your current sail plan and take over the helm. Steering, changing sails or setting a different destination also ends the pursuit. The usual shallow-water and waypoint checks still apply. The autopilot furls on close approach, and the merchant keeps sailing.

Cast off, weigh anchor and stow the nets before giving orders. A [Red Kestrel encounter](pve.md) takes priority. Following, passing and colliding never start a raid. Within 110 m choose an order and review its terms. The four named merchants are NPCs.

| Order | Result in the demo | Limits |
| --- | --- | --- |
| Attack | Confirm an immediate raid for 4 casks of wine. Lose 8 hull points and 25 reputation. The merchant keeps sailing with visible damage. | Requires at least 9 hull points and room for 320 kg. |
| Trade | Buy one cask of wine for 2.80 silver or sell one for 2.20 silver. | Requires room for 80 kg and payment to buy, or wine aboard to sell. |
| Menace | Confirm a demand for 2 casks of wine. Lose 10 reputation. Both hulls stay intact. | Requires room for 160 kg. |
| Bribe | Pay 15 silver to recover up to 10 reputation. | A bribe can bring reputation up to 25. |

A successful attack or threat blocks both hostile orders against that merchant for 180 sailing seconds. Bribes have a separate 180-second wait per merchant. Trade remains available during recovery.

### Factions

The two demo factions are **Merchants** and **Pirates**. The demo keeps its own score in the local voyage and uses the same [steps](#fleet-standing-steps). A new captain starts neutral at 0, becomes a Pirate at −15, joins the Merchants at +15 and is Trusted from +25. Sinking or capturing the Red Kestrel earns 15 points per victory, up to 100. For example, a new captain who raids once drops to −25 and is a Pirate. Two victories bring that score to +5, which is neutral.

The [demo snapshot](../shared/data/economy/lab-settlement-control.json) gives Velastra to the Merchants and Torre Grigia to the Pirates as examples. Both factions can dock and trade at both ports. Changing your reputation or reloading a voyage never changes the owner. The demo has no player targets or simulated faction wars.

In the online game the [server will decide settlement control](api.md#settlement-control-and-faction-wars) and publish changes after faction wars. The [full game design](game-design.md#factions-and-port-access) adds factions and separate entry rules for some ports.

### Settlement and recovery

The [lab authority](../frontend/packages/trade-lab/src/authority.ts) accepts a merchant ID and the next action ID. The [raid rules](../frontend/packages/trade-lab/src/piracy.ts) check the fixed merchant roster, current simulation positions, elapsed sailing time, hull, cargo space and outstanding activities again at confirmation. If the target has sailed away or the order is stale, nothing changes.

A successful command advances the action ID and applies the order’s purse, hold, hull, reputation and recovery changes in one voyage save. Stored goods stay ashore. Replaying a successful order cannot grant another prize. Patrol reputation settles with the bounty and crew victory count. Merchant damage follows the saved recovery time by identity. Reloading restarts merchant routes and clears the moving pursuit, so choose the merchant again. Offline time does not clear a cooldown.

Older v1 saves start with neutral reputation and no raided merchants. Loading with an older client can drop these fields on the next save. No database migration or locks apply to this single-tab demo. Blocked storage leaves changes in memory only and concurrent tabs can overwrite each other. An online implementation would need authoritative NPC positions, server time and a transaction that locks the captain, ship, hold and target, checks the unique action receipt and commits the settlement and receipt together. For a sale or bribe, lock the purse and any merchant stock touched in the same fixed order on every request. Debit and credit the same amount in integer minor units, including the NPC counterparty. Transfer a good once between owners. Record generated loot separately as an explicit source. A failed transaction would roll back the entire order. Never import local voyage results into online accounts.

[Tests](../frontend/packages/trade-lab/src/piracy.test.ts) exercise validation, repeat orders, reloads, cooldowns, hull ownership and recovery through a patrol victory.
