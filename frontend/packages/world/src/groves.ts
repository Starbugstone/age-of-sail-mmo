import type { ElevationField } from './field';
import { distanceToLanding, type HarbourLayout } from './harbourLayout';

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
  for (let group = 0; group < 8; group++) {
    const cx = west + random() * size,
      cz = south + random() * size,
      turn = random() * Math.PI * 2;
    for (let i = 0; i < 16; i++) {
      const radius = 9 * Math.sqrt(i + 0.3),
        theta = i * 2.39996 + turn;
      const x = cx + Math.cos(theta) * radius + (random() - 0.5) * 5,
        z = cz + Math.sin(theta) * radius * 0.75 + (random() - 0.5) * 5;
      if (x < west || x >= west + size || z < south || z >= south + size) continue;
      const y = field.elevationAt(x, z);
      if (y < 5 || y > 190) continue;
      const dx = field.elevationAt(x + 4, z) - field.elevationAt(x - 4, z);
      const dz = field.elevationAt(x, z + 4) - field.elevationAt(x, z - 4);
      if (Math.hypot(dx, dz) > 7 || distanceToLanding(layouts, x, z) < 8) continue;
      const post =
        Math.round((z - field.bounds.minZ) / field.spacing) * field.width +
        Math.round((x - field.bounds.minX) / field.spacing);
      if ((field.surface[post]! & 15) < 4 || (y < 18 && field.surface[post]! >> 4 > 9)) continue;
      if (
        layouts.some(
          ({ port, parts }) =>
            Math.abs(x - port.quay.x) < 170 &&
            Math.abs(z - port.quay.z) < 170 &&
            parts.some((p) => Math.abs(p.x - x) < 12 && Math.abs(p.z - z) < 12),
        )
      )
        continue;
      trees.push({ x, z, scale: 0.82 + 0.66 * random(), angle: random() * Math.PI * 2, rank: random() });
    }
  }
  return trees;
}

export function oliveLod(distanceSquared: number, detail: number, rank: number) {
  if (
    detail < 0.7 ||
    distanceSquared > (1400 * detail) ** 2 ||
    rank > detail ||
    (distanceSquared > (750 * detail) ** 2 && rank > 0.48)
  )
    return -1;
  return distanceSquared < (170 * detail) ** 2 ? 0 : 1;
}
