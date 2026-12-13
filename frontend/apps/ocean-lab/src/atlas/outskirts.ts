import type { Scene } from '@babylonjs/core/scene';
import { Masonry, masonryMesh } from '../port/artMesh';

/** A single batch of distant street blocks, tile roofs, stone parapets and groves.
 * The worker samples the base of each building on the same grid as the terrain. */
export function outskirts(scene: Scene, sites: Float32Array) {
  const m = new Masonry();
  for (let i = 0; i < sites.length; i += 5) {
    const x = sites[i]!,
      z = sites[i + 1]!,
      y = sites[i + 2]!,
      kind = sites[i + 3]!,
      r = sites[i + 4]!;
    if (!kind) {
      const size = 5 + r * 9;
      const wide = r < 0.6;
      m.turn(
        wide ? 0x42532f : 0x29432c,
        x,
        z,
        [
          [y - 1, 1.3],
          [y + size * 0.45, wide ? 5 : 1.75],
          [y + size * 0.84, wide ? 3.5 : 1],
          [y + size, 0],
        ],
        6,
        0.75 + r * 0.48,
      );
      continue;
    }
    const w = 10 + 4 * r,
      l = 11 + r * 3,
      h = 6 + r * 8,
      top = y + h;
    const shade = 0.8 + 0.24 * r;
    m.box(r < 0.25 ? 0xd39b69 : r < 0.66 ? 0xedd4a7 : 0xffe6c1, x, y + h / 2 - 2, z, w, h + 4, l, shade);
    for (const dir of [-1, 1]) {
      const f = z + (dir * l) / 2;
      if (kind === 1) {
        const edge = x + dir * (w / 2 + 0.5),
          other = x - dir * (w / 2 + 0.5);
        m.face(0xb5633e, [edge, top, f], [other, top, f], [other, top + 2.5, z], [edge, top + 2.5, z], shade);
        m.face(0xdbc498, [edge, top, f], [edge, top + 2.5, z], [edge, top, 2 * z - f], [edge, top, f], shade);
      }
      for (const side of [-1, 1]) {
        const left = x + side * w * 0.24 - 0.85;
        m.face(
          0x483e30,
          [left, top - 3, f + dir * 0.1],
          [left + 1.6, top - 3, f + dir * 0.1],
          [left + 1.6, top - 1.3, f + dir * 0.1],
          [left, top - 1.3, f + dir * 0.1],
        );
      }
    }
    if (kind === 2) m.box(0xf4ddae, x, top + 0.25, z, w + 0.6, 0.5, l + 0.6, shade);
  }
  return masonryMesh(scene, 'Outer districts and groves', m.data('render'));
}
