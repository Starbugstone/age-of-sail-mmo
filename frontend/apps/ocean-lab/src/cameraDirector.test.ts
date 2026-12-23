import { describe, expect, it } from 'vitest';
import { CameraDirector, type Shot } from './cameraDirector';

function view(reducedMotion = false) {
  return {
    alpha: -Math.PI / 2,
    orbitOffset: 0,
    zoom: 0.2,
    tilt: 0,
    reducedMotion,
    nudge(yaw: number, zoom: number, tilt: number) {
      this.alpha += yaw;
      this.orbitOffset += yaw;
      this.zoom += zoom;
      this.tilt += tilt;
    },
  };
}
const run = (d: CameraDirector, seconds: number, hz: number) => {
  for (let i = 0; i < Math.round(seconds * hz); i++) d.step(1 / hz);
};
const shot: Shot = { bearing: -0.8, zoom: 0.12, tilt: -0.1, seconds: 3 };

describe('camera moves', () => {
  it.each([30, 60, 120])('takes the same path at %i Hz, slowest at both ends', (hz) => {
    const v = view();
    const d = new CameraDirector(v);
    d.direct('berth', () => shot);
    run(d, 0.3, hz);
    expect(v.orbitOffset).toBeLessThan(0.8 * 0.02);
    run(d, 1.2, hz);
    expect(v.orbitOffset).toBeCloseTo(0.4, 6);
    expect(v.zoom).toBeCloseTo(0.16, 6);
    run(d, 1.6, hz);
    expect(v.orbitOffset).toBeCloseTo(0.8, 9);
    expect(v.tilt).toBeCloseTo(-0.1, 9);
    expect(d.moving).toBe(false);
  });

  it('stops where it is when the captain takes the view, and does not start again', () => {
    const v = view();
    const d = new CameraDirector(v);
    d.direct('berth', () => shot);
    run(d, 1.5, 60);
    d.yield();
    const held = { ...v };
    d.direct('berth', () => shot);
    run(d, 3, 60);
    expect(v.orbitOffset).toBe(held.orbitOffset);
    // The end of a scene the captain has taken over brings nothing back either.
    d.direct('');
    run(d, 3, 60);
    expect(v.orbitOffset).toBe(held.orbitOffset);
    expect(v.zoom).toBe(held.zoom);
  });

  it('goes back to the captain’s own view after the last of several scenes', () => {
    const v = view();
    v.orbitOffset = 0.3;
    const d = new CameraDirector(v);
    d.direct('arrive', () => ({ bearing: 0.4, seconds: 2 }));
    run(d, 1, 60);
    d.direct('berth', () => shot);
    run(d, 4, 60);
    d.direct('');
    run(d, 4, 60);
    expect(v.orbitOffset).toBeCloseTo(0.3, 6);
    expect(v.zoom).toBeCloseTo(0.2, 6);
    expect(v.tilt).toBeCloseTo(0, 6);
  });

  it('meets a bearing that drifts with the ship', () => {
    const v = view();
    const d = new CameraDirector(v);
    const moving = { bearing: 0.5, seconds: 2 };
    d.direct('arrive', () => moving);
    for (let i = 0; i < 121; i++) {
      moving.bearing += 0.002;
      d.step(1 / 60);
    }
    expect(v.alpha).toBeCloseTo(-Math.PI / 2 - moving.bearing, 2);
  });

  it('never moves under reduced motion, except to answer a request at once', () => {
    const v = view(true);
    const d = new CameraDirector(v);
    d.direct('berth', () => shot);
    run(d, 4, 60);
    expect(v.orbitOffset).toBe(0);
    d.play(shot);
    d.step(1 / 60);
    expect(v.orbitOffset).toBeCloseTo(0.8, 9);
  });
});
