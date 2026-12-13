import type { ElevationField } from './field';

/** Halve the post density at each handoff. Keep the coastal mesh, its morph
 * targets and vegetation roots on exactly the same three triangulations. */
export const terrainStrides = [1, 2, 4] as const;

/** All three interiors end on the same full-resolution boundary, including the corner cells. */
export function patchGeometry(cells: number, stride: number, spacing: number) {
  const positions: number[] = [];
  const indices: number[] = [];
  const vertices = new Map<number, number>();
  const vertex = (x: number, z: number) => {
    const key = z * (cells + 1) + x;
    let id = vertices.get(key);
    if (id === undefined) {
      id = positions.length / 3;
      vertices.set(key, id);
      positions.push(x * spacing, 0, z * spacing);
    }
    return id;
  };
  for (let z = 0; z < cells; z += stride) {
    for (let x = 0; x < cells; x += stride) {
      const east = x + stride,
        north = z + stride;
      if (stride === 1 || (x > 0 && z > 0 && east < cells && north < cells)) {
        const a = vertex(x, z),
          b = vertex(east, z),
          c = vertex(east, north),
          d = vertex(x, north);
        indices.push(a, b, c, a, c, d);
      } else {
        const border: number[] = [];
        for (let col = x; col < east; col += z === 0 ? 1 : stride) border.push(vertex(col, z));
        for (let row = z; row < north; row += east === cells ? 1 : stride) border.push(vertex(east, row));
        for (let col = east; col > x; col -= north === cells ? 1 : stride) border.push(vertex(col, north));
        for (let row = north; row > z; row -= x === 0 ? 1 : stride) border.push(vertex(x, row));
        const center = vertex(x + stride / 2, z + stride / 2);
        for (let k = 0; k < border.length; k++) indices.push(center, border[k]!, border[(k + 1) % border.length]!);
      }
    }
  }
  return { positions, indices };
}

/** Fixed lookup of the triangles covering each fine cell. Use the same triangle plane as the
 * drawn patch to seat tree roots and talus on each LOD, including the stitched edge fans. */
export function patchWeights(cells: number, stride: number) {
  const { positions, indices } = patchGeometry(cells, stride, 1);
  const buckets = Array.from({ length: cells * cells }, () => [] as number[]);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]! * 3,
      b = indices[i + 1]! * 3,
      c = indices[i + 2]! * 3;
    const minX = Math.min(positions[a]!, positions[b]!, positions[c]!);
    const maxX = Math.max(positions[a]!, positions[b]!, positions[c]!);
    const minZ = Math.min(positions[a + 2]!, positions[b + 2]!, positions[c + 2]!);
    const maxZ = Math.max(positions[a + 2]!, positions[b + 2]!, positions[c + 2]!);
    for (let z = minZ; z < maxZ; z++) for (let x = minX; x < maxX; x++) buckets[z * cells + x]!.push(i);
  }
  return (u: number, v: number) => {
    const bucket = buckets[Math.min(cells - 1, Math.floor(v)) * cells + Math.min(cells - 1, Math.floor(u))]!;
    for (const i of bucket) {
      const a = indices[i]! * 3,
        b = indices[i + 1]! * 3,
        c = indices[i + 2]! * 3;
      const ax = positions[a]!,
        az = positions[a + 2]!,
        bx = positions[b]! - ax,
        bz = positions[b + 2]! - az,
        cx = positions[c]! - ax,
        cz = positions[c + 2]! - az;
      const det = bx * cz - bz * cx;
      const beta = ((u - ax) * cz - (v - az) * cx) / det;
      const gamma = (bx * (v - az) - bz * (u - ax)) / det;
      const alpha = 1 - beta - gamma;
      if (Math.min(alpha, beta, gamma) < -1e-8) continue;
      return { ax, az, bx, bz, cx, cz, alpha, beta, gamma };
    }
    throw new Error('Uncovered terrain patch cell');
  };
}

export function patchSampler(cells: number, stride: number) {
  const weights = patchWeights(cells, stride);
  return (f: ElevationField, tile: number, x: number, z: number) => {
    const col = (tile % f.columns) * cells,
      row = Math.floor(tile / f.columns) * cells;
    const u = (x - f.bounds.minX) / f.spacing - col,
      v = (z - f.bounds.minZ) / f.spacing - row;
    const { ax, az, bx, bz, cx, cz, alpha, beta, gamma } = weights(u, v);
    const post = (row + az) * f.width + col + ax;
    return (
      alpha * f.metres[post]! + beta * f.metres[post + bz * f.width + bx]! + gamma * f.metres[post + cz * f.width + cx]!
    );
  };
}

/** For each vertex, three offsets in metres to its parent triangle's posts and two
 * barycentric weights. Every instance of this patch shares the same stencil. */
export function parentStencil(positions: number[], cells: number, spacing: number, parentStride: number) {
  const weights = patchWeights(cells, parentStride);
  const x = new Float32Array((positions.length / 3) * 4),
    z = new Float32Array(x.length);
  for (let i = 0, k = 0; i < positions.length; i += 3, k += 4) {
    const u = positions[i]! / spacing,
      v = positions[i + 2]! / spacing;
    const { ax, az, bx, bz, cx, cz, alpha, beta } = weights(u, v);
    x.set([(ax - u) * spacing, (ax + bx - u) * spacing, (ax + cx - u) * spacing, alpha], k);
    z.set([(az - v) * spacing, (az + bz - v) * spacing, (az + cz - v) * spacing, beta], k);
  }
  return { x, z };
}
