import type { Vec2 } from '@aos/contracts';
import { feedingBout, fishingGrounds, isLampOpen, type Bank } from './fishing';

export type FishingMark = {
  bank: Bank;
  x: number;
  y: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  radius: number;
  count: number;
  left: number;
  top: number;
  bout: boolean;
  lampOpen: boolean;
};

// Keep each ground's geographic circle/corridor at its exact position. Offset the button
// so a ship, quay or waypoint on the centre cannot obscure it.
export function fishingMarks(
  spanM: number,
  width: number,
  height: number,
  ms: number,
  project: (p: Vec2) => { x: number; y: number },
  labels: readonly { l: number; r: number; t: number; b: number }[] = [],
) {
  const marks: FishingMark[] = [];
  if (!width || !height) return marks;
  const overview = spanM > 200000;
  const separation = overview ? 96 : 46;
  for (const bank of fishingGrounds(ms)) {
    const { x, y } = project(bank);
    const radius = (bank.radiusM * width) / spanM;
    const lane =
      bank.kind === 'trolling-lane' && bank.from && bank.to
        ? { a: project(bank.from), b: project(bank.to) }
        : undefined;
    const inView =
      (x >= -radius && y >= -radius && x <= width + radius && y <= height + radius) ||
      (lane !== undefined &&
        ((lane.a.x >= 0 && lane.a.x <= width && lane.a.y >= 0 && lane.a.y <= height) ||
          (lane.b.x >= 0 && lane.b.x <= width && lane.b.y >= 0 && lane.b.y <= height)));
    if (!inView) continue;
    // Keep distinct offshore grounds unclustered at regional scales; group dense marks on overview.
    const canGroup = spanM > (bank.offshore ? 320000 : 50000);
    const group = canGroup
      ? marks.find((m) => Math.hypot(m.x - x, m.y - y) < separation && (overview || m.bank.offshore === bank.offshore))
      : undefined;
    if (group) {
      group.count++;
      continue;
    }
    marks.push({
      bank,
      x,
      y,
      ...(lane ? { x1: lane.a.x, y1: lane.a.y, x2: lane.b.x, y2: lane.b.y } : {}),
      radius,
      count: 1,
      left: x,
      top: y,
      bout: feedingBout(bank, ms),
      lampOpen: isLampOpen(bank, ms),
    });
  }
  // Group first. A count badge needs less room than the offshore name it replaces.
  const placed: { left: number; top: number; half: number }[] = [];
  for (const mark of marks) {
    const { x, y, radius, bank } = mark;
    const cx = Math.max(20, Math.min(width - 20, x));
    const cy = Math.max(20, Math.min(height - 20, y));
    const offset = Math.max(34, Math.min(68, radius + 20));
    const half = mark.count === 1 && (spanM <= 80000 || bank.offshore) ? 54 : 36;
    const centre = Math.max(half, Math.min(width - half, cx));
    const rows = [offset, -offset, offset + 26, -offset - 26, offset + 52, -offset - 52]
      .map((d) => cy + d)
      .filter((v) => v >= 17 && v < height - 55);
    // On a busy stretch of coast, try either side of the pin before covering a town name.
    const candidates = [centre, centre - 2 * half, centre + 2 * half]
      .filter((x) => x >= half && x <= width - half)
      .flatMap((left) => rows.map((top) => ({ left, top })))
      .filter(
        ({ left, top }) => !placed.some((m) => Math.abs(m.left - left) < m.half + half && Math.abs(m.top - top) < 32),
      );
    const { left, top } = candidates.find(
      ({ left, top }) =>
        !labels.some((box) => box.l < left + half && box.r > left - half && box.t < top + 16 && box.b > top - 16),
    ) ??
      candidates[0] ?? { left: centre, top: Math.max(17, Math.min(height - 55, cy + offset)) };
    mark.left = left;
    mark.top = top;
    placed.push({ left, top, half });
  }
  return marks;
}
