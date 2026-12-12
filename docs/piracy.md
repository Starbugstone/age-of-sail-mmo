# Merchant raids and reputation

## Play the pirate

Open **Piracy** and select a named NPC merchant. The panel shows its type, distance and bearing. **Follow at full sail** replaces the current course and steers toward the moving ship. Stop following to keep your current sail plan and take over the helm. Steering, changing sails or setting a different destination also ends the pursuit. The usual shallow-water and waypoint checks still apply. The autopilot furls on close approach, and the merchant keeps sailing.

Within 110 m, choose **Raid**, check the target and costs, then **Confirm raid**. Following, passing and colliding never start a raid. The demo resolves the raid immediately. It needs room for 320 kg and at least 9 hull points. Cast off, weigh anchor and stow the nets first. A [Red Kestrel encounter](pve.md) takes priority over merchant raids.

| Consequence | Demo default |
| --- | --- |
| Loot | Add 4 casks of wine to the active hold. Sell or store them at either port. |
| Resistance | Lose 8 hull points on the active ship. |
| Merchant reputation | Lose 25 points, down to a minimum of −100. |
| Target | Keeps sailing with visible damage. The same merchant is unavailable for another raid for 180 sailing seconds. |

### Factions

The two demo factions are **Merchants** and **Pirates**. A new captain starts with the Merchants at 0 reputation. A negative score makes the captain a Pirate. At 0 or above the captain belongs to the Merchants, with Neutral standing until the score reaches 25 and Trusted standing from 25 onwards. Sinking or capturing the Red Kestrel earns 15 points per victory, up to 100. For example, a new captain who raids once drops to −25. Two victories bring that score to +5.

Velastra and Torre Grigia accept both factions. The [full game design](game-design.md#factions-and-port-access) adds factions and restricts entry to some ports by faction. This demo has no player targets.

## Settlement and recovery

The [lab authority](../frontend/packages/trade-lab/src/authority.ts) accepts a merchant ID and the next action ID. The [raid rules](../frontend/packages/trade-lab/src/piracy.ts) check the fixed merchant roster, current simulation positions, elapsed sailing time, hull, cargo space and outstanding activities again at confirmation. If the target has sailed away or the order is stale, nothing changes.

A successful command advances the action ID, applies damage, adds cargo, changes reputation and records the target's recovery time in a single voyage save. Silver and stored cargo stay unchanged. Replaying a successful order cannot grant another prize. Patrol reputation settles with the bounty and crew victory count. Merchant damage follows the saved recovery time by identity. Reloading restarts merchant routes and clears the moving pursuit, so choose the merchant again. Offline time does not clear a cooldown.

Older v1 saves start with neutral reputation and no raided merchants. Loading with an older client can drop these fields on the next save. No database migration or locks apply to this single-tab demo. Blocked storage leaves changes in memory only and concurrent tabs can overwrite each other. An online implementation would need authoritative NPC positions, server time and a transaction that locks the captain, ship, hold and target, checks the unique action receipt and commits the settlement and receipt together. A failed transaction would roll back the entire order. Never import local voyage results into online accounts.

[Tests](../frontend/packages/trade-lab/src/piracy.test.ts) exercise validation, repeat orders, reloads, cooldowns, hull ownership and recovery through a patrol victory.
