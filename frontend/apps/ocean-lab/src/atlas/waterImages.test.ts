import { expect, it } from 'vitest';
import { Masonry } from '../port/masonry';
import { waterRunGLSL } from './waterImageMaterial';
import { bed, soundBed, waterImages, type WaterImages } from './waterImages';

/** The shore runs along z = 0, with the sea at negative z. */
const depthAt = (_: number, z: number) => (z < 0 ? 8 : -3);
const tower = (x: number, z: number, height: number) => {
  const m = new Masonry();
  m.box(0xd0a070, x, height / 2, z, 6, height, 6);
  return { walls: Masonry.pack([m]) };
};
const middle = { x: 0, z: 0 };
const none = new Float32Array(0);
const tops = ({ shapes }: WaterImages) => Array.from({ length: shapes.length / 16 }, (_, i) => shapes[i * 16]!);

it('lays one strip per wall by the water, in the colour of the wall', () => {
  const found = waterImages([tower(4.5, 13.5, 8)], none, depthAt, () => 1, middle);
  expect(tops(found)).toEqual([8]);
  const [r, g, b, lamp] = found.tones;
  expect(r!).toBeGreaterThan(g!);
  expect(g!).toBeGreaterThan(b!);
  expect(lamp).toBe(0);
});

it('takes the colour from the walls and not from the roof over them', () => {
  const m = new Masonry();
  m.box(0xd02020, 4.5, 4, 13.5, 6, 8, 6);
  for (const side of [1, -1])
    m.face(0x2020d0, [1.5, 8, 13.5 - 3 * side], [7.5, 8, 13.5 - 3 * side], [7.5, 11, 13.5], [1.5, 11, 13.5]);
  const [r, , b] = waterImages([{ walls: Masonry.pack([m]) }], none, depthAt, () => 1, middle).tones;
  expect(r!).toBeGreaterThan(3 * b!);
});

it('counts metres of water around the tile, close by and far out', () => {
  const { posts } = soundBed((x, z) => (z < 0 ? 2 : -3));
  const { side } = bed;
  for (const k of [0, 1]) {
    const row = (j: number) => posts[2 * (j * side + 7) + k]!;
    expect([row(0), row(127), row(128), row(256)]).toEqual([192, 192, 32, 32]);
  }
});

it('shows a strip from the first water on its way to the next land', () => {
  const body = waterRunGLSL
    .slice(waterRunGLSL.indexOf('{') + 1, waterRunGLSL.lastIndexOf('}'))
    .replaceAll('float(', 'Number(')
    .replace(/\b(float|int) /g, 'let ');
  type Metres = [number, number];
  const vec2 = (...v: Metres) => v;
  const run = (sea: (z: number) => number, reach: number) =>
    // The shader's own lines: numbers and loops read the same in both languages.
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    (new Function('foot', 'toEye', 'reach', 'seaAt', 'vec2', body) as (...a: unknown[]) => Metres)(
      { x: 0, y: 40 },
      { x: 0, y: -1 },
      reach,
      ([, z]: Metres) => sea(z),
      vec2,
    );
  // The quay ends at z = 0, 40 m in front of the foot, and a mole lies 60 to 90 m off it.
  const mole = (z: number) => (z > 0 || (z < -60 && z > -90) ? -3 : 8);
  const [from, to] = run(mole, 240);
  expect(from).toBeGreaterThan(29);
  expect(from).toBeLessThan(51);
  expect(to).toBeGreaterThan(99);
  expect(to).toBeLessThan(131);
  expect(run((z) => (z > 0 ? -3 : 8), 240)[1]).toBe(240);
  // A low house well behind the quay has no picture on the water at all.
  expect(run(mole, 30)[0]).toBeLessThan(0);
});

it('leaves out low walls and houses inland, but not a tower behind them', () => {
  const found = waterImages(
    [tower(4.5, 13.5, 1), tower(40.5, 130.5, 9), tower(76.5, 130.5, 40)],
    none,
    depthAt,
    () => 1,
    middle,
  );
  expect(tops(found)).toEqual([40]);
});

it('leaves out a house behind the front row unless it stands clear above it', () => {
  const row = [tower(4.5, 13.5, 8), tower(4.5, 31.5, 9), tower(4.5, 49.5, 30)];
  expect(tops(waterImages(row, none, depthAt, () => 1, middle)).sort((a, b) => a - b)).toEqual([8, 30]);
});

it('turns a waterfront with its port', () => {
  const at = { x: 100, z: 22.5, headingRad: Math.PI / 2, y: 1.65 };
  const { feet, shapes } = waterImages([{ ...tower(0, 13.5, 8), at }], none, depthAt, () => 1, middle);
  expect(feet[0]).toBeCloseTo(113.5, 0);
  expect(feet[2]).toBeCloseTo(22.5, 0);
  expect(shapes[0]).toBeCloseTo(9.65);
});

it('puts the lamps first, brightest first, and dims them on an open coast', () => {
  const lamps = new Float32Array([0, 4, 6, 0.5, 30, 4, 6, 1, 0, 4, 900, 1]);
  const [sheltered, open] = [1, 0].map((calm) =>
    waterImages([tower(4.5, 13.5, 8)], lamps, depthAt, () => calm, middle),
  );
  expect(tops(sheltered!)).toEqual([4, 4, 8]);
  expect(sheltered!.feet[0]).toBe(30);
  expect(sheltered!.tones[3]).toBe(255);
  expect(open!.shapes[2]).toBeLessThan(sheltered!.shapes[2]!);
});
