import { deepStrictEqual } from 'node:assert';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import manifest from '@shared/data/world/lab-region/manifest.json';
import { ElevationField, type Region } from './field';
import { oliveCaps, oliveGrove, pineStand } from './groves';
import { patchSampler, terrainStrides } from './patch';
import { populate } from './scatter';
import { visitVisible, propRange, viewDistance } from './distance';
import { distanceToLanding, harbourLayouts } from './harbourLayout';
import { oliveShade } from './groundShade';
import { ridgeHorizons } from './landLight';

const bytes = readFileSync(new URL('../../../../shared/data/world/lab-region/tiles.bin', import.meta.url));
const field = new ElevationField(manifest as Region, Uint8Array.from(gunzipSync(bytes)).buffer);
const ports = harbourLayouts(field.region.regionId, field);
const stands = Array.from({ length: field.tileMax.length }, (_, tile) => oliveGrove(field, tile, ports));
const groveTrees = stands.flat();

describe('vegetation on the coastal slopes', () => {
  const samplers = terrainStrides.map((stride) => patchSampler(field.region.cellsPerChunk, stride));

  // A single tile rising to the east. Its contours run north to south.
  function hillside(cover: number) {
    const region = structuredClone(field.region);
    region.bounds = { minX: 0, minZ: 0, maxX: 500, maxZ: 500 };
    const hill = new ElevationField(region, new ArrayBuffer(3 * (region.cellsPerChunk + 1) ** 2));
    hill.surface.fill(cover);
    hill.tileMax.fill(120);
    for (let k = 0; k < hill.metres.length; k++) hill.metres[k] = 20 + (k % hill.width) * hill.spacing * 0.2;
    return hill;
  }

  it('groups pines along sheltered contours without wrapping at the edge of the survey', () => {
    const hill = hillside(15);
    const stand = (x: number) => pineStand(hill, x, 250, 0.3, () => 0.5);
    const trees = stand(200);
    expect(trees.length).toBeGreaterThan(5);
    expect(trees.length).toBeLessThanOrEqual(12);
    const spanX = Math.max(...trees.map((p) => Math.abs(p.x - 200)));
    const spanZ = Math.max(...trees.map((p) => Math.abs(p.z - 250)));
    expect(spanZ).toBeGreaterThan(spanX);
    expect(stand(1).some((p) => p.x < 0)).toBe(false);
    expect(stand(499).some((p) => p.x >= 500)).toBe(false);
    hill.surface.fill(2);
    expect(stand(200)).toEqual([]);
    hill.surface.fill(15);
    hill.metres.fill(250);
    expect(stand(200)).toEqual([]);
    hill.surface.fill(255);
    hill.metres.fill(14);
    expect(stand(200)).toEqual([]);
  });

  it('widens maquis along the contour and retains more of the sheltered patches offshore', () => {
    const hill = hillside(4);
    for (const kind of ['pine', 'cypress', 'talus'] as const) hill.region.placement[kind].attempts = 0;
    const sparse = populate(hill, 0, samplers, []);
    hill.surface.fill(15);
    const dense = populate(hill, 0, samplers, []);
    expect(dense.length).toBeGreaterThan(0);
    expect(dense).toHaveLength(sparse.length);
    expect(dense.every((p, i) => p.sx > sparse[i]!.sx)).toBe(true);
    expect(dense.every((p) => p.heights.every((y) => y + 0.2 * p.sy < hill.elevationAt(p.x, p.z)))).toBe(true);
    expect(dense.some((p) => Math.abs(p.sin) > 0.9)).toBe(true);
    expect(dense.some((p) => Math.abs(p.cos) > 0.8)).toBe(true);
    const reaches = (stand: typeof dense, distance: number) =>
      stand.filter((p) => (propRange(p.type, p.sx, p.rank, 0.79)?.end ?? 0) > distance).length;
    expect(reaches(dense, 900)).toBeGreaterThan(reaches(sparse, 900));
    expect(reaches(dense, 900)).toBeLessThan(dense.length);
    expect(reaches(dense, 1700)).toBe(0);
  });

  it('replays each port tile and keeps all groups on their mesh and clear of the landing and lanes', () => {
    const size = field.region.chunkSize;
    for (const { port, parts } of ports) {
      const col = Math.floor((port.quay.x - field.bounds.minX) / size);
      const row = Math.floor((port.quay.z - field.bounds.minZ) / size);
      const west = field.bounds.minX + col * size,
        south = field.bounds.minZ + row * size;
      const tile = row * field.columns + col;
      const stand = populate(field, tile, samplers, ports);
      deepStrictEqual(populate(field, tile, samplers, ports), stand);
      for (const type of [0, 2, 3]) expect(stand.some((p) => p.type === type)).toBe(true);
      const invalid = stand.find(
        ({ x, z, heights, sx, sz }) =>
          x < west ||
          x >= west + size ||
          z < south ||
          z >= south + size ||
          !heights.every(Number.isFinite) ||
          distanceToLanding(ports, x, z) < 5 * Math.max(sx, sz) ||
          parts.some((p) => Math.max(Math.abs(p.x - x), Math.abs(p.z - z)) < 9),
      );
      expect(invalid).toBeUndefined();
    }
  });
});

function oliveLod(d2: number, detail: number, rank: number) {
  const range = propRange(4, 1, rank, detail);
  if (!range || d2 >= range.end ** 2) return -1;
  return d2 < range.split ** 2 ? 0 : 1;
}

describe('olive groves on the littoral benches', () => {
  it('replays the same stands and clears water, quays, buildings and lanes', () => {
    for (const [tile, trees] of stands.entries()) deepStrictEqual(oliveGrove(field, tile, ports), trees);
    expect(groveTrees.length).toBeGreaterThan(0);
    const invalid = groveTrees.find(
      ({ x, z, scale }) =>
        !(field.elevationAt(x, z) >= 4) ||
        !(distanceToLanding(ports, x, z) > 4 * scale) ||
        ports.some(({ parts }) => parts.some((p) => Math.max(Math.abs(p.x - x), Math.abs(p.z - z)) < 12)),
    );
    expect(invalid).toBeUndefined();
  });
  it('offers detailed crowns in front of both port approaches and the back of the beach', () => {
    for (const [x, z, heading] of [
      [55, -74, 30],
      [2008, -1482, 55],
      [-347, 672, 8],
    ] as const) {
      const bearing = (heading * Math.PI) / 180;
      const view = {
        x,
        z,
        east: Math.sin(bearing),
        north: Math.cos(bearing),
        sinHalf: Math.sin(0.68),
        cosHalf: Math.cos(0.68),
        margin: 0,
      };
      const count = groveTrees.filter(
        (tree) => tree.rank >= 0.19 && oliveLod(viewDistance(tree.x, tree.z, view), 0.79, tree.rank) === 0,
      ).length;
      expect(count).toBeGreaterThan(0);
    }
  });
  it('skips Low and thins the outer groves before culling them', () => {
    expect(oliveLod(0, 0.56, 0)).toBe(-1);
    expect(oliveLod(0, 0.79, 0.8)).toBe(-1);
    expect(oliveLod(310 ** 2, 0.79, 0.4)).toBe(1);
    expect(oliveLod(150 ** 2, 1, 0.4)).toBe(0);
    expect(oliveLod(800 ** 2, 1, 0.5)).toBe(-1);
    expect(oliveLod(1050 ** 2, 1, 0.3)).toBe(1);
    expect(oliveLod(1101 ** 2, 1, 0.3)).toBe(-1);
  });
});

it('records open sky on flat land and the correct bearing of a southern ridge', () => {
  const width = 41,
    height = 41;
  const metres = new Float32Array(width * height);
  const fixture = { width, height, spacing: 2, metres };
  expect(ridgeHorizons(fixture).pixels.every((p) => p === 0)).toBe(true);
  metres.fill(20, 10 * width, 11 * width);
  const { w, pixels } = ridgeHorizons(fixture);
  const offset = (5 * w + 5) * 4;
  expect([...pixels.slice(offset, offset + 4)]).toEqual([0, Math.round((255 * 18) / Math.hypot(18, 20)), 0, 0]);
  expect(ridgeHorizons(fixture).pixels).toEqual(pixels);
});

it('preserves the nearest crowns when both olive batches overflow within a camera wedge', () => {
  const tileSize = field.region.chunkSize;
  const occupied = stands
    .map((stand, index) => ({
      west: field.bounds.minX + (index % field.columns) * tileSize,
      south: field.bounds.minZ + Math.floor(index / field.columns) * tileSize,
      trees: stand.filter((tree) => tree.rank >= 0.19),
    }))
    .filter((tile) => tile.trees.length > 0);
  let largestClose = 0,
    largestFar = 0;
  // Sample approaches from navigable water and rotate a 90° wedge across every shore.
  for (let z = field.bounds.minZ; z < field.bounds.maxZ; z += 125)
    for (let x = field.bounds.minX; x < field.bounds.maxX; x += 125) {
      if (field.elevationAt(x, z) > -2) continue;
      type Visible = { tree: (typeof groveTrees)[number]; d: number; split: number };
      const visible: Visible[] = [];
      for (const tile of occupied) {
        const dx = Math.max(0, tile.west - x, x - tile.west - tileSize);
        const dz = Math.max(0, tile.south - z, z - tile.south - tileSize);
        if (oliveLod(dx * dx + dz * dz, 1, 0) < 0) continue;
        for (const tree of tile.trees) {
          const east = tree.x - x,
            north = tree.z - z;
          const d = Math.hypot(east, north);
          const range = propRange(4, tree.scale, tree.rank, 1)!;
          if (d < range.end) visible.push({ tree, d, split: range.split });
        }
      }
      for (const [east, north] of [
        [1, 0],
        [0, 1],
        [-1, 0],
        [0, -1],
      ] as const) {
        const view = { x, z, east, north, sinHalf: Math.SQRT1_2, cosHalf: Math.SQRT1_2, margin: 70.5 };
        const wedge = visible.filter((p) => Number.isFinite(viewDistance(p.tree.x, p.tree.z, view)));
        const nClose = wedge.filter((p) => p.d < p.split).length;
        const nFar = wedge.length - Math.min(oliveCaps[0], nClose);
        if (nClose <= largestClose && nFar <= largestFar) continue;
        largestClose = Math.max(largestClose, nClose);
        largestFar = Math.max(largestFar, nFar);
        const close: Visible[] = [],
          far: Visible[] = [];
        visitVisible(wedge.reverse(), oliveCaps, 0, (p, fine, coarse) => {
          if (fine) close.push(p);
          if (coarse) far.push(p);
        });
        const ordered = [...wedge].sort((a, b) => a.d - b.d);
        deepStrictEqual(close, ordered.filter((p) => p.d < p.split).slice(0, oliveCaps[0]));
        deepStrictEqual(far, ordered.filter((p) => !close.includes(p) || p.d > 0.7 * p.split).slice(0, oliveCaps[1]));
      }
    }
  expect(largestClose).toBeGreaterThan(oliveCaps[0]);
  expect(largestFar).toBeGreaterThan(oliveCaps[1]);
});

it('removes all olive contact on Low and restores the underlying ground when the selected trees change', () => {
  const base = new Uint8Array((field.width - 1) * (field.height - 1)).fill(18);
  const shade = oliveShade(field, base);
  expect(shade.update([])).toBeUndefined();
  expect(shade.update([{ x: 172, z: 150, sx: 1.2 }])).toBeDefined();
  expect(shade.pixels.some((v) => v > 18)).toBe(true);
  expect(shade.update([])).toBeDefined();
  expect(Buffer.compare(shade.pixels, base)).toBe(0);
});

it.each([
  [1, 0],
  [-1, 2],
])('encodes an isolated east or west ridge on its correct channel', (sign, channel) => {
  const width = 41,
    metres = new Float32Array(width * width);
  metres[16 * width + 20 + 9 * sign] = 22;
  const { pixels, w } = ridgeHorizons({ width, height: width, spacing: 2, metres });
  const offset = (5 * w + 5) * 4,
    expected = [0, 0, 0, 0];
  expected[channel] = Math.round(255 / Math.sqrt(2));
  expect([...pixels.subarray(offset, offset + 4)]).toEqual(expected);
});

it('keeps the ridge hook aligned with Babylon StandardMaterial directional diffuse and specular arguments', async () => {
  const { lightFragment } = await import('@babylonjs/core/Shaders/ShadersInclude/lightFragment');
  const source = lightFragment.shader.replace(/\s/g, '');
  expect(source).toContain(
    'info=computeLighting(viewDirectionW,normalW,light{X}.vLightData,diffuse{X}.rgb,light{X}.vLightSpecular.rgb,diffuse{X}.a,glossiness);',
  );
});
