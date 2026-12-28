# Sea rendering

How the client draws the sea, the wakes, the spray and the light around the ship. Everything here is cosmetic: the [sailing model](wind-physics.md) and the [hull physics](ship-physics.md) own speed, position and grounding, and no quality preset may change them. Art sources and review evidence are in [ocean art and rendering](provenance/ocean.md). Dated costs are in [rendering reviews and measurements](rendering-measurements.md). External references for ship and sea behaviour are listed in [ship physics](ship-physics.md#references).

## Water under the hull and at the horizon

The twelve incident bands use the directions and wavelengths in `shared/data/ocean/spectrum.json`. Wind-sea and swell each get a period envelope. The eight wind waves span 6.4–43 m and steer with the wind across a 76-degree spread. Their second harmonic steepens the forward face. Two broader moving groups curve the four crossing swells.

The [wave table](../shared/data/ocean/weather.json) sets open-water significant height, peak period, wind-wave fraction and breaking at the lower boundary of each Beaufort force from 0 to 12. Interpolate linearly in the [sustained sailing wind](wind-physics.md#sailing-wind-floor) and hold the final row above Force 12. Sky, visibility, prevailing swell direction and passage penalties still follow the forecast preset. A change of force redistributes energy among the fixed wavelengths. The long waves carry more energy as the period grows, and the wind train rolls off below 5 m plus 1.65 times significant height. Short gusts move surface detail, cloth and spray without restarting the waves.

The compass reports weather wind. The sails and sea share a 4 m/s floor, so even a zero reading gives a Force 3 sailing breeze and 0.79 m of background sea. At 8, 18 and 35 kn observed, the open-water targets are 1.96, 4.53 and 6.54 m. The 25 m/s live wind cap reaches Force 10. The numerical ocean tests also exercise Force 11 and 12. The curve is tuned for gameplay. Shelter, depth and the shared compression limit still apply to the surface under each hull.

### Heavy seas at sailing distance

The height curve rises faster above 8 m/s of sailing wind. More of the energy goes into long swells so the hull can climb them without chasing every short crest. At 19.4 kn observed the open-water target rises from 3.91 to 4.78 m. The same spectrum drives the mesh and hull probes. Speed, steering and the limits on hull motion stay unchanged.

In open water the highest compressed crests carry longer patches of foam. Diffuse light picks out their shoulders against darker troughs under cloud. On Medium and High, strong breakers throw the existing spray farther downwind. The effect uses the same particle budgets. Reduced motion keeps airborne spray off.

At sailing zoom the camera lowers as the blended significant height grows from 3 to 5 m. The adjustment peaks at zoom 0.22 and fades out at both 0 and 0.44. The horizon stays steady as individual waves pass. Reduced motion keeps the original view.

The [beam reach replay](../frontend/packages/ocean/src/physics.test.ts) isolates wave motion with a half-loaded brig, no wind heel, heading 277° at 12.4 kn and 19.4 kn from the south. Over 60 s at 30 Hz after settling, root mean square heave rose from 0.52 to 0.66 m, pitch from 1.84° to 2.20° and roll from 4.76° to 5.59°.

### Surface sampling and shading

The grid follows the hull in fixed square rings. Previously a second dense patch followed the camera. Orbiting stretched the cells between the two patches and changed the wave bands contributing to a crest, so white lines could move even on a paused sea. The grid now rebuilds only on a quality change. The dense centre covers the hull, fishing floats and nearby chase view. Intermediate cells preserve long swell through 440 m. The camera still determines how many metres a pixel covers.

Startup compiles only the selected water preset. During a quality change, the current sea keeps drawing while Babylon prepares the requested program on a material with no textures or mesh. Only the latest request can replace the grid, wake settings and lighting. The High mirror and shadow map live only while High is active. The [WebGL probe](../frontend/packages/ocean/tests/webgl.js) checks for one water draw per frame during the switch and verifies the new grid spacing.

The CPU inverse and the vertex shader fade each fundamental between 0.65 and 1.55 radians per local edge or projected pixel, whichever footprint is larger. The wind waves’ second harmonic fades independently between 0.55 and 1.35 radians at twice the fundamental frequency. Each frame folds the grid origin and the clock epoch into the spectrum before the GPU upload. Triangle interpolation and texture-only capillaries are cosmetic. The CPU caches the quadratic spline coefficients for 32 recently visited phase-atlas cells (9 KiB for four swells). It uses the horizontal Jacobian to solve for each probe's undisplaced position, then reads height and normal in that same pass. Every inverse iteration uses the filtered spectrum. Shoaling and refraction share a horizontal compression limit of 0.85 even if every local gradient aligns. The optional normal comes in a borrowed result, valid until the sampler's next full `sample()` call. A 3.3 m capillary tile and a cross-drifting 19.7 m chop tile supply the smaller optical facets. Mipmaps filter them by projected footprint.

The horizontal Jacobian marks a crest that is squeezing water into a small area. The front sheds a narrow broken rim above a broader band of aerated water. In rough weather, only steep, locally folding sections get extra foam. Overcast light mutes the green on wave backs while thin nearby tips still transmit light. Spent foam follows a past crest passage at 1.65 seconds on Medium and two passages at 1.65 and 3.9 seconds on High. The [foam web](#one-foam-web) decides which water that foam covers. Unresolved slope variance feeds whitecaps around the ship. As the view becomes more oblique, the detailed foam, surf and bubble shading blend into the coarse result before the shader skips the texture lookup.

At full zoom the 650 m camera can see past the grid’s 440 m band of intermediate cells. Using only interpolated swell height to colour the water exposed the rectangular boundary where the grid stops resolving that swell. On High the four swells themselves now run on past the mesh in the light of each pixel (`farSwellGLSL` in [`waves.ts`](../frontend/packages/ocean/src/waves.ts)): each one fades in as the mesh sheds it, so the long sets reach the horizon. `farSwell` in [`ocean.ts`](../frontend/packages/ocean/src/ocean.ts) switches this on for other presets. From 82 to 380 m of eye distance the fragment shader gradually transfers deep-water colour and reflected light to two crossing samples of the same wind texture. The whitecap blend runs from 65 to 270 m to cover the loss of small geometric crests. The 154 m and 391 m tiles travel at separate speeds proportional to the square root of their wavelengths. Each wraps independently and stops drifting under reduced motion. The broad wind field bends both patterns at fixed world coordinates. Shallows keep their depth tint. The mesh, wave sampling and hull support use the same spectrum at every zoom.

Seen from high up, the same swells and wind packets used to line the sea like corrugated iron. Above a camera height of 60 m the shading of every long face now fades, to a quarter of its strength at 420 m, the chop loses up to 30% and the sun's glint spreads into a smooth sheen. On High the swell past the mesh comes in sets with quieter water between them. The chase views keep their full relief and the mesh is unchanged.

The far-zoom sea journey compares one second of motion in two open-water strips on opposite sides of the former boundary. For a visual check, set Medium, Breeze, 13 kn from 244°, heading 250°, orbit 78°, zoom 1, time 100 s and hour 15. Repeat at hour 22 and zoom 0.82. Look for uninterrupted surface detail between the ship and the haze, with scattered whitecaps in place of straight bands.

Medium and High launch droplets at fixed sites in world space. Each samples the same wave spectrum at its release time, including local depth, slope and crest compression. Small splashes begin in a breeze. Stronger wind carries spray farther downwind. Airborne drops follow a gravity arc and the next wave can hide them. Reduced motion holds wind-driven texture drift and disables airborne spray. Sea state and visibility continue to blend on lab time. The lab waits for the water material to bind before showing the canvas and starting the simulation clock. [Measured water-draw costs by preset](provenance/ocean.md#production-timings-for-this-round)

### Close sailing view and wave response, 13 December 2026

The chase camera starts about 7.3 m above mean water and smoothly rejoins the navigation camera at zoom 0.32. A lower eye reveals the slope between a trough and the next crest. High keeps more wind waves beside the ship by growing the grid interval at 8.5% of distance beyond the 34 m core until it reaches 7.75 m. The fixed grid has 16,569 vertices on Low, 18,273 on Medium and 27,733 on High. The earlier frame timings in [rendering measurements](rendering-measurements.md) predate this change.

On Medium and High, wheel and pinch gestures continue from close chase into a 1–5× optical deck view. The camera keeps its 38 m radius, aims towards the helm, lowers towards the beam and narrows its field of view. Returning to chase restores the sailing lens. The sea grid follows the hull and the terrain selection cache keeps at least the 0.8-radian sailing view, so zooming out in the same position retains the coast. Low and tracked encounters keep their regular framing. The control API still uses zoom 0–1 and reports the extra magnification in `camera().deckMagnification`.

### Crest stability, chop and shore water

To check the grid, pause at x −1210 m, z −2760 m, heading 0°, zoom 0.5, hour 15 and time 120 s. Use Medium, Breeze and 13 kn from 244°, with the sails furled and wind lines off. Sweep the orbit from 107° to 130°, watching the foam on the right of the ship. Sun glints change with the view. Each breaking crest should stay attached to the same wave.

The [19.7 m chop tile](../frontend/packages/ocean/src/windVisuals.ts) travels at about 2.21 m/s, the deep-water phase speed of its middle wavelength (19.7 m divided by 6.3 cycles). This lets the long swells overtake the ripples even in a storm. The longer packets gently bend the chop and shelter the lee of each wave. A broad gleam and finer points of light share a soft highlight limit. Light passing through a compressed shoulder colours short sections of the crest. The foam follows groups of different lengths, with gaps where the smaller waves cross.

The [shore shader](../frontend/packages/ocean/src/shoreWater.ts) uses the chart depth to reveal pale sand and darker rock shelves. High adds mottled light on the bed and uses wind direction against the local bed slope to vary exposure. Near the shore the open-water breakers hand over to the [surf](#surf). In Calm its low, broken waves leave most of the waterline visible. At Velastra, compare Calm and Breeze from (82, 131) looking back at the beach, heading 100°, orbit 86°, zoom 0.235 at 14:15.

The main opaque draw order is player, other opaque geometry, sky, then sea. The terrain colour pass drops rock deeper than the existing 4 m terrain cutoff. Depth from the ships, town and islands keeps covered pixels out of the expensive water pass. The sky has depth writes off and precedes the water because the outer grid reaches beyond the dome. The depth chart, navigation and buoyancy still use the full bed.

### Breeze sea structure and the soft horizon, 16 December 2026

A sailing breeze used to read as one even texture to a hard horizon line. The water shader now takes two weights in the `seaLook` uniform. [`seaLook()`](../frontend/packages/ocean/src/seaLook.ts) computes them on the CPU once a frame from the blended weather, and the thresholds live in `shared/data/ocean/sea-look.json`. Every new shader term multiplies one of the two weights. Where a weight is zero the shader computes what it did before.

| Weight | Value | Zero when |
| --- | --- | --- |
| `seaLook.x`, breeze | daylight × rise over breaking 0.05–0.14 × fall over breaking 0.36–0.52 | night, a flat calm, rough sea and storm |
| `seaLook.y`, clear air | (0.8 at night to 1 by day) × (1 to 0.45 as overcast rises over 0.30–0.62) | never |

Breeze at 13 kn has a breaking factor of 0.22 and gets the full weight. Calm at 9 kn (0.04), Rough at 24 kn (0.60) and Storm get none. All numbers below are tuning defaults.

The breeze weight changes these existing terms:

- **Broad faces.** Beyond the dense grid the 391 m swell sample gains slope (0.30 to 0.42) and the unresolved chop loses a quarter of its weight. The same sample's crest channel adds 0.24 to the facet that drives the distant light and dark, and the fixed air patches lose weight there (0.67 to 0.27). The gust shade already darkens those patches, so the light now travels with the swell.
- **Calm and riffle.** Ripple strength outside a gust falls by 30%. Inside a gust it gains 0.55 and the gust shade deepens from 26% to 32%. The patches move downwind with the existing gust field.
- **Sun path.** The glint brightens on the lit side of a swell facet and dims on its back, between 0.56 and 1.27 times, so the path breaks into bands without losing light overall. Aerated wake water dims the glint by up to 80%, which keeps a wake readable inside the path.
- **Whitecap families.** The distant whitecaps and the resolved breakers gain up to ten times where the existing family field exceeds 0.62–0.74, the top fifth of the sea. A texture replay at breaking 0.22 puts foam stronger than 0.25 on 1.4% of open water, up from 0.02%. Foam stronger than 0.1 covers 2.8%, up from 1.2%. The rest stays unbroken.
- **Low sun.** The existing light through compressed crests gains up to four times with the low-sun signal while the sun is visible. A steep sea already had this light. A breeze swell now shows it too.

The clear-air weight scales a copy of the land's aerial veil: the same four distance bands as the terrain shader, times 0.85. It replaces 18% of the water colour with horizon air at 1,650 m, 31% at 3,000 m and 62% at 9,000 m. The veil multiplies the transmission that the weather haze already uses. Under Breeze visibility the combined haze at 5,100 m rises from 0.32 to 0.68. The bands and the scale are data in the same JSON file. The shader function and the CPU function `seaVeil()` are generated from them, and a test compares the two.

**Cost.** Medium evaluates the veil per vertex and folds it into the haze it already interpolated. High and Low carry one more varying. No preset gains a texture lookup, a draw or a pass. The fragment terms reuse samples the shader already took. The set of pixels with any foam signal, which decides Medium's early return, does not change: 20.8% of open water in the same texture replay. The stricter set that reads the foam detail texture grows from 10.8% to 11.7%. Frame time on a real GPU has not been measured for this change. [Review numbers and whitecap coverage](provenance/ocean.md#breeze-sea-structure-and-the-soft-horizon-16-december-2026)

**To check.** Run the [visual review](client.md#visual-review) for `sea-breeze-far`, `tyrrhenian`, `sea-far`, `sea-sunset`, `sea-storm` and `sea-night` on Medium and High. In the first two, look for light and dark faces out to the haze, whitecaps in groups and a horizon that pales into the sky. In the two sunset shots the path should break into bands and the wake should cross it. The storm and night pairs should not differ from the previous commit. By hand, use the far-zoom pose above (Medium, Breeze, 13 kn from 244°, heading 250°, orbit 78°, zoom 1, hour 15). `seaLook.test.ts` covers the weights for each preset, their bounds, the veil's range and the agreement between the shader and CPU veil.

### Cloud shadows and sheltered whitecaps, 17 December 2026

Two changes to the daytime sea and coast. All numbers are tuning defaults in `shared/data/ocean/cloud-shadow.json` and `shared/data/ocean/sea-look.json`.

**Cloud shadows.** The [baked clouds](#the-baked-sky) shade the sea and the hills below them, and the shadows drift with them.

- **Source.** `SkyBake.paintShadow()` draws the same cloud masses from above into a 256 × 256 map, 17 deck heights (25.5 km) wide and centred on the ship. It is redrawn every 1.5 seconds. Between two drawings the lookup subtracts the drift.
- **Geometry.** [`cloudShadow.ts`](../frontend/packages/ocean/src/cloudShadow.ts) holds the lookup as GLSL and as plain functions. A point on the ground is shaded by the deck point that lies toward the sun from it, by the sun's slope times the height of the deck above that ground. A hillside 600 m up is therefore shaded nearer its cloud than the sea below.
- **Strength.** Daylight × the sun's height (the sine of its elevation rising from 0.12 to 0.32) × the open sky (overcast falling from 0.6 to 0.2). Breeze and Calm get full strength, Rough about a third, Storm none. At night, at a low sun and under a closed deck the strength is exactly zero and the shaders skip the lookup. When the wind aloft turns, the shadows fade out, take the new track and return over six seconds.
- **What a full shadow removes.** On the sea: 70% of the sun's glitter and of the light through the crests, about a quarter of the water's own colour (× 0.70, 0.75, 0.82), 12% of the reflected sky and 20% of the foam light. The reflected clouds stay. On land: the ground keeps × 0.66, 0.72, 0.82 where a ridge has not shaded it already, and tree crowns lose 30%.
- **Range.** No shadow falls within 300 m of the ship, and the shadows reach full strength 750 m off. They fade out again between 6 and 12 km from the ship.

| Preset | Sea | Hill ground | Trees |
| ------------------------------ | --: | -----: | ----: |
| Low | none | none | none |
| Medium | one lookup a vertex | one lookup a vertex | one lookup a vertex |
| High | one lookup a pixel | one lookup a pixel | one lookup a vertex |

Limits, by design or for later:

- Ships, towns and the island fixture's land (`packages/world`) are not shaded. A ship on shaded water would stay sunlit and the close views would lose their sun glitter, so the water within 300 m of the ship stays in the sun with it: a shadow that drifts over the ship opens round it. Set `range.clearFromDeck` and `range.clearToDeck` to zero once ships take the shade. A town or a quay further off can still stand sunlit on a shaded hill.

**Sheltered whitecaps.** The breeze look raised whitecap families everywhere, including lagoons and harbour bays. The gain of the families now scales with the sea room, `seaRoomAt()` in [`seaLook.ts`](../frontend/packages/ocean/src/seaLook.ts): the coastal shelter value rising from 0.55 to 0.95 times the charted depth rising from 25 to 60 m. Both are values the vertex shader already has (the shelter from the phase texture, the depth from the shore tile), so no lookup is added. The Venice lagoon is charted 19–46 m deep and the bay of Dubrovnik 14–37 m, and both lose the grouped caps. Water outside the shore tile reads 80 m and keeps them, as does deep water off a steep coast. The plain crests of the breeze remain everywhere.

**To check.** Run the [visual review](client.md#visual-review) for `venice-overview-far`, `dubrovnik-approach`, `hills`, `headland`, `amalfi-hills`, `sea-breeze-far`, `tyrrhenian`, `sea-storm` and `sea-night` on Medium and High. The lagoon and the bay should be free of white dashes, the open-sea caps should be lacy, and soft shade should lie on parts of the hills and of the distant sea. The storm and night pairs should not differ from the previous commit. The close ship views should keep their sun glitter beside the hull. To see a shadow drift up to the ship and open round it, open the [island fixture](island-fixture.md) at `paused=1&t=100&sea=breeze&windFrom=315&windKn=13&sails=full&zoom=0.72&orbit=10&hour=14&heading=250&quality=high&hud=0` and compare stills after `control.step(10)` and `control.step(150)`. `cloudShadow.test.ts` covers the geometry against `cloudDrift.ts`, the strength for each preset, the clear water round the ship and the far range, and the number of lookups on each preset. `seaLook.test.ts` covers the sea room.

### Sheltered water

The sea now dies down on the way into a harbour. `coastalShelter()` in [`dispersion.ts`](../frontend/packages/ocean/src/dispersion.ts) looks along 16 bearings for land up to 940 m away. A straight coast keeps the lee it had, at most 0.7 of the swell. Water that land closes in on most sides loses up to 0.92 of what is left, and so do the roads of a port, fully within 420 m of the quay and fading out at 1,250 m. The value sits in the phase atlas, so the drawn waves and the waves the hulls ride calm together. Only an eighth of the wind sea is left where no swell reaches, against 0.38 before. Speed, leeway and every other rule of the [sailing model](wind-physics.md) ignore it.

The water shader reads the same share of the open sea (`haven.y`). Breaking, wind strength and gusts fall with it, the body turns greener and more even, and on High the surface starts to mirror its shore:

- The frame is copied once on the GPU as soon as the land, the towns and the sky are in it ([`worldCopy.ts`](../frontend/packages/ocean/src/worldCopy.ts)). The player's ship and then the sea are drawn after the copy, so her sails never hide the town from the water.
- Each vertex walks the shore tile along its bearing to find the land (`landRange()` in [`stillWater.ts`](../frontend/packages/ocean/src/stillWater.ts)). Each pixel follows its reflected ray to that range and reads the copy there, so the image of a town hangs from its quay and the ripples draw it out.
- A ray that leaves the screen falls back to the sky over the last sixth of the view. A ship near the camera is mirrored at the range of the shore behind her, which is too far: High hides this with its own mirror of the near ships.
- After dark, lamps and lit windows are gathered along a longer path and draw broken gold lines towards the ship.

Flat water is not one even blue. Breaths of air cross it as cat's paws, patches of darker, livelier ripples with a sheen between them. The near side of each ripple shows the bright low sky, and the body of the water is lit more than the open sea under the eye. All three grow with the shelter and are drawn only.

The copy is only taken while the coastal program is live. High also lets a cliff darken a working sea within 430 m. Medium and Low calm in the same way. The mirror works on both, and `worldMirror` in [`ocean.ts`](../frontend/packages/ocean/src/ocean.ts) switches it on, but [integrated graphics lose frames to it](rendering-measurements.md#water-and-shore-on-23-december-2026).

Medium and Low show no houses on the water, only lights. After dark each of the 160 strongest lamps near the water draws a broken gold path. The terrain worker gathers them ([`waterImages.ts`](../frontend/apps/ocean-lab/src/atlas/waterImages.ts)), and [`waterImageMaterial.ts`](../frontend/apps/ocean-lab/src/atlas/waterImageMaterial.ts) lays one strip per lamp on the water, from its foot towards the eye and as long as a mirror would show it, and lets the ripples tear it into dashes. A strip begins at the first water on that way and ends at the next land. The way is sounded every 6 m for the first 1,500 m. The soundings themselves stand 8 m apart within a kilometre of the middle of the tile and 24 m beyond. So a mole of 12 m ends a light close by and one of 26 m farther out, but a narrower one can be missed. Each lamp has its own length and strength. The worker sends the soundings for this as a small texture: one square of 2 km around the tile and a coarser one of 6 km, for lighthouses the ship is still approaching. The ripples are counted from the chart, so nothing moves when the next tile of coast arrives. Each tile brings its own material: Babylon stops drawing with one that still holds the soundings of a tile that is gone. The strips are one draw call, fade by 2.6 km, are weaker on an open coast and are not built while High is drawn. Reduced motion holds them still. Painted houses were tried in the same way and left out: they cost an integrated GPU [about 2 ms a frame](rendering-measurements.md#harbour-water-surf-and-horizon-on-25-december-2026).

`stillWater.test.ts` covers the shelter of a lagoon, a straight coast and a port, and checks that the sampled waves calm with the drawn ones.

### Sea colour by region

Every sea used to share one slate blue. [`seaTone()`](../frontend/packages/ocean/src/seaTone.ts) now gives the open water a colour that depends on where the ship is. Each of fourteen seas in [`sea-tones.json`](../shared/data/ocean/sea-tones.json) has three colours: `deep` for water in a trough, `lit` for the sunward face of a swell and `glow` for light coming through a thin crest. The Aegean is cobalt, the upper Adriatic greener and the Nile outflow greenest.

Each sea has a Gaussian weight around its centre with a standard deviation of 80–260 km, and a base colour fills the rest. `LabOcean.setSeaPlace()` blends them on the CPU, at most once a second under way, and uploads three uniforms. A kilometre of sailing changes no channel by a whole 8-bit step, so there is no line in the water. The [island fixture](island-fixture.md) uses the Ionian colour. The colours are display RGB in daylight. Night dims them as before.

[`seaUnderSky()`](../frontend/packages/ocean/src/seaTone.ts) then moves the three colours with the light, once a frame on the CPU. A closed storm sky takes them most of the way to grey-green and a low sun part of the way to bottle green, at the same lightness. The shares and tints are under `skies` in `sea-tones.json`. Before this, a crest in a gale glowed the turquoise of a sunny bay.

### One foam web

Crests, bow wave, wake, surf and spent foam used to break up in separate ways, and all of them turned into soft milky patches. They now add to one foam density. The density then dissolves against a single baked web of bubble walls: thin foam survives only on the walls, and a dense raft closes over all but the widest holes. Green aerated water shows through the gaps.

The [web](provenance/ocean.md) repeats every 6.2 m (`laceTileM` in [`windVisuals.ts`](../frontend/packages/ocean/src/windVisuals.ts)). High shears a second copy, twice as wide, across the first. The number of texture lookups is unchanged. Beside a surf coast Medium gains that second copy, and Low looks up the web once inside the breakers. Elsewhere Low has no web lookup and tears the density with the chop and ripples it has already sampled. Medium and Low leave the shader early where the density is under 0.012, which would dissolve completely. [Measured cost](rendering-measurements.md#sea-colour-foam-and-bow-wave-on-22-december-2026)

In a gale the wind combs spent foam into long threads across crests and troughs. They start at a wind strength of 0.62 and reach full density at 1.2. Overcast storm seas on Medium and High also shade the small windlets on each face, which keeps a big wave from looking moulded.

### One light on everything white

Foam, spray, drops, rain, breaking surf, gun smoke, the splashes of animals and the wash of the kraken take their colour from one place, [`whiteLight()`](../frontend/packages/ocean/src/whiteLight.ts). By day it is near white, warm at a low sun and dimmer under cloud. At night it is the glow left in the sky plus what the moon adds. The moon counts by its phase, its height and the cloud before it, so a wake shines under a full moon and nearly goes out on a dark night. Lightning lights it too, because the flash is in the colour of the sky. The CPU works it out once a frame. `optics.white` is for shaders that grade the finished colour themselves, and `optics.whiteSeen` is the same colour after the [grade](#film-grade), which `FrameContext.whiteLight` hands to the effects outside this package. Banks of mist and the haze over distant splashes use the graded air of the horizon.

A new effect that draws something white should use this colour rather than a brightness of its own.

### Sun glitter

Sunlight gathers in broken patches on the faces of the chop, with quiet water between them. The gate comes from the two bands of chop and the wind field that every preset has already sampled. The backs of the swell stay dark. Close by on High the finest ripples fray the edge of each patch into a few sparks. The gate weakens with distance, where the glitter thins into a path. It replaces a grain of even sparks that made calm water look like sandpaper.

### What the shader costs on integrated graphics

The wash along the hulls is worked out first in the pixel shader, from its own two looks at the chop. It touches few pixels, but in the middle of the shader it slowed the whole view on Intel. Medium and Low replace every `smoothstep` with a straight ramp. Working out the foam before the light, to hold fewer values at once, was slower and was dropped. Time Medium on Intel after moving anything in this shader: counting operations or live values offline did not predict the result.

### Low-eye haze and shallows

From a chase camera the last degree below the horizon covers most of the sea's distance, but the distance bands of the [soft horizon](#breeze-sea-structure-and-the-soft-horizon-16-december-2026) had little effect there. `skylineVeil()` in [`seaLook.ts`](../frontend/packages/ocean/src/seaLook.ts) adds up to 62% of horizon air as the view flattens below a slope of 0.032. It uses the clear-air weight, so it thins a little at night and by half under a closed sky.

Until 24 December 2026 that weight was zero after dark and in a gale, and a dark sea met a lighter sky along a ruled line. `rimVeil()` now adds up to 92% of the sky's own horizon colour below a slope of 0.011, about the last twelve rows of a 900-pixel view, in every light and weather. Sea and sky meet in one tone and only the strip next to the line softens. Both strips are worked out per vertex and add no lookup.

The bed shows to 21–28 m in place of 15–20 m, with a brighter turquoise over sand, stronger moving light on the bed and dark patches of sea grass. The tint is cosmetic: charted depths and grounding do not change.

A [baked bed](provenance/ocean.md) lies under the clear water: rippled sand, broken rock and a net of focused sunlight. The eye's ray bends at the surface before it meets the bed, so the bottom slides under the ripples as the ship moves. Each vertex looks 64 m inland. Flat land means a beach, with sand and a shelf that stays clear about twice as far out. Steep land means a ledge with dark gaps between its boulders. High crosses two nets of light and lets reefs break through the sand. Medium and Low look at the bed once, within 380 m and in the first 8 m of water.

### Surf

Waves roll in on every open coast: they rise, turn glassy, break and run up the beach, one every 5.2 seconds. Charted beds fall about one metre in four, so depth also gives the distance from the shore. Crests are lines of equal phase in the square root of that distance, which keeps them parallel to each beach and headland and bunches them as they come in. [`surf.ts`](../frontend/packages/ocean/src/surf.ts) holds the shape, the clock and the shader code. Gentle bends along the coast and a changing height for each crest keep neighbouring waves different. Each crest whitens only along the stretches where it stands high and runs in green between them (`surfSection`, asked per pixel on every preset), so the white never closes into lines that trace the contours. On Medium and Low the outermost breakers of a storm fade out between 23 and 28.5 m of water, so no crest ends along a depth line.

The tallest breaker grows with the sea from 0.4 m to 3.1 m. The foot of the white roll lies in its own shadow, and the sun behind a wave lights its glassy face. An onshore wind raises it and an offshore wind holds it down. The worker that builds the coast also measures how open each stretch lies along 16 bearings of up to 560 m (`coastalFetch` in [`dispersion.ts`](../frontend/packages/ocean/src/dispersion.ts)). On Medium and Low the breaking zone is also tinted turquoise, which High gets from the charted bed. Harbour basins, canals and lagoons stay quiet, and so do the 60 m in front of a port's quay. Even there an uneven lace of foam laps at the waterline. On Medium and Low the last water over the beach is a film with the wet sand showing through, so the sea ends without an outline. High sees the charted bed instead.

The surf is drawn only. It lifts the visible water and the edge on the sand, but never enters the wave sampler, buoyancy, navigation or grounding. The drawn waves flatten out around the player's hull, which floats on the sampled sea. Reduced motion holds the waves still.

|                         | Low           | Medium        | High                      |
| ------------------------------ | --: | -----: | ----: |
| Range of the surf       | 560 m         | 800 m         | 1,000 m                   |
| Waterline and wave face | From the mesh | From the mesh | From the chart, per pixel |
| Bursts on rock at once  | 3             | 5             | 10                        |

Water beyond reach of a coast uses a program without any of this (the `SURF` define). `LabOcean` compiles the other one in the background and swaps it in when the ship sails near land. Until it is ready the shore keeps its earlier lapping foam. [Measured cost](rendering-measurements.md#surf-and-splashes-on-22-december-2026)

Where the shore stands sheer, each breaker throws up a fan of water. [`burstSites()`](../frontend/packages/ocean/src/splash.ts) finds those places on the chart, and the breakers' own clock decides when each one goes off. A burst is a broad fan with a narrower column climbing out of it, both of threads and mist with no hard edge.

### Wake, light and spray

The live waterline and stern spray use a smooth speed response. The stern history adds a narrow trail at rowing speeds. The extra strength fades out at 3.37 m/s. Each blade leaves thin patches of foam aligned with its last 0.1 s of travel. Their axes stay fixed in world space while the foam spreads and fades. The surface and airborne drops share the same day and night tint. The first 0.12 m/s produces no trail. The response saturates at 5.12 m/s. A narrow hull leaves less aerated water. Two bands of stern foam spread with distance travelled, outlasting the initial froth behind the rudder. Entrained bubbles linger underwater after the white foam dissipates. The stored heading and curvature keep the old wake in place during a turn.

The [waterline fit](../frontend/packages/ocean/src/wakeGeometry.ts) follows the shipyard sections from the bilge to the flare of the bow and stern. The shader transforms each nearby water point into the pitched and rolled frame of the hull. A lifting bow sheds its foam and a buried shoulder throws a wider fan. Behind the rudder, two ridges converge around a darker channel. The turn rate strengthens wash on opposite sides at bow and stern. The arms of the V break white along their crests, bright off the shoulder and in thinning dashes astern. Wake spacing follows the distance the centre of the ship actually travelled, including the demo's slower passage through a tight turn.

When ships pass close, each shared mask cell retains the two nearest hulls in one byte. Each water pixel compares their distances in the live ship frames and shades the closer one. Merchants supply the same interpolated position to the wake recorder and the ship renderer. Horizontal contact rules still use the simulation tick. The hull casts a short soft shade away from the light. Wet oak retains a sheen as it rises out of the sea.

On Medium and High, water rises at the player's bow and along the first stretch of each diverging arm. The vertex pass applies this displacement after sampling the incident sea. The crest wraps round the shoulder of the hull and joins the diverging arm where that arm leaves the planking. The height is 95% of the velocity head, capped at 13% of beam and 1.15 m, because a bluff bow stops nearly all of the water that meets it. Local depth, direction of the incoming slope and grid spacing limit the effect. This keeps the hull from lifting itself on its own wake. Pressure and foam continue along the saved track. The player bow samples vertical water rise over 0.12 s at a fixed point. Add through-water speed times forward surface slope and subtract the stem’s vertical velocity to estimate the closing speed. Immersion gates the result. Fast entries spread the sheets along the shoulders. A deeply buried stem sustains spray only while the water is rising relative to the bow. At the waterline, the hull cross-section and local immersion guide a broken collar of foam aft on each side. This keeps the map travel multiplier out of the impact and lets a steep front strike a stopped hull. Each vessel retains one second of bow and stern elevations, impact and speed at 16 Hz in the boat frame. Short sheets connect the jet to the stem as mist and fine drops separate. Launch history resets after a relocation, rewind, long frame gap or reduced motion. Bow and stern share one draw per active boat.

| Current spray budget in quads | Low | Medium | High |
| ------------------------------ | --: | -----: | ----: |
| Shared breaking crests | 0 | 320 | 960 |
| Bow and stern per boat         |  80 |    160 |   640 |
| Bow and stern across the fleet | 400 |    800 | 3,200 |

Bow spray follows the live shoulders. Its sheets start on top of the raised bow wave, at three quarters of its height at the stem. The foam pattern on a sheet is laid in metres, a little longer than it is wide, so a tall sheet tears into clumps instead of threads. Clumps separate into windblown drops, and spray from a breaking crest fades to mist near the eye. A rising wave can strike a stopped bow without also throwing water off the stern. Changing pose while paused clears both the wake and the airborne drops. The GPU reuses fixed buffers and the spray draws share the existing foam texture.

When the bow drives into a sea it also throws up solid [sheets of water](../frontend/packages/ocean/src/splash.ts), two on each side: a broad one laid outboard and a taller one against the planks. Every point of a sheet follows its own ballistic path from the same launch history as the drops. The foam web tears the sheet as it thins, first into holes, then lace, then beads, and the drops fly on from there. A rougher sea throws them higher. Low has the same sheets on a slightly coarser grid, with fewer drops. Reduced motion has none.

The [rain shader](../frontend/packages/ocean/src/particles.ts) shortens and softens drops in drizzle. It bounds their projected length under both the normal and magnified deck lens. This keeps a drop near the camera from cutting a long bright stroke across the horizon.

On Medium and High, the same sampled wave slope and rise can lift the existing bow-wash sound by up to 18%. The effect fades when the stem lifts clear, with the same immersion limits as the foam. The audio gain follows a 0.2 s time constant. The bow wash is silent at rest. Low, reduced motion and a paused lab retain the ordinary speed-based mix. Hiding the tab mutes the master output.

The CPU grid follows the player before each buoyancy calculation, including long manual advances that run between draws. Repositioning the ship clears the old camera heave, cloth trim and wet-timber marks. Replacing the sea while paused refits all floating hulls and resets airborne spray. Continuous forecast changes and ordinary camera moves retain the motion history.

High uses two offscreen passes. A 1024 × 1024 directional shadow map follows the player and fades from 48 to 85 m from the ship. A 768 × 432 planar reflection draws the player's ship and any other ship within 420 m. Land and towns come from the [frame already drawn](#sheltered-water), so they are no longer drawn twice. Local facets distort the image and it fades from 230 to 430 m from the eye. Leaving High disposes both targets. The earlier hardware timings in [rendering measurements](rendering-measurements.md) predate these changes.

The water shader limits long-wave colour variation in gentle seas and reserves strong transmitted light for breaking crests. Fixed patches of sediment soften shallow-water contours. The optical tint and the lapping fringe leave chart depths intact. High filters the reflected waterfront and softens hull shadows. Medium uses local water colour to darken the sky reflection at banks and hulls. Low retains more contrast from the existing fine ripple samples. Sun glitter compresses in intensity before tinting to preserve the colour of the highlight.

### The course on the water

The plotted course is drawn by the water shader ([`courseLight.ts`](../frontend/packages/ocean/src/courseLight.ts)), not by a mesh above it. It bends with every wave, breaks up in the chop, takes the haze of the far sea and passes behind hulls and land without extra draws. `LabOcean.setCourse()` gives the shader the ship, the mark, the reach and a strength. With no course the shader skips it.

- The chevrons stand at whole multiples of 14 m counted back from the mark, so they do not move while the ship does. From 80 m on, the spacing doubles each time the distance does, and every second chevron fades out before that.
- The shader measures from the mark in 32-bit numbers, which are too coarse for a leg of hundreds of kilometres. `courseSkipM()` leaves out whole pulses and chevron pairs in the unseen part, so the chevrons do not shake on a long leg.
- Edges are never finer than a pixel, along or across the course. Far chevrons soften instead of flickering.
- Between the chevrons there are only sparks where the chop catches the light. A slow pulse runs towards the mark, and two rings lie round it. Reduced motion stops the pulse.
- The colour is gold leaf by day and lamplight by night.

`courseChevrons()` follows the same rule on the CPU for tests and inspection.

### Stern lantern visibility

Stern lamps have a world-space reach of 31.6 m. The wake texture covers a 1,440 m square around the player. A night render of the same three-mast trader at 600 m and 900 m showed that the old water shader lost the distant reflection when the trader left that square. The revised shader matches the reference with the wake bounds removed to within one 8-bit channel level at both distances. The 900 m view recovers 407 pixels that differed by at least eight levels in the old render.

Each frame the CPU packs up to eight active stern positions whose reflection can reach visible water, keeping the nearest eight when more qualify. Empty lanes in the last group sit beyond the visible range. Wake contact IDs keep their original slots. The fragment shader rejects pixels outside the lamp bounds, then tests four squared distances together. Only active lamps within reach contribute to the reflection and stern foam. This adds no draw, texture fetch or render target. The shallow waterline collar and offshore breakers fade from 350 to 450 m. At 450 m, both have reached zero as per-pixel seabed sampling gives way to depth interpolated across the coarser offshore triangles. Extending the collar to 560 m left it 88% visible at that changeover.

The [follow-up timings](rendering-measurements.md#stern-lantern-follow-up-timings) compare the storm cameras before and after this change.

### Light, weather and the coastline

At sunrise and sunset, each disc and its path of reflected light follow its own altitude. Twilight and overcast drive the intensity of windows, deck lights and harbour beacons.

While sailing, the rig, wake spray and small waves follow the interpolated visual wind. Wind textures turn about the ship to keep the water under the hull continuous even several kilometres from chart zero. The existing 14-second forecast blend can be interrupted. Paused weather edits still apply immediately for controlled comparisons. Navigation continues to use the selected weather revision and its existing gust policy.

The sail shape follows changes in fill over a 0.42 s time constant. Reefing eases the topgallants and outer jib into their authored furled positions over a 0.85 s time constant while the remaining sails gather halfway. This uses the existing rig joints and leaves reefed drive at 60%. Fold shading follows the cloth motion. The watch scans the horizon and braces against pitch and roll, with less movement at the hands on the rig. The ports use wind-driven striped awnings, pennants, evening lights and, on Medium and High, smoke from the chimney caps. See [scenery construction and distance transitions](provenance/world.md#distance-transitions).

## The baked sky

The clouds are a volume with level bases, rounded tops and light passing through them. They are far wider than tall, and only the heart of a tall cell climbs. Ray marching that volume for every pixel of every frame would cost more than the sea, so [`skyBake.ts`](../frontend/packages/ocean/src/skyBake.ts) marches it off screen into a panorama, one narrow strip at a time. The dome only looks up the result.

- **Panorama.** Width is the bearing and height is the square root of the sine of the elevation, which gives the low sky the most rows. The channels hold opacity, sunlight and sky light sent to the eye, and the share of the air below the clouds that stands in the sun (used for shafts of light). Colour is not baked, so the light can change without a new bake.
- **Cross-fade.** Two finished panoramas are on show while a third is painted. The dome fades from one to the next and moves each one with the wind and the ship since it was painted (`deckPoint`, `panorama`). A jump in place, hour or weather paints a full panorama at once.
- **Preset.** Low bakes 1536 × 448, Medium 2048 × 512 and High 4096 × 1024. Sizes, steps, strip widths and cycle times are in `shared/data/ocean/sky.json`.
- **Reflection.** The finished sky is drawn into a 256 × 256 octahedral map with mipmaps every 8 frames on High and every 24 on Low and Medium, and every 6 while lightning glows. The sea mirrors that one map on every preset.
- **After the frame.** The strips, the reflection and the shadow map are painted once the frame is drawn, one of them per frame. Painted at its start, they made the GPU begin early and wait for the CPU, and the slowest frames on High took 8 to 11 ms instead of 3 to 4 ms. On an integrated GPU the change of target alone costs about 1 ms, so Low and Medium paint wider strips less often.
- **Colour.** [`skyPalette.ts`](../frontend/packages/ocean/src/skyPalette.ts) blends seven sets of colours by the height of the sun. The sky, the fog, the clouds and the sea's horizon read the same uniforms, so they always agree.
- **Night.** [`starField.ts`](../frontend/packages/ocean/src/starField.ts) draws 5,041 real stars and five naked-eye planets in one quad batch, turned by the dated observer rotation. Clouds hide them. The painted Milky Way lies on its real plane and shares that rotation. The Moon follows its topocentric position, phase and angular size, including a dark new Moon. Ambient sky fill keeps the ship readable. The non-geographic island fixture retains its illustrative bright Moon and seeded faint stars.
- **Mist.** A quiet dawn can lay mist on the water. It shortens the visibility of the fog and softens the horizon.

[What decides the clouds over a place and hour](weather-service.md#sky-on-the-client) is in the weather notes.

### Film grade

[`filmGrade.ts`](../frontend/packages/ocean/src/filmGrade.ts) holds one short function that finishes every surface: an S-shaped tone curve that eases off below white, a little more for light above one, and shadows that lean blue while highlights lean warm. It is a polynomial because it runs for every fragment of every surface. On Low and Medium the pixels of the sea, the hulls and the land pay nothing: the sea grades its haze and body colour at the vertices, and standard and PBR materials keep their plain colours, which the curve hardly moves. The dome there uses a shorter form with one curve per channel. A grey comes out the same, and strong colours are a touch less saturated. Numbers are in `shared/data/ocean/grade.json`. Standard and PBR materials get it from a material plugin that `createEnvironment()` registers. A custom shader calls `filmGrade()` on its last line. There is no full-screen pass, because reading the picture back costs a tile-based phone GPU more than the arithmetic. Colours in the palettes are the values before the grade.

A new custom shader that skips the grade looks slightly paler and flatter than its surroundings.

### Rain, squalls and lightning

Tall cells drop curtains of rain, painted into the panorama and leaning with the wind. Under rain the near drops are long streaks round the camera. [`lightning.ts`](../frontend/packages/ocean/src/lightning.ts) derives each strike from the clock and the rain, so ships in the same storm see the same one. A strike is one soft swell of light with no flicker, and two are never less than five seconds apart. Reduced motion turns the lightning and the near rain off and holds the clouds still.

### Geographic celestial positions (28 December 2026)

The Mediterranean sky uses a licensed 5,041-star catalogue and five naked-eye planets in the existing single quad draw. The stars and painted Milky Way follow the same dated observer rotation, including harbour orientation. The Moon follows its topocentric position, illuminated fraction, terminator orientation and apparent size; phase also controls the moonlight on foam and the water glint. Server-synchronised UTC and the accepted captain trajectory supply the observer. Reduced motion holds drift and twinkle but leaves the astronomical clock running, and suppresses simulated meteor streaks. The cloud paintings, lightning, grade and sky reflection pipeline remain in place. See [sky provenance](provenance/sky.md) for calculation boundaries, data licences, authority and deterministic reference tests.
