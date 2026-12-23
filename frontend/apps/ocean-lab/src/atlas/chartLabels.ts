type Point = { x: number; y: number };
export type LabelBox = { l: number; t: number; r: number; b: number };

export const overlaps = (a: LabelBox, b: LabelBox) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;

/** Whether the line from `a` to `b` runs through the box. */
export function crosses(a: Point, b: Point, { l, r, t, b: bottom }: LabelBox) {
  let from = 0,
    to = 1;
  for (const [start, run, low, high] of [
    [a.x, b.x - a.x, l, r],
    [a.y, b.y - a.y, t, bottom],
  ] as const) {
    if (!run) {
      if (start < low || start > high) return false;
      continue;
    }
    const p = (low - start) / run,
      q = (high - start) / run;
    from = Math.max(from, Math.min(p, q));
    to = Math.min(to, Math.max(p, q));
  }
  return from <= to;
}
