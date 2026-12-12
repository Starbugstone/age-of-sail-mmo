import { describe, expect, it } from 'vitest';
import { berth, stops, validPortPosition, type Stop } from './paths';
import { Walk } from './walk';

describe('quayside controls', () => {
  it('moves relative to camera heading and keeps diagonal speed bounded', () => {
    const walk = new Walk(null);
    walk.keys.add('KeyW');
    walk.step(0.1, Math.PI / 2);
    expect(walk.p.x).toBeCloseTo(0.235);
    expect(walk.heading).toBeGreaterThan(1.2);
    expect(walk.heading).toBeLessThan(Math.PI / 2);
    expect(walk.p.z).toBeCloseTo(berth.z);
    walk.keys.add('KeyD');
    walk.keys.add('ShiftLeft');
    walk.step(0.1, 0);
    expect(walk.speed).toBeCloseTo(4.8);
    walk.cancel();
    walk.step(0.1, 0);
    expect(walk.speed).toBe(0);
  });
  it('interrupts a route when the player walks and never opens a cancelled service', () => {
    const walk = new Walk({ x: 4.5, z: 0.75 });
    expect(walk.p).toEqual({ x: berth.x, z: berth.z });
    walk.walkTo(stops[0]!, stops[0]);
    walk.step(0.1, 0);
    expect(walk.destination?.id).toBe('market');
    walk.keys.add('KeyW');
    expect(walk.step(0.1, 0)).toBeUndefined();
    expect(walk.destination).toBeUndefined();
    expect(walk.route).toHaveLength(0);
  });
  it('arrives once on foot and every saved position can be used to resume the route', () => {
    const walk = new Walk(null);
    for (const stop of stops) {
      walk.walkTo(stop, stop);
      let arrival: Stop | undefined;
      for (let frame = 0; frame < 200 && !arrival; frame++) {
        const p = walk.p;
        arrival = walk.step(0.05, 0);
        expect(Math.hypot(walk.p.x - p.x, walk.p.z - p.z)).toBeLessThanOrEqual(0.230001);
        expect(validPortPosition(walk.p)).toBe(true);
        const resumed = new Walk(walk.p);
        resumed.walkTo(stop, stop);
        expect(resumed.route.length).toBeGreaterThan(0);
      }
      expect(arrival?.id).toBe(stop.id);
      expect(walk.step(0.05, 0)).toBeUndefined();
    }
  });
});
