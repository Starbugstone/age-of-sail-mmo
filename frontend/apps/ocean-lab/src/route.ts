import { sweepsOrdered, vectorToHeading, type SailPlan, type ShipMotionState, type Vec2 } from '@aos/contracts';
import { requireNumber, requireObject } from './testParams';

export const MAX_ROUTE_STOPS = 12;
export const ROUTE_LIMIT_NOTICE = `A route can have up to ${MAX_ROUTE_STOPS} stops.`;
export const ROUTE_DEPTH_NOTICE = 'Choose water deep enough for this ship inside the charted waters.';

export type RoutePauseReason = 'Manual helm' | 'Anchor dropped' | 'Waypoint unreachable';

export type RouteSnapshot = {
  readonly stops: readonly Vec2[];
  readonly currentIndex: number;
} & (
  | { readonly paused: false; readonly pauseReason: null }
  | { readonly paused: true; readonly pauseReason: RoutePauseReason }
);

export type VoyageRoute = RouteSnapshot & { readonly origin: Vec2 };

export const routeDistance = (from: Vec2, to: Vec2): number => Math.hypot(to.x - from.x, to.z - from.z);
export const routeCourse = (from: Vec2, to: Vec2): number => vectorToHeading(to.x - from.x, to.z - from.z);

export function readRouteStops(value: unknown): Vec2[] | null {
  if (value === null) return null;
  if (!Array.isArray(value)) throw new TypeError('route must be an array of stops or null');
  if (value.length === 0) throw new RangeError('A route needs at least one stop. Use null to clear it.');
  if (value.length > MAX_ROUTE_STOPS) throw new RangeError(ROUTE_LIMIT_NOTICE);
  return Array.from(value, (p: unknown, i) => {
    const name = `route stop ${i + 1}`;
    const stop = requireObject(name, p);
    return { x: requireNumber(`${name}.x`, stop.x, 'coordM'), z: requireNumber(`${name}.z`, stop.z, 'coordM') };
  });
}

export function startRoute(origin: Vec2, stops: readonly Vec2[]): VoyageRoute {
  return { origin, stops, currentIndex: 0, paused: false, pauseReason: null };
}

export function advanceRoute(route: VoyageRoute): VoyageRoute | null {
  const currentIndex = route.currentIndex + 1;
  return currentIndex < route.stops.length ? { ...route, currentIndex } : null;
}

export function activateDestination(
  sails: SailPlan,
  ship: Pick<ShipMotionState, 'anchor' | 'mooredAt' | 'rowing'>,
): SailPlan {
  if (sails === 'furled' && !ship.anchor && !ship.mooredAt && !sweepsOrdered(ship.rowing)) return 'reefed';
  return sails;
}

export function arriveAtDestination(
  route: VoyageRoute | null,
  sails: SailPlan,
): { route: VoyageRoute | null; sails: SailPlan; notice: string } {
  const next = route ? advanceRoute(route) : null;
  return { route: next, sails: next ? sails : 'furled', notice: next ? '' : 'Arrived. Sails furled.' };
}

export function removeRouteStop(route: VoyageRoute, index: number): VoyageRoute | null {
  const stops = route.stops.filter((_, i) => i !== index);
  const currentIndex = route.currentIndex - Number(index < route.currentIndex);
  return currentIndex < stops.length ? { ...route, stops, currentIndex } : null;
}

export function pauseRoute(route: VoyageRoute, pauseReason: RoutePauseReason): VoyageRoute {
  return { ...route, paused: true, pauseReason };
}

export function resumeRoute(route: VoyageRoute): VoyageRoute {
  return { ...route, paused: false, pauseReason: null };
}

export function remainingRouteDistance(route: RouteSnapshot, pos: Vec2): number {
  let distance = 0;
  let from = pos;
  for (const to of route.stops.slice(route.currentIndex)) {
    distance += routeDistance(from, to);
    from = to;
  }
  return distance;
}

export function routeWarningLegs(
  route: VoyageRoute,
  spacingM: number,
  navigable: (pos: Vec2, heading: number) => boolean,
): number[] {
  return route.stops.flatMap((to, i) => {
    const from = route.stops[i - 1] ?? route.origin;
    const heading = routeCourse(from, to);
    const samples = Math.ceil(routeDistance(from, to) / spacingM);
    for (let j = 0; j <= samples; j++) {
      const t = j / Math.max(1, samples);
      if (!navigable({ x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t }, heading)) return [i];
    }
    return [];
  });
}
