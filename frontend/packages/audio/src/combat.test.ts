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

it('keeps the Kraken’s calls inside the recorded breaths and leaves room for the hit', () => {
  const voices = SAILING_SOUNDS.filter((s) => s.kind === 'kraken-voice');
  const lengths = new Map(voices.map((s) => [s.file, s.trim!.duration]));
  const used = new Set<string>();
  for (const [effect, layers] of Object.entries(impacts)) {
    for (const [file, offset, duration, rate, , delay] of layers) {
      expect(lengths.has(file)).toBe(effect.startsWith('kraken-'));
      if (!lengths.has(file)) continue;
      used.add(file);
      // Changing the pass speed scales both clocks together.
      expect(offset + duration * rate, file).toBeLessThanOrEqual(lengths.get(file)!);
      expect(delay + duration, effect).toBeLessThan(17.45 - 15.12);
    }
  }
  expect(used).toEqual(new Set(lengths.keys()));
});
