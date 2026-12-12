import { expect, it } from 'vitest';
import { impacts } from './combat';
import { SAILING_SOUNDS } from './sounds';

it('builds short, distinct combat effects entirely from the credited library', () => {
  const files = new Set(SAILING_SOUNDS.map((s) => s.file));
  for (const layers of Object.values(impacts)) {
    expect(layers.length).toBeLessThanOrEqual(5);
    for (const [file, start, duration, rate, gain, delay] of layers) {
      expect(files.has(file)).toBe(true);
      expect(Math.min(start, duration, rate, gain)).toBeGreaterThan(0);
      expect(delay + duration).toBeLessThan(3);
    }
  }
});
