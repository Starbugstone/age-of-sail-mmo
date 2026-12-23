import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';

/**
 * A captain's figurehead and name board, carved in the brig's own coordinates (hull.py, beakhead.py)
 * and joined to the hull's mesh: they cost no draw call, no texture and no shader
 * (docs/stories.md#on-the-ship). The figure stands at the end of the cutwater, under the bowsprit.
 * The board lies on the fascia over the stern windows.
 */
type V3 = readonly [number, number, number];
type Wood = 'gilt' | 'paint' | 'oak' | 'pitch';
/** Middle of each swatch of the shipwright's atlas (paint.py), with V as the glTF export flips it. */
const swatch: Readonly<Record<Wood, readonly [number, number]>> = {
  gilt: [0.625, 0.69],
  paint: [0.375, 0.69],
  oak: [0.4, 0.891],
  pitch: [0.11, 0.69],
};
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

type Knot = readonly [number, number, number, number];
/** One more knot between every two, on the curve through all of them. */
function smooth(knots: readonly Knot[]): readonly Knot[] {
  if (knots.length < 3) return knots;
  return knots.flatMap((b, i) => {
    const c = knots[i + 1];
    if (!c) return [b];
    const a = knots[i - 1] ?? b;
    const d = knots[i + 2] ?? c;
    const between = b.map((_, k) => (9 * (b[k]! + c[k]!) - a[k]! - d[k]!) / 16) as unknown as Knot;
    return [b, between];
  });
}

export class Carving {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly uvs: number[] = [];
  readonly colors: number[] = [];
  readonly indices: number[] = [];

  /** One flat or shaded facet whose front looks along `out`. */
  private facet(points: readonly V3[], normals: readonly V3[], out: V3, wood: Wood, tones: readonly number[]) {
    const first = this.positions.length / 3;
    const [u, v] = swatch[wood];
    points.forEach((p, i) => {
      this.positions.push(...p);
      this.normals.push(...normals[i]!);
      this.uvs.push(u + 0.02 * p[0], v + 0.006 * Math.sin(9 * p[1] + 7 * p[2]));
      const tone = tones[i]!;
      this.colors.push(tone, tone, tone, 1);
    });
    const front = dot(cross(sub(points[1]!, points[0]!), sub(points[2]!, points[0]!)), out) > 0;
    for (let i = 2; i < points.length; i++)
      this.indices.push(first, first + (front ? i - 1 : i), first + (front ? i : i - 1));
  }
  plate(points: readonly V3[], out: V3, wood: Wood, tone = 1) {
    const n = unit(out);
    this.facet(
      points,
      points.map(() => n),
      out,
      wood,
      points.map(() => tone),
    );
  }
  /** A thin wing, ear or fin, seen from both sides. */
  leaf(points: readonly V3[], wood: Wood = 'gilt', tone = 1) {
    const n = unit(cross(sub(points[1]!, points[0]!), sub(points[2]!, points[0]!)));
    this.plate(points, n, wood, tone);
    this.plate(points, [-n[0], -n[1], -n[2]], wood, tone * 0.8);
  }
  /**
   * A limb along a spine of [x, y, z, radius], `flat` times as deep as it is wide. The chisel runs
   * along it: every second edge lies in a groove, and what faces down keeps the dirt.
   */
  limb(knots: readonly Knot[], wood: Wood = 'gilt', flat = 1, sides = 12, tone = 1) {
    const spine = smooth(knots);
    const ring = spine.map(([x, y, z, r], i): { at: V3; out: V3; tone: number }[] => {
      const a = spine[Math.max(0, i - 1)]!;
      const b = spine[Math.min(spine.length - 1, i + 1)]!;
      const along = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
      const across = unit(cross(Math.abs(along[0]) > 0.9 ? [0, 1, 0] : [1, 0, 0], along));
      const side = cross(along, across);
      return Array.from({ length: sides }, (_, k) => {
        const t = (Math.PI * 2 * k) / sides;
        const c = Math.cos(t);
        const s = Math.sin(t);
        const out = unit([side[0] * c + across[0] * s, side[1] * c + across[1] * s, side[2] * c + across[2] * s]);
        return {
          tone: tone * (k % 2 ? 0.62 : 1) * (0.78 + 0.22 * Math.min(1, out[1] + 0.7)),
          at: [
            x + r * (side[0] * c + across[0] * s * flat),
            y + r * (side[1] * c + across[1] * s * flat),
            z + r * (side[2] * c + across[2] * s * flat),
          ],
          out,
        };
      });
    });
    for (let i = 1; i < ring.length; i++)
      for (let k = 0; k < sides; k++) {
        const next = (k + 1) % sides;
        const four = [ring[i - 1]![k]!, ring[i - 1]![next]!, ring[i]![next]!, ring[i]![k]!];
        const out = four.reduce<V3>((sum, { out: o }) => [sum[0] + o[0], sum[1] + o[1], sum[2] + o[2]], [0, 0, 0]);
        this.facet(
          four.map((c) => c.at),
          four.map((c) => c.out),
          out,
          wood,
          four.map((c) => c.tone),
        );
      }
  }
  ball([x, y, z]: V3, r: number, wood: Wood = 'gilt', long = 1, tone = 1) {
    this.limb(
      [-1, -0.72, 0, 0.72, 1].map((t) => [x, y, z + r * long * t, r * Math.sqrt(Math.max(0.0004, 1 - t * t))] as const),
      wood,
      1,
      6,
      tone,
    );
  }
  /** The same on both sides of the keel. */
  pair(carve: (side: 1 | -1) => void) {
    carve(1);
    carve(-1);
  }
}

const eyes = (c: Carving, y: number, z: number, x: number) => c.pair((s) => c.ball([s * x, y, z], 0.035, 'pitch'));
/** What stands at the stem, about two metres tall: y from 3.3 to 5, z from 16.8 forward. */
const figures: Readonly<Record<string, (c: Carving) => void>> = {
  scroll(c) {
    const turn = Array.from({ length: 15 }, (_, i) => {
      const t = i / 14;
      const a = -1.9 + t * 7.4;
      const r = 0.5 * (1 - 0.8 * t);
      return [0, 4.42 + r * Math.sin(a), 17.42 + r * Math.cos(a), 0.15 - 0.075 * t] as const;
    });
    c.limb([[0, 3.62, 16.75, 0.17], [0, 3.74, 17.05, 0.17], ...turn], 'gilt', 1, 8);
    c.pair((s) => c.ball([s * 0.17, 4.42, 17.44], 0.11));
  },
  dolphin(c) {
    c.limb(
      [
        [0, 3.42, 16.7, 0.05],
        [0, 3.5, 16.95, 0.17],
        [0, 3.78, 17.3, 0.27],
        [0, 4.25, 17.52, 0.33],
        [0, 4.66, 17.66, 0.33],
        [0, 4.88, 17.94, 0.24],
        [0, 4.86, 18.14, 0.12],
        [0, 4.84, 18.42, 0.07],
      ],
      'gilt',
      1.12,
    );
    c.leaf([
      [0, 4.2, 17.1],
      [0, 4.75, 17.0],
      [0, 4.66, 17.38],
    ]);
    c.pair((s) =>
      c.leaf([
        [s * 0.24, 4.25, 17.6],
        [s * 0.62, 3.88, 17.5],
        [s * 0.26, 4.0, 17.42],
      ]),
    );
    c.limb(
      [
        [0, 5.02, 17.74, 0.2],
        [0, 5.12, 17.72, 0.24],
        [0, 5.24, 17.68, 0.16],
      ],
      'oak',
      1,
      8,
      1.5,
    );
    eyes(c, 4.94, 18, 0.19);
  },
  lion(c) {
    c.limb(
      [
        [0, 3.5, 16.7, 0.24],
        [0, 3.8, 17.05, 0.33],
        [0, 4.2, 17.25, 0.37],
        [0, 4.55, 17.4, 0.3],
      ],
      'gilt',
      1.1,
    );
    c.limb(
      [
        [0, 4.3, 17.22, 0.36],
        [0, 4.62, 17.34, 0.47],
        [0, 4.74, 17.56, 0.4],
      ],
      'gilt',
      1.05,
      9,
      0.72,
    );
    for (const [n, near, far, z] of [
      [15, 0.3, 0.6, 17.56],
      [13, 0.24, 0.47, 17.72],
    ] as const)
      for (let i = 0; i < n; i++) {
        const at = (turn: number, reach: number, back: number): V3 => {
          const a = ((i + turn) * Math.PI * 2) / n;
          return [reach * Math.sin(a), 4.68 + reach * Math.cos(a), z - back];
        };
        c.leaf([at(-0.62, near, 0), at(0.25, far, 0.24), at(0.62, near, 0)], 'gilt', i % 2 ? 0.8 : 0.62);
      }
    c.ball([0, 4.7, 17.72], 0.28);
    c.ball([0, 4.6, 17.96], 0.15);
    c.ball([0, 4.65, 18.1], 0.05, 'pitch');
    c.pair((s) => {
      c.ball([s * 0.24, 4.96, 17.66], 0.09);
      c.limb([
        [s * 0.26, 4.1, 17.3, 0.13],
        [s * 0.28, 3.9, 17.62, 0.12],
        [s * 0.26, 3.95, 17.86, 0.12],
      ]);
    });
    eyes(c, 4.78, 17.95, 0.13);
  },
  horse(c) {
    c.limb(
      [
        [0, 3.45, 16.7, 0.26],
        [0, 3.85, 17.0, 0.34],
        [0, 4.3, 17.15, 0.27],
        [0, 4.7, 17.28, 0.2],
        [0, 4.95, 17.38, 0.2],
        [0, 4.88, 17.6, 0.2],
        [0, 4.7, 17.84, 0.14],
        [0, 4.58, 18, 0.14],
        [0, 4.52, 18.08, 0.07],
      ],
      'gilt',
      1.15,
    );
    for (let i = 0; i < 6; i++)
      c.leaf(
        [
          [0, 3.95 + i * 0.2, 16.86 + i * 0.07],
          [0, 4.2 + i * 0.2, 16.66 + i * 0.08],
          [0, 4.22 + i * 0.19, 17 + i * 0.06],
        ],
        'oak',
        1.2,
      );
    c.pair((s) => {
      c.leaf([
        [s * 0.07, 5.02, 17.36],
        [s * 0.13, 5.28, 17.38],
        [s * 0.15, 4.98, 17.46],
      ]);
      c.limb([
        [s * 0.24, 3.9, 17.1, 0.11],
        [s * 0.27, 3.86, 17.5, 0.1],
        [s * 0.25, 3.6, 17.62, 0.07],
      ]);
    });
    c.pair((s) => c.ball([s * 0.09, 4.62, 18.08], 0.03, 'pitch'));
    eyes(c, 4.95, 17.64, 0.18);
  },
  siren(c) {
    c.limb(
      [
        [0, 3.32, 16.55, 0.05],
        [0, 3.36, 16.85, 0.15],
        [0, 3.6, 17.15, 0.24],
        [0, 3.92, 17.3, 0.26],
        [0, 4.16, 17.36, 0.2],
      ],
      'paint',
      1.05,
      9,
      1.4,
    );
    c.limb(
      [
        [0, 4.12, 17.36, 0.19],
        [0, 4.36, 17.46, 0.25],
        [0, 4.52, 17.44, 0.2],
        [0, 4.6, 17.44, 0.085],
        [0, 4.7, 17.47, 0.085],
      ],
      'gilt',
      0.8,
    );
    c.ball([0, 4.82, 17.52], 0.165);
    c.limb(
      [
        [0, 4.98, 17.5, 0.12],
        [0, 4.86, 17.36, 0.17],
        [0, 4.55, 17.2, 0.15],
        [0, 4.2, 17.05, 0.09],
      ],
      'oak',
      1,
      8,
      0.9,
    );
    c.pair((s) => {
      c.limb([
        [s * 0.22, 4.48, 17.44, 0.075],
        [s * 0.42, 4.25, 17.42, 0.065],
        [s * 0.34, 4.1, 17.66, 0.05],
      ]);
      c.leaf(
        [
          [0, 3.35, 16.8],
          [s * 0.42, 3.42, 16.5],
          [s * 0.28, 3.2, 16.62],
        ],
        'paint',
        1.4,
      );
    });
    eyes(c, 4.84, 17.66, 0.07);
  },
  gryphon(c) {
    c.limb(
      [
        [0, 3.5, 16.7, 0.23],
        [0, 3.85, 17.05, 0.31],
        [0, 4.25, 17.24, 0.29],
        [0, 4.6, 17.36, 0.2],
        [0, 4.82, 17.5, 0.2],
        [0, 4.78, 17.74, 0.13],
        [0, 4.6, 17.9, 0.03],
      ],
      'gilt',
      1.1,
    );
    c.pair((s) => {
      for (let i = 0; i < 4; i++)
        c.leaf(
          [
            [s * 0.24, 4.3 - i * 0.13, 17.2],
            [s * (0.62 - i * 0.04), 4.92 - i * 0.24, 17.02 - i * 0.06],
            [s * (0.8 - i * 0.05), 4.98 - i * 0.3, 16.62 - i * 0.05],
            [s * (0.6 - i * 0.05), 4.56 - i * 0.26, 16.62],
          ],
          'gilt',
          i % 2 ? 0.66 : 0.95,
        );
      c.leaf([
        [s * 0.09, 4.94, 17.44],
        [s * 0.15, 5.18, 17.38],
        [s * 0.16, 4.9, 17.52],
      ]);
      c.limb([
        [s * 0.24, 3.95, 17.25, 0.1],
        [s * 0.27, 3.85, 17.6, 0.08],
        [s * 0.25, 3.68, 17.7, 0.05],
      ]);
    });
    eyes(c, 4.87, 17.62, 0.15);
  },
  owl(c) {
    c.limb(
      [
        [0, 3.55, 16.85, 0.17],
        [0, 3.8, 17.1, 0.33],
        [0, 4.2, 17.22, 0.39],
        [0, 4.55, 17.26, 0.31],
        [0, 4.85, 17.3, 0.33],
        [0, 5.02, 17.3, 0.2],
      ],
      'gilt',
      0.95,
      9,
    );
    c.pair((s) => {
      c.limb(
        [
          [s * 0.15, 4.84, 17.52, 0.15],
          [s * 0.16, 4.84, 17.62, 0.13],
        ],
        'oak',
        1,
        9,
        1.6,
      );
      c.ball([s * 0.155, 4.84, 17.63], 0.07, 'pitch');
      c.leaf([
        [s * 0.1, 5.02, 17.4],
        [s * 0.3, 5.26, 17.36],
        [s * 0.3, 4.95, 17.36],
      ]);
      c.leaf(
        [
          [s * 0.36, 4.5, 17.3],
          [s * 0.45, 4.0, 17.2],
          [s * 0.2, 3.58, 16.95],
          [s * 0.32, 4.1, 17.0],
        ],
        'oak',
        1.4,
      );
    });
    c.limb(
      [
        [0, 4.78, 17.6, 0.06],
        [0, 4.66, 17.72, 0.015],
      ],
      'oak',
      1,
      6,
    );
  },
  heron(c) {
    c.limb(
      [
        [0, 3.5, 16.7, 0.12],
        [0, 3.72, 16.98, 0.27],
        [0, 4.0, 17.24, 0.26],
        [0, 4.15, 17.5, 0.14],
        [0, 4.4, 17.56, 0.09],
        [0, 4.62, 17.42, 0.08],
        [0, 4.85, 17.46, 0.1],
        [0, 4.92, 17.64, 0.11],
        [0, 4.86, 17.82, 0.05],
        [0, 4.7, 18.4, 0.012],
      ],
      'gilt',
      1.1,
    );
    c.leaf(
      [
        [0, 4.98, 17.56],
        [0, 5.02, 17.16],
        [0, 4.92, 17.4],
      ],
      'pitch',
    );
    c.pair((s) =>
      c.leaf(
        [
          [s * 0.25, 4.12, 17.3],
          [s * 0.33, 3.86, 16.95],
          [s * 0.12, 3.4, 16.5],
          [s * 0.2, 3.66, 17.0],
        ],
        'oak',
        1.3,
      ),
    );
    eyes(c, 4.95, 17.7, 0.085);
  },
};
export const FIGUREHEADS = Object.keys(figures);

/** Capitals as strokes on a grid four wide and six high. */
const strokes: Readonly<Record<string, string>> = {
  A: '00 26 40|12 32',
  B: '00 06 36 45 44 33 03|33 42 41 30 00',
  C: '45 36 16 05 01 10 30 41',
  D: '00 06 26 44 42 20 00',
  E: '40 00 06 46|03 33',
  F: '00 06 46|03 33',
  G: '45 36 16 05 01 10 30 41 43 23',
  H: '00 06|40 46|03 43',
  I: '20 26',
  J: '01 10 20 31 36',
  K: '00 06|46 03 40',
  L: '06 00 40',
  M: '00 06 23 46 40',
  N: '00 06 40 46',
  O: '10 01 05 16 36 45 41 30 10',
  P: '00 06 36 45 44 33 03',
  Q: '10 01 05 16 36 45 41 30 10|22 40',
  R: '00 06 36 45 44 33 03|23 40',
  S: '45 36 16 05 04 13 33 42 41 30 10 01',
  T: '06 46|26 20',
  U: '06 01 10 30 41 46',
  V: '06 20 46',
  W: '06 10 23 30 46',
  X: '00 46|06 40',
  Y: '06 23 46|23 20',
  Z: '06 46 00 40',
};
/** The raked transom with its crowned gallery, as hull.py lofts it. */
const transom = (x: number, y: number, off: number): V3 => [
  x,
  y + 0.18 * (1 - (x / 3.2) ** 2),
  -14.43 - 0.4 * (y - 3.1) + 0.14 * (x / 3.2) ** 2 - off,
];
const aft: V3 = [0, 0.37, -0.93];

export function carveBoard(c: Carving, words: string) {
  const cell = Math.min(0.077, 4.5 / (words.length * 5.4));
  const half = Math.min(2.55, (words.length * 5.4 * cell) / 2 + 0.28);
  const [low, high] = [4.47, 4.97];
  const steps = 10;
  for (let i = 0; i < steps; i++) {
    const [a, b] = [-half + (2 * half * i) / steps, -half + (2 * half * (i + 1)) / steps];
    const four = (l: number, h: number, off: number) => [
      transom(a, l, off),
      transom(b, l, off),
      transom(b, h, off),
      transom(a, h, off),
    ];
    c.plate(four(low, high, 0.33), aft, 'paint', 0.62);
    for (const [l, h] of [
      [low - 0.05, low],
      [high, high + 0.05],
    ] as const)
      c.plate(four(l, h, 0.36), aft, 'gilt');
    c.plate(
      [
        transom(a, high + 0.05, 0.36),
        transom(b, high + 0.05, 0.36),
        transom(b, high + 0.05, 0.1),
        transom(a, high + 0.05, 0.1),
      ],
      [0, 1, 0],
      'gilt',
    );
    c.plate(
      [
        transom(a, low - 0.05, 0.36),
        transom(b, low - 0.05, 0.36),
        transom(b, low - 0.05, 0.1),
        transom(a, low - 0.05, 0.1),
      ],
      [0, -1, 0],
      'oak',
      0.6,
    );
  }
  c.pair((s) => {
    c.plate(
      [
        transom(s * half, low - 0.05, 0.36),
        transom(s * half, high + 0.05, 0.36),
        transom(s * (half + 0.07), high - 0.06, 0.36),
        transom(s * (half + 0.07), low + 0.06, 0.36),
      ],
      aft,
      'gilt',
    );
    c.plate(
      [
        transom(s * half, low - 0.05, 0.36),
        transom(s * half, high + 0.05, 0.36),
        transom(s * half, high + 0.05, 0.1),
        transom(s * half, low - 0.05, 0.1),
      ],
      [s, 0, 0],
      'gilt',
    );
  });
  // Seen from astern, starboard is on the right.
  const width = words.length * 5.4 * cell - 1.4 * cell;
  const pen = 0.42 * cell;
  [...words].forEach((letter, i) => {
    const from = -width / 2 + i * 5.4 * cell;
    for (const line of strokes[letter]?.split('|') ?? []) {
      const dots = line.split(' ').map((d) => [from + Number(d[0]) * cell, 4.72 + (Number(d[1]) - 3) * cell] as const);
      for (let k = 1; k < dots.length; k++) {
        const [[x0, y0], [x1, y1]] = [dots[k - 1]!, dots[k]!];
        const l = Math.hypot(x1 - x0, y1 - y0);
        const [ax, ay] = [((x1 - x0) / l) * pen, ((y1 - y0) / l) * pen];
        c.plate(
          [
            transom(x0 - ax - ay, y0 - ay + ax, 0.355),
            transom(x0 - ax + ay, y0 - ay - ax, 0.355),
            transom(x1 + ax + ay, y1 + ay - ax, 0.355),
            transom(x1 + ax - ay, y1 + ay + ax, 0.355),
          ],
          aft,
          'gilt',
          1,
        );
      }
    }
  });
}
export function carve(figurehead?: string, board?: string) {
  const carving = new Carving();
  figures[figurehead ?? '']?.(carving);
  if (board) carveBoard(carving, board);
  return carving;
}

const kinds = [
  [VertexBuffer.PositionKind, 3],
  [VertexBuffer.NormalKind, 3],
  [VertexBuffer.UVKind, 2],
  [VertexBuffer.ColorKind, 4],
] as const;
type Bare = { readonly data: ReadonlyMap<string, Float32Array>; readonly indices: Uint32Array };

/** Joins a carving to the hull's own vertices, and takes the last one off again. */
export class CarvedHull {
  private bare?: Bare;
  constructor(
    private readonly mesh: AbstractMesh,
    private readonly scale: { x: number; y: number; z: number },
  ) {}

  set(carving: Carving) {
    const mesh = this.mesh as Mesh;
    if (!carving.indices.length && !this.bare) return;
    this.bare ??= {
      data: new Map(kinds.map(([kind]) => [kind, Float32Array.from(mesh.getVerticesData(kind)!)])),
      indices: Uint32Array.from(mesh.getIndices()!),
    };
    const { data, indices } = this.bare;
    const first = data.get(VertexBuffer.PositionKind)!.length / 3;
    const { x, y, z } = this.scale;
    const added = {
      [VertexBuffer.PositionKind]: carving.positions.map((v, i) => v / [x, y, z][i % 3]!),
      [VertexBuffer.NormalKind]: carving.normals,
      [VertexBuffer.UVKind]: carving.uvs,
      [VertexBuffer.ColorKind]: carving.colors,
    };
    for (const [kind, size] of kinds) {
      const own = data.get(kind)!;
      const all = new Float32Array(own.length + added[kind]!.length);
      all.set(own);
      all.set(added[kind]!, own.length);
      mesh.setVerticesData(kind, all, false, size);
    }
    const order = new Uint32Array(indices.length + carving.indices.length);
    order.set(indices);
    carving.indices.forEach((at, i) => (order[indices.length + i] = first + at));
    mesh.setIndices(order);
  }
}
