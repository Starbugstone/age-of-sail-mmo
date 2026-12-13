# Merchant raids and reputation

## Play the pirate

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

The two demo factions are **Merchants** and **Pirates**. A new captain starts with the Merchants at 0 reputation. A negative score makes the captain a Pirate. At 0 or above the captain belongs to the Merchants, with Neutral standing until the score reaches 25 and Trusted standing from 25 onwards. Sinking or capturing the Red Kestrel earns 15 points per victory, up to 100. For example, a new captain who raids once drops to −25. Two victories bring that score to +5.

The [demo snapshot](../shared/data/economy/lab-settlement-control.json) gives Velastra to the Merchants and Torre Grigia to the Pirates as examples. Both factions can dock and trade at both ports. Changing your reputation or reloading a voyage never changes the owner. The demo has no player targets or simulated faction wars.

In the online game the [server will decide settlement control](api.md#settlement-control-and-faction-wars) and publish changes after faction wars. The [full game design](game-design.md#factions-and-port-access) adds factions and separate entry rules for some ports.

## Settlement and recovery

The [lab authority](../frontend/packages/trade-lab/src/authority.ts) accepts a merchant ID and the next action ID. The [raid rules](../frontend/packages/trade-lab/src/piracy.ts) check the fixed merchant roster, current simulation positions, elapsed sailing time, hull, cargo space and outstanding activities again at confirmation. If the target has sailed away or the order is stale, nothing changes.

A successful command advances the action ID and applies the order’s purse, hold, hull, reputation and recovery changes in one voyage save. Stored goods stay ashore. Replaying a successful order cannot grant another prize. Patrol reputation settles with the bounty and crew victory count. Merchant damage follows the saved recovery time by identity. Reloading restarts merchant routes and clears the moving pursuit, so choose the merchant again. Offline time does not clear a cooldown.

Older v1 saves start with neutral reputation and no raided merchants. Loading with an older client can drop these fields on the next save. No database migration or locks apply to this single-tab demo. Blocked storage leaves changes in memory only and concurrent tabs can overwrite each other. An online implementation would need authoritative NPC positions, server time and a transaction that locks the captain, ship, hold and target, checks the unique action receipt and commits the settlement and receipt together. For a sale or bribe, lock the purse and any merchant stock touched in the same fixed order on every request. Debit and credit the same amount in integer minor units, including the NPC counterparty. Transfer a good once between owners. Record generated loot separately as an explicit source. A failed transaction would roll back the entire order. Never import local voyage results into online accounts.

[Tests](../frontend/packages/trade-lab/src/piracy.test.ts) exercise validation, repeat orders, reloads, cooldowns, hull ownership and recovery through a patrol victory.
