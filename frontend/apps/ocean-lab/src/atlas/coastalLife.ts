import type { Vec2 } from '@aos/contracts';
import { Masonry, tau, type PackedMasonry } from '../port/masonry';
import type { Style } from '../port/district';
import { reefM } from './coastalCrags';
import { distance, ports } from './geography';
import { manners } from './regions';
import { exposure, roll, styleOf, type Building, type Land, type Settlement } from './settlement';
import { lime, slab } from './shoreArt';
import { iron, panel, timber } from './townArchitecture';
import { mix, styles } from './townStyles';

/**
 * Small signs of life between the ports: fishing hamlets in far coves, ruins on the points,
 * shepherds' huts and goats on the slopes, driftwood and old hulls on the sand. Placed on a
 * lattice fixed to the chart, always on dry land. Only a jetty stands over water, and it ends
 * `reefM` past the waterline, where no hull can come. Visual only.
 */
export type FindKind = 'hamlet' | 'drift' | 'wreck' | 'tower' | 'walls' | 'columns' | 'shrine' | 'hut' | 'flock';
export interface Find extends Vec2 {
  kind: FindKind;
  /** Its back faces inland or up the slope. */
  yaw: number;
  seed: number;
  style: Style;
}

/** One find at most in each square of the chart, in metres. */
const cell = 380;
/** Metres from the middle of the tile. Logs and goats are too small to see from further off. */
const sight = { small: 1300, large: 2300 };
/** Metres of ground each find clears of trees and keeps from other buildings. */
const room: Record<FindKind, number> = {
  hamlet: 46,
  drift: 0,
  wreck: 9,
  tower: 9,
  walls: 10,
  columns: 12,
  shrine: 4,
  hut: 9,
  flock: 0,
};
/** Metres to the nearest port from which a cove has a hamlet of its own. */
const remote = 2400;

const { abs, atan2, cos, floor, hypot, max, min, PI, sin } = Math;

const slopeOf = (at: (x: number, z: number) => number, x: number, z: number, h: number) => ({
  x: (at(x + h, z) - at(x - h, z)) / (2 * h),
  z: (at(x, z + h) - at(x, z - h)) / (2 * h),
});

/** `around` answers for `land.shore` from a coarse grid, fast enough to search with. */
export function shoreLife(land: Land, around: Land['shore'] = land.shore) {
  const known = new Map<string, Find | null>();

  function look(i: number, j: number): Find | null {
    const draw = (salt: number) => roll(i, j, 0x5e00 + salt);
    if (draw(0) > 0.86) return null;
    // Hamlets lie a good walk apart.
    const settled = i % 3 === 0 && j % 3 === 0;
    for (let k = 0; k < 7; k++) {
      let x = (i + 0.1 + 0.8 * draw(10 + k)) * cell,
        z = (j + 0.1 + 0.8 * draw(30 + k)) * cell;
      const d = around(x, z);
      if (abs(d) > 420) continue;
      const port = ports.reduce((a, b) => (distance(a, { x, z }) < distance(b, { x, z }) ? a : b));
      if (distance(port, { x, z }) < 1100) continue;
      const style = styleOf(port.town),
        seed = draw(1),
        pick = draw(50 + k);
      if (d < 60 || k > 3) {
        const walk = (to: number) => {
          for (let hop = 0; hop < 3; hop++) {
            const g = slopeOf(hop < 2 ? around : land.shore, x, z, hop < 2 ? 24 : 8),
              gap = to - land.shore(x, z);
            x += g.x * gap;
            z += g.z * gap;
          }
        };
        walk(13);
        if (abs(land.shore(x, z) - 13) > 4) continue;
        const open = exposure({ ...land, shore: around }, x, z, 190),
          inland = slopeOf(land.shore, x, z, 10),
          yaw = atan2(inland.x, inland.z);
        const lean = slopeOf(land.ground, x, z, 12);
        if (open < 0.47 && land.ground(x, z) < 4 && hypot(lean.x, lean.z) < 0.17) {
          const kind = settled && distance(port, { x, z }) > remote ? 'hamlet' : pick < 0.86 ? 'drift' : 'wreck';
          if (kind !== 'hamlet') walk(8);
          return { kind, x, z, yaw, seed, style };
        }
        if (open < 0.58) continue;
        if (draw(2) > 0.5) return null;
        walk(30);
        const height = land.ground(x, z);
        if (land.shore(x, z) < 20 || height < 4 || height > 160) continue;
        const { bells, arid } = manners[style];
        const classical = arid || bells === 'bellcote' || style === 'sicilian' || style === 'levantine';
        const kind = pick < 0.3 ? 'shrine' : classical && pick < 0.6 ? 'columns' : pick < 0.8 ? 'tower' : 'walls';
        return { kind, x, z, yaw, seed, style };
      }
      const height = land.ground(x, z),
        lean = slopeOf(land.ground, x, z, 16),
        slope = hypot(lean.x, lean.z);
      if (height < 6 || height > 380 || slope > 0.52 || slope < 0.04) continue;
      const yaw = atan2(lean.x, lean.z);
      const kind = pick < 0.6 ? 'flock' : pick < 0.84 && slope < 0.36 ? 'hut' : slope < 0.36 ? 'walls' : 'flock';
      return { kind, x, z, yaw, seed, style };
    }
    return null;
  }

  return {
    /** Every find near a tile that `plan` leaves room for. */
    around(center: Vec2, plan: Pick<Settlement, 'buildings' | 'taken' | 'roads'>): Find[] {
      const found: Find[] = [];
      const reach = sight.large;
      for (let i = floor((center.x - reach) / cell); i <= (center.x + reach) / cell; i++)
        for (let j = floor((center.z - reach) / cell); j <= (center.z + reach) / cell; j++) {
          const key = i + ',' + j;
          let find = known.get(key);
          if (find === undefined) {
            if (known.size > 6000) known.clear();
            known.set(key, (find = look(i, j)));
          }
          if (!find) continue;
          const at = find,
            clear = room[at.kind];
          const small = at.kind === 'drift' || at.kind === 'flock' || at.kind === 'shrine';
          if (max(abs(at.x - center.x), abs(at.z - center.z)) > (small ? sight.small : sight.large)) continue;
          if (plan.taken.some((t) => distance(t, at) < t.r + clear + 8)) continue;
          if (plan.buildings.some((b) => distance(b, at) < 0.5 * hypot(b.w, b.l) + clear + 8)) continue;
          if (plan.roads.some((road) => road.some((p) => distance(p, at) < clear + 10))) continue;
          // Two squares can lead to the same beach or the same point.
          if (found.some((f) => distance(f, at) < 130)) continue;
          found.push(at);
        }
      return found;
    },
    /** The homes, chapel and boats of the hamlets, for the settlement to draw. */
    homes(finds: readonly Find[]): Building[] {
      return finds.filter((f) => f.kind === 'hamlet').flatMap((f) => hamlet(land, f));
    },
  };
}

/** A row of low houses above the beach, a boat shelf before them and sometimes a chapel. */
function hamlet(land: Land, { x, z, yaw, seed, style }: Find): Building[] {
  const c = cos(yaw),
    s = sin(yaw);
  const base = { style, floors: 1 } as const;
  const built: Building[] = [];
  const stand = (u: number, v: number, b: Pick<Building, 'kind' | 'w' | 'l' | 'seed' | 'tier' | 'floors'>) => {
    const at = { x: x + c * u + s * v, z: z - s * u + c * v };
    const half = 0.5 * hypot(b.w, b.l);
    const lean = slopeOf(land.ground, at.x, at.z, 8);
    if (land.shore(at.x, at.z) < half + 3 || hypot(lean.x, lean.z) > 0.42) return;
    built.push({ ...base, ...b, ...at, yaw: yaw + 0.24 * (b.seed - 0.5) });
  };
  const count = 4 + floor(4 * seed);
  for (let n = 0; n < count; n++) {
    const r = roll(floor(x), n, 0x77),
      q = roll(floor(z), n, 0x78);
    stand((n - (count - 1) / 2) * 11.5 + 2 * (q - 0.5), 13 + 6 * r + (n % 3 === 2 ? 12 : 0), {
      kind: 'house',
      w: 7 + 2.4 * q,
      l: 6.6 + 1.6 * r,
      floors: 1 + Number(r > 0.6),
      seed: (r + q) % 1,
      tier: n < 5 ? 0 : 1,
    });
  }
  if (seed > 0.45 && !manners[style].minaret.startsWith('s'))
    stand(count * 5.8 + 9, 24, { kind: 'chapel', w: 6, l: 9, floors: 1, seed, tier: 0 });
  stand(-9 - 5 * seed, 1.5, { kind: 'boats', w: 14, l: 6, floors: 1, seed, tier: 0 });
  return built;
}

interface Pen {
  m: Masonry;
  /** Ground at a local offset, against the ground at the origin. */
  ground: (x: number, z: number) => number;
  seed: number;
  style: Style;
  random: (n: number) => number;
}

/** A length of masonry with a broken top: it falls from height `p` at one end to `q` at the other. */
function stub(
  m: Masonry,
  color: number,
  a: readonly [number, number],
  b: readonly [number, number],
  deep: number,
  low: number,
  p: number,
  q: number,
  shade: number,
) {
  const dx = b[0] - a[0],
    dz = b[1] - a[1],
    n = deep / 2 / (hypot(dx, dz) || 1);
  const u = -dz * n,
    v = dx * n;
  const P = ([x, z]: readonly [number, number], side: number, y: number): [number, number, number] => [
    x + side * u,
    y,
    z + side * v,
  ];
  const ramp = [0.72, 0.72, 1, 1];
  m.face(color, P(b, 1, low), P(a, 1, low), P(a, 1, p), P(b, 1, q), shade, ramp);
  m.face(color, P(a, -1, low), P(b, -1, low), P(b, -1, q), P(a, -1, p), shade * 0.94, ramp);
  m.face(color, P(a, -1, p), P(b, -1, q), P(b, 1, q), P(a, 1, p), shade * 1.04);
  m.face(color, P(a, 1, low), P(a, -1, low), P(a, -1, p), P(a, 1, p), shade * 0.9, ramp);
  m.face(color, P(b, -1, low), P(b, 1, low), P(b, 1, q), P(b, -1, q), shade * 0.9, ramp);
}

/** Blocks fallen from a ruin, scattered on the ground around it. */
function rubble({ m, ground, random }: Pen, color: number, reach: number, count: number) {
  for (let n = 0; n < count; n++) {
    const a = tau * random(100 + n),
      r = reach * (0.7 + 0.8 * random(120 + n)),
      x = r * cos(a),
      z = r * sin(a),
      size = 0.5 + 0.9 * random(140 + n);
    m.place(
      x,
      z,
      3 * random(160 + n),
      () => m.box(color, 0, size * 0.25, 0, size * 1.4, size, size, 0.86),
      ground(x, z),
    );
  }
}

const weathered = (style: Style) => mix(styles[style].stone, 0xb3a386, 0.55);

function brokenTower(pen: Pen) {
  const { m, ground, random, seed, style } = pen;
  const stone = weathered(style),
    sides = 11,
    r = 3.9 + 1.2 * seed,
    tall = 7 + 6 * seed;
  // One side has come down to its foot, the other still stands.
  const height = (i: number) =>
    tall * (0.3 + 0.7 * (0.5 - 0.5 * cos((i * tau) / sides)) ** 0.7) * (0.82 + 0.32 * random(i % sides));
  const P = (i: number): [number, number] => [r * sin((i * tau) / sides), r * cos((i * tau) / sides)];
  const foot = min(...Array.from({ length: sides }, (_, i) => ground(...P(i)))) - 1.5;
  for (let i = 0; i < sides; i++) stub(m, stone, P(i), P(i + 1), 1.1, foot, height(i), height(i + 1), 0.96);
  m.place(0, 0, PI, () => panel(m, iron, 0, tall * 0.42, -r - 0.62, 0.8, 1.5));
  rubble(pen, stone, r + 1.6, 9);
}

function brokenWalls(pen: Pen) {
  const { m, ground, random, seed, style } = pen;
  const stone = weathered(style),
    w = 4 + 1.6 * seed,
    l = 3.2;
  const corners: [number, number][] = [
    [-w, -l],
    [w, -l],
    [w, l],
    [-w, l],
  ];
  const foot = min(...corners.map(([x, z]) => ground(x, z))) - 1.2;
  for (let side = 0; side < 4; side++) {
    const a = corners[side]!,
      b = corners[(side + 1) % 4]!,
      parts = side % 2 ? 3 : 5;
    const at = (t: number): [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const height = (i: number) => (i % parts ? 1 : 1.5) * (1.4 + 2.6 * random(side * 7 + i)) * (side === 3 ? 0.6 : 1);
    for (let i = 0; i < parts; i++) {
      // The gap of the door.
      if (side === 0 && i === 2) continue;
      stub(m, stone, at(i / parts), at((i + 1) / parts), 0.7, foot, height(i), height(i + 1), 0.95);
    }
  }
  rubble(pen, stone, w + 1.4, 7);
}

function brokenColumns(pen: Pen) {
  const { m, ground, random, seed } = pen;
  const marble = 0xe2d6bd,
    count = 3 + floor(3 * seed),
    gap = 3.1;
  const half = ((count - 1) / 2) * gap + 1.4;
  const foot = min(ground(-half, 0), ground(half, 0), 0) - 1.4;
  slab(m, marble, 0, 0, 2 * half, 4.4, foot, 0.35, 0.82);
  slab(m, marble, 0, 0, 2 * half - 0.8, 3.6, 0.35, 0.75, 0.9);
  let whole = 0;
  for (let i = 0; i < count; i++) {
    const x = (i - (count - 1) / 2) * gap,
      tall = random(i) > 0.45 ? 6.6 : 1.6 + 3 * random(20 + i);
    m.turn(
      marble,
      x,
      0,
      [
        [0.75, 0.62],
        [tall * 0.55, 0.57],
        [tall, 0.5],
        [tall, 0],
      ],
      8,
      0.97,
    );
    if (tall < 6) {
      whole = 0;
      continue;
    }
    slab(m, marble, x, 0, 1.35, 1.35, tall, tall + 0.42);
    // A lintel survives where two neighbours do.
    if (whole++) slab(m, marble, x - gap / 2, 0, gap + 1.2, 1.1, tall + 0.42, tall + 1.35, 0.95);
  }
  rubble(pen, marble, half + 0.6, 6);
}

function shrine({ m, ground, style }: Pen) {
  const wall = manners[style].lime ? lime : weathered(style);
  slab(m, wall, 0, 0, 1.7, 1.5, min(0, ground(-1, 0), ground(1, 0)) - 0.8, 0.5, 0.86);
  slab(m, wall, 0, 0, 1.2, 1.1, 0.5, 2.5);
  panel(m, 0x2f4a6b, 0, 1.4, -0.57, 0.7, 0.9);
  m.turn(
    manners[style].lime ? lime : 0xb06a48,
    0,
    0,
    [
      [2.5, 0.95],
      [2.9, 0.7],
      [3.2, 0],
    ],
    8,
    0.95,
  );
  m.box(iron, 0, 3.6, 0, 0.09, 1, 0.09);
  m.box(iron, 0, 3.75, 0, 0.5, 0.09, 0.09);
}

/** A dry-stone hut with a corbelled roof, and the low wall of the pen beside it. */
function hut({ m, ground, random, style, seed }: Pen) {
  const stone = mix(weathered(style), 0xc7bda4, 0.4);
  const foot = min(ground(-2.6, 0), ground(2.6, 0), ground(0, -2.6), 0) - 1;
  m.turn(
    stone,
    0,
    0,
    [
      [foot, 3],
      [1.6, 2.75],
      [1.75, 2.95],
      [2.7, 2.2],
      [3.6, 1.25],
      [4.2, 0.35],
      [4.3, 0],
    ],
    10,
    0.95,
    [0.7, 0.95, 1, 1, 1, 1, 1],
  );
  panel(m, iron, 0, 0, -2.86, 1.1, 1.6);
  const n = 8,
    P = (i: number): [number, number] => {
      const a = 0.5 + (i * 4.6) / n,
        r = 6.5 + 1.3 * random(i);
      return [2.4 + r * sin(a), 2 + r * cos(a)];
    };
  for (let i = 0; i < n; i++) {
    const a = P(i),
      b = P(i + 1);
    stub(
      m,
      stone,
      a,
      b,
      0.6,
      min(ground(...a), ground(...b)) - 0.6,
      ground(...a) + 1 + 0.4 * random(30 + i),
      ground(...b) + 1 + 0.4 * random(31 + i),
      0.9 + 0.05 * seed,
    );
  }
}

const coats = [0xe9e0cd, 0x6b4a32, 0x2f2723, 0xb9966b, 0xd6c6a8];

/** A goat in a dozen faces: legs, a barrel, a neck and a horned head, grazing or on the watch. */
function goat(m: Masonry, coat: number, grazing: boolean, size: number) {
  const k = size;
  for (const x of [-0.14, 0.14])
    for (const z of [-0.36, 0.36])
      slab(m, mix(coat, 0x2a211c, 0.3), x * k, z * k, 0.09 * k, 0.1 * k, -0.1, 0.5 * k, 0.8);
  m.box(coat, 0, 0.68 * k, 0.02 * k, 0.38 * k, 0.42 * k, 1.02 * k);
  const head = grazing ? 0.3 : 1.12,
    ahead = grazing ? -0.86 : -0.72;
  m.face(
    coat,
    [-0.09 * k, 0.72 * k, -0.42 * k],
    [0.09 * k, 0.72 * k, -0.42 * k],
    [0.07 * k, (head + 0.08) * k, ahead * k],
    [-0.07 * k, (head + 0.08) * k, ahead * k],
  );
  m.face(
    coat,
    [0.09 * k, 0.52 * k, -0.48 * k],
    [-0.09 * k, 0.52 * k, -0.48 * k],
    [-0.07 * k, (head - 0.12) * k, ahead * k],
    [0.07 * k, (head - 0.12) * k, ahead * k],
    0.8,
  );
  m.box(coat, 0, head * k, (ahead - 0.1) * k, 0.15 * k, 0.18 * k, 0.34 * k);
  for (const x of [-0.05, 0.05])
    m.box(0x4a4038, x * k, (head + 0.2) * k, (ahead + 0.06) * k, 0.03 * k, 0.24 * k, 0.05 * k);
}

function flock({ m, ground, random, seed }: Pen) {
  const count = 6 + floor(7 * seed);
  for (let n = 0; n < count; n++) {
    const a = 2.4 * n + 6 * seed,
      r = 3.2 * Math.sqrt(n + 0.6) * (0.8 + 0.5 * random(n)),
      x = 1.5 * r * sin(a),
      z = r * cos(a);
    const coat = coats[floor(coats.length * random(40 + n))]!;
    m.place(
      x,
      z,
      tau * random(20 + n),
      () => goat(m, coat, random(60 + n) < 0.6, 1.15 + 0.3 * random(80 + n)),
      ground(x, z),
    );
  }
}

/** A tapering limb of driftwood from `a` to `b`. */
function limb(
  m: Masonry,
  color: number,
  a: [number, number, number],
  b: [number, number, number],
  ra: number,
  rb: number,
) {
  const dx = b[0] - a[0],
    dz = b[2] - a[2],
    n = hypot(dx, dz) || 1;
  const P = ([x, y, z]: [number, number, number], r: number, i: number): [number, number, number] => {
    const t = (i * tau) / 5;
    return [x - (dz / n) * r * cos(t), y + r * sin(t), z + (dx / n) * r * cos(t)];
  };
  for (let i = 0; i < 5; i++)
    m.face(color, P(a, ra, i), P(b, rb, i), P(b, rb, i + 1), P(a, ra, i + 1), 0.88 + 0.12 * sin(i));
}

function driftwood({ m, ground, random, seed }: Pen) {
  const count = 3 + floor(5 * seed);
  for (let n = 0; n < count; n++) {
    const x = (n - count / 2) * 5.2 + 3 * random(n),
      z = 2.4 * (random(20 + n) - 0.5),
      long = 1.8 + 3.6 * random(40 + n) ** 2,
      grey = mix(0xb8ab97, 0x8b7a66, random(60 + n)),
      r = 0.1 + 0.05 * long;
    m.place(
      x,
      z,
      0.9 * (random(80 + n) - 0.5),
      () => {
        limb(m, grey, [-long / 2, r * 0.6, 0], [long / 2, r * 0.9, 0.3], r, r * 0.55);
        limb(m, grey, [long * 0.1, r, 0.1], [long * 0.36, r + long * 0.2, long * 0.24], r * 0.5, 0.04);
        limb(m, grey, [-long * 0.2, r, 0], [-long * 0.42, r + long * 0.13, -long * 0.22], r * 0.45, 0.04);
      },
      ground(x, z),
    );
  }
}

/** The ribs of a hull that came ashore long ago, half full of sand. */
function wreck({ m, ground, random, seed }: Pen) {
  const wood = 0x6d5a48,
    frames = 9,
    long = 13 + 4 * seed;
  m.place(
    0,
    0,
    0.7 + 0.8 * seed,
    () => {
      limb(m, wood, [0, 0.05, -long / 2 - 1], [0, 0.25, long / 2 + 0.6], 0.26, 0.24);
      limb(m, wood, [0, 0.1, -long / 2 - 0.8], [0.2, 2.9, -long / 2 - 2.6], 0.25, 0.14);
      for (let i = 0; i < frames; i++) {
        const t = (i / (frames - 1)) * 2 - 1,
          beam = 2.3 * (1 - 0.75 * t * t),
          z = (t * long) / 2;
        for (const side of [-1, 1]) {
          const stands = 0.5 + 1.9 * random(i * 2 + (side > 0 ? 1 : 0));
          limb(m, wood, [0, 0.1, z], [side * beam * 0.8, 0.5, z + 0.05], 0.16, 0.14);
          limb(
            m,
            wood,
            [side * beam * 0.8, 0.5, z],
            [side * beam * (1 + 0.08 * stands), 0.5 + stands, z + 0.1],
            0.14,
            0.08,
          );
        }
      }
      for (const side of [-1, 1])
        limb(m, 0x7d6a56, [side * 2.15, 1, -long * 0.22], [side * 2.2, 1.05, long * 0.26], 0.15, 0.12);
    },
    max(0, ground(0, 0)),
  );
}

/** A plank jetty from the beach to where the bottom drops away. `toShore` metres lie before it. */
function jetty({ m, ground, random }: Pen, toShore: number) {
  const from = 3,
    to = -(toShore + reefM - 0.4),
    deck = 1.35 - ground(0, 0) * 0.35;
  const spans = 5;
  for (let i = 0; i <= spans; i++) {
    const z = from + ((to - from) * i) / spans;
    for (const x of [-1.05, 1.05])
      m.box(timber, x, deck - 1.3 + 0.25 * random(i), z, 0.26, 4 + 0.6 * random(9 + i), 0.26, 0.8);
  }
  const boards = 14;
  for (let i = 0; i < boards; i++) {
    const z = from + ((to - from) * (i + 0.5)) / boards;
    slab(
      m,
      mix(0x9a8060, 0x7a644a, random(20 + i)),
      0.08 * (random(50 + i) - 0.5),
      z,
      2.3,
      abs(to - from) / boards - 0.06,
      deck - 0.12,
      deck,
    );
  }
}

/** Everything found near a tile in one batch, sorted by the preset that first draws it. */
export function drawShoreLife(
  finds: readonly Find[],
  center: Vec2,
  land: Land,
  surface: (x: number, z: number) => number,
): PackedMasonry {
  const tiers = [new Masonry(), new Masonry(), new Masonry()];
  for (const find of finds) {
    const { kind, x, z, yaw, seed, style } = find;
    const dx = x - center.x,
      dz = z - center.z,
      y = surface(dx, dz);
    // The coarse triangles of a distant shore can dip below ground that is dry in truth.
    if (y < 0.25) continue;
    const c = cos(yaw),
      s = sin(yaw);
    const m = tiers[kind === 'drift' ? 1 : kind === 'flock' ? 1 : 0]!;
    const pen: Pen = {
      m,
      seed,
      style,
      ground: (u, v) => surface(dx + c * u + s * v, dz - s * u + c * v) - y,
      random: (n) => roll(floor(x) + n * 31, floor(z), 0x33),
    };
    const draw = {
      hamlet: () => jetty(pen, land.shore(x, z)),
      drift: () => driftwood(pen),
      wreck: () => wreck(pen),
      tower: () => brokenTower(pen),
      walls: () => brokenWalls(pen),
      columns: () => brokenColumns(pen),
      shrine: () => shrine(pen),
      hut: () => hut(pen),
      flock: () => flock(pen),
    }[kind];
    m.place(dx, dz, yaw, draw, y);
  }
  return Masonry.pack(tiers);
}

/** Ground the finds take, so that no tree grows through them. */
export const lifeRoom = (finds: readonly Find[]) =>
  finds.filter((f) => room[f.kind]).map(({ x, z, kind }) => ({ x, z, r: kind === 'hamlet' ? 12 : room[kind] }));
