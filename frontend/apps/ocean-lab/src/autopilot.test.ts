import { describe, expect, it } from 'vitest';
import { NO_GO_HALF_ANGLE_RAD, steerToWaypoint } from './autopilot';

describe('waypoint autopilot', () => {
  const wind = { fromRad: 0, speedMs: 8 }; // from the north

  it('steers towards a reachable waypoint', () => {
    const cmd = steerToWaypoint({ x: 0, z: 0 }, Math.PI, 0, { x: 1000, z: 0 }, wind); // heading S, target E
    expect(cmd.mustTack).toBe(false);
    expect(cmd.rudder).toBeLessThan(0); // turn to port (left) from south to east
  });

  it('holds the edge of the no-go zone when the waypoint is dead upwind', () => {
    const cmd = steerToWaypoint({ x: 0, z: 0 }, 1.2, 0, { x: 0, z: 2000 }, wind);
    expect(cmd.mustTack).toBe(true);
    expect(Math.abs(cmd.courseRad - wind.fromRad)).toBeGreaterThanOrEqual(NO_GO_HALF_ANGLE_RAD);
  });

  it('reports arrival', () => {
    expect(steerToWaypoint({ x: 0, z: 0 }, 0, 0, { x: 10, z: 10 }, wind).arrived).toBe(true);
  });
});
