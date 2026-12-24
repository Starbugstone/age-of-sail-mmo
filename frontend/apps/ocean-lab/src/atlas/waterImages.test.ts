import { expect, it } from 'vitest';
import { Masonry } from '../port/masonry';
import { waterImages, type WaterImages } from './waterImages';

/** The shore runs along z = 0, with the sea at negative z. */
const depthAt = (_: number, z: number) => (z < 0 ? 8 : -3);
const tower = (x: number, z: number, height: number) => {
  const m = new Masonry();
  m.box(0xd0a070, x, height / 2, z, 6, height, 6);
  return { walls: Masonry.pack([m]) };
};
const none = new Float32Array(0);
const tops = ({ shapes }: WaterImages) => Array.from({ length: shapes.length / 16 }, (_, i) => shapes[i * 16]!);

it('lays one strip per wall by the water, in the colour of the wall', () => {
  const found = waterImages([tower(4.5, 13.5, 8)], none, depthAt, () => 1);
  expect(tops(found)).toEqual([8]);
  const [r, g, b, lamp] = found.tones;
  expect(r!).toBeGreaterThan(g!);
  expect(g!).toBeGreaterThan(b!);
  expect(lamp).toBe(0);
});

it('leaves out low walls and houses inland, but not a tower behind them', () => {
  const found = waterImages(
    [tower(4.5, 13.5, 1), tower(40.5, 130.5, 9), tower(76.5, 130.5, 40)],
    none,
    depthAt,
    () => 1,
  );
  expect(tops(found)).toEqual([40]);
});

it('turns a waterfront with its port', () => {
  const at = { x: 100, z: 20, headingRad: Math.PI / 2, y: 1.65 };
  const { feet, shapes } = waterImages([{ ...tower(0, 13.5, 8), at }], none, depthAt, () => 1);
  expect(feet[0]).toBeCloseTo(113.5, 0);
  expect(feet[2]).toBeCloseTo(20, 0);
  expect(shapes[0]).toBeCloseTo(9.65);
});

it('puts the lamps first, brightest first, and dims them on an open coast', () => {
  const lamps = new Float32Array([0, 4, 6, 0.5, 30, 4, 6, 1, 0, 4, 900, 1]);
  const [sheltered, open] = [1, 0].map((calm) => waterImages([tower(4.5, 13.5, 8)], lamps, depthAt, () => calm));
  expect(tops(sheltered!)).toEqual([4, 4, 8]);
  expect(sheltered!.feet[0]).toBe(30);
  expect(sheltered!.tones[3]).toBe(255);
  expect(open!.shapes[2]).toBeLessThan(sheltered!.shapes[2]!);
});
