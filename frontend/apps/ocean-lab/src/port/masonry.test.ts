import { expect, it } from 'vitest';
import { bare, coat, plasterCoat } from '../atlas/facadePaint';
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

it('plasters upright walls from their own edge and tells the shader how wide they are', () => {
  const m = new Masonry();
  m.box(0xffffff, 0, 1, 0, 1, 1, 1);
  const first = m.quads;
  m.place(20, 5, 0.4, () =>
    m.walls(0xeeddcc, 0, 3, 9.5, 6, [
      [0, 1],
      [8, 1],
    ]),
  );
  m.plaster(first);
  const { uvs, colors } = m.data('render');
  const coats = Array.from({ length: m.quads }, (_, quad) => Math.round(colors![quad * 16 + 3]! * 255));
  const across = (quad: number) => [0, 1, 2, 3].map((corner) => 4 * uvs![(quad * 4 + corner) * 2]!);
  // The box before it and the lid of the house keep their limewash.
  expect(coats).toEqual([...Array(6).fill(bare), ...[9.5, 9.5, 6, 6].map(plasterCoat), bare]);
  expect(plasterCoat(9.5) - coat.plaster).toBe(60);
  expect(across(first)).toEqual([0, 9.5, 9.5, 0].map((x) => expect.closeTo(x, 5)));
  expect(across(first + 2)).toEqual([0, 6, 6, 0].map((x) => expect.closeTo(x, 5)));
  expect(plasterCoat(1)).toBe(coat.plaster);
  expect(plasterCoat(40)).toBe(bare - 1);
});
