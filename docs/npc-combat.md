# Naval combat with NPC captains

On the shared Mediterranean, a signed-in captain of a Merchant or neutral fleet can **Pay toll**, **Refuse toll** or keep sailing. Paying buys safe passage from that patrol for five minutes. Letting the demand expire costs nothing. An explicit refusal can start a pursuit. **Demand tribute** can bring a convoy escort into action if the order leaves your fleet on the [Pirate side](piracy.md#fleet-standing-steps).

**You can always try to sail away, even in an unarmed ship.** You have a 15-second head start. The helm suggests a bearing and distance. **Row clear** means the wind is too close to the suggested heading for the sails to draw. Use **Oars** or steer onto a reach. Reaching either of these distances ends the fight.

| Escape route | Distance |
| --- | ---: |
| From your position when the pursuit began | 900 m |
| From the opposing ship | 1,100 m |

If you choose to fight, turn your broadside towards the enemy and fire when the guns bear. Watch for the opposing crew turning to fire. Each shot costs real ammunition. **Hits carry over to the next pursuit, even if you win or sail clear.** The result awards no silver, cargo, ship or standing. The original [faction order](piracy.md) keeps its normal cost or reward.

## Bringing a damaged ship home

The result shows your starting hull and the points left after the last hit. At zero you still lose the fight. Once the pursuit ends, the crew makes an emergency patch if you have fewer than 35 points, bringing you back to 35. A ship that finished at 40 stays at 40. Rejoining, waiting in port and changing captains leave each ship’s condition intact.

**You can keep sailing and trading.** Damage reduces how many more hits you can take. It does not cut speed, destroy cargo or charge your purse. At 75 points or below, hands on the quarterdeck start securing the rail. At 45 or below, other hands help and the ship can trail smoke in the wind. The crew still handles canvas, oars and nets. This work causes no further damage and restores no points. Reduced motion suppresses the smoke and cyclic work.

1. Check **Hull** beside the sail setting. **Inventory** shows the full repair cost.
2. Dock at any Mediterranean port. Go ashore and choose **Shipyard**.
3. Choose how many points to restore. The shipwright shows the resulting hull and the silver you would have left. Review the price and choose **Pay**. A full repair restores 100 points.
4. If the reply is lost, choose **Retry order**. The shipwright checks the same payment. A changed survey or price requires a fresh quote.

Only a signed-in captain’s pirate and escort pursuits can leave this damage. [Practice duels](duels.md), Kraken encounters and drills have their own scores. Their damage and emergency repairs do not transfer to your ship. Solo and guest sailing continue without a repair bill.

## When a pursuit can start

- The server checks the signed-in captain, current movement epoch, live lease, position and the ten nearest scheduled crews. A challenge or a collision by itself cannot start a fight. Guests and solo players keep their existing warnings.
- The player, opposing crew and any threatened merchant must all be in exposed water, beyond 12 km from every port approach and berth and 2.5 km from shore. The boundary itself is sheltered. An open toll can still be declined inside shelter without starting combat.
- A live captain in exposed water can receive a toll while anchored, fishing or sailing a plotted course. The server checks again when the captain answers. Refusal during any of these activities closes the demand and leaves the activity intact. A captain ashore or sailing offline receives no toll.
- A live Kraken fight or an accepted duel takes priority. A pending player invitation ends if a pursuit starts. Further tolls and Kraken admission wait for the pursuit to end. A scheduled crew needs at least one gun pair that fits its current hull to fight.
- Refusal requires a valid, unexpired [toll](piracy.md#pirate-tolls) from an armed patrol still within 800 m. The patrol waits at least 60 seconds beyond the scheduled end of the fight before another demand. The existing poor-purse cargo rule grants passage without a fight.
- A captain who refuses a toll can receive help from one armed **Convoy escort** within 800 m of both the player and the pirate. It must also be in exposed water. The nearest eligible escort turns its battery on the pirate. Its hits reduce the pirate's hull without adding to the player's hit count.
- A confirmed tribute demand can instead make the escort your opponent. The targeted merchant must be within 800 m and the resulting fleet reputation on the Pirate side (−15 or below). The same range and water checks apply to its escort. A threatened escort may defend itself. Without an eligible escort the ordinary faction order stands alone.

## Sailing and gunnery

The server takes the participating crews' names, hulls, positions, speeds and headings from the timetable at the order time. Each fight has its own courses. Other captains still see scheduled traffic, including its normal deliveries. An engaged player's new helm plans check contact against the private courses for those crews. Hails and faction orders to diverted ships are unavailable during the fight. When combat ends, the regular timetable resumes for the player.

Every two seconds the NPC captains choose a course from their positions and the opposing ship's accepted movement plan. They use the player ship's local wind, the [server planner](movement-sync.md), the scheduled hull's turning limits, sails and oars. They normally close to 395 m, turn the nearer battery towards the target and use oars for steerage. Inside 75 m they turn away to make room.

If a target opens the distance during a turn, the crew keeps reefed sail up and finishes lining up the loaded battery out to its range of 450 m. Crews can also try this longer shot when the target is sailing away at least as fast as they can follow. If the guns cannot reach or need reloading at that distance, the crew returns to the chase.

A loaded hostile battery gives at least four seconds of warning. If you cross the bow or stern and the enemy changes sides, the new battery gives a fresh warning. The helm distinguishes a crew still turning from one with guns trained on you. Hit reports remain visible during a warning. Firing also requires the countdown to have ended and the gunnery solution to predict contact. An enemy can take longer to turn, or lose the shot if you change course.

Crews use the [duel gunnery rules](duels.md#gunnery) for lead, range, waterline contact, travel time and independent reloads on each side. Scheduled crews carry up to three pairs of four-pounders, limited by their hull's stations and crew. Each gun inflicts four points on a hit and reloads in 22 seconds. A captain who fires opens one keg of powder and one crate of round shot as needed. Each pair supplies ten rounds. Misses spend rounds too. Unused open rounds expire at the end of the fight. NPC ammunition is private to the encounter.

The opposing ship begins with 100 hull points. You begin with the current condition of your own hull. At 35 points or fewer the enemy turns away and ceases fire at its next decision. Its withdrawal takes 12 seconds and counts as a victory for the player. Rounds can still land during the withdrawal. A round due at the exact moment the enemy slips away does not count. The same rule applies to reaching shelter, escaping or losing the 50-second helm lease.

Zero hull ends the fight immediately. Simultaneous fatal impacts give a draw. The four-minute combat clock also ends the fight in a draw unless the enemy is already withdrawing. If either you or your opponent reaches protected water, the engagement ends as **Sheltered waters**, even during withdrawal. An allied escort reaching shelter leaves the fight separately.

All distances and timings are defaults in [npc-combat.json](../shared/data/pve/npc-combat.json), [duel.json](../shared/data/pve/duel.json), [guns.json](../shared/data/ships/guns.json) and [factions.json](../shared/data/economy/factions.json).

## Orders and reports

Use the usual captain pin and session. The server accepts no NPC position, trajectory, damage, shot time, ammunition count or selected combat target from the browser.

| Request | Successful response |
| --- | --- |
| `POST /api/v1/movement/factions/toll` with `action: "refuse"` | The existing toll receipt includes `duel` if a pursuit starts. |
| `POST /api/v1/movement/factions` with `action: "menace"` | The existing faction response includes `receipt.duel` if a pursuit starts. |
| Movement join or sync | The current private `duel` and `nextPollMs` of 1,000 while active. |
| `POST /api/v1/movement/duel` | Send only the [fire order](duels.md#orders-and-snapshots) with `epoch`, `id`, `revision`, `commandId` and `side`. The usual receipt returns `opened` and `duel`. |

For a starting receipt use `appliedAtMs` as its time. Newer reports use `serverTimeMs`. Apply reports in duel ID, cursor and timestamp order. The owner's `revision` changes after a successful player order. NPC turns and shots only advance the shared `cursor`. Phases are `countdown`, `fighting` and `finished`. An unarmed ship has `maxRangeM` of zero. A ship with empty `pairs` and `reserve` has no ammunition.

The [normal duel report](duels.md#orders-and-snapshots) adds a private `npc` object for this fight. Its `opponentId` on the parent duel is the negative scheduled ship ID. The normal `sea.merchants` list remains available. Replace only the matching scheduled poses while the fight is active. The player roster stays separate.

| Field under `duel.npc` | Meaning |
| --- | --- |
| `startHull` | Owner’s settled condition at the start. Older pursuits omit the field and still use temporary damage. |
| `role`, `tactic` | Opponent role is `pirate` or `escort`. Its current order is `pursue`, `broadside`, `reload` or `retreat`. |
| `plan`, `hullId`, `gunPairs` | Public movement plan without helm intent, scheduled hull and actual fitted gun pairs. Use the existing `duel.opponentSails` and `duel.opponentRowing` fields. |
| `warningMs`, `reloadMs` | Earliest remaining wait for the warned broadside, or −1 without a warning. Reload time is the remaining wait on the observed battery in milliseconds. |
| `origin`, `leashM`, `escapeRangeM` | Player's opening world coordinates `x` and `z`, outward travel threshold and minimum separation to break contact, all in metres. |
| Optional `escort` | Allied crew's negative `id`, `name`, `plan`, `hullId`, `gunPairs`, `sails` and `rowing`. A withdrawn escort retains its identity with `withdrawn: true` so earlier volleys remain attributable. |

The latest four volleys share one sequence. Shots from `opponentId` target the player. Shots from the player or the allied escort target the opponent. The server resolves due rounds separately from that display history. During a retreat, `endMs` shows the earlier of the withdrawal deadline and the original fight deadline. The final result is `victory`, `defeat`, `escaped`, `sheltered`, `draw`, `disconnected` or `interrupted`. Results stay available for 120 seconds or until another fight supersedes them.

## Transactions and recovery

1. A faction order locks fleet standing, the captain, movement actor and voyage, then checks any prior duel. A toll refusal also locks the demand. The order verifies the target and any escort's assignment revisions in ascending crew ID order before locking items and cargo. The original receipt, patrol cooldown or fleet change, interrupted invitation, new fight and single movement pointer commit together. The server never creates a player actor for a scheduled crew.
2. A player shot locks the caller's captain, movement and voyage rows, then inventory and the fight header. It checks account status, ownership, epoch, lease, command hash, membership and revision. Every opened pair has one `duel_ammo` receipt carrying the negative `npc` ID. Two ledger entries debit one `powder` and one `shot` from the hold to `sink:duel`. Cargo, cost basis, ship load, reloads, projectiles and the replay receipt commit together. Failed inventory changes roll back the whole shot. NPC fire creates no economy entries.
3. Movement locks its own actor and voyage before the fight. The server advances accepted courses through due decisions and impacts before applying a helm change or extending a lease. At either escape limit, the server narrows the crossing time to one millisecond so a delayed poll can still beat a later impact. Polls without a change need no fight write. No background simulation runs. The lease bounds catch-up to at most 25 two-second decision intervals, with up to two NPCs. Existing intent and encounter poll limits apply.
4. Retry a lost reply with exactly the original order and key. A changed order with the same key conflicts. A late shot may observe earlier impacts already resolved. On a superseded epoch rejoin to read the current report. Rejoining within a live lease preserves the fight, spent rounds, reloads and courses. A lease gap ends combat at expiry. Closing the tab alone does not grant immediate safety. An active fight prevents anchoring, fishing, leaving or starting an offline passage. The [offline cooldown](piracy.md#offline-departure) still applies.

[Hull settlement](../backend/README.md#hull-settlement) saves the surviving points when the pursuit ends. A rejoin or cleanup that resolves the fight uses the same settlement. The shipyard checks the exact [quote and condition revision](api.md#hull-condition-and-repairs) under lock. The private survey is separate from the public roster’s optional `scarred` or `battered` appearance.

For a rollback of hull persistence alone, follow the [hull migration instructions](../backend/README.md#migrations-and-rollback). The steps below apply only when also removing NPC combat.

### Removing NPC combat

Migration `App\Migrations\Version20261220151500` makes `duel.defender_id` nullable. A null defender marks a private NPC fight. Both foreign keys and all normal player rows remain intact. The existing [duel cleanup](duels.md#transactions-and-operations) removes expired records in batches, with cascading fire replays. The original faction receipts and ammunition audit survive cleanup.

Back up before deployment. For a code rollback, pause orders and movement. The previous application cannot interpret active NPC state. Detach the private fights before restoring that version. This leaves the current schema, player duels and all receipts in place.

```sql
UPDATE movement_actor a JOIN duel d ON d.id = a.duel_id
SET a.duel_id = NULL WHERE d.defender_id IS NULL;
```

For a full schema rollback, run the migration down with the current code before restoring the previous application. It detaches the private fights, deletes only those fights and their fire replays, then restores the required defender column. Permanent inventory changes, receipts and ledger entries remain. MariaDB DDL commits implicitly.

## Reproducing the checks

Run `tools/duel/local.sh repairs` for two damaged captains at Venice. The isolated browser trial drops a successful payment reply, retries it, checks the remaining purse and hull after partial and full repairs, then rejoins each ship. The second captain has only 42.40 silver for 65 lost points. A ledger audit follows.

Run `tools/duel/local.sh patrol` for the two browser cases in an isolated local database. A phone captain refuses, sees the escape bearing and takes a broadside. A second captain pays for safe passage. The script audits the ledger and clears the fixture accounts. For manual sailing, use `tools/duel/local.sh manual patrol` and follow the local sign-in instructions. Both modes use a real patrol at its current position. Its bearing can change while the game loads.

Run `vendor/bin/phpunit tests/Unit/Duel tests/Functional/NpcCombatTest.php tests/Functional/TollTest.php tests/Integration/DuelLockTest.php` in the isolated backend test environment. These are server-time fixtures for the default timetable without reassignment or regional fleet weather overrides.

| UTC on 13 December 2026 | Player position in world metres | Check |
| --- | --- | --- |
| 12:00:00 | 110122, −209138 | Refuse Bloody Viper of Marseille (136459). A heading of 145° brings the starboard guns to bear around 16 s. |
| 12:00:50 | −999200, −125684 | Refuse Cursed Fang of Dellys (2195). Salt Rose of Dellys (2188) fires on the pirate. |
| 12:00:00 | 1594890, −291235 | Demand tribute from Black Star of Kyrenia (644). Black Laurel of Kyrenia (652) responds. |
| 12:00:00 | −1102793, −150569 | Refuse Dead Man’s Viper of Cherchell (1959). Sail south into shelter. |

In a local trial with one-second polls, the empty unarmed starter began 160 m from Bloody Viper with 12 kn of wind from 315°. It escaped on headings 120° and 030° under full sail in 43 and 50 seconds respectively. On 312° the sails could not draw. Rowing on that course got the ship clear in 179 seconds with 16 hull left. Under oars the other two courses also took 179 seconds. The stationary ship lost after 226 seconds. These timings describe game time for this fixture. Other winds, headings, cargo and nearby traffic can change the outcome.

The pursuit tests also cover the turn near the limit of gun range. In one case a merchant starts 394 m ahead, crosses 395 m during the turn and still takes fire. In another the merchant pulls beyond 450 m before the guns bear and the pirate gives chase without firing. A third recreates a pirate losing ground at 404 m as the merchant rows into a headwind.

### Hull and shipyard trials on 21 December 2026

In the local shared sea, a brig that refused Bloody Viper's toll and held position fell from 100 hull to zero. The result showed a defeat and an emergency patch to 35. The ship still had 35 after rejoining. A second trial starting at 35 took the brig to 23, then 11, then 7 and finally zero. The crew patched it back to 35 without spending silver.

At Venice, the first shipwright order raised a brig from 35 to 37 for two silver. Replaying the order after dropping the first reply left 74 of its original 76 silver. Finishing the repairs left 11. The second captain restored 42 points with 42.40 silver, rejoined at 77 hull and kept 0.40 silver.

We checked the deck in Edge on an RTX 2060, including an emulated 390 × 844 phone layout. At 35 hull, three hands secured lines, switched to handling canvas on a sail order and resumed securing once the sails were set. A separate observer saw the smoke and received only the exterior wear band. Reduced motion kept the damage visible while suppressing smoke and the hauling animation. Low quality omits the crew.

### Browser trial on 20 December 2026

The local shared server ran against a separate MariaDB database. We tested in Edge at 1440 × 900 on an RTX 2060. The brig fired 17 rounds in ten orders, opening two powder kegs and two crates of shot. Bloody Viper turned away at 28 hull and took another hit while withdrawing. The result was a victory with 40 hull remaining. The ledger audit matched all 17 rounds. In two other encounters an allied escort hit the pursuing pirate, then a different escort fired on a captain demanding tribute.

On the same computer, an unarmed captain at a 390 × 844 phone viewport steered 120° under full sail. The pursuit ended with 88 hull. The ship continued at 10.7 kn. A separate brig escaped under oars with 64 hull. After the change to longer shots, we repeated the upwind escape on 312°. The brig took five broadsides, escaped with 40 hull and kept rowing at 2.3 kn. No player spent ammunition in these escape trials.

Reloading the phone view after an armed exchange kept the same patrol, 88 and 86 hull respectively, seven open rounds and three unopened pairs. The demand stayed settled. Both participants also rejoined a player duel after the first broadside and the second captain returned fire. The two orders spent six rounds in total.

During the 132 seconds of armed combat the browser recorded 18,574 animation-frame intervals. The median was 6.9 ms, the 95th percentile 7.1 ms and the longest 34.8 ms. The two escape runs included longer intervals of up to 264 ms in portrait and 347 ms under oars. The browser also took screenshots during those runs. Physical phone performance and shared-host capacity remain unmeasured.

On Low at 390 × 844, deliberately delaying browser frames to roughly 1.4 seconds apart exposed a tracking error. The patrol kept sailing while the camera used the local simulation limit of 200 ms. The pursuit camera now uses elapsed time for tracking, capped at one second of easing per frame. The masthead stayed visible in all 15 samples after the view settled. A projection test also checks the bow and stern in both directions around the player.
