import { describe, expect, it } from 'vitest';
import { crewActivity, crewLod, haulingOrder, turnHelm, writeCrewPose } from './crew';

describe('the deck watch', () => {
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
