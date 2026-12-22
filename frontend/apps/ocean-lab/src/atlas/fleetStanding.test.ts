import { describe, expect, it } from 'vitest';
import {
  changeSentence,
  exactSilver,
  fleetStep,
  plateSilver,
  scalePercent,
  scoreChange,
  signedScore,
  silverChange,
} from './fleetStanding';

describe('the fleet standing plate', () => {
  it('names the side, with zero alone as neutral', () => {
    expect([-100, -1, 0, 1, 100].map((n) => fleetStep(n).side)).toEqual([
      'Pirates',
      'Pirates',
      'Neutral',
      'Merchants',
      'Merchants',
    ]);
    expect([-15, 0, 15].map(signedScore)).toEqual(['−15', '0', '+15']);
    expect([-100, -50, 0, 100, 400].map(scalePercent)).toEqual([0, 25, 50, 100, 100]);
  });

  it('keeps large purses short and never rounds them up', () => {
    expect([0, 5, 30000, 999_999].map(plateSilver)).toEqual(['0.00', '0.05', '300.00', '9999.99']);
    expect([1_000_099, 99_999_999].map(plateSilver)).toEqual(['10,000', '999,999']);
    expect([100_000_000, 123_999_999, 1_000_000_000_000].map(plateSilver)).toEqual(['1.00M', '1.23M', '10,000M']);
    for (const minor of [1, 999_999, 99_999_999, 99_999_999_999, 1e12])
      expect(plateSilver(minor).length).toBeLessThanOrEqual(7);
    expect(exactSilver(1e12)).toBe('10,000,000,000.00');
  });

  it('shows the direction of a change without colour', () => {
    expect([silverChange(300), silverChange(-5500), scoreChange(15), scoreChange(-10)]).toEqual([
      '▲ 3.00',
      '▼ 55.00',
      '▲ 15',
      '▼ 10',
    ]);
  });

  it('says only what changed', () => {
    expect(changeSentence({ now: 15, delta: 15 }, { now: 30300, delta: 300 })).toBe(
      'Purse up 3.00 to 303.00 silver. Fleet standing up 15: Merchants, +15.',
    );
    expect(changeSentence({ now: 15, delta: 0 }, { now: 24800, delta: -5500 })).toBe(
      'Purse down 55.00 to 248.00 silver.',
    );
    expect(changeSentence({ delta: 0 }, { delta: 0 })).toBe('');
  });
});
