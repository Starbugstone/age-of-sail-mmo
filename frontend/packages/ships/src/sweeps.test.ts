import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { expect, it } from 'vitest';
import brig from './specs/hero-merchant.json';
import coaster from './specs/lateen-coaster.json';
import trader from './specs/three-mast-trader.json';
import { createSweeps, sweepWatch } from './sweeps';

it.each([brig, coaster, trader])('$id puts an existing hand at every sweep on both beams', (spec) => {
  const watch = sweepWatch(spec.crewStations);
  expect(watch.size).toBe(spec.id === 'lateen-coaster' ? 2 : 4);
  for (const [hand, seat] of watch) {
    expect(spec.crewStations).toContain(hand);
    expect([...watch.values()]).toContainEqual({ ...seat, x: -seat.x, slopeX: -seat.slopeX });
  }
});

it('dips and lifts opposite blades together on a heeled and pitched hull over sloping water', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const root = new TransformNode('brig', scene);
  root.position.set(125, 0.6, 43);
  root.rotation.set(0.06, 1.4, -0.1);
  const heightAt = (x: number, z: number) => 0.04 * (x - 125) - 0.02 * (z - 43);
  const watch = sweepWatch(brig.crewStations);
  const sweeps = createSweeps(root, brig.beamM, watch, {
    heightAt,
    sample() {
      throw Error('Expected height query');
    },
  });
  try {
    const mesh = scene.getMeshByName('Working sweeps')!;
    if (!(mesh instanceof Mesh)) throw Error('Missing sweep mesh');
    const xs = Array.from(mesh.getVerticesData('position')!).filter((_, i) => i % 3 === 0);
    const tip = new Vector3(Math.max(...xs), 0, 0);
    for (const [calm, rate, dip] of [
      [false, 2.65, 0.47],
      [true, 1.25, 0.3],
    ] as const) {
      for (const phase of [Math.PI / 2, 1.5 * Math.PI]) {
        sweeps.update(true, phase / rate, calm);
        for (let i = 0; i < watch.size; ++i) {
          const matrix = Matrix.FromArray(mesh._thinInstanceDataStorage.matrixData!, 16 * i);
          const blade = Vector3.TransformCoordinates(Vector3.TransformCoordinates(tip, matrix), root.getWorldMatrix());
          expect(Math.abs(blade.y - heightAt(blade.x, blade.z) + dip * Math.sin(phase))).toBeLessThan(0.03);
        }
      }
    }
    sweeps.update(false, 0, false);
    expect(mesh.isEnabled()).toBe(false);
  } finally {
    sweeps.dispose();
    scene.dispose();
    engine.dispose();
  }
});
