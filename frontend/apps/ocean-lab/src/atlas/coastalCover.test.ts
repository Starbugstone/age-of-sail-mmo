import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { decodeTile, sampler } from './coastalDem';
import { contactSize, coverBuilder } from './coastalCover';
import { nearElevation, radius, side, step } from './coastalMesh';
import { Coast, ports } from './geography';
import { relief } from './relief';
import { districtExtent } from './townStyles';

it('anchors small groves and their shade to the same chart metres after a 512 m patch shift', () => {
  const heights = new Float32Array(side * side).fill(3);
  function grove(center: number) {
    const cover = coverBuilder(heights);
    for (let x = 208; x <= 304; x += 8)
      for (let z = -80; z <= 80; z += 8)
        cover.place({
          x,
          z,
          dx: x - center,
          dz: z,
          height: 3,
          shore: 80,
          district: 25,
          slope: 0.1,
          grove: 0.76,
          dry: 0,
          farm: 0,
          sx: 0.1,
          sz: 0,
        });
    return cover.finish();
  }
  const first = grove(0),
    next = grove(512);
  // A change in quality tier can reorder the buffer.
  const positions = (data: Float32Array, center: number) => {
    const rows: string[] = [];
    for (let i = 0; i < data.length; i += 8)
      rows.push([(data[i]! + center).toFixed(2), ...data.slice(i + 1, i + 8)].join(','));
    return rows.sort();
  };
  for (const key of ['trees', 'plants'] as const) {
    expect(first[key].data.length).toBeGreaterThan(0);
    expect(positions(first[key].data, 0)).toEqual(positions(next[key].data, 512));
  }
  const size = contactSize;
  let lit = 0,
    moved = 0;
  for (let row = 0; row < size; row++)
    for (let col = size / 4; col < size; col++) {
      const i = 4 * (row * size + col);
      if (first.contact[i + 2] !== next.contact[i - size + 2]) moved++;
      if (first.contact[i + 2]) lit++;
    }
  expect(lit).toBeGreaterThan(100);
  expect(moved).toBe(0);
});

it('keeps Sète crops, trees, stones and contact shading on the correct terrain and out of the rotated quay', () => {
  const read = (file: string) => gunzipSync(readFileSync(new URL(file, import.meta.url)));
  const bytes = read('../../../../../shared/data/world/mediterranean/shore.bin');
  const sea = new Coast(new Int32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4));
  const port = ports.find((p) => p.town.id === 'gn-2974733')!;
  const { halfWidth, back } = districtExtent(port.town.rank);
  const c = Math.cos(port.headingRad),
    s = Math.sin(port.headingRad);
  const snap = (n: number) => Math.round(n / 512) * 512;
  const center = { x: snap(port.town.approach.x), z: snap(port.town.approach.z) };
  const dem = sampler(new Map([[46003, decodeTile(read('../../public/assets/world/relief/N43E003.bin'))]]));
  const tile = relief(center, sea, read('./elevation.bin'), dem);
  let minShore = Infinity,
    minMargin = Infinity,
    buried = 0;
  for (const { data, counts } of [tile.plants, tile.trees, tile.stones]) {
    expect(counts[0]).toBeGreaterThan(0);
    expect(counts[0]).toBeLessThan(counts[1]!);
    expect(counts[1]).toBeLessThanOrEqual(counts[2]!);
    expect(counts[2]).toBe(data.length / 8);
    expect(data.every(Number.isFinite)).toBe(true);
    for (let i = 0; i < data.length; i += 8) {
      const dx = data[i]!,
        dz = data[i + 2]!,
        span = data[i + 3]!;
      const x = center.x + dx,
        z = center.z + dz;
      // Even the tips of the tilted grasses stay landward of the polygon.
      minShore = Math.min(minShore, sea.signedDistance(x, z) - 0.6 * span);
      const u = x - port.x,
        v = z - port.z;
      if (Math.hypot(u, v) < 172)
        minMargin = Math.min(
          minMargin,
          Math.max(Math.abs(u * c - v * s) - halfWidth, u * s + v * c - back) - 0.6 * span,
        );
      if (Math.max(Math.abs(dx), Math.abs(dz)) >= radius) continue;
      const h = nearElevation(tile.heights, (dx + radius) / step, (dz + radius) / step);
      const sink = h - data[i + 1]!;
      if (!(h > 0 && sink >= 0 && sink < data[i + 4]!)) buried++;
    }
  }
  expect(minShore).toBeGreaterThan(0);
  expect(minMargin).toBeGreaterThan(0);
  expect(minMargin).toBeLessThan(80);
  expect(buried).toBe(0);
  let overdraw = 0,
    extra = 0;
  for (let i = 0; i < tile.contact.length; i += 4) {
    const low = tile.contact[i]!,
      medium = tile.contact[i + 1]!,
      high = tile.contact[i + 2]!;
    if (low > medium || medium > high) overdraw++;
    if (medium < high) extra++;
  }
  expect(overdraw).toBe(0);
  expect(extra).toBeGreaterThan(0);
  expect(tile.normals.every(Number.isFinite)).toBe(true);
  expect(tile.sky.every((v) => Number.isFinite(v) && v >= 0)).toBe(true);
  expect(tile.colors.some((v, i) => i % 4 === 3 && v > 0.8)).toBe(true);
  expect(tile.sites.every((kind, i) => i % 5 !== 3 || kind === 1 || kind === 2)).toBe(true);
}, 20000);
