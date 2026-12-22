/** The central square is also the ocean's triangulated height texture. Each
 * surrounding ring doubles the stride, keeping every post on its inner rim. */
export const step = 8;
export const side = 257;
export const radius = ((side - 1) * step) / 2;
export const horizon = 14336;
const limits = [radius, 1536, 3072, 4608, 7168, 11264, horizon];

/** The rolling tile moves in multiples of 512 m, so even the farthest ridge is
 * sampled on the same geographic lattice after a shift. Built once per worker. */
function makeMesh() {
  const east: number[] = [],
    north: number[] = [],
    pitch: number[] = [],
    triangles: number[] = [];
  const rings: { limit: number; width: number; indices: Uint32Array; index: (x: number, z: number) => number }[] = [];
  for (const [level, limit] of limits.entries()) {
    const stride = step << level;
    const inner = rings.at(-1);
    const hole = inner?.limit ?? -1;
    const width = (2 * limit) / stride + 1;
    const indices = new Uint32Array(width * width);
    const slot = (x: number, z: number) => ((z + limit) / stride) * width + (x + limit) / stride;
    const index = (x: number, z: number) => indices[slot(x, z)]!;
    for (let z = -limit; z <= limit; z += stride) {
      for (let x = -limit; x <= limit; x += stride) {
        const r = Math.max(Math.abs(x), Math.abs(z));
        if (r < hole) continue;
        if (inner && r === hole) {
          indices[slot(x, z)] = inner.index(x, z);
        } else {
          indices[slot(x, z)] = east.length;
          east.push(x);
          north.push(z);
          pitch.push(stride);
        }
      }
    }
    for (let z = -limit; z < limit; z += stride) {
      for (let x = -limit; x < limit; x += stride) {
        const right = x + stride,
          top = z + stride;
        const across = x >= -hole && right <= hole;
        const along = z >= -hole && top <= hole;
        if (across && along) continue;
        const a = index(x, z),
          b = index(right, z),
          c = index(x, top),
          d = index(right, top);
        // Keep the SW–NE diagonal. Split just the triangle that meets a
        // finer neighbour, at that neighbour's actual intermediate vertex.
        if (inner && across && z === hole) {
          const m = inner.index(x + stride / 2, z);
          triangles.push(a, m, d, m, b, d);
        } else if (inner && along && right === -hole) {
          const m = inner.index(right, z + stride / 2);
          triangles.push(a, b, m, a, m, d);
        } else triangles.push(a, b, d);
        if (inner && across && top === -hole) {
          const m = inner.index(x + stride / 2, top);
          triangles.push(a, d, m, a, m, c);
        } else if (inner && along && x === hole) {
          const m = inner.index(x, z + stride / 2);
          triangles.push(a, d, m, m, d, c);
        } else triangles.push(a, d, c);
      }
    }
    rings.push({ limit, width, indices, index });
  }
  // A tile probes the skyline millions of times. Ring boundaries are
  // multiples of 512 m, so a tiny lookup replaces a search per neighbour.
  const band = new Uint8Array(horizon / 512 + 1);
  for (let i = 0; i < band.length; i++) band[i] = limits.findIndex((limit) => limit >= i * 512);
  return {
    east: new Int16Array(east),
    north: new Int16Array(north),
    pitch: new Uint16Array(pitch),
    triangles: new Uint32Array(triangles),
    /** Sample the closest post on the appropriate ring for broad slope and sky shading. */
    post(this: void, x: number, z: number) {
      const r = Math.max(Math.abs(x), Math.abs(z));
      if (r <= radius) return Math.round((z + radius) / step) * side + Math.round((x + radius) / step);
      const level = band[Math.ceil(Math.min(r, horizon) / 512)]!;
      const s = step << level;
      const { width, indices } = rings[level]!;
      const mid = (width - 1) / 2;
      const col = Math.max(0, Math.min(width - 1, Math.round(x / s) + mid));
      const row = Math.max(0, Math.min(width - 1, Math.round(z / s) + mid));
      return indices[row * width + col]!;
    },
    /** Height of the drawn triangles at any point of the tile, so that a house stands on
     * the mesh and not on the finer survey under it. `positions` belongs to this tile. */
    surface(this: void, positions: Float32Array, x: number, z: number) {
      const r = Math.max(Math.abs(x), Math.abs(z));
      const level = r <= radius ? 0 : band[Math.ceil(Math.min(r, horizon) / 512)]!;
      const { width, indices } = rings[level]!;
      const s = step << level,
        mid = (width - 1) / 2;
      const u = Math.max(0, Math.min(width - 1, x / s + mid)),
        v = Math.max(0, Math.min(width - 1, z / s + mid));
      const i = Math.min(width - 2, Math.floor(u)),
        j = Math.min(width - 2, Math.floor(v));
      const at = (col: number, row: number) => positions[3 * indices[row * width + col]! + 1]!;
      return corner(at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1), u - i, v - j);
    },
  };
}

/** The SW–NE diagonal that every square of the land and of the ocean shader is split along. */
const corner = (a: number, b: number, c: number, d: number, fx: number, fz: number) =>
  fx >= fz ? a + fx * (b - a) + fz * (d - b) : a + fx * (d - c) + fz * (c - a);

let shared: ReturnType<typeof makeMesh> | undefined;
export const coastalMesh = () => (shared ??= makeMesh());

/** Same diagonal as the ocean shader. Use for the CPU seabed and for placing
 * the foot of an offset plant between posts in the inner square. */
export function nearElevation(heights: Float32Array, u: number, v: number) {
  const i = Math.min(side - 2, Math.floor(u)),
    j = Math.min(side - 2, Math.floor(v));
  const k = j * side + i;
  return corner(heights[k]!, heights[k + 1]!, heights[k + side]!, heights[k + side + 1]!, u - i, v - j);
}
