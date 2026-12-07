import { describe, expect, it } from 'vitest';
import { headingToVector } from '@aos/contracts';
import { HULLS } from '@aos/sailing-model';
import { polarNoGoHalfAngle, steerToWaypoint } from './autopilot';

describe('waypoint autopilot', () => {
  const noGo = polarNoGoHalfAngle(HULLS['hero-merchant']!.polar);
  const wind = { fromRad: 0, speedMs: 8 }; // from the north

  it('steers towards a reachable waypoint', () => {
    const cmd = steerToWaypoint({ x: 0, z: 0 }, Math.PI, 0, { x: 1000, z: 0 }, wind, noGo); // heading S, target E
    expect(cmd.mustTack).toBe(false);
    expect(cmd.rudder).toBeLessThan(0); // turn to port (left) from south to east
  });

  it('holds the edge of the no-go zone when the waypoint is dead upwind', () => {
    const cmd = steerToWaypoint({ x: 0, z: 0 }, 1.2, 0, { x: 0, z: 2000 }, wind, noGo);
    expect(cmd.mustTack).toBe(true);
    expect(Math.abs(cmd.courseRad - wind.fromRad)).toBeGreaterThanOrEqual(noGo);
  });

  it('uses the zero-speed part of the hull polar and tacks at the exact edge', () => {
    expect(noGo).toBeCloseTo((35 * Math.PI) / 180);
    const edge = headingToVector(noGo);
    const outside = headingToVector(noGo + 0.001);
    expect(steerToWaypoint({ x: 0, z: 0 }, 0, 0, edge, wind, noGo).mustTack).toBe(true);
    expect(steerToWaypoint({ x: 0, z: 0 }, 0, 0, outside, wind, noGo).mustTack).toBe(false);
  });

  it('reports arrival', () => {
    expect(steerToWaypoint({ x: 0, z: 0 }, 0, 0, { x: 10, z: 10 }, wind, noGo).arrived).toBe(true);
  });
});
