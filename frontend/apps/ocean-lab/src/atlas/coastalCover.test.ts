import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { decodeTile, sampler } from './coastalDem';
import { contactSize, coverBuilder } from './coastalCover';
import { nearElevation, radius, side, step } from './coastalMesh';
import { Coast, ports } from './geography';
import { bareHabit } from './coastalRegions';
import { relief } from './relief';
import { districtExtent } from './townStyles';
import { instanceAxes } from './coastalScatter';

const habit = { ...bareHabit(), craggy: 0.6, wooded: 0.3, scrubby: 0.5, olive: 0.4, pine: 0.4, cypress: 0.1 };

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
          cove: 0,
          wood: 0,
          habit,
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
}, 20000);

it('beds compact ledges in the same sloping plane across a tile snap', () => {
  const sx = -0.75,
    sz = 1,
    slope = Math.hypot(sx, sz);
  function ledges(center: number) {
    const plane = (x: number, z: number) => 450 + sx * x + sz * z;
    const heights = Float32Array.from({ length: side * side }, (_, n) =>
      plane(center + (n % side) * step - radius, Math.floor(n / side) * step - radius),
    );
    const cover = coverBuilder(heights);
    for (let x = 192; x <= 320; x += 16)
      for (let z = -64; z <= 64; z += 16)
        cover.place({
          x,
          z,
          dx: x - center,
          dz: z,
          height: plane(x, z),
          shore: 80,
          district: 80,
          slope,
          sx,
          sz,
          grove: -0.6,
          dry: 0,
          cove: 0,
          wood: 0,
          habit,
          farm: 0,
        });
    const { stones, contact } = cover.finish();
    const { data, counts } = stones;
    const pixel = (offset: number) => Math.floor(((offset + radius) * contactSize) / (2 * radius));
    expect(counts[0]).toBeGreaterThan(0);
    const rows: string[] = [];
    for (let i = 0; i < data.length; i += 8) {
      const x = center + data[i]!,
        z = data[i + 2]!;
      const width = data[i + 3]!,
        height = data[i + 4]!;
      expect(width).toBeLessThanOrEqual(14);
      expect(height / width).toBeGreaterThanOrEqual(0.34);
      expect(height / width).toBeLessThanOrEqual(0.46);
      expect(data[i + 7]).toBeGreaterThanOrEqual(-1.1);
      expect(data[i + 7]).toBeLessThanOrEqual(-0.75);
      const sink = plane(x, z) - data[i + 1]!;
      expect(sink / height).toBeGreaterThanOrEqual(0.5);
      expect(sink / height).toBeLessThanOrEqual(0.6);
      const foot = 4 * (pixel(z) * contactSize + pixel(x - center));
      expect(contact[foot + 2]).toBeGreaterThan(0);
      expect(contact[foot + 2]).toBeLessThanOrEqual(Math.round(255 * 0.55));
      expect(contact[foot + 3]).toBe(0);
      const m = new Float32Array(16);
      instanceAxes(m, 0, data, i, true);
      // X follows a contour. Z climbs more gently than the slope and Y is normal to the tread.
      expect(sx * m[0]! + sz * m[2]!).toBeCloseTo(0, 5);
      expect(0.45 * (sx * m[8]! + sz * m[10]!)).toBeCloseTo(m[9]!, 5);
      expect(m[9]).toBeGreaterThan(0);
      expect(m[4]).toBeCloseTo(-0.45 * sx * m[5]!, 5);
      expect(m[6]).toBeCloseTo(-0.45 * sz * m[5]!, 5);
      expect(Math.hypot(m[4]!, m[5]!, m[6]!)).toBeCloseTo(height, 5);
      rows.push([x.toFixed(2), ...data.slice(i + 1, i + 8)].join(','));
    }
    return rows.sort();
  }
  expect(ledges(0)).toEqual(ledges(512));
});

it('keeps the fine beds around the Bay of Kotor parallel to the slope', () => {
  const heights = Float32Array.from({ length: side * side }, (_, n) => 180 + Math.floor(n / side) * step - radius);
  const cover = coverBuilder(heights);
  for (let dx = -128; dx <= 128; dx += 16)
    for (let dz = -128; dz <= 128; dz += 16)
      cover.place({
        x: 321024 + dx,
        z: 497152 + dz,
        dx,
        dz,
        height: 180 + dz,
        slope: 1,
        sx: 0,
        sz: 1,
        shore: 80,
        district: 80,
        grove: -0.6,
        dry: 0,
        cove: 0,
        wood: 0,
        habit,
        farm: 0,
      });
  const { stones, contact } = cover.finish();
  expect(stones.data.length).toBeGreaterThan(0);
  for (let i = 0; i < stones.data.length; i += 8) {
    expect(stones.data[i + 6]).toBe(1);
    expect(stones.data[i + 4]! / stones.data[i + 3]!).toBeLessThanOrEqual(0.24);
  }
  expect(contact.some(Boolean)).toBe(false);
});

it('moves admitted shore stones downhill without spending another instance or crossing the dry margin', () => {
  const heights = Float32Array.from({ length: side * side }, (_, n) => 4 + 0.4 * ((n % side) * step - radius));
  function beach(slope: number) {
    const cover = coverBuilder(heights);
    for (let z = -480; z <= 480; z += step)
      cover.place({
        x: 0,
        z,
        dx: 0,
        dz: z,
        height: 4,
        shore: 10,
        district: z < 0 ? 8 : 80,
        slope,
        sx: slope,
        sz: 0,
        grove: -0.5,
        dry: 0,
        cove: 0,
        wood: 0,
        habit,
        farm: 0,
      });
    return cover.finish().stones;
  }
  // The rocky grove mask admits the same groups even on a sheltered slope.
  const control = beach(0.21);
  const { counts, data } = beach(0.4);
  expect(counts).toEqual(control.counts);
  let moved = 0;
  for (let i = 0; i < data.length; i += 8) {
    const x = data[i]!;
    if (x === control.data[i]) continue;
    moved++;
    expect(x).toBeLessThan(control.data[i]!);
    const z = data[i + 2]!;
    expect(x + (z < -4 ? 8 : 10)).toBeGreaterThan(0.64 * data[i + 3]!);
    expect(4 + 0.4 * x).toBeGreaterThan(0.18);
    expect(data[i + 1]! + 0.13 * data[i + 4]!).toBeCloseTo(4 + 0.4 * x, 5);
  }
  expect(moved).toBeGreaterThan(10);
});
