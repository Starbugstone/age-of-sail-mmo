# Kraken model and animation

The Kraken is an original creature for sea practice. Its shape, colour, rig and choreography are authored in `assets/blender/kraken/`. There are no external meshes, scans, photos, motion clips, fonts or texture packs. The sighting shows the full action at a fixed point off the bow. The [playable fight](../armament.md#fight-the-kraken) directs the same rig from a separate local simulation. Neither scene can change a persistent voyage.

## Rebuild

Run from the repository root with Blender 5.2 LTS and its bundled Python and NumPy.

```sh
blender --background --factory-startup --python-exit-code 1 --python assets/blender/kraken/build.py
```

The game loads the single resulting `frontend/apps/ocean-lab/public/assets/kraken/kraken.glb`. Append `-- --out /path/to/directory` to compare a fresh build elsewhere. Append `-- --blend --review` to also save a packed, editable scene with the rig and action, and eight neutral-light studies in the ignored evidence directory. The exporter runs before adding the review lights or camera.

- `sculpt.py` shapes the ribs and furrows directly in the hood. A scalloped fin folds back on each side. The brows taper into the cheeks, the eyelids close over the slit pupils and the lower beak hinges under the hooked upper beak. On the eight arms, 332 raised cups have recessed centres. The largest cups have ten sides and the smallest six. Their bases use the same neighbouring joint weights as the surrounding arm. Shorter links near each tip preserve the curl.
- `pigment.py` paints a seeded 1,536 × 1,536 sRGB atlas. Umber and oxblood ridges, violet recesses, scars and broken flecks follow the sculpt. Each pair of arms starts at a different point in the pattern. Two 768 × 768 linear textures control roughness and fine surface relief. The roughness describes a drying hide. In the game `skin.ts` darkens and wets the skin near the waterline, and all of it for a few seconds after a breach. The tangent-space normal map adds small raised bumps and grooves to the hide. Its edges flatten where the arm wraps around the atlas seam.
- `motion.py` sets each arm’s general direction and the delay from shoulder to tip. The delay shortens during the strike. In `contractions.py`, bends travel in both directions along individual arms. A short arm can draw back from the tip while a wide arm sculls outward. A second bend turns the cups sideways and lets the tip curl back on itself. Blender bakes the rotations with the lengths of the segments fixed.
- The mantle expands before the lunge and contracts during the dive. Four rays per fin carry a sweep from the base to the trailing edge. The jaw hinges open. Each iris retracts slightly as two lids close against the spray.
- `build.py` bakes the 28-second `Soundings` action at 24 samples per second, with 673 keys including both endpoints. Babylon interpolates joint rotations between keys. The model uses metres, Y up and the face towards negative Z.

In the arm's local frame, +Y points along the limb and −Z points between the sucker rows. On an outstretched arm the dark hide faces up and the cups face the sea. As the tip folds back, the wrist rolls the cups into the bend. The first searching hook and the last trailing hook start that turn before they break the surface. The strike holds its contact angle through the catch.

Blender measures the roll after applying drag and the tilt of the head. It carries the face direction around each bend, then distributes any remaining twist along the wrist with a limit of 27° per link. This preserves the joint positions at the authored keys and the timing of the splash. During a live grab, the elbow counters the shoulder twist to keep the rows underneath between tugs.

## What to look for

Open `?practice=sighting` to watch or `?practice=kraken` to fight. On the Vite development server a reproducible view is `?shot=1&kraken=1&hud=0&quality=medium&pos=-186847,802618&heading=0&zoom=0.11&orbit=7&sea=breeze&utc=2026-06-15T12:52:00Z&t=15`. Set `t` in seconds or add `&paused=0` to let the clock run.

| Seconds | Action |
| --- | --- |
| 0–5 | The bend of one searching arm surfaces at 1.54 s, just before its tip at 1.61 s. The hood breaks through at 2.3 s and sweeps towards the ship. The eyes clear the water around 2.95 s. The beak opens with a low, rattling call at 3.72 s. |
| 5–10 | The creature settles, changes the angle of its gaze, blinks and probes with alternate arms. |
| 10–16.5 | The head dips. One shoulder drops as the opposite arm coils into an S, lifting the tip more than 22 m above still water. The screech begins at 15.12 s. |
| 16.5–17.75 | The body drives forward. The arm uncurls and hits the water off the bow at 17.45 s. |
| 17.75–19.25 | The arm follows through more than 7 m below the surface. It emerges tip first around 18.6 s and hooks back towards the body. |
| 19.25–22.5 | The arms take up the recoil in succession. The right hunting arm sculls back along the flank, curling its tip clear of the bowsprit. |
| 22.5–28 | The mantle fills, narrows and rolls away. The eyes close before the head dives at about 24.4 s. One last curled tip trails until about 26 s. Both ends of the loop are below water. |

The timings use a level sea. Waves can hide or reveal the tips a little earlier. Reduced motion stays within 6.62–6.88 s of the watching pose, without the strike, airborne spray or spreading waves. During a fight this pose still submerges between attacks. The written warning, impact and damage continue on the combat clock.

Tap the sea or the speaker to hear the [recorded voice](audio.md#kraken-voice) and [surf](audio.md#kraken-water). The grab has a shorter, raspier warning. The diving surge skips the attack cry. The calls and water sounds follow the pass clock and fade with distance. Holding a pose, seeking across a cue or watching with reduced motion does not trigger them.

## Striking the ship

The rules in `battle.ts` and the server's `Attack.php` place each breach and each threatened circle. The model then has to reach the ship they name. `aim.ts` follows the ship from the committed target. It tells the renderer whether the blow lands and which part of the rail is nearest. `reach.ts` turns the body by up to a few metres of lunge and bends the outer joints of the striking arm. None of this feeds back into the rules. The arm keeps the length of every segment.

- **Slam.** The arm rears high over the shoulder, with the forearm held clear of the head. It falls across the near rail as the damage is applied. Spray climbs the side and the hull rolls away from the blow.
- **Grab.** The arm draws back low and sideways with the cups turned out. It hooks the rail and leaves a coil of arm lying at the gunwale until the grip ends.
- **Miss.** When the ship has left the circle, the arm follows its authored path into open water. The rest of the body keeps its distance from a hull that sails close.
- **Dive.** The filling mantle sends out three shallow rings, then one tall crest. The crest reaches the near side of the hull on the tick that applies the damage and lifts that side first.

The hull is a plan outline with a sheer line in `hull.ts`. A shared [table of strike points](../../shared/data/pve/kraken-strike-parity.json) is checked in both languages, so a change to a rise or a target in one alone fails a test.

A ring of broken water marks the threatened circle from the warning to the blow. It grows whiter and churns faster as the time runs out. Its shape and the words in the warning carry the meaning, without relying on colour. When the creature is out of view an arrow at the edge of the screen names the attack. With reduced motion the ring keeps one brightness.

Between attacks the hood and the eyes hold on the ship. Around second 11 the arms stop swimming and draw in together before the wind-up. A round that lands shuts the eyelids and pushes the body back a moment later. After the winning shot the arms clench and the head rolls over into the sea. A surge spreads from it as the creature sinks.

## Rendering and verification

The first breach is 36 m ahead and 22 m to starboard of the starting pose. A pass has a fixed world position regardless of the ship’s movement and camera. In combat the Kraken can turn and resurface elsewhere between passes. A hit throws an outward fan of ink and droplets and adds an impulse to the mantle’s recoil. A diving surge gathers the arms without a slap. On victory or escape the rig blends into the dive unless it is already underwater. The brig keeps its last sail or oar order after escape.

### Catch and release

An unbraced grab holds a coil at the near gunwale for up to five sailing seconds. The shoulder turns against the roll of the crown so the other seven arms keep swimming. The shoulder and the brig take the strain together at 0.72 and 3.25 seconds into the hold, even when the attack speeds up. Each pull sends a twist down the arm over 0.55 seconds. The elbow bows between pulls and straightens under tension. The bend reverses before the wrist to keep the coil on the rail as the brig rolls and drifts. The brig dips toward the creature and springs upright from its current angle on release. The recorded attitude includes both the sea motion and the pull.

A cannon hit frees the brig on the simulation tick where the shot lands. The arm lets go of the rail and returns to the recorded action joint by joint, with the shoulder leading. Blending the rotation of each joint relative to its parent avoids a long way round when two end poses are more than half a turn apart. Joint rotations preserve the length of the arm segments.

The portrait camera frames the spread arms and the brig at the breach. It moves closer while the arms gather and eases back before the strike, leaving room for the returning hook. Reduced motion keeps the wide view throughout.

### Ocean contact

The sighting and fight enable four local wave fronts. The ocean shader and the brig’s buoyancy probes use the same positions, radii, strengths and slopes. The initial surge comes from the surfacing mantle, the slap and return wave start at the wrist, and the final trough follows the diving mantle. During a diving surge the first three carry the rings that reach the ship. There is no preceding trough on first entry. On later passes it decays at the old breach. During a hold the freed breach slot makes a trough beside the gunwale. On release the disturbance stays at the last contact, even if the ship immediately turns or rows. Reduced motion skips the trough and the pull.

The two long hunting arms cast soft projected shadows on Medium and High. Shorter limbs share the central contact shadow. Low uses the central shadow alone. Framing accounts for the portrait aspect ratio and leaves the horizon in view during the dive. Dragging and zooming remain available while the viewer is paused.

Foam stretches along the wet part of each arm. The renderer follows the crossing between neighbouring joints on the local wave slope. The patches sample the same moving pattern in metres, so the foam can drift under a raised limb. At the slap, two broken sheets of water rise on either side of the wrist. Their speed depends on how quickly the wrist entered the water. Mist and falling spray outlast the sheets. A low thump and a breaking wave sound together on impact. The returning hook triggers a separate surge as it crosses the sampled wave after a hold.

### Render budget and checks

The GLB contains 31,714 vertices, 58,932 triangles, 166 joints, 167 animation channels and three embedded JPEGs. It occupies 4,266,668 bytes in the Blender 5.2 export. The three opaque draws are the hide, cup interiors and eyes. One additional transparent draw covers 8 crown sites, 16 arm probes and 7 wrist sites. The fight reserves 6 more sites to trace the moving crest between the gunwale and the point where the arm enters the sea, plus 7 for the upward crossings and 16 for the threatened circle. The slick that streams from the body between blows borrows the 6 sites of the held arm. Each site has at most 10, 36 or 60 quads on Low, Medium or High. Reduced motion uses a single surface quad at each of the original 31 sites.

The slap samples successive wrist crossings at 60 Hz. The spray moves along the arm as it lands, then stays at the impact points. On diving, a widening patch of foam stays over the submerged mantle and dissipates before the next breach. A second transparent draw on Medium and High shows water falling from wet limbs. Release positions and velocities come from the loaded action sampled at 8 Hz and adjusted for the creature’s orientation and heave. During a catch, the renderer suppresses the recorded throw from the held arm alone. It samples up to 2.5 seconds of the actual recovery at the same rate. The resulting crossings launch fresh spray and the newly exposed joints shed water into the same draw. The renderer skips the creature beyond 500 m on Low and 1 km on other presets.

The focused Vitest suite loads the real GLB in Babylon. It checks weights, eight moving chains, the searching arm, the sweep of the hood, blinking, breathing, impact, the trailing hook, reduced motion and cleanup. It compares all joint transforms at the two ends of the take and samples hold and release at 60 Hz, including a late interruption, an enraged pass and a winning shot. Tests check clearance from both the body and the camera’s line of sight to the eye. A direct seek and a continuous replay must produce identical spray origins. `contact.test.ts` turns the ship through every 30° of approach. It requires the arm to meet the rail on a hit, stay with it through a hold and leave open water on a miss. The focused browser journeys check the rendered silhouette, a phone broadside, a braced hit, repair, shooting free of the hook, sailing clear, sinking and restart.

The orientation test measures the skinned cup vertices in Babylon and checks that the first and last hooks face into their bends. A separate replay found the rows underneath in all 18,481 sampled sections across the 673 keys and all 46,247 sampled sections at 60 Hz. Each sample uses cup vertices with more than half their weight on a joint at least 0.2 m above still water. The arm must reach outward within 30° of horizontal, with a tangent projection of at least 0.3 along the horizontal reach from the shoulder.

The new sculpt kept the positions of all 148 arm joints at the authored keys and the 60 Hz checks. The old and new sightings used identical cameras and simulation times for all 840 frames at 30 Hz.

The deformed mesh cleared a stationary hull proxy by at least 3.17 m across all 673 keys. This does not guarantee clearance for a moving brig. The portrait sighting widens on the backswing. A projection test checks the right arm against the bowsprit at every key from 20 to 22 s in landscape and portrait.

An independent Babylon replay at 60 Hz placed `Hunter.L.21` about 9.54 m to starboard and 6.54 m ahead of the start at 17.45 s, within 0.1 m of still water. Its downward speed peaked at 60.28 m/s at 17.40 s. The mantle crossed the surface at 24.40 s and the final guard joint at 25.82 s. The mesh still broke the surface at 25.92 s and was wholly submerged by 26 s.

The same replay sampled all eight arms at 1,681 instants, including both ends of the loop. Each segment kept its length within 0.03 mm. From seconds 3 to 25, the distance from the base to the tip of the right hunting arm varied from 12.95 to 28.85 m as it folded and unrolled.

Two runs of the production build with sound enabled reached 57 seconds of combat in headless Edge on an RTX 2060 with WebGL 2 and Medium graphics. The drawing buffers were 1,440 × 900 and 375 × 690. Each run recorded 1,008 animation frame intervals during the slap, 720 during the hold and 690 during recovery. In each phase the median was 6.9 ms, the 95th percentile was 7.0 ms and the 99th percentile was 7.1 ms. These are browser frame intervals at the desktop display cadence. They do not measure rendering headroom or physical phone performance.

Those runs came before the arm followed the hull. The first 24 seconds of the fight were then timed in the demo build before and after that change, two runs each in alternating order, in headless Edge on the same card at 1,920 × 1,080. Other work was running on the computer. Values are medians in milliseconds, one per run.

| Preset | Build | Frame interval | GPU time | CPU time |
| --- | --- | ---: | ---: | ---: |
| High | Before | 7.2, 7.3 | 2.79, 3.18 | 6.6, 6.7 |
| High | After | 7.5, 7.7 | 2.98, 3.07 | 6.8, 7.1 |
| Medium | Before | 6.9, 6.9 | 1.55, 1.78 | 4.7, 5.0 |
| Medium | After | 6.9, 6.9 | 1.64, 1.74 | 5.5, 5.3 |

A separate 1,920 × 1,080 High replay checked all 840 poses of the sighting at 30 Hz against simulation time.
