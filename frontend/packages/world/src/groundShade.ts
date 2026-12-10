import type { ElevationField } from './field';

type ShadeGrid = Pick<ElevationField, 'width' | 'height' | 'spacing' | 'bounds'>;

export function shadeFootprint(
  f: ShadeGrid,
  x: number,
  z: number,
  radius: number,
  stamp: (k: number, value: number) => void,
) {
  const u = (x - f.bounds.minX) / f.spacing - 0.5;
  const v = (z - f.bounds.minZ) / f.spacing - 0.5;
  const r = radius / f.spacing + 0.7;
  for (let row = Math.max(0, Math.floor(v - r)); row <= Math.min(f.height - 2, v + r); row++) {
    for (let col = Math.max(0, Math.floor(u - r)); col <= Math.min(f.width - 2, u + r); col++) {
      const falloff = Math.max(0, 1 - ((col - u) ** 2 + (row - v) ** 2) / (r * r));
      if (falloff > 0) stamp(row * (f.width - 1) + col, Math.round(255 * falloff * falloff));
    }
  }
}

/** Update only changed olive footprints over the immutable prop and village contact field. */
export function oliveShade(f: ShadeGrid, base: Uint8Array) {
  const pixels = base.slice(),
    width = f.width - 1;
  let previous = new Map<number, number>();
  function update(trees: readonly { x: number; z: number; sx: number }[]) {
    const next = new Map<number, number>();
    for (const tree of trees)
      shadeFootprint(f, tree.x, tree.z, 4.6 * tree.sx, (k, value) => {
        next.set(k, Math.max(next.get(k) ?? 0, value));
      });
    let x0 = width,
      x1 = -1,
      z0 = f.height,
      z1 = -1;
    for (const k of new Set([...previous.keys(), ...next.keys()])) {
      const value = Math.max(base[k]!, next.get(k) ?? 0);
      if (value === pixels[k]) continue;
      pixels[k] = value;
      const x = k % width,
        z = Math.floor(k / width);
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    previous = next;
    if (x1 < x0) return;
    // Keep R8 upload rows four-byte aligned for WebGL's default unpack alignment.
    x0 = Math.floor(x0 / 4) * 4;
    x1 = Math.min(width, Math.ceil((x1 + 1) / 4) * 4);
    const w = x1 - x0,
      h = z1 - z0 + 1;
    const data = new Uint8Array(w * h);
    for (let row = 0; row < h; row++)
      data.set(pixels.subarray((z0 + row) * width + x0, (z0 + row) * width + x1), row * w);
    return { x: x0, z: z0, w, h, data };
  }
  return { pixels, update };
}
