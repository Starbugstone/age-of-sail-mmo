import type { Vec2 } from '@aos/contracts';
import type { RemoteSample } from '../multiplayer/remoteFleet';
import { distance, inChart, type Coast } from './geography';

export type Contact = Vec2 & {
  id: number;
  name: string;
  kind: 'NPC' | 'Guest' | 'Captain';
  hullId: string;
  away: boolean;
  hailing: boolean;
  speed: number;
  range: number;
};
const vessels = [
  ['Salt Finch', 'lateen-coaster'],
  ['Santa Lucia', 'hero-merchant'],
  ['Rose of Chios', 'three-mast-trader'],
  ['Evening Star', 'lateen-coaster'],
  ['White Heron', 'hero-merchant'],
  ['Kingfisher', 'lateen-coaster'],
  ['North Wind', 'three-mast-trader'],
  ['Dawn Runner', 'lateen-coaster'],
] as const;
export type Lane = Vec2 & { radius: number; id: number; phase: number };
// An entire circuit fits inside the measured open-water disc, including the hull.
// Keep the routes in chart metres when the render origin changes.
export function shippingLanes(world: Pick<Coast, 'signedDistance'>, center: Vec2, count: number, serial: number) {
  const lanes: Lane[] = [];
  for (let i = 0; i < 96 && lanes.length < count; i++) {
    const bearing = i * 2.39996,
      range = 115 + i * 13;
    const x = Math.round(center.x + range * Math.sin(bearing)),
      z = Math.round(center.z + range * Math.cos(bearing));
    const radius = Math.min(65 + (i % 5) * 25, -world.signedDistance(x, z) - 42, range - 60);
    if (
      radius < 38 ||
      !inChart(x - radius, z - radius) ||
      !inChart(x + radius, z + radius) ||
      lanes.some((l) => distance(l, { x, z }) < l.radius + radius + 45)
    )
      continue;
    lanes.push({ x, z, radius, id: -(serial * vessels.length + lanes.length + 1), phase: bearing });
  }
  return lanes;
}
export function trafficSample(lane: Lane, origin: Vec2, seconds: number): RemoteSample {
  const i = (-lane.id - 1) % vessels.length;
  const [name, hullId] = vessels[i]!;
  const rate = ((1.3 + i * 0.24) / lane.radius) * (i % 2 ? -1 : 1);
  const a = lane.phase + seconds * rate;
  const minor = lane.radius * 0.58;
  const dx = Math.cos(a) * lane.radius * rate,
    dz = -Math.sin(a) * minor * rate;
  return {
    actorId: lane.id,
    name: 'NPC · ' + name,
    hullId,
    kind: 'npc',
    away: false,
    x: lane.x + Math.sin(a) * lane.radius - origin.x,
    z: lane.z + Math.cos(a) * minor - origin.z,
    h: Math.atan2(dx, dz),
    v: Math.hypot(dx, dz),
    moving: true,
    opacity: 1,
  };
}
export function escortMark(world: Pick<Coast, 'clearLeg'>, own: Vec2, other: Vec2) {
  const gap = distance(own, other);
  if (gap < 95) return null;
  const mark = { x: other.x + ((own.x - other.x) * 65) / gap, z: other.z + ((own.z - other.z) * 65) / gap };
  return world.clearLeg(own, mark, 31) ? mark : undefined;
}
