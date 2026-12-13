import type { Vec2 } from '@aos/contracts';
import manifest from '@shared/data/world/mediterranean/manifest.json';
import tiles from './coastalTiles.json';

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

export type ElevationAt = (x: number, z: number) => number | undefined;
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
  return (x, z) => {
    const u = (manifest.originLon + x / east) * side,
      v = (90 - manifest.originLat - z / north) * side;
    const i = Math.floor(u),
      j = Math.floor(v),
      fx = u - i,
      fz = v - j;
    const a = sample(i, j),
      b = sample(i + 1, j),
      c = sample(i, j + 1),
      d = sample(i + 1, j + 1);
    if (a === undefined || b === undefined || c === undefined || d === undefined) return;
    return (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;
  };
}
export async function coastalDem(center: Vec2, base: string) {
  const data = new Map<number, Uint8Array>();
  const pending: Promise<void>[] = [];
  const extent = 10000;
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
