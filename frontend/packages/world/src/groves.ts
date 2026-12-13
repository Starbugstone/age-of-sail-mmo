import type { ElevationField } from './field';
import { distanceToLanding, type HarbourLayout } from './harbourLayout';

// Cultivated flanks above Cala Velastra, the salt village and the sheltered benches at Capo dei Franti.
const coastalBenches = [
  [190, 95],
  [35, 115],
  [224, 139],
  [165, 201],
  [2217, -1437],
  [2214, -1340],
  [2220, -1390],
  [2264, -1353],
  [-427, 928],
  [-211, 932],
  [1189, -49],
  [1251, -28],
] as const;
/** Small groups on sheltered, cultivable benches. Keep the visual catalogue separate from the baked region. */
export function oliveGrove(field: ElevationField, tile: number, layouts: readonly HarbourLayout[]) {
  const trees: { x: number; z: number; scale: number; angle: number; rank: number }[] = [];
  if (field.tileMax[tile]! < 4) return trees;
  const size = field.region.chunkSize;
  const west = field.bounds.minX + (tile % field.columns) * size;
  const south = field.bounds.minZ + Math.floor(tile / field.columns) * size;
  let seed = (field.region.placement.seed ^ Math.imul(tile + 1, 0x68bc21eb)) >>> 0;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const benches =
    field.region.regionId === 'lab-region'
      ? coastalBenches.filter(([x, z]) => x >= west && x < west + size && z >= south && z < south + size)
      : [];
  for (let group = 0; group < 8 + benches.length; group++) {
    const bench = benches[group - 8];
    const cx = bench?.[0] ?? west + random() * size,
      cz = bench?.[1] ?? south + random() * size,
      turn = random() * Math.PI * 2;
    for (let i = 0; i < 16; i++) {
      const radius = 9 * Math.sqrt(i + 0.3),
        theta = i * 2.39996 + turn;
      const x = cx + Math.cos(theta) * radius + (random() - 0.5) * 5,
        z = cz + Math.sin(theta) * radius * 0.75 + (random() - 0.5) * 5;
      if (x < west || x >= west + size || z < south || z >= south + size) continue;
      const y = field.elevationAt(x, z);
      if (y < 4 || y > 255) continue;
      const dx = field.elevationAt(x + 4, z) - field.elevationAt(x - 4, z);
      const dz = field.elevationAt(x, z + 4) - field.elevationAt(x, z - 4);
      if (Math.hypot(dx, dz) > 8.8 || distanceToLanding(layouts, x, z) < 8) continue;
      const soil = vegetationPost(field, x, z);
      const sand = soil >> 4,
        scrub = soil & 15;
      const rootedBench = y >= 11 && sand <= 12 && scrub >= 6;
      if (scrub < 2 || (y < 18 && sand > 9 && !rootedBench)) continue;
      if (layouts.some(({ parts }) => parts.some((p) => Math.abs(p.x - x) < 12 && Math.abs(p.z - z) < 12))) continue;
      trees.push({ x, z, scale: 0.82 + 0.66 * random(), angle: random() * Math.PI * 2, rank: random() });
    }
  }
  return trees;
}

export const oliveCaps = [30, 115] as const;

/** Sample only in-region posts. Outside an edge a flat index can wrap to the next row. */
export function vegetationPost(f: ElevationField, x: number, z: number) {
  const { minX, minZ, maxX, maxZ } = f.bounds;
  if (x < minX || z < minZ || x >= maxX || z >= maxZ) return 0;
  return f.surface[Math.round((z - minZ) / f.spacing) * f.width + Math.round((x - minX) / f.spacing)]!;
}

/** Wind-exposed ridges carry scattered pines. On the sheltered side, groups
 * follow the contour rather than forming an even scatter over the mountain. */
export function pineStand(f: ElevationField, x: number, z: number, rank: number, random: () => number) {
  const y = f.elevationAt(x, z);
  if (y < 13 || y > 235 || rank > 0.62) return [];
  const gx = f.elevationAt(x + 6, z) - f.elevationAt(x - 6, z);
  const gz = f.elevationAt(x, z + 6) - f.elevationAt(x, z - 6);
  const angle = Math.atan2(-gx, gz) + (random() - 0.5) * 0.5;
  const along = Math.cos(angle),
    across = Math.sin(angle);
  const cover = (vegetationPost(f, x, z) & 15) / 15;
  const shelter = cover - Math.hypot(gx, gz) / 36 - Math.max(0, y - 100) / 350;
  if (shelter < 0.28) return [];
  const stand = [];
  const count = Math.min(12, Math.round(2 + 17 * (shelter - 0.28)));
  const phase = random() * Math.PI * 2;
  for (let k = 0; k < count; k++) {
    const theta = k * 2.39996 + phase;
    const u = Math.sqrt(k + 1) * (11 + random() * 5) * Math.cos(theta);
    const v = Math.sqrt(k + 1) * (6 + random() * 4) * Math.sin(theta);
    const px = x + u * along - v * across,
      pz = z + u * across + v * along;
    const py = f.elevationAt(px, pz);
    const soil = vegetationPost(f, px, pz);
    if (py < 9 || Math.abs(py - y) > 13 || (soil & 15) < 5 || (py < 16 && soil >> 4 > 9)) continue;
    const dx = f.elevationAt(px + 4, pz) - f.elevationAt(px - 4, pz);
    const dz = f.elevationAt(px, pz + 4) - f.elevationAt(px, pz - 4);
    if (Math.hypot(dx, dz) > f.region.placement.pine.maxSlope * 8) continue;
    stand.push({ x: px, z: pz, scale: 0.74 + random() * 0.59, rank: rank * 0.66 + random() * 0.29 });
  }
  return stand;
}
