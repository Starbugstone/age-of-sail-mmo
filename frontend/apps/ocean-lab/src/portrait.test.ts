import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { expect, it } from 'vitest';
import { portrait } from './portrait';

const palette = { skin: '#b67e59', hair: '#53342a' };

it.each(['full', 'sea'] as const)('builds a continuous, adult-scale %s head facing the viewer', (detail) => {
  for (const variant of [0, 1, 5, 6, 12]) {
    const data = portrait({ ...palette, variant, detail, beard: variant % 2 === 1, covered: variant >= 5 });
    const xyz = data.positions!,
      colors = data.colors!,
      indices = data.indices!,
      normals = data.normals!;
    const count = xyz.length / 3;
    expect(colors).toHaveLength(4 * count);
    expect(colors.every((c) => c >= 0 && c <= 1)).toBe(true);
    expect(normals).toHaveLength(xyz.length);
    expect(indices.every((i) => Number.isInteger(i) && i >= 0 && i < count)).toBe(true);
    expect(new Set(indices).size).toBe(count);
    let error = 0,
      nose = -Infinity,
      chin = Infinity,
      crown = 0,
      minArea = Infinity;
    for (let i = 0; i < xyz.length; i += 3) {
      chin = Math.min(chin, xyz[i + 1]!);
      crown = Math.max(crown, xyz[i + 1]!);
      nose = Math.max(nose, xyz[i + 2]!);
      error = Math.max(error, Math.abs(1 - Vector3.FromArray(normals, i).length()));
    }
    for (let i = 0; i < indices.length; i += 3) {
      const a = Vector3.FromArray(xyz, indices[i]! * 3);
      const b = Vector3.FromArray(xyz, indices[i + 1]! * 3);
      const c = Vector3.FromArray(xyz, indices[i + 2]! * 3);
      minArea = Math.min(minArea, Vector3.Cross(b.subtract(a), c.subtract(a)).length());
    }
    expect(error).toBeLessThan(1e-5);
    expect(minArea).toBeGreaterThan(1e-10);
    expect(nose).toBeGreaterThan(0.11);
    expect(chin).toBeGreaterThanOrEqual(-0.02);
    expect(crown).toBeGreaterThan(0.235);
    expect(crown).toBeLessThan(0.27);
  }
});

it('preserves the same features on replay, with a lighter open-boat mesh', () => {
  const subject = { ...palette, variant: 4, covered: true };
  const full = portrait(subject);
  const sea = portrait({ ...subject, detail: 'sea' });
  expect(sea.indices!.length).toBeLessThan(full.indices!.length / 2);
  const replay = portrait(subject);
  expect(full.positions!.every((v, i) => replay.positions![i] === v)).toBe(true);
  expect(full.colors!.every((v, i) => replay.colors![i] === v)).toBe(true);
  const other = portrait({ ...subject, variant: 9 });
  expect(full.positions!.some((v, i) => other.positions![i] !== v)).toBe(true);
});
