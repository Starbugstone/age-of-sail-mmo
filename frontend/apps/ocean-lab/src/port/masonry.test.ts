import { expect, it } from 'vitest';
import { Masonry } from './masonry';

function sample(color: number) {
  const m = new Masonry();
  m.place(3, 4, 0.7, () => m.box(color, 0, 1, 0, 2, 2, 2, 0.8));
  m.walls(
    color,
    0,
    0,
    4,
    4,
    [
      [0, 0.5],
      [3, 1],
    ],
    0.9,
  );
  return m;
}

it('packs several batches into the same picture as the full buffers', () => {
  const parts = [sample(0xcc8844), sample(0x4488cc)];
  const packed = Masonry.pack(parts);
  expect(packed.quads).toEqual([parts[0]!.quads, 2 * parts[0]!.quads]);
  expect(packed.indices.length).toBe(packed.quads[1]! * 6);
  let vertex = 0;
  for (const part of parts) {
    const full = part.data('render');
    const count = full.positions!.length / 3;
    for (let i = 0; i < count; i++, vertex++) {
      for (let k = 0; k < 3; k++) {
        expect(packed.positions[vertex * 3 + k]).toBe(full.positions![i * 3 + k]);
        expect(packed.normals[vertex * 4 + k]! / 127).toBeCloseTo(full.normals![i * 3 + k]!, 1);
        expect(packed.colors[vertex * 4 + k]! / 255).toBeCloseTo(full.colors![i * 4 + k]!, 2);
      }
      expect(packed.colors[vertex * 4 + 3]).toBe(255);
    }
  }
});
