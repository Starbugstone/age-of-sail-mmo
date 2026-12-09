import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { describe, expect, it } from 'vitest';
import { cablePoint, fallingBower, weighingBower } from './anchorPose';
import type { ShipAnchor } from '@aos/contracts';

const cat = new Vector3(3.6, 4, 12.35),
  hawse = { x: 1.55, y: 2.55, z: 13.12 },
  bed = { x: 0, y: -18, z: 28 };
const drop = (elapsed: number) => fallingBower(cat, hawse, bed, 0, 2.8, elapsed);
const weigh = (seconds: number, start = drop(10)) => {
  const anchor: ShipAnchor = { phase: 'weighing', point: bed, weighRemainingSec: 4 - seconds };
  return weighingBower(start, cat, hawse, 0, 2.8, anchor);
};

describe('starboard bower', () => {
  it('lets go at the cathead, accelerates, splashes once and settles at the fixed point', () => {
    expect(drop(0).eye).toMatchObject({ x: cat.x, y: cat.y, z: cat.z });
    expect(drop(0.3).eye.y).toBeCloseTo(4 - 4.9 * 0.3 ** 2);
    expect(drop(0.3).spray).toBeNull();
    expect(drop(0.65)).toMatchObject({ state: 'falling', spray: { kind: 'impact', at: { x: cat.x, y: 0, z: cat.z } } });
    expect(drop(1).state).toBe('underwater');
    expect(drop(25)).toMatchObject({ eye: bed, cable: { from: hawse, to: bed }, spray: null });
  });
  it('heaves short, lifts dripping iron, then stows the ring at four seconds', () => {
    const poses = [0, 1, 2, 3, 4].map((t) => weigh(t));
    expect(poses.map((p) => p.eye.y)).toEqual(poses.map((p) => p.eye.y).sort((a, b) => a - b));
    expect(poses[0]!.state).toBe('underwater');
    expect(poses[3]).toMatchObject({ state: 'rising', eye: { x: cat.x, z: cat.z }, spray: { kind: 'drips' } });
    expect(poses[4]).toMatchObject({ state: 'stowed', eye: cat, cable: null, spray: null });
    expect(weigh(0, drop(0.3)).eye).toEqual(drop(0.3).eye);
  });
  it('runs continuously from the hawse to the ring during release, riding and recovery', () => {
    for (const pose of [drop(0.1), drop(20), weigh(2.8)]) {
      const cable = pose.cable!;
      expect(cablePoint(cable.from, cable.to, 0)).toEqual(hawse);
      const end = cablePoint(cable.from, cable.to, 1);
      expect(end.x).toBeCloseTo(pose.eye.x);
      expect(end.y).toBeCloseTo(pose.eye.y);
      expect(end.z).toBeCloseTo(pose.eye.z);
      expect(cablePoint(cable.from, cable.to, 0.5).y).toBeLessThan((hawse.y + pose.eye.y) / 2);
    }
  });
});
