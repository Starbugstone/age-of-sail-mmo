import { expect, it } from 'vitest';
import {
  headingToVector,
  type RegionalWeatherSnapshot,
  type ShipMotionState,
  type Vec2,
  type WorldQuery,
} from '@aos/contracts';
import { HULLS, effectiveWind, FIXED_STEP_SEC, passageTarget, polarFactor, stepShip } from '@aos/sailing-model';
import { ARRIVAL_RADIUS_M, bestUpwindAngle, MIN_TACK_SEC, TackPlanner } from './autopilot';
import { windCues } from './windCues';

const hull = HULLS['hero-merchant']!;
const angle = bestUpwindAngle(hull);
const wind = { fromRad: 0, speedMs: 12 };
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

function passage(bearing: number, seed: number | null, distance = length) {
  const planner = new TackPlanner(angle);
  const direction = headingToVector(bearing);
  const goal = { x: distance * direction.x, z: distance * direction.z };
  let ship = start(Math.max(angle, bearing));
  let lastTack = 0;
  let previousSide = 0;
  let changes = 0;
  const revision = { ...snapshot, waveSeed: seed ?? 0 };
  for (let tick = 0; tick < 200000; tick++) {
    const now = tick * FIXED_STEP_SEC;
    const cond = { ...base, wind: seed === null ? wind : effectiveWind(revision, now) };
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
function oracleSeconds(bearing: number, seed: number): number {
  const revision = { ...snapshot, waveSeed: seed };
  const goal = { x: length * Math.sin(bearing), z: length * Math.cos(bearing) };
  const courses = Array.from({ length: 1801 }, (_, i) => {
    const a = (i * Math.PI) / 1800;
    return { angle: a, polar: polarFactor(hull, a), dx: Math.sin(a), dz: Math.cos(a) };
  });
  let ship = start(Math.max(angle, bearing));
  for (let t = 0; t < 4000; t++) {
    const cond = { ...base, wind: effectiveWind(revision, t + 0.5) };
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
      if (Math.hypot(goal.x - ship.pos.x, goal.z - ship.pos.z) < ARRIVAL_RADIUS_M) return now + FIXED_STEP_SEC;
    }
  }
  throw new Error('oracle missed waypoint');
}

it.each([0, 120])(
  'limits the attentive VMG advantage on a %i degree route',
  (degrees) => {
    const bearing = (degrees * Math.PI) / 180;
    const auto = passage(bearing, 19).now;
    const oracle = oracleSeconds(bearing, 19);
    console.info('oracle', degrees, auto, oracle, 100 * (1 - oracle / auto));
    expect(1 - oracle / auto).toBeLessThanOrEqual(0.03);
    // A full passage plus a brute-force oracle: about 4 s alone, past the 5 s default under parallel load.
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

it('keeps gale, irons and luffing cues stable across a gust ramp and small threshold reversals', () => {
  const edge = (36 * Math.PI) / 180;
  let cues = { gale: false, irons: false, luffing: false };
  for (const v of [12, 12.5, 12.6, 12.4, 12.1, 11.5, 11.4]) {
    cues = windCues(cues, v, edge, edge, 0, 'full');
    expect(cues.irons).toBe(true);
    expect(cues.gale).toBe(v === 12.6 || (v >= 11.5 && v < 12.5 && v !== 12));
  }
  expect(windCues(cues, 12, edge + 0.01, edge, 0, 'full').irons).toBe(true);
  for (const fill of [0.15, 0.17, 0.21, 0.17, 0.27]) {
    cues = windCues(cues, 12, edge + 0.08, edge, fill, 'full');
    expect(cues.luffing).toBe(true);
  }
  expect(windCues(cues, 12, edge + 0.08, edge, 0.3, 'full').luffing).toBe(false);
});

it('waits for recovered speed on a layline but bounds an unrecovered tack', () => {
  const goal = { x: 0, z: 1000 };
  const shifted = { ...start(angle), pos: { x: 1550, z: 0 } };
  for (const recover of [false, true]) {
    const planner = new TackPlanner(angle);
    expect(planner.steer(start(angle), goal, base, 0).tack).toBe(1);
    expect(planner.steer({ ...shifted, speedMs: 4 }, goal, base, 59).tack).toBe(1);
    expect(planner.steer(shifted, goal, base, 61).tack).toBe(1);
    if (recover) expect(planner.steer({ ...shifted, speedMs: 4 }, goal, base, 62).tack).toBe(-1);
    else expect(planner.steer(shifted, goal, base, 900).tack).toBe(-1);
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
