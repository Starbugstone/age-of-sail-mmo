import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { angleDelta } from '@aos/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { ASTERN_ORBIT, CameraRig } from '../cameraRig';
import { towns } from './directory';
import { frameMoment, type SeaMoment } from './seaFraming';

const engines: NullEngine[] = [];
afterEach(() => engines.splice(0).forEach((e) => e.dispose()));
const venice = towns.find((t) => t.name === 'Venice')!;
const toQuay = Math.atan2(venice.landing.x - venice.approach.x, venice.landing.z - venice.approach.z);

function setup(heading = toQuay + 1.2) {
  const engine = new NullEngine();
  engines.push(engine);
  const rig = new CameraRig(new Scene(engine), { addEventListener: () => undefined } as unknown as HTMLCanvasElement);
  rig.zoom = 0.19;
  rig.orbitOffset = ASTERN_ORBIT;
  rig.update(0, 0, 0, heading, 0);
  const moment: SeaMoment = { pos: { ...venice.approach }, headingRad: heading };
  const run = (seconds: number, now: SeaMoment | undefined) => {
    for (let i = 0; i < seconds * 60; i++) {
      if (i % 12 === 0) frameMoment(rig, now);
      rig.advanceZoom(1 / 60);
      rig.update(1 / 60, 0, 0, heading, 0);
    }
  };
  return { rig, moment, run, looking: () => -Math.PI / 2 - rig.camera.alpha };
}

describe('framing the moments of a voyage', () => {
  it('shows the quay beyond the ship when she docks, and goes back when she leaves', () => {
    const { rig, moment, run, looking } = setup();
    const before = rig.camera.alpha;
    run(4, { ...moment, quay: venice.landing });
    expect(Math.abs(angleDelta(looking(), toQuay))).toBeCloseTo(0.42, 1);
    expect(rig.zoom).toBeCloseTo(0.13, 3);
    run(6, moment);
    expect(angleDelta(rig.camera.alpha, before)).toBeCloseTo(0, 1);
    expect(rig.zoom).toBeCloseTo(0.19, 3);
  });

  it('turns to the port on the last leg and keeps it in view when the pilot lets go', () => {
    const { rig, moment, run, looking } = setup();
    rig.followHeading = false;
    run(8, { ...moment, end: venice.approach });
    expect(Math.abs(angleDelta(looking(), toQuay))).toBeCloseTo(0.26, 1);
    const held = looking();
    rig.followHeading = true;
    run(4, { ...moment, idle: true });
    expect(angleDelta(held, looking())).toBeCloseTo(0, 2);
  });

  it('leaves an overview and a view the captain has taken alone', () => {
    const { rig, moment, run } = setup();
    rig.zoom = 0.6;
    const far = rig.camera.alpha;
    run(4, { ...moment, quay: venice.landing });
    expect(rig.camera.alpha).toBeCloseTo(far, 6);
    expect(rig.zoom).toBe(0.6);

    const taken = setup();
    taken.run(1, { ...taken.moment, quay: venice.landing });
    taken.rig.grab();
    const orbit = taken.rig.orbitOffset;
    taken.run(4, { ...taken.moment, quay: venice.landing });
    expect(taken.rig.orbitOffset).toBe(orbit);
  });

  it('looks at a hailed ship within sight only', () => {
    const near = setup();
    const { x, z } = near.moment.pos;
    near.run(3, { ...near.moment, hailed: { x: x + 300, z } });
    expect(Math.abs(angleDelta(near.looking(), Math.PI / 2))).toBeCloseTo(0.3, 1);
    const far = setup();
    const before = far.rig.camera.alpha;
    far.run(3, { ...far.moment, hailed: { x: x + 9000, z } });
    expect(far.rig.camera.alpha).toBeCloseTo(before, 6);
  });
});
