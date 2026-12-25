import type { Vec2 } from '@aos/contracts';
import type { PackedMasonry } from '../port/masonry';

/** Which walls, towers and lamps stand on the water as pictures of themselves. High mirrors the
 * real frame; these strips give Medium and Low the same harbour for the price of a few hundred quads.
 * Nothing here loads Babylon: the terrain worker gathers them. */

/** Four corners per strip. Offsets are from the middle of the tile. */
export interface WaterImages {
  /** x, sea level, z. */
  feet: Float32Array;
  /** Height of the top, half the width, strength, and a number of its own. */
  shapes: Float32Array;
  /** Colour, then 255 for a lamp and 0 for a wall. */
  tones: Uint8Array;
  /** Across from -1 to 1, then 0 at the foot and 1 at the tip. */
  corners: Int8Array;
}

export interface Standing {
  walls: PackedMasonry;
  /** Where the batch stands, when it is not already placed in the tile. */
  at?: Vec2 & { headingRad: number; y: number };
}

type DepthAt = (x: number, z: number) => number;

/** Where the sea is, twice over: close to the middle of the tile, then coarser and out to every port whose strips show. */
export interface Bed {
  /** Two bytes a post, `near` then `far`. 128 is the waterline and each metre of depth counts 32. */
  posts: Uint8Array;
}
/** Posts along one side, and half the width of each square in metres. */
export const bed = { side: 257, nearM: 1024, farM: 3072, perM: 32 };

export function soundBed(depthAt: DepthAt): Bed {
  const { side, nearM, farM, perM } = bed;
  const posts = new Uint8Array(side * side * 2);
  for (let j = 0; j < side; j++)
    for (let i = 0; i < side; i++)
      for (const [k, half] of [nearM, farM].entries()) {
        const at = (n: number) => ((2 * n) / (side - 1) - 1) * half;
        const depth = 128 + perM * depthAt(at(i), at(j));
        posts[2 * (j * side + i) + k] = Math.min(255, Math.max(0, Math.round(depth)));
      }
  return { posts };
}

/** Metres across one strip, and how far from the water its foot may be. Tall things show from further. */
const cell = 9,
  bank = 55,
  inland = 170,
  tallM = 20;
/** The strongest strips drawn, and the strongest lamps. */
const most = { walls: 900, lamps: 160 };

interface Cell {
  x: number;
  z: number;
  low: number;
  top: number;
  area: number;
  tone: [number, number, number];
}

const keyOf = (x: number, z: number) => `${Math.floor(x / cell)},${Math.floor(z / cell)}`;

function gather(cells: Map<string, Cell>, { walls, at }: Standing, center: Vec2) {
  const { positions: p, colors, normals } = walls;
  const c = Math.cos(at?.headingRad ?? 0),
    s = Math.sin(at?.headingRad ?? 0);
  for (let v = 0; v < p.length / 3; v += 4) {
    let x = 0,
      z = 0,
      low = Infinity,
      top = -Infinity;
    for (let k = v; k < v + 4; k++) {
      x += p[k * 3]! / 4;
      z += p[k * 3 + 2]! / 4;
      low = Math.min(low, p[k * 3 + 1]!);
      top = Math.max(top, p[k * 3 + 1]!);
    }
    if (at) {
      [x, z] = [at.x + c * x + s * z, at.z - s * x + c * z];
      low += at.y;
      top += at.y;
    }
    const key = keyOf(x + center.x, z + center.z);
    let found = cells.get(key);
    if (!found) cells.set(key, (found = { x: 0, z: 0, low, top, area: 0, tone: [0, 0, 0] }));
    found.low = Math.min(found.low, low);
    found.top = Math.max(found.top, top);
    // Roofs and paving are hardly seen from below: the walls give the colour.
    const upright = Math.abs(normals[v * 4 + 1]!) < 50;
    const width = Math.hypot(p[v * 3]! - p[v * 3 + 6]!, p[v * 3 + 2]! - p[v * 3 + 8]!);
    const area = (upright ? 1 : 0.08) * width * Math.max(0.2, top - low) + 1e-3;
    found.area += area;
    found.x += x * area;
    found.z += z * area;
    for (let i = 0; i < 3; i++) found.tone[i]! += colors[v * 4 + i]! * area;
  }
}

/** The way to the nearest water, looking eight ways, and the metres to it. */
function toWater(x: number, z: number, depthAt: DepthAt, reach: number) {
  for (let far = 12; far <= reach; far *= 1.55) {
    let east = 0,
      north = 0,
      wet = false;
    for (let k = 0; k < 8; k++) {
      const e = Math.sin((k * Math.PI) / 4),
        n = Math.cos((k * Math.PI) / 4);
      if (depthAt(x + far * e, z + far * n) <= 0.4) continue;
      wet = true;
      east += e;
      north += n;
    }
    const length = Math.hypot(east, north) || 1;
    if (wet) return { far, east: east / length, north: north / length };
  }
  return undefined;
}

/**
 * @param center the middle of the tile on the chart. Strips are sorted and numbered by their place there, so a new tile lays the same ones.
 * @param lamps x, height, z and power of each, one after the other
 * @param depthAt metres of water, negative on land
 * @param calmAt 1 in a sheltered harbour, 0 on an open coast
 */
export function waterImages(
  standing: readonly Standing[],
  lamps: Float32Array,
  depthAt: DepthAt,
  calmAt: (x: number, z: number) => number,
  center: Vec2,
): WaterImages {
  const cells = new Map<string, Cell>();
  for (const batch of standing) gather(cells, batch, center);
  type Strip = { x: number; z: number; top: number; half: number; strength: number; tone: number[] };
  const strips: Strip[] = [];
  for (const { x, z, low, top, area, tone } of cells.values()) {
    if (top - Math.max(0, low) < 2.5) continue;
    const at = { x: x / area, z: z / area };
    const reach = top - low > tallM ? inland : bank;
    const way = toWater(at.x, at.z, depthAt, reach);
    if (!way) continue;
    // The front row hides the pictures of the houses behind it, and each strip saved is water not painted twice.
    let hidden = false;
    for (let far = cell; far <= way.far && !hidden; far += cell) {
      const before = cells.get(keyOf(at.x + far * way.east + center.x, at.z + far * way.north + center.z));
      hidden = !!before && before.top > 0.8 * top;
    }
    if (hidden) continue;
    strips.push({
      ...at,
      top,
      half: cell * 0.62,
      strength: 0.3 + 0.7 * calmAt(at.x, at.z),
      tone: [...tone.map((sum) => sum / area), 0],
    });
  }
  const lights: Strip[] = [];
  for (let i = 0; i < lamps.length; i += 4) {
    const [x, y, z, power] = lamps.slice(i, i + 4) as unknown as [number, number, number, number];
    if (!toWater(x, z, depthAt, inland)) continue;
    const strength = power * (0.45 + 0.55 * calmAt(x, z));
    lights.push({ x, z, top: y, half: 1, strength, tone: [255, 172, 84, 255] });
  }
  const strongest = (list: Strip[], count: number, weight: (s: Strip) => number) =>
    list.sort((a, b) => weight(b) - weight(a)).slice(0, count);
  const all = [
    ...strongest(lights, most.lamps, (s) => s.strength),
    ...strongest(strips, most.walls, (s) => s.strength * s.top),
  ];
  const count = all.length;
  const out: WaterImages = {
    feet: new Float32Array(count * 12),
    shapes: new Float32Array(count * 16),
    tones: new Uint8Array(count * 16),
    corners: new Int8Array(count * 8),
  };
  for (const [i, { x, z, top, half, strength, tone }] of all.entries()) {
    const own = Math.abs(Math.floor((x + center.x) / cell) * 0.731 + Math.floor((z + center.z) / cell) * 1.173) % 1;
    for (let k = 0; k < 4; k++) {
      const v = 4 * i + k;
      out.feet.set([x, 0, z], v * 3);
      out.shapes.set([top, half, strength, own], v * 4);
      out.tones.set(tone, v * 4);
      out.corners.set([k === 0 || k === 3 ? -1 : 1, k < 2 ? 0 : 1], v * 2);
    }
  }
  return out;
}
