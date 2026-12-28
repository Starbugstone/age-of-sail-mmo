import { describe, expect, it } from 'vitest';
import { berth, stops, validPortPosition } from './paths';
import type { Destination } from './meetings';
import { Walk } from './walk';

describe('quayside controls', () => {
  it('eases into a camera-relative walk and a bounded diagonal run', () => {
    const walk = new Walk(null);
    walk.keys.add('KeyW');
    walk.step(0.1, Math.PI / 2);
    const first = walk.p.x;
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(0.15);
    expect(walk.turning).toBeGreaterThan(0);
    walk.step(0.1, Math.PI / 2);
    expect(walk.p.x - first).toBeCloseTo(0.15);
    expect(walk.heading).toBeGreaterThan(1.2);
    expect(walk.heading).toBeLessThan(Math.PI / 2);
    expect(walk.p.z).toBeCloseTo(berth.z);
    walk.keys.add('KeyD');
    walk.keys.add('ShiftLeft');
    walk.step(0.1, 0);
    expect(walk.speed).toBeGreaterThan(1.5);
    expect(walk.speed).toBeLessThan(4.8);
    walk.step(0.1, 0);
    walk.step(0.1, 0);
    expect(walk.speed).toBeCloseTo(4.8);
    walk.cancel();
    walk.step(0.1, 0);
    expect(walk.speed).toBe(0);
  });
  it('slows for a reversal and stops on key release without coasting', () => {
    const walk = new Walk({ x: 0, z: 1 });
    walk.keys.add('KeyW');
    walk.step(0.1, 0);
    const start = walk.p;
    walk.step(1 / 60, Math.PI);
    expect(walk.p).toEqual(start);
    expect(Math.abs(walk.heading)).toBeLessThan(0.2);
    for (let i = 0; i < 30; i++) walk.step(1 / 60, Math.PI);
    expect(walk.p.z).toBeLessThan(start.z);
    expect(Math.abs(walk.heading)).toBeCloseTo(Math.PI, 1);
    const end = walk.p;
    walk.keys.clear();
    walk.step(0.1, 0);
    expect(walk.speed).toBe(0);
    expect(walk.p).toEqual(end);
  });
  it('goes straight to the counter when asked, and only on the way to one', () => {
    const market = stops.find((stop) => stop.id === 'market')!;
    const walk = new Walk(null);
    expect(walk.arrive()).toBeUndefined();
    walk.walkTo(market, market);
    walk.step(1 / 60, 0);
    expect(walk.arrive()?.id).toBe('market');
    expect(walk.route).toHaveLength(0);
    expect(walk.arrive()).toBeUndefined();
  });
  it('uses the entire distance across waypoints for a slow animation frame', () => {
    const walk = new Walk(null);
    walk.route = [
      { x: 0, z: -3.48 },
      { x: 0, z: -3.16 },
    ];
    walk.step(0.35, 0);
    expect(walk.route).toHaveLength(0);
    expect(walk.speed * 0.35).toBeCloseTo(0.44, 5);
  });
  it.each([30, 60])('turns to the attendant while braking at %i frames per second', (fps) => {
    const market = stops.find((stop) => stop.id === 'market')!;
    const walk = new Walk(null);
    walk.walkTo(market, market);
    let arrived: Destination | undefined;
    for (let frame = 0; frame < fps * 12 && !arrived; frame++) {
      const before = walk.heading;
      arrived = walk.step(1 / fps, 0);
      expect(Math.abs(walk.heading - before)).toBeLessThanOrEqual(11 / fps + 1e-6);
    }
    expect(arrived).toBe(market);
    expect(walk.heading).toBeCloseTo(1.04);
    expect(walk.speed).toBeLessThan(0.5);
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
      let arrival: Destination | undefined;
      for (let frame = 0; frame < 450 && !arrival; frame++) {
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
