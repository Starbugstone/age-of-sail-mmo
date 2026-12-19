import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { expect, it } from 'vitest';
import { SurfacePulses } from '@aos/ocean';
import { CameraRig } from '../../cameraRig';
import { CYCLE_SEC } from './choreography';
import { sightingView } from './sighting';
import { displace } from './surge';
import { IMPACT_SEC } from './wash';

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
  expect(sample(IMPACT_SEC + 0.45)).toBeLessThan(0.05);
  const crest = sample(IMPACT_SEC + 1.4);
  expect(crest).toBeGreaterThan(0.48);
  expect(sample(IMPACT_SEC + 1.4, -311, 760)).toBeCloseTo(crest, 5);
  sample(CYCLE_SEC - 0.0001);
  const end = field.fronts.slice(12);
  expect(end[3]).toBeLessThan(-0.25);
  sample(0);
  expect(field.fronts[14]).toBeCloseTo(end[2]!, 2);
  expect(field.fronts[15]).toBeCloseTo(end[3]!, 3);
  expect(sample(IMPACT_SEC + 1.4, 0, 0, true)).toBe(0);
  expect(field.fronts.every((a) => a === 0)).toBe(true);
});
