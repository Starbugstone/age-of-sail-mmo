import { describe, expect, it } from 'vitest';
import type { WorldQuery } from '@aos/contracts';
import { clearLeg, planRoute, seededRandom } from './traffic';

const world: WorldQuery = {
  bounds: { minX: -4000, minZ: -4000, maxX: 4000, maxZ: 4000 },
  // Land north of z = 2000 and a round island at the origin.
  elevationAt: (x, z) => (z > 2000 || Math.hypot(x, z) < 300 ? 10 : -40),
};

describe('traffic routes', () => {
  it('is deterministic for a seed', () => {
    expect(planRoute(world, { x: 0, z: -1000 }, seededRandom(7))).toEqual(
      planRoute(world, { x: 0, z: -1000 }, seededRandom(7)),
    );
  });

  it('only plans legs through deep water', () => {
    const route = planRoute(world, { x: 0, z: -1000 }, seededRandom(42));
    expect(route).not.toBeNull();
    route!.forEach((p, i) => expect(clearLeg(world, p, route![(i + 1) % route!.length]!)).toBe(true));
  });

  it('detects legs that cross land', () => {
    expect(clearLeg(world, { x: -1000, z: 0 }, { x: 1000, z: 0 })).toBe(false);
  });
});
