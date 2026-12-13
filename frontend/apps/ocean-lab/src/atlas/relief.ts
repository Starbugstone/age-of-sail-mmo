import type { Vec2 } from '@aos/contracts';
import manifest from '@shared/data/world/mediterranean/manifest.json';
import { type Coast, distance, ports } from './geography';

export const step = 8,
  side = 257,
  radius = ((side - 1) * step) / 2;
const apron = 44,
  width = side + 2 * apron;
function offset(i: number) {
  const n = i - (width - 1) / 2;
  return n * step + Math.sign(n) * Math.max(0, Math.abs(n) - (side - 1) / 2) ** 2 * 4;
}
const { sin, cos, min, max } = Math;
const east = 111320 * cos((manifest.originLat * Math.PI) / 180);
export function elevation(grid: Uint8Array, x: number, z: number) {
  const u = max(0, min(2640, (manifest.originLon + 7 + x / east) * 60));
  const v = max(0, min(1080, (manifest.originLat - 29 + z / 111320) * 60));
  const i = min(2639, Math.floor(u)),
    j = min(1079, Math.floor(v)),
    fx = u - i,
    fz = v - j;
  const k = j * 2641 + i;
  const at = (index: number) => (grid[index]! / 3) ** 2;
  return (at(k) * (1 - fx) + at(k + 1) * fx) * (1 - fz) + (at(k + 2641) * (1 - fx) + at(k + 2642) * fx) * fz;
}
export type Terrain = ReturnType<typeof relief>;
/** ETOPO1 relief. Shoreline blending and minor surface variation are fixed in chart metres. */
export function relief(center: Vec2, coast: Coast, grid: Uint8Array) {
  const quays = ports.filter((p) => distance(p, center) < 14000);
  const heights = new Float32Array(side * side),
    positions = new Float32Array(width * width * 3),
    colors = new Float32Array(width * width * 4),
    uv = new Float32Array(width * width * 2);
  const faces: number[] = [],
    sites: number[] = [];
  for (let j = 0; j < width; j++) {
    const dz = offset(j),
      z = center.z + dz;
    for (let i = 0; i < width; i++) {
      const dx = offset(i),
        x = center.x + dx,
        n = j * width + i;
      const d = coast.signedDistance(x, z);
      let h = max(-80, d * 0.25);
      const fleck = sin(0.053 * x + 0.062 * z) * sin(0.074 * z - 0.017 * x) + 0.55 * cos(0.25 * x + 0.15 * z);
      const ridge =
        0.48 + 0.22 * sin(0.002 * x + 0.003 * z) + 0.2 * cos(0.004 * z - 0.0013 * x) + 0.1 * sin(0.011 * x + 0.007 * z);
      if (d > 0) {
        const altitude = elevation(grid, x, z);
        let clearance = 520;
        let nearest;
        for (const q of quays) {
          const range = Math.hypot(q.x - x, q.z - z);
          if (range < clearance) {
            nearest = q;
            clearance = range;
          }
        }
        const rise = max(0, min(1, (clearance - 155) / 195));
        const weight = min(1, d / 800);
        const detail = 0.9 * fleck + sin(x * 0.013 + z * 0.007) * min(6, altitude * 0.04);
        h = min(0.75, d * 0.15) + rise * weight * max(0, altitude + detail + ridge * 4);
        // Use the chart grid for placement so that overlapping patches agree.
        if (d > 12 && x % 16 === 0 && z % 16 === 0 && Math.abs(dx) <= radius && Math.abs(dz) <= radius) {
          const seed = sin(x * 12.9898 + z * 78.233) * 43758.5453;
          const r = seed - Math.floor(seed);
          const extent = nearest ? 500 / nearest.town.rank ** 0.62 : 0;
          if (nearest && clearance > 157 && r < 0.9 * (1 - clearance / extent)) {
            const flat = nearest.town.lat < 34 || ['LB', 'IL', 'SY', 'PS'].includes(nearest.town.country);
            sites.push(dx, dz, h, flat ? 2 : 1, Math.abs(sin(x * 0.07 + z * 0.91)));
          } else if (clearance > 160 && d > 20 && r < 0.075 && sin(x * 0.017) + cos(z * 0.028) + fleck > 0.35) {
            sites.push(dx, dz, h, 0, r / 0.075);
          }
        }
      }
      positions.set([dx, h, dz], 3 * n);
      uv.set([dx / 64, dz / 64], 2 * n);
      const sand = max(0, min(1, 1 - d / 23)),
        stone = max(0, min(1, (ridge - 0.55) * 2 + fleck * 0.13));
      const shade = 0.88 + 0.06 * fleck + 0.07 * sin(0.022 * z + 0.038 * x);
      const dry = max(0, min(1, (-z - 220000) / 400000));
      colors.set(
        [
          (0.37 + 0.26 * dry + 0.21 * stone + 0.43 * sand) * shade,
          (0.465 + 0.09 * dry + 0.1 * stone + 0.29 * sand) * shade,
          (0.27 + 0.08 * dry + 0.15 * stone + 0.3 * sand) * shade,
          1,
        ],
        4 * n,
      );
      if (Math.abs(dx) <= radius && Math.abs(dz) <= radius) heights[(j - apron) * side + i - apron] = h;
      if (
        i &&
        j &&
        max(h, positions[3 * (n - width) + 1]!, positions[3 * (n - 1) + 1]!, positions[3 * (n - width - 1) + 1]!) > -12
      )
        faces.push(n - width - 1, n - width, n, n - width - 1, n, n - 1);
    }
  }
  return { center, heights, positions, colors, uv, indices: new Uint32Array(faces), sites: new Float32Array(sites) };
}
