import { describe, expect, it } from 'vitest';
import type { ShipMotionState, WorldQuery } from '@aos/contracts';
import { HULLS, LocalShipSimulator, stepShip } from './index';

const hull = HULLS['hero-merchant']!;
const start: ShipMotionState = {
  pos: { x: 0, z: 0 },
  headingRad: 0,
  speedMs: 0,
  yawRateRadS: 0,
  sails: 'full',
  sailFill: 0,
  grounded: false,
};
const sea: WorldQuery = { bounds: { minX: -1e5, minZ: -1e5, maxX: 1e5, maxZ: 1e5 }, elevationAt: () => -50 };

function run(heading: number, windFrom: number, seconds: number): ShipMotionState {
  let s = { ...start, headingRad: heading };
  for (let i = 0; i < seconds * 30; i++) {
    s = stepShip(
      s,
      { rudder: 0, sails: 'full' },
      { hull, wind: { fromRad: windFrom, speedMs: 8 }, loadFraction: 0.5, world: sea },
      1 / 30,
    );
  }
  return s;
}

describe('sailing model baseline', () => {
  it('makes no way head to wind (no-go zone)', () => {
    expect(run(0, 0, 60).speedMs).toBeLessThan(0.05);
  });

  it('gathers way gradually on a beam reach without exceeding hull speed', () => {
    const early = run(Math.PI / 2, 0, 3).speedMs;
    const later = run(Math.PI / 2, 0, 120).speedMs;
    expect(early).toBeGreaterThan(0);
    expect(early).toBeLessThan(later);
    expect(later).toBeLessThanOrEqual(hull.maxSpeedMs);
  });

  it('stops at the shore instead of sailing onto land', () => {
    const coast: WorldQuery = { ...sea, elevationAt: (_x, z) => (z > 100 ? 5 : -50) };
    let s: ShipMotionState = { ...start, speedMs: 4 };
    for (let i = 0; i < 30 * 60; i++) {
      s = stepShip(
        s,
        { rudder: 0, sails: 'full' },
        { hull, wind: { fromRad: Math.PI, speedMs: 8 }, loadFraction: 0, world: coast },
        1 / 30,
      );
    }
    expect(s.pos.z).toBeLessThanOrEqual(100);
    expect(s.grounded).toBe(true);
  });

  it('is independent of render frame rate', () => {
    const cond = { hull, wind: { fromRad: 0, speedMs: 8 }, loadFraction: 0.3, world: sea };
    const input = { rudder: 0.4, sails: 'full' as const };
    const a = new LocalShipSimulator({ ...start, headingRad: 1.5 });
    const b = new LocalShipSimulator({ ...start, headingRad: 1.5 });
    for (let i = 0; i < 600; i++) a.advance(1 / 60, input, cond); // 10 s at 60 fps
    for (let i = 0; i < 144; i++) b.advance(1 / 14.4, input, cond); // 10 s at 14.4 fps
    expect(b.authoritative().pos.x).toBeCloseTo(a.authoritative().pos.x, 6);
    expect(b.authoritative().headingRad).toBeCloseTo(a.authoritative().headingRad, 9);
  });
});

describe('apparent wind', () => {
  it('adds a head wind from boat speed', async () => {
    const { apparentWind } = await import('./wind');
    // True wind from due east (beam, starboard) at 5 m/s, sailing north at 5 m/s.
    const a = apparentWind({ fromRad: Math.PI / 2, speedMs: 5 }, 0, 5);
    expect(a.speedMs).toBeCloseTo(Math.SQRT2 * 5);
    expect(a.relRad).toBeCloseTo(Math.PI / 4); // drawn forward to 45° on the starboard bow
  });
});
