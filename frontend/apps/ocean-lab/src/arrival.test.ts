import { expect, it } from 'vitest';
import { type ShipMotionState, type Vec2 } from '@aos/contracts';
import { FIXED_STEP_SEC, HULLS, stepShip, type SailingConditions } from '@aos/sailing-model';
import { bestUpwindAngle, TackPlanner } from './autopilot';

const start: ShipMotionState = {
  pos: { x: 0, z: 0 },
  headingRad: Math.PI / 2,
  speedMs: 0,
  yawRateRadS: 0,
  sailFill: 0,
  sails: 'full',
  grounded: false,
};
const base = { hull: HULLS['hero-merchant']!, wind: { fromRad: 0, speedMs: 10 }, loadFraction: 0 };

function sailToStop(cond: SailingConditions, target: Vec2, ship = start) {
  const pilot = new TackPlanner(bestUpwindAngle(cond.hull));
  let furlDistance = 0;
  let furlSpeed = 0;
  for (let tick = 0; tick < 30 * 450; tick++) {
    const cmd = pilot.steerToStop(ship, target, cond, tick * FIXED_STEP_SEC);
    if (cmd.unreachable) throw new Error('Unreachable');
    if (cmd.arrived) return { ship, distance: cmd.distanceM, furlDistance, furlSpeed };
    if (cmd.rowing !== undefined && !furlDistance) {
      furlDistance = cmd.distanceM;
      furlSpeed = ship.speedMs;
    }
    const sails = cmd.rowing === undefined ? ship.sails : 'furled';
    ship = stepShip(ship, { sails, rudder: cmd.rudder, rowing: cmd.rowing }, cond, FIXED_STEP_SEC);
  }
  throw new Error('Missed stop: ' + JSON.stringify(ship));
}

it.each(Object.values(HULLS))('brakes earlier with cargo and settles on the mark with $id', (hull) => {
  const target = { x: 900, z: 0 };
  const empty = sailToStop({ ...base, hull }, target);
  const loaded = sailToStop({ ...base, hull, loadFraction: 1 }, target);
  expect(loaded.furlDistance).toBeGreaterThan(empty.furlDistance);
  for (const result of [empty, loaded]) {
    expect(result.furlSpeed).toBeGreaterThan(3);
    expect(result.distance).toBeLessThan(1.5);
    expect(result.ship.sails).toBe('furled');
    expect(result.ship.speedMs).toBeLessThanOrEqual(0.05);
    expect(result.ship.rowing?.phase).toBe('stowed');
  }
});

it('ships the oars in time to stop under oars alone, even head to wind', () => {
  const result = sailToStop(
    base,
    { x: 0, z: 200 },
    {
      ...start,
      headingRad: 0,
      sails: 'furled',
      rowing: { phase: 'running-out', deployment: 0 },
    },
  );
  expect(result.furlDistance).toBeGreaterThan(20);
  expect(result.distance).toBeLessThan(2);
  expect(result.ship.rowing?.phase).toBe('stowed');
});

it.each([
  { x: 0, z: 850 },
  { x: 400, z: 180 },
  { x: 80, z: -40 },
  { x: -400, z: 120 },
])('makes a controlled final approach to %o', (target) => {
  const result = sailToStop(base, target);
  expect(result.distance).toBeLessThan(5);
  expect(result.ship.speedMs).toBeLessThanOrEqual(0.05);
  expect(result.ship.rowing?.phase).toBe('stowed');
});

it('turns the loaded trader towards a close mark without circling under oars', () => {
  const result = sailToStop({ ...base, hull: HULLS['three-mast-trader']!, loadFraction: 1 }, { x: 25, z: -43.3 });
  expect(result.distance).toBeLessThan(5);
  expect(result.ship.sails).toBe('furled');
});

it('refuses a blocked final approach and bounds the time spent without progress', () => {
  const pilot = new TackPlanner(bestUpwindAngle(base.hull));
  const ship = { ...start, speedMs: 4 };
  const mark = { x: 70, z: 0 };
  const world = {
    bounds: { minX: -500, maxX: 500, minZ: -500, maxZ: 500 },
    elevationAt: (x: number) => (x > 30 && x < 42 ? -1 : -40),
  };
  expect(pilot.steerToStop(ship, mark, { ...base, world }, 0).unreachable).toBe(true);
  expect(pilot.steerToStop(ship, mark, base, 450).unreachable).toBe(true);
});
