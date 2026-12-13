import type { ElevationAt } from './coastalDem';
import type { Vec2 } from '@aos/contracts';
import manifest from '@shared/data/world/mediterranean/manifest.json';
import { type Coast, distance, ports } from './geography';

export async function loadGrid() {
  const response = await fetch(new URL('./elevation.bin', import.meta.url));
  if (!response.ok || !response.body) throw new Error('Missing elevation grid');
  const bytes = new Uint8Array(
    await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(),
  );
  if (bytes.length !== 2641 * 1081) throw new Error('Invalid elevation grid');
  return bytes;
}

export const step = 8,
  side = 257,
  radius = ((side - 1) * step) / 2;
const apron = 88,
  width = side + 2 * apron;
function offset(i: number) {
  const n = i - (width - 1) / 2;
  const outer = Math.abs(n) - (side - 1) / 2;
  if (outer <= 0) return n * step;
  // Resolve barrier beaches in the tactical view. Align the middle band
  // with the 512 m patch shift so the same trees survive an origin change.
  return Math.sign(n) * (radius + outer * 32 + Math.max(0, outer - 64) ** 2 * 10);
}
const { sin, cos, min, max } = Math;
// Continuous patches anchored in world metres. Crossing two sine waves leaves
// a regular plaid on steep faces where the rock colour covers the whole slope.
function grain(i: number, j: number) {
  let h = Math.imul(i, 0x1f123bb5) ^ Math.imul(j, 0x5f356495);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return (h ^ (h >>> 16)) / 2147483648;
}
function pigment(u: number, v: number) {
  const i = Math.floor(u),
    j = Math.floor(v);
  const a = u - i,
    b = v - j;
  const s = a * a * (3 - 2 * a),
    t = b * b * (3 - 2 * b);
  const first = grain(i, j) * (1 - s) + grain(i + 1, j) * s;
  const second = grain(i, j + 1) * (1 - s) + grain(i + 1, j + 1) * s;
  return first * (1 - t) + second * t;
}
const east = 111320 * cos((manifest.originLat * Math.PI) / 180);
export function elevation(grid: Uint8Array, x: number, z: number) {
  const u = max(0, min(2640, (manifest.originLon + 7 + x / east) * 60));
  const v = max(0, min(1080, (manifest.originLat - 29 + z / 111320) * 60));
  const i = min(2639, Math.floor(u)),
    j = min(1079, Math.floor(v)),
    fx = u - i,
    fz = v - j;
  const k = j * 2641 + i;
  const at = (index: number) => (grid[index]! > 160 ? 0 : (grid[index]! / 2) ** 2);
  return (at(k) * (1 - fx) + at(k + 1) * fx) * (1 - fz) + (at(k + 2641) * (1 - fx) + at(k + 2642) * fx) * fz;
}
export type Terrain = ReturnType<typeof relief>;
/** Detailed elevation near the coast with ETOPO1 as a fallback. */
export function relief(center: Vec2, coast: Coast, grid: Uint8Array, dem?: ElevationAt) {
  const quays = ports.filter((p) => distance(p, center) < 14000);
  const heights = new Float32Array(side * side),
    positions = new Float32Array(width * width * 3),
    colors = new Float32Array(width * width * 4),
    uv = new Float32Array(width * width * 2);
  const candidates: number[] = [];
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
      const fleck = pigment(0.043 * x + 0.019 * z, 0.043 * z - 0.019 * x);
      const ridge =
        0.48 + 0.22 * sin(0.002 * x + 0.003 * z) + 0.2 * cos(0.004 * z - 0.0013 * x) + 0.1 * sin(0.011 * x + 0.007 * z);
      const grove = 0.82 * pigment(0.006 * x - 0.004 * z, 0.006 * z + 0.004 * x) + 0.18 * fleck;
      let marsh = 0;
      if (d > 0) {
        const measured = dem?.(x, z);
        const altitude = measured ?? elevation(grid, x, z);
        let clearance = 520;
        let nearest;
        for (const q of quays) {
          const range = Math.hypot(q.x - x, q.z - z);
          if (range < clearance) {
            nearest = q;
            clearance = range;
          }
        }
        const edge = max(0, min(1, (clearance - 155) / 245));
        const rise = edge * edge * (3 - 2 * edge);
        // Taper only the final pixel at the shore. A wide blend wipes out headlands.
        const weight = min(1, d / (measured === undefined ? 460 : 72));
        marsh = min(1, max(0, (6 - altitude) / 5));
        const detail =
          measured === undefined
            ? fleck * min(3, altitude * 0.018) +
              (ridge - 0.5) * min(48, altitude * 0.17) +
              sin(x * 0.013 + z * 0.007) * min(6, altitude * 0.04)
            : 0;
        const dunes = marsh * min(1, d / 25) * (0.85 + 0.9 * grove + 0.33 * fleck + 0.6 * ridge);
        h = min(0.75, d * 0.15) + rise * max(0, weight * (max(0, altitude - 0.75) + detail) + dunes);
        // Use the chart grid for placement so that overlapping patches agree.
        const range = max(Math.abs(dx), Math.abs(dz));
        if (d > 10 && x % 16 === 0 && z % 16 === 0 && range <= 3072) {
          const seed = sin(x * 12.9898 + z * 78.233) * 43758.5453;
          const r = seed - Math.floor(seed);
          const extent = nearest ? 500 / nearest.town.rank ** 0.62 : 0;
          if (range <= radius && nearest && clearance > 157 && r < min(0.82, 1.35 * (1 - clearance / extent))) {
            const flat = nearest.town.lat < 34 || ['LB', 'IL', 'SY', 'PS'].includes(nearest.town.country);
            candidates.push(n, flat ? 2 : 1, Math.abs(sin(x * 0.07 + z * 0.91)));
          } else if (clearance > 160 && h < 1750) {
            const dry = max(0, min(1, (-z - 220000) / 400000));
            const canopy = max(0, grove + 0.16 + fleck * 0.13 - dry * 0.36);
            const probability = min(0.6, canopy * 0.45) * (range <= radius ? 1 : min(1, (3072 - range) / 650));
            if (d > 22 && r < probability) candidates.push(n, range <= radius ? 0 : 3, r / probability);
            else if (range <= radius && marsh > 0.4 && d < 46 && r < 0.44 && grove > -0.24)
              candidates.push(n, 4, r / 0.44);
          }
        }
      }
      positions.set([dx, h, dz], 3 * n);
      uv.set([dx / 64 + 0.13 * grove, dz / 64 + 0.25 * ridge], 2 * n);
      const sand = max(0, min(1, 1 - d / (12 + ridge * 20))),
        stone = max(0, min(1, (ridge - 0.55) * 2 + fleck * 0.13));
      const shade = 0.84 + 0.055 * fleck - 0.21 * grove + 0.12 * (ridge - 0.5) + 0.07 * cos(0.006 * z - 0.009 * x);
      const bank = marsh * (1 - min(1, d / 65));
      const hay = marsh * max(0, 0.28 - grove);
      const dry = max(0, min(1, (-z - 220000) / 400000));
      colors.set(
        [
          (0.37 + 0.26 * dry + 0.21 * stone + 0.43 * sand + 0.13 * hay - 0.09 * bank) * shade,
          (0.465 + 0.09 * dry + 0.1 * stone + 0.29 * sand + 0.05 * hay - 0.06 * bank) * shade,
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
  // Shade the actual slope. Rocky faces take lighter seams and darker gullies;
  // high ground picks up the blue of the maritime haze.
  const slopes = new Float32Array(width * width);
  for (let j = 1; j < width - 1; j++) {
    for (let i = 1; i < width - 1; i++) {
      const n = j * width + i,
        k = n * 3,
        h = positions[k + 1]!;
      if (h <= 0) continue;
      const sx = (positions[k + 4]! - positions[k - 2]!) / (positions[k + 3]! - positions[k - 3]!);
      const sz =
        (positions[k + 1 + 3 * width]! - positions[k + 1 - 3 * width]!) /
        (positions[k + 2 + 3 * width]! - positions[k + 2 - 3 * width]!);
      const slope = Math.hypot(sx, sz);
      slopes[n] = slope;
      const x = center.x + positions[k]!,
        z = center.z + positions[k + 2]!;
      const outcrop = pigment(0.009 * x + 0.004 * z, 0.009 * z - 0.004 * x);
      const seam = 0.09 * pigment(0.014 * x - 0.009 * z, h * 0.055 + outcrop * 0.7);
      const crag = max(0, min(1, (slope - 0.24 + seam) * 1.8));
      const haze = min(0.32, h * 0.0007);
      const tone = 0.61 + seam + 0.095 * outcrop;
      const c = n * 4;
      colors[c] = colors[c]! * (1 - crag) + tone * crag;
      colors[c + 1] = colors[c + 1]! * (1 - crag) + (tone - 0.055) * crag + haze * 0.24;
      colors[c + 2] = colors[c + 2]! * (1 - crag) + (tone - 0.12) * crag + haze;
    }
  }
  for (let i = 0; i < candidates.length; i += 3) {
    const n = candidates[i]!,
      kind = candidates[i + 1]!,
      r = candidates[i + 2]!;
    if (slopes[n]! > (kind === 1 || kind === 2 ? 0.28 : 0.65)) continue;
    const k = 3 * n;
    sites.push(positions[k]!, positions[k + 2]!, positions[k + 1]!, kind, r);
    for (const delta of [0, 1, -1, width, -width]) {
      const dim = kind >= 3 ? (delta === 0 ? 0.76 : 0.97) : delta === 0 ? 0.52 : 0.81;
      for (let channel = 0; channel < 3; channel++) {
        const c = 4 * (n + delta) + channel;
        colors[c] = colors[c]! * dim;
      }
    }
  }
  return { center, heights, positions, colors, uv, indices: new Uint32Array(faces), sites: new Float32Array(sites) };
}
