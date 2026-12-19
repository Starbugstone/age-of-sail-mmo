# Kraken model and animation

The Kraken is an original creature for the isolated sea practice scene. Its shape, colour, rig and choreography are authored in `assets/blender/kraken/`. There are no external meshes, scans, photos, motion clips, fonts or texture packs. The encounter has no authority over damage, movement, cargo or rewards. The demonstrated strike lands in the sea off the bow.

## Rebuild

Run from the repository root with Blender 5.2 LTS and its bundled Python and NumPy.

```sh
blender --background --factory-startup --python-exit-code 1 --python assets/blender/kraken/build.py
```

The game loads the single resulting `frontend/apps/ocean-lab/public/assets/kraken/kraken.glb`. Append `-- --out /path/to/directory` to compare a fresh build elsewhere. Append `-- --blend --review` to also save a packed, editable scene with the rig and action, and eight neutral-light studies in the ignored evidence directory. The exporter runs before adding the review lights or camera.

- `sculpt.py` builds the fluted hood, swept ear fins, layered eye rims, articulated beak, eight tapered arms and 332 raised cups with recessed centres. The cup bases use the same neighbouring joint weights as the surrounding arm. Shorter links near each tip preserve the curl.
- `pigment.py` paints a seeded 1,536 × 1,536 sRGB atlas. Deep violet washes under the mantle, coral streaks, ochre rings, pale cup rims and radial amber irises keep the face and the inward side of each arm legible against the blue water. Each island has an eight-pixel margin.
- `motion.py` gives each arm its own series of bends, headings and cup rotations. Each joint follows the shoulder with a delay proportional to distance along the arm. The delay shortens during the strike. The chains keep their length as the body rolls, and the tips curl on shorter radii than the heavy bases.
- The mantle expands before the lunge and contracts during the dive. Four rays per fin carry a sweep from the base to the trailing edge. The jaw hinges open. Each iris retracts slightly as two lids close against the spray.
- `build.py` bakes the 28-second `Soundings` action at 24 samples per second, with 673 keys including both endpoints. Babylon interpolates joint rotations between keys. The model uses metres, Y up and the face towards negative Z.

## What to look for

Open `?practice=kraken` for the sighting. On the Vite development server a reproducible view is `?shot=1&kraken=1&hud=0&quality=medium&pos=-186847,802618&heading=0&zoom=0.11&orbit=7&sea=breeze&utc=2026-06-15T12:52:00Z&t=15`. Set `t` in seconds or add `&paused=0` to let the clock run.

| Seconds | Action |
| --- | --- |
| 0–5 | A single searching tip surfaces around 1.6 s. The hood breaks through at 2.3 s and sweeps diagonally towards the ship. The eyes open as the face clears the water. |
| 5–10 | The creature settles, changes the angle of its gaze, blinks and probes with alternate arms. |
| 10–16.5 | The head dips. One shoulder drops as the opposite arm coils into an S, lifting the tip about 27 m above still water. |
| 16.5–17.75 | The body drives forward. The arm uncurls and hits the water off the bow at 17.45 s. |
| 17.75–19.25 | The arm follows through more than 7 m below the surface. It emerges tip first around 18.6 s and hooks back towards the body. |
| 19.25–22.5 | The arms take up the recoil in succession as the body rolls back. |
| 22.5–28 | The mantle fills, narrows and rolls away. The eyes close before the head dives. One last curled tip trails until about 25.75 s. The loop joins below water. |

The timings use a level sea. Waves can hide or reveal the tips a little earlier. Reduced motion stays within 6.62–6.88 s of the watching pose, without the strike, airborne spray or spreading waves.

## Rendering and verification

The client anchors the creature 36 m ahead and 22 m to starboard of the **starting** pose. The anchor stays fixed through camera movement and origin changes. The same simulation clock drives the body, the contact patches and the spray. The water sampler supplies both the wave height and slope. The burst sites come from the wrist joints at impact, so the thrown water stays at the strike as the arm retracts.

The sighting alone enables four local wave fronts. The ocean shader and the brig's buoyancy probes use the same positions, radii, strengths and slopes. The initial surge comes from the surfacing mantle, the slap and its return wave start at the wrist, and the final trough follows the diving mantle. The trough and aerated water decay across the loop boundary. The camera approaches from the starboard quarter and rises to follow the dive. Dragging and zooming remain available while paused. The sound cues combine the existing sea, surf, wash, splash and timber recordings on the effects bus.

The GLB contains 27,807 vertices, 52,340 triangles, 166 joints, 167 animation channels and one embedded JPEG. It occupies 3,993,392 bytes in the Blender 5.2 export. The three opaque draws are the hide, cup interiors and eyes. One additional transparent draw covers 8 crown sites, 16 arm probes and 4 impact sites. Each site has at most 10, 36 or 60 quads on Low, Medium or High and one on reduced motion. A second transparent draw on Medium and High shows water falling from wet limbs. Release positions and velocities come from the loaded action sampled at 8 Hz. The renderer skips the creature beyond 500 m on Low and 1 km on other presets.

The focused Vitest suite loads the real GLB in Babylon. It checks the weights and eight moving chains, the first arm before the head emerges, the sweep of the hood, blinking, breathing, impact, the last trailing tip, reduced motion and cleanup. It seeks directly to both ends of the exported action to compare all joint transforms. The focused `journeys-kraken.spec.ts` checks the rendered silhouette and the height of the raised and submerged wrist.

The Blender study sampled the deformed mesh at every key. An independent Babylon replay at 60 Hz placed `Hunter.L.21` about 8.3 m to starboard and 4.4 m ahead of the start at 17.45 s, within 0.1 m of still water. A local clearance check sampled the arm centrelines with tapered radii against each other, the head and the stationary hull. It excludes the embedded shoulder roots and does not guarantee triangle-level clearance during free sailing. The studies do not establish frame times on a mobile device.

In local headless Edge with WebGL 2 on an RTX 2060 at 1,440 × 900, one 28.2-second run of the live practice scene per preset yielded 4,025 animation frame intervals on High and 4,060 on Medium. Both runs measured a median of 6.9 ms and a 95th percentile of 7.0 ms after startup. These figures measure browser frame pacing on this machine. A separate 1,920 × 1,080 High replay checked all 840 poses at 30 Hz against simulation time.
