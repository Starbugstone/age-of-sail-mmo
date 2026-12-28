# PvE and cooperative play

## Real-time pirate patrol in the sailing demo

Choose **Mark pirate patrol** to plot a course to the pennant southeast of Velastra. Undock if needed. The button changes the plotted course. You can also sail there by hand. The chart marks a 145 m danger radius. The usual first delivery starts outside it. Crossing the boundary starts a pursuit automatically if the raider is present, your hull has at least 40 points, the anchor is up and your nets are stowed. Maximum purses must have room for the bounty.

The **Red Kestrel** sails a circuit, turns toward a predicted intercept, presses a slow target and circles a moving one. When badly damaged she tries to pull away while reloading. Each new patrol alternates the direction and pace of approach. She holds fire beyond 75 m and gives at least three seconds of warning on coming into range. She hits harder at close range and deals less damage when crossing her bow. These decisions use a bounded open-water steering model. The pirate does not run the full merchant routing, shoal or traffic simulation.

You keep the normal camera, helm, sails and chart. **Track pirate** optionally turns the view toward her. Release it to resume your previous view. Nothing waits for your next action. Use the buttons or their numbered shortcuts. Look for red sails and a black skull-and-crossbones flag. After the first audio gesture, the battle score fades in on pursuit and out at the end of combat. The ambient slider controls its volume. To break contact, put more than 215 m between the ships or sail more than 295 m from the patrol centre. The pirate also gives up after 95 seconds.

| Key | Action | Decision |
| --- | --- | --- |
| 1 | Fire | The bow and both sides share a 4.5 second reload. The button shows which faces the raider. Deal 18 beyond 48 m and up to 75 m, or within 48 m deal 26 from the bow and 32 from either side. Use Deck for a target astern. |
| 2 | Brace | Time 2.5 seconds of protection against incoming fire. Take a fifth of incoming gun damage and 60% of your collision loss, rounded up. Reuse after 10 seconds. |
| 3 | Patch | Once per pursuit, recover half the fresh damage rounded down, up to 16. Old damage needs a shipyard. |
| 4 | Cut lines | Once the pirate hooks are fast, send the crew to cut free. Works with a full hold. |
| 5 | Board | Bring the hulls within 6 m at a slow approach or grapple on contact. Reserve 1,280 kg in the hold. Check your chance against the risk of losing hull and hands. |
| 6 | Deck | Deal 14 within 75 m in any direction. This cannon turns to follow the pirate and has a separate 11 second reload. |

### Ship orders and safe passage

Right-click or tap the Red Kestrel outside the circle to intercept the patrol. During a pursuit the same gesture or the **Parley** button opens ship orders. **Attack** issues the normal in-game attack, subject to the same current availability. Choosing **Trade** offers 2 casks of wine for safe passage. **Bribe** offers 10 silver. **Menace** demands withdrawal without payment and requires the raider to have 35 hull points or fewer and your hull to be stronger.

The pursuit continues while the menu is open. The lab checks the current encounter ID, revision, boarding state, outcome and terms again when a deal is confirmed. A successful deal deducts the offered goods or money once and ends the encounter as an escape. It grants no bounty, prize, reputation recovery or crew victory.

### Reading the pursuit panel

The chart and Help close when a pursuit starts so you can see the orders and steer. You can reopen either panel, but the fight continues while you read. Autopilot steers without issuing combat orders. When the pirate is more than 75 m away neither ship can fire. Turn away for an escape or close to 75 m for a fight. Once in range, use Fire and Deck together when available. Watch **Pirate shot in**. Wait for **Brace now** in the last 2.5 seconds so protection covers the hit. Brace takes longer to recover than the pirate takes to reload. Keep moving and use Patch for fresh damage.

**Collision risk** estimates contact in the next 2.5 seconds using the current gap, headings and closing speed. Turn away or slow down. The warning can appear even with a full hold. The latest source and amount of hull loss stay beside your hull for four seconds, even if you immediately give another order. Crew details appear near boarding distance.

On defeat the panel shows zero hull at the final blow. The recap identifies the attacking ship, cause, damage taken, rescued hull and exact goods lost, including an empty hold. Older saves without a loss record say so. The eight-second result and its cargo losses resume on reload without repeating the settlement. Afterwards, the **Battle report** stays at the helm for the rest of the session until you dismiss it or dock. Select **Plot repairs at Velastra** to head back.

### Physical contact

Ramming happens when the moving hulls meet. The authority uses the same oriented waterline capsules as ship traffic, sized by each ship’s length and beam. Moving sails, masts, spars and wave-driven roll never trigger damage. The direction of contact, both speeds, hull masses and angle determine each loss. Closing slowly produces a scrape. A hard hit also slows the player and staggers the pirate. The pirate is pushed clear of overlap. Continuous contact counts once. The hulls must separate by 1.5 m and at least 1.5 seconds must pass before another damaging collision.

### Boarding

Both crews and the percentage are visible before commitment. The separation limit measures the gap between hulls. The bearing readout measures centre distance. Beyond immediate contact the gap must change at no more than 2 m/s. There is no minimum damage requirement.

- The brig sails with 8 hands, the coaster with 4 and the trader with 10. The player starts at level 1 with cutlasses. The shipyard sells a crew pistols outfit for 65 silver. Crew training travels with the captain. A capture or sinking counts as one victory. Levels 2–5 unlock at 1, 3, 6 and 10 victories.
- The Red Kestrel has 10 hands. The two patrols alternate between a level 2 crew with pistols and a level 3 crew with muskets.
- Both sides use the same strength calculation. Multiply hands available by the training factor (1 plus 0.12 per level above 1), arms factor (1, 1.15 or 1.30) and hull factor (0.35 plus 0.65 times the fraction remaining). Damaged ships divert hands to keeping afloat. Raise each strength to the power 1.5, then divide the player’s result by the sum of both results. Round to a whole percent and clamp to 5–95%.
- Board locks the odds and one integer draw from 1 through 100. Over eight sailing seconds the crews grapple, haul alongside, cross two planks and contest the deck. Both ships suspend firing during the struggle. The player can still steer. A broken connection ends the attempt without a prize.
- A roll at or below the percentage captures the prize. Repulsion costs up to 12 hull and sidelines one quarter of the starting crew, rounded up, for this fight. At least two hands remain. Repulsion and broken lines impose a 15 second retry delay. A loss of the last hull point triggers normal defeat.

### When the Red Kestrel tries to board

Choose **Track pirate** to follow the approach. At close zoom the view rises over the two rails so the lines and deck crews stay in sight. **Release view** returns to the previous orbit. A wide tactical zoom keeps the wider view, and reduced motion skips the move toward the rails.

The [regional draw](gameplay-demo.md#replaying-a-regional-draw) sets the first possible rush between 14 and 18 seconds into the pursuit. Watch for the Kestrel to turn in and stop firing. She can try this once, within 44 m of your centre, while she has more than 35 hull. She waits out any boarding retry delay and needs time for a full attempt before the pursuit ends. Your helm, camera, guns and parley remain available.

She has up to nine seconds to close the gap. Her hooks can catch only within 6 m of your hull and after at least 2.5 seconds of warning. Once the lines catch, she stops making way and you have **five seconds** to respond.

- **Sail clear.** Stay out of reach during the approach or open a gap greater than 10 m once hooked. Getting clear on the final tick still counts. A damaging collision also breaks the rush, with the usual risk to both hulls.
- **Cut lines (4).** Free the ship immediately without losing hull or hands. Your crew needs 15 seconds before another boarding order.
- **Counter-board (5).** Her deck is exposed. Use her lines even at speed, with 40 percentage points added to the usual chance, up to 95%. The button shows the adjusted odds. You still need room for the prize. The same eight-second struggle, single draw and risks apply. Boarding before her hooks catch uses ordinary odds.
- **Wait too long.** The raiders cost you up to 16 hull and sideline one hand for the fight, leaving at least two available. Boarding is unavailable for 15 seconds. Losing your last hull point triggers normal defeat and plunder.

If the rush misses, the lines break, you cut free or the raiders get through, the Kestrel turns away and holds fire for five seconds. The pursuit continues. A deal, escape, victory or defeat ends the threat immediately.

### Risk and reward

- **Sink** the raider for 45 silver. **Capture** her for 22.50 silver and 16 casks of wine. The wine sells for 31.20 silver at Velastra or 51.20 at Torre Grigia. Victory clears the patrol for 180 seconds.
- **Defeat** leaves 10 hull and costs one fifth of each cargo stack, rounded up. A mutual loss pays nothing. Escape carries existing damage home. The pursuit ends without a menu and the ship keeps sailing.
- **Damage** shows on the hull, deck, rails and sails. [Quarterdeck smoke](provenance/ships.md#battle-damage) appears below half hull unless you use reduced motion or view a distant ship. Damage belongs to the individual ship and survives reloads and ship changes. Below 40 of 80 hull the sailing speed ceiling drops to 90%, below 20 to 75%. Docking patches the active ship to at least 32 for free. Choose **Shipyard → Repair hull** to pay 0.50 silver per remaining point. Trading and fishing remain available with a damaged ship.
- The [tuning defaults](../frontend/packages/trade-lab/src/patrol.ts) are provisional. All three demo hulls carry bow, side and deck cannons for free. Gilded cannon trim changes their appearance only. The full game will price the batteries as upgrades after balance testing. NPC merchant ships are separate [piracy targets](piracy.md). Players and wildlife cannot be attacked.

### Local save and recovery

The [lab authority](../frontend/packages/trade-lab/src/authority.ts) advances [the encounter](../frontend/packages/trade-lab/src/encounter.ts) in memory with the fixed sailing step. Each action requires the current encounter ID and revision. The authority computes range, bearing, time, damage and available space. It persists commands, impacts, transitions and the usual periodic voyage checkpoints. Animation frames never write the save. The recorded position, heading, timers, damage, supplies and current result resume with the voyage. Offline time does not advance the hunt. A crash can lose motion since the last checkpoint.

Each rush stage changes the encounter revision. The save records the active stage and its deadline on the encounter clock, then the end time to prevent a second attempt. An older pursuit without these fields is eligible for a full warning. Reloading a counter-boarding attempt restores the locked roll and odds. Outdated orders cannot cut lines or commit a crew after the stage changes.

The terminal update replaces the voyage record with the result, hull damage, plunder or prize, wallet and cooldown together. A completed encounter cannot settle twice. A repair debits only the current damage on a docked ship and clears it in the same write. Repeating the request on a sound hull costs nothing. Earlier v1 saves without crew progression start with zero victories. A legacy grapple without a saved roll releases its lines without awarding a prize. The browser draw is private to the lab authority input path and persisted with the grapple. A server must supply and retain the draw for any future online encounter. An older client can drop the new fields on its next save, retaining any changed purse and hold. Reset clears the entire local voyage.

This disposable demo assumes one browser tab. It has no database migration or locks. Concurrent tabs can overwrite each other, and blocked storage leaves changes in memory only. Never import these local outcomes into an account. [Unit tests](../frontend/packages/trade-lab/src/encounter.test.ts) exercise simulation, settlement and recovery. For manual checks, sail into the patrol, test helm control, reload during boarding and verify defeat and repairs.

## The shared Mediterranean

The [timed Kraken hunt](#online-kraken-hunt) is optional. Signed-in captains meet him on the shared sea, and a [solo voyage](#solo-kraken-hunt) has its own. The pirate patrol above still belongs to the [island demo](gameplay-demo.md). Trading, exploration and ordinary sailing continue independently of the hunt. Shared hosting with request-driven PHP and MariaDB remains the target. The separate [practice duel](duels.md) requires two captains to consent. A captain can take part in only one of these encounters at a time.

## Levels of cooperation

| Mode | Approach | Relative hosting risk |
| --- | --- | --- |
| Social sailing | Voluntary convoys, shared destination, existing presence | Low |
| Group delivery | Server-tracked aggregate deliveries and reward ledger | Low |
| Shared discovery/gathering | Server-authoritative objective contributions | Low |
| Solo encounters | Private persisted encounter, server resolves timed actions | Low to moderate |
| Group boss | One shared encounter at the chart mark with timed decisions | Moderate, subject to the [load gates](#load-and-gameplay-gates) |
| Continuous naval combat | High-rate authoritative simulation and collision | High; defer |

Group contracts let players help one another even if they log in at different times. A convoy might eventually have a shared objective and escort rewards; it does not need synchronized collision or combat. Keep individual cargo, rewards and wallet authoritative.

## Local Kraken exercise

[**Fight the Kraken**](armament.md#fight-the-kraken) gives one practice brig a fixed hunting ground. Its 720 m radius is measured from the first breach. A living ship escapes by crossing the boundary under sail, oars or its remaining momentum. Closing the tab discards the exercise. The [sighting](provenance/kraken.md) is a separate animation viewer.

The encounter runs at the sailing model’s 30 Hz step. Each pass plays a 28-second action at a seeded pace. The first is a slam. A grab and a diving surge follow, then the sequence repeats. A new breach takes a single lead on the ship’s current course while the creature is submerged. The threatened area stays fixed after that. Broken water marks its edge. The renderer leads the arm to the hull on a hit and into open water on a miss, without changing either result. The warning changes from danger to clear as the brig moves. Below or at half strength the Kraken moves faster, adds four damage and shortens each warning by two seconds.

| Attack | Initial warning | Damage before bracing | Threat |
| --- | ---: | ---: | --- |
| Slam | 8 s | 25 | 19 m around the wrist impact |
| Grab | 9 s | 18 | 15 m around the hook, with a five-second hold |
| Diving surge | 8 s | 30 | 72 m around the breach |

Each tick advances the brig, resolves incoming rounds, checks for escape, completes any due repair and then applies a due attack. A winning shot takes precedence over escape and either takes precedence over a simultaneous blow. Fire orders consume ammunition immediately. A gun must be loaded, in range and on the correct side, with enough time left for its round to reach the exposed mantle. Hits use the committed firing solution. The display follows the resolved state even with reduced motion.

The seed, help pause, example prize, combat clock and orders belong to the isolated practice tab. No player inventory, shared position or saved voyage is accepted or changed. The numbers are [tuning defaults](../shared/data/pve/kraken.json) for a local playtest. Network timing and rewards need separate validation.

## Solo Kraken hunt

A solo voyage, including the [public demo](client.md#online-mode), has the same two Kraken as the shared sea, on the same schedule and with the same helm, chart marks and scene. Sail inside the 720 m ring to start the hunt. Sail or row out to end it. Attacks, reloads, bracing, patches and ammunition follow the [online rules](#at-the-helm). These things differ:

- One captain fights, so the prize is always 120 silver and the health bar has no group resistance.
- After any hunt, won or not, he stays under for ten minutes and rises again in the same waters, or in his next ones if his stay ended meanwhile. The same captain can then fight him again. Online that is one fight per stay.
- Opening the chart, the hold or the settings stops the sea and the fight together. Closing the game stops them too. If his stay ends before the captain returns, the hunt is over without a prize.
- The Kraken strikes a fight hull of 100, as online. Losing costs the hunt and the ammunition already opened. The ship, cargo and purse stay as they were.

A guest never meets him, on the shared sea or on a voyage kept in the page only.

### Who decides, and what is saved

The [practice fight](../frontend/apps/ocean-lab/src/atlas/kraken/battle.ts) decides a solo hunt. It takes the ship's own guns, the marked ground and the time limit, and draws each breach as the server does. [`SoloHunt`](../frontend/apps/ocean-lab/src/atlas/soloKraken/hunt.ts) gives it the voyage's save and answers with the reports and receipts of the [movement sync](movement-sync.md), so the online helm and scene are used unchanged. No order leaves the page. The rules load within 2.2 km of a Kraken and the model within 1.5 km. Elsewhere the voyage looks at the schedule once a second.

The hunt is saved in the same record as the purse and hold. A broadside writes its rounds, the opened keg and crate and the state of the fight together. If that write fails, nothing was fired. The end of a hunt pays the prize, writes the deed in the log, removes the hunt and sets the rest in [one save](client.md#solo-saves), so a reload or a second tab finds nothing left to pay. One tab fights at a time: the last to open in the ring or sail into it takes the hunt over as it stands. The other stops without a shot or a prize and says so. It takes the hunt back when the captain returns to that tab, or sails out of the ring and in again. A hunt already begun can be taken over until its window ends, also in the last 20 seconds, when none begins. A tab that takes one over first checks that the hunt and the rests are still as it read them, and reads the refits again, because another tab may have fitted guns. A page that opens outside the ring leaves the hunt where it is, so with a second tab a captain can sail out, buy powder and shot, and go on with the same fight for its one prize. A page that opens after the window has passed ends a hunt that another tab had paused. A voyage has one hunt: beginning one with the other Kraken ends the first. Every tab reads the rests again each second. A prize is shown only once it is saved. It comes from the game's rules, never from the save. A saved fight goes on only when its report passes the checks of the online helm. A tab that fights keeps the guns that it began or took the hunt over with, also when another tab fits more. Blows, hits and repairs are saved as they happen and the rest every ten seconds. After a crash the fight resumes with the last hull and strength written.

Two fixtures keep the page and the server in agreement: [where and when he hunts](../shared/data/pve/kraken-schedule-parity.json) and [where each breach strikes](../shared/data/pve/kraken-strike-parity.json). One difference is deliberate. The server also searches for clear water among several ships before a breach, and a solo hunt has only one ship to clear.

## Online Kraken hunt

Two Kraken are always at sea. Open **M**: a mark over each gives his hunting ground, how long he stays, the capacity, [how far the hunt reaches](quest-presence.md#how-far-it-reaches) and why anybody goes. That a victory pays is said, not how much. The settled share stands on [a sheet after the fight](quest-presence.md#the-reward). The sign in the chart's header shows the one nearest to the ship, and pressing it again goes on to the other. Taverns within 220 km also carry the news.

The [schedule](../backend/src/Kraken/Schedule.php) gives each Kraken his own waters. The first alternates between the Northern Adriatic and the Gulf of Lion, the second between the Ionian and the Cretan Sea. A stay lasts four hours, and the two move two hours apart, so somewhere on the chart one always has at least two hours left. The [defaults](../shared/data/pve/kraken-online.json) hold these numbers and the server event seed decides which waters come first.

A beaten Kraken stays under for ten minutes, then rises again in the same waters for captains who have not fought him during this stay. If both are beaten within ten minutes of each other the chart is briefly empty.

| Site | Example departure | Direct distance | At a steady 12 kn |
| --- | --- | ---: | ---: |
| Northern Adriatic | Lido di Jesolo | 54.4 km | 34 min |
| Ionian Sea | Brancaleone | 68.1 km | 43 min |
| Gulf of Lion | Begur | 65.8 km | 41 min |
| Cretan Sea | Stalís | 69.2 km | 43 min |

These reference runs start at the port approach and use the 4.3× sailing scale. Allow extra time for wind and turns. A [regression test](../backend/tests/Unit/Kraken/EncounterTest.php) samples direct routes at intervals of at most 20 m and checks the whole hunting ground against the port, shore and chart-edge limits.

A live, signed-in captain inside the 720 m circle joins at the next sync. The first arrival starts the fight. At capacity, later arrivals are safe until a place opens. The server admits each captain once per stay. If all captains withdraw, sink or reach the 12-minute fight limit, other captains can start a fresh attempt while more than 20 seconds remain in the stay. The same holds ten minutes after a victory. Sunk captains keep their seats for the current attempt. Guests, captains ashore and offline voyages never join. Sailing through while a tab is closed incurs no ammunition or hull loss. Joining suspends offline sailing for the fight.

### At the helm

- **Aim and fire.** Turn with the arrows or A and D until the loaded guns on the indicated side bear. Tap **Fire** for a broadside. Each gun must be within its own range and its ball must reach the exposed mantle before the dive. Each side reloads by station. The fight uses the actual [shipyard battery](armament.md). An unarmed ship can manoeuvre, brace, patch or escape.
- **Watch the warning.** The server commits to a location for each pass. The helm predicts exposure from the latest movement plan. The chart and mobile sailing menu also show the countdown. Opening another panel leaves the hunt running. The same three attacks and fury threshold as the [local exercise](#local-kraken-exercise) apply. A captain joining after a warning begins is safe for that pass. A hit from any ally after a grab warning can break the grab.
- **Steer clear or brace.** Use **Brace** in the last five seconds to take a quarter of the blow, rounded up, and prevent a hold. Recovery takes ten seconds from the order. The crew cannot fire while bracing. An unbroken grip holds the ship still for five seconds.
- **Patch.** A completed seven-second repair spends one of three kits and restores up to 24 hull. A blow interrupts a repair. Hull and kits are local to the attempt. A sinking ends combat for that captain and leaves the ship available for ordinary sailing.
- **Heave to.** During combat, **Heave to** replaces **Anchor** on the helm. Tap it or press **X** to furl sail and bring in the oars. The ship still carries forward as it slows. A ship already at anchor can still weigh it.
- **Escape.** Set sail or use **Oars** and follow the outward bearing until the distance reaches zero. The first crossing counts, even if a turn brings the ship back inside before the next poll. A withdrawal forfeits the prize. The helm keeps its final notice until dismissed.

### Ammunition, strength and prize

Joining is free. A fired gun uses one round. The first shot that needs a fresh supply opens **one powder keg and one crate of round shot** from the hold for **ten rounds**. The supply is shared between both sides of that ship. Unused open rounds expire with participation. Unopened goods stay in the hold. A 4/6/4 battery costs 224 silver to fit and fires up to three rounds for 14 raw damage in one broadside. One keg and crate cost 8.40 silver at catalogue prices. Market prices vary.

Let G be the highest count so far of captains still fighting who have fired at least once. At the next hit each raw damage point removes `182 / (182 + 68 × (G − 1))` from the 182-point health bar. The server carries fractions in millionths. Joining alone changes nothing. A late gunner increases resistance to future hits without restoring health. Departures cannot lower that resistance.

The victory pool in silver is `120 + 30 × (eligible − 1)`. Eligible captains include everyone still fighting or sunk in that attempt, regardless of damage contribution. Withdrawals add nothing. Divide equally, rounding each share **up** to whole silver. Four eligible captains each receive 53 silver, eight receive 42 and twelve receive 38. The extra coins created by rounding are fewer than the number of eligible captains. Other outcomes pay zero. One entry per captain per stay limits a captain to six prizes a day from each Kraken, and the two hunting grounds open at once are always more than 500 km apart. All these amounts and costs are tuning defaults.

## Request-driven encounter simulation

[Movement sync](movement-sync.md) supplies the hunting grounds and participant snapshot. An active fighter polls once a second in the existing loop. Everyone else keeps the ordinary cadence. A [combat order](api.md#kraken-orders) carries the session epoch, encounter id, participant revision, command id and action. The server checks ownership, live lease, plan, equipment, gun side, range, ammunition, reload and crew availability. Neither a client hit nor a client timestamp is accepted. The browser animates the clock and rig. The helm, warning and orders remain usable while models load.

The [engine](../backend/src/Kraken/Encounter.php) advances only to due events. A fresh pass targets a surviving ship in turn. The server looks for a clear patch among known ships and clips new courses into the 22 m clearance around a surfaced mantle. A course carrying a ship away remains available. Attack locations are fixed until the next breach. Each participant keeps the accepted plan through the next change, including the predicted first crossing of the ring. A helm change advances the old plan through every due impact first. A grab pins the participant at the impact pose immediately, even when another captain advanced the event. The next owner update copies a stationary `grip` plan to the actor. A later turn or reconnect cannot rewrite a prior blow.

At the fight deadline the Kraken escapes. Before it, simultaneous events resolve in this order.

1. Process arriving rounds in actor and station order. A winning hit ends the attempt. Shots from a sunk ship can still win.
2. Withdraw at the boundary or lease expiry, then finish repairs for ships that remain. A crossing takes precedence over a simultaneous blow.
3. Apply the attack to each threatened ship at its impact pose. Check for defeat once any final incoming rounds have landed.
4. Commit the next pass if due. Validate any newly submitted action against the resulting state.

A closed tab never pauses the hunt. Rejoin within the live lease to resume the same clock, including a grip already in progress. At expiry a fighting ship withdraws. Ships sunk before expiry retain eligibility. A detached captain receives no later combat updates. Final snapshots are available to remaining participants for up to two minutes. If the browser loses a reply, the same accepted command returns its saved receipt. A new controlling tab has a fresh epoch and must sync again.

### Locks, accounting and rollback

[Version20261220074200](../backend/src/Migrations/Version20261220074200.php) adds a nullable `movement_actor.encounter_ms`, the `encounter` header by window start, `encounter_participant` by window and actor with an indexed `attempt`, a monotonic `encounter_event` log, `encounter_action_receipt` and `encounter_settlement`. The current attempt reads only its own participants, bounded to four times the seat cap including withdrawals. Each participant records the sequence of the event containing the final result. This lets a captain see their own result for two minutes even if a new crew starts another attempt. The new attempt retains earlier receipts, log sequence and entry restrictions.

Ordinary sync takes its movement and voyage locks. An unchanged encounter can use a consistent snapshot. Mutations lock the window header, then participants ordered by actor. The first arrival inserts or locks the unique window key. An encounter lock waits at most two seconds. If the lock stays busy the server rolls back the helm order and returns HTTP 503 with a one-second retry delay. A combat command first locks its own captain, actor, voyage, items and cargo in the [usual order](../backend/README.md#lock-order). It checks the stored command hash and commits the accepted order, cooldown, shots, receipts, cargo, cost basis and revised load together. One `kraken_ammo` receipt has exactly two distinct hold lines, −1 powder and −1 shot against `sink:kraken`.

Terminal state and one claim per participant commit together. After release, payment locks each recipient separately and rechecks the unpaid claim. MariaDB skips a busy captain's row with `FOR UPDATE SKIP LOCKED` so the rest of the crew can be paid immediately. One `kraken_prize` receipt has a single positive purse line against `grant:kraken`, matching the claim in whole silver. Payment and its marker commit together. A lost reply, lock timeout or full purse leaves any unpaid claim available for a later sync or cron. The [ledger audit](../backend/src/Economy/LedgerAudit.php) checks both kinds. Each cron run can advance four expired windows, retry four payable windows and retire four resolved windows older than 90 days with no unpaid claims. Active play needs no cron.

Deploy the additive migration before the new readers and writers. For rollback, stop new entries and let the existing release finish outstanding fights and settle claims. Audit and back up first. Keep support for the new ledger kinds and wait for any active grip plans to expire and be replaced. Prefer leaving the additive schema in place. The migration's `down()` removes the actor reference and all five encounter tables including log and payment history. Use it only after confirming no live attempts or unpaid claims remain and preserving a backup. Normal economy receipts, ledger lines and already spent cargo or awarded silver stay in place.

## Load and gameplay gates

Run the [local harness](../tools/kraken/local.sh) from the repository root with Docker and Node 24. It uses an isolated Compose database and loopback HTTP. Only the fixture copy of the schedule changes. The test clock advances in real time. `tools/kraken/local.sh both '4 8 12'` exercises a coordinated firing line and dispersed sailing crews. `tools/kraken/local.sh journey` drives two signed-in browsers. `tools/kraken/local.sh escape` rows clear. `tools/kraken/local.sh phone` checks a touch helm alongside 3, 7 and 11 independently signed-in API clients.

The line starts with all guns bearing, ships 34 m apart. In the sailing trial ships start 140 m from the centre, sail in, row and turn for each pass. Both crews use real movement plans and a 4/6/4 battery. Each captain has a separate HTTP session and aims for one poll per second while fighting. The harness checks matching outcomes and shares, one recorded payment per captain and a balanced ledger.

The browser journey covers the chart mark, a delayed model download through the first warning, a page reload during combat, two payouts and the chart after victory. The touch check uses Chromium emulation at 390 × 844, 844 × 390, 320 × 568 and 568 × 320. It checks all nine helm and combat buttons for unobstructed touch targets of at least 44 × 44 CSS pixels, with speed and heading clear of the orders.

The initial eight-seat playtest limit is configurable per encounter up to twelve. A 1 Hz fight uses about one sync request per second per combatant plus helm and order requests. Before increasing the deployed cap, check p95 latency, contention, warning time left, server throttling and impact on unrelated sites under approved hosting conditions alongside trading and sailing traffic. Local trials provide no production capacity estimate.

### Local trials, 20 December 2026

The local setup used Docker with 8 virtual CPUs and 11.7 GiB of memory, PHP 8.3.37 in development mode, MariaDB 10.6.28 and Node 24.19. Each crew shared one encounter. Duration runs from the first admission to the decisive hit. A partial final pass counts. Sync and order p95 are HTTP round-trip times at the 95th percentile, including any contention. An order means fire, brace or patch.

The warning estimate takes the first sync sampled at or after a warning begins, subtracts its server time from the scheduled impact and deducts the entire request round trip. This gives a conservative measure of the reaction time available to an HTTP client. A grab broken before the first sample no longer threatens a ship. The harness also counts missed passes and poll cycles delayed past the next one-second slot. Browser rendering and human reaction time are separate checks.

Rounds, share and net are per ship. Net subtracts 8.40 silver per keg and crate opened, including any unused rounds. It excludes the reusable guns, the time to reach the hunt and any difference between local prices and the catalogue.

| Crew | Passes | Duration | Sync p95 | Order p95 | Shortest warning | Rounds | Share | Net silver |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 4 in line | 7 | 189.9 s | 116.3 ms | 68.1 ms | 5.21 s | 20–21 | 53 | 27.80–36.20 |
| 4 sailing | 7 | 185.3 s | 175.9 ms | 109.9 ms | 4.92 s | 18–21 | 53 | 27.80–36.20 |
| 8 in line | 7 | 170.7 s | 271.1 ms | 179.2 ms | 4.87 s | 18–20 | 42 | 25.20 |
| 8 sailing | 6 | 147.8 s | 155.0 ms | 77.7 ms | 5.21 s | 11–18 | 42 | 25.20 |
| 12 in line | 6 | 154.9 s | 129.5 ms | 72.7 ms | 5.13 s | 15–18 | 38 | 21.20 |
| 12 sailing | 6 | 142.6 s | 131.2 ms | 62.5 ms | 4.94 s | 11–17 | 38 | 21.20 |

All six crews won. The harness observed 214 warnings and missed none. The eight-ship line recorded three late cycles, with a maximum sync time of 1,077.6 ms. Across 9,059 HTTP requests including 7,678 syncs and 418 combat orders, the only non-success response was a refused order in the four-ship sailing trial (HTTP 409, `order_unavailable`). Every ledger audit passed. Each row represents one fight, so the latency differences need repeat measurements before drawing conclusions about scaling.

An earlier prototype had a fixed 182 points of strength and a fixed 120-silver prize. The coordinated crews of four, eight and twelve won in 89.8, 35.4 and 32.9 seconds. Twelve ships could win before the first grab landed, with just 1.60 silver each left after ammunition. That prompted the resistance and prize adjustments above. Course clearance and poll scheduling also changed between the two runs.

Two independent signed-in Chromium contexts completed ten passes in 257.5 seconds, firing 29 and 24 rounds. The server debited three sets of powder and shot per ship and paid each captain 75 silver once. The desktop captain rejoined in 13 seconds. The mobile captain could see the warning and fire while the Kraken model was still loading. In a separate withdrawal check a captain rowed across the rim without firing and received no share.
