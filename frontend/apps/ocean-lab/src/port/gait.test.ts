import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { expect, it } from 'vitest';
import { figureRig, stride } from './figureRig';

it('turns the shoulders against the advancing leg and settles the waist between strides', () => {
  const engine = new NullEngine();
  try {
    const rig = figureRig(new Scene(engine), 1);
    const right = rig.limbs[1]!;
    for (const sign of [1, -1]) {
      rig.stroll(sign === 1 ? 0 : stride / 2);
      const waist = rig.spine.getRotation(),
        chest = rig.chest.getRotation(),
        head = rig.head.getRotation();
      expect(sign * chest.y).toBeGreaterThan(0.08);
      expect(sign * right.arm.getRotation().x).toBeGreaterThan(0.2);
      expect(Math.abs(waist.y + chest.y + head.y)).toBeLessThan(0.04);
      rig.stroll(stride * (sign === 1 ? 0.25 : 0.75));
      expect(sign * rig.spine.getRotation().z).toBeLessThan(-0.05);
      expect(sign * rig.chest.getRotation().z).toBeGreaterThan(0.02);
    }
    rig.shortStep(1, false);
    const joints = [rig.spine, rig.chest, rig.head, right.arm, right.elbow, right.wrist];
    const walking = joints.map((b) => b.getRotation().clone());
    rig.stroll(stride);
    joints.forEach((b, i) => expect(b.getRotation().equalsWithEpsilon(walking[i]!, 1e-5)).toBe(true));
    rig.shortStep(0, false);
    const stopped = joints.map((b) => b.getRotation().clone());
    for (const phase of [0, 1]) {
      rig.pivot(phase);
      joints.forEach((b, i) => expect(b.getRotation().equalsWithEpsilon(stopped[i]!, 1e-5)).toBe(true));
    }
    rig.stand(1.1);
    expect(rig.spine.getRotation().x * rig.chest.getRotation().x).toBeLessThan(0);
  } finally {
    engine.dispose();
  }
});
