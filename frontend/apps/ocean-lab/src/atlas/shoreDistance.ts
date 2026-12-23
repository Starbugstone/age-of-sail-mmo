/** One pixel, in the units of the field. The shoreline itself lies at half a pixel, so that a partly covered pixel keeps its place. */
export const fieldPx = 40;
export const shoreline = fieldPx / 2;
const side = fieldPx,
  corner = Math.round(1.4 * fieldPx),
  knight = Math.round(2.2 * fieldPx);

/**
 * How far each pixel lies from the shore, up to `reach` pixels: `sea` counts from the land, `land`
 * from the sea. `alpha` is the coverage of the land mask, in steps of `stride` bytes.
 */
export function shoreDistance(
  alpha: Uint8ClampedArray,
  width: number,
  height: number,
  sea: Uint16Array,
  land: Uint16Array,
  reach: number,
) {
  const far = reach * fieldPx + shoreline;
  const n = width * height;
  for (let i = 0, k = 3; i < n; i++, k += 4) {
    const a = alpha[k]!;
    sea[i] = a === 0 ? far : ((255 - a) * side) >> 8;
    land[i] = a === 255 ? far : (a * side) >> 8;
  }
  sweep(sea, width, height);
  sweep(land, width, height);
}

/** Two passes over 16 neighbours: within 2% of a true circle, at a tenth of the cost of an exact one. */
function sweep(d: Uint16Array, w: number, h: number) {
  const step = (i: number, s: number) => {
    let v = d[i]!;
    if (v < side) return;
    const up = i - s * w;
    let u = d[i - s]! + side;
    if (u < v) v = u;
    if ((u = d[up]! + side) < v) v = u;
    if ((u = d[up - s]! + corner) < v) v = u;
    if ((u = d[up + s]! + corner) < v) v = u;
    if ((u = d[up - 2 * s]! + knight) < v) v = u;
    if ((u = d[up + 2 * s]! + knight) < v) v = u;
    if ((u = d[up - s * w - s]! + knight) < v) v = u;
    if ((u = d[up - s * w + s]! + knight) < v) v = u;
    d[i] = v;
  };
  for (let y = 2; y < h; y++) for (let i = y * w + 2, end = i + w - 4; i < end; i++) step(i, 1);
  for (let y = h - 3; y >= 0; y--) for (let i = y * w + w - 3, end = i - w + 4; i > end; i--) step(i, -1);
}
