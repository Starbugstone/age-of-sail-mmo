import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { ChartData } from '@aos/contracts';
import manifest from '@shared/data/world/lab-region/manifest.json';
import { ElevationField, type Region } from './field';
import { patchGeometry, patchSampler } from './patch';

const region = manifest as Region;
const contours = JSON.parse(
  readFileSync(new URL('../../../../shared/data/world/lab-region/chart.json', import.meta.url), 'utf8'),
) as Pick<ChartData, 'coastlines' | 'shallows'>;
const tiles = readFileSync(new URL('../../../../shared/data/world/lab-region/tiles.bin', import.meta.url));
const field = new ElevationField(region, Uint8Array.from(gunzipSync(tiles)).buffer);

describe('signed elevation tiles', () => {
  it('interpolates all four corners, including across chunk boundaries, and clamps to the outer posts', () => {
    const sample = { ...region, bounds: { minX: 100, maxX: 104, minZ: -8, maxZ: -6 }, chunkSize: 2, cellsPerChunk: 1 };
    const bytes = new ArrayBuffer(24);
    const data = new DataView(bytes);
    // Adjacent tiles share the 4 and 16 m posts. There is deliberately no symmetry in Z.
    for (const [tile, posts] of [
      [-2, 4, 8, 16],
      [4, 24, 16, 30],
    ].entries())
      posts.forEach((v, i) => data.setInt16(tile * 12 + i * 2, v * 10, true));
    const query = new ElevationField(sample, bytes);
    expect(query.elevationAt(101, -7.5)).toBeCloseTo(3.75);
    expect(query.elevationAt(102, -7)).toBe(10);
    expect(query.elevationAt(103, -7)).toBe(18.5);
    expect(query.elevationAt(500, 3)).toBe(30);
    expect(query.elevationAt(-500, -99)).toBe(-2);
    expect(() => new ElevationField(sample, new ArrayBuffer(23))).toThrow('tile archive');
  });
  it('spawns in deep water with the wild coast in sailing distance', () => {
    const { x, z } = region.spawn.pos;
    const distance = Math.min(...contours.coastlines.flat().map((p) => Math.hypot(p.x - x, p.z - z)));
    expect(field.elevationAt(x, z)).toBeLessThan(-12);
    expect(distance).toBeGreaterThan(1000);
    expect(distance).toBeLessThan(2000);
  });
  it.each([
    ['coastlines', 0],
    ['shallows', -3],
  ] as const)('keeps sailed depths along complete simplified %s rings', (kind, level) => {
    let worst = 0;
    for (const ring of contours[kind]) {
      expect(ring.length).toBeGreaterThanOrEqual(3);
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]!,
          b = ring[(i + 1) % ring.length]!;
        const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 2));
        for (let j = 0; j <= steps; j++) {
          const t = j / steps;
          worst = Math.max(worst, Math.abs(field.elevationAt(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t) - level));
        }
      }
    }
    expect(worst).toBeLessThan(0.35);
  });
});

it.each([1, 4, 8])('stitches the LOD at stride %i to every adjacent elevation post', (stride) => {
  const cells = region.cellsPerChunk;
  const { positions, indices } = patchGeometry(cells, stride, 1);
  // Only perimeter edges appear once. Check topology as well as coordinates to catch T junctions.
  const uses = new Map<string, number>();
  for (let i = 0; i < indices.length; i += 3)
    for (let j = 0; j < 3; j++) {
      const a = indices[i + j]!,
        b = indices[i + ((j + 1) % 3)]!;
      const key = Math.min(a, b) + ',' + Math.max(a, b);
      uses.set(key, (uses.get(key) ?? 0) + 1);
    }
  const boundary = [...uses.entries()].filter(([, n]) => n === 1);
  expect(boundary).toHaveLength(4 * cells);
  for (const [key] of boundary) {
    const [a, b] = key.split(',').map(Number) as [number, number];
    expect(Math.hypot(positions[a * 3]! - positions[b * 3]!, positions[a * 3 + 2]! - positions[b * 3 + 2]!)).toBe(1);
  }
});

it.each([1, 4, 8])('seats props on the triangles actually drawn at stride %i', (stride) => {
  const cells = region.cellsPerChunk;
  const tile = Math.floor(field.rows / 2) * field.columns + Math.floor(field.columns / 2);
  const x0 = field.bounds.minX + (tile % field.columns) * region.chunkSize;
  const z0 = field.bounds.minZ + Math.floor(tile / field.columns) * region.chunkSize;
  const { positions, indices } = patchGeometry(cells, stride, field.spacing);
  const sample = patchSampler(cells, stride);
  for (let i = 0; i < indices.length; i += 3) {
    const triangle = [indices[i]!, indices[i + 1]!, indices[i + 2]!];
    const x = triangle.map((v) => x0 + positions[v * 3]!),
      z = triangle.map((v) => z0 + positions[v * 3 + 2]!);
    const y = triangle.map((_, j) => field.elevationAt(x[j]!, z[j]!));
    const average = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / 3;
    expect(sample(field, tile, average(x), average(z))).toBeCloseTo(average(y), 5);
  }
});
