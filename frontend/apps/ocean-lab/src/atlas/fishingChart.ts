import type { Vec2 } from '@aos/contracts';
import { fishingGrounds, type Bank } from './fishing';

export type FishingMark = {
  bank: Bank;
  x: number;
  y: number;
  radius: number;
  count: number;
  left: number;
  top: number;
};

// Keep the actual 100 m circle at its geographic position. Offset the button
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
  const radius = (100 * width) / spanM;
  const overview = spanM > 200000;
  const separation = overview ? 112 : 46;
  const offset = Math.max(34, radius + 20);
  for (const bank of fishingGrounds(ms)) {
    const { x, y } = project(bank);
    if (x < 0 || y < 0 || x > width || y > height) continue;
    const group = marks.find((m) => Math.hypot(m.x - x, m.y - y) < separation);
    if (group && spanM > 50000) {
      group.count++;
      continue;
    }
    const half = spanM <= 50000 ? 48 : 35;
    const left = Math.max(half, Math.min(width - half, x));
    const free = (v: number) =>
      v >= 17 && v < height - 55 && !marks.some((m) => Math.abs(m.left - left) < 2 * half && Math.abs(m.top - v) < 32);
    const candidates = [offset, -offset, offset + 26, -offset - 26, offset + 52, -offset - 52]
      .map((d) => y + d)
      .filter(free);
    const top =
      candidates.find(
        (v) => !labels.some((box) => box.l < left + half && box.r > left - half && box.t < v + 16 && box.b > v - 16),
      ) ??
      candidates[0] ??
      Math.max(17, Math.min(height - 55, y + offset));
    marks.push({ bank, x, y, radius, count: 1, left, top });
  }
  return marks;
}
