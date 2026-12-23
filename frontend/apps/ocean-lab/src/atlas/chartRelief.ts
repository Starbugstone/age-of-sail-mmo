import type { Vec2 } from '@aos/contracts';
import manifest from '@shared/data/world/mediterranean/manifest.json';

const across = 2641,
  down = 1081;
const metresEast = (111320 * Math.cos((manifest.originLat * Math.PI) / 180)) / 60;
const metresNorth = 111320 / 60;
const { floor, max, min, hypot } = Math;

interface Level {
  w: number;
  h: number;
  posts: Float32Array;
}

/** The survey of the whole sea in metres, positive on land, at four scales from 1.5 km a post. */
export class ChartRelief {
  private readonly levels: Level[];
  constructor(grid: Uint8Array) {
    const posts = Float32Array.from(grid, (v) => (v > 160 ? -((v - 160) ** 2) : (v / 2) ** 2));
    this.levels = [{ w: across, h: down, posts }];
    for (let i = 0; i < 3; i++) this.levels.push(half(this.levels[i]!));
  }

  /** A smooth height at (x, z), averaged over about `grain` metres. */
  at(x: number, z: number, grain: number) {
    const k = min(3, max(0, Math.round(Math.log2(grain / 1700))));
    const { w, h, posts } = this.levels[k]!;
    const post = 2 ** k;
    const u = max(1, min(w - 2.001, ((manifest.originLon + 7) * 60 + x / metresEast) / post)),
      v = max(1, min(h - 2.001, ((manifest.originLat - 29) * 60 + z / metresNorth) / post));
    const i = floor(u + 0.5),
      j = floor(v + 0.5),
      s = u + 0.5 - i,
      t = v + 0.5 - j;
    // Quadratic B-spline weights: the slope never jumps from one survey cell to the next.
    const a = 0.5 * (1 - s) ** 2,
      c = 0.5 * s * s,
      b = 1 - a - c;
    const d = 0.5 * (1 - t) ** 2,
      f = 0.5 * t * t,
      e = 1 - d - f;
    const n = j * w + i;
    const row = (k: number) => a * posts[k - 1]! + b * posts[k]! + c * posts[k + 1]!;
    return d * row(n - w) + e * row(n) + f * row(n + w);
  }
}

function half({ w, h, posts }: Level): Level {
  const width = (w + 1) >> 1,
    height = (h + 1) >> 1;
  const out = new Float32Array(width * height);
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      let sum = 0,
        weight = 0;
      for (let y = max(0, 2 * j - 1); y <= min(h - 1, 2 * j + 1); y++)
        for (let x = max(0, 2 * i - 1); x <= min(w - 1, 2 * i + 1); x++) {
          const k = (y === 2 * j ? 2 : 1) * (x === 2 * i ? 2 : 1);
          sum += k * posts[y * w + x]!;
          weight += k;
        }
      out[j * width + i] = sum / weight;
    }
  return { w: width, h: height, posts: out };
}

/** Three corners of one tapering stroke, in pixels, from its thick head on the ridge to its point downhill. */
export type Hachure = readonly [number, number, number, number, number, number];

/**
 * Rows of strokes that hang from each contour and run downhill, heavier on the slopes that face away
 * from a light in the north-west. The lattice is tied to the world, so a pan never moves a stroke.
 */
export function hachures(
  relief: Pick<ChartRelief, 'at'>,
  corner: Vec2,
  metresPerPx: number,
  width: number,
  height: number,
  emit: (stroke: Hachure) => void,
  /** A denser screen takes a finer burin. */
  fine = 1,
) {
  const q = 4.2 / Math.sqrt(fine);
  const cell = q * metresPerPx;
  const interval = min(300, 5.2 * metresPerPx ** 0.6);
  const i0 = floor(corner.x / cell) - 1,
    j0 = floor(-corner.z / cell) - 1;
  const cols = Math.ceil(width / q) + 4,
    rows = Math.ceil(height / q) + 4;
  const field = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) field[j * cols + i] = relief.at((i + i0) * cell, -(j + j0) * cell, cell * 1.3);
  for (let j = 0; j < rows - 1; j++)
    for (let i = 0; i < cols - 1; i++) {
      const n = j * cols + i;
      const a = field[n]!,
        b = field[n + 1]!,
        c = field[n + cols]!,
        d = field[n + cols + 1]!;
      const top = max(a, b, c, d);
      if (top < 12) continue;
      const level = floor(top / interval) * interval;
      if (level < interval || min(a, b, c, d) >= level) continue;
      const gx = (b + d - a - c) / (2 * q),
        gy = (c + d - a - b) / (2 * q);
      const slope = hypot(gx, gy);
      const run = interval / (slope || 1e-9);
      if (run > 21) continue;
      const ux = -gx / slope,
        uy = -gy / slope;
      const middle = (a + b + c + d) / 4;
      const toLevel = max(-q, min(q, (middle - level) / slope));
      const grain = noise(i + i0, j + j0);
      const x = (i + i0 + 0.5) * q - corner.x / metresPerPx + ux * toLevel - uy * (grain - 0.5) * 3.4,
        y = (j + j0 + 0.5) * q + corner.z / metresPerPx + uy * toLevel + ux * (grain - 0.5) * 3.4;
      const shade = 0.5 + 0.5 * (0.7071 * ux + 0.7071 * uy);
      const steep = min(1, 7 / run);
      const weight = ((0.22 + 1.05 * steep) * (0.3 + 1.05 * shade)) / Math.sqrt(fine);
      if (weight < 0.24 / fine) continue;
      const length = min(run * 0.86, 4 + 9 * steep) * (0.8 + 0.4 * grain);
      emit([
        x - uy * weight * 0.62,
        y + ux * weight * 0.62,
        x + uy * weight * 0.62,
        y - ux * weight * 0.62,
        x + ux * length,
        y + uy * length,
      ]);
    }
}

/** A repeatable value from 0 to 1 for a cell of the world. */
export function noise(i: number, j: number) {
  let h = Math.imul(i, 374761393) + Math.imul(j, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
