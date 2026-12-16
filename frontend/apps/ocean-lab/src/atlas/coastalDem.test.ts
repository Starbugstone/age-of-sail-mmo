import { readFileSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { it, expect } from 'vitest';
import { decodeTile, sampler } from './coastalDem';
import tiles from './coastalTiles.json';
import { ports } from './geography';
import manifest from '@shared/data/world/mediterranean/manifest.json';

const folder = new URL('../../public/assets/world/relief/', import.meta.url);
const tile = (name: string) => decodeTile(gunzipSync(readFileSync(new URL(name + '.bin', folder))));
const east = 111320 * Math.cos((manifest.originLat * Math.PI) / 180);

it('ships the indexed relief and covers every town, including west of Greenwich', () => {
  for (const key of tiles) expect(existsSync(new URL(key + '.bin', folder)), key).toBe(true);
  const names = new Set(tiles);
  for (const { town } of ports) {
    const lon = Math.floor(town.lon);
    expect(
      names.has('N' + Math.floor(town.lat) + (lon < 0 ? 'W' : 'E') + String(Math.abs(lon)).padStart(3, '0')),
      town.name,
    ).toBe(true);
  }
});
it('matches GLO-90 pixel positions on the low Lido and steep Kotor coast', () => {
  const sample = sampler(
    new Map([
      [44012, tile('N45E012')],
      [47018, tile('N42E018')],
    ]),
  );
  const at = (lon: number, lat: number) =>
    sample((lon - manifest.originLon) * east, (lat - manifest.originLat) * 111320);
  // Source heights 4.23 and 985.98 m before square-root quantisation.
  expect(at(12.421666666666667, 45.44166666666666)).toBeCloseTo(4, 4);
  expect(at(18.784166666666668, 42.435)).toBeCloseTo(992.25, 4);
  expect(at(0, 0)).toBeUndefined();
});
it('interpolates across a degree boundary without wrapping the last column into the next row', () => {
  const side = 1200;
  const west = new Uint8Array(side * side).fill(4);
  const eastTile = new Uint8Array(side * side).fill(12);
  const sample = sampler(
    new Map([
      [44011, west],
      [44012, eastTile],
    ]),
  );
  expect(sample((12 - 0.5 / side - 15) * east, 7.5 * 111320)).toBeCloseTo(5, 6);
  expect(() => decodeTile(new Uint8Array(22))).toThrow('Invalid');
});

it('rounds a hillside without overshooting its survey posts or moving a plateau', () => {
  const samples = new Uint8Array(1200 * 1200);
  const profile = [4, 4, 8, 24, 40, 4, 4];
  for (let j = 0; j < 1200; j++) samples.set(profile, j * 1200 + 20);
  const sample = sampler(new Map([[44012, samples]]));
  const read = (n: number, fold = 0) => sample((12 + (20 + n) / 1200 - 15) * east, 7.5 * 111320, fold)!;
  for (let i = 0; i < profile.length - 1; i++) {
    const a = (profile[i]! / 4) ** 2,
      b = (profile[i + 1]! / 4) ** 2;
    for (const fold of [-1, 0, 1]) {
      expect(read(i, fold)).toBeCloseTo(a, 7);
      for (let j = 0; j < 16; j++) {
        const v = read(i + j / 16, fold);
        expect(v).toBeGreaterThanOrEqual(Math.min(a, b) - 1e-8);
        expect(v).toBeLessThanOrEqual(Math.max(a, b) + 1e-8);
      }
    }
  }
  expect(read(3.999)).toBeCloseTo(100, 3);
  expect(read(4.001)).toBeCloseTo(100, 3);
});

it('joins the same measured corner from all four tiles even at maximum fold', () => {
  const data = new Map<number, Uint8Array>();
  for (const [id, value] of [
    [44011, 12],
    [44012, 20],
    [45011, 28],
    [45012, 36],
  ] as const)
    data.set(id, new Uint8Array(1200 * 1200).fill(value));
  const read = sampler(data);
  const x = (12 - manifest.originLon) * east,
    z = (45 - manifest.originLat) * 111320;
  for (const dx of [-1, 1])
    for (const dz of [-1, 1]) {
      expect(read(x, z, dx, dz)).toBeCloseTo(81, 8);
      expect(read(x + dx * 0.001, z + dz * 0.001, dx, dz)).toBeCloseTo(81, 6);
    }
});
