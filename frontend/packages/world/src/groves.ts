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
      const post =
        Math.round((z - field.bounds.minZ) / field.spacing) * field.width +
        Math.round((x - field.bounds.minX) / field.spacing);
      const sand = field.surface[post]! >> 4,
        scrub = field.surface[post]! & 15;
      const rootedBench = y >= 11 && sand <= 12 && scrub >= 6;
      if (scrub < 2 || (y < 18 && sand > 9 && !rootedBench)) continue;
      if (layouts.some(({ parts }) => parts.some((p) => Math.abs(p.x - x) < 12 && Math.abs(p.z - z) < 12))) continue;
      trees.push({ x, z, scale: 0.82 + 0.66 * random(), angle: random() * Math.PI * 2, rank: random() });
    }
  }
  return trees;
}

export const oliveCaps = [30, 115] as const;
