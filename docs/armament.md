# Fitting a gun deck

Dock at a Mediterranean town, go ashore and choose **Shipyard**. Each purchase fits a permanent pair, one gun on each side at the next station. The yard shows available crew, the remaining cargo capacity, and the change in speed under full sail in a 10 m/s beam wind. There is no removal or resale. Guests on the shared sea can inspect the options. Solo captains pay from the same purse as their market orders.

| Pair | Price | Installed mass | Gunners | Nominal range | Reload |
| --- | ---: | ---: | ---: | ---: | ---: |
| 4-pounders | 64 silver | 1,440 kg | 6 | 450 m | 22 s |
| 6-pounders | 96 silver | 2,160 kg | 8 | 550 m | 30 s |

The brig has three stations on each side and 20 gunners. Two heavy pairs leave too few gunners for a third pair. One heavy and two light pairs fit, occupying 5,040 kg and leaving 114,960 kg for cargo. In the yard's reference conditions the brig goes from 12.44 kn empty to 12.36 kn with this battery and no cargo. Use an extra light pair in place of the heavy one to carry another 720 kg. Guns affect turning, acceleration and sailing speed through the existing load calculation. Boarding, joining again and continuing a saved voyage keep the weight.

The [gun catalogue](../shared/data/ships/guns.json) lists single-gun values, separate from the island demo's old cannons outfit. The lateen coaster has one station per side and six gunners. The three-masted trader has four stations per side and 28 gunners. The current Mediterranean shipyard serves captains sailing the brig. The catalogue also defines the next hulls' limits. All figures are tuning defaults. The range, reload and damage fields are reserved for future encounters. Powder and round shot are ordinary cargo. There is no firing or ammunition consumption yet.

## Orders and recovery

Send an ordinary [market refit order](api.md#markets) with one pair as the unit. For example, the first light pair uses `commodity: "gun-4-1"` and `total: 6400` soldi. The last number is the station. A new request for an already fitted id returns `already_fitted`. A stale order for the other calibre in that station, a skipped station or a full battery returns `gun_station`. Insufficient crew returns `gun_crew`. An overweight order returns `hold_full`. Changing the quoted total returns `price_changed`.

The existing [shipyard transaction](economy.md#mediterranean-shipyards) locks the captain, checks the receipt and locks the live ship, voyage, owned items and cargo. It checks the current hull, berth, lease, station, crew, price and purse. Item ownership, the single debit to the shipyard, receipt, movement flags and total load commit together. A failed capacity check rolls back the transaction including any first commission, so unloading and retrying is safe. A retry of a successful order with the same command id and payload returns the original receipt. Fitting does not change port stock or cargo cost basis.

Each captain has one active ship. The shipyard stores one item per station in the captain's existing equipment inventory. In the movement and voyage snapshots, flags 1 and 2 still mean sweeps and canvas. The next four two-bit fields encode a light or heavy pair in station order. The server combines installed mass and cargo before rounding the load to thousandths of the original hull capacity. The owner receives `sea.refits` and `sea.loadPermille`. Nearby players receive only the number of fitted pairs as optional `gunPairs` on a roster entry. Both live and away views use the current ship equipment because a previous voyage can predate a purchase at the yard. Local rendering adds the guns and ports when the ship loads and after a confirmed purchase. The solo save records each receipt with the updated purse in one write.

This change uses existing columns. Deploy matching server and client versions together. A pre-armament client rejects unknown equipment in sync responses. To suspend sales after purchases exist, keep the gun-aware reader, ledger audit and load handling in service. Downgrading to a build unaware of guns would ignore weight and flag the paid items as unknown. Keep all receipts, ledger lines and equipment rows.

## Verification

Run the focused shipyard and refit PHPUnit tests, the shipyard, inventory and protocol Vitest tests, and `node tools/sailing/check-parity.mjs`. The latter compares 1,500 movement checkpoints across the three hulls, including a brig with the full mixed battery. The browser check `make journeys E2E_ARGS=journeys-shipyard` buys a pair in Venice at phone width, boards and reloads, then checks the station count and remaining silver.
