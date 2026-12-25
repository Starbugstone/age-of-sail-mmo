import { expect, it } from 'vitest';
import {
  headingToVector,
  type RegionalWeatherSnapshot,
  type ShipMotionState,
  type Vec2,
  type WorldQuery,
} from '@aos/contracts';
import {
  currentDraft,
  HULLS,
  effectiveWind,
  FIXED_STEP_SEC,
  passageTarget,
  polarFactor,
  stepShip,
} from '@aos/sailing-model';
import { arrivalRadiusM, bestUpwindAngle, MAX_TACK_SEC, MIN_TACK_SEC, TackPlanner } from './autopilot';
import voyage from '@shared/data/sailing/voyage.json';
import { handsOf, emptyCompany, workedHull } from './atlas/company/companyRules';

const hull = HULLS['hero-merchant']!;
const angle = bestUpwindAngle(hull);
// Real wind that the sails feel as 12 m/s (sailingWindMs), the strong breeze these trials were tuned in.
const wind = {
  fromRad: 0,
  speedMs: (12 - voyage.sailingWindFloorMs) / (1 - voyage.sailingWindFloorMs / voyage.sailingWindFullMs),
};
const snapshot: RegionalWeatherSnapshot = {
  wind,
  seaState: 'rough',
  regionId: 'trials',
  revision: 1,
  effectiveAtMs: 0,
  waveSeed: 1,
};
const base = { hull, wind, seaState: 'rough' as const, loadFraction: 0.5 };
const start = (headingRad: number): ShipMotionState => ({
  pos: { x: 0, z: 0 },
  headingRad,
  speedMs: 0,
  yawRateRadS: 0,
  sailFill: 0,
  sails: 'full',
  grounded: false,
});
const bounds = { minX: -10000, maxX: 10000, minZ: -10000, maxZ: 10000 };
const length = 3000;

function passage(bearing: number, seed: number | null, distance = length, vessel = hull) {
  const planner = new TackPlanner(bestUpwindAngle(vessel));
  const direction = headingToVector(bearing);
  const goal = { x: distance * direction.x, z: distance * direction.z };
  let ship = start(Math.max(angle, bearing));
  let lastTack = 0;
  let previousSide = 0;
  let changes = 0;
  const revision = { ...snapshot, waveSeed: seed ?? 0 };
  for (let tick = 0; tick < 200000; tick++) {
    const now = tick * FIXED_STEP_SEC;
    const cond = { ...base, hull: vessel, wind: seed === null ? wind : effectiveWind(revision, now) };
    const cmd = planner.steer(ship, goal, cond, now);
    if (cmd.arrived) return { now, changes };
    if (previousSide && cmd.tack && cmd.tack !== previousSide) {
      expect(now - lastTack).toBeGreaterThanOrEqual(MIN_TACK_SEC);
      lastTack = now;
      changes++;
    }
    previousSide = cmd.tack;
    ship = stepShip(ship, { rudder: cmd.rudder, sails: 'full' }, cond, FIXED_STEP_SEC);
  }
  throw new Error('missed waypoint');
}

it('alternates on a long upwind passage without short clear-water tacks', () => {
  expect(passage(0, 19, 6000).changes).toBeGreaterThan(1);
});

it.each([1, 19, 710])('preserves passage time on a fixed reaching route, seed %i', (seed) => {
  const bearing = (2 * Math.PI) / 3;
  const steady = passage(bearing, null).now;
  const gusted = passage(bearing, seed).now;
  console.info('passage', seed, steady, gusted, 100 * (gusted / steady - 1));
  expect(Math.abs(gusted / steady - 1)).toBeLessThanOrEqual(0.03);
});

// An optimistic greedy VMG oracle. It knows each second's exact gust, can instantly select
// either sail plan and any heading towards the waypoint, with the same arrival circle.
// It starts at rest like the pilot and gains way through the same hull model; turns are free.
function oracleSeconds(bearing: number, seed: number, hull: typeof base.hull): number {
  const revision = { ...snapshot, waveSeed: seed };
  const goal = { x: length * Math.sin(bearing), z: length * Math.cos(bearing) };
  const courses = Array.from({ length: 1801 }, (_, i) => {
    const a = (i * Math.PI) / 1800;
    return { angle: a, polar: polarFactor(hull, a), dx: Math.sin(a), dz: Math.cos(a) };
  });
  let ship = start(Math.max(bestUpwindAngle(hull), bearing));
  for (let t = 0; t < 4000; t++) {
    const cond = { ...base, hull, wind: effectiveWind(revision, t + 0.5) };
    const dx = goal.x - ship.pos.x;
    const dz = goal.z - ship.pos.z;
    // The polar is symmetric. Of ±a, the heading towards the waypoint has the larger projection.
    const side = dx < 0 ? -1 : 1;
    let best = 0;
    let chosen = courses[0]!;
    let sails: 'full' | 'reefed' = 'full';
    for (const c of courses) {
      for (const plan of ['full', 'reefed'] as const) {
        const vmg = (Math.abs(dx) * c.dx + dz * c.dz) * passageTarget(cond, plan, c.polar);
        if (vmg > best) {
          best = vmg;
          chosen = c;
          sails = plan;
        }
      }
    }
    ship = { ...ship, headingRad: side * chosen.angle };
    for (let i = 0; i < 30; i++) {
      const now = t + i * FIXED_STEP_SEC;
      ship = stepShip(ship, { sails, rudder: 0 }, { ...cond, wind: effectiveWind(revision, now) }, FIXED_STEP_SEC);
      if (Math.hypot(goal.x - ship.pos.x, goal.z - ship.pos.z) < arrivalRadiusM(hull, ship.speedMs))
        return now + FIXED_STEP_SEC;
    }
  }
  throw new Error('oracle missed waypoint');
}

const crewed = (...traits: string[]) =>
  workedHull(
    hull,
    handsOf(
      {
        ...emptyCompany,
        crew: ['pilot', 'boatswain'],
        xp: { pilot: 1200, boatswain: 1200 },
        forks: { pilot: 0, boatswain: 0 },
        traits,
      },
      500,
    ),
  );
const officers = crewed();
const master = crewed('wind-reader', 'cut-and-run');
it.each([
  [0, 'nobody aboard', hull],
  [120, 'nobody aboard', hull],
  [0, 'the best pilot and boatswain', officers],
  [0, 'both and a captain who reads the wind', master],
  [0, 'both and a captain with light canvas', crewed('light-canvas', 'cut-and-run')],
])(
  'limits the attentive VMG advantage on a %i degree route with %s',
  (degrees, _, hull) => {
    const bearing = (degrees * Math.PI) / 180;
    const auto = passage(bearing, 19, length, hull).now;
    const oracle = oracleSeconds(bearing, 19, hull);
    console.info('oracle', degrees, auto, oracle, 100 * (1 - oracle / auto));
    expect(1 - oracle / auto).toBeLessThanOrEqual(0.03);
    // A full passage plus a brute-force oracle: about 4 s alone, past the 5 s default under parallel load.
  },
  30_000,
);

it.each([
  ['the best pilot and boatswain', officers, 0.09],
  ['both and a captain who reads the wind', master, 0.1],
])(
  'gains no more than a few percent from %s',
  (_, crew, most) => {
    const gain = (bearing: number) => 1 - passage(bearing, 19, length, crew).now / passage(bearing, 19).now;
    expect(gain(0)).toBeGreaterThan(0.03);
    expect(gain(0)).toBeLessThan(most);
    expect(Math.abs(gain((2 * Math.PI) / 3))).toBeLessThan(0.02);
  },
  30_000,
);

it('tacks before the dwell when its turning footprint approaches a shoal', () => {
  const world: WorldQuery = { bounds, elevationAt: (x) => (x > 86 ? -1 : -40) };
  const cond = { ...base, world };
  const planner = new TackPlanner(angle);
  let ship = { ...start(angle), speedMs: 3 };
  let switched: number | null = null;
  for (let i = 0; i < 1800; i++) {
    const now = i * FIXED_STEP_SEC;
    const cmd = planner.steer(ship, { x: 0, z: 1500 }, cond, now);
    expect(cmd.unreachable).toBe(false);
    if (cmd.tack === -1 && switched === null) switched = now;
    ship = stepShip(ship, { sails: 'full', rudder: cmd.rudder }, cond, FIXED_STEP_SEC);
    if (ship.grounded || ship.scraping) throw new Error('missed shoal');
  }
  expect(switched).not.toBeNull();
  expect(switched!).toBeLessThan(MIN_TACK_SEC);
});

it('takes the clear board in coastal water and keeps sail through the turn', () => {
  const world: WorldQuery = { bounds, signedDistance: (x) => x - 165, elevationAt: (x) => (x > 165 ? 0 : -40) };
  const cond = { ...base, world };
  const pilot = new TackPlanner(angle);
  let ship = { ...start(angle), speedMs: 3 };
  for (let tick = 0; tick < 10 / FIXED_STEP_SEC; tick++) {
    const cmd = pilot.sailLeg(ship, { x: 0, z: 1500 }, cond, tick * FIXED_STEP_SEC, false);
    if (cmd.unreachable || cmd.tack !== -1 || cmd.rowing || cmd.sails === 'furled')
      throw new Error('Lost the safe tack at tick ' + tick);
    ship = stepShip(ship, cmd, cond, FIXED_STEP_SEC);
  }
  expect(ship.grounded).toBe(false);
});

it('lets the sweeps catch water before hoisting again at a channel boundary', () => {
  const pilot = new TackPlanner(angle);
  const target = { x: 1800, z: 0 };
  let ship = start(Math.PI / 2);
  for (let second = 0; second <= 5; second++) {
    const world: WorldQuery = { bounds, signedDistance: () => (second === 0 ? -94 : -96), elevationAt: () => -40 };
    const cmd = pilot.sailLeg(ship, target, { ...base, world }, second, true);
    if (second < 5) {
      expect(cmd.sails).toBe('furled');
      expect(cmd.rowing).toBe(true);
    } else {
      expect(ship.rowing?.phase).toBe('rowing');
      expect(cmd.sails).toBe('reefed');
    }
    for (let i = 0; i < 1 / FIXED_STEP_SEC; i++) ship = stepShip(ship, cmd, { ...base, world }, FIXED_STEP_SEC);
  }
});

it('keeps steerage on a right-angle departure beyond the opposed-sweep margin', () => {
  const world: WorldQuery = { bounds, signedDistance: () => -150, elevationAt: () => -40 };
  const cond = { ...base, world };
  const pilot = new TackPlanner(angle);
  let ship = start(Math.PI);
  for (let tick = 0; tick < 20 / FIXED_STEP_SEC; tick++) {
    const cmd = pilot.sailLeg(ship, { x: 1800, z: 0 }, cond, tick * FIXED_STEP_SEC, true);
    ship = stepShip(ship, cmd, cond, FIXED_STEP_SEC);
  }
  expect(ship.pos.x).toBeGreaterThan(20);
});

it('ships the oars at the stopping point even during a coastal correction', () => {
  const pilot = new TackPlanner(angle);
  const ship = { ...start(Math.PI / 2), speedMs: 3 };
  const world: WorldQuery = {
    bounds,
    signedDistance: () => -300,
    elevationAt: (x) => (x > 145 && x < 170 ? 0 : -40),
  };
  const correcting = pilot.steer(ship, { x: 350, z: 0 }, { ...base, world }, 0);
  expect(correcting).toMatchObject({ unreachable: false, sails: 'furled', rowing: true });
  const braking = pilot.steerToStop(ship, { x: 65, z: 0 }, { ...base, world }, 0.1);
  expect(pilot.onFinalApproach).toBe(true);
  expect(braking).toMatchObject({ unreachable: false, sails: 'furled', rowing: false });
});

it('judges a shoal at the final stop using the stationary draft while coasting', () => {
  const draft = currentDraft(hull, base.loadFraction);
  const world: WorldQuery = { bounds, signedDistance: () => -100, elevationAt: (x) => (x > 110 ? -draft - 0.32 : -40) };
  const ship = { ...start(Math.PI / 2), speedMs: 5 };
  const pilot = new TackPlanner(angle);
  const cmd = pilot.sailLeg(ship, { x: 130, z: 0 }, { ...base, world }, 0, true);
  expect(pilot.onFinalApproach).toBe(true);
  expect(cmd.unreachable).toBe(false);
  expect(cmd.rowing).toBe(false);
});

it('reports a deep waypoint unreachable when neither turn has room', () => {
  const goal: Vec2 = { x: 0, z: 1500 };
  const world: WorldQuery = {
    bounds,
    elevationAt: () => -40,
    obstructionAt: (_x, z) => (z > 20 && z < 200 ? 0 : -Infinity),
  };
  const planner = new TackPlanner(angle);
  const ship = { ...start(0), speedMs: 4 };
  expect(planner.steer(ship, goal, { ...base, world }, 0).unreachable).toBe(true);
});

it('waits for recovered speed on a layline but bounds an unrecovered tack', () => {
  const goal = { x: 0, z: 1000 };
  const shifted = { ...start(angle), pos: { x: 1550, z: 0 } };
  for (const recover of [false, true]) {
    const planner = new TackPlanner(angle);
    expect(planner.steer(start(angle), goal, base, 0).tack).toBe(1);
    expect(planner.steer({ ...shifted, speedMs: 4 }, goal, base, MIN_TACK_SEC - 1).tack).toBe(1);
    expect(planner.steer(shifted, goal, base, MIN_TACK_SEC + 1).tack).toBe(1);
    if (recover) expect(planner.steer({ ...shifted, speedMs: 4 }, goal, base, MIN_TACK_SEC + 2).tack).toBe(-1);
    else expect(planner.steer(shifted, goal, base, MAX_TACK_SEC).tack).toBe(-1);
  }
});

it('uses a same-side close-hauled escape when both the direct reach and opposite tack meet shoals', () => {
  const world: WorldQuery = {
    bounds,
    elevationAt: (x, z) => ((x > 60 && x < 130 && z < 8) || (z > 42 && x < 42) ? -1 : -40),
  };
  const planner = new TackPlanner(angle);
  const ship = { ...start(Math.PI / 2), speedMs: 3 };
  const cmd = planner.steer(ship, { x: 1200, z: 0 }, { ...base, world }, 0);
  expect(cmd.unreachable).toBe(false);
  expect(cmd.courseRad).toBeCloseTo(angle, 6);
});
