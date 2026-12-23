import type { Vec2 } from '@aos/contracts';
import type { Masonry } from '../port/masonry';
import { nearElevation, radius, side, step } from './coastalMesh';
import type { Terrain } from './relief';
import { slab } from './shoreArt';
import { tideCourse, weed } from './tideLine';
import { iron, timber } from './townArchitecture';
import { lighter } from './townArt';
import type { Palette } from './townStyles';

interface Harbour extends Vec2 {
  rank: number;
  halfWidth: number;
  headingRad: number;
  palette: Palette;
}

interface Sounding extends Vec2 {
  d: number;
}

function crossing(a: Sounding, b: Sounding) {
  const ratio = a.d / (a.d - b.d);
  return { x: a.x + (b.x - a.x) * ratio, z: a.z + (b.z - a.z) * ratio };
}

/** Contour the same SW–NE triangles as the terrain and return the inward
 * normal. Only the small waterfront portion of the near grid is visited. */
export function shoreline(
  a: Sounding,
  b: Sounding,
  c: Sounding,
): (Vec2 & { nx: number; nz: number; length: number }) | undefined {
  const wet = a.d <= 0;
  const bWet = b.d <= 0,
    cWet = c.d <= 0;
  if (wet === bWet) {
    if (wet === cWet) return;
    return shoreline(c, a, b);
  }
  if (wet === cWet) return shoreline(b, c, a);
  const p = crossing(a, b),
    q = crossing(a, c);
  const dx = q.x - p.x,
    dz = q.z - p.z,
    length = Math.hypot(dx, dz);
  if (length < 0.04) return;
  const dir = wet ? -1 : 1;
  return { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2, nx: (-dir * dz) / length, nz: (dir * dx) / length, length };
}

/** The seaward and the landward face of one block. */
function sides(
  m: Masonry,
  color: number,
  w: number,
  low: number,
  high: number,
  sea: number,
  land: number,
  shade: number,
) {
  const a = w / 2;
  m.face(color, [-a, low, sea], [a, low, sea], [a, high, sea], [-a, high, sea], shade);
  m.face(color, [a, low, land], [-a, low, land], [-a, high, land], [a, high, land], shade);
}

function stage(m: Masonry, wide: boolean) {
  const w = wide ? 3.8 : 2.45;
  m.box(timber, 0, 0.86, -4.13, w, 0.42, 6.4);
  for (let i = 0; i < 15; i++) m.box(0xa56538, 0, 1.13, -1.32 - i * 0.42, w + 0.29, 0.17, 0.4, 0.85 + (i % 3) * 0.1);
  for (const dir of [-1, 1]) {
    const x = dir * (w / 2 - 0.16);
    for (const z of [-2.64, -4.88, -7.16]) {
      m.box(timber, x, 0, z, 0.35, 3.8, 0.35);
      m.box(iron, x, 1.66, z, 0.39, 0.15, 0.39);
    }
    if (wide) {
      m.box(0xbc844e, dir * 0.99, 1.85, -3.22, 1.25, 1.3, 1.45);
      for (const band of [-0.38, 0.38]) m.box(iron, dir * 0.99 + band, 1.85, -3.22, 0.09, 1.33, 1.49);
    }
  }
  const post = -w / 2 + 0.16;
  m.box(timber, post, 2.4, -7.16, 0.19, 2.14, 0.19);
  m.box(iron, post, 3.98, -7.16, 0.46, 0.19, 0.46);
  m.box(0xbc9546, post, 3.6, -7.16, 0.32, 0.63, 0.32);
  return post;
}

export function outerQuay(
  m: Masonry,
  { center, colors, heights }: Pick<Terrain, 'center' | 'colors' | 'heights'>,
  harbour: Harbour,
  lamps?: Masonry,
  /** Dresses each stretch of the edge. `true`: a stage takes the water in front of it. */
  dress?: (edge: Vec2 & { nx: number; nz: number; length: number }, taken: boolean) => void,
) {
  if (harbour.rank > 3) return;
  const extent = [0, 332, 209, 127][harbour.rank]!;
  const c = Math.cos(harbour.headingRad),
    s = Math.sin(harbour.headingRad);
  const p = harbour.palette;
  const low = (n: number) => Math.max(-radius, Math.floor((n - extent) / step) * step);
  const post = (x: number, z: number) => ({
    x,
    z,
    d: colors[4 * (((z + radius) / step) * side + (x + radius) / step)]!,
  });
  const stages: Vec2[] = [];
  for (let z = low(harbour.z); z < Math.min(radius, harbour.z + extent); z += step) {
    for (let x = low(harbour.x); x < Math.min(radius, harbour.x + extent); x += step) {
      const dx = x - harbour.x,
        dz = z - harbour.z;
      const along = dx * s + dz * c;
      if (dx * dx + dz * dz > extent * extent || along > extent * 0.6) continue;
      const a = post(x, z),
        b = post(x + step, z),
        d = post(x + step, z + step),
        e = post(x, z + step);
      if (Math.min(a.d, b.d, d.d, e.d) > 0 || Math.max(a.d, b.d, d.d, e.d) <= 0) continue;
      const seed = Math.abs(Math.sin((x + center.x) * 0.046 + (z + center.z) * 0.179));
      let dock = false;
      for (const face of [shoreline(a, b, d), shoreline(a, d, e)]) {
        if (!face) continue;
        const { x: u, z: v, nx, nz, length } = face;
        const cross = (u - harbour.x) * c - (v - harbour.z) * s;
        if (Math.abs(cross) < harbour.halfWidth - 2 && Math.abs(along) < 14) continue;
        const yaw = Math.atan2(nx, nz);
        m.place(u, v, yaw, () => {
          // Only what the sea or the far side of a mole can see: the rest is buried.
          sides(m, weed, length + 0.37, -2.36, 1.16, -1.19, 4.91, 0.88);
          tideCourse(m, p.paving, 0, 0.74, -1.23, length + 0.15, 0.91, 0.5, 0.73 + seed * 0.22);
          const top = 1.335 + seed * 0.012;
          sides(m, p.stone, length + 0.2, top - 0.21, top, -1.595, 5.135, 0.77);
          m.face(
            p.stone,
            [-length / 2 - 0.1, top, -1.595],
            [length / 2 + 0.1, top, -1.595],
            [length / 2 + 0.1, top, 5.135],
            [-length / 2 - 0.1, top, 5.135],
            0.77,
          );
          if (length > 3.1) slab(m, timber, 0, -1.57, 0.41, 0.42, -1.4, 1.935);
        });
        // Sample an absolute lattice so the scene survives tile rebases.
        const axis = Math.abs(nz) > Math.abs(nx) ? x + center.x : z + center.z;
        if (Math.abs(u) > radius - 20 || Math.abs(v) > radius - 20) continue;
        // Stages stand every 48 m with a lighter to one side: small craft lie between them.
        const between = ((axis % 48) + 48) % 48;
        dress?.(face, between < 16 || between > 32);
        if (dock || between || length < 2 || stages.some((t) => Math.hypot(t.x - u, t.z - v) < 28)) continue;
        const submerged = (t: number) =>
          nearElevation(heights, (u - nx * 7 + nz * t + radius) / step, (v - nz * 7 - nx * t + radius) / step) < -0.45;
        if (!submerged(-9) || !submerged(0) || !submerged(9)) continue;
        dock = true;
        stages.push(face);
        m.place(u, v, yaw, () => {
          const light = stage(m, seed > 0.6);
          lamps?.place(u, v, yaw, () => lamps.box(0xffe6a1, light, 3.6, -7.16, 0.36, 0.63, 0.36));
          m.place(
            seed > 0.5 ? 7.53 : -7.53,
            -5.7,
            0.12 - seed * 0.23,
            () => lighter(m, seed < 0.7 ? p.banner : p.shutter, seed > 0.29),
            1.6,
          );
        });
      }
    }
  }
}
