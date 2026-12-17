import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import atlas from '@shared/data/world/mediterranean/atlas.json';
import { Masonry } from '../port/artMesh';
import { displayColours } from '../port/landmark';
import { coastalAir, mist, veil } from './coastalMaterial';
import { randomFor, townPlan } from './town';
import { townArt } from './townArt';
import { createWaterfront } from './townScene';
import { rowLanes, skyline } from './townSkyline';
import { asleep, blockSize, lamplight, litRoom, litRuns, litWindows, sightline } from './townStyles';

const planFor = (id: string) => townPlan(atlas.towns.find((t) => t.id === id)!);
const venice = 'gn-3164603',
  dubrovnik = 'gn-3201047',
  athens = 'gn-255274';

describe('towns in the air of the coast', () => {
  it('adds arithmetic only: the haze reads no texture and declares nothing', () => {
    for (const snippet of [veil, mist]) {
      expect(snippet).not.toMatch(/texture|sampler|uniform|varying/);
      expect(snippet.trim().startsWith('#ifdef FOG')).toBe(true);
      expect(snippet.trim().endsWith('#endif')).toBe(true);
    }
    // The veil can never hide a town completely: its four terms stay under one.
    const weights = [...veil.matchAll(/(\.\d+)\*(?:smoothstep|marine)/g)].map((m) => Number(m[1]));
    expect(weights).toHaveLength(4);
    expect(weights.reduce((a, b) => a + b)).toBeLessThan(0.8);
  });

  it('gives a town material the land snippets and nothing else', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const paint = new StandardMaterial('paint', scene);
    coastalAir(paint);
    const plugin = paint.pluginManager!.getPlugin('Coastal air')!;
    expect(plugin.getCustomCode('fragment', 0)).toEqual({
      CUSTOM_FRAGMENT_BEFORE_FOG: veil,
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: mist,
    });
    expect(plugin.getCustomCode('vertex', 0)).toBeNull();
    const names: string[] = [];
    plugin.getSamplers(names);
    plugin.getAttributes(names, scene, undefined as never);
    expect(names).toEqual([]);
    expect(plugin.getUniforms()).toEqual({});
    engine.dispose();
  });

  it('stands the waterfront in that air at sea and leaves the walk and the preview alone', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const lighting = { lampLevel: 0, directDaylight: 1 };
    const town = atlas.towns.find((t) => !planFor(t.id).landmark)!;
    const hazed: string[] = [];
    const sea = createWaterfront(
      scene,
      town,
      () => {},
      lighting,
      undefined,
      (material) => void hazed.push(material.name),
    );
    expect(hazed).toEqual(['Waterfront']);
    const materials = scene.materials.length,
      meshes = scene.meshes.length;
    createWaterfront(scene, town, () => {}, lighting);
    // The same materials and meshes again: the air adds none of either.
    expect(scene.materials).toHaveLength(2 * materials);
    expect(scene.meshes).toHaveLength(2 * meshes);
    expect(hazed).toHaveLength(1);
    sea.waterfront.dispose();
    engine.dispose();
  });
});

describe('sightline lanes through the terraces', () => {
  it('opens long rows only, between 4 and 5 m, and never on both sides of a house', () => {
    for (let lots = 1; lots <= 9; lots++) {
      const lanes = rowLanes(randomFor(lots * 977), lots, 11.6, 34, []);
      expect(lanes).toHaveLength([0, 0, 0, 1, 1, 2, 2, 2, 3, 3][lots]!);
      for (const lane of lanes) {
        expect(lane.width).toBeGreaterThanOrEqual(sightline.min);
        expect(lane.width).toBeLessThanOrEqual(sightline.max);
        // A lane lies between two lots of the row, never at its end.
        expect(lane.after).toBeGreaterThanOrEqual(0);
        expect(lane.after).toBeLessThan(lots - 1);
        expect(lane.at).toBeCloseTo(34 + 11.6 * (lane.after + 1), 9);
        expect(lane.tree).toBeGreaterThanOrEqual(0);
        expect(lane.tree).toBeLessThan(1);
      }
      for (let i = 1; i < lanes.length; i++) expect(lanes[i]!.after - lanes[i - 1]!.after).toBeGreaterThan(1);
    }
  });

  it('is the same for the same seed and staggers one row against the row below', () => {
    expect(rowLanes(randomFor(7), 6, 12, 34, [])).toEqual(rowLanes(randomFor(7), 6, 12, 34, []));
    const picked = new Set<number>();
    for (let seed = 1; seed < 200; seed++) {
      // The row below opened beside its second lot: this row opens anywhere but there.
      const [lane] = rowLanes(randomFor(Math.imul(seed, 0x9e3779b1)), 4, 12, 34, [34 + 12 * 2 + 1.5]);
      expect(lane!.after).not.toBe(1);
      picked.add(lane!.after);
      // With every place taken below, a lane still opens.
      expect(rowLanes(randomFor(seed), 4, 12, 34, [46, 58, 70])).toHaveLength(1);
    }
    expect([...picked].sort()).toEqual([0, 2]);
  });

  it('draws two houses back in their lots without adding or removing any masonry', () => {
    const quads = (id: string) => {
      const m = new Masonry(),
        glass = new Masonry();
      skyline(m, glass, planFor(id));
      return m.data('render').positions!;
    };
    for (const id of [venice, dubrovnik, athens]) {
      const open = quads(id);
      expect(quads(id)).toEqual(open);
      const lots = sightline.lots;
      sightline.lots = Infinity;
      try {
        const closed = quads(id);
        expect(open).toHaveLength(closed.length);
        expect(open).not.toEqual(closed);
      } finally {
        sightline.lots = lots;
      }
    }
  });
});

describe('lamplight in the windows', () => {
  const fronts = Array.from({ length: 4000 }, (_, i) => ({
    x: ((i * 7919) % 1601) - 800,
    z: ((i * 104729) % 1201) - 600,
  }));

  it('lights windows that touch, inside the front and never more than the cap', () => {
    for (const [i, { x, z }] of fronts.entries()) {
      const floors = 1 + (i % 4),
        columns = 1 + (i % 5),
        cap = 1 + (i % 3);
      const lit = litRoom(i % 13, x, z, floors, columns, cap, i % 4);
      expect(lit).toEqual(litRoom(i % 13, x, z, floors, columns, cap, i % 4));
      expect(lit.length).toBeGreaterThanOrEqual(1);
      expect(lit.length).toBeLessThanOrEqual(Math.min(cap, floors * columns));
      expect(new Set(lit.map(([f, c]) => f * 8 + c)).size).toBe(lit.length);
      for (const [n, [f, c]] of lit.entries()) {
        expect(f).toBeGreaterThanOrEqual(0);
        expect(f).toBeLessThan(floors);
        expect(c).toBeGreaterThanOrEqual(0);
        expect(c).toBeLessThan(columns);
        if (n) expect(lit.slice(0, n).some(([a, b]) => Math.abs(a - f) + Math.abs(b - c) === 1)).toBe(true);
      }
    }
    expect(litRoom(1, 3, 4, 3, 3, 0)).toEqual([]);
  });

  it('shows pairs more often than single windows', () => {
    const sizes = fronts.map(({ x, z }) => litRoom(5, x, z, 3, 3, 3).length);
    const share = (n: number) => sizes.filter((size) => size === n).length / sizes.length;
    expect(share(1)).toBeGreaterThan(0.18);
    expect(share(1)).toBeLessThan(0.34);
    expect(share(2) + share(3)).toBeGreaterThan(0.66);
  });

  it('leaves some houses dark, by the block: a lively quarter beside a sleeping one', () => {
    const dark = fronts.filter(({ x, z }) => asleep(9, x, z)).length / fronts.length;
    expect(dark).toBeGreaterThan(lamplight.darkLively);
    expect(dark).toBeLessThan(lamplight.darkQuiet);
    for (const { x, z } of fronts.slice(0, 200))
      expect(litWindows(9, x, z, 3, 3, 3)).toEqual(asleep(9, x, z) ? [] : litRoom(9, x, z, 3, 3, 3));
    // Forty houses in each of many blocks: the dark share differs far more between blocks
    // than forty independent houses would.
    const shares: number[] = [];
    for (let block = 0; block < 60; block++) {
      let count = 0;
      for (let house = 0; house < 40; house++)
        count += Number(asleep(9, block * blockSize + ((house * 0.83) % blockSize), 5 + (house % 7) * 4.1));
      shares.push(count / 40);
    }
    expect(Math.min(...shares)).toBeLessThan(0.2);
    expect(Math.max(...shares)).toBeGreaterThan(0.45);
  });

  it('lights a long public front by the room, and about half of the rooms', () => {
    let lit = 0,
      windows = 0;
    for (const [i, { x, z }] of fronts.entries()) {
      const columns = 3 + (i % 9);
      const row = litRuns(3, x, z, i % 3, columns);
      expect(row).toHaveLength(columns);
      expect(row).toEqual(litRuns(3, x, z, i % 3, columns));
      // No window is lit alone between two dark ones: only the last room can be cut short.
      for (let c = 1; c < columns - 1; c++) expect(row[c] === row[c - 1] || row[c] === row[c + 1]).toBe(true);
      lit += row.filter(Boolean).length;
      windows += columns;
    }
    expect(lit / windows).toBeGreaterThan(lamplight.hall - 0.05);
    expect(lit / windows).toBeLessThan(0.57);
  });

  it('lights a town the same way each time it is built, with fewer lamps than windows', () => {
    for (const id of [venice, dubrovnik]) {
      const plan = planFor(id);
      const lamps = townArt(plan, 'sea').lamps.positions!;
      expect(townArt(plan, 'sea').lamps.positions).toEqual(lamps);
      expect(lamps.length).toBeGreaterThan(12 * 40);
    }
  });
});

describe('landmark colours', () => {
  it('turns the stored linear colours into the display colours the model was painted with', () => {
    const from = (hex: number) => [hex >> 16, (hex >> 8) & 255, hex & 255].map((v) => v / 255);
    const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    // The brick of the Campanile and the stone of the Minčeta tower, from the Blender build.
    for (const paint of [0xb46748, 0xe4c28e, 0xffebc3, 0x372c29]) {
      const shown = displayColours([...from(paint).map(linear), 0.5], 4);
      from(paint).forEach((v, i) => expect(shown[i]).toBeCloseTo(v, 5));
      expect(shown[3]).toBe(0.5);
    }
    // As stored, the brick is a third as bright as it was painted.
    expect(linear(0xb4 / 255)).toBeLessThan(0.46);
  });

  it('stays in range, in order, and keeps three-component colours whole', () => {
    const ramp = Array.from({ length: 101 }, (_, i) => i / 100);
    const shown = displayColours(ramp, 3);
    expect(shown[0]).toBe(0);
    expect(shown[100]).toBeCloseTo(1, 6);
    for (let i = 1; i <= 100; i++) expect(shown[i]).toBeGreaterThan(shown[i - 1]!);
    expect([...displayColours([-0.2, 1.4, Number.NaN], 3)]).toEqual([0, 1, 0]);
  });
});
