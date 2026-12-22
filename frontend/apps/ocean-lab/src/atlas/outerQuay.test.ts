import { expect, it } from 'vitest';
import { Masonry } from '../port/artMesh';
import { radius, side, step } from './coastalMesh';
import { outerQuay, shoreline } from './outerQuay';
import { styles } from './townStyles';
import { tideCourse } from './tideLine';

it('joins the two halves of a sloping coast and always faces inland', () => {
  const a = { x: 0, z: 0, d: -2 };
  const b = { x: 8, z: 0, d: -2 };
  const c = { x: 8, z: 8, d: 6 };
  const d = { x: 0, z: 8, d: 6 };
  const first = shoreline(a, b, c)!;
  const second = shoreline(a, c, d)!;
  expect(first).toMatchObject({ x: 5, z: 2, length: 6, nz: 1 });
  expect(second).toMatchObject({ x: 1, z: 2, length: 2, nz: 1 });
  expect(shoreline(b, c, a)).toEqual(first);
  expect(shoreline(b, a, { ...c, d: -1 })).toBeUndefined();
  expect(shoreline({ ...a, d: 0 }, { ...b, d: 1 }, c)).toBeUndefined();
});

it('keeps moorings near the coast and identical after moving the terrain tile', () => {
  function shore(offset: number) {
    const colors = new Float32Array(side * side * 4);
    const heights = new Float32Array(side * side);
    for (let i = 0; i < heights.length; i++) {
      const d = step * Math.floor(i / side) - radius;
      colors[i * 4] = d;
      heights[i] = d / 4;
    }
    const m = new Masonry();
    outerQuay(
      m,
      { center: { x: offset, z: 0 }, colors, heights },
      { x: -offset, z: 0, headingRad: 0, rank: 1, halfWidth: 106, palette: styles.venetian },
    );
    return m.data('render').positions!;
  }
  const a = shore(0),
    b = shore(512);
  expect(a.length).toBeGreaterThan(0);
  expect(a.length).toBe(b.length);
  let drift = 0,
    tip = 0;
  for (let i = 0; i < a.length; i += 3) {
    drift = Math.max(drift, Math.abs(a[i]! - b[i]! - 512), Math.abs(a[i + 2]! - b[i + 2]!));
    tip = Math.min(tip, a[i + 2]!);
  }
  expect(drift).toBeLessThan(0.001);
  expect(tip).toBeLessThan(-5);
  expect(tip).toBeGreaterThan(-10);
});

it('bakes weed and salt into the facing course within the six faces of one block', () => {
  const m = new Masonry();
  tideCourse(m, styles.venetian.paving, 0, 0.74, -1.23, 4, 0.91, 0.5, 0.85);
  const { positions, colors, indices } = m.data('render');
  expect(indices).toHaveLength(36);
  // Lower edge, top of weed, top of salt, dry stone.
  expect(positions![1]).toBeCloseTo(0.285);
  expect(positions![7]).toBeGreaterThan(0.4);
  expect(positions![19]! - positions![7]!).toBeCloseTo(0.105);
  expect(positions![31]).toBeCloseTo(1.195);
  expect(colors![0]).toBeLessThan(colors![1]!);
  expect(colors![1]).toBeLessThan(colors![33]!);
  expect(colors![17]).toBeGreaterThan(colors![33]!);
});
