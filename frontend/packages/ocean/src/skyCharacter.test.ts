import { describe, expect, it } from 'vitest';
import { skyCharacter } from './skyCharacter';

const breeze = { cloudCover: 0.47, overcast: 0.08, precipitation: 0 };
const noon = Date.UTC(2026, 5, 21, 12);
const at = (eastM: number, utcMs = noon, observed = false, weather = breeze) =>
  skyCharacter(weather, observed, { eastM, northM: 40_000, utcMs }, 0.8, false, 6);

describe('the character of the sky', () => {
  it('is the same for everyone in the same waters at the same time', () => {
    expect(at(12_000)).toEqual(at(12_000));
    const near = at(14_000).cumulus;
    expect(Math.abs(near - at(12_000).cumulus)).toBeLessThan(0.03);
  });

  it('gives different skies along a voyage and through a week', () => {
    const covers = Array.from({ length: 60 }, (_, i) => at(i * 90_000, noon + i * 9 * 3_600_000).cumulus);
    expect(Math.min(...covers)).toBeLessThan(0.25);
    expect(Math.max(...covers)).toBeGreaterThan(0.55);
  });

  it('honours a cloud reading instead of wandering', () => {
    for (let i = 0; i < 20; i++) {
      const clear = at(i * 120_000, noon, true, { cloudCover: 0, overcast: 0, precipitation: 0 });
      expect(clear.cumulus).toBe(0);
      const half = at(i * 120_000, noon, true, { ...breeze, cloudCover: 0.5 });
      expect(half.cumulus).toBeGreaterThan(0.3);
      expect(half.cumulus).toBeLessThanOrEqual(0.5);
    }
  });

  it('stays in range and lays mist only on a quiet dawn', () => {
    for (let i = 0; i < 200; i++)
      for (const value of Object.values(at(i * 77_000, noon + i * 5e6))) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }
    const place = { eastM: 0, northM: 0, utcMs: noon };
    expect(skyCharacter(breeze, false, place, 0.02, true, 3).mist).toBeGreaterThan(0);
    expect(skyCharacter(breeze, false, place, 0.02, false, 3).mist).toBe(0);
    expect(skyCharacter(breeze, false, place, 0.6, true, 3).mist).toBe(0);
  });
});
