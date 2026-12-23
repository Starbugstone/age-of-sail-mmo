import { Masonry } from '../port/masonry';
import { iron, timber } from './townArchitecture';

/**
 * Everything in a port that moves: people, carts, boats, gulls and flags. A figure is drawn
 * once around its own origin and never touched again: the vertex shader of
 * `townLifeMaterial.ts` walks, rows or flies it from the few numbers stored beside it. One
 * draw call holds them all. Visual only: nobody here knows about the captain's cargo.
 */

/** How a figure moves. The number travels in the coat byte of its quads. */
export const act = {
  /** To and fro along `path`, on two legs. */
  walk: 1,
  /** The same on wheels or four legs. */
  roll: 2,
  /** On the spot, looking about. */
  stand: 3,
  /** Rocks at its mooring. `path` is heading and roll. */
  moored: 4,
  /** Round a long ellipse on the water: long half axis, short half axis, speed. */
  sail: 5,
  /** The same in the air, wings beating. */
  fly: 6,
} as const;

type Path = readonly [number, number, number, number];
type At = readonly [x: number, y: number, z: number];
type Tier = 0 | 1 | 2;

export interface LifeMesh {
  positions: Float32Array;
  normals: Int8Array;
  colors: Uint8Array;
  indices: Uint16Array | Uint32Array;
  /** Where the figure stands and its phase in [0, 1), at every vertex. */
  anchors: Float32Array;
  /** Four numbers that `act` gives a meaning. */
  paths: Float32Array;
  /** Quads up to the end of each tier: Low, Medium, High. */
  quads: number[];
}

export class Cast {
  private readonly tiers = [new Masonry(), new Masonry(), new Masonry()] as const;
  private readonly moves: [number[], number[], number[]] = [[], [], []];
  figures = 0;

  add(tier: Tier, kind: keyof typeof act, at: At, phase: number, path: Path, draw: (m: Masonry) => void) {
    const m = this.tiers[tier];
    const from = m.quads;
    m.coat = act[kind];
    draw(m);
    this.moves[tier].push(m.quads - from, ...at, phase, ...path);
    this.figures++;
  }

  pack(): LifeMesh {
    const { positions, normals, colors, indices, quads } = Masonry.pack(this.tiers);
    const anchors = new Float32Array((positions.length / 3) * 4),
      paths = new Float32Array(anchors.length);
    let to = 0;
    for (const moves of this.moves)
      for (let i = 0; i < moves.length; i += 9)
        for (let vertex = moves[i]! * 4; vertex > 0; vertex--, to += 4)
          for (let k = 0; k < 4; k++) {
            anchors[to + k] = moves[i + 1 + k]!;
            paths[to + k] = moves[i + 5 + k]!;
          }
    return { positions, normals, colors, indices, anchors, paths, quads };
  }
}

/** What glows, smokes or drifts, one soft disc each. */
export const puff = {
  /** A flame: seen from far off as a point of light. */
  lamp: 0,
  /** Chimney smoke, carried off by the wind. */
  smoke: 1,
  /** Lamplight lying on the paving. */
  pool: 2,
  /** The warm air over a city at night. */
  haze: 3,
  /** The turning beam of a great lighthouse. */
  beam: 4,
  /** A gun fired in salute, twice a minute. */
  salute: 5,
  /** One spark of a rocket on a feast night. */
  spark: 6,
} as const;

/** Offsets in the tile, then size and strength, phase and kind; then a path as in `Cast`. */
const stride = 11;
export class Glows {
  private readonly list: number[] = [];
  private low?: number;
  /** Low draws nothing of what is added from here on. */
  rest() {
    this.low = this.list.length / stride;
  }
  add(kind: keyof typeof puff, at: At, size: number, strength: number, phase = 0, path: Path = [0, 0, 0, 0]) {
    this.list.push(...at, size, strength, phase, puff[kind], ...path);
  }
  pack() {
    const count = this.list.length / stride;
    const anchors = new Float32Array(count * 12),
      shapes = new Float32Array(count * 16),
      paths = new Float32Array(count * 16),
      corners = new Int8Array(count * 16);
    for (let i = 0; i < count; i++) {
      const from = i * stride;
      for (let k = 0; k < 4; k++) {
        anchors.set(this.list.slice(from, from + 3), (4 * i + k) * 3);
        shapes.set(this.list.slice(from + 3, from + 7), (4 * i + k) * 4);
        paths.set(this.list.slice(from + 7, from + stride), (4 * i + k) * 4);
        corners[(4 * i + k) * 4] = k === 1 || k === 2 ? 1 : -1;
        corners[(4 * i + k) * 4 + 1] = k > 1 ? 1 : -1;
      }
    }
    return { anchors, shapes, paths, corners, low: this.low ?? count };
  }
}
export type GlowMesh = ReturnType<Glows['pack']>;

const { cos, floor, PI, sin } = Math;
type Corner = [number, number, number];

/** A spar, a rope or a leg: two crossed ribbons from `a` to `b`, or one if it is thin. */
function spar(m: Masonry, color: number, a: Corner, b: Corner, width: number, thin = false) {
  const run = [0, 1, 2].map((k) => Math.abs(b[k]! - a[k]!));
  const steep = run[1]! > Math.max(run[0]!, run[2]!),
    across = run[2]! > run[0]! ? 0 : 2;
  const ribbon = (axis: number) => {
    const edge = (p: Corner, side: number) => p.map((v, k) => (k === axis ? v + (side * width) / 2 : v)) as Corner;
    m.face(color, edge(a, -1), edge(b, -1), edge(b, 1), edge(a, 1));
  };
  ribbon(steep ? 2 - across : 1);
  if (!thin) ribbon(across);
}

const skins = [0xc99067, 0xb67a50, 0x8f5a3a, 0xd6a47c];
const wool = [0xd9cdb4, 0x7a4b34, 0x4c5a68, 0x9c4a36, 0xe8e0cf, 0x5d6b45, 0xb98b4a, 0x3c4a63];

/** A figure about a third larger than life, so that a quay looks busy from the sea. */
export function person(m: Masonry, r: number, accent: number, load = r > 0.72) {
  const k = 1.28 + 0.12 * ((r * 7) % 1);
  const cloth = r < 0.2 ? accent : wool[floor(r * 811) % wool.length]!,
    skin = skins[floor(r * 397) % skins.length]!;
  const robe = (r * 13) % 1 < 0.42;
  const round = (color: number, profile: [number, number][], x = 0, z = 0, sides = 5) =>
    m.turn(
      color,
      x * k,
      z * k,
      profile.map(([y, wide]) => [y * k, wide * k]),
      sides,
    );
  if (robe)
    round(cloth, [
      [0.03, 0.33],
      [1.2, 0.24],
      [1.5, 0.09],
    ]);
  else {
    for (const side of [-1, 1]) spar(m, 0x5b4a3c, [side * 0.11 * k, 0, 0], [side * 0.11 * k, 0.86 * k, 0], 0.19 * k);
    round(cloth, [
      [0.72, 0.23],
      [1.34, 0.26],
      [1.5, 0.09],
    ]);
  }
  for (const side of [-1, 1])
    spar(m, cloth, [side * 0.25 * k, 1.38 * k, 0], [side * 0.31 * k, 0.86 * k, 0.1 * k], 0.12 * k, true);
  round(
    skin,
    [
      [1.47, 0.1],
      [1.63, 0.14],
      [1.8, 0],
    ],
    0,
    0,
    4,
  );
  if ((r * 29) % 1 < 0.6)
    round(
      robe ? 0xf3ead6 : 0x3d3129,
      robe
        ? [
            [1.66, 0.17],
            [1.8, 0.15],
            [1.86, 0],
          ]
        : [
            [1.7, 0.29],
            [1.84, 0.12],
            [1.84, 0],
          ],
    );
  // A sack on the shoulders, or a jar on the head.
  if (load)
    round((r * 41) % 1 < 0.5 ? 0xcbb083 : 0xb8744a, [
      [1.84, 0.12],
      [1.98, 0.27],
      [2.14, 0.2],
      [2.22, 0],
    ]);
}

function beast(m: Masonry, color: number, high: number, long: number, neck: number) {
  m.box(color, 0, high, 0, 0.56, high * 0.42, long);
  for (const x of [-0.17, 0.17])
    for (const z of [-0.4, 0.4]) m.box(color, x, high * 0.4, z * long, 0.13, high * 0.8, 0.15, 0.8);
  spar(m, color, [0, high * 1.05, long * 0.42], [0, high * 1.05 + neck, long * 0.62], 0.3);
  m.box(color, 0, high * 1.05 + neck, long * 0.72, 0.24, 0.26, 0.56);
}

/** A donkey between the shafts of a loaded cart. */
export function cart(m: Masonry, r: number, accent: number) {
  beast(m, r < 0.5 ? 0x8b7a67 : 0x6b5040, 1.2, 1.5, 0.4);
  m.box(timber, 0, 1.08, -2.3, 1.5, 0.2, 2.3);
  for (const s of [-1, 1]) {
    m.box(0x9b6b42, 0.74 * s, 1.4, -2.3, 0.09, 0.5, 2.3);
    spar(m, timber, [0.4 * s, 1.1, -1.2], [0.32 * s, 1.1, 0.6], 0.1, true);
    for (const turn of [0, PI / 4])
      m.face(
        iron,
        ...([0, 1, 2, 3].map((i) => [
          0.86 * s,
          0.72 + 0.72 * sin(turn + (i * PI) / 2),
          -2.3 + 0.72 * cos(turn + (i * PI) / 2),
        ]) as [Corner, Corner, Corner, Corner]),
      );
  }
  const goods = r < 0.35 ? 0xd6bd8a : r < 0.7 ? 0xa06a3e : accent;
  for (const z of [-2.95, -1.75]) m.box(goods, 0, 1.68, z, 1.24, 0.9, 1.05, 0.9 + 0.1 * sin(z));
  m.box(goods, 0.1, 2.35, -2.35, 0.9, 0.5, 1.1, 1.05);
}

/** A camel of the caravans, bales on both sides. */
export function camel(m: Masonry, r: number, accent: number) {
  beast(m, 0xb98f5c, 2, 1.9, 0.9);
  m.box(0xb98f5c, 0, 2.6, -0.1, 0.5, 0.6, 0.7);
  for (const s of [-1, 1]) m.box(r < 0.5 ? accent : 0xdac08c, s * 0.62, 2, -0.1, 0.62, 1, 1.4);
}

/** A gull, or with other colours a flamingo: the wings beat in the shader. */
export function bird(m: Masonry, span: number, color: number, tip: number, legs = 0) {
  for (const s of [-1, 1]) {
    m.face(
      color,
      [0, 0, -0.16 * span],
      [s * 0.26 * span, 0, -0.14 * span],
      [s * 0.26 * span, 0, 0.1 * span],
      [0, 0, 0.14 * span],
    );
    m.face(
      tip,
      [s * 0.26 * span, 0, -0.14 * span],
      [s * 0.56 * span, 0, -0.16 * span],
      [s * 0.54 * span, 0, -0.06 * span],
      [s * 0.26 * span, 0, 0.1 * span],
    );
  }
  spar(m, color, [0, 0, -0.3 * span], [0, 0.03 * span, (0.22 + 0.3 * Math.sign(legs)) * span], 0.09 * span);
  if (legs) spar(m, 0xd9707a, [0, 0, -0.28 * span], [0, 0, -(0.28 + legs) * span], 0.03 * span, true);
}

/** A gull at rest on a post. */
export function gull(m: Masonry) {
  const white = 0xf4f3ee,
    grey = 0x9aa1a8;
  // Rings of a plump body from tail to breast, then folded wings that cross over the tail.
  const rings: [number, number, number][] = [
    [-0.13, 0.135, 0.018],
    [-0.05, 0.13, 0.046],
    [0.03, 0.135, 0.056],
    [0.09, 0.155, 0.042],
    [0.115, 0.205, 0.026],
    [0.125, 0.235, 0.032],
    [0.155, 0.24, 0.02],
  ];
  const at = ([z, y, r]: [number, number, number], k: number): Corner => [
    r * cos((k * PI) / 3),
    y + r * sin((k * PI) / 3),
    z,
  ];
  for (let i = 1; i < rings.length; i++)
    for (let k = 0; k < 6; k++)
      m.face(
        white,
        at(rings[i - 1]!, k),
        at(rings[i]!, k),
        at(rings[i]!, k + 1),
        at(rings[i - 1]!, k + 1),
        0.82 + 0.18 * sin((k + 0.5) * (PI / 3)),
      );
  for (const s of [-1, 1]) {
    m.face(grey, [s * 0.052, 0.17, 0.07], [s * 0.062, 0.12, 0.02], [s * 0.012, 0.14, -0.19], [s * 0.01, 0.185, 0]);
    m.face(
      0x33363a,
      [s * 0.03, 0.125, -0.1],
      [s * 0.01, 0.13, -0.2],
      [s * 0.008, 0.142, -0.2],
      [s * 0.022, 0.15, -0.1],
    );
    spar(m, 0xd98a4a, [s * 0.022, 0, 0.01], [s * 0.022, 0.1, 0.01], 0.01);
  }
  spar(m, 0xe2a23c, [0, 0.238, 0.16], [0, 0.23, 0.205], 0.014);
}

const furs = [0x3a3432, 0xc9813f, 0x8f8578, 0xe8dfcf] as const;
/** A harbour cat, sitting up. */
export function cat(m: Masonry, r: number) {
  const fur = furs[floor(r * furs.length)]!;
  m.turn(
    fur,
    0,
    0,
    [
      [0, 0.12],
      [0.12, 0.125],
      [0.26, 0.075],
      [0.3, 0],
    ],
    7,
  );
  m.turn(
    fur,
    0,
    0.05,
    [
      [0.28, 0.02],
      [0.305, 0.052],
      [0.345, 0.066],
      [0.385, 0.052],
      [0.405, 0],
    ],
    8,
    1.06,
  );
  for (const s of [-1, 1]) {
    m.face(
      fur,
      [s * 0.055, 0.39, 0.06],
      [s * 0.015, 0.39, 0.06],
      [s * 0.04, 0.445, 0.05],
      [s * 0.04, 0.445, 0.05],
      0.8,
    );
    m.box(fur, s * 0.04, 0.08, 0.1, 0.035, 0.16, 0.045, 1.05);
    m.box(0xd7c14a, s * 0.027, 0.352, 0.11, 0.018, 0.014, 0.008);
  }
  spar(m, fur, [0.09, 0.03, -0.06], [0.22, 0.05, 0.1], 0.045);
}

export interface Craft {
  length: number;
  beam: number;
  /** Height of the rail amidships. */
  rail: number;
  hull: number;
  /** The painted strake under the rail. */
  strake: number;
  rig: 'none' | 'lateen' | 'sailing' | 'oars' | 'gondola' | 'galley';
  masts?: number;
  cloth?: number;
}

/** A coasting craft, bows along +z. Moored ones have their yards lowered and sails furled. */
export function craft(m: Masonry, c: Craft) {
  const { length, beam, rail, hull, strake, rig, masts = 1, cloth = 0xe9d9b6 } = c;
  const half = length / 2,
    parts = length > 14 ? 10 : 7;
  const lift = rig === 'gondola' ? 0.2 : 0.09;
  // Fine at both ends, or full aft with a flat stern.
  const pointed = rig === 'gondola' || rig === 'oars';
  const at = (i: number, side: number, y: number, k: number): Corner => {
    const t = (2 * i) / parts - 1;
    const full = t > 0 || pointed ? 1 - Math.abs(t) ** 2.4 * 0.97 : 1 - t ** 4 * 0.42;
    return [
      side * (beam / 2) * k * full,
      y + lift * length * t ** 4 * (t > 0 ? 1 : 0.5),
      t * half * (1 - 0.05 * (1 - k)),
    ];
  };
  const strakes: readonly (readonly [y: number, k: number, color: number, shade: number])[] = [
    [-0.6, 0.5, hull, 0.78],
    [rail * 0.3, 0.94, hull, 1],
    [rail * 0.74, 1, strake, 1],
    [rail, 0.99, 0, 1],
  ];
  const deck = rail * 0.72;
  for (let n = 0; n < strakes.length - 1; n++) {
    const [y, k, color, shade] = strakes[n]!,
      [up, wide] = strakes[n + 1]!;
    for (const s of [-1, 1])
      for (let i = 0; i < parts; i++)
        m.face(color, at(i, s, y, k), at(i + 1, s, y, k), at(i + 1, s, up, wide), at(i, s, up, wide), shade);
    if (!pointed) m.face(color, at(0, -1, y, k), at(0, 1, y, k), at(0, 1, up, wide), at(0, -1, up, wide), shade * 0.94);
  }
  for (let i = 0; i < parts; i++) {
    m.face(
      0x9a6b42,
      at(i, -1, deck, 0.97),
      at(i + 1, -1, deck, 0.97),
      at(i + 1, 1, deck, 0.97),
      at(i, 1, deck, 0.97),
      0.78 + 0.08 * (i % 2),
    );
    // The pale cap of the rail.
    for (const s of [-1, 1])
      m.face(
        0xd9b57e,
        at(i, s, rail, 1.02),
        at(i + 1, s, rail, 1.02),
        at(i + 1, s, rail + 0.02, 0.9),
        at(i, s, rail + 0.02, 0.9),
      );
  }
  if (rig === 'gondola') {
    spar(m, 0xc9ced2, [0, rail + 1.5, half - 0.1], [0, rail + 0.6, half], 0.36);
    m.box(0x2a2523, 0, rail + 0.65, -0.4, beam * 0.8, 1.2, 2);
    m.place(0, -half * 0.72, 0, () => person(m, 0.31, strake, false), rail * 0.7);
    spar(m, timber, [0.5, rail + 1.1, -half * 0.7], [1.5, -0.3, -half * 0.35], 0.09, true);
    return;
  }
  if (rig === 'oars' || rig === 'galley') {
    const oars = rig === 'galley' ? 11 : 2;
    for (let i = 0; i < oars; i++)
      for (const s of [-1, 1]) {
        const z = rig === 'galley' ? half * (0.62 - (1.3 * i) / (oars - 1)) : 0.9 - 1.8 * i;
        // A moored galley holds its oars up clear of the water.
        spar(
          m,
          0xb98a58,
          [s * beam * 0.44, rail + 0.1, z],
          [s * (beam * 0.5 + length * 0.17), rig === 'galley' ? rail + 0.5 : -0.1, z - 0.8],
          0.14,
          true,
        );
      }
    if (rig === 'oars') {
      m.place(0, 0.2, PI, () => person(m, 0.62, strake, false), rail * 0.3);
      return;
    }
    m.box(cloth, 0, rail + 1.7, -half * 0.76, beam * 0.86, 0.2, length * 0.17);
    m.box(strake, 0, rail + 0.8, -half * 0.76, beam * 0.8, 1.6, length * 0.16);
    spar(m, 0xc99a4e, [0, rail + 0.5, half * 0.9], [0, rail + 0.9, half * 1.24], 0.4);
  }
  for (let i = 0; i < masts; i++) {
    const z = half * (masts === 1 ? 0.1 : 0.5 - (1.02 * i) / (masts - 1)),
      high = length * (0.86 - 0.12 * i);
    m.box(0x8d6238, 0, rail * 0.5 + high / 2, z, 0.024 * length, high, 0.024 * length);
    const foot = high * (rig === 'sailing' ? 0.3 : 0.42),
      peak = high * (rig === 'sailing' ? 1.16 : 0.98);
    const low: Corner = [0.16, rail + foot * 0.4, z + length * 0.3],
      top: Corner = [0.16, rail + peak, z - length * 0.3];
    spar(m, 0x74502f, low, top, 0.02 * length);
    if (rig === 'sailing') {
      const clew: Corner = [0.6, rail + 0.8, z - length * 0.34];
      const mid = (a: Corner, b: Corner, t: number, belly: number): Corner => [
        a[0] + (b[0] - a[0]) * t + belly,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
      ];
      for (let n = 0; n < 4; n++) {
        const a = n / 4,
          b = (n + 1) / 4;
        const full = (t: number) => 0.09 * length * sin(PI * t);
        m.face(
          cloth,
          mid(low, clew, a, full(a) * 0.4),
          mid(low, clew, b, full(b) * 0.4),
          mid(low, top, b, 0),
          mid(low, top, a, 0),
          0.94 + 0.05 * (n % 2),
        );
      }
      m.face(cloth, clew, mid(clew, top, 0.5, 0.05 * length), top, mid(low, top, 0.6, 0.02 * length), 1);
    } else
      // The sail rolled along its yard, thickest in the middle.
      for (const [a, b, w] of [
        [0.1, 0.34, 0.026],
        [0.34, 0.62, 0.04],
        [0.62, 0.88, 0.024],
      ] as const)
        spar(m, cloth, mix3(low, top, a), mix3(low, top, b), w * length);
    for (const s of [-1, 1])
      for (const d of [-0.09, 0.05])
        spar(m, 0x3b3029, [s * beam * 0.46, rail, z + d * length], [0, rail * 0.5 + high * 0.92, z], 0.09, true);
  }
}
const mix3 = (a: Corner, b: Corner, t: number): Corner => [0, 1, 2].map((k) => a[k]! + (b[k]! - a[k]!) * t) as Corner;

/** A square-rigged merchantman or man-of-war at her berth, yards squared and sails furled. */
export function squareRigger(m: Masonry, length: number, strake: number, ensign: number, guns: boolean) {
  const half = length / 2,
    beam = length * 0.26,
    rail = length * 0.15;
  craft(m, { length, beam, rail, hull: 0x5b4231, strake, rig: 'none', masts: 0 });
  // Stern castle with a row of lights, and the head.
  m.box(0x6d4a31, 0, rail * 1.1, -half * 0.8, beam * 0.74, rail * 0.9, length * 0.18);
  m.box(0xd9ae57, 0, rail * 1.42, -half * 0.99, beam * 0.66, rail * 0.34, 0.2);
  if (guns)
    for (const s of [-1, 1])
      for (let i = 0; i < 9; i++)
        m.box(0x2b2420, s * beam * 0.485, rail * 0.62, half * (0.6 - 0.15 * i), 0.24, 0.7, 0.85);
  spar(m, 0x8d6238, [0, rail * 1.2, half * 0.9], [0, rail * 2.1, half * 1.5], 0.4);
  const tops: Corner[] = [];
  for (const [i, [z, tall]] of (
    [
      [0.52, 0.92],
      [-0.04, 1.04],
      [-0.62, 0.76],
    ] as const
  ).entries()) {
    const high = tall * length;
    m.box(0x9a6c3f, 0, rail * 0.6 + high / 2, z * half, 0.42, high, 0.42);
    m.box(0x4a3627, 0, rail + high * 0.42, z * half, 1.9, 0.24, 1.9);
    for (const [level, wide] of [
      [0.36, 0.56],
      [0.62, 0.42],
      [0.84, 0.28],
    ] as const) {
      const y = rail + high * level,
        w = wide * length * (i === 2 ? 0.36 : 0.5);
      spar(m, 0x6b4a2c, [-w, y, z * half + 0.3], [w, y, z * half + 0.3], 0.3);
      spar(m, 0xeadfc4, [-w * 0.9, y + 0.3, z * half + 0.3], [w * 0.9, y + 0.3, z * half + 0.3], 0.52, true);
    }
    for (const s of [-1, 1])
      for (const d of [-0.07, -0.02, 0.03])
        spar(
          m,
          0x352b25,
          [s * beam * 0.48, rail, z * half + d * length],
          [0, rail + high * 0.44, z * half],
          0.14,
          true,
        );
    tops.push([0, rail + high * 0.86, z * half]);
  }
  for (const [a, b] of [
    [[0, rail * 2.1, half * 1.5] as Corner, tops[0]!],
    [tops[0]!, tops[1]!],
    [tops[1]!, tops[2]!],
  ] as const)
    spar(m, 0x352b25, a, b, 0.12, true);
  m.face(
    ensign,
    [0, rail * 1.9, -half * 1.02],
    [0, rail * 1.9, -half * 1.26],
    [0, rail * 2.7, -half * 1.3],
    [0, rail * 2.7, -half * 1.02],
  );
}

/** Share of a crowd that each preset draws. */
export const tierOf = (r: number): Tier => (r < 0.2 ? 0 : r < 0.55 ? 1 : 2);
