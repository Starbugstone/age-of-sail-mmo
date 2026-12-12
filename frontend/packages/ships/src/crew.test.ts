import { describe, expect, it } from 'vitest';
import { deckBalance, boardingStation, crewActivity, crewLod, haulingOrder, turnHelm, writeCrewPose } from './crew';

describe('the deck watch', () => {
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
