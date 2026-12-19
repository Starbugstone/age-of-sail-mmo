type Point = { x: number; y: number };
type Label = { l: number; r: number; t: number; b: number };

/**
 * Keep the two ends of the course legible beside the ship or a harbour name.
 * Only their numbered badges may move, never the projected route or edit handles.
 * The other numbers reappear as soon as the chart has room for them.
 */
export function mobileWaypoints(
  points: readonly Point[],
  ship: Point,
  labels: readonly Label[],
  width: number,
  height: number,
) {
  const reserved = [ship];
  const result = new Map<number, Point>();
  function place(index: number, endpoint: boolean) {
    const point = points[index];
    if (!point || point.x < 0 || point.x > width || point.y < 0 || point.y > height) return;
    const offsets = endpoint
      ? ([
          [0, 0],
          [0, -25],
          [0, 25],
          [25, 0],
          [-25, 0],
          [-20, -20],
          [20, -20],
          [-20, 20],
          [20, 20],
        ] as const)
      : ([[0, 0]] as const);
    let fallback: Point | undefined;
    for (const [dx, dy] of offsets) {
      const x = point.x + dx,
        y = point.y + dy;
      if (x < 11 || y < 11 || x > width - 11 || y > height - 11) continue;
      if (reserved.some((p) => Math.hypot(p.x - x, p.y - y) < 23)) continue;
      if (endpoint) fallback ??= { x, y };
      if (labels.some((b) => x + 11 > b.l && x - 11 < b.r && y + 11 > b.t && y - 11 < b.b)) continue;
      fallback = { x, y };
      break;
    }
    if (fallback) {
      result.set(index, fallback);
      reserved.push(fallback);
    }
  }
  place(0, true);
  if (points.length > 1) place(points.length - 1, true);
  for (let i = 1; i < points.length - 1; i++) place(i, false);
  return result;
}
