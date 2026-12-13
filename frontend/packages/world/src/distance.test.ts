import { describe, it, expect } from 'vitest';
import { terrainBands, propRange, fadeIn } from './distance';
import { patchGeometry, parentStencil, patchWeights, terrainStrides } from './patch';

describe('continuous coast detail', () => {
  const transitions = terrainStrides.slice(1).map((parent, i) => [terrainStrides[i]!, parent] as const);
  it.each(transitions)('morphs stride %i onto stride %i, including the rim', (stride, parent) => {
    const cells = 64,
      spacing = 500 / cells;
    const { positions } = patchGeometry(cells, stride, spacing);
    const stencil = parentStencil(positions, cells, spacing, parent);
    const weights = patchWeights(cells, parent);
    const h = (x: number, z: number) => Math.sin(x * 0.29) * 17 + z * z * 0.01;
    let worst = 0;
    for (let i = 0, k = 0; i < positions.length; i += 3, k += 4) {
      const x = positions[i]! / spacing,
        z = positions[i + 2]! / spacing;
      const tap = (j: number) => h(x + stencil.x[k + j]! / spacing, z + stencil.z[k + j]! / spacing);
      const a = stencil.x[k + 3]!,
        b = stencil.z[k + 3]!;
      const y = a * tap(0) + b * tap(1) + (1 - a - b) * tap(2);
      const { ax, az, bx, bz, cx, cz, alpha, beta, gamma } = weights(x, z);
      const expected =
        x === 0 || z === 0 || x === cells || z === cells
          ? h(x, z)
          : alpha * h(ax, az) + beta * h(ax + bx, az + bz) + gamma * h(ax + cx, az + cz);
      worst = Math.max(worst, Math.abs(expected - y));
    }
    expect(worst).toBeLessThan(1e-5);
  });
  it.each([0.56, 0.79, 1])('finishes the morph before any snapped cell can change level at detail %f', (detail) => {
    const size = 500;
    for (const band of terrainBands(size, detail).slice(0, 2)) {
      expect(band.morphEnd).toBeGreaterThan(size * 0.43);
      expect(band.morphEnd + Math.hypot(size / 16, size / 16)).toBeLessThan(Math.sqrt(band.limit2));
    }
    for (let type = 0; type < 5; type++)
      for (const rank of [0, 0.24, 0.31, 0.52, 0.78, 1]) {
        const band = propRange(type, 0.8, rank, detail);
        if (band) expect(band.split).toBeLessThan(band.end * 0.8);
      }
  });
  it.each([0.57, 0.8, 1])('has no holes or excess coverage at either town handoff at scale %f', (scale) => {
    for (let d = 0; d < 2450; d += 3) {
      const near = fadeIn(d, 300 * scale),
        mid = fadeIn(d, 760 * scale),
        far = fadeIn(d, 2450 * scale);
      const spans = [1 - near, near - mid, mid - far];
      expect(Math.min(...spans)).toBeGreaterThanOrEqual(0);
      expect(spans.reduce((a, b) => a + b)).toBeCloseTo(1 - far);
    }
  });
});
