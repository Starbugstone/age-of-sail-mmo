import { describe, expect, it } from 'vitest';
import manifest from '@shared/data/world/lab-region/manifest.json';
import { buildHorizon, horizonVisibility } from './horizon';

it('keeps every offshore layer outside navigable water with a complete Low index range', () => {
  const { data, lowIndexCount } = buildHorizon(manifest);
  const positions = data.positions!,
    indices = data.indices!;
  const { minX, minZ, maxX, maxZ } = manifest.bounds;
  expect(data.normals!.every(Number.isFinite)).toBe(true);
  expect(positions.length / 3).toBeLessThan(65536);
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]!,
      z = positions[i + 2]!;
    if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) throw Error(`Horizon inside map at ${x},${z}`);
  }
  expect(lowIndexCount % 3).toBe(0);
  const layers = (start: number, end: number) =>
    new Set(Array.from(indices.slice(start, end), (i) => data.colors![4 * i]));
  expect(layers(0, lowIndexCount)).toEqual(new Set([0, 0.5]));
  expect(layers(lowIndexCount, indices.length)).toEqual(new Set([1]));
});

it('replays the seeded relief while keeping each peak within its design height', () => {
  const ridge = manifest.horizon[0]!;
  const single = { bounds: manifest.bounds, horizon: [ridge] };
  const { data } = buildHorizon(single);
  expect(buildHorizon(single).data.positions).toEqual(data.positions);
  expect(buildHorizon({ ...single, horizon: [{ ...ridge, seed: ridge.seed + 1 }] }).data.positions).not.toEqual(
    data.positions,
  );
  const heights = Array.from(data.positions!).filter((_, i) => i % 3 === 1);
  expect(Math.max(...heights)).toBeLessThanOrEqual(ridge.height);
  expect(Math.max(...heights)).toBeGreaterThan(ridge.height * 0.5);
  expect(Math.min(...heights)).toBeLessThan(0);
});

describe('distant range in haze', () => {
  // Optical depth = ridge distance × fog density; the environment sets density to 1.53 / visibility.
  const depth = (visibilityM: number) => (6000 * 1.53) / visibilityM;

  it('stands clear in fair weather and is gone inside a storm', () => {
    expect(horizonVisibility(depth(14500))).toBe(1);
    expect(horizonVisibility(depth(12500))).toBe(1);
    expect(horizonVisibility(depth(1500))).toBe(0);
  });

  it('fades monotonically as visibility closes in', () => {
    let previous = 1;
    for (let visibility = 14000; visibility >= 1500; visibility -= 500) {
      const seen = horizonVisibility(depth(visibility));
      expect(seen).toBeLessThanOrEqual(previous);
      expect(seen).toBeGreaterThanOrEqual(0);
      previous = seen;
    }
    const rough = horizonVisibility(depth(5400));
    expect(rough).toBeGreaterThan(0);
    expect(rough).toBeLessThan(0.4);
  });
});
