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
