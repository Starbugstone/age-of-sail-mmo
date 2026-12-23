import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, describe, expect, it } from 'vitest';
import { ASTERN_ORBIT, CameraRig } from './cameraRig';
import { FlickMeter, OrbitAxis } from './orbitFeel';

const canvas = { addEventListener: () => undefined } as unknown as HTMLCanvasElement;
const engines: NullEngine[] = [];
afterEach(() => engines.splice(0).forEach((e) => e.dispose()));
function setup() {
  const engine = new NullEngine();
  engines.push(engine);
  const rig = new CameraRig(new Scene(engine), canvas);
  rig.zoom = 0.19;
  rig.orbitOffset = ASTERN_ORBIT;
  rig.update(0, 0, 0, 0, 0);
  const run = (seconds: number, hz: number, heading = 0) => {
    for (let i = 0; i < Math.round(seconds * hz); i++) {
      rig.advanceZoom(1 / hz);
      rig.update(1 / hz, 0, 0, heading, 0);
    }
  };
  return { rig, run };
}
const rates = [30, 60, 120];

describe('the dragged view', () => {
  it.each(rates)('answers a drag within a tenth of a second at %i Hz', (hz) => {
    const { rig, run } = setup();
    const start = rig.camera.alpha;
    rig.orbit(0.5, 0);
    expect(rig.orbitOffset).toBeCloseTo(ASTERN_ORBIT + 0.5);
    run(1 / hz, hz);
    expect(rig.camera.alpha - start).toBeGreaterThan(0.5 * (1 - Math.exp(-1 / hz / 0.03)) - 1e-6);
    run(0.1, hz);
    expect(rig.camera.alpha - start).toBeCloseTo(0.5, 1);
    run(2, hz);
    expect(rig.camera.alpha - start).toBeCloseTo(0.5, 5);
  });

  it('glides equally far at every frame rate and stops under the hand', () => {
    const turned = rates.map((hz) => {
      const { rig, run } = setup();
      rig.fling(2, 0);
      run(3, hz);
      return rig.orbitOffset;
    });
    expect(turned[0]).toBeCloseTo(ASTERN_ORBIT + 2 * 0.34, 1);
    for (const t of turned) expect(t).toBeCloseTo(turned[0]!, 2);

    const { rig, run } = setup();
    rig.fling(2, 0);
    run(0.1, 60);
    expect(rig.grab()).toBe(true);
    const held = rig.orbitOffset;
    run(1, 60);
    expect(rig.orbitOffset).toBe(held);
    expect(rig.grab()).toBe(false);
  });

  it('does not glide under reduced motion', () => {
    const { rig, run } = setup();
    rig.reducedMotion = true;
    rig.fling(2, 1);
    run(0.5, 60);
    expect(rig.orbitOffset).toBe(ASTERN_ORBIT);
  });

  it('keeps the drag when the pilot takes the helm in the middle of it', () => {
    const { rig, run } = setup();
    const start = rig.camera.alpha;
    rig.orbit(0.4, 0);
    rig.followHeading = false;
    run(2, 60, 1.2);
    expect(rig.camera.alpha - start).toBeCloseTo(0.4, 4);
  });

  it('tilts from the deck to the sky with the eye always over the water', () => {
    const { rig, run } = setup();
    const level = rig.camera.beta;
    rig.orbit(0, -5);
    run(1, 60);
    expect(rig.camera.beta).toBeCloseTo(level - 0.62);
    for (const [zoom, sea] of [
      [0, 1],
      [0.19, 6],
      [1, 2],
    ] as const) {
      rig.zoom = zoom;
      rig.significantHeightM = sea;
      rig.orbit(0, 5);
      run(1, 60);
      rig.camera.getViewMatrix(true);
      expect(rig.camera.position.y).toBeGreaterThan(2.4 + sea);
    }
  });

  it('goes back behind the ship, level, in under a second', () => {
    const { rig, run } = setup();
    const start = rig.camera.alpha;
    rig.orbit(1.8, 0.2);
    run(1, 60);
    rig.recentre(0);
    run(1, 60);
    expect(rig.camera.alpha).toBeCloseTo(start, 3);
    expect(rig.tilt).toBeCloseTo(0, 6);
    rig.orbit(1.8, 0.2);
    run(1, 60);
    rig.reducedMotion = true;
    rig.recentre(0);
    run(1 / 60, 60);
    expect(rig.camera.alpha).toBeCloseTo(start, 3);
  });
});

it('reads a flick from its last moments only', () => {
  const meter = new FlickMeter();
  for (let t = 0; t < 10; t++) meter.add(-0.2, 1000 + t * 90);
  meter.add(0.02, 1960);
  meter.add(0.02, 1980);
  expect(meter.release(1990)).toBeGreaterThan(0.5);
  meter.add(0.02, 3000);
  expect(meter.release(3080)).toBe(0);
  expect(new OrbitAxis().step(0.1)).toBe(0);
});
