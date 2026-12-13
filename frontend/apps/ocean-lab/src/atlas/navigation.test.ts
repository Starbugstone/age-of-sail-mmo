import { HULLS, stepShip, FIXED_STEP_SEC } from '@aos/sailing-model';
import type { ShipMotionState } from '@aos/contracts';
import { TackPlanner, bestUpwindAngle } from '../autopilot';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { it, expect } from 'vitest';
import { Coast, ports, spawn } from './geography';
import { Fairways, clearance, editCourse, timeout, unreachable } from './navigation';
const unpack = (path: string) => {
  const raw = gunzipSync(readFileSync(new URL(path, import.meta.url)));
  return new Int32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
};
const sea = new Coast(unpack('../../../../../shared/data/world/mediterranean/shore.bin'));
const lanes = new Fairways(unpack('../../../../../shared/data/world/mediterranean/lanes.bin'));
const port = (name: string) => ports.find(({ town }) => town.name.startsWith(name))!.town.approach;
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
