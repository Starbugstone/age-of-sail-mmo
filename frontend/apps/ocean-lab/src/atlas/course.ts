import type { Vec2 } from '@aos/contracts';
import { advanceRoute, startRoute, type VoyageRoute } from '../route';

/**
 * Turns a plotted target into the stops the pilot sails, in order, ending at the target.
 * The direct course is a single leg. A land-avoiding planner can replace it with the same
 * contract: pure, navigable stops only, last stop equal to the target.
 */
export type CoursePlanner = (from: Vec2, target: Vec2) => readonly Vec2[];

export const directCourse: CoursePlanner = (_from, target) => [{ x: target.x, z: target.z }];

export function plotCourse(from: Vec2, target: Vec2, planner: CoursePlanner = directCourse): VoyageRoute {
  const stops = planner(from, target);
  if (!stops.length) throw new RangeError('A course needs at least one stop.');
  return startRoute({ ...from }, stops);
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
