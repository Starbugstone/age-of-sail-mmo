import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import atlas from '@shared/data/world/mediterranean/atlas.json';
import { Masonry } from '../port/artMesh';
import { townPlan } from './town';
import { arch, bankRungs, iron, tiledRoof, wallRungs } from './townArchitecture';
import { townArt } from './townArt';
import { fillLight } from './townScene';
import {
  bankStone,
  bankTone,
  block,
  blockSize,
  bounce,
  mix,
  occlusion,
  roofTone,
  roofWear,
  styles,
  washRange,
  washTone,
} from './townStyles';

const planFor = (id: string) => townPlan(atlas.towns.find((t) => t.id === id)!);
const rgb = (color: number) => [color >> 16, (color >> 8) & 255, color & 255] as const;
/** Height and red of every corner, quad by quad. */
function corners(m: Masonry) {
  const { positions, colors } = m.data('render');
  return Array.from({ length: positions!.length / 3 }, (_, i) => ({ y: positions![i * 3 + 1]!, red: colors![i * 4]! }));
}

describe('occlusion painted into the town', () => {
  it('shades each corner of a quad on its own and leaves the others as they were', () => {
    const m = new Masonry();
    m.face(0xff8040, [0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], 0.5, [1, 0.5, 0.25, 0]);
    m.face(0xff8040, [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]);
    const { colors } = m.data('render');
    expect([0, 4, 8, 12].map((i) => colors![i])).toEqual([0.5, 0.25, 0.125, 0]);
    expect(colors![5]).toBeCloseTo((0x80 / 255) * 0.25, 6);
    expect([3, 7, 11, 15].map((i) => colors![i])).toEqual([1, 1, 1, 1]);
    expect([16, 20, 24, 28].map((i) => colors![i])).toEqual([1, 1, 1, 1]);
  });

  it('darkens a wall at its foot and under its roof, never in between and never to black', () => {
    for (const [foot, top, overhang] of [
      [0, 9.8, true],
      [3.65, 16, false],
      [0, 1.2, true],
    ] as const) {
      const rungs = wallRungs(foot, top, overhang);
      expect(rungs[0]).toEqual([foot, occlusion.foot]);
      expect(rungs.at(-1)).toEqual([top, overhang ? occlusion.eave : occlusion.parapet]);
      for (let i = 1; i < rungs.length; i++) expect(rungs[i]![0]).toBeGreaterThan(rungs[i - 1]![0]);
      for (const [, shade] of rungs) {
        expect(shade).toBeGreaterThanOrEqual(0.5);
        expect(shade).toBeLessThanOrEqual(1);
      }
      expect(rungs.slice(1, -1).every(([, shade]) => shade === 1)).toBe(true);
    }
    // A house on a slope keeps the shade of its foot down to the ground below it.
    expect(wallRungs(5, 12, true, 1)[0]).toEqual([1, occlusion.foot]);
    const m = new Masonry();
    m.walls(0xffffff, 0, 0, 8, 6, wallRungs(0, 10, true), 0.9);
    const wall = corners(m);
    // Four walls of three bands, and a lid.
    expect(wall).toHaveLength(4 * (4 * 3 + 1));
    for (const { y, red } of wall.slice(0, -4)) {
      const expected = y === 0 ? occlusion.foot : y === 10 ? occlusion.eave : 1;
      expect(red).toBeCloseTo(0.9 * expected, 6);
    }
  });

  it('keeps an arcade readable: a lit floor, and a vault about as dark as the old flat opening', () => {
    const m = new Masonry();
    arch(m, 0, 0, 0, 1.2, 2.5, 0xefdbbd, 5);
    // The opening itself: its panel, then one quad of the fan before each stone of the ring.
    const all = corners(m);
    const opening = [0, 1, 3, 5, 7, 9].flatMap((quad) => all.slice(quad * 4, quad * 4 + 4));
    const red = (y: number) => opening.find((corner) => Math.abs(corner.y - y) < 1e-6)!.red;
    const old = rgb(iron)[0] / 255;
    expect(red(0)).toBeGreaterThan(old * 1.5);
    expect(red(0)).toBeGreaterThan(red(2.5));
    expect(Math.min(...opening.map((corner) => corner.red))).toBeGreaterThan(old * 0.9);
    expect(Math.max(...opening.map((corner) => corner.red))).toBeLessThan(0.45);
  });

  it('weathers a tiled slope darker towards its eave, by a bounded amount', () => {
    expect(occlusion.roofEave).toBeGreaterThanOrEqual(0.7);
    expect(occlusion.roofEave).toBeLessThan(1);
    for (const detail of [false, true]) {
      const m = new Masonry();
      tiledRoof(m, 9, 7, 10, 0xffffff, detail);
      // After the timber soffit (six quads), every quad up to the ridge cap is a slope or a hip.
      const slopes = corners(m).slice(6 * 4, -6 * 4);
      expect(slopes.length).toBeGreaterThanOrEqual(4 * 4);
      for (let i = 0; i < slopes.length; i += 4) {
        const quad = slopes.slice(i, i + 4);
        const low = quad.filter((corner) => corner.y < 10.1),
          high = quad.filter((corner) => corner.y > 10.1);
        expect(low).toHaveLength(2);
        const ridge = high[0]!.red;
        for (const corner of high) expect(corner.red).toBeCloseTo(ridge, 6);
        for (const corner of low) expect(corner.red).toBeCloseTo(ridge * occlusion.roofEave, 6);
      }
    }
  });

  it('shades a retaining wall where the street meets it and builds it of slate and stone', () => {
    // The lagoon's terraces rise 0.64 m, the Adriatic ones 3.65 m.
    for (const [foot, top] of [
      [0, 0.12],
      [3.65, 6.78],
      [0, 6.62],
    ] as const) {
      const rungs = bankRungs(-3.2, foot, top);
      expect(rungs[0]).toEqual([-3.2, occlusion.foot]);
      expect(rungs[1]).toEqual([foot, occlusion.foot]);
      expect(rungs.at(-1)).toEqual([top, 1]);
      for (let i = 1; i < rungs.length; i++) expect(rungs[i]![0]).toBeGreaterThan(rungs[i - 1]![0]);
    }
    expect(bankStone).toBeGreaterThan(0);
    expect(bankStone).toBeLessThanOrEqual(0.5);
    for (const palette of Object.values(styles)) {
      const tone = rgb(bankTone(palette)),
        slate = rgb(palette.slate),
        stone = rgb(palette.stone);
      for (let c = 0; c < 3; c++) {
        expect(tone[c]).toBeGreaterThanOrEqual(Math.min(slate[c]!, stone[c]!));
        expect(tone[c]).toBeLessThanOrEqual(Math.max(slate[c]!, stone[c]!));
      }
    }
  });
});

describe('roofs and limewash by block', () => {
  it('gives the houses of one block one tone, whichever terrain tile they are built from', () => {
    for (const [x, z] of [
      [3, 5],
      [-233145.5, 827388],
      [273246, -516539],
    ] as const) {
      const base = [Math.floor(x / blockSize) * blockSize, Math.floor(z / blockSize) * blockSize] as const;
      const here = block(7, base[0] + 0.01, base[1] + 0.01);
      expect(block(7, base[0] + blockSize - 0.01, base[1] + blockSize - 0.01)).toEqual(here);
      expect(block(7, x, z)).toEqual(here);
      expect(block(7, base[0] + blockSize + 0.01, base[1])).not.toEqual(here);
      for (const u of here) {
        expect(u).toBeGreaterThanOrEqual(0);
        expect(u).toBeLessThan(1);
      }
    }
    expect(block(1, 3, 5)).not.toEqual(block(2, 3, 5));
  });

  it('keeps every roof between colours of its own regional palette, most of them near the tile', () => {
    expect(roofWear.reduce((sum, wear) => sum + wear.share, 0)).toBeCloseTo(1, 9);
    for (const palette of Object.values(styles)) {
      const tones = new Map<number, number>();
      for (let i = 0; i < 4000; i++) {
        const tone = roofTone(palette, 99, (i % 80) * blockSize, Math.floor(i / 80) * blockSize);
        tones.set(tone, (tones.get(tone) ?? 0) + 1);
      }
      expect(tones.size).toBe(roofWear.length);
      for (const [index, wear] of roofWear.entries()) {
        const tone = mix(palette.tiles, palette[wear.towards], wear.by);
        expect(tones.get(tone)! / 4000, 'share of wear ' + index).toBeCloseTo(wear.share, 1);
        const from = rgb(palette.tiles),
          to = rgb(palette[wear.towards]),
          got = rgb(tone);
        for (let c = 0; c < 3; c++) {
          expect(got[c]).toBeGreaterThanOrEqual(Math.min(from[c]!, to[c]!));
          expect(got[c]).toBeLessThanOrEqual(Math.max(from[c]!, to[c]!));
        }
        expect(wear.by).toBeLessThanOrEqual(0.35);
      }
      // Fired clay stays red: only slate and glazed tiles are another colour to begin with.
      if (rgb(palette.tiles)[0]! <= rgb(palette.tiles)[1]!) continue;
      // Red stays the strongest channel: a roof never weathers out of terracotta.
      for (const tone of tones.keys()) expect(rgb(tone)[0]).toBeGreaterThan(Math.max(rgb(tone)[1], rgb(tone)[2]));
    }
    expect(mix(0x102030, 0x304050, 0)).toBe(0x102030);
    expect(mix(0x102030, 0x304050, 1)).toBe(0x304050);
    expect(mix(0x000000, 0xff8001, 0.5)).toBe(0x804001);
  });

  it('bounds how far one block of limewash differs from the next', () => {
    let low = Infinity,
      high = -Infinity;
    for (let i = 0; i < 2000; i++) {
      const tone = washTone(5, i * blockSize, -i * 7 * blockSize);
      low = Math.min(low, tone);
      high = Math.max(high, tone);
    }
    expect(low).toBeGreaterThanOrEqual(1 - 0.6 * washRange);
    expect(high).toBeLessThanOrEqual(1 + 0.4 * washRange);
    expect(high - low).toBeGreaterThan(0.8 * washRange);
  });
});

describe('the town seen from the sea', () => {
  it('builds the same colours every time, within bounds, in a mesh that has not grown much', { timeout: 30000 }, () => {
    for (const id of ['gn-3164603', 'gn-3201047', 'gn-3176219', 'gn-2974733']) {
      const plan = planFor(id);
      const art = townArt(plan, 'sea').buildings;
      const again = townArt(planFor(id), 'sea').buildings;
      expect(again.colors).toEqual(art.colors);
      expect(again.positions).toEqual(art.positions);
      const colors = art.colors as Float32Array;
      let shaded = 0,
        minimum = Infinity,
        peakColour = 0,
        peakAlpha = 0;
      for (let i = 0; i < colors.length; i += 16) {
        for (let k = 0; k < 16; k++) {
          const value = colors[i + k]!;
          minimum = Math.min(minimum, value);
          if (k % 4 === 3) peakAlpha = Math.max(peakAlpha, value);
          else peakColour = Math.max(peakColour, value);
        }
        if (colors[i] !== colors[i + 8]) shaded++;
      }
      expect(minimum, id).toBeGreaterThanOrEqual(0);
      expect(peakColour, id).toBeLessThanOrEqual(1.6);
      expect(peakAlpha, id).toBeLessThanOrEqual(1);
      const quads = colors.length / 16;
      // A banded wall has seven quads more than the box it replaced and eight shaded ones; a
      // tiled roof shades the four quads it already had. So the shaded share also bounds how
      // much the mesh grew. Measured with the main-port profiles, Venice has
      // 23,827 quads, Dubrovnik 24,099, Genoa 24,580 and Sète 17,745.
      expect(shaded).toBeGreaterThan(500);
      expect(shaded / quads).toBeLessThan(0.1);
      expect(quads, id).toBeLessThan(25000);
    }
  });

  it('uses several roof tones in one town, all from its palette', { timeout: 30000 }, () => {
    const plan = planFor('gn-3164603');
    const tones = new Set<number>();
    for (let x = -plan.halfWidth; x <= plan.halfWidth; x += 6)
      for (let z = 0; z < 110; z += 6) tones.add(roofTone(plan.palette, plan.streets.seed, x, z));
    expect(tones.size).toBeGreaterThanOrEqual(3);
  });

  it('fills shaded walls only while the sun is up, warm, and less than the sky already gives them', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    try {
      const paint = new StandardMaterial('paint', scene);
      fillLight(paint, { directDaylight: 1, lampLevel: 0 });
      expect(paint.emissiveColor.asArray()).toEqual([bounce.r, bounce.g, bounce.b]);
      expect(bounce.r).toBeGreaterThan(bounce.g);
      expect(bounce.g).toBeGreaterThan(bounce.b);
      expect(bounce.r).toBeLessThanOrEqual(0.3);
      fillLight(paint, { directDaylight: 0.5, lampLevel: 0.5 });
      expect(paint.emissiveColor.r).toBeCloseTo(bounce.r * 0.25, 9);
      fillLight(paint, { directDaylight: 0.6, lampLevel: 1 });
      expect(paint.emissiveColor.asArray()).toEqual([0, 0, 0]);
      fillLight(paint, { lampLevel: 0 });
      expect(paint.emissiveColor.asArray()).toEqual([0, 0, 0]);
    } finally {
      scene.dispose();
      engine.dispose();
    }
  });
});
