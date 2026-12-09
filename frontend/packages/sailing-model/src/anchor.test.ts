import { describe, expect, it } from 'vitest';
import { angleDelta, type ShipMotionState, type WorldQuery } from '@aos/contracts';
import { FIXED_STEP_SEC as dt, HULLS, anchorRadiusM, orderAnchor, shallowest, stepShip } from './index';

const hull = HULLS['hero-merchant']!;
const water: WorldQuery = {
  bounds: { minX: -4000, maxX: 4000, minZ: -4000, maxZ: 4000 },
  elevationAt: () => -30,
};
const cond = { hull, world: water, loadFraction: 0.5, wind: { fromRad: 0, speedMs: 13 } };
const full = { sails: 'full', rudder: 1 } as const;
const start: ShipMotionState = {
  pos: { x: 0, z: 0 },
  headingRad: Math.PI / 2,
  speedMs: 6,
  yawRateRadS: 0,
  sails: 'full',
  sailFill: 1,
  grounded: false,
};
const drop = () => orderAnchor(start, hull, water, true).state;

describe('anchor', () => {
  it('uses the seabed at the bow and refuses a drop past the cable limit without changing the helm', () => {
    const atBow = (depth: number) => ({ ...water, elevationAt: (x: number) => (x > 10 ? -depth : -10) });
    expect(orderAnchor(start, hull, atBow(80), true)).toEqual({ state: start, refusedDepthM: 80 });
    expect(orderAnchor(start, hull, atBow(40.01), true).state).toBe(start);
    expect(orderAnchor(start, hull, atBow(40), true).state.anchor?.phase).toBe('setting');
  });

  it('furls immediately, then stops the brig over several seconds inside its swinging circle', () => {
    let ship = drop();
    expect(ship.speedMs).toBe(start.speedMs);
    expect(ship.sails).toBe('furled');
    let seconds = 0;
    for (; ship.speedMs > 0 && seconds < 10; seconds += dt) ship = stepShip(ship, full, cond, dt);
    const distance = Math.hypot(ship.pos.x, ship.pos.z);
    expect(seconds).toBeGreaterThan(3);
    expect(seconds).toBeLessThan(5);
    expect(distance).toBeGreaterThan(40);
    expect(distance).toBeLessThan(60);
    expect(ship.anchor?.phase).toBe('holding');
    console.info('Brig stopping under anchor', { seconds, distance });
  });

  it('rides ten minutes of Force 6 inside two lengths, swinging head to wind as it shifts', () => {
    let ship = drop();
    const point = ship.anchor!.point;
    let farthest = 0;
    for (let tick = 0; tick < 600 / dt; tick++) {
      const wind = { ...cond.wind, fromRad: tick < 300 / dt ? 0 : 1.5 * Math.PI };
      ship = stepShip(ship, full, { ...cond, wind }, dt);
      farthest = Math.max(farthest, Math.hypot(ship.pos.x - point.x, ship.pos.z - point.z));
      if (tick === 1 / dt) expect(ship.headingRad).toBeGreaterThan(1.4);
      if (tick === 299 / dt) expect(Math.abs(angleDelta(ship.headingRad, 0))).toBeLessThan(1e-8);
    }
    expect(farthest).toBeLessThanOrEqual(anchorRadiusM(hull) + 1e-8);
    expect(ship.anchor?.point).toEqual(point);
    expect(ship.speedMs).toBe(0);
    expect(ship.sails).toBe('furled');
    expect(ship.headingRad).toBeCloseTo(1.5 * Math.PI, 7);
    expect(ship.pos.x - point.x).toBeCloseTo(hull.lengthM, 3);
  });

  it('keeps the normal footprint constraint when the swing meets a bank', () => {
    const bank = { ...water, elevationAt: (_x: number, z: number) => (z < -20 ? 0 : -20) };
    let ship = orderAnchor({ ...start, speedMs: 0 }, hull, bank, true).state;
    let grounded = false;
    for (let tick = 0; tick < 120 / dt; tick++) {
      ship = stepShip(ship, full, { ...cond, world: bank }, dt);
      if (shallowest(bank, hull, ship.pos, ship.headingRad).depth === 0) throw new Error('rode through bank');
      grounded ||= ship.grounded;
    }
    expect(grounded).toBe(true);
    expect(ship.anchor?.phase).toBe('holding');
  });

  it('weighs once in four seconds and releases with bare poles despite sail orders during weighing', () => {
    let ship = drop();
    for (let tick = 0; tick < 5 / dt; tick++) ship = stepShip(ship, full, cond, dt);
    ship = orderAnchor(ship, hull, water, false).state;
    for (let tick = 0; tick < 119; tick++) {
      ship = stepShip(orderAnchor(ship, hull, water, false).state, full, cond, dt);
      expect(ship.anchor?.phase).toBe('weighing');
      expect(ship.sails).toBe('furled');
    }
    ship = stepShip(ship, full, cond, dt);
    expect(ship.anchor).toBeUndefined();
    expect(ship.sails).toBe('furled');
    expect(stepShip(ship, full, cond, dt).speedMs).toBeGreaterThan(0);
  });
});
