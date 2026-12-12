import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@aos/contracts';
import { berth, manualStep, nearbyStop, townSound, stops, validPortPosition, walkRoute } from './paths';

describe('walking in Velastra', () => {
  it('can walk to every service, the chapel and back from every other stop without cutting through scenery', () => {
    for (const a of stops)
      for (const b of stops) {
        expect(nearbyStop(a)).toBe(a);
        let p: Vec2 = a;
        const path = walkRoute(a, b);
        expect(path.at(-1)).toEqual(b);
        for (const q of path) {
          expect(manualStep(p, q.x - p.x, q.z - p.z).x).toBeCloseTo(q.x);
          for (let i = 0; i < 100; i++) {
            const t = i / 100;
            expect(validPortPosition({ x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t })).toBe(true);
          }
          p = q;
        }
      }
  });
  it('joins the three lanes without cutting through a block', () => {
    for (const x of [-18, 0, 18]) expect(walkRoute({ x, z: 4 }, { x, z: 19 })).toHaveLength(1);
    expect(walkRoute({ x: -18, z: 9 }, { x: 18, z: 9 }).length).toBeGreaterThan(2);
  });
  it('moves voices from the stalls to the inn at night and leaves the waves at the quay', () => {
    const [market, , , inn] = stops;
    expect(townSound(market!, 12).voices).toBeGreaterThan(townSound(market!, 23).voices);
    expect(townSound(inn!, 12).voices).toBeLessThan(townSound(inn!, 23).voices);
    expect(townSound(berth, 12).waterfront).toBeGreaterThan(townSound(inn!, 12).waterfront);
  });
  it('rejects invalid saves, blocked endpoints and water', () => {
    for (const p of [
      null,
      {},
      'port',
      { x: NaN, z: 1 },
      { x: 0, z: Infinity },
      { x: -7.5, z: 0.5 },
      { x: -3.26, z: 5.84 },
      { x: 4.5, z: 0.75 },
      { x: 0, z: -5 },
      { x: 2, z: 10 },
      { x: 4, z: 14 },
    ]) {
      expect(validPortPosition(p)).toBe(false);
    }
    expect(walkRoute(berth, { x: 2, z: 8 })).toEqual([]);
  });
  it('slides along walls and cannot jump a fountain or a lane corner', () => {
    const wall = { x: 1.25, z: 7 };
    expect(manualStep(wall, 0.2, 0.3)).toEqual({ x: 1.25, z: 7.3 });
    expect(manualStep({ x: 2, z: 0.75 }, 5, 0)).toEqual({ x: 2, z: 0.75 });
    expect(walkRoute({ x: 4, z: 5.9 }, { x: 0, z: 7 })).toHaveLength(2);
  });
});
