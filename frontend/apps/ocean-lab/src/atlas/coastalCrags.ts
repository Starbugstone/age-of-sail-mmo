import { ramp } from '@aos/contracts';
import { pigment } from './coastalCover';

/**
 * Rock that stands clear of the slope: buttresses under a cliff, sea stacks, arches, caves and
 * the rubble at their feet. Every crag is a different shape, built bed by bed in the terrain
 * worker and merged into one mesh of the land's own material, so its strata line up with the
 * cliff behind it.
 *
 * Nothing here may stand in water a hull can use. Depth is a quarter of the distance to the
 * charted shoreline and the shallowest hull draws 1.3 m, so no ship comes within 5 m of it. A
 * crag therefore reaches at most `reefM` past the waterline. Visual only: nothing collides.
 */
export const reefM = 4.5;

const { atan2, ceil, cos, floor, hypot, max, min, PI, sin } = Math;
const tau = 2 * PI;

/** Metres from the middle of the patch within which crags are built. They sink from view before that. */
export const cragRange = 1984;

/** The ground around a patch, by metres from its middle. */
export interface CragSite {
  /** Metres to the waterline, positive on land. */
  shore(x: number, z: number): number;
  /** Drawn height of the ground. */
  ground(x: number, z: number): number;
  /** Metres to the nearest building, road or quay. */
  room(x: number, z: number): number;
  /** 0–1: broken rock of the region. */
  craggy(x: number, z: number): number;
  /** 1 at the head of a cove, -1 on a point. */
  cove(x: number, z: number): number;
}

export interface CragMesh {
  positions: Float32Array;
  normals: Float32Array;
  /** Distance to the shore, light, unused, and -2 to mark bare rock. */
  colors: Float32Array;
  /** Metres a corner sinks to disappear into the ground. */
  sink: Float32Array;
  indices: Uint32Array;
  /** Indices up to the end of the crags of each preset. */
  counts: number[];
}

function roll(i: number, j: number, salt: number) {
  let h = Math.imul(i ^ (salt * 7919), 0x1f123bb5) ^ Math.imul(j + salt * 104729, 0x5f356495);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 13), 0x2c1b3c6d);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

type Tier = 0 | 1 | 2;
class Part {
  positions: number[] = [];
  colors: number[] = [];
  sink: number[] = [];
  indices: number[] = [];
  get size() {
    return this.positions.length / 3;
  }
  point(x: number, y: number, z: number, shore: number, light: number, sink: number) {
    this.positions.push(x, y, z);
    this.colors.push(shore, light, 0, -2);
    this.sink.push(max(0.01, sink));
  }
  quad(a: number, b: number, c: number, d: number) {
    this.indices.push(a, c, b, b, c, d);
  }
}

interface Mass {
  x: number;
  z: number;
  /** Half extents along and across `yaw`, and height above the ground at the middle. */
  a: number;
  b: number;
  tall: number;
  yaw: number;
  beds: number;
  sides: number;
  /** Share of the footprint left at the top. */
  crown: number;
  /** Metres the top leans out along `yaw` and across it. */
  lean: readonly [number, number];
  seed: number;
}

/** A mass of rock in level beds. Each bed keeps its own broken outline and steps back or juts out. */
function mass(part: Part, site: CragSite, m: Mass) {
  const { x, z, a, b, tall, yaw, beds, sides, crown, lean, seed } = m;
  const c = cos(yaw),
    s = sin(yaw);
  const middle = max(-1, site.ground(x, z));
  const start = part.size;
  const shore = site.shore(x, z);
  // One corner in two or three breaks the outline into flat faces.
  const corner = Array.from({ length: sides }, (_, i) => ({
    angle: ((i + 0.62 * (roll(i, 3, seed) - 0.5)) * tau) / sides,
    reach: 0.8 + 0.42 * roll(i, 11, seed),
    // The crest is broken: each corner stops at a height of its own.
    crest: 1 - 0.42 * roll(i, 77, seed),
  }));
  const foot = corner.map(({ angle, reach }) => {
    const u = a * reach * cos(angle),
      v = b * reach * sin(angle);
    return site.ground(x + c * u - s * v, z + s * u + c * v);
  });
  const root = min(middle, ...foot) - 2.5;
  let ring = 0;
  const heights: number[] = [0];
  for (let k = 0; k < beds; k++) heights.push(heights[k]! + 0.6 + 0.9 * roll(k, 29, seed));
  const total = heights[beds]!;
  for (let k = 0; k <= beds; k++) {
    const last = k === beds;
    // The foot of the lowest bed, then the head of each bed and the foot of the next.
    for (const head of k === 0 ? [true] : last ? [true] : [true, false]) {
      const t = heights[k]! / total;
      const bed = head && k ? k - 1 : k;
      const taper = 1 - (1 - crown) * t ** 1.35;
      const step = 0.9 + 0.2 * roll(bed, 41, seed);
      // The swell undercuts a stack at the waterline.
      const y = k === 0 ? root : middle + tall * t;
      for (const [i, { angle, reach, crest }] of corner.entries()) {
        const chip = 0.88 + 0.24 * roll(i, bed * 5 + 2, seed) - (head && k ? 0.035 : 0);
        const r = reach * taper * step * chip;
        const u = a * r * cos(angle) + lean[0] * t,
          v = b * r * sin(angle) + lean[1] * t;
        const lift = k ? tall * t * t * (crest - 1) + tall * 0.075 * (roll(i, k * 3 + (head ? 0 : 1), seed) - 0.5) : 0;
        const px = x + c * u - s * v,
          pz = z + s * u + c * v;
        const under = head ? 0 : 0.4;
        part.point(px, y + lift, pz, shore, k === 0 ? 0 : 0.55 + 0.45 * t - under, y + lift - root);
      }
      if (ring) {
        const from = start + (ring - 1) * sides,
          to = from + sides;
        for (let i = 0; i < sides; i++) {
          const j = (i + 1) % sides;
          part.quad(from + i, from + j, to + i, to + j);
        }
      }
      ring++;
    }
  }
  const rim = start + (ring - 1) * sides;
  const top = middle + tall * (0.8 + 0.2 * roll(5, 5, seed));
  part.point(x + c * lean[0] - s * lean[1], top, z + s * lean[0] + c * lean[1], shore, 1, top - root);
  const apex = part.size - 1;
  for (let i = 0; i < sides; i++) part.indices.push(rim + i, apex, rim + ((i + 1) % sides));
}

/** A natural arch: a bent beam of rock with both ends sunk in the ground or the shallows. */
function arch(
  part: Part,
  site: CragSite,
  at: { x: number; z: number; yaw: number; half: number; tall: number; thick: number; seed: number; dark?: boolean },
) {
  const { x, z, yaw, half, tall, thick, seed } = at;
  const c = cos(yaw),
    s = sin(yaw);
  const shore = site.shore(x, z);
  const base = min(site.ground(x + c * half, z + s * half), site.ground(x - c * half, z - s * half), 0) - 2;
  const spans = 9,
    sides = 7;
  const start = part.size;
  for (let i = 0; i <= spans; i++) {
    const t = (i / spans) * PI;
    const along = -half * cos(t) * (1 + 0.06 * (roll(i, 1, seed) - 0.5)),
      up = base + (tall - base) * sin(t) ** 0.72;
    // Legs spread at the foot, and the beam is thinnest over the crown.
    const girth = thick * (0.74 + 0.5 * Math.abs(cos(t)) ** 2) * (0.88 + 0.26 * roll(i, 2, seed));
    const nx = -cos(t),
      ny = sin(t);
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * tau + 0.3 * roll(k, 7, seed);
      const r = girth * (0.82 + 0.36 * roll(i, k + 9, seed));
      const out = r * cos(a),
        deep = 1.25 * r * sin(a);
      const u = along + nx * out,
        y = up + ny * out;
      const inner = cos(a) < -0.2 ? 0.45 : 0;
      part.point(x + c * u - s * deep, y, z + s * u + c * deep, shore, 0.3 + 0.7 * max(0, ny) - inner, y - base);
    }
    if (!i) continue;
    const from = start + (i - 1) * sides,
      to = from + sides;
    for (let k = 0; k < sides; k++) {
      const n = (k + 1) % sides;
      part.quad(from + n, from + k, to + n, to + k);
    }
  }
}

/** The dark of a sea cave: a hood of rock with an unlit back wall. */
function cave(
  part: Part,
  site: CragSite,
  at: { x: number; z: number; yaw: number; half: number; tall: number; seed: number },
) {
  const { x, z, yaw, half, tall, seed } = at;
  arch(part, site, { ...at, thick: 0.42 * half });
  const c = cos(yaw),
    s = sin(yaw);
  const start = part.size;
  const steps = 7;
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * PI;
    const u = -half * cos(t) * 0.98;
    const y = -1 + (tall + 1) * sin(t) ** 0.72;
    // Black in the shader: far below any shade of open rock.
    part.point(x + c * u, y, z + s * u, site.shore(x, z), -2.4 - 0.2 * roll(i, 1, seed), y + 1.5);
  }
  for (let i = 1; i < steps; i++) part.indices.push(start, start + i, start + i + 1, start, start + i + 1, start + i);
}

/** Every crag of a patch. `site` answers in metres from its middle. */
export function crags(center: { x: number; z: number }, site: CragSite): CragMesh {
  const parts = [new Part(), new Part(), new Part()] as const;
  const pitch = 30;
  const first = (v: number) => ceil((v - cragRange) / pitch),
    last = (v: number) => floor((v + cragRange) / pitch);
  for (let j = first(center.z); j <= last(center.z); j++)
    for (let i = first(center.x); i <= last(center.x); i++) {
      // Fixed to the chart, so the same rock stands there from every patch.
      const x = (i + 0.8 * (roll(i, j, 1) - 0.5)) * pitch - center.x,
        z = (j + 0.8 * (roll(i, j, 2) - 0.5)) * pitch - center.z;
      const d = site.shore(x, z);
      if (d < 1.5 || d > 420) continue;
      const craggy = site.craggy(x, z);
      const pick = roll(i, j, 3),
        r = roll(i, j, 4),
        q = roll(i, j, 5);
      const seed = floor(4e6 * roll(i, j, 6));
      if (craggy < 0.12) continue;
      const h = site.ground(x, z);
      const gap = 24;
      const sx = (site.ground(x + gap, z) - site.ground(x - gap, z)) / (2 * gap),
        sz = (site.ground(x, z + gap) - site.ground(x, z - gap)) / (2 * gap);
      const slope = hypot(sx, sz);
      const lot = roll(i, j, 7);
      const tier: Tier = lot < 0.24 ? 0 : lot < 0.62 ? 1 : 2;
      const part = parts[tier];
      const contour = atan2(sx, -sz) + 0.5 * (q - 0.5);
      if (d < 34) {
        // Shoreline. The steeper the ground behind, the more rock has come down.
        const inland = {
          x: (site.shore(x + 6, z) - site.shore(x - 6, z)) / 12,
          z: (site.shore(x, z + 6) - site.shore(x, z - 6)) / 12,
        };
        const norm = hypot(inland.x, inland.z) || 1;
        const behind = site.ground(x + (75 * inland.x) / norm, z + (75 * inland.z) / norm);
        const cove = site.cove(x, z);
        const rough = craggy * ramp(5, 34, behind) * (1 - 0.85 * max(0, cove)) + 0.3 * craggy * max(0, -cove);
        if (pick > 0.92 * rough) continue;
        const along = atan2(inland.x, -inland.z);
        const free = site.room(x, z);
        const point = cove < -0.35 && d < 22;
        if (point && q < 0.16 && free > 40) {
          const half = min(9, (d + reefM) / 1.35) * (0.85 + 0.15 * r);
          if (half > 5) {
            arch(part, site, {
              x,
              z,
              yaw: atan2(inland.z, inland.x),
              half: half * 0.8,
              tall: h + half * (1.25 + 0.5 * r),
              thick: 0.34 * half,
              seed,
            });
            continue;
          }
        }
        if (!point && d < 16 && behind > 26 && q > 0.86 && free > 40) {
          cave(part, site, { x, z, yaw: along, half: 5.5 + 4 * r, tall: h + 7 + 5 * r, seed });
          continue;
        }
        const stack = point && q < 0.62;
        const size = stack ? (4.5 + 6.5 * r) * min(1, 0.4 + behind / 34) : 5.5 + 9.5 * r * min(1, behind / 40);
        // Reach no further over the water than the shallowest keel allows.
        const across = min(size * (stack ? 0.85 : 0.72), (d + reefM) / 1.56),
          length = stack ? min(size, (d + reefM) / 1.56) : size * (1.1 + 0.6 * q);
        if (across < 2.4 || free < 1.3 * length) continue;
        // A long crag must keep to the shore at both of its ends as well.
        const ends = [-1.3, 1.3].every(
          (e) => site.shore(x + e * length * cos(along), z + e * length * sin(along)) > across * 1.3 - reefM,
        );
        const span = ends ? length : min(length, across);
        const tall = stack ? size * (1.5 + 1.5 * q) : min(1.6 + 0.42 * behind, size * (0.7 + 0.95 * q));
        mass(part, site, {
          x,
          z,
          a: span,
          b: across,
          tall,
          yaw: along,
          beds: stack ? 5 : 4,
          sides: 9,
          crown: stack ? 0.46 + 0.2 * q : 0.4,
          // Never out over the water.
          lean: [0.5 * size * (r - 0.5), -0.3 * across * q],
          seed,
        });
        continue;
      }
      // Ledges and buttresses on the faces above.
      const steep = ramp(0.42, 0.85, slope);
      const outcrop = pigment((x + center.x) / 190, (z + center.z) / 190 + 60);
      if (pick > craggy * steep * (0.1 + 0.28 * outcrop)) continue;
      const size = (9 + 19 * r) * (0.7 + 0.5 * steep);
      if (site.room(x, z) < 1.5 * size + 8) continue;
      mass(part, site, {
        x,
        z,
        a: size * (1 + 0.8 * q),
        b: size * 0.54,
        tall: size * (0.42 + 0.46 * q),
        yaw: contour,
        beds: 3,
        sides: 7,
        crown: 0.46,
        lean: [0.6 * size * (r - 0.5), 0],
        seed,
      });
    }

  const total = parts.reduce((sum, p) => sum + p.size, 0);
  const positions = new Float32Array(3 * total),
    normals = new Float32Array(3 * total),
    colors = new Float32Array(4 * total),
    sink = new Float32Array(total);
  const indices = new Uint32Array(parts.reduce((sum, p) => sum + p.indices.length, 0));
  const counts: number[] = [];
  let vertex = 0,
    index = 0;
  for (const p of parts) {
    positions.set(p.positions, 3 * vertex);
    colors.set(p.colors, 4 * vertex);
    sink.set(p.sink, vertex);
    for (const n of p.indices) indices[index++] = n + vertex;
    vertex += p.size;
    counts.push(index);
  }
  for (let k = 0; k < indices.length; k += 3) {
    const [a, b, c] = [3 * indices[k]!, 3 * indices[k + 1]!, 3 * indices[k + 2]!];
    const ux = positions[b]! - positions[a]!,
      uy = positions[b + 1]! - positions[a + 1]!,
      uz = positions[b + 2]! - positions[a + 2]!;
    const vx = positions[c]! - positions[a]!,
      vy = positions[c + 1]! - positions[a + 1]!,
      vz = positions[c + 2]! - positions[a + 2]!;
    for (const n of [a, b, c]) {
      normals[n] = normals[n]! + uy * vz - uz * vy;
      normals[n + 1] = normals[n + 1]! + uz * vx - ux * vz;
      normals[n + 2] = normals[n + 2]! + ux * vy - uy * vx;
    }
  }
  for (let n = 0; n < normals.length; n += 3) {
    const size = hypot(normals[n]!, normals[n + 1]!, normals[n + 2]!) || 1;
    for (let k = 0; k < 3; k++) normals[n + k] = normals[n + k]! / size;
  }
  return { positions, normals, colors, sink, indices, counts };
}
