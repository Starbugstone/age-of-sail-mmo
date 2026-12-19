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

## Online scope proposal

The multiplayer design below remains unimplemented and unbenchmarked. The [single-player demo](gameplay-demo.md) can test tactics and rewards independently of shared trade and presence.

Keep the first playable alpha centred on trading, exploration, visible players, persistent progression and proximity chat. No PvP. Do not block launch on synchronous cooperative combat. Solo NPC encounters are an optional next slice; preserve space for cooperative features without prematurely building a simulation service. O2switch/PHP/MariaDB remains the sole required production host.

## Levels of cooperation

| Mode | Approach | Relative hosting risk |
| --- | --- | --- |
| Social sailing | Voluntary convoys, shared destination, existing presence | Low |
| Group delivery | Server-tracked aggregate deliveries and reward ledger | Low |
| Shared discovery/gathering | Server-authoritative objective contributions | Low |
| Solo encounters | Private persisted encounter, server resolves timed actions | Low to moderate |
| Group boss | Small instance, shared event timeline and tactical decisions | Moderate; prototype after benchmarks |
| Continuous naval combat | High-rate authoritative simulation and collision | High; defer |

Group contracts let players help one another even if they log in at different times. A convoy might eventually have a shared objective and escort rewards; it does not need synchronized collision or combat. Keep individual cargo, rewards and wallet authoritative.

## Local Kraken exercise

[**Fight the Kraken**](armament.md#fight-the-kraken) gives one practice brig a fixed hunting ground. Its 720 m radius is measured from the first breach. A living ship escapes by crossing the boundary under sail, oars or its remaining momentum. Closing the tab discards the exercise. The [sighting](provenance/kraken.md) is a separate animation viewer.

The encounter runs at the sailing model’s 30 Hz step. Each pass plays a 28-second action at a seeded pace. The first is a slam. A grab and a diving surge follow, then the sequence repeats. A new breach takes a single lead on the ship’s current course while the creature is submerged. The threatened area stays fixed after that. The warning changes from danger to clear as the brig moves. Below or at half strength the Kraken moves faster, adds four damage and shortens each warning by two seconds.

| Attack | Initial warning | Damage before bracing | Threat |
| --- | ---: | ---: | --- |
| Slam | 8 s | 25 | 19 m around the wrist impact |
| Grab | 9 s | 18 | 15 m around the hook, with a five-second hold |
| Diving surge | 8 s | 30 | 72 m around the breach |

Each tick advances the brig, resolves incoming rounds, checks for escape, completes any due repair and then applies a due attack. A winning shot takes precedence over escape and either takes precedence over a simultaneous blow. Fire orders consume ammunition immediately. A gun must be loaded, in range and on the correct side, with enough time left for its round to reach the exposed mantle. Hits use the committed firing solution. The display follows the resolved state even with reduced motion.

The seed, help pause, example prize, combat clock and orders belong to the isolated practice tab. No player inventory, shared position or saved voyage is accepted or changed. The numbers are [tuning defaults](../shared/data/pve/kraken.json) for a local playtest. Network timing and rewards need separate validation.

## Deferred encounter example — Kraken (outside alpha)

A server-scheduled attack windup, visible to all participants, gives captains a meaningful time window to choose an action: change position, brace, repair, fire, or retreat. The browser animates tentacles, cannon flashes, waves and damage effects immediately for cosmetic feedback. The server determines actual damage, action eligibility and outcomes. Consider reload intervals around 8–15 seconds and telegraphs around 6–10 seconds as initial tuning experiments, not fixed design. With 2–3 second polling, choose windows generous enough to cover polling delays, network jitter and accessibility needs. Timing must be based on received authoritative state; no action should require sub-second reaction to an unseen event.

Use a separate small PvE scene (provisionally 2–4 human captains), entered via a server-verified nearby encounter invitation. Participant membership, ship state, ammo, cooldowns and position are canonical. Open-world spectators do not need combat snapshots; the world can show an encounter marker. No player damage, boarding or competitive hit detection.

## Request-driven encounter simulation

Maintain encounter state, participants, revision, logical time, bounded event schedule, and recorded action IDs. A command transaction:

1. Authenticate active membership and session; lock encounter and relevant participant state in a documented consistent order. Deduplicate action ID and reject stale/invalid input.
2. Advance authoritative time to the command's server-received/effective time, processing due events in deterministic order. Define tie-breaking and deadline rules so no double action or retroactive attack is possible. Use fixed seeds/server-generated outcomes where appropriate, not client-reported hits.
3. Validate position, range, ammunition, reload and eligibility; enqueue or resolve an accepted action. Atomically persist revisions, participants and scheduled effects. Return current snapshot/event cursor.
4. On terminal resolution, record rewards and costs atomically or via an idempotent settlement keyed by encounter and participant. Retries cannot grant double loot or avoid damage. Define inventory overflow, retreats, disconnect and abandoned encounter outcomes before implementation.

Polling may project due state for display without persisting every read; when an authoritative deadline or terminal settlement needs processing, materialize it with a short transaction. Cron can clean up or settle abandoned encounters, but active gameplay must not depend on minute-level cron. Cap catch-up work and total event counts; no request spins waiting for a future action. Disconnections must not pause a shared battle or allow reward duplication; select fair grace/retreat rules. Rejoin returns an authoritative revision and reconciles visuals. If no one is present, bounded resolution rules expire the instance and prevent farming.

Potential future endpoints: POST /encounters/{id}/join, POST /encounters/{id}/actions, POST /encounters/{id}/leave. Snapshot and event cursor may be folded into /presence/sync while in the instance, rather than adding a second polling loop. Suggested entities: encounter, encounter_participant, encounter_event, encounter_action_receipt, encounter_settlement. This is a proposal, not a final migration.

## Load and gameplay gates

At 2-second sync, 4 captains contribute 2 sync requests/second; 10 simultaneously active four-person encounters contribute 20 sync requests/second if all 40 participants use that cadence. These are part of existing presence traffic, not additive if sync is combined. Actions and processing/locking add load. Full response sizes, PHP bootstrap, shared-state lock contention and unrelated hosted websites matter more than rendering. Test under approved limits alongside normal trading, chat and sailing traffic.

Start with deterministic unit tests and two-browser local solo/coop spikes. Test concurrent final hits, simultaneous commands and event boundaries, server restarts, duplicate receipts, disconnected participants, delayed polls, stale revisions, unauthorized membership and forged damage/loot. Verify funds, ammo, cargo and rewards remain consistent; no PvP or double settlement.

Gate any release on measured p95 request latency, no sustained hosting throttling, and players reliably seeing telegraphs before decisions expire. Start with a low group cap. If tactical timed actions feel too sluggish on short polling, retain noncombat cooperation, defer group combat or evaluate the already-available Oracle VPS for push/simulation. Do not move to a paid VPS just to fulfil this proposal. Continuous combat is a separate architecture decision; a push gateway alone does not provide an authoritative simulation.
