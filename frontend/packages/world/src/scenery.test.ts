import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import manifest from '@shared/data/world/lab-region/manifest.json';
import { ElevationField, type Region } from './field';
import { oliveGrove, oliveLod } from './groves';
import { distanceToLanding, harbourLayouts } from './harbourLayout';
import { ridgeHorizons } from './landLight';

const bytes = readFileSync(new URL('../../../../shared/data/world/lab-region/tiles.bin', import.meta.url));
const field = new ElevationField(manifest as Region, Uint8Array.from(gunzipSync(bytes)).buffer);
const ports = harbourLayouts(field.region.regionId, field);

describe('olive groves on the littoral benches', () => {
  it('replays the same stands and clears water, quays, buildings and lanes', () => {
    let count = 0;
    for (let tile = 0; tile < field.tileMax.length; tile++) {
      const trees = oliveGrove(field, tile, ports);
      expect(oliveGrove(field, tile, ports)).toEqual(trees);
      for (const { x, z, scale } of trees) {
        expect(field.elevationAt(x, z)).toBeGreaterThanOrEqual(5);
        expect(distanceToLanding(ports, x, z)).toBeGreaterThan(4 * scale);
        for (const { parts } of ports)
          expect(parts.some((p) => Math.max(Math.abs(p.x - x), Math.abs(p.z - z)) < 12)).toBe(false);
      }
      count += trees.length;
    }
    expect(count).toBeGreaterThan(0);
  });
  it('skips Low and thins the outer groves before culling them', () => {
    expect(oliveLod(0, 0.56, 0)).toBe(-1);
    expect(oliveLod(0, 0.79, 0.8)).toBe(-1);
    expect(oliveLod(150 ** 2, 0.79, 0.4)).toBe(1);
    expect(oliveLod(150 ** 2, 1, 0.4)).toBe(0);
    expect(oliveLod(800 ** 2, 1, 0.5)).toBe(-1);
    expect(oliveLod(1400 ** 2, 1, 0.4)).toBe(1);
    expect(oliveLod(1401 ** 2, 1, 0.4)).toBe(-1);
  });
});

it('records open sky on flat land and the correct bearing of a southern ridge', () => {
  const width = 41,
    height = 41;
  const metres = new Float32Array(width * height);
  const fixture = { width, height, spacing: 2, metres };
  expect(ridgeHorizons(fixture).pixels.every((p) => p === 0)).toBe(true);
  metres.fill(20, 10 * width, 11 * width);
  const { w, pixels } = ridgeHorizons(fixture);
  const offset = (5 * w + 5) * 4;
  expect([...pixels.slice(offset, offset + 4)]).toEqual([0, Math.round((255 * 18) / Math.hypot(18, 20)), 0, 0]);
  expect(ridgeHorizons(fixture).pixels).toEqual(pixels);
});
