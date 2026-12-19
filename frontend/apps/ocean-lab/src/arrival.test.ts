import { createRequire } from 'node:module';
import { expect, it } from 'vitest';
import { sweepsOrdered, type SailPlan, type ShipMotionState, type Vec2, type WorldQuery } from '@aos/contracts';
import { FIXED_STEP_SEC, HULLS, stepShip, type SailingConditions } from '@aos/sailing-model';
import { settlements } from '@shared/data/economy/settlements.json';
import { bestUpwindAngle, TackPlanner } from './autopilot';
import { activateDestination } from './route';
import { weatherAt, weatherLegAt } from './weatherCycle';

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
  const pilot = new TackPlanner(bestUpwindAngle(cond.hull), false, sweepsOrdered(ship.rowing) ? 'manual' : 'auto');
  const plans: SailPlan[] = [ship.sails];
  let furlDistance = 0;
  let furlSpeed = 0;
  for (let tick = 0; tick < 30 * 450; tick++) {
    const cmd = pilot.sailLeg(ship, target, cond, tick * FIXED_STEP_SEC, true);
    if (cmd.unreachable) throw new Error('Unreachable');
    if (cmd.arrived) return { ship, distance: cmd.distanceM, furlDistance, furlSpeed, plans };
    if (pilot.onFinalApproach && !furlDistance) {
      furlDistance = cmd.distanceM;
      furlSpeed = ship.speedMs;
    }
    if (cmd.sails !== ship.sails) plans.push(cmd.sails);
    ship = stepShip(ship, cmd, cond, FIXED_STEP_SEC);
  }
  throw new Error('Missed stop: ' + JSON.stringify(ship));
}

it.each([
  { offset: -28, speedMs: 8 },
  { offset: 0, speedMs: 8 },
  { offset: 28, speedMs: 8 },
  { offset: 0, speedMs: 0 },
  { offset: 0, speedMs: 8, resume: true },
  { offset: 0, speedMs: 8, coastal: true },
])('rows clear of the jetty before turning %o', ({ offset, speedMs, resume, coastal }) => {
  const pilot = new TackPlanner(bestUpwindAngle(base.hull));
  const target = { x: -900, z: -1200 };
  const world = {
    bounds: { minX: -2000, maxX: 2000, minZ: -2000, maxZ: 2000 },
    elevationAt: () => -20,
    signedDistance: coastal ? () => -150 : undefined,
    obstructionAt: (x: number, z: number) => (Math.abs(x) <= 18 && z >= 5.3 && z <= 10.7 ? 1 : -Infinity),
    distanceToLanding: (x: number, z: number) => Math.hypot(Math.max(0, Math.abs(x) - 18), 5.3 - z),
  };
  const cond = { ...base, world, wind: { fromRad: start.headingRad + (offset * Math.PI) / 180, speedMs } };
  let ship: ShipMotionState = { ...start, sails: 'reefed' };
  if (resume) {
    ship = { ...ship, sails: 'furled', rowing: { phase: 'running-out', deployment: 0 } };
    pilot.propulsion = 'manual';
    pilot.resumeAutoSails();
  }
  for (let tick = 0; tick < 60 / FIXED_STEP_SEC; tick++) {
    const cmd = pilot.sailLeg(ship, target, cond, tick * FIXED_STEP_SEC, true);
    if (cmd.unreachable || ship.grounded || ship.scraping) throw new Error('Blocked at tick ' + tick);
    if (tick === 0) expect(cmd).toMatchObject({ rudder: 0, rowing: true });
    if (cmd.rowing && cmd.sails === 'full') throw new Error('Hoisted during the sweep departure');
    ship = stepShip(ship, cmd, cond, FIXED_STEP_SEC);
  }
  expect(ship.rowing?.phase).toBe(speedMs ? 'stowed' : 'rowing');
  expect(Math.hypot(ship.pos.x - target.x, ship.pos.z - target.z)).toBeLessThan(1400);
  expect(ship.pos.z).toBeLessThan(-50);
  expect(ship.sails).toBe(speedMs ? 'full' : 'furled');
});

const torre = settlements.find((port) => port.id === 'torre-grigia')!.berth;
const coaster = HULLS['lateen-coaster']!;
const castOff = { ...start, pos: torre, headingRad: (torre.headingDeg * Math.PI) / 180, sails: 'reefed' as const };
const jetty = {
  bounds: { minX: -3000, maxX: 3000, minZ: -3000, maxZ: 3000 },
  elevationAt: () => -20,
  obstructionAt: (x: number, z: number) =>
    Math.abs(z - torre.z) <= 18 && Math.abs(x - torre.x - 8) <= 2.7 ? 1.65 : -Infinity,
  distanceToLanding: (x: number, z: number) =>
    Math.hypot(Math.max(0, Math.abs(z - torre.z) - 18), Math.max(0, Math.abs(x - torre.x - 8) - 2.7)),
};
const exit = { x: 2111, z: -1515 };

it('keeps the loaded brig clear of the Torre Grigia jetty on the shared La Perla and Secca exit at 150 s', () => {
  // The actual shoal drag matters here. In uniform deep water the turn misses the jetty.
  const { elevation } = createRequire(import.meta.url)('../../../../tools/wildlife/bake-habitats.mjs') as {
    elevation: WorldQuery['elevationAt'];
  };
  const world = { ...jetty, elevationAt: elevation };
  const pilot = new TackPlanner(bestUpwindAngle(base.hull));
  let ship: ShipMotionState = castOff;
  const contacts: number[] = [];
  for (let tick = 0; tick < 30 / FIXED_STEP_SEC; tick++) {
    const now = 150 + tick * FIXED_STEP_SEC;
    const cond = { hull: base.hull, world, loadFraction: 1, ...weatherAt(weatherLegAt(now), now) };
    const cmd = pilot.sailLeg(ship, exit, cond, now, false);
    if (cmd.unreachable) throw new Error('Blocked at ' + now);
    ship = stepShip(ship, cmd, cond, FIXED_STEP_SEC);
    if (ship.grounded || ship.scraping) contacts.push(tick + 1);
  }
  expect(contacts).toEqual([]);
  expect(ship.rowing?.phase).toBe('stowed');
  expect(world.distanceToLanding(ship.pos.x, ship.pos.z)).toBeGreaterThan(base.hull.lengthM / 2);
});

it.each([
  { mark: exit, final: false }, // Shared first stop for La Perla and Secca.
  { mark: settlements.find((port) => port.id === 'velastra')!.harbour, final: true },
])('rows the empty coaster clear of Torre Grigia towards $mark at forecast 360 s', ({ mark, final }) => {
  const pilot = new TackPlanner(bestUpwindAngle(coaster));
  let ship: ShipMotionState = castOff;
  let pulled = false;
  for (let now = 360; now < 390; now += FIXED_STEP_SEC) {
    const cond = { hull: coaster, world: jetty, loadFraction: 0, ...weatherAt(weatherLegAt(now), now) };
    const cmd = pilot.sailLeg(ship, mark, cond, now, final);
    if (cmd.unreachable) throw new Error('Blocked at ' + now);
    ship = stepShip(ship, cmd, cond, FIXED_STEP_SEC);
    if (ship.grounded || ship.scraping) throw new Error('Jetty contact at ' + now);
    pulled ||= !!cmd.rowing;
  }
  expect(pulled).toBe(true);
  expect(ship.rowing?.phase).toBe('stowed');
  expect(jetty.distanceToLanding(ship.pos.x, ship.pos.z)).toBeGreaterThan(coaster.lengthM / 2);
});

it('checks the straight sweep run for obstructions before committing to it', () => {
  const pilot = new TackPlanner(bestUpwindAngle(coaster));
  const world = { ...jetty, elevationAt: (_x: number, z: number) => (Math.abs(z - torre.z + 12) < 2 ? 0 : -20) };
  const cond = { hull: coaster, world, loadFraction: 0, ...weatherAt(weatherLegAt(360), 360) };
  expect(pilot.sailLeg(castOff, exit, cond, 360, false).rowing).not.toBe(true);
});

it('respects manual propulsion during a sweep departure', () => {
  const pilot = new TackPlanner(bestUpwindAngle(coaster));
  const cond = { hull: coaster, world: jetty, loadFraction: 0, ...weatherAt(weatherLegAt(360), 360) };
  expect(pilot.sailLeg(castOff, exit, cond, 360, false).rowing).toBe(true);
  pilot.propulsion = 'manual';
  for (const now of [360 + FIXED_STEP_SEC, 362]) {
    const cmd = pilot.sailLeg(castOff, exit, cond, now, false);
    expect(cmd.rowing).toBeUndefined();
    expect(cmd.sails).toBe('reefed');
  }
});

it('finishes the laden brig turn at La Perla without waiting at rest for the bow to line up', () => {
  // Rounded pose just after furling, 322 s after leaving Torre Grigia at forecast 150 s.
  let ship: ShipMotionState = {
    ...start,
    pos: { x: -218.2, z: -874.092 },
    headingRad: (109.935 * Math.PI) / 180,
    yawRateRadS: -0.135,
    speedMs: 1.773,
    sails: 'furled',
  };
  const pilot = new TackPlanner(bestUpwindAngle(base.hull), true);
  let pulls = 0;
  for (let now = 472; now < 542; now += FIXED_STEP_SEC) {
    const cond = { ...base, loadFraction: 1, ...weatherAt(weatherLegAt(now), now) };
    const cmd = pilot.sailLeg(ship, { x: -175, z: -835 }, cond, now, true);
    if (cmd.unreachable || cmd.sails !== 'furled') throw new Error('Lost approach at ' + now);
    if (cmd.rowing && !sweepsOrdered(ship.rowing)) pulls++;
    if (cmd.arrived) {
      expect(pulls).toBe(1);
      expect(cmd.distanceM).toBeLessThan(5);
      expect(ship.speedMs).toBeLessThanOrEqual(0.05);
      expect(ship.rowing?.phase).toBe('stowed');
      return;
    }
    ship = stepShip(ship, cmd, cond, FIXED_STEP_SEC);
  }
  throw new Error('Missed La Perla at ' + JSON.stringify(ship.pos));
});

it('raises sail again after stopping and carries full sail through intermediate marks', () => {
  const first = sailToStop(base, { x: 1200, z: 0 }, { ...start, sails: 'reefed' });
  expect(first.plans).toEqual(['reefed', 'full', 'reefed', 'furled']);
  const departure = { ...first.ship, sails: activateDestination(first.ship.sails, first.ship) };
  const pilot = new TackPlanner(bestUpwindAngle(base.hull));
  const mark = { x: 1850, z: 0 };
  let ship = departure;
  for (let tick = 0; tick < 60 / FIXED_STEP_SEC; tick++) {
    const cmd = pilot.sailLeg(ship, mark, base, tick * FIXED_STEP_SEC, false);
    if (cmd.arrived) break;
    ship = stepShip(ship, cmd, base, FIXED_STEP_SEC);
  }
  expect(mark.x - ship.pos.x).toBeLessThan(75);
  expect(ship.sails).toBe('full');
  const last = sailToStop(base, { x: 3100, z: 0 }, ship);
  expect(last.plans).toEqual(['full', 'reefed', 'furled']);
  expect(last.distance).toBeLessThan(5);
});

it('reefs in a gale, then waits for sustained clearance before shaking out the reef', () => {
  const pilot = new TackPlanner(bestUpwindAngle(base.hull));
  let ship = start;
  function order(now: number, speedMs: number) {
    const cond = { ...base, wind: { fromRad: 0, speedMs } };
    const cmd = pilot.sailLeg(ship, { x: 2500, z: 0 }, cond, now, true);
    ship = stepShip(ship, cmd, cond, 1);
    return ship.sails;
  }
  expect(order(0, 12.5)).toBe('full');
  expect(order(1, 12.6)).toBe('reefed');
  for (let t = 2; t <= 9; t++) expect(order(t, 11.5)).toBe('reefed');
  expect(order(10, 11)).toBe('reefed');
  expect(order(11, 13)).toBe('reefed');
  for (let t = 12; t < 17; t++) expect(order(t, 11)).toBe('reefed');
  expect(order(17, 11)).toBe('full');
});

it('rows through a sustained calm and hoists in stages when the wind returns on the next leg', () => {
  let pilot = new TackPlanner(bestUpwindAngle(base.hull));
  let ship = start;
  let tick = 0;
  const plans = [ship.sails];
  const run = (speedMs: number, seconds: number) => {
    const cond = { ...base, wind: { fromRad: 0, speedMs } };
    for (let i = 0; i < seconds / FIXED_STEP_SEC; i++) {
      const cmd = pilot.sailLeg(ship, { x: 3000, z: 0 }, cond, tick++ * FIXED_STEP_SEC, false);
      if (cmd.sails !== ship.sails) plans.push(cmd.sails);
      ship = stepShip(ship, cmd, cond, FIXED_STEP_SEC);
    }
  };
  run(0, 3);
  run(8, 8);
  expect(plans).toEqual(['full', 'reefed', 'full']);
  expect(ship.rowing?.phase).toBe('stowed');
  run(0, 15);
  expect(ship.rowing?.phase).toBe('rowing');
  expect(pilot.propulsion).toBe('calm');
  const from = ship.pos.x;
  pilot = new TackPlanner(bestUpwindAngle(base.hull), false, pilot.propulsion);
  run(1.6, 12); // Inside the brig's hysteresis band.
  run(8, 3);
  run(0, 3);
  expect(ship.pos.x).toBeGreaterThan(from + 60);
  expect(ship.sails).toBe('furled');
  run(8, 7);
  expect(ship.sails).toBe('reefed');
  expect(ship.rowing?.phase).toBe('shipping');
  run(8, 6);
  expect(ship.rowing?.phase).toBe('stowed');
  expect(plans).toEqual(['full', 'reefed', 'full', 'reefed', 'furled', 'reefed', 'full']);
});

it('departs, keeps steerage and stops at the last mark with no wind', () => {
  const cond = { ...base, wind: { fromRad: 0, speedMs: 0 } };
  const result = sailToStop(cond, { x: 0, z: 900 }, { ...start, sails: 'reefed' });
  expect(result.plans).toEqual(['reefed', 'furled']);
  expect(result.distance).toBeLessThan(5);
  expect(result.ship.rowing?.phase).toBe('stowed');
});

it('holds a manual sail order on the active leg, leaving the final stop to the pilot', () => {
  const pilot = new TackPlanner(bestUpwindAngle(base.hull));
  pilot.propulsion = 'manual';
  const mark = { x: 1800, z: 0 };
  const reefed = { ...start, sails: 'reefed' as const };
  for (let t = 0; t <= 15; t++) expect(pilot.sailLeg(reefed, mark, base, t, true).sails).toBe('reefed');
  const gale = { ...base, wind: { fromRad: 0, speedMs: 16 } };
  expect(pilot.sailLeg(start, mark, gale, 16, true).sails).toBe('full');
  const coasting = { ...start, speedMs: 4, pos: { x: 1750, z: 0 } };
  expect(pilot.sailLeg(coasting, mark, base, 17, true).sails).toBe('furled');
  expect(pilot.manualSails).toBe(false);
  pilot.resumeAutoSails();
  expect(pilot.sailLeg(coasting, mark, base, 18, true).sails).toBe('furled');
});

it('rechecks sail and clearance after a manual order without counting the override towards a hoist', () => {
  const pilot = new TackPlanner(bestUpwindAngle(base.hull));
  const mark = { x: 1800, z: 0 };
  const reefed = { ...start, sails: 'reefed' as const };
  pilot.sailLeg(reefed, mark, base, 0, true);
  pilot.propulsion = 'manual';
  const boat: ShipMotionState = { ...start, sails: 'furled', rowing: { phase: 'rowing', deployment: 1 } };
  expect(pilot.sailLeg(boat, mark, base, 10, true).sails).toBe('furled');
  pilot.resumeAutoSails();
  expect(pilot.sailLeg(boat, mark, base, 10.1, true)).toMatchObject({ sails: 'reefed', rowing: false });
  expect(pilot.sailLeg(reefed, mark, base, 14, true).sails).toBe('reefed');
  expect(pilot.sailLeg(reefed, mark, base, 16, true).sails).toBe('full');
});

it('takes over from the captain in a gale, in a calm and near a stop', () => {
  const mark = { x: 1800, z: 0 };
  const pilot = new TackPlanner(bestUpwindAngle(base.hull));
  const resume = (ship: ShipMotionState, speedMs: number) => {
    pilot.propulsion = 'manual';
    pilot.resumeAutoSails();
    return pilot.sailLeg(ship, mark, { ...base, wind: { fromRad: 0, speedMs } }, 1, true);
  };
  expect(resume(start, 15).sails).toBe('reefed');
  expect(resume({ ...start, sails: 'furled', rowing: { phase: 'rowing', deployment: 1 } }, 0)).toMatchObject({
    sails: 'furled',
    rowing: true,
  });
  expect(resume({ ...start, pos: { x: 1700, z: 0 } }, 8).sails).toBe('reefed');
  expect(resume({ ...start, speedMs: 4, pos: { x: 1770, z: 0 } }, 8).sails).toBe('furled');
});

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
  expect(result.plans).toEqual(['furled']);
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
