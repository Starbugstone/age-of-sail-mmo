import type { Masonry } from '../port/artMesh';

export const weed = 0x39463d;

/** The facing course sits against the quay foundation. Spend its six quads
 * on the exposed top, ends and three bands across the seaward face. */
export function tideCourse(
  m: Masonry,
  stone: number,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  depth: number,
  shade: number,
) {
  const l = x - width / 2,
    r = x + width / 2,
    b = y - height / 2,
    t = y + height / 2,
    f = z - depth / 2,
    k = z + depth / 2;
  // Vary the high-water mark with the existing stone tint, keeping the
  // crust narrow and a little thinner at one end of each block.
  const stain = b + 0.13 + 0.19 * (shade - 0.8);
  const salt = stain + 0.105;
  m.face(weed, [l, b, f], [r, b, f], [r, stain, f], [l, stain + 0.025, f], shade);
  m.face(0xe4d8b8, [l, stain + 0.025, f], [r, stain, f], [r, salt, f], [l, salt, f], shade);
  m.face(stone, [l, salt, f], [r, salt, f], [r, t, f], [l, t, f], shade);
  m.face(stone, [l, t, f], [r, t, f], [r, t, k], [l, t, k], shade);
  m.face(stone, [l, b, k], [l, b, f], [l, t, f], [l, t, k], shade);
  m.face(stone, [r, b, f], [r, b, k], [r, t, k], [r, t, f], shade);
}
