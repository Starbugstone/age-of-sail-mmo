import { expect, it } from 'vitest';
import { Masonry } from '../port/masonry';
import {
  band,
  bare,
  baysOf,
  coat,
  facade,
  facadeStyles,
  frontCoat,
  roofCoat,
  stoneCoat,
  type Front,
} from './facadePaint';
import { wakeful } from './facadeMaterial';

const front = (more: Partial<Front> = {}): Front => ({
  style: 'ligurian',
  color: 0xdd9966,
  shade: 1,
  half: 5,
  out: -4,
  base: 0,
  top: 13,
  floors: 4,
  bays: 3,
  key: [10, 20],
  side: false,
  foot: 0.7,
  eave: 0.8,
  ...more,
});

it('names every floor of every style in the seven bits below the materials', () => {
  const codes = facadeStyles.flatMap((style) =>
    (Object.keys(band) as (keyof typeof band)[]).map((b) => frontCoat(style, b)),
  );
  expect(new Set(codes).size).toBe(codes.length);
  expect(Math.max(...codes)).toBeLessThan(coat.pantiles);
  expect(Math.max(...Object.values(coat))).toBeLessThan(bare);
});

it('paints a wall of any height on three quads, one bay and one storey to a tile', () => {
  const m = new Masonry();
  facade(m, front());
  expect(m.quads).toBe(3);
  const { uvs, positions, colors } = Masonry.pack([m]);
  // The door bay falls on a multiple of eight, the ground floor on the first row of the house.
  expect([uvs[0], uvs[1]]).toEqual([80 - (10 % 3), 160]);
  expect(uvs[2]! - uvs[0]!).toBe(3);
  expect(uvs[2 * 11 + 1]).toBe(164);
  expect(Math.max(...positions.filter((_, i) => i % 3 === 1))).toBe(13);
  // Shade gathers in a narrow lane.
  const dark = new Masonry();
  facade(dark, front({ hemmed: 1 }));
  expect(Masonry.pack([dark]).colors[0]!).toBeLessThan(colors[0]! * 0.7);
  const far = new Masonry();
  facade(far, front({ lod: 2 }));
  expect(far.quads).toBe(1);
});

it('keeps a house inside its own eight by eight windows', () => {
  for (const width of [2, 8, 14, 30]) expect(baysOf(width)).toBeLessThan(8);
});

it('knows clay from slate and brick from stone', () => {
  expect(roofCoat(0xb8623c)).toBe(coat.pantiles);
  expect(roofCoat(0x6d7178)).toBe(coat.slates);
  expect(stoneCoat(0xa85a42)).toBe(coat.brick);
  expect(stoneCoat(0xe6dcc6)).toBe(coat.ashlar);
});

it('clads bare walls and slopes and leaves trim and painted fronts alone', () => {
  const m = new Masonry();
  facade(m, front());
  m.face(0xe6dcc6, [0, 0, 0], [8, 0, 0], [8, 6, 0], [0, 6, 0]);
  m.face(0xb8623c, [0, 6, 0], [8, 6, 0], [8, 9, 5], [0, 9, 5]);
  m.box(0xe6dcc6, 0, 1, 0, 0.3, 0.3, 0.3);
  m.clad(0, stoneCoat, roofCoat);
  const { colors } = Masonry.pack([m]);
  const coats = Array.from({ length: m.quads }, (_, i) => colors[16 * i + 3]);
  expect(coats.slice(0, 5)).toEqual([
    frontCoat('ligurian', 'ground'),
    frontCoat('ligurian', 'middle'),
    frontCoat('ligurian', 'top'),
    coat.ashlar,
    coat.pantiles,
  ]);
  expect(coats.slice(5).every((c) => c === bare)).toBe(true);
});

it('puts a town to bed as the night goes on', () => {
  expect(wakeful(19)).toBeGreaterThan(0.8);
  expect(wakeful(23)).toBeLessThan(wakeful(20));
  expect(wakeful(4)).toBeCloseTo(0.3);
});
