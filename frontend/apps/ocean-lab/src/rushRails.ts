import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { ShipVisualSpec } from '@aos/contracts';

// Stations from assets/blender/ships/hull.py, including the raised rails at either end.
// Walk the whole perimeter so an end-on arrival can catch both sides of the bow.
const frames = [
  [-1, 3.1],
  [-0.92, 3.49],
  [-0.76, 3.77],
  [-0.52, 3.96],
  [-0.25, 4],
  [0, 3.98],
  [0.25, 3.85],
  [0.48, 3.54],
  [0.65, 3],
  [0.79, 2.24],
  [0.89, 1.36],
  [0.96, 0.65],
  [1, 0.12],
] as const;

export function railStations(spec: Pick<ShipVisualSpec, 'lengthM' | 'beamM'>) {
  const scaleY = Math.max(0.6, spec.lengthM / 30);
  const rail: Vector3[] = [];
  // Subdivide long frames so the middle third also has several distinct tie points.
  for (const side of [1, -1]) {
    const points: Vector3[] = [];
    for (let i = 0; i < frames.length - 1; i++) {
      const [a, wa] = frames[i]!,
        [b, wb] = frames[i + 1]!;
      const steps = Math.ceil(((b - a) * spec.lengthM) / 3);
      for (let k = 0; k < steps; k++) {
        const s = a + ((b - a) * k) / steps;
        const x = (side * (wa + ((wb - wa) * k) / steps) * 0.958 * spec.beamM) / 8;
        const y = 3.18 + 1.96 * Math.max(0, -s) ** 1.4 + 0.89 * Math.max(0, s) ** 2;
        points.push(new Vector3(x, (y + (s <= -0.51 || s >= 0.77 ? 0.56 : 0)) * scaleY + 0.04, (s * spec.lengthM) / 2));
      }
    }
    rail.push(...(side === 1 ? points : points.reverse()));
  }
  rail.splice(rail.length / 2, 0, new Vector3(0, 4.07 * scaleY + 0.04, spec.lengthM / 2));
  rail.push(new Vector3(0, 5.14 * scaleY + 0.04, -spec.lengthM / 2));
  return rail.map((local, i) => {
    const before = rail[(i + rail.length - 1) % rail.length]!,
      after = rail[(i + 1) % rail.length]!;
    const out = new Vector3(after.z - before.z, 0, before.x - after.x).normalize();
    return { local, out, point: new Vector3(), normal: new Vector3() };
  });
}
type Station = ReturnType<typeof railStations>[number];
export type Span = { start: Station; end: Station };

// Project the entire parabolic span outside the supporting plane of each rail.
// Its steepest sag is at the ends (4 times a maximum dip of 12% of the gap).
function spanCost(a: Station, b: Station) {
  const x = b.point.x - a.point.x,
    y = b.point.y - a.point.y,
    z = b.point.z - a.point.z;
  const out = x * a.normal.x + y * a.normal.y + z * a.normal.z;
  const back = -x * b.normal.x - y * b.normal.y - z * b.normal.z;
  if (out < 0 || back < 0) return Infinity;
  const gap = Math.sqrt(x * x + z * z);
  if (gap < 0.12 || gap > 16 || out < 0.5 * gap * a.normal.y || back < 0.5 * gap * b.normal.y) return Infinity;
  // Favour a clear, short crossing. At contact, lead the ropes a little along the rail.
  return (
    gap +
    0.35 * (2 * gap - out - back) +
    0.015 * (Math.abs(a.local.z) + Math.abs(b.local.z)) +
    2 * Math.max(0, 1.8 - gap)
  );
}

/** Keep each knot at a fixed station until a passing hull would drag a span inboard. */
export function canHold(span: Span) {
  return Number.isFinite(spanCost(span.start, span.end));
}

export function chooseSpan(from: Station[], to: Station[], others: Span[]) {
  let best = Infinity,
    start: Station | undefined,
    end: Station | undefined;
  for (const a of from) {
    for (const b of to) {
      let cost = spanCost(a, b);
      if (cost >= best) continue;
      for (const other of others) {
        const separation = Math.min(
          Vector3.Distance(a.local, other.start.local),
          Vector3.Distance(b.local, other.end.local),
        );
        if (separation < 0.65) {
          cost = Infinity;
          break;
        }
        cost += 2 * Math.max(0, 3.8 - separation);
      }
      if (cost < best) {
        best = cost;
        start = a;
        end = b;
      }
    }
  }
  return start && end ? { start, end } : undefined;
}
