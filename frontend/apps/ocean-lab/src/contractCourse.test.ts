import { createRequire } from 'node:module';
import { expect, it } from 'vitest';
import type { ShipMotionState, Vec2, WorldQuery } from '@aos/contracts';
import { FIXED_STEP_SEC, HULLS, shallowest, stepShip } from '@aos/sailing-model';
import { contracts, dailyFishingGrounds, patrol } from '@aos/trade-lab';
import manifest from '@shared/data/world/lab-region/manifest.json';
import areas from '@shared/data/economy/fishing-areas.json';
import { settlements } from '@shared/data/economy/settlements.json';
import { bestUpwindAngle, TackPlanner } from './autopilot';
import { contractCourse } from './contractCourse';
import { MAX_ROUTE_STOPS, routeDistance, routeWarningLegs, startRoute } from './route';
import { labRegionalDay } from './trade';
import { weatherAt, weatherLegAt } from './weatherCycle';

// Use the same signed terrain tiles and triangle interpolation as the economy placement survey.
const { elevation } = createRequire(import.meta.url)('../../../../tools/wildlife/bake-habitats.mjs') as {
  elevation: WorldQuery['elevationAt'];
};
const velastra = settlements.find((s) => s.id === 'velastra')!;
const torre = settlements.find((s) => s.id === 'torre-grigia')!;
const spawn = manifest.spawn.pos;
const world: WorldQuery = {
  bounds: manifest.bounds,
  elevationAt: elevation,
  // Cross-jetties, including the 5.3 m gap to the centre of each moored ship.
  obstructionAt: (x, z) =>
    (Math.abs(x - velastra.berth.x) <= 18 && Math.abs(z - velastra.berth.z - 8) <= 2.7) ||
    (Math.abs(z - torre.berth.z) <= 18 && Math.abs(x - torre.berth.x - 8) <= 2.7)
      ? 1.65
      : -Infinity,
};
const brig = HULLS['hero-merchant']!;
const course = (from: Vec2, pos: Vec2, port?: string) => contractCourse(world, brig, from, { pos, name: 'test' }, port);
const forecastWind = (seconds: number) => weatherAt(weatherLegAt(seconds), seconds).wind.fromRad;
const sse = (7 * Math.PI) / 8;

it('gives the pilot room to tack east of the patrol only in the exposed cycling wind sector', () => {
  const bank = { x: 1559, z: -2503 };
  const coaster = HULLS['lateen-coaster']!;
  const plot = (wind?: number, hunt = false) =>
    contractCourse(world, coaster, velastra.berth, { pos: bank, name: 'Banco', hunt }, velastra.id, wind);
  const direct = [{ x: 245, z: 31 }, patrol.velastraExit, bank];
  const via = [...direct.slice(0, 2), { x: 800, z: -800 }, bank];
  expect(plot(forecastWind(900))).toEqual(via);
  expect(plot(sse)).toEqual(via);
  expect(plot()).toEqual(direct); // Held weather.
  expect(plot(sse - 0.001)).toEqual(direct);
  expect(plot(Math.PI)).toEqual(direct);
  expect(plot(forecastWind(827))).toEqual(direct);
  expect(plot(sse, true)).toEqual(direct);
});

it('leaves shorter and more easterly passages alone in the same forecast', () => {
  for (const pos of [
    { x: 1000, z: -1600 },
    { x: 2200, z: -2500 },
  ]) {
    const direct = course(velastra.berth, pos);
    expect(direct?.slice(-2)).toEqual([patrol.velastraExit, pos]);
    expect(contractCourse(world, brig, velastra.berth, { pos, name: 'test' }, velastra.id, sse)).toEqual(direct);
  }
});

it.each([
  { x: 612, z: -492 },
  { x: 1109, z: -2137 },
])('declines the exposed course if a shoal blocks either leg via the eastern mark at %o', (shoal) => {
  const blocked = {
    ...world,
    obstructionAt: (x: number, z: number) => (Math.hypot(x - shoal.x, z - shoal.z) < 15 ? 1 : -Infinity),
  };
  const destination = { pos: { x: 1418, z: -3474 }, name: 'Banco' };
  const plot = (wind?: number) => contractCourse(blocked, brig, velastra.berth, destination, undefined, wind);
  expect(plot()?.slice(-2)).toEqual([patrol.velastraExit, destination.pos]);
  expect(plot(sse)).toBeNull();
});

// The 30 Hz replay took 6.6 s under load. Allow wall-clock headroom while keeping the 1,500 s passage limit.
it('sails the December 26 Banco catch back around the western headland to Torre Grigia', () => {
  const day = labRegionalDay(manifest.regionId, Date.UTC(2026, 11, 26));
  const bank = dailyFishingGrounds(world, day).find((g) => g.id === 'banco-dei-tonni')!.centre;
  expect(bank).toEqual({ x: -3453, z: 3572 });
  const stops = course(bank, torre.harbour)!;
  expect(stops.length).toBeGreaterThan(1);
  expect(stops.at(-1)).toEqual(torre.harbour);

  // Fixed initial breeze. The pilot rounds intermediate marks and has to stop at the anchorage.
  const cond = { world, hull: brig, loadFraction: 0.5, wind: { fromRad: (244 * Math.PI) / 180, speedMs: 6.69 } };
  let ship: ShipMotionState = {
    pos: bank,
    headingRad: 0,
    speedMs: 0,
    yawRateRadS: 0,
    sailFill: 0,
    sails: 'reefed',
    grounded: false,
  };
  let tick = 0;
  let nearest = Infinity;
  for (const stop of stops) {
    const pilot = new TackPlanner(bestUpwindAngle(brig));
    for (;;) {
      if (++tick > 1500 / FIXED_STEP_SEC) throw new Error('Passage timed out');
      const cmd = pilot.sailLeg(ship, stop, cond, tick * FIXED_STEP_SEC, stop === stops.at(-1));
      if (cmd.unreachable || ship.grounded || ship.scraping) throw new Error('Blocked at ' + JSON.stringify(ship.pos));
      if (cmd.arrived) break;
      ship = stepShip(ship, cmd, cond, FIXED_STEP_SEC);
      nearest = Math.min(nearest, routeDistance(ship.pos, patrol.centre));
    }
  }
  expect(nearest).toBeGreaterThan(patrol.radiusM);
  expect(routeDistance(ship.pos, torre.harbour)).toBeLessThan(5);
}, 15_000);

it.each(areas.areas)('finds deep courses to and from every $groundId bank', ({ banks }) => {
  for (const pos of banks.flat()) {
    for (const [from, to, port] of [
      [spawn, pos, undefined],
      [velastra.berth, pos, velastra.id],
      [torre.berth, pos, torre.id],
      [pos, torre.harbour, undefined],
      [pos, velastra.harbour, undefined],
    ] as const) {
      const stops = course(from, to, port);
      expect(stops?.at(-1), JSON.stringify({ from, to })).toEqual(to);
      expect(stops!.length).toBeLessThanOrEqual(MAX_ROUTE_STOPS);
      const warnings = routeWarningLegs(
        startRoute(from, stops!),
        brig.beamM / 2,
        (p, heading) =>
          routeDistance(p, patrol.centre) >= patrol.radiusM + 85 &&
          shallowest(world, brig, p, heading).depth >= brig.draftLoadedM + 0.25,
      );
      expect(warnings).toEqual([]);
    }
  }
});

it('keeps the rescue fairways and deliberately takes only the warrant to the patrol', () => {
  const [perla, vento, cicala] = contracts.rescue.sites;
  expect(course(spawn, cicala!.pos)).toEqual([{ x: 100, z: -850 }, cicala!.pos]);
  expect(course(torre.berth, perla!.pos, torre.id)).toContainEqual({ x: 900, z: -550 });
  expect(course(perla!.pos, torre.harbour)).toEqual([{ x: 900, z: -550 }, torre.harbour]);
  expect(course(velastra.berth, vento!.pos, velastra.id)).toContainEqual(patrol.velastraExit);
  expect(course(velastra.berth, vento!.pos)).toEqual(course(velastra.berth, vento!.pos, velastra.id));
  expect(course(spawn, patrol.centre)).toBeNull();
  const hunt = contractCourse(
    world,
    brig,
    velastra.berth,
    { name: 'Patrol', pos: patrol.centre, hunt: true },
    velastra.id,
  );
  expect(hunt?.slice(-2)).toEqual([patrol.velastraExit, patrol.centre]);
  expect(course(patrol.centre, velastra.harbour)).toEqual([velastra.harbour]);
});

it('refuses unsafe destinations, blocked exits and impossible crossings with bounded work', () => {
  expect(course(spawn, velastra.pos)).toBeNull();
  expect(course(spawn, { x: manifest.bounds.maxX - 1, z: 0 })).toBeNull();
  expect(course(spawn, spawn)).toBeNull();
  const destination = { name: 'Torre Grigia', pos: torre.harbour };
  const pier = {
    ...world,
    obstructionAt: (x: number, z: number) => (Math.abs(x - 185) < 3 && Math.abs(z - 37) < 10 ? 2 : -Infinity),
  };
  expect(contractCourse(pier, brig, velastra.berth, destination, velastra.id)).toBeNull();
  let calls = 0;
  const wall = {
    ...world,
    elevationAt: (x: number) => {
      calls++;
      return Math.abs(x - 1200) < 20 ? -3 : -40;
    },
  };
  expect(contractCourse(wall, brig, spawn, destination)).toBeNull();
  expect(calls).toBeLessThan(160000);
});

it('checks the laden hull off the centreline even between the coarse samples', () => {
  const from = { x: -800, z: -1200 };
  const destination = { name: 'test', pos: { x: -400, z: -1200 } };
  const shoal = {
    ...world,
    bounds: { minX: -900, maxX: -300, minZ: -1300, maxZ: -1100 },
    elevationAt: (x: number, z: number) => (Math.abs(x + 600) < 3 && z > -1197 ? -3 : -30),
  };
  expect(contractCourse(shoal, brig, from, destination)).toBeNull();
  expect(contractCourse(shoal, HULLS['lateen-coaster']!, from, destination)).toEqual([destination.pos]);
});
