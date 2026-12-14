import { describe, expect, it } from 'vitest';
import { berth, stops, validPortPosition } from './paths';
import { displayPoint } from './visitors';

describe('other players ashore', () => {
  it('separates overlapping players at the berth and service counters without changing their actual location', () => {
    for (const stop of stops) {
      const original = { ...stop };
      const guest = displayPoint(stop, [stop]);
      const captain = displayPoint(stop, [stop, guest]);
      expect(validPortPosition(guest)).toBe(true);
      expect(validPortPosition(captain)).toBe(true);
      expect(guest).not.toEqual(stop);
      expect(captain).not.toEqual(guest);
      expect(stop).toEqual(original);
    }
  });
  it('keeps unobstructed positions', () => {
    const point = { x: 1, z: 4 };
    expect(displayPoint(point, [berth])).toBe(point);
  });
});
