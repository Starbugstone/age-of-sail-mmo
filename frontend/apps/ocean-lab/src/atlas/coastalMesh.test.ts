import { expect, it } from 'vitest';
import { coastalMesh, horizon, nearElevation, radius, side, step } from './coastalMesh';

it('stitches every fine post into the next ring and leaves only the outer rim open', () => {
  const { east, north, triangles, post } = coastalMesh();
  const count = east.length;
  expect(count).toBeLessThan(433 ** 2);
  let area = 0,
    inverted = 0,
    unmatched = 0;
  const boundary = new Set<number>();
  const edge = (a: number, b: number) => {
    if (!boundary.delete(b * count + a)) {
      if (boundary.has(a * count + b)) unmatched++;
      boundary.add(a * count + b);
    }
  };
  for (let n = 0; n < count; n++) if (post(east[n]!, north[n]!) !== n) unmatched++;
  for (let k = 0; k < triangles.length; k += 3) {
    const a = triangles[k]!,
      b = triangles[k + 1]!,
      c = triangles[k + 2]!;
    const twice = (east[b]! - east[a]!) * (north[c]! - north[a]!) - (east[c]! - east[a]!) * (north[b]! - north[a]!);
    if (!(twice > 0)) inverted++;
    area += twice * 0.5;
    edge(a, b);
    edge(b, c);
    edge(c, a);
  }
  expect(inverted).toBe(0);
  expect(area).toBe((2 * horizon) ** 2);
  expect(unmatched).toBe(0);
  for (const key of boundary) {
    const a = Math.floor(key / count),
      b = key % count;
    expect(
      (east[a] === east[b] && Math.abs(east[a]!) === horizon) ||
        (north[a] === north[b] && Math.abs(north[a]!) === horizon),
    ).toBe(true);
  }
});

it('matches the ocean shader on both sides of each 8 m SW–NE diagonal', () => {
  const { triangles, post } = coastalMesh();
  const water = new Float32Array(side * side);
  for (let i = 0; i < water.length; i++) water[i] = Math.sin(i);
  for (let i = 0; i < side - 1; i += 17) {
    for (let j = 0; j < side - 1; j += 23) {
      const k = j * side + i;
      expect(post(i * step - radius, j * step - radius)).toBe(k);
      const start = (j * (side - 1) + i) * 6;
      expect([...triangles.slice(start, start + 6)]).toEqual([k, k + 1, k + side + 1, k, k + side + 1, k + side]);
      for (const [x, z] of [
        [0.25, 0.75],
        [0.7, 0.1],
        [0.5, 0.5],
      ] as const) {
        const corner = water[k + (x >= z ? 1 : side)]!;
        const expected =
          (1 - Math.max(x, z)) * water[k]! + Math.abs(x - z) * corner + Math.min(x, z) * water[k + side + 1]!;
        expect(nearElevation(water, i + x, j + z)).toBeCloseTo(expected, 9);
      }
    }
  }
});
