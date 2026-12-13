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
    // Break up the street grid with small changes of alignment, roof pitch,
    // height and pigment. Keep shutters on the gable ends visible from sea.
    const variation = Math.abs(Math.sin(r * 311));
    const w = 9 + variation * 4,
      l = 10 + Math.abs(Math.cos(r * 81)) * 3;
    const floors = 2 + Math.floor(r * 2.9),
      h = 3.1 * floors + 0.7,
      top = y + h;
    const shade = 0.76 + 0.24 * variation;
    const plaster = [0xd39b69, 0xcca178, 0xeccba1, 0xf5ddb7, 0xbd7958, 0xecc28a][Math.floor(r * 6) % 6]!;
    const shutter = variation < 0.38 ? 0x29433c : 0x503932;
    const yaw = 0.28 * Math.sin(r * 82) + (variation > 0.62 ? Math.PI / 2 : 0);
    m.place(x, z, yaw, () => {
      m.box(plaster, 0, y + h / 2 - 2, 0, w, h + 4, l, shade);
      m.box(0x9a7957, 0, y - 0.45, 0, w + 0.3, 1.8, l + 0.3, shade);
      for (const dir of [-1, 1]) {
        const f = (dir * l) / 2;
        if (kind === 1) {
          const edge = dir * (w / 2 + 0.5),
            other = -edge,
            peak = top + 1.6 + variation;
          m.face(
            variation > 0.5 ? 0x984327 : 0xb5633e,
            [edge, top, f + dir * 0.4],
            [other, top, f + dir * 0.4],
            [other, peak, 0],
            [edge, peak, 0],
            shade,
          );
          m.face(plaster, [edge, top, f], [edge, peak, 0], [edge, top, -f], [edge, top, f], shade);
        }
      }
      for (let face = 0; face < 4; face++) {
        m.place(0, 0, (face * Math.PI) / 2, () => {
          const front = -(face % 2 ? w : l) * 0.5 - 0.08;
          const wide = (face % 2 ? l : w) * 0.5;
          function panel(left: number, low: number, span: number, height: number, color: number) {
            m.face(
              color,
              [left, low, front],
              [left + span, low, front],
              [left + span, low + height, front],
              [left, low + height, front],
              shade,
            );
          }
          panel(-wide, top - 0.48, wide * 2, 0.48, 0x84604b);
          for (let floor = 0; floor < floors; floor++) {
            for (const bay of [-1, 0, 1]) {
              const door = bay === 0 && floor === 0;
              panel(bay * wide * 0.6 - 0.75, y + floor * 3.1 + (door ? 0 : 0.92), 1.5, door ? 2.55 : 1.55, shutter);
            }
          }
        });
      }
      if (kind === 2) m.box(0xf4ddae, 0, top + 0.25, 0, w + 0.6, 0.5, l + 0.6, shade);
      else if (variation > 0.48) m.box(0xc6966c, w * 0.25, top + 1.9, 1, 1, 3.8, 1, shade);
    });
  }
  return masonryMesh(scene, 'Outer districts and groves', m.data('render'));
}
