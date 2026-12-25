import { expect, it } from 'vitest';
import { waterRunGLSL } from './waterImageMaterial';
import { bed, soundBed, waterImages } from './waterImages';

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
    .replaceAll('min(int(', 'min(Math.trunc(')
    .replace(/\b(float|int) /g, 'let ');
  type Metres = [number, number];
  const vec2 = (...v: Metres) => v;
  const run = (sea: (z: number) => number, reach: number) =>
    // The shader's own lines: numbers and loops read the same in both languages.
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    (new Function('foot', 'toEye', 'reach', 'seaAt', 'vec2', 'min', 'max', body) as (...a: unknown[]) => Metres)(
      { x: 0, y: 40 },
      { x: 0, y: -1 },
      reach,
      ([, z]: Metres) => sea(z),
      vec2,
      Math.min,
      Math.max,
    );
  // The quay ends at z = 0, 40 m in front of the foot, and a mole lies 60 to 90 m off it.
  const mole = (z: number) => (z > 0 || (z < -60 && z > -90) ? -3 : 8);
  const [from, to] = run(mole, 240);
  expect(from).toBeGreaterThan(29);
  expect(from).toBeLessThan(51);
  expect(to).toBeGreaterThan(99);
  expect(to).toBeLessThan(131);
  expect(run((z) => (z > 0 ? -3 : 8), 240)[1]).toBe(240);
  // A low lamp well behind the quay has no picture on the water at all.
  expect(run(mole, 30)[0]).toBeLessThan(0);
  // A lighthouse 1,500 m off throws its light 1,440 m. A mole ends it wherever it lies on that way,
  // also as the coarse soundings of the tile show it.
  const { nearM, farM, side, perM } = bed;
  for (const [from, to, wide] of [
    [40, 1000, 12],
    [1060, 1380, 26],
  ] as const)
    for (let off = from; off < to; off += 23) {
      const { posts } = soundBed((_, z) => (z > 0 || (z < -off && z > -off - wide) ? -3 : 8));
      const seaAt = (z: number) => {
        const near = Math.abs(z) < nearM,
          at = (z / (2 * (near ? nearM : farM)) + 0.5) * (side - 1),
          j = Math.floor(at);
        const post = (row: number) => posts[2 * row * side + Number(!near)]!;
        return (post(j) + (post(j + 1) - post(j)) * (at - j) - 128) / perM;
      };
      const end = run(seaAt, 1440)[1] - 40;
      expect(end).toBeGreaterThan(off - 24);
      expect(end).toBeLessThan(off + wide + 24);
    }
});

/** The shore runs along z = 0, with the sea at negative z. */
const depthAt = (_: number, z: number) => (z < 0 ? 8 : -3);

it('lays the lamps by the water, brightest first, and dims them on an open coast', () => {
  const lamps = new Float32Array([0, 4, 6, 0.5, 30, 5, 6, 1, 0, 4, 900, 1]);
  const [sheltered, open] = [1, 0].map((calm) => waterImages(lamps, depthAt, () => calm));
  expect(Array.from(sheltered!.feet.filter((_, i) => i % 12 === 0))).toEqual([30, 0]);
  expect(sheltered!.shapes[0]).toBe(5);
  expect(open!.shapes[1]).toBeLessThan(sheltered!.shapes[1]!);
});

it('draws a bounded number of lamps', () => {
  const lamps = new Float32Array(Array.from({ length: 400 }, (_, i) => [i, 4, 6, 1]).flat());
  expect(waterImages(lamps, depthAt, () => 1).feet).toHaveLength(160 * 12);
});
