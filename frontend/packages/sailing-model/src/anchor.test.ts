import { describe, expect, it } from 'vitest';
import { angleDelta, type ShipMotionState, type WorldQuery } from '@aos/contracts';
import { FIXED_STEP_SEC as dt, HULLS, VOYAGE_SCALE, anchorRadiusM, orderAnchor, shallowest, stepShip } from './index';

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

function groundSpeed(a: ShipMotionState, b: ShipMotionState) {
  return Math.hypot(b.pos.x - a.pos.x, b.pos.z - a.pos.z) / dt;
}

// Compare velocity vectors so a reversal at constant chart speed cannot hide a jolt.
function velocityChange(a: ShipMotionState, b: ShipMotionState, c: ShipMotionState, step = dt) {
  return Math.hypot(c.pos.x - 2 * b.pos.x + a.pos.x, c.pos.z - 2 * b.pos.z + a.pos.z) / step;
}

describe.each(Object.values(HULLS))('$id dropping anchor in a turn', (vessel) => {
  it.each([0, 0.5, 1])('carries the swing without gaining chart speed at load %s', (loadFraction) => {
    const conditions = { ...cond, hull: vessel, loadFraction, wind: { fromRad: 0, speedMs: 10 } };
    const maxYawStep = (vessel.yawAccelRadS2 * dt) / (1 + 0.32 * loadFraction);
    for (const side of [-1, 1]) {
      // Drop under full helm or after centring it for 0.6 s. Reef for the last 0.9 s.
      for (const release of [0, 18]) {
        let ship: ShipMotionState = { ...start, speedMs: 0, sailFill: 0 };
        let previous = ship;
        for (let tick = -720; tick < 0; tick++) {
          previous = ship;
          const rudder = tick >= -45 - release && tick < -release ? side : 0;
          ship = stepShip(ship, { sails: tick < -27 ? 'full' : 'reefed', rudder }, conditions, dt);
        }
        let chartSpeed = groundSpeed(previous, ship);
        ship = orderAnchor(ship, vessel, water, true).state;
        const point = ship.anchor!.point;
        let largestYawStep = 0;
        let farthest = 0;
        for (let tick = 0; tick < 60 / dt; tick++) {
          const prior = previous;
          previous = ship;
          ship = stepShip(ship, full, conditions, dt);
          const nextSpeed = groundSpeed(previous, ship);
          if (previous.speedMs > 0 && ship.speedMs === 0) {
            expect(velocityChange(prior, previous, ship)).toBeLessThan(0.45);
            expect(velocityChange(previous, ship, stepShip(ship, full, conditions, dt))).toBeLessThan(0.45);
          }
          if (tick === 0) {
            expect(ship.yawRateRadS * side).toBeGreaterThan(0);
            expect(nextSpeed).toBeGreaterThan(0.97 * chartSpeed);
          }
          // Once stopped, wind can move the hull to leeward independently of its forward speed.
          if (ship.speedMs > 0) expect(nextSpeed).toBeLessThanOrEqual(chartSpeed + 1e-8);
          chartSpeed = nextSpeed;
          largestYawStep = Math.max(largestYawStep, Math.abs(ship.yawRateRadS - previous.yawRateRadS));
          farthest = Math.max(farthest, Math.hypot(ship.pos.x - point.x, ship.pos.z - point.z));
        }
        expect(largestYawStep).toBeLessThanOrEqual(maxYawStep + 1e-9);
        expect(farthest).toBeLessThanOrEqual(anchorRadiusM(vessel) + 1e-8);
        expect(ship.anchor?.phase).toBe('holding');
        expect(angleDelta(ship.headingRad, conditions.wind.fromRad)).toBeCloseTo(0, 7);
        expect(ship.yawRateRadS).toBeCloseTo(0, 7);
      }
    }
  });
});

describe.each(Object.values(HULLS))('$id dropping on a beam reach', (vessel) => {
  it.each([0, 1])('brakes inside the cable and returns smoothly at load %s', (loadFraction) => {
    const conditions = { hull: vessel, loadFraction, wind: { fromRad: 0, speedMs: 10 } };
    const reach = { ...full, rudder: 0 };
    let ship = { ...start, speedMs: 0 };
    for (let i = 0; i < 50 / dt; i++) ship = stepShip(ship, reach, conditions, dt);
    const drop = orderAnchor(ship, vessel, water, true).state;
    const point = drop.anchor!.point;
    const distances = [dt / 2, dt, dt * 2].map((step) => {
      let a = drop;
      let b = stepShip(a, full, conditions, step);
      let peak = 0;
      for (let i = 1; b.speedMs > 0 && i < 6 / step; i++) {
        const c = stepShip(b, full, conditions, step);
        peak = Math.max(peak, velocityChange(a, b, c, step));
        a = b;
        b = c;
      }
      expect(b.anchor?.phase).toBe('holding');
      expect(a.speedMs).toBeLessThan(2 * step);
      expect(peak).toBeLessThan(Math.max(0.45, 22 * step));
      expect(velocityChange(a, b, stepShip(b, full, conditions, step), step)).toBeLessThan(0.45);
      expect(Math.hypot(b.pos.x - point.x, b.pos.z - point.z)).toBeLessThan(anchorRadiusM(vessel));
      const distance = Math.hypot(b.pos.x - ship.pos.x, b.pos.z - ship.pos.z);
      if (vessel.id === 'lateen-coaster') expect(distance).toBeGreaterThan(39.9);
      return distance;
    });
    expect(Math.max(...distances) - Math.min(...distances)).toBeLessThan(0.05);
  });
});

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
    expect(distance).toBeGreaterThan(52);
    expect(distance).toBeLessThan(53);
    expect(ship.anchor?.phase).toBe('holding');
    console.info('Brig stopping under anchor', { seconds, distance });
  });

  it.each(['grounded', 'scraping'] as const)('keeps unscaled braking travel when %s', (contact) => {
    const ship = { ...drop(), [contact]: true, yawRateRadS: 0.2 };
    const next = stepShip(ship, full, cond, dt);
    expect(groundSpeed(ship, next)).toBeCloseTo((ship.speedMs + next.speedMs) / 2, 9);
  });

  it('uses the room along the heading when crossing the swing circle near its rim', () => {
    const ship = drop();
    const crossed = { ...ship, speedMs: 3, pos: { x: ship.anchor!.point.x, z: 58 } };
    // Only 2 m of radial slack, but over 15 m ahead, enough for ordinary braking.
    expect(stepShip(crossed, full, cond, dt).speedMs).toBeCloseTo(
      stepShip({ ...ship, speedMs: 3 }, full, cond, dt).speedMs,
      9,
    );
  });

  it('carries a sideways return through the stop without a pause or hidden drift state', () => {
    // At this speed the centre stops almost abeam of the anchor.
    let ship = orderAnchor({ ...start, speedMs: 3.2 }, hull, water, true).state;
    for (let i = 0; i < 3 / dt && ship.speedMs > 0.1; i++) ship = stepShip(ship, full, cond, dt);
    expect(ship.speedMs).toBeGreaterThan(0);
    for (let i = 0; i < 5; i++) {
      const next = stepShip(ship, full, cond, dt);
      expect(stepShip(structuredClone(ship), full, cond, dt)).toEqual(next);
      expect((ship.pos.z - next.pos.z) / dt).toBeGreaterThan(0.7);
      ship = next;
    }
    expect(ship.anchor?.phase).toBe('holding');
  });

  it('takes up the pull gently on a slow drop and settles after a wind reversal', () => {
    const slow = { ...start, speedMs: 0.2 };
    const ship = orderAnchor(slow, hull, water, true).state;
    let next = stepShip(ship, full, cond, dt);
    expect(groundSpeed(ship, next)).toBeLessThan(slow.speedMs * VOYAGE_SCALE);
    expect(next.pos.z).toBeCloseTo(ship.pos.z, 4);
    const point = ship.anchor!.point;
    for (const fromRad of [0, Math.PI]) {
      const wind = { ...cond.wind, fromRad };
      for (let tick = 0; tick < 120 / dt; tick++) next = stepShip(next, full, { ...cond, wind }, dt);
      expect(Math.hypot(next.pos.x - point.x, next.pos.z - point.z + hull.lengthM * Math.cos(fromRad))).toBeLessThan(
        0.4,
      );
    }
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
    const beforeRelease = ship;
    ship = stepShip(ship, full, cond, dt);
    expect(ship.anchor).toBeUndefined();
    expect(ship.sails).toBe('furled');
    expect(groundSpeed(beforeRelease, ship)).toBeLessThan(0.01);
    expect(stepShip(ship, full, cond, dt).speedMs).toBeGreaterThan(0);
  });

  it('releases with the remaining way if the crew weighs before braking ends', () => {
    const loaded = { ...cond, loadFraction: 1 };
    let ship = orderAnchor({ ...start, speedMs: 5.5 }, hull, water, true).state;
    ship = orderAnchor(ship, hull, water, false).state;
    for (let tick = 0; tick < 119; tick++) ship = stepShip(ship, full, loaded, dt);
    const free = stepShip(ship, full, loaded, dt);
    expect(free.anchor).toBeUndefined();
    expect(free.speedMs).toBeGreaterThan(0);
    const coast = stepShip(free, { ...full, sails: 'furled' }, loaded, dt);
    expect(velocityChange(ship, free, coast)).toBeLessThan(0.15);
  });
});
