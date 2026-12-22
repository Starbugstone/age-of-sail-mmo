import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { Vec2 } from '@aos/contracts';
import { decodeTile, sampler, type ElevationAt } from './coastalDem';
import { Coast } from './geography';

/* The real coastline and heights, read from disk for the unit tests. */
const read = (file: string) => gunzipSync(readFileSync(new URL(file, import.meta.url)));
const bytes = read('../../../../../shared/data/world/mediterranean/shore.bin');
export const coast = new Coast(new Int32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4));
export const grid = read('./elevation.bin');
const degrees = new Map<number, Uint8Array>();
/** The one-degree survey tiles around a point, as the worker would fetch them. */
export function survey({ x, z }: Vec2): ElevationAt {
  const lat = 38 + z / 111320,
    lon = 15 + x / (111320 * Math.cos((38 * Math.PI) / 180));
  for (const a of [-0.2, 0.2])
    for (const b of [-0.2, 0.2]) {
      const n = Math.floor(lat + a),
        e = Math.floor(lon + b);
      const id = (89 - n) * 1000 + e;
      const name = `N${n}${e < 0 ? 'W' : 'E'}${String(Math.abs(e)).padStart(3, '0')}`;
      const file = `../../public/assets/world/relief/${name}.bin`;
      if (!degrees.has(id) && existsSync(new URL(file, import.meta.url))) degrees.set(id, decodeTile(read(file)));
    }
  return sampler(degrees);
}
