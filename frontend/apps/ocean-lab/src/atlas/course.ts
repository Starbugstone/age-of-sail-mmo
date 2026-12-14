import type { Vec2 } from '@aos/contracts';
import { advanceRoute, startRoute, type VoyageRoute } from '../route';

/** Install the ordered, coast-checked stops returned by the navigation worker. */
export function plotCourse(from: Vec2, stops: readonly Vec2[]): VoyageRoute {
  if (!stops.length) throw new RangeError('A course needs at least one stop.');
  return startRoute(
    { ...from },
    stops.map((p) => ({ ...p })),
  );
}

/** The stop the pilot steers for and whether the ship should stop there. */
export function activeLeg(route: VoyageRoute): { stop: Vec2; final: boolean } {
  return { stop: route.stops[route.currentIndex]!, final: route.currentIndex === route.stops.length - 1 };
}

/** The stops still ahead of the ship, active stop first. */
export const remainingStops = (route: VoyageRoute | null): readonly Vec2[] =>
  route ? route.stops.slice(route.currentIndex) : [];

/** Next leg after an intermediate arrival; null after the final stop. */
export const nextLeg = advanceRoute;

/** The server rounds voyage marks to millimetres. Compare the whole sequence, including repeated stops. */
export function sameStops(a: readonly Vec2[], b: readonly Vec2[]): boolean {
  return a.length === b.length && a.every((p, i) => Math.hypot(p.x - b[i]!.x, p.z - b[i]!.z) < 0.01);
}
