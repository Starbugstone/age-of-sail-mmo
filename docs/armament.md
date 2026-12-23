# Fitting a gun deck

Dock at a Mediterranean town, go ashore and choose **Shipyard**. Each purchase fits a permanent pair, one gun on each side at the next station. The yard shows available crew, the remaining cargo capacity, and the change in speed under full sail in a 10 m/s beam wind. There is no removal or resale. Guests on the shared sea can inspect the options. Solo captains pay from the same purse as their market orders.

| Pair | Price | Installed mass | Gunners | Nominal range | Reload |
| --- | ---: | ---: | ---: | ---: | ---: |
| 4-pounders | 64 silver | 1,440 kg | 6 | 450 m | 22 s |
| 6-pounders | 96 silver | 2,160 kg | 8 | 550 m | 30 s |

The brig has three stations on each side and 20 gunners. Two heavy pairs leave too few gunners for a third pair. One heavy and two light pairs fit, occupying 5,040 kg and leaving 114,960 kg for cargo. In the yard's reference conditions the brig goes from 12.44 kn empty to 12.36 kn with this battery and no cargo. Use an extra light pair in place of the heavy one to carry another 720 kg. Guns affect turning, acceleration and sailing speed through the existing load calculation. Boarding, joining again and continuing a saved voyage keep the weight.

The [gun catalogue](../shared/data/ships/guns.json) lists single-gun values, separate from the island demo's old cannons outfit. The lateen coaster has one station per side and six gunners. The three-masted trader has four stations per side and 28 gunners. The current Mediterranean shipyard serves captains sailing the brig. The catalogue also defines the next hulls' limits. All figures are tuning defaults. Powder and round shot remain ordinary cargo on a voyage.

## Practice against another captain

Two equipped captains can [offer a duel](duels.md) on the shared sea. Bring a powder keg and a crate of round shot for every ten shots. Each captain has a separate supply. Opening the pair lightens the ship immediately. The next broadside uses the rounds already open first.

Watch the range and the turn cue above **Fire**. **On target** estimates where the opposing ship will be when the shot arrives. A **Risk shot** can leave the guns and still go wide. Both sides reload separately, so a captain who turns can bring fresh guns to bear. Use **Heave to** to slow down or steer away to break contact. The view button switches between framing the duel and following your own ship.

## Gunnery practice

Choose **Menu** → **Gunnery practice** from the helm or open `?practice=guns`. The practice brig pivots under oars in open water. The coloured pennants and circles mark four moored targets. The aim is to disable each one before spending 18 rounds. Sink the hulk or strike its sail. The two numbers show how much damage each part can still take.

| Action | Touch or mouse | Keyboard |
| --- | --- | --- |
| Select an intact target | Arrows beside the name | Q or E |
| Centre the camera | Tap the target name | |
| Bring the nearer battery to bear | Hold a curved arrow | A or D, left or right arrow |
| Aim at hull or sail | Hull or Sail | 1 or 2 |
| Fire the indicated side | Fire | F |
| Hide or restore controls | Eye | H |
| Instructions and restart | Question mark | ? |

Wait for the bearing cue and let the turn settle. **Fire wide** orders a shot at the edge of the crew's traverse. Each gun spends one ball and one powder charge on the order, even if it misses. Solid dots indicate loaded guns, rings show a reload and dashes mean the target is out of reach. Each station reloads independently. Try the port guns on Mistral while the starboard crew reloads after Sirocco. Only the 6-pounder reaches Tramontana at 475 m.

The [practice manifest](../shared/data/pve/gunnery.json) sets the initial position, loadout, target bearings and ranges. The [drill](../frontend/apps/ocean-lab/src/atlas/gunnery/drill.ts) uses the fitted gun catalogue, bearing, turn rate and a deterministic scatter sequence. Guns fire in order. The score changes as shots reach the target. Reframing the camera or changing graphics quality cannot alter the shot. The [woodwork and canvas](../frontend/apps/ocean-lab/src/atlas/gunnery/hulk.ts) are original procedural meshes and painted textures. Muzzle positions come from the ship's fitted hardpoints. The effects use the existing credited recordings and sea spray.

Practice starts fresh in memory. Restarting or closing it discards the drill. The online build retains the normal entry screen, then skips voyage allocation and market requests in the practice tab. The original voyage follows the usual [offline rules](movement-sync.md#offline-voyages). Practice gives no rewards and cannot fire into the shared sea.

## Orders and recovery

Send an ordinary [market refit order](api.md#markets) with one pair as the unit. For example, the first light pair uses `commodity: "gun-4-1"` and `total: 6400` soldi. The last number is the station. A new request for an already fitted id returns `already_fitted`. A stale order for the other calibre in that station, a skipped station or a full battery returns `gun_station`. Insufficient crew returns `gun_crew`. An overweight order returns `hold_full`. Changing the quoted total returns `price_changed`.

The existing [shipyard transaction](economy.md#mediterranean-shipyards) locks the captain, checks the receipt and locks the live ship, voyage, owned items and cargo. It checks the current hull, berth, lease, station, crew, price and purse. Item ownership, the single debit to the shipyard, receipt, movement flags and total load commit together. A failed capacity check rolls back the transaction including any first commission, so unloading and retrying is safe. A retry of a successful order with the same command id and payload returns the original receipt. Fitting does not change port stock or cargo cost basis.

Each captain has one active ship. The shipyard stores one item per station in the captain's existing equipment inventory. In the movement and voyage snapshots, flags 1 and 2 still mean sweeps and canvas. The next four two-bit fields encode a light or heavy pair in station order. The server combines installed mass and cargo before rounding the load to thousandths of the original hull capacity. The owner receives `sea.refits` and `sea.loadPermille`. Nearby players receive only the number of fitted pairs as optional `gunPairs` on a roster entry. Both live and away views use the current ship equipment because a previous voyage can predate a purchase at the yard. Local rendering adds the guns and ports when the ship loads and after a confirmed purchase. The solo save records each receipt with the updated purse in one write.

This change uses existing columns. Deploy matching server and client versions together. A pre-armament client rejects unknown equipment in sync responses. To suspend sales after purchases exist, keep the gun-aware reader, ledger audit and load handling in service. Downgrading to a build unaware of guns would ignore weight and flag the paid items as unknown. Keep all receipts, ledger lines and equipment rows.

## Verification

Run the focused shipyard and refit PHPUnit tests, the shipyard, inventory and protocol Vitest tests, and `node tools/sailing/check-parity.mjs`. The latter compares 1,500 movement checkpoints across the three hulls, including a brig with the full mixed battery. The browser check `make journeys E2E_ARGS=journeys-shipyard` buys a pair in Venice at phone width, boards and reloads, then checks the station count and remaining silver.

`make journeys E2E_ARGS=journeys-gunnery` exercises both sides at phone width, in-flight input, hull and sail damage, restart and isolation from the saved voyage. The focused drill tests check the full course, ammunition exhaustion, partial reloads, limited range and arrival timing.

## Fight the Kraken

Choose **Menu** → **Fight the Kraken** or open `?practice=kraken`. The brig starts about 42 m from the creature, sails furled. It carries three guns on each side and 60 rounds for the fight. Drag to look around. The camera follows the creature independently of your heading.

Tap the sea or the speaker to hear the Kraken. A low call accompanies the rise. Listen for a rising screech before a slam or a shorter snarl before a grab. The dive has no attack cry. The on-screen warning and countdown remain available with sound off or reduced motion on.

- **Fire.** Hold a curved arrow or A or D to pivot. Wait for the gold fire control, then tap it or press F. Only loaded guns in range will fire. At close range a full broadside takes 14 of the Kraken’s 182 strength. The two 4-pounders on each side reload in 22 seconds and the 6-pounder in 30. Swing the other side into line while they reload.
- **Defend.** A warning names the attack and counts down to impact. A ring of broken water marks the threatened circle and an arrow points to it when it is out of view. Sail clear or brace with B in the last five seconds. Before that the button counts down to the moment when bracing will cover the blow. Bracing cuts the damage to one quarter, rounded up. An unbraced grab holds the brig for five seconds. A hit during the warning or hold breaks the grip.
- **Repair.** R orders a patch. Keep clear of the next strike for seven seconds to restore up to 24 hull. A hit interrupts the work and leaves the kit available. The brig carries three kits. A crew busy bracing or repairing cannot work the guns.
- **Escape.** Set sail twice with **+** or W, or use **Oars** or O. The clear-water bearing points outwards. Keep the remaining distance falling until it reaches zero. The wind comes from about 100°. If the brig stalls head to wind, turn across the wind or row. The original hunting ground stays in place even as the Kraken pursues you.

Press **?** for instructions or open `?practice=sighting` to watch the [animation](provenance/kraken.md). The fight continues through successive attacks until the brig escapes or sinks, or the Kraken yields. Victory displays an example 120 silver prize. All results, including the prize, belong only to this practice run.

The [rules](../shared/data/pve/kraken.json) and [fixed-step encounter](../frontend/apps/ocean-lab/src/atlas/kraken/battle.ts) control the exercise. See [local combat and the shared event](pve.md#local-kraken-exercise) for timing and authority.

## Kraken hunt on a solo voyage

Two Kraken are always marked on the chart (**M**) of a solo voyage too. Bring fitted guns, powder and round shot, then sail into the ring. The orders are those of the shared hunt below. He pays 120 silver, dives for ten minutes after each hunt and can be fought again. See the [solo rules](pve.md#solo-kraken-hunt).

## Shared Kraken hunt

On the shared Mediterranean, check **M** or a nearby tavern for a [hunt](pve.md#online-kraken-hunt). Fit guns and put both powder and round shot in the hold before setting out. Every live signed-in captain inside an open ground with a free place joins automatically. Joining costs nothing. **Fire** spends one round per loaded gun in range. When necessary it opens a powder keg and a crate of round shot for ten rounds. Both sides use that supply. Any unused open rounds expire when you leave. Unopened goods stay aboard.

Steer until the side shown bears, then tap **Fire**. **Brace** in the last five seconds before a blow, or steer clear of its target. **Patch** uses one kit on completion. To withdraw, raise sail or use **Oars** and follow the bearing out of the circle. A sunk crew still shares a victory. Withdrawing forfeits the prize and closes the hunt to that captain for the rest of the window. Closing the tab leaves the ship vulnerable until the movement lease expires.
