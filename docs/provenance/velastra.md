# Velastra and Torre Grigia waterfronts and cargo art

Original assets created for the single-player demo on 12 December 2026. No external model, animation, icon pack, photograph or texture was imported for this scene.

## Captain

The [Blender generator](../../assets/blender/captain/build.py) builds the captain in bind pose from shaped rings and ellipsoids. It assigns vertex colours, garment materials and skin weights and checks each vertex’s weights before export. The [editable model](../../assets/blender/captain/captain.blend) and [runtime GLB](../../frontend/apps/ocean-lab/public/assets/captain.glb) were built with Blender 5.2.0 LTS. Regenerate both from the repository root with the following command. This replaces any direct edits to the model.

```sh
blender --background --factory-startup --python-exit-code 1 --python assets/blender/captain/build.py
```

The exported model has 23,968 triangles, 12 materials and 15 joints. The beard, ponytail and tricorne are separate skinned meshes. The [animation controller](../../frontend/apps/ocean-lab/src/port/captain.ts) drives the skeleton directly. Distance travelled sets stride phase, and speed changes the knee lift, arm swing and forward lean. The [wardrobe](../../frontend/apps/ocean-lab/src/port/appearance.ts) controls named colour choices and optional meshes.

## Streets and shops

The [port scene](../../frontend/apps/ocean-lab/src/port/velastra.ts) combines original seeded geometry, painted vertex colours and a generated surface texture. The art sources are [masonry](../../frontend/apps/ocean-lab/src/port/artMesh.ts), [buildings](../../frontend/apps/ocean-lab/src/port/artHouses.ts), [quayside details](../../frontend/apps/ocean-lab/src/port/artQuay.ts), [water shader](../../frontend/apps/ocean-lab/src/port/artWater.ts) and [rigged merchants](../../frontend/apps/ocean-lab/src/port/people.ts). The same generators build the two waterfronts with different masonry, roof colours, hanging cloths and landmarks. Nine pedestrians use the merchants’ articulated rig with alternating hip and shoulder rotations. The scene reuses the lab’s [sky](ocean.md) and [ship models](ships.md). The [cargo sprite](../../frontend/apps/ocean-lab/public/assets/cargo.svg) contains original SVG drawings keyed by commodity ID.
