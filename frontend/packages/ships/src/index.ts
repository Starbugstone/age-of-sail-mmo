/**
 * PLACEHOLDER ship. Owner: Blender/3D assets agent, who replaces this with GLB ships authored
 * in Blender (assets/blender/ships) and exported to apps/ocean-lab/public/assets/ships.
 * Keep `loadShip` and the ShipVisual contract; pose mapping below is the reference convention.
 */
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { QualityPreset, ShipPose, ShipVisual, ShipVisualSpec } from '@aos/contracts';

export interface LoadShipOptions {
  /** Ship catalogue id, e.g. "hero-merchant". */
  readonly id: string;
  readonly quality: QualityPreset;
  /** Base URL for assets (Vite `import.meta.env.BASE_URL` + 'assets/'). */
  readonly assetBaseUrl: string;
}

/**
 * Pose → Babylon transform. Babylon is left-handed, Y up, +Z forward:
 * yaw = heading (clockwise from north), pitch = -pitchRad (bow-up positive in ShipPose),
 * roll = -rollRad (starboard-down positive in ShipPose).
 */
export function poseToTransform(root: TransformNode, pose: ShipPose): void {
  root.position.set(pose.pos.x, pose.heaveM, pose.pos.z);
  root.rotationQuaternion ??= new Quaternion();
  Quaternion.RotationYawPitchRollToRef(pose.headingRad, -pose.pitchRad, -pose.rollRad, root.rotationQuaternion);
}

export async function loadShip(scene: Scene, options: LoadShipOptions): Promise<ShipVisual> {
  const root = new TransformNode(`ship-${options.id}`, scene);
  const wood = new StandardMaterial('ph-wood', scene);
  wood.diffuseColor = Color3.FromHexString('#A66C47');
  const canvas = new StandardMaterial('ph-canvas', scene);
  canvas.diffuseColor = Color3.FromHexString('#E3D4B5');
  canvas.backFaceCulling = false;

  const hull = CreateBox('ph-hull', { width: 8, height: 5, depth: 30 }, scene);
  hull.position.y = 0.5;
  hull.material = wood;
  hull.parent = root;
  for (const [i, z] of [6, -5].entries()) {
    const mast = CreateCylinder(`ph-mast-${i}`, { height: 24, diameter: 0.6 }, scene);
    mast.position.set(0, 14, z);
    mast.material = wood;
    mast.parent = root;
    const sail = CreatePlane(`ph-sail-${i}`, { width: 12, height: 14 }, scene);
    sail.position.set(0, 15, z - 0.5);
    sail.material = canvas;
    sail.parent = root;
  }

  const spec: ShipVisualSpec = {
    id: options.id,
    lengthM: 30,
    beamM: 8,
    buoyancyPoints: [
      { x: 0, y: 0, z: 13 },
      { x: 0, y: 0, z: -13 },
      { x: -3.5, y: 0, z: 6 },
      { x: 3.5, y: 0, z: 6 },
      { x: -3.5, y: 0, z: -6 },
      { x: 3.5, y: 0, z: -6 },
    ],
    anchors: { bowWake: { x: 0, y: 0, z: 15 }, sternWake: { x: 0, y: 0, z: -15 } },
  };

  return {
    root,
    spec,
    applyPose: (pose) => poseToTransform(root, pose),
    updateRig() {},
    setQuality() {},
    dispose() {
      root.dispose(false, true);
    },
  };
}
