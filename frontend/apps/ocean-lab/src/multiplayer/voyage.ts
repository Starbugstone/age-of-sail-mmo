/**
 * Player-facing words for offline voyages (docs/movement-sync.md#offline-voyages): the note a
 * captain reads on return, the time left to the waypoint and the reason a route was refused.
 */
import type { Vec2 } from '@aos/contracts';
import type { SyncError, VoyageReport } from '@aos/net-sync';
import { sameStops } from '../atlas/course';

/** Match the server's millimetre precision so a full chart course fits in the JSON request. */
export function voyageStops(stops: readonly Vec2[]): Vec2[] {
  return stops.map(({ x, z }) => ({ x: Math.round(x * 1000) / 1000, z: Math.round(z * 1000) / 1000 }));
}

/** Said when a join shows that the server does not have the course this page gave last. */
export const courseLost = 'Your last course did not reach the server.';

/**
 * The marks that the page keeps of its own `course` when a join reports `report`, without those she has passed.
 * Empty when that voyage takes its place. `known`: the page knows her to sail this course, so the join only
 * tells how far she has come. `inHand`: an order waits that ends the voyage, so what is left of it is the captain's.
 */
export function keptCourse(
  course: readonly Vec2[],
  report: VoyageReport | null,
  { known, inHand }: { known: boolean; inHand: boolean },
): readonly Vec2[] {
  if (!course.length) return [];
  const ahead = report?.waypoints.slice(report.currentIndex) ?? [];
  if (!known && !sameStops(course, ahead)) {
    let passed = 0;
    for (const mark of report?.waypoints.slice(0, report.currentIndex) ?? [])
      if (passed < course.length && sameStops([course[passed]!], [mark])) passed += 1;
    const left = course.slice(passed);
    if (left.length && !sameStops(left, ahead)) return left;
  }
  return inHand ? ahead : [];
}

/** "2 h 05 min", "12 min", "under a minute". */
export function sailingTime(seconds: number): string {
  if (seconds < 60) return 'under a minute';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}

function nauticalMiles(metres: number): string {
  return `${(metres / 1852).toFixed(1)} nm`;
}

function utcClock(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC`;
}

const end = (voyage: VoyageReport) => (voyage.waypoints.length > 1 ? 'its last waypoint' : 'its waypoint');

/**
 * The "While you were away" note for the voyage a join reported, or null when the ship did
 * not sail while its captain was offline.
 */
export function awayNote(voyage: VoyageReport | null): string | null {
  if (voyage === null || voyage.distanceSailedM < 1) return null;
  const sailed = `While you were away your ship sailed ${nauticalMiles(voyage.distanceSailedM)}`;
  switch (voyage.status) {
    case 'arrived':
      return `${sailed} and reached ${end(voyage)}${voyage.arrivedAtMs === undefined ? '' : ` at ${utcClock(voyage.arrivedAtMs)}`}.`;
    case 'stopped':
      return `${sailed} and stopped short of ${end(voyage)}${voyage.arrivedAtMs === undefined ? '' : ` at ${utcClock(voyage.arrivedAtMs)}`}.`;
    case 'sailing':
      return voyage.remainingSeconds === null
        ? `${sailed}. It is still under way.`
        : `${sailed}. ${sailingTime(voyage.remainingSeconds)} to ${voyage.waypoints.length > 1 ? 'the last waypoint' : 'the waypoint'}.`;
    case 'cancelled':
      return null;
  }
}

/** Why the server refused a route, in words the player can act on. */
export function voyageRefusal(error: SyncError): string {
  switch (error.code) {
    case 'route_blocked':
      return 'Land lies across that course. Plot a waypoint in open water; the pilot steers only while you are online.';
    case 'registered_only':
      return 'Guests cannot leave a voyage running. The pilot steers only while you are online.';
    default:
      return `The voyage was refused (${error.message}). The pilot steers only while you are online.`;
  }
}
