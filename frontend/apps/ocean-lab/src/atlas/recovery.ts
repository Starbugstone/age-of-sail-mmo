import type { Vec2 } from '@aos/contracts';
import movement from '@shared/data/sailing/movement.json';
import limits from '@shared/data/sailing/navigation.json';
import { inChart, type Coast } from './geography';

// Probe outward from a stopped ship, including when it sits just inside the pilot margin.
export function escapeCourse(world: Pick<Coast, 'signedDistance' | 'clearLeg'>, pos: Vec2, heading: number) {
  const start = -world.signedDistance(pos.x, pos.z);
  if (start <= 0) return;
  let best = 0,
    course: { heading: number; metres: number; stop: Vec2 } | undefined;
  for (let i = 0; i < 32; i++) {
    const angle = heading + (i * Math.PI) / 16;
    let room = start;
    for (const metres of [5, 15, 35, 65, movement.channelShoreM]) {
      const p = { x: pos.x + Math.sin(angle) * metres, z: pos.z + Math.cos(angle) * metres };
      if (!inChart(p.x, p.z) || !world.clearLeg(pos, p, Math.max(0, Math.min(limits.clearanceM, start - 1e-6)))) break;
      const depth = -world.signedDistance(p.x, p.z);
      if (depth < Math.min(room, 48)) break;
      room = depth;
      const score = depth - start + Math.cos(angle - heading) * 4;
      if (metres >= 15 && depth > Math.max(limits.clearanceM, start + 2) && score > best) {
        best = score;
        course = { heading: angle, metres, stop: p };
      }
    }
  }
  return course;
}
