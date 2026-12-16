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

it.each([brig, coaster, trader])('$id keeps the peak immersion of each quarter in the rendered loft', (spec) => {
  const engine = new NullEngine();
  try {
    const root = new TransformNode('ship', new Scene(engine));
    const scale = loftScale(spec);
    const timber = new WetTimber(spec, scale.y);
    const pose = { ...level, heaveM: 1.12, pitchRad: 0.013, rollRad: 0.054, waveYawRad: -0.032 };
    const heights = [1.01, 1.12, 1.24, 1.03, 1.14, 0.98, 1.28, 1.37];
    timber.update(pose, 0, 20, false, heights);
    expect(timber.sampleWeight).toBe(1);
    poseToTransform(root, pose);
    const inverse = root.computeWorldMatrix(true).clone().invert();
    const c = Math.cos(pose.headingRad),
      s = Math.sin(pose.headingRad);
    const local = spec.buoyancyPoints.map(({ x, z }, i) => {
      const sample = new Vector3(pose.pos.x + x * c + z * s, heights[i], pose.pos.z + z * c - x * s);
      return Vector3.TransformCoordinates(sample, inverse).y * scale.y;
    });
    const pairs = [
      [0, 2],
      [1, 3],
      [4, 6],
      [5, 7],
    ] as const;
    pairs.forEach(([a, b], i) => expect(timber.marks[i]).toBeCloseTo(Math.max(local[a]!, local[b]!), 4));
  } finally {
    engine.dispose();
  }
});

it('holds a stopped crest through pause, drains, then forgets it on relocation or reduced motion', () => {
  const timber = new WetTimber(brig, 1);
  const calm = brig.buoyancyPoints.map(() => 0);
  const crest = [0, 0, 0, 3, -2, 0, -1, 0];
  timber.update(level, 1, 38, false, crest);
  expect([...timber.marks]).toEqual([0, expect.closeTo(0.85), -0.5, 0]);
  timber.update(level, 1, 38, false, calm);
  expect(timber.marks[1]).toBeCloseTo(0.85);
  timber.update(level, 3.4, 38, false, calm);
  expect(timber.marks[1]).toBeCloseTo(0.85 / Math.E);
  timber.reset();
  timber.update(level, 3.4, 38, false, calm);
  expect([...timber.marks]).toEqual([0, 0, 0, 0]);
  timber.update(level, 4, 38, true, crest);
  expect(timber.sampleWeight).toBe(0);
  expect([...timber.marks]).toEqual([0, 0, 0, 0]);
  timber.update({ ...level, heaveM: -0.25 }, 5, 38, false, []);
  expect(timber.sampleWeight).toBe(0);
  expect([...timber.marks]).toEqual([0.25, 0.25, 0.25, 0.25]);
});

it('blends the sampled film into the ordinary chase finish', () => {
  const timber = new WetTimber(brig, 1);
  const heights = brig.buoyancyPoints.map(() => 0.6);
  for (const [distance, expected] of [
    [76, 0],
    [64, 0.3],
    [50, 0.6],
  ] as const) {
    timber.update(level, 1, distance, false, heights);
    expect(timber.marks[0]).toBeCloseTo(expected);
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
