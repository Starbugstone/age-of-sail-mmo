import { describe, expect, it } from 'vitest';
import { angleDelta } from './angles';
import { reconcileOwner, type OwnerPose } from './owner';
import { DEFAULT_TUNING } from './tuning';

const DEG = Math.PI / 180;
const server: OwnerPose = { x: 1000, z: -500, h: 1 };
const { ownerDeadbandM, ownerDeadbandDeg, ownerCorrectionSec, ownerSnapM } = DEFAULT_TUNING;

function gap(a: OwnerPose, b: OwnerPose): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function steps(local: OwnerPose, count: number, dtSec: number): OwnerPose {
  let pose = local;
  for (let i = 0; i < count; i += 1) pose = reconcileOwner(pose, server, dtSec);
  return pose;
}

describe('reconcileOwner', () => {
  it('leaves the local simulator alone inside the deadband', () => {
    const local = { x: server.x + 3, z: server.z - 4, h: server.h + 3 * DEG };
    expect(reconcileOwner(local, server, 1 / 60)).toEqual({ ...local, snapped: false });
    expect(reconcileOwner(local, server, 10)).toEqual({ ...local, snapped: false });
  });

  it('closes the excess position error with the correction time constant', () => {
    const local = { x: server.x + ownerDeadbandM + 30, z: server.z, h: server.h };
    const after = reconcileOwner(local, server, ownerCorrectionSec);
    expect(after.snapped).toBe(false);
    expect(gap(after, server) - ownerDeadbandM).toBeCloseTo(30 / Math.E, 9);
    expect(after.z).toBe(server.z);
    expect(after.h).toBe(server.h);
    // It settles on the deadband edge, never inside it.
    const settled = steps(local, 600, 1 / 30);
    expect(gap(settled, server)).toBeCloseTo(ownerDeadbandM, 3);
    expect(gap(settled, server)).toBeGreaterThanOrEqual(ownerDeadbandM - 1e-9);
  });

  it('moves straight towards the server pose', () => {
    const local = { x: server.x - 30, z: server.z + 40, h: server.h };
    const after = reconcileOwner(local, server, 0.5);
    expect((after.x - local.x) / (after.z - local.z)).toBeCloseTo(-30 / 40, 9);
    expect(gap(after, server)).toBeLessThan(50);
  });

  it('closes the excess heading error the short way round', () => {
    const local = { x: server.x, z: server.z, h: 6.2 };
    const north = { x: server.x, z: server.z, h: 0.2 };
    const error = angleDelta(local.h, north.h);
    const after = reconcileOwner(local, north, ownerCorrectionSec);
    const excess = error - ownerDeadbandDeg * DEG;
    expect(angleDelta(after.h, north.h) - ownerDeadbandDeg * DEG).toBeCloseTo(excess / Math.E, 9);
    expect(angleDelta(local.h, after.h)).toBeGreaterThan(0);
    expect(after.h).toBeGreaterThanOrEqual(0);
    expect(after.h).toBeLessThan(2 * Math.PI);
  });

  it('does not depend on the frame rate', () => {
    const local = { x: server.x + 60, z: server.z - 45, h: server.h - 0.9 };
    const one = steps(local, 1, 1);
    const sixty = steps(local, 60, 1 / 60);
    const uneven = [0.3, 0.05, 0.4, 0.25].reduce((pose, dt) => reconcileOwner(pose, server, dt), local);
    for (const other of [sixty, uneven]) {
      expect(other.x).toBeCloseTo(one.x, 9);
      expect(other.z).toBeCloseTo(one.z, 9);
      expect(other.h).toBeCloseTo(one.h, 9);
    }
  });

  it('snaps beyond the snap distance', () => {
    const near = { x: server.x + ownerSnapM - 1, z: server.z, h: 2 };
    expect(reconcileOwner(near, server, 1 / 60).snapped).toBe(false);
    const far = { x: server.x + ownerSnapM + 1, z: server.z, h: 2 };
    expect(reconcileOwner(far, server, 1 / 60)).toEqual({ ...server, snapped: true });
    expect(reconcileOwner(far, server, 0)).toEqual({ ...server, snapped: true });
  });

  it('does nothing for a zero or invalid step', () => {
    const local = { x: server.x + 50, z: server.z, h: server.h + 1 };
    for (const dt of [0, -1, Number.NaN])
      expect(reconcileOwner(local, server, dt)).toEqual({ ...local, snapped: false });
  });

  it('takes tuning overrides', () => {
    const local = { x: server.x + 20, z: server.z, h: server.h };
    expect(reconcileOwner(local, server, 1, { ownerSnapM: 10 }).snapped).toBe(true);
    expect(reconcileOwner(local, server, 1, { ownerDeadbandM: 25 }).x).toBe(local.x);
  });
});
