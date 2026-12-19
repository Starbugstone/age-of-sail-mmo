import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { expect, it } from 'vitest';
import { SurfacePulses } from '@aos/ocean';
import { CameraRig } from '../../cameraRig';
import { CYCLE_SEC, IMPACT_SEC } from './choreography';
import { sightingView } from './sighting';
import { displace } from './surge';

it('keeps the orbit under player control, including seeks, pauses, portrait views and reduced motion', () => {
  const engine = new NullEngine();
  try {
    const rig = new CameraRig(new Scene(engine), { addEventListener: () => undefined } as unknown as HTMLCanvasElement);
    rig.zoom = 0.11;
    rig.orbitOffset = Math.PI / 36;
    for (const aspect of [16 / 9, 1, 390 / 844]) {
      const pose = (t: number) => {
        sightingView(rig, 1 / 60, 0, aspect, t);
        const { alpha, beta, radius, target } = rig.camera;
        return { alpha, beta, radius, target: target.asArray() };
      };
      const initial = pose(0);
      const peak = pose(16);
      expect(pose(16)).toEqual(peak);
      const dive = pose(24);
      expect(dive.beta).toBeLessThan(peak.beta);
      expect(pose(CYCLE_SEC)).toEqual(initial);
      expect(pose(16)).toEqual(peak);
      rig.reducedMotion = true;
      expect(pose(2)).toEqual(pose(24));
      const still = pose(17.5);
      rig.orbitOffset += 0.48;
      rig.zoom = 0;
      const closer = pose(17.5);
      expect(closer.alpha - still.alpha).toBeCloseTo(0.48);
      expect(closer.radius).toBeLessThan(still.radius);
      rig.reducedMotion = false;
      rig.orbitOffset = Math.PI / 36;
      rig.zoom = 0.11;
    }
  } finally {
    engine.dispose();
  }
});

it('carries the impact to the hull, keeps the dive wake through the loop and clears it for reduced motion', () => {
  const field = new SurfacePulses();
  const flat = field.over({ sample: () => ({ height: 0, normal: { x: 0, y: 1, z: 0 } }) });
  const centres = { rise: { x: 7, z: 5 }, hit: { x: -14, z: -32 }, plunge: { x: 12, z: 6 } };
  const sample = (t: number, x = 0, z = 0, reduced = false) => {
    displace(field, t, x + 22, z + 36, centres, reduced);
    return flat.sample(x, z, t).height;
  };
  expect(sample(IMPACT_SEC)).toBeCloseTo(0);
  // A wider, lower front reaches the hull progressively, followed by a trough.
  expect(sample(IMPACT_SEC + 0.15)).toBeLessThan(0.05);
  const crest = sample(IMPACT_SEC + 1);
  expect(crest).toBeGreaterThan(0.35);
  expect(crest).toBeLessThan(0.5);
  expect(sample(IMPACT_SEC + 0.45)).toBeLessThan(crest);
  expect(sample(IMPACT_SEC + 2.4)).toBeLessThan(-0.1);
  expect(sample(IMPACT_SEC + 1, -311, 760)).toBeCloseTo(crest, 5);
  sample(CYCLE_SEC - 0.0001);
  const end = field.fronts.slice(12);
  expect(end[3]).toBeLessThan(-0.25);
  sample(0);
  expect(field.fronts.every((a) => a === 0)).toBe(true);
  displace(field, 0, 22, 36, centres, false, centres.plunge);
  expect(field.fronts[14]).toBeCloseTo(end[2]!, 2);
  expect(field.fronts[15]).toBeCloseTo(end[3]!, 3);
  // The Kraken moved two hundred metres between passes. Foam stays behind.
  displace(field, 0, 222, 36, centres, false, { x: centres.plunge.x - 200, z: centres.plunge.z });
  expect(field.fronts[12]).toBe(end[0]);
  displace(field, IMPACT_SEC + 1, 22, 36, centres, false, null, false);
  expect(field.fronts.every((a) => a === 0)).toBe(true);
  expect(sample(IMPACT_SEC + 1.4, 0, 0, true)).toBe(0);
  expect(field.fronts.every((a) => a === 0)).toBe(true);
});
