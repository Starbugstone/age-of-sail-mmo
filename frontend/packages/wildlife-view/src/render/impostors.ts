/**
 * Flat impostors for animals at range. Every species shares one card mesh, one material and one
 * atlas, so the whole far field is a single draw. Each atlas cell is the animal's own model drawn
 * straight down (birds on the wing) or from the side (swimmers, birds at rest) by a small software
 * rasteriser at start-up: nothing is downloaded and the cards always match the models.
 */
import type { ModelData } from './model';

export const CELL_PX = 64;
export const ATLAS_COLUMNS = 8;
export const ATLAS_ROWS = 2;

/** `front-perch` is the third pose seen from in front: a card that stands up and faces the viewer. */
export type ImpostorView = 'top' | 'side' | 'side-rest' | 'front-perch';

export interface AtlasCell {
  readonly model: ModelData;
  readonly view: ImpostorView;
  /** Edge of the square the cell covers, metres. The card is drawn at this size. */
  readonly sizeM: number;
}

/**
 * RGBA8, `ATLAS_COLUMNS × ATLAS_ROWS` cells; cell `i` sits at column `i % columns`, row `floor(i / columns)`.
 * With `into` and `only`, repaints just those cells of an atlas painted before, so a species whose
 * model has changed costs its own cells and not the whole atlas.
 */
export function paintAtlas(cells: readonly AtlasCell[], into?: Uint8Array, only?: readonly number[]): Uint8Array {
  if (cells.length > ATLAS_COLUMNS * ATLAS_ROWS) throw new RangeError('Too many impostor cells for the atlas');
  const width = ATLAS_COLUMNS * CELL_PX,
    height = ATLAS_ROWS * CELL_PX;
  const pixels = into ?? new Uint8Array(width * height * 4);
  const depth = new Float32Array(CELL_PX * CELL_PX);
  cells.forEach((cell, index) => {
    if (only && !only.includes(index)) return;
    depth.fill(-Infinity);
    const left = (index % ATLAS_COLUMNS) * CELL_PX,
      top = Math.floor(index / ATLAS_COLUMNS) * CELL_PX;
    // A cell painted before starts clear again.
    if (into)
      for (let y = 0; y < CELL_PX; y++)
        pixels.fill(0, ((top + y) * width + left) * 4, ((top + y) * width + left + CELL_PX) * 4);
    const { model, view, sizeM } = cell;
    const source = view === 'side-rest' ? model.rest : view === 'front-perch' ? model.perch : model.positions;
    // Card axes: u across (right for a top or front view, up for a side view), v along the body
    // (up it for a front view). `towards` is the axis that points at the viewer.
    const across = view === 'top' || view === 'front-perch' ? 0 : 1,
      along = view === 'front-perch' ? 1 : 2,
      towards = view === 'top' ? 1 : view === 'front-perch' ? 2 : 0;
    const px = (i: number, axis: number): number => (source[i * 3 + axis]! / sizeM + 0.5) * CELL_PX;
    let sum = [0, 0, 0],
      covered = 0;
    for (let t = 0; t < model.indices.length; t += 3) {
      const a = model.indices[t]!,
        b = model.indices[t + 1]!,
        c = model.indices[t + 2]!;
      const ax = px(a, across),
        ay = px(a, along),
        bx = px(b, across),
        by = px(b, along),
        cx = px(c, across),
        cy = px(c, along);
      const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (Math.abs(area) < 1e-9) continue;
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))),
        x1 = Math.min(CELL_PX - 1, Math.ceil(Math.max(ax, bx, cx)));
      const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))),
        y1 = Math.min(CELL_PX - 1, Math.ceil(Math.max(ay, by, cy)));
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const sx = x + 0.5,
            sy = y + 0.5;
          const wa = ((bx - sx) * (cy - sy) - (by - sy) * (cx - sx)) / area,
            wb = ((cx - sx) * (ay - sy) - (cy - sy) * (ax - sx)) / area,
            wc = 1 - wa - wb;
          if (wa < 0 || wb < 0 || wc < 0) continue;
          const d = wa * source[a * 3 + towards]! + wb * source[b * 3 + towards]! + wc * source[c * 3 + towards]!;
          const cellIndex = y * CELL_PX + x;
          if (d <= depth[cellIndex]!) continue;
          const k = ((top + y) * width + left + x) * 4;
          if (pixels[k + 3] === 0) covered++;
          else for (let ch = 0; ch < 3; ch++) sum[ch] = sum[ch]! - pixels[k + ch]!;
          depth[cellIndex] = d;
          for (let ch = 0; ch < 3; ch++) {
            const value = Math.round(
              255 * (wa * model.colors[a * 4 + ch]! + wb * model.colors[b * 4 + ch]! + wc * model.colors[c * 4 + ch]!),
            );
            pixels[k + ch] = value;
            sum[ch] = sum[ch]! + value;
          }
          pixels[k + 3] = 255;
        }
    }
    // Clear texels take the cell's mean colour so the mip chain does not fringe the silhouette dark.
    if (covered > 0) sum = sum.map((v) => Math.round(v / covered));
    for (let y = 0; y < CELL_PX; y++)
      for (let x = 0; x < CELL_PX; x++) {
        const k = ((top + y) * width + left + x) * 4;
        if (pixels[k + 3] === 0) pixels.set(sum, k);
      }
  });
  return pixels;
}

/** The shared card: two panels hinged on the centreline, so a bird's card can beat its wings. */
export function cardGeometry(): {
  positions: Float32Array;
  normals: Float32Array;
  anim: Float32Array;
  indices: Uint16Array;
} {
  const positions: number[] = [],
    normals: number[] = [],
    anim: number[] = [];
  for (const z of [-0.5, 0.5])
    for (const x of [-0.5, 0, 0.5]) {
      positions.push(x, 0, z);
      normals.push(0, 1, 0);
      anim.push(x + 0.5, z + 0.5, 0, 0);
    }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    anim: new Float32Array(anim),
    indices: new Uint16Array([0, 3, 4, 0, 4, 1, 1, 4, 5, 1, 5, 2]),
  };
}
