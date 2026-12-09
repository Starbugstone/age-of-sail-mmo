import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, describe, expect, it } from 'vitest';
import { CameraRig } from './cameraRig';

// The rig only registers listeners on the canvas; no DOM is needed.
const canvas = { addEventListener: () => undefined } as unknown as HTMLCanvasElement;
const engines: NullEngine[] = [];

afterEach(() => engines.splice(0).forEach((e) => e.dispose()));

/** Range of the camera target's height while the hull heaves ±1.5 m on a 9 s swell at 30 fps. */
function targetHeaveRange(reducedMotion: boolean): number {
  const engine = new NullEngine();
  engines.push(engine);
  const rig = new CameraRig(new Scene(engine), canvas);
  rig.reducedMotion = reducedMotion;
  const dt = 1 / 30;
  const ys: number[] = [];
  for (let i = 0; i < 30 * 60; i++) {
    const t = i * dt;
    rig.update(dt, 0, 0, 0, 1.5 * Math.sin((2 * Math.PI * t) / 9));
    if (t > 30) ys.push(rig.camera.target.y); // after the smoothing has settled
  }
  return Math.max(...ys) - Math.min(...ys);
}

describe('camera rig heave follow', () => {
  it('follows heave lightly, and far less under reduced motion', () => {
    const normal = targetHeaveRange(false);
    const reduced = targetHeaveRange(true);
    expect(normal).toBeGreaterThan(0.3); // follows a 3 m swell visibly
    expect(normal).toBeLessThan(1.5); // but never one to one
    expect(reduced).toBeLessThan(normal * 0.5);
  });
});

it('keeps the orbit centred as the brig sails at voyage speed across a frame gap', () => {
  const engine = new NullEngine();
  engines.push(engine);
  const rig = new CameraRig(new Scene(engine), canvas);
  rig.update(1 / 30, 0, 0, 0, 0);
  rig.update(0.2, 3, 4, Math.atan2(3, 4), 1);
  expect(rig.camera.target.x).toBe(3);
  expect(rig.camera.target.z).toBe(4);
});

it('scales camera distance with the pinch ratio and clamps to the chase and tactical limits', () => {
  const engine = new NullEngine();
  engines.push(engine);
  const rig = new CameraRig(new Scene(engine), canvas);
  const radius = () => {
    rig.update(1 / 30, 0, 0, 0, 0);
    return rig.camera.radius;
  };
  const start = radius();
  rig.pinchZoom(0.75);
  expect(radius()).toBeCloseTo(start * 0.75);
  rig.pinchZoom(1 / 0.75);
  expect(radius()).toBeCloseTo(start);
  rig.pinchZoom(20);
  expect(radius()).toBeCloseTo(650);
  rig.pinchZoom(0.01);
  expect(radius()).toBe(38);
});

it('resolves two centimetres at the harbour middle LOD limit with a 24-bit depth buffer', () => {
  const engine = new NullEngine();
  engines.push(engine);
  const { camera } = new CameraRig(new Scene(engine), canvas);
  const depth = 760;
  const depthStepM = (depth ** 2 * (1 / camera.minZ - 1 / camera.maxZ)) / (2 ** 24 - 1);
  expect(depthStepM).toBeLessThan(0.02);
  expect(camera.maxZ).toBeGreaterThanOrEqual(24000); // outer ocean grid
});
