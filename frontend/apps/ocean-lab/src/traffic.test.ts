import { describe, expect, it, vi } from 'vitest';
import type { Scene } from '@babylonjs/core/scene';
import type { BuoyancyInput, FrameContext, ShipVisual, WakeSource, WaveSampler, WorldQuery } from '@aos/contracts';
import { FIXED_STEP_SEC, HULLS, LocalShipSimulator } from '@aos/sailing-model';
import { merchantFleet } from '@aos/trade-lab';
import { TackPlanner } from './autopilot';
import { clearLeg, planRoute, seededRandom, TrafficFleet } from './traffic';

const applyPose = vi.hoisted(() => vi.fn<ShipVisual['applyPose']>());
const updateRig = vi.hoisted(() => vi.fn<ShipVisual['updateRig']>());
vi.mock('@aos/ocean', () => ({
  createBuoyancy: () => ({
    step: (_dt: number, time: number, { pos, headingRad }: BuoyancyInput) => ({
      pos,
      headingRad,
      pitchRad: 0.1 * time,
      heaveM: 0,
      rollRad: 0,
    }),
  }),
}));
vi.mock('@aos/ships', () => ({
  loadShip: () => ({
    root: { position: { y: 0 }, setEnabled() {} },
    spec: { lengthM: 30, beamM: 7 },
    applyPose,
    updateRig,
  }),
  haulingOrder: () => false,
  turnHelm: () => 0,
}));

const world: WorldQuery = {
  bounds: { minX: -4000, minZ: -4000, maxX: 4000, maxZ: 4000 },
  // Land north of z = 2000 and a round island at the origin.
  elevationAt: (x, z) => (z > 2000 || Math.hypot(x, z) < 300 ? 10 : -40),
};

describe('traffic routes', () => {
  it('is deterministic for a seed', () => {
    expect(planRoute(world, { x: 0, z: -1000 }, seededRandom(7))).toEqual(
      planRoute(world, { x: 0, z: -1000 }, seededRandom(7)),
    );
  });

  it('only plans legs through deep water', () => {
    const route = planRoute(world, { x: 0, z: -1000 }, seededRandom(42));
    expect(route).not.toBeNull();
    route!.forEach((p, i) => expect(clearLeg(world, p, route![(i + 1) % route!.length]!)).toBe(true));
  });

  it('detects legs that cross land', () => {
    expect(clearLeg(world, { x: -1000, z: 0 }, { x: 1000, z: 0 })).toBe(false);
  });
});

const centre = { x: 0, z: -1000 };
const createFleet = (seed?: number, query = world, sources: WakeSource[] = []) =>
  TrafficFleet.create({} as Scene, {
    world: query,
    ocean: {
      addWakeSource: (source) => {
        sources.push(source);
        return () => {};
      },
    },
    sampler: {} as WaveSampler,
    quality: 'low',
    assetBaseUrl: '',
    centre,
    seed,
  });

// Original fixture draw order, including the starting leg between successive route draws.
function expectedRoutes(seed: number) {
  const rng = seededRandom(seed);
  return merchantFleet.map(({ id }) => {
    const route = planRoute(world, centre, rng)!;
    const start = Math.floor(rng() * route.length);
    return { id, route, pos: route[start]!, target: route[(start + 1) % route.length]! };
  });
}

it.each([undefined, 1805, 0, 0xffffffff])('preserves the fleet and starting positions for seed %s', async (seed) => {
  const fleet = await createFleet(seed);
  expect(fleet.merchants()).toEqual(expectedRoutes(seed ?? 1805).map(({ id, pos }) => ({ id, pos })));
});

function stationaryPlayer() {
  return new LocalShipSimulator({
    pos: centre,
    speedMs: 0,
    headingRad: 0,
    yawRateRadS: 0,
    sails: 'furled',
    sailFill: 0,
    grounded: false,
  });
}

it.each([12, 30, 60, 144])(
  'shares one merchant sample across wake history and hulls at %i Hz and paused',
  async (hz) => {
    const sources: WakeSource[] = [];
    const fleet = await createFleet(1805, world, sources);
    expect(sources).toHaveLength(merchantFleet.length);
    const player = stationaryPlayer();
    const wind = { fromRad: 0, speedMs: 8 };
    let timeSec = 0,
      tickTime = 0;
    let previous = fleet.merchants();
    const current = vi.spyOn(LocalShipSimulator.prototype, 'current');
    function frame(dtSec: number, draw = true) {
      player.advanceTicks(
        dtSec,
        (s) => s,
        () => {
          previous = fleet.merchants();
          fleet.step(player, HULLS['hero-merchant']!, 0, wind, 'breeze', tickTime);
          tickTime += FIXED_STEP_SEC;
        },
      );
      timeSec += dtSec;
      const fixed = fleet.merchants();
      current.mockClear();
      const alpha = player.interpolation;
      fleet.sampleMotion(alpha);
      // ocean.advance reads these before any visual update, including on manual steps.
      const history = sources.map((s, i) => {
        const a = previous[i]!.pos,
          b = fixed[i]!.pos;
        expect(s.position()).toEqual({ x: a.x + (b.x - a.x) * alpha, z: a.z + (b.z - a.z) * alpha });
        expect(s.pose).toBeUndefined();
        return { pos: s.position(), headingRad: s.headingRad(), speedMs: s.speedMs() };
      });
      expect(current).toHaveBeenCalledTimes(sources.length);
      if (!draw) return history;
      applyPose.mockClear();
      updateRig.mockClear();
      fleet.update({ dtSec, timeSec, focus: centre } as FrameContext, wind, false, {}, timeSec);
      expect(fleet.info()).toMatchObject(history);
      sources.forEach((s, i) => {
        const m = history[i]!;
        expect(s.position()).toBe(m.pos);
        expect(s.pose).toBe(applyPose.mock.calls[i]![0]);
        expect(s.pose).toEqual({
          pos: m.pos,
          headingRad: m.headingRad,
          pitchRad: 0.1 * timeSec,
          heaveM: 0,
          rollRad: 0,
        });
        expect(updateRig.mock.calls[i]![1].speedMs).toBe(m.speedMs);
        expect(fleet.position(fixed[i]!.id)).toBe(fixed[i]!.pos);
      });
      expect(current).toHaveBeenCalledTimes(sources.length);
      return history;
    }
    try {
      frame(FIXED_STEP_SEC);
      const running = frame(1 / hz);
      expect(frame(0)).toEqual(running);
      const stepped = frame(FIXED_STEP_SEC, false);
      expect(stepped).not.toEqual(running);
      expect(frame(0)).toEqual(stepped);
    } finally {
      current.mockRestore();
    }
  },
);

it('keeps sailing through rotation and joins only the latest loops over clear water', async () => {
  let shoal = false;
  const elevationAt = vi.fn((x: number, z: number) => (shoal ? -10 : world.elevationAt(x, z)));
  const fleet = await createFleet(1805, { ...world, elevationAt });
  const player = stationaryPlayer();
  const steer = TackPlanner.prototype.steer;
  const pilot = vi.spyOn(TackPlanner.prototype, 'steer');
  let time = 0;
  function tick() {
    pilot.mockClear();
    fleet.step(player, HULLS['hero-merchant']!, 0, { fromRad: 0, speedMs: 8 }, 'breeze', time);
    time += FIXED_STEP_SEC;
    return pilot.mock.calls.map(([, target]) => target);
  }
  try {
    const fixture = expectedRoutes(1805);
    const targets = fixture.map(({ target }) => target);
    expect(tick()).toEqual(targets);
    const before = fleet.merchants();
    const motion = fleet.info();
    fleet.setRouteSeed(42);
    fleet.setRouteSeed(8);
    elevationAt.mockClear();
    fleet.setRouteSeed(8);
    expect(elevationAt).not.toHaveBeenCalled();
    expect(fleet.merchants()).toEqual(before);
    expect(fleet.info()).toEqual(motion);
    expect(tick()).toEqual(targets);

    // Trigger arrivals without a long voyage. A temporary shoal blocks every crossing on the first try.
    pilot.mockImplementation(function (this: TackPlanner, ship, target, cond, now) {
      return steer.call(this, ship, target, cond, now, Infinity);
    });
    shoal = true;
    expect(tick()).toEqual(targets);
    shoal = false;
    const positions = fleet.merchants();
    expect(tick()).toEqual(fixture.map(({ route, target }) => route[(route.indexOf(target) + 1) % route.length]));
    const next = tick();
    expectedRoutes(8).forEach(({ id, route }, i) => {
      // The nearest point for La Rondine is across the island.
      expect(route).toContainEqual(next[i]);
      expect(clearLeg(world, positions[i]!.pos, next[i]!)).toBe(true);
      const current = fleet.position(id)!;
      expect(Math.hypot(current.x - positions[i]!.pos.x, current.z - positions[i]!.pos.z)).toBeLessThan(5);
    });
  } finally {
    pilot.mockRestore();
  }
});
