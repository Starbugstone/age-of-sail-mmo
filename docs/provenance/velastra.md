# Velastra and Torre Grigia waterfronts and cargo art

The original models, clothing, icons and textures were created for the game. The walk and run use measurements from the Carnegie Mellon motion capture database, credited below.

## Captain

The [Blender generator](../../assets/blender/captain/build.py) combines a [sculpted portrait](../../assets/blender/captain/portrait.py), [alternate figure and hair](../../assets/blender/captain/fitting.py), [cut and fitted uniform](../../assets/blender/captain/uniform.py) and [section and sweep tools](../../assets/blender/captain/workshop.py) in a single bind pose. It assigns vertex colours, garment materials and skin weights and checks each vertex’s weights before export. The [editable model](../../assets/blender/captain/captain.blend) and [runtime GLB](../../frontend/apps/ocean-lab/public/assets/captain.glb) were built with Blender 5.2.0 LTS. Regenerate both from the repository root with the following command. This replaces any direct edits to the model.

```sh
blender --background --factory-startup --python-exit-code 1 --python assets/blender/captain/build.py
```

The 2,851,964-byte GLB has 55,180 triangles, 11 materials and 27 weighted joints. Its six skinned meshes separate the uniform and body, beard, tied ponytail, temple curls, lids and tricorne. Both figures share topology and rigging. In Blender, set the **Female** shape key on **Uniform** and **Beard** to one and show **Tresses** to inspect the alternate silhouette. The [runtime](../../frontend/apps/ocean-lab/src/port/captain.ts) swaps positions and normals when the figure changes, keeping only the eyelids and lash line on a live morph. The portrait uses continuous sections across the jaw, nose and lips and vertex paint for the features, including the irises.

Independent shoulder joints move the sleeve caps, braided tabs and back seams with the rib cage while the upper arms swing beneath them. The neck shares the work of steadying the gaze with the head. The tied hair, coat tails and satchel have separate pivots. Each boot can bend at the ball of the foot. A single [blink](../../frontend/apps/ocean-lab/src/port/blink.ts) affects the eyelid and lash geometry at uneven intervals. Reduced motion keeps the eyes open and the resting figure still.

The [wardrobe](../../frontend/apps/ocean-lab/src/port/appearance.ts) resolves named palette choices for both the captain ashore and the lighter [figure at the helm](ships.md#deck-watch). The [fitting camera](../../frontend/apps/ocean-lab/src/port/portCamera.ts) frames the torso and face beside the controls on desktop or above them on a phone. Only the captain receives the fitting light. Returning to the quay restores the sun and shadows.

Two [256 × 256 procedural swatches](../../frontend/apps/ocean-lab/src/port/finish.ts) give the coat, sash, breeches and linen a woven surface and the skin, hair, leather and felt a finer stipple. Coordinates come from the bind pose and follow the cloth as the joints move. Each scene owns one mipmapped copy of each swatch.

## Walk and run

The [town controls](../../frontend/apps/ocean-lab/src/port/walk.ts) ease up to 1.5 m/s on foot and 4.8 m/s with Shift. Clicked routes still reach 4.6 m/s. A walk step covers 0.74 m and a running step covers 1.56 m. This gives about 122 and 185 steps per minute respectively. Turning into a new lane shortens the first step. Approaching a counter slows the captain and turns them towards the attendant during the final step. Releasing the controls stops travel immediately and lets the captain bring the boots together.

The [gait sampler](../../frontend/apps/ocean-lab/src/port/gait.ts) uses [compact curves](../../frontend/apps/ocean-lab/src/port/stride.json) fitted to [CMU subject 35](https://mocap.cs.cmu.edu/search.php?subjectnumber=35), takes 01 (walk) and 17 (run/jog), recorded at 120 Hz. The [humanoid skeleton reference](https://docs.godotengine.org/en/stable/classes/class_skeletonprofilehumanoid.html) informed the placement of the neck, shoulders and toes on the original rig. The game loads neither a second character nor an external animation service.

The [measurement script](../../assets/blender/captain/measure.py) solves the source skeleton, aligns the direction of travel, finds the instant each supporting ankle passes underneath the hips and fits four harmonics to the full takes. Each channel stores 16 periodic keys in millimetres or milliradians. The fit removes the actor’s resting posture. In the game the waist and rib cage counterturn above the supporting leg, with extra shoulder movement for visibility through the long coat. [The leg solver](../../frontend/apps/ocean-lab/src/port/captainStride.ts) follows the actual distance travelled, compensating for the offset of each hip and rolling from heel to toe. The [regression tests](../../frontend/apps/ocean-lab/src/port/captain.test.ts) track the skinned jacket and both outsoles, including during a stop.

The data used in this project was obtained from [mocap.cs.cmu.edu](https://mocap.cs.cmu.edu/). The database was created with funding from NSF EIA-0196217. The [source terms](https://mocap.cs.cmu.edu/) permit use in this game and prohibit direct resale of the source data, including conversions.

Only regenerating the curves requires Python with NumPy and SciPy. Download [35.asf](https://mocap.cs.cmu.edu/subjects/35/35.asf), [35_01.amc](https://mocap.cs.cmu.edu/subjects/35/35_01.amc) and [35_17.amc](https://mocap.cs.cmu.edu/subjects/35/35_17.amc) to a temporary directory outside the repository. The script verifies their original checksums. The following Bash commands regenerate the curves from the repository root with the frontend dependencies installed.

```bash
set -eo pipefail
curves=frontend/apps/ocean-lab/src/port/stride.json
output=$(python3 assets/blender/captain/measure.py /path/to/cmu-35 | frontend/node_modules/.bin/prettier --stdin-filepath "$curves")
printf '%s\n' "$output" > "$curves"
```

## Streets and shops

The [port scene](../../frontend/apps/ocean-lab/src/port/velastra.ts) combines original seeded geometry, painted vertex colours and a generated surface texture. The art sources are [masonry](../../frontend/apps/ocean-lab/src/port/artMesh.ts), [buildings](../../frontend/apps/ocean-lab/src/port/artHouses.ts), [quayside details](../../frontend/apps/ocean-lab/src/port/artQuay.ts), [water shader](../../frontend/apps/ocean-lab/src/port/artWater.ts) and [rigged merchants](../../frontend/apps/ocean-lab/src/port/people.ts). The same generators build the two waterfronts with different masonry, roof colours, hanging cloths and landmarks. Four merchants and nine pedestrians wear individual [outfits](../../frontend/apps/ocean-lab/src/port/townsfolk.ts). Their [faces](../../frontend/apps/ocean-lab/src/portrait.ts) share a set of sculpted profiles with the [survivors](rescue.md). Each resident has one mesh, a [19-joint skeleton](../../frontend/apps/ocean-lab/src/port/figureRig.ts) and at most two influences per vertex. The pedestrians share the captain’s recorded upper body timing. Their jacket seams, apron straps and sleeve caps follow the shoulder joints. A short approach step and four pivot steps keep the planted foot on the paving during turns. Merchants turn their heads and shoulders towards visitors and offer one greeting per approach. On the last six metres of an automatically tracked approach to a shop, the camera eases to one side to keep both people in view. Manual orbit interrupts the tracking. Reduced motion holds each pose still and skips the camera move.

Both ports reuse packed geometry for the thirteen outfits. To prevent a passer-by from filling the view, the camera hides the person and their contact shadow together within 0.8 m. Both reappear at 0.95 m. This clearance check follows manual orbit even when reduced motion freezes the poses.

The [waterfront cache](../../frontend/apps/ocean-lab/src/port/waterfront.ts) keeps one port and quality setting at a time. It holds up to 16 MiB of building and lamp geometry. The limewash, twill and grain generators retain a further 768 KiB of pixel data after first use. These buffers are read-only across visits. Each visit creates and disposes its own meshes, skeletons, materials and GPU textures.

The scene reuses the lab’s [sky](ocean.md) and [ship models](ships.md). While the captain walks ashore, the moored ship keeps the deck watch and an empty helm. The wheel or tiller shares a mesh with the skipper. The [crew loader](../../frontend/packages/ships/src/crewView.ts) keeps just the helm and post triangles in the port copy at both levels of detail. [Import tests](../../frontend/packages/ships/src/ashore.test.ts) check the selection against the geometry of all three hulls.

The [cargo sprite](../../frontend/apps/ocean-lab/public/assets/cargo.svg) contains original SVG drawings keyed by commodity ID, including a powder keg and a pyramid of round shot. It serves the island and Mediterranean inventories. The fish crate and sixteen regional goods use hand-drawn paths, wood grain, fabric, glass and other motifs in the same file. Four original offshore catch icons reuse the wooden crate with hand-drawn sea bream, tuna, swordfish and eel silhouettes. All 27 icons ship in a single sprite.

## Mediterranean districts

The [Mediterranean waterfront](../../frontend/apps/ocean-lab/src/atlas/townArt.ts) reuses the masonry, limewash, landing, fountain, olives, barrels, doors and windows from the island scenes. Its [street façades](../../frontend/apps/ocean-lab/src/atlas/townFacades.ts), [architectural details](../../frontend/apps/ocean-lab/src/atlas/townArchitecture.ts), [skyline](../../frontend/apps/ocean-lab/src/atlas/townSkyline.ts), courses of paving, mosaic borders, working piers, cranes and harbour boats are original procedural geometry with vertex colour. Each town uses its [district plan](../mediterranean.md#waterfronts) and a regional palette. No external images, models or textures were added for these districts. The optional named monuments use the existing Blender landmark set.
