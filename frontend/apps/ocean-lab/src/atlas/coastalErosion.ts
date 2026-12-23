import { ramp } from '@aos/contracts';
import { pigment } from './coastalCover';

/**
 * Relief between the 90 m posts of the elevation survey: gullies that run down the slope and
 * rock beds that step across it. Both are functions of the chart alone, so a hill keeps its
 * shape in every terrain patch and in every level of the land's normal atlas. Illustrative:
 * only dry land is shaped, and only as drawn.
 */
const { cos, floor, max, min, sin, sqrt } = Math;

/** Metres between two gullies, and how deep they cut on a 45° slope. */
export const gullies = [
  { width: 250, depth: 34 },
  { width: 104, depth: 14 },
  { width: 44, depth: 5.2 },
] as const;
/** Thickness of a rock bed in metres, and the slope over which beds stand out as ledges. */
export const beds = { thick: 34, from: 0.5, to: 1.05 } as const;

function hash(i: number, j: number, salt: number) {
  let h = Math.imul(i + salt, 0x1f123bb5) ^ Math.imul(j - salt, 0x5f356495);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

export interface Carving {
  /** Metres added to the surveyed height. */
  lift: number;
  /** -1 in the bed of a gully, 1 on the rib between two. */
  rib: number;
}

/**
 * Each cell of a lattice carries a wave across the local slope. Neighbouring waves fade into one
 * another, so gullies start, fork and join. Every finer set follows the sides of the one above.
 * `sets` leaves out gullies too narrow for the posts that will show them.
 */
export function carve(x: number, z: number, sx: number, sz: number, sets: number, out: Carving) {
  const slope = sqrt(sx * sx + sz * sz);
  let gx = sx,
    gz = sz,
    lift = 0,
    rib = 0;
  const force = min(1.25, slope * 1.35) * ramp(0.05, 0.3, slope);
  if (force <= 0) {
    out.lift = out.rib = 0;
    return out;
  }
  for (let set = 0; set < sets; set++) {
    const { width, depth } = gullies[set]!;
    const cell = width * 1.45;
    const steep = sqrt(gx * gx + gz * gz) || 1;
    const across = gz / steep,
      along = -gx / steep;
    const u = x / cell,
      v = z / cell;
    const i = floor(u),
      j = floor(v),
      a = u - i,
      b = v - j;
    const s = a * a * (3 - 2 * a),
      t = b * b * (3 - 2 * b);
    let wave = 0,
      turn = 0;
    const k = 9.11; // 2π × 1.45 waves in a cell.
    for (let c = 0; c < 4; c++) {
      const di = c & 1,
        dj = c >> 1;
      const weight = (di ? s : 1 - s) * (dj ? t : 1 - t);
      const px = a - di + 0.7 * (hash(i + di, j + dj, 17 + set) - 0.5),
        pz = b - dj + 0.7 * (hash(i + di, j + dj, 91 + set) - 0.5);
      const phase = k * (px * across + pz * along);
      wave += weight * cos(phase);
      turn -= weight * sin(phase);
    }
    const cut = depth * force * (0.55 + 0.45 * pigment(x / 1700 + 3 * set, z / 1700 - 5 * set));
    // Round ribs over narrow beds.
    const round = 0.5 * (wave + 1);
    lift += cut * (sqrt(max(0, round)) - 0.72);
    rib += [0.56, 0.29, 0.15][set]! * wave;
    const lean = (turn * cut * 3.1) / width;
    gx += lean * across;
    gz += lean * along;
  }
  out.lift = lift;
  out.rib = rib * min(1, force * 1.4);
  return out;
}

/** Steps a height on a steep face into rock beds: a wall, then a narrower tread. */
export function ledge(x: number, z: number, height: number, slope: number, craggy: number) {
  const bare = ramp(beds.from, beds.to, slope) * craggy;
  if (bare <= 0) return 0;
  // The beds dip gently, swell, and run out along the face.
  const thick = beds.thick * (1 + 0.3 * pigment(x / 700, z / 700));
  const q = height / thick + (0.055 * x - 0.038 * z + 9 * pigment(x / 170, z / 170)) / beds.thick;
  const f = q - floor(q);
  const step = ramp(0.12, 0.88, f) - f;
  // Some beds stand out for a kilometre, others hardly at all.
  const hard = 0.25 + 1.2 * hash(floor(q), 0, 5) + 0.5 * pigment(x / 75, z / 75);
  return step * thick * bare * hard * ramp(-0.15, 0.6, pigment(x / 260 + 40, z / 260 - 9));
}

/** 0–1: how likely trees close over a piece of ground. */
export function woodland(
  x: number,
  z: number,
  ground: { height: number; shore: number; slope: number; rib: number; north: number; grove: number },
  wooded: number,
) {
  const { height, shore, slope, rib, north, grove } = ground;
  const stand =
    0.44 * pigment(x / 760 + 11, z / 760) +
    0.3 * pigment(x / 230, z / 230 + 7) +
    0.22 * grove +
    0.24 * north -
    0.36 * rib +
    1.15 * wooded -
    0.12;
  return (
    ramp(-0.04, 0.34, stand) *
    ramp(9, 60, shore) *
    ramp(1.2, 7, height) *
    (1 - ramp(780, 1250, height + 160 * grove)) *
    (1 - ramp(0.8, 1.25, slope))
  );
}
