import { describe, expect, it } from 'vitest';
import { createPatrol, createSailingWatch } from './crewPatrol';
import { smokeStrength, visibleWear } from './hullDamage';
import brig from './specs/hero-merchant.json';
import coaster from './specs/lateen-coaster.json';
import trader from './specs/three-mast-trader.json';
import { deckBalance, boardingStation, crewActivity, crewLod, haulingOrder, turnHelm } from './crew';

describe('the deck watch', () => {
  it('lets a battered quarter smoulder between fights and clears it on repair or reduced motion', () => {
    expect(smokeStrength(0, 0.54, false)).toBe(0);
    expect(smokeStrength(0, 0.55, false)).toBeGreaterThan(0);
    expect(smokeStrength(0, 0.65, false)).toBeGreaterThan(smokeStrength(0, 0.55, false));
    expect(smokeStrength(0.65, 0.65, false)).toBe(smokeStrength(0, 0.65, false));
    expect(smokeStrength(0.9, 0.65, false)).toBeCloseTo(0.4);
    expect(smokeStrength(0.9, 0.65, true)).toBe(0);
    expect(smokeStrength(0, 0, false)).toBe(0);
    expect(smokeStrength(0.69, 0.65, false)).toBeGreaterThanOrEqual(smokeStrength(0, 0.65, false));
    expect(smokeStrength(0, visibleWear('battered'), false)).toBeGreaterThan(0);
    expect(smokeStrength(0, visibleWear('scarred'), false)).toBe(0);
    expect(visibleWear()).toBe(0);
  });

  it('secures the quarters first and keeps hauling, fishing and the watch on duty', () => {
    for (const ship of [brig, coaster, trader]) {
      const hands = (damage: number) =>
        ship.crewStations.map((p) => crewActivity(p.job, false, false, false, false, damage, p.z < 0));
      expect(hands(0.24)).not.toContain('securing');
      expect(hands(0.25)).toContain('securing');
      expect(hands(0.55)).not.toContain('coiling');
      expect(hands(0.65)).toEqual(expect.arrayContaining(['helm', 'lookout', 'securing']));
    }
    expect(crewActivity('rail', true, false, false, false, 0.65)).toBe('hauling');
    expect(crewActivity('rail', false, false, false, true, 0.65)).toBe('haul net');
    expect(crewActivity('rail', false, false, true, false, 0.65)).toBe('idle');
  });

  it('balances towards the high rail and bow without overcorrecting in a storm', () => {
    const b = deckBalance(0.14, 0.08, false);
    expect(b.x).toBeLessThan(0);
    expect(b.z).toBeGreaterThan(0);
    const extreme = deckBalance(-0.46, 0.27, false);
    expect(Math.hypot(extreme.x, extreme.z)).toBeCloseTo(0.17);
    expect(Math.hypot(...Object.values(deckBalance(0.46, 0.27, true)))).toBe(0);
  });
  it('takes two lanes to the other deck and holds static poses under reduced motion', () => {
    const station = { job: 'watch', x: 1, y: 3, z: -5, slopeX: 0, slopeZ: 0, yaw: 0 };
    const landing = [
      { x: 8, y: 2.55, z: -1.8 },
      { x: 8, y: 2.55, z: 1.8 },
    ];
    const pose = (age: number, lane = 0, still = false) =>
      boardingStation(station, { age, side: 1, beam: 8, defenders: false, landing }, lane, still);
    expect(pose(0).x).toBe(station.x);
    expect(pose(3.7).x).toBeGreaterThan(pose(3.7, 1).x);
    expect(pose(3.7).y).toBeGreaterThan(3);
    for (const axis of ['x', 'y', 'z'] as const) expect(pose(6)[axis]).toBeCloseTo(landing[0]![axis], 6);
    expect(pose(3.2, 1, true)).toEqual(pose(7, 1, true));
  });

  it('orders a haul for every change of sail and the start or reversal of an automatic tack', () => {
    expect(haulingOrder('furled', 'full', 0, 0)).toBe(true);
    expect(haulingOrder('full', 'reefed', 0, 0)).toBe(true);
    expect(haulingOrder('reefed', 'furled', 0, 0)).toBe(true);
    for (const [before, after, ordered] of [
      [0, 1, true],
      [1, -1, true],
      [-1, -1, false],
      [-1, 0, false],
    ] as const) {
      expect(haulingOrder('reefed', 'reefed', before, after)).toBe(ordered);
    }
    expect(crewActivity('rail', true, false, false)).toBe('hauling');
    expect(crewActivity('rail', false, false, false)).toBe('coiling');
    expect(crewActivity('capstan', true, true, false)).toBe('capstan');
    expect(crewActivity('captain', true, true, false)).toBe('helm');
    for (const job of ['rail', 'captain', 'lookout', 'capstan', 'watch'])
      expect(crewActivity(job, true, true, true)).toBe('idle');
  });

  it('turns the helm progressively in simulation time', () => {
    const half = turnHelm(-1, 1, 0.15);
    expect(half).toBeGreaterThan(-1);
    expect(half).toBeLessThan(1);
    expect(turnHelm(half, 1, 0.15)).toBeCloseTo(turnHelm(-1, 1, 0.3), 12);
  });

  it('culls Low, distant traffic and tactical views', () => {
    expect(crewLod('low', 1, false)).toBe('hidden');
    expect(crewLod('medium', 75, false)).toBe('full');
    expect(crewLod('medium', 76, false)).toBe('simple');
    expect(crewLod('high', 135, false)).toBe('hidden');
    expect(crewLod('medium', 59, true)).toBe('full');
    expect(crewLod('high', 60, true)).toBe('hidden');
  });
});

describe.each([brig, coaster, trader])('$id sailing watch', (ship) => {
  it('continues a round on a quick re-hoist and starts at home after a long stop', () => {
    const hands = ship.crewStations.filter((p) => p.job !== 'captain');
    const phases = hands.map(() => 0.7);
    const watch = createSailingWatch(ship.id, hands, phases);
    const uninterrupted = createSailingWatch(ship.id, hands, phases);
    const start = structuredClone(uninterrupted(10, 'full', false, true));
    watch(10, 'full', false, true);
    watch(15, 'furled', false, false);
    const resumed = watch(15.5, 'reefed', false, true);
    expect(resumed).not.toEqual(start);
    expect(resumed).toEqual(uninterrupted(15.5, 'full', false, true));
    expect(watch(18, 'full', false, true)).toEqual(uninterrupted(18, 'full', false, true));
    watch(19, 'furled', false, true);
    expect(watch(80, 'full', false, true)).toEqual(start);
    expect(watch(85.5, 'full', false, true)).toEqual(uninterrupted(15.5, 'full', false, true));
    expect(watch(86, 'full', true, true).some(Boolean)).toBe(false);
  });

  it('walks with alternating support, turns, pauses to scan and returns to station after furling', () => {
    const routes = ship.crewStations.flatMap((home) => {
      const patrol = createPatrol(ship.id, home, 0.7);
      return patrol ? [{ home, patrol }] : [];
    });
    expect(routes).toHaveLength(ship === coaster ? 1 : 2);
    for (const { home, patrol } of routes) {
      let furthest = 0,
        restingAway = 0,
        planted = 0;
      const lifted = { port: 0, starboard: 0 };
      let prior = structuredClone(patrol(0)!);
      for (let i = 1; i < 900; i++) {
        const pose = patrol(i / 30)!;
        const distance = Math.hypot(pose.x - home.x, pose.z - home.z);
        furthest = Math.max(furthest, distance);
        if (pose.walking === 0 && distance > 1) restingAway++;
        let lowest = Infinity;
        for (const side of ['port', 'starboard'] as const) {
          const was = prior.feet[side],
            foot = pose.feet[side];
          const plank = pose.y + (foot.x - pose.x) * pose.slopeX + (foot.z - pose.z) * pose.slopeZ;
          lowest = Math.min(lowest, foot.y - plank);
          lifted[side] = Math.max(lifted[side], foot.y - plank);
          expect(foot.y - plank).toBeGreaterThan(-0.02);
          expect(Math.abs(foot.pitch)).toBeLessThan(0.7);
          // A sole at the same height in both frames is standing, so it must not move at all.
          if (foot.y !== was.y) continue;
          if (pose.walking === 1) planted++;
          expect(Math.hypot(foot.x - was.x, foot.z - was.z)).toBeLessThan(1e-9);
        }
        expect(lowest).toBeLessThan(0.012);
        prior = structuredClone(pose);
      }
      expect(furthest).toBeGreaterThan(1.5);
      expect(restingAway).toBeGreaterThan(40);
      expect(planted).toBeGreaterThan(100);
      expect(lifted.port).toBeGreaterThan(0.04);
      expect(lifted.starboard).toBeGreaterThan(0.04);
      const walking = structuredClone(patrol(5)!);
      expect(patrol(5, 5)).toEqual(walking);
      expect(patrol(30, 5)).toBeUndefined();
      expect(patrol(5)).toEqual(walking);
    }
  });
});

it('restarts the shorter stern round while the foredeck hand finishes the longer walk', () => {
  const hands = [
    brig.crewStations.find((p) => p.job === 'watch')!,
    brig.crewStations.find((p) => p.job === 'capstan' && p.x > 0)!,
  ];
  const watch = createSailingWatch(brig.id, hands, [0, 0]);
  const uninterrupted = createSailingWatch(brig.id, hands, [0, 0]);
  const home = structuredClone(uninterrupted(0, 'full', false, true));
  watch(0, 'full', false, true);
  watch(9, 'furled', false, true);
  const [stern, fore] = watch(22, 'reefed', false, true);
  expect(stern).toEqual(home[0]);
  expect(fore).not.toEqual(home[1]);
  expect(fore).toEqual(uninterrupted(22, 'full', false, true)[1]);
});
