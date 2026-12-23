import { expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { LocalShipSimulator } from '@aos/sailing-model';
import type { ShipMotionState } from '@aos/contracts';
import { CameraRig } from './cameraRig';

const start: ShipMotionState = {
  pos: { x: 0, z: 0 },
  headingRad: 0,
  speedMs: 5,
  yawRateRadS: 0.05,
  sails: 'full',
  sailFill: 1,
  grounded: false,
};

/** Sails a steady turn and returns where each drawn frame put the ship and the camera. */
function voyage(rate: number, late = 0) {
  const scene = new Scene(new NullEngine());
  const canvas = { addEventListener() {}, clientHeight: 720 } as unknown as HTMLCanvasElement;
  const rig = new CameraRig(scene, canvas);
  const sim = new LocalShipSimulator(start);
  const step = 1 / 30;
  const frames: { x: number; z: number; alpha: number; radius: number }[] = [];
  for (let i = 0; i < rate * 12; i++) {
    const dt = 1 / rate + (late * ((i % 3) - 1)) / 1000;
    sim.advanceTicks(dt, (s) => ({
      ...s,
      headingRad: s.headingRad + s.yawRateRadS * step,
      pos: {
        x: s.pos.x + Math.sin(s.headingRad) * s.speedMs * step,
        z: s.pos.z + Math.cos(s.headingRad) * s.speedMs * step,
      },
    }));
    const { pos, headingRad } = sim.current();
    rig.update(dt, pos.x, pos.z, headingRad, 0);
    frames.push({ ...pos, alpha: rig.camera.alpha, radius: rig.camera.radius });
  }
  scene.dispose();
  return frames;
}

it.each([30, 60, 90, 120, 144])('moves the ship and the camera evenly at %i frames a second', (rate) => {
  const frames = voyage(rate).slice(rate * 6);
  const steps = frames.slice(1).map((f, i) => Math.hypot(f.x - frames[i]!.x, f.z - frames[i]!.z) * rate);
  expect(Math.min(...steps)).toBeGreaterThan(4.99);
  expect(Math.max(...steps)).toBeLessThan(5.01);
  const turns = frames.slice(1).map((f, i) => Math.abs(f.alpha - frames[i]!.alpha) * rate);
  expect(Math.max(...turns) - Math.min(...turns)).toBeLessThan(0.0025);
});

it('shows the same voyage at every rate', () => {
  const [slow, ...rest] = [30, 60, 120].map((rate) => voyage(rate).at(-1)!);
  for (const end of rest) {
    expect(Math.hypot(end.x - slow!.x, end.z - slow!.z)).toBeLessThan(0.2);
    expect(Math.abs(end.alpha - slow!.alpha)).toBeLessThan(0.02);
  }
});
