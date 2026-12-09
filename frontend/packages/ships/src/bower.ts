import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3, Matrix, Quaternion } from '@babylonjs/core/Maths/math.vector';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateTube } from '@babylonjs/core/Meshes/Builders/tubeBuilder';
import type { ShipAnchor, ShipVisual, QualityPreset, WaveSampler } from '@aos/contracts';
import { cablePoint, fallingBower, weighingBower, stowedBower, type BowerPose } from './anchorPose';

/** The GLB joint shares the rig draw at every LOD. Only a working cable needs its own mesh. */
export function createBower(ship: ShipVisual, waves: WaveSampler) {
  const { root, spec } = ship;
  const node = root.getChildTransformNodes().find((n) => n.name === 'Bower');
  if (!node) throw new Error(`Missing bower joint on ${spec.id}`);
  const cat = spec.anchors.cathead!,
    hole = spec.anchors.hawse!;
  const catLocal = new Vector3(cat.x, cat.y, cat.z),
    holeLocal = new Vector3(hole.x, hole.y, hole.z);
  const scene = root.getScene();
  const path = Array.from({ length: 10 }, (_, i) => new Vector3(0, i, 0));
  const rope = CreateTube(
    'hemp anchor cable',
    { path, radius: (0.105 * spec.beamM) / 8, tessellation: 6, updatable: true },
    scene,
  );
  const hemp = new StandardMaterial('tarred hemp', scene);
  hemp.diffuseColor = new Color3(0.29, 0.22, 0.155);
  hemp.specularColor.set(0.05, 0.045, 0.035);
  rope.material = hemp;
  rope.isPickable = false;
  rope.setEnabled(false);
  const inverse = Matrix.Identity();
  const eye = new Vector3();
  const rest = node.rotationQuaternion?.clone() ?? Quaternion.Identity();
  const swing = new Quaternion();
  const axis = Vector3.Right();
  const length = cat.y * (2.8 / 4.12);
  const bed = Vector3.Zero();
  let release = catLocal,
    releaseTime = 0;
  let pose = stowedBower(catLocal),
    liftStart = pose;
  function sample(anchor: ShipAnchor | undefined, now: number): BowerPose {
    const matrix = root.computeWorldMatrix(true);
    const cathead = Vector3.TransformCoordinates(catLocal, matrix);
    if (!anchor) return stowedBower(cathead);
    const hawse = Vector3.TransformCoordinates(holeLocal, matrix);
    const p = anchor.phase === 'weighing' ? cathead : release;
    const water = waves.heightAt?.(p.x, p.z, now) ?? waves.sample(p.x, p.z, now).height;
    return anchor.phase === 'weighing'
      ? weighingBower(liftStart, cathead, hawse, water, length, anchor)
      : fallingBower(release, hawse, bed, water, length, now - releaseTime);
  }

  return {
    order(before: ShipAnchor | undefined, next: ShipAnchor, now: number, bedY: number) {
      if (next.phase === 'weighing') liftStart = sample(before, now);
      else {
        release = Vector3.TransformCoordinates(catLocal, root.computeWorldMatrix(true));
        releaseTime = now;
        bed.set(next.point.x, bedY, next.point.z);
      }
    },
    update(anchor: ShipAnchor | undefined, now: number, quality: QualityPreset) {
      if (!anchor && pose.state === 'stowed') return pose;
      pose = sample(anchor, now);
      const { state, cable } = pose;
      node.scaling.setAll(state === 'underwater' ? 0 : 1);
      eye.copyFromFloats(pose.eye.x, pose.eye.y, pose.eye.z);
      root.getWorldMatrix().invertToRef(inverse);
      Vector3.TransformCoordinatesToRef(eye, inverse, node.position);
      Quaternion.RotationAxisToRef(axis, -0.72 * pose.swing, swing);
      node.rotationQuaternion ??= Quaternion.Identity();
      swing.multiplyToRef(rest, node.rotationQuaternion);
      rope.setEnabled(!!cable && quality !== 'low');
      if (cable && quality !== 'low') {
        for (const [i, p] of path.entries()) {
          const v = cablePoint(cable.from, cable.to, i / (path.length - 1));
          p.set(v.x, v.y, v.z);
        }
        CreateTube(rope.name, { path, instance: rope }, scene);
      }
      return pose;
    },
    dispose() {
      rope.dispose();
      hemp.dispose();
    },
  };
}
