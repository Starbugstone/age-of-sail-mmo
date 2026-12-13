import { describe, expect, it } from 'vitest';
import { angleDelta } from './angles';
import { RemoteTrack } from './remoteTrack';
import { makePlan, T0 } from './testing';
import { evaluatePlan } from './trajectory';
import { DEFAULT_TUNING } from './tuning';

const BLEND_MS = DEFAULT_TUNING.remoteBlendSec * 1000;
const north = makePlan({ rev: 1 });

/** A plan issued at `t0` that starts `dx` metres east of where `north` is then, on heading `h`. */
function replan(t0: number, dx: number, h: number, rev = 2) {
  const at = evaluatePlan(north, t0);
  return makePlan({ rev, t0, start: { x: at.x + dx, z: at.z, h, v: 5 } });
}

describe('RemoteTrack', () => {
  it('has no pose before the first plan, then snaps to it', () => {
    const track = new RemoteTrack();
    expect(track.pose(T0)).toBeNull();
    expect(track.setPlan(north, T0 + 1000)).toBe('snapped');
    expect(track.pose(T0 + 1000)).toEqual(evaluatePlan(north, T0 + 1000));
  });

  it('ignores a plan that is not newer in (epoch, rev) order', () => {
    const track = new RemoteTrack();
    track.setPlan(makePlan({ epoch: 2, rev: 5 }), T0);
    const elsewhere = { x: 900, z: 900, h: 2, v: 1 };
    expect(track.setPlan(makePlan({ epoch: 2, rev: 5, start: elsewhere }), T0)).toBe('ignored');
    expect(track.setPlan(makePlan({ epoch: 2, rev: 4, start: elsewhere }), T0)).toBe('ignored');
    expect(track.setPlan(makePlan({ epoch: 1, rev: 99, start: elsewhere }), T0)).toBe('ignored');
    expect(track.pose(T0)?.x).toBe(0);
    expect(track.plan?.rev).toBe(5);
    expect(track.setPlan(makePlan({ epoch: 3, rev: 1, start: { x: 10 } }), T0)).toBe('blended');
  });

  it('does not jump when a new plan arrives, and converges to it', () => {
    const track = new RemoteTrack();
    track.setPlan(north, T0);
    const arrival = T0 + 4000;
    const before = track.pose(arrival);
    const next = replan(arrival - 150, 20, 0.3);
    expect(track.setPlan(next, arrival)).toBe('blended');
    const after = track.pose(arrival);
    expect(before).not.toBeNull();
    expect(after?.x).toBeCloseTo(before?.x ?? Number.NaN, 9);
    expect(after?.z).toBeCloseTo(before?.z ?? Number.NaN, 9);
    expect(angleDelta(before?.h ?? Number.NaN, after?.h ?? Number.NaN)).toBeCloseTo(0, 9);

    // Frame to frame the drawn ship never moves much faster than it sails (about 21.5 m/s).
    let previous = after;
    for (let t = arrival + 16; t <= arrival + BLEND_MS + 200; t += 16) {
      const pose = track.pose(t);
      const moved = Math.hypot((pose?.x ?? 0) - (previous?.x ?? 0), (pose?.z ?? 0) - (previous?.z ?? 0));
      expect(moved).toBeLessThan(1.5);
      previous = pose;
    }
    const half = track.pose(arrival + BLEND_MS / 2);
    const halfTarget = evaluatePlan(next, arrival + BLEND_MS / 2);
    const halfGap = Math.hypot((half?.x ?? 0) - halfTarget.x, (half?.z ?? 0) - halfTarget.z);
    expect(halfGap).toBeGreaterThan(1);
    expect(halfGap).toBeLessThan(20);
    expect(track.pose(arrival + BLEND_MS)).toEqual(evaluatePlan(next, arrival + BLEND_MS));
    expect(track.pose(arrival + 5000)).toEqual(evaluatePlan(next, arrival + 5000));
  });

  it('blends from the drawn pose when plans arrive faster than the blend', () => {
    const track = new RemoteTrack();
    track.setPlan(north, T0);
    track.setPlan(replan(T0 + 1000, 30, 0, 2), T0 + 1000);
    const mid = T0 + 1000 + BLEND_MS / 2;
    const drawn = track.pose(mid);
    track.setPlan(replan(mid, -10, 0, 3), mid);
    expect(track.pose(mid)?.x).toBeCloseTo(drawn?.x ?? Number.NaN, 9);
    expect(track.pose(mid)?.z).toBeCloseTo(drawn?.z ?? Number.NaN, 9);
  });

  it('snaps when the gap is beyond remoteSnapM', () => {
    const track = new RemoteTrack();
    track.setPlan(north, T0);
    const arrival = T0 + 4000;
    const far = replan(arrival, DEFAULT_TUNING.remoteSnapM + 50, 1);
    expect(track.setPlan(far, arrival)).toBe('snapped');
    expect(track.pose(arrival)).toEqual(evaluatePlan(far, arrival));
    const tighter = new RemoteTrack({ remoteSnapM: 10 });
    tighter.setPlan(north, T0);
    expect(tighter.setPlan(replan(arrival, 20, 0), arrival)).toBe('snapped');
  });

  it('snaps on a scene change', () => {
    const track = new RemoteTrack();
    track.setPlan(north, T0);
    const port = makePlan({ rev: 2, sceneId: 'port:genoa', t0: T0 + 1000, start: { x: 5, z: 5 } });
    expect(track.setPlan(port, T0 + 1000)).toBe('snapped');
    expect(track.pose(T0 + 1000)).toEqual(evaluatePlan(port, T0 + 1000));
  });

  it('blends the heading the short way across north', () => {
    const track = new RemoteTrack();
    track.setPlan(makePlan({ rev: 1, start: { h: 6.2, v: 0 }, legs: [] }), T0);
    const arrival = T0 + 1000;
    track.setPlan(makePlan({ rev: 2, t0: arrival, start: { h: 0.1, v: 0 }, legs: [] }), arrival);
    const total = angleDelta(6.2, 0.1);
    expect(total).toBeGreaterThan(0);
    expect(total).toBeLessThan(0.2);
    let previous = 0;
    for (let t = arrival; t <= arrival + BLEND_MS; t += 40) {
      const h = track.pose(t)?.h ?? Number.NaN;
      const turned = angleDelta(6.2, h);
      // Always on the short arc through north, and only ever turning clockwise.
      expect(turned).toBeGreaterThanOrEqual(previous - 1e-12);
      expect(turned).toBeLessThanOrEqual(total + 1e-12);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThan(2 * Math.PI);
      previous = turned;
    }
    expect(track.pose(arrival + BLEND_MS)?.h).toBeCloseTo(0.1, 12);
  });

  it('keeps the whole offset if asked for a time before the plan arrived', () => {
    const track = new RemoteTrack();
    track.setPlan(north, T0);
    const arrival = T0 + 2000;
    const next = replan(arrival, 20, 0);
    track.setPlan(next, arrival);
    // Before its t0 the new plan sits at its start, 20 m east; the full offset brings that back to 0.
    expect(track.pose(arrival - 500)?.x).toBeCloseTo(0, 9);
  });
});
