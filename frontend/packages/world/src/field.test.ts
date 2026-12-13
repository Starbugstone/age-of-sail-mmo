import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { ChartData } from '@aos/contracts';
import manifest from '@shared/data/world/lab-region/manifest.json';
import { ElevationField, type Region } from './field';
import { patchGeometry, patchSampler, terrainStrides } from './patch';

const region = manifest as Region;
const contours = JSON.parse(
  readFileSync(new URL('../../../../shared/data/world/lab-region/chart.json', import.meta.url), 'utf8'),
) as Pick<ChartData, 'coastlines' | 'shallows'>;
const tiles = readFileSync(new URL('../../../../shared/data/world/lab-region/tiles.bin', import.meta.url));
const field = new ElevationField(region, Uint8Array.from(gunzipSync(tiles)).buffer);

describe('signed elevation tiles', () => {
  it('follows both triangle planes across chunk boundaries and clamps to the outer posts', () => {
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
    expect(query.elevationAt(101, -7.5)).toBe(4);
    expect(query.elevationAt(102, -7)).toBe(10);
    expect(query.elevationAt(103, -7)).toBe(17);
    expect(query.elevationAt(500, 3)).toBe(30);
    expect(query.elevationAt(-500, -99)).toBe(-2);
    expect(() => new ElevationField(sample, new ArrayBuffer(23))).toThrow('tile archive');
  });
  it('matches barycentric heights on both indexed mesh triangles, their edges and vertices', () => {
    const cells = region.cellsPerChunk;
    const mesh = patchGeometry(cells, 1, 1);
    let seed = 1208;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    // The first cells straddle the rocky fixture coast and a chunk seam. Include outer posts too.
    const samples: [number, number][] = [
      [511, 557],
      [512, 557],
      [512, 556],
      [0, 0],
      [field.width - 2, field.height - 2],
    ];
    for (let n = 0; n < 128; n++)
      samples.push([Math.floor(random() * (field.width - 1)), Math.floor(random() * (field.height - 1))]);
    for (const [col, row] of samples) {
      const tileX = col - (col % cells),
        tileZ = row - (row % cells);
      const start = 6 * ((row % cells) * cells + (col % cells));
      for (const first of [start, start + 3]) {
        const vertices = mesh.indices.slice(first, first + 3).map((id) => {
          const x = tileX + mesh.positions[id * 3]!,
            z = tileZ + mesh.positions[id * 3 + 2]!;
          return { x, z, y: field.metres[z * field.width + x]! };
        });
        const weights = [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
          [0.5, 0.5, 0],
          [0, 0.5, 0.5],
          [0.5, 0, 0.5],
        ];
        for (let n = 0; n < 4; n++) {
          const a = random(),
            b = random() * (1 - a);
          weights.push([a, b, 1 - a - b]);
        }
        for (const w of weights) {
          const blend = (axis: 'x' | 'y' | 'z') => vertices.reduce((sum, v, i) => sum + w[i]! * v[axis], 0);
          const x = field.bounds.minX + blend('x') * field.spacing;
          const z = field.bounds.minZ + blend('z') * field.spacing;
          expect(field.elevationAt(x, z)).toBeCloseTo(blend('y'), 6);
        }
      }
    }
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

it('gives Serra d’Albèra a long crest, a steep north scarp and a gentler southern flank', () => {
  const { x, z } = region.places.find((place) => place.id === 'ridge')!.pos;
  const crest = field.elevationAt(x, z);
  expect(crest).toBeGreaterThan(270);
  expect(Math.max(...field.tileMax)).toBeLessThan(370);
  expect(field.elevationAt(x + 300, z + 70)).toBeGreaterThan(220);
  const northDrop = crest - field.elevationAt(x, z + 180);
  const southDrop = crest - field.elevationAt(x, z - 180);
  expect(northDrop).toBeGreaterThan(110);
  expect(northDrop).toBeGreaterThan(1.7 * southDrop);
});

it('preserves the skyline of Serra d’Albèra from the northeast approach', () => {
  const { chunkSize, cellsPerChunk, bounds } = region;
  const samplers = terrainStrides.slice(1).map((stride) => patchSampler(cellsPerChunk, stride));
  const worst = samplers.map(() => 0);
  // Compare the rise/run of each silhouette to the full survey on the
  // same rays, at a low chase camera height, before haze and vegetation.
  for (let bearing = 202; bearing <= 252; bearing += 0.5) {
    const angle = (bearing * Math.PI) / 180;
    let reference = -Infinity;
    const peaks = samplers.map(() => -Infinity);
    for (let d = 600; d < 2300; d += 4) {
      const x = 2129 + d * Math.sin(angle),
        z = 3947 + d * Math.cos(angle);
      const col = Math.floor((x - bounds.minX) / chunkSize);
      const row = Math.floor((z - bounds.minZ) / chunkSize);
      const tile = row * field.columns + col;
      reference = Math.max(reference, (field.elevationAt(x, z) - 12) / d);
      samplers.forEach((sample, i) => {
        peaks[i] = Math.max(peaks[i]!, (sample(field, tile, x, z) - 12) / d);
      });
    }
    peaks.forEach((peak, i) => {
      worst[i] = Math.max(worst[i]!, Math.abs(peak - reference));
    });
  }
  // Approximate vertical pixel error in a level view at 720p, vertical FOV 0.8 rad.
  const focalLength = 360 / Math.tan(0.4);
  expect(worst[0]! * focalLength).toBeLessThan(3);
  expect(worst[1]! * focalLength).toBeLessThan(6);
});

it.each(terrainStrides)('stitches the LOD at stride %i to every adjacent elevation post', (stride) => {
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

it.each(terrainStrides)('seats props on the triangles actually drawn at stride %i', (stride) => {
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
