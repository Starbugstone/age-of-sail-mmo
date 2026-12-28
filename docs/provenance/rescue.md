# Rescue boat at sea

The [boat](../../frontend/apps/ocean-lab/src/distressBoat.ts), [survivors](../../frontend/apps/ocean-lab/src/distressFigure.ts), [facial profiles](../../frontend/apps/ocean-lab/src/portrait.ts), [heaving line](../../frontend/apps/ocean-lab/src/distressLine.ts), [boarding ladder and passenger poses](../../frontend/apps/ocean-lab/src/distressPassengers.ts) and [signal, lantern and staging](../../frontend/apps/ocean-lab/src/distressView.ts) are original procedural artwork for this project. Babylon.js builds the meshes from TypeScript and painted vertex colours. There are no downloaded models, textures or third-party art inputs. The project licence remains undecided.

The roughly seven-metre open boat has a raked transom, a raised stem, overlapping strakes, a blue sheer band and a pale rail. Five thwarts span bent frames. The crew have shipped two striped sweeps inside the gunwales. Two seated survivors and a standing lookout wear different headgear and sashes. The frayed red and cream quarters are a fictional signal for this encounter. The lantern uses an emissive glass body and a small additive halo driven by the environment's lamp level.

## Motion and visibility

The renderer samples the existing ocean at the boat's centre, bow, stern and both sides throughout the encounter. It bounds pitch and roll, draws the boat clear of the player's beam and keeps the receiving side through a bow-on pass. The optional watch camera can use the tender's drawn position as it moves away from the chart mark.

During the eight-second transfer, a weighted end arcs out from the player's near rail to the tender's forward gunwale. The line takes up slack as the tender turns alongside. Both ends follow the rendered hulls, including pitch, roll and heave. One reusable tube mesh carries the hemp and darker bindings. Its width scales within limits for visibility at different camera distances.

A rope ladder hangs from the receiving rail between the two aft fittings. Its wooden treads, bindings, side ropes and grab posts share one mesh. The survivors step from the gunwale onto the same ladder in turn, with the lookout last. Each figure has a waiting pose, a standing pose and two climbing poses. The hands reach for opposite grips as the boots alternate at the 34 cm tread spacing. The ladder and climb follow the ship's pitch and roll. The tender rises slightly as it empties. A slipped line returns the boat and its occupants to their waiting positions.

Once the simulation confirms the rescue, the three passengers share a single static mesh on the player's deck. The heaving line draws back and the empty boat drifts clear, fading over the final 1.5 seconds of a five-second linger. The passengers remain aboard until landing. The group uses the same 220 m detail limit, measured from the player, and needs no wave samples.

The local voyage checkpoint remembers the receiving rail during transfer and while passengers are aboard. Reloading mid-climb keeps the ladder on that rail even after a bow crossing. Reloading after boarding restores the deck group without spawning a tender. If an older save lacks a valid side, the view uses the boat's bearing during transfer or starboard once aboard.

Reduced motion holds the waving gesture, cloth ripple and idle yaw still, reduces tilt, shows a fast line without the throw and skips individual climbs and cast-off drift. All changes are cosmetic. The view never moves the encounter site or the player's ship and never decides whether a rescue succeeds.

Each person has a shaped face, neck, shirt, breeches, boots and separate grips for the ladder. A small cache holds the twelve sets of packed pose data across rescues. The view prepares one waiting pose per update on approach inside 260 m and prepares further poses as the line goes out. A close reload can request missing poses immediately. The renderer recomputes normals around flexing limbs and blends the other normals. Every scene owns its meshes, changing buffers and materials. The three standing poses also supply the group aboard.

The hull and fixed fittings share a single mesh. Below 148 m camera range the nearby cask and two broken boards take separate wave samples when clear of both boats. At 220 m a simpler hull rides one height sample, with the signal and lamp still visible. The view skips sites beyond 850 m from the player. These distances are tuning defaults. The [headless tests](../../frontend/apps/ocean-lab/src/distressView.test.ts) cover geometry, clearance on all three ship sizes, wave orientation, line motion and attachments, transfer order, rung and grip alignment on both sides, deck handoff, reloading, interruption, release, lamp state, motion settings, culling and disposal.

## Story scenes at sea

The [shapes of the story scenes](../../frontend/apps/ocean-lab/src/atlas/story/scenes/props.ts) (sandbar, wreckage, casks, rock with a lantern, swimmer, bronze hand, volcano, candles), their [plume](../../frontend/apps/ocean-lab/src/atlas/story/scenes/plume.ts) and their [flames](../../frontend/apps/ocean-lab/src/atlas/story/scenes/flames.ts) are original procedural artwork made for this project in December 2026 with the same painter and figures. They use no downloaded model, texture or third-party art. The hulls in those scenes are the [ships of the game](ships.md). See [quest signs](../quest-presence.md#at-sea).
