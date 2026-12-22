import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import spec from './wardrobe.json';
import { readWardrobe, VERTEX_BYTES } from './wardrobe';

const file = readFileSync('apps/ocean-lab/public/assets/ships/crew.glb');
const wardrobe = readWardrobe(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));

it('exports every part twice, facing outwards, weighted to real joints and coloured from real slots', () => {
  expect([...wardrobe.keys()].sort()).toEqual(spec.parts.flatMap((name) => [name, `${name} far`]).sort());
  for (const [name, { vertices, indices }] of wardrobe) {
    const view = new DataView(vertices.buffer, vertices.byteOffset, vertices.byteLength);
    const count = vertices.byteLength / VERTEX_BYTES;
    const vector = (i: number, normal: boolean) =>
      [0, 1, 2].map((k) =>
        normal ? view.getInt8(i * VERTEX_BYTES + 12 + k) / 127 : view.getFloat32(i * VERTEX_BYTES + 4 * k, true),
      ) as [number, number, number];
    for (let i = 0; i < count; i++) {
      const o = i * VERTEX_BYTES;
      if (vertices[o + 20]! >= spec.joints.length || vertices[o + 21]! >= spec.joints.length)
        throw Error(`${name} hangs from an unknown joint`);
      if (vertices[o + 24]! >= spec.slots.length) throw Error(`${name} takes an unknown dye`);
      const n = vector(i, true);
      if (Math.abs(Math.hypot(...n) - 1) > 0.03) throw Error(`${name} has a bent normal at ${i}`);
    }
    let backward = 0;
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [vector(indices[i]!, false), vector(indices[i + 1]!, false), vector(indices[i + 2]!, false)];
      const n = [0, 1, 2].map((k) => vector(indices[i + k]!, true));
      const u = b.map((v, k) => v - a[k]!),
        w = c.map((v, k) => v - a[k]!);
      const face = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!];
      const dot = face.reduce((sum, v, k) => sum + v * (n[0]![k]! + n[1]![k]! + n[2]![k]!), 0);
      if (dot < 0) backward++;
    }
    // Decimation may fold a sliver over in the far cut.
    expect(backward / (indices.length / 3), name).toBeLessThan(name.endsWith(' far') ? 0.05 : 0.005);
  }
});

it('keeps each part light enough for a crowded deck', () => {
  let near = 0,
    far = 0;
  for (const [name, { indices }] of wardrobe) {
    if (name.endsWith(' far')) far += indices.length / 3;
    else near += indices.length / 3;
  }
  expect(near).toBeLessThan(26000);
  expect(far).toBeLessThan(0.17 * near);
  expect(file.length).toBeLessThan(1_000_000);
});

it('refuses a file that is not the wardrobe', () => {
  expect(() => readWardrobe(new ArrayBuffer(64))).toThrow('not a GLB');
});
