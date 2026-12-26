import { HULLS, stepShip, FIXED_STEP_SEC } from '@aos/sailing-model';
import { turnHelm } from '@aos/ships';
import type { ShipMotionState, Vec2 } from '@aos/contracts';
import { TackPlanner, bestUpwindAngle } from '../autopilot';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { it, expect } from 'vitest';
import samples from '@shared/data/economy/challenge-waters.test.json';
import { allowsChallenge } from './encounters';
import { Coast, distance, ports, spawn } from './geography';
import { clearingOrder, escapeCourse, roomToSail } from './recovery';
import { Fairways, clearance, clearDeparture, editCourse, shallow, timeout, unreachable } from './navigation';
const unpack = (path: string) => {
  const raw = gunzipSync(readFileSync(new URL(path, import.meta.url)));
  return new Int32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
};
const sea = new Coast(unpack('../../../../../shared/data/world/mediterranean/shore.bin'));
it.each(samples)('agrees with server challenge waters at $name', (point) => {
  expect(allowsChallenge(point, sea)).toBe(point.allows);
});

const lanes = new Fairways(unpack('../../../../../shared/data/world/mediterranean/lanes.bin'));
const port = (name: string) => ports.find(({ town }) => town.name.startsWith(name))!.town.approach;

it('lets a ship already in the Sète margin plot out, without treating that margin as a destination', () => {
  const narrow = { x: -991053.206, z: 601098.969 };
  const clear = { x: -991014, z: 601007 };
  expect(-sea.signedDistance(narrow.x, narrow.z)).toBeCloseTo(24.15, 1);
  expect(lanes.plan(sea, narrow, clear)).toEqual({ stops: [clear] });
  expect(lanes.plan(sea, clear, narrow)).toEqual({ error: shallow });
  const back = lanes.plan(sea, narrow, port('Sète'));
  if ('error' in back) throw new Error(back.error);
  expect(back.stops.at(-1)).toEqual(port('Sète'));
  for (const [i, stop] of back.stops.entries()) {
    expect(sea.clearLeg(back.stops[i - 1] ?? narrow, stop, i ? clearance : 24)).toBe(true);
    expect(-sea.signedDistance(stop.x, stop.z)).toBeGreaterThan(clearance);
  }
});

it('keeps the correct side of the bank as a turning hull crosses a narrow strip and a cell boundary', () => {
  const island = new Coast(Int32Array.from([5, -1, 500, 2, 0, 0, 20, -2, 0, 0, -20]));
  for (const x of [-530, -29, -1.01, -0.999, 0.1, 1.01, 1.1, 530, 0, -800]) {
    for (const z of [480, 499.99, 500.1, 511.9, 512.1, 519.9, 520.01, 765]) {
      expect(island.signedDistance(x, z) > 0).toBe(island.onLand(x, z));
    }
  }
});

it.each([
  ['Marghera', 'Venice', 90],
  ['Sète', "Le Cap d'Agde", 315],
] as const)(
  'works the loaded brig out of %s and back under automatic propulsion',
  (name, other, windDeg) => {
    const home = ports.find(({ town }) => town.name === name)!;
    const plan = lanes.plan(sea, home.town.approach, port(other));
    if ('error' in plan) throw new Error(plan.error);
    const local = plan.stops.filter((stop) => distance(stop, home.town.approach) < 1200);
    expect(local.length).toBeGreaterThanOrEqual(2);
    const hull = HULLS['hero-merchant']!;
    const cond = { world: sea, hull, loadFraction: 1, wind: { fromRad: (windDeg * Math.PI) / 180, speedMs: 6.5 } };
    let ship: ShipMotionState = {
      pos: home.town.approach,
      headingRad: home.headingRad,
      speedMs: 0,
      yawRateRadS: 0,
      sailFill: 0,
      sails: 'furled',
      grounded: false,
    };
    let tick = 0;
    let rowed = false;
    const sail = (stops: Vec2[]) => {
      for (const stop of stops) {
        const pilot = new TackPlanner(bestUpwindAngle(hull));
        for (;;) {
          const now = ++tick * FIXED_STEP_SEC;
          const cmd = pilot.sailLeg(ship, stop, cond, now, stop === stops.at(-1));
          if (
            now > 1300 ||
            cmd.unreachable ||
            ship.grounded ||
            ship.scraping ||
            sea.signedDistance(ship.pos.x, ship.pos.z) > -20
          )
            throw new Error('Blocked at ' + JSON.stringify({ now, ship, stop }));
          rowed ||= !!cmd.rowing;
          if (cmd.arrived) break;
          ship = stepShip(ship, cmd, cond, FIXED_STEP_SEC);
        }
      }
      expect(distance(ship.pos, stops.at(-1)!)).toBeLessThan(5);
      expect(ship.speedMs).toBeLessThanOrEqual(0.05);
      expect(ship.rowing?.phase).toBe('stowed');
    };
    sail(local);
    expect(rowed).toBe(true);
    sail([...local.slice(0, -1).reverse(), home.town.approach]);
  },
  30000,
);
it('rows the brig clear of the Venice quay when the pilot cannot turn her there, then sails her course', () => {
  const berth = { x: -233225, z: 827466 };
  const plan = lanes.plan(sea, berth, port('Chioggia'));
  if ('error' in plan) throw new Error(plan.error);
  const hull = HULLS['hero-merchant']!;
  const cond = { world: sea, hull, loadFraction: 0.01, wind: { fromRad: 0.91, speedMs: 6.5 } };
  let ship: ShipMotionState = {
    pos: berth,
    headingRad: 5.4978,
    speedMs: 0,
    yawRateRadS: 0,
    sailFill: 0,
    sails: 'furled',
    grounded: false,
  };
  const pilot = () => new TackPlanner(bestUpwindAngle(hull));
  const [first, second] = plan.stops as [Vec2, Vec2];
  expect(pilot().sailLeg(ship, first, cond, 0, false).unreachable).toBe(true);
  const { heading } = escapeCourse(sea, berth, ship.headingRad)!;
  let tick = 0;
  while (!roomToSail(sea, berth, ship.pos)) {
    expect(++tick * FIXED_STEP_SEC).toBeLessThan(90);
    const order = clearingOrder(ship, heading);
    ship = stepShip(ship, { ...order, sails: 'furled' }, { ...cond, backOars: !order.rowing }, FIXED_STEP_SEC);
  }
  for (const stop of [first, second]) {
    const mate = pilot();
    for (;;) {
      const now = ++tick * FIXED_STEP_SEC;
      const cmd = mate.sailLeg(ship, stop, cond, now, false);
      expect(now < 900 && !cmd.unreachable && !ship.grounded && !ship.scraping).toBe(true);
      if (cmd.arrived) break;
      ship = stepShip(ship, cmd, cond, FIXED_STEP_SEC);
    }
  }
}, 30000);

it('refuses a course when the moving brig cannot turn clear of the Sète breakwater', () => {
  const pos = { x: -991053.206, z: 601098.969 };
  const stop = { x: -991014, z: 601007 };
  const hull = HULLS['hero-merchant']!;
  const ship: ShipMotionState = {
    pos,
    headingRad: (251.501 * Math.PI) / 180,
    speedMs: 5,
    yawRateRadS: 0,
    sailFill: 1,
    sails: 'full',
    grounded: false,
  };
  const cond = { world: sea, hull, loadFraction: 1, wind: { fromRad: 0, speedMs: 11 }, seaState: 'breeze' as const };
  const pilot = new TackPlanner(bestUpwindAngle(hull));
  expect(pilot.sailLeg(ship, stop, cond, 0, true).unreachable).toBe(true);
});

it('corrects the loaded brig under sweeps on the plotted Barcelona to Valencia approach', () => {
  const plan = lanes.plan(sea, port('Barcelona'), port('Valencia'));
  if ('error' in plan) throw new Error(plan.error);
  // Begin 900 m before the bend with way on, heading into a headwind.
  const [from, bend, next] = plan.stops.slice(8, 11) as [Vec2, Vec2, Vec2];
  const headingRad = Math.atan2(bend.x - from.x, bend.z - from.z);
  const hull = HULLS['hero-merchant']!;
  const cond = {
    world: sea,
    hull,
    loadFraction: 1,
    wind: { fromRad: headingRad + 0.12, speedMs: 11 },
    seaState: 'breeze' as const,
  };
  let ship: ShipMotionState = {
    pos: { x: bend.x - 900 * Math.sin(headingRad), z: bend.z - 900 * Math.cos(headingRad) },
    headingRad,
    speedMs: 5,
    yawRateRadS: 0,
    sailFill: 1,
    sails: 'full',
    grounded: false,
  };
  let adjusted = false;
  let rudder = 0;
  let tick = 0;
  for (const stop of [bend, next]) {
    const pilot = new TackPlanner(bestUpwindAngle(hull));
    for (;;) {
      const now = ++tick * FIXED_STEP_SEC;
      const cmd = pilot.sailLeg(ship, stop, cond, now, stop === next);
      if (cmd.unreachable || ship.scraping || ship.grounded || now > 600)
        throw new Error('Pilot failed at ' + JSON.stringify({ now, ship, stop }));
      if (cmd.arrived) break;
      adjusted ||= cmd.rowing === true && cmd.sails === 'furled' && Math.abs(cmd.bearingRad - cmd.courseRad) > 0.1;
      rudder = turnHelm(rudder, cmd.rudder, FIXED_STEP_SEC);
      ship = stepShip(ship, { ...cmd, rudder }, cond, FIXED_STEP_SEC);
    }
  }
  expect(adjusted).toBe(true);
  expect(distance(ship.pos, next)).toBeLessThan(5);
  expect(ship.speedMs).toBeLessThanOrEqual(0.05);
}, 30000);

it.runIf(process.env.REPLAY_LAGOON === '1')(
  'sails the plotted lagoon exit under the starting breeze',
  () => {
    const plan = lanes.plan(sea, spawn.pos, port('Trieste'));
    if ('error' in plan) throw new Error(plan.error);
    const hull = HULLS['hero-merchant']!;
    const cond = {
      world: sea,
      hull,
      loadFraction: 0,
      wind: { fromRad: spawn.headingRad + 1.7, speedMs: 6.5 },
      seaState: 'breeze' as const,
    };
    let ship: ShipMotionState = { ...spawn, speedMs: 0, yawRateRadS: 0, sailFill: 0, sails: 'furled', grounded: false };
    let tick = 0;
    let min = Infinity;
    for (const stop of plan.stops) {
      const pilot = new TackPlanner(bestUpwindAngle(hull));
      for (;;) {
        if (++tick > 1800 / FIXED_STEP_SEC) throw new Error('Passage timed out');
        const cmd = pilot.sailLeg(ship, stop, cond, tick * FIXED_STEP_SEC, false);
        if (cmd.unreachable || ship.grounded || ship.scraping)
          throw new Error('Blocked at ' + JSON.stringify({ ship, stop, min, tick }));
        if (cmd.arrived) {
          console.log(tick, ship.pos, min);
          break;
        }
        ship = stepShip(ship, cmd, cond, FIXED_STEP_SEC);
        if (tick % 10 === 0) min = Math.min(min, -sea.signedDistance(ship.pos.x, ship.pos.z));
        if (ship.pos.x > -225500) {
          console.log(tick, ship.pos, min);
          expect(min).toBeGreaterThan(30);
          return;
        }
      }
    }
    throw new Error('Did not leave the lagoon');
  },
  180000,
);
const lagoon = { x: spawn.pos.x + 942, z: spawn.pos.z - 825 };

it('keeps clear local orders direct, flags dry and out-of-bounds targets and stops on deadline', () => {
  expect(lanes.plan(sea, spawn.pos, lagoon)).toEqual({ stops: [lagoon] });
  expect(lanes.plan(sea, spawn.pos, ports[0]!.town.landing)).toHaveProperty('error', expect.stringMatching(/on land/));
  expect(lanes.plan(sea, spawn.pos, { x: NaN, z: 0 })).toHaveProperty('error', expect.stringMatching(/Outside/));
  expect(lanes.plan(sea, spawn.pos, port('Trieste'), () => true)).toEqual({ error: timeout });
});

it('checks interior crossings, tangency, parallel legs and a zero-length mark', () => {
  // A 2 m wide island across the boundary between two latitude bands.
  const coast = new Coast(Int32Array.from([5, -1, 500, 2, 0, 0, 20, -2, 0, 0, -20]));
  const a = { x: -400, z: 510 },
    b = { x: 400, z: 510 };
  expect(coast.clearLeg(a, b, 1)).toBe(false);
  expect(coast.clearLeg(b, a, 1)).toBe(false);
  const insideMargin = { x: -25, z: 510 };
  expect(clearDeparture(coast, insideMargin, a)).toBe(true);
  expect(clearDeparture(coast, insideMargin, b)).toBe(false);
  expect(coast.clearLeg({ ...a, z: 551 }, { ...b, z: 551 }, 31)).toBe(false);
  expect(coast.clearLeg({ ...a, z: 552 }, { ...b, z: 552 }, 31)).toBe(true);
  expect(coast.clearLeg(a, a, 31)).toBe(true);
  expect(coast.clearLeg({ x: 0, z: 512 }, { x: 0, z: 512 }, 31)).toBe(false);
});

it('revalidates both sides of a dragged stop and refuses to cut through an island on removal', () => {
  const coast = new Coast(Int32Array.from([5, -50, -50, 100, 0, 0, 100, -100, 0, 0, -100]));
  const a = { x: -300, z: 0 },
    b = { x: 300, z: 0 },
    bend = { x: 0, z: 160 },
    change = { x: -50, z: 220 };
  expect(editCourse(coast, a, [bend, b], 0, change)).toEqual({ stops: [change, b] });
  expect(editCourse(coast, a, [bend, b], 0, null)).toHaveProperty('error');
  expect(editCourse(coast, a, [bend, b], 0, { x: -200, z: 0 })).toHaveProperty('error');
  expect(editCourse(coast, a, [bend, b], 0, { x: 200, z: 0 })).toHaveProperty('error');
  expect(editCourse(coast, a, [bend, b], 1, null)).toHaveProperty('error');
  expect(editCourse(coast, a, [bend, change, b], 0, null)).toEqual({ stops: [change, b] });
});

it('connects each accessible port and refuses to send the brig through the narrow Mar Menor entrance', () => {
  const isolated = ports.filter(({ town }) => !lanes.connections(sea, town.approach).length);
  expect(isolated.map((p) => p.town.name).sort()).toEqual(['Los Alcázares', 'Los Nietos', 'Santiago de la Ribera']);
  for (const p of isolated) expect(lanes.plan(sea, spawn.pos, p.town.approach)).toEqual({ error: unreachable });
}, 15000);

const crossings = [
  ['Venice', 'Trieste'],
  ['Gibraltar', 'Beirut'],
  ['Marseille', 'Athens'],
  ['Venice', 'Kotor'],
  ['Istanbul', 'Venice'],
  ['Valencia', 'Marseille'],
  ['Rhar el Melah', 'Istanbul'],
] as const;
it.each(crossings)(
  'plots a repeatable, clear passage from %s to %s',
  (a, b) => {
    const from = port(a),
      to = port(b);
    const plan = lanes.plan(sea, from, to);
    if ('error' in plan) throw new Error(plan.error);
    expect(plan.stops.length).toBeGreaterThan(1);
    expect(plan.stops.at(-1)).toEqual(to);
    expect(lanes.plan(sea, from, to)).toEqual(plan);
    for (const [i, p] of plan.stops.entries()) expect(sea.clearLeg(plan.stops[i - 1] ?? from, p, clearance)).toBe(true);
  },
  15000,
);

it.runIf(process.env.PROFILE_COURSES === '1')(
  'profiles warm passage planning on the full chart',
  () => {
    for (const [a, b] of crossings) {
      const from = port(a),
        to = port(b);
      const times = [];
      for (let i = 0; i < 11; i++) {
        const start = performance.now();
        const plan = lanes.plan(sea, from, to);
        times.push(performance.now() - start);
        if ('error' in plan) throw new Error(plan.error);
      }
      times.sort((a, b) => a - b);
      console.log(a, b, times[5]!.toFixed(1), times.at(-1)!.toFixed(1));
    }
  },
  120000,
);
