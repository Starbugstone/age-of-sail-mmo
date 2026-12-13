/** Heading helpers. Headings are radians clockwise from north in [0, 2π). */
const TAU = 2 * Math.PI;

export function wrapAngle(h: number): number {
  return ((h % TAU) + TAU) % TAU;
}

/** Signed shortest turn from `from` to `to`, in (−π, π]. Positive = clockwise (starboard). */
export function angleDelta(from: number, to: number): number {
  const d = wrapAngle(to - from);
  return d > Math.PI ? d - TAU : d;
}
