import { it, expect } from 'vitest';
import { SurfacePulses } from './surfacePulses';

it('adds a moving wake in displaced surface coordinates with matching slopes and no changes after it passes', () => {
  const sea = new SurfacePulses();
  const base = (x: number, z: number) => 0.13 * x - 0.09 * z;
  const water = sea.over({
    sample: (x, z) => ({ height: base(x, z), normal: { x: -0.13, y: 1, z: 0.09 } }),
    heightAt: base,
  });
  const h = water.heightAt!;
  for (const distance of [2.4, 6, 14, 32]) {
    sea.set(0, 5, -11, distance, 1.22);
    sea.set(1, -2, 7, distance + 3, -0.67);
    for (let i = 0; i < 80; i++) {
      const x = 5 + Math.sin(i) * (distance + (i % 8) - 3),
        z = -11 + Math.cos(i) * (distance + (i % 8) - 3);
      const { height, normal: n } = water.sample(x, z, 0);
      expect(h(x, z, 0)).toEqual(height);
      expect(Math.abs(height - base(x, z))).toBeLessThan(2);
      expect(Math.hypot(n.x, n.y, n.z)).toBeCloseTo(1, 6);
      expect(n.x / n.y).toBeCloseTo((h(x - 0.002, z, 0) - h(x + 0.002, z, 0)) / 0.004, 3);
      expect(n.z / n.y).toBeCloseTo((h(x, z - 0.002, 0) - h(x, z + 0.002, 0)) / 0.004, 3);
    }
  }
  sea.clear();
  expect(h(37, -11, 0)).toBe(base(37, -11));
  expect(water.sample(1200, -1300, 0).height).toBe(base(1200, -1300));
});

it('refracts a spreading crest, limits steepness and projects the long arms away from the sun', () => {
  const sea = new SurfacePulses();
  const water = sea.over({ sample: () => ({ height: 0, normal: { x: 0, y: 1, z: 0 } }) });
  let min = Infinity,
    max = -Infinity,
    steepest = 0;
  sea.set(0, 0, 0, 12, 1);
  for (let i = 0; i < 80; i++) {
    for (let r = 0; r < 29; r += 0.25) {
      const { height, normal: n } = water.sample(Math.sin(i) * r, Math.cos(i) * r, 0);
      steepest = Math.max(steepest, Math.hypot(n.x, n.z) / n.y);
      if (r === 12) {
        min = Math.min(height, min);
        max = Math.max(height, max);
      }
    }
  }
  expect(steepest).toBeLessThan(0.45);
  expect(max - min).toBeGreaterThan(0.3);
  sea.cast(2, { x: 8, y: 11, z: 2 }, { x: 0.6, y: 0.8, z: 0 });
  expect(sea.arms[8]).toBeCloseTo(-0.25);
  expect(sea.arms[11]).toBeGreaterThan(0);
  sea.clear();
  sea.cast(2, { x: 8, y: -3, z: 2 }, { x: 0.6, y: 0.8, z: 0 });
  expect(sea.arms[11]).toBe(0);
  sea.clear();
  expect(sea.arms.every((x) => x === 0)).toBe(true);
});
