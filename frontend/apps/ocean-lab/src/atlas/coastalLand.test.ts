import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { cragRange, reefM } from './coastalCrags';
import { decodeTile, sampler } from './coastalDem';
import { formAtlas, formLevels, formSide, landForm } from './coastalForm';
import { drawShoreLife, shoreLife } from './coastalLife';
import { coastalMesh, radius } from './coastalMesh';
import { bareHabit, countryAt, habitsAround, springGreen } from './coastalRegions';
import { Coast, distance, ports } from './geography';
import { relief, surveyLand, surveyor } from './relief';

const read = (file: string) => gunzipSync(readFileSync(new URL(file, import.meta.url)));
const bytes = read('../../../../../shared/data/world/mediterranean/shore.bin');
const coast = new Coast(new Int32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4));
const grid = read('./elevation.bin');
const dem = sampler(new Map([[49014, decodeTile(read('../../public/assets/world/relief/N40E014.bin'))]]));
const port = (name: string) => ports.find((p) => p.town.name === name)!;

/** Off Praiano, on the cliffs west of Amalfi. */
const cliffs = { x: -48128, z: 291328 };
const tile = relief(cliffs, coast, grid, dem);

describe('the character of each coast', () => {
  it('keeps the famous shores apart and blends them on the way', () => {
    const [amalfi, tunis, alexandria] = ['Amalfi', 'Tunis (La Goulette)', 'Alexandria'].map((name) =>
      countryAt(port(name)),
    );
    expect(amalfi!.craggy).toBeGreaterThan(alexandria!.craggy + 0.3);
    expect(alexandria!.palm).toBeGreaterThan(amalfi!.palm + 0.1);
    expect(tunis!.wooded).toBeLessThan(amalfi!.wooded);
    // One tile further on, nobody sees the colours change.
    const here = countryAt(cliffs),
      next = countryAt({ x: cliffs.x + 512, z: cliffs.z });
    for (const key of ['pale', 'deep', 'straw', 'wood'] as const)
      for (const c of [0, 1, 2] as const) expect(Math.abs(here[key][c] - next[key][c])).toBeLessThan(0.004);
  });

  it('reads the same shares from two tiles that overlap', () => {
    const a = habitsAround(cliffs, 4096),
      b = habitsAround({ x: cliffs.x + 512, z: cliffs.z - 512 }, 4096);
    for (const [dx, dz] of [
      [0, 0],
      [-1300, 900],
      [2750, -2100],
    ] as const)
      expect(a(cliffs.x + dx, cliffs.z + dz, bareHabit())).toEqual(b(cliffs.x + dx, cliffs.z + dz, bareHabit()));
  });

  it('is greenest in late winter and driest in late summer', () => {
    const day = (month: number, date: number) => springGreen(Date.UTC(2026, month - 1, date));
    expect(day(2, 20)).toBeGreaterThan(0.98);
    expect(day(8, 22)).toBeLessThan(0.02);
    expect(day(5, 20)).toBeGreaterThan(day(6, 21));
  });
});

it('draws the relief atlas of the next patch from the texels of the last one', { timeout: 60000, tags: 'slow' }, () => {
  const next = { x: cliffs.x + 512, z: cliffs.z - 512 };
  const draw = landForm();
  draw(cliffs, surveyor(cliffs, coast, grid, dem), coast);
  const scrolled = draw(next, surveyor(next, coast, grid, dem), coast);
  const fresh = landForm()(next, surveyor(next, coast, grid, dem), coast);
  expect(scrolled.length).toBe(4 * formAtlas * formAtlas);
  expect(Buffer.compare(scrolled, fresh)).toBe(0);
  // Every level shows relief, and normals never point below the horizon.
  for (const level of formLevels.keys()) {
    let steep = 0;
    for (let j = 0; j < formSide; j += 7)
      for (let i = 0; i < formSide; i += 7) {
        const o = 4 * ((Math.floor(level / 2) * formSide + j) * formAtlas + (level % 2) * formSide + i);
        const x = fresh[o]! / 127.5 - 1,
          z = fresh[o + 1]! / 127.5 - 1;
        expect(x * x + z * z).toBeLessThanOrEqual(1.02);
        if (Math.hypot(x, z) > 0.4) steep++;
      }
    expect(steep).toBeGreaterThan(40);
  }
});

describe('crags', () => {
  const { positions, normals, colors, sink, indices, counts } = tile.crags;

  it('stands stacks and arches no further out than the shallowest hull can come', () => {
    expect(positions.length).toBeGreaterThan(3000);
    let reach = Infinity;
    for (let i = 0; i < positions.length; i += 3) {
      if (positions[i + 1]! < -1) continue;
      reach = Math.min(reach, coast.signedDistance(cliffs.x + positions[i]!, cliffs.z + positions[i + 2]!));
      expect(Math.max(Math.abs(positions[i]!), Math.abs(positions[i + 2]!))).toBeLessThan(cragRange + 60);
    }
    expect(reach).toBeGreaterThan(-reefM - 0.3);
  });

  it('hides every corner in the ground once it has sunk, and draws fewer on the lower presets', () => {
    const { surface } = coastalMesh();
    for (let n = 0; n < sink.length; n += 5) {
      const y = positions[3 * n + 1]! - sink[n]!;
      expect(y).toBeLessThan(Math.max(0, surface(tile.positions, positions[3 * n]!, positions[3 * n + 2]!)) + 0.5);
      expect(Math.hypot(...normals.subarray(3 * n, 3 * n + 3))).toBeCloseTo(1, 4);
      expect(colors[4 * n + 3]).toBe(-2);
    }
    expect(counts[0]).toBeGreaterThan(0);
    expect(counts[0]).toBeLessThan(counts[1]!);
    expect(counts[2]).toBe(indices.length);
  });
});

describe('life between the ports', () => {
  const land = surveyLand(coast, grid, () => undefined);
  const life = shoreLife(land);
  const bare = { buildings: [], roads: [], taken: [] };
  /** Remote water off several coasts. */
  const shores = ['Amalfi', 'Hvar', 'Chania', 'Cartagena', 'Tripoli', 'Batroûn', 'Bonifacio']
    .flatMap((name) => ports.filter((p) => p.town.name === name))
    .flatMap((p) =>
      [-6144, 0, 6144].map((d) => ({ x: Math.round(p.x / 512) * 512 + d, z: Math.round(p.z / 512) * 512 })),
    );

  it('stays on dry land, away from the ports and from anything already built', () => {
    const kinds = new Set<string>();
    for (const center of shores)
      for (const find of life.around(center, bare)) {
        kinds.add(find.kind);
        expect(land.shore(find.x, find.z)).toBeGreaterThan(5);
        expect(ports.every((p) => distance(p, find) > 600)).toBe(true);
        const taken = [{ x: find.x + 5, z: find.z, r: 10 }];
        expect(life.around(center, { ...bare, taken })).not.toContain(find);
        for (const home of life.homes([find])) expect(land.shore(home.x, home.z)).toBeGreaterThan(5);
      }
    for (const kind of ['hamlet', 'drift', 'flock', 'hut', 'walls']) expect(kinds).toContain(kind);
  });

  it('finds the same places from the next tile and draws them with finite corners', () => {
    const center = shores.find((at) => life.around(at, bare).some((f) => distance(f, at) < 700))!,
      next = { x: center.x + 512, z: center.z };
    const near = (from: typeof center) =>
      life
        .around(from, bare)
        .filter((f) => distance(f, center) < 700)
        .map((f) => [f.kind, f.x, f.z, f.seed].join());
    expect(near(center).length).toBeGreaterThan(0);
    expect(near(next)).toEqual(expect.arrayContaining(near(center)));
    const { positions, normals, quads } = drawShoreLife(life.around(center, bare), center, land, () => 3);
    expect(positions.length).toBeGreaterThan(0);
    expect(positions.every(Number.isFinite)).toBe(true);
    expect(normals.some(Boolean)).toBe(true);
    expect(quads).toHaveLength(3);
    // Only the jetties stand over water, and they end before any hull floats.
    for (let i = 0; i < positions.length; i += 30)
      expect(land.shore(center.x + positions[i]!, center.z + positions[i + 2]!)).toBeGreaterThan(-reefM - 0.5);
  });
});

it('keeps the drawn sea bed exactly where the chart puts it', () => {
  // Shaping the land never moves the waterline or the depth that a keel meets.
  for (let n = 0; n < tile.positions.length / 3; n += 11) {
    const x = tile.positions[3 * n]!,
      z = tile.positions[3 * n + 2]!;
    if (Math.max(Math.abs(x), Math.abs(z)) > radius) continue;
    const d = coast.signedDistance(cliffs.x + x, cliffs.z + z);
    if (d <= 0) expect(tile.positions[3 * n + 1]).toBeCloseTo(Math.max(-80, d * 0.25), 3);
    else expect(tile.positions[3 * n + 1]).toBeGreaterThan(0);
  }
});
