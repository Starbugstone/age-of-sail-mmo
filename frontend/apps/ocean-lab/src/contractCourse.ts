import { bedAt, type HullDefinition, type Vec2, type WorldQuery } from '@aos/contracts';
import { shallowest } from '@aos/sailing-model';
import { patrol } from '@aos/trade-lab';
import { settlements } from '@shared/data/economy/settlements.json';
import type { Destination } from './contractView';
import { MAX_ROUTE_STOPS, routeDistance, routeWarningLegs, startRoute } from './route';

// Lab chart turns around the patrol, the western headland, Capo dei Franti and both islands.
// These are candidates only. Check them against the loaded region before recommending a course.
const turns = [
  { x: 100, z: -850 },
  { x: 900, z: -550 },
  { x: 900, z: -1640 },
  { x: -100, z: -1600 },
  { x: -3760, z: 600 },
  { x: -1300, z: -500 },
  { x: 1650, z: -510 },
  { x: 1850, z: -1880 },
  { x: -1350, z: -2700 },
];

const patrolClearance = patrol.radiusM + 85;
const eastMark = { x: 800, z: -800 };

function patrolApproach(a: Vec2, b: Vec2) {
  const x = b.x - a.x,
    z = b.z - a.z;
  const along = (patrol.centre.x - a.x) * x + (patrol.centre.z - a.z) * z;
  const t = Math.max(0, Math.min(1, along / (x * x + z * z)));
  return { outward: along <= 0, distance: routeDistance({ x: a.x + x * t, z: a.z + z * t }, patrol.centre) };
}

function avoidsPatrol(a: Vec2, b: Vec2): boolean {
  const { outward, distance } = patrolApproach(a, b);
  // A captain returning with the warrant may already be inside. Only sail outwards.
  if (routeDistance(a, patrol.centre) < patrolClearance)
    return outward && routeDistance(b, patrol.centre) >= patrolClearance;
  return distance >= patrolClearance;
}

/** Check the charted legs at full load. Only use the cycling mean wind at plot time. */
export function contractCourse(
  world: WorldQuery,
  hull: HullDefinition,
  from: Vec2,
  destination: Destination,
  dockedAt?: string,
  forecastWindFromRad?: number,
): Vec2[] | null {
  const to = destination.pos;
  const { minX, maxX, minZ, maxZ } = world.bounds;
  const margin = hull.lengthM / 2;
  const inside = ({ x, z }: Vec2) =>
    x >= minX + margin && x <= maxX - margin && z >= minZ + margin && z <= maxZ - margin;
  const depth = 1.18 * hull.draftLoadedM + 0.25; // Maximum squat plus the pilot's keel reserve.
  if (!inside(from) || !inside(to) || routeDistance(from, to) < 35 || !(bedAt(world, to.x, to.z) <= -depth))
    return null;

  if (!destination.hunt && routeDistance(to, patrol.centre) < patrolClearance) return null;

  // Screen out land crossings cheaply before running the chart's half-beam footprint test.
  // Limit total work even if no fairway leads to the destination.
  let budget = 12000;
  function clear(a: Vec2, b: Vec2, departure = false): boolean {
    const length = routeDistance(a, b);
    // The pilot may round an intermediate mark up to 75 m early.
    if (!inside(b) || length < (b === to ? 35 : 75) || (!destination.hunt && !avoidsPatrol(a, b))) return false;
    const steps = Math.ceil(length / 32);
    budget -= steps + 1;
    if (budget < 0) return false;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = a.x + (b.x - a.x) * t,
        z = a.z + (b.z - a.z) * t;
      if (!(bedAt(world, x, z) <= -depth)) return false;
      if (!departure) {
        // Leave turning room on both sides. Narrow the channel near the actual ship and destination.
        const width = Math.min(60, a === from ? (t * length) / 2 : 60, b === to ? ((1 - t) * length) / 2 : 60);
        const dx = ((b.z - a.z) * width) / length,
          dz = ((a.x - b.x) * width) / length;
        if (!(bedAt(world, x + dx, z + dz) <= -depth && bedAt(world, x - dx, z - dz) <= -depth)) return false;
      }
    }
    const spacing = hull.beamM / 2;
    // Match the anchorage and rescue surveys' six metres of water under a laden keel offshore.
    const required = departure ? depth : hull.draftLoadedM + 6;
    budget -= Math.ceil(length / spacing) + 1;
    if (budget < 0) return false;
    return !routeWarningLegs(
      startRoute(a, [b]),
      spacing,
      (p, heading) => shallowest(world, hull, p, heading).depth >= required,
    ).length;
  }

  // Leave the cross-jetty almost parallel to its face before swinging the stern around.
  const exit: Vec2[] = [];
  // Casting off before plotting leaves the ship at the same berth.
  const berth = dockedAt ?? settlements.find((p) => routeDistance(p.berth, from) < 1)?.id;
  if (berth === 'velastra') {
    // A westbound tack from the eastern fairway can run straight into the patrol.
    const east = destination.hunt || to.x > patrol.centre.x;
    exit.push({ x: 245, z: 31 }, east ? patrol.velastraExit : { x: 0, z: -400 });
  }
  if (berth === 'torre-grigia') exit.push({ x: 2111, z: -1515 });
  if (!exit.every((p, i) => clear(exit[i - 1] ?? from, p, true))) return null;
  const start = exit.at(-1) ?? from;
  if (clear(start, to)) {
    // On long south-eastern passages a westward tack can cross the patrol despite a clear chart line.
    if (
      !destination.hunt &&
      start === patrol.velastraExit &&
      forecastWindFromRad !== undefined &&
      forecastWindFromRad >= (7 * Math.PI) / 8 && // SSE up to, but excluding, due south.
      forecastWindFromRad < Math.PI &&
      to.x > eastMark.x &&
      to.z < patrol.centre.z &&
      routeDistance(start, to) > 2000 &&
      patrolApproach(start, to).distance < 500
    ) {
      return clear(start, eastMark) && clear(eastMark, to) ? [...exit, eastMark, to] : null;
    }
    return [...exit, to];
  }

  // Try short detours first. A course can use two headlands in addition to the harbour exit.
  const options = turns.flatMap((a) =>
    turns.map((b) => ({
      a,
      b,
      length: routeDistance(start, a) + routeDistance(a, b) + routeDistance(b, to),
    })),
  );
  options.sort((x, y) => x.length - y.length);
  const outward = new Map<Vec2, boolean>(),
    inward = new Map<Vec2, boolean>();
  for (const { a, b } of options) {
    if (budget <= 0) break;
    const via = a === b ? [a] : [a, b];
    if (exit.length + via.length + 1 > MAX_ROUTE_STOPS) continue;
    if (!outward.has(a)) outward.set(a, clear(start, a));
    if (!outward.get(a)) continue;
    if (!inward.has(b)) inward.set(b, clear(b, to));
    if (inward.get(b) && (a === b || clear(a, b))) return [...exit, ...via, to];
  }
  return null;
}
