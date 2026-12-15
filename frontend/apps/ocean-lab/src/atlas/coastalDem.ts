import type { Vec2 } from '@aos/contracts';
import manifest from '@shared/data/world/mediterranean/manifest.json';
import tiles from './coastalTiles.json';
import { horizon } from './coastalMesh';

const side = 1200;
const north = 111320;
const east = north * Math.cos((manifest.originLat * Math.PI) / 180);
const available = new Set(tiles);
const cache = new Map<string, Promise<Uint8Array | undefined>>();
const name = (lat: number, lon: number) => 'N' + lat + (lon < 0 ? 'W' : 'E') + String(Math.abs(lon)).padStart(3, '0');
export function decodeTile(bytes: Uint8Array) {
  if (bytes.length !== side * side) throw new Error('Invalid coastal elevation tile');
  for (let i = 0; i < bytes.length; i += side)
    for (let n = i + 1; n < i + side; n++) bytes[n] = bytes[n]! + bytes[n - 1]!;
  return bytes;
}
async function readTile(base: string, key: string) {
  const res = await fetch(base + key + '.bin', { signal: AbortSignal.timeout(6000) });
  if (!res.ok || !res.body) throw new Error('Coastal elevation tile unavailable');
  return decodeTile(
    new Uint8Array(await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()),
  );
}

export type ElevationAt = (x: number, z: number, foldEast?: number, foldSouth?: number) => number | undefined;

// Let sub-pixel folds in the rock move a contour within its survey cell.
// Both the offset and its derivative vanish at either post. For |fold| <= 1
// this stays inside the same interval, including on a tile boundary.
function bend(t: number, fold: number) {
  const offset = t * (1 - t);
  return t + 3.2 * fold * offset * offset;
}

// Monotone cubic interpolation rounds the 90 m pixel corners without making
// a higher peak or a hollow below the measured surface. Shared tangents vanish
// at an extremum. A missing outer neighbour gives a one-sided tangent.
function curve(a: number | undefined, b: number, c: number, d: number | undefined, t: number) {
  const delta = c - b;
  if (!delta) return b;
  const left = a === undefined ? delta : b - a;
  const right = d === undefined ? delta : d - c;
  const m = left * delta > 0 ? (2 * left * delta) / (left + delta) : 0;
  const n = right * delta > 0 ? (2 * right * delta) / (right + delta) : 0;
  return b + t * (m + t * (3 * delta - 2 * m - n + t * (m + n - 2 * delta)));
}

// A sample belongs to the tile on its east and south. Resolve all four
// neighbours in global grid coordinates, even on a degree boundary.
export function sampler(data: Map<number, Uint8Array>): ElevationAt {
  function sample(u: number, v: number) {
    const col = Math.floor(u / side),
      row = Math.floor(v / side);
    const tile = data.get(row * 1000 + col);
    if (!tile) return undefined;
    return (tile[(v - row * side) * side + (u - col * side)]! / 4) ** 2;
  }
  function line(x: number, z: number, f: number) {
    // All four taps usually share a row in one tile. Only the degree
    // boundary needs a separate lookup for every neighbour.
    const col = Math.floor(x / side),
      row = Math.floor(z / side);
    const u = x - col * side;
    if (u >= 1 && u < side - 2) {
      const tile = data.get(row * 1000 + col);
      if (!tile) return;
      const k = (z - row * side) * side + u;
      const b = (tile[k]! / 4) ** 2,
        c = (tile[k + 1]! / 4) ** 2;
      if (b === c) return b;
      return curve((tile[k - 1]! / 4) ** 2, b, c, (tile[k + 2]! / 4) ** 2, f);
    }
    const b = sample(x, z),
      c = sample(x + 1, z);
    if (b === undefined || c === undefined) return;
    return b === c ? b : curve(sample(x - 1, z), b, c, sample(x + 2, z), f);
  }
  return (x, z, foldEast = 0, foldSouth = 0) => {
    const u = (manifest.originLon + x / east) * side,
      v = (90 - manifest.originLat - z / north) * side;
    const i = Math.floor(u),
      j = Math.floor(v),
      fx = bend(u - i, foldEast),
      fz = bend(v - j, foldSouth);
    const b = line(i, j, fx),
      c = line(i, j + 1, fx);
    if (b === undefined || c === undefined) return;
    return b === c ? b : curve(line(i, j - 1, fx), b, c, line(i, j + 2, fx), fz);
  };
}
export async function coastalDem(center: Vec2, base: string) {
  const data = new Map<number, Uint8Array>();
  const pending: Promise<void>[] = [];
  const extent = horizon + (2 * north) / side;
  for (
    let lat = Math.floor(manifest.originLat + (center.z - extent) / north);
    lat <= manifest.originLat + (center.z + extent) / north;
    lat++
  ) {
    for (
      let lon = Math.floor(manifest.originLon + (center.x - extent) / east);
      lon <= manifest.originLon + (center.x + extent) / east;
      lon++
    ) {
      const key = name(lat, lon);
      if (!available.has(key)) continue;
      let tile = cache.get(key);
      if (!tile) {
        if (cache.size >= 8) cache.delete(cache.keys().next().value!);
        tile = readTile(base, key).catch(() => {
          cache.delete(key);
          return undefined;
        });
        cache.set(key, tile);
      }
      const id = (89 - lat) * 1000 + lon;
      pending.push(
        tile.then((bytes) => {
          if (bytes) data.set(id, bytes);
        }),
      );
    }
  }
  await Promise.all(pending);
  return sampler(data);
}
