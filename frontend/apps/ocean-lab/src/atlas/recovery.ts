import { angleDelta, sweepsOrdered, type ShipMotionState, type Vec2 } from '@aos/contracts';
import movement from '@shared/data/sailing/movement.json';
import limits from '@shared/data/sailing/navigation.json';
import { distance, inChart, type Coast } from './geography';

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

/** Turn her on the spot first, then pull along the way out. */
export function clearingOrder(ship: Pick<ShipMotionState, 'headingRad'>, heading: number) {
  const delta = angleDelta(ship.headingRad, heading);
  return { rudder: Math.max(-1, Math.min(1, delta * 4)), rowing: Math.abs(delta) < 0.24 };
}

/** Made fast with nothing set, she may touch the bank below the quay. That is not going aground. */
export function restsAtQuay(ship: Pick<ShipMotionState, 'pos' | 'sails' | 'rowing'>, quay: Vec2 | undefined) {
  return !!quay && ship.sails === 'furled' && !sweepsOrdered(ship.rowing) && distance(ship.pos, quay) < 1;
}

/** Rowed far enough off the quay for the pilot to turn her. */
export function roomToSail(world: Pick<Coast, 'signedDistance'>, start: Vec2, pos: Vec2) {
  return distance(start, pos) > 20 && world.signedDistance(pos.x, pos.z) < -48;
}

/**
 * What the captain's own sail or oar order finds. While the crew rows her clear they are at the oars
 * even as she turns on the spot, so one press of Row stops them. The course stays, under manual trim.
 */
export function handOrder(ship: Pick<ShipMotionState, 'rowing'>, clearing: boolean, onCourse: boolean) {
  return { row: !clearing && !sweepsOrdered(ship.rowing), endsCourse: clearing && !onCourse };
}
