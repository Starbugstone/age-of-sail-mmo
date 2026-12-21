import { describe, expect, it } from 'vitest';
import { createPatrol, createSailingWatch } from './crewPatrol';
import { smokeStrength, visibleWear } from './hullDamage';
import brig from './specs/hero-merchant.json';
import coaster from './specs/lateen-coaster.json';
import trader from './specs/three-mast-trader.json';
import { deckBalance, boardingStation, crewActivity, crewLod, haulingOrder, turnHelm, writeCrewPose } from './crew';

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
    const pose = (t: number, phase: number) => {
      const out = new Float32Array(4);
      writeCrewPose(out, 0, 'securing', t, phase, 0, false);
      return out;
    };
    expect(pose(9, 1)).not.toEqual(pose(9, 2));
    let min = Infinity,
      max = -Infinity;
    for (let i = 1; i < 360; i++) {
      const lean = pose(i / 30, 2)[2]!;
      min = Math.min(min, lean);
      max = Math.max(max, lean);
      expect(Math.abs(lean - pose((i - 1) / 30, 2)[2]!)).toBeLessThan(0.05);
    }
    expect(max - min).toBeGreaterThan(0.35);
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
  });

  it('samples the clock and individual phase, with a fixed stance for reduced motion', () => {
    const pose = (job: string, time: number, phase: number, calm = false, rudder = 1) => {
      const out = new Float32Array(4);
      writeCrewPose(out, 0, crewActivity(job, true, true, calm), time, phase, rudder, calm);
      return Array.from(out);
    };
    expect(pose('rail', 11, 1)).toEqual(pose('rail', 11, 1));
    expect(pose('rail', 11, 2)).not.toEqual(pose('rail', 11, 1));
    expect(pose('captain', 11, 1, false, -1)[3]).toBeGreaterThan(0);
    expect(pose('captain', 11, 1)[3]).toBeLessThan(0);
    for (const job of ['rail', 'captain', 'lookout', 'capstan', 'watch']) {
      expect(crewActivity(job, true, true, true)).toBe('idle');
      expect(pose(job, 0, 1, true)).toEqual(pose(job, 125, 3, true, -1));
    }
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
        left = 0,
        right = 0,
        restingAway = 0,
        slip = 0;
      let prior = { ...patrol(0)! };
      for (let i = 1; i < 600; i++) {
        const pose = patrol(i / 30)!;
        const distance = Math.hypot(pose.x - home.x, pose.z - home.z);
        furthest = Math.max(furthest, distance);
        left = Math.min(left, pose.lift);
        right = Math.max(right, pose.lift);
        if (pose.walking === 0 && distance > 1) restingAway++;
        if (pose.lift * prior.lift > 0) {
          const planted = (frame: typeof prior) => {
            const side = -Math.sign(frame.lift);
            const a = (frame.yaw * Math.PI) / 180;
            const advance = 0.078 + frame.stride;
            return {
              x: frame.x + side * (0.153 * Math.cos(a) + advance * Math.sin(a)),
              z: frame.z + side * (-0.153 * Math.sin(a) + advance * Math.cos(a)),
            };
          };
          const before = planted(prior),
            after = planted(pose);
          slip = Math.max(slip, Math.hypot(after.x - before.x, after.z - before.z));
        }
        prior = { ...pose };
      }
      expect(furthest).toBeGreaterThan(1.5);
      expect(restingAway).toBeGreaterThan(40);
      expect(left).toBeLessThan(-0.95);
      expect(right).toBeGreaterThan(0.95);
      expect(slip).toBeLessThan(0.0001);
      const walking = { ...patrol(5)! };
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
  const [stern, fore] = watch(19.3, 'reefed', false, true);
  expect(stern).toEqual(home[0]);
  expect(fore).not.toEqual(home[1]);
  expect(fore).toEqual(uninterrupted(19.3, 'full', false, true)[1]);
});

it('shades the eyes, gathers the line and scans without moving the helm on a steady course', () => {
  const values = new Float32Array(4);
  function range(job: 'lookout' | 'coiling' | 'helm', component: number) {
    const samples = Array.from({ length: 120 }, (_, i) => {
      writeCrewPose(values, 0, job, 60 + i / 10, 0, 0.5, false);
      return values[component]!;
    });
    return Math.max(...samples) - Math.min(...samples);
  }
  expect(range('lookout', 1)).toBeGreaterThan(0.6);
  expect(range('coiling', 1)).toBeGreaterThan(0.25);
  expect(range('helm', 0)).toBeGreaterThan(0.7);
  expect(range('helm', 3)).toBe(0);
});
