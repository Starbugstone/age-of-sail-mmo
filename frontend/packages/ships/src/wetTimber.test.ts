import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { expect, it } from 'vitest';
import { loftScale } from './hullDamage';
import { poseToTransform } from './index';
import brig from './specs/hero-merchant.json';
import coaster from './specs/lateen-coaster.json';
import trader from './specs/three-mast-trader.json';
import { WetTimber } from './wetTimber';

const level = { pos: { x: 325, z: -164 }, headingRad: 1.24, pitchRad: 0, rollRad: 0, heaveM: 0 };

it.each([brig, coaster, trader])('$id projects the wet marks onto mean sea level in the rendered pose', (spec) => {
  const engine = new NullEngine();
  try {
    const root = new TransformNode('ship', new Scene(engine));
    const scale = loftScale(spec);
    const timber = new WetTimber(spec, scale.y);
    const pose = { ...level, heaveM: -0.07, pitchRad: 0.016, rollRad: 0.06 };
    poseToTransform(root, pose);
    const matrix = root.computeWorldMatrix(true);
    timber.update(pose, 0, 20, false);
    let i = 0;
    for (const z of [-15, 15]) {
      for (const x of [-4, 4]) {
        const point = new Vector3(x / scale.x, timber.marks[i++]! / scale.y, z / scale.z);
        expect(Vector3.TransformCoordinates(point, matrix).y).toBeCloseTo(0, 5);
      }
    }
  } finally {
    engine.dispose();
  }
});

it('wets immediately, drains on simulation time and clears the history on rewind', () => {
  const timber = new WetTimber(brig, 1);
  timber.update(level, 0, 10, false);
  timber.update({ ...level, heaveM: -4 }, 1, 10, false);
  expect(timber.marks[0]).toBeCloseTo(0.85);
  timber.update(level, 1, 10, false);
  expect(timber.marks[0]).toBeCloseTo(0.85);
  timber.update(level, 3.4, 10, false);
  expect(timber.marks[0]).toBeCloseTo(0.85 / Math.E);
  timber.update(level, 0, 10, false);
  expect(timber.marks[0]).toBe(0);
});

it('keeps moored and reduced-motion marks still and fades out before the Low detail transition', () => {
  const timber = new WetTimber(brig, 1);
  const heel = { ...level, rollRad: 0.28 };
  timber.update(heel, 1, 20, false);
  expect(timber.marks[0]).toBe(-0.5);
  for (const pose of [heel, { ...level, heaveM: -1.6 }]) {
    timber.update(pose, 2, 20, true);
    expect([...timber.marks]).toEqual([0, 0, 0, 0]);
    expect(timber.detail).toBe(1);
  }
  timber.update(heel, 3, 80, false);
  expect(timber.detail).toBe(0.5);
  timber.update(heel, 4, 100, false);
  expect(timber.detail).toBe(0);
  timber.update(level, 5, 20, false);
  expect([...timber.marks]).toEqual([0, 0, 0, 0]);
});
