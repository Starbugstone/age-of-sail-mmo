# Wildlife assets

## Close models

Astra authored the eleven close meshes in Blender 5.2.0 LTS and the shared albedo in Blender’s Python environment with NumPy. Each GLB and the atlas are project-original. The maintainer has not selected a licence. The editable sources are the section curves, wing plans, pose definitions and pigment functions in `assets/blender/wildlife/`.

| File in `frontend/apps/ocean-lab/public/assets/wildlife/` | Close triangles | Full / simplified triangles | Model detail and visual reference |
| --- | ---: | ---: | --- |
| `yellow-legged-gull.glb` | 1,416 | 262 / 86 | Pale mantle, primary mirrors and yellow tarsi. The herring gull plate served as a related-species reference for the head and bill. [Nozeman & Sepp, plate 195](https://commons.wikimedia.org/wiki/File:Nederlandsche_vogelen_%28KB%29_-_Larus_argentatus_%28195pl%29.jpg). |
| `mediterranean-shag.glb` | 1,496 | 290 / 96 | Forward crest, hooked bill, dark green plumage and bronze coverts. The perch has a separate S-neck and drooping wings. [Gould, The Birds of Europe](https://commons.wikimedia.org/wiki/File:GouldBirdsEuropeVBlack_Cormorant.jpg). |
| `bottlenose-dolphin.glb` | 2,928 | 318 / 102 | Melon, short rostrum, countershading, recurved dorsal and a notched fluke. [Berridge, A Book of Whales, plate XVII](https://commons.wikimedia.org/wiki/File:A_book_of_whales_%28Plate_XVII%29_%286002557894%29.jpg). |
| `monk-seal.glb` | 2,874 | 288 / 96 | Broad whisker pads, short foreflippers and paired webbed hind feet. In haul-out the belly flattens against the ledge. [The Monk Seal, Yale Center for British Art](https://commons.wikimedia.org/wiki/File:Anonymous_-_The_Monk_Seal-Monachus_monachus_-_B1977.14.5681_-_Yale_Center_for_British_Art.jpg). |
| `goat.glb` | 2,928 | 318 / 92 | Small landrace, swept-back horns, split hooves, beard and a livestock bell. The Angora engraving informed the horns and beard. [Brehm, Life of Animals, 1896](https://commons.wikimedia.org/wiki/File:Brehm%27s_Life_of_animals_-_a_complete_natural_history_for_popular_home_instruction_and_for_the_use_of_schools._Mammalia_%281896%29_%2820225681100%29.jpg). |
| `grey-heron.glb` | 1,572 | 296 / 96 | Long tarsi and toes, gathered flight neck, nape streamers and spear bill. [Nozeman & Sepp, plate 289](https://commons.wikimedia.org/wiki/File:Nederlandsche_vogelen_%28KB%29_-_Ardea_cinerea_%28289pl%29.jpg). |
| `scopolis-shearwater.glb` | 1,416 | 262 / 86 | Long bowed wing and pale underside. The Manx and sooty shearwaters in the plate informed the wing and body proportions. [Naumann, vol. XII, plate 4](https://commons.wikimedia.org/wiki/File:P_puffinus_griseus.jpg). |
| `fin-whale.glb` | 6,368 | 318 / 102 | Long rostrum, low aft dorsal fin, throat pleats and a pale right lower jaw. [Physalus antiquorum, Common Fin-back Whale](https://commons.wikimedia.org/wiki/File:FMIB_34096_Physalus_antiquorum%2C_Gray_Common_Fin-back_Whale.jpeg). |
| `striped-dolphin.glb` | 2,928 | 318 / 102 | Pale shoulder blaze, forked eye stripe, tapered beak and recurved dorsal. [NOAA Fisheries, striped dolphin](https://www.fisheries.noaa.gov/species/striped-dolphin). |
| `blue-shark.glb` | 2,992 | 294 / 138 | Elongated snout, five gill slits, long swept pectorals, small second dorsal and tall upper tail lobe. [Florida Museum, blue shark](https://www.floridamuseum.ufl.edu/discover-fish/species-profiles/blue-shark/). |
| `sperm-whale.glb` | 7,950 | 312 / 120 | Squared forehead with one offset blowhole, narrow jaw, rounded paddles, knuckles and broad notched flukes. [NOAA Fisheries, sperm whale](https://www.fisheries.noaa.gov/species/sperm-whale). |

The plates and species descriptions informed the anatomical comparisons. All vertices, markings and UV islands were authored for the game. The existing procedural meshes supply the two longer-distance levels. Each impostor card has four triangles.

`wildlife.png` is a shared opaque 1024 × 1024 RGB8 sRGB atlas. The build paints at 2048 × 2048, filters down and gives each island a four-pixel colour gutter. A continuous island covers each animal’s torso and each bird’s wing. Smaller islands carry feathers, fur, skin, horn, horn ridges and metal. PNG is the agreed shipping format until a locally hosted KTX2 decoder and encoder enter the toolchain.

From the repository root, with Blender 5.2 on the path:

```sh
blender --background --factory-startup --python-exit-code 1 --python assets/blender/wildlife/build.py
```

Append `-- --species yellow-legged-gull mediterranean-shag bottlenose-dolphin` to build the first three. Append `-- --out /absolute/path` for an independent rebuild. A clean Blender 5.2 rebuild reproduced all eleven GLBs and the shared PNG byte for byte. The GLBs carry UV0, float animation weights, and for held poses, position and normal deltas. The named joint empties locate the shader’s pivots. The renderer binds the atlas once.

### Adriatic encounters under sail (2026-12-19)

The three models were rebuilt in Blender 5.2 from the project’s lofts. The striped dolphin has a finer beak and a broken pale shoulder blaze above the forked stripe. The shark has a longer swept dorsal, a darker back and a silver line down the flank. The whale’s squared brow transitions into uneven flank folds. The atlas adds worn sucker scars and shallow rake marks on the two cheeks. The source scripts generate all of these markings. No footage or photographs enter the atlas.

The metre lengths in the mesh tables below describe the source files. At sea all representations of an individual use the same [adult size](../../frontend/packages/wildlife-view/src/pelagic.ts). The sperm whale deliberately represents a large bull. The [NOAA historical species account](https://spo.nmfs.noaa.gov/sites/default/files/pdf-content/MFR/mfr464/mfr46410.pdf) records exceptional males around 20 m. [ORCA’s field guide](https://orca.org.uk/species-sightings/whales/sperm-whale) informed the skin folds, forward-left blow and raised flukes.

For sharks and dolphins the wave sample travels with the pose. A depth-limited transparent skin shows the upper body just under the surface. The same animated geometry carries both the submerged markings and the dry fin. Light changes with the slope of the tail stroke. The foam and mist share the existing pool of 32 bursts.

To check the cost of the new close distances, the sailing lab held a July encounter with 25 striped dolphins at the bow and the chase camera 58.7 m from its target. The test switched the swimmer distance between 60 m and the new setting, alternating the order across 20 pairs. Each sample timed seven full-scene redraws using the WebGL 2 GPU timer query. The table gives medians per redraw on Edge, D3D11 and a GeForce RTX 2060. The Medium and High back buffers were 1280 × 720, Low 853 × 480. The three species journeys ran concurrently on a software renderer.

| Preset | Swimmer distance | Painted dolphins / drawn | Wildlife draws | GPU time per scene |
| --- | ---: | ---: | ---: | ---: |
| Low | disabled | 0 / 13 | 2 | 1.204 ms |
| Medium | 60 m | 0 / 25 | 3 | 1.728 ms |
| Medium | 90 m | 25 / 25 | 3 | 1.861 ms |
| High | 60 m | 0 / 25 | 3 | 2.052 ms |
| High | 120 m | 25 / 25 | 3 | 2.109 ms |

These are warm redraws of one pose on a desktop GPU. The comparison isolates the close distance on the same renderer. It excludes loading, live simulation and mobile hardware. A pod straddling a distance boundary can still occupy two batches.

### Albedo and waterline revision

Astra repainted the shared atlas in Blender’s Python build using the original plate references above. At that revision the eight GLBs and the PNG totalled 1,626,838 bytes. The goat uses 120 fewer triangles after joining its four thighs to the torso. Every other triangle count stayed the same.

At `6cf75e2` the X mirror and an extra triangle reversal exposed the inside of the models. The loader now retains the glTF indices through that mirror. A turntable comparison held pose, atlas, material and camera fixed while switching which side of the triangles was visible. The clearest signs were the shearwater’s underside showing through the upper wing and the goat’s far legs showing through its flank. The revised pigments were judged on the external surface at unit gain. The former sheen multiplier was 0.4; each painted mesh now uses its species’ native sheen.

| Species | Prior paint gain | Appearance at the same camera angle after the revision |
| --- | ---: | --- |
| Yellow-legged gull | 1.00 | The mantle is a cooler grey, the primary mirrors stay white, and the folded web now lies below the belly. Its deepest point moved from 4.1 to 7.1 cm below the modelled waterline. |
| Mediterranean shag | 0.45 | Dark green-black plumage retains bronze marks on the wing. At rest the sampled trunk of the back projects 3.5 cm above the waterline, down from 14.0 cm. The neck and bill stay clear. |
| Bottlenose dolphin | 0.55 | A cool slate back and pale grey belly replace the green-grey cast. The near eye, mouth and flipper are visible through a leap. |
| Monk seal | 0.50 | The grey-olive flank now has a dark grey-brown saddle, taupe sides and pale patches at the throat and belly. |
| Goat | 0.65 | The pale upper-leg plates have given way to a continuous flank. Shared vertices join each thigh to the body, fur markings are quieter and the dark stocking grades into the knee. |
| Grey heron | 0.90 | The blue-grey mantle, dark crown and cream neck are visible from the side; the light underwing no longer shows through the flight pose from above. |
| Scopoli’s shearwater | 0.70 | From above the light gull-like wing is now grey-brown with dark primaries and a charcoal trailing edge. From below the breast and wing lining are white. The bill is yellow-ochre. |
| Fin whale | 0.65 | The green-grey upper roll is now dark slate, with pale ventral skin visible in profile. The dorsal fin breaks the water at the same stage of surfacing. |

All eight turntable comparisons used matched view angles and poses. The lab comparisons staged each species within the close band against the same water or terrain at 13:30 on High. The eight GLBs and atlas repeated byte-for-byte in an independent Blender 5.2.0 build.

**Staged loading on Intel.** Three loads of the High fixture at 840 × 540 in Windows Edge 158.0.4370.61, Intel i7-10750H/UHD Graphics, ANGLE D3D11. Each load completed all 18 steps. The first navigation in a fresh browser context peaked at 18.7 ms and totalled 112.7 ms. The two subsequent navigations peaked at 9.2 and 9.1 ms, totalling 80.3 and 80.4 ms respectively. All three named `read yellow-legged-gull` as the longest step in `inspect().wildlife.adoption`. These are elapsed times inside the adoption steps; they exclude fetch, image decode and the rest of the frame.

### Goat coat and gait refinement

Astra reshaped the close goat in Blender 5.2.0 using the same project-original source and historical plate. Five overlapping dark locks give the beard a broken outline. In the grazing shape key the hair hangs from the lowered chin and bends back at the ground. The hind legs have a fuller thigh and lower leg. The fore-to-aft offset between the stifle and hock section centres fell from 9.5 cm to 4.2 cm. Short brush marks follow the coat around the flank and run down the legs into the dark stockings. Only the goat’s 256 × 192 atlas rectangle changed.

The close mesh uses 2,928 of its 3,000 triangles, up from 2,812. The full and simplified meshes retain 318 and 92 triangles. Matched daylight views covered two phases of the walk and the grazing pose. All eight GLBs and the atlas reproduced byte-for-byte in an independent build.

### Close model cost

The first eight GLBs and shared PNG totalled 1,657,219 bytes on disk. A High-preset comparison staged one of each species inside the near band at Wild Shore, with the same camera, poses, simulation times and 1280 × 720 viewport in each pass. The lab used the renderer from `cbdbe31`, an Intel Core i7-10750H with integrated UHD Graphics, and Windows Edge 158.0.4370.61 through ANGLE D3D11. WebGL timer queries enclosed each animal draw. Four interleaved blocks of 32 frames per variant gave 128 samples per variant.

| Eight animals | Submitted mesh triangles | Animal draws | Wildlife draws including effects | Animal GPU time, median | 95th percentile |
| --- | ---: | ---: | ---: | ---: | ---: |
| Procedural full | 2,352 | 8 | 9 | 0.147 ms | 0.313 ms |
| Blender close | 21,002 | 8 | 9 | 0.356 ms | 0.628 ms |

With the bytes already fetched and the PNG decoded, adopting the atlas and all eight GLBs together took 122 ms in this run (88 ms in the preceding run). The GPU timings cover warmed animal geometry; startup, effects, the world and presentation are outside those queries. The capture comparisons used SwiftShader. Sustained voyage frame time, peak herds and mobile hardware remain unmeasured.

### Close models in the renderer

Fable wired the eight models into `frontend/packages/wildlife-view/src/render/` on 2026-12-08. The contract they are read against is [docs/wildlife.md §9.7](../wildlife.md).

- **Reading.** `glb.ts` is a small glb reader with no Babylon in it. `asset.ts` turns a file into the renderer's model data, or refuses it with every breach of the contract named. `shipped.test.ts` reads the eight shipped files in Node on every test run.
- **Loading.** `assetLoader.ts` fetches `wildlife.png` and then the eight glbs in the background. A file that arrives only joins a queue. The renderer takes one step from it in each drawn frame: the atlas texture; then for each species one frame to read and check its file and one to make its material and meshes and repaint its impostor cells; last, one upload of the impostor cards. That is 18 frames for the eight species, however many files arrive together.
- **Fallback.** The procedural meshes are drawn until a species' file is in use, and for good when its file is missing or refused. `inspect().wildlife.assetErrors` gives one reason per refused file. `?wildlifeModels=off` keeps the procedural meshes.
- **Near band.** The original measurements below used a 60 m radius. From 2026-12-19, swimmers use their close models within 90 m of the camera on Medium and 120 m on High, keeping bow riders in the painted band when the camera trails the stern. Birds retain 60 m on both presets. Land animals use 60 m on High only. Low never fetches the files.
- **Draw calls.** A close model is one more thin-instanced batch for its species. The caps of 6, 12 and 20 and the arbitration under them are unchanged: when a scene is over its cap, the batches whose nearest animal is farthest become impostors.
- **Impostor cards.** A loaded species' cards are painted from its close model, with the colour its vertices take from the atlas.
- **Original paint review.** The first integration used species-specific gains and a reduced wet sheen. The [albedo and waterline revision](#albedo-and-waterline-revision) records their values, the winding correction and the subsequent repaint.
- **Reduced motion.** The close batches take the same per-instance pose values as the others: a unit test checks the halved wing-beat rate and the 0.6 amplitude on a close model.

Measured on 2026-12-08 on the development workstation (Intel i7-10750H, WSL2, Node 24.19.0) with the eight files loaded, the same way as the procedural figures under [Measurements](#measurements) and beside them. The browser is headless Chromium on SwiftShader, so nothing here is frame time.

Counts in the running lab with `?wildlife=fixture` (`capture.mjs budget`). The procedural renderer's figure is in brackets where it differs:

| | Low | Medium | High |
| --- | --- | --- | --- |
| Open sea: animals drawn / cap | 40 / 40 | 120 / 120 | 240 / 240 |
| Open sea: wildlife draw calls / cap | 4 / 6 | 12 / 12 (9) | 12 / 20 (9) |
| Open sea: animals drawn with a close model | 0 | 16 | 16 |
| Open sea: impostors | 32 | 80 | 88 |
| 60 m off the shore: animals drawn / cap | 40 / 40 | 120 / 120 | 240 / 240 |
| 60 m off the shore: wildlife draw calls / cap | 4 / 6 | 12 / 12 | 17 / 20 (14) |
| 60 m off the shore: animals drawn with a close model | 0 | 17 | 17 |
| 60 m off the shore: impostors | 32 | 77 (60) | 71 |

The close models add three draw calls where there is room: one batch each for the gulls, the shearwaters and the dolphins near the ship. Medium is at its cap at both stations in this run. Off the shore it was there already, so the three close batches displace the three whose animals are farthest, and 17 more animals are impostors. Animals drawn, animals left out and wave samples are as before.

Draw calls counted by the engine in one frame of the lab (`capture.mjs draws`, three readings each, all equal):

| | Low | Medium | High |
| --- | --- | --- | --- |
| Open sea: wildlife hidden, shown | 9, 13 | 15, 26 | 17, 29 |
| Open sea: difference, and reported by `inspect()` | 4, 4 | 11, 11 | 12, 12 |
| Off the shore: wildlife hidden, shown | 17, 21 | 22, 34 | 22, 39 |
| Off the shore: difference, and reported by `inspect()` | 4, 4 | 12, 12 | 17, 17 |

In the lab stills at High, close zoom draws 10 wildlife draw calls with the models and 9 without, with 29 animals on close models. Medium and far zoom draw 9 and 7 either way: no animal is within 60 m of the camera.

CPU time per update under the NullEngine, the timing test described under [CPU time per update](#cpu-time-per-update), run for both renderers in the same process. Each figure is the middle one of three runs, at a load average of 5.6 to 6.8:

| Median, 95th, 99th percentile in ms | Low | Medium | High |
| --- | --- | --- | --- |
| Open sea, procedural | 0.064, 0.105, 0.151 | 0.093, 0.118, 0.163 | 0.123, 0.152, 0.196 |
| Open sea, models | 0.074, 0.100, 0.146 | 0.101, 0.141, 0.191 | 0.140, 0.160, 0.183 |
| Open sea, models: animals on close models, draw calls | 0, 4 | up to 24, 11 | up to 24, 12 |
| 60 m off an island, procedural | 0.087, 0.144, 0.201 | 0.111, 0.174, 0.256 | 0.150, 0.194, 0.257 |
| 60 m off an island, models | 0.084, 0.108, 0.140 | 0.120, 0.143, 0.173 | 0.153, 0.199, 0.256 |
| 60 m off an island, models: animals on close models, draw calls | 0, 4 | up to 28, 12 | up to 28, 17 |

The close models add between 0.003 and 0.017 ms to the median on Medium and High. Low does the same work in both rows, and its two medians differ by up to 0.010 ms, so only the largest of those differences is clear of the noise. A close model costs the CPU one more batch to fill; its triangles are the GPU's, which this test does not see.

Loading cost, from `inspect().wildlife.adoption`: the time each loading step took on the main thread, without the GPU work it causes later.

| Where | Loads | Frames with a step | Longest step | Sum of the steps |
| --- | ---: | ---: | --- | --- |
| Node, NullEngine | 12 | 18 | 3.0 to 20.5 ms, eleven of the twelve at or under 9.1 ms | 24 to 68 ms |
| Turntable page, SwiftShader | 1 | 18 | 6.8 ms | 56 ms |
| Lab, SwiftShader, load average about 8 | 9 | 18 | 16.9 to 32.4 ms | 92 to 160 ms |

The longest step is the reading of one file, or the making of the gull's meshes, which comes first and runs cold. Reading takes about three fifths of the sum. An earlier arrangement read each file as it arrived, between frames: the frame steps then took 2 to 7 ms, but the reads took 116 to 183 ms in the lab and could all fall between the same two frames. None of this is real hardware. Astra's 88 to 122 ms on Intel is for everything at once, so the two are not to be compared; the same reading with this renderer is still to be taken.

Soak with the models (`capture.mjs soak`, 24 cycles, 503 simulated seconds, 240 rendered frames, sea, hour and preset changing): 88 meshes, 43 materials and 43 textures at the start and at the end. The heap after a forced collection went from 30.7 MB to 34.3 MB. The procedural soak under [Soak](#soak) rose by about as much in half as many frames. In Node, a test draws every preset for 40 simulated seconds with all eight files loaded and finds the scene's meshes, materials, textures and geometries as they were once the files were in, and `dispose()` leaves the scene as it was before the renderer.

## Procedural models and effects

The original TypeScript models supply the longer-distance meshes and the fallback. The measurements below describe the procedural renderer before the close assets arrived.

| Asset | Source | Runtime form | Author and tool |
| --- | --- | --- | --- |
| Scopoli's shearwater, 0.50 m long, 1.18 m wingspan | `SHEARWATER` in [`birds.ts`](../../frontend/packages/wildlife-view/src/render/birds.ts) | Mesh built at start-up, vertex colours | Generated by this project in TypeScript |
| Yellow-legged gull, 0.58 m long, 1.40 m wingspan | `GULL` in [`birds.ts`](../../frontend/packages/wildlife-view/src/render/birds.ts) | Mesh built at start-up, vertex colours | Generated by this project in TypeScript |
| Bottlenose dolphin, 2.22 m long | [`dolphin.ts`](../../frontend/packages/wildlife-view/src/render/dolphin.ts) | Mesh built at start-up, vertex colours | Generated by this project in TypeScript |
| Mediterranean shag, 0.72 m long, 1.0 m wingspan | `SHAG` in [`shorebirds.ts`](../../frontend/packages/wildlife-view/src/render/shorebirds.ts) | Mesh built at start-up, vertex colours | Generated by this project in TypeScript |
| Grey heron, 1.85 m wingspan, 0.9 m tall standing | `HERON` in [`shorebirds.ts`](../../frontend/packages/wildlife-view/src/render/shorebirds.ts) | Mesh built at start-up, vertex colours | Generated by this project in TypeScript |
| Belled goat, 1.17 m long, 0.7 m at the shoulder | [`goat.ts`](../../frontend/packages/wildlife-view/src/render/goat.ts) | Mesh built at start-up, vertex colours | Generated by this project in TypeScript |
| Mediterranean monk seal, 2.42 m long | `SEAL` in [`swimmers.ts`](../../frontend/packages/wildlife-view/src/render/swimmers.ts) | Mesh built at start-up, vertex colours | Generated by this project in TypeScript |
| Atlantic bluefin tuna, 2.0 m long | `BLUEFIN` in [`swimmers.ts`](../../frontend/packages/wildlife-view/src/render/swimmers.ts) | Mesh built at start-up, vertex colours | Generated by this project in TypeScript |
| Fin whale, 20.1 m long | `FIN_WHALE` in [`swimmers.ts`](../../frontend/packages/wildlife-view/src/render/swimmers.ts) | Mesh built at start-up, vertex colours | Generated by this project in TypeScript |
| Striped dolphin, 2.22 m long | [Dolphin loft](../../frontend/packages/wildlife-view/src/render/dolphin.ts) with a dark eye-to-tail stripe | Mesh built at start-up, vertex colours | Generated by this project in TypeScript |
| Sperm whale, 15.1 m long | `SPERM_WHALE` in [swimmers.ts](../../frontend/packages/wildlife-view/src/render/swimmers.ts) with a blunt forehead, low hump, rounded paddles and broad flukes | Mesh built at start-up, vertex colours | Generated by this project in TypeScript |
| Blue shark, 3 m long | `BLUE_SHARK` in [swimmers.ts](../../frontend/packages/wildlife-view/src/render/swimmers.ts) with a pointed snout, tapered pectorals and upright caudal fin | Mesh built at start-up, vertex colours | Generated by this project in TypeScript |
| Impostor atlas, 512 × 192 RGBA, 64-pixel cells | `paintAtlas` in [`impostors.ts`](../../frontend/packages/wildlife-view/src/render/impostors.ts) | Texture painted at start-up from the twelve meshes | Generated by this project in TypeScript |
| Splash, breath and whale-blow puffs, and the contact shadow under an animal on the ground | [`spray.ts`](../../frontend/packages/wildlife-view/src/render/spray.ts) | Procedural shader, no texture | Generated by this project in GLSL |

All of it lives in `frontend/packages/wildlife-view/src/render/`. The species ids match `shared/data/wildlife/species.json`.

## References

Sizes, plumage and coats are written from general field-guide knowledge of the species. No photograph, plate or existing model was consulted while the shapes were written. The lengths and wingspans are the figures in [docs/wildlife.md §9.6](../wildlife.md) where it gives them (gull 1.4 m wingspan, dolphin about 2.2 m) and typical published sizes otherwise. All numbers are tuning defaults.

- **Gull:** grey mantle, white head, black wing tips, yellow bill.
- **Shearwater:** brown back, white belly, long, narrow, bowed wings, pale bill.
- **Dolphin:** counter-shaded grey, a short beak, a hooked dorsal fin, horizontal flukes.
- **Shag:** slim and dark all over with a green-black back, a long neck and tail, a thin hooked bill and a yellow gape. It flies with the neck out and floats with its back awash. On a rock it stands upright, propped on its tail, with its neck in an S and its wings half open and hanging from the shoulders to dry.
- **Grey heron:** grey back, dark flight feathers, white neck and head with a black eye-stripe, a yellow dagger of a bill, long olive legs. It flies with the neck drawn back and the legs trailing, and stands with the neck raised.
- **Goat:** a small dun landrace goat with a dark spine and face stripe, a pale belly and muzzle, scimitar horns swept back, a beard, a short raised tail and a brass bell at the throat. Bells on island goats are in keeping with the period; the breed is not a named one.
- **Monk seal:** a heavy body, dark grey-brown above and paler on the flanks and belly, with a neck, a blunt head and a pale muzzle, short fore flippers and hind flippers that trail. It swims with a side-to-side sweep. Hauled out it lies on its belly with the head raised, the fore flippers spread on the rock and the body tapering to the hind flippers.
- **Bluefin tuna:** a deep, stiff spindle of a body, blue-black above and silver below, with a low first dorsal, sickle-shaped dusky second dorsal and anal fins, short pectorals and a tall crescent tail on a narrow stock. Finlets and the keel on the tail stock are not drawn.
- **Fin whale:** long and slender, dark grey above and pale below, with a small fin set two-thirds of the way back and a tall, narrow blow. The whale's asymmetric jaw colour is not drawn.

## How the models are made

- A body is a loft through a list of cross-sections (`Section` in [`model.ts`](../../frontend/packages/wildlife-view/src/render/model.ts)): nose-to-tail position, half-width, height above and below the spine. A wing is a list of stations from shoulder to tip (distance out, sweep, chord, height, camber), built as an upper and a lower sheet so that the upperwing and underwing carry their own colours. Fins, flippers and flukes are thin sheets.
- Necks, legs, horns and the goat's head are tubes along a list of points, each with a radius (`tube` in `model.ts`).
- Colour is per vertex, written by a function of position: where the gull's grey saddle stops, how far up the dolphin's pale belly reaches. There is no albedo texture.
- Each model has two levels of detail made from the same lists by dropping sections, stations and sides, so the silhouette stays the same.
- Each vertex also stores a second pose, and the shader blends between the two. For a seabird the second pose is the wings folded. For the heron it is the whole standing bird: body tilted up, neck raised, legs down. For the goat it is the neck and head lowered to graze. For the monk seal it is the animal hauled out: belly flat on the rock, head up, fore flippers spread.
- The shag stores a third pose, perched. It is written in the frame the bird is drawn in, so the renderer does not tilt the bird: the body stands at 1.2 rad, the tail lies along the rock, the neck bends in an S and each wing hangs from the shoulder, the arm 0.15 rad and the hand 0.9 rad below level.
- Every pose has its own normals, computed from that pose's triangles (`normalsOf` in `model.ts`), and the shader blends them with the positions. A standing heron, a perched shag and a hauled-out seal are lit as they stand, not as they fly or swim.
- To change a shape, edit the lists and run `npx vitest run packages/wildlife-view`. The tests check the sizes, the triangle caps, that faces point outwards and that the atlas has a silhouette in every cell.
- To look at the result, run the contact sheets: `node ../tools/wildlife-view/capture.mjs sheets` from `frontend/` in the Playwright container (see [the tool's header](../../tools/wildlife-view/capture.mjs)).

## Initial procedural implementation

[docs/wildlife.md §9.2 and §9.6](../wildlife.md) plan Blender models in `assets/blender/wildlife/` and a shared 1024² KTX2 albedo atlas. The first renderer used procedural meshes with vertex colour. The Blender pass above supplies the close models and the shared albedo.

- **Why.** The lab's wildlife entry point is synchronous and has no asset URL, the animals are a few hundred triangles each, and they are never nearer than a ship's length. Lists of sections in code are small, reviewable in a diff, testable in Node and need no export step.
- **What it costs.** There is no painterly surface detail: colour is a smooth gradient between vertices. That is enough at 40 m and beyond, where a gull is about 40 pixels across at most. It would not hold up in a close-up, and the lab has none. The goat and the heron suffer most: a coat and plumage are where a painted texture would show.
- **Moving to Blender later** needs an asynchronous factory or preloaded GLBs, the custom vertex attributes (`wildAnim`, the poses `wildRest` and `wildPerch`, and their normals `wildRestN` and `wildPerchN`) exported as glTF custom attributes, and the same axis convention: +z is the bill, beak or muzzle, +y is up, the origin is the body's centre.

## Geometry and rendering budgets

Triangle and vertex counts are pinned by `models.test.ts`. The caps in §9.2 at the full level are 300 for a bird, 800 for a dolphin, 600 for a goat and 2,500 for a whale; the seal, tuna and shark share the dolphin cap. The simplified level is about a third of the full one.

| Animal | Full level | Simplified level | Impostor |
| --- | --- | --- | --- |
| Scopoli's shearwater | 262 triangles, 169 vertices | 86 triangles, 69 vertices | 2 atlas cells: wings spread from above, at rest from the side |
| Yellow-legged gull | 262 triangles, 169 vertices | 86 triangles, 69 vertices | 2 atlas cells |
| Mediterranean shag | 290 triangles, 185 vertices | 96 triangles, 76 vertices | 3 atlas cells: in flight from above, floating from the side, perched from in front |
| Grey heron | 296 triangles, 192 vertices | 96 triangles, 80 vertices | 2 atlas cells: in flight from above, standing from the side |
| Goat | 318 triangles, 185 vertices | 92 triangles, 62 vertices | 1 atlas cell, side view |
| Bottlenose dolphin | 318 triangles, 196 vertices | 102 triangles, 88 vertices | 1 atlas cell, side view |
| Mediterranean monk seal | 288 triangles, 174 vertices | 96 triangles, 78 vertices | 2 atlas cells: swimming and hauled out, both from the side |
| Fin whale | 318 triangles, 196 vertices | 102 triangles, 88 vertices | 1 atlas cell, side view |
| Striped dolphin | 318 triangles, 196 vertices | 102 triangles, 88 vertices | 1 atlas cell, side view |
| Sperm whale | 312 triangles, 186 vertices | 120 triangles, 90 vertices | 1 atlas cell, side view |
| Blue shark | 294 triangles, 212 vertices | 138 triangles, 134 vertices | 1 atlas cell, side view |
| Atlantic bluefin tuna | 282 triangles, 192 vertices | 114 triangles, 108 vertices | 1 atlas cell, side view |

These procedural models use vertex colours. The impostor card is 4 triangles and 6 vertices and reads a 512 × 192 RGBA atlas with mipmaps, 18 of its 24 cells in use. Spray is one mesh of 512 triangles: 32 bursts of 8 puffs. A contact shadow uses one puff of a burst.

The fin whale uses an eighth of its 2,500-triangle allowance. It is a plain shape seen at a cable's length or more, and most of it stays under water.

The distances at which a model drops to the simplified level and then to an impostor come from `WILDLIFE_BUDGETS` in `@aos/contracts`, which has three classes: bird, swimmer and land. The goat is the land animal. On High it is a full mesh within 80 m and an impostor beyond 320 m. On Medium it is a simplified mesh within 160 m. On Low it is always an impostor.

Draw calls. Each species has one thin-instance batch per level of detail. All species share one impostor batch and one spray mesh. A batch with no animals in it is disabled and costs nothing.

| | Low | Medium | High |
| --- | --- | --- | --- |
| Cap on animals drawn (§9.2) | 40 | 120 | 240 |
| Cap on wildlife draw calls (§9.2) | 6 | 12 | 20 |
| Batches eight species could fill | 10: eight full meshes, impostors, spray | 18: sixteen meshes, impostors, spray | 18 |
| What the cap does | Bites: four mesh batches at most beside impostors and spray | Bites when more than ten mesh batches have animals in them | Never reached |

`DrawPlan` in [`budget.ts`](../../frontend/packages/wildlife-view/src/render/budget.ts) enforces both caps whatever the species count. Animals are kept by priority (points of interest before ambient birds), then distance, then a fixed index. When there are more mesh batches than the draw cap allows, the batches whose nearest animal is farthest are drawn as impostors instead. `budget.test.ts` exercises this with eight species, and `system.test.ts` checks both caps with all eight posed off an island. The measured counts are below.

Spray is drawn beside an animal the plan kept, when the draw cap has room for it. The one exception is a whale's blow beyond the range at which the whale is drawn: `DrawPlan.resolve` takes that as its third argument and allows the spray draw alone. The rule used to sit in the renderer.

## Animation and lighting

- **No skeletons.** One material plugin on Babylon's `StandardMaterial` moves vertices in the shader ([`animation.ts`](../../frontend/packages/wildlife-view/src/render/animation.ts)). There are three kinds of motion: bird, swimmer and walker.
- **Birds** beat about the shoulder with the hand lagging at the wrist, and blend to a second pose at rest.
- **Swimmers** carry a wave that grows towards the tail and arch for a roll or a leap. The dolphin and the whale flex up and down and pitch their flukes. The seal sweeps from side to side. Both dolphin species arch most at the crest of a leap and ease back into the tail stroke as they re-enter the sea.
- The blue shark sweeps its upright tail sideways. It weaves over its shared lane, follows the local wave slope and leaves a small wake while the dorsal fin breaks the surface. As the projected gap to the hull falls below 8 m the shark starts to sink. It is fully submerged by a gap of 1 m. Reduced motion removes the weave, bank and wake.
- The sperm whale surfaces for 10 seconds every 23 seconds. Its plume leans forward and to port from the blowhole high on the left of the forehead. The jet scales with the whale. The flukes lift clear and drain before the tail enters. The whale levels out below the surface, leaving a short-lived patch of foam at the crossing. Reduced motion shallows that dive and omits the curtain of water. Both whale species spread out off the leader’s quarters and submerge without blowing when about to cross beneath the player’s hull. These local dives leave the shared track unchanged.
- **Walkers** swing each leg about its hip, diagonal pairs together, with a small bob of the trunk. `walk` shows the stride. `graze` stands still with the neck down and the head nodding; about every 19 seconds the goat lifts its head for a few seconds.
- **The heron** shares the bird shader. Its legs stride in the `walk` state and are still otherwise.
- **The shag** is drawn by where motion says it rests (`PoseBatch.restSurface`). `floating`: low in the water, wings folded, at motion's height. `perched`: the third pose, lifted so that its lowest point, the tail and feet, is at the height motion gives for the rock. Each perched bird holds its wings a little differently. A perched shag too far off for a mesh is a card of the perched bird seen from in front, turned to face the camera.
- **Standing on ground.** For the goat, the heron and the hauled-out seal the renderer asks the terrain for its height under the animal and, for the goat and the seal, under its fore and hind ends. The seal lies along the slope, up to 0.6 rad. The heron stands level. Impostors skip the lookup and use motion's contact height.
- **The goat's stance.** The goat's back takes half the slope and never more than 0.25 rad. The legs make up the rest in the shader: each hangs plumb from its hip and is lengthened or shortened, between 0.55 and 1.5 times its length, to reach the ground under that hip. The renderer measures the slope ahead and to the right and packs both into one per-instance value.
- **Contact shadows.** A goat, a hauled-out seal, a standing heron and a perched shag within 260 m, drawn as meshes, each get a soft dark patch on the ground under them, laid along the slope. It is one quad of the spray mesh, so it adds no draw call when spray is already drawn and one when it is not. Impostors get none, so on Low a goat has none. An animal standing in the wash, less than 0.15 m above the sea, gets none. It is not a cast shadow: it does not follow the sun.
- **The monk seal** takes its hauled-out pose when its state is `rest`, and arches its head and hind flippers up about every 23 seconds. In any other state it swims.
- **The bluefin tuna** is drawn only as it breaks the surface in a boil. The body stays stiff; the tail stock and tail sweep from side to side at 3.5 beats a second. A leap bends it a little over the top; a slash lays it on its side.
- **The fin whale** cruises with its back just under the surface. Every 20 seconds it comes up for 7. The back rises, the blow goes up, the back rolls forward until the fin shows, and it sinks again. The renderer times this from its own clock when motion gives `swim`, and from motion's phase when motion gives `surface`.
- **The fin whale’s blow** is an upright jet of overlapping strips that widens and thins as it rises. It lasts about 2.5 seconds. At close range the jet follows the animated blowhole. At a distance the jet starts at the surface and retains a minimum width in pixels. The sighting radius is 3 km. Up to eight distant blows share the one spray draw call.
- **Clocks.** Motion supplies position, attitude and state. Wing beats, strides, tail strokes and surfacings run on the renderer's clock, with a fixed offset per animal so that a flock or a herd is not in step.
- **Reduced motion** halves the beat, stride and stroke rates, lowers the flap amplitude and halves splash size. The motion code lowers the arcs and thins the flocks.
- **Light and fog** are the scene's own: the same sun, sky light and fog as the world props. The scene has no shadow maps, so the animals neither cast nor receive shadows, like everything else in it. The contact shadow above is the one stand-in.
- **One adjustment.** The scene's sky light gives a surface facing down only its dark ground colour. For animals over open water the shader lifts the lighting normal, so that a white underwing is about half as bright as the back and not a fifth. Wet skin adds a sheen taken from the haze colour, so it follows the hour and the weather.

## Measurements

Everything here except the lab soak was measured on 2026-12-08 on the development workstation (Intel i7-10750H, WSL2, Node 24.19.0) with the round-three renderer at `2fc57a1`, which includes `main` at `1306e3a`. The machine was running other work at a load average between 3 and 7. All numbers are tuning evidence for this slice, not capacity claims.

### Counts in the running lab

`?wildlife=fixture` poses 313 or 314 animals of all eight species, more than any preset may draw. Sea `breeze`, 13:30, zoom 0.2. Values are from `inspect()` ([`capture.mjs budget`](../../tools/wildlife-view/capture.mjs)). Two stations: the lab's starting point 1.8 km from land, under way at 6 kn, where the shore animals are out of range; and lying 60 m off the nearest shore (`SHIP=-49,316,235`), where all eight species are in range.

| Open sea | Low | Medium | High |
| --- | --- | --- | --- |
| Animals drawn / cap | 40 / 40 | 120 / 120 | 240 / 240 |
| Wildlife draw calls / cap | 4 / 6 | 9 / 12 | 9 / 20 |
| Of those animals, impostors | 32 | 80 | 88 |
| In range but left out by the cap | 194 | 170 | 73 |
| Wave-height samples used / allowance | 16 / 16 | 30 / 48 | 30 / 96 |

| 60 m off the shore | Low | Medium | High |
| --- | --- | --- | --- |
| Animals drawn / cap | 40 / 40 | 120 / 120 | 240 / 240 |
| Wildlife draw calls / cap | 4 / 6 | 12 / 12 | 14 / 20 |
| Of those animals, impostors | 32 | 60 | 71 |
| In range but left out by the cap | 216 | 192 | 72 |
| Wave-height samples used / allowance | 16 / 16 | 29 / 48 | 29 / 96 |

Off the shore, Medium uses its whole draw allowance: ten mesh batches, impostors and spray. The counts are the ones the second pass measured, but for two more impostors on Medium: contact shadows ride the spray draw that was already there, and the goats' new distances move two of them from simplified meshes to impostors. `inspect().unknown` is 0 at every preset: no posed species is skipped any more.

Which batches were drawn off the shore ([`capture.mjs draws`](../../tools/wildlife-view/capture.mjs), a different moment from the table above). The spray mesh is drawn as well at every preset:

| | Low | Medium | High |
| --- | --- | --- | --- |
| Full meshes | dolphin 7, shearwater 1 | dolphin 7, seal 2, gull 7, shearwater 11 | dolphin 7, seal 2, gull 11, shearwater 12, shag 3, heron 2 |
| Simplified meshes | none on Low | dolphin 8, gull 5, shearwater 1, shag 9, heron 3, goat 7 | dolphin 8, gull 48, shearwater 60, shag 6, heron 1, goat 9 |
| Impostors | 32 | 60 | 71 |

On Low a bird is a full mesh only within 40 m and a goat is never a mesh, so from 60 m off every shore animal that is kept is an impostor. The goats are 130 m or more from the camera. On High all nine are simplified meshes. On Medium the seven within 160 m are, and the other two are impostors.

### Draw calls counted by the engine

`inspect()` reports the renderer's own plan. As a check from the other side, `capture.mjs draws` reads the engine's draw-call count for a frame of the whole lab scene, with a layer mask hiding the wildlife meshes and then showing them, three times each. The three readings agreed every time.

| Draw calls in one frame of the lab | Low | Medium | High |
| --- | --- | --- | --- |
| Open sea: wildlife hidden | 9 | 15 | 17 |
| Open sea: wildlife shown | 13 | 23 | 26 |
| Open sea: difference | 4 | 8 | 9 |
| Open sea: reported by `inspect()` | 4 | 8 | 9 |
| Off the shore: wildlife hidden | 17 | 22 | 22 |
| Off the shore: wildlife shown | 21 | 34 | 36 |
| Off the shore: difference | 4 | 12 | 14 |
| Off the shore: reported by `inspect()` | 4 | 12 | 14 |

Wildlife is drawn in one pass, and the engine counts what the plan says. It is also a large share of a small total: off the shore on High, 14 of the lab's 36 draw calls.

### CPU time per update

`VITE_WILDLIFE_TIMING=1 npx vitest run packages/wildlife-view/src/render/system.test.ts -t "CPU cost" --silent=false`: 4,000 updates after 1,000 warm-up updates, fixture posing plus the draw plan plus the instance writes, under Babylon's NullEngine with a two-sine test sea. Each figure is the middle one of three runs. "Off an island" puts a test island 60 m from the ship, so the shore animals are posed, set on the ground and drawn.

| Open sea, 291 animals posed | Low | Medium | High |
| --- | --- | --- | --- |
| Animals drawn, draw calls | 40, 4 | 120, 8 | 240, 9 |
| Median | 0.07 ms | 0.10 ms | 0.13 ms |
| 95th percentile | 0.11 ms | 0.15 ms | 0.15 ms |
| 99th percentile | 0.17 ms | 0.20 ms | 0.20 ms |

| 60 m off an island, 314 animals posed | Low | Medium | High |
| --- | --- | --- | --- |
| Animals drawn, draw calls | 40, 4 | 120, 12 | 240, 14 |
| Median | 0.09 ms | 0.12 ms | 0.16 ms |
| 95th percentile | 0.16 ms | 0.19 ms | 0.20 ms |
| 99th percentile | 0.25 ms | 0.27 ms | 0.31 ms |

The shore animals, their terrain lookups and their contact shadows add about 0.03 ms to the median. The second pass measured medians within 0.01 ms of these, so round three's third terrain sample for a goat and the shadows cost less than the runs differ by. The medians moved by up to 0.04 ms between the three runs; the 95th and 99th percentiles moved by up to a factor of two with whatever else the machine was doing. This leaves out the real wave sampler, the real terrain's height lookup, the instance-buffer upload and everything on the GPU.

### Frame time with wildlife on and off

**Not measured on real hardware.** The only browser available to this work is headless Chromium on SwiftShader, a software renderer, on a shared machine. `capture.mjs budget` records the intervals between 40 animation frames with wildlife off and with the fixtures on, one page load each:

| Milliseconds between frames, SwiftShader | Low | Medium | High |
| --- | --- | --- | --- |
| Open sea, wildlife off: median, 95th percentile | 233, 650 | 667, 1,333 | 800, 3,750 |
| Open sea, fixtures on: median, 95th percentile | 200, 867 | 233, 1,400 | 817, 1,667 |
| Off the shore, wildlife off: median, 95th percentile | 17, 1,150 | 17, 2,950 | 17, 3,267 |
| Off the shore, fixtures on: median, 95th percentile | 550, 1,167 | 17, 2,400 | 17, 2,767 |

These numbers swing by seconds from one page load to the next, in both directions. They show that the measurement runs and nothing else. Gate R6 still needs the paired profile on the reference Windows machines: the F3 diagnostics panel's profile export ([recipe](../../.claude/skills/ocean-lab-verify/journeys/profile-real-hardware.md)) with `?wildlife=off` and `?wildlife=fixture` at each preset, at sea and off a shore.

### Soak

- In Node: `system.test.ts` runs 9,000 updates (ten simulated minutes at 15 frames a second) with the preset and reduced motion changing on the way. The scene's mesh, material, texture and geometry counts stay where they were after the first frame, the vertex buffers are the same objects, and after `dispose()` the scene is as it was before. Twelve further create-and-dispose rounds leave nothing behind. It does not measure the heap.
- In the lab, with the second-pass renderer at `985c86b` and not repeated for round three: [`capture.mjs soak`](../../tools/wildlife-view/capture.mjs) sails the fixture scene for 12 cycles (252 simulated seconds, 120 rendered frames), changing sea and hour every cycle and the preset every second cycle. The scene held 80 meshes, 35 materials, 42 textures and 12 lights at the start and at the end. The heap after a forced collection went from 29.8 MB to 33.2 MB. The same run with `?wildlife=off` went from 28.2 MB to 31.3 MB with 62 meshes, 25 materials and 41 textures, so about 3 MB of the rise is the lab's, not wildlife's. Wildlife itself accounts for 18 meshes, 10 materials, one texture and 1.6 to 1.9 MB. This is a software-rendered run of 120 frames: a check for leaks and errors, not a long soak.

## Evidence

Captures are not kept in git. The ones for the five shore and whale species are in `frontend/lab-captures/wildlife-species/`, which git ignores. They were taken with [`tools/wildlife-view/capture.mjs`](../../tools/wildlife-view/capture.mjs) at 1600 × 900 in headless Chromium, at High, sea `calm`, 10:30. They show the second pass: the round-three changes to the shag, the seal and the goat are in the stills listed under [Round three](#round-three).

| What | Mode | Where |
| --- | --- | --- |
| Contact sheets of the shag, heron, goat, monk seal and fin whale: each state from the side, above, below and at three distances | `sheets` | `sheets/` |
| The fin whale passing 110 m off, at five moments of one surfacing | `species whale` | `fin-whale-<n>-breath-<fraction>.png`, `fin-whale-lab-view.png` |
| A fin whale's blow 2.8 km off, the whale itself not drawn | `species far-blow` | `fin-whale-far-blow-<fraction>.png`, `fin-whale-far-blow-lab-view.png` |
| Shags perched on the shore and floating off it | `species shore` | `shag-perched.png`, `shag-perched-close.png`, `shag-floating.png` |
| Herons in the shallows | `species shore` | `heron-shallows.png`, `heron-0.png` to `heron-2.png` |
| Goats on the slope, grazing and walking | `species shore` | `goat-herd.png`, `goat-close.png`, `goat-walking.png` |
| The monk seal hauled out and swimming | `species shore` | `seal-hauled-out.png`, `seal-swimming.png` |
| Where every animal stood for those stills, with the ground height under it | `species shore` | `shore-positions.json`, and a `.json` beside each still |
| Counts, draw calls, frame intervals, soak | `budget`, `draws`, `soak` | `budget-*.json`, `draws*.json`, `soak.json`, `soak-off/soak.json` |

How the species stills are made, and what that means for reading them:

- The ship lies 60 m off the nearest shore the lab has, or abeam of the whale. The still is rendered from the lab camera's own position through a long lens aimed at the animals: a spyglass view. The lens does not move the camera, so the animals are at the level of detail the lab gives them at that distance. Each `.json` records the distance, the lens angle and the level.
- The `*-lab-view.png` files are the lab's own frame at the same moment. In those the animals are true scale: a goat 140 m off is about 9 pixels long and a perched shag 100 m off about 8.
- The distant blow is held to a least size on the lab's screen, so the long lens shows it larger than it would be.
- The lab camera is high above the deck, so the shore stills look down on the animals. The contact sheets show them from the side.

What the second-pass stills show:

- **Shags** on the rock are tilted upright with their wings held out flat, lit as if in flight. Two float low in the water off the rocks with only the back, neck and head showing.
- **Herons** stand in the wash at the water's edge, grey above, white-necked, on long legs.
- **Goats** stand on the slope 12 to 37 m above the sea and lean with it, legs and all. That slope is steep: some of them reach the 0.6 rad limit that applied then.
- **The monk seal** lies on a ledge 0.9 m above the water. Seen from above at 113 m it is a pale grey spindle with little modelling.
- **The fin whale** shows a long, low back and a small fin for the middle of each surfacing, and a white blow at the start. In the first and last stills only a dark shape under the water is left.

### Round three

Round three changed the perched shag, the hauled-out seal, the goat's stance and the lighting of every second and third pose. Its stills are in `frontend/lab-captures/wildlife-round3/`: `before/` was taken with the second-pass renderer on `main` at `1306e3a`, `after/` with this one. `REFERENCE=<directory>` makes `capture.mjs species` reuse the aim and the lens recorded beside each still in that directory, so a before and an after still of the same name are the same camera, lens, hour and sea.

| What | Stills, in both `before/` and `after/` |
| --- | --- |
| Perched shags, 96 m off | `shag-perched-close.png` from the lab camera, `shag-perched-close-deck.png` from 6 m above the sea |
| A grazing goat, 141 m off, a simplified mesh at that distance | `goat-close.png`, `goat-close-deck.png` |
| A walking goat, 134 m off | `goat-walking-deck.png` |
| The hauled-out seal, 113 m off | `seal-hauled-out.png`, `seal-hauled-out-deck.png` |
| A standing heron | `heron-0-deck.png` |
| The same shag, goat and seal through a lens five times as wide | `<name>-medium.png`, `<name>-medium-deck.png` |
| Counts and draw calls with the round-three renderer | `measure/budget-*.json`, `measure/draws*.json` |

What the after stills show, against the before stills:

- **The perched shag** stands upright with its neck up and its wings half open and hanging, where before it was a flying bird tipped on end. The nearer of the two has a soft shadow at its feet.
- **The farther shag is sunk about 0.2 m into the rock.** The renderer puts it at the height the world's `elevationAt` gives. The terrain that is drawn lies 0.21 m above that at this point. The terrain contact follow-up below measures the correction.
- **The goat** stands with its legs plumb and its back near level, with a dark patch under its hooves. Before, the whole animal leaned with the slope, legs and all.
- **The seal** is dark grey-brown above with a pale throat, its head raised off the rock and its body tapering behind. Before, it was a pale spindle.
- **The heron** looks the same in both: it stood correctly before, and at this size the corrected normals change its shading very little. It stands in the wash and gets no contact shadow.
- **At the wider lens** the shags are small dark upright birds and the goats small four-legged animals. The seal is a dark mark on the ledge and cannot be told for a seal.

The first pass's captures of the gull, shearwater and dolphin (lab stills at three zooms, clips and the scheduled pod) were in `frontend/lab-captures/wildlife-2026-12-08/` and were lost when the worktree was recreated. Regenerate them with the `stills`, `clips` and `sheets` modes. What they showed:

- At close zoom the animals are true scale: a 2.2 m dolphin is 45 to 66 pixels long, a gull's wingspan about 40. They take the hour's light and the haze.
- At medium zoom they are specks of about 12 pixels. At far zoom they cannot be seen at all. Nothing is enlarged to compensate, except the whale's blow.
- In a rough sea, crests hide resting birds and swimming dolphins part of the time.
- The pale streaks across the water and the thin vertical lines in rough weather are the lab's wind trails and rain, not wildlife. They are there with `?wildlife=off` too.

### Close models

The before and after captures of the close models are in `frontend/lab-captures/wildlife-models/`, which git ignores. `before/` was taken with `ASSETS=off` (the lab's `?wildlifeModels=off`), `after/` with the eight files loaded and the paint gains above, both with the same renderer, at High in headless Chromium on SwiftShader.

| What | Mode | Where, in both `before/` and `after/` |
| --- | --- | --- |
| Each species on the turntable at simulation time 0.31: from the side at 6 m, three-quarter views at 10 m in motion and at rest, at 45 m, in the second and third pose, and from above | `sheets` with `SHEET_VIEWS=side,near,near-rest,mid,column-2,column-3,above` | `sheets/<species>-<view>-0.31.png`, 56 a side |
| The lab at close, medium and far zoom, calm sea, 13:30 | `stills day-calm` | `stills/close-day-calm.png`, `medium-day-calm.png`, `far-day-calm.png`, each with a `.json` of the counts |
| The lab at close zoom in a rough sea and at dusk | `stills close-day-rough`, `stills close-dusk-calm` | `stills/close-day-rough.png`, `close-dusk-calm.png` |
| Before beside after, three pairs of views a species | made from the sheets with ffmpeg | `compare/<species>-side-near.png`, `-near-rest-column-2.png`, `-column-3-mid.png` |
| The dolphins and gulls beside the ship, before above after | cropped from the close stills | `compare/lab-close-day-calm-dolphins.png` |
| Counts, draw calls, soak, with the models loaded | `budget`, `draws`, `soak` | `measure/budget-*.json`, `measure/draws*.json`, `measure/soak.json` |

What the after captures show, against the before captures:

- **Gull.** A rounded body, a hooked yellow bill, feathered wings with dark tips and white mirrors. The clearest gain of the eight. At rest on the water its feet show above the waterline behind the belly.
- **Shag.** Dark green-black with a crest, a hooked bill and a snaking neck. The perched bird stands on its feet with its wings hanging. The floating bird rides high, with its wings and tail lying on the surface.
- **Dolphin.** A melon, a short beak, a curved fin and a notched fluke. Its paint is a greener grey than the procedural blue-grey. In the lab still it is a mid grey with a pale belly where the procedural one is a blue-grey spindle.
- **Shearwater.** Long narrow wings, but grey above with dark tips, so from above it reads as a small gull. The bird is brown above.
- **Heron.** An S-shaped neck, a plume, long legs with toes. At rest it holds its wings slightly open.
- **Monk seal.** A modelled head with an eye and whisker pads, and flippers. Its paint is one grey-olive from nose to tail. The gain makes it dark, not two-toned: the dark grey-brown back and pale throat of round three are not in the atlas.
- **Goat.** Horns, a beard, a bell and split hooves. The upper legs are pale flat plates that stand off the body, and the body's stripes read as bands up close.
- **Fin whale.** A rounder back, so less of it shows above the water at the same moment of a surfacing. Dark slate.
- **In the lab.** At close zoom 29 animals are within 60 m of the camera and take close models: gulls, shearwaters and dolphins. At medium and far zoom the camera is more than 60 m from every animal, so those stills differ from the before stills only in the impostor cards. The shore animals and the whale were beyond 60 m at both stations, so their close models were seen on the turntable only.

### Terrain contact follow-up

The full-resolution height query now follows the mesh triangles. At the two photographed perches the measured mesh height minus the old query was +0.008 m and +0.211 m, at the seal +0.062 m, and at the two photographed goats −0.055 m and +0.022 m. Replaying all four perches, the ledge and nine goat locations gave a maximum absolute difference below 0.000001 m for both the original coordinates and the newly placed animals.

## Not checked

- Frame time and GPU cost on real hardware, at any preset.
- How Low and Medium look. The stills are all at High; Low and Medium were only counted.
- The perched shag's impostor card in the lab. The atlas test checks that the cell has a silhouette; no still shows a perched shag far enough off to be a card.
- Contact shadows in a clip, at dawn or dusk, and on a slope steeper than the lab's goat slope. In the stills they lie on the ground under the animals.
- More than 32 bursts at once. Shadows share the spray mesh's 32 bursts with splashes and blows, and the ones past 32 are dropped. The fixture scene uses 17.
- The new species in motion. The walk, the graze, the surfacing and the blow were checked in stills, in the contact sheets and by the pose values in `system.test.ts`, not in a clip.
- The new species at dawn, at dusk or in a rough sea.
- Reduced motion in the lab by eye. The unit tests check that it lowers leaps and slows wings and strides.
- Any shore other than the lab's nearest one, and any animal posed by the motion code and not by the fixtures. The lab's scheduled wildlife did not put a shag, heron, goat, seal or whale in view during this work.
- Sound. This slice makes none.
- Full frame time during staged loading. The Intel measurement above covers the named adoption steps.
- The close models in motion. They were judged in stills and on the turntable's sheets, not in a clip.
- A scheduled shore encounter or whale within 60 m of the deck camera. The albedo comparison staged each species close to the camera.
- The close models at dawn, and on Medium by eye.

## Open points for other owners

- **Perched shags take motion's height as the rock.** The renderer does not ask the terrain again for a perched bird. It lifts the perched pose so that its lowest point is at that height.
- **Wind for the blow.** The lab gives the renderer no wind, so a whale's blow rises straight.

## Tuna boil

Measured in the lab on 2026-12-09 (headless Chromium, SwiftShader, 1920 × 1080): summer, breeze, an 80-fish bout on the Banco dei Tonni at 13 800 s, ship hove to, close chase camera. Each figure is the largest over ten half-second steps. These are counts, not timings; nothing here is performance evidence.

| Preset | Range from ship | Wildlife draws (cap) | Animals drawn (cap) | Wave samples (cap) | Spray bursts | Bird cards | Close models |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Low | 32 m | 3 (6) | 20 (40) | 13 (16) | 7 | 15 | 0 |
| Low | 505 m | 2 (6) | 20 (40) | 13 (16) | 3 | 20 | 0 |
| Low | 1 449 m | 1 (6) | 5 (40) | 13 (16) | 0 | 5 | 0 |
| Medium | 32 m | 7 (12) | 38 (120) | 22 (48) | 15 | 0 | 14 |
| Medium | 505 m | 5 (12) | 38 (120) | 22 (48) | 3 | 23 | 4 |
| Medium | 1 449 m | 4 (12) | 35 (120) | 22 (48) | 3 | 30 | 4 |
| High | 32 m | 6 (20) | 38 (240) | 22 (96) | 15 | 0 | 17 |
| High | 505 m | 5 (20) | 38 (240) | 22 (96) | 3 | 23 | 4 |
| High | 1 449 m | 4 (20) | 38 (240) | 22 (96) | 3 | 33 | 4 |

The counts include the ship's own five shearwaters. On Low at 1 449 m only those five are drawn: the boil is past Low's 800 m range. On Medium at 1 449 m three of the boil's birds are past the 1.5 km card range from the camera. Golden hour (18:30) on High gave the same counts at all three ranges. The churned water adds no draw: it is painted into the ocean's wake mask.

## Fish on the fishing grounds

### Individual fish on both grounds (2026-12-12)

The [resident schools](../wildlife.md#99-fish-on-the-fishing-grounds) use original procedural motion and shader artwork. [Ground patches and swimming paths](../../frontend/packages/wildlife-view/src/groundFish.ts) determine how a school turns. The [shader](../../frontend/packages/wildlife-view/src/render/groundFishLayer.ts) draws the forked tail, swept fins, blue-green flanks and short ripples on one quad per fish. These shapes require no additional models, textures or downloads. The scheduled boil still supplies its own breaking fish.

Both species now count individually against the wildlife budget. Low allows up to 36 resident fish, Medium 114 and High 234 before other wildlife and visibility limits. The schools share one draw. These figures are configuration limits. The [renderer tests](../../frontend/packages/wildlife-view/src/render/system.test.ts) exercise the caps, including High during a feeding bout.

### Earlier tuna shadows and reef schools (2026-12-09)

The following counts describe the earlier renderer. Each reef school occupied a single quad and counted as one animal, so the Secca rows report zero single fish. That version counted distant tuna flashes and whole-school reef ripples differently.

The lab ran in headless Chromium on SwiftShader at 960 × 540, with summer noon light and a breeze. The ship lay hove to at the ground's centre with the close chase camera. Each figure is the largest over ten one-second steps. Draws, animals and samples cover all wildlife in the frame, including the ship's own flock.

| Place | Preset | Wildlife draws (cap) | Animals drawn (cap) | Wave samples (cap) | Pods or schools | Single fish | Glints | Ripples |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Banco dei Tonni, no bout (100 s) | Low | 2 (6) | 13 (40) | 8 (16) | 2 | 8 | 1 | 0 |
| Banco dei Tonni, no bout | Medium | 2 (12) | 23 (120) | 9 (48) | 3 | 18 | 2 | 0 |
| Banco dei Tonni, no bout | High | 2 (20) | 37 (240) | 10 (96) | 4 | 32 | 5 | 0 |
| Banco dei Tonni, 80-fish bout (13 800 s) | Low | 6 (6) | 24 (40) | 15 (16) | 1 | 4 | 0 | 0 |
| Banco dei Tonni, 80-fish bout | Medium | 8 (12) | 52 (120) | 22 (48) | 3 | 15 | 1 | 0 |
| Banco dei Tonni, 80-fish bout | High | 7 (20) | 68 (240) | 26 (96) | 4 | 29 | 5 | 0 |
| Secca dei Franti (100 s) | Low | 2 (6) | 29 (40) | 9 (16) | 3 | 0 | 9 | 2 |
| Secca dei Franti | Medium | 3 (12) | 30 (120) | 10 (48) | 4 | 0 | 12 | 2 |
| Secca dei Franti | High | 3 (20) | 32 (240) | 12 (96) | 6 | 0 | 18 | 3 |
| Open water at (1500, −1500) | Low | 1 (6) | 5 (40) | 6 (16) | 0 | 0 | 0 | 0 |
| Open water | Medium | 2 (12) | 12 (120) | 6 (48) | 0 | 0 | 0 | 0 |
| Open water | High | 2 (20) | 12 (240) | 6 (96) | 0 | 0 | 0 | 0 |

The fish added one draw wherever they appeared. During the bout on Low the boil and fish together used all six draws. Some tuna gathered inside the old 9 m hull clearance and dropped out of view. The Secca totals also included scheduled wildlife around the reef.

