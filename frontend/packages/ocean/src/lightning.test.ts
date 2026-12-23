import { describe, expect, it } from 'vitest';
import sky from '@shared/data/ocean/sky.json';
import { strikeAt } from './lightning';

const from = Date.UTC(2026, 10, 3) / 1000;

describe('lightning', () => {
  it('needs heavy rain', () => {
    for (let t = 0; t < 600; t++) expect(strikeAt(from + t, sky.lightning.fromPrecipitation).glow).toBe(0);
  });

  it('is one soft swell of light at a time, never a flicker', () => {
    const dt = 1 / 60;
    let peaks = 0,
      lastPeak = -Infinity,
      shortest = Infinity,
      rising = false,
      last = 0,
      least = 0,
      most = 0;
    for (let t = 0; t < 1800; t += dt) {
      const { glow } = strikeAt(from + t, 0.91);
      least = Math.min(least, glow);
      most = Math.max(most, glow);
      if (glow < last && rising) {
        peaks++;
        shortest = Math.min(shortest, t - lastPeak);
        lastPeak = t;
      }
      rising = glow > last;
      last = glow;
    }
    expect(least).toBe(0);
    expect(most).toBeLessThanOrEqual(1);
    expect(peaks).toBeGreaterThan(40);
    // Guidance for photosensitive viewers allows three flashes a second. This is one in several.
    expect(shortest).toBeGreaterThan(4);
  });

  it('is the same strike for every captain', () => {
    expect(strikeAt(from + 321.5, 0.9)).toEqual(strikeAt(from + 321.5, 0.9));
  });
});
