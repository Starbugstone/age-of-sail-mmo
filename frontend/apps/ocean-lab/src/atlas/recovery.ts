import type { Vec2 } from '@aos/contracts';
import { inChart, type Coast } from './geography';

// Probe outward from a stopped ship, including when it sits just inside the pilot margin.
export function escapeCourse(world: Pick<Coast, 'signedDistance' | 'clearLeg'>, pos: Vec2, heading: number) {
  const start = -world.signedDistance(pos.x, pos.z);
  let best = 0,
    course: number | undefined;
  for (let i = 0; i < 32; i++) {
    const angle = heading + (i * Math.PI) / 16;
    let room = start;
    for (const metres of [5, 15, 35, 65, 100, 150]) {
      const p = { x: pos.x + Math.sin(angle) * metres, z: pos.z + Math.cos(angle) * metres };
      if (!inChart(p.x, p.z) || !world.clearLeg(pos, p, Math.max(0, Math.min(31, start - 0.1)))) break;
      const depth = -world.signedDistance(p.x, p.z);
      if (depth < Math.min(room, 48)) break;
      room = depth;
      const score = depth - start + Math.cos(angle - heading) * 4;
      if (metres >= 35 && depth > start + 10 && score > best) {
        best = score;
        course = angle;
      }
    }
  }
  return course;
}
