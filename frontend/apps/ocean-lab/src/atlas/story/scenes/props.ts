import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { ramp, TAU, type ShipVisualSpec } from '@aos/contracts';
import { Paint, paintBoat } from '../../../distressBoat';
import { paintSurvivor } from '../../../distressFigure';
import { deckHeight } from '../../../distressPassengers';
import type { BoatPart, Shape } from './stagings';

/**
 * The shapes of `stagings.ts`, painted by hand like the rescue boat: one vertex-coloured mesh each, no texture.
 * Small things are drawn larger than life, as in the ports: at its true size a cask is lost among the waves.
 */
const oak = 0x6f4a2e,
  dark = 0x3a2a20,
  pine = 0xb98f5c,
  iron = 0x2c2826,
  linen = 0xe9dcbc,
  red = 0xb23a28,
  sand = 0xe2c88e,
  wetSand = 0xa88a5c,
  bronze = 0x4f9179,
  weed = 0x57602c;

/** The same numbers every time, so that a wreck looks the same after a reload. */
function dice(seed: number) {
  let n = seed;
  return () => (n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296;
}
const wobble = (a: number, seed: number) =>
  Math.sin(a * 2 + seed) * 0.5 + Math.sin(a * 3 - seed * 1.7) * 0.32 + Math.sin(a * 7 + seed * 2.9) * 0.18;

/** A rounded heap over an oval: `height` gives metres from the share of the way out (0 to 1) and the bearing. */
function heap(
  b: Paint,
  size: readonly [number, number],
  height: (r: number, a: number) => number,
  colour: (y: number, r: number, a: number) => readonly [number, number],
  [rows, n]: readonly [number, number] = [14, 40],
  at: readonly [number, number] = [0, 0],
) {
  const start = b.xyz.length / 3;
  for (let k = 0; k <= rows; k++)
    for (let i = 0; i < n; i++) {
      const a = (i * TAU) / n,
        r = k / rows,
        reach = r * (1 + 0.16 * wobble(a, size[0]));
      const y = height(r, a);
      const [hue, value] = colour(y, r, a);
      b.vertex([at[0] + Math.cos(a) * reach * size[0], y, at[1] + Math.sin(a) * reach * size[1]], hue, value);
    }
  for (let k = 0; k < rows; k++)
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n,
        p = start + k * n;
      b.quad(p + i, p + j, p + j + n, p + i + n);
    }
}

/** Adds a painted figure where it stands or sits. */
function join(
  b: Paint,
  part: Paint,
  [x, y, z]: readonly [number, number, number],
  yaw: number,
  size = 1,
  tint = [1, 1, 1],
) {
  const first = b.xyz.length / 3,
    c = Math.cos(yaw) * size,
    s = Math.sin(yaw) * size;
  for (let i = 0; i < part.xyz.length; i += 3) {
    const px = part.xyz[i]!,
      pz = part.xyz[i + 2]!;
    b.xyz.push(x + c * px + s * pz, y + size * part.xyz[i + 1]!, z + c * pz - s * px);
  }
  for (let i = 0; i < part.rgba.length; i++) b.rgba.push(i % 4 === 3 ? part.rgba[i]! : part.rgba[i]! * tint[i % 4]!);
  for (const k of part.triangles) b.triangles.push(first + k);
}

function cask(b: Paint, y = 0, r = 0.5, h = 1.35) {
  const stave = (t: number): [number, number, number, number] => [
    y + (t - 0.5) * h,
    r * (0.8 + 0.8 * t * (1 - t)),
    r * (0.8 + 0.8 * t * (1 - t)),
    t % 0.5 ? oak : 0x7d5636,
  ];
  b.turn(
    0,
    0,
    [
      [y - h / 2, 0.02, 0.02, dark],
      ...[0, 0.25, 0.5, 0.75, 1].map(stave),
      [y + h / 2 - 0.05, r * 0.74, r * 0.74, pine],
      [y + h / 2 - 0.05, 0.02, 0.02, pine],
    ],
    16,
  );
  for (const t of [0.1, 0.32, 0.68, 0.9]) {
    const [at, w] = stave(t);
    b.turn(
      0,
      0,
      [
        [at - 0.045, w + 0.02, w + 0.02, iron],
        [at + 0.045, w + 0.02, w + 0.02, iron],
      ],
      16,
    );
  }
}

/** Notched planks still nailed to a rib. */
function planks(b: Paint) {
  const roll = dice(11);
  for (let i = 0; i < 6; i++)
    b.board((i - 2.5) * 0.5, 0.05 * roll(), roll() - 0.5, 0.45, 0.13, 3 + 2.6 * roll(), i % 2 ? oak : 0x8a6440);
  b.board(0, 0.17, 1.05, 3.1, 0.2, 0.26, dark);
  b.board(0.2, 0.17, -0.95, 2.7, 0.2, 0.26, dark);
}

/** A broken yard with its wet sail trailing. */
function spar(b: Paint) {
  b.spar([0, 0.05, -5.2], [0, 0.12, 3.6], 0.11, pine, 0.2, 9);
  for (let i = 0; i < 5; i++)
    b.spar(
      [(i - 2) * 0.07, 0.1, 3.5],
      [(i - 2) * 0.12, 0.15 + 0.05 * i, 3.9 + 0.3 * ((i * 7) % 3)],
      0.05,
      0xd8b27a,
      0.01,
      4,
    );
  for (const z of [-3, -0.6, 1.8]) b.spar([0, 0.09, z], [0, 0.09, z + 0.22], 0.22, iron, 0.22, 9);
  const rows = 7,
    cols = 12,
    first = b.xyz.length / 3;
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const u = i / cols,
        v = j / rows,
        torn = 0.62 + 0.38 * Math.sin(u * 9.1) * Math.sin(u * 23 + 1);
      b.vertex(
        [
          0.15 + 3.8 * v * torn,
          0.12 - 0.17 * v + 0.05 * Math.sin(u * 17 + v * 6),
          -4.6 + 7.2 * u + 0.3 * Math.sin(v * 5 + u * 3),
        ],
        linen,
        0.94 - 0.36 * v - 0.1 * Math.sin(u * 21),
      );
    }
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const k = first + j * (cols + 1) + i;
      b.quad(k, k + 1, k + cols + 2, k + cols + 1);
    }
}

/** The bar that took her: a long back of sand, dry only where she lies highest. */
function sandbar(b: Paint) {
  heap(
    b,
    [34, 15],
    // Two dry backs with a wash between them, where she drove through.
    (r, a) =>
      0.4 * (1 - r * r) +
      0.34 * wobble(a + r * 2.4, 2) * r * (1 - r) * 4 -
      3.4 * ramp(0.6, 1, r) -
      0.25 * ramp(0.3, 0, r),
    // Ripples across the bar, and a dark edge as far as the last wave ran up.
    (y, r, a) => {
      const ripple = 0.07 * Math.sin(r * 44 * Math.cos(a) + 2.2 * wobble(a, 3));
      return y > 0.13
        ? [sand, 0.68 + 0.6 * Math.min(y, 0.42) + ripple + 0.04 * wobble(a * 3, r * 9)]
        : [wetSand, 0.62 + 0.9 * Math.max(y, -0.5) + 0.6 * ripple];
    },
    [34, 80],
  );
  const roll = dice(5);
  // Her cargo has washed out over the dry side.
  for (let i = 0; i < 9; i++) {
    const a = roll() * TAU,
      r = 5.5 + 6 * roll();
    b.board(Math.cos(a) * r * 1.4, 0.36, Math.sin(a) * r * 0.62, 0.36, 0.14, 1.6 + 1.7 * roll(), i % 3 ? oak : pine);
  }
}

function signedCask(b: Paint) {
  cask(b, 0.35, 0.78, 2.1);
  // Five bands of lettering, one for each language of the notice.
  const roll = dice(29);
  for (let line = 0; line < 5; line++)
    for (let i = 0; i < 30; i++) {
      if (roll() < 0.2) continue;
      const a = (i * TAU) / 30,
        y = 0.96 - line * 0.16,
        r = 0.81;
      b.spar(
        [Math.cos(a) * r, y, Math.sin(a) * r],
        [Math.cos(a) * r, y + 0.06 + 0.05 * roll(), Math.sin(a) * r],
        0.024,
        0xf6ecd2,
        0.024,
        4,
      );
    }
  b.turn(
    0,
    0,
    [
      [1.3, 0.1, 0.1, 0x9da3a4],
      [1.75, 0.11, 0.11, 0xc3c8c6],
      [2.1, 0.4, 0.4, 0xd5d8d4],
      [2.14, 0.36, 0.36, 0x8a9090],
      [1.8, 0.08, 0.08, 0x5a6060],
    ],
    14,
  );
}

function buoy(b: Paint) {
  cask(b, 0.1, 0.7, 1.5);
  for (const y of [-0.1, 0.3])
    b.turn(
      0,
      0,
      [
        [y, 0.73, 0.73, 0xf2e8cf],
        [y + 0.2, 0.73, 0.73, 0xf2e8cf],
      ],
      16,
    );
  b.spar([0, 0.8, 0], [0, 4.3, 0], 0.07, pine, 0.05);
  b.board(0.62, 3.8, 0, 1.2, 0.85, 0.04, red);
}

/** A bronze forearm and an open hand, green from the sea, in the folds of the net. */
function bronzeHand(b: Paint) {
  b.turn(
    0,
    0,
    [
      [-1.6, 0.44, 0.4, 0x376b5a],
      [-0.2, 0.36, 0.33, bronze],
      [0.7, 0.26, 0.23, 0x62a68b],
      [0.95, 0.3, 0.2, bronze],
      [1.5, 0.48, 0.2, 0x62a68b],
      [1.72, 0.42, 0.17, bronze],
    ],
    14,
  );
  for (let i = 0; i < 4; i++) {
    const x = -0.33 + i * 0.22,
      long = [0.62, 0.78, 0.74, 0.55][i]!;
    b.spar([x, 1.62, 0], [x * 1.25, 1.66 + long * 0.55, 0.05], 0.105, bronze, 0.095, 8);
    b.spar([x * 1.25, 1.64 + long * 0.55, 0.05], [x * 1.35, 1.62 + long, 0.24], 0.095, 0x76b99d, 0.06, 8);
  }
  b.spar([0.4, 1.12, 0], [0.76, 1.42, 0.16], 0.12, bronze, 0.1, 8);
  b.spar([0.75, 1.4, 0.15], [0.86, 1.78, 0.3], 0.1, 0x76b99d, 0.06, 8);
  const roll = dice(8);
  for (let i = 0; i < 26; i++) {
    const a = roll() * TAU,
      c = roll() * TAU;
    b.spar(
      [Math.cos(a) * 0.5, -0.1 + 0.75 * roll(), Math.sin(a) * 0.46],
      [Math.cos(c) * 1.7, -0.1, Math.sin(c) * 1.4],
      0.022,
      0x9c7d4e,
      0.022,
      4,
    );
  }
  for (let i = 0; i < 11; i++) {
    const a = (i * TAU) / 11;
    b.turn(
      1.75 * Math.cos(a),
      1.45 * Math.sin(a),
      [
        [-0.12, 0.05, 0.05, 0xa9743a],
        [0.05, 0.17, 0.17, 0xc98a45],
        [0.2, 0.05, 0.05, 0xa9743a],
      ],
      7,
    );
  }
}

/** A low rock with somebody on it who swings a lantern (`storyScene.ts` hangs the flame). */
export const skerryLamp = [0.95, 4.05, 0.62] as const;
function skerry(b: Paint) {
  heap(
    b,
    [9, 6.5],
    (r, a) => 2.3 * (1 - r) ** 0.7 * (1 + 0.34 * wobble(a * 1.5 + r * 4, 3)) - 2.6 * ramp(0.62, 1, r),
    (y, r, a) => [y < 0.4 ? 0x33362c : 0x6f665a, 0.74 + 0.3 * wobble(a * 4 + r * 11, 7) + 0.05 * y],
    [16, 34],
  );
  heap(
    b,
    [3.4, 2.8],
    (r) => 1.8 * (1 - r * r) + 0.1,
    (y, r, a) => [0x5e574d, 0.78 + 0.26 * wobble(a * 3 + r * 8, 4)],
    [8, 18],
    [-3.6, 1.2],
  );
  join(b, paintSurvivor(2, 'standing'), [0.5, 1.98, 0.4], 0.2, 1);
  b.spar([0.75, 3.3, 0.5], [0.95, 4.75, 0.6], 0.035, pine, 0.03);
  b.spar([skerryLamp[0], 4.7, skerryLamp[2]], [skerryLamp[0], 4.25, skerryLamp[2]], 0.012, iron, 0.012, 4);
  b.turn(
    skerryLamp[0],
    skerryLamp[2],
    [
      [3.86, 0.13, 0.13, iron],
      [3.92, 0.14, 0.14, 0xffd58a],
      [4.18, 0.13, 0.13, 0xffd58a],
      [4.24, 0.15, 0.15, iron],
      [4.32, 0.04, 0.04, iron],
    ],
    8,
  );
}

function ambergris(b: Paint) {
  heap(
    b,
    [1.25, 0.9],
    (r, a) => 0.72 * (1 - r ** 2.4) + 0.1 * wobble(a * 2 + r * 5, 1) * (1 - r) - 0.25 * r,
    (_, r, a) => [0xb9b2a0, 0.86 + 0.22 * wobble(a * 5 + r * 13, 6)],
    [9, 22],
  );
}

function seaweed(b: Paint) {
  const roll = dice(3);
  for (let i = 0; i < 34; i++) {
    const a = roll() * TAU,
      r = 1.7 * roll();
    b.spar(
      [Math.cos(a) * r, 0.02, Math.sin(a) * r],
      [Math.cos(a + 0.5) * (r + 0.7), 0.05, Math.sin(a + 0.5) * (r + 0.7)],
      0.05,
      i % 3 ? weed : 0x7d7434,
      0.02,
      4,
    );
  }
}

/** Bream, belly up on the swell. */
function deadFish(b: Paint) {
  const roll = dice(17);
  for (let i = 0; i < 16; i++) {
    const x = (roll() - 0.5) * 17,
      z = (roll() - 0.5) * 13,
      a = roll() * TAU,
      c = Math.cos(a),
      s = Math.sin(a);
    const at = (along: number, y = 0.06): [number, number, number] => [x + s * along, y, z + c * along];
    b.spar(at(-0.42), at(0.02, 0.09), 0.05, 0xdfe6e2, 0.19, 7);
    b.spar(at(0.02, 0.09), at(0.5), 0.19, 0xf4f2e6, 0.05, 7);
    b.spar(at(-0.4), at(-0.66), 0.03, 0x9db0b2, 0.15, 4);
  }
}

/** The mountain that came up in the night: black cinder, a notched crater and a rim that still burns. */
function newIsland(b: Paint) {
  heap(
    b,
    [31, 27],
    (r, a) => {
      const crater = r < 0.24 ? 4.5 * (1 - r / 0.24) : 0;
      const gully = 0.9 * wobble(a * 3 + r * 2, 5) * r * (1 - r) * 4;
      const notch = 3.4 * Math.exp(-(((a - 1.4) / 0.42) ** 2)) * ramp(0.42, 0.2, r);
      return 14.5 * (1 - r) ** 1.18 + gully - crater - notch - 5 * ramp(0.86, 1, r);
    },
    (y, r, a) => {
      if (r < 0.13) return [0xff7a2a, 1.25];
      if (r < 0.26) return [0x7c3a24, 0.95];
      if (y < 1.1) return [0x25211f, 0.8];
      return [wobble(a * 5 + r * 9, 2) > 0.52 ? 0x6a5a34 : 0x3b3431, 0.86 + 0.24 * wobble(a * 9 + r * 21, 8)];
    },
    [26, 64],
  );
}

/** A small float for each name; the flames are `storyScene.ts`'s. Eight groups follow the sea, eleven or twelve in each. */
export const CANDLES = 89;
export function candleAt(i: number): readonly [group: number, x: number, z: number] {
  const roll = dice(i * 977 + 5);
  roll();
  const a = roll() * TAU,
    r = 0.7 + 3.4 * Math.sqrt(roll());
  return [i % 8, Math.cos(a) * r, Math.sin(a) * r];
}
function candles(b: Paint, group: number) {
  for (let i = 0; i < CANDLES; i++) {
    const [own, x, z] = candleAt(i);
    if (own !== group) continue;
    b.turn(
      x,
      z,
      [
        [-0.06, 0.24, 0.24, dark],
        [0.07, 0.27, 0.27, pine],
        [0.08, 0.1, 0.1, pine],
      ],
      9,
    );
    b.turn(
      x,
      z,
      [
        [0.07, 0.055, 0.055, 0xf5ecd4],
        [0.34, 0.05, 0.05, 0xfff6de],
        [0.35, 0.01, 0.01, iron],
      ],
      6,
    );
  }
}

const shapes: Readonly<Record<Shape, (b: Paint, group: number) => void>> = {
  sandbar,
  planks,
  cask: (b) => {
    cask(b, 0, 0.55, 1.5);
    // It lies on its side.
    for (let i = 0; i < b.xyz.length; i += 3) [b.xyz[i + 1], b.xyz[i + 2]] = [-b.xyz[i + 2]!, b.xyz[i + 1]!];
  },
  spar,
  'signed-cask': signedCask,
  buoy,
  bronze: bronzeHand,
  skerry,
  swimmer: (b) => join(b, paintSurvivor(2, 'standing'), [0, -1.42, 0], 0, 1.12),
  ambergris,
  'dead-fish': deadFish,
  'new-island': newIsland,
  candles,
  seaweed,
};
export function shapeMesh(shape: Shape, paint: StandardMaterial, group = 0): Mesh {
  const b = new Paint();
  shapes[shape](b, group);
  return b.mesh('story ' + shape, paint);
}

const tints = [
  [1, 1, 1],
  [0.86, 0.94, 1.04],
  [1.05, 0.9, 0.78],
  [0.92, 1.02, 0.86],
];
/** Everybody in the boat is part of its one mesh: they wait, and the sea moves them. */
export function boatMesh(part: Pick<BoatPart, 'people' | 'mast'>, paint: StandardMaterial): Mesh {
  const b = paintBoat(false);
  for (const [i, { figure, x = 0, z, child, standing }] of part.people.entries())
    join(
      b,
      paintSurvivor(figure, standing ? 'standing' : 'waiting'),
      [x, 0, z],
      standing ? 0.3 : z > 0.4 ? Math.PI : 0.1 * i,
      child ? 0.72 : 1,
      tints[(i + figure) % 4],
    );
  if (part.mast === 'stump') {
    b.spar([0, 0.1, 0.55], [0.05, 1.7, 0.6], 0.1, 0x8a5c36, 0.09, 8);
    for (let i = 0; i < 5; i++)
      b.spar(
        [0.05 + (i - 2) * 0.03, 1.66, 0.6],
        [0.08 + (i - 2) * 0.06, 1.9 + 0.13 * ((i * 3) % 4), 0.62],
        0.035,
        0xe0b980,
        0.006,
        4,
      );
  } else if (part.mast === 'whole') {
    b.spar([0, 0.1, 0.6], [0, 5.4, 0.45], 0.09, 0x8a5c36, 0.05, 8);
    b.spar([0, 2.3, 3], [0, 5.9, -1.9], 0.06, pine, 0.04, 7);
    // The sail is furled along its yard.
    for (let i = 0; i < 9; i++) {
      const t = i / 9;
      b.spar(
        [0, 2.42 + 3.3 * t, 2.75 - 4.5 * t],
        [0, 2.42 + 3.3 * (t + 0.11), 2.75 - 4.5 * (t + 0.11)],
        0.12 + 0.05 * Math.sin(i * 2.1),
        i % 3 ? linen : 0xcdbb94,
        0.13,
        7,
      );
    }
  }
  return b.mesh('story boat', paint);
}
/** What a captain spares a crew without a mast: old canvas on an oar. */
export function juryMesh(paint: StandardMaterial): Mesh {
  const b = new Paint();
  b.spar([0, 0.3, 0.6], [0, 4.4, 0.5], 0.055, pine, 0.04);
  b.spar([-1.5, 3.9, 0.55], [1.5, 4.05, 0.55], 0.045, pine);
  const first = b.xyz.length / 3;
  for (let j = 0; j <= 6; j++)
    for (let i = 0; i <= 8; i++) {
      const u = i / 4 - 1,
        v = j / 6;
      b.vertex(
        [
          u * (1.4 + 0.16 * v),
          3.95 - 2.9 * v,
          0.6 + 0.85 * Math.sin(Math.PI * Math.min(1, v * 0.9)) * (1 - 0.6 * u * u),
        ],
        linen,
        0.9 + 0.08 * Math.sin(i * 2.6) - 0.1 * v,
      );
    }
  for (let j = 0; j < 6; j++)
    for (let i = 0; i < 8; i++) {
      const k = first + j * 9 + i;
      b.quad(k, k + 1, k + 10, k + 9);
    }
  return b.mesh('story jury sail', paint);
}

/** Passengers along both rails and round the mast. */
export function crowdMesh(
  count: number,
  size: Pick<ShipVisualSpec, 'lengthM' | 'beamM'>,
  paint: StandardMaterial,
): Mesh {
  const b = new Paint();
  const roll = dice(41);
  const figures = [0, 1, 2].map((i) => paintSurvivor(i, 'standing'));
  for (let i = 0; i < count; i++) {
    const side = i % 2 ? 1 : -1;
    const x = side * size.beamM * (0.24 + 0.1 * roll()),
      z = size.lengthM * (-0.2 + 0.42 * (i / count) + 0.02 * roll());
    join(
      b,
      figures[i % 3]!,
      [x, deckHeight(size, x, z), z],
      side * (Math.PI / 2 + 0.7 * (roll() - 0.5)),
      i % 7 === 5 ? 0.7 : 0.94 + 0.1 * roll(),
      tints[(i * 3) % 4],
    );
  }
  return b.mesh('story passengers', paint);
}
