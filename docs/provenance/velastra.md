# Velastra and Torre Grigia waterfronts and cargo art

Original assets created for the single-player demo on 12 December 2026. No external model, animation, icon pack, photograph or texture was imported for this scene.

## Captain

The [Blender generator](../../assets/blender/captain/build.py) combines a [sculpted portrait](../../assets/blender/captain/portrait.py), [alternate figure and hair](../../assets/blender/captain/fitting.py), [cut and fitted uniform](../../assets/blender/captain/uniform.py) and [section and sweep tools](../../assets/blender/captain/workshop.py) in a single bind pose. It assigns vertex colours, garment materials and skin weights and checks each vertex’s weights before export. The [editable model](../../assets/blender/captain/captain.blend) and [runtime GLB](../../frontend/apps/ocean-lab/public/assets/captain.glb) were built with Blender 5.2.0 LTS. Regenerate both from the repository root with the following command. This replaces any direct edits to the model.

```sh
blender --background --factory-startup --python-exit-code 1 --python assets/blender/captain/build.py
```

The 2,677,712-byte GLB has 52,328 triangles, 11 materials and 21 weighted joints. Its six skinned meshes separate the uniform and body, beard, tied ponytail, temple curls, lids and tricorne. Both figures share topology and rigging. In Blender, set the **Female** shape key on **Uniform** and **Beard** to one and show **Tresses** to inspect the alternate silhouette. The [runtime](../../frontend/apps/ocean-lab/src/port/captain.ts) swaps positions and normals when the figure changes, keeping only the eyelids and lash line on a live morph. The portrait uses continuous sections across the jaw, nose and lips and vertex paint for the features, including the irises.

The [gait](../../frontend/apps/ocean-lab/src/port/gait.ts) uses distance travelled to time the transfer of weight over the planted foot. The waist and chest turn in sequence, the arms swing opposite the legs and the head stabilises the gaze. The hands close, elbows bend and body leans into the run. The tied hair and coat tails follow the stride. The legs compensate for pelvis twist and the roll of the sole around the heel and toe. A single [blink](../../frontend/apps/ocean-lab/src/port/blink.ts) affects the eyelid and lash geometry at uneven intervals. Reduced motion keeps the eyes open and the resting figure still.

The [wardrobe](../../frontend/apps/ocean-lab/src/port/appearance.ts) resolves named palette choices for both the captain ashore and the lighter [figure at the helm](ships.md#deck-watch). The [fitting camera](../../frontend/apps/ocean-lab/src/port/portCamera.ts) frames the torso and face beside the controls on desktop or above them on a phone. Only the captain receives the fitting light. Returning to the quay restores the sun and shadows.

Two [256 × 256 procedural swatches](../../frontend/apps/ocean-lab/src/port/finish.ts) give the coat, sash, breeches and linen a woven surface and the skin, hair, leather and felt a finer stipple. Coordinates come from the bind pose and follow the cloth as the joints move. Each scene owns one mipmapped copy of each swatch.

## Streets and shops

The [port scene](../../frontend/apps/ocean-lab/src/port/velastra.ts) combines original seeded geometry, painted vertex colours and a generated surface texture. The art sources are [masonry](../../frontend/apps/ocean-lab/src/port/artMesh.ts), [buildings](../../frontend/apps/ocean-lab/src/port/artHouses.ts), [quayside details](../../frontend/apps/ocean-lab/src/port/artQuay.ts), [water shader](../../frontend/apps/ocean-lab/src/port/artWater.ts) and [rigged merchants](../../frontend/apps/ocean-lab/src/port/people.ts). The same generators build the two waterfronts with different masonry, roof colours, hanging cloths and landmarks. Four merchants and nine pedestrians wear individual [outfits](../../frontend/apps/ocean-lab/src/port/townsfolk.ts). Their [faces](../../frontend/apps/ocean-lab/src/portrait.ts) share a set of sculpted profiles with the [survivors](rescue.md). Each resident has one mesh, a [17-joint skeleton](../../frontend/apps/ocean-lab/src/port/figureRig.ts) and at most two influences per vertex. The pedestrians share the captain’s upper body timing. A short approach step and four pivot steps keep the planted foot on the paving during turns. Merchants turn their heads and shoulders towards visitors and offer one greeting per approach. On the last six metres of an automatically tracked approach to a shop, the camera eases to one side to keep both people in view. Manual orbit interrupts the tracking. Reduced motion holds each pose still and skips the camera move.

Both ports reuse packed geometry for the thirteen outfits. To prevent a passer-by from filling the view, the camera hides the person and their contact shadow together within 0.8 m. Both reappear at 0.95 m. This clearance check follows manual orbit even when reduced motion freezes the poses.

The [waterfront cache](../../frontend/apps/ocean-lab/src/port/waterfront.ts) keeps one port and quality setting at a time. It holds up to 16 MiB of building and lamp geometry. The limewash, twill and grain generators retain a further 768 KiB of pixel data after first use. These buffers are read-only across visits. Each visit creates and disposes its own meshes, skeletons, materials and GPU textures.

The scene reuses the lab’s [sky](ocean.md) and [ship models](ships.md). While the captain walks ashore, the moored ship keeps the deck watch and an empty helm. The wheel or tiller shares a mesh with the skipper. The [crew loader](../../frontend/packages/ships/src/crewView.ts) keeps just the helm and post triangles in the port copy at both levels of detail. [Import tests](../../frontend/packages/ships/src/ashore.test.ts) check the selection against the geometry of all three hulls.

The [cargo sprite](../../frontend/apps/ocean-lab/public/assets/cargo.svg) contains original SVG drawings keyed by commodity ID.
